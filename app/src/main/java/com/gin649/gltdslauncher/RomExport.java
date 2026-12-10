package com.gin649.gltdslauncher;

import android.os.Environment;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Enumeration;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.zip.ZipEntry;
import java.util.zip.ZipFile;

/**
 * Gets a game's ROM ready for an Android port: ports take plain files, not .zip, .chd or .rvz. The result goes to
 * a "Roms for Ports" folder in the app's data folder (GameLogTracker) when other apps can reach it, otherwise to
 * Downloads/Roms for Ports. Zip files are unpacked, CHD becomes BIN/CUE (or ISO for DVD games), RVZ and the other
 * Dolphin formats become ISO, and N64 files are put in the .z64 byte order. Anything else is copied as it is.
 */
final class RomExport {

    private RomExport() {}

    static File outDir(android.content.Context ctx) {
        // The data folder only works when a port's file picker can see it: not the app's private folder, and not
        // anything under Android/data (Android hides those from other apps). Then Downloads is used instead.
        try {
            File root = DataStore.root(ctx);
            String path = root.getCanonicalPath();
            boolean hidden = path.startsWith(ctx.getFilesDir().getCanonicalPath()) || path.contains("/Android/data/")
                    || path.startsWith("/data/");
            if (!hidden && root.canWrite()) return new File(root, "Roms for Ports");
        } catch (Exception ignored) {
        }
        return new File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS), "Roms for Ports");
    }

    private static final Set<String> JUNK = new HashSet<String>(Arrays.asList(
            "txt", "nfo", "jpg", "jpeg", "png", "gif", "xml", "url", "diz", "sfv", "md5", "sha1", "pdf", "db", "ini", "dat"));

    /**
     * Prepares the ROM and returns the file to pick inside the port. A port that reads its ROM from a fixed folder
     * (mode "shared_folder", with a path inside the phone's storage) gets it there, and a port that wants one file
     * name (filename) gets that name. Otherwise it goes to the Roms for Ports folder (see outDir).
     */
    static File run(android.content.Context ctx, File rom, String mode, String path, String filename, DiscPatcher.Progress p) throws IOException {
        File out = outDir(ctx);
        if ("shared_folder".equals(mode) && path != null && !path.isEmpty() && !path.contains("..")) {
            out = new File(Environment.getExternalStorageDirectory(), path);
        }
        if (!out.isDirectory() && !out.mkdirs()) throw new DiscPatcher.PatchException("Could not create the folder " + out.getPath() + ".");
        File[] old = out.listFiles(); // leftovers from a run that was cut short
        if (old != null) for (File f : old) if (f.getName().startsWith(".work-")) DiscPatcher.deleteTree(f);
        String name = rom.getName();
        String ext = DiscPatcher.ext(name);
        String stem = DiscPatcher.safeName(name.contains(".") ? name.substring(0, name.lastIndexOf('.')) : name);
        if (stem.isEmpty()) stem = "game";

        File result = ext.equals("zip") ? fromZip(rom, out, stem, p) : convert(rom, out, stem, p);
        if (filename != null && !filename.isEmpty() && filename.equals(new File(filename).getName()) && result.isFile()
                && out.equals(result.getParentFile())) {
            File named = new File(out, filename);
            if (!named.equals(result)) {
                if (!sameFile(named, rom)) { // never the game's own file
                    if (named.exists()) named.delete();
                    if (result.renameTo(named)) result = named;
                }
            }
        }
        if (result == null || !result.isFile() || result.length() == 0) {
            throw new DiscPatcher.PatchException("The ROM file was not created. Check there is free space and that the app may use all files.");
        }
        return result;
    }

    /** Unpacks a zip into a temporary folder, then treats the main file in it like any other ROM. */
    private static File fromZip(File zip, File out, String stem, DiscPatcher.Progress p) throws IOException {
        // Android's zip reader jumps around in the file, which fails on some SD cards ("error in opening zip file")
        // even for a good zip that emulators open fine. Then the zip is read from start to end instead.
        boolean stream = false;
        File direct = null;
        try {
            direct = fromZipDirect(zip, out, stem, p);
        } catch (java.util.zip.ZipException e) {
            stream = true;
        }
        if (direct != null) return direct;
        File work = new File(out, ".work-" + System.nanoTime());
        if (!work.mkdir()) throw new DiscPatcher.PatchException("Could not create a working folder in " + out.getName() + ".");
        try {
            List<File> files = stream ? unzipStreamed(zip, work, out, p) : new ArrayList<File>();
            ZipFile z = stream ? null : new ZipFile(zip);
            if (z != null) try {
                long total = 0;
                List<ZipEntry> entries = new ArrayList<ZipEntry>();
                Enumeration<? extends ZipEntry> en = z.entries();
                while (en.hasMoreElements()) {
                    ZipEntry e = en.nextElement();
                    if (e.isDirectory()) continue;
                    String leaf = new File(e.getName()).getName();
                    if (leaf.startsWith(".") || JUNK.contains(DiscPatcher.ext(leaf))) continue;
                    entries.add(e);
                    total += Math.max(e.getSize(), 0);
                }
                if (entries.isEmpty()) throw new DiscPatcher.PatchException("That zip file has no game in it.");
                DiscPatcher.requireSpace(out, total * 3 + (64L << 20));
                long done = 0;
                byte[] buf = new byte[1 << 20];
                for (ZipEntry e : entries) {
                    File f = new File(work, new File(e.getName()).getName()); // only the file name, never a path from the zip
                    InputStream in = z.getInputStream(e);
                    OutputStream os = new FileOutputStream(f);
                    try {
                        int n;
                        while ((n = in.read(buf)) > 0) {
                            os.write(buf, 0, n);
                            done += n;
                            p.update("Unpacking the zip", done, Math.max(total, 1));
                            if (p.cancelled()) throw new DiscPatcher.PatchException("Cancelled.");
                        }
                    } finally {
                        os.close();
                        in.close();
                    }
                    files.add(f);
                }
            } finally {
                z.close();
            }

            if (files.isEmpty()) throw new DiscPatcher.PatchException("That zip file has no game in it.");
            File main = null;
            for (File f : files) { // the sheet, or a packed disc, is the one to work from
                String e = DiscPatcher.ext(f.getName());
                if (e.equals("cue") || e.equals("chd") || DiscPatcher.isDolphinFormat(e) || e.equals("m3u")) { main = f; break; }
            }
            if (main == null) {
                for (File f : files) if (main == null || f.length() > main.length()) main = f;
            }
            String mainExt = DiscPatcher.ext(main.getName());
            if (files.size() > 1 && !mainExt.equals("chd") && !DiscPatcher.isDolphinFormat(mainExt)) {
                // several files (a disc sheet and its tracks): keep them together in a folder, names unchanged
                File dest = new File(out, stem);
                freshFolder(zip, dest);
                for (File f : files) {
                    File t = new File(dest, f.getName());
                    if (!f.renameTo(t)) copy(f, t, p, "Saving");
                }
                return new File(dest, main.getName());
            }
            return convert(main, out, stem, p);
        } finally {
            DiscPatcher.deleteTree(work);
        }
    }

    /**
     * A zip with one plain game file in it (a cartridge ROM) is written straight to its final name, so no working
     * folder shows up in Downloads and nothing is copied twice. Returns null for anything else.
     */
    /** Unpacks every game file in the zip into work, reading it from start to end. Progress counts the zip's bytes. */
    private static List<File> unzipStreamed(File zip, File work, File out, DiscPatcher.Progress p) throws IOException {
        DiscPatcher.requireSpace(out, zip.length() * 3 + (64L << 20));
        final long total = Math.max(zip.length(), 1);
        final long[] read = {0};
        InputStream raw = new java.io.FilterInputStream(new java.io.BufferedInputStream(new FileInputStream(zip), 1 << 16)) {
            @Override
            public int read() throws IOException {
                int b = super.read();
                if (b >= 0) read[0]++;
                return b;
            }

            @Override
            public int read(byte[] b, int off, int len) throws IOException {
                int n = super.read(b, off, len);
                if (n > 0) read[0] += n;
                return n;
            }
        };
        List<File> files = new ArrayList<File>();
        java.util.zip.ZipInputStream zin = new java.util.zip.ZipInputStream(raw);
        try {
            byte[] buf = new byte[1 << 20];
            ZipEntry e;
            while ((e = zin.getNextEntry()) != null) {
                if (e.isDirectory()) continue;
                String leaf = new File(e.getName()).getName(); // only the file name, never a path from the zip
                if (leaf.isEmpty() || leaf.startsWith(".") || JUNK.contains(DiscPatcher.ext(leaf))) continue;
                File f = new File(work, leaf);
                OutputStream os = new FileOutputStream(f);
                try {
                    int n;
                    while ((n = zin.read(buf)) > 0) {
                        os.write(buf, 0, n);
                        p.update("Unpacking the zip", Math.min(read[0], total), total);
                        if (p.cancelled()) throw new DiscPatcher.PatchException("Cancelled.");
                    }
                } finally {
                    os.close();
                }
                files.add(f);
            }
        } catch (java.util.zip.ZipException e) {
            throw new DiscPatcher.PatchException("Couldn't open this zip file. Unzip it on your PC, or pick another ROM.");
        } finally {
            zin.close();
        }
        return files;
    }

    private static File fromZipDirect(File zip, File out, String stem, DiscPatcher.Progress p) throws IOException {
        ZipFile z = new ZipFile(zip);
        try {
            ZipEntry only = null;
            Enumeration<? extends ZipEntry> en = z.entries();
            while (en.hasMoreElements()) {
                ZipEntry e = en.nextElement();
                if (e.isDirectory()) continue;
                String leaf = new File(e.getName()).getName();
                if (leaf.startsWith(".") || JUNK.contains(DiscPatcher.ext(leaf))) continue;
                if (only != null) return null;
                only = e;
            }
            if (only == null) return null;
            String ext = DiscPatcher.ext(only.getName());
            if (ext.equals("cue") || ext.equals("chd") || ext.equals("m3u") || DiscPatcher.isDolphinFormat(ext)) return null;
            boolean n64 = ext.equals("z64") || ext.equals("v64") || ext.equals("n64");
            long size = Math.max(only.getSize(), 1);
            DiscPatcher.requireSpace(out, size + (16L << 20));
            File dest = new File(out, stem + (n64 ? ".z64" : (ext.isEmpty() ? "" : "." + ext)));
            File part = new File(out, dest.getName() + ".part");
            InputStream in = z.getInputStream(only);
            try {
                if (n64) {
                    n64Stream(in, size, part, p, "Unpacking the zip");
                } else {
                    OutputStream os = new FileOutputStream(part);
                    try {
                        byte[] buf = new byte[1 << 20];
                        long done = 0;
                        int n;
                        while ((n = in.read(buf)) > 0) {
                            os.write(buf, 0, n);
                            done += n;
                            p.update("Unpacking the zip", done, size);
                            if (p.cancelled()) throw new DiscPatcher.PatchException("Cancelled.");
                        }
                    } finally {
                        os.close();
                    }
                }
            } catch (IOException | RuntimeException e) {
                part.delete();
                throw e;
            } finally {
                in.close();
            }
            if (dest.exists()) dest.delete();
            if (!part.renameTo(dest)) {
                part.delete();
                throw new DiscPatcher.PatchException("Could not save the ROM.");
            }
            return dest;
        } finally {
            z.close();
        }
    }

    private static File convert(File src, File out, String stem, DiscPatcher.Progress p) throws IOException {
        String ext = DiscPatcher.ext(src.getName());
        if (ext.equals("chd")) {
            File chd = DiscPatcher.chdman;
            if (chd == null) throw new DiscPatcher.PatchException("CHD files can't be unpacked on this device.");
            DiscPatcher.requireSpace(out, src.length() * 4 + (64L << 20));
            File dest = new File(out, stem);
            freshFolder(src, dest);
            File cue = new File(dest, stem + ".cue");
            try {
                DiscPatcher.exec(Arrays.asList(chd.getPath(), "extractcd", "-i", src.getPath(), "-o", cue.getPath(), "-ob", new File(dest, stem + ".bin").getPath()),
                        p, "Unpacking the CHD");
                return cue;
            } catch (DiscPatcher.PatchException e) {
                if ("Cancelled.".equals(e.getMessage())) throw e;
                DiscPatcher.deleteTree(dest); // not a CD: a DVD game
                dest.mkdirs();
                File iso = new File(dest, stem + ".iso");
                DiscPatcher.exec(Arrays.asList(chd.getPath(), "extractdvd", "-i", src.getPath(), "-o", iso.getPath()), p, "Unpacking the CHD");
                return iso;
            }
        }
        if (DiscPatcher.isDolphinFormat(ext)) {
            File dt = DiscPatcher.dolphinTool;
            if (dt == null) throw new DiscPatcher.PatchException("This disc format can't be unpacked on this device.");
            DiscPatcher.requireSpace(out, src.length() * 4 + (64L << 20));
            File iso = new File(out, stem + ".iso");
            if (iso.exists()) iso.delete();
            DiscPatcher.exec(Arrays.asList(dt.getPath(), "convert", "-i", src.getPath(), "-o", iso.getPath(), "-f", "iso"), p, "Unpacking the disc");
            return iso;
        }
        if (ext.equals("z64") || ext.equals("v64") || ext.equals("n64")) {
            DiscPatcher.requireSpace(out, src.length() + (16L << 20));
            File z64 = new File(out, stem + ".z64");
            if (sameFile(src, z64)) return src;
            n64ToZ64(src, z64, p);
            return z64;
        }
        if (ext.equals("cue")) {
            File dest = new File(out, stem);
            freshFolder(src, dest);
            File sheet = new File(dest, src.getName());
            DiscPatcher.Cue c = DiscPatcher.Cue.parse(src);
            long need = 0;
            List<File> tracks = new ArrayList<File>();
            for (String line : c.lines) {
                String t = line.trim();
                if (t.regionMatches(true, 0, "FILE", 0, 4) && t.length() > 5 && Character.isWhitespace(t.charAt(4))) {
                    File f = new File(DiscPatcher.Cue.nameOf(t));
                    f = f.isAbsolute() ? f : new File(src.getParentFile(), f.getPath());
                    if (f.isFile()) {
                        tracks.add(f);
                        need += f.length();
                    }
                }
            }
            DiscPatcher.requireSpace(out, need + (16L << 20));
            copy(src, sheet, p, "Saving");
            for (File f : tracks) copy(f, new File(dest, f.getName()), p, "Saving");
            return sheet;
        }
        DiscPatcher.requireSpace(out, src.length() + (16L << 20));
        File dest = new File(out, stem + (ext.isEmpty() ? "" : "." + ext));
        copy(src, dest, p, "Saving");
        return dest;
    }

    /** N64 files in any byte order become big-endian (.z64), which is what ports expect. */
    private static void n64ToZ64(File src, File dest, DiscPatcher.Progress p) throws IOException {
        InputStream in = new FileInputStream(src);
        try {
            n64Stream(in, src.length(), dest, p, "Saving");
        } finally {
            in.close();
        }
    }

    private static void n64Stream(InputStream in, long total, File dest, DiscPatcher.Progress p, String phase) throws IOException {
        byte[] buf = new byte[1 << 20];
        long done = 0;
        OutputStream os = new FileOutputStream(dest);
        try {
            int mode = -1; // 0 big-endian, 1 v64 (pairs swapped), 2 n64 (words reversed)
            int n;
            while ((n = readFull(in, buf)) > 0) {
                if (mode < 0) {
                    int b0 = buf[0] & 0xff;
                    mode = b0 == 0x37 ? 1 : (b0 == 0x40 ? 2 : 0);
                }
                int len = n - (n % 4);
                if (mode == 1) {
                    for (int i = 0; i + 1 < len; i += 2) { byte t = buf[i]; buf[i] = buf[i + 1]; buf[i + 1] = t; }
                } else if (mode == 2) {
                    for (int i = 0; i + 3 < len; i += 4) {
                        byte t = buf[i]; buf[i] = buf[i + 3]; buf[i + 3] = t;
                        t = buf[i + 1]; buf[i + 1] = buf[i + 2]; buf[i + 2] = t;
                    }
                }
                os.write(buf, 0, n);
                done += n;
                p.update(phase, done, Math.max(total, 1));
                if (p.cancelled()) throw new DiscPatcher.PatchException("Cancelled.");
            }
        } finally {
            os.close();
        }
    }

    private static int readFull(InputStream in, byte[] buf) throws IOException {
        int off = 0;
        while (off < buf.length) {
            int r = in.read(buf, off, buf.length - off);
            if (r < 0) break;
            off += r;
        }
        return off;
    }

    /** True when both names are the same file on disk. */
    private static boolean sameFile(File a, File b) {
        try {
            return a.getCanonicalFile().equals(b.getCanonicalFile());
        } catch (IOException e) {
            return a.getAbsoluteFile().equals(b.getAbsoluteFile());
        }
    }

    /**
     * Clears the folder a game is about to be unpacked into. Never when the game's own file is inside it (a port whose
     * folder is also where you keep that ROM): emptying it would delete the game.
     */
    private static void freshFolder(File src, File dest) throws IOException {
        String inside = dest.getCanonicalPath() + File.separator;
        if (src.getCanonicalPath().startsWith(inside)) {
            throw new DiscPatcher.PatchException("This game is already in " + dest.getPath() + ", the folder it would be unpacked into. Move it somewhere else first.");
        }
        if (dest.exists()) DiscPatcher.deleteTree(dest);
        dest.mkdirs();
    }

    private static void copy(File src, File dest, DiscPatcher.Progress p, String phase) throws IOException {
        if (sameFile(src, dest)) return; // already there: opening it to write would empty it
        long total = src.length(), done = 0;
        byte[] buf = new byte[1 << 20];
        InputStream in = new FileInputStream(src);
        OutputStream os = new FileOutputStream(dest);
        try {
            int n;
            while ((n = in.read(buf)) > 0) {
                os.write(buf, 0, n);
                done += n;
                p.update(phase, done, Math.max(total, 1));
                if (p.cancelled()) throw new DiscPatcher.PatchException("Cancelled.");
            }
        } finally {
            os.close();
            in.close();
        }
    }
}
