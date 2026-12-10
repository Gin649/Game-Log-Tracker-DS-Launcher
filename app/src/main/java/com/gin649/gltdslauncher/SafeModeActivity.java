package com.gin649.gltdslauncher;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.View;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;

import java.io.File;
import java.io.FileOutputStream;
import java.nio.charset.StandardCharsets;

/**
 * Safe mode: a plain screen that needs nothing else from the app (no web page, no art, no library), in its own
 * process, for getting out of trouble when the launcher is the home app and keeps having problems.
 *
 * It opens when Start and Select are held together for three seconds, from Launcher settings, or by itself when the
 * app has closed unexpectedly three times in a row without staying up in between.
 */
public class SafeModeActivity extends Activity {

    private static final int BG = Color.parseColor("#12141a");
    private static final int PANEL = Color.parseColor("#1d2029");
    private static final int TEXT = Color.parseColor("#eceff4");
    private static final int MUTED = Color.parseColor("#9aa1ae");
    private static final int GOLD = Color.parseColor("#e8b93c");

    private static final int CRASHES_FOR_SAFE_MODE = 3;
    private static final long STAYED_UP_MS = 30000;   // up this long and the count of crashes starts over
    private static final long HOLD_MS = 3000;

    private static final Handler MAIN = new Handler(Looper.getMainLooper());

    // ----------------------------------------------------------------------------------------------------------------
    // Opening it

    static void open(Context c) {
        Intent i = new Intent(c, SafeModeActivity.class);
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        try {
            c.startActivity(i);
        } catch (Exception ignored) {
        }
    }

    private static boolean startHeld, selectHeld;
    private static Context holdCtx;
    private static final Runnable HELD = new Runnable() {
        @Override
        public void run() {
            if (startHeld && selectHeld && holdCtx != null) open(holdCtx);
            startHeld = selectHeld = false;
        }
    };

    /** Watches for Start and Select held together. Never takes the key: they still do their usual jobs. */
    static void track(Context c, KeyEvent e) {
        int code = e.getKeyCode();
        if (code != KeyEvent.KEYCODE_BUTTON_START && code != KeyEvent.KEYCODE_BUTTON_SELECT) return;
        boolean down = e.getAction() == KeyEvent.ACTION_DOWN;
        if (e.getAction() != KeyEvent.ACTION_DOWN && e.getAction() != KeyEvent.ACTION_UP) return;
        if (down && e.getRepeatCount() > 0) return;
        boolean both = startHeld && selectHeld;
        if (code == KeyEvent.KEYCODE_BUTTON_START) startHeld = down;
        else selectHeld = down;
        if (startHeld && selectHeld && !both) {
            holdCtx = c.getApplicationContext();
            MAIN.removeCallbacks(HELD);
            MAIN.postDelayed(HELD, HOLD_MS);
        } else if (!(startHeld && selectHeld)) {
            MAIN.removeCallbacks(HELD);
        }
    }

    // ----------------------------------------------------------------------------------------------------------------
    // Counting crashes. Kept in a small file rather than settings, so safe mode (its own process) sees the same count.

    private static File countFile(Context c) {
        return new File(c.getApplicationContext().getNoBackupFilesDir(), "crash-count");
    }

    static int crashes(Context c) {
        try {
            byte[] b = java.nio.file.Files.readAllBytes(countFile(c).toPath());
            return Integer.parseInt(new String(b, StandardCharsets.UTF_8).trim());
        } catch (Exception e) {
            return 0;
        }
    }

    private static void setCrashes(Context c, int n) {
        try {
            File f = countFile(c);
            if (n <= 0) {
                f.delete();
                return;
            }
            FileOutputStream out = new FileOutputStream(f);
            try {
                out.write(String.valueOf(n).getBytes(StandardCharsets.UTF_8));
                out.getFD().sync();
            } finally {
                out.close();
            }
        } catch (Exception ignored) {
        }
    }

    /** One more unexpected close. */
    static void noteCrash(Context c) {
        setCrashes(c, crashes(c) + 1);
    }

    private static boolean installed;

    /**
     * Called as the tracker starts. Counts any crash from here on, and returns true when the app has closed
     * unexpectedly too often: safe mode has then been opened, and the caller should finish.
     */
    static boolean onAppStart(final Activity a) {
        final Context c = a.getApplicationContext();
        if (!installed) {
            installed = true;
            final Thread.UncaughtExceptionHandler before = Thread.getDefaultUncaughtExceptionHandler();
            Thread.setDefaultUncaughtExceptionHandler(new Thread.UncaughtExceptionHandler() {
                @Override
                public void uncaughtException(Thread t, Throwable e) {
                    CrashReports.saveCrash(c, t, e); // kept on the device until the user sends it (or always sends)
                    noteCrash(c);
                    if (before != null) before.uncaughtException(t, e);
                }
            });
        }
        if (crashes(c) >= CRASHES_FOR_SAFE_MODE) {
            open(a);
            return true;
        }
        MAIN.removeCallbacks(STAYED_UP);
        stayedUpCtx = c;
        MAIN.postDelayed(STAYED_UP, STAYED_UP_MS);
        return false;
    }

    private static Context stayedUpCtx;
    private static final Runnable STAYED_UP = new Runnable() {
        @Override
        public void run() {
            if (stayedUpCtx != null) setCrashes(stayedUpCtx, 0);
        }
    };

    // ----------------------------------------------------------------------------------------------------------------
    // The screen

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        boolean fromCrashes = crashes(this) >= CRASHES_FOR_SAFE_MODE;

        ScrollView scroll = new ScrollView(this);
        scroll.setBackgroundColor(BG);
        scroll.setFillViewport(true);
        LinearLayout col = new LinearLayout(this);
        col.setOrientation(LinearLayout.VERTICAL);
        int pad = dp(24);
        col.setPadding(pad, pad, pad, pad);
        col.setGravity(Gravity.CENTER_HORIZONTAL);
        scroll.addView(col);

        TextView title = text(col, "Safe mode", 24, GOLD);
        title.setTypeface(Typeface.DEFAULT_BOLD);
        text(col, fromCrashes
                ? "Game Log Tracker closed unexpectedly a few times in a row, so it opened this screen instead. Nothing has been changed or deleted."
                : "A plain screen for getting out of trouble. Nothing has been changed or deleted.", 14, MUTED);

        View first = button(col, "Start Game Log Tracker again", "Opens the launcher as normal.", new Runnable() {
            @Override
            public void run() {
                setCrashes(SafeModeActivity.this, 0);
                Intent i = new Intent(SafeModeActivity.this, LaunchActivity.class);
                i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                startActivity(i);
                finish();
            }
        });
        button(col, "Change the home app", "Pick another home app (the device's own launcher, say) in Android's settings. "
                + "You can choose Game Log Tracker again there later.", new Runnable() {
            @Override
            public void run() {
                setCrashes(SafeModeActivity.this, 0);
                HomeApp.openHomeSettings(SafeModeActivity.this);
            }
        });
        button(col, "Launcher settings", "Folders, emulators, accounts and access, without the tracker's screen.", new Runnable() {
            @Override
            public void run() {
                Intent i = new Intent(SafeModeActivity.this, SetupActivity.class);
                i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                startActivity(i);
            }
        });
        button(col, "App info", "Android's page for this app, to force stop it or clear its cache.", new Runnable() {
            @Override
            public void run() {
                try {
                    startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                            Uri.parse("package:" + getPackageName())).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
                } catch (Exception ignored) {
                }
            }
        });
        if (!CrashReports.pending(this).isEmpty()) {
            button(col, "Send crash report", "Sends what went wrong (the error, app version and device model, never your "
                    + "username, keys or game files) so it can be fixed.", new Runnable() {
                @Override
                public void run() {
                    Toast.makeText(SafeModeActivity.this, "Sending…", Toast.LENGTH_SHORT).show();
                    new Thread(new Runnable() {
                        @Override
                        public void run() {
                            final boolean ok = CrashReports.send(getApplicationContext());
                            MAIN.post(new Runnable() {
                                @Override
                                public void run() {
                                    Toast.makeText(SafeModeActivity.this, ok ? "Report sent. Thank you!"
                                            : "Couldn't send it. Check the connection and try again.", Toast.LENGTH_LONG).show();
                                }
                            });
                        }
                    }, "crash-report").start();
                }
            });
        }
        button(col, "Get help on Discord", "Tell us what happened, and we'll help.", new Runnable() {
            @Override
            public void run() {
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse("https://discord.gg/Ebe4EVKQFR"))
                            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
                } catch (Exception ignored) {
                }
            }
        });
        text(col, "Hold Start and Select for three seconds to open this screen any time.", 12, MUTED);

        setContentView(scroll);
        first.requestFocus();
    }

    // The Thor's bottom button is A on some devices and B on others: either one presses here, as nothing on this
    // screen can do harm. Back leaves.
    @Override
    public boolean dispatchKeyEvent(KeyEvent e) {
        int code = e.getKeyCode();
        if (code == KeyEvent.KEYCODE_BUTTON_A || code == KeyEvent.KEYCODE_BUTTON_B) {
            if (e.getAction() == KeyEvent.ACTION_UP) {
                View f = getCurrentFocus();
                if (f != null) f.performClick();
            }
            return true;
        }
        return super.dispatchKeyEvent(e);
    }

    private TextView text(LinearLayout col, String s, int sp, int color) {
        TextView t = new TextView(this);
        t.setText(s);
        t.setTextColor(color);
        t.setTextSize(TypedValue.COMPLEX_UNIT_SP, sp);
        t.setGravity(Gravity.CENTER_HORIZONTAL);
        t.setLineSpacing(0, 1.2f);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT);
        lp.topMargin = dp(10);
        col.addView(t, lp);
        return t;
    }

    private View button(LinearLayout col, String label, String hint, final Runnable action) {
        Button b = new Button(this);
        b.setAllCaps(false);
        b.setText(label);
        b.setTextColor(TEXT);
        b.setTextSize(TypedValue.COMPLEX_UNIT_SP, 16);
        b.setFocusable(true);
        GradientDrawable normal = new GradientDrawable();
        normal.setColor(PANEL);
        normal.setCornerRadius(dp(10));
        GradientDrawable focused = new GradientDrawable();
        focused.setColor(PANEL);
        focused.setCornerRadius(dp(10));
        focused.setStroke(dp(3), GOLD);
        android.graphics.drawable.StateListDrawable bg = new android.graphics.drawable.StateListDrawable();
        bg.addState(new int[] {android.R.attr.state_focused}, focused);
        bg.addState(new int[] {android.R.attr.state_pressed}, focused);
        bg.addState(new int[] {}, normal);
        b.setBackground(bg);
        b.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                action.run();
            }
        });
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        lp.topMargin = dp(18);
        lp.gravity = Gravity.CENTER_HORIZONTAL;
        col.addView(b, lp);
        TextView h = text(col, hint, 12, MUTED);
        ((LinearLayout.LayoutParams) h.getLayoutParams()).topMargin = dp(4);
        return b;
    }

    private int dp(int v) {
        return Math.round(v * getResources().getDisplayMetrics().density);
    }
}
