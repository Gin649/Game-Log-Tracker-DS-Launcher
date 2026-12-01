package com.gin649.gltdslauncher;

import android.util.Base64;

import org.apache.commons.compress.archivers.sevenz.SevenZArchiveEntry;
import org.apache.commons.compress.archivers.sevenz.SevenZFile;
import org.apache.commons.compress.utils.SeekableInMemoryByteChannel;
import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;

/**
 * Unpacks a 7z or rar patch download in the app itself, for ROM Hacks. The page used to do this with a WebAssembly
 * unpacker in a background worker, which some devices (an Odin 3, for one) never started, so unpacking waited until
 * it gave up. The page still falls back to that unpacker for anything this can't open (RAR5 files, for instance).
 */
final class ArchiveUnpack {

    private ArchiveUnpack() {}

    /** Patches are small; this stops a huge or broken archive from filling the memory. */
    private static final long MAX_TOTAL = 256L * 1024 * 1024;

    /** {ok:true, files:[{name, data (base64)}]} or {ok:false, error}. */
    static String unpack(String base64) {
        JSONObject out = new JSONObject();
        try {
            byte[] bytes = Base64.decode(base64, Base64.DEFAULT);
            JSONArray files = isRar(bytes) ? rar(bytes) : sevenZip(bytes);
            out.put("ok", true);
            out.put("files", files);
        } catch (Throwable e) {
            try {
                out.put("ok", false);
                out.put("error", e.getMessage() == null ? e.getClass().getSimpleName() : e.getMessage());
            } catch (Exception ignored) {
            }
        }
        return out.toString();
    }

    private static boolean isRar(byte[] b) {
        return b.length > 6 && b[0] == 0x52 && b[1] == 0x61 && b[2] == 0x72 && b[3] == 0x21 && b[4] == 0x1A && b[5] == 0x07;
    }

    private static JSONArray sevenZip(byte[] bytes) throws Exception {
        JSONArray files = new JSONArray();
        long total = 0;
        try (SevenZFile z = new SevenZFile(new SeekableInMemoryByteChannel(bytes))) {
            SevenZArchiveEntry e;
            byte[] buf = new byte[64 * 1024];
            while ((e = z.getNextEntry()) != null) {
                if (e.isDirectory() || !e.hasStream()) continue;
                ByteArrayOutputStream data = new ByteArrayOutputStream();
                int n;
                while ((n = z.read(buf)) > 0) {
                    total += n;
                    if (total > MAX_TOTAL) throw new Exception("the archive is too big to unpack");
                    data.write(buf, 0, n);
                }
                files.put(entry(e.getName(), data.toByteArray()));
            }
        }
        return files;
    }

    private static JSONArray rar(byte[] bytes) throws Exception {
        JSONArray files = new JSONArray();
        long total = 0;
        try (com.github.junrar.Archive a = new com.github.junrar.Archive(new ByteArrayInputStream(bytes))) {
            for (com.github.junrar.rarfile.FileHeader h : a.getFileHeaders()) {
                if (h.isDirectory()) continue;
                total += h.getFullUnpackSize();
                if (total > MAX_TOTAL) throw new Exception("the archive is too big to unpack");
                ByteArrayOutputStream data = new ByteArrayOutputStream();
                a.extractFile(h, data);
                files.put(entry(h.getFileName(), data.toByteArray()));
            }
        }
        return files;
    }

    private static JSONObject entry(String name, byte[] data) throws Exception {
        JSONObject o = new JSONObject();
        o.put("name", name == null ? "" : name.replace('\\', '/'));
        o.put("data", Base64.encodeToString(data, Base64.NO_WRAP));
        return o;
    }
}
