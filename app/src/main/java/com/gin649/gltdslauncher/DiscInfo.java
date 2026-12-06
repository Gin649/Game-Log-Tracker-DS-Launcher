package com.gin649.gltdslauncher;

import android.content.Context;

import org.json.JSONObject;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.util.Locale;

/**
 * Remembers what DiscId read from each disc image (its game ID and RetroAchievements hash), so a disc is only read
 * once: a CHD has to go through chdman, which takes a moment. Kept in the app's files as disc-info.json, keyed by the
 * file's path, size and date, so a changed file is read again.
 */
final class DiscInfo {

    private DiscInfo() {}

    private static final String FILE = "disc-info.json";
    private static final int MAX_ENTRIES = 5000;
    private static final Object LOCK = new Object();
    private static JSONObject cache;
    private static File store;

    static void init(Context ctx) {
        Context app = ctx.getApplicationContext();
        File chd = new File(app.getApplicationInfo().nativeLibraryDir, "libchdman.so");
        DiscId.chdman = chd.isFile() ? chd : null;
        File tmp = new File(app.getCacheDir(), "discid");
        if (tmp.isDirectory() || tmp.mkdirs()) DiscId.tmpDir = tmp;
        synchronized (LOCK) {
            store = new File(app.getFilesDir(), FILE);
        }
    }

    /** True for the image files DiscId can read. */
    static boolean isDiscFile(File f) {
        String n = f.getName().toLowerCase(Locale.ROOT);
        return n.endsWith(".iso") || n.endsWith(".bin") || n.endsWith(".img") || n.endsWith(".cue") || n.endsWith(".chd")
                || n.endsWith(".cso") || n.endsWith(".m3u") || n.endsWith(".pbp");
    }

    /** The game's ID (SLUS-20062, ULUS10041) for a PS1, PS2 or PSP disc in this ROM folder, or "". */
    static String gameId(File f, String folder) {
        String sys = DiscId.systemOf(folder);
        if (sys.isEmpty() || f == null || !f.isFile() || !isDiscFile(f)) return "";
        String hit = get(f, "id");
        if (hit != null) return hit;
        String v = DiscId.gameId(f, sys);
        put(f, "id", v);
        return v;
    }

    /** RetroAchievements' hash of a PS1, PS2 or PSP disc in this ROM folder, or "". */
    static String raHash(File f, String folder) {
        String sys = DiscId.systemOf(folder);
        if (sys.isEmpty() || f == null || !f.isFile() || !isDiscFile(f)) return "";
        String hit = get(f, "ra");
        if (hit != null) return hit;
        String v = DiscId.raHash(f, sys);
        put(f, "ra", v);
        return v;
    }

    private static String key(File f) {
        return f.getPath() + '|' + f.length() + '|' + f.lastModified();
    }

    private static JSONObject load() {
        if (cache != null) return cache;
        cache = new JSONObject();
        if (store != null && store.isFile()) {
            try (FileInputStream in = new FileInputStream(store)) {
                cache = new JSONObject(new String(DiscId.readAll(in), "UTF-8"));
            } catch (Exception ignored) {
                // a damaged file just means the discs are read again
            }
        }
        return cache;
    }

    private static String get(File f, String field) {
        synchronized (LOCK) {
            JSONObject e = load().optJSONObject(key(f));
            // an empty answer is only trusted when chdman was there to try (a CHD read without it says nothing)
            if (e == null || !e.has(field)) return null;
            String v = e.optString(field);
            if (v.isEmpty() && f.getName().toLowerCase(Locale.ROOT).endsWith(".chd") && DiscId.chdman == null) return null;
            return v;
        }
    }

    private static void put(File f, String field, String value) {
        synchronized (LOCK) {
            JSONObject all = load();
            try {
                String k = key(f);
                JSONObject e = all.optJSONObject(k);
                if (e == null) {
                    if (all.length() >= MAX_ENTRIES) {
                        cache = all = new JSONObject(); // simplest way to keep it small; everything is read again as needed
                    }
                    e = new JSONObject();
                    all.put(k, e);
                }
                e.put(field, value);
                if (store == null) return;
                File tmp = new File(store.getPath() + ".tmp");
                try (FileOutputStream out = new FileOutputStream(tmp)) {
                    out.write(all.toString().getBytes("UTF-8"));
                }
                if (!tmp.renameTo(store)) tmp.delete();
            } catch (Exception ignored) {
            }
        }
    }
}
