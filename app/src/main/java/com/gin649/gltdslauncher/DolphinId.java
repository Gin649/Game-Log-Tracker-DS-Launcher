package com.gin649.gltdslauncher;

import java.io.File;
import java.io.RandomAccessFile;
import java.nio.charset.StandardCharsets;
import java.util.Locale;

/**
 * The ID of a GameCube or Wii game ("GALE01"), which Dolphin names a game's own settings after. It is the first six
 * letters of the disc; the packed formats keep a copy of the disc's start, or can't be read here.
 */
final class DolphinId {

    private DolphinId() {}

    static String of(File f) {
        String n = f.getName().toLowerCase(Locale.ROOT);
        // .rvz and .wia keep the disc's first 128 bytes 0x58 into the file, .wbfs the disc's start 0x200 in, .ciso 0x8000
        long at = n.endsWith(".rvz") || n.endsWith(".wia") ? 0x58 : n.endsWith(".wbfs") ? 0x200 : n.endsWith(".ciso") ? 0x8000
                : n.endsWith(".iso") || n.endsWith(".gcm") ? 0 : -1;
        if (at < 0) return "";
        try (RandomAccessFile r = new RandomAccessFile(f, "r")) {
            byte[] b = new byte[6];
            r.seek(at);
            r.readFully(b);
            String id = new String(b, StandardCharsets.US_ASCII);
            return id.matches("[A-Z0-9]{6}") ? id : "";
        } catch (Exception e) {
            return "";
        }
    }
}
