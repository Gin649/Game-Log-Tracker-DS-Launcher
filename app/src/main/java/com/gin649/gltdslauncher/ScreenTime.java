package com.gin649.gltdslauncher;

import java.util.HashSet;
import java.util.List;
import java.util.Set;

/**
 * How long a game was really on screen, worked out from Android's own record of which app was showing (Usage access).
 *
 * ArtWatch counts the time itself while the tracker runs. But a game that covers both screens (Alpine puts a companion
 * on the bottom one), or a game on a single-screen device, leaves the tracker nowhere on screen. Android then pauses it
 * or closes it to free memory, and nothing is counted until you come back. This fills in what was missed.
 *
 * The counting itself has no Android classes in it, so it can be tried out on a computer.
 */
final class ScreenTime {

    // The event types of UsageEvents.Event used here
    static final int RESUMED = 1, SCREEN_ON = 15, SCREEN_OFF = 16, STOPPED = 23, DESTROYED = 24, SHUTDOWN = 26, STARTUP = 27;

    /** One line of Android's record. */
    static final class Ev {
        final long at;
        final int type;
        final String pkg, cls;

        Ev(long at, int type, String pkg, String cls) {
            this.at = at;
            this.type = type;
            this.pkg = pkg == null ? "" : pkg;
            this.cls = cls == null ? "" : cls;
        }
    }

    static final class Result {
        long ms;                                         // time on screen in the span asked for
        final Set<String> showing = new HashSet<String>(); // the game's screens still showing at the end of it
        boolean ended;                                   // the tracker's art came back over the game's screen
        long endedAt;                                    // when it did
    }

    // The art can show for a moment between two screens of the same game (its own menu, then the game). That isn't the
    // end of it: only when the game stays away this long is anything after it another session.
    static final long AGAIN_MS = 30000;

    private ScreenTime() {}

    /**
     * The time pkg was on screen between from and to. The events are in order of time and start some way before from, so
     * it is known what was showing at that moment (Play pressed again on a game that is still open gives no new event).
     * artClass: the tracker's screen that lies under the game. When it shows again, the game isn't there any more.
     * once: this session only. Stop when the game comes back after being gone for more than AGAIN_MS.
     */
    static Result count(List<Ev> events, String pkg, String self, String artClass, long from, long to, boolean once) {
        Result r = new Result();
        boolean screenOn = true, seen = false; // seen: the game was on screen at some point since from
        long prev = Long.MIN_VALUE;
        for (Ev e : events) {
            if (e.at > to) break;
            if (screenOn && !r.showing.isEmpty()) r.ms += overlap(prev, e.at, from, to);
            prev = e.at;
            if (!r.showing.isEmpty() && e.at >= from) seen = true;
            if (e.type == SCREEN_OFF) screenOn = false;
            else if (e.type == SCREEN_ON) screenOn = true;
            else if (e.type == SHUTDOWN || e.type == STARTUP) r.showing.clear();
            else if (e.pkg.equals(pkg)) {
                if (e.type == RESUMED) {
                    if (once && r.ended && e.at - r.endedAt > AGAIN_MS) return r;
                    r.ended = false;
                    r.showing.add(e.cls);
                } else if (e.type == STOPPED || e.type == DESTROYED) {
                    r.showing.remove(e.cls);
                }
            } else if (e.type == RESUMED && e.pkg.equals(self) && e.cls.endsWith(artClass)) {
                r.showing.clear();
                if (seen && !r.ended) {
                    r.ended = true;
                    r.endedAt = e.at;
                }
            }
        }
        if (screenOn && !r.showing.isEmpty()) r.ms += overlap(prev, to, from, to);
        return r;
    }

    private static long overlap(long a, long b, long from, long to) {
        return Math.max(0, Math.min(b, to) - Math.max(a, from));
    }

    // How far before the start of a session the record is read
    private static final long BEFORE_MS = 6L * 60 * 60 * 1000;

    /** As count, from the device's record. null when the record can't be read. */
    static Result read(android.content.Context c, String pkg, long from, long to, boolean once) {
        try {
            android.app.usage.UsageStatsManager usm = (android.app.usage.UsageStatsManager)
                    c.getSystemService(android.content.Context.USAGE_STATS_SERVICE);
            if (usm == null || !ArtWatch.hasUsageAccess(c)) return null;
            android.app.usage.UsageEvents events = usm.queryEvents(from - BEFORE_MS, to + 1000);
            if (events == null) return null;
            // The test version of this app is an app of its own, but its games are in the same list of sessions
            String self = plain(c.getPackageName());
            // On one screen the tracker itself lies under the game
            String under = DisplayPicker.artDisplayId(c) >= 0 ? ".ArtActivity" : ".MainActivity";
            List<Ev> list = new java.util.ArrayList<Ev>();
            android.app.usage.UsageEvents.Event e = new android.app.usage.UsageEvents.Event();
            while (events.hasNextEvent()) {
                events.getNextEvent(e);
                String p = e.getPackageName();
                int t = e.getEventType();
                if (t == SCREEN_ON || t == SCREEN_OFF || t == SHUTDOWN || t == STARTUP || pkg.equals(p) || self.equals(plain(p))) {
                    list.add(new Ev(e.getTimeStamp(), t, plain(p), e.getClassName()));
                }
            }
            return count(list, plain(pkg), self, under, from, to, once);
        } catch (Exception ex) {
            return null;
        }
    }

    private static String plain(String p) {
        return p != null && p.startsWith("com.gin649.") && p.endsWith(".debug") ? p.substring(0, p.length() - 6) : p;
    }
}
