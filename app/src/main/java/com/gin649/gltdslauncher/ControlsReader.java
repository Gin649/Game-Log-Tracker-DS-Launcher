package com.gin649.gltdslauncher;

import android.content.Context;
import android.view.InputDevice;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;

/**
 * The button settings of the emulator a game plays in, for the Controls card (controls-card.js works out what they
 * mean). Only reads, never writes.
 *
 * Joey64: when you pick your own data folder in it, it keeps a copy of its settings there, settings/Joey64
 * settings.zip. Inside are files/controls/all.json (every game), files/controls/games/[game].json (a game with its own
 * buttons) and files/controls/hotkeys.json. The file is looked for on the device, so nobody has to say where it is.
 *
 * RetroArch: its config folder (RetroArch/config unless it was moved) has remaps/[core]/ with the buttons changed for a
 * game, a ROM folder or the whole core, and [core]/[core].opt, which RetroArch writes when a game has been played. That
 * second file is how this knows it is looking at the folder RetroArch really uses.
 *
 * Mupen64Plus AE keeps its buttons in its own private storage, so the card shows its default buttons.
 */
final class ControlsReader {

    private ControlsReader() {}

    private static final String JOEY_ZIP = "settings/Joey64 settings.zip";
    private static final String ALL = "files/controls/all.json";
    private static final String HOTKEYS = "files/controls/hotkeys.json";
    private static final String GAMES = "files/controls/games/";
    /** These files are a few KB each; anything far bigger isn't one of them. */
    private static final int MAX_BYTES = 1024 * 1024;

    /** Where Joey64's settings were found last time, so they aren't searched for on every look. */
    private static final String PREF_JOEY = "controls.joey64";
    /** How far the search goes: folders inside folders, how many are looked into, and for how long. */
    private static final int MAX_DEPTH = 4;
    private static final int MAX_DIRS = 3000;
    private static final long MAX_MS = 2500;

    /** {ok, emu, emuLabel, core} and, when full, {pad, folder, files:{all, game, hotkeys}} with files left out when they can't be read. */
    static JSONObject info(Context c, RomIndex.Rom rom, boolean full) throws Exception {
        JSONObject o = new JSONObject();
        String[] emu = Launcher.emulatorOf(c, rom);
        if (emu == null) return o.put("ok", false).put("message", "No emulator is set up to play this game.");
        o.put("ok", true).put("emu", emu[0]).put("emuLabel", emu[1]).put("core", emu[2]);
        if (!full) return o;
        o.put("pad", sendsLetters() ? "label" : "position");
        if (!SaveManager.filesAccess()) return o;
        if ("joey64".equals(emu[0])) {
            String picked = SaveManager.pickedFolder(c, "joey64");
            o.put("folder", picked);
            File zip = joeyZip(c, picked);
            Map<String, String> found = zip == null ? new HashMap<String, String>() : joeyFiles(zip, rom.file.getName());
            if (found.containsKey("all")) o.put("files", new JSONObject(found));
        } else if ("retroarch".equals(emu[0])) {
            File dir = rom.file.getParentFile();
            Map<String, String> found = raFiles(raConfigDirs(c), raCoreName(emu[2]), withoutExt(rom.file.getName()),
                    dir == null ? "" : dir.getName());
            if (!found.isEmpty()) o.put("files", new JSONObject(found));
        }
        return o;
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Joey64

    /** Joey64's settings copy: in the folder picked for it, else where it was last time, else wherever it is on the device. */
    private static File joeyZip(Context c, String picked) {
        if (!picked.isEmpty()) {
            File zip = joeyZipIn(new File(picked));
            if (zip != null) return zip;
        }
        String last = Prefs.get(c, PREF_JOEY, "");
        if (!last.isEmpty() && new File(last).isFile()) return new File(last);
        File found = search(storageRoots(c));
        Prefs.put(c, PREF_JOEY, found == null ? "" : found.getPath());
        return found;
    }

    /** The settings copy in this folder, or one up from it in case Joey64's saves folder was picked. */
    static File joeyZipIn(File folder) {
        File zip = new File(folder, JOEY_ZIP);
        if (zip.isFile()) return zip;
        File up = folder.getParentFile() == null ? null : new File(folder.getParentFile(), JOEY_ZIP);
        return up != null && up.isFile() ? up : null;
    }

    /**
     * Looks through the storage for Joey64's settings copy, the folders nearest the top first. The newest wins when there
     * is more than one (an old data folder left behind). Android's own folder and hidden ones are passed over.
     */
    static File search(List<File> roots) {
        long until = System.currentTimeMillis() + MAX_MS;
        List<File> level = new ArrayList<File>(roots);
        File best = null;
        int seen = 0;
        for (int depth = 0; depth <= MAX_DEPTH && !level.isEmpty(); depth++) {
            List<File> next = new ArrayList<File>();
            for (File dir : level) {
                File zip = new File(dir, JOEY_ZIP);
                if (zip.isFile() && (best == null || zip.lastModified() > best.lastModified())) best = zip;
                if (++seen > MAX_DIRS || System.currentTimeMillis() > until) return best;
                if (depth == MAX_DEPTH) continue;
                File[] inside = dir.listFiles();
                if (inside == null) continue;
                for (File f : inside) {
                    String n = f.getName();
                    if (n.startsWith(".") || (depth == 0 && n.equals("Android")) || !f.isDirectory()) continue;
                    next.add(f);
                }
            }
            level = next;
        }
        return best;
    }

    /** The device's storage and any SD card: /storage/emulated/0, /storage/40E5-C676. */
    private static List<File> storageRoots(Context c) {
        List<File> out = new ArrayList<File>();
        out.add(new File("/storage/emulated/0"));
        for (File f : c.getExternalFilesDirs(null)) {
            if (f == null) continue;
            int cut = f.getPath().indexOf("/Android/");
            File root = cut > 0 ? new File(f.getPath().substring(0, cut)) : null;
            if (root != null && !out.contains(root)) out.add(root);
        }
        return out;
    }

    /**
     * Joey64's button files as text: "all", "game" (only when this game has its own) and "hotkeys". Empty when the copy
     * can't be read whole.
     */
    static Map<String, String> joeyFiles(File zip, String romName) {
        Map<String, String> out = new HashMap<String, String>();
        String game = GAMES + joeyName(romName) + ".json";
        try {
            ZipInputStream in = new ZipInputStream(new FileInputStream(zip));
            try {
                ZipEntry e;
                while ((e = in.getNextEntry()) != null) {
                    String key = null;
                    if (e.getName().equals(ALL)) key = "all";
                    else if (e.getName().equals(HOTKEYS)) key = "hotkeys";
                    else if (e.getName().equalsIgnoreCase(game)) key = "game";
                    if (key == null) continue;
                    String text = read(in);
                    if (text != null) out.put(key, text);
                }
            } finally {
                in.close();
            }
        } catch (Exception e) {
            return new HashMap<String, String>(); // half read: better the defaults than half of your buttons
        }
        return out;
    }

    /** The name Joey64 files a game's settings under: the ROM's name with no extension and no characters a file can't have. */
    static String joeyName(String romName) {
        String n = withoutExt(romName).replaceAll("[\\\\/:*?\"<>|\\x00-\\x1f]", "_");
        return n.length() > 150 ? n.substring(0, 150) : n;
    }

    static String withoutExt(String name) {
        int dot = name.lastIndexOf('.');
        return dot <= 0 ? name : name.substring(0, dot);
    }

    // ---------------------------------------------------------------------------------------------------------------
    // RetroArch

    /** The name a core goes by in RetroArch's folders, or "" for a core the card doesn't know. */
    static String raCoreName(String core) {
        if (core == null) return "";
        if (core.startsWith("mupen64plus_next")) return "Mupen64Plus-Next";
        if (core.startsWith("parallel_n64")) return "ParaLLEl N64";
        return "";
    }

    /** Folders RetroArch may keep its settings in, likeliest first. */
    private static List<File> raConfigDirs(Context c) {
        Set<File> out = new LinkedHashSet<File>();
        // retroarch.cfg says for sure, on a device that lets other apps read it
        File cfg = new File(Config.RA_CONFIG);
        if (cfg.canRead()) {
            String text = readFile(cfg);
            String dir = cfgValue(text, "rgui_config_directory");
            if (dir.startsWith("/")) out.add(new File(dir));
        }
        String saves = SaveManager.pickedFolder(c, "retroarch");
        if (!saves.isEmpty() && new File(saves).getParentFile() != null) out.add(new File(new File(saves).getParentFile(), "config"));
        for (File root : storageRoots(c)) {
            out.add(new File(root, "RetroArch/config"));
            File[] media = new File(root, "Android/media").listFiles();
            if (media != null) {
                for (File f : media) if (f.getName().startsWith("com.retroarch")) out.add(new File(f, "RetroArch/config"));
            }
        }
        // a RetroArch folder moved one folder down (Emulation/RetroArch)
        for (File root : storageRoots(c)) {
            File[] inside = root.listFiles();
            if (inside == null) continue;
            for (File f : inside) {
                if (f.isDirectory() && !f.getName().startsWith(".") && !f.getName().equals("Android")) out.add(new File(f, "RetroArch/config"));
            }
        }
        return new ArrayList<File>(out);
    }

    /**
     * RetroArch's files for a game as text. "remap" is the one it uses (a game's own, else the ROM folder's, else the
     * core's: only one is ever used), "remapAll" the one it would use without the game's own, and "opt" and "optAll" the
     * same for the core's options. "found" is there whenever RetroArch's folder was, even with nothing changed in it.
     * Empty when the folder wasn't found, or which file is used can't be told.
     */
    static Map<String, String> raFiles(List<File> configDirs, String core, String rom, String romDir) {
        Map<String, String> out = new HashMap<String, String>();
        if (core.isEmpty()) return out;
        for (File config : configDirs) {
            File opts = new File(config, core);
            File remaps = new File(config, "remaps/" + core);
            boolean played = new File(opts, core + ".opt").isFile() || new File(opts, rom + ".opt").isFile();
            if (!played && !remaps.isDirectory()) continue;
            File dir = remaps;
            if (!hasRemap(remaps, core, rom, romDir)) {
                // "Sort remaps by controller" puts them one folder down, under the controller's name
                File[] pads = remaps.listFiles();
                File in = null;
                if (pads != null) {
                    for (File p : pads) {
                        if (!p.isDirectory() || !hasRemap(p, core, rom, romDir)) continue;
                        if (in != null) return out; // for more than one controller: no telling which is being used
                        in = p;
                    }
                }
                if (in != null) dir = in;
                else if (!played) continue; // an empty folder says nothing
            }
            out.put("found", "1");
            first(out, "remap", new File(dir, rom + ".rmp"), new File(dir, romDir + ".rmp"), new File(dir, core + ".rmp"));
            first(out, "remapAll", new File(dir, romDir + ".rmp"), new File(dir, core + ".rmp"));
            first(out, "opt", new File(opts, rom + ".opt"), new File(opts, romDir + ".opt"), new File(opts, core + ".opt"));
            first(out, "optAll", new File(opts, romDir + ".opt"), new File(opts, core + ".opt"));
            return out;
        }
        return out;
    }

    private static boolean hasRemap(File dir, String core, String rom, String romDir) {
        return new File(dir, rom + ".rmp").isFile() || new File(dir, romDir + ".rmp").isFile() || new File(dir, core + ".rmp").isFile();
    }

    /** Puts the first of these files that is there in the answer. */
    private static void first(Map<String, String> out, String key, File... files) {
        for (File f : files) {
            if (!f.isFile()) continue;
            String text = readFile(f);
            if (text != null) out.put(key, text);
            return;
        }
    }

    /** A setting's value in a RetroArch .cfg (name = "value"), or "". */
    static String cfgValue(String text, String name) {
        if (text == null) return "";
        for (String line : text.split("\n")) {
            int eq = line.indexOf('=');
            if (eq < 0 || !line.substring(0, eq).trim().equals(name)) continue;
            return line.substring(eq + 1).trim().replace("\"", "");
        }
        return "";
    }

    private static String readFile(File f) {
        try {
            InputStream in = new FileInputStream(f);
            try {
                return read(in);
            } finally {
                in.close();
            }
        } catch (Exception e) {
            return null;
        }
    }

    private static String read(InputStream in) throws Exception {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] buf = new byte[8192];
        int n;
        while ((n = in.read(buf)) > 0) {
            out.write(buf, 0, n);
            if (out.size() > MAX_BYTES) return null;
        }
        return out.toString("UTF-8");
    }

    /**
     * True when this device's own buttons are sent by the letter printed on them (the Thor's button switch on Odin),
     * false when they are sent by position, as an Xbox pad does. AYN's pad has a different id for each.
     */
    private static boolean sendsLetters() {
        for (int id : InputDevice.getDeviceIds()) {
            InputDevice d = InputDevice.getDevice(id);
            if (d == null || d.getVendorId() != 0x2020 || d.getProductId() != 0x0111) continue;
            String name = d.getName() == null ? "" : d.getName().toLowerCase(Locale.ROOT);
            if (name.contains("odin")) return true; // a Bluetooth pad AYN passes on has the same id and its own name
        }
        return false;
    }
}
