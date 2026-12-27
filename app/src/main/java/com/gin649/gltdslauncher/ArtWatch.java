package com.gin649.gltdslauncher;

import android.app.AppOpsManager;
import android.app.usage.UsageEvents;
import android.app.usage.UsageStatsManager;
import android.content.Context;
import android.os.Handler;
import android.os.Looper;
import android.os.Process;
import android.os.SystemClock;

import java.util.HashMap;
import java.util.Map;

/**
 * Puts the art screen back on the top screen after a game closes. Android sometimes shows its home
 * screen there instead, and nothing tells the app when another app closes, so after a game starts this
 * checks every few seconds (with Usage access) whether the emulator is still up. Without Usage access it
 * does nothing, so a running game is never interrupted by a guess.
 *
 * The Home button leaves a game without closing it: it stays paused behind the home screen, and Resume or Play in the
 * tracker brings it back (see "Left with Home"). It only ends when the emulator closes or another game is started.
 */
final class ArtWatch {

    private static final long POLL_MS = 2500;
    private static final long GRACE_MS = 12000;      // time for the emulator to appear
    private static final long NO_TAKEOVER_MS = 25000; // the game never covered the art screen
    private static final long MAX_WATCH_MS = 12L * 60 * 60 * 1000;

    private static final Handler MAIN = new Handler(Looper.getMainLooper());
    private static Context app;
    private static String pkg;
    private static long startedAtElapsed;
    private static long startedAtWall;
    private static boolean sawCovered;
    private static int goneStreak;
    private static boolean active;
    private static String playKey;      // where this session's time is added, or null
    private static long sessionMs;      // time this session's game has been on screen, for every game
    private static long lastTickElapsed;
    private static String lastForegroundPkg = "";
    // What the emulator's screens were last seen doing, kept between checks so each one only reads recent events
    private static final Map<String, Boolean> shown = new HashMap<String, Boolean>();
    private static boolean sawEmulator;
    private static boolean game;        // false when what is being watched is an app from the Apps tab
    private static final long LOOK_BACK_MS = 10L * 60 * 1000;
    // Android 10 and up report an activity being stopped; older versions only say paused
    private static final boolean HAS_STOP_EVENTS = android.os.Build.VERSION.SDK_INT >= 29;

    private ArtWatch() {}

    @SuppressWarnings("deprecation")
    static boolean hasUsageAccess(Context c) {
        try {
            AppOpsManager ops = (AppOpsManager) c.getSystemService(Context.APP_OPS_SERVICE);
            if (ops == null) return false;
            int mode = ops.checkOpNoThrow(AppOpsManager.OPSTR_GET_USAGE_STATS,
                    Process.myUid(), c.getPackageName());
            return mode == AppOpsManager.MODE_ALLOWED;
        } catch (Exception e) {
            return false;
        }
    }

    /** A game was just started in this emulator package. */
    static synchronized void start(Context context, String emulatorPackage) {
        begin(context, emulatorPackage, null, true);
    }

    /** As above, and the time the game is on screen is added to Playtime under this key. */
    static synchronized void start(Context context, String emulatorPackage, String timeKey) {
        begin(context, emulatorPackage, timeKey, true);
    }

    /** An app from the Apps tab was just started. It is watched the same way, but it is not a game. */
    static synchronized void startApp(Context context, String appPackage) {
        begin(context, appPackage, null, false);
    }

    private static void begin(Context context, String emulatorPackage, String timeKey, boolean isGame) {
        // a game left with Home in another emulator is done now that something else is started: close that one
        stop(left && !String.valueOf(emulatorPackage).equals(pkg));
        recover(context, false); // what the last one still misses
        if (emulatorPackage == null || emulatorPackage.isEmpty()) return;
        Context c = context.getApplicationContext();
        if (!hasUsageAccess(c)) return;
        app = c;
        pkg = emulatorPackage;
        homeApp = findHomeApp(c);
        startedAtElapsed = SystemClock.elapsedRealtime();
        lastTickElapsed = startedAtElapsed;
        playKey = timeKey;
        sessionMs = 0;
        game = isGame;
        startedAtWall = System.currentTimeMillis();
        homeAt = 0;
        emulatorAt = 0;
        sawCovered = false;
        goneStreak = 0;
        shown.clear();
        sawEmulator = false;
        lastForegroundPkg = "";
        active = true;
        if (playKey != null) Playtime.beginSession(c, playKey, pkg, startedAtWall, 0);
        MainActivity.lockForGame(true);
        MAIN.postDelayed(TICK, POLL_MS);
    }

    // --- Time the checks missed ---
    // A game that covers both screens (Alpine puts a companion on the bottom one) leaves the tracker nowhere on screen.
    // Android then pauses it, and may close it to free memory, so the checks stop for as long as you play. When the
    // tracker is back, what is missing is taken from Android's own record of what was on screen (see ScreenTime).

    /** Adds what the checks missed of the running session. Only looks when there is a hole of some size. */
    private static void catchUp() {
        if (!active || !game || app == null) return;
        long now = System.currentTimeMillis();
        if (now - startedAtWall - sessionMs < 15000) return;
        ScreenTime.Result r = ScreenTime.read(app, pkg, startedAtWall, now, true);
        if (r == null || r.ms - sessionMs < 5000) return;
        addPlay(r.ms - sessionMs);
        Playtime.flush(app);
        MainActivity.timeAdded();
    }

    /** The tracker is on screen again. */
    static synchronized void cameBack(Context context) {
        if (active) catchUp();
        else recover(context, true);
    }

    /**
     * Closes off the last session: adds what wasn't counted, because Android had closed the tracker or because the
     * checks had ended too early. If the game is still on the top screen, it is watched again (watch: false = don't).
     */
    static synchronized void recover(Context context, boolean watch) {
        if (active) return;
        Context c = context.getApplicationContext();
        Playtime.Session s = Playtime.session(c);
        if (s == null || !hasUsageAccess(c)) return;
        long now = System.currentTimeMillis();
        long end = Math.min(now, s.start + MAX_WATCH_MS);
        ScreenTime.Result r = now < s.start ? null : ScreenTime.read(c, s.pkg, s.start, end, true);
        if (r == null) {
            if (now < s.start) Playtime.endSession(c); // the clock was set back
            return;
        }
        long missed = r.ms - s.counted;
        long counted = s.counted;
        if (missed >= 5000) {
            Playtime.beginSession(c, s.key, s.pkg, s.start, s.counted);
            Playtime.add(c, s.key, missed);
            Playtime.flush(c);
            counted += missed;
            Prefs.touched();
            MainActivity.timeAdded();
        }
        if (now > end || (r.ended && now - r.endedAt > ScreenTime.AGAIN_MS)) {
            Playtime.endSession(c);
            return;
        }
        // On one screen the record is enough. On two, the controller, the screen and the unlock checks need the watch.
        if (!watch || r.showing.isEmpty() || ArtActivity.resumed || DisplayPicker.artDisplayId(c) < 0) return;
        app = c;
        pkg = s.pkg;
        playKey = s.key;
        homeApp = findHomeApp(c);
        startedAtWall = s.start;
        startedAtElapsed = SystemClock.elapsedRealtime() - (now - s.start);
        lastTickElapsed = SystemClock.elapsedRealtime();
        sessionMs = counted;
        game = true;
        homeAt = 0;
        emulatorAt = 0;
        sawCovered = true;
        goneStreak = 0;
        shown.clear();
        for (String cls : r.showing) shown.put(cls, Boolean.TRUE);
        sawEmulator = true;
        lastForegroundPkg = "";
        active = true;
        Playtime.beginSession(c, playKey, pkg, startedAtWall, counted);
        MainActivity.lockForGame(true);
        MAIN.postDelayed(TICK, POLL_MS);
    }

    private static final Runnable LOOK_AGAIN = new Runnable() {
        @Override
        public void run() {
            if (app != null) recover(app, true);
        }
    };

    /** The emulator the running game was started in, or null when no game started from here is running. */
    static synchronized String runningPackage() {
        return active ? pkg : null;
    }

    /** A game was started from here and has not closed yet (needs Usage access to be known). */
    static synchronized boolean gameRunning() {
        return active;
    }

    /** As gameRunning, but only for a game or a port: an app opened from the Apps tab doesn't count. */
    static synchronized boolean playingGame() {
        return active && game;
    }

    // Home pressed during a game
    private static final long HOME_CHECK_MS = 800;
    private static boolean homeCheckWaiting;
    private static int homeGone;        // checks in a row that found the game gone
    private static long homeFirstAt;
    private static int homeCount;

    /**
     * Asked when Home is pressed or the app's icon is tapped. True when a game (or a port) is running on the top screen
     * of a two-screen device: it should stay in front and keep going. Leaving a game is done from the emulator.
     *
     * Android also opens the home app by itself when an emulator closes, before this class has noticed that the game is
     * gone. So shortly after a yes it looks whether the game is still there, and brings the art back if it isn't.
     */
    static synchronized boolean keepGameInFront() {
        if (!active || !game || left || DisplayPicker.artDisplayId(app) < 0) return false;
        long now = SystemClock.elapsedRealtime();
        if (now - homeFirstAt > 3000) {
            homeFirstAt = now;
            homeCount = 0;
        }
        // Android asks for the home app again and again when the top screen has nothing left to show
        if (++homeCount > 4) return false;
        if (!homeCheckWaiting) {
            homeCheckWaiting = true;
            homeGone = 0;
            MAIN.postDelayed(HOME_CHECK, HOME_CHECK_MS);
        }
        return true;
    }

    private static final Runnable HOME_CHECK = new Runnable() {
        @Override
        public void run() {
            checkAfterHome();
        }
    };

    private static synchronized void checkAfterHome() {
        homeCheckWaiting = false;
        // the art showing again is dealt with by the regular check
        if (!active || ArtActivity.resumed || !screenOn() || gameOnScreen()) return;
        if (++homeGone < 2) {
            homeCheckWaiting = true;
            MAIN.postDelayed(HOME_CHECK, HOME_CHECK_MS);
            return;
        }
        gone();
    }

    // Left with Home: the game is still open behind the home screen, paused. The session goes on, but nothing is counted,
    // the controller and the screen timeout are let go, and the top screen is left as it is.
    private static final long LEFT_POLL_MS = 5000;
    private static final long LEFT_CHECK_MS = 60000; // how often it's checked that the emulator wasn't closed meanwhile
    private static boolean left;
    private static long leftCheckAt;
    private static long askedAt;       // when the console was last asked whether the emulator is open; 0 when it has answered
    private static int session;        // so a late answer about an earlier game is ignored
    private static long homeAt;        // when a home screen last came to the front, and when the emulator last did
    private static long emulatorAt;

    /** A game was left with the Home button and is paused behind something else. */
    static synchronized boolean gameLeft() {
        return active && left;
    }

    /** As gameRunning, but false for a game that was left with Home. */
    static synchronized boolean gameInFront() {
        return active && !left;
    }

    /** True when this very game, in this emulator, is the one that was left with Home. */
    static synchronized boolean leftThis(String emulatorPackage, String timeKey) {
        return active && left && pkg.equals(emulatorPackage) && playKey != null && playKey.equals(timeKey);
    }

    /** Home was pressed and this app is the home app. */
    static synchronized void homePressed() {
        if (active && game) homeAt = System.currentTimeMillis();
    }

    /** The game that was left is being brought back: look sooner whether it is there. */
    static synchronized void checkSoon() {
        if (!active) return;
        MAIN.removeCallbacks(TICK);
        MAIN.postDelayed(TICK, 1200);
    }

    /**
     * Another game is about to start while one is still open from before (left with Home). That one is ended and its
     * emulator closed first, as an emulator that is still open often stays in the old game. Returns how long to wait
     * before starting, 0 when there was nothing to close.
     */
    static synchronized long endLeftGame() {
        if (!active || !left) return 0;
        stop(true);
        return EmuCloser.state() == EmuCloser.READY ? 1800 : 0;
    }

    /**
     * The game isn't on the screen any more. When a home screen came up, the emulator may just have been left with the
     * Home button, so it is looked up whether it is still open. If it isn't, the game has closed. If that can't be told,
     * the art comes back as after a closed game, but the emulator is not closed, in case the game is still in it.
     */
    private static void gone() {
        if (!game || homeAt <= emulatorAt) {
            closed(true);
            return;
        }
        final long now = SystemClock.elapsedRealtime();
        if (askedAt != 0 && now - askedAt < 8000) return; // still waiting for the answer
        if (askedAt != 0) { // it never came
            askedAt = 0;
            closed(false);
            return;
        }
        askedAt = now;
        final int which = session;
        EmuCloser.stillOpen(app, pkg, new EmuCloser.Answer() {
            @Override
            public void got(final Boolean open) {
                MAIN.post(new Runnable() {
                    @Override
                    public void run() {
                        answered(which, open);
                    }
                });
            }
        });
    }

    private static synchronized void answered(int which, Boolean open) {
        if (!active || left || which != session || askedAt == 0) return;
        askedAt = 0;
        if (open == null || !open) {
            closed(open != null);
            return;
        }
        left = true;
        goneStreak = 0;
        leftCheckAt = SystemClock.elapsedRealtime();
        Playtime.flush(app);
        MainActivity.lockForGame(false);
    }

    /** The regular check while a game is left: is it back in front, or was its emulator closed meanwhile? */
    private static void tickLeft() {
        lastTickElapsed = SystemClock.elapsedRealtime();
        if (!ArtActivity.resumed && gameOnScreen()) { // back in the game
            left = false;
            goneStreak = 0;
            sawCovered = true;
            MainActivity.lockForGame(true);
            MAIN.postDelayed(TICK, POLL_MS);
            return;
        }
        if (lastTickElapsed - leftCheckAt >= LEFT_CHECK_MS) {
            leftCheckAt = lastTickElapsed;
            final int which = session;
            EmuCloser.stillOpen(app, pkg, new EmuCloser.Answer() {
                @Override
                public void got(final Boolean open) {
                    if (open == null || open) return;
                    MAIN.post(new Runnable() {
                        @Override
                        public void run() {
                            leftGameClosed(which);
                        }
                    });
                }
            });
        }
        MAIN.postDelayed(TICK, LEFT_POLL_MS);
    }

    /** The emulator was closed while its game was left (swiped away in Recents, say). The top screen stays as it is. */
    private static synchronized void leftGameClosed(int which) {
        if (!active || !left || which != session) return;
        boolean art = ArtActivity.resumed;
        stop(false);
        Playtime.endSession(app);
        if (art) ScreenSwap.toMenuLayout(app);
        else ScreenSwap.forget();
    }

    static synchronized void stop() {
        stop(false);
    }

    /**
     * Stops watching. backHome is true when the game ended by going back to the launcher or the home screen (not by
     * switching to another app, or because a new game is starting): the emulator is then closed, if that's on and the
     * console allows it, before Save Manager looks at the save.
     */
    // When the last game closed, so coming back from a game doesn't rescan the ROM folders every time (see MainActivity)
    static volatile long endedAt;

    private static void stop(boolean backHome) {
        if (active) endedAt = android.os.SystemClock.elapsedRealtime();
        catchUp();
        if (active && app != null) Playtime.flush(app);
        if (active) Prefs.touched(); // the time played goes in the cloud copy
        if (active) MainActivity.lockForGame(false);
        if (active && game && app != null) SaveManager.gameEnded(app, backHome ? pkg : null);
        active = false;
        left = false;
        askedAt = 0;
        session++;
        MAIN.removeCallbacks(TICK);
    }

    private static final Runnable TICK = new Runnable() {
        @Override
        public void run() {
            tick();
        }
    };

    private static synchronized void tick() {
        if (!active) return;
        long age = SystemClock.elapsedRealtime() - startedAtElapsed;
        if (age > MAX_WATCH_MS) {
            stop();
            ScreenSwap.forget();
            return;
        }

        // The screen is off: the game is neither being played nor closed. Wait, and count none of this as playtime.
        if (!screenOn()) {
            Playtime.flush(app); // the device may stay asleep for hours, so the time so far is saved now
            lastTickElapsed = SystemClock.elapsedRealtime();
            MAIN.postDelayed(TICK, POLL_MS);
            return;
        }
        if (left) {
            tickLeft();
            return;
        }
        if (ArtActivity.resumed) {
            // Showing again: either it came back by itself, or the game never took the screen.
            if (sawCovered && game) {
                gameOnScreen(); // was it a home screen that came before the art?
                if (homeAt > emulatorAt) {
                    MAIN.postDelayed(TICK, POLL_MS);
                    gone();
                    return;
                }
            }
            if (sawCovered || age > NO_TAKEOVER_MS) {
                stop(sawCovered);
                ScreenSwap.toMenuLayout(app); // "Tracker on top screen": back to the menu layout
                // The art can show for a moment between two screens of one game, so look once more whether it's gone
                MAIN.removeCallbacks(LOOK_AGAIN);
                MAIN.postDelayed(LOOK_AGAIN, 5000);
                return;
            }
            MAIN.postDelayed(TICK, POLL_MS);
            return;
        }

        sawCovered = true;
        long nowE = SystemClock.elapsedRealtime();
        long delta = nowE - lastTickElapsed;
        lastTickElapsed = nowE;
        // A long gap: the device was asleep, or Android had paused the tracker while you played. catchUp tells which.
        boolean gap = delta > POLL_MS * 4;
        if (gap) delta = POLL_MS;
        if (age < GRACE_MS) {
            addPlay(delta);
            MAIN.postDelayed(TICK, POLL_MS);
            return;
        }

        if (gameOnScreen()) {
            goneStreak = 0;
            addPlay(delta);
            if (gap) catchUp();
        } else {
            goneStreak++;
        }
        MAIN.postDelayed(TICK, POLL_MS);
        if (goneStreak >= 2) gone(); // gone on two checks in a row
    }

    /** The game is gone from the top screen. closeEmulator: false when its emulator should be left as it is. */
    private static void closed(boolean closeEmulator) {
        // Another app in front (Chrome, Files...) means you moved on yourself: leave the screen alone. The art comes
        // back only when the game closed to the home screen or to a frontend.
        boolean other = otherAppInFront();
        stop(!other && closeEmulator);
        Playtime.endSession(app); // this one is done: the emulator being opened again later is not this game
        if (!other) {
            ScreenSwap.toMenuLayout(app);
            TopPanel.bringArtFront();
        } else {
            ScreenSwap.forget();
        }
    }

    /** True when the app that came to the front after the game is an ordinary app, not home, a frontend or us. */
    private static boolean otherAppInFront() {
        String f = lastForegroundPkg;
        if (f == null || f.isEmpty() || app == null) return false;
        if (f.equals(pkg) || f.equals(app.getPackageName())) return false;
        String l = f.toLowerCase();
        if (l.equals("android") || l.startsWith("com.android.systemui")) return false;
        return !isHomeScreen(f);
    }

    private static String homeApp = ""; // the device's home app, looked up when a game starts

    /** A home app or a frontend other than this app: what comes up when you press Home. */
    private static boolean isHomeScreen(String f) {
        if (f == null || f.isEmpty() || f.equals(pkg) || f.equals(app.getPackageName())) return false;
        if (f.equals(homeApp)) return true;
        String l = f.toLowerCase();
        return l.contains("launcher") || l.contains("home")
                || l.contains("es_de") || l.contains("esde") || l.contains("emulationstation") || l.contains("daijisho")
                || l.contains("beacon") || l.contains("frontend");
    }

    private static String findHomeApp(Context c) {
        try {
            android.content.Intent h = new android.content.Intent(android.content.Intent.ACTION_MAIN)
                    .addCategory(android.content.Intent.CATEGORY_HOME);
            android.content.pm.ResolveInfo r = c.getPackageManager().resolveActivity(h, 0);
            if (r != null && r.activityInfo != null && r.activityInfo.packageName != null) return r.activityInfo.packageName;
        } catch (Exception ignored) {
        }
        return "";
    }

    private static boolean screenOn() {
        try {
            android.os.PowerManager pm = (android.os.PowerManager) app.getSystemService(Context.POWER_SERVICE);
            return pm == null || pm.isInteractive();
        } catch (Exception e) {
            return true;
        }
    }

    /** Seconds the game started from here has been on screen this session, while it runs; 0 otherwise. */
    static synchronized long sessionSeconds() {
        return active && game ? sessionMs / 1000 : 0;
    }

    private static void addPlay(long ms) {
        if (ms > 0) sessionMs += ms;
        if (playKey != null && app != null) Playtime.add(app, playKey, ms);
    }

    /**
     * Once after the update that brought the above: time in ports played over the last days that was never counted.
     * The page knows when each port was started: [{i: port id, n: name, p: package, s: start ms}]. A port's time is only
     * ever raised, to what Android's record says it was at least. Returns false when it has to be asked again later.
     */
    static boolean fillPorts(final Context context, String json) {
        final Context c = context.getApplicationContext();
        if (Prefs.getInt(c, "portTimeFilledV1", 0) == 1) return true;
        if (!hasUsageAccess(c)) return false;
        synchronized (ArtWatch.class) {
            if (active || Playtime.session(c) != null) return false;
        }
        boolean any = false;
        try {
            org.json.JSONArray list = new org.json.JSONArray(json);
            long now = System.currentTimeMillis();
            // per app: when it was started, and as which port
            Map<String, java.util.TreeMap<Long, String>> ports = new HashMap<String, java.util.TreeMap<Long, String>>();
            for (int i = 0; i < list.length(); i++) {
                org.json.JSONObject o = list.getJSONObject(i);
                long s = o.optLong("s", 0);
                String id = o.optString("i", "");
                if (id.isEmpty() || s > now || now - s > 10L * 24 * 60 * 60 * 1000) continue;
                String pk = Ports.installedPackage(c, id, o.optString("n", ""), o.optString("p", ""));
                if (pk.isEmpty()) continue;
                if (!ports.containsKey(pk)) ports.put(pk, new java.util.TreeMap<Long, String>());
                ports.get(pk).put(s, id);
            }
            Map<String, Long> total = new HashMap<String, Long>();
            for (Map.Entry<String, java.util.TreeMap<Long, String>> e : ports.entrySet()) {
                for (Map.Entry<Long, String> one : e.getValue().entrySet()) {
                    long s = one.getKey();
                    Long next = e.getValue().higherKey(s); // started again: from there on it is that session's time
                    long to = Math.min(next == null ? now : next, s + MAX_WATCH_MS);
                    ScreenTime.Result r = ScreenTime.read(c, e.getKey(), s, to, true);
                    if (r == null) return false;
                    Long before = total.get(one.getValue());
                    total.put(one.getValue(), (before == null ? 0 : before) + r.ms);
                }
            }
            for (Map.Entry<String, Long> e : total.entrySet()) {
                if (Playtime.atLeast(c, Ports.timeKey(e.getKey()), e.getValue())) any = true;
            }
        } catch (Exception e) {
            return false;
        }
        Prefs.putInt(c, "portTimeFilledV1", 1);
        if (any) {
            Prefs.touched();
            MainActivity.timeAdded();
        }
        return true;
    }

    /** True if the emulator has an activity on screen, or if that can't be told (never guess it closed). */
    private static boolean gameOnScreen() {
        try {
            UsageStatsManager usm = (UsageStatsManager) app.getSystemService(Context.USAGE_STATS_SERVICE);
            if (usm == null) return true;
            long now = System.currentTimeMillis();
            // Events from the last ten minutes are read again each time and laid over what is already known. Reading
            // everything since the game started got slower the longer you played.
            UsageEvents events = usm.queryEvents(Math.max(startedAtWall - 2000, now - LOOK_BACK_MS), now + 2000);
            if (events == null) return true;
            UsageEvents.Event e = new UsageEvents.Event();
            boolean any = sawEmulator;
            String lastForeground = lastForegroundPkg == null ? "" : lastForegroundPkg;
            while (events.hasNextEvent()) {
                events.getNextEvent(e);
                if (e.getEventType() == 1 && e.getPackageName() != null) {
                    lastForeground = e.getPackageName();
                    if (pkg.equals(lastForeground)) emulatorAt = Math.max(emulatorAt, e.getTimeStamp());
                    else if (isHomeScreen(lastForeground)) homeAt = Math.max(homeAt, e.getTimeStamp());
                }
                if (!pkg.equals(e.getPackageName())) continue;
                int t = e.getEventType();
                String cls = String.valueOf(e.getClassName());
                if (t == 1) {                         // activity resumed (moved to foreground)
                    shown.put(cls, Boolean.TRUE);
                    any = true;
                } else if (t == 23 || t == 24 || (t == 2 && !HAS_STOP_EVENTS)) { // stopped, destroyed
                    // Paused alone doesn't mean gone: a paused game is still on the screen. Some emulators (ARMSX2 a lot)
                    // get paused when you use the tracker by touch, and counting that as closed let the controller go
                    // to the bottom screen a few seconds later. A game that really closes is always stopped too.
                    shown.put(cls, Boolean.FALSE);
                }
            }
            lastForegroundPkg = lastForeground;
            sawEmulator = any;
            if (!any) return true; // no sign of the emulator yet; keep waiting
            if (shown.containsValue(Boolean.TRUE)) return true;
            // The game is only covered, not closed, while Android's file picker (choosing a ROM inside a port) or a
            // permission prompt is on top of it.
            return lastForeground.contains("documentsui") || lastForeground.contains("permissioncontroller")
                    || lastForeground.equals("com.android.externalstorage");
        } catch (Exception ex) {
            return true;
        }
    }
}
