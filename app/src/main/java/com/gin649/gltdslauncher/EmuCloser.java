package com.gin649.gltdslauncher;

import android.content.Context;
import android.content.pm.ApplicationInfo;
import android.os.IBinder;
import android.os.Parcel;
import android.util.Log;

import java.io.File;
import java.io.FileOutputStream;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.regex.Pattern;

/**
 * Closes an emulator after its game ends, so it isn't left open and paused in the background (and its save file is
 * final before Save Manager backs it up). Android doesn't let one app close another, but AYN's consoles (Thor, Odin)
 * have a system service from AYN, PServerBinder, that runs a command for an app. Other launchers use it the same way.
 * On a console without it, or if a system update takes it away, nothing is closed and emulators stay paused as before.
 */
final class EmuCloser {

    private static final String TAG = "GLTClose";
    private static final String SERVICE = "PServerBinder";
    private static final String PREF = "emu.close";
    private static final Pattern PACKAGE = Pattern.compile("[A-Za-z][A-Za-z0-9_]*(\\.[A-Za-z][A-Za-z0-9_]*)+");

    /** Force-stops the app, removes its cards from Recents, then waits up to a second for it to be gone. */
    private static final String SCRIPT = "# Game Log Tracker: closes an emulator after its game ends. $1 is the app, $2 its user id.\n"
            + "PATH=/system/bin:/system/xbin:$PATH\n"
            + "p=\"$1\"\n"
            + "u=\"$2\"\n"
            + "case \"$p\" in ''|*[!A-Za-z0-9_.]*) echo bad; exit 1;; esac\n"
            + "case \"$u\" in ''|*[!0-9]*) echo bad; exit 1;; esac\n"
            + "old=\" $(pidof \"$p\") \"\n"
            + "am force-stop \"$p\" >/dev/null 2>&1 || { echo failed; exit 1; }\n"
            + "for t in $(dumpsys activity recents | grep -E \"^ *. Recent #[0-9]+: Task.[0-9a-f]+ #[0-9]+ type=[a-z_]+ (A=$u:|A=$p |a?I=$p/)\" | sed -E 's/^.* #([0-9]+) type=.*/\\1/'); do\n"
            + "  am stack remove \"$t\" >/dev/null 2>&1\n"
            + "done\n"
            + "n=0\n"
            + "while [ $n -lt 10 ]; do\n"
            + "  left=\n"
            + "  for i in $(pidof \"$p\"); do case \"$old\" in *\" $i \"*) left=1;; esac; done\n"
            + "  [ -z \"$left\" ] && { echo stopped; exit 0; }\n"
            + "  n=$((n + 1))\n"
            + "  sleep 0.1\n"
            + "done\n"
            + "echo alive\n";

    /**
     * Says whether an app still has a screen open, in front or behind another app. Android doesn't tell other apps this:
     * a game left with the Home button looks the same to them as one that was closed. $1 is the app; with $2 = front its
     * screen is also brought back to the front, just as it was. Prints open, front, none, or ? when it can't be told.
     */
    private static final String FIND_SCRIPT = "# Game Log Tracker: looks whether an emulator is still open. $1 is the app, $2 = front brings it back.\n"
            + "PATH=/system/bin:/system/xbin:$PATH\n"
            + "p=\"$1\"\n"
            + "case \"$p\" in ''|*[!A-Za-z0-9_.]*) echo '?'; exit 1;; esac\n"
            + "all=\"$(dumpsys activity activities 2>/dev/null | grep 'Hist ')\"\n"
            + "[ -z \"$all\" ] && { echo '?'; exit 1; }\n"
            + "mine=\"$(printf '%s\\n' \"$all\" | grep -F \" $p/\" | grep -v ' f}' | head -n 1)\"\n"
            + "[ -z \"$mine\" ] && { echo none; exit 0; }\n"
            + "if [ \"$2\" = front ]; then\n"
            + "  t=\"$(printf '%s\\n' \"$mine\" | sed -E 's/^.* t([0-9]+)[ }].*$/\\1/')\"\n"
            + "  case \"$t\" in ''|*[!0-9]*) ;; *) am task focus \"$t\" >/dev/null 2>&1 && { echo front; exit 0; };; esac\n"
            + "fi\n"
            + "echo open\n";

    static final int UNKNOWN = 0, READY = 1, MISSING = 2;
    private static volatile int state = UNKNOWN;
    private static final ExecutorService IO = Executors.newSingleThreadExecutor();

    private EmuCloser() {}

    /** READY when this console can close emulators, MISSING when it can't, UNKNOWN until check() has run. */
    static int state() {
        return state;
    }

    /** Looks for the service once, off the main thread; then runs done (on that thread) if given. */
    static void check(final Runnable done) {
        IO.execute(new Runnable() {
            @Override
            public void run() {
                if (state == UNKNOWN) {
                    String id = shell("id -u");
                    state = "0".equals(id) ? READY : MISSING;
                    Log.i(TAG, state == READY ? "Emulators can be closed through " + SERVICE : "No " + SERVICE + " on this console");
                }
                if (done != null) done.run();
            }
        });
    }

    /** Whether to close the emulator when its game ends: always, now that it is automatic. */
    static boolean on(Context c) {
        // always on now: closing the emulator after a game is automatic wherever the console allows it
        return true;
    }

    static void setOn(Context c, boolean v) {
        Prefs.put(c, PREF, v ? "1" : "0");
    }

    /** True when the setting is on and the console can do it (checked first if it wasn't yet). Blocks: not on the main thread. */
    static boolean wanted(Context c) {
        if (!on(c)) return false;
        if (state == UNKNOWN) state = "0".equals(shell("id -u")) ? READY : MISSING;
        return state == READY;
    }

    /**
     * Closes this app now and waits until it's gone (about a second at most). Blocks: call it off the main thread.
     * Returns true when it closed. Never closes this app, a system app or anything that isn't a plain package name.
     */
    static boolean closeNow(Context ctx, String pkg) {
        if (pkg == null || !PACKAGE.matcher(pkg).matches()) return false;
        Context c = ctx.getApplicationContext();
        if (pkg.equals(c.getPackageName())) return false;
        int uid;
        try {
            ApplicationInfo ai = c.getPackageManager().getApplicationInfo(pkg, 0);
            if ((ai.flags & (ApplicationInfo.FLAG_SYSTEM | ApplicationInfo.FLAG_UPDATED_SYSTEM_APP)) != 0) {
                Log.w(TAG, "Will not close system app " + pkg);
                return false;
            }
            uid = ai.uid;
        } catch (Exception e) {
            return false;
        }
        String answer = run(c, "close-app.sh", SCRIPT, pkg + " " + uid);
        Log.i(TAG, "Closing " + pkg + ": " + answer);
        if (answer == null) state = MISSING; // the service went away
        return "stopped".equals(answer);
    }

    interface Answer {
        /** open is null when it couldn't be told (a console without the service). Called off the main thread. */
        void got(Boolean open);
    }

    /** Looks whether this app still has a screen open, even behind another app. */
    static void stillOpen(Context ctx, final String pkg, final Answer done) {
        final Context c = ctx.getApplicationContext();
        IO.execute(new Runnable() {
            @Override
            public void run() {
                String a = find(c, pkg, false);
                done.got(a == null ? null : (Boolean) !"none".equals(a));
            }
        });
    }

    /** Brings this app's open screen back to the front as it was, then runs failed (off the main thread) if it couldn't. */
    static void bringToFront(Context ctx, final String pkg, final Runnable failed) {
        final Context c = ctx.getApplicationContext();
        IO.execute(new Runnable() {
            @Override
            public void run() {
                if (!"front".equals(find(c, pkg, true))) failed.run();
            }
        });
    }

    /** "open", "front", "none", or null when it can't be told. */
    private static String find(Context c, String pkg, boolean front) {
        if (pkg == null || !PACKAGE.matcher(pkg).matches() || !wanted(c)) return null;
        String a = run(c, "find-app.sh", FIND_SCRIPT, front ? pkg + " front" : pkg);
        Log.i(TAG, "Looking for " + pkg + ": " + a);
        return "open".equals(a) || "front".equals(a) || "none".equals(a) ? a : null;
    }

    /** Runs one of the scripts above. Returns what it printed, or null when the service isn't there. */
    private static String run(Context c, String name, String text, String args) {
        File script = new File(c.getNoBackupFilesDir(), name);
        try {
            // written fresh each time, so it's always exactly this script
            FileOutputStream out = new FileOutputStream(script);
            try {
                out.write(text.getBytes(StandardCharsets.UTF_8));
            } finally {
                out.close();
            }
        } catch (Exception e) {
            Log.w(TAG, "Could not write " + name, e);
            return "";
        }
        return shell("/system/bin/sh " + script.getAbsolutePath() + " " + args);
    }

    /** Runs a command through the service and returns what it printed, trimmed, or null when it couldn't. */
    private static String shell(String command) {
        IBinder b = service();
        if (b == null) return null;
        Parcel data = Parcel.obtain();
        Parcel reply = Parcel.obtain();
        try {
            data.writeStringArray(new String[] {command, "0"});
            if (!b.transact(0, data, reply, 0)) {
                Log.w(TAG, SERVICE + " refused the command");
                return null;
            }
            byte[] out = reply.createByteArray();
            return out == null ? "" : new String(out, StandardCharsets.UTF_8).trim();
        } catch (Throwable t) {
            Log.w(TAG, SERVICE + " failed", t);
            return null;
        } finally {
            data.recycle();
            reply.recycle();
        }
    }

    private static IBinder service() {
        try {
            Object o = Class.forName("android.os.ServiceManager").getMethod("checkService", String.class).invoke(null, SERVICE);
            IBinder b = (IBinder) o;
            return b != null && b.isBinderAlive() ? b : null;
        } catch (Throwable t) {
            return null;
        }
    }
}
