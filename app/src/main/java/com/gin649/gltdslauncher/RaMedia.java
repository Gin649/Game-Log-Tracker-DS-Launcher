package com.gin649.gltdslauncher;

import android.content.Context;
import android.net.Uri;
import android.webkit.WebResourceResponse;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.Arrays;
import java.util.Comparator;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Keeps RetroAchievements pictures (game icons, badges, box art, title screens) on the device, so lists and profiles
 * show them at once after the first time, even with no connection. The WebView's own cache is small and kept
 * throwing them away.
 *
 * RetroAchievements never changes a picture under the same name, so those are kept for good. Profile pictures
 * (/UserPic/) are the exception: they are looked at again after a day, so a new avatar shows up.
 *
 * Whenever anything here goes wrong, the caller gets null and the picture loads the way it did before (straight from
 * RetroAchievements), so this can only make pictures quicker, never stop them showing.
 */
final class RaMedia {

    private RaMedia() {}

    static final String HOST = "media.retroachievements.org";
    private static final long USERPIC_MAX_AGE = 24L * 60 * 60 * 1000;
    private static final long MAX_BYTES = 300L * 1024 * 1024;     // trimmed back to TRIM_TO once it goes over this
    private static final long TRIM_TO = 250L * 1024 * 1024;
    private static final long MAX_ONE = 10L * 1024 * 1024;        // a single picture larger than this isn't kept

    private static volatile File dir;
    // a picture being downloaded: a second ask for it waits for that download instead of starting another
    private static final Map<String, Object> LOCKS = new ConcurrentHashMap<String, Object>();
    private static volatile long lastTrim;

    static void init(Context ctx) {
        if (dir != null) return;
        File d = new File(ctx.getApplicationContext().getCacheDir(), "ra-media");
        if (!d.isDirectory() && !d.mkdirs()) return;
        dir = d;
        trimSoon();
    }

    static boolean handles(Uri u) {
        return u != null && HOST.equalsIgnoreCase(u.getHost()) && u.getPath() != null && u.getPath().length() > 1;
    }

    /** The picture for the WebView, from the device or downloaded once now, or null to let the WebView load it itself. */
    static WebResourceResponse serve(Uri u, String method) {
        if (method != null && !"GET".equalsIgnoreCase(method)) return null;
        File f = file(u);
        if (f == null) return null;
        try {
            Map<String, String> headers = new HashMap<String, String>();
            headers.put("Cache-Control", "max-age=31536000");
            headers.put("Access-Control-Allow-Origin", "*");
            return new WebResourceResponse(typeOf(f.getName()), null, 200, "OK", headers, new FileInputStream(f));
        } catch (Exception e) {
            return null;
        }
    }

    /** The picture at this RetroAchievements address as a file on the device, downloading it if needed. Null if it can't be had. */
    static File file(String url) {
        try {
            return file(Uri.parse(url));
        } catch (Exception e) {
            return null;
        }
    }

    static File file(Uri u) {
        File d = dir;
        if (d == null || !handles(u)) return null;
        String path = u.getPath();
        boolean userPic = path.startsWith("/UserPic/");
        File f = new File(d, nameFor(path, u.getQuery()));
        if (fresh(f, userPic)) {
            touch(f);
            return f;
        }
        Object lock = new Object();
        Object other = LOCKS.putIfAbsent(f.getName(), lock);
        if (other != null) lock = other;
        synchronized (lock) {
            try {
                if (fresh(f, userPic)) return f; // the other download finished while this one waited
                if (download("https://" + HOST + path + (u.getQuery() == null ? "" : "?" + u.getQuery()), f)) {
                    trimSoon();
                    return f;
                }
                // a profile picture that couldn't be looked at again is still better than none
                return f.isFile() && f.length() > 0 ? f : null;
            } finally {
                LOCKS.remove(f.getName(), lock);
            }
        }
    }

    private static boolean fresh(File f, boolean userPic) {
        if (!f.isFile() || f.length() == 0) return false;
        return !userPic || System.currentTimeMillis() - f.lastModified() < USERPIC_MAX_AGE;
    }

    // Kept pictures that are used get a new date, so trimming removes the ones not seen for the longest. Profile
    // pictures keep theirs, as it says when they were downloaded.
    private static void touch(File f) {
        if (f.getName().startsWith("UserPic_")) return;
        long now = System.currentTimeMillis();
        if (now - f.lastModified() > 24L * 60 * 60 * 1000) f.setLastModified(now);
    }

    private static boolean download(String url, File f) {
        HttpURLConnection c = null;
        File tmp = new File(f.getPath() + ".part" + Thread.currentThread().getId());
        try {
            c = (HttpURLConnection) new URL(url).openConnection();
            c.setConnectTimeout(8000);
            c.setReadTimeout(15000);
            if (c.getResponseCode() != 200) return false;
            String type = c.getContentType();
            if (type == null || !type.toLowerCase(Locale.ROOT).startsWith("image/")) return false;
            InputStream in = c.getInputStream();
            FileOutputStream out = new FileOutputStream(tmp);
            long total = 0;
            try {
                byte[] buf = new byte[16384];
                int n;
                while ((n = in.read(buf)) > 0) {
                    total += n;
                    if (total > MAX_ONE) return false;
                    out.write(buf, 0, n);
                }
            } finally {
                out.close();
                in.close();
            }
            if (total == 0) return false;
            if (!tmp.renameTo(f)) {
                f.delete();
                if (!tmp.renameTo(f)) return false;
            }
            return true;
        } catch (Throwable t) {
            return false;
        } finally {
            if (tmp.exists()) tmp.delete();
            if (c != null) c.disconnect();
        }
    }

    // "/Badge/12345_lock.png" -> "Badge_12345_lock.png". Anything odd in the name is swapped for "_" and the
    // query, if there ever is one, is added so different pictures never share a file.
    private static String nameFor(String path, String query) {
        String p = path.startsWith("/") ? path.substring(1) : path;
        if (query != null && !query.isEmpty()) p = p + "_" + Integer.toHexString(query.hashCode());
        StringBuilder sb = new StringBuilder(p.length());
        for (int i = 0; i < p.length(); i++) {
            char ch = p.charAt(i);
            sb.append(Character.isLetterOrDigit(ch) || ch == '.' || ch == '-' ? ch : '_');
        }
        String n = sb.toString();
        if (n.length() > 150) n = Integer.toHexString(n.hashCode()) + "_" + n.substring(n.length() - 100);
        return n;
    }

    private static String typeOf(String name) {
        String n = name.toLowerCase(Locale.ROOT);
        if (n.endsWith(".png")) return "image/png";
        if (n.endsWith(".webp")) return "image/webp";
        if (n.endsWith(".gif")) return "image/gif";
        return "image/jpeg";
    }

    // Once a day at most, in the background: if the pictures take more than MAX_BYTES, the ones not used for the
    // longest go until they are back under TRIM_TO. Leftover half-downloads are cleared too.
    private static void trimSoon() {
        long now = System.currentTimeMillis();
        if (dir == null || now - lastTrim < 24L * 60 * 60 * 1000) return;
        lastTrim = now;
        new Thread(new Runnable() {
            @Override
            public void run() {
                try {
                    trim();
                } catch (Throwable ignored) {
                }
            }
        }, "ra-media-trim").start();
    }

    private static void trim() {
        File d = dir;
        if (d == null) return;
        File[] files = d.listFiles();
        if (files == null) return;
        long total = 0;
        long old = System.currentTimeMillis() - 60L * 60 * 1000;
        for (File f : files) {
            if (f.getName().contains(".part")) {
                if (f.lastModified() < old) f.delete();
                continue;
            }
            total += f.length();
        }
        if (total <= MAX_BYTES) return;
        final Map<File, Long> when = new HashMap<File, Long>();
        for (File f : files) when.put(f, f.lastModified());
        Arrays.sort(files, new Comparator<File>() {
            @Override
            public int compare(File a, File b) {
                return Long.compare(when.get(a), when.get(b));
            }
        });
        for (File f : files) {
            if (total <= TRIM_TO) break;
            if (f.getName().contains(".part")) continue;
            long len = f.length();
            if (f.delete()) total -= len;
        }
    }
}
