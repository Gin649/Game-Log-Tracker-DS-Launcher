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
import java.util.HashMap;
import java.util.HashSet;
import java.util.Iterator;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

/**
 * A copy on the device of RetroAchievements' list of supported ROMs, one file per console, built once a day by the
 * Worker (its RETROACHIEVEMENTS HASH LIST section). With it the app can check a ROM, or find
 * a renamed one, without asking RetroAchievements.
 *
 * The lists of the consoles you have ROM folders for are fetched once a day, and only when they changed. Any other
 * console is fetched the first time something asks for it. When a list isn't here yet the callers fall back to
 * asking RetroAchievements, exactly as before, so nothing depends on this being ready.
 */
final class RaCatalog {

    private RaCatalog() {}

    private static final String WORKER = "https://ra-proxy.gin649.workers.dev";
    private static final long DAY = 24L * 60 * 60 * 1000;
    private static final String PREFS = "ra_catalog";

    private static final Object LOCK = new Object();
    /** The lists read so far, by console. A console is only read when one of its games is asked about. */
    private static final Map<Integer, Map<Integer, String[]>> byConsole = new HashMap<Integer, Map<Integer, String[]>>();
    /** RetroAchievements console names (squashed, see Matcher.compact) to console IDs, from the last index. */
    private static Map<String, Integer> idByName;
    private static final Set<Integer> fetching = new HashSet<Integer>();

    private static File dir(Context ctx) {
        return new File(ctx.getFilesDir(), "ra-hashes");
    }

    static File listFile(Context ctx, int consoleId) {
        return new File(dir(ctx), consoleId + ".json");
    }

    /** Looks for changed lists in the background, at most once a day. */
    static void refreshInBackground(Context ctx) {
        final Context app = ctx.getApplicationContext();
        final SharedPreferences p = app.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        if (System.currentTimeMillis() - p.getLong("checked", 0) < DAY) return;
        new Thread(new Runnable() {
            @Override
            public void run() {
                try {
                    refresh(app, p);
                } catch (Exception ignored) {
                }
            }
        }, "ra-catalog").start();
    }

    private static void refresh(Context ctx, SharedPreferences p) throws Exception {
        String text = get(WORKER + "/ra/hashes/index", null, null);
        if (text == null) return; // no connection: try again next time the app is opened
        JSONObject consoles = new JSONObject(text).optJSONObject("consoles");
        if (consoles == null) return;
        File d = dir(ctx);
        if (!d.isDirectory() && !d.mkdirs()) return;
        write(new File(d, "index.json"), text);
        synchronized (LOCK) {
            idByName = null;
        }
        Set<Integer> wanted = wanted(ctx, consoles, p);
        boolean changed = false;
        Iterator<String> ids = consoles.keys();
        while (ids.hasNext()) {
            String id = ids.next();
            int n;
            try {
                n = Integer.parseInt(id);
            } catch (NumberFormatException e) {
                continue;
            }
            if (!wanted.contains(n)) continue;
            long serverChanged = consoles.getJSONObject(id).optLong("changed", 0);
            File have = listFile(ctx, n);
            if (have.isFile() && p.getLong("changed:" + n, 0) >= serverChanged) continue;
            if (download(ctx, p, n)) changed = true;
        }
        p.edit().putLong("checked", System.currentTimeMillis()).apply();
        if (changed) forget();
    }

    /** The consoles to keep a list for: every console you have a ROM folder for, plus any asked for before. */
    private static Set<Integer> wanted(Context ctx, JSONObject consoles, SharedPreferences p) {
        Set<Integer> out = new HashSet<Integer>();
        for (String s : p.getStringSet("asked", new HashSet<String>())) {
            try {
                out.add(Integer.parseInt(s));
            } catch (NumberFormatException ignored) {
            }
        }
        Map<String, Integer> names = new HashMap<String, Integer>();
        Iterator<String> ids = consoles.keys();
        while (ids.hasNext()) {
            String id = ids.next();
            JSONObject c = consoles.optJSONObject(id);
            if (c == null) continue;
            try {
                names.put(Matcher.compact(c.optString("name")), Integer.parseInt(id));
            } catch (NumberFormatException ignored) {
            }
        }
        SystemMap map = Shared.systems();
        if (map != null) {
            for (SystemMap.Sys s : map.all) {
                if (!s.present()) continue;
                for (String ra : s.ra) {
                    Integer id = names.get(Matcher.compact(ra));
                    if (id != null) out.add(id);
                }
            }
        }
        return out;
    }

    private static boolean download(Context ctx, SharedPreferences p, int consoleId) {
        File have = listFile(ctx, consoleId);
        String[] tag = new String[1];
        String body = get(WORKER + "/ra/hashes?c=" + consoleId, have.isFile() ? p.getString("etag:" + consoleId, null) : null, tag);
        if (body == null) return false;
        // the Worker passes RetroAchievements' answer on as it is, so make sure it is a list before keeping it
        try {
            new JSONArray(body);
        } catch (Exception e) {
            return false;
        }
        try {
            File d = dir(ctx);
            if (!d.isDirectory() && !d.mkdirs()) return false;
            write(have, body);
        } catch (Exception e) {
            return false;
        }
        long changed = 0;
        if (tag[0] != null) {
            try {
                changed = Long.parseLong(tag[0].replace("\"", "").replace("W/", ""));
            } catch (NumberFormatException ignored) {
            }
        }
        p.edit().putLong("changed:" + consoleId, changed).putString("etag:" + consoleId, tag[0]).apply();
        return true;
    }

    /**
     * RetroAchievements' list of games with achievements for a console, as GetGameList (f=1, h=1) gives it, or null
     * when it isn't on the device yet. Asking for a console marks it to be kept from now on, and fetches it in the
     * background, so it is there next time.
     */
    static String list(Context ctx, final int consoleId) {
        if (consoleId <= 0 || ctx == null) return null;
        final Context app = ctx.getApplicationContext();
        File f = listFile(app, consoleId);
        if (f.isFile()) {
            try {
                return read(new FileInputStream(f));
            } catch (Exception ignored) {
            }
        }
        fetchSoon(app, consoleId);
        return null;
    }

    private static void fetchSoon(final Context app, final int consoleId) {
        final SharedPreferences p = app.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        Set<String> asked = new HashSet<String>(p.getStringSet("asked", new HashSet<String>()));
        if (asked.add(String.valueOf(consoleId))) p.edit().putStringSet("asked", asked).apply();
        synchronized (fetching) {
            if (!fetching.add(consoleId)) return;
        }
        new Thread(new Runnable() {
            @Override
            public void run() {
                try {
                    if (download(app, p, consoleId)) forget();
                } finally {
                    synchronized (fetching) {
                        fetching.remove(consoleId);
                    }
                }
            }
        }, "ra-catalog-one").start();
    }

    /**
     * The hashes (lowercase MD5) of every ROM RetroAchievements supports for a game, or null when the game isn't in
     * any list on the device (then ask RetroAchievements instead). A list is at most a day or so old, so a ROM missing
     * from it should be checked with RetroAchievements before telling anyone it isn't supported.
     *
     * console is the game's RetroAchievements console name; only that console's list is read. When the name isn't
     * known, every list on the device is gone through. Reads files: not on the main thread or the page's own.
     */
    static String[] hashes(Context ctx, int gameId, String console) {
        if (gameId <= 0 || ctx == null) return null;
        Context app = ctx.getApplicationContext();
        int id = consoleId(app, console);
        if (id > 0) return games(app, id).get(gameId);
        File[] files = dir(app).listFiles();
        if (files == null) return null;
        for (File f : files) {
            String name = f.getName();
            if (!name.matches("\\d+\\.json")) continue;
            String[] hit = games(app, Integer.parseInt(name.substring(0, name.length() - 5))).get(gameId);
            if (hit != null) return hit;
        }
        return null;
    }

    /** The console ID for a RetroAchievements console name ("PlayStation 2"), or 0 when it isn't known yet. */
    static int consoleId(Context ctx, String raConsole) {
        if (ctx == null || raConsole == null) return 0;
        Map<String, Integer> m;
        synchronized (LOCK) {
            if (idByName == null) {
                idByName = new HashMap<String, Integer>();
                try {
                    JSONObject consoles = new JSONObject(read(new FileInputStream(new File(dir(ctx.getApplicationContext()), "index.json"))))
                            .optJSONObject("consoles");
                    Iterator<String> ids = consoles == null ? null : consoles.keys();
                    while (ids != null && ids.hasNext()) {
                        String id = ids.next();
                        JSONObject c = consoles.optJSONObject(id);
                        if (c != null) idByName.put(Matcher.compact(c.optString("name")), Integer.parseInt(id));
                    }
                } catch (Exception ignored) {
                }
            }
            m = idByName;
        }
        Integer id = m.get(Matcher.compact(raConsole));
        return id == null ? 0 : id;
    }

    /** Every game in the lists of these consoles whose ROMs include this hash: {gameId, title} pairs. */
    static java.util.List<String[]> gamesWithHash(Context ctx, Set<Integer> consoleIds, String md5) {
        java.util.List<String[]> out = new java.util.ArrayList<String[]>();
        if (ctx == null || md5 == null || md5.isEmpty()) return out;
        String want = md5.toLowerCase(Locale.ROOT);
        for (int c : consoleIds) {
            File f = listFile(ctx.getApplicationContext(), c);
            if (!f.isFile()) continue;
            try {
                JSONArray arr = new JSONArray(read(new FileInputStream(f)));
                for (int i = 0; i < arr.length(); i++) {
                    JSONObject g = arr.getJSONObject(i);
                    JSONArray h = g.optJSONArray("Hashes");
                    for (int j = 0; h != null && j < h.length(); j++) {
                        if (want.equals(h.optString(j).toLowerCase(Locale.ROOT))) {
                            out.add(new String[]{String.valueOf(g.optInt("ID")), g.optString("Title")});
                            break;
                        }
                    }
                }
            } catch (Exception ignored) {
            }
        }
        return out;
    }

    private static void forget() {
        synchronized (LOCK) {
            byConsole.clear();
        }
    }

    /** One console's list: game ID to the hashes of its supported ROMs. Empty when the list isn't on the device. */
    private static Map<Integer, String[]> games(Context ctx, int consoleId) {
        synchronized (LOCK) {
            Map<Integer, String[]> kept = byConsole.get(consoleId);
            if (kept != null) return kept;
        }
        Map<Integer, String[]> m = new HashMap<Integer, String[]>();
        File f = listFile(ctx, consoleId);
        if (!f.isFile()) return m; // not kept, as it may be on its way
        try {
            JSONArray arr = new JSONArray(read(new FileInputStream(f)));
            for (int i = 0; i < arr.length(); i++) {
                JSONObject g = arr.getJSONObject(i);
                JSONArray h = g.optJSONArray("Hashes");
                if (h == null) continue;
                String[] list = new String[h.length()];
                for (int j = 0; j < h.length(); j++) list[j] = h.optString(j).toLowerCase(Locale.ROOT);
                m.put(g.optInt("ID"), list);
            }
        } catch (Exception ignored) {
            // a list that doesn't read is skipped; it is fetched again when it changes
        }
        synchronized (LOCK) {
            byConsole.put(consoleId, m);
        }
        return m;
    }

    /** GET with an optional If-None-Match; the text, or null when unchanged or unreachable. tag[0] gets the ETag. */
    private static String get(String url, String etag, String[] tag) {
        HttpURLConnection c = null;
        try {
            c = (HttpURLConnection) new URL(url).openConnection();
            c.setConnectTimeout(10000);
            c.setReadTimeout(30000);
            c.setRequestProperty("User-Agent", "GameLogTracker");
            if (etag != null) c.setRequestProperty("If-None-Match", etag);
            if (c.getResponseCode() != 200) return null;
            String body = read(c.getInputStream());
            if (tag != null) tag[0] = c.getHeaderField("ETag");
            return body;
        } catch (Exception e) {
            return null;
        } finally {
            if (c != null) c.disconnect();
        }
    }

    private static void write(File f, String text) throws Exception {
        File tmp = new File(f.getPath() + ".tmp");
        FileOutputStream out = new FileOutputStream(tmp);
        try {
            out.write(text.getBytes("UTF-8"));
            out.getFD().sync();
        } finally {
            out.close();
        }
        if (!tmp.renameTo(f)) {
            tmp.delete();
            throw new java.io.IOException("could not save " + f.getName());
        }
    }

    private static String read(InputStream in) throws Exception {
        try {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[16384];
            int n;
            while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
            return out.toString("UTF-8");
        } finally {
            in.close();
        }
    }
}
