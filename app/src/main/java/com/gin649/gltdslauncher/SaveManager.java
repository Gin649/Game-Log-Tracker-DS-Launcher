package com.gin649.gltdslauncher;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Environment;
import android.util.Base64;

import androidx.core.content.FileProvider;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.text.Normalizer;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;
import java.util.zip.ZipOutputStream;

/**
 * Save Manager: a game's in-game save for the emulators whose saves another app can reach: RetroArch, WatermelonDS,
 * melonDS, Joey64, Azahar (and Azahar RF), PPSSPP, and ARMSX2 (and the PS2 emulators like it) with folder memory cards. For
 * RetroArch it also looks after the auto save state (Little Nemo.state.auto, the state RetroArch writes when a game
 * closes and loads when it starts); other save states are never touched. It backs them up
 * (one copy per game, in GameLogTracker/Backup saves and on Google Drive when cloud sync is on), shares the save,
 * imports (keeping what was there as "before import" first) and puts that old save back.
 *
 * A save is one file (RetroArch .srm, a DS .sav) or several (an N64 game's files in Joey64, a PSP or PS2 game's save
 * folders), which travel as one .zip. Nothing is touched while a game is running.
 */
final class SaveManager {

    private SaveManager() {}

    static final ExecutorService IO = Executors.newSingleThreadExecutor();

    /** Emulators a folder has to be picked for (Android doesn't tell other apps where they keep their saves). */
    private static final String[] PICKED = {"watermelonds", "melonds", "joey64", "azahar", "azahar_rf", "ppsspp", "armsx2", "armsx2_nightly", "nethersx2"};
    private static final String[] N64_EXT = {"eep", "sra", "fla", "mpk", "srm", "sav", "eeprom", "sram", "flash"};
    private static final long MAX_BYTES = 64L * 1024 * 1024;
    static final String BEFORE_IMPORT = " (before import)";
    /** The backup before the latest one, so a save that went bad in game can't wipe out the last good copy. */
    static final String PREVIOUS = " (previous backup)";
    /** Added to a game's name for its auto save state backups: Little Nemo (auto state).auto. */
    static final String STATE = " (auto state)";
    static final String STATE_EXT = ".state.auto";

    /** Everything about one game's save, worked out fresh each time. */
    static final class Where {
        RomIndex.Rom rom;
        String emu = "";
        String emuLabel = "";
        /** RetroArch's core for this game (empty for a standalone emulator). */
        String core = "";
        boolean supported;
        boolean needFolder;
        String folder = "";
        /** Why there's no save to show, in words for the person (empty when all is well). */
        String problem = "";
        /** The save: one file, or several under base (zipped together). Empty when there is none yet. */
        final List<File> files = new ArrayList<File>();
        File base;
        boolean multi;
        /** Where an imported single-file save goes when there's no save yet (null: make one in game first). */
        File newTarget;
        /** Where an imported zip is unpacked. */
        File unpackTo;
        /** True when this emulator has an auto save state Save Manager looks after (RetroArch). */
        boolean hasState;
        /** The auto save state, or null when there isn't one. */
        File state;
        /** Where an imported auto save state goes (null when that can't be worked out). */
        File stateTarget;
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Finding the game and its save

    static RomIndex.Rom findRom(String title, String console, String file) {
        RomIndex.Rom pinned = Shared.findRomByPath(file);
        if (pinned != null) return Shared.index().preferred(pinned);
        return Shared.findRom(title, console);
    }

    static String pickedFolder(Context c, String emu) {
        return Prefs.get(c, "saves.dir." + emu, "");
    }

    static void setPickedFolder(Context c, String emu, String path) {
        Prefs.put(c, "saves.dir." + emu, path == null ? "" : path);
    }

    static boolean needsPick(String emu) {
        for (String e : PICKED) if (e.equals(emu)) return true;
        return false;
    }

    static Where locate(Context act, RomIndex.Rom rom) {
        Where w = new Where();
        w.rom = rom;
        String[] emu = Launcher.emulatorOf(act, rom);
        if (emu == null) {
            w.problem = "No emulator is set up to play this game.";
            return w;
        }
        w.emu = emu[0];
        w.emuLabel = emu[1];
        w.core = emu[2];
        w.supported = "retroarch".equals(w.emu) || needsPick(w.emu);
        if (!w.supported) return w;
        w.folder = pickedFolder(act, w.emu);
        if (needsPick(w.emu) && w.folder.isEmpty() && !isDs(w.emu)) {
            w.needFolder = true;
            return w;
        }
        try {
            switch (w.emu) {
                case "retroarch":
                    findSingle(w, rom, ".srm", raDirs(act, rom), true);
                    findState(act, w, rom);
                    break;
                case "watermelonds":
                case "melonds":
                    findSingle(w, rom, ".sav", dsDirs(act, w.emu, rom), false);
                    break;
                case "joey64":
                    findN64(w, rom);
                    break;
                case "azahar":
                case "azahar_rf":
                    find3ds(w, rom);
                    break;
                case "ppsspp":
                    findPsp(w, rom);
                    break;
                case "armsx2":
                case "armsx2_nightly":
                case "nethersx2":
                    findPs2(w, rom);
                    break;
                default:
                    break;
            }
        } catch (Exception e) {
            w.problem = "Couldn't look for the save: " + e.getMessage();
        }
        return w;
    }

    private static List<File> raDirs(Context c, RomIndex.Rom rom) {
        List<File> dirs = new ArrayList<File>();
        String picked = pickedFolder(c, "retroarch");
        if (!picked.isEmpty()) dirs.add(new File(picked));
        dirs.add(new File("/storage/emulated/0/RetroArch/saves"));
        if (rom.file.getParentFile() != null) dirs.add(rom.file.getParentFile()); // "saves in the content folder"
        return dirs;
    }

    /** WatermelonDS and melonDS (which it comes from) both keep saves next to the game unless a folder was picked. */
    static boolean isDs(String emu) {
        return "watermelonds".equals(emu) || "melonds".equals(emu);
    }

    private static List<File> dsDirs(Context c, String emu, RomIndex.Rom rom) {
        List<File> dirs = new ArrayList<File>();
        String picked = pickedFolder(c, emu);
        if (!picked.isEmpty()) dirs.add(new File(picked));
        if (rom.file.getParentFile() != null) dirs.add(rom.file.getParentFile()); // the default: next to the game
        return dirs;
    }

    /**
     * A save named after the ROM (Little Nemo.srm), in one of the folders or, for RetroArch's "sort saves by core" and
     * "by content folder", one folder down. The newest wins.
     */
    private static void findSingle(Where w, RomIndex.Rom rom, String ext, List<File> dirs, boolean subfolders) {
        String name = rom.name + ext;
        File best = findNewest(name, dirs, subfolders);
        if (best != null) {
            w.files.add(best);
            w.base = best.getParentFile();
        }
        // an import with no save yet: next to where this emulator puts saves, when that's known for sure
        if (isDs(w.emu)) {
            File d = !w.folder.isEmpty() ? new File(w.folder) : rom.file.getParentFile();
            w.newTarget = new File(d, name);
        } else if (!w.folder.isEmpty()) {
            w.newTarget = new File(w.folder, name);
        }
        if (best != null) w.newTarget = best;
    }

    /** The newest file with this name in the folders (and, with subfolders, up to two folders down). */
    private static File findNewest(String name, List<File> dirs, boolean subfolders) {
        File best = null;
        for (File d : dirs) {
            if (!d.isDirectory()) continue;
            best = newer(best, new File(d, name));
            if (!subfolders) continue;
            File[] subs = d.listFiles();
            if (subs == null) continue;
            for (File s : subs) {
                if (!s.isDirectory()) continue;
                best = newer(best, new File(s, name));
                // with "by core" and "by content folder" both on, RetroArch nests two folders deep (saves/mGBA/gba)
                File[] subs2 = s.listFiles();
                if (subs2 == null) continue;
                for (File s2 : subs2) if (s2.isDirectory()) best = newer(best, new File(s2, name));
            }
        }
        return best;
    }

    /**
     * RetroArch's auto save state: Little Nemo.state.auto in its states folder (next to the saves folder, or the one
     * picked), a core folder below it, or next to the game.
     */
    private static void findState(Context c, Where w, RomIndex.Rom rom) {
        w.hasState = true;
        String name = rom.name + STATE_EXT;
        List<File> dirs = new ArrayList<File>();
        String picked = pickedFolder(c, "retroarch");
        if (!picked.isEmpty()) {
            File p = new File(picked);
            if (p.getParentFile() != null) dirs.add(new File(p.getParentFile(), "states"));
            dirs.add(p); // some people keep states and saves in one folder
        }
        File defStates = new File("/storage/emulated/0/RetroArch/states");
        dirs.add(defStates);
        if (rom.file.getParentFile() != null) dirs.add(rom.file.getParentFile()); // "states in the content folder"
        w.state = findNewest(name, dirs, true);
        if (w.state != null) {
            w.stateTarget = w.state;
            return;
        }
        // No auto state yet. Where it went last time (remembered when one was set aside on import) comes first.
        String last = Prefs.get(c, stateKey(rom), "");
        if (!last.isEmpty()) {
            w.stateTarget = new File(last);
            return;
        }
        // Otherwise mirror where the save is: saves/mGBA/x.srm -> states/mGBA/x.state.auto, a save next to the game
        // means states are next to it too.
        if (!w.files.isEmpty()) {
            File dir = w.files.get(0).getParentFile();
            if (dir != null && dir.equals(rom.file.getParentFile())) {
                w.stateTarget = new File(dir, name);
                return;
            }
            if (dir != null && "saves".equals(dir.getName()) && dir.getParentFile() != null) {
                File st = new File(dir.getParentFile(), "states");
                if (st.isDirectory()) {
                    w.stateTarget = new File(st, name);
                    return;
                }
            }
            File up = dir == null ? null : dir.getParentFile();
            if (up != null && "saves".equals(up.getName()) && up.getParentFile() != null) {
                File st = new File(up.getParentFile(), "states");
                if (st.isDirectory()) {
                    w.stateTarget = new File(new File(st, dir.getName()), name);
                    return;
                }
            }
        }
        if (defStates.isDirectory()) w.stateTarget = new File(defStates, name);
    }

    private static String stateKey(RomIndex.Rom rom) {
        return "saves.statePath." + rom.sys.folder + "/" + rom.rel;
    }

    private static File newer(File best, File f) {
        if (!f.isFile()) return best;
        return best == null || f.lastModified() > best.lastModified() ? f : best;
    }

    /** Joey64: the files in its save folder whose name holds the game's name (SUPER MARIO 64.eep and so on). */
    private static void findN64(Where w, RomIndex.Rom rom) {
        File root = new File(w.folder);
        w.base = root;
        w.unpackTo = root;
        w.multi = true;
        if (!root.isDirectory()) {
            w.problem = "The Joey64 folder isn't there any more. Choose it again.";
            return;
        }
        String want = squash(stripTags(rom.name));
        if (want.length() < 3) return;
        List<File> found = new ArrayList<File>();
        walk(root, 0, 3, found);
        for (File f : found) {
            String n = f.getName();
            int dot = n.lastIndexOf('.');
            if (dot <= 0) continue;
            String ext = n.substring(dot + 1).toLowerCase(Locale.ROOT);
            boolean saveExt = false;
            for (String e : N64_EXT) if (e.equals(ext)) saveExt = true;
            if (!saveExt) continue;
            if (squash(n.substring(0, dot)).contains(want)) w.files.add(f);
        }
    }

    /**
     * Azahar (3DS): a game's save is a folder in the emulated SD card of Azahar's user folder, named after the game's
     * title ID, read from the game file itself:
     *   sdmc/Nintendo 3DS/000…0/000…0/title/00040000/0005c900/data/00000001/  (the save's files)
     *   …/data/00000001.metadata                                             (Azahar's note on the save's format)
     * Everything under data/ is the save, so it goes to and comes back from a zip as a whole.
     */
    private static void find3ds(Where w, RomIndex.Rom rom) {
        File root = new File(w.folder);
        if (!root.isDirectory()) {
            w.problem = "The Azahar folder isn't there any more. Choose it again.";
            return;
        }
        File n3ds = null;
        for (File f : new File[] {new File(root, "sdmc/Nintendo 3DS"), new File(root, "Nintendo 3DS"), root}) {
            if (f.getName().equals("Nintendo 3DS") && f.isDirectory()) {
                n3ds = f;
                break;
            }
        }
        if (n3ds == null) {
            w.problem = "That isn't Azahar's user folder (there's no sdmc folder in it). Choose the folder you picked when you set up Azahar.";
            return;
        }
        long id = titleId(rom.file);
        if (id == 0) {
            w.problem = "Couldn't read this game's title ID from its file. Save Manager works with decrypted .3ds, .cci, .cxi and .cia files.";
            return;
        }
        String zeros = "00000000000000000000000000000000";
        File data = new File(n3ds, zeros + "/" + zeros + "/title/" + String.format(Locale.ROOT, "%08x/%08x", id >>> 32, id & 0xffffffffL) + "/data");
        w.base = data;
        w.unpackTo = data;
        w.multi = true;
        if (data.isDirectory()) walk(data, 0, 8, w.files);
    }

    /**
     * PPSSPP (PSP): a game's saves are folders in PSP/SAVEDATA named after the game's ID with something added
     * (ULUS10041DATA00, ULUS10041SAVE01). The ID is read from the game file itself (DiscId), and every matching folder
     * travels together in one zip.
     */
    private static void findPsp(Where w, RomIndex.Rom rom) {
        File root = new File(w.folder);
        if (!root.isDirectory()) {
            w.problem = "The PPSSPP folder isn't there any more. Choose it again.";
            return;
        }
        File saves = null;
        for (File f : new File[] {new File(root, "PSP/SAVEDATA"), new File(root, "SAVEDATA"), root}) {
            if (f.getName().equals("SAVEDATA") && f.isDirectory()) {
                saves = f;
                break;
            }
        }
        if (saves == null) {
            w.problem = "That isn't PPSSPP's folder (there's no PSP/SAVEDATA in it). Choose the folder set as PPSSPP's memory stick folder.";
            return;
        }
        String id = DiscInfo.gameId(rom.file, RaHash.folderOf(rom));
        if (id.isEmpty()) {
            w.problem = "Couldn't read this game's ID from its file. Save Manager works with PSP games kept as ISO, CSO, CHD or PBP files.";
            return;
        }
        w.base = saves;
        w.unpackTo = saves;
        w.multi = true;
        File[] dirs = saves.listFiles();
        if (dirs == null) return;
        for (File d : dirs) {
            if (d.isDirectory() && d.getName().toUpperCase(Locale.ROOT).startsWith(id)) walk(d, 0, 3, w.files);
        }
    }

    /**
     * ARMSX2 and the other PS2 emulators built on PCSX2: with folder memory cards, each save is a folder inside the
     * card's folder, named with the game's ID (BASLUS-20062GTA3). The ID comes from the disc (DiscId). File memory
     * cards (one .ps2 file holding every game's saves) can't be split by game, so those are only explained.
     */
    private static void findPs2(Where w, RomIndex.Rom rom) {
        File root = new File(w.folder);
        if (!root.isDirectory()) {
            w.problem = "The memory card folder isn't there any more. Choose it again.";
            return;
        }
        List<File> cards = new ArrayList<File>();
        boolean fileCards = false;
        if (new File(root, "_pcsx2_superblock").isFile()) {
            cards.add(root);
        } else {
            for (File dir : new File[] {root, new File(root, "memcards")}) {
                File[] list = dir.listFiles();
                if (list == null) continue;
                for (File f : list) {
                    if (!f.getName().toLowerCase(Locale.ROOT).endsWith(".ps2")) continue;
                    if (f.isDirectory() && new File(f, "_pcsx2_superblock").isFile()) cards.add(f);
                    else if (f.isFile()) fileCards = true;
                }
            }
        }
        if (cards.isEmpty()) {
            w.problem = fileCards
                    ? "These memory cards are file cards, which keep every game's saves in one file. Save Manager needs folder memory cards: in " + w.emuLabel + "'s memory card settings, convert the card to a folder card, then choose its folder here."
                    : "That isn't a memory card folder. Choose " + w.emuLabel + "'s memcards folder, with folder memory cards in it.";
            return;
        }
        String id = DiscInfo.gameId(rom.file, RaHash.folderOf(rom)).replaceAll("[^A-Za-z0-9]", "").toUpperCase(Locale.ROOT);
        if (id.isEmpty()) {
            w.problem = "Couldn't read this game's ID from its file. Save Manager works with PS2 games kept as ISO, BIN/CUE, CSO or CHD files.";
            return;
        }
        // one card: paths in the zip start inside it; several: they start with the card's folder name
        File base = cards.size() == 1 ? cards.get(0) : cards.get(0).getParentFile();
        for (File c : cards) {
            if (!base.equals(c.getParentFile()) && !base.equals(c)) {
                base = root; // cards found in two different folders
                break;
            }
        }
        w.base = base;
        w.unpackTo = base;
        w.multi = true;
        for (File card : cards) {
            File[] saves = card.listFiles();
            if (saves == null) continue;
            for (File d : saves) {
                if (!d.isDirectory()) continue;
                String n = d.getName().replaceAll("[^A-Za-z0-9]", "").toUpperCase(Locale.ROOT);
                if (n.contains(id)) walk(d, 0, 3, w.files);
            }
        }
    }

    /** A 3DS game's title ID (0 when it can't be read): from a .3ds/.cci (NCSD), .cxi (NCCH) or .cia file. */
    static long titleId(File f) {
        try (java.io.RandomAccessFile r = new java.io.RandomAccessFile(f, "r")) {
            byte[] h = new byte[0x200];
            r.readFully(h);
            String magic = new String(h, 0x100, 4, java.nio.charset.StandardCharsets.US_ASCII);
            if (magic.equals("NCSD") || magic.equals("NCCH")) {
                long id = le64(h, magic.equals("NCSD") ? 0x108 : 0x118);
                return (id >>> 32) == 0x00040000L ? id : 0;
            }
            // CIA: header, certificates, ticket, then the TMD, each starting on a 64-byte boundary. The title ID is in
            // the TMD's header, after its signature.
            long headerSize = le32(h, 0), certSize = le32(h, 8), ticketSize = le32(h, 12), tmdSize = le32(h, 16);
            if (headerSize != 0x2020 || tmdSize < 0xC4) return 0;
            long tmd = align64(headerSize) + align64(certSize) + align64(ticketSize);
            byte[] t = new byte[4];
            r.seek(tmd);
            r.readFully(t);
            int sigType = ((t[0] & 0xff) << 24) | ((t[1] & 0xff) << 16) | ((t[2] & 0xff) << 8) | (t[3] & 0xff);
            long sigLen;
            switch (sigType) {
                case 0x10000: sigLen = 0x200 + 0x3C; break; // RSA-4096
                case 0x10001: sigLen = 0x100 + 0x3C; break; // RSA-2048
                case 0x10002: sigLen = 0x3C + 0x40; break;  // ECDSA
                case 0x10003: sigLen = 0x200 + 0x3C; break;
                case 0x10004: sigLen = 0x100 + 0x3C; break;
                case 0x10005: sigLen = 0x3C + 0x40; break;
                default: return 0;
            }
            byte[] id = new byte[8];
            r.seek(tmd + 4 + sigLen + 0x4C);
            r.readFully(id);
            long v = 0;
            for (byte b : id) v = (v << 8) | (b & 0xff); // big-endian in the TMD
            return (v >>> 32) == 0x00040000L ? v : 0;
        } catch (Exception e) {
            return 0;
        }
    }

    private static long le64(byte[] b, int o) {
        long v = 0;
        for (int i = 7; i >= 0; i--) v = (v << 8) | (b[o + i] & 0xff);
        return v;
    }

    private static long le32(byte[] b, int o) {
        return (b[o] & 0xffL) | (b[o + 1] & 0xffL) << 8 | (b[o + 2] & 0xffL) << 16 | (b[o + 3] & 0xffL) << 24;
    }

    private static long align64(long v) {
        return (v + 63) & ~63L;
    }

    private static void walk(File dir, int depth, int max, List<File> out) {
        File[] list = dir.listFiles();
        if (list == null) return;
        for (File f : list) {
            if (f.isFile()) out.add(f);
            else if (f.isDirectory() && depth < max && !f.getName().startsWith(".")) walk(f, depth + 1, max, out);
        }
    }


    // ---------------------------------------------------------------------------------------------------------------
    // Packing a save, and the backup files

    /** The save as one file's bytes: the file itself, or a zip of every file (paths kept under base). */
    static byte[] pack(Where w) throws Exception {
        if (!w.multi && w.files.size() == 1) return readAll(w.files.get(0));
        ByteArrayOutputStream bytes = new ByteArrayOutputStream();
        long total = 0;
        try (ZipOutputStream z = new ZipOutputStream(bytes)) {
            String basePath = w.base.getCanonicalPath();
            for (File f : w.files) {
                total += f.length();
                if (total > MAX_BYTES) throw new Exception("This save is too big to back up (over 64 MB).");
                String rel = f.getCanonicalPath().substring(basePath.length() + 1).replace('\\', '/');
                z.putNextEntry(new ZipEntry(rel));
                z.write(readAll(f));
                z.closeEntry();
            }
        }
        return bytes.toByteArray();
    }

    /** The file name the save travels under: Little Nemo.srm, or Ridge Racer.zip for several files. */
    static String fileName(Where w) {
        if (!w.multi && w.files.size() == 1) {
            String n = w.files.get(0).getName();
            int dot = n.lastIndexOf('.');
            return w.rom.name + (dot > 0 ? n.substring(dot) : "");
        }
        if (!w.multi) return w.rom.name + (w.newTarget != null ? dotExt(w.newTarget.getName()) : ".sav");
        return w.rom.name + ".zip";
    }

    private static String dotExt(String n) {
        int dot = n.lastIndexOf('.');
        return dot > 0 ? n.substring(dot) : "";
    }

    static File backupDir(Context c, RomIndex.Rom rom) {
        return new File(new File(DataStore.root(c), "Backup saves"), rom.sys.folder);
    }

    /** This game's backup on the device (any extension), or null. */
    static File localBackup(Context c, RomIndex.Rom rom) {
        return named(backupDir(c, rom), rom.name);
    }

    /** The backup before the latest one, or null. */
    static File previousBackup(Context c, RomIndex.Rom rom) {
        return named(backupDir(c, rom), rom.name + PREVIOUS);
    }

    /** The save that was there before the last import, or null. */
    static File oldSave(Context c, RomIndex.Rom rom) {
        return named(backupDir(c, rom), rom.name + BEFORE_IMPORT);
    }

    /** The auto save state's backup on the device, the one before it, and the one from before the last import. */
    static File stateBackup(Context c, RomIndex.Rom rom) {
        return named(backupDir(c, rom), rom.name + STATE);
    }

    static File statePrevious(Context c, RomIndex.Rom rom) {
        return named(backupDir(c, rom), rom.name + STATE + PREVIOUS);
    }

    static File stateOld(Context c, RomIndex.Rom rom) {
        return named(backupDir(c, rom), rom.name + STATE + BEFORE_IMPORT);
    }

    static String stateName(RomIndex.Rom rom) {
        return rom.name + STATE_EXT;
    }

    /** A file name that is an auto save state (Little Nemo.state.auto, or a backup like Little Nemo (auto state).auto). */
    static boolean isStateName(String n) {
        String l = n == null ? "" : n.toLowerCase(Locale.ROOT);
        return l.endsWith(STATE_EXT) || l.endsWith(".auto");
    }

    private static File named(File dir, String stem) {
        File[] list = dir.listFiles();
        if (list == null) return null;
        for (File f : list) {
            String n = f.getName();
            int dot = n.lastIndexOf('.');
            if (f.isFile() && dot > 0 && n.substring(0, dot).equals(stem) && !n.endsWith(".tmp")) return f;
        }
        return null;
    }

    /** Replaces the game's one backup (stem) with this save, whatever its extension was before. */
    static File writeBackup(Context c, RomIndex.Rom rom, String stem, String fileName, byte[] data) throws Exception {
        File dir = backupDir(c, rom);
        if (!dir.isDirectory() && !dir.mkdirs()) throw new Exception("Couldn't make the Backup saves folder.");
        File old = named(dir, stem);
        File out = new File(dir, stem + dotExt(fileName));
        File tmp = new File(dir, stem + ".tmp");
        writeAll(tmp, data);
        if (old != null && !old.equals(out)) old.delete();
        if (out.exists()) out.delete();
        if (!tmp.renameTo(out)) throw new Exception("Couldn't write the backup.");
        return out;
    }

    /**
     * Backs the save and the auto save state up: replaces the game's backups on this device and, when cloud sync is on,
     * on Google Drive. With onlyChanged, each is backed up only when it's newer than its backup. Returns what happened,
     * in words for the person (null when there was nothing new).
     */
    static String backup(Context c, Where w, long gameId, boolean onlyChanged) throws Exception {
        boolean doSave = !w.files.isEmpty();
        if (doSave && onlyChanged) {
            File local = localBackup(c, w.rom);
            doSave = local == null || newest(w.files) > local.lastModified();
        }
        boolean doState = w.state != null;
        if (doState && onlyChanged) {
            File local = stateBackup(c, w.rom);
            doState = local == null || w.state.lastModified() > local.lastModified();
        }
        if (!doSave && !doState) return null;
        String token = CloudSync.saveToken(c);
        String driveError = null;
        if (doSave) {
            driveError = store(c, w.rom, w.rom.name, fileName(w), pack(w), newest(w.files), token, driveName(gameId, w.rom), w.emu);
        }
        if (doState) {
            String e = store(c, w.rom, w.rom.name + STATE, stateName(w.rom), readAll(w.state), w.state.lastModified(),
                    token, stateDriveName(gameId, w.rom), w.emu);
            if (driveError == null) driveError = e;
        }
        if (token == null) return "Backed up on this device.";
        if (driveError == null) return "Backed up on this device and Google Drive.";
        return "Backed up on this device. Google Drive didn't take it: " + driveError;
    }

    /** One backup (the save, or the auto state): the device copy, then Drive. Returns Drive's error, or null. */
    private static String store(Context c, RomIndex.Rom rom, String stem, String name, byte[] data, long saved,
                                String token, String driveName, String emu) throws Exception {
        // the backup being replaced becomes the previous backup (unless it's the very same file)
        File last = named(backupDir(c, rom), stem);
        if (last != null) {
            byte[] lastData = readAll(last);
            if (!java.util.Arrays.equals(lastData, data)) {
                File prev = writeBackup(c, rom, stem + PREVIOUS, last.getName(), lastData);
                prev.setLastModified(last.lastModified());
            }
        }
        File out = writeBackup(c, rom, stem, name, data);
        out.setLastModified(saved); // the backup carries the file's own date, to tell later if it is newer or older
        if (token == null) return null;
        try {
            org.json.JSONObject f = CloudSync.saveFind(token, driveName);
            String file = name.length() > 100 ? name.substring(name.length() - 100) : name;
            org.json.JSONObject props = new org.json.JSONObject().put("file", file).put("saved", String.valueOf(saved))
                    .put("device", (android.os.Build.MANUFACTURER + " " + android.os.Build.MODEL).trim()).put("emu", emu);
            CloudSync.saveUpload(token, f.optString("id", ""), driveName, data, props);
            return null;
        } catch (Exception e) {
            return e.getMessage() == null ? "unknown error" : e.getMessage();
        }
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Automatic backups: every time a game started from here closes, its save is backed up the same way as Back up
    // when it changed since the last backup. On unless turned off in Launcher settings. Noticing the game close needs
    // usage access, like "Back to tracker after a game".

    /** The RetroAchievements game the next launch is for (set by the page's Play), so Drive finds the same backup. */
    static volatile long nextGameId;
    private static volatile RomIndex.Rom runningRom;
    private static volatile long runningGameId;

    static boolean autoOn(Context c) {
        return !"0".equals(Prefs.get(c, "saves.auto", "1"));
    }

    static void setAutoOn(Context c, boolean on) {
        Prefs.put(c, "saves.auto", on ? "1" : "0");
    }

    private static String autoKey(RomIndex.Rom rom) {
        return "saves.autoAt." + rom.sys.folder + "/" + rom.rel;
    }

    /** When this game was last backed up automatically (0: never). */
    static long autoAt(Context c, RomIndex.Rom rom) {
        try {
            return Long.parseLong(Prefs.get(c, autoKey(rom), "0"));
        } catch (Exception e) {
            return 0;
        }
    }

    static void gameStarted(RomIndex.Rom rom) {
        runningRom = rom;
        runningGameId = nextGameId;
        nextGameId = 0;
    }

    static void gameEnded(Context ctx, final String closePkg) {
        final RomIndex.Rom rom = runningRom;
        final long gameId = runningGameId;
        runningRom = null;
        final Context c = ctx.getApplicationContext();
        final boolean backup = rom != null && autoOn(c);
        if (!backup && closePkg == null) return;
        IO.execute(new Runnable() {
            @Override
            public void run() {
                try {
                    // Close the emulator first (if that's on), so its save is finished before it's backed up. Otherwise
                    // the emulator can still be writing the save as it goes to the background: give it a moment.
                    boolean closed = closePkg != null && EmuCloser.wanted(c) && EmuCloser.closeNow(c, closePkg);
                    if (!backup) return;
                    Thread.sleep(closed ? 500 : 3000);
                    if (!filesAccess()) return;
                    Where w = locate(c, rom);
                    if (!w.supported || w.needFolder) return;
                    // only what changed since the last backup (the save, the auto state, or both)
                    if (backup(c, w, gameId, true) == null) return;
                    Prefs.put(c, autoKey(rom), String.valueOf(System.currentTimeMillis()));
                } catch (Exception ignored) {
                    // an automatic backup that can't be made is tried again after the next game
                }
            }
        });
    }

    /** The Drive name for this game's backup: by RetroAchievements game, so another device finds it whatever the ROM is called. */
    static String driveName(long gameId, RomIndex.Rom rom) {
        return gameId > 0 ? "save-ra" + gameId : "save-" + rom.sys.folder + "-" + squash(stripTags(rom.name));
    }

    /** The auto save state's Drive name: the save's with -state on the end, so it never takes the save's place. */
    static String stateDriveName(long gameId, RomIndex.Rom rom) {
        return driveName(gameId, rom) + "-state";
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Putting a save in place

    /**
     * Writes a save (one file, or a zip of several) where the emulator reads it. The save that was there is kept
     * first as the "before import" copy, unless keepOld is false (going back to that old save).
     */
    static void put(Context c, Where w, String fileName, byte[] data, boolean keepOld) throws Exception {
        boolean zipped = fileName.toLowerCase(Locale.ROOT).endsWith(".zip") || looksZip(data);
        if (w.multi && !zipped) throw new Exception("This save is from a different emulator and can't be used with " + w.emuLabel + ".");
        if (!w.multi && zipped) throw new Exception("This save is from a different emulator and can't be used with " + w.emuLabel + ".");
        if (keepOld && !w.files.isEmpty()) writeBackup(c, w.rom, w.rom.name + BEFORE_IMPORT, fileName(w), pack(w));
        if (!w.multi) {
            File target = w.newTarget;
            if (target == null) throw new Exception("Start the game in " + w.emuLabel + " and save once in game, then import.");
            File dir = target.getParentFile();
            if (dir != null && !dir.isDirectory()) dir.mkdirs();
            writeAll(target, data);
            return;
        }
        File dest = w.unpackTo;
        if (dest == null) throw new Exception("There's nowhere to put this save.");
        if (!dest.isDirectory() && !dest.mkdirs()) throw new Exception("Couldn't open the save folder.");
        String destPath = dest.getCanonicalPath();
        // the game's old files go first, so a save with fewer files doesn't leave stale ones behind
        for (File f : w.files) f.delete();
        try (ZipInputStream z = new ZipInputStream(new ByteArrayInputStream(data))) {
            ZipEntry e;
            byte[] buf = new byte[64 * 1024];
            while ((e = z.getNextEntry()) != null) {
                if (e.isDirectory()) continue;
                File out = new File(dest, e.getName());
                if (!out.getCanonicalPath().startsWith(destPath + File.separator)) continue; // no paths outside the folder
                File parent = out.getParentFile();
                if (parent != null && !parent.isDirectory()) parent.mkdirs();
                try (FileOutputStream o = new FileOutputStream(out)) {
                    int n;
                    while ((n = z.read(buf)) > 0) o.write(buf, 0, n);
                }
            }
        }
    }

    /** Writes an auto save state where RetroArch loads it. */
    static void putState(Where w, byte[] data) throws Exception {
        File target = w.stateTarget;
        if (target == null) {
            throw new Exception("Couldn't find RetroArch's states folder. Turn on Auto Save State in RetroArch, play and close the game once, then import.");
        }
        File dir = target.getParentFile();
        if (dir != null && !dir.isDirectory()) dir.mkdirs();
        writeAll(target, data);
    }

    /**
     * Imports a save, an auto save state, or both (either can be null). What was there is kept first as the
     * "before import" copies, so Go back to old save undoes it. A save brought in without a state still moves the
     * current auto state aside, or RetroArch would start the game from that state and the imported save would seem
     * not to have worked.
     */
    static void importPair(Context c, Where w, String saveName, byte[] save, byte[] state) throws Exception {
        RomIndex.Rom rom = w.rom;
        if (save == null && state == null) throw new Exception("That backup is empty.");
        if (save != null) {
            // checked before anything is moved, so a save that doesn't fit leaves everything as it was
            boolean zipped = saveName.toLowerCase(Locale.ROOT).endsWith(".zip") || looksZip(save);
            if (w.multi != zipped) throw new Exception("This save is from a different emulator and can't be used with " + w.emuLabel + ".");
            if (!w.multi && w.newTarget == null) throw new Exception("Start the game in " + w.emuLabel + " and save once in game, then import.");
        }
        if (state != null && w.stateTarget == null) {
            throw new Exception("Couldn't find RetroArch's states folder. Turn on Auto Save State in RetroArch, play and close the game once, then import.");
        }
        // the old copies always match this import: a stale one from an earlier import must not come back
        if (save != null) {
            if (w.files.isEmpty()) deleteNamed(c, rom, rom.name + BEFORE_IMPORT);
            put(c, w, saveName, save, true);
        } else {
            deleteNamed(c, rom, rom.name + BEFORE_IMPORT);
        }
        if (!w.hasState) return;
        if (w.state != null) {
            writeBackup(c, rom, rom.name + STATE + BEFORE_IMPORT, stateName(rom), readAll(w.state));
            Prefs.put(c, stateKey(rom), w.state.getAbsolutePath());
            if (state == null) w.state.delete();
        } else {
            deleteNamed(c, rom, rom.name + STATE + BEFORE_IMPORT);
        }
        if (state != null) putState(w, state);
    }

    /** Puts back the save and auto state from before the last import; what they replace become the old ones. */
    static boolean goBack(Context c, Where w) throws Exception {
        RomIndex.Rom rom = w.rom;
        File old = oldSave(c, rom);
        File oldState = stateOld(c, rom);
        if (old == null && oldState == null) return false;
        if (old != null) {
            byte[] oldData = readAll(old);
            String oldName = old.getName();
            byte[] current = w.files.isEmpty() ? null : pack(w);
            String currentName = w.files.isEmpty() ? null : fileName(w);
            put(c, w, oldName, oldData, false);
            if (current != null) {
                File swapped = writeBackup(c, rom, rom.name + BEFORE_IMPORT, currentName, current);
                swapped.setLastModified(System.currentTimeMillis());
            } else {
                old.delete();
            }
        }
        if (oldState != null) {
            byte[] oldData = readAll(oldState);
            byte[] current = w.state == null ? null : readAll(w.state);
            putState(w, oldData);
            if (current != null) {
                File swapped = writeBackup(c, rom, rom.name + STATE + BEFORE_IMPORT, stateName(rom), current);
                swapped.setLastModified(System.currentTimeMillis());
            } else {
                oldState.delete();
            }
        } else if (w.state != null && old != null) {
            // there was no auto state before the import, so the one there now (brought in, or written since by
            // RetroArch) would start the game from it instead of the old save: take it away
            w.state.delete();
        }
        return true;
    }

    private static void deleteNamed(Context c, RomIndex.Rom rom, String stem) {
        File f = named(backupDir(c, rom), stem);
        if (f != null) f.delete();
    }

    private static boolean looksZip(byte[] d) {
        return d.length > 4 && d[0] == 'P' && d[1] == 'K' && d[2] == 3 && d[3] == 4;
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Sharing

    static void share(Activity act, String fileName, byte[] data) throws Exception {
        File dir = new File(act.getCacheDir(), "shared_saves");
        if (dir.isDirectory()) {
            File[] old = dir.listFiles();
            if (old != null) for (File f : old) f.delete();
        } else {
            dir.mkdirs();
        }
        File out = new File(dir, fileName.replaceAll("[\\\\/:*?\"<>|]", "_"));
        writeAll(out, data);
        final Uri uri = FileProvider.getUriForFile(act, act.getPackageName() + ".fileprovider", out);
        final Intent send = new Intent(Intent.ACTION_SEND);
        send.setType("application/octet-stream");
        send.putExtra(Intent.EXTRA_STREAM, uri);
        send.putExtra(Intent.EXTRA_SUBJECT, out.getName());
        send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        final Activity a = act;
        act.runOnUiThread(new Runnable() {
            @Override
            public void run() {
                Intent chooser = Intent.createChooser(send, "Share save");
                chooser.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                a.startActivity(chooser);
            }
        });
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Small helpers

    static byte[] readAll(File f) throws Exception {
        if (f.length() > MAX_BYTES) throw new Exception("This save is too big (over 64 MB).");
        try (InputStream in = new FileInputStream(f)) {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[64 * 1024];
            int n;
            while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
            return out.toByteArray();
        }
    }

    static void writeAll(File f, byte[] data) throws Exception {
        try (FileOutputStream out = new FileOutputStream(f)) {
            out.write(data);
        }
    }

    /** "Super Mario 64 (USA) [!]" -> "Super Mario 64". */
    static String stripTags(String s) {
        return s.replaceAll("\\s*[\\(\\[][^\\)\\]]*[\\)\\]]", "").trim();
    }

    /** Letters and digits only, lower case, accents dropped: for matching names written differently. */
    static String squash(String s) {
        String n = Normalizer.normalize(s, Normalizer.Form.NFD).replaceAll("\\p{M}", "");
        return n.toLowerCase(Locale.ROOT).replaceAll("[^a-z0-9]", "");
    }

    static long newest(List<File> files) {
        long t = 0;
        for (File f : files) t = Math.max(t, f.lastModified());
        return t;
    }

    static long size(List<File> files) {
        long t = 0;
        for (File f : files) t += f.length();
        return t;
    }

    static String b64(byte[] d) {
        return Base64.encodeToString(d, Base64.NO_WRAP);
    }

    static byte[] unb64(String s) {
        return Base64.decode(s, Base64.DEFAULT);
    }

    static boolean filesAccess() {
        try {
            return Environment.isExternalStorageManager();
        } catch (Exception e) {
            return false;
        }
    }
}
