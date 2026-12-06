package com.gin649.gltdslauncher;

import android.content.Context;
import android.content.SharedPreferences;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.HashSet;
import java.util.Set;

/**
 * The emulator and system setups (emulators.json, systems.json, cores.json, folder_aliases.json) can be fixed in the
 * repo's data/config folder without a new release (the "Publish emulator setups" workflow checks them and puts them on
 * the data branch, which is where the app reads them). The app looks for a newer copy once a day and keeps it in its own
 * files, and the next start uses it. The copy built into the app is always there to fall back on.
 *
 * A downloaded file is only kept when it reads cleanly and still has most of what the built-in copy has, so a
 * broken edit in the repo can't stop games from starting. data/config/manifest.json carries a "format" number: when
 * the repo moves to a layout this version of the app doesn't know, the app leaves the downloads alone.
 */
final class RemoteConfig {

    private RemoteConfig() {}

    /** The layout of the config files this version understands. Raise it only when old apps can't read the new one. */
    static final int FORMAT = 1;

    static final String[] FILES = {"emulators.json", "systems.json", "cores.json", "folder_aliases.json"};

    private static final String BASE = "https://raw.githubusercontent.com/Gin649/Game-Log-Tracker-DS-Launcher/data/config/";
    private static final long DAY = 24L * 60 * 60 * 1000;
    private static final String PREFS = "remote_config";

    private static File dir(Context ctx) {
        return new File(ctx.getFilesDir(), "config");
    }

    /** When this version of the app was installed or updated (0 if it can't be told). */
    private static long installed(Context ctx) {
        try {
            return ctx.getPackageManager().getPackageInfo(ctx.getPackageName(), 0).lastUpdateTime;
        } catch (Exception e) {
            return 0;
        }
    }

    /**
     * The file to read: the downloaded copy when there is a good one, otherwise the one built into the app. A copy
     * downloaded before the app was last updated is left out, since the update carries setups at least that new.
     */
    static InputStream open(Context ctx, String name) throws Exception {
        File f = new File(dir(ctx), name);
        if (f.isFile() && f.length() > 0 && formatOk(ctx) && f.lastModified() > installed(ctx)) {
            try {
                return new FileInputStream(f);
            } catch (Exception ignored) {
            }
        }
        return ctx.getAssets().open(name);
    }

    private static boolean formatOk(Context ctx) {
        return ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getInt("format", FORMAT) <= FORMAT;
    }

    /** Looks for newer setups in the background, at most once a day. Takes effect the next time the app starts. */
    static void refreshInBackground(final Context ctx) {
        final Context app = ctx.getApplicationContext();
        final SharedPreferences p = app.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        long checked = p.getLong("checked", 0);
        // after an update the old downloads no longer count (see open), so look again straight away
        if (System.currentTimeMillis() - checked < DAY && checked > installed(app)) return;
        new Thread(new Runnable() {
            @Override
            public void run() {
                try {
                    refresh(app, p);
                } catch (Exception ignored) {
                }
            }
        }, "remote-config").start();
    }

    private static void refresh(Context ctx, SharedPreferences p) throws Exception {
        String manifest = fetch(BASE + "manifest.json", null, p, "manifest");
        if (manifest == null) { // nothing new or no connection; try again tomorrow either way
            p.edit().putLong("checked", System.currentTimeMillis()).apply();
            if (!p.contains("format")) return;
        } else {
            int format = new JSONObject(manifest).optInt("format", 1);
            p.edit().putInt("format", format).apply();
        }
        if (!formatOk(ctx)) {
            p.edit().putLong("checked", System.currentTimeMillis()).apply();
            return;
        }
        File d = dir(ctx);
        if (!d.isDirectory() && !d.mkdirs()) return;
        for (String name : FILES) {
            File have = new File(d, name);
            // without a saved copy the "not changed" answer would leave us with nothing, so ask for the whole file
            boolean current = have.isFile() && have.lastModified() > installed(ctx);
            String body = fetch(BASE + name, current ? p.getString("etag:" + name, null) : null, p, name);
            if (body == null) continue;
            if (!looksRight(ctx, name, body)) continue;
            File tmp = new File(d, name + ".tmp");
            FileOutputStream out = new FileOutputStream(tmp);
            try {
                out.write(body.getBytes("UTF-8"));
                out.getFD().sync();
            } finally {
                out.close();
            }
            if (!tmp.renameTo(have)) {
                tmp.delete();
                p.edit().remove("etag:" + name).apply();
            }
        }
        p.edit().putLong("checked", System.currentTimeMillis()).apply();
    }

    /**
     * The file's text when the server has something newer, or null when it hasn't changed or couldn't be reached.
     * The server's version tag is kept under key once the new text is in hand.
     */
    private static String fetch(String url, String etag, SharedPreferences p, String key) {
        HttpURLConnection c = null;
        try {
            c = (HttpURLConnection) new URL(url).openConnection();
            c.setConnectTimeout(10000);
            c.setReadTimeout(15000);
            c.setRequestProperty("User-Agent", "GameLogTracker");
            if (etag != null) c.setRequestProperty("If-None-Match", etag);
            int code = c.getResponseCode();
            if (code != 200) return null;
            InputStream in = c.getInputStream();
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[8192];
            int n;
            while ((n = in.read(buf)) > 0) {
                out.write(buf, 0, n);
                if (out.size() > 4 * 1024 * 1024) return null; // these files are a few KB; anything this big is wrong
            }
            in.close();
            String tag = c.getHeaderField("ETag");
            if (tag != null) p.edit().putString("etag:" + key, tag).apply();
            return out.toString("UTF-8");
        } catch (Exception e) {
            return null;
        } finally {
            if (c != null) c.disconnect();
        }
    }

    /**
     * Whether a downloaded file can safely stand in for the built-in one: it has to read with the same code the app
     * uses, and keep at least most of the entries the built-in copy has (so a half-saved or emptied file is skipped).
     */
    static boolean looksRight(Context ctx, String name, String body) {
        try {
            String builtIn = readAll(ctx.getAssets().open(name));
            return looksRight(name, body, builtIn);
        } catch (Exception e) {
            return false;
        }
    }

    static boolean looksRight(String name, String body, String builtIn) {
        try {
            if (name.equals("emulators.json") || name.equals("systems.json")) {
                String key = name.equals("emulators.json") ? "id" : "folder";
                JSONArray arr = new JSONArray(body);
                Set<String> got = new HashSet<String>();
                for (int i = 0; i < arr.length(); i++) {
                    JSONObject o = arr.getJSONObject(i);
                    String v = o.getString(key);
                    if (v.trim().isEmpty()) return false;
                    got.add(v);
                }
                if (name.equals("emulators.json")) Recipes.check(body);
                else SystemMap.check(body);
                JSONArray old = new JSONArray(builtIn);
                int kept = 0;
                for (int i = 0; i < old.length(); i++) {
                    if (got.contains(old.getJSONObject(i).optString(key))) kept++;
                }
                return kept * 10 >= old.length() * 8;
            }
            JSONObject o = new JSONObject(body);
            JSONObject old = new JSONObject(builtIn);
            int kept = 0;
            java.util.Iterator<String> keys = old.keys();
            while (keys.hasNext()) {
                if (o.has(keys.next())) kept++;
            }
            return kept * 10 >= old.length() * 8;
        } catch (Exception e) {
            return false;
        }
    }

    static String readAll(InputStream in) throws Exception {
        try {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[8192];
            int n;
            while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
            return out.toString("UTF-8");
        } finally {
            in.close();
        }
    }
}
