package com.gin649.gltdslauncher;

import android.content.Context;
import android.os.Environment;
import android.os.StatFs;

import com.hierynomus.msdtyp.AccessMask;
import com.hierynomus.msfscc.FileAttributes;
import com.hierynomus.msfscc.fileinformation.FileIdBothDirectoryInformation;
import com.hierynomus.mssmb2.SMB2CreateDisposition;
import com.hierynomus.mssmb2.SMB2ShareAccess;
import com.hierynomus.smbj.SMBClient;
import com.hierynomus.smbj.SmbConfig;
import com.hierynomus.smbj.auth.AuthenticationContext;
import com.hierynomus.smbj.connection.Connection;
import com.hierynomus.smbj.session.Session;
import com.hierynomus.smbj.share.DiskShare;
import com.hierynomus.smbj.share.Share;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.ByteArrayOutputStream;
import java.io.Closeable;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.EnumSet;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

/**
 * Get from PC: copies a game that isn't on this device from a shared folder on the user's PC (or Mac or NAS) over
 * Wi-Fi. The app keeps a list of the file names in each system folder on the PC (names only, never the games), so a
 * game profile can tell straight away whether the PC has the game. Nothing here does anything until a PC is set up
 * in Launcher settings.
 */
final class PcRoms {

    private PcRoms() {}

    static final String K_HOST = "pcHost";
    static final String K_SHARE = "pcShare";
    static final String K_USER = "pcUser";
    static final String K_PASS = "pcPass";
    /** Folders the user matched to a system by hand: {"PC folder name": "snes"}, or "" for "not a system folder". */
    static final String K_MAP = "pcFolderMap";

    private static final String INDEX_FILE = "pc_index.json";
    private static final int INDEX_VERSION = 3;
    private static final long REFRESH_EVERY_MS = 24L * 60 * 60 * 1000;
    private static final long LIVE_RECHECK_MS = 15L * 1000;

    private static final ExecutorService BG = Executors.newSingleThreadExecutor();
    private static final ExecutorService COPY = Executors.newSingleThreadExecutor();
    private static final Object SCAN_LOCK = new Object();

    // ---------------------------------------------------------------------------------------------------------------
    // Settings

    static boolean setUp(Context c) {
        return !Prefs.get(c, K_HOST, "").isEmpty() && !Prefs.get(c, K_SHARE, "").isEmpty()
                && !Prefs.get(c, K_USER, "").isEmpty() && !Prefs.get(c, K_PASS, "").isEmpty();
    }

    static void save(Context c, String host, String share, String user, String pass) {
        Prefs.put(c, K_HOST, cleanHost(host));
        Prefs.put(c, K_SHARE, cleanShare(share));
        Prefs.put(c, K_USER, user.trim());
        if (pass != null && !pass.isEmpty()) Prefs.put(c, K_PASS, PcSecret.lock(pass));
    }

    /** Forgets the PC and its file list. */
    static void forget(Context c) {
        Prefs.remove(c, K_HOST);
        Prefs.remove(c, K_SHARE);
        Prefs.remove(c, K_USER);
        Prefs.remove(c, K_PASS);
        Prefs.remove(c, K_MAP);
        index = null;
        new File(c.getFilesDir(), INDEX_FILE).delete();
    }

    /**
     * Just the PC's address, whatever was typed around it: "\\\\192.168.1.20\\ROMs", "smb://192.168.1.20/" and
     * "192.168.1.20" all give 192.168.1.20.
     */
    static String cleanHost(String s) {
        String t = s == null ? "" : s.trim().replace('\\', '/');
        if (t.toLowerCase(Locale.ROOT).startsWith("smb:")) t = t.substring(4);
        while (t.startsWith("/")) t = t.substring(1);
        int slash = t.indexOf('/');
        if (slash >= 0) t = t.substring(0, slash);
        return t.trim();
    }

    private static String cleanShare(String s) {
        String t = s == null ? "" : s.trim().replace('\\', '/');
        while (t.startsWith("/")) t = t.substring(1);
        while (t.endsWith("/")) t = t.substring(0, t.length() - 1);
        return t;
    }

    static JSONObject folderMap(Context c) {
        try {
            return new JSONObject(Prefs.get(c, K_MAP, "{}"));
        } catch (Exception e) {
            return new JSONObject();
        }
    }

    /** Matches a PC folder to a system by hand ("" for not a system folder). */
    static void setFolder(Context c, String folder, String base) {
        try {
            JSONObject m = folderMap(c);
            m.put(folder, base == null ? "" : base);
            Prefs.put(c, K_MAP, m.toString());
            LIVE_CHECKED.clear(); // the folder's files haven't been read yet: the next lookup reads the PC again
            Index idx = index(c);
            if (idx != null) {
                for (Folder f : idx.folders) {
                    if (f.name.equals(folder)) f.base = base == null ? "" : base;
                }
                saveIndex(c, idx); // so the change holds after a restart even if the PC can't be read now
            }
        } catch (Exception ignored) {
        }
    }

    /** The built-in system a PC folder holds ("Super Nintendo" gives "snes"), or "" when it isn't known. */
    static String baseFor(Context c, SystemMap map, String folderName) {
        JSONObject m = folderMap(c);
        if (m.has(folderName)) return m.optString(folderName, "");
        if (map == null) return "";
        String sys = map.systemForName(folderName);
        return sys == null ? "" : map.baseOf(sys);
    }

    // ---------------------------------------------------------------------------------------------------------------
    // The saved list of files on the PC

    static final class Folder {
        String name;
        String base = "";
    }

    static final class Entry {
        String folder;  // the system folder on the PC it is in
        String rel;     // its path inside that folder, with / between folders
        long size;      // for disc 1 of a multi-disc game: all its discs together
        int discs = 1;
    }

    static final class Index {
        long at;
        final List<Folder> folders = new ArrayList<Folder>();
        final List<Entry> files = new ArrayList<Entry>();
    }

    private static volatile Index index;
    // when each game (console and title) last had its system's folders read again because it wasn't found
    private static final Map<String, Long> LIVE_CHECKED = new java.util.concurrent.ConcurrentHashMap<String, Long>();

    static synchronized Index index(Context c) {
        if (index != null) return index;
        File f = new File(c.getFilesDir(), INDEX_FILE);
        if (!f.isFile()) return null;
        try {
            JSONObject o = new JSONObject(readAll(new FileInputStream(f)));
            Index idx = new Index();
            // a list made by an older build (one that listed playlists) is read again from the PC
            idx.at = o.optInt("v") < INDEX_VERSION ? 0 : o.optLong("at");
            JSONArray fo = o.optJSONArray("folders");
            for (int i = 0; fo != null && i < fo.length(); i++) {
                JSONArray a = fo.getJSONArray(i);
                Folder x = new Folder();
                x.name = a.getString(0);
                x.base = a.optString(1, "");
                idx.folders.add(x);
            }
            JSONArray fi = o.optJSONArray("files");
            for (int i = 0; fi != null && i < fi.length(); i++) {
                JSONArray a = fi.getJSONArray(i);
                Entry e = new Entry();
                e.folder = a.getString(0);
                e.rel = a.getString(1);
                e.size = a.optLong(2);
                e.discs = Math.max(1, a.optInt(3, 1));
                idx.files.add(e);
            }
            index = idx;
            return idx;
        } catch (Exception e) {
            return null;
        }
    }

    private static void saveIndex(Context c, Index idx) {
        try {
            JSONObject o = new JSONObject();
            o.put("v", INDEX_VERSION);
            o.put("at", idx.at);
            JSONArray fo = new JSONArray();
            for (Folder f : idx.folders) fo.put(new JSONArray().put(f.name).put(f.base));
            o.put("folders", fo);
            JSONArray fi = new JSONArray();
            for (Entry e : idx.files) fi.put(new JSONArray().put(e.folder).put(e.rel).put(e.size).put(e.discs));
            o.put("files", fi);
            File f = new File(c.getFilesDir(), INDEX_FILE);
            File tmp = new File(c.getFilesDir(), INDEX_FILE + ".tmp");
            FileOutputStream out = new FileOutputStream(tmp);
            try {
                out.write(o.toString().getBytes(StandardCharsets.UTF_8));
            } finally {
                out.close();
            }
            if (!tmp.renameTo(f)) {
                f.delete();
                tmp.renameTo(f);
            }
        } catch (Exception ignored) {
        }
        index = idx;
    }

    /** "Last updated today, 3:12 PM · 4,812 files", or empty when there is no list yet. */
    static String summary(Context c) {
        Index idx = index(c);
        if (idx == null) return "";
        java.text.DateFormat df = android.text.format.DateUtils.isToday(idx.at)
                ? java.text.DateFormat.getTimeInstance(java.text.DateFormat.SHORT)
                : java.text.DateFormat.getDateTimeInstance(java.text.DateFormat.MEDIUM, java.text.DateFormat.SHORT);
        String when = (android.text.format.DateUtils.isToday(idx.at) ? "today, " : "") + df.format(new java.util.Date(idx.at));
        return "Last updated " + when + " · " + String.format(Locale.getDefault(), "%,d", idx.files.size()) + " files";
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Talking to the PC

    static final class Conn implements Closeable {
        SMBClient client;
        Connection conn;
        Session session;
        DiskShare share;
        String root = ""; // a folder inside the share, with \ between folders, or empty

        String path(String rel) {
            String r = rel.replace('/', '\\');
            if (root.isEmpty()) return r;
            return r.isEmpty() ? root : root + "\\" + r;
        }

        @Override
        public void close() {
            try {
                if (share != null) share.close();
            } catch (Exception ignored) {
            }
            try {
                if (session != null) session.close();
            } catch (Exception ignored) {
            }
            try {
                if (conn != null) conn.close();
            } catch (Exception ignored) {
            }
            try {
                if (client != null) client.close();
            } catch (Exception ignored) {
            }
        }
    }

    static Conn open(Context c) throws Exception {
        return open(Prefs.get(c, K_HOST, ""), Prefs.get(c, K_SHARE, ""), Prefs.get(c, K_USER, ""),
                PcSecret.unlock(Prefs.get(c, K_PASS, "")));
    }

    static Conn open(String host, String shareField, String user, String pass) throws Exception {
        String sf = cleanShare(shareField);
        host = cleanHost(host);
        if (host.isEmpty() || sf.isEmpty()) throw new IllegalArgumentException("missing");
        String shareName = sf;
        String root = "";
        int slash = sf.indexOf('/');
        if (slash > 0) {
            shareName = sf.substring(0, slash);
            root = sf.substring(slash + 1).replace('/', '\\');
        }
        String domain = "";
        String name = user.trim();
        int bs = name.indexOf('\\');
        if (bs > 0) {
            domain = name.substring(0, bs);
            name = name.substring(bs + 1);
        }
        SmbConfig cfg = SmbConfig.builder()
                .withTimeout(20, TimeUnit.SECONDS)
                .withSoTimeout(30, TimeUnit.SECONDS)
                .build();
        Conn c = new Conn();
        try {
            c.client = new SMBClient(cfg);
            c.conn = c.client.connect(host);
            c.session = c.conn.authenticate(new AuthenticationContext(name, pass.toCharArray(), domain));
            Share s = c.session.connectShare(shareName);
            if (!(s instanceof DiskShare)) throw new IllegalStateException("not a folder");
            c.share = (DiskShare) s;
            c.root = root;
            if (!root.isEmpty() && !c.share.folderExists(root)) throw new IllegalStateException("STATUS_OBJECT_NAME_NOT_FOUND");
            return c;
        } catch (Exception e) {
            c.close();
            throw e;
        }
    }

    /** A message a person can act on, for anything that went wrong reaching the PC. */
    static String explain(Throwable e) {
        Throwable root = e;
        while (root.getCause() != null && root.getCause() != root) root = root.getCause();
        String detail = "\n(" + root.getClass().getSimpleName() + (root.getMessage() == null ? "" : ": " + root.getMessage()) + ")";
        if (detail.length() > 160) detail = detail.substring(0, 157) + "\u2026)";
        String r = reason(e);
        return r.startsWith("Fill in") ? r : r + detail;
    }

    private static String reason(Throwable e) {
        StringBuilder all = new StringBuilder();
        for (Throwable t = e; t != null; t = t.getCause()) all.append(t.getClass().getSimpleName()).append(' ').append(t.getMessage()).append(' ');
        String s = all.toString();
        if (s.contains("missing")) return "Fill in the PC address and the shared folder.";
        if (s.contains("LOGON_FAILURE") || s.contains("WRONG_PASSWORD")) return "Wrong username or password.";
        if (s.contains("ACCOUNT_RESTRICTION")) return "That Windows account has no password. Shared folders need an account with a password.";
        if (s.contains("BAD_NETWORK_NAME")) return "That PC has no shared folder by that name.";
        if (s.contains("OBJECT_NAME_NOT_FOUND") || s.contains("OBJECT_PATH_NOT_FOUND")) return "That folder isn't inside the shared folder.";
        if (s.contains("ACCESS_DENIED")) return "That account isn't allowed to read the shared folder.";
        if (s.contains("not a folder")) return "That share isn't a folder.";
        if (s.contains("UnknownHost")) return "PC not found. Use its IP address (for example 192.168.1.20).";
        if (s.contains("Timeout") || s.contains("ConnectException") || s.contains("NoRouteToHost") || s.contains("refused"))
            return "PC not found at that address. Is it on, awake and on the same Wi-Fi, with file sharing on?";
        return "Couldn't reach the PC (" + e.getClass().getSimpleName() + ").";
    }

    /** Quick check that something answers on the PC's file sharing port (about a second at most). */
    static boolean reachable(Context c) {
        String host = cleanHost(Prefs.get(c, K_HOST, ""));
        if (host.isEmpty()) return false;
        Socket s = new Socket();
        try {
            s.connect(new InetSocketAddress(host, 445), 1500);
            return true;
        } catch (Exception e) {
            return false;
        } finally {
            try {
                s.close();
            } catch (Exception ignored) {
            }
        }
    }

    private static boolean isDir(FileIdBothDirectoryInformation f) {
        return (f.getFileAttributes() & FileAttributes.FILE_ATTRIBUTE_DIRECTORY.getValue()) != 0;
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Reading the PC's folders

    /** Reads every system folder on the PC and saves the list. Throws when the PC can't be reached. */
    static Index scan(Context ctx) throws Exception {
        synchronized (SCAN_LOCK) {
            Conn c = open(ctx);
            try {
                SystemMap map = Shared.systems();
                Index idx = new Index();
                for (FileIdBothDirectoryInformation f : c.share.list(c.path(""))) {
                    String n = f.getFileName();
                    if (n.equals(".") || n.equals("..") || n.startsWith(".") || n.startsWith("$") || !isDir(f)) continue;
                    Folder fo = new Folder();
                    fo.name = n;
                    fo.base = baseFor(ctx, map, n);
                    idx.folders.add(fo);
                    if (!fo.base.isEmpty()) list(c, n, "", 0, idx.files);
                }
                idx.at = System.currentTimeMillis();
                saveIndex(ctx, idx);
                return idx;
            } finally {
                c.close();
            }
        }
    }

    /**
     * Reads just the PC folders for these systems again and updates the saved list, for a game that wasn't found.
     * A new system folder on the PC isn't in the list yet, so then the whole share is read instead.
     */
    static Index rescanFolders(Context ctx, Index idx, Set<String> bases) throws Exception {
        if (idx == null) return scan(ctx);
        boolean any = false;
        for (Folder f : idx.folders) if (bases.contains(f.base)) any = true;
        if (!any) return scan(ctx);
        synchronized (SCAN_LOCK) {
            Conn c = open(ctx);
            try {
                Index fresh = new Index();
                fresh.at = idx.at;
                fresh.folders.addAll(idx.folders);
                Set<String> again = new HashSet<String>();
                for (Folder f : idx.folders) if (bases.contains(f.base)) again.add(f.name);
                for (Entry e : idx.files) if (!again.contains(e.folder)) fresh.files.add(e);
                for (String name : again) list(c, name, "", 0, fresh.files);
                saveIndex(ctx, fresh);
                return fresh;
            } finally {
                c.close();
            }
        }
    }

    private static void list(Conn c, String folder, String sub, int depth, List<Entry> out) {
        List<FileIdBothDirectoryInformation> items;
        try {
            items = c.share.list(c.path(sub.isEmpty() ? folder : folder + "/" + sub));
        } catch (Exception e) {
            return;
        }
        Set<String> names = new HashSet<String>();
        // every disc of each multi-disc game here, by game name and file type: how many, and their size together
        Map<String, long[]> discSets = new HashMap<String, long[]>();
        for (FileIdBothDirectoryInformation f : items) {
            String n = f.getFileName();
            names.add(n.toLowerCase(Locale.ROOT));
            int d = n.lastIndexOf('.');
            if (d <= 0 || isDir(f)) continue;
            String b = n.substring(0, d);
            if (RomIndex.discNo(b) < 1) continue;
            String key = RomIndex.discGame(b).toLowerCase(Locale.ROOT) + n.substring(d).toLowerCase(Locale.ROOT);
            long[] v = discSets.get(key);
            if (v == null) discSets.put(key, v = new long[2]);
            v[0]++;
            v[1] += f.getEndOfFile();
        }
        for (FileIdBothDirectoryInformation f : items) {
            String n = f.getFileName();
            if (n.equals(".") || n.equals("..") || n.startsWith(".")) continue;
            String rel = sub.isEmpty() ? n : sub + "/" + n;
            if (isDir(f)) {
                if (depth < 2 && !RomIndex.SKIP_DIRS.contains(n.toLowerCase(Locale.ROOT))) list(c, folder, rel, depth + 1, out);
                continue;
            }
            int dot = n.lastIndexOf('.');
            String ext = dot > 0 ? n.substring(dot + 1).toLowerCase(Locale.ROOT) : "";
            String base = dot > 0 ? n.substring(0, dot) : n;
            if (RomIndex.SKIP_EXT.contains(ext) || ext.startsWith("state")) continue;
            if (ext.equals("bin") && names.contains((base + ".cue").toLowerCase(Locale.ROOT))) continue;
            if (ext.equals("raw") && names.contains((base + ".gdi").toLowerCase(Locale.ROOT))) continue;
            // Playlists are left on the PC: the app makes its own on the device when a multi-disc game is played.
            if (ext.equals("m3u")) continue;
            // disc 1 stands for the game, and the other discs come with it
            if (RomIndex.discNo(base) > 1) continue;
            Entry e = new Entry();
            e.folder = folder;
            e.rel = rel;
            e.size = f.getEndOfFile();
            if (RomIndex.discNo(base) == 1) {
                long[] v = discSets.get(RomIndex.discGame(base).toLowerCase(Locale.ROOT) + "." + ext);
                if (v != null && v[0] > 1) {
                    e.discs = (int) v[0];
                    e.size = v[1]; // the .bin tracks of .cue discs aren't counted here; the copy checks space again
                }
            }
            out.add(e);
        }
    }

    /** Refreshes the list in the background when it is more than a day old and the PC answers. */
    static void refreshIfOld(final Context ctx) {
        final Context app = ctx.getApplicationContext();
        BG.execute(new Runnable() {
            @Override
            public void run() {
                if (!setUp(app)) return;
                Index idx = index(app);
                if (idx != null && System.currentTimeMillis() - idx.at < REFRESH_EVERY_MS) return;
                if (!reachable(app)) return;
                try {
                    scan(app);
                } catch (Exception ignored) {
                }
            }
        });
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Finding a game

    /** The matches from the last lookups, by the id the page was given. */
    private static final Map<String, Entry> OFFERED = new java.util.concurrent.ConcurrentHashMap<String, Entry>();
    private static final Map<String, File> OFFERED_DEST = new java.util.concurrent.ConcurrentHashMap<String, File>();
    private static int offerSeq;

    /**
     * Looks for a game on the PC: {state: "off"|"none"|"found"|"nofolder", reachable, matches:[{id, name, size,
     * sizeText, enough}], dest, free, folders:[names]} (folders: the PC folders not matched to any system, for
     * "nofolder").
     */
    static JSONObject find(Context ctx, String title, String console) {
        JSONObject out = new JSONObject();
        try {
            if (!setUp(ctx)) return out.put("state", "off");
            SystemMap map = Shared.systems();
            if (map == null) return out.put("state", "none");
            List<SystemMap.Sys> systems = map.forConsole(console);
            Set<String> bases = new LinkedHashSet<String>();
            for (SystemMap.Sys s : systems) bases.add(map.baseOf(s.folder));
            if (bases.isEmpty()) return out.put("state", "none");

            Index idx = index(ctx);
            boolean reach = false;
            boolean checked = false;
            if (idx == null || idx.at == 0) {
                reach = reachable(ctx);
                checked = true;
                if (!reach && idx == null) return out.put("state", "none");
                if (reach) idx = scan(ctx);
            }
            List<Pick> found = match(ctx, map, idx, bases, title);
            String recheckKey = console + "\n" + title;
            Long lastHere = LIVE_CHECKED.get(recheckKey);
            if (found.isEmpty() && (lastHere == null || System.currentTimeMillis() - lastHere > LIVE_RECHECK_MS)) {
                // the list may be out of date (a game added on the PC since): read this system's folders again, if
                // the PC is on. Only this system's folders, so it's quick, and for each game on its own.
                if (!checked) {
                    reach = reachable(ctx);
                    checked = true;
                }
                if (reach) {
                    LIVE_CHECKED.put(recheckKey, System.currentTimeMillis());
                    try {
                        idx = rescanFolders(ctx, idx, bases);
                        found = match(ctx, map, idx, bases, title);
                    } catch (Exception ignored) {
                    }
                }
            }
            if (found.isEmpty()) {
                boolean hasFolder = false;
                JSONArray loose = new JSONArray();
                for (Folder f : idx.folders) {
                    if (bases.contains(f.base)) hasFolder = true;
                    else if (f.base.isEmpty() && !folderMap(ctx).has(f.name)) loose.put(f.name);
                }
                if (!hasFolder && loose.length() > 0) {
                    out.put("state", "nofolder");
                    out.put("folders", loose);
                    out.put("base", bases.iterator().next());
                    return out;
                }
                return out.put("state", "none");
            }
            if (!checked) reach = reachable(ctx);

            String base = found.get(0).base;
            File dest = destDir(map, systems, base);
            long free = dest == null ? -1 : freeBytes(dest);
            JSONArray arr = new JSONArray();
            for (Pick p : found) {
                String id;
                synchronized (PcRoms.class) {
                    id = "pc" + (++offerSeq);
                }
                OFFERED.put(id, p.entry);
                File d = destDir(map, systems, p.base);
                if (d != null) OFFERED_DEST.put(id, d);
                long need = p.entry.size;
                JSONObject m = new JSONObject();
                m.put("id", id);
                m.put("name", displayName(p.entry));
                m.put("size", need);
                m.put("sizeText", bytes(need));
                m.put("enough", free < 0 || need + 50L * 1024 * 1024 < free);
                arr.put(m);
            }
            out.put("state", "found");
            out.put("reachable", reach);
            out.put("matches", arr);
            out.put("dest", dest == null ? "" : shortPath(dest));
            out.put("free", free < 0 ? "" : bytes(free) + " free " + where(dest));
            return out;
        } catch (Exception e) {
            try {
                return out.put("state", "none");
            } catch (Exception ignored) {
                return out;
            }
        }
    }

    private static final class Pick {
        Entry entry;
        String base;
    }

    private static List<Pick> match(Context ctx, SystemMap map, Index idx, Set<String> bases, String title) {
        Map<String, String> folderBase = new HashMap<String, String>();
        for (Folder f : idx.folders) folderBase.put(f.name, f.base);
        List<RomIndex.Rom> cands = new ArrayList<RomIndex.Rom>();
        Map<RomIndex.Rom, Pick> back = new HashMap<RomIndex.Rom, Pick>();
        for (Entry e : idx.files) {
            String b = folderBase.get(e.folder);
            if (b == null || !bases.contains(b)) continue;
            SystemMap.Sys sys = map.byFolder(b);
            if (sys == null) continue;
            String file = fileName(e.rel);
            int dot = file.lastIndexOf('.');
            String name = dot > 0 ? file.substring(0, dot) : file;
            int rdot = e.rel.lastIndexOf('.');
            String rel = rdot > 0 ? e.rel.substring(0, rdot) : e.rel;
            RomIndex.Rom r = new RomIndex.Rom(sys, new File("/pc-share/" + e.folder + "/" + e.rel), name, rel);
            Pick p = new Pick();
            p.entry = e;
            p.base = b;
            cands.add(r);
            back.put(r, p);
        }
        List<Pick> out = new ArrayList<Pick>();
        for (RomIndex.Rom r : Matcher.matches(cands, titleVariants(title))) out.add(back.get(r));
        return out;
    }

    private static final String[] NUMBER_WORDS = {"zero", "one", "two", "three", "four", "five", "six", "seven", "eight",
            "nine", "ten", "eleven", "twelve"};

    /**
     * Other ways the PC's file may name the game, added to the title (as "a|b|c") for matching. RetroAchievements
     * names "999: Nine Hours, Nine Persons, Nine Doors" while the file is "Nine Hours, Nine Persons, Nine Doors (USA)",
     * so the part after a colon counts on its own when it is long enough, and number words and digits count as the
     * same ("Nine" and "9").
     */
    static String titleVariants(String title) {
        if (title == null) return "";
        java.util.LinkedHashSet<String> all = new java.util.LinkedHashSet<String>();
        for (String t : title.split("\\|")) {
            String n = t.trim();
            if (n.isEmpty()) continue;
            all.add(n);
            int colon = n.indexOf(':');
            if (colon > 0) {
                String after = n.substring(colon + 1).trim();
                if (after.length() >= 10 && after.contains(" ")) all.add(after);
            }
        }
        java.util.List<String> base = new java.util.ArrayList<String>(all);
        for (String n : base) {
            String words = n, digits = n;
            for (int i = 0; i < NUMBER_WORDS.length; i++) {
                digits = digits.replaceAll("(?i)\\b" + NUMBER_WORDS[i] + "\\b", String.valueOf(i));
                if (i > 0) words = words.replaceAll("(?<![\\d.])\\b" + i + "\\b(?![\\d.])", NUMBER_WORDS[i]);
            }
            all.add(digits);
            all.add(words);
        }
        StringBuilder sb = new StringBuilder();
        for (String n : all) {
            if (sb.length() > 0) sb.append('|');
            sb.append(n);
        }
        return sb.toString();
    }

    /** The folder on this device the game goes in: the system's own folder, made if it isn't there yet. */
    private static File destDir(SystemMap map, List<SystemMap.Sys> systems, String base) {
        for (SystemMap.Sys s : systems) {
            if (map.baseOf(s.folder).equals(base) && s.present()) return s.dir();
        }
        SystemMap.Sys s = map.byFolder(base);
        if (s != null && !s.dirs.isEmpty()) return s.dir();
        if (Config.ROMS_ROOT == null || Config.ROMS_ROOT.isEmpty()) return null;
        return new File(Config.ROMS_ROOT, base);
    }

    private static long freeBytes(File dir) {
        File d = dir;
        while (d != null && !d.isDirectory()) d = d.getParentFile();
        if (d == null) return -1;
        try {
            return new StatFs(d.getPath()).getAvailableBytes();
        } catch (Exception e) {
            return -1;
        }
    }

    private static String where(File dir) {
        String internal = Environment.getExternalStorageDirectory().getPath();
        return dir.getPath().startsWith(internal) ? "on internal storage" : "on SD card";
    }

    private static String shortPath(File dir) {
        File p = dir.getParentFile();
        return (p == null ? "" : p.getName() + "/") + dir.getName();
    }

    /** The file name, or for a multi-disc game its name with the number of discs: "Resident Evil (USA) (2 discs)". */
    private static String displayName(Entry e) {
        String n = fileName(e.rel);
        if (e.discs < 2) return n;
        int dot = n.lastIndexOf('.');
        String base = dot > 0 ? n.substring(0, dot) : n;
        return RomIndex.discGame(base) + " (" + e.discs + " discs)";
    }

    private static String fileName(String rel) {
        int s = rel.lastIndexOf('/');
        return s >= 0 ? rel.substring(s + 1) : rel;
    }

    static String bytes(long b) {
        if (b >= 1024L * 1024 * 1024) return String.format(Locale.getDefault(), "%.1f GB", b / (1024.0 * 1024 * 1024));
        if (b >= 1024L * 1024) return String.format(Locale.getDefault(), "%.1f MB", b / (1024.0 * 1024));
        return String.format(Locale.getDefault(), "%d KB", Math.max(1, b / 1024));
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Copying

    private static final class Job {
        volatile boolean running;
        volatile boolean cancel;
        volatile long done;
        volatile long total;
        volatile long started;
        volatile String error = "";
        volatile String path = "";
        String name = "";
    }

    private static volatile Job job;

    /** Starts copying one of the offered matches. False when a copy is already running or the id is unknown. */
    static synchronized boolean startCopy(final Context ctx, String id) {
        if (job != null && job.running) return false;
        final Entry e = OFFERED.get(id);
        final File dest = OFFERED_DEST.get(id);
        if (e == null || dest == null) return false;
        final Job j = new Job();
        j.running = true;
        j.started = System.currentTimeMillis();
        j.name = displayName(e);
        job = j;
        final Context app = ctx.getApplicationContext();
        COPY.execute(new Runnable() {
            @Override
            public void run() {
                List<File> temps = new ArrayList<File>();
                Conn c = null;
                try {
                    c = open(app);
                    // the game's own file first, then any files it needs (a .cue's tracks, a playlist's discs)
                    Map<String, String> files = new LinkedHashMap<String, String>();
                    String dir = e.rel.contains("/") ? e.rel.substring(0, e.rel.lastIndexOf('/')) : "";
                    String main = fileName(e.rel);
                    files.put(e.rel, main);
                    for (String extra : companions(c, e, dir)) {
                        String from = dir.isEmpty() ? extra : dir + "/" + extra;
                        files.put(from, extra);
                    }
                    long total = 0;
                    Map<String, Long> sizes = new HashMap<String, Long>();
                    for (String from : files.keySet()) {
                        long sz = c.share.getFileInformation(c.path(e.folder + "/" + from)).getStandardInformation().getEndOfFile();
                        sizes.put(from, sz);
                        total += sz;
                    }
                    j.total = total;
                    boolean made = !dest.isDirectory();
                    if (made && !dest.mkdirs()) throw new IllegalStateException("nodest");
                    long free = freeBytes(dest);
                    if (free >= 0 && total + 50L * 1024 * 1024 > free) throw new IllegalStateException("nospace");

                    byte[] buf = new byte[1024 * 1024];
                    for (Map.Entry<String, String> f : files.entrySet()) {
                        File target = new File(dest, f.getValue());
                        if (target.isFile() && target.length() == sizes.get(f.getKey())) {
                            j.done += target.length(); // already there (a shared track file, say)
                            continue;
                        }
                        File parent = target.getParentFile();
                        if (parent != null && !parent.isDirectory()) parent.mkdirs();
                        // written under a hidden name, so a half-copied game never shows up in the app
                        File tmp = new File(parent, ".gltpc-" + target.getName());
                        temps.add(tmp);
                        com.hierynomus.smbj.share.File rf = c.share.openFile(c.path(e.folder + "/" + f.getKey()),
                                EnumSet.of(AccessMask.GENERIC_READ), null, SMB2ShareAccess.ALL,
                                SMB2CreateDisposition.FILE_OPEN, null);
                        InputStream in = rf.getInputStream();
                        OutputStream out = new FileOutputStream(tmp);
                        try {
                            int n;
                            while ((n = in.read(buf)) > 0) {
                                if (j.cancel) throw new InterruptedException("cancelled");
                                out.write(buf, 0, n);
                                j.done += n;
                            }
                        } finally {
                            try {
                                out.close();
                            } catch (Exception ignored) {
                            }
                            try {
                                in.close();
                            } catch (Exception ignored) {
                            }
                            try {
                                rf.close();
                            } catch (Exception ignored) {
                            }
                        }
                        if (target.exists()) target.delete();
                        if (!tmp.renameTo(target)) throw new IllegalStateException("rename");
                        temps.remove(tmp);
                    }
                    j.path = new File(dest, main).getPath();
                    // a system folder that is new on this device has to be read in again before its games can start
                    if (made) Shared.reload(app);
                    else Shared.rescan();
                } catch (InterruptedException ie) {
                    j.error = "cancelled";
                } catch (Exception ex) {
                    String s = String.valueOf(ex.getMessage());
                    if (s.contains("nospace")) j.error = "Not enough free space " + where(dest) + ".";
                    else if (s.contains("nodest")) j.error = "Couldn't make the folder " + shortPath(dest) + " on this device.";
                    else j.error = "Copy stopped: " + explain(ex);
                } finally {
                    for (File t : temps) t.delete();
                    if (c != null) c.close();
                    j.running = false;
                }
            }
        });
        return true;
    }

    /**
     * Files a game needs besides its own, as paths next to it: a .cue's or .gdi's track files, and for disc 1 of a
     * multi-disc game the other discs (with their own track files).
     */
    private static List<String> companions(Conn c, Entry e, String dir) {
        List<String> out = new ArrayList<String>();
        String main = fileName(e.rel);
        for (String t : tracks(c, e.folder, e.rel)) if (!out.contains(t)) out.add(t);
        try {
            int dot = main.lastIndexOf('.');
            String base = dot > 0 ? main.substring(0, dot) : main;
            if (RomIndex.discNo(base) == 1) {
                String game = RomIndex.discGame(base).toLowerCase(Locale.ROOT);
                String ext = dot > 0 ? main.substring(dot).toLowerCase(Locale.ROOT) : "";
                for (FileIdBothDirectoryInformation f : c.share.list(c.path(dir.isEmpty() ? e.folder : e.folder + "/" + dir))) {
                    String n = f.getFileName();
                    if (isDir(f) || n.equals(main)) continue;
                    int d2 = n.lastIndexOf('.');
                    String b2 = d2 > 0 ? n.substring(0, d2) : n;
                    String e2 = d2 > 0 ? n.substring(d2).toLowerCase(Locale.ROOT) : "";
                    if (!e2.equals(ext) || RomIndex.discNo(b2) < 2) continue;
                    if (!RomIndex.discGame(b2).toLowerCase(Locale.ROOT).equals(game)) continue;
                    if (!out.contains(n)) out.add(n);
                    for (String t : tracks(c, e.folder, dir.isEmpty() ? n : dir + "/" + n)) if (!out.contains(t)) out.add(t);
                }
            }
        } catch (Exception ignored) {
        }
        return out;
    }

    /** The track files a .cue or .gdi lists, as paths next to it. Empty for any other file. */
    private static List<String> tracks(Conn c, String folder, String rel) {
        List<String> out = new ArrayList<String>();
        String lower = rel.toLowerCase(Locale.ROOT);
        boolean cue = lower.endsWith(".cue");
        if (!cue && !lower.endsWith(".gdi")) return out;
        try {
            String text = readSmall(c, folder + "/" + rel);
            for (String line : text.split("\\r?\\n")) {
                String l = line.trim();
                if (l.isEmpty()) continue;
                if (cue && !l.toUpperCase(Locale.ROOT).startsWith("FILE ")) continue;
                String name = null;
                int q1 = l.indexOf('"');
                int q2 = q1 >= 0 ? l.indexOf('"', q1 + 1) : -1;
                if (q1 >= 0 && q2 > q1) name = l.substring(q1 + 1, q2);
                else {
                    String[] p = l.split("\\s+");
                    if (cue && p.length >= 2) name = p[1];
                    if (!cue && p.length >= 5) name = p[4];
                }
                if (name == null || name.isEmpty() || name.contains("..") || name.startsWith("/") || name.contains(":")) continue;
                name = name.replace('\\', '/');
                if (!out.contains(name)) out.add(name);
            }
        } catch (Exception ignored) {
        }
        return out;
    }

    private static String readSmall(Conn c, String rel) throws Exception {
        com.hierynomus.smbj.share.File rf = c.share.openFile(c.path(rel), EnumSet.of(AccessMask.GENERIC_READ), null,
                SMB2ShareAccess.ALL, SMB2CreateDisposition.FILE_OPEN, null);
        try {
            InputStream in = rf.getInputStream();
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[8192];
            int n;
            while ((n = in.read(buf)) > 0 && out.size() < 256 * 1024) out.write(buf, 0, n);
            in.close();
            return out.toString("UTF-8");
        } finally {
            rf.close();
        }
    }

    /** How the copy is going: {running, done, total, percent, speed, left, error, path, name}. */
    static JSONObject status() {
        JSONObject o = new JSONObject();
        Job j = job;
        try {
            if (j == null) return o.put("running", false);
            o.put("running", j.running);
            o.put("name", j.name);
            o.put("error", j.error);
            o.put("path", j.path);
            long secs = Math.max(1, (System.currentTimeMillis() - j.started) / 1000);
            long speed = j.done / secs;
            o.put("percent", j.total > 0 ? (int) (j.done * 100 / j.total) : 0);
            o.put("progress", bytes(j.done) + " / " + (j.total > 0 ? bytes(j.total) : "?"));
            o.put("speed", speed > 0 ? bytes(speed) + "/s" : "");
            long left = speed > 0 && j.total > j.done ? (j.total - j.done) / speed : -1;
            o.put("left", left < 0 ? "" : left < 60 ? "about " + Math.max(1, left) + " s left" : "about " + ((left + 30) / 60) + " min left");
        } catch (Exception ignored) {
        }
        return o;
    }

    static void cancel() {
        Job j = job;
        if (j != null) j.cancel = true;
    }

    private static String readAll(InputStream in) throws Exception {
        try {
            BufferedReader r = new BufferedReader(new InputStreamReader(in, StandardCharsets.UTF_8));
            StringBuilder sb = new StringBuilder();
            char[] buf = new char[8192];
            int n;
            while ((n = r.read(buf)) > 0) sb.append(buf, 0, n);
            return sb.toString();
        } finally {
            in.close();
        }
    }
}
