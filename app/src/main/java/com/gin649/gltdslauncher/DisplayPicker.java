package com.gin649.gltdslauncher;

import android.app.Activity;
import android.content.Context;
import android.content.SharedPreferences;
import android.graphics.Point;
import android.hardware.display.DisplayManager;
import android.view.Display;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

/** Works out which display is the top screen and which is the bottom one, so they never end up swapped. */
final class DisplayPicker {

    private DisplayPicker() {}

    static SharedPreferences prefs(Context c) {
        return c.getSharedPreferences("gltthor", Context.MODE_PRIVATE);
    }

    static void save(Context c, int id) {
        if (id < 0) {
            prefs(c).edit().remove("topDisplay").apply();
        } else {
            prefs(c).edit().putInt("topDisplay", id).apply();
        }
        Prefs.changed("topDisplay");
    }

    /** The display an activity is on. */
    @SuppressWarnings("deprecation")
    static int displayOf(Activity a) {
        try {
            Display d = a.getDisplay(); // follows the activity when it is moved to the other screen
            if (d != null) return d.getDisplayId();
        } catch (Exception ignored) {
        }
        return a.getWindowManager().getDefaultDisplay().getDisplayId();
    }

    /**
     * The two screens as {top, bottom}, or null when there is only one. The saved "Top screen" choice
     * wins; otherwise the larger screen is the top one. HDMI, cast and overlay displays don't count.
     */
    @SuppressWarnings("deprecation")
    private static int[] pair(Context a) {
        List<Display> real = builtIn(a);
        if (real == null || real.size() < 2) return null;

        int saved = prefs(a).getInt("topDisplay", -1);
        if (saved >= 0) {
            for (Display top : real) {
                if (top.getDisplayId() != saved) continue;
                for (Display other : real) {
                    if (other.getDisplayId() != saved) return new int[]{saved, other.getDisplayId()};
                }
            }
        }

        Display first = real.get(0), second = real.get(1);
        Point p = new Point();
        first.getRealSize(p);
        long firstArea = (long) p.x * p.y;
        second.getRealSize(p);
        long secondArea = (long) p.x * p.y;
        if (secondArea > firstArea) return new int[]{second.getDisplayId(), first.getDisplayId()};
        return new int[]{first.getDisplayId(), second.getDisplayId()};
    }

    /** Another of the device's own screens than this one, or null with one screen. */
    static Display otherBuiltIn(Context c, int mine) {
        List<Display> real = builtIn(c);
        if (real == null) return null;
        for (Display d : real) {
            if (d.getDisplayId() != mine) return d;
        }
        return null;
    }

    /** The two screens as they are built, {top, bottom} with the larger one on top, whatever was chosen. Null with one screen. */
    @SuppressWarnings("deprecation")
    static int[] physicalPair(Context c) {
        List<Display> real = builtIn(c);
        if (real == null || real.size() < 2) return null;
        Display first = real.get(0), second = real.get(1);
        Point p = new Point();
        first.getRealSize(p);
        long a = (long) p.x * p.y;
        second.getRealSize(p);
        long b = (long) p.x * p.y;
        return b > a ? new int[]{second.getDisplayId(), first.getDisplayId()} : new int[]{first.getDisplayId(), second.getDisplayId()};
    }

    /** The device's own screens: HDMI, cast and overlay displays are left out. Null when the displays can't be asked for. */
    private static List<Display> builtIn(Context c) {
        DisplayManager dm = (DisplayManager) c.getSystemService(Context.DISPLAY_SERVICE);
        if (dm == null) return null;
        List<Display> real = new ArrayList<Display>();
        for (Display d : dm.getDisplays()) {
            if ((d.getFlags() & Display.FLAG_PRIVATE) != 0) continue;
            String name = d.getName() == null ? "" : d.getName().toLowerCase(Locale.ROOT);
            if (name.contains("hdmi") || name.contains("overlay") || name.contains("virtual")
                    || name.contains("wifi") || name.contains("cast")) continue;
            real.add(d);
        }
        return real;
    }

    /** The two screens as {top, bottom}, or null with one screen or when "use one screen only" is on. */
    private static int[] screens(Context a) {
        return singleScreen(a) ? null : pair(a);
    }

    /** True when the person turned on "use one screen only" in setup. */
    static boolean singleScreen(Context c) {
        return prefs(c).getBoolean("singleScreen", false);
    }

    /** "top" or "bottom": which screen of a two-screen device the app uses when it runs on one. */
    static String singleWhich(Context c) {
        return prefs(c).getString("singleWhich", "bottom");
    }

    static void saveSingle(Context c, boolean on, String which) {
        prefs(c).edit().putBoolean("singleScreen", on).putString("singleWhich", which).apply();
        Prefs.changed("singleScreen");
    }

    /** False on a single-screen device or when the app is set to one screen: there is no top screen to show fan art on. */
    static boolean topScreenInUse(Context c) {
        if (singleScreen(c)) return false;
        List<Display> real = builtIn(c); // a TV or a cast is not a top screen
        return real == null || real.size() >= 2;
    }

    /** True when this device has two screens, whatever the single-screen setting says. */
    static boolean hasTwoScreens(Context a) {
        return pair(a) != null;
    }

    /** The screen the app lives on when it runs on one screen of a two-screen device, else -1. */
    static int singleDisplayId(Context a) {
        if (!singleScreen(a)) return -1;
        int[] p = pair(a);
        if (p == null) return -1;
        return "top".equals(singleWhich(a)) ? p[0] : p[1];
    }

    /**
     * Where a game or app should open. Normally the top screen (or the bottom one for a handheld emulator that draws
     * both). With "use one screen only", the app's own screen is taken, so games go to the other screen
     * (or stay on this one for an emulator that draws both).
     */
    static int gameDisplayId(Context a, boolean bothScreens) {
        if (singleScreen(a)) {
            int[] p = pair(a);
            if (p == null) return -1;
            int mine = singleDisplayId(a);
            return bothScreens ? mine : (mine == p[0] ? p[1] : p[0]);
        }
        return bothScreens ? bottomDisplayId(a) : topDisplayId(a);
    }

    /** The physical top (wantTop) or bottom screen for an app, even when the app itself runs on one screen. */
    static int appDisplayId(Context a, boolean wantTop) {
        if (singleScreen(a)) {
            int[] p = pair(a);
            return p == null ? -1 : (wantTop ? p[0] : p[1]);
        }
        return wantTop ? topDisplayId(a) : bottomDisplayId(a);
    }

    /**
     * Where the tracker should open: the bottom screen, or the screen chosen for single-screen use. With "Tracker on top
     * screen" on it is the top screen, except while a game is starting or running.
     */
    static int trackerDisplayId(Context a) {
        if (ScreenSwap.swapped(a)) return topDisplayId(a);
        int bottom = bottomDisplayId(a);
        return bottom >= 0 ? bottom : singleDisplayId(a);
    }

    /** Where the art screen goes right now: the top screen, or the bottom one while "Tracker on top screen" has them swapped. */
    static int artDisplayId(Context a) {
        return ScreenSwap.swapped(a) ? bottomDisplayId(a) : topDisplayId(a);
    }

    /** The physical top screen: games, and the art and header when the screens aren't swapped. -1 with one screen. */
    static int topDisplayId(Context a) {
        int[] s = screens(a);
        return s == null ? -1 : s[0];
    }

    /** The physical bottom screen, where the tracker normally lives. -1 with one screen. */
    static int bottomDisplayId(Context a) {
        int[] s = screens(a);
        return s == null ? -1 : s[1];
    }
}
