package com.gin649.gltdslauncher;

import android.content.Context;
import android.content.SharedPreferences;

/**
 * Time spent in games that aren't on RetroAchievements (which keeps its own playtime for the rest).
 * Counted while the game is on screen, stored on the device only, keyed by the game's system folder and ROM path.
 *
 * The running game's time is added up in memory and saved once a minute and when the game closes. Saving writes the
 * whole list of games again, which used to happen at every check (every 2.5 seconds) for as long as you played.
 */
final class Playtime {

    private Playtime() {}

    private static final long SAVE_EVERY_MS = 60 * 1000;
    // time counted for the running game that isn't in the file yet
    private static String waitingKey;
    private static long waitingMs;

    // The session being counted, kept in the same file as the times. If Android closes the tracker while a game runs,
    // the next start reads it back and adds what wasn't counted (see ArtWatch.recover). It is saved together with the
    // game's time, so the two always agree on how much of the session is in there.
    private static final String SESSION = " session"; // a text among the times, so backups leave it out
    private static String sessKey, sessPkg;
    private static long sessStart, sessMs;

    static final class Session {
        String key, pkg;
        long start;   // when the game was started
        long counted; // how much of it is in the game's time already
    }

    private static String sessionText() {
        try {
            return new org.json.JSONObject().put("k", sessKey).put("p", sessPkg).put("s", sessStart).put("c", sessMs).toString();
        } catch (Exception e) {
            return "";
        }
    }

    /** Time added under this key belongs to this session from now on. */
    static synchronized void beginSession(Context c, String key, String pkg, long start, long counted) {
        flush(c);
        sessKey = key;
        sessPkg = pkg;
        sessStart = start;
        sessMs = counted;
        p(c).edit().putString(SESSION, sessionText()).apply();
    }

    static synchronized void endSession(Context c) {
        flush(c);
        sessKey = null;
        p(c).edit().remove(SESSION).apply();
    }

    /** The last session, when it hasn't been closed off yet; null otherwise. */
    static synchronized Session session(Context c) {
        flush(c);
        try {
            String t = p(c).getString(SESSION, "");
            if (t == null || t.isEmpty()) return null;
            org.json.JSONObject o = new org.json.JSONObject(t);
            Session s = new Session();
            s.key = o.getString("k");
            s.pkg = o.getString("p");
            s.start = o.getLong("s");
            s.counted = o.getLong("c");
            return s;
        } catch (Exception e) {
            return null;
        }
    }

    /** Raises a time to at least this much. True when that changed it. */
    static synchronized boolean atLeast(Context c, String key, long ms) {
        flush(c);
        SharedPreferences sp = p(c);
        if (ms <= sp.getLong(key, 0L) + 5000) return false;
        sp.edit().putLong(key, ms).apply();
        return true;
    }

    private static SharedPreferences p(Context c) {
        return c.getSharedPreferences("gltplaytime", Context.MODE_PRIVATE);
    }

    /**
     * Where a game's time is kept. The "(Disc 1)" tag is left out, so a multi-disc game keeps one total whether it is
     * started from a disc or from its playlist. Time saved under the older name, with the tag, is moved over.
     */
    static synchronized String key(Context c, RomIndex.Rom rom) {
        String old = rom.sys.folder + "/" + rom.rel;
        String key = rom.sys.folder + "/" + RomIndex.discGame(rom.rel);
        if (!old.equals(key)) {
            SharedPreferences sp = p(c);
            long before = sp.getLong(old, 0L);
            if (before > 0) sp.edit().putLong(key, sp.getLong(key, 0L) + before).remove(old).apply();
        }
        return key;
    }

    /** Every game's time in milliseconds, as a JSON object, for the backup file. */
    static synchronized String exportJson(Context c) {
        flush(c);
        org.json.JSONObject o = new org.json.JSONObject();
        try {
            for (java.util.Map.Entry<String, ?> e : p(c).getAll().entrySet()) {
                if (e.getValue() instanceof Long) o.put(e.getKey(), ((Long) e.getValue()).longValue());
            }
        } catch (Exception ignored) {
        }
        return o.toString();
    }

    /** Puts times from a backup back. A game keeps whichever is longer, the time here or the one in the backup. */
    static synchronized boolean importJson(Context c, String json) {
        flush(c);
        try {
            org.json.JSONObject o = new org.json.JSONObject(json);
            SharedPreferences sp = p(c);
            SharedPreferences.Editor ed = sp.edit();
            java.util.Iterator<String> it = o.keys();
            while (it.hasNext()) {
                String k = it.next();
                long ms = o.optLong(k, 0L);
                if (k.isEmpty() || ms <= sp.getLong(k, 0L)) continue;
                ed.putLong(k, ms);
            }
            ed.apply();
            return true;
        } catch (Exception e) {
            return false;
        }
    }

    static synchronized void add(Context c, String key, long ms) {
        if (key == null || key.isEmpty() || ms <= 0) return;
        if (!key.equals(waitingKey)) flush(c);
        waitingKey = key;
        waitingMs += ms;
        if (key.equals(sessKey)) sessMs += ms;
        if (waitingMs >= SAVE_EVERY_MS) flush(c);
    }

    /** Saves the time counted since the last save. Does nothing when there is none. */
    static synchronized void flush(Context c) {
        String key = waitingKey;
        long ms = waitingMs;
        waitingKey = null;
        waitingMs = 0;
        if (key == null || ms <= 0) return;
        SharedPreferences sp = p(c);
        SharedPreferences.Editor ed = sp.edit().putLong(key, sp.getLong(key, 0L) + ms);
        if (key.equals(sessKey)) ed.putString(SESSION, sessionText());
        ed.apply();
    }

    /** Seconds played so far, the running game's unsaved time included. */
    static synchronized long seconds(Context c, String key) {
        long ms = p(c).getLong(key, 0L);
        if (key != null && key.equals(waitingKey)) ms += waitingMs;
        return ms / 1000;
    }
}
