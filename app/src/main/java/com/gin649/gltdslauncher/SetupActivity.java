package com.gin649.gltdslauncher;

import android.app.Activity;
import android.app.ActivityOptions;
import android.content.Context;
import android.content.Intent;
import android.graphics.Color;
import android.hardware.display.DisplayManager;
import android.net.Uri;
import android.os.Bundle;
import android.os.Environment;
import android.provider.Settings;
import android.text.InputType;
import android.view.Display;
import android.view.KeyEvent;
import android.view.View;
import android.view.WindowManager;
import android.widget.ArrayAdapter;
import android.widget.Button;
import android.widget.CheckBox;
import android.widget.EditText;
import org.json.JSONObject;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.Spinner;
import android.widget.TextView;
import android.widget.Toast;

import java.io.File;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/** First-run setup wizard. Also reopened from the tracker's menu to change anything later. */
public class SetupActivity extends Activity {

    interface Listener {
        void onClosed(boolean completed);
    }

    static volatile boolean running;
    private static Listener listener;

    static void setListener(Listener l) {
        listener = l;
    }

    // How the wizard last closed, kept until the main screen picks it up: 0 nothing waiting, 1 left unfinished,
    // 2 finished. The main screen is told as the wizard closes and also looks here when it comes back to the front,
    // because Android can take a long time to destroy a closed screen, and on some devices that was the only moment
    // the main screen heard about it.
    private static int closedResult;
    private boolean toldClosed;

    /** True or false for a wizard that finished or was left, once. Null when there is nothing new to hear. */
    static synchronized Boolean takeClosed() {
        int r = closedResult;
        closedResult = 0;
        return r == 0 ? null : Boolean.valueOf(r == 2);
    }

    private void tellClosed() {
        synchronized (SetupActivity.class) {
            if (toldClosed) return;
            toldClosed = true;
            closedResult = finished ? 2 : 1;
        }
        if (listener != null) listener.onClosed(finished);
    }

    private static final int REQ_ROMS = 10;
    private static final int REQ_ES = 11;
    private static final int REQ_DATA = 13;
    private static final int REQ_HOME = 14;

    // The colours of the theme chosen in the menu (RETRO's until the theme is read in onCreate)
    private static int BG = Color.rgb(21, 18, 31);
    private static int GOLD = Color.rgb(228, 169, 63);
    private static int TEAL = Color.rgb(89, 201, 165);
    private static int TEXT = Color.rgb(236, 232, 247);
    private static int MUTED = Color.rgb(148, 141, 179);
    private static int PANEL = Color.rgb(37, 30, 58);

    /** Uses the same colours as the tracker's theme (style.css: --bg, --gold, --teal, --text, --muted, --panel-2). */
    private void readTheme() {
        String t = Prefs.get(this, "theme", "retro");
        String[] c;
        if ("nintendo".equals(t)) c = new String[]{"#0d0d0d", "#e60012", "#e8d0a0", "#f4f0e6", "#a8a095", "#333333"};
        else if ("playstation".equals(t)) c = new String[]{"#0a0e1f", "#4aa3ff", "#aebbd6", "#e8f0ff", "#8a9bc8", "#1a2650"};
        else if ("xbox".equals(t)) c = new String[]{"#000000", "#88c050", "#5fa83a", "#ecf3ec", "#8fa08f", "#131a13"};
        else c = new String[]{"#15121f", "#e4a93f", "#59c9a5", "#ece8f7", "#948db3", "#251e3a"};
        BG = Color.parseColor(c[0]);
        GOLD = Color.parseColor(c[1]);
        TEAL = Color.parseColor(c[2]);
        TEXT = Color.parseColor(c[3]);
        MUTED = Color.parseColor(c[4]);
        PANEL = Color.parseColor(c[5]);
        getWindow().setStatusBarColor(BG);
        getWindow().setNavigationBarColor(BG);
    }

    /** A button in the theme's colours instead of Android's own. */
    private Button paint(Button b) {
        b.setBackgroundTintList(android.content.res.ColorStateList.valueOf(PANEL));
        b.setTextColor(TEXT);
        return b;
    }

    private static final String[] ZOOM_LABELS = {"Compact (fits the most)", "Normal", "Large", "Extra large"};
    private static final int[] ZOOM_VALUES = {900, 720, 560, 440};
    private static final String[] RA_PACKAGES = {"com.retroarch.aarch64", "com.retroarch", "com.retroarch.ra32"};
    private static final String[] STEP_TITLES = {"Welcome", "Your Data", "Your Accounts", "Your Folders", "Your Emulators", "Your Screens", "Ready to Go"};
    private static final String[] STEP_NAMES = {"Welcome", "Data", "Accounts", "Folders", "Emulators", "Screens", "Finish"};
    private static final int LAST_STEP = 6;
    private static final long DRAFT_MAX_AGE_MS = 24L * 60 * 60 * 1000;

    /** Where the helpers below add their views: the page's list, or the body of the section being built. */
    private LinearLayout content;
    /** The page's list of sections. */
    private LinearLayout listRoot;
    private TextView titleView;
    private TextView stepCount;
    private LinearLayout progress;
    /** The steps down the side, on a device with one screen. */
    private LinearLayout rail;
    /** On a two-screen device: the explanations and the typing, on the other screen. */
    private SetupInfo info;
    /** The section the controller was last on, so it is still highlighted after the page is drawn again. */
    private String focusKey = "";
    private final java.util.Set<String> openKeys = new java.util.HashSet<String>();
    private final java.util.Set<String> closedKeys = new java.util.HashSet<String>();
    private final java.util.Set<String> helpOpen = new java.util.HashSet<String>();
    /** Tracker Screen: "auto", "top" or "bottom". Top is what Display Options called "Tracker on top screen". */
    private String trackerScreen = "auto";
    /** Set just before opening the wizard to have it start on one of its pages, this once. -1 for the usual start. */
    static volatile int openAtPage = -1;
    private static volatile boolean loginSaved;
    private Button backBtn;
    private Button nextBtn;
    private volatile int step; // read by the thread that waits for the ROM scan (stepEmulators)
    private boolean firstRun;
    private boolean finished;

    private String raUser, raKey, esRoot, raPackage, siteUrl;
    /** The ROM folders, the preferred one first. See Config.RomFolder. */
    private List<Config.RomFolder> romFolders = new ArrayList<Config.RomFolder>();
    /** The "what does this folder hold" spinner for each ROM folder on screen, and the system behind each item. */
    private final List<Spinner> folderSpinners = new ArrayList<Spinner>();
    private final List<List<String>> folderValues = new ArrayList<List<String>>();
    /** "esde" or "none" (any other frontend, or no frontend at all). */
    private String frontend;
    /** Folder chosen for the app's own files; empty means the default. */
    private String dataRoot = "";
    private boolean launchBoxArt;
    private String origUser, origKey;
    private String sgdbKey;
    private EditText etSgdb;
    private boolean useEsdeMedia;
    private int cssWidth;
    private int topDisplay;
    private final Map<String, String> emuChoice = new HashMap<String, String>();
    /** For each system folder on the emulator step: the saved value behind each spinner item. */
    private final Map<String, List<String>> emuValues = new HashMap<String, List<String>>();

    // views of the step on screen
    private EditText etUser, etKey;
    /** The RetroAchievements card while the accounts page is up, and the line in it that says how the login stands. */
    private Sec raSec;
    private TextView raNote;
    /** The login the last answer (raResult) is about, the one being asked about now, and one already refused once. */
    private String raCheckedFor = "", raChecking = "", raRefused = "";
    private RaLogin.Result raResult;
    /** Next was pressed and is waiting for the answer. */
    private boolean raNext;
    private Spinner spRa, spDisplay, spZoom, spSingle;
    private CheckBox cbSingle;
    private boolean singleScreen;
    private String singleWhich = "bottom";
    private final Map<String, Spinner> emuSpinners = new LinkedHashMap<String, Spinner>();
    /** The RetroArch packages behind the "RetroArch to use" list. */
    private List<String> raFound = new ArrayList<String>();
    private final List<Integer> displayIds = new ArrayList<Integer>();

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        running = true;
        readTheme();
        takeClosed(); // an earlier close nobody picked up says nothing about this visit
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        getWindow().setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE);

        firstRun = !Prefs.setupDone(this);
        raUser = get("raUser", "");
        raKey = get("raKey", "");
        origUser = raUser;
        origKey = raKey;
        romFolders = Config.parseRomFolders(get("romsFolders", ""), get("romsRoot", ""), get("romsTree", ""));
        esRoot = get("esRoot", "");
        dataRoot = get("dataRoot", "");
        frontend = get("frontend", "");
        if (!frontend.equals("esde") && !frontend.equals("none")) { // anything else is treated as none
            // first run, or an install from before this choice existed: ES-DE if it is there, otherwise none
            frontend = (!esRoot.isEmpty() || !guessEsRoot().isEmpty()) ? "esde" : "none";
        }
        // art is only for the top screen: on by default with two screens, off with one
        int artDefault = DisplayPicker.hasTwoScreens(this) ? 1 : 0;
        launchBoxArt = artDefault == 1;
        raPackage = get("raPackage", "");
        siteUrl = get("siteUrl", Config.DEFAULT_URL);
        if (siteUrl.startsWith("https://gin649.github.io/")) siteUrl = Config.DEFAULT_URL; // old default = built-in
        sgdbKey = get("sgdbKey", "");
        useEsdeMedia = artDefault == 1;
        cssWidth = Prefs.getInt(this, "cssWidth", 720);
        topDisplay = DisplayPicker.prefs(this).getInt("topDisplay", -1);
        singleScreen = DisplayPicker.singleScreen(this);
        singleWhich = DisplayPicker.singleWhich(this);
        restoreDraft();
        int at = openAtPage;
        openAtPage = -1;
        if (at >= 0 && at <= LAST_STEP && !firstRun) step = at;

        trackerScreen = get("trackerScreen", "1".equals(get("trackerOnTop", "0")) ? "top" : "bottom");
        if (!"top".equals(trackerScreen)) trackerScreen = "bottom"; // "auto" from the first test build meant the bottom screen
        restoreTrackerDraft();
        boolean twoScreens = DisplayPicker.hasTwoScreens(this);

        LinearLayout outer = new LinearLayout(this);
        outer.setOrientation(LinearLayout.HORIZONTAL);
        outer.setBackgroundColor(BG);
        if (!twoScreens) {
            // one screen: the steps go down the side
            rail = new LinearLayout(this);
            rail.setOrientation(LinearLayout.VERTICAL);
            rail.setPadding(dp(12), dp(16), dp(12), dp(16));
            rail.setBackgroundColor(PANEL);
            outer.addView(rail, new LinearLayout.LayoutParams(dp(160), LinearLayout.LayoutParams.MATCH_PARENT));
        }

        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        int pad = dp(14);
        root.setPadding(pad, dp(10), pad, dp(10));
        outer.addView(root, new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.MATCH_PARENT, 1f));

        LinearLayout head = new LinearLayout(this);
        head.setOrientation(LinearLayout.HORIZONTAL);
        head.setGravity(android.view.Gravity.CENTER_VERTICAL);
        titleView = new TextView(this);
        titleView.setTextColor(TEXT);
        titleView.setTextSize(20);
        titleView.setTypeface(titleView.getTypeface(), android.graphics.Typeface.BOLD);
        head.addView(titleView, new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f));
        progress = new LinearLayout(this);
        progress.setOrientation(LinearLayout.HORIZONTAL);
        head.addView(progress, new LinearLayout.LayoutParams(dp(130), dp(5)));
        stepCount = new TextView(this);
        stepCount.setTextColor(MUTED);
        stepCount.setTextSize(13);
        stepCount.setPadding(dp(10), 0, 0, 0);
        head.addView(stepCount);
        root.addView(head);

        ScrollView scroll = new ScrollView(this);
        scrollView = scroll;
        listRoot = new LinearLayout(this);
        listRoot.setOrientation(LinearLayout.VERTICAL);
        listRoot.setPadding(0, dp(8), 0, dp(8));
        scroll.addView(listRoot);
        content = listRoot;
        root.addView(scroll, new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, 0, 1f));

        LinearLayout footer = new LinearLayout(this);
        footer.setOrientation(LinearLayout.HORIZONTAL);
        backBtn = paint(new Button(this));
        backBtn.setAllCaps(false);
        nextBtn = new Button(this);
        nextBtn.setAllCaps(false);
        nextBtn.setBackgroundTintList(android.content.res.ColorStateList.valueOf(GOLD));
        nextBtn.setTextColor(BG);
        nextBtn.setTypeface(nextBtn.getTypeface(), android.graphics.Typeface.BOLD);
        footer.addView(backBtn, new LinearLayout.LayoutParams(LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT));
        footer.addView(new View(this), new LinearLayout.LayoutParams(0, 1, 1f));
        footer.addView(nextBtn, new LinearLayout.LayoutParams(LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT));
        root.addView(footer);

        backBtn.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                goBack();
            }
        });
        nextBtn.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                goNext();
            }
        });

        setContentView(outer);

        // the explanation follows the controller
        outer.getViewTreeObserver().addOnGlobalFocusChangeListener((oldFocus, newFocus) -> onFocusMoved(newFocus));

        if (twoScreens) {
            Display other = DisplayPicker.otherBuiltIn(this, DisplayPicker.displayOf(this));
            if (other != null) {
                try {
                    info = new SetupInfo(this, other, BG, GOLD, TEAL, TEXT, MUTED, PANEL);
                    info.show();
                } catch (Exception e) {
                    // the other screen couldn't be used: help opens in place, as on one screen
                    android.util.Log.w("GLT", "Setup info screen not shown on display " + other.getDisplayId(), e);
                    info = null;
                }
            }
        }

        if (frontend.equals("esde") && esRoot.isEmpty()) esRoot = guessEsRoot();
        render();
    }

    private boolean closing;

    /** What was typed or chosen so far, kept when the app is left (to look up a key, say) in case Android closes the wizard meanwhile. */
    private void saveDraft() {
        try {
            JSONObject d = new JSONObject();
            d.put("at", System.currentTimeMillis());
            d.put("step", step);
            d.put("raUser", raUser);
            d.put("raKey", raKey);
            d.put("sgdbKey", sgdbKey);
            d.put("romsFolders", Config.romFoldersJson(romFolders));
            d.put("esRoot", esRoot);
            d.put("dataRoot", dataRoot);
            d.put("frontend", frontend);
            d.put("raPackage", raPackage);
            d.put("siteUrl", siteUrl);
            d.put("launchBoxArt", launchBoxArt);
            d.put("useEsdeMedia", useEsdeMedia);
            d.put("cssWidth", cssWidth);
            d.put("topDisplay", topDisplay);
            d.put("singleScreen", singleScreen);
            d.put("singleWhich", singleWhich);
            d.put("trackerScreen", trackerScreen);
            JSONObject emu = new JSONObject();
            for (Map.Entry<String, String> e : emuChoice.entrySet()) emu.put(e.getKey(), e.getValue());
            d.put("emu", emu);
            put("wizardDraft", d.toString());
        } catch (Exception ignored) {
        }
    }

    private void restoreDraft() {
        String raw = get("wizardDraft", "");
        if (raw.isEmpty()) return;
        try {
            JSONObject d = new JSONObject(raw);
            // A draft is for coming straight back. An old one (the app was closed with the wizard still open) would put
            // back whatever was typed then, over anything changed since.
            if (System.currentTimeMillis() - d.optLong("at", 0) > DRAFT_MAX_AGE_MS) {
                put("wizardDraft", "");
                return;
            }
            step = Math.max(0, Math.min(LAST_STEP, d.optInt("step", 0)));
            raUser = d.optString("raUser", raUser);
            raKey = d.optString("raKey", raKey);
            sgdbKey = d.optString("sgdbKey", sgdbKey);
            if (d.has("romsFolders")) romFolders = Config.parseRomFolders(d.optString("romsFolders", ""), "", "");
            esRoot = d.optString("esRoot", esRoot);
            dataRoot = d.optString("dataRoot", dataRoot);
            frontend = d.optString("frontend", frontend);
            raPackage = d.optString("raPackage", raPackage);
            siteUrl = d.optString("siteUrl", siteUrl);
            launchBoxArt = d.optBoolean("launchBoxArt", launchBoxArt);
            useEsdeMedia = d.optBoolean("useEsdeMedia", useEsdeMedia);
            cssWidth = d.optInt("cssWidth", cssWidth);
            topDisplay = d.optInt("topDisplay", topDisplay);
            singleScreen = d.optBoolean("singleScreen", singleScreen);
            singleWhich = d.optString("singleWhich", singleWhich);
            JSONObject emu = d.optJSONObject("emu");
            if (emu != null) {
                java.util.Iterator<String> keys = emu.keys();
                while (keys.hasNext()) {
                    String k = keys.next();
                    emuChoice.put(k, emu.getString(k));
                }
            }
        } catch (Exception ignored) {
        }
    }

    private void restoreTrackerDraft() {
        try {
            String raw = get("wizardDraft", "");
            if (!raw.isEmpty()) trackerScreen = new JSONObject(raw).optString("trackerScreen", trackerScreen);
        } catch (Exception ignored) {
        }
    }

    @Override
    protected void onPause() {
        if (!closing) {
            collect();
            saveDraft();
        }
        super.onPause();
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (step == 1 || step == LAST_STEP) { // back from Android's settings (file or usage access): show it
            collect();
            render();
        }
    }

    @Override
    protected void onDestroy() {
        if (info != null) {
            try {
                info.dismiss();
            } catch (Exception ignored) {
            }
            info = null;
        }
        running = false;
        tellClosed();
        super.onDestroy();
    }

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        goBack();
    }

    // small helpers
    private String get(String key, String def) {
        return Prefs.get(this, key, def);
    }

    private void put(String key, String value) {
        Prefs.put(this, key, value);
    }

    private int dp(int v) {
        return Math.round(v * getResources().getDisplayMetrics().density);
    }

    private TextView text(String s, int sp, int color) {
        TextView t = new TextView(this);
        t.setText(s);
        t.setTextSize(sp);
        t.setTextColor(color);
        t.setPadding(0, dp(8), 0, dp(2));
        content.addView(t);
        return t;
    }

    private EditText field(final String hint, String value, boolean multiline) {
        final EditText e = new EditText(this);
        e.setHint(hint);
        e.setText(value);
        e.setTextColor(TEXT);
        e.setHintTextColor(MUTED);
        // a box around each field, with a thick gold outline on the one the controller is on
        android.graphics.drawable.StateListDrawable bg = new android.graphics.drawable.StateListDrawable();
        bg.addState(new int[]{android.R.attr.state_focused}, rounded(0x33FFFFFF, GOLD, 3));
        bg.addState(new int[]{}, rounded(0x14FFFFFF, (MUTED & 0x00FFFFFF) | 0x66000000, 1));
        e.setBackground(bg);
        e.setPadding(dp(12), dp(10), dp(12), dp(10));
        e.setTextSize(15);
        e.setSingleLine(true);
        e.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS);
        final boolean typeElsewhere = typeOnOtherScreen();
        if (typeElsewhere) {
            // the keyboard only works on the other screen: the field is typed into there
            e.setShowSoftInputOnFocus(false);
            e.setFocusableInTouchMode(false);
            e.setCursorVisible(false);
            e.setOnClickListener(new View.OnClickListener() {
                @Override
                public void onClick(View v) {
                    typeInto(hint, e, false);
                }
            });
        }
        e.setOnKeyListener(new View.OnKeyListener() {
            @Override
            public boolean onKey(View v, int code, KeyEvent ev) {
                // Up and down leave the field in one press. Left alone, a text field spends
                // the first press moving its cursor to the start or end of the line.
                if (code == KeyEvent.KEYCODE_DPAD_UP || code == KeyEvent.KEYCODE_DPAD_DOWN) {
                    if (ev.getAction() == KeyEvent.ACTION_DOWN) {
                        View next = v.focusSearch(code == KeyEvent.KEYCODE_DPAD_UP ? View.FOCUS_UP : View.FOCUS_DOWN);
                        // fields here can't take focus by touch, so after a tap requestFocus() alone could do nothing
                        // and the highlight stayed put: requestFocusFromTouch() moves it either way
                        if (next != null && !next.requestFocus()) next.requestFocusFromTouch();
                        if (next != null) showWhole(next);
                    }
                    return true;
                }
                if (code == KeyEvent.KEYCODE_DPAD_RIGHT && e.getTag() instanceof android.widget.ImageButton
                        && (typeElsewhere || e.getSelectionEnd() >= e.length())) {
                    if (ev.getAction() == KeyEvent.ACTION_DOWN) ((View) e.getTag()).requestFocus();
                    return true;
                }
                if (typeElsewhere && isConfirm(code)) {
                    if (ev.getAction() == KeyEvent.ACTION_UP) typeInto(hint, e, true);
                    return true;
                }
                return false;
            }
        });
        LinearLayout.LayoutParams flp = new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        flp.setMargins(0, dp(4), 0, dp(4));
        content.addView(e, flp);
        return e;
    }

    /** True when the explanations are on the bottom screen, the one the keyboard works on: typing happens there. */
    private boolean typeOnOtherScreen() {
        if (info == null || info.getDisplay() == null) return false;
        int[] screens = DisplayPicker.physicalPair(this);
        return screens != null && info.getDisplay().getDisplayId() == screens[1];
    }

    private void typeInto(String what, final EditText e, boolean byPad) {
        if (info == null) return;
        boolean password = (e.getInputType() & InputType.TYPE_MASK_VARIATION) == InputType.TYPE_TEXT_VARIATION_VISIBLE_PASSWORD;
        info.edit(what, e.getText().toString(), password, byPad, new SetupInfo.Typed() {
            @Override
            public void text(String typed) {
                e.setText(typed);
                e.requestFocus();
            }
        });
    }

    private static boolean isConfirm(int code) {
        return code == KeyEvent.KEYCODE_DPAD_CENTER || code == KeyEvent.KEYCODE_ENTER
                || code == KeyEvent.KEYCODE_NUMPAD_ENTER || code == KeyEvent.KEYCODE_BUTTON_A;
    }

    // Sections: each setting is a card with its name, how it stands, a ? and, for some, a part that opens.

    private static final class Sec {
        String key;
        String title;
        String help;
        String tip;
        LinearLayout header;
        LinearLayout body;
        TextView status;
        TextView chevron;
        TextView helpView;
    }

    private android.graphics.drawable.GradientDrawable rounded(int fill, int stroke, int strokeDp) {
        android.graphics.drawable.GradientDrawable g = new android.graphics.drawable.GradientDrawable();
        g.setColor(fill);
        g.setCornerRadius(dp(4));
        if (strokeDp > 0) g.setStroke(dp(strokeDp), stroke);
        return g;
    }

    /** The controller's highlight: a gold outline on whatever has focus. */
    private android.graphics.drawable.Drawable focusable() {
        android.graphics.drawable.StateListDrawable d = new android.graphics.drawable.StateListDrawable();
        d.addState(new int[]{android.R.attr.state_focused}, rounded(0x22FFFFFF, GOLD, 2));
        d.addState(new int[]{android.R.attr.state_pressed}, rounded(0x22FFFFFF, 0, 0));
        d.addState(new int[]{}, rounded(0x00000000, 0, 0));
        return d;
    }

    /** A card in the page's list. onClick runs when its name row is picked; null leaves that to the caller. */
    /** Makes a heading smaller when its longest word is wider than the room it has, so a narrow phone doesn't split the word. */
    private static void fitWords(final TextView t) {
        final float full = t.getTextSize();
        t.addOnLayoutChangeListener(new View.OnLayoutChangeListener() {
            @Override
            public void onLayoutChange(View v, int l, int tp, int r, int b, int ol, int otp, int or, int ob) {
                int room = r - l - t.getPaddingLeft() - t.getPaddingRight();
                if (room <= 0) return;
                android.text.TextPaint p = new android.text.TextPaint(t.getPaint());
                p.setTextSize(full);
                float widest = 0;
                for (String word : t.getText().toString().split(" ")) widest = Math.max(widest, p.measureText(word));
                final float size = widest <= room ? full : Math.max(full * 0.7f, full * (room - 1) / widest);
                if (Math.abs(size - t.getTextSize()) < 0.5f) return;
                t.post(new Runnable() { // the size can't be changed in the middle of a layout
                    @Override
                    public void run() {
                        t.setTextSize(android.util.TypedValue.COMPLEX_UNIT_PX, size);
                    }
                });
            }
        });
    }

    private Sec card(final String key, String title, String status, int statusColor, String help, String tip) {
        final Sec s = new Sec();
        s.key = key;
        s.title = title;
        s.help = help;
        s.tip = tip;
        LinearLayout c = new LinearLayout(this);
        c.setOrientation(LinearLayout.VERTICAL);
        c.setBackground(rounded(PANEL, (MUTED & 0x00FFFFFF) | 0x40000000, 1));
        c.setTag(s);

        s.header = new LinearLayout(this);
        s.header.setOrientation(LinearLayout.HORIZONTAL);
        s.header.setGravity(android.view.Gravity.CENTER_VERTICAL);
        s.header.setMinimumHeight(dp(48));
        s.header.setPadding(dp(12), dp(4), dp(8), dp(4));
        s.header.setFocusable(true);
        s.header.setClickable(true);
        s.header.setBackground(focusable());
        final TextView t = new TextView(this);
        t.setText(title);
        t.setTextSize(15);
        fitWords(t);
        t.setTextColor(TEXT);
        t.setTypeface(t.getTypeface(), android.graphics.Typeface.BOLD);
        s.header.addView(t, new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f));
        s.status = new TextView(this);
        s.status.setText(status);
        s.status.setTextSize(13);
        s.status.setTextColor(statusColor);
        s.status.setPadding(dp(8), 0, dp(8), 0);
        s.header.addView(s.status);
        if (help != null && !help.isEmpty()) {
            TextView q = new TextView(this);
            q.setText("?");
            q.setTextSize(13);
            q.setTextColor(MUTED);
            q.setGravity(android.view.Gravity.CENTER);
            android.graphics.drawable.GradientDrawable ring = new android.graphics.drawable.GradientDrawable();
            ring.setShape(android.graphics.drawable.GradientDrawable.OVAL);
            ring.setStroke(dp(1), MUTED);
            q.setBackground(ring);
            q.setClickable(true);
            q.setContentDescription("What is " + title + "?");
            q.setOnClickListener(new View.OnClickListener() {
                @Override
                public void onClick(View v) {
                    if (info != null) {
                        s.header.requestFocus(); // the explanation is on the other screen
                        return;
                    }
                    boolean show = s.helpView.getVisibility() != View.VISIBLE;
                    s.helpView.setVisibility(show ? View.VISIBLE : View.GONE);
                    if (show) helpOpen.add(key);
                    else helpOpen.remove(key);
                }
            });
            s.header.addView(q, new LinearLayout.LayoutParams(dp(28), dp(28)));
        }
        c.addView(s.header);

        // one screen: the explanation opens here, under the name
        s.helpView = new TextView(this);
        String full = help == null ? "" : help;
        if (tip != null && !tip.isEmpty()) full += "\n\n" + tip;
        s.helpView.setText(full);
        s.helpView.setTextSize(13);
        s.helpView.setTextColor(MUTED);
        s.helpView.setPadding(dp(12), dp(8), dp(12), dp(8));
        s.helpView.setBackground(rounded(BG, 0, 0));
        LinearLayout.LayoutParams hl = new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        hl.setMargins(dp(10), 0, dp(10), dp(8));
        s.helpView.setVisibility(info == null && helpOpen.contains(key) ? View.VISIBLE : View.GONE);
        c.addView(s.helpView, hl);

        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        lp.setMargins(0, 0, 0, dp(6));
        listRoot.addView(c, lp);
        return s;
    }

    /** A card that opens to show more. Its views are added by the caller until endSection(). */
    private Sec openSection(final String key, String title, String status, int statusColor, String help, String tip, boolean openAtFirst) {
        final Sec s = card(key, title, status, statusColor, help, tip);
        s.chevron = new TextView(this);
        s.chevron.setTextColor(MUTED);
        s.chevron.setTextSize(14);
        s.chevron.setPadding(dp(8), 0, dp(4), 0);
        s.header.addView(s.chevron, s.header.getChildCount() - (help != null && !help.isEmpty() ? 1 : 0));
        s.body = new LinearLayout(this);
        s.body.setOrientation(LinearLayout.VERTICAL);
        s.body.setPadding(dp(12), 0, dp(12), dp(10));
        ((LinearLayout) s.header.getParent()).addView(s.body);
        boolean open = openKeys.contains(key) || (openAtFirst && !closedKeys.contains(key));
        showBody(s, open);
        s.header.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                boolean show = s.body.getVisibility() != View.VISIBLE;
                showBody(s, show);
                if (show) {
                    showOpened(s);
                    openKeys.add(key);
                    closedKeys.remove(key);
                } else {
                    openKeys.remove(key);
                    closedKeys.add(key);
                }
            }
        });
        content = s.body;
        return s;
    }

    private void showBody(Sec s, boolean open) {
        s.body.setVisibility(open ? View.VISIBLE : View.GONE);
        s.chevron.setText(open ? "\u25b4" : "\u25be");
    }

    private void endSection() {
        content = listRoot;
    }

    /** A setting that is on or off: picking it switches it. */
    private void toggleRow(String key, String title, boolean on, String help, String tip, final Runnable flip) {
        Sec s = card(key, title, on ? "On" : "Off", on ? TEAL : MUTED, help, tip);
        s.header.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                collect();
                flip.run();
                render();
            }
        });
    }

    interface Picked {
        void at(int i);
    }

    /** A setting with a few choices: picking it opens the list. */
    private void selectRow(String key, final String title, final List<String> choices, final int selected, String help, String tip, final Picked picked) {
        Sec s = card(key, title, selected >= 0 && selected < choices.size() ? choices.get(selected) + "  \u25be" : "", TEXT, help, tip);
        s.header.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                collect();
                new android.app.AlertDialog.Builder(SetupActivity.this)
                        .setTitle(title)
                        .setSingleChoiceItems(choices.toArray(new String[0]), selected, new android.content.DialogInterface.OnClickListener() {
                            @Override
                            public void onClick(android.content.DialogInterface d, int which) {
                                d.dismiss();
                                picked.at(which);
                                render();
                            }
                        })
                        .setNegativeButton("Cancel", null)
                        .show();
            }
        });
    }

    /** A link-like button that opens a web page. */
    private void link(String label, final String url) {
        Button b = new Button(this);
        b.setText(label);
        b.setAllCaps(false);
        b.setTextColor(GOLD);
        b.setBackground(focusable());
        b.setGravity(android.view.Gravity.START | android.view.Gravity.CENTER_VERTICAL);
        b.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                collect();
                openUrl(url);
            }
        });
        content.addView(b, new LinearLayout.LayoutParams(LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT));
    }

    /** A system's name without its folder code: "Game Boy", not "Game Boy (gb)". */
    private String systemName(SystemMap.Sys sys) {
        // folders that share a RetroAchievements console (Neo Geo and the arcade folder are both "Arcade") get
        // their own names, so no system shows twice
        String own = !sys.name.isEmpty() ? sys.name : FOLDER_NAMES.get(sys.base.isEmpty() ? sys.folder : sys.base);
        String name = own != null ? own : sys.ra.isEmpty() ? sys.folder : sys.ra.get(0);
        return sys.hack ? name + " hacks" : name;
    }

    private static final Map<String, String> FOLDER_NAMES = new HashMap<String, String>();
    static {
        String[][] n = {{"arcade", "Arcade"}, {"neogeo", "Neo Geo"}, {"nes", "NES"}, {"famicom", "Famicom"},
                {"snes", "SNES"}, {"sfc", "Super Famicom"}, {"genesis", "Genesis"}, {"megadrive", "Mega Drive"},
                {"ngp", "Neo Geo Pocket"}, {"ngpc", "Neo Geo Pocket Color"}, {"wonderswan", "WonderSwan"},
                {"wonderswancolor", "WonderSwan Color"}};
        for (String[] e : n) FOLDER_NAMES.put(e[0], e[1]);
    }

    private static final Map<String, String> CORE_NAMES = new HashMap<String, String>();
    static {
        String[][] n = {{"gambatte", "Gambatte"}, {"mgba", "mGBA"}, {"vba_next", "VBA Next"}, {"gpsp", "gpSP"},
                {"mesen", "Mesen"}, {"nestopia", "Nestopia"}, {"fceumm", "FCEUmm"}, {"snes9x", "Snes9x"},
                {"bsnes", "bsnes"}, {"genesis_plus_gx", "Genesis Plus GX"}, {"picodrive", "PicoDrive"},
                {"swanstation", "SwanStation"}, {"pcsx_rearmed", "PCSX ReARMed"}, {"beetle_psx_hw", "Beetle PSX HW"},
                {"mupen64plus_next", "Mupen64Plus-Next"}, {"mupen64plus_next_gles3", "Mupen64Plus-Next"}, {"parallel_n64", "ParaLLEl N64"}, {"mednafen_pce_fast", "Beetle PCE Fast"},
                {"mednafen_pce", "Beetle PCE"}, {"mednafen_supergrafx", "Beetle SuperGrafx"}, {"mednafen_saturn", "Beetle Saturn"},
                {"yabasanshiro", "YabaSanshiro"}, {"kronos", "Kronos"}, {"flycast", "Flycast"}, {"melonds", "melonDS"}, {"desmume", "DeSmuME"},
                {"ppsspp", "PPSSPP"}, {"dolphin", "Dolphin"}, {"citra", "Citra"}, {"fbneo", "FinalBurn Neo"},
                {"mame2003_plus", "MAME 2003-Plus"}, {"mame", "MAME"}, {"stella", "Stella"}, {"prosystem", "ProSystem"},
                {"handy", "Handy"}, {"mednafen_lynx", "Beetle Lynx"}, {"mednafen_ngp", "Beetle NeoPop"},
                {"mednafen_wswan", "Beetle Cygne"}, {"mednafen_vb", "Beetle VB"}, {"opera", "Opera"},
                {"virtualjaguar", "Virtual Jaguar"}, {"dosbox_pure", "DOSBox Pure"}, {"scummvm", "ScummVM"},
                {"bluemsx", "blueMSX"}, {"fmsx", "fMSX"}, {"o2em", "O2EM"}, {"vecx", "vecx"}, {"freechaf", "FreeChaF"},
                {"pokemini", "PokeMini"}, {"sameboy", "SameBoy"}, {"gearboy", "Gearboy"}, {"gearsystem", "Gearsystem"},
                {"smsplus", "SMS Plus GX"}, {"puae", "PUAE"}, {"vice_x64", "VICE x64"}, {"atari800", "Atari800"}};
        for (String[] e : n) CORE_NAMES.put(e[0], e[1]);
    }

    /** "RetroArch: genesis_plus_gx" reads as "RetroArch 64-bit · Genesis Plus GX"; "Standalone: Joey64" as "Joey64". */
    private String prettyEmu(String item) {
        if (item.startsWith("Standalone: ")) return item.substring(12);
        if (item.startsWith("Your command: ")) return "Your command \u00b7 " + item.substring(14);
        if (item.startsWith("RetroArch: ")) {
            String core = item.substring(11);
            int at = core.indexOf('@'); // a RetroArch other than the one in "RetroArch to use"
            String pkg = at < 0 ? raInUse() : core.substring(at + 1);
            if (at >= 0) core = core.substring(0, at);
            String name = CORE_NAMES.get(core);
            if (name == null) {
                StringBuilder b = new StringBuilder();
                for (String w : core.split("_")) {
                    if (w.isEmpty()) continue;
                    if (b.length() > 0) b.append(' ');
                    b.append(Character.toUpperCase(w.charAt(0))).append(w.substring(1));
                }
                name = b.toString();
            }
            return RaCores.versionName(pkg) + " \u00b7 " + name;
        }
        return item;
    }

    /** The RetroArch picked in "RetroArch to use", or the first one found when the picked one isn't installed. */
    private String raInUse() {
        return raFound.isEmpty() || raFound.contains(raPackage) ? raPackage : raFound.get(0);
    }

    /** One system: its name, and its emulator in green. Picking it opens the list of emulators for it. */
    private void emuRow(final List<SystemMap.Sys> group, final String name, final List<String> labels, final List<String> values, int selected, final int recommended) {
        final int[] sel = {selected};
        final LinearLayout row = new LinearLayout(this);
        row.setOrientation(LinearLayout.HORIZONTAL);
        row.setGravity(android.view.Gravity.CENTER_VERTICAL);
        row.setMinimumHeight(dp(44));
        row.setPadding(dp(10), dp(4), dp(8), dp(4));
        row.setFocusable(true);
        row.setClickable(true);
        row.setBackground(focusable());
        TextView n = new TextView(this);
        n.setText(name);
        n.setTextSize(14);
        n.setTextColor(TEXT);
        n.setSingleLine(true);
        n.setEllipsize(android.text.TextUtils.TruncateAt.END);
        row.addView(n, new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f));
        final TextView v = new TextView(this);
        v.setText(labels.get(sel[0]));
        v.setTextSize(13);
        v.setTextColor(TEAL);
        v.setSingleLine(true);
        v.setPadding(dp(8), 0, dp(8), 0);
        row.addView(v);
        TextView chev = new TextView(this);
        chev.setText("\u203a");
        chev.setTextSize(18);
        chev.setTextColor(MUTED);
        row.addView(chev);
        row.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View x) {
                String[] shown = new String[labels.size()];
                for (int i = 0; i < shown.length; i++) shown[i] = labels.get(i) + (i == recommended ? "   (Recommended)" : "");
                new android.app.AlertDialog.Builder(SetupActivity.this)
                        .setTitle(name)
                        .setSingleChoiceItems(shown, sel[0], new android.content.DialogInterface.OnClickListener() {
                            @Override
                            public void onClick(android.content.DialogInterface d, int which) {
                                d.dismiss();
                                sel[0] = which;
                                v.setText(labels.get(which));
                                // only a system you change is saved; every folder of it gets the pick, where it has it
                                String value = values.get(which);
                                for (SystemMap.Sys g : group) {
                                    List<String> own = emuValues.get(g.folder);
                                    if (own != null && own.contains(value)) emuChoice.put(g.folder, value);
                                }
                            }
                        })
                        .setNegativeButton("Cancel", null)
                        .show();
            }
        });
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        lp.setMargins(0, dp(2), 0, dp(2));
        content.addView(row, lp);
    }

    /** A name with a choice list next to it, the list as wide as the row allows. */
    private Spinner labeledSpinner(String label, List<String> items, int selected) {
        LinearLayout row = new LinearLayout(this);
        row.setOrientation(LinearLayout.HORIZONTAL);
        row.setGravity(android.view.Gravity.CENTER_VERTICAL);
        TextView t = new TextView(this);
        t.setText(label);
        t.setTextSize(14);
        t.setTextColor(TEXT);
        row.addView(t, new LinearLayout.LayoutParams(dp(130), LinearLayout.LayoutParams.WRAP_CONTENT));
        Spinner sp = new Spinner(this);
        ArrayAdapter<String> a = new ArrayAdapter<String>(this, android.R.layout.simple_spinner_item, items);
        a.setDropDownViewResource(android.R.layout.simple_spinner_dropdown_item);
        sp.setAdapter(a);
        if (selected >= 0 && selected < items.size()) sp.setSelection(selected);
        row.addView(sp, new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f));
        content.addView(row);
        return sp;
    }

    /** The section the controller is on: its explanation goes on the other screen. */
    private void onFocusMoved(View v) {
        showWhole(v);
        for (View at = v; at != null; at = at.getParent() instanceof View ? (View) at.getParent() : null) {
            Object tag = at.getTag();
            if (tag instanceof Sec) {
                Sec s = (Sec) tag;
                focusKey = s.key;
                if (info != null) info.showInfo(s.title, s.help, s.tip);
                return;
            }
        }
    }

    private ScrollView scrollView;

    /**
     * Scrolls the page so the view the controller is on is fully on screen. Moving down to a field below the bottom
     * edge (the PC password, say) didn't always scroll the page along, so the field couldn't be seen.
     */
    private void showWhole(final View v) {
        if (v == null || scrollView == null || listRoot == null) return;
        scrollView.post(new Runnable() {
            @Override
            public void run() {
                try {
                    android.graphics.Rect r = new android.graphics.Rect();
                    v.getDrawingRect(r);
                    listRoot.offsetDescendantRectToMyCoords(v, r);
                    int y = scrollView.getScrollY(), h = scrollView.getHeight();
                    if (h <= 0) return;
                    if (r.bottom > y + h) scrollView.smoothScrollTo(0, r.bottom - h + dp(12));
                    else if (r.top < y) scrollView.smoothScrollTo(0, Math.max(0, r.top - dp(12)));
                } catch (Exception ignored) {
                    // the view left the page before this ran
                }
            }
        });
    }

    /**
     * A section that was just opened: the page scrolls so the section starts at the top, so as much of what's in it
     * as fits is on screen (the PC section's four fields and its button) without scrolling to find them.
     */
    private void showOpened(final Sec s) {
        if (scrollView == null || listRoot == null) return;
        scrollView.post(new Runnable() {
            @Override
            public void run() {
                try {
                    View sectionView = (View) s.header.getParent();
                    android.graphics.Rect r = new android.graphics.Rect();
                    sectionView.getDrawingRect(r);
                    listRoot.offsetDescendantRectToMyCoords(sectionView, r);
                    int y = scrollView.getScrollY(), h = scrollView.getHeight();
                    // already fully shown: leave the page where it is
                    if (r.top >= y && r.bottom <= y + h) return;
                    scrollView.smoothScrollTo(0, Math.max(0, r.top - dp(4)));
                } catch (Exception ignored) {
                }
            }
        });
    }

    /** After the page is drawn: the highlight goes back to the section it was on, else the first one. */
    private void restoreFocus() {
        listRoot.post(new Runnable() {
            @Override
            public void run() {
                View first = null;
                for (int i = 0; i < listRoot.getChildCount(); i++) {
                    View c = listRoot.getChildAt(i);
                    if (!(c.getTag() instanceof Sec)) continue;
                    Sec s = (Sec) c.getTag();
                    if (first == null) first = s.header;
                    if (s.key.equals(focusKey)) {
                        s.header.requestFocus();
                        return;
                    }
                }
                if (first != null) {
                    first.requestFocus();
                } else {
                    nextBtn.requestFocus(); // a page with no settings (Welcome): B goes on
                    if (info != null) info.showInfo(STEP_TITLES[step], step == 0 ? HELP_WELCOME : "", null);
                }
            }
        });
    }

    @Override
    public boolean dispatchKeyEvent(KeyEvent e) {
        // while text is typed on the other screen, the controller works its keyboard there
        if (info != null && info.editing()) return info.padKey(e);
        if (info != null && info.swallowRelease(e)) return true;
        if (e.getAction() == KeyEvent.ACTION_DOWN && e.getRepeatCount() == 0) {
            if (e.getKeyCode() == KeyEvent.KEYCODE_BUTTON_L1) {
                goBack();
                return true;
            }
            if (e.getKeyCode() == KeyEvent.KEYCODE_BUTTON_R1) {
                goNext();
                return true;
            }
        }
        return super.dispatchKeyEvent(e);
    }

    private Button action(String label, View.OnClickListener l) {
        Button b = paint(new Button(this));
        b.setText(label);
        b.setAllCaps(false);
        b.setOnClickListener(l);
        content.addView(b);
        return b;
    }

    private Spinner spinner(List<String> items, int selected) {
        Spinner s = new Spinner(this);
        ArrayAdapter<String> a = new ArrayAdapter<String>(this, android.R.layout.simple_spinner_item, items);
        a.setDropDownViewResource(android.R.layout.simple_spinner_dropdown_item);
        s.setAdapter(a);
        if (selected >= 0 && selected < items.size()) s.setSelection(selected);
        content.addView(s);
        return s;
    }

    private void openUrl(String url) {
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url)));
        } catch (Exception e) {
            Toast.makeText(this, "Could not open " + url, Toast.LENGTH_LONG).show();
        }
    }

    private String guessEsRoot() {
        List<String> tries = new ArrayList<String>();
        String romsRoot = Config.firstAllSystems(romFolders);
        if (!romsRoot.isEmpty()) {
            File parent = new File(romsRoot).getParentFile();
            if (parent != null) tries.add(parent.getPath() + "/ES-DE");
        }
        tries.add("/storage/emulated/0/ES-DE");
        for (String t : tries) {
            if (new File(t).isDirectory()) return t;
        }
        return "";
    }

    private int drawnStep = -1;

    // steps
    private void render() {
        emuGen++;
        // a new page: the typing box for the old page's field closes
        if (info != null && step != drawnStep) info.cancelEdit();
        drawnStep = step;
        pcKeepTyped(); // what was typed in the PC fields survives the page being drawn again
        etPcHost = null;
        content = listRoot;
        listRoot.removeAllViews();
        etUser = null;
        etKey = null;
        raSec = null;
        raNote = null;
        etSgdb = null;
        spRa = null;
        spDisplay = null;
        spSingle = null;
        cbSingle = null;
        spZoom = null;
        emuSpinners.clear();
        folderSpinners.clear();
        folderValues.clear();

        titleView.setText(STEP_TITLES[step]);
        stepCount.setText((step + 1) + " of " + (LAST_STEP + 1));
        backBtn.setText(step == 0 ? "L   Finish later" : "L   Back");
        nextBtn.setText(step == LAST_STEP ? "FINISH   R" : "NEXT   R");
        drawProgress();

        switch (step) {
            case 0:
                stepWelcome();
                break;
            case 1:
                stepData();
                break;
            case 2:
                stepAccounts();
                break;
            case 3:
                stepFolders();
                break;
            case 4:
                stepEmulators();
                break;
            case 5:
                stepScreens();
                break;
            default:
                stepFinish();
                break;
        }
        restoreFocus();
    }

    /** The progress bar, the steps down the side (one screen) and the steps on the other screen (two screens). */
    private void drawProgress() {
        progress.removeAllViews();
        for (int i = 0; i <= LAST_STEP; i++) {
            View seg = new View(this);
            seg.setBackground(rounded(i <= step ? GOLD : PANEL, 0, 0));
            LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.MATCH_PARENT, 1f);
            lp.setMargins(dp(2), 0, dp(2), 0);
            progress.addView(seg, lp);
        }
        if (info != null) info.showSteps(STEP_NAMES, step);
        if (rail == null) return;
        rail.removeAllViews();
        TextView head = new TextView(this);
        head.setText("LAUNCHER SETTINGS");
        head.setTextSize(11);
        head.setTextColor(GOLD);
        head.setTypeface(head.getTypeface(), android.graphics.Typeface.BOLD);
        head.setPadding(0, 0, 0, dp(10));
        rail.addView(head);
        for (int i = 0; i <= LAST_STEP; i++) {
            TextView t = new TextView(this);
            t.setText((i < step ? "\u2713  " : (i + 1) + "  ") + STEP_NAMES[i]);
            t.setTextSize(13);
            t.setTextColor(i == step ? TEXT : (i < step ? TEAL : MUTED));
            if (i == step) {
                t.setTypeface(t.getTypeface(), android.graphics.Typeface.BOLD);
                t.setBackground(rounded(BG, 0, 0));
            }
            t.setPadding(dp(8), dp(7), dp(8), dp(7));
            rail.addView(t);
        }
    }

    /** How each page stands, for the tracker's menu. The same checks as the last page here (stepFinish). */
    static JSONObject status(Context c) {
        JSONObject o = new JSONObject();
        try {
            o.put("files", Environment.isExternalStorageManager());
            o.put("usage", ArtWatch.hasUsageAccess(c));
            o.put("roms", Config.parseRomFolders(Prefs.get(c, "romsFolders", ""), Prefs.get(c, "romsRoot", ""),
                    Prefs.get(c, "romsTree", "")).size());
            o.put("esMissing", "esde".equals(Prefs.get(c, "frontend", "")) && Prefs.get(c, "esRoot", "").isEmpty());
        } catch (Exception ignored) {
        }
        return o;
    }

    private boolean hasFileAccess() {
        return Environment.isExternalStorageManager();
    }

    private void allowFileAccess() {
        try {
            startActivity(new Intent(Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION,
                    Uri.parse("package:" + getPackageName())));
        } catch (Exception e) {
            startActivity(new Intent(Settings.ACTION_MANAGE_ALL_FILES_ACCESS_PERMISSION));
        }
    }

    private void allowUsageAccess() {
        try {
            startActivity(new Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS, Uri.parse("package:" + getPackageName())));
        } catch (Exception e) {
            try {
                startActivity(new Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS));
            } catch (Exception ignored) {
            }
        }
    }

    // True when Android 13+ is holding back restricted settings (like usage access) for this app.
    // Android keeps this as an app op that is set to "errored" for apps installed from a file and
    // switched to "allowed" once the user picks Allow restricted settings.
    private boolean restrictedSettingsBlocked() {
        if (android.os.Build.VERSION.SDK_INT < 33) return false;
        try {
            android.app.AppOpsManager ops = (android.app.AppOpsManager) getSystemService(Context.APP_OPS_SERVICE);
            int mode = ops.unsafeCheckOpNoThrow("android:access_restricted_settings",
                    getApplicationInfo().uid, getPackageName());
            return mode == android.app.AppOpsManager.MODE_ERRORED
                    || mode == android.app.AppOpsManager.MODE_IGNORED;
        } catch (Exception e) {
            // Some builds don't know the op. Fall back to how the app was installed: a downloaded
            // or local APK is what Android restricts, a store install never is.
            try {
                int src = getPackageManager().getInstallSourceInfo(getPackageName()).getPackageSource();
                return src == android.content.pm.PackageInstaller.PACKAGE_SOURCE_DOWNLOADED_FILE
                        || src == android.content.pm.PackageInstaller.PACKAGE_SOURCE_LOCAL_FILE;
            } catch (Exception ignored) {
                return false;
            }
        }
    }

    // Android's page for this app, where the menu holds Allow restricted settings.
    private void openAppDetails() {
        try {
            startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                    Uri.parse("package:" + getPackageName())));
        } catch (Exception ignored) {
        }
    }

    private static final String HELP_FILE = "Lets the app find your games and their artwork in your ROM and ES-DE folders.";
    private static final String HELP_USAGE = "Lets the app see when a game closes. With it, the tracker comes back after a game, "
            + "the emulator is closed so the next game starts fresh (on consoles that allow it, like AYN's), and saves are "
            + "backed up as soon as you stop playing. It is only used to see whether the emulator is still open.";
    private static final String HELP_SAVES = "Each time you close a game, its in-game save is backed up if it changed "
            + "(RetroArch, WatermelonDS, melonDS, Joey64, Azahar). It goes in GameLogTracker/Backup saves on this device, "
            + "and also to Google Drive when Google Drive Sync is on. Needs usage access.";
    private static final String HELP_CRASH = "If the app ever closes unexpectedly, a report of what went wrong is kept on "
            + "this device and the tracker asks whether to send it. Turn this on to send them without asking. A report "
            + "has the error, the app version, the device model and Android version, and which screen was open. Never "
            + "your username, keys, emails or game files.";
    private static final String HELP_DRIVE = "Keeps the launcher the same on every device signed in to the same Google "
            + "account, and backs up your tracker data there. It is also needed to back up your game saves to the cloud and "
            + "import them on your other devices from Save Manager. Everything is kept in a hidden app folder in your own "
            + "Google Drive that only this app can see. You can switch account or turn it off here or in the Data window.";
    private static final String HELP_HOME = "Makes the launcher open when you press Home or start the device. You can "
            + "switch back any time.";
    private static final String TIP_SAFE = "Safe mode: if the launcher ever has trouble, hold Start and Select for three "
            + "seconds to open safe mode, where you can switch the home app back. It also opens by itself after three "
            + "crashes in a row.";

    private static final String HELP_WELCOME = "Set up the launcher, or check how it is set up: your data, accounts, "
            + "folders, emulators and screens, one page each. Each setting shows how it stands, and picking it opens or "
            + "changes it. You can come back here at any time from the menu.";

    private void stepWelcome() {
        TextView hi = text("Welcome to Game Log Tracker", 24, GOLD);
        hi.setTypeface(hi.getTypeface(), android.graphics.Typeface.BOLD);
        hi.setPadding(0, dp(12), 0, dp(8));
        text("Take a minute to set up or review the launcher settings.", 16, TEXT);
        text("Press R or Next to start.", 14, MUTED);
    }

    private void stepData() {
        boolean files = hasFileAccess();
        openSection("files", "File Access", files ? "Allowed" : "Not allowed", files ? TEAL : GOLD, HELP_FILE, null, !files);
        if (files) text("File access is allowed.", 13, MUTED);
        else action("Allow file access", v -> allowFileAccess());
        endSection();

        boolean usage = ArtWatch.hasUsageAccess(this);
        openSection("usage", "Usage Access", usage ? "Allowed" : "Needs access", usage ? TEAL : GOLD, HELP_USAGE, null, !usage);
        if (usage) {
            text("Usage access is allowed.", 13, MUTED);
        } else if (restrictedSettingsBlocked()) {
            // Android 13 and newer grey the switch out for apps installed from a downloaded APK.
            // The "Allow restricted settings" choice only shows in the app's page after the
            // switch has been tried once, so the steps keep that order.
            text("Android is blocking this switch for apps installed from an APK (it says "
                    + "\"Controlled by Restricted Setting\").", 13, GOLD);
            text("1. Tap Allow usage access and try the switch once.\n"
                    + "2. Come back, tap Open app settings, then the \u22ee menu at the top right and "
                    + "choose Allow restricted settings.\n"
                    + "3. Tap Allow usage access again and turn it on.", 13, MUTED);
            action("Allow usage access", v -> allowUsageAccess());
            action("Open app settings", v -> openAppDetails());
        } else {
            action("Allow usage access", v -> allowUsageAccess());
        }
        endSection();

        final boolean saves = SaveManager.autoOn(this);
        toggleRow("saves", "Back Up Saves Automatically", saves, HELP_SAVES, null, () -> SaveManager.setAutoOn(this, !saves));

        final boolean crashAuto = CrashReports.autoSend(this);
        toggleRow("crash", "Always Send Crash Reports", crashAuto, HELP_CRASH, null, () -> CrashReports.setAutoSend(this, !crashAuto));

        boolean can = CloudSync.available(this);
        boolean on = CloudSync.isOn(this);
        String email = Prefs.get(this, CloudSync.PREF_EMAIL, "");
        String st = !can ? "Not available" : on ? "Signed In" : "Not signed in";
        openSection("drive", "Google Drive Sync", st, on ? TEAL : MUTED, HELP_DRIVE, null, false);
        if (!can) {
            text("Google sign-in isn't available on this device.", 13, MUTED);
        } else if (on) {
            text("Signed in" + (email.isEmpty() ? "" : " as " + email) + ".", 13, MUTED);
            action("Use another Google account", v -> {
                collect();
                CloudSync.signOut(this, "setup", false);
                listRoot.postDelayed(() -> CloudSync.signIn(this, "setup"), 1500);
            });
            action("Turn off Google Drive Sync", v -> new android.app.AlertDialog.Builder(this)
                    .setTitle("Turn off Google Drive Sync?")
                    .setMessage("This device stops syncing and backing up to Google Drive. Your copy on Google Drive is kept, "
                            + "and your data on this device isn't touched.")
                    .setPositiveButton("Turn off", (d, w) -> {
                        CloudSync.signOut(this, "setup", false);
                        listRoot.postDelayed(this::redrawIfWelcome, 1500);
                    })
                    .setNegativeButton("Cancel", null)
                    .show());
        } else {
            text("Needed to sync the launcher and to back up and import saves across your devices.", 13, MUTED);
            action("Sign in with Google", v -> {
                collect();
                CloudSync.signIn(this, "setup");
            });
        }
        endSection();

        boolean home = HomeApp.isHome(this);
        openSection("home", "Home App", home ? "Set" : "Not set", home ? TEAL : MUTED, HELP_HOME, TIP_SAFE, false);
        if (home) action("Change home app", v -> HomeApp.openHomeSettings(this));
        else action("Set as home app", v -> HomeApp.ask(this, REQ_HOME));
        endSection();
    }

    private static final String HELP_RA = "Your username and Web API key. The key is on your RetroAchievements settings "
            + "page. Both are checked when you press Next. You can also skip this and connect inside the tracker.";
    private static final String HELP_SGDB = "Fan art for games your frontend has none for. Needs your own free API key "
            + "from steamgriddb.com (Profile, Preferences, API). Leave it blank to use LaunchBox art.";

    private void stepAccounts() {
        raSec = openSection("ra", "RetroAchievements", "", MUTED, HELP_RA, null, true);
        etUser = field("RetroAchievements username", raUser, false);
        etKey = field("Web API key", raKey, false);
        pasteButton(etKey);
        raNote = text("", 13, MUTED);
        link("Find your RetroAchievements key here \u2197", "https://retroachievements.org/settings");
        endSection();
        android.text.TextWatcher typed = new android.text.TextWatcher() {
            @Override
            public void beforeTextChanged(CharSequence s, int start, int count, int after) {
            }

            @Override
            public void onTextChanged(CharSequence s, int start, int before, int count) {
            }

            @Override
            public void afterTextChanged(android.text.Editable s) {
                raNext = false; // the answer Next was waiting for is about what was there before
                collect();
                showRaLogin();
            }
        };
        etUser.addTextChangedListener(typed);
        etKey.addTextChangedListener(typed);
        // a login that is already filled in is checked straight away, so an old key that stopped working shows
        if (raFilled() && raKnown() == null) checkRaLogin();
        showRaLogin();

        openSection("sgdb", "SteamGridDB (Optional)", sgdbKey.isEmpty() ? "Not set" : "Key Set", sgdbKey.isEmpty() ? MUTED : TEAL, HELP_SGDB, null, false);
        etSgdb = field("SteamGridDB API key", sgdbKey, false);
        pasteButton(etSgdb);
        link("Find your SteamGridDB key here \u2197", "https://www.steamgriddb.com/profile/preferences/api");
        endSection();
    }

    /** A paste button at the right of a box: puts in what was copied, in place of what is there. */
    private void pasteButton(final EditText box) {
        final android.widget.ImageButton b = new android.widget.ImageButton(this);
        b.setImageResource(R.drawable.ic_paste);
        b.setImageTintList(android.content.res.ColorStateList.valueOf(GOLD));
        b.setContentDescription("Paste");
        android.graphics.drawable.StateListDrawable bg = new android.graphics.drawable.StateListDrawable();
        bg.addState(new int[]{android.R.attr.state_focused}, rounded(0x33FFFFFF, GOLD, 3));
        bg.addState(new int[]{android.R.attr.state_pressed}, rounded(0x33FFFFFF, GOLD, 1));
        bg.addState(new int[]{}, rounded(0x14FFFFFF, (MUTED & 0x00FFFFFF) | 0x66000000, 1));
        b.setBackground(bg);
        b.setOnClickListener(v -> {
            String copied = SetupInfo.copied(this).replaceAll("\\s+", ""); // no key has spaces in it
            if (copied.isEmpty()) {
                Toast.makeText(this, "Nothing to paste. Copy it first.", Toast.LENGTH_LONG).show();
                return;
            }
            if (info != null) info.cancelEdit();
            box.setText(copied);
            box.setSelection(box.length());
        });
        // the box moves into a row with the button beside it
        int at = content.indexOfChild(box);
        LinearLayout.LayoutParams old = (LinearLayout.LayoutParams) box.getLayoutParams();
        content.removeView(box);
        LinearLayout row = new LinearLayout(this);
        row.setOrientation(LinearLayout.HORIZONTAL);
        row.addView(box, new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f));
        LinearLayout.LayoutParams blp = new LinearLayout.LayoutParams(dp(52), LinearLayout.LayoutParams.MATCH_PARENT);
        blp.setMargins(dp(8), 0, 0, 0);
        row.addView(b, blp);
        content.addView(row, at, old);
        box.setTag(b); // right on the controller goes to it (see field)
    }

    private boolean raFilled() {
        return !raUser.isEmpty() && !raKey.isEmpty();
    }

    private String raLogin() {
        return raUser + "\n" + raKey;
    }

    /** What RetroAchievements said about the login as it is now, or null when it hasn't answered about this one. */
    private RaLogin.Result raKnown() {
        return raResult != null && raResult.state != RaLogin.State.NOT_CHECKED && raLogin().equals(raCheckedFor) ? raResult : null;
    }

    /** Shows on the accounts page how the login stands. */
    private void showRaLogin() {
        if (raSec == null || raNote == null) return;
        RaLogin.Result r = raKnown();
        String status, note;
        int color = GOLD;
        if (raUser.isEmpty() && raKey.isEmpty()) {
            status = "Not set";
            note = "Your library, progress and unlocks all come from your RetroAchievements account. It's free.";
        } else if (!raFilled()) {
            status = "Not finished";
            note = raKey.isEmpty() ? "Now enter your Web API key." : "Now enter your username.";
        } else if (raLogin().equals(raChecking)) {
            status = "Checking...";
            color = MUTED;
            note = "Asking RetroAchievements...";
        } else if (r == null) {
            status = "Not checked";
            color = MUTED;
            note = raResult != null && raLogin().equals(raCheckedFor) ? raUnreachable() : "Press Next to check it.";
        } else if (r.state == RaLogin.State.OK) {
            status = "Connected";
            color = TEAL;
            note = "Connected as " + r.name + (r.points > 0 ? ", " + String.format(java.util.Locale.getDefault(), "%,d", r.points) + " points." : ".");
        } else {
            status = r.state == RaLogin.State.BAD_USER ? "No account" : "Wrong key";
            note = raRefusal(r);
        }
        raSec.status.setText(status);
        raSec.status.setTextColor(color);
        raNote.setText(note);
        raNote.setTextColor(color);
        if (step == 2) nextBtn.setText(raNext && raLogin().equals(raChecking) ? "CHECKING..." : "NEXT   R");
    }

    private String raRefusal(RaLogin.Result r) {
        return r.state == RaLogin.State.BAD_USER
                ? "RetroAchievements has no account called " + raUser + ". Check the spelling."
                : "RetroAchievements didn't accept this Web API key. Copy it again from your settings page there. It isn't your password.";
    }

    private String raUnreachable() {
        return raResult != null && raResult.busy ? "RetroAchievements is busy, so the login wasn't checked."
                : "RetroAchievements couldn't be reached, so the login wasn't checked.";
    }

    /** Asks RetroAchievements about the login in the background. The page is brought up to date when it answers. */
    private void checkRaLogin() {
        final String login = raLogin();
        if (login.equals(raChecking)) return;
        raChecking = login;
        final String user = raUser, key = raKey;
        new Thread(new Runnable() {
            @Override
            public void run() {
                final RaLogin.Result r = RaLogin.check(user, key);
                runOnUiThread(new Runnable() {
                    @Override
                    public void run() {
                        if (isFinishing() || isDestroyed() || !login.equals(raChecking)) return;
                        raChecking = "";
                        raCheckedFor = login;
                        raResult = r;
                        raAnswered();
                    }
                });
            }
        }).start();
    }

    /** A login RetroAchievements accepted is kept right away, so leaving the wizard early doesn't lose it. */
    private void keepRaLogin() {
        if (raUser.equals(origUser) && raKey.equals(origKey)) return; // the one already saved
        put("raUser", raUser);
        put("raKey", raKey);
        put("credsRev", String.valueOf(System.currentTimeMillis()));
        origUser = raUser;
        origKey = raKey;
        loginSaved = true;
    }

    /** True, once, when a new login was saved since this was last asked: the tracker has to be opened again with it. */
    static boolean takeLoginSaved() {
        boolean saved = loginSaved;
        loginSaved = false;
        return saved;
    }

    private void raAnswered() {
        collect();
        if (raResult.state == RaLogin.State.OK && raLogin().equals(raCheckedFor)) keepRaLogin();
        boolean goOn = raNext && step == 2 && raLogin().equals(raCheckedFor);
        raNext = false;
        showRaLogin();
        if (!goOn) return;
        if (raResult.refused()) {
            refuseRaLogin();
            return;
        }
        Toast.makeText(this, raResult.state == RaLogin.State.OK ? "Connected as " + raResult.name : raUnreachable(), Toast.LENGTH_LONG).show();
        step++;
        render();
    }

    private void refuseRaLogin() {
        raRefused = raLogin();
        showBody(raSec, true); // the reason is inside the card, which may have been closed
        raNote.setText(raRefusal(raResult) + "\n\nFix it and press Next, or press Next again to go on without it.");
    }

    /** Next on the accounts page: true to go on now. Otherwise the page says why not, or it goes on once checked. */
    private boolean raReady() {
        if (raUser.isEmpty() && raKey.isEmpty()) return true; // skipped for now
        if (!raFilled()) {
            Toast.makeText(this, raKey.isEmpty() ? "Enter your Web API key too, or clear the username to skip this for now."
                    : "Enter your username too, or clear the key to skip this for now.", Toast.LENGTH_LONG).show();
            return false;
        }
        RaLogin.Result r = raKnown();
        if (r != null) {
            if (!r.refused() || raLogin().equals(raRefused)) return true;
            refuseRaLogin();
            return false;
        }
        raNext = true;
        checkRaLogin();
        showRaLogin();
        return false;
    }

    private void frontendButton(String label, final String id) {
        boolean on = frontend.equals(id);
        Button b = action((on ? "\u25cf " : "\u25cb ") + label, new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                collect();
                if (!frontend.equals(id)) {
                    frontend = id;
                    if (id.equals("esde") && esRoot.isEmpty()) esRoot = guessEsRoot();
                }
                render();
            }
        });
        if (on) b.setTextColor(TEAL);
    }

    private static final String HELP_ROMS = "Add the folder with one folder per system (gba, snes, psx). Names like "
            + "\"Game Boy Advance\" or \"PS1\" work too. You can also add a folder that holds one console's games, and more "
            + "than one ROMs folder. If the same game is found in two places, the first ROM folder added is used. Hold Play "
            + "in a game's profile for the other copies.";
    private static final String HELP_ESDE = "If you use ES-DE, the app brings in its game art for the top screen, its "
            + "descriptions and your own custom systems. Choose the ES-DE folder, the one that holds downloaded_media. "
            + "Pick No if you don't use ES-DE.";
    private static final String HELP_DATA = "Where the app keeps your tracker data (login, backlog, notes, guides) and "
            + "the art it fetches. The default folder survives uninstalling the app and switching between builds. Change it "
            + "only if you want it somewhere else.";

    private void stepFolders() {
        openSection("roms", "ROM Folders", romFolders.isEmpty() ? "Not chosen" : romFolders.size() + (romFolders.size() == 1 ? " folder" : " folders"),
                romFolders.isEmpty() ? GOLD : TEAL, HELP_ROMS, null, romFolders.isEmpty());
        romFolderList();
        endSection();

        boolean es = frontend.equals("esde");
        openSection("esde", "Import Data from ES-DE (Optional)", es ? "Yes" : "No", es ? TEAL : MUTED, HELP_ESDE, null, false);
        if (es) {
            text(esRoot.isEmpty() ? "ES-DE folder not chosen yet" : esRoot, 14, esRoot.isEmpty() ? GOLD : TEAL);
            String summary = folderSummary();
            if (!summary.isEmpty()) text(summary, 12, MUTED);
            action("Choose ES-DE folder", v -> pickFolder(REQ_ES));
            action("No, don't import from ES-DE", v -> {
                collect();
                frontend = "none";
                render();
            });
        } else {
            action("Yes, import from ES-DE", v -> {
                collect();
                frontend = "esde";
                if (esRoot.isEmpty()) esRoot = guessEsRoot();
                openKeys.add("esde");
                render();
            });
        }
        endSection();

        String shownData = effectiveDataRoot();
        boolean privateFallback = shownData.isEmpty();
        openSection("data", "Default App Data Folder", dataRoot.isEmpty() ? (privateFallback ? "App's own" : "Default") : "Custom",
                privateFallback ? GOLD : TEAL, HELP_DATA, null, false);
        text(privateFallback ? "The app's private folder (allow file access to use the default folder)" : shownData, 13,
                privateFallback ? GOLD : MUTED);
        action("Choose folder", v -> pickFolder(REQ_DATA));
        if (!dataRoot.isEmpty()) {
            action("Use the default folder (" + DataStore.DEFAULT_FOLDER + ")", v -> {
                collect();
                dataRoot = "";
                render();
            });
        }
        endSection();

        pcSection();
    }

    // PC shared folder (Get from PC, see PcRoms)

    private String pcHost, pcShare, pcUser;
    private String pcStatus = "";
    private int pcStatusColor;
    private boolean pcBusy;
    private boolean pcRefreshing; // the status is about Refresh PC list (shown under it), not about the connection test
    private EditText etPcHost, etPcShare, etPcUser, etPcPass;

    private void pcKeepTyped() {
        if (etPcHost == null) return;
        pcHost = etPcHost.getText().toString();
        pcShare = etPcShare.getText().toString();
        pcUser = etPcUser.getText().toString();
    }

    private void pcSection() {
        if (pcHost == null) {
            pcHost = Prefs.get(this, PcRoms.K_HOST, "");
            pcShare = Prefs.get(this, PcRoms.K_SHARE, "");
            pcUser = Prefs.get(this, PcRoms.K_USER, "");
        }
        final boolean on = PcRoms.setUp(this);
        int systemsOnPc = 0;
        PcRoms.Index known = on ? PcRoms.index(this) : null;
        if (known != null) for (PcRoms.Folder f : known.folders) if (!f.base.isEmpty()) systemsOnPc++;
        openSection("pc", "PC Shared Folder (Optional)", !on ? "Not set" : systemsOnPc > 0 ? systemsOnPc + " systems" : "Connected",
                on ? TEAL : MUTED, HELP_PC, null, false);
        pcFields(on);
        endSection();
    }

    private static final String HELP_PC = "Copy games from a shared folder on your PC, Mac or NAS over Wi-Fi. When a game "
            + "isn't on this device and your PC has it, its profile offers Get from PC. Share your ROMs folder on the PC "
            + "first (read access is enough). Use the PC's IP address, like 10.0.0.15 or 192.168.1.20, and the account you "
            + "sign in to the PC with (on Windows, your Microsoft account email and password, not the PIN). Both need to be "
            + "on the same Wi-Fi.";

    private void pcFields(final boolean on) {
        if (on) { // first, as it's what you come back here for once the PC is set up
            action(pcBusy && pcRefreshing ? "Reading your PC\u2026" : "Refresh PC list", new View.OnClickListener() {
                @Override
                public void onClick(View v) {
                    if (!pcBusy) pcRefresh();
                }
            });
            String sum = PcRoms.summary(this);
            if (pcRefreshing && !pcStatus.isEmpty()) text(pcStatus, 14, pcStatusColor);
            else text(sum.isEmpty() ? "Saved. The list of games on your PC hasn't been read yet." : "Connected. " + sum, 14, TEAL);
        }

        etPcHost = field("PC address, like 192.168.1.20", pcHost, false);
        etPcShare = field("Shared folder name, like ROMs", pcShare, false);
        etPcUser = field("Username", pcUser, false);
        etPcPass = field(on ? "Password (saved, type to change it)" : "Password", "", false);
        // shown as it's typed: a long password is hard to get right as dots. It is still marked as a password, so the
        // keyboard doesn't suggest words for it or remember it
        etPcPass.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_VISIBLE_PASSWORD);

        if (!pcRefreshing && !pcStatus.isEmpty()) text(pcStatus, 14, pcStatusColor);

        action(pcBusy && !pcRefreshing ? "Connecting\u2026" : "Test connection and save", new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                if (!pcBusy) pcTest();
            }
        });
        if (!on) return;

        PcRoms.Index idx = PcRoms.index(this);
        if (idx != null && !idx.folders.isEmpty()) {
            StringBuilder matched = new StringBuilder();
            List<String> loose = new ArrayList<String>();
            for (PcRoms.Folder f : idx.folders) {
                if (f.base.isEmpty()) {
                    if (!PcRoms.folderMap(this).has(f.name)) loose.add(f.name);
                    continue;
                }
                if (matched.length() > 0) matched.append("\n");
                matched.append(f.name).append("  \u2192  ").append(systemLabel(f.base));
            }
            if (matched.length() > 0) {
                text("System folders found on your PC", 15, TEXT);
                text(matched.toString(), 13, MUTED);
            }
            if (!loose.isEmpty()) {
                text("Folders not matched to a system", 15, GOLD);
                text("Pick the system each one holds, or leave it if it isn't a system folder.", 13, MUTED);
                for (final String name : loose) {
                    action("Pick system for \u201c" + name + "\u201d", new View.OnClickListener() {
                        @Override
                        public void onClick(View v) {
                            pcPickSystem(name);
                        }
                    });
                }
            }
            action("Change a system folder", new View.OnClickListener() {
                @Override
                public void onClick(View v) {
                    pcChangeFolder();
                }
            });
        }
        action("Remove PC", new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                pcKeepTyped();
                PcRoms.forget(SetupActivity.this);
                pcHost = "";
                pcShare = "";
                pcUser = "";
                pcStatus = "";
                render();
            }
        });
    }

    private void pcTest() {
        pcKeepTyped();
        pcRefreshing = false;
        final String host = pcHost.trim();
        final String share = pcShare.trim();
        final String user = pcUser.trim();
        String typed = etPcPass.getText().toString();
        final boolean newPass = !typed.isEmpty();
        final String pass = newPass ? typed : PcSecret.unlock(Prefs.get(this, PcRoms.K_PASS, ""));
        if (host.isEmpty() || share.isEmpty() || user.isEmpty() || pass.isEmpty()) {
            pcStatus = "Fill in the PC address, shared folder, username and password.";
            pcStatusColor = GOLD;
            render();
            return;
        }
        pcBusy = true;
        pcStatus = "Connecting to your PC\u2026";
        pcStatusColor = MUTED;
        render();
        new Thread(new Runnable() {
            @Override
            public void run() {
                String msg;
                int color;
                try {
                    PcRoms.open(host, share, user, pass).close();
                    PcRoms.save(SetupActivity.this, host, share, user, pass);
                    PcRoms.Index idx = PcRoms.scan(SetupActivity.this);
                    int systems = 0;
                    for (PcRoms.Folder f : idx.folders) if (!f.base.isEmpty()) systems++;
                    msg = "Connected \u00b7 " + systems + " system folder" + (systems == 1 ? "" : "s") + " \u00b7 "
                            + String.format(java.util.Locale.getDefault(), "%,d", idx.files.size()) + " files";
                    color = TEAL;
                } catch (Exception e) {
                    msg = PcRoms.explain(e);
                    color = GOLD;
                }
                final String m = msg;
                final int col = color;
                runOnUiThread(new Runnable() {
                    @Override
                    public void run() {
                        pcBusy = false;
                        pcStatus = m;
                        pcStatusColor = col;
                        if (!isFinishing() && !isDestroyed()) render();
                    }
                });
            }
        }).start();
    }

    private void pcRefresh() {
        pcKeepTyped();
        pcRefreshing = true;
        pcBusy = true;
        pcStatus = "Reading your PC\u2026";
        pcStatusColor = MUTED;
        render();
        new Thread(new Runnable() {
            @Override
            public void run() {
                String msg = "";
                int color = TEAL;
                try {
                    PcRoms.scan(SetupActivity.this);
                } catch (Exception e) {
                    msg = PcRoms.explain(e);
                    color = GOLD;
                }
                final String m = msg;
                final int col = color;
                runOnUiThread(new Runnable() {
                    @Override
                    public void run() {
                        pcBusy = false;
                        pcStatus = m;
                        pcStatusColor = col;
                        if (!isFinishing() && !isDestroyed()) render();
                    }
                });
            }
        }).start();
    }

    /** Lists every folder on the PC with what it's matched to, to put a wrong one right. */
    private void pcChangeFolder() {
        PcRoms.Index idx = PcRoms.index(this);
        if (idx == null) return;
        final List<String> names = new ArrayList<String>();
        List<String> labels = new ArrayList<String>();
        for (PcRoms.Folder f : idx.folders) {
            names.add(f.name);
            String now = !f.base.isEmpty() ? systemLabel(f.base)
                    : PcRoms.folderMap(this).has(f.name) ? "Not a system folder" : "Not matched";
            labels.add(f.name + "  \u2192  " + now);
        }
        new android.app.AlertDialog.Builder(this)
                .setTitle("Which folder do you want to change?")
                .setItems(labels.toArray(new String[0]), new android.content.DialogInterface.OnClickListener() {
                    @Override
                    public void onClick(android.content.DialogInterface d, int which) {
                        pcPickSystem(names.get(which));
                    }
                })
                .setNegativeButton("Cancel", null)
                .show();
    }

    private void pcPickSystem(final String folder) {
        pcKeepTyped();
        SystemMap m = systemsForWizard();
        final List<String> values = new ArrayList<String>();
        List<String> labels = new ArrayList<String>();
        values.add("");
        labels.add("Not a system folder");
        List<SystemMap.Sys> sorted = new ArrayList<SystemMap.Sys>();
        for (SystemMap.Sys s : m.all) {
            if (s.base.isEmpty()) sorted.add(s);
        }
        java.util.Collections.sort(sorted, new java.util.Comparator<SystemMap.Sys>() {
            @Override
            public int compare(SystemMap.Sys a, SystemMap.Sys b) {
                return systemLabel(a.folder).compareToIgnoreCase(systemLabel(b.folder));
            }
        });
        for (SystemMap.Sys s : sorted) {
            values.add(s.folder);
            labels.add(systemLabel(s.folder));
        }
        new android.app.AlertDialog.Builder(this)
                .setTitle("What does \u201c" + folder + "\u201d hold?")
                .setItems(labels.toArray(new String[0]), new android.content.DialogInterface.OnClickListener() {
                    @Override
                    public void onClick(android.content.DialogInterface d, int which) {
                        PcRoms.setFolder(SetupActivity.this, folder, values.get(which));
                        if (values.get(which).isEmpty()) render();
                        else pcRefresh(); // read the folder's games now
                    }
                })
                .setNegativeButton("Cancel", null)
                .show();
    }

    // ROM folders

    /** The system list, for telling what a folder holds. Loaded here when the app hasn't loaded it yet. */
    private SystemMap systemsForWizard() {
        SystemMap m = Shared.systems();
        if (m != null) return m;
        if (wizardSystems == null) wizardSystems = SystemMap.load(this);
        return wizardSystems;
    }

    private SystemMap wizardSystems;

    /**
     * What a picked folder holds: "" for a folder with a folder per system inside (gba, snes, "PS1" and so on), or the
     * system for a folder that holds one console's games, told by its own name ("PS2", "GameCube"). When it can't be
     * told it is treated as a folder per system, and the list says so, so the console can be picked by hand.
     */
    private String detectSystem(File dir) {
        SystemMap m = systemsForWizard();
        int inside = 0;
        File[] kids = dir.listFiles();
        if (kids != null) {
            for (File k : kids) {
                if (k.isDirectory() && !k.getName().startsWith(".") && m.systemForName(k.getName()) != null) inside++;
            }
        }
        String own = m.systemForName(dir.getName());
        if (inside >= 2 || (inside == 1 && own == null)) return "";
        return own == null ? "" : own;
    }

    /** How a system is shown in the folder list: its RetroAchievements name and folder, like "PlayStation 2 (ps2)". */
    private String systemLabel(String folder) {
        SystemMap.Sys s = systemsForWizard().byFolder(folder);
        String name = s == null || s.ra.isEmpty() ? folder : s.ra.get(0);
        if (s != null && s.hack) name += " hacks";
        return name.equals(folder) ? folder : name + " (" + folder + ")";
    }

    private void romFolderList() {
        if (romFolders.isEmpty()) text("Not chosen yet", 14, GOLD);

        SystemMap m = systemsForWizard();
        List<String> labels = new ArrayList<String>();
        List<String> values = new ArrayList<String>();
        List<SystemMap.Sys> sorted = new ArrayList<SystemMap.Sys>();
        for (SystemMap.Sys s : m.all) {
            if (s.base.isEmpty()) sorted.add(s);
        }
        java.util.Collections.sort(sorted, new java.util.Comparator<SystemMap.Sys>() {
            @Override
            public int compare(SystemMap.Sys a, SystemMap.Sys b) {
                return systemLabel(a.folder).compareToIgnoreCase(systemLabel(b.folder));
            }
        });
        labels.add("A folder for each system");
        values.add("");
        for (SystemMap.Sys s : sorted) {
            labels.add("Only " + systemLabel(s.folder));
            values.add(s.folder);
        }

        for (int i = 0; i < romFolders.size(); i++) {
            final int at = i;
            final Config.RomFolder f = romFolders.get(i);
            text((i + 1) + ". " + f.path + (i == 0 && romFolders.size() > 1 ? "   (used first)" : ""), 14, TEAL);

            File dir = new File(f.path);
            String what;
            int color = MUTED;
            if (!dir.isDirectory()) {
                what = hasFileAccess() ? "Not there right now (an SD card that is out?). Its games come back when it is." : "Allow file access to see what is in it.";
                color = GOLD;
            } else if (f.allSystems()) {
                int n = 0;
                File[] kids = dir.listFiles();
                if (kids != null) {
                    for (File k : kids) {
                        if (k.isDirectory() && !k.getName().startsWith(".") && m.systemForName(k.getName()) != null) n++;
                    }
                }
                if (n == 0) {
                    what = "No system folders found in it. If it holds one console's games, pick the console below.";
                    color = GOLD;
                } else {
                    what = n + (n == 1 ? " system folder found" : " system folders found");
                }
            } else {
                int n = 0;
                File[] kids = dir.listFiles();
                if (kids != null) {
                    for (File k : kids) {
                        if (!k.getName().startsWith(".")) n++;
                    }
                }
                what = "Holds " + systemLabel(f.system) + " games (" + n + (n == 1 ? " item" : " items") + ")";
            }
            text(what, 13, color);

            final List<String> myValues = new ArrayList<String>(values);
            List<String> myLabels = new ArrayList<String>(labels);
            if (!myValues.contains(f.system)) { // a system from your own systems.json, say
                myValues.add(f.system);
                myLabels.add("Only " + systemLabel(f.system));
            }
            Spinner sp = spinner(myLabels, myValues.indexOf(f.system));
            folderSpinners.add(sp);
            folderValues.add(myValues);
            sp.setOnItemSelectedListener(new android.widget.AdapterView.OnItemSelectedListener() {
                @Override
                public void onItemSelected(android.widget.AdapterView<?> parent, View view, int pos, long id) {
                    // Android reports the first selection too: only a real change redraws the list
                    if (at < romFolders.size() && pos >= 0 && pos < myValues.size() && !myValues.get(pos).equals(romFolders.get(at).system)) {
                        collect();
                        render();
                    }
                }

                @Override
                public void onNothingSelected(android.widget.AdapterView<?> parent) {
                }
            });

            LinearLayout row = new LinearLayout(this);
            row.setOrientation(LinearLayout.HORIZONTAL);
            Button remove = paint(new Button(this));
            remove.setText("Remove");
            remove.setAllCaps(false);
            remove.setOnClickListener(new View.OnClickListener() {
                @Override
                public void onClick(View v) {
                    collect();
                    romFolders.remove(at);
                    render();
                }
            });
            row.addView(remove);
            content.addView(row);
        }

        action(romFolders.isEmpty() ? "Choose ROMs folder" : "Add another ROM folder", new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                pickFolder(REQ_ROMS);
            }
        });
    }

    /** Saves the folder list, and the first ROMs folder on its own too for anything that only knows about one. */
    private void saveRomFolders() {
        put("romsFolders", Config.romFoldersJson(romFolders));
        String root = "", tree = "";
        for (Config.RomFolder f : romFolders) {
            if (f.allSystems()) {
                root = f.path;
                tree = f.tree;
                break;
            }
        }
        if (root.isEmpty() && !romFolders.isEmpty()) {
            root = romFolders.get(0).path;
            tree = romFolders.get(0).tree;
        }
        put("romsRoot", root);
        put("romsTree", tree);
    }

    private String folderSummary() {
        StringBuilder sb = new StringBuilder();
        if (frontend.equals("esde") && !esRoot.isEmpty()) {
            sb.append("downloaded_media: ").append(new File(esRoot, "downloaded_media").isDirectory() ? "found" : "not found").append("\n");
            sb.append("custom_systems/es_systems.xml: ").append(new File(esRoot, "custom_systems/es_systems.xml").isFile() ? "found" : "not found");
        }
        return sb.toString();
    }

    private void pickFolder(int request) {
        Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
        i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION
                | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION
                | Intent.FLAG_GRANT_PREFIX_URI_PERMISSION);
        try {
            startActivityForResult(i, request);
        } catch (Exception e) {
            Toast.makeText(this, "No folder picker is available on this device.", Toast.LENGTH_LONG).show();
        }
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == CloudSync.REQ_SIGN_IN) {
            CloudSync.onSignInResult(this, resultCode, data);
            // the account is saved in the background: show it when it is
            listRoot.postDelayed(this::redrawIfWelcome, 1500);
            listRoot.postDelayed(this::redrawIfWelcome, 4000);
            return;
        }
        if (resultCode != RESULT_OK || data == null || data.getData() == null) return;
        if (requestCode != REQ_ROMS && requestCode != REQ_ES && requestCode != REQ_DATA) return;

        Uri u = data.getData();
        try {
            getContentResolver().takePersistableUriPermission(u, Intent.FLAG_GRANT_READ_URI_PERMISSION);
        } catch (Exception ignored) {
        }
        String path = PathUtil.fromTree(u);
        if (path == null) {
            Toast.makeText(this, "Could not read that folder's location.", Toast.LENGTH_LONG).show();
            return;
        }
        collect();
        if (requestCode == REQ_ROMS) {
            if (Config.hasPath(romFolders, path)) {
                // Picked again: that renews its permission. A backup put back on a new install lists the folder
                // without one, and emulators that are handed the game through it (Mupen64Plus AE, ARMSX2) then
                // open at their own menu.
                String same = new Config.RomFolder(path, "", "").path;
                for (int n = 0; n < romFolders.size(); n++) {
                    Config.RomFolder f = romFolders.get(n);
                    if (f.path.equals(same)) romFolders.set(n, new Config.RomFolder(f.path, u.toString(), f.system));
                }
                Toast.makeText(this, "Permission for that folder is renewed.", Toast.LENGTH_LONG).show();
                render();
                return;
            }
            romFolders.add(new Config.RomFolder(path, u.toString(), detectSystem(new File(path))));
            if (frontend.equals("esde") && esRoot.isEmpty()) esRoot = guessEsRoot();
        } else if (requestCode == REQ_DATA) {
            dataRoot = path.endsWith("/" + DataStore.DEFAULT_FOLDER) ? path : path + "/" + DataStore.DEFAULT_FOLDER;
        } else {
            esRoot = path;
        }
        render();
    }

    private void redrawIfWelcome() {
        if (!isFinishing() && !isDestroyed() && step == 1) {
            collect();
            render();
        }
    }

    /** Applies the folder choices so the next steps can look at your real systems. */
    /** The chosen data folder, else the default when file access allows it, else empty (the app's private folder). */
    private String effectiveDataRoot() {
        if (!dataRoot.isEmpty()) return dataRoot;
        File def = DataStore.defaultRoot();
        return def == null ? "" : def.getPath();
    }

    private void applyFolders() {
        File dataBefore = DataStore.root(this);
        put("dataRoot", effectiveDataRoot()); // saved as a real path so it can't change if file access changes later
        saveRomFolders();
        put("esRoot", esRoot);
        put("frontend", frontend);
        Prefs.putInt(this, "useEsdeMedia", useEsdeMedia ? 1 : 0);
        Prefs.putInt(this, "launchboxArt", launchBoxArt ? 1 : 0);
        Config.load(this);
        DataStore.relocate(this, dataBefore, DataStore.root(this)); // moves what is already saved, in the background
        LaunchBoxArt.reset();
        EsdeImport.run(this, Config.ES_ROOT);
        Recipes.reset();
        Shared.reload(this);
    }

    /** Everything the emulator page lists, worked out off the main thread (it reads app lists and folders). */
    private static final class EmuData {
        final List<String> found = new ArrayList<String>();
        final List<Recipes.Recipe> recipes = new ArrayList<Recipes.Recipe>();
        final Map<String, String> pkgs = new HashMap<String, String>();
        final List<SystemMap.Sys> systems = new ArrayList<SystemMap.Sys>();
        final Map<String, List<String>> standalone = new HashMap<String, List<String>>();
        final Map<String, List<String>> cores = new HashMap<String, List<String>>();
        /** Apps with a launcher icon, as {package, name}, sorted by name, for your own launch commands. */
        final List<String[]> apps = new ArrayList<String[]>();
        boolean coresRead;
    }

    private volatile int emuGen;

    private void stepEmulators() {
        final int gen = ++emuGen;
        text(Shared.indexCurrent() ? "Looking for your emulators..." : "Scanning ROMs...", 14, MUTED);
        final String raPkgNow = raPackage;
        final Map<String, String> choices = new HashMap<String, String>(emuChoice);
        new Thread(new Runnable() {
            @Override
            public void run() {
                final EmuData d = new EmuData();
                try {
                    RaCores.refresh();
                    for (String pkg : RA_PACKAGES) {
                        try {
                            getPackageManager().getPackageInfo(pkg, 0);
                            d.found.add(pkg);
                        } catch (Exception ignored) {
                        }
                    }
                    for (Recipes.Recipe r : Recipes.all(SetupActivity.this)) {
                        String pkg = Recipes.installedPackage(SetupActivity.this, r);
                        d.recipes.add(r);
                        d.pkgs.put(r.id, pkg == null ? "" : pkg);
                    }
                    try {
                        android.content.pm.PackageManager pm = getPackageManager();
                        Intent main = new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER);
                        java.util.Set<String> seenPkg = new java.util.HashSet<String>();
                        for (android.content.pm.ResolveInfo ri : pm.queryIntentActivities(main, 0)) {
                            String pkg = ri.activityInfo.packageName;
                            if (pkg.equals(getPackageName()) || !seenPkg.add(pkg)) continue;
                            d.apps.add(new String[]{pkg, String.valueOf(ri.loadLabel(pm))});
                        }
                        java.util.Collections.sort(d.apps, new java.util.Comparator<String[]>() {
                            @Override
                            public int compare(String[] a, String[] b) {
                                return a[1].compareToIgnoreCase(b[1]);
                            }
                        });
                    } catch (Exception ignored) {
                    }
                    String raUse = d.found.isEmpty() ? "" : (raPkgNow.isEmpty() || !d.found.contains(raPkgNow) ? d.found.get(0) : raPkgNow);
                    d.coresRead = !raUse.isEmpty() && RaCores.installed(SetupActivity.this, raUse) != null;
                    // only systems you actually have ROMs for (ES-DE makes an empty folder for every system)
                    // folders added on the page before may still be scanning: wait for them (up to five minutes for a very
                    // big collection), unless you have left this page
                    for (int i = 0; i < 1500 && !Shared.indexCurrent() && gen == emuGen && step == 4; i++) {
                        try {
                            Thread.sleep(200);
                        } catch (InterruptedException ignored) {
                            break;
                        }
                    }
                    java.util.Set<String> withRoms = new java.util.HashSet<String>();
                    try {
                        for (RomIndex.Rom rom : Shared.index().all()) withRoms.add(rom.sys.folder);
                    } catch (Exception ignored) {
                    }
                    for (SystemMap.Sys sys : Shared.systems().all) {
                        if (!withRoms.contains(sys.folder)) continue;
                        List<String> st = new ArrayList<String>();
                        for (String id : sys.standalones) {
                            String p = d.pkgs.get(id);
                            if (p != null && !p.isEmpty()) st.add(id);
                        }
                        List<String> cores = new ArrayList<String>();
                        if (!raUse.isEmpty()) {
                            String curVal = choices.containsKey(sys.folder) ? choices.get(sys.folder) : get("emu." + sys.folder, "");
                            curVal = RaCores.usableChoice(SetupActivity.this, curVal);
                            String curCore = curVal.startsWith("retroarch:") ? curVal.substring(10).split("@")[0] : "";
                            cores = RaCores.forSystem(SetupActivity.this, sys, raUse, curCore);
                            // with another RetroArch installed as well (the 32-bit one, say), its cores are offered too
                            cores = new ArrayList<String>(cores);
                            for (String pkg : d.found) {
                                if (pkg.equals(raUse)) continue;
                                for (String c : RaCores.forSystem(SetupActivity.this, sys, pkg, curVal.endsWith("@" + pkg) ? curCore : "")) {
                                    cores.add(c + "@" + pkg);
                                }
                            }
                        }
                        d.systems.add(sys);
                        d.standalone.put(sys.folder, st);
                        d.cores.put(sys.folder, cores);
                    }
                } catch (Exception ignored) {
                }
                runOnUiThread(new Runnable() {
                    @Override
                    public void run() {
                        if (isFinishing() || isDestroyed() || gen != emuGen || step != 4) return;
                        content = listRoot;
                        listRoot.removeAllViews();
                        emuSpinners.clear();
                        spRa = null;
                        buildEmulators(d);
                        restoreFocus();
                    }
                });
            }
        }).start();
    }

    /** A button that shows or hides a group of rows under it. */
    private void addDropdown(final String label, final LinearLayout box, boolean open) {
        final Button toggle = action(label, null);
        box.setVisibility(open ? View.VISIBLE : View.GONE);
        toggle.setText(label + (open ? "  \u25b4" : "  \u25be"));
        toggle.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                boolean show = box.getVisibility() != View.VISIBLE;
                box.setVisibility(show ? View.VISIBLE : View.GONE);
                toggle.setText(label + (show ? "  \u25b4" : "  \u25be"));
            }
        });
        content.addView(box);
    }

    private void buildEmulators(EmuData d) {
        if (editing != null) {
            customCommandForm(d);
            return;
        }
        List<String> found = d.found;
        Sec installed = openSection("installed", "Installed Emulators", "", TEAL, HELP_INSTALLED, null, false);
        final LinearLayout installedBox = new LinearLayout(this);
        installedBox.setOrientation(LinearLayout.VERTICAL);
        final LinearLayout notInstalled = new LinearLayout(this);
        notInstalled.setOrientation(LinearLayout.VERTICAL);
        notInstalled.setVisibility(View.GONE);
        int have = 0, missing = 0;
        // RetroArch is an emulator too (it runs every system that has a core)
        if (found.isEmpty()) {
            missing++;
            TextView t = text("RetroArch", 14, MUTED);
            content.removeView(t);
            notInstalled.addView(t);
        } else {
            have++;
            TextView t = text("Found: RetroArch", 14, TEAL);
            content.removeView(t);
            installedBox.addView(t);
            // which RetroArch to use, when there is more than one (64-bit, 32-bit)
            int sel = Math.max(0, found.indexOf(raPackage));
            raFound = new ArrayList<String>(found);
            List<String> raLabels = new ArrayList<String>();
            for (String pkg : found) {
                raLabels.add(RaCores.versionName(pkg));
            }
            spRa = labeledSpinner("RetroArch to use", raLabels, sel);
            final String shown = found.get(sel);
            spRa.setOnItemSelectedListener(new android.widget.AdapterView.OnItemSelectedListener() {
                @Override
                public void onItemSelected(android.widget.AdapterView<?> parent, View view, int position, long id) {
                    if (step != 4 || position >= raFound.size() || raFound.get(position).equals(shown)) return;
                    raPackage = raFound.get(position); // every row below is about this RetroArch now, so list them again
                    render();
                }

                @Override
                public void onNothingSelected(android.widget.AdapterView<?> parent) {
                }
            });
            View raRow = (View) spRa.getParent();
            content.removeView(raRow);
            installedBox.addView(raRow);
        }
        for (Recipes.Recipe r : d.recipes) {
            String pkg = d.pkgs.get(r.id);
            if (pkg != null && !pkg.isEmpty()) {
                have++;
                TextView t = text("Found: " + r.label + " (" + pkg + ")", 14, TEAL);
                content.removeView(t);
                installedBox.addView(t);
            } else {
                missing++;
                TextView t = text(r.label, 14, MUTED);
                content.removeView(t);
                notInstalled.addView(t);
            }
        }
        if (have == 0) {
            TextView none = text("None found yet", 14, MUTED);
            content.removeView(none);
            installedBox.addView(none);
        }
        addDropdown("Installed (" + have + ")", installedBox, true);
        if (missing > 0) {
            addDropdown("Not installed (" + missing + ")", notInstalled, false);
        }
        installed.status.setText(have + " found");
        endSection();
        Sec per = openSection("emus", "Choose Default Emulator per System", "", TEAL, HELP_PER_SYSTEM, null, true);
        int systemsShown = 0;

        // One choice per system folder you have: every standalone emulator that is installed and can play it,
        // then the RetroArch cores for it.
        boolean haveRa = !found.isEmpty();
        emuValues.clear();
        boolean any = false;
        // One row per system, in alphabetical order. Folders of the same system (several arcade folders, say) share
        // a row, and the emulator picked there is used for all of them.
        java.util.TreeMap<String, List<SystemMap.Sys>> groups = new java.util.TreeMap<String, List<SystemMap.Sys>>(String.CASE_INSENSITIVE_ORDER);
        Map<String, Object[]> rowData = new HashMap<String, Object[]>();
        for (SystemMap.Sys sys : d.systems) {
            List<String> items = new ArrayList<String>();
            List<String> values = new ArrayList<String>();
            for (String id : d.standalone.get(sys.folder)) {
                Recipes.Recipe r = Recipes.byId(this, id);
                if (r == null) continue;
                items.add((id.startsWith(CustomLaunch.ID_PREFIX) ? "Your command: " : "Standalone: ") + r.label);
                values.add("standalone:" + id);
            }
            for (String c : d.cores.get(sys.folder)) {
                items.add("RetroArch: " + c);
                values.add("retroarch:" + c);
            }
            if (items.isEmpty()) continue;

            any = true;
            String cur = emuChoice.containsKey(sys.folder) ? emuChoice.get(sys.folder) : get("emu." + sys.folder, "");
            cur = RaCores.usableChoice(this, cur);
            if (cur.endsWith("@" + raInUse())) cur = cur.substring(0, cur.indexOf('@')); // that one is the usual RetroArch now
            int sel = values.indexOf(cur);
            if (sel < 0 && cur.equals("retroarch")) { // an older install saved just "retroarch": the system's own core
                for (int i = 0; i < values.size(); i++) {
                    if (values.get(i).startsWith("retroarch:")) {
                        sel = i;
                        break;
                    }
                }
            }
            // the recommended one: the first emulator that isn't opt-in, so an opt-in one is never the default
            int recommended = 0;
            for (int i = 0; i < values.size(); i++) {
                String v = values.get(i);
                Recipes.Recipe r = v.startsWith("standalone:") ? Recipes.byId(this, v.substring(11)) : null;
                if (r == null || !r.optIn) {
                    recommended = i;
                    break;
                }
            }
            if (sel < 0) {
                sel = recommended;
                // it was set to a RetroArch that has been uninstalled: save the one shown instead
                if (cur.indexOf('@') > 0) emuChoice.put(sys.folder, values.get(recommended));
            }
            emuValues.put(sys.folder, values);
            List<String> pretty = new ArrayList<String>();
            for (String it : items) pretty.add(prettyEmu(it));
            String rowName = systemName(sys);
            if (!groups.containsKey(rowName)) {
                groups.put(rowName, new ArrayList<SystemMap.Sys>());
                rowData.put(rowName, new Object[]{pretty, values, sel, recommended});
            }
            groups.get(rowName).add(sys);
        }
        for (Map.Entry<String, List<SystemMap.Sys>> g : groups.entrySet()) {
            Object[] r = rowData.get(g.getKey());
            @SuppressWarnings("unchecked") List<String> pretty = (List<String>) r[0];
            @SuppressWarnings("unchecked") List<String> values = (List<String>) r[1];
            emuRow(g.getValue(), g.getKey(), pretty, values, (Integer) r[2], (Integer) r[3]);
            systemsShown++;
        }
        if (!any) {
            text(d.systems.isEmpty() ? "No games were found in your ROM folders. Check the folders on the previous page."
                    : "None of the emulators installed here play the games in your ROM folders. Install the ones you use, then "
                    + "come back to this page.", 13, MUTED);
        }
        per.status.setText(systemsShown + (systemsShown == 1 ? " system" : " systems"));
        endSection();
        customCommandList();
    }
    // your own launch commands (see CustomLaunch)

    /** The command being added or changed on the emulator page, or null when the page shows the usual list. */
    private CustomLaunch.Command editing;
    private EditText etCustName, etCustAct, etCustCmd;
    private Spinner spCustSys, spCustApp;
    private CheckBox cbCustDual;
    private final List<String> custSysValues = new ArrayList<String>();
    private final List<String> custAppValues = new ArrayList<String>();

    private static final String HELP_INSTALLED = "The emulators found on this device, and which RetroArch to use when "
            + "both the 32-bit and 64-bit versions are installed. A single system can still use the other one, below. Install "
            + "an emulator and come back here to use it.";
    private static final String HELP_PER_SYSTEM = "Each system starts with the recommended emulator already picked. Change any "
            + "you like: installed standalone emulators and RetroArch cores are offered, from both the "
            + "32-bit and 64-bit RetroArch if you have both. Only systems you have ROMs for are "
            + "listed. A single game can still use another emulator from its own profile.";
    private static final String HELP_CUSTOM = "For an emulator this app doesn't know, or to start a console a different way. "
            + "Commands use ES-DE's format, so you can copy one from ES-DE's es_find_rules.xml or es_systems.xml. Once added, "
            + "the command is picked for its console, and you can switch back at any time.";

    private void customCommandList() {
        List<CustomLaunch.Command> list = CustomLaunch.all(this);
        openSection("custom", "Custom Launch Commands (Advanced)", list.isEmpty() ? "None" : String.valueOf(list.size()), MUTED, HELP_CUSTOM, null, false);
        for (final CustomLaunch.Command c : list) {
            StringBuilder sb = new StringBuilder(c.label.isEmpty() ? c.pkg : c.label);
            if (!c.systems.isEmpty()) sb.append("  (").append(android.text.TextUtils.join(", ", c.systems)).append(")");
            text(sb.toString(), 14, TEAL);
            action("Edit", new View.OnClickListener() {
                @Override
                public void onClick(View v) {
                    collect();
                    editing = c;
                    render();
                }
            });
        }
        action("Add a launch command", new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                collect();
                editing = new CustomLaunch.Command();
                render();
            }
        });
        endSection();
    }

    private void customCommandForm(EmuData d) {
        final CustomLaunch.Command c = editing;
        final boolean isNew = c.id.isEmpty();
        spCustSys = null;
        spCustApp = null;
        text(isNew ? "New launch command" : "Change launch command", 17, TEXT);

        text("Name", 14, TEXT);
        etCustName = field("Like \"DuckStation (my settings)\"", c.label, false);

        text("Console", 14, TEXT);
        custSysValues.clear();
        List<String> sysLabels = new ArrayList<String>();
        for (SystemMap.Sys s : d.systems) {
            String base = s.base.isEmpty() ? s.folder : s.base;
            if (custSysValues.contains(base)) continue;
            custSysValues.add(base);
            sysLabels.add(systemLabel(base));
        }
        String curSys = c.systems.isEmpty() ? "" : c.systems.get(0);
        if (!curSys.isEmpty() && !custSysValues.contains(curSys)) {
            custSysValues.add(curSys);
            sysLabels.add(systemLabel(curSys));
        }
        if (custSysValues.isEmpty()) {
            text("No consoles with ROMs were found yet. Add your ROM folders in the previous step first.", 13, GOLD);
        } else {
            spCustSys = spinner(sysLabels, Math.max(0, custSysValues.indexOf(curSys)));
        }

        text("App", 14, TEXT);
        custAppValues.clear();
        List<String> appLabels = new ArrayList<String>();
        for (String[] a : d.apps) {
            custAppValues.add(a[0]);
            appLabels.add(a[1] + " (" + a[0] + ")");
        }
        if (!c.pkg.isEmpty() && !custAppValues.contains(c.pkg)) { // saved for an app that isn't installed right now
            custAppValues.add(c.pkg);
            appLabels.add(c.pkg + " (not installed)");
        }
        spCustApp = spinner(appLabels, Math.max(0, custAppValues.indexOf(c.pkg)));

        text("Activity (optional)", 14, TEXT);
        text("The screen of the app to open, like .EmulationActivity or com.example.emu.MainActivity. Leave it empty to let "
                + "Android pick from the command.", 13, MUTED);
        etCustAct = field(".EmulationActivity", c.activity, false);

        text("Command", 14, TEXT);
        text("%ACTION%, %CATEGORY%, %DATA%, %MIMETYPE%, %EXTRA_name%, %EXTRABOOL_name%, %EXTRAINTEGER_name%, %EXTRALONG_name%, "
                + "%EXTRAARRAY_name% and %ACTIVITY_CLEAR_TASK% work. For the game use %ROMSAF% (a content address), %ROM% "
                + "(the file path), %ROMFILEURI% or %BASENAME%. An %EMULATOR_...% part is skipped, since the app is picked above.", 13, MUTED);
        etCustCmd = field("%ACTION%=android.intent.action.VIEW %DATA%=%ROMSAF%", c.command, true);
        etCustCmd.setSingleLine(false);
        etCustCmd.setMinLines(3);
        etCustCmd.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_MULTI_LINE | InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS);

        cbCustDual = new CheckBox(this);

        cbCustDual.setButtonTintList(android.content.res.ColorStateList.valueOf(GOLD));
        cbCustDual.setText("Shows both screens itself (like a DS emulator), so it starts on the bottom screen");
        cbCustDual.setTextColor(TEXT);
        cbCustDual.setTextSize(14);
        cbCustDual.setChecked(c.dual);
        content.addView(cbCustDual);

        action("Save", new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                saveCustomCommand(c, isNew);
            }
        });
        action("Cancel", new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                editing = null;
                render();
            }
        });
        if (!isNew) {
            action("Delete", new View.OnClickListener() {
                @Override
                public void onClick(View v) {
                    deleteCustomCommand(c);
                }
            });
        }
    }

    private void saveCustomCommand(CustomLaunch.Command c, boolean isNew) {
        int app = spCustApp == null ? -1 : spCustApp.getSelectedItemPosition();
        if (app < 0 || app >= custAppValues.size()) {
            Toast.makeText(this, "Pick the app this command opens.", Toast.LENGTH_LONG).show();
            return;
        }
        int sys = spCustSys == null ? -1 : spCustSys.getSelectedItemPosition();
        if (sys < 0 || sys >= custSysValues.size()) {
            Toast.makeText(this, "Pick the console this command is for.", Toast.LENGTH_LONG).show();
            return;
        }
        List<CustomLaunch.Command> list = CustomLaunch.all(this);
        CustomLaunch.Command saved = c;
        if (isNew) {
            saved = new CustomLaunch.Command();
            saved.id = CustomLaunch.newId(list);
            list.add(saved);
        } else {
            for (CustomLaunch.Command x : list) {
                if (x.id.equals(c.id)) saved = x;
            }
        }
        saved.pkg = custAppValues.get(app);
        saved.label = etCustName.getText().toString().trim();
        if (saved.label.isEmpty()) saved.label = (String) spCustApp.getSelectedItem();
        saved.activity = etCustAct.getText().toString().trim();
        saved.command = etCustCmd.getText().toString().trim();
        saved.dual = cbCustDual.isChecked();
        saved.systems.clear();
        saved.systems.add(custSysValues.get(sys));

        CustomLaunch.Parsed p = CustomLaunch.parse(saved);
        CustomLaunch.saveAll(this, list);
        Recipes.reset();
        Shared.reload(this);

        // use it for its console right away, including a folder named your own way for the same console
        String value = "standalone:" + saved.id;
        SystemMap m = Shared.systems();
        if (m != null) {
            for (SystemMap.Sys s : m.all) {
                String base = s.base.isEmpty() ? s.folder : s.base;
                if (!saved.systems.contains(base)) continue;
                emuChoice.put(s.folder, value);
                put("emu." + s.folder, value);
            }
        }
        if (!p.unknown.isEmpty()) {
            Toast.makeText(this, "Saved. These parts weren't understood and are left out: "
                    + android.text.TextUtils.join(" ", p.unknown), Toast.LENGTH_LONG).show();
        } else {
            Toast.makeText(this, "Saved and picked for " + systemLabel(saved.systems.get(0)) + ".", Toast.LENGTH_SHORT).show();
        }
        editing = null;
        render();
    }

    private void deleteCustomCommand(CustomLaunch.Command c) {
        List<CustomLaunch.Command> list = CustomLaunch.all(this);
        for (int i = list.size() - 1; i >= 0; i--) {
            if (list.get(i).id.equals(c.id)) list.remove(i);
        }
        CustomLaunch.saveAll(this, list);
        // consoles and games that used it go back to the usual emulator
        String value = "standalone:" + c.id;
        for (Map.Entry<String, ?> e : Prefs.all(this).entrySet()) {
            String k = e.getKey();
            if ((k.startsWith("emu.") || k.startsWith("gemu.")) && value.equals(e.getValue())) Prefs.remove(this, k);
        }
        List<String> drop = new ArrayList<String>();
        for (Map.Entry<String, String> e : emuChoice.entrySet()) {
            if (value.equals(e.getValue())) drop.add(e.getKey());
        }
        for (String k : drop) emuChoice.remove(k);
        Recipes.reset();
        Shared.reload(this);
        editing = null;
        render();
    }


    private static final String HELP_ONE = "Off by default, so the tracker and the games each get a screen. Turn it on to "
            + "show the tracker and the game art together on one screen, then pick that screen with Use Screen.";
    private static final String HELP_USE = "With One Screen Only on, the tracker and the game art use this screen. Games "
            + "open on the other one.";
    private static final String HELP_TRACKER = "The screen the tracker is on while you browse. Bottom Screen is the default. "
            + "Top Screen puts the tracker on top and the fan art, cartridge and header on the bottom; when a game starts, "
            + "the screens swap back so the game plays on the game screen.";
    private static final String HELP_GAME = "The screen that shows game art and runs your games. Top Screen is the default.";
    private static final String HELP_SIZE = "Compact shows the most on screen. Pick a larger size if text is too small. You "
            + "can also change the text size in the tracker's menu, under Display, along with the theme, tile view "
            + "and other display settings.";
    private static final List<String> SCREEN_CHOICES = java.util.Arrays.asList("Top Screen", "Bottom Screen");

    private void stepScreens() {
        if (DisplayPicker.hasTwoScreens(this)) {
            final boolean one = singleScreen;
            toggleRow("one", "One Screen Only", one, HELP_ONE, null, () -> singleScreen = !one);
            if (singleScreen) {
                selectRow("use", "Use Screen", java.util.Arrays.asList("Top Screen", "Bottom Screen"), "top".equals(singleWhich) ? 0 : 1,
                        HELP_USE, null, i -> singleWhich = i == 0 ? "top" : "bottom");
            } else {
                selectRow("tracker", "Tracker Screen", SCREEN_CHOICES, "top".equals(trackerScreen) ? 0 : 1, HELP_TRACKER, null,
                        i -> trackerScreen = i == 0 ? "top" : "bottom");
                // the game screen is the top one unless the bottom one was picked (-1 means the larger, top, screen)
                final int[] phys = DisplayPicker.physicalPair(this);
                int gsel = phys != null && topDisplay == phys[1] ? 1 : 0;
                selectRow("game", "Game Screen", SCREEN_CHOICES, gsel, HELP_GAME, null,
                        i -> topDisplay = i == 0 || phys == null ? -1 : phys[1]);
            }
        }
        int zsel = 1;
        List<String> zooms = new ArrayList<String>();
        for (int i = 0; i < ZOOM_LABELS.length; i++) {
            zooms.add(ZOOM_LABELS[i]);
            if (ZOOM_VALUES[i] == cssWidth) zsel = i;
        }
        selectRow("size", "Display Size", zooms, zsel, HELP_SIZE, null, i -> cssWidth = ZOOM_VALUES[i]);
    }

    private static final String HELP_FINISH = "Press B on a page to go back and change it. Press R (Finish) to start the tracker.";

    private void stepFinish() {
        // each page says "All set" in green, or what still needs doing in gold
        boolean files = hasFileAccess(), usage = ArtWatch.hasUsageAccess(this);
        summary(1, "Your Data", !files ? "File Access needed" : !usage ? "Usage Access needed" : null);
        RaLogin.Result login = raKnown();
        summary(2, "Accounts", !raFilled() ? "RetroAchievements not set"
                : login != null && login.refused() ? "RetroAchievements login not accepted"
                : login == null ? "RetroAchievements login not checked" : null);
        summary(3, "Folders", romFolders.isEmpty() ? "No ROM folder"
                : frontend.equals("esde") && esRoot.isEmpty() ? "ES-DE folder not chosen" : null);
        summary(4, "Emulators", null);
        summary(5, "Screens", null);
        if (info != null) info.showInfo("You're All Set", HELP_FINISH, null);
    }

    /** A row on the last page: a page's name and how it stands. Picking it goes back to that page. */
    private void summary(final int page, String name, String needs) {
        Sec s = card("sum" + page, name, needs == null ? "All Set" : needs, needs == null ? TEAL : GOLD, HELP_FINISH, null);
        s.header.setOnClickListener(v -> {
            collect();
            step = page;
            render();
        });
    }

    // navigation
    private void collect() {
        if (etUser != null) raUser = etUser.getText().toString().trim();
        if (etKey != null) raKey = etKey.getText().toString().replaceAll("\\s+", ""); // a pasted key can bring spaces along
        if (etSgdb != null) sgdbKey = etSgdb.getText().toString().trim();
        if (spRa != null) {
            int p = spRa.getSelectedItemPosition();
            if (p >= 0 && p < raFound.size()) raPackage = raFound.get(p);
        }
        for (Map.Entry<String, Spinner> e : emuSpinners.entrySet()) {
            List<String> values = emuValues.get(e.getKey());
            int p = e.getValue().getSelectedItemPosition();
            if (values != null && p >= 0 && p < values.size()) emuChoice.put(e.getKey(), values.get(p));
        }
        if (cbSingle != null) singleScreen = cbSingle.isChecked();
        if (spSingle != null) singleWhich = spSingle.getSelectedItemPosition() == 0 ? "top" : "bottom";
        for (int i = 0; i < folderSpinners.size() && i < romFolders.size(); i++) {
            List<String> values = folderValues.get(i);
            int p = folderSpinners.get(i).getSelectedItemPosition();
            if (p < 0 || p >= values.size()) continue;
            Config.RomFolder f = romFolders.get(i);
            if (!values.get(p).equals(f.system)) romFolders.set(i, new Config.RomFolder(f.path, f.tree, values.get(p)));
        }
        if (spDisplay != null) {
            int p = spDisplay.getSelectedItemPosition();
            topDisplay = (p <= 0 || p - 1 >= displayIds.size()) ? -1 : displayIds.get(p - 1);
        }
        if (spZoom != null) {
            int p = spZoom.getSelectedItemPosition();
            if (p >= 0 && p < ZOOM_VALUES.length) cssWidth = ZOOM_VALUES[p];
        }
    }

    private void goBack() {
        collect();
        if (editing != null) { // Back leaves the launch command form without saving
            editing = null;
            render();
            return;
        }
        if (step == 0) {
            closeWizard();
            return;
        }
        raNext = false;
        step--;
        render();
    }

    private void goNext() {
        collect();
        if (editing != null) {
            Toast.makeText(this, "Save or cancel the launch command first.", Toast.LENGTH_LONG).show();
            return;
        }
        if (step == 2 && !raReady()) return;
        if (step == 3) {
            if (romFolders.isEmpty()) {
                Toast.makeText(this, "Add your ROMs folder first.", Toast.LENGTH_LONG).show();
                return;
            }
            applyFolders();
        }
        if (step == LAST_STEP) {
            save();
            return;
        }
        step++;
        render();
    }

    private void save() {
        put("raUser", raUser);
        put("raKey", raKey);
        if (!raUser.equals(origUser) || !raKey.equals(origKey)) {
            put("credsRev", String.valueOf(System.currentTimeMillis()));
        }

        put("dataRoot", effectiveDataRoot());
        saveRomFolders();
        put("esRoot", esRoot);
        put("frontend", frontend);
        Prefs.putInt(this, "launchboxArt", launchBoxArt ? 1 : 0);
        String ra = raPackage;
        if (ra.isEmpty()) {
            // Next was pressed on the emulator step before it had finished looking: use the RetroArch that is installed
            for (String pkg : RA_PACKAGES) {
                try {
                    getPackageManager().getPackageInfo(pkg, 0);
                    ra = pkg;
                    break;
                } catch (Exception ignored) {
                }
            }
        }
        put("raPackage", ra.isEmpty() ? "com.retroarch.aarch64" : ra);
        put("siteUrl", siteUrl.startsWith("http") ? siteUrl : Config.DEFAULT_URL);
        put("sgdbKey", sgdbKey);
        Prefs.putInt(this, "useEsdeMedia", useEsdeMedia ? 1 : 0);
        Prefs.putInt(this, "cssWidth", cssWidth);
        DisplayPicker.save(this, topDisplay);
        DisplayPicker.saveSingle(this, singleScreen, singleWhich);
        put("trackerScreen", trackerScreen);
        boolean trackerTop = "top".equals(trackerScreen) && !singleScreen;
        if (trackerTop != "1".equals(get("trackerOnTop", "0"))) ScreenSwap.setWanted(this, trackerTop);

        for (Map.Entry<String, String> e : emuChoice.entrySet()) {
            put("emu." + e.getKey(), e.getValue());
        }

        Config.load(this);
        Recipes.reset();
        for (Recipes.Recipe r : Recipes.all(this)) {
            String pkg = Recipes.installedPackage(this, r);
            if (pkg != null) put("pkg." + r.id, pkg);
        }
        Prefs.setSetupDone(this, true);
        EsdeImport.run(this, Config.ES_ROOT);
        Shared.reload(this);

        finished = true;
        closeWizard();
    }

    /** Closes the wizard and removes it from the recent-apps list too, so it does not stay open in the taskbar. */
    private void closeWizard() {
        closing = true;
        running = false; // so the main screen, resuming as this closes, does not bring the wizard back
        put("wizardDraft", "");
        tellClosed();
        finishAndRemoveTask();
    }
}
