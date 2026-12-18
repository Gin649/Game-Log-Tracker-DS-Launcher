package com.gin649.gltdslauncher;

import android.content.Context;

import org.json.JSONObject;

import java.io.File;
import java.io.FileInputStream;
import java.io.InputStream;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

/**
 * Whether a game's RetroArch core has the BIOS it can't start without, for a line under Play.
 *
 * Only cores that need one are checked (an optional BIOS isn't worth a warning), and only RetroArch, since standalone
 * emulators keep their BIOS in their own private storage. The files are looked for in RetroArch's system folder (beside
 * the saves folder picked in Save Manager, or RetroArch/system) and in any folder called bios near the top of the
 * storage or beside the ROM folders, which is where many people keep them all. When none of those folders is there,
 * nothing is said: a warning is only given when the app is sure.
 *
 * Cheap on purpose: the folders are found once per app run, each folder's file list is kept until the folder changes,
 * and a file's MD5 is worked out once and kept until the file changes. Only reads.
 */
final class BiosCheck {

    private BiosCheck() {}

    /** A BIOS a core needs: any one of these names will do. MD5s are the good dumps; empty means the name is enough. */
    private static final class Need {
        final String what, core;
        final String[] names;
        final String[] md5s;

        Need(String what, String core, String[] names, String[] md5s) {
            this.what = what;
            this.core = core;
            this.names = names;
            this.md5s = md5s;
        }
    }

    private static final String[] PSX = {"scph5501.bin", "scph5500.bin", "scph5502.bin"};
    private static final String[] PSX_MD5 = {"490f666e1afb15b7362b406ed1cea246", "8dd7d5296a650fac7319bce665a6a53c", "32736f17079d0b2b7024407c39bd3050"};
    private static final String[] SWAN = {"scph5501.bin", "scph1001.bin", "scph7001.bin", "scph101.bin", "scph5500.bin", "scph5502.bin"};
    private static final String[] SWAN_MD5 = {"490f666e1afb15b7362b406ed1cea246", "924e392ed05558ffdb115408c263dccf", "1e68c231d0896b7eadcad1d7d8e76129",
        "6e3735ff4c7dc899ee98981385f6f3d0", "8dd7d5296a650fac7319bce665a6a53c", "32736f17079d0b2b7024407c39bd3050"};
    private static final String[] SEGACD = {"bios_CD_U.bin", "bios_CD_E.bin", "bios_CD_J.bin"};
    private static final String[] SEGACD_MD5 = {"2efd74e3232ff260e371b99f84024f7f", "e66fa1dc5820d254611fdcdba0662372", "278a9397d192149e84e820ac621a8edd"};
    private static final String[] THREEDO = {"panafz10.bin", "panafz1.bin", "goldstar.bin", "panafz10-norsa.bin", "panafz10e-anvil.bin", "sanyotry.bin"};

    /** What the game needs, from its RetroAchievements console and the core it plays in; null when nothing. */
    private static Need needFor(String console, String core, boolean neoGeo) {
        String c = console == null ? "" : console.trim();
        if (core == null) core = "";
        if (c.equals("PlayStation")) {
            if (core.startsWith("mednafen_psx")) return new Need("PlayStation", "Beetle PSX", PSX, PSX_MD5);
            if (core.startsWith("swanstation")) return new Need("PlayStation", "SwanStation", SWAN, SWAN_MD5);
            return null; // PCSX ReARMed has a BIOS of its own
        }
        if (c.equals("Sega CD") && (core.startsWith("genesis_plus_gx") || core.startsWith("picodrive"))) {
            return new Need("Sega CD", ControlsReader.raCoreName(core), SEGACD, SEGACD_MD5);
        }
        if ((c.equals("Saturn") || c.equals("Sega Saturn")) && core.startsWith("mednafen_saturn")) {
            return new Need("Saturn", "Beetle Saturn", new String[] {"mpr-17933.bin", "sega_101.bin"},
                    new String[] {"3240872c70984b6cbfda1586cab68dbe", "85ec9ca47d8f6807718151cbcca8b964"});
        }
        if (c.startsWith("PC Engine CD") && core.startsWith("mednafen_pce")) {
            return new Need("PC Engine CD", ControlsReader.raCoreName(core), new String[] {"syscard3.pce"},
                    new String[] {"ff1a674273fe3540ccef576376407d1d", "38179df8f4ac870017db21ebcbf53114"});
        }
        if (c.equals("Famicom Disk System") && (core.startsWith("fceumm") || core.startsWith("nestopia") || core.startsWith("mesen"))) {
            return new Need("Famicom Disk System", ControlsReader.raCoreName(core), new String[] {"disksys.rom"},
                    new String[] {"ca30b50f880eb660a320674ed365ef7a"});
        }
        if (c.equals("Atari Lynx") && core.startsWith("handy")) {
            return new Need("Atari Lynx", "Handy", new String[] {"lynxboot.img"}, new String[] {"fcd403db69f54290b51035d82f835e7b"});
        }
        if (c.startsWith("3DO") && core.startsWith("opera")) {
            return new Need("3DO", "Opera", THREEDO, new String[0]);
        }
        if (neoGeo && core.startsWith("fbneo")) {
            return new Need("Neo Geo", "FinalBurn Neo", new String[] {"neogeo.zip"}, new String[0]); // its contents vary by version
        }
        return null;
    }

    /**
     * {ok:true} when the BIOS is there or nothing is needed or nothing can be said; else {ok:false, what, core, file,
     * missing | wrong}. missing: none of the names is in any folder. wrong: one is, but not a good dump.
     */
    static JSONObject check(Context c, RomIndex.Rom rom, String console, boolean neoGeo) throws Exception {
        JSONObject ok = new JSONObject().put("ok", true);
        if (!SaveManager.filesAccess()) return ok;
        String[] emu = Launcher.emulatorOf(c, rom);
        if (emu == null || !"retroarch".equals(emu[0])) return ok;
        Need need = needFor(console, emu[2], neoGeo);
        if (need == null) return ok;
        List<File> dirs = folders(c);
        // Neo Geo: neogeo.zip beside the game counts too
        if (neoGeo && rom.file.getParentFile() != null) dirs.add(rom.file.getParentFile());
        if (dirs.isEmpty()) return ok; // nowhere to look: say nothing
        File wrong = null;
        for (String name : need.names) {
            File f = find(dirs, name);
            if (f == null) continue;
            if (need.md5s.length == 0) return ok;
            String md5 = md5Of(f);
            if (md5 == null) return ok; // couldn't read it: say nothing
            for (String good : need.md5s) if (good.equalsIgnoreCase(md5)) return ok;
            if (wrong == null) wrong = f;
        }
        JSONObject o = new JSONObject().put("ok", false).put("what", need.what).put("core", need.core);
        if (wrong != null) return o.put("wrong", true).put("file", wrong.getName());
        return o.put("missing", true).put("file", need.names[0]);
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Where BIOS files are kept

    private static List<File> found = null;

    /** The folders that exist, found once per app run (a short look near the top of the storage). */
    private static synchronized List<File> folders(Context c) {
        if (found != null) {
            boolean gone = false;
            for (File d : found) if (!d.isDirectory()) gone = true;
            if (!gone) return new ArrayList<File>(found);
        }
        Set<File> out = new LinkedHashSet<File>();
        String saves = SaveManager.pickedFolder(c, "retroarch");
        if (!saves.isEmpty()) {
            File parent = new File(saves).getParentFile();
            if (parent != null) {
                out.add(new File(parent, "system"));
                out.add(new File(parent, "bios"));
            }
        }
        for (File root : roots(c)) {
            out.add(new File(root, "RetroArch/system"));
            // a bios folder at the top, or one folder down (Emulation/bios, ROMs/bios)
            addBios(out, root);
            File[] inside = root.listFiles();
            if (inside != null) {
                for (File f : inside) {
                    if (f.isDirectory() && !f.getName().startsWith(".") && !f.getName().equals("Android")) addBios(out, f);
                }
            }
        }
        for (Config.RomFolder rf : Config.ROM_FOLDERS) {
            if (rf.path == null || rf.path.isEmpty()) continue;
            File dir = new File(rf.path);
            addBios(out, dir);
            if (dir.getParentFile() != null) addBios(out, dir.getParentFile());
        }
        List<File> keep = new ArrayList<File>();
        for (File d : out) if (d.isDirectory()) keep.add(d);
        found = keep;
        return new ArrayList<File>(keep);
    }

    /** A folder called bios (any capitals) inside this one. */
    private static void addBios(Set<File> out, File dir) {
        String[] names = dir.list();
        if (names == null) return;
        for (String n : names) if (n.equalsIgnoreCase("bios")) out.add(new File(dir, n));
    }

    private static List<File> roots(Context c) {
        List<File> out = new ArrayList<File>();
        out.add(new File("/storage/emulated/0"));
        File[] ext = c.getExternalFilesDirs(null);
        if (ext != null) {
            for (File f : ext) {
                if (f == null) continue;
                int cut = f.getPath().indexOf("/Android/");
                File root = cut > 0 ? new File(f.getPath().substring(0, cut)) : null;
                if (root != null && !out.contains(root)) out.add(root);
            }
        }
        return out;
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Looking up a file

    /** Each folder's files by lower-case name, kept until the folder changes. Folders inside it are looked in too. */
    private static final Map<String, Object[]> LISTS = new HashMap<String, Object[]>();

    private static File find(List<File> dirs, String name) {
        String key = name.toLowerCase(Locale.ROOT);
        for (File d : dirs) {
            File f = list(d).get(key);
            if (f != null && f.isFile()) return f;
        }
        return null;
    }

    @SuppressWarnings("unchecked")
    private static Map<String, File> list(File dir) {
        long when = dir.lastModified();
        synchronized (LISTS) {
            Object[] was = LISTS.get(dir.getPath());
            if (was != null && (Long) was[0] == when) return (Map<String, File>) was[1];
        }
        Map<String, File> map = new HashMap<String, File>();
        File[] inside = dir.listFiles();
        if (inside != null) {
            for (File f : inside) {
                if (f.isFile()) {
                    map.put(f.getName().toLowerCase(Locale.ROOT), f);
                } else if (f.isDirectory() && !f.getName().startsWith(".")) {
                    // bios/psx/scph5501.bin and the like
                    File[] sub = f.listFiles();
                    if (sub == null) continue;
                    for (File s : sub) {
                        String k = s.getName().toLowerCase(Locale.ROOT);
                        if (s.isFile() && !map.containsKey(k)) map.put(k, s);
                    }
                }
            }
        }
        synchronized (LISTS) { LISTS.put(dir.getPath(), new Object[] {when, map}); }
        return map;
    }

    /** MD5s worked out before, kept until the file changes. */
    private static final Map<String, String> SUMS = new HashMap<String, String>();
    /** No BIOS checked here is anywhere near this big. */
    private static final long MAX_BYTES = 8L * 1024 * 1024;

    private static String md5Of(File f) {
        String key = f.getPath() + "|" + f.lastModified() + "|" + f.length();
        synchronized (SUMS) {
            String was = SUMS.get(key);
            if (was != null) return was;
        }
        if (f.length() > MAX_BYTES) return null;
        try {
            MessageDigest md = MessageDigest.getInstance("MD5");
            InputStream in = new FileInputStream(f);
            try {
                byte[] buf = new byte[65536];
                int n;
                while ((n = in.read(buf)) > 0) md.update(buf, 0, n);
            } finally {
                in.close();
            }
            StringBuilder sb = new StringBuilder();
            for (byte b : md.digest()) sb.append(String.format(Locale.ROOT, "%02x", b));
            String sum = sb.toString();
            synchronized (SUMS) { SUMS.put(key, sum); }
            return sum;
        } catch (Exception e) {
            return null;
        }
    }
}
