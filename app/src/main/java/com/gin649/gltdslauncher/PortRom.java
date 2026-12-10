package com.gin649.gltdslauncher;

import android.content.Context;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.security.MessageDigest;
import java.util.Locale;

/**
 * "Set up ROM" for a port (the ROM button's drop-down in a game's profile). RomExport makes the plain file. This
 * checks it is a version the port works with, when the ports list says which (a port's "rom" entry: "versions",
 * each a name with a sha1, md5 or sha256), and remembers the copy so the button can show it's done and it can be
 * removed later.
 */
final class PortRom {

    private PortRom() {
    }

    private static final String PREF = "portRom:";

    /** Not a version the port works with. Its message is shown as it is. */
    static final class WrongVersion extends IOException {
        WrongVersion(String m) {
            super(m);
        }
    }

    /**
     * Checks the prepared file against the port's versions and returns the matching version's name ("" when the
     * ports list has none to check against). A SNES file with a copier header (512 extra bytes) is checked without
     * it, and the header is taken off the copy when that is what matches. A wrong version is deleted, so nothing
     * a port can't use is left behind.
     */
    static String verify(File result, File source, JSONArray versions, String portName,
                         DiscPatcher.Progress p) throws IOException {
        String sourceName = source == null ? "" : source.getName();
        boolean isCopy = source == null || !result.getCanonicalPath().equals(source.getCanonicalPath());
        if (versions == null || versions.length() == 0 || result == null || !result.isFile()) return "";
        String[] h = hashes(result, 0, p);
        String v = match(versions, h);
        if (v != null) return v;
        if (result.length() % 1024 == 512) {
            String[] h2 = hashes(result, 512, p);
            String v2 = match(versions, h2);
            if (v2 != null) {
                if (isCopy) dropHeader(result); // never edit the game's own file
                return v2;
            }
        }
        if (isCopy) //noinspection ResultOfMethodCallIgnored
            result.delete();
        java.util.List<String> names = new java.util.ArrayList<String>();
        for (int i = 0; i < versions.length(); i++) {
            JSONObject o = versions.optJSONObject(i);
            String n = o == null ? "" : o.optString("v");
            if (!n.isEmpty() && !names.contains(n)) names.add(n);
        }
        String want = "";
        for (int i = 0; i < names.size(); i++) {
            want += (i == 0 ? "" : i == names.size() - 1 ? " or " : ", ") + names.get(i);
        }
        String tags = regionTags(sourceName);
        String first = tags.isEmpty() ? "This isn't a version " + portName + " works with."
                : "This is the " + tags + " version, which " + portName + " doesn't work with.";
        throw new WrongVersion(first + (want.isEmpty() ? "" : " It needs " + want + "."));
    }

    // "(Europe) (Rev 1)" from "Zelda (Europe) (Rev 1).zip", the way ROM sets name their files
    private static String regionTags(String name) {
        if (name == null) return "";
        java.util.regex.Matcher m = java.util.regex.Pattern.compile("\\(([^)]*)\\)").matcher(name);
        StringBuilder sb = new StringBuilder();
        while (m.find()) {
            String t = m.group(1).trim();
            if (t.isEmpty() || t.matches("(?i)en|fr|de|es|it|nl|sv|ja|[a-z]{2}(,[a-z]{2})+")) continue; // languages
            if (sb.length() > 0) sb.append(' ');
            sb.append(t);
        }
        return sb.toString();
    }

    private static String match(JSONArray versions, String[] h) {
        for (int i = 0; i < versions.length(); i++) {
            JSONObject o = versions.optJSONObject(i);
            if (o == null) continue;
            if (h[0].equalsIgnoreCase(o.optString("sha1", "-")) || h[1].equalsIgnoreCase(o.optString("md5", "-"))
                    || h[2].equalsIgnoreCase(o.optString("sha256", "-"))) {
                return o.optString("v", "");
            }
        }
        return null;
    }

    /** sha1, md5 and sha256 of the file in one read, skipping the first `skip` bytes. */
    private static String[] hashes(File f, long skip, DiscPatcher.Progress p) throws IOException {
        try {
            MessageDigest s1 = MessageDigest.getInstance("SHA-1");
            MessageDigest m5 = MessageDigest.getInstance("MD5");
            MessageDigest s2 = MessageDigest.getInstance("SHA-256");
            long total = Math.max(1, f.length() - skip), done = 0;
            byte[] buf = new byte[1 << 20];
            InputStream in = new FileInputStream(f);
            try {
                long left = skip;
                while (left > 0) {
                    long n = in.skip(left);
                    if (n <= 0) break;
                    left -= n;
                }
                int n;
                while ((n = in.read(buf)) > 0) {
                    s1.update(buf, 0, n);
                    m5.update(buf, 0, n);
                    s2.update(buf, 0, n);
                    done += n;
                    p.update("Checking the version", done, total);
                    if (p.cancelled()) throw new DiscPatcher.PatchException("Cancelled.");
                }
            } finally {
                in.close();
            }
            return new String[]{hex(s1.digest()), hex(m5.digest()), hex(s2.digest())};
        } catch (java.security.NoSuchAlgorithmException e) {
            throw new IOException(e.getMessage());
        }
    }

    private static String hex(byte[] b) {
        StringBuilder sb = new StringBuilder();
        for (byte x : b) sb.append(String.format(Locale.ROOT, "%02x", x));
        return sb.toString();
    }

    private static void dropHeader(File f) throws IOException {
        File tmp = new File(f.getParentFile(), ".work-" + System.nanoTime());
        InputStream in = new FileInputStream(f);
        OutputStream out = new FileOutputStream(tmp);
        try {
            long left = 512;
            while (left > 0) {
                long n = in.skip(left);
                if (n <= 0) break;
                left -= n;
            }
            byte[] buf = new byte[1 << 20];
            int n;
            while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
        } finally {
            in.close();
            out.close();
        }
        if (!f.delete() || !tmp.renameTo(f)) throw new IOException("Could not save the ROM without its header.");
    }

    // ----------------------------------------------------------------------------------------------------------------
    // The copy that was set up, per port

    static void remember(Context c, String portId, File file, String version) {
        if (portId == null || portId.isEmpty() || file == null) return;
        try {
            JSONObject o = new JSONObject();
            o.put("path", file.getAbsolutePath());
            o.put("size", sizeOf(copyRoot(c, file)));
            o.put("version", version == null ? "" : version);
            o.put("at", System.currentTimeMillis());
            Prefs.put(c, PREF + portId, o.toString());
        } catch (Exception ignored) {
        }
    }

    /** {"path","size","version","at","folder"} for the port's set-up copy, or "" when there is none (any more). */
    static String info(Context c, String portId) {
        try {
            String raw = Prefs.get(c, PREF + portId, "");
            if (raw == null || raw.isEmpty()) return "";
            JSONObject o = new JSONObject(raw);
            File f = new File(o.optString("path"));
            if (!f.exists()) { // deleted by hand, or removed by a reinstall
                Prefs.put(c, PREF + portId, "");
                return "";
            }
            o.put("folder", RomExport.outDir(c).getAbsolutePath());
            return o.toString();
        } catch (Exception e) {
            return "";
        }
    }

    /** Deletes the port's set-up copy (a disc's whole folder of tracks too). Never anything outside Roms for Ports. */
    static boolean remove(Context c, String portId) {
        try {
            String raw = Prefs.get(c, PREF + portId, "");
            Prefs.put(c, PREF + portId, "");
            if (raw == null || raw.isEmpty()) return true;
            File f = new File(new JSONObject(raw).optString("path"));
            File what = copyRoot(c, f);
            if (what == null) return false;
            if (what.isDirectory()) DiscPatcher.deleteTree(what);
            else //noinspection ResultOfMethodCallIgnored
                what.delete();
            return !what.exists();
        } catch (Exception e) {
            return false;
        }
    }

    // The file itself, or the folder it sits in when that folder is a disc's own folder inside Roms for Ports.
    // null when the file isn't inside either Roms for Ports folder (then it's never touched).
    private static File copyRoot(Context c, File f) {
        try {
            String fp = f.getCanonicalPath();
            File[] homes = {RomExport.outDir(c), new File(android.os.Environment.getExternalStoragePublicDirectory(
                    android.os.Environment.DIRECTORY_DOWNLOADS), "Roms for Ports")};
            for (File home : homes) {
                String hp = home.getCanonicalPath() + "/";
                if (!fp.startsWith(hp)) continue;
                String rest = fp.substring(hp.length());
                int slash = rest.indexOf('/');
                return slash < 0 ? f : new File(home, rest.substring(0, slash));
            }
        } catch (Exception ignored) {
        }
        return null;
    }

    private static long sizeOf(File f) {
        if (f == null) return 0;
        if (f.isFile()) return f.length();
        long n = 0;
        File[] kids = f.listFiles();
        if (kids != null) for (File k : kids) n += sizeOf(k);
        return n;
    }
}
