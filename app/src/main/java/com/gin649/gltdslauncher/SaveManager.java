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
 * Save Manager: a game's in-game save (never save states) for the emulators whose saves another app can reach:
 * RetroArch, WatermelonDS, melonDS and Joey64. It backs the save up (one copy per game, in
 * GameLogTracker/Backup saves and on Google Drive when cloud sync is on), shares it, imports one (keeping the save
 * that was there as "before import" first) and puts that old save back.
 *
 * A save is one file (RetroArch .srm, a DS .sav) or several (an N64 game's files in Joey64), which travel as one .zip. Nothing is touched while a game is running.
 */
final class SaveManager {

    private SaveManager() {}

    static final ExecutorService IO = Executors.newSingleThreadExecutor();

    /** Emulators a folder has to be picked for (Android doesn't tell other apps where they keep their saves). */
    private static final String[] PICKED = {"watermelonds", "melonds", "joey64", "azahar"};
    private static final String[] N64_EXT = {"eep", "sra", "fla", "mpk", "srm", "sav", "eeprom", "sram", "flash"};
    private static final long MAX_BYTES = 64L * 1024 * 1024;
    static final String BEFORE_IMPORT = " (before import)";
    /** The backup before the latest one, so a save that went bad in game can't wipe out the last good copy. */
    static final String PREVIOUS = " (previous backup)";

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
                    break;
                case "watermelonds":
                case "melonds":
                    findSingle(w, rom, ".sav", dsDirs(act, w.emu, rom), false);
                    break;
                case "joey64":
                    findN64(w, rom);
                    break;
                case "azahar":
                    find3ds(w, rom);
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
     * Backs the save up: replaces the game's one backup on this device and, when cloud sync is on, on Google Drive.
     * Returns what happened, in words for the person.
     */
    static String backup(Context c, Where w, long gameId) throws Exception {
        long saved = newest(w.files);
        byte[] data = pack(w);
        String name = fileName(w);
        // the backup being replaced becomes the previous backup (unless it's the very same save)
        File last = localBackup(c, w.rom);
        if (last != null) {
            byte[] lastData = readAll(last);
            if (!java.util.Arrays.equals(lastData, data)) {
                File prev = writeBackup(c, w.rom, w.rom.name + PREVIOUS, last.getName(), lastData);
                prev.setLastModified(last.lastModified());
            }
        }
        File out = writeBackup(c, w.rom, w.rom.name, name, data);
        out.setLastModified(saved); // the backup carries the save's own date, to tell later if a save is newer or older
        String token = CloudSync.saveToken(c);
        if (token == null) return "Backed up on this device.";
        try {
            String driveName = driveName(gameId, w.rom);
            org.json.JSONObject f = CloudSync.saveFind(token, driveName);
            String file = name.length() > 100 ? name.substring(name.length() - 100) : name;
            org.json.JSONObject props = new org.json.JSONObject().put("file", file).put("saved", String.valueOf(saved))
                    .put("device", (android.os.Build.MANUFACTURER + " " + android.os.Build.MODEL).trim()).put("emu", w.emu);
            CloudSync.saveUpload(token, f.optString("id", ""), driveName, data, props);
            return "Backed up on this device and Google Drive.";
        } catch (Exception e) {
            return "Backed up on this device. Google Drive didn't take it: " + e.getMessage();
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
                    if (!w.supported || w.needFolder || w.files.isEmpty()) return;
                    File local = localBackup(c, rom);
                    if (local != null && newest(w.files) <= local.lastModified()) return; // nothing new since the last backup
                    backup(c, w, gameId);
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
