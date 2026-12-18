package com.gin649.gltdslauncher;

import android.content.ContentResolver;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ResolveInfo;
import android.database.Cursor;
import android.net.Uri;
import android.provider.DocumentsContract;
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
 * The button settings of the emulator a game plays in, for the Controls card (controls-maps.js works out what they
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
 * PPSSPP and Azahar keep theirs in the folder picked in them, on the device's storage, so it is looked for.
 *
 * Dolphin, Eden (and the others that come from yuzu), Cemu and Vita3K keep theirs in Android/data, which no app can look
 * into. But they offer that folder in Android's folder picker themselves, so picking it there once is enough.
 *
 * The rest (DuckStation, ARMSX2, melonDS, hakuX, aPS3e, Mupen64Plus AE, ...) keep their buttons in private storage, so
 * the card shows the buttons they start out with.
 */
final class ControlsReader {

    private ControlsReader() {}

    /** Where an emulator's buttons are in its folder; %s stands for the game's ID. Empty: no settings of a game's own. */
    private enum Kind {
        PPSSPP("PSP/SYSTEM/controls.ini", "PSP/SYSTEM/%s_ppsspp.ini", "[ControlMapping]"),
        AZAHAR("config/config.ini", "config/custom/%s.ini", "circlepad_"),
        YUZU("config/config.ini", "", ""),
        CEMU("controllerProfiles/controller0.xml", "", ""),
        VITA("config.yml", "", ""),
        DOLPHIN("", "", "");

        final String config, game, mark;

        Kind(String config, String game, String mark) {
            this.config = config;
            this.game = game;
            this.mark = mark;
        }

        /** True for those whose folder is on the device's storage, false for those that share it through the picker. */
        boolean onStorage() {
            return this == PPSSPP || this == AZAHAR;
        }

        static Kind of(String emu) {
            switch (emu) {
                case "ppsspp":
                    return PPSSPP;
                case "azahar": case "azahar_rf":
                    return AZAHAR;
                case "eden": case "eden_nightly": case "eden_duo": case "citron": case "peanuts_native":
                    return YUZU;
                case "cemu": case "cidemu":
                    return CEMU;
                case "vita3k": case "vita3kplus":
                    return VITA;
                case "dolphin": case "dolphincs":
                    return DOLPHIN;
                default:
                    return null;
            }
        }
    }

    private static final String JOEY_ZIP = "settings/Joey64 settings.zip";
    private static final String ALL = "files/controls/all.json";
    private static final String HOTKEYS = "files/controls/hotkeys.json";
    private static final String GAMES = "files/controls/games/";
    /** These files are a few KB each; anything far bigger isn't one of them. */
    private static final int MAX_BYTES = 1024 * 1024;

    /** Where an emulator's settings were found last time, so they aren't searched for on every look. */
    private static final String PREF_FOUND = "controls.";
    /** The folder picked for an emulator that shares its own, as the picker gave it. */
    private static final String PREF_TREE = "controls.tree.";
    /** How far the search goes: folders inside folders, how many are looked into, and for how long. */
    private static final int MAX_DEPTH = 4;
    private static final int MAX_DIRS = 3000;
    private static final long MAX_MS = 2500;

    /**
     * {ok, emu, emuLabel, core, coreLabel} and, when full, {pad, folder, shares, files} with files left out when they
     * can't be read. "shares": the emulator offers its folder in the picker. "linked": a folder has been picked there.
     * "where" and "found" say which folder was looked in and what was there, so a wrong choice can be spotted.
     */
    static JSONObject info(Context c, RomIndex.Rom rom, boolean full) throws Exception {
        JSONObject o = new JSONObject();
        String[] emu = Launcher.emulatorOf(c, rom);
        if (emu == null) return o.put("ok", false).put("message", "No emulator is set up to play this game.");
        o.put("ok", true).put("emu", emu[0]).put("emuLabel", emu[1]).put("core", emu[2]).put("coreLabel", raCoreName(emu[2]));
        if (!full) return o;
        o.put("pad", sendsLetters() ? "label" : "position");
        Kind kind = Kind.of(emu[0]);
        if (kind != null && !kind.onStorage()) {
            o.put("shares", provider(c, emu[0]) != null);
            String saved = Prefs.get(c, PREF_TREE + emu[0], "");
            if (saved.isEmpty()) return o;
            Tree t = new Tree(c, Uri.parse(saved));
            Map<String, String> found = treeFiles(t, kind, rom);
            o.put("linked", true).put("where", treeName(c, emu, Uri.parse(saved))).put("found", String.join(", ", t.found));
            if (!found.isEmpty()) o.put("files", new JSONObject(found));
            return o;
        }
        if (!SaveManager.filesAccess()) return o;
        if ("joey64".equals(emu[0])) {
            String picked = SaveManager.pickedFolder(c, "joey64");
            o.put("folder", picked);
            File zip = joeyZip(c, picked);
            Map<String, String> found = zip == null ? new HashMap<String, String>() : joeyFiles(zip, rom.file.getName());
            if (zip != null) o.put("where", zip.getParent()).put("found", zip.getName());
            if (found.containsKey("all")) o.put("files", new JSONObject(found));
        } else if ("retroarch".equals(emu[0])) {
            File dir = rom.file.getParentFile();
            Map<String, String> found = raFiles(raConfigDirs(c), raCoreName(emu[2]), withoutExt(rom.file.getName()),
                    dir == null ? "" : dir.getName());
            String where = found.remove("where");
            if (where != null) o.put("where", where);
            if (!found.isEmpty()) o.put("files", new JSONObject(found));
        } else if (kind != null) {
            String picked = SaveManager.pickedFolder(c, emu[0]);
            o.put("folder", picked);
            File root = storageFolder(c, kind, emu[0], picked);
            Map<String, String> found = new HashMap<String, String>();
            if (root != null) {
                first(found, "config", new File(root, kind.config));
                String id = kind == Kind.PPSSPP ? DiscInfo.gameId(rom.file, RaHash.folderOf(rom)) : titleId(rom.file);
                if (!id.isEmpty()) first(found, "game", new File(root, String.format(Locale.ROOT, kind.game, id)));
            }
            if (root != null) o.put("where", root.getPath()).put("found", found.isEmpty() ? "" : new File(kind.config).getName());
            if (found.containsKey("config")) o.put("files", new JSONObject(found));
        }
        return o;
    }

    // ---------------------------------------------------------------------------------------------------------------
    // RetroAchievements in the emulator: on, logged in, hardcore

    /** Settings files read before, kept until the file changes, so opening a profile doesn't read them again. */
    private static final Map<String, Object[]> RA_SEEN = new HashMap<String, Object[]>();
    /** A folder picked in the picker can't say when a file changed, so its answer is kept for a minute. */
    private static final long TREE_KEEP_MS = 60000;

    /**
     * Whether RetroAchievements is set up in the emulator a game plays in: {known, emu, emuLabel} and, when known,
     * {enabled, loggedIn, user, hardcore}. Not known when the emulator keeps its settings where this app can't read
     * them (RetroArch keeps retroarch.cfg in Android/data on most devices), or doesn't say. Only reads.
     */
    static JSONObject raSettings(Context c, RomIndex.Rom rom) throws Exception {
        JSONObject o = new JSONObject().put("known", false);
        String[] emu = Launcher.emulatorOf(c, rom);
        if (emu == null) return o;
        o.put("emu", emu[0]).put("emuLabel", emu[1]);
        if ("retroarch".equals(emu[0])) {
            File cfg = new File(Config.RA_CONFIG);
            String text = cfg.canRead() ? cached(cfg) : null;
            if (text == null) return o;
            String user = cfgValue(text, "cheevos_username");
            boolean token = !cfgValue(text, "cheevos_token").isEmpty() || !cfgValue(text, "cheevos_password").isEmpty();
            return o.put("known", true).put("enabled", "true".equals(cfgValue(text, "cheevos_enable")))
                    .put("loggedIn", !user.isEmpty() && token).put("user", user)
                    .put("hardcore", "true".equals(cfgValue(text, "cheevos_hardcore_mode_enable")));
        }
        Kind kind = Kind.of(emu[0]);
        if (kind == Kind.PPSSPP) {
            if (!SaveManager.filesAccess()) return o;
            File root = storageFolder(c, kind, emu[0], SaveManager.pickedFolder(c, emu[0]));
            String text = root == null ? null : cached(new File(root, "PSP/SYSTEM/ppsspp.ini"));
            if (text == null) return o;
            String user = iniValue(text, "Achievements", "AchievementsUserName");
            return o.put("known", true).put("enabled", yes(iniValue(text, "Achievements", "AchievementsEnable")))
                    .put("loggedIn", !user.isEmpty()).put("user", user)
                    .put("hardcore", yes(iniValue(text, "Achievements", "AchievementsChallengeMode")));
        }
        if (kind == Kind.DOLPHIN) {
            String saved = Prefs.get(c, PREF_TREE + emu[0], "");
            if (saved.isEmpty()) return o;
            String key = "tree:" + saved;
            String text;
            synchronized (RA_SEEN) {
                Object[] was = RA_SEEN.get(key);
                text = was != null && System.currentTimeMillis() - (Long) was[0] < TREE_KEEP_MS ? (String) was[1] : null;
            }
            if (text == null) {
                text = new Tree(c, Uri.parse(saved)).read("Config/RetroAchievements.ini");
                if (text == null) return o;
                synchronized (RA_SEEN) { RA_SEEN.put(key, new Object[] {System.currentTimeMillis(), text}); }
            }
            String user = iniValue(text, "Achievements", "Username");
            return o.put("known", true).put("enabled", yes(iniValue(text, "Achievements", "Enabled")))
                    .put("loggedIn", !user.isEmpty() && !iniValue(text, "Achievements", "ApiToken").isEmpty()).put("user", user)
                    .put("hardcore", yes(iniValue(text, "Achievements", "HardcoreEnabled")));
        }
        return o;
    }

    private static boolean yes(String v) {
        return "true".equalsIgnoreCase(v) || "1".equals(v);
    }

    /** A file's text, read again only when it changed since last time. */
    private static String cached(File f) {
        if (!f.isFile()) return null;
        String key = f.getPath();
        long when = f.lastModified();
        synchronized (RA_SEEN) {
            Object[] was = RA_SEEN.get(key);
            if (was != null && (Long) was[0] == when) return (String) was[1];
        }
        String text = readFile(f);
        if (text != null) synchronized (RA_SEEN) { RA_SEEN.put(key, new Object[] {when, text}); }
        return text;
    }

    /** A value in an .ini file's [section] (name = value), or "". */
    static String iniValue(String text, String section, String name) {
        if (text == null) return "";
        boolean in = false;
        for (String line : text.split("\n")) {
            String t = line.trim();
            if (t.startsWith("[")) { in = t.equalsIgnoreCase("[" + section + "]"); continue; }
            int eq = t.indexOf('=');
            if (!in || eq < 0 || !t.substring(0, eq).trim().equals(name)) continue;
            return t.substring(eq + 1).trim().replace("\"", "");
        }
        return "";
    }

    private static String titleId(File rom) {
        long id = SaveManager.titleId(rom);
        return id == 0 ? "" : String.format(Locale.ROOT, "%016X", id);
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Emulators whose folder is on the device's storage

    /** The folder with the emulator's settings: the picked one (or one near it), where it was last time, or wherever it is. */
    private static File storageFolder(Context c, Kind kind, String emu, String picked) {
        if (!picked.isEmpty()) {
            File f = new File(picked);
            for (int up = 0; up < 3 && f != null; up++, f = f.getParentFile()) {
                if (isSettings(new File(f, kind.config), kind.mark)) return f;
            }
        }
        String last = Prefs.get(c, PREF_FOUND + emu, "");
        if (!last.isEmpty() && isSettings(new File(last, kind.config), kind.mark)) return new File(last);
        File hit = search(storageRoots(c), kind.config, kind.mark);
        File root = hit;
        for (int n = kind.config.split("/").length; n > 0 && root != null; n--) root = root.getParentFile();
        Prefs.put(c, PREF_FOUND + emu, root == null ? "" : root.getPath());
        return root;
    }

    /** True when this file is there and has the emulator's own words in it (config/config.ini is a common name). */
    private static boolean isSettings(File f, String mark) {
        if (!f.isFile()) return false;
        if (mark.isEmpty()) return true;
        String text = readFile(f);
        return text != null && text.contains(mark);
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Emulators that share their folder through Android's folder picker

    /** The name an installed emulator's folder goes by in the picker, or null when it doesn't share one. */
    static String provider(Context c, String emu) {
        try {
            Recipes.Recipe r = Recipes.byId(c, emu);
            String pkg = r == null ? null : Recipes.installedPackage(c, r);
            if (pkg == null) return null;
            Intent i = new Intent("android.content.action.DOCUMENTS_PROVIDER").setPackage(pkg);
            for (ResolveInfo p : c.getPackageManager().queryIntentContentProviders(i, 0)) {
                if (p.providerInfo != null && p.providerInfo.authority != null) return p.providerInfo.authority.split(";")[0];
            }
        } catch (Exception ignored) {
        }
        return null;
    }

    static void setTree(Context c, String emu, Uri tree) {
        String old = Prefs.get(c, PREF_TREE + emu, "");
        if (!old.isEmpty() && !old.equals(tree.toString())) forgetTree(c, emu);
        Prefs.put(c, PREF_TREE + emu, tree.toString());
    }

    /** Lets go of the folder picked for an emulator, and of the permission to look in it. The folder itself isn't touched. */
    static void forgetTree(Context c, String emu) {
        String old = Prefs.get(c, PREF_TREE + emu, "");
        Prefs.put(c, PREF_TREE + emu, "");
        if (old.isEmpty()) return;
        try {
            c.getContentResolver().releasePersistableUriPermission(Uri.parse(old), Intent.FLAG_GRANT_READ_URI_PERMISSION);
        } catch (Exception ignored) { // it was already gone
        }
    }

    /** A picked folder in words: "Dolphin's own folder", a path on the storage, or the app it belongs to. */
    private static String treeName(Context c, String[] emu, Uri tree) {
        String from = tree.getAuthority(), id = DocumentsContract.getTreeDocumentId(tree);
        if ("com.android.externalstorage.documents".equals(from)) return PathUtil.fromTree(tree);
        String name = "a folder of another app (" + from + ")";
        if (from != null && from.equals(provider(c, emu[0]))) name = emu[1] + "'s own folder";
        int slash = id.indexOf('/');
        String in = slash < 0 ? "" : id.substring(slash + 1);
        return in.isEmpty() ? name : name + ", " + in;
    }

    /** The emulator's button files from the folder picked for it, or nothing. */
    private static Map<String, String> treeFiles(Tree t, Kind kind, RomIndex.Rom rom) {
        Map<String, String> out = new HashMap<String, String>();
        if (kind != Kind.DOLPHIN) {
            put(out, "config", t.read(kind.config));
            return out;
        }
        put(out, "pad", t.read("Config/GCPadNew.ini"));
        put(out, "wii", t.read("Config/WiimoteNew.ini"));
        if (out.isEmpty()) return out;
        String id = DolphinId.of(rom.file);
        if (id.isEmpty()) return out;
        // a game's own settings, then the ones for every region of it
        for (String name : new String[] {id, id.substring(0, 3)}) {
            String own = t.read("GameSettings/" + name + ".ini");
            if (own == null) continue;
            String pad = cfgValue(own, "PadProfile1"), wii = cfgValue(own, "WiimoteProfile1");
            if (!pad.isEmpty() && !out.containsKey("padGame")) put(out, "padGame", t.read("Config/Profiles/GCPad/" + pad + ".ini"));
            if (!wii.isEmpty() && !out.containsKey("wiiGame")) put(out, "wiiGame", t.read("Config/Profiles/Wiimote/" + wii + ".ini"));
        }
        return out;
    }

    private static void put(Map<String, String> out, String key, String text) {
        if (text != null) out.put(key, text);
    }

    /** A folder picked in Android's picker, read by path. Each folder's list is only asked for once. */
    private static final class Tree {
        private final ContentResolver cr;
        private final Uri tree;
        /** The names of the files that were there. */
        final List<String> found = new ArrayList<String>();
        private final Map<String, Map<String, String>> lists = new HashMap<String, Map<String, String>>();

        Tree(Context c, Uri tree) {
            this.cr = c.getContentResolver();
            this.tree = tree;
        }

        /** A file's text, or null. Starts over one folder further in when a folder inside was picked (Config itself). */
        String read(String path) {
            try {
                String[] parts = path.split("/");
                String top = DocumentsContract.getTreeDocumentId(tree);
                for (int from = 0; from < Math.min(parts.length, 2); from++) {
                    String id = top;
                    for (int i = from; i < parts.length && id != null; i++) id = list(id).get(parts[i].toLowerCase(Locale.ROOT));
                    if (id == null) continue;
                    InputStream in = cr.openInputStream(DocumentsContract.buildDocumentUriUsingTree(tree, id));
                    if (in == null) return null;
                    try {
                        found.add(parts[parts.length - 1]);
                        return ControlsReader.read(in);
                    } finally {
                        in.close();
                    }
                }
            } catch (Exception ignored) { // the emulator was removed, or the permission was taken back
            }
            return null;
        }

        private Map<String, String> list(String folder) {
            Map<String, String> l = lists.get(folder);
            if (l != null) return l;
            l = new HashMap<String, String>();
            lists.put(folder, l);
            String[] cols = {DocumentsContract.Document.COLUMN_DOCUMENT_ID, DocumentsContract.Document.COLUMN_DISPLAY_NAME};
            Cursor q = cr.query(DocumentsContract.buildChildDocumentsUriUsingTree(tree, folder), cols, null, null, null);
            if (q == null) return l;
            try {
                int id = q.getColumnIndex(cols[0]), name = q.getColumnIndex(cols[1]);
                while (q.moveToNext()) if (q.getString(name) != null) l.put(q.getString(name).toLowerCase(Locale.ROOT), q.getString(id));
            } finally {
                q.close();
            }
            return l;
        }
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Joey64

    /** Joey64's settings copy: in the folder picked for it, else where it was last time, else wherever it is on the device. */
    private static File joeyZip(Context c, String picked) {
        if (!picked.isEmpty()) {
            File zip = joeyZipIn(new File(picked));
            if (zip != null) return zip;
        }
        String last = Prefs.get(c, PREF_FOUND + "joey64", "");
        if (!last.isEmpty() && new File(last).isFile()) return new File(last);
        File found = search(storageRoots(c), JOEY_ZIP, "");
        Prefs.put(c, PREF_FOUND + "joey64", found == null ? "" : found.getPath());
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
     * Looks through the storage for a settings file (its path in the emulator's folder, and words it must have in it),
     * the folders nearest the top first. The newest wins when there is more than one (an old data folder left behind).
     * Android's own folder and hidden ones are passed over.
     */
    static File search(List<File> roots, String path, String mark) {
        long until = System.currentTimeMillis() + MAX_MS;
        List<File> level = new ArrayList<File>(roots);
        File best = null;
        int seen = 0;
        for (int depth = 0; depth <= MAX_DEPTH && !level.isEmpty(); depth++) {
            List<File> next = new ArrayList<File>();
            for (File dir : level) {
                File hit = new File(dir, path);
                if (isSettings(hit, mark) && (best == null || hit.lastModified() > best.lastModified())) best = hit;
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

    /** The start of a core's file name and the name it goes by in RetroArch's folders, a longer start before a shorter one. */
    private static final String[][] CORES = {
        {"mupen64plus_next", "Mupen64Plus-Next"},
        {"parallel_n64", "ParaLLEl N64"},
        {"mesen", "Mesen"},
        {"fceumm", "FCEUmm"},
        {"nestopia", "Nestopia"},
        {"snes9x2010", "Snes9x 2010"},
        {"snes9x2005", "Snes9x 2005"},
        {"snes9x2002", "Snes9x 2002"},
        {"snes9x", "Snes9x"},
        {"bsnes_hd_beta", "bsnes-hd beta"},
        {"bsnes_mercury", "bsnes-mercury"},
        {"bsnes", "bsnes"},
        {"genesis_plus_gx_wide", "Genesis Plus GX Wide"},
        {"genesis_plus_gx", "Genesis Plus GX"},
        {"picodrive", "PicoDrive"},
        {"smsplus", "SMS Plus GX"},
        {"pcsx_rearmed", "PCSX-ReARMed"},
        {"swanstation", "SwanStation"},
        {"mednafen_psx_hw", "Beetle PSX HW"},
        {"mednafen_psx", "Beetle PSX"},
        {"melondsds", "melonDS DS"},
        {"melonds", "melonDS"},
        {"mednafen_pce_fast", "Beetle PCE Fast"},
        {"mednafen_pce", "Beetle PCE"},
        {"handy", "Handy"},
        {"virtualjaguar", "Virtual Jaguar"},
        {"mednafen_ngp", "Beetle NeoPop"},
        {"mednafen_wswan", "Beetle WonderSwan"},
        {"mednafen_vb", "Beetle VB"},
        {"gambatte", "Gambatte"},
        {"mgba", "mGBA"},
        {"vba_next", "VBA Next"},
        {"flycast", "Flycast"},
        {"fbneo", "FinalBurn Neo"},
        {"ppsspp", "PPSSPP"},
        {"mednafen_saturn", "Beetle Saturn"},
        {"yabasanshiro", "YabaSanshiro"},
        {"opera", "Opera"},
        {"dolphin", "dolphin-emu"},
        {"azahar", "Azahar"},
        {"citra", "Citra"},
        {"neocd", "NeoCD"},
    };

    /** The name a core goes by in RetroArch's folders, or "" for a core the card doesn't know. */
    static String raCoreName(String core) {
        if (core == null) return "";
        for (String[] n : CORES) if (core.startsWith(n[0])) return n[1];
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
            out.put("where", config.getPath());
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
