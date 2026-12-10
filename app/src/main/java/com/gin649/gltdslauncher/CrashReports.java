package com.gin649.gltdslauncher;

import android.content.Context;
import android.os.Build;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.io.PrintWriter;
import java.io.StringWriter;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.text.SimpleDateFormat;
import java.util.ArrayDeque;
import java.util.Date;
import java.util.Locale;
import java.util.TimeZone;
import java.util.concurrent.TimeUnit;

import okhttp3.MediaType;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.RequestBody;
import okhttp3.Response;

/**
 * Crash reports. When the app closes unexpectedly, what went wrong is written to a small file on the device and
 * nothing is sent. On the next start the tracker offers "Send report" (or sends it by itself when "Always send crash
 * reports" is on in Launcher Settings). Reports go to our own Worker, which keeps them for 30 days.
 *
 * A report holds the error and where in the code it happened, the app version, the device model and Android version,
 * and which screen was open. Never usernames, keys, ROM names or file paths: those are scrubbed out of the text.
 */
final class CrashReports {

    private CrashReports() {
    }

    private static final String URL = "https://ra-proxy.gin649.workers.dev/crash";
    private static final String FILE = "crash-pending.json";
    static final String PREF_AUTO = "crashAutoSend";
    private static final String PREF_SENT_DAY = "crashSentDay";
    private static final String PREF_SENT_COUNT = "crashSentCount";
    private static final int MAX_PER_DAY = 5;
    private static final int MAX_TEXT = 12000;
    private static final long KEEP_MS = 7L * 24 * 60 * 60 * 1000; // an unsent report is dropped after a week

    private static final OkHttpClient HTTP = new OkHttpClient.Builder()
            .connectTimeout(15, TimeUnit.SECONDS)
            .readTimeout(20, TimeUnit.SECONDS)
            .writeTimeout(20, TimeUnit.SECONDS)
            .build();

    // what the tracker last said was on screen, and its last few script errors, kept in memory to go with a crash
    private static volatile String screen = "";
    private static final ArrayDeque<String> JS_ERRORS = new ArrayDeque<>();

    static void setScreen(String s) {
        screen = s == null ? "" : s.length() > 60 ? s.substring(0, 60) : s;
    }

    static void noteJsError(Context c, String text) {
        if (text == null || text.isEmpty()) return;
        String clean = scrub(c, text);
        if (clean.length() > 600) clean = clean.substring(0, 600);
        synchronized (JS_ERRORS) {
            if (JS_ERRORS.contains(clean)) return;
            JS_ERRORS.addLast(clean);
            while (JS_ERRORS.size() > 5) JS_ERRORS.removeFirst();
        }
    }

    static boolean autoSend(Context c) {
        return "1".equals(Prefs.get(c, PREF_AUTO, "0"));
    }

    static void setAutoSend(Context c, boolean on) {
        Prefs.put(c, PREF_AUTO, on ? "1" : "0");
    }

    // ----------------------------------------------------------------------------------------------------------------
    // Writing a report (on the crashing thread, so it has to be quick and must never throw)

    /** The app's own code crashed. */
    static void saveCrash(Context c, Thread t, Throwable e) {
        try {
            StringWriter sw = new StringWriter();
            e.printStackTrace(new PrintWriter(sw));
            String trace = sw.toString();
            JSONObject o = base(c, "java");
            o.put("thread", t == null ? "" : scrub(c, t.getName()));
            o.put("error", scrub(c, e.getClass().getName() + ": " + String.valueOf(e.getMessage())));
            o.put("trace", cap(scrub(c, trace)));
            write(c, o);
        } catch (Throwable ignored) {
        }
    }

    /** The tracker's web page process stopped (the app then reopens it). There is no stack trace for this. */
    static void saveWebViewGone(Context c, boolean crashed) {
        if (!crashed) return; // Android freeing memory isn't a crash
        try {
            JSONObject o = base(c, "webview");
            o.put("error", "The tracker's page process crashed");
            o.put("trace", "");
            write(c, o);
        } catch (Throwable ignored) {
        }
    }

    private static JSONObject base(Context c, String kind) throws Exception {
        JSONObject o = new JSONObject();
        o.put("v", 1);
        o.put("kind", kind);
        o.put("app", BuildConfig.VERSION_NAME);
        o.put("build", BuildConfig.DEBUG ? "debug" : "release");
        o.put("device", (Build.MANUFACTURER + " " + Build.MODEL).trim());
        o.put("android", Build.VERSION.RELEASE);
        o.put("sdk", Build.VERSION.SDK_INT);
        SimpleDateFormat f = new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss'Z'", Locale.US);
        f.setTimeZone(TimeZone.getTimeZone("UTC"));
        o.put("at", f.format(new Date()));
        o.put("screen", screen);
        JSONArray js = new JSONArray();
        synchronized (JS_ERRORS) {
            for (String s : JS_ERRORS) js.put(s);
        }
        o.put("js", js);
        return o;
    }

    private static void write(Context c, JSONObject o) throws Exception {
        File f = new File(c.getFilesDir(), FILE);
        // a crash on top of one not sent yet: keep the newest, and count how many there were
        int repeats = 0;
        JSONObject old = readFile(c);
        if (old != null) repeats = old.optInt("repeats", 0) + 1;
        o.put("repeats", repeats);
        try (FileOutputStream out = new FileOutputStream(f)) {
            out.write(o.toString().getBytes(StandardCharsets.UTF_8));
        }
    }

    private static JSONObject readFile(Context c) {
        try {
            File f = new File(c.getFilesDir(), FILE);
            if (!f.isFile()) return null;
            if (System.currentTimeMillis() - f.lastModified() > KEEP_MS) {
                //noinspection ResultOfMethodCallIgnored
                f.delete();
                return null;
            }
            return new JSONObject(new String(Files.readAllBytes(f.toPath()), StandardCharsets.UTF_8));
        } catch (Exception e) {
            return null;
        }
    }

    // ----------------------------------------------------------------------------------------------------------------
    // Asking about it and sending it

    /** A short line for the tracker's bar: {"at","kind","error"}, or "" when there is no report waiting. */
    static String pending(Context c) {
        JSONObject o = readFile(c);
        if (o == null) return "";
        try {
            JSONObject s = new JSONObject();
            s.put("at", o.optString("at"));
            s.put("kind", o.optString("kind"));
            s.put("error", o.optString("error"));
            s.put("auto", autoSend(c));
            return s.toString();
        } catch (Exception e) {
            return "";
        }
    }

    static void discard(Context c) {
        //noinspection ResultOfMethodCallIgnored
        new File(c.getFilesDir(), FILE).delete();
    }

    /** Sends the waiting report. Run off the main thread. True when it went (the file is then deleted). */
    static boolean send(Context c) {
        JSONObject o = readFile(c);
        if (o == null) return false;
        String today = new SimpleDateFormat("yyyy-MM-dd", Locale.US).format(new Date());
        int count = today.equals(Prefs.get(c, PREF_SENT_DAY, "")) ? parseInt(Prefs.get(c, PREF_SENT_COUNT, "0")) : 0;
        if (count >= MAX_PER_DAY) {
            discard(c); // something is crashing over and over: the reports already sent today say enough
            return false;
        }
        try {
            RequestBody body = RequestBody.create(o.toString(), MediaType.get("application/json; charset=utf-8"));
            Request req = new Request.Builder().url(URL).post(body).build();
            try (Response r = HTTP.newCall(req).execute()) {
                if (!r.isSuccessful()) return false;
            }
            discard(c);
            Prefs.put(c, PREF_SENT_DAY, today);
            Prefs.put(c, PREF_SENT_COUNT, String.valueOf(count + 1));
            return true;
        } catch (Exception e) {
            return false;
        }
    }

    /** At start: when "Always send" is on, a waiting report goes in the background. */
    static void sendIfAuto(final Context c) {
        if (!autoSend(c) || readFile(c) == null) return;
        new Thread(new Runnable() {
            @Override
            public void run() {
                send(c);
            }
        }, "crash-report").start();
    }

    // ----------------------------------------------------------------------------------------------------------------
    // Keeping personal things out

    static String scrub(Context c, String s) {
        if (s == null) return "";
        String out = s;
        // file and folder names (ROM names live in these), content and file addresses
        out = out.replaceAll("(?:/storage|/sdcard|/mnt|/data/user|/data/data|/Android/data)[^\\s:'\"),]*", "<path>");
        out = out.replaceAll("(?:content|file)://[^\\s'\"),]*", "<uri>");
        // the query part of any web address (keys and usernames travel there)
        out = out.replaceAll("(https?://[^\\s'\"?]*)\\?[^\\s'\"]*", "$1?…");
        out = out.replaceAll("[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\\.[A-Za-z]{2,}", "<email>");
        // long letter-and-number strings look like keys
        out = out.replaceAll("\\b[A-Za-z0-9]{28,}\\b", "<key>");
        try {
            String user = Prefs.get(c, "raUser", "");
            if (user != null && user.trim().length() >= 3) {
                out = out.replaceAll("(?i)" + java.util.regex.Pattern.quote(user.trim()), "<user>");
            }
            String email = Prefs.get(c, CloudSync.PREF_EMAIL, "");
            if (email != null && email.length() >= 3) out = out.replace(email, "<email>");
        } catch (Throwable ignored) {
        }
        return out;
    }

    private static String cap(String s) {
        return s.length() > MAX_TEXT ? s.substring(0, MAX_TEXT) + "\n…" : s;
    }

    private static int parseInt(String s) {
        try {
            return Integer.parseInt(s);
        } catch (Exception e) {
            return 0;
        }
    }
}
