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
import java.io.RandomAccessFile;
import java.text.Normalizer;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.zip.Inflater;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;
import java.util.zip.ZipOutputStream;

/**
 * Save Manager: a game's in-game save (never save states) for the emulators whose saves another app can reach:
 * RetroArch, WatermelonDS, PPSSPP, Joey64 and ARMSX2. It backs the save up (one copy per game, in
 * GameLogTracker/Backup saves and on Google Drive when cloud sync is on), shares it, imports one (keeping the save
 * that was there as "before import" first) and puts that old save back.
 *
 * A save is one file (RetroArch .srm, a DS .sav) or several (a PSP game's save folders, a PS2 game's folders on a
 * folder memory card, an N64 game's files), which travel as one .zip. Nothing is touched while a game is running.
 */
final class SaveManager {

    private SaveManager() {}

    static final ExecutorService IO = Executors.newSingleThreadExecutor();

    /** Emulators a folder has to be picked for (Android doesn't tell other apps where they keep their saves). */
    private static final String[] PICKED = {"watermelonds", "ppsspp", "joey64", "armsx2"};
    private static final String[] N64_EXT = {"eep", "sra", "fla", "mpk", "srm", "sav", "eeprom", "sram", "flash"};
    private static final long MAX_BYTES = 64L * 1024 * 1024;
    static final String BEFORE_IMPORT = " (before import)";

    /** Everything about one game's save, worked out fresh each time. */
    static final class Where {
        RomIndex.Rom rom;
        String emu = "";
        String emuLabel = "";
        /** RetroArch's core for this game (empty for a standalone emulator). */
        String core = "";
        /** ARMSX2: the folder memory card the game's saves are on (or the first one), for imports. */
        String card = "";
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

    static Where locate(Activity act, RomIndex.Rom rom) {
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
        if (needsPick(w.emu) && w.folder.isEmpty() && !"watermelonds".equals(w.emu)) {
            w.needFolder = true;
            return w;
        }
        try {
            switch (w.emu) {
                case "retroarch":
                    findSingle(w, rom, ".srm", raDirs(act, rom), true);
                    break;
                case "watermelonds":
                    findSingle(w, rom, ".sav", dsDirs(act, rom), false);
                    break;
                case "joey64":
                    findN64(w, rom);
                    break;
                case "ppsspp":
                    findPsp(w, rom);
                    break;
                case "armsx2":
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

    private static List<File> dsDirs(Context c, RomIndex.Rom rom) {
        List<File> dirs = new ArrayList<File>();
        String picked = pickedFolder(c, "watermelonds");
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
        File best = null;
        for (File d : dirs) {
            if (!d.isDirectory()) continue;
            best = newer(best, new File(d, name));
            if (!subfolders) continue;
            File[] subs = d.listFiles();
            if (subs == null) continue;
            for (File s : subs) if (s.isDirectory()) best = newer(best, new File(s, name));
        }
        if (best != null) {
            w.files.add(best);
            w.base = best.getParentFile();
        }
        // an import with no save yet: next to where this emulator puts saves, when that's known for sure
        if ("watermelonds".equals(w.emu)) {
            File d = !w.folder.isEmpty() ? new File(w.folder) : rom.file.getParentFile();
            w.newTarget = new File(d, name);
        } else if (!w.folder.isEmpty()) {
            w.newTarget = new File(w.folder, name);
        }
        if (best != null) w.newTarget = best;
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

    private static void walk(File dir, int depth, int max, List<File> out) {
        File[] list = dir.listFiles();
        if (list == null) return;
        for (File f : list) {
            if (f.isFile()) out.add(f);
            else if (f.isDirectory() && depth < max && !f.getName().startsWith(".")) walk(f, depth + 1, max, out);
        }
    }

    /** PPSSPP: the game's folders in PSP/SAVEDATA, which start with its game ID (ULUS10041...). */
    private static void findPsp(Where w, RomIndex.Rom rom) {
        // the folder picked in PPSSPP (holding PSP/), or PSP or SAVEDATA itself
        File root = new File(w.folder);
        File sd;
        if (root.getName().equalsIgnoreCase("SAVEDATA")) sd = root;
        else if (new File(root, "SAVEDATA").isDirectory()) sd = new File(root, "SAVEDATA");
        else sd = new File(root, "PSP/SAVEDATA");
        w.base = sd;
        w.unpackTo = sd;
        w.multi = true;
        String id = pspGameId(rom.file);
        if (id == null) {
            w.problem = "Save Manager can't read this game's ID from a " + ext(rom.file) + " file. It works with ISO, CSO and PBP files.";
            return;
        }
        File[] list = sd.listFiles();
        if (list == null) return;
        for (File f : list) if (f.isDirectory() && f.getName().toUpperCase(Locale.ROOT).startsWith(id)) addTree(f, w.files);
    }

    /** ARMSX2: the game's folders on its folder memory cards (memcards/Mcd001.ps2/BASLUS-21050...). */
    private static void findPs2(Where w, RomIndex.Rom rom) {
        File root = new File(w.folder);
        File mc = root.getName().equalsIgnoreCase("memcards") ? root : new File(root, "memcards");
        w.base = mc;
        w.unpackTo = mc;
        w.multi = true;
        if (!mc.isDirectory()) {
            w.problem = "There's no memcards folder in the ARMSX2 folder you chose. Choose the folder you picked in ARMSX2.";
            return;
        }
        List<File> cards = new ArrayList<File>();
        boolean fileCards = false;
        File[] list = mc.listFiles();
        if (list != null) {
            for (File f : list) {
                if (f.isDirectory()) cards.add(f);
                else if (f.getName().toLowerCase(Locale.ROOT).endsWith(".ps2")) fileCards = true;
            }
        }
        if (cards.isEmpty()) {
            w.problem = fileCards
                    ? "ARMSX2 is using memory card files, which hold many games together. Make a folder memory card in ARMSX2 to manage saves for each game."
                    : "There's no memory card in the ARMSX2 folder yet.";
            return;
        }
        String serial = ps2Serial(rom.file);
        if (serial == null) {
            w.problem = "Save Manager can't read this game's ID from a " + ext(rom.file) + " file. It works with ISO and CSO files.";
            return;
        }
        w.card = cards.get(0).getName();
        String plain = serial.replace("-", "");
        for (File card : cards) {
            File[] games = card.listFiles();
            if (games == null) continue;
            for (File g : games) {
                String n = g.getName().toUpperCase(Locale.ROOT);
                if (g.isDirectory() && (n.contains(serial) || n.contains(plain))) {
                    if (w.files.isEmpty()) w.card = card.getName();
                    addTree(g, w.files);
                }
            }
        }
    }

    private static void addTree(File dir, List<File> out) {
        File[] list = dir.listFiles();
        if (list == null) return;
        for (File f : list) {
            if (f.isFile()) out.add(f);
            else if (f.isDirectory()) addTree(f, out);
        }
    }

    private static String ext(File f) {
        String n = f.getName();
        int dot = n.lastIndexOf('.');
        return dot > 0 ? n.substring(dot + 1).toUpperCase(Locale.ROOT) : "this";
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Reading game IDs from discs (ISO, or CSO: ISO in compressed blocks) and PSP PBP files

    private interface Disc {
        int read(long pos, byte[] buf, int len) throws Exception;

        void close();
    }

    private static Disc openDisc(File f) throws Exception {
        final RandomAccessFile raf = new RandomAccessFile(f, "r");
        byte[] magic = new byte[4];
        raf.readFully(magic);
        if (magic[0] == 'C' && magic[1] == 'I' && magic[2] == 'S' && magic[3] == 'O') return cso(raf);
        return new Disc() {
            public int read(long pos, byte[] buf, int len) throws Exception {
                raf.seek(pos);
                return raf.read(buf, 0, len);
            }

            public void close() {
                try {
                    raf.close();
                } catch (Exception ignored) {
                }
            }
        };
    }

    private static Disc cso(final RandomAccessFile raf) throws Exception {
        byte[] h = new byte[24];
        raf.seek(0);
        raf.readFully(h);
        final long total = le64(h, 8);
        final int block = (int) le32(h, 16);
        final int align = h[21] & 0xff;
        final int blocks = (int) ((total + block - 1) / block);
        final long[] index = new long[blocks + 1];
        byte[] ix = new byte[(blocks + 1) * 4];
        raf.seek(24);
        raf.readFully(ix);
        for (int i = 0; i <= blocks; i++) index[i] = le32(ix, i * 4);
        return new Disc() {
            public int read(long pos, byte[] buf, int len) throws Exception {
                int done = 0;
                while (done < len && pos < total) {
                    int b = (int) (pos / block);
                    int off = (int) (pos % block);
                    boolean plain = (index[b] & 0x80000000L) != 0;
                    long start = (index[b] & 0x7fffffffL) << align;
                    long end = (index[b + 1] & 0x7fffffffL) << align;
                    byte[] data = new byte[block];
                    if (plain) {
                        raf.seek(start);
                        raf.read(data, 0, block);
                    } else {
                        byte[] packed = new byte[(int) (end - start)];
                        raf.seek(start);
                        raf.readFully(packed);
                        Inflater inf = new Inflater(true);
                        inf.setInput(packed);
                        inf.inflate(data);
                        inf.end();
                    }
                    int n = Math.min(len - done, block - off);
                    System.arraycopy(data, off, buf, done, n);
                    done += n;
                    pos += n;
                }
                return done;
            }

            public void close() {
                try {
                    raf.close();
                } catch (Exception ignored) {
                }
            }
        };
    }

    /** A file in the disc's top folder (ISO 9660), or null. Only the first few KB are read. */
    private static byte[] rootFile(Disc d, String want, int maxLen) throws Exception {
        byte[] pvd = new byte[2048];
        if (d.read(16L * 2048, pvd, 2048) < 2048 || pvd[1] != 'C' || pvd[2] != 'D') return null;
        long dirLba = le32(pvd, 156 + 2);
        long dirLen = le32(pvd, 156 + 10);
        byte[] dir = new byte[(int) Math.min(dirLen, 64 * 1024)];
        d.read(dirLba * 2048, dir, dir.length);
        int i = 0;
        while (i < dir.length) {
            int len = dir[i] & 0xff;
            if (len == 0) { // records don't cross a sector: skip to the next one
                i = (i / 2048 + 1) * 2048;
                continue;
            }
            int nameLen = dir[i + 32] & 0xff;
            String name = new String(dir, i + 33, nameLen, "ISO-8859-1");
            int semi = name.indexOf(';');
            if (semi >= 0) name = name.substring(0, semi);
            if (name.equalsIgnoreCase(want)) {
                long lba = le32(dir, i + 2);
                int size = (int) Math.min(le32(dir, i + 10), maxLen);
                byte[] out = new byte[size];
                d.read(lba * 2048, out, size);
                return out;
            }
            i += len;
        }
        return null;
    }

    /** "ULUS10041" for a PSP game, from UMD_DATA.BIN on the disc or PARAM.SFO in a PBP. */
    static String pspGameId(File f) {
        String n = f.getName().toLowerCase(Locale.ROOT);
        try {
            if (n.endsWith(".pbp")) {
                RandomAccessFile raf = new RandomAccessFile(f, "r");
                try {
                    byte[] h = new byte[40];
                    raf.readFully(h);
                    long sfo = le32(h, 8);
                    long next = le32(h, 12);
                    byte[] p = new byte[(int) Math.min(next - sfo, 64 * 1024)];
                    raf.seek(sfo);
                    raf.readFully(p);
                    String id = sfoString(p, "DISC_ID");
                    return id == null ? null : id.replace("-", "").toUpperCase(Locale.ROOT);
                } finally {
                    raf.close();
                }
            }
            if (!(n.endsWith(".iso") || n.endsWith(".cso"))) return null;
            Disc d = openDisc(f);
            try {
                byte[] umd = rootFile(d, "UMD_DATA.BIN", 64);
                if (umd == null) return null;
                String s = new String(umd, "ISO-8859-1");
                int bar = s.indexOf('|');
                if (bar > 0) s = s.substring(0, bar);
                s = s.replace("-", "").trim().toUpperCase(Locale.ROOT);
                return s.matches("[A-Z]{4}\\d{5}") ? s : null;
            } finally {
                d.close();
            }
        } catch (Exception e) {
            return null;
        }
    }

    /** "SLUS-21050" for a PS2 game, from SYSTEM.CNF (BOOT2 = cdrom0:\SLUS_210.50;1). */
    static String ps2Serial(File f) {
        String n = f.getName().toLowerCase(Locale.ROOT);
        if (!(n.endsWith(".iso") || n.endsWith(".cso"))) return null;
        try {
            Disc d = openDisc(f);
            try {
                byte[] cnf = rootFile(d, "SYSTEM.CNF", 4096);
                if (cnf == null) return null;
                java.util.regex.Matcher m = java.util.regex.Pattern.compile("([A-Z]{4})[_-](\\d{3})\\.?(\\d{2})")
                        .matcher(new String(cnf, "ISO-8859-1").toUpperCase(Locale.ROOT));
                return m.find() ? m.group(1) + "-" + m.group(2) + m.group(3) : null;
            } finally {
                d.close();
            }
        } catch (Exception e) {
            return null;
        }
    }

    private static String sfoString(byte[] p, String key) throws Exception {
        if (p.length < 20 || p[1] != 'P' || p[2] != 'S' || p[3] != 'F') return null;
        long keys = le32(p, 8);
        long data = le32(p, 12);
        long count = le32(p, 16);
        for (int i = 0; i < count; i++) {
            int e = 20 + i * 16;
            int kOff = (p[e] & 0xff) | ((p[e + 1] & 0xff) << 8);
            long len = le32(p, e + 4);
            long dOff = le32(p, e + 12);
            int ks = (int) (keys + kOff);
            int ke = ks;
            while (ke < p.length && p[ke] != 0) ke++;
            if (key.equals(new String(p, ks, ke - ks, "ISO-8859-1"))) {
                int ds = (int) (data + dOff);
                int dl = (int) len;
                while (dl > 0 && p[ds + dl - 1] == 0) dl--;
                return new String(p, ds, dl, "UTF-8");
            }
        }
        return null;
    }

    private static long le32(byte[] b, int o) {
        return (b[o] & 0xffL) | ((b[o + 1] & 0xffL) << 8) | ((b[o + 2] & 0xffL) << 16) | ((b[o + 3] & 0xffL) << 24);
    }

    private static long le64(byte[] b, int o) {
        return le32(b, o) | (le32(b, o + 4) << 32);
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

    /** The save that was there before the last import, or null. */
    static File oldSave(Context c, RomIndex.Rom rom) {
        return named(backupDir(c, rom), rom.name + BEFORE_IMPORT);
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

    /** The Drive name for this game's backup: by RetroAchievements game, so another device finds it whatever the ROM is called. */
    static String driveName(long gameId, RomIndex.Rom rom) {
        return gameId > 0 ? "save-ra" + gameId : "save-" + rom.sys.folder + "-" + squash(stripTags(rom.name));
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
                String entry = e.getName();
                // a friend's PS2 save goes on your memory card, whatever theirs was called
                if (!w.card.isEmpty()) {
                    int slash = entry.indexOf('/');
                    if (slash > 0 && entry.substring(0, slash).toLowerCase(Locale.ROOT).endsWith(".ps2")) entry = w.card + entry.substring(slash);
                }
                File out = new File(dest, entry);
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
