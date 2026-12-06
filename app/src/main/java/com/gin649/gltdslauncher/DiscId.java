package com.gin649.gltdslauncher;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.RandomAccessFile;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.TimeUnit;
import java.util.zip.Inflater;

/**
 * Reads a few things from inside PlayStation, PlayStation 2 and PSP disc images without unpacking them:
 * <ul>
 * <li>the game's ID: SLUS-20062 from a PS1 or PS2 disc's SYSTEM.CNF, ULUS10041 from a PSP disc's PARAM.SFO. Save
 * Manager uses it, since PPSSPP and the PS2 emulators name their saves after it.</li>
 * <li>RetroAchievements' fingerprint (hash) of the disc, worked out the way RetroAchievements does it: the boot
 * program's name and contents for PS1 and PS2, PARAM.SFO and EBOOT.BIN for PSP.</li>
 * </ul>
 * Works with .iso, .bin/.cue (raw 2352-byte sectors), .img, .cso and .chd, and .m3u playlists (their first disc). A CHD
 * is read with chdman, which only unpacks the few pieces asked for. Anything that can't be read gives "".
 *
 * No Android code in here, so the reading can be tried on a computer.
 */
final class DiscId {

    private DiscId() {}

    /** chdman (shipped in the app as libchdman.so) and a folder for its small output files. Null: CHD can't be read. */
    static volatile File chdman, tmpDir;

    /** Which disc system a ROM folder holds, for these purposes: "psx", "ps2", "psp" or "" for anything else. */
    static String systemOf(String folder) {
        String f = folder == null ? "" : folder.toLowerCase(Locale.ROOT).replaceAll("[^a-z0-9]", "");
        switch (f) {
            case "psx": case "ps1": case "playstation": case "playstation1": case "sonyplaystation":
                return "psx";
            case "ps2": case "playstation2": case "sonyplaystation2":
                return "ps2";
            case "psp": case "playstationportable": case "sonyplaystationportable": case "pspminis":
                return "psp";
            default:
                return "";
        }
    }

    /** The game's ID ("SLUS-20062", "ULUS10041"), or "" when it can't be read. */
    static String gameId(File f, String system) {
        if ("psp".equals(system) && f != null && f.getName().toLowerCase(Locale.ROOT).endsWith(".pbp")) return pbpId(f);
        try (Disc d = open(f)) {
            if (d == null) return "";
            if ("psp".equals(system)) {
                Iso.Entry sfo = Iso.find(d, "PSP_GAME\\PARAM.SFO");
                return sfo == null ? "" : sfoString(Iso.readFile(d, sfo, 64 * 1024), "DISC_ID");
            }
            String exe = bootName(d, "ps2".equals(system) ? "BOOT2" : "BOOT", "ps2".equals(system) ? "cdrom0:" : "cdrom:");
            return serialFromExe(exe);
        } catch (Throwable e) {
            return "";
        }
    }

    /** RetroAchievements' hash of the disc (lowercase MD5), or "" when it can't be worked out. */
    static String raHash(File f, String system) {
        try (Disc d = open(f)) {
            if (d == null) return "";
            MessageDigest md = MessageDigest.getInstance("MD5");
            if ("psp".equals(system)) {
                Iso.Entry sfo = Iso.find(d, "PSP_GAME\\PARAM.SFO");
                Iso.Entry boot = Iso.find(d, "PSP_GAME\\SYSDIR\\EBOOT.BIN");
                if (sfo == null || boot == null) return "";
                Iso.hashFile(d, sfo, sfo.size, md);
                Iso.hashFile(d, boot, boot.size, md);
                return hex(md.digest());
            }
            boolean ps2 = "ps2".equals(system);
            if (!ps2 && !"psx".equals(system)) return "";
            String exe = bootName(d, ps2 ? "BOOT2" : "BOOT", ps2 ? "cdrom0:" : "cdrom:");
            Iso.Entry e = exe.isEmpty() ? null : Iso.find(d, exe);
            if (e == null && !ps2) {
                e = Iso.find(d, "PSX.EXE");
                if (e != null) exe = "PSX.EXE";
            }
            if (e == null) return "";
            long size = e.size;
            if (!ps2) {
                // a PS-X EXE gives its program size 28 bytes in, not counting its 2048-byte header
                byte[] head = d.read(e.lba, 1);
                if (new String(head, 0, 7, StandardCharsets.US_ASCII).equals("PS-X EX")) {
                    size = (head[28] & 0xffL) | (head[29] & 0xffL) << 8 | (head[30] & 0xffL) << 16 | (head[31] & 0xffL) << 24;
                    size += 2048;
                }
            }
            if (size <= 0 || size > 64L * 1024 * 1024) return "";
            md.update(exe.getBytes(StandardCharsets.US_ASCII));
            Iso.hashFile(d, e, size, md);
            return hex(md.digest());
        } catch (Throwable e) {
            return "";
        }
    }

    /** A PSP game from the PlayStation Store (EBOOT.PBP): its PARAM.SFO is the first part of the file. */
    static String pbpId(File f) {
        try (RandomAccessFile r = new RandomAccessFile(f, "r")) {
            byte[] h = new byte[16];
            r.readFully(h);
            if (h[0] != 0 || h[1] != 'P' || h[2] != 'B' || h[3] != 'P') return "";
            long from = le32(h, 8) & 0xffffffffL, to = le32(h, 12) & 0xffffffffL;
            if (to <= from || to - from > 64 * 1024) return "";
            byte[] sfo = new byte[(int) (to - from)];
            r.seek(from);
            r.readFully(sfo);
            return sfoString(sfo, "DISC_ID");
        } catch (Throwable e) {
            return "";
        }
    }

    /**
     * The boot program named in SYSTEM.CNF ("SLUS_200.62"), the way RetroAchievements reads it: after the key and
     * "=", without the "cdrom0:" start and leading backslashes, up to the ";1" or a space. "" when there isn't one.
     */
    static String bootName(Disc d, String key, String prefix) throws IOException {
        Iso.Entry cnf = Iso.find(d, "SYSTEM.CNF");
        if (cnf == null) return "";
        byte[] b = Iso.readFile(d, cnf, 64 * 1024);
        String s = new String(b, StandardCharsets.ISO_8859_1);
        int from = 0;
        while (true) {
            int at = s.indexOf(key, from);
            if (at < 0) return "";
            int p = at + key.length();
            while (p < s.length() && Character.isWhitespace(s.charAt(p))) p++;
            if (p < s.length() && s.charAt(p) == '=') {
                p++;
                while (p < s.length() && Character.isWhitespace(s.charAt(p))) p++;
                if (s.startsWith(prefix, p)) p += prefix.length();
                while (p < s.length() && s.charAt(p) == '\\') p++;
                int start = p;
                while (p < s.length() && !Character.isWhitespace(s.charAt(p)) && s.charAt(p) != ';') p++;
                return s.substring(start, p);
            }
            from = at + 1;
        }
    }

    /** "SLUS_200.62" (or "DIR\SLUS_200.62") to "SLUS-20062"; "" when it doesn't look like a disc's ID. */
    static String serialFromExe(String exe) {
        if (exe == null || exe.isEmpty()) return "";
        int slash = Math.max(exe.lastIndexOf('\\'), exe.lastIndexOf('/'));
        String name = exe.substring(slash + 1).toUpperCase(Locale.ROOT);
        java.util.regex.Matcher m = java.util.regex.Pattern.compile("^([A-Z]{4})[_-]?(\\d{3})\\.?(\\d{2})").matcher(name);
        return m.find() ? m.group(1) + "-" + m.group(2) + m.group(3) : "";
    }

    /** A text value from a PSP PARAM.SFO ("DISC_ID"), or "". */
    static String sfoString(byte[] b, String want) {
        if (b == null || b.length < 20 || b[0] != 0 || b[1] != 'P' || b[2] != 'S' || b[3] != 'F') return "";
        int keys = le32(b, 8), data = le32(b, 12), count = le32(b, 16);
        for (int i = 0; i < count && 20 + i * 16 + 16 <= b.length; i++) {
            int e = 20 + i * 16;
            int keyOff = (b[e] & 0xff) | (b[e + 1] & 0xff) << 8;
            int len = le32(b, e + 4), dataOff = le32(b, e + 12);
            int k = keys + keyOff, end = k;
            while (end < b.length && b[end] != 0) end++;
            if (k >= b.length || !new String(b, k, end - k, StandardCharsets.US_ASCII).equals(want)) continue;
            int v = data + dataOff;
            if (v < 0 || v >= b.length) return "";
            int n = 0;
            while (n < len && v + n < b.length && b[v + n] != 0) n++;
            return new String(b, v, n, StandardCharsets.US_ASCII).trim();
        }
        return "";
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Opening a disc image

    /** A disc's data sectors, 2048 bytes each, counted from the start of its first track. */
    abstract static class Disc implements AutoCloseable {
        abstract byte[] read(long lba, int count) throws IOException;

        @Override
        public void close() {}
    }

    static Disc open(File f) throws IOException {
        if (f == null || !f.isFile()) return null;
        String lower = f.getName().toLowerCase(Locale.ROOT);
        if (lower.endsWith(".m3u")) return open(firstListed(f, false));
        if (lower.endsWith(".cue")) return open(firstListed(f, true));
        if (lower.endsWith(".cso")) return new Cso(f);
        if (lower.endsWith(".chd")) return chdman != null && tmpDir != null ? Chd.open(f) : null;
        if (lower.endsWith(".iso") || lower.endsWith(".bin") || lower.endsWith(".img")) return Plain.open(f);
        return null;
    }

    /** The first disc in an .m3u, or the first track's file in a .cue (data tracks come first on these discs). */
    static File firstListed(File list, boolean cue) throws IOException {
        if (list.length() > 256 * 1024) return null;
        String text = new String(readAll(new FileInputStream(list)), StandardCharsets.UTF_8);
        for (String raw : text.split("\\r?\\n")) {
            String line = raw.trim();
            if (line.isEmpty() || line.startsWith("#")) continue;
            String name;
            if (cue) {
                if (!line.toUpperCase(Locale.ROOT).startsWith("FILE ")) continue;
                int q1 = line.indexOf('"'), q2 = line.lastIndexOf('"');
                if (q1 >= 0 && q2 > q1) name = line.substring(q1 + 1, q2);
                else {
                    String[] parts = line.split("\\s+");
                    if (parts.length < 2) continue;
                    name = parts[1];
                }
            } else {
                name = line;
            }
            File f = new File(name);
            if (!f.isAbsolute()) f = new File(list.getParentFile(), name);
            return f.isFile() ? f : null;
        }
        return null;
    }

    private static final byte[] SYNC = {0, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, 0};

    /** Where the 2048 data bytes start in a raw 2352-byte sector: 16 for mode 1, 24 for mode 2; -1 when not raw. */
    static int rawOffset(byte[] b, int at) {
        if (at + 16 > b.length) return -1;
        for (int i = 0; i < 12; i++) if (b[at + i] != SYNC[i]) return -1;
        return b[at + 15] == 2 ? 24 : 16;
    }

    /** An .iso (2048-byte sectors) or .bin/.img (2048, or raw 2352 with sync and header). */
    static final class Plain extends Disc {
        final RandomAccessFile r;
        final int sector;

        private Plain(RandomAccessFile r, int sector) {
            this.r = r;
            this.sector = sector;
        }

        static Plain open(File f) throws IOException {
            RandomAccessFile r = new RandomAccessFile(f, "r");
            byte[] head = new byte[16];
            r.seek(16L * 2352);
            int n = r.read(head);
            int size = n == 16 && rawOffset(head, 0) > 0 ? 2352 : 2048;
            return new Plain(r, size);
        }

        @Override
        byte[] read(long lba, int count) throws IOException {
            byte[] out = new byte[count * 2048];
            if (sector == 2048) {
                r.seek(lba * 2048);
                r.readFully(out);
                return out;
            }
            byte[] raw = new byte[2352];
            for (int i = 0; i < count; i++) {
                r.seek((lba + i) * 2352);
                r.readFully(raw);
                int off = rawOffset(raw, 0);
                System.arraycopy(raw, off < 0 ? 0 : off, out, i * 2048, 2048);
            }
            return out;
        }

        @Override
        public void close() {
            try {
                r.close();
            } catch (IOException ignored) {
            }
        }
    }

    /** A compressed ISO (CISO v1/v2 with deflate blocks), as PSP and PS2 games are often kept. */
    static final class Cso extends Disc {
        final RandomAccessFile r;
        final int blockSize, align;
        final long total;
        final long[] index;

        Cso(File f) throws IOException {
            r = new RandomAccessFile(f, "r");
            byte[] h = new byte[24];
            r.readFully(h);
            if (h[0] != 'C' || h[1] != 'I' || h[2] != 'S' || h[3] != 'O') {
                r.close();
                throw new IOException("not a CSO");
            }
            total = le64(h, 8);
            blockSize = le32(h, 16);
            align = h[21] & 0xff;
            if (blockSize < 2048 || blockSize > (1 << 20) || blockSize % 2048 != 0) {
                r.close();
                throw new IOException("unexpected CSO block size");
            }
            int blocks = (int) ((total + blockSize - 1) / blockSize);
            byte[] idx = new byte[(blocks + 1) * 4];
            r.seek(24);
            r.readFully(idx);
            index = new long[blocks + 1];
            for (int i = 0; i <= blocks; i++) index[i] = le32(idx, i * 4) & 0xffffffffL;
        }

        private byte[] block(int n) throws IOException {
            long a = index[n], b = index[n + 1];
            boolean plain = (a & 0x80000000L) != 0;
            long start = (a & 0x7fffffffL) << align, end = (b & 0x7fffffffL) << align;
            int len = (int) Math.min(Math.max(end - start, 0), blockSize + 1024);
            byte[] src = new byte[plain ? blockSize : len];
            r.seek(start);
            r.readFully(src, 0, Math.min(src.length, (int) Math.max(0, r.length() - start)));
            if (plain) return src;
            Inflater inf = new Inflater(true);
            try {
                inf.setInput(src, 0, len);
                byte[] out = new byte[blockSize];
                int got = 0;
                while (got < blockSize && !inf.finished()) {
                    int k = inf.inflate(out, got, blockSize - got);
                    if (k == 0 && (inf.needsInput() || inf.needsDictionary())) break;
                    got += k;
                }
                return out;
            } catch (java.util.zip.DataFormatException e) {
                throw new IOException(e);
            } finally {
                inf.end();
            }
        }

        @Override
        byte[] read(long lba, int count) throws IOException {
            byte[] out = new byte[count * 2048];
            int perBlock = blockSize / 2048;
            for (int i = 0; i < count; i++) {
                long s = lba + i;
                int b = (int) (s / perBlock);
                if (b + 1 >= index.length) throw new IOException("past the end of the disc");
                byte[] blk = block(b);
                System.arraycopy(blk, (int) (s % perBlock) * 2048, out, i * 2048, 2048);
            }
            return out;
        }

        @Override
        public void close() {
            try {
                r.close();
            } catch (IOException ignored) {
            }
        }
    }

    /**
     * A CHD, read through chdman's extractraw, which unpacks only the bytes asked for. A CD CHD keeps 2448 bytes per
     * sector (2352 plus 96 of subcode), raw with sync and header or with the 2048 data bytes first; a DVD CHD (PS2,
     * PSP) keeps 2048. Pieces are read 32 sectors at a time and kept while the disc is open.
     */
    static final class Chd extends Disc {
        final File f;
        final int unit;
        private final Map<Long, byte[]> chunks = new LinkedHashMap<Long, byte[]>(16, 0.75f, true) {
            @Override
            protected boolean removeEldestEntry(Map.Entry<Long, byte[]> e) {
                return size() > 8;
            }
        };
        private static final int CHUNK = 32;

        private Chd(File f, int unit) {
            this.f = f;
            this.unit = unit;
        }

        static Chd open(File f) throws IOException {
            // 17 CD sectors cover sector 16 on a CD (where the volume descriptor is) and on a DVD
            byte[] probe = extract(f, 0, 17L * 2448);
            if (probe.length >= 17 * 2448) {
                int at = 16 * 2448;
                int off = rawOffset(probe, at);
                if (off > 0 && isVolume(probe, at + off)) return new Chd(f, 2448);
                if (isVolume(probe, at)) return new Chd(f, 2448);
            }
            if (probe.length >= 16 * 2048 + 6 && isVolume(probe, 16 * 2048)) return new Chd(f, 2048);
            throw new IOException("no ISO 9660 volume found");
        }

        private static boolean isVolume(byte[] b, int at) {
            return at + 6 <= b.length && b[at + 1] == 'C' && b[at + 2] == 'D' && b[at + 3] == '0' && b[at + 4] == '0' && b[at + 5] == '1';
        }

        private byte[] chunk(long first) throws IOException {
            byte[] c = chunks.get(first);
            if (c == null) {
                c = extract(f, first * unit, (long) CHUNK * unit);
                chunks.put(first, c);
            }
            return c;
        }

        @Override
        byte[] read(long lba, int count) throws IOException {
            byte[] out = new byte[count * 2048];
            if (count > CHUNK * 4) {
                // a long file (a PS2 game's program): one call for all of it
                byte[] raw = extract(f, lba * unit, (long) count * unit);
                for (int i = 0; i < count; i++) copySector(raw, i * unit, out, i * 2048);
                return out;
            }
            for (int i = 0; i < count; i++) {
                long s = lba + i;
                long first = s - s % CHUNK;
                byte[] c = chunk(first);
                copySector(c, (int) (s - first) * unit, out, i * 2048);
            }
            return out;
        }

        private void copySector(byte[] src, int at, byte[] out, int to) throws IOException {
            if (at + 2048 > src.length) throw new IOException("past the end of the disc");
            int off = unit == 2048 ? 0 : rawOffset(src, at);
            System.arraycopy(src, at + Math.max(off, 0), out, to, 2048);
        }

        /** The bytes [start, start + length) of the CHD's contents, or fewer at the end of the disc. */
        static byte[] extract(File chd, long start, long length) throws IOException {
            File tmp = new File(tmpDir, "discid-" + Thread.currentThread().getId() + ".bin");
            tmp.delete();
            List<String> cmd = new ArrayList<String>(Arrays.asList(chdman.getPath(), "extractraw", "-i", chd.getPath(),
                    "-o", tmp.getPath(), "-f", "--inputstartbyte", String.valueOf(start), "--inputbytes", String.valueOf(length)));
            ProcessBuilder pb = new ProcessBuilder(cmd);
            pb.redirectErrorStream(true);
            Process p = pb.start();
            try (InputStream in = p.getInputStream()) {
                byte[] sink = new byte[4096];
                while (in.read(sink) >= 0) {
                    // chdman's progress lines aren't needed
                }
            }
            try {
                if (!p.waitFor(60, TimeUnit.SECONDS)) {
                    p.destroy();
                    throw new IOException("chdman took too long");
                }
            } catch (InterruptedException e) {
                p.destroy();
                throw new IOException(e);
            }
            try {
                if (p.exitValue() != 0 || !tmp.isFile()) throw new IOException("chdman couldn't read the CHD");
                return readAll(new FileInputStream(tmp));
            } finally {
                tmp.delete();
            }
        }
    }

    // ---------------------------------------------------------------------------------------------------------------
    // ISO 9660

    static final class Iso {
        static final class Entry {
            long lba;
            long size;
            boolean dir;
        }

        /** A file or folder by path ("PSP_GAME\PARAM.SFO"), matched without case and version (;1); null if absent. */
        static Entry find(Disc d, String path) throws IOException {
            byte[] pvd = d.read(16, 1);
            if (pvd[0] != 1 || pvd[1] != 'C' || pvd[2] != 'D' || pvd[3] != '0' || pvd[4] != '0' || pvd[5] != '1') return null;
            Entry cur = record(pvd, 156);
            if (cur == null) return null;
            for (String part : path.split("[\\\\/]")) {
                if (part.isEmpty()) continue;
                if (!cur.dir) return null;
                cur = child(d, cur, part);
                if (cur == null) return null;
            }
            return cur;
        }

        private static Entry record(byte[] b, int at) {
            int len = b[at] & 0xff;
            if (len < 34 || at + len > b.length) return null;
            Entry e = new Entry();
            e.lba = le32(b, at + 2) & 0xffffffffL;
            e.size = le32(b, at + 10) & 0xffffffffL;
            e.dir = (b[at + 25] & 2) != 0;
            return e;
        }

        private static Entry child(Disc d, Entry dir, String want) throws IOException {
            int sectors = (int) Math.min((dir.size + 2047) / 2048, 512);
            String w = want.toUpperCase(Locale.ROOT);
            for (int s = 0; s < sectors; s++) {
                byte[] b = d.read(dir.lba + s, 1);
                int at = 0;
                while (at < 2048) {
                    int len = b[at] & 0xff;
                    if (len == 0) break; // the rest of this sector is empty; records carry on in the next one
                    if (at + len > 2048 || len < 34) break;
                    int nameLen = b[at + 32] & 0xff;
                    if (at + 33 + nameLen <= 2048 && nameLen > 0) {
                        String name = new String(b, at + 33, nameLen, StandardCharsets.ISO_8859_1).toUpperCase(Locale.ROOT);
                        int semi = name.indexOf(';');
                        if (semi >= 0) name = name.substring(0, semi);
                        if (name.endsWith(".") && !name.equals(".")) name = name.substring(0, name.length() - 1);
                        if (name.equals(w)) return record(b, at);
                    }
                    at += len;
                }
            }
            return null;
        }

        static byte[] readFile(Disc d, Entry e, int max) throws IOException {
            int size = (int) Math.min(e.size, max);
            int sectors = (size + 2047) / 2048;
            if (sectors == 0) return new byte[0];
            return Arrays.copyOf(d.read(e.lba, sectors), size);
        }

        /** Adds the first size bytes of a file to the digest, the way RetroAchievements reads them. */
        static void hashFile(Disc d, Entry e, long size, MessageDigest md) throws IOException {
            long left = size;
            long lba = e.lba;
            while (left > 0) {
                int n = (int) Math.min((left + 2047) / 2048, 1024);
                byte[] b = d.read(lba, n);
                int use = (int) Math.min(left, (long) n * 2048);
                md.update(b, 0, use);
                left -= use;
                lba += n;
            }
        }
    }

    // ---------------------------------------------------------------------------------------------------------------

    static int le32(byte[] b, int o) {
        return (b[o] & 0xff) | (b[o + 1] & 0xff) << 8 | (b[o + 2] & 0xff) << 16 | (b[o + 3] & 0xff) << 24;
    }

    static long le64(byte[] b, int o) {
        return (le32(b, o) & 0xffffffffL) | ((long) le32(b, o + 4) & 0xffffffffL) << 32;
    }

    static byte[] readAll(InputStream in) throws IOException {
        try {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[65536];
            int n;
            while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
            return out.toByteArray();
        } finally {
            in.close();
        }
    }

    static String hex(byte[] d) {
        StringBuilder sb = new StringBuilder();
        for (byte b : d) sb.append(String.format("%02x", b));
        return sb.toString();
    }
}
