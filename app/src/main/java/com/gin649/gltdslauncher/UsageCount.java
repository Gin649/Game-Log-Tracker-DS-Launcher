package com.gin649.gltdslauncher;

import android.content.Context;

import java.net.HttpURLConnection;
import java.net.URL;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;

/**
 * Counts how many people use the app, and nothing else. Once a day, when the app starts, it sends two tiny pings:
 *
 * - GoatCounter gets one page-view of "/launch/<version>".
 * - The app's own Cloudflare Worker gets a "hello" with the app version and whether this is a new install. The
 *   Worker adds it to that day's tally, so people whose app talks to RetroAchievements directly are still seen.
 *
 * Nothing about you, your games or your accounts is sent, and there is no device ID. Test builds are counted
 * separately (under /debug/ on GoatCounter, and as test builds on the Worker).
 *
 * Set CODE to your GoatCounter site code (the part before .goatcounter.com). While it is empty, GoatCounter isn't used.
 */
final class UsageCount {

    static final String CODE = "gin649";
    private static final String HELLO_URL = "https://ra-proxy.gin649.workers.dev/hello";

    // stops two quick starts from both sending before the first one has saved the day
    private static boolean busy;

    private UsageCount() {}

    static void ping(final Context ctx) {
        final boolean debug = BuildConfig.DEBUG; // test builds send every start, so they never use up the day
        final String today = new SimpleDateFormat("yyyy-MM-dd", Locale.US).format(new Date());
        // GoatCounter: once a day per version, so an update is counted on its first start
        final String goatDay = today + " " + BuildConfig.VERSION_NAME;
        final boolean goat = !CODE.isEmpty() && (debug || !goatDay.equals(Prefs.get(ctx, "countDay3", "")));
        // Worker: once a day, whatever the version
        final boolean hello = debug || !today.equals(Prefs.get(ctx, "helloDay", ""));
        if (!goat && !hello) return;
        synchronized (UsageCount.class) {
            if (busy) return;
            busy = true;
        }
        // A new install is one that has never been counted before. People updating from an older version have
        // already been counted by GoatCounter, so they aren't mistaken for new ones.
        final boolean fresh = Prefs.get(ctx, "countDay3", "").isEmpty() && Prefs.get(ctx, "helloDay", "").isEmpty();
        new Thread(new Runnable() {
            @Override
            public void run() {
                try {
                    String ua;
                    try {
                        ua = android.webkit.WebSettings.getDefaultUserAgent(ctx);
                    } catch (Exception e) {
                        ua = "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Mobile Safari/537.36";
                    }
                    if (hello) {
                        String q = "?v=" + java.net.URLEncoder.encode(BuildConfig.VERSION_NAME, "UTF-8")
                                + (fresh ? "&n=1" : "") + (debug ? "&d=1" : "");
                        if (send(HELLO_URL + q, "GameLogTracker/" + BuildConfig.VERSION_NAME) && !debug) {
                            Prefs.put(ctx, "helloDay", today);
                        }
                    }
                    if (goat) {
                        String url = "https://" + CODE + ".goatcounter.com/count?p="
                                + java.net.URLEncoder.encode((debug ? "/debug/" : "/launch/") + BuildConfig.VERSION_NAME, "UTF-8")
                                + "&t=" + java.net.URLEncoder.encode("Game Log Tracker DS Launcher", "UTF-8");
                        // the app's own WebView user agent: GoatCounter drops hits whose user agent doesn't look like a browser
                        if (send(url, ua + " GLTThor/" + BuildConfig.VERSION_NAME) && !debug) {
                            Prefs.put(ctx, "countDay3", goatDay);
                        }
                    }
                } catch (Exception ignored) {
                    // a counter must never get in the way
                } finally {
                    synchronized (UsageCount.class) {
                        busy = false;
                    }
                }
            }
        }, "usage-count").start();
    }

    /** One GET, true if it worked. A failure is tried again on the next start. */
    private static boolean send(String address, String userAgent) {
        HttpURLConnection c = null;
        try {
            c = (HttpURLConnection) new URL(address).openConnection();
            c.setConnectTimeout(6000);
            c.setReadTimeout(6000);
            c.setRequestProperty("User-Agent", userAgent);
            return c.getResponseCode() / 100 == 2;
        } catch (Exception e) {
            return false;
        } finally {
            if (c != null) c.disconnect();
        }
    }
}
