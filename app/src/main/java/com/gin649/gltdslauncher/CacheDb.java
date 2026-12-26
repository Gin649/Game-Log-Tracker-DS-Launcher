package com.gin649.gltdslauncher;

import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.database.sqlite.SQLiteOpenHelper;

import java.util.ArrayList;
import java.util.List;

/**
 * The tracker's rebuildable caches (one entry per game for hours, achievements, game info and so on) in one small
 * database in the app's private storage, instead of one file each. A library of thousands of games would otherwise mean
 * tens of thousands of files in shared storage, which is slow to open and to list. Anything here can be fetched again,
 * so losing it on uninstall costs nothing. Your own data (backlog, guides, notes, settings) stays as files.
 */
final class CacheDb extends SQLiteOpenHelper {

    /** Names (after the "priv:" or "shared:" part) that belong here. */
    private static final String[] PREFIXES = {
            "ra-hours:", "ra-gameinfo:", "ra-ach:", "ra-snap:", "ra-playtime-stats:", "ra-dash:", "ra-gamelist:",
            "ra-gamelist-h:", "ra-gamelist-all:", "ra-hashes2:", "ra-claims", "backlog-points", "ss-info:", "ss-info3:",
            "igdb-info4:", "rating-mix1:", "clubs:", "ra-consoles-supported", "guide-archive-index:",
            "rapatches-tree-cache-v4", "social-cache:", "cheatsauto:", "ports-catalog:", "cart-miss5:",
    };

    /** Names earlier versions used and nothing reads any more. What is left of them is thrown away. */
    private static final String[] OLD_PREFIXES = {
            "boxcand:", "boxcand2:", "boxcand3:", "igdb-info2:", "igdb-info3:", "rating-avg:", "rating-igdb:", "rating-igdb2:",
            "rawg-desc:", "ss-info2:", "ra-hashes:", "cart-miss:", "cart-miss2:", "cart-miss3:", "cart-miss4:",
    };

    /**
     * Lookups that are never used once they are a week old (the game is asked about again instead), so ones left from
     * games you haven't opened for a month only take up room. Playtimes and the rest stay whatever their age.
     */
    private static final String[] SHORT_LIVED = {"ra-ach:", "ra-gameinfo:", "ra-gamelist:", "ra-gamelist-h:", "ra-gamelist-all:"};
    private static final long SHORT_LIVED_MS = 30L * 24 * 60 * 60 * 1000;

    /** 2: the newest entries are found through an index (see preloadInto). */
    private static final int VERSION = 2;

    private static CacheDb instance;

    private CacheDb(Context ctx) {
        super(ctx.getApplicationContext(), "gltcache.db", null, VERSION);
    }

    static synchronized CacheDb get(Context ctx) {
        if (instance == null) instance = new CacheDb(ctx);
        return instance;
    }

    /** True for a stored name ("priv:ra-hours:...") that is kept in the database. */
    static boolean isCache(String name) {
        return startsWithAny(name, PREFIXES);
    }

    /** True for a stored name left by an earlier version that nothing reads any more. */
    static boolean isOld(String name) {
        return startsWithAny(name, OLD_PREFIXES);
    }

    private static boolean startsWithAny(String name, String[] prefixes) {
        if (name == null) return false;
        String n = name.startsWith("priv:") ? name.substring(5) : name.startsWith("shared:") ? name.substring(7) : name;
        for (String p : prefixes) {
            if (n.startsWith(p)) return true;
        }
        return false;
    }

    @Override
    public void onCreate(SQLiteDatabase db) {
        db.execSQL("CREATE TABLE kv (name TEXT PRIMARY KEY, value TEXT NOT NULL, ts INTEGER NOT NULL)");
        addIndex(db);
    }

    @Override
    public void onUpgrade(SQLiteDatabase db, int oldV, int newV) {
        try {
            for (String p : OLD_PREFIXES) {
                db.execSQL("DELETE FROM kv WHERE name LIKE 'priv:" + p + "%' OR name LIKE '" + p + "%'");
            }
            dropShortLived(db);
        } catch (Exception ignored) {
            // only tidying: what is left does no harm
        }
        addIndex(db);
    }

    /**
     * The entries by date, with the size of each. The start-up read picks by both, and without this it had to go
     * through every saved entry, big ones included, each time.
     */
    private static void addIndex(SQLiteDatabase db) {
        try {
            db.execSQL("CREATE INDEX IF NOT EXISTS kv_newest ON kv (ts DESC, length(value))");
        } catch (Exception ignored) {
            // the read still works without it, only slower
        }
    }

    private static void dropShortLived(SQLiteDatabase db) {
        StringBuilder names = new StringBuilder();
        for (String p : SHORT_LIVED) {
            if (names.length() > 0) names.append(" OR ");
            names.append("name LIKE 'priv:").append(p).append("%'");
        }
        db.execSQL("DELETE FROM kv WHERE ts < " + (System.currentTimeMillis() - SHORT_LIVED_MS) + " AND (" + names + ")");
    }

    /** Throws away lookups too old to be used, in the background once the app has settled. */
    static void tidySoon(Context ctx) {
        final Context app = ctx.getApplicationContext();
        Thread t = new Thread(new Runnable() {
            @Override
            public void run() {
                try {
                    Thread.sleep(45000);
                    dropShortLived(get(app).getWritableDatabase());
                } catch (Exception ignored) {
                }
            }
        }, "cache-tidy");
        t.setPriority(Thread.MIN_PRIORITY);
        t.start();
    }

    String read(String name) {
        Cursor c = null;
        try {
            c = getReadableDatabase().rawQuery("SELECT value FROM kv WHERE name = ?", new String[]{name});
            return c.moveToFirst() ? c.getString(0) : null;
        } catch (Exception e) {
            return readInPieces(name); // Android hands over at most 2 MB of a row at a time
        } finally {
            if (c != null) c.close();
        }
    }

    private static final int PIECE = 400000;

    /** A value too big to be read in one go (the full game list of a large console), put together from parts. */
    private String readInPieces(String name) {
        StringBuilder out = new StringBuilder();
        try {
            for (int from = 1; ; from += PIECE) {
                Cursor c = getReadableDatabase().rawQuery("SELECT substr(value, " + from + ", " + PIECE + ") FROM kv WHERE name = ?",
                        new String[]{name});
                try {
                    if (!c.moveToFirst()) return null;
                    String part = c.getString(0);
                    if (part == null || part.isEmpty()) break;
                    out.append(part);
                } finally {
                    c.close();
                }
            }
        } catch (Exception e) {
            return null;
        }
        return out.length() == 0 ? null : out.toString();
    }

    boolean write(String name, String value) {
        try {
            ContentValues v = new ContentValues();
            v.put("name", name);
            v.put("value", value);
            v.put("ts", System.currentTimeMillis());
            getWritableDatabase().insertWithOnConflict("kv", null, v, SQLiteDatabase.CONFLICT_REPLACE);
            return true;
        } catch (Exception e) {
            return false;
        }
    }

    boolean remove(String name) {
        try {
            getWritableDatabase().delete("kv", "name = ?", new String[]{name});
            return true;
        } catch (Exception e) {
            return false;
        }
    }

    List<String> names(String prefix) {
        List<String> out = new ArrayList<String>();
        Cursor c = null;
        try {
            c = getReadableDatabase().rawQuery("SELECT name FROM kv", null);
            while (c.moveToNext()) {
                String n = c.getString(0);
                if (n.startsWith(prefix)) out.add(n);
            }
        } catch (Exception ignored) {
        } finally {
            if (c != null) c.close();
        }
        return out;
    }

    /** The most recently written entries, newest first, until about maxTotal characters. */
    void preloadInto(StringBuilder out, int maxEach, int maxTotal) {
        Cursor c = null;
        try {
            // the size is checked by the database, so large entries are never read here at all (they are read on
            // their own when the page asks for them). The condition and the order match the kv_newest index, so only the
            // entries that are wanted are looked at.
            c = getReadableDatabase().rawQuery("SELECT name, value FROM kv WHERE length(value) <= " + maxEach
                    + " ORDER BY ts DESC", null);
            int total = 0;
            while (c.moveToNext()) {
                String v = c.getString(1);
                if (v.length() > maxEach) continue;
                String n = c.getString(0);
                if (hasSeparator(n) || hasSeparator(v)) continue;
                total += v.length();
                if (total > maxTotal) break;
                out.append(n).append('\u0001').append(v).append('\u0002');
            }
        } catch (Exception ignored) {
        } finally {
            if (c != null) c.close();
        }
    }

    static boolean hasSeparator(String s) {
        return s.indexOf('\u0001') >= 0 || s.indexOf('\u0002') >= 0;
    }

    /** Puts many entries in at once (used to move the old cache files in). */
    boolean writeAll(List<String[]> rows) {
        SQLiteDatabase db;
        try {
            db = getWritableDatabase();
        } catch (Exception e) {
            return false;
        }
        db.beginTransaction();
        try {
            long now = System.currentTimeMillis();
            for (String[] r : rows) {
                ContentValues v = new ContentValues();
                v.put("name", r[0]);
                v.put("value", r[1]);
                v.put("ts", now);
                db.insertWithOnConflict("kv", null, v, SQLiteDatabase.CONFLICT_IGNORE);
            }
            db.setTransactionSuccessful();
            return true;
        } catch (Exception ignored) {
            return false;
        } finally {
            db.endTransaction();
        }
    }
}
