package com.gin649.gltdslauncher;

import java.io.File;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;

/** A list of every ROM file in your ROM folders, grouped by system, the preferred folder first. */
final class RomIndex {

    static final class Rom {
        final SystemMap.Sys sys;
        final File file;
        final String name;   // file name without extension
        final String rel;    // path inside the system folder, without extension
        final String norm;   // normalized name used for matching
        final String bareNorm; // the same for "5587 - Chrono Trigger" without its number, or null when there is none
        /** For a multi-disc game with no .m3u: every disc in order (the entry itself is disc 1). Otherwise null. */
        List<File> discs;
        /** The ROM folder this came from, by its place in Config.ROM_FOLDERS (0 is the preferred folder). */
        int rank;

        Rom(SystemMap.Sys sys, File file, String name, String rel) {
            this.sys = sys;
            this.file = file;
            this.name = name;
            this.rel = rel;
            String t = ArcadeNames.applies(sys.folder) ? ArcadeNames.title(name) : null;
            String plain = Matcher.withoutInnerType(name);
            this.norm = Matcher.norm(t != null ? t : plain);
            this.bareNorm = Matcher.bareNorm(plain);
        }
    }

    static final Set<String> SKIP_EXT = new HashSet<String>(Arrays.asList(
            "txt", "xml", "jpg", "jpeg", "png", "gif", "srm", "sav", "bak", "db", "ini", "cfg",
            "nfo", "pdf", "log", "mp4", "mp3", "sub", "dat", "webp", "bmp", "svg", "html", "htm", "url", "json", "md5", "sha1",
            // saves, memory cards and ROM hack patches
            "mcr", "mcd", "ps2", "eep", "sra", "fla", "rtc", "dsv", "ips", "bps", "ups", "ppf", "aps", "xdelta"));
    static final Set<String> SKIP_DIRS = new HashSet<String>(Arrays.asList(
            "media", "images", "manuals", "saves", "states", "downloaded_media", "bios", "videos", "covers", "screenshots"));

    private volatile List<Rom> roms = new ArrayList<Rom>();
    // the same ROMs split up by system, in the order they were scanned, so a lookup needn't walk the whole list
    private volatile java.util.Map<SystemMap.Sys, List<Rom>> bySys = new java.util.LinkedHashMap<SystemMap.Sys, List<Rom>>();
    private volatile boolean ready;
    private volatile String builtFor = "";

    boolean isReady() {
        return ready;
    }

    /** True when the list is of these folders, not of the ones from before the setup was changed. */
    boolean isFor(SystemMap map) {
        return ready && map != null && builtFor.equals(setupKey(map));
    }

    void awaitReady(long maxMillis) {
        long begin = System.currentTimeMillis();
        long end = begin + maxMillis;
        while (!ready && System.currentTimeMillis() < end) {
            try {
                Thread.sleep(100);
            } catch (InterruptedException e) {
                return;
            }
        }
    }

    synchronized void rebuild(SystemMap map) {
        install(map, scanAll(map));
    }

    /** Walks every ROM folder and returns what it found, without touching the list in use. */
    List<Rom> scanAll(SystemMap map) {
        List<Rom> out = new ArrayList<Rom>();
        // the same folder can be reached twice (a single console's folder that is also inside a ROMs folder): scan it once
        Set<String> scanned = new HashSet<String>();
        for (SystemMap.Sys s : map.all) {
            for (int i = 0; i < s.dirs.size(); i++) {
                File d = s.dirs.get(i);
                if (!d.isDirectory()) continue;
                String key;
                try {
                    key = d.getCanonicalPath();
                } catch (Exception e) {
                    key = d.getPath();
                }
                if (!scanned.add(key)) continue;
                int from = out.size();
                scan(s, d, d, 0, out);
                for (int j = from; j < out.size(); j++) out.get(j).rank = s.ranks.get(i);
            }
        }
        return out;
    }

    /** Puts a list of ROMs in use: sorted, grouped by system and by game, then marked ready. */
    synchronized void install(SystemMap map, List<Rom> out) {
        // preferred folder first everywhere, so a lookup that takes the first good match takes the preferred copy
        java.util.Collections.sort(out, new java.util.Comparator<Rom>() {
            @Override
            public int compare(Rom a, Rom b) {
                return a.rank - b.rank;
            }
        });
        java.util.Map<String, List<Rom>> copies = new java.util.HashMap<String, List<Rom>>();
        for (Rom r : out) {
            String k = copyKey(map, r);
            List<Rom> list = copies.get(k);
            if (list == null) {
                list = new ArrayList<Rom>();
                copies.put(k, list);
            }
            list.add(r);
        }
        copiesByKey = copies;
        java.util.Map<SystemMap.Sys, List<Rom>> split = new java.util.LinkedHashMap<SystemMap.Sys, List<Rom>>();
        for (Rom r : out) {
            List<Rom> list = split.get(r.sys);
            if (list == null) {
                list = new ArrayList<Rom>();
                split.put(r.sys, list);
            }
            list.add(r);
        }
        bySys = split;
        roms = out;
        builtFor = setupKey(map);
        ready = true;
    }

    private volatile java.util.Map<String, List<Rom>> copiesByKey = new java.util.HashMap<String, List<Rom>>();

    /**
     * Two files are copies of the same game when they are for the same system and have the same name, whatever
     * folder they are in ("psx" in one ROMs folder and "PS1" in another count as the same system).
     */
    private static String copyKey(SystemMap map, Rom r) {
        return map.baseOf(r.sys.folder) + "|" + r.name.toLowerCase(Locale.ROOT);
    }

    /** Every copy of this ROM's game, this one included, the preferred folder first. */
    List<Rom> copiesOf(Rom r) {
        if (r == null) return new ArrayList<Rom>();
        SystemMap map = Shared.systems();
        List<Rom> list = map == null ? null : copiesByKey.get(copyKey(map, r));
        if (list == null || list.isEmpty()) {
            List<Rom> one = new ArrayList<Rom>();
            one.add(r);
            return one;
        }
        return list;
    }

    /** The copy of this game that Play uses: the one in the preferred folder. */
    Rom preferred(Rom r) {
        List<Rom> list = copiesOf(r);
        return list.isEmpty() ? r : list.get(0);
    }

    /** Every ROM found by the last scan. */
    List<Rom> all() {
        return roms;
    }

    List<Rom> forSystems(List<SystemMap.Sys> systems) {
        List<Rom> out = new ArrayList<Rom>();
        for (java.util.Map.Entry<SystemMap.Sys, List<Rom>> e : bySys.entrySet()) {
            if (systems.contains(e.getKey())) out.addAll(e.getValue());
        }
        return out;
    }

    /** One system's ROMs. */
    List<Rom> forSystem(SystemMap.Sys sys) {
        List<Rom> list = bySys.get(sys);
        return list == null ? new ArrayList<Rom>() : list;
    }

    /** Every ROM in one system folder. */
    List<Rom> inFolder(String folder) {
        List<Rom> out = new ArrayList<Rom>();
        for (java.util.Map.Entry<SystemMap.Sys, List<Rom>> e : bySys.entrySet()) {
            if (e.getKey().folder.equals(folder)) out.addAll(e.getValue());
        }
        return out;
    }

    /** The systems that have ROMs, with how many each has. */
    java.util.Map<SystemMap.Sys, Integer> systemCounts() {
        java.util.Map<SystemMap.Sys, Integer> out = new java.util.LinkedHashMap<SystemMap.Sys, Integer>();
        for (java.util.Map.Entry<SystemMap.Sys, List<Rom>> e : bySys.entrySet()) out.put(e.getKey(), e.getValue().size());
        return out;
    }

    // The list as it was at the end of the last scan, kept in the app's own folder so the next start can use it
    // straight away while the folders are walked again in the background.
    private static final int SAVED_VERSION = 1;
    private static final String SAVED_FILE = "rom-list.bin";

    /** What the list depends on: every system's folders and their order. A different setup means a different value. */
    static String setupKey(SystemMap map) {
        StringBuilder b = new StringBuilder();
        for (SystemMap.Sys s : map.all) {
            b.append(s.folder).append('|');
            for (int i = 0; i < s.dirs.size(); i++) b.append(s.dirs.get(i).getPath()).append('#').append(s.ranks.get(i)).append(';');
            b.append('\n');
        }
        return Integer.toHexString(b.toString().hashCode()) + ":" + b.length();
    }

    /** A short value that changes whenever a file is added, removed or renamed. */
    static int fingerprint(List<Rom> list) {
        int found = 17;
        for (Rom r : list) found = 31 * found + r.file.getPath().hashCode();
        return 31 * found + list.size();
    }

    /** Writes the list. A failed write only means the next start scans before showing ROMs, as it always did. */
    static void save(java.io.File dir, SystemMap map, List<Rom> list, int fingerprint) {
        java.io.File tmp = new java.io.File(dir, SAVED_FILE + ".tmp");
        java.io.DataOutputStream out = null;
        try {
            out = new java.io.DataOutputStream(new java.io.BufferedOutputStream(new java.io.FileOutputStream(tmp), 65536));
            out.writeInt(SAVED_VERSION);
            out.writeUTF(setupKey(map));
            out.writeInt(fingerprint);
            out.writeInt(list.size());
            for (Rom r : list) {
                out.writeUTF(r.sys.folder);
                out.writeUTF(r.file.getPath());
                out.writeUTF(r.name);
                out.writeUTF(r.rel);
                out.writeInt(r.rank);
                int n = r.discs == null ? 0 : r.discs.size();
                out.writeInt(n);
                for (int i = 0; i < n; i++) out.writeUTF(r.discs.get(i).getPath());
            }
            out.close();
            out = null;
            if (!tmp.renameTo(new java.io.File(dir, SAVED_FILE))) tmp.delete();
        } catch (Exception e) {
            tmp.delete();
        } finally {
            if (out != null) try {
                out.close();
            } catch (Exception ignored) {
            }
        }
    }

    /** What load() read back. */
    static final class Saved {
        List<Rom> roms;
        int fingerprint;
    }

    /** Reads the saved list, or null when there is none, it is from another setup, or it can't be read. */
    static Saved load(java.io.File dir, SystemMap map) {
        java.io.File f = new java.io.File(dir, SAVED_FILE);
        if (!f.isFile()) return null;
        java.io.DataInputStream in = null;
        try {
            in = new java.io.DataInputStream(new java.io.BufferedInputStream(new java.io.FileInputStream(f), 65536));
            if (in.readInt() != SAVED_VERSION) return null;
            if (!setupKey(map).equals(in.readUTF())) return null;
            Saved saved = new Saved();
            saved.fingerprint = in.readInt();
            int count = in.readInt();
            if (count < 0 || count > 2000000) return null;
            List<Rom> list = new ArrayList<Rom>(count);
            for (int k = 0; k < count; k++) {
                SystemMap.Sys sys = map.byFolder(in.readUTF());
                File file = new File(in.readUTF());
                String name = in.readUTF();
                String rel = in.readUTF();
                int rank = in.readInt();
                int n = in.readInt();
                if (n < 0 || n > 1000) return null;
                List<File> discs = null;
                if (n > 0) {
                    discs = new ArrayList<File>(n);
                    for (int i = 0; i < n; i++) discs.add(new File(in.readUTF()));
                }
                if (sys == null) return null; // the systems changed: scan instead
                Rom r = new Rom(sys, file, name, rel);
                r.rank = rank;
                r.discs = discs;
                list.add(r);
            }
            saved.roms = list;
            return saved;
        } catch (Exception e) {
            return null; // damaged or cut short: scan instead
        } finally {
            if (in != null) try {
                in.close();
            } catch (Exception ignored) {
            }
        }
    }

    private void scan(SystemMap.Sys s, File root, File dir, int depth, List<Rom> out) {
        File[] files = dir.listFiles();
        if (files == null) return;

        Set<String> m3us = new HashSet<String>(); // game names that have a playlist here
        for (File f : files) {
            String ln = f.getName();
            if (ln.toLowerCase(Locale.ROOT).endsWith(".m3u")) m3us.add(discGame(ln.substring(0, ln.length() - 4)).toLowerCase(Locale.ROOT));
        }
        java.util.Map<String, List<File>> groups = new java.util.TreeMap<String, List<File>>();
        java.util.Map<String, Rom> groupRom = new java.util.HashMap<String, Rom>();

        for (File f : files) {
            String n = f.getName();
            if (n.startsWith(".")) {
                // what a disc patch left behind when the app was closed in the middle of it
                if (DiscPatcher.isLeftover(f)) DiscPatcher.deleteTree(f);
                continue;
            }
            if (f.isDirectory()) {
                if (depth < 2 && !SKIP_DIRS.contains(n.toLowerCase(Locale.ROOT))) {
                    scan(s, root, f, depth + 1, out);
                }
                continue;
            }
            int dot = n.lastIndexOf('.');
            String ext = dot > 0 ? n.substring(dot + 1).toLowerCase(Locale.ROOT) : "";
            String base = dot > 0 ? n.substring(0, dot) : n;
            if (SKIP_EXT.contains(ext) || ext.startsWith("state")) continue;
            if (ext.equals("bin") && new File(dir, base + ".cue").exists()) continue;
            boolean disc = !ext.equals("m3u") && DISC.matcher(base).find();
            String game = discGame(base).toLowerCase(Locale.ROOT);
            if (disc && m3us.contains(game)) continue; // the playlist stands for all of its discs

            String full = f.getPath();
            String rel = full.substring(root.getPath().length() + 1);
            int relDot = rel.lastIndexOf('.');
            if (relDot > 0) rel = rel.substring(0, relDot);
            Rom rom = new Rom(s, f, base, rel);
            if (disc) {
                // no playlist: one entry for the whole game, the first disc, which remembers the others
                String key = game + "." + ext;
                List<File> list = groups.get(key);
                if (list == null) {
                    list = new ArrayList<File>();
                    groups.put(key, list);
                }
                list.add(f);
                continue;
            }
            out.add(rom);
        }

        for (java.util.Map.Entry<String, List<File>> g : groups.entrySet()) {
            List<File> list = g.getValue();
            java.util.Collections.sort(list, new java.util.Comparator<File>() {
                @Override
                public int compare(File a, File b) {
                    int d = discNo(a.getName()) - discNo(b.getName());
                    return d != 0 ? d : a.getName().compareTo(b.getName());
                }
            });
            File first = list.get(0);
            String n = first.getName();
            int dot = n.lastIndexOf('.');
            String base = dot > 0 ? n.substring(0, dot) : n;
            String rel = first.getPath().substring(root.getPath().length() + 1);
            int relDot = rel.lastIndexOf('.');
            if (relDot > 0) rel = rel.substring(0, relDot);
            Rom rom = new Rom(s, first, base, rel);
            if (list.size() > 1) rom.discs = list;
            out.add(rom);
        }
    }

    private static final java.util.regex.Pattern DISC =
            java.util.regex.Pattern.compile("\\s*[\\(\\[](?:disc|disk|cd)\\s*(\\d+)[^\\)\\]]*[\\)\\]]", java.util.regex.Pattern.CASE_INSENSITIVE);

    /** The game's name without its "(Disc 2)" tag. */
    static String discGame(String base) {
        return DISC.matcher(base).replaceAll("").trim();
    }

    static int discNo(String name) {
        java.util.regex.Matcher m = DISC.matcher(name);
        return m.find() ? Integer.parseInt(m.group(1)) : 0;
    }
}
