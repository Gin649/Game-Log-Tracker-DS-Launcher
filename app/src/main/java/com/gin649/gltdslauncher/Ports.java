package com.gin649.gltdslauncher;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.os.Environment;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;

/**
 * Native Android ports of games (recompiled or reimplemented, such as Zelda 64 Recompiled). The list of which ports
 * exist is ports.json in the app's pages. The newest download is looked up on the port's own GitHub releases page
 * when you ask for it, then downloaded, checked and handed to Android's installer.
 */
final class Ports {

    private Ports() {}

    private static final class Job {
        String state = "idle";   // idle, working, ready, error
        String message = "";
        int percent = -1;
        String tag = "";
    }

    private static final Map<String, Job> JOBS = new HashMap<String, Job>();

    private static synchronized Job job(String slug) {
        Job j = JOBS.get(slug);
        if (j == null) {
            j = new Job();
            JOBS.put(slug, j);
        }
        return j;
    }

    /** Package name of the installed port, or "" when it is not installed. */
    static String installedPackage(Context ctx, String slug, String name, String known) {
        PackageManager pm = ctx.getPackageManager();
        if (known != null && !known.isEmpty()) {
            try {
                pm.getPackageInfo(known, 0);
                return known;
            } catch (PackageManager.NameNotFoundException ignored) {
            }
        }
        String saved = Prefs.get(ctx, "port.pkg." + slug, "");
        if (!saved.isEmpty()) {
            try {
                pm.getPackageInfo(saved, 0);
                return saved;
            } catch (PackageManager.NameNotFoundException ignored) {
            }
        }
        // installed some other way: an app named like the port
        String want = name == null ? "" : name.toLowerCase(Locale.ROOT).trim();
        if (want.length() >= 4) {
            try {
                for (ApplicationInfo ai : pm.getInstalledApplications(0)) {
                    if (String.valueOf(pm.getApplicationLabel(ai)).toLowerCase(Locale.ROOT).trim().equals(want)) return ai.packageName;
                }
            } catch (Exception ignored) {
            }
        }
        return "";
    }

    /**
     * Which of many ports are installed, for the Ports tab: [{id, name, package}] in, {id: package} out (installed
     * ones only). The phone's app list is read once for all of them, where state() would read it once per port.
     */
    static String installedMany(Context ctx, String json) {
        JSONObject out = new JSONObject();
        try {
            PackageManager pm = ctx.getPackageManager();
            java.util.HashSet<String> pkgs = new java.util.HashSet<String>();
            Map<String, String> byLabel = new HashMap<String, String>();
            for (ApplicationInfo ai : pm.getInstalledApplications(0)) {
                pkgs.add(ai.packageName);
                try {
                    byLabel.put(String.valueOf(pm.getApplicationLabel(ai)).toLowerCase(Locale.ROOT).trim(), ai.packageName);
                } catch (Exception ignored) {
                }
            }
            JSONArray list = new JSONArray(json);
            for (int i = 0; i < list.length(); i++) {
                JSONObject p = list.optJSONObject(i);
                if (p == null) continue;
                String id = p.optString("id", "");
                if (id.isEmpty()) continue;
                String known = p.optString("package", "");
                String saved = Prefs.get(ctx, "port.pkg." + id, "");
                String name = p.optString("name", "").toLowerCase(Locale.ROOT).trim();
                String hit = "";
                if (!known.isEmpty() && pkgs.contains(known)) hit = known;
                else if (!saved.isEmpty() && pkgs.contains(saved)) hit = saved;
                else if (name.length() >= 4 && byLabel.containsKey(name)) hit = byLabel.get(name);
                if (!hit.isEmpty()) out.put(id, hit);
            }
        } catch (Exception ignored) {
        }
        return out.toString();
    }

    static String state(Context ctx, String slug, String name, String known) {
        JSONObject o = new JSONObject();
        try {
            Job j = job(slug);
            String pkg = installedPackage(ctx, slug, name, known);
            o.put("installed", !pkg.isEmpty());
            o.put("state", j.state);
            o.put("message", j.message);
            o.put("percent", j.percent);
            o.put("tag", j.tag);
        } catch (Exception ignored) {
        }
        return o.toString();
    }

    /** Where the time played in a port is counted (see Playtime). */
    static String timeKey(String slug) {
        return "port:" + slug;
    }

    static String play(Activity act, String slug, String name, String known) {
        return play(act, slug, name, known, "");
    }

    /**
     * The ports' console names (data/ports.json) that have a boot card on the top screen (boot-screens.js). A port
     * of one of these starts like a game: its cartridge goes in, a burst of static, then the console's boot card with a
     * PORT tag, and the port opens over its end. Others open straight away, as before.
     */
    private static final java.util.Set<String> BOOT_CONSOLES = new java.util.HashSet<String>(java.util.Arrays.asList(
            "pc", "dos", "xbox360", "x360", "xbox", "og xbox", "switch", "n64", "ps1", "ps2", "ps3", "psp", "psvita", "gba",
            "gbc", "gb", "snes", "nes", "gcn", "gamecube", "wii", "wiiu", "ds", "nds", "3ds", "genesis", "gen", "saturn",
            "dreamcast", "amiga", "ami", "neogeopocketcolor", "sms", "mastersystem", "32x", "gg", "arcade"));

    static String play(Activity act, String slug, String name, String known, String console) {
        String pkg = installedPackage(act, slug, name, known);
        if (pkg.isEmpty()) return "{\"ok\":false,\"message\":\"This port is not installed yet.\"}";
        Intent i = act.getPackageManager().getLaunchIntentForPackage(pkg);
        if (i == null) return "{\"ok\":false,\"message\":\"Could not open the port.\"}";
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        // "Tracker on top screen": the tracker goes back underneath first, as for a game
        long swapMs = ScreenSwap.toGameLayout(act);
        if (swapMs > 0) {
            final Activity fact = act;
            final Intent fi = i;
            final String fpkg = pkg;
            final String fslug = slug;
            new android.os.Handler(android.os.Looper.getMainLooper()).postDelayed(new Runnable() {
                @Override
                public void run() {
                    ArtActivity.noteLaunch(fpkg);
                    if (!openPort(fact, fi, fpkg, fslug)) {
                        ScreenSwap.toMenuLayout(fact);
                        android.widget.Toast.makeText(fact, "Could not open the port.", android.widget.Toast.LENGTH_LONG).show();
                    }
                }
            }, swapMs);
            return "{\"ok\":true,\"message\":\"Starting the port…\"}";
        }
        String key = console == null ? "" : console.trim().toLowerCase(java.util.Locale.ROOT);
        boolean wantAnim = !"0".equals(Prefs.get(act, "startupAnim", "1")) && BOOT_CONSOLES.contains(key);
        long cartMs = wantAnim ? ArtActivity.cartInsertMs() : 0;
        if (wantAnim && ArtActivity.playStartup(name, "port:" + key)) {
            final Activity fact = act;
            final Intent fi = i;
            final String fpkg = pkg;
            final String fslug = slug;
            new android.os.Handler(android.os.Looper.getMainLooper()).postDelayed(new Runnable() {
                @Override
                public void run() {
                    if (!openPort(fact, fi, fpkg, fslug)) {
                        ArtActivity.stopStartup();
                        android.widget.Toast.makeText(fact, "Could not open the port.", android.widget.Toast.LENGTH_LONG).show();
                    }
                }
            }, Launcher.bootStartDelay(act, pkg) + cartMs);
            return "{\"ok\":true,\"message\":\"Starting the port…\"}";
        }
        if (openPort(act, i, pkg, slug)) return "{\"ok\":true,\"message\":\"Starting the port…\"}";
        return "{\"ok\":false,\"message\":\"Could not open the port.\"}";
    }

    /** Opens the port where games open (the top screen, or the other screen when "use one screen only" is on) and watches it. */
    private static boolean openPort(Activity act, Intent i, String pkg, String slug) {
        try {
            int display = DisplayPicker.gameDisplayId(act, false);
            if (display >= 0) {
                android.app.ActivityOptions options = android.app.ActivityOptions.makeBasic();
                options.setLaunchDisplayId(display);
                act.startActivity(i, options.toBundle());
            } else {
                act.startActivity(i);
            }
            // the time the port is on screen is counted under its own key, so the app can add it to the game's playtime
            ArtWatch.start(act, pkg, timeKey(slug));
            return true;
        } catch (Exception e) {
            return false;
        }
    }

    /** What this device can run: {abis, sdk, vulkan}. Ports that need more than this are not offered. */
    static String device(Context ctx) {
        JSONObject o = new JSONObject();
        try {
            JSONArray abis = new JSONArray();
            for (String a : android.os.Build.SUPPORTED_ABIS) abis.put(a);
            o.put("abis", abis);
            o.put("sdk", android.os.Build.VERSION.SDK_INT);
            o.put("vulkan", ctx.getPackageManager().hasSystemFeature(PackageManager.FEATURE_VULKAN_HARDWARE_VERSION));
        } catch (Exception ignored) {
        }
        return o.toString();
    }

    /** Looks up, downloads, checks and installs the newest build. Progress is read with state(). */
    static void get(final Activity act, final String slug, final String repo, final String pattern, final String zipEntry) {
        final Job j = job(slug);
        synchronized (j) {
            if ("working".equals(j.state)) return;
            j.state = "working";
            j.message = "Looking for the latest version…";
            j.percent = -1;
        }
        new Thread(new Runnable() {
            @Override
            public void run() {
                try {
                    run0(act, slug, repo, pattern, zipEntry, j);
                } catch (Exception e) {
                    fail(j, "Could not get the port. Check the internet connection.");
                }
            }
        }, "port-" + slug).start();
    }

    private static void fail(Job j, String msg) {
        j.state = "error";
        j.message = msg;
        j.percent = -1;
    }

    private static void run0(Activity act, String slug, String repo, String pattern, String zipEntry, Job j) throws Exception {
        if (!repo.matches("[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+")) {
            fail(j, "Unknown port.");
            return;
        }
        JSONObject[] found = findBuild(repo, pattern);
        if (found == null) {
            fail(j, "Could not reach GitHub.");
            return;
        }
        JSONObject rel = found[0];
        JSONObject asset = found[1];
        if (asset == null) {
            fail(j, "No Android build in the recent releases.");
            return;
        }
        j.tag = rel.optString("tag_name", "");
        String url = asset.optString("browser_download_url", "");
        String digest = asset.optString("digest", "");
        String sha = digest.startsWith("sha256:") ? digest.substring(7).toLowerCase(Locale.ROOT) : "";
        if (!url.startsWith("https://")) {
            fail(j, "No Android build found.");
            return;
        }
        boolean zipped = zipEntry != null && !zipEntry.isEmpty();

        File dir = act.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS);
        if (dir == null) {
            fail(j, "No storage available.");
            return;
        }
        File apk = new File(dir, "port-" + slug.replaceAll("[^A-Za-z0-9_.-]", "_") + ".apk");
        if (apk.exists()) apk.delete();
        File dl = zipped ? new File(dir, apk.getName() + ".zip") : apk;
        if (dl.exists()) dl.delete();

        j.message = "Downloading " + j.tag + "…";
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        c.setConnectTimeout(10000);
        c.setReadTimeout(20000);
        c.setRequestProperty("User-Agent", "GLTThor-ports");
        MessageDigest md = MessageDigest.getInstance("SHA-256");
        try {
            if (c.getResponseCode() != 200) {
                fail(j, "The download failed.");
                return;
            }
            long total = c.getContentLengthLong();
            InputStream in = c.getInputStream();
            FileOutputStream out = new FileOutputStream(dl);
            try {
                byte[] buf = new byte[65536];
                long got = 0;
                int n;
                while ((n = in.read(buf)) > 0) {
                    out.write(buf, 0, n);
                    md.update(buf, 0, n);
                    got += n;
                    if (total > 0) j.percent = (int) (got * 100 / total);
                }
            } finally {
                out.close();
                in.close();
            }
        } finally {
            c.disconnect();
        }

        StringBuilder hex = new StringBuilder();
        for (byte b : md.digest()) hex.append(String.format("%02x", b));
        if (!sha.isEmpty() && !sha.equals(hex.toString())) {
            dl.delete();
            fail(j, "The file does not match its checksum, so it was not installed.");
            return;
        }
        if (zipped) { // the app is inside the downloaded zip
            java.util.regex.Pattern want = java.util.regex.Pattern.compile(zipEntry);
            java.util.zip.ZipFile z = new java.util.zip.ZipFile(dl);
            boolean got = false;
            try {
                java.util.Enumeration<? extends java.util.zip.ZipEntry> en = z.entries();
                while (en.hasMoreElements() && !got) {
                    java.util.zip.ZipEntry e = en.nextElement();
                    if (e.isDirectory() || !want.matcher(new File(e.getName()).getName()).find()) continue;
                    InputStream zin = z.getInputStream(e);
                    FileOutputStream zout = new FileOutputStream(apk);
                    try {
                        byte[] buf = new byte[65536];
                        int n;
                        while ((n = zin.read(buf)) > 0) zout.write(buf, 0, n);
                        got = true;
                    } finally {
                        zout.close();
                        zin.close();
                    }
                }
            } finally {
                z.close();
                dl.delete();
            }
            if (!got) {
                fail(j, "No app found inside the download.");
                return;
            }
        }
        PackageInfo info = act.getPackageManager().getPackageArchiveInfo(apk.getAbsolutePath(), 0);
        if (info == null) {
            apk.delete();
            fail(j, "The download is not a valid app.");
            return;
        }
        Prefs.put(act, "port.pkg." + slug, info.packageName);
        j.state = "ready";
        j.percent = 100;
        j.message = "Downloaded. Confirm the install when Android asks.";
        final File file = apk;
        final Context app = act.getApplicationContext();
        act.runOnUiThread(new Runnable() {
            @Override
            public void run() {
                UpdateChecker.installApk(app, file);
            }
        });
    }

    /** The build for 64-bit ARM phones: prefers names that say arm64, then universal, and skips other chips. */
    private static JSONObject pickAsset(JSONArray assets, java.util.regex.Pattern pat) {
        if (assets == null) return null;
        JSONObject best = null;
        int bestScore = -1;
        for (int i = 0; i < assets.length(); i++) {
            JSONObject a = assets.optJSONObject(i);
            if (a == null) continue;
            String n = a.optString("name", "").toLowerCase(Locale.ROOT);
            if (pat == null ? !n.endsWith(".apk") : !pat.matcher(a.optString("name", "")).find()) continue;
            if (n.contains("x86") || n.contains("x64") || n.contains("x32") || n.contains("armeabi") || n.contains("armv7") || n.contains("debug")) continue;
            int score = 1;
            if (n.contains("universal")) score = 3;
            if (n.contains("arm64") || n.contains("aarch64")) score = 4;
            if (score > bestScore) {
                best = a;
                bestScore = score;
            }
        }
        return best;
    }

    private static java.util.regex.Pattern compile(String pattern) {
        try {
            return pattern == null || pattern.isEmpty() ? null : java.util.regex.Pattern.compile(pattern);
        } catch (Exception e) {
            return null;
        }
    }

    /** The newest release (pre-releases too, drafts never) that has the Android file: {release, asset}, asset null if none, null if GitHub can't be reached. */
    private static JSONObject[] findBuild(String repo, String pattern) {
        java.util.regex.Pattern pat = compile(pattern);
        JSONObject all = fetchJson("https://api.github.com/repos/" + repo + "/releases?per_page=100");
        JSONArray list = all == null ? null : all.optJSONArray("list");
        if (list == null) return null;
        for (int i = 0; i < list.length(); i++) {
            JSONObject r = list.optJSONObject(i);
            if (r == null || r.optBoolean("draft")) continue;
            JSONObject a = pickAsset(r.optJSONArray("assets"), pat);
            if (a != null) return new JSONObject[]{r, a};
        }
        return new JSONObject[]{null, null};
    }

    private static final Map<String, String> AVAILABLE = new HashMap<String, String>(); // repo -> "yes" / "no" / "checking"
    private static final long AVAILABLE_TTL = 6L * 60 * 60 * 1000;

    /**
     * Whether a port has an Android build in its recent releases: "yes", "no", or "checking" while the answer is
     * being looked up in the background. A lookup that fails (no network) answers "unknown" and is tried again later.
     */
    static String available(final Context ctx, final String repo, final String pattern) {
        if (repo == null || !repo.matches("[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+")) return "no";
        final android.content.SharedPreferences sp = ctx.getSharedPreferences("ports-available", Context.MODE_PRIVATE);
        synchronized (AVAILABLE) {
            String mem = AVAILABLE.get(repo);
            if ("checking".equals(mem)) return "checking";
            String saved = sp.getString(repo, "");
            int at = saved.indexOf(':');
            if (at > 0) {
                try {
                    long when = Long.parseLong(saved.substring(0, at));
                    if (System.currentTimeMillis() - when < AVAILABLE_TTL) return saved.substring(at + 1);
                } catch (NumberFormatException ignored) {
                }
            }
            if ("unknown".equals(mem) && mem != null) {
                AVAILABLE.remove(repo);
                return "unknown";
            }
            AVAILABLE.put(repo, "checking");
        }
        new Thread(new Runnable() {
            @Override
            public void run() {
                String answer = "unknown";
                try {
                    JSONObject[] found = findBuild(repo, pattern);
                    if (found != null) answer = found[1] != null ? "yes" : "no";
                } catch (Exception ignored) {
                }
                synchronized (AVAILABLE) {
                    if ("unknown".equals(answer)) {
                        AVAILABLE.put(repo, "unknown");
                    } else {
                        AVAILABLE.remove(repo);
                        sp.edit().putString(repo, System.currentTimeMillis() + ":" + answer).apply();
                    }
                }
            }
        }, "port-available").start();
        return "checking";
    }

    private static final Map<String, String> UPDATE_MEM = new HashMap<String, String>(); // repo -> "checking" / "unknown"
    private static final long UPDATE_TTL = 6L * 60 * 60 * 1000;

    private static long isoMillis(String iso) {
        try {
            java.text.SimpleDateFormat f = new java.text.SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss'Z'", Locale.US);
            f.setTimeZone(java.util.TimeZone.getTimeZone("UTC"));
            return f.parse(iso).getTime();
        } catch (Exception e) {
            return 0;
        }
    }

    /**
     * Is there a newer build of an installed port than the one on the device? Answers {"status": "yes" | "no" |
     * "checking" | "unknown", "tag": newest release}. A build is newer when its file was published after the port was
     * last installed or updated on this device. The newest release is looked up in the background (at most every six
     * hours per port) and remembered, so asking again is cheap.
     */
    static String update(final Context ctx, String slug, String name, String known, final String repo, final String pattern) {
        JSONObject o = new JSONObject();
        try {
            String status = "no", tag = "";
            String pkg = installedPackage(ctx, slug, name, known);
            if (!pkg.isEmpty() && repo != null && repo.matches("[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+")) {
                long installedAt = ctx.getPackageManager().getPackageInfo(pkg, 0).lastUpdateTime;
                final android.content.SharedPreferences sp = ctx.getSharedPreferences("ports-update", Context.MODE_PRIVATE);
                String[] f = sp.getString(repo, "").split("\\|", 3); // fetchedAt|tag|publishedAt
                long when = 0, published = 0;
                boolean have = false;
                if (f.length == 3) {
                    try {
                        when = Long.parseLong(f[0]);
                        published = Long.parseLong(f[2]);
                        tag = f[1];
                        have = true; // published 0 = looked up, nothing to update to
                    } catch (NumberFormatException ignored) {
                    }
                }
                boolean fresh = have && System.currentTimeMillis() - when < UPDATE_TTL;
                if (have) status = published > 0 && published > installedAt + 10L * 60 * 1000 ? "yes" : "no";
                if (!fresh) {
                    boolean start = false;
                    synchronized (UPDATE_MEM) {
                        String mem = UPDATE_MEM.get(repo);
                        if ("checking".equals(mem)) {
                            if (!have) status = "checking";
                        } else if ("unknown".equals(mem) && !have) {
                            UPDATE_MEM.remove(repo); // reported once; the next profile opened tries again
                            status = "unknown";
                        } else {
                            UPDATE_MEM.put(repo, "checking");
                            start = true;
                            if (!have) status = "checking";
                        }
                    }
                    if (start) {
                        final boolean hadOld = have;
                        new Thread(new Runnable() {
                            @Override
                            public void run() {
                                String result = "unknown";
                                try {
                                    JSONObject[] found = findBuild(repo, pattern);
                                    if (found != null && found[1] != null) {
                                        JSONObject a = found[1], r = found[0];
                                        long t = isoMillis(a.optString("updated_at", ""));
                                        if (t <= 0) t = isoMillis(r.optString("published_at", ""));
                                        if (t > 0) {
                                            sp.edit().putString(repo, System.currentTimeMillis() + "|" + r.optString("tag_name", "").replace("|", "") + "|" + t).apply();
                                            result = "done";
                                        }
                                    } else if (found != null) {
                                        sp.edit().putString(repo, System.currentTimeMillis() + "||0").apply();
                                        result = "done"; // no Android build: nothing to update to
                                    }
                                } catch (Exception ignored) {
                                }
                                synchronized (UPDATE_MEM) {
                                    if ("done".equals(result) || hadOld) UPDATE_MEM.remove(repo);
                                    else UPDATE_MEM.put(repo, "unknown");
                                }
                            }
                        }, "port-update").start();
                    }
                }
            }
            o.put("status", status);
            o.put("tag", tag);
        } catch (Exception ignored) {
        }
        return o.toString();
    }

    private static JSONObject fetchJson(String address) {
        HttpURLConnection c = null;
        try {
            c = (HttpURLConnection) new URL(address).openConnection();
            c.setConnectTimeout(8000);
            c.setReadTimeout(8000);
            c.setRequestProperty("Accept", "application/vnd.github+json");
            c.setRequestProperty("User-Agent", "GLTThor-ports");
            if (c.getResponseCode() != 200) return null;
            InputStream in = c.getInputStream();
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[8192];
            int n;
            while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
            in.close();
            String text = out.toString("UTF-8").trim();
            if (text.startsWith("[")) return new JSONObject().put("list", new JSONArray(text)); // a list comes back as {list: [...]}
            return new JSONObject(text);
        } catch (Exception e) {
            return null;
        } finally {
            if (c != null) c.disconnect();
        }
    }
}
