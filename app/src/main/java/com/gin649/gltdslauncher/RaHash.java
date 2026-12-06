package com.gin649.gltdslauncher;

import java.io.File;
import java.io.InputStream;
import java.security.MessageDigest;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.zip.ZipEntry;
import java.util.zip.ZipFile;

/**
 * Works out the fingerprint (MD5 hash) RetroAchievements uses to recognise a ROM, so the game profile can say when a
 * ROM isn't one a set supports. It follows RetroAchievements' own rules for cartridge games and arcade games:
 * <ul>
 * <li>Arcade: the MD5 of the file name without its extension ("robocop" for robocop.zip).</li>
 * <li>Cartridges: the MD5 of the ROM's contents, leaving out the copier headers RetroAchievements leaves out (iNES and
 * FDS, the 512 byte SNES and PC Engine headers, Lynx and 7800 headers), with N64 ROMs put in big-endian order first.
 * A .zip holding one ROM is read from inside the zip.</li>
 * </ul>
 * <li>PlayStation, PlayStation 2 and PSP discs: worked out from inside the disc image by DiscId (boot program for
 * PS1 and PS2, PARAM.SFO and EBOOT.BIN for PSP).</li>
 * Anything else (other discs, DS, .smd files) gives "", and the profile then says nothing about that ROM rather than
 * risk a wrong warning. Answers are kept for as long as the file is unchanged.
 */
final class RaHash {

    private RaHash() {}

    private static final Set<String> CART_EXT = new HashSet<String>(Arrays.asList(
            "gb", "gbc", "gba", "nes", "fds", "sfc", "smc", "fig", "swc", "md", "gen", "sms", "gg", "pce", "sg", "sc",
            "z64", "v64", "n64", "lnx", "a78", "a26", "ngp", "ngc", "ws", "wsc", "vb", "col", "int", "32x", "mx1", "mx2",
            "min", "bin"));
    // .bin is also used for disc images, so it only counts in these cartridge systems' folders
    private static final Set<String> BIN_FOLDERS = new HashSet<String>(Arrays.asList(
            "genesis", "megadrive", "megadrivejp", "sega32x", "atari2600", "mastersystem", "colecovision", "intellivision"));
    private static final long MAX_SIZE = 64L * 1024 * 1024;

    private static final Map<String, String> CACHE = Collections.synchronizedMap(new HashMap<String, String>());

    /** The system folder name to hash a ROM by: the built-in system a folder named your own way stands for ("PS1" is psx). */
    static String folderOf(RomIndex.Rom rom) {
        if (rom == null || rom.sys == null) return "";
        return rom.sys.base.isEmpty() ? rom.sys.folder : rom.sys.base;
    }

    static String of(File f, String folder) {
        if (f == null || !f.isFile()) return "";
        String key = f.getPath() + '|' + f.length() + '|' + f.lastModified();
        String hit = CACHE.get(key);
        if (hit != null) return hit;
        String h;
        try {
            h = compute(f, folder == null ? "" : folder.toLowerCase(Locale.ROOT));
        } catch (Throwable e) {
            h = "";
        }
        CACHE.put(key, h);
        return h;
    }

    private static String compute(File f, String folder) throws Exception {
        // PlayStation, PS2 and PSP discs: read from inside the image (see DiscId), and remembered between runs
        if (!DiscId.systemOf(folder).isEmpty()) return DiscInfo.raHash(f, folder);
        String name = f.getName();
        String lower = name.toLowerCase(Locale.ROOT);
        if (ArcadeNames.applies(folder)) {
            int dot = name.lastIndexOf('.');
            return md5(utf8(dot > 0 ? name.substring(0, dot) : name));
        }
        if (lower.endsWith(".zip")) return fromZip(f, folder);
        String ext = extOf(lower);
        if (!counts(ext, folder) || f.length() > MAX_SIZE || f.length() == 0) return "";
        InputStream in = new java.io.FileInputStream(f);
        try {
            return cart(readAll(in, (int) f.length()), ext);
        } finally {
            in.close();
        }
    }

    // A zip with exactly one ROM in it (any other files, like a readme, are ignored), the way RetroArch loads it.
    private static String fromZip(File f, String folder) throws Exception {
        ZipFile zip = new ZipFile(f);
        try {
            ZipEntry pick = null;
            java.util.Enumeration<? extends ZipEntry> en = zip.entries();
            while (en.hasMoreElements()) {
                ZipEntry e = en.nextElement();
                if (e.isDirectory()) continue;
                String ext = extOf(e.getName().toLowerCase(Locale.ROOT));
                if (!counts(ext, folder)) continue;
                if (pick != null) return ""; // more than one ROM: can't tell which RetroArch would load
                pick = e;
            }
            if (pick == null || pick.getSize() <= 0 || pick.getSize() > MAX_SIZE) return "";
            InputStream in = zip.getInputStream(pick);
            try {
                return cart(readAll(in, (int) pick.getSize()), extOf(pick.getName().toLowerCase(Locale.ROOT)));
            } finally {
                in.close();
            }
        } finally {
            zip.close();
        }
    }

    private static boolean counts(String ext, String folder) {
        if (!CART_EXT.contains(ext)) return false;
        return !ext.equals("bin") || BIN_FOLDERS.contains(folder);
    }

    private static String cart(byte[] data, String ext) throws Exception {
        int start = 0;
        int n = data.length;
        if (ext.equals("nes") && n > 16 && data[0] == 'N' && data[1] == 'E' && data[2] == 'S' && data[3] == 0x1A) start = 16;
        else if (ext.equals("fds") && n > 16 && data[0] == 'F' && data[1] == 'D' && data[2] == 'S' && data[3] == 0x1A) start = 16;
        else if ((ext.equals("sfc") || ext.equals("smc") || ext.equals("fig") || ext.equals("swc")) && n % 1024 == 512) start = 512;
        else if (ext.equals("pce") && n % 0x20000 == 512) start = 512;
        else if (ext.equals("lnx") && n > 64 && data[0] == 'L' && data[1] == 'Y' && data[2] == 'N' && data[3] == 'X') start = 64;
        else if (ext.equals("a78") && n > 128 && data[1] == 'A' && data[2] == 'T' && data[3] == 'A' && data[4] == 'R' && data[5] == 'I') start = 128;
        if (ext.equals("z64") || ext.equals("v64") || ext.equals("n64")) {
            int b0 = n > 3 ? (data[0] & 0xff) : 0;
            if (b0 == 0x37) { // v64: every two bytes swapped
                for (int i = 0; i + 1 < n; i += 2) { byte t = data[i]; data[i] = data[i + 1]; data[i + 1] = t; }
            } else if (b0 == 0x40) { // n64: every four bytes reversed
                for (int i = 0; i + 3 < n; i += 4) {
                    byte t = data[i]; data[i] = data[i + 3]; data[i + 3] = t;
                    t = data[i + 1]; data[i + 1] = data[i + 2]; data[i + 2] = t;
                }
            }
        }
        MessageDigest md = MessageDigest.getInstance("MD5");
        md.update(data, start, n - start);
        return hex(md.digest());
    }

    private static String extOf(String lowerName) {
        int dot = lowerName.lastIndexOf('.');
        return dot >= 0 ? lowerName.substring(dot + 1) : "";
    }

    private static byte[] readAll(InputStream in, int size) throws Exception {
        byte[] data = new byte[size];
        int off = 0;
        while (off < size) {
            int r = in.read(data, off, size - off);
            if (r < 0) break;
            off += r;
        }
        return off == size ? data : Arrays.copyOf(data, off);
    }

    private static byte[] utf8(String s) throws Exception {
        return s.getBytes("UTF-8");
    }

    private static String md5(byte[] b) throws Exception {
        return hex(MessageDigest.getInstance("MD5").digest(b));
    }

    private static String hex(byte[] d) {
        StringBuilder sb = new StringBuilder();
        for (byte b : d) sb.append(String.format("%02x", b));
        return sb.toString();
    }
}
