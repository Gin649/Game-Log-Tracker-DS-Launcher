package com.gin649.gltdslauncher;

import android.app.Activity;
import android.app.ActivityOptions;
import android.app.DownloadManager;
import android.content.Context;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.os.Environment;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.view.inputmethod.InputMethodManager;
import android.webkit.DownloadListener;
import android.webkit.JavascriptInterface;
import android.webkit.URLUtil;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import androidx.webkit.WebViewAssetLoader;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

import org.json.JSONObject;

/** The bottom screen: the tracker in a WebView, or the logo while setup is open. */
public class MainActivity extends Activity {

    private static final int REQ_FILE = 1;
    private static final int REQ_PICK_ROMS = 2;
    private static final int REQ_SAVE_FOLDER = 41;
    private static final int REQ_CONTROLS_FOLDER = 42;
    /** The emulator a Save Manager folder is being picked for. */
    private String saveFolderEmu = "";
    private static final int BG = Color.rgb(21, 18, 31);

    private FrameLayout root;
    private LinearLayout splash;
    private TextView splashHint;
    private WebView webView;
    private ValueCallback<Uri[]> filePathCallback;
    private boolean hadStorage;
    private WebViewAssetLoader assetLoader;
    private boolean relaunching;
    /** Marks the intent that moves the running tracker to the other screen. */
    private static final String EXTRA_SCREEN_MOVE = "screenMove";
    /** How long a move is given before it is checked, and the tracker is reopened on that screen instead. */
    private static final long MOVE_CHECK_MS = 700;
    /** Where you were in the tracker (tab, open game, scroll), carried over when it has to be reopened on the other screen. */
    private static String pendingView;
    /** The running tracker screen, so the in-app web viewer can hand a link back to it. */
    private static MainActivity current;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        ScreenSwap.init(this);

        // Asked to move the tracker to the other screen, but Android made a second one instead of moving it: the
        // running one moves itself (see moveTracker), so this copy just goes away.
        if (getIntent().getBooleanExtra(EXTRA_SCREEN_MOVE, false) && current != null) {
            relaunching = true;
            finish();
            return;
        }

        // The tracker lives on the bottom screen (the top one with "Tracker on top screen"), whichever screen it was
        // opened from.
        int bottom = DisplayPicker.trackerDisplayId(this);
        if (bottom >= 0 && DisplayPicker.displayOf(this) != bottom
                && !getIntent().getBooleanExtra("movedToBottom", false)) {
            Intent again = new Intent(this, MainActivity.class);
            again.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_MULTIPLE_TASK);
            again.putExtra("movedToBottom", true);
            try {
                ActivityOptions options = ActivityOptions.makeBasic();
                options.setLaunchDisplayId(bottom);
                startActivity(again, options.toBundle());
                relaunching = true;
                finish();
                return;
            } catch (Exception ignored) {
                // couldn't move it; carry on here
            }
        }

        // Closed unexpectedly three times in a row: open safe mode instead of trying a fourth time.
        if (SafeModeActivity.onAppStart(this)) {
            relaunching = true;
            finish();
            return;
        }

        // Android closed the tracker while a game ran: add the time it missed, and look after the game again if it still runs
        ArtWatch.recover(this, true);
        current = this;
        CrashReports.sendIfAuto(getApplicationContext()); // "Always send crash reports" is on: a waiting one goes now
        // The screen is only kept on while a game runs (see gameState); in the menus Android's own screen timeout applies.
        if (ArtWatch.gameInFront()) getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        // A tracker opened again on the other screen while a game runs keeps the controller with the game, like the old one.
        if (ArtWatch.gameInFront()) getWindow().addFlags(WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE);
        // art is only for the top screen: once, set it on for a two-screen device and off for a single-screen one
        if (Prefs.getInt(this, "artDefaultsV1", 0) == 0) {
            int on = DisplayPicker.hasTwoScreens(this) ? 1 : 0;
            Prefs.putInt(this, "useEsdeMedia", on);
            Prefs.putInt(this, "launchboxArt", on);
            Prefs.putInt(this, "artDefaultsV1", 1);
        }
        Config.load(this);
        Shared.init(this);
        RaMedia.init(this);
        // Shared.init has just started a scan; without this, the first resume would start a second one right behind it
        try {
            hadStorage = Environment.isExternalStorageManager();
        } catch (Exception ignored) {
        }

        root = new FrameLayout(this);
        root.setBackgroundColor(BG);

        splash = new LinearLayout(this);
        splash.setOrientation(LinearLayout.VERTICAL);
        splash.setGravity(Gravity.CENTER);
        splash.setBackgroundColor(BG);
        splash.setClickable(true);

        ImageView logo = new ImageView(this);
        logo.setImageResource(R.drawable.logo);
        logo.setScaleType(ImageView.ScaleType.FIT_CENTER);
        int size = Math.round(Math.min(getResources().getDisplayMetrics().widthPixels,
                getResources().getDisplayMetrics().heightPixels) * 0.5f);
        splash.addView(logo, new LinearLayout.LayoutParams(size, size));

        splashHint = new TextView(this);
        splashHint.setTextColor(Color.rgb(228, 169, 63));
        splashHint.setTextSize(16);
        splashHint.setGravity(Gravity.CENTER);
        splashHint.setPadding(0, 24, 0, 0);
        splash.addView(splashHint);

        splash.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                if (SetupActivity.running) bringSetupToFront();
                else openSetup();
            }
        });

        root.addView(splash, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        setContentView(root);
        PadRouter.attach(this);
        TopPanel.attachHost(this);

        SetupActivity.setListener(new SetupActivity.Listener() {
            @Override
            public void onClosed(final boolean completed) {
                runOnUiThread(new Runnable() {
                    @Override
                    public void run() {
                        Boolean closed = SetupActivity.takeClosed(); // null when onResume got there first
                        if (closed != null) onSetupClosed(closed);
                    }
                });
            }
        });

        if (Prefs.setupDone(this)) {
            startTracker();
            UpdateChecker.check(this);
            RemoteConfig.refreshInBackground(this); // newer emulator and system setups, once a day
            RaCatalog.refreshInBackground(this); // RetroAchievements' supported-ROM lists, once a day
            NeoGeoGames.warm(this);
            CacheDb.tidySoon(this);
        } else {
            splashHint.setText("Setting up...");
            openSetup();
        }
    }

    private void onSetupClosed(boolean completed) {
        if (isFinishing() || isDestroyed()) return;
        boolean newLogin = SetupActivity.takeLoginSaved();
        if (completed || (newLogin && Prefs.setupDone(this))) {
            recreate();
        } else if (Prefs.setupDone(this)) {
            splash.setVisibility(View.GONE);
        } else {
            splashHint.setText("Tap to continue setup");
        }
    }

    /** The wizard is already open in its own task (you left the app and came back): show it again. */
    private void bringSetupToFront() {
        Intent i = new Intent(this, SetupActivity.class);
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_REORDER_TO_FRONT);
        try {
            startActivity(i);
        } catch (Exception ignored) {
        }
    }

    /**
     * Opens the setup wizard full screen. With two screens the settings go on the top screen and the explanations
     * (and the typing, since the keyboard works on the bottom screen) on the bottom one. With one screen it is the
     * tracker's screen.
     */
    void openSetup() {
        if (SetupActivity.running) return;
        splash.setVisibility(View.VISIBLE);
        splashHint.setText("Setup is open");

        // A setup task left over from before (Android can keep it after the app was closed) would reopen on the
        // screen it was first opened on. Setup isn't running, so any such task is stale: remove it first.
        try {
            android.app.ActivityManager am = (android.app.ActivityManager) getSystemService(ACTIVITY_SERVICE);
            for (android.app.ActivityManager.AppTask t : am.getAppTasks()) {
                android.content.ComponentName base = t.getTaskInfo().baseActivity;
                if (base != null && base.getClassName().equals(SetupActivity.class.getName())) t.finishAndRemoveTask();
            }
        } catch (Exception ignored) {
        }

        Intent i = new Intent(this, SetupActivity.class);
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        int id = DisplayPicker.trackerDisplayId(this);
        if (DisplayPicker.hasTwoScreens(this)) {
            // the settings go on the top (larger) screen; the explanations and the typing on the bottom one
            int[] screens = DisplayPicker.physicalPair(this);
            if (screens != null) id = screens[0];
        }
        try {
            if (id >= 0) {
                ActivityOptions options = ActivityOptions.makeBasic();
                options.setLaunchDisplayId(id);
                startActivity(i, options.toBundle());
            } else {
                startActivity(i);
            }
        } catch (Exception e) {
            startActivity(i);
        }
    }

    /**
     * Lays the tracker out at the chosen number of CSS pixels and lets the WebView scale that to
     * the real width of the bottom screen, so the page always fits no matter what the display
     * density is reported as.
     */
    private void applyViewport(WebView view) {
        applyViewport(view, false);
    }

    /** With onlyIfOff, nothing is done when the page already fits the screen, as laying it out again takes a moment. */
    private void applyViewport(WebView view, boolean onlyIfOff) {
        int css = Prefs.getInt(this, "cssWidth", 720);
        if (css <= 0) css = 720;
        // "Tracker on top screen": the big screen shows everything smaller (5/8 of the size), so more fits
        if (onTopScreen()) css = Math.round(css * 1.6f);
        // Set to a width one pixel off first and then to the real one a frame later. Setting the same width again does
        // nothing, so after the screen was off (lid closed) the WebView kept a scale worked out while the screen had
        // another size, and the page ran off the right edge until the app was closed.
        // The page fits when it is as wide as asked for and drawn exactly as wide as the view is on the screen.
        String fits = "var v=window.visualViewport;if(v&&Math.abs(v.width-" + css + ")<1.5"
                + "&&Math.abs(v.width*v.scale*window.devicePixelRatio-" + view.getWidth() + ")<4)return;";
        String js = "(function(){" + (onlyIfOff ? fits : "") + "var m=document.querySelector('meta[name=viewport]');"
                + "if(!m){m=document.createElement('meta');m.name='viewport';"
                + "(document.head||document.documentElement).appendChild(m);}"
                + "var c=function(w){m.setAttribute('content','width='+w+',user-scalable=no,viewport-fit=cover');};"
                + "c(" + (css + 1) + ");requestAnimationFrame(function(){c(" + css + ");});})();";
        view.evaluateJavascript(js, null);
    }

    /** Fits the page again once the screen has settled (its size can still change just after it turns on). */
    private void refitSoon() {
        if (root == null) return;
        // several of these can come at once (the lid opening is a resume and a few screen changes): one is enough
        root.removeCallbacks(refit);
        root.removeCallbacks(refitCheck);
        root.postDelayed(refit, 300);
        root.postDelayed(refitCheck, 1200);
    }

    private final Runnable refit = () -> { if (webView != null) applyViewport(webView); };
    private final Runnable refitCheck = () -> { if (webView != null) applyViewport(webView, true); };

    // Turning the screen off and on (closing and opening the lid) doesn't always reach the app as a change of
    // configuration, so the screen's own on/off and size changes are watched too.
    private android.hardware.display.DisplayManager.DisplayListener displayWatch;

    private void watchDisplay() {
        if (displayWatch != null) return;
        try {
            android.hardware.display.DisplayManager dm =
                    (android.hardware.display.DisplayManager) getSystemService(DISPLAY_SERVICE);
            if (dm == null) return;
            displayWatch = new android.hardware.display.DisplayManager.DisplayListener() {
                @Override public void onDisplayAdded(int id) { }
                @Override public void onDisplayRemoved(int id) { }
                @Override public void onDisplayChanged(int id) {
                    if (id == DisplayPicker.displayOf(MainActivity.this)) refitSoon();
                }
            };
            dm.registerDisplayListener(displayWatch, new android.os.Handler(android.os.Looper.getMainLooper()));
        } catch (Exception ignored) {
            displayWatch = null;
        }
    }

    private void unwatchDisplay() {
        if (displayWatch == null) return;
        try {
            ((android.hardware.display.DisplayManager) getSystemService(DISPLAY_SERVICE)).unregisterDisplayListener(displayWatch);
        } catch (Exception ignored) {
        }
        displayWatch = null;
    }

    /** True while the tracker is on the top screen of a two-screen device. */
    private boolean onTopScreen() {
        int top = DisplayPicker.topDisplayId(this);
        return top >= 0 && DisplayPicker.displayOf(this) == top;
    }

    /** Moved to the other screen: lay the page out again for that screen's size. */
    @Override
    public void onConfigurationChanged(android.content.res.Configuration newConfig) {
        super.onConfigurationChanged(newConfig);
        if (webView != null) applyViewport(webView);
        refitSoon();
    }

    /**
     * Serves the bundled files with the right type for scripts and WebAssembly. Android guesses the type from the file
     * name, and some versions don't know .wasm or .mjs; a module script or worker with the wrong type is refused, which
     * left unpacking a 7z or rar patch waiting forever on some devices.
     */
    private static final class TypedAssets implements WebViewAssetLoader.PathHandler {
        private final WebViewAssetLoader.PathHandler inner;
        TypedAssets(WebViewAssetLoader.PathHandler inner) { this.inner = inner; }
        @Override
        public WebResourceResponse handle(String path) {
            WebResourceResponse r = inner.handle(path);
            if (r == null || path == null) return r;
            String p = path.toLowerCase(java.util.Locale.ROOT);
            if (p.endsWith(".wasm")) r.setMimeType("application/wasm");
            else if (p.endsWith(".js") || p.endsWith(".mjs")) r.setMimeType("text/javascript");
            return r;
        }
    }

    /**
     * Calls the RetroAchievements Web API straight from the app. There is no CORS check outside the
     * browser, so the tracker does not need the Worker or any public proxy for these requests.
     */
    private WebResourceResponse fetchRetroAchievements(Uri u) {
        String endpoint = u.getPath().substring(4);
        if (!endpoint.matches("API_[A-Za-z]+\\.php")) return errorResponse(400, "Bad request");
        String q = u.getEncodedQuery();
        String target = "https://retroachievements.org/API/" + endpoint + (q == null ? "" : "?" + q);
        try {
            java.net.HttpURLConnection c = (java.net.HttpURLConnection) new java.net.URL(target).openConnection();
            c.setConnectTimeout(8000);
            c.setReadTimeout(15000);
            c.setRequestProperty("Accept", "application/json");
            // a name RetroAchievements can recognise, rather than Android's default one
            c.setRequestProperty("User-Agent", "GameLogTrackerDSLauncher/" + BuildConfig.VERSION_NAME);
            int code = c.getResponseCode();
            java.io.InputStream in = code >= 400 ? c.getErrorStream() : c.getInputStream();
            if (in == null) in = new java.io.ByteArrayInputStream(new byte[0]);
            if (code >= 300 && code < 400) code = 502;
            java.util.Map<String, String> headers = new java.util.HashMap<String, String>();
            headers.put("Cache-Control", "no-store");
            return new WebResourceResponse("application/json", "UTF-8", code,
                    code >= 400 ? "Error" : "OK", headers, in);
        } catch (Exception e) {
            return errorResponse(502, "Bad gateway");
        }
    }

    /** Streams one ROM file to the page (used by the ROM hack panel). The token comes from ThorBridge.findRom. */
    private WebResourceResponse serveRom(String token) {
        java.io.File f = ThorBridge.romForToken(token);
        if (f == null) return errorResponse(404, "Not found");
        try {
            java.util.Map<String, String> headers = new java.util.HashMap<String, String>();
            headers.put("Cache-Control", "no-store");
            headers.put("Content-Length", String.valueOf(f.length()));
            return new WebResourceResponse("application/octet-stream", null, 200, "OK", headers,
                    new java.io.FileInputStream(f));
        } catch (Exception e) {
            return errorResponse(500, "Could not read the file");
        }
    }

    /** Streams one picture from your frontend's media to the page (box art for games RetroAchievements doesn't have). */
    /** An installed app's icon as a small PNG, for the Apps tab. */
    private WebResourceResponse serveAppIcon(String pkg) {
        if (!pkg.matches("[A-Za-z0-9._]+")) return errorResponse(404, "Not found");
        try {
            android.graphics.drawable.Drawable d = getPackageManager().getApplicationIcon(pkg);
            int size = 96;
            android.graphics.Bitmap bmp = android.graphics.Bitmap.createBitmap(size, size, android.graphics.Bitmap.Config.ARGB_8888);
            android.graphics.Canvas c = new android.graphics.Canvas(bmp);
            d.setBounds(0, 0, size, size);
            d.draw(c);
            java.io.ByteArrayOutputStream out = new java.io.ByteArrayOutputStream();
            bmp.compress(android.graphics.Bitmap.CompressFormat.PNG, 100, out);
            bmp.recycle();
            java.util.Map<String, String> headers = new java.util.HashMap<String, String>();
            headers.put("Cache-Control", "max-age=3600");
            return new WebResourceResponse("image/png", null, 200, "OK", headers, new java.io.ByteArrayInputStream(out.toByteArray()));
        } catch (Exception e) {
            return errorResponse(404, "Not found");
        }
    }

    private WebResourceResponse serveArt(String token) {
        java.io.File f = ThorBridge.artForToken(token);
        if (f == null) return errorResponse(404, "Not found");
        String n = f.getName().toLowerCase(java.util.Locale.ROOT);
        String type = n.endsWith(".pdf") ? "application/pdf" : n.endsWith(".png") ? "image/png" : n.endsWith(".webp") ? "image/webp" : n.endsWith(".gif") ? "image/gif" : "image/jpeg";
        try {
            java.util.Map<String, String> headers = new java.util.HashMap<String, String>();
            headers.put("Cache-Control", "no-store");
            return new WebResourceResponse(type, null, 200, "OK", headers, new java.io.FileInputStream(f));
        } catch (Exception e) {
            return errorResponse(500, "Could not read the file");
        }
    }

    /** The cartridge or disc picture for a game tile (Cart view), or 404 when there is none and the tile keeps its icon. */
    private WebResourceResponse serveCart(Uri u) {
        try {
            java.io.File f = CartArt.find(this, u.getQueryParameter("t"), u.getQueryParameter("c"),
                    u.getQueryParameter("g"), u.getQueryParameter("i"), "1".equals(u.getQueryParameter("h")), true);
            if (f == null) return errorResponse(404, "Not found");
            java.util.Map<String, String> headers = new java.util.HashMap<String, String>();
            headers.put("Cache-Control", "max-age=604800");
            return new WebResourceResponse("image/webp", null, 200, "OK", headers, new java.io.FileInputStream(f));
        } catch (Exception e) {
            return errorResponse(404, "Not found");
        }
    }

    /** Starts the start-up animation over this screen (single-screen devices). False when the page isn't up. */
    static boolean playStartupHere() {
        final MainActivity a = current;
        if (a == null || a.webView == null) return false;
        a.runOnUiThread(new Runnable() {
            @Override
            public void run() {
                if (a.webView != null) a.webView.evaluateJavascript("window.GLTCrt&&window.GLTCrt.start()", null);
            }
        });
        return true;
    }

    /** Runs a bit of script in the page, from any thread. */
    static void callPage(final String js) {
        final MainActivity a = current;
        if (a == null) return;
        a.runOnUiThread(new Runnable() {
            @Override
            public void run() {
                if (a.webView != null) a.webView.evaluateJavascript(js, null);
            }
        });
    }

    static void stopStartupHere() {
        final MainActivity a = current;
        if (a == null) return;
        a.runOnUiThread(new Runnable() {
            @Override
            public void run() {
                if (a.webView != null) a.webView.evaluateJavascript("window.GLTCrt&&window.GLTCrt.stop()", null);
            }
        });
    }

    /**
     * While a game runs on the top screen, the launcher window on the bottom screen still takes touches (scroll a guide,
     * tap things) but can't take the keys, so the controller stays with the game. It is let go again when the game closes.
     */
    static void lockForGame(final boolean lock) {
        final MainActivity a = current;
        if (a == null) return;
        a.runOnUiThread(new Runnable() {
            @Override
            public void run() {
                if (a.isFinishing() || a.isDestroyed()) return;
                int f = WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE;
                try {
                    if (lock) a.getWindow().addFlags(f);
                    else a.getWindow().clearFlags(f);
                } catch (Exception ignored) {
                }
                a.gameState(lock);
            }
        });
    }

    // "Dim bottom screen while playing" (Display, off unless switched on). While a game runs, the tracker dims after
    // 30 seconds without a touch: the window asks for a low brightness and a dark layer covers the page, which on an
    // OLED screen uses less power by itself even if the device ignores the brightness. A tap wakes it (that tap does
    // nothing else) and the 30 seconds start again. It doesn't dim while a guide, a manual or a walkthrough is open.
    private static final long DIM_MS = 30000;
    private View dimLayer;
    private boolean dimmed;
    private boolean swallowTouch; // the rest of the tap that woke the screen

    static boolean dimWhilePlaying(android.content.Context c) {
        return "1".equals(Prefs.get(c, "dimWhilePlaying", "0"));
    }

    static void setDimWhilePlaying(android.content.Context c, boolean on) {
        Prefs.put(c, "dimWhilePlaying", on ? "1" : "0");
        final MainActivity a = current;
        if (a != null) a.runOnUiThread(() -> a.gameState(ArtWatch.gameInFront()));
    }

    /** Time was added to a game afterwards (see ArtWatch.catchUp): the page reads it again. */
    static void timeAdded() {
        final MainActivity a = current;
        if (a == null) return;
        a.runOnUiThread(() -> {
            if (a.webView != null) a.webView.evaluateJavascript("window.thorTimeAdded&&window.thorTimeAdded()", null);
        });
    }

    /** A game started (true) or closed (false). */
    void gameState(boolean running) {
        try {
            if (running) getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        } catch (Exception ignored) {
        }
        if (root == null) return;
        root.removeCallbacks(dimNow);
        if (running && dimWhilePlaying(this)) root.postDelayed(dimNow, DIM_MS);
        else undim();
    }

    private final Runnable dimNow = new Runnable() {
        @Override
        public void run() {
            if (dimmed || !ArtWatch.gameInFront() || !dimWhilePlaying(MainActivity.this) || isFinishing()) return;
            if (webView == null) { setDim(true); return; }
            // reading a guide or a manual, or watching a walkthrough: stay bright and look again later
            webView.evaluateJavascript("window.glReading?window.glReading():false", value -> {
                if ("true".equals(value)) root.postDelayed(dimNow, DIM_MS);
                else if (ArtWatch.gameInFront()) setDim(true);
            });
        }
    };

    private void undim() {
        if (dimmed) setDim(false);
    }

    private void setDim(boolean on) {
        dimmed = on;
        try {
            if (on && dimLayer == null) {
                dimLayer = new View(this);
                dimLayer.setBackgroundColor(0x59000000); // 35% black: dimmer, but unlocks can still be read as they come in
                dimLayer.setClickable(false);
                root.addView(dimLayer, new FrameLayout.LayoutParams(
                        ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
            }
            if (dimLayer != null) {
                dimLayer.bringToFront();
                dimLayer.setVisibility(on ? View.VISIBLE : View.GONE);
            }
            WindowManager.LayoutParams lp = getWindow().getAttributes();
            lp.screenBrightness = on ? 0.2f : WindowManager.LayoutParams.BRIGHTNESS_OVERRIDE_NONE;
            getWindow().setAttributes(lp);
        } catch (Exception ignored) {
        }
    }

    @Override
    public boolean dispatchTouchEvent(MotionEvent ev) {
        int act = ev.getActionMasked();
        if (act == MotionEvent.ACTION_DOWN) {
            swallowTouch = dimmed;
            if (dimmed) undim();
            if (root != null && ArtWatch.gameInFront() && dimWhilePlaying(this)) {
                root.removeCallbacks(dimNow);
                root.postDelayed(dimNow, DIM_MS);
            }
        }
        if (swallowTouch) {
            if (act == MotionEvent.ACTION_UP || act == MotionEvent.ACTION_CANCEL) swallowTouch = false;
            return true;
        }
        return super.dispatchTouchEvent(ev);
    }

    /**
     * With no game running the tracker must take the controller. The game lock (above) could be left on when the tracker
     * swapped screens while a game was closing, which left the controller doing nothing at all with "Tracker on top
     * screen"; this lets it go and gives the page the keys again.
     */
    void releaseControllerIfIdle() {
        if (ArtWatch.gameInFront() || isFinishing() || isDestroyed()) return;
        try {
            getWindow().clearFlags(WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE);
        } catch (Exception ignored) {
        }
        if (webView != null && !SetupActivity.running) webView.requestFocus();
    }

    /** The tracker that is up right now, or null. */
    static MainActivity running() {
        return current;
    }

    /** Sends a description found in the background to the page. */
    static void deliverDescription(final String reqId, final String text) {
        final MainActivity a = current;
        if (a == null) return;
        a.runOnUiThread(new Runnable() {
            @Override
            public void run() {
                if (a.webView == null) return;
                a.webView.evaluateJavascript("window.thorDescription&&window.thorDescription("
                        + JSONObject.quote(reqId) + "," + JSONObject.quote(text) + ")", null);
            }
        });
    }

    /** Sends a found picture address to the page. */
    static void deliverCustomArt(final String id, final String url) {
        final MainActivity a = current;
        if (a == null) return;
        a.runOnUiThread(new Runnable() {
            @Override
            public void run() {
                if (a.webView == null) return;
                a.webView.evaluateJavascript("window.thorCustomArt&&window.thorCustomArt("
                        + JSONObject.quote(id) + "," + JSONObject.quote(url) + ")", null);
            }
        });
    }

    private WebResourceResponse errorResponse(int code, String reason) {
        return new WebResourceResponse("application/json", "UTF-8", code, reason,
                new java.util.HashMap<String, String>(), new java.io.ByteArrayInputStream(new byte[0]));
    }

    private void startTracker() {
        if (webView != null) return;

        webView = new WebView(this);
        // Android washes a focused view in grey/white when a controller is used; the page draws its own highlight
        webView.setDefaultFocusHighlightEnabled(false);
        webView.setBackgroundColor(BG);

        WebSettings ws = webView.getSettings();
        ws.setJavaScriptEnabled(true);
        ws.setDomStorageEnabled(true);
        ws.setAllowFileAccess(false);
        ws.setMediaPlaybackRequiresUserGesture(false);
        ws.setUseWideViewPort(true);
        ws.setLoadWithOverviewMode(true);
        // No pinch zoom anywhere: a pinch only changes how many tiles show (pinch-tiles.js). Guides and manuals have their
        // own text size and zoom buttons.
        // Link-outs (Need Cheats?, GameFAQs, ...) open a window from script. A controller press doesn't count as a
        // touch, so without this Android blocks them; they then go to the in-app viewer through shouldOverrideUrlLoading.
        ws.setJavaScriptCanOpenWindowsAutomatically(true);
        ws.setSupportZoom(false);
        ws.setBuiltInZoomControls(false);
        ws.setDisplayZoomControls(false);
        ws.setUserAgentString(ws.getUserAgentString() + " GLTThor/1");
        // The WebView draws the parts of the page just off screen ahead of time, so fast scrolling with the stick or
        // a swipe doesn't show blank patches or stutter while they catch up. Costs a little memory.
        ws.setOffscreenPreRaster(true);

        // The tracker is bundled in assets/www and served from https://appassets.androidplatform.net/assets/...
        // That is a real https origin, so IndexedDB, fetch to the Cloudflare workers and CORS all behave normally.
        assetLoader = new WebViewAssetLoader.Builder()
                .setDomain(Config.APP_HOST_BUILTIN)
                .addPathHandler("/assets/", new TypedAssets(new WebViewAssetLoader.AssetsPathHandler(this)))
                .build();

        webView.addJavascriptInterface(new ThorBridge(this), "ThorBridge");
        webView.addJavascriptInterface(new PadNative(), "PadNative");

        webView.setWebViewClient(new WebViewClient() {
            // The page's own process stopped. Without this, Android closes the whole app. Instead the tracker reopens
            // (a crash counts towards safe mode; the system freeing memory doesn't).
            @Override
            public boolean onRenderProcessGone(WebView view, android.webkit.RenderProcessGoneDetail detail) {
                if (detail == null || detail.didCrash()) SafeModeActivity.noteCrash(MainActivity.this);
                CrashReports.saveWebViewGone(MainActivity.this, detail == null || detail.didCrash());
                try {
                    root.removeView(view);
                    view.destroy();
                } catch (Exception ignored) {
                }
                if (view == webView) webView = null;
                relaunching = true;
                try {
                    Intent again = new Intent(MainActivity.this, MainActivity.class);
                    again.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TASK);
                    startActivity(again);
                } catch (Exception ignored) {
                }
                finish();
                return true;
            }

            @Override
            public void onPageStarted(WebView view, String url, android.graphics.Bitmap favicon) {
                super.onPageStarted(view, url, favicon);
                applyViewport(view);
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                super.onPageFinished(view, url);
                applyViewport(view);
                String v = pendingView;
                pendingView = null;
                if (v != null && !"null".equals(v)) {
                    view.evaluateJavascript("window.thorRestoreView&&window.thorRestoreView(" + v + ")", null);
                }
            }

            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                Uri u = request.getUrl();
                // RetroAchievements pictures come from the device once seen (RaMedia); null lets them load as before
                if (RaMedia.handles(u)) return RaMedia.serve(u, request.getMethod());
                if (Config.APP_HOST_BUILTIN.equals(u.getHost()) && u.getPath() != null
                        && u.getPath().startsWith("/ra/")) {
                    return fetchRetroAchievements(u);
                }
                if (Config.APP_HOST_BUILTIN.equals(u.getHost()) && u.getPath() != null
                        && u.getPath().startsWith("/rom/")) {
                    return serveRom(u.getPath().substring(5));
                }
                if (Config.APP_HOST_BUILTIN.equals(u.getHost()) && u.getPath() != null
                        && u.getPath().startsWith("/appicon/")) {
                    return serveAppIcon(u.getPath().substring(9));
                }
                if (Config.APP_HOST_BUILTIN.equals(u.getHost()) && u.getPath() != null
                        && u.getPath().startsWith("/art/")) {
                    return serveArt(u.getPath().substring(5));
                }
                if (Config.APP_HOST_BUILTIN.equals(u.getHost()) && u.getPath() != null
                        && u.getPath().startsWith("/cart/")) {
                    return serveCart(u);
                }
                return assetLoader.shouldInterceptRequest(u);
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri u = request.getUrl();
                if (Config.APP_HOST.equals(u.getHost())) return false;
                String scheme = u.getScheme() == null ? "" : u.getScheme().toLowerCase();
                if (scheme.equals("http") || scheme.equals("https")) {
                    // web pages open in the app's own viewer, which Back or a swipe closes again
                    WebViewerActivity.open(MainActivity.this, u.toString(), "");
                    return true;
                }
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, u));
                } catch (Exception ignored) {
                }
                return true;
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (request.isForMainFrame()) {
                    view.loadDataWithBaseURL(null,
                            "<html><body style='background:#15121f;color:#ece8f7;font-family:sans-serif;padding:24px'>"
                                    + "<h3 style='color:#e4a93f'>Could not load the tracker</h3>"
                                    + "<p>Check the connection, then try again.</p>"
                                    + "<p><a style='color:#59c9a5' href='" + Config.START_URL + "'>Retry</a></p>"
                                    + "</body></html>",
                            "text/html", "UTF-8", null);
                }
            }
        });

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView w, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (filePathCallback != null) filePathCallback.onReceiveValue(null);
                filePathCallback = callback;
                try {
                    startActivityForResult(params.createIntent(), REQ_FILE);
                } catch (Exception e) {
                    filePathCallback = null;
                    return false;
                }
                return true;
            }
        });

        webView.setDownloadListener(new DownloadListener() {
            @Override
            public void onDownloadStart(String url, String userAgent, String contentDisposition,
                                        String mimeType, long contentLength) {
                // blob: downloads are handed to the app by the tracker's own code (thor.js)
                if (!url.startsWith("http")) return;
                String name = URLUtil.guessFileName(url, contentDisposition, mimeType);
                DownloadManager.Request r = new DownloadManager.Request(Uri.parse(url));
                r.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
                r.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, name);
                ((DownloadManager) getSystemService(DOWNLOAD_SERVICE)).enqueue(r);
            }
        });

        root.addView(webView, 0, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        splash.setVisibility(View.GONE);
        // The page starts with no game open, so the top screen starts on the logo too. Without this, the game on show
        // before the app was recreated (after Launcher settings, say) would stay there.
        Shared.showLogo();
        webView.loadUrl(Config.START_URL);
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (relaunching) return;
        ArtWatch.cameBack(this); // time played while Android had the tracker paused, before the page shows it
        releaseControllerIfIdle();
        // Back over another app (Discord, say) while a game runs: Android makes the tracker the app that takes the keys,
        // but the game lock leaves it no window that can. A button press then waits 5 seconds and Android reports the
        // app as not responding. So the tracker takes the controller until the game screen is touched (see below).
        // Only when the tracker was hidden behind that app: a tap on the tracker while a game runs also brings it back
        // here, and then the controller has to stay with the game.
        boolean backFromHidden = cameBackFromHidden;
        cameBackFromHidden = false;
        if (ArtWatch.gameInFront() && backFromHidden) {
            try {
                getWindow().clearFlags(WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE);
            } catch (Exception ignored) {
            }
        }
        watchDisplay();
        refitSoon(); // back after the lid was closed: make sure the page fits the screen again
        if (webView != null) {
            webView.onResume();
            webView.evaluateJavascript("window.thorResumed&&window.thorResumed()", null);
            webView.evaluateJavascript("window.GLTCrt&&window.GLTCrt.stop()", null); // back from the game: drop the static
        }

        boolean granted = Environment.isExternalStorageManager();
        if (granted && !hadStorage) Shared.rescan();
        else if (granted) {
            // ROMs copied over while the app was in the background. Back from a game you played, nothing was copied, so
            // the folders are only looked at again if the last look was a while ago; back from any other app (a file
            // manager, say), they are looked at again as before.
            boolean fromGame = ArtWatch.endedAt > 0
                    && android.os.SystemClock.elapsedRealtime() - ArtWatch.endedAt < 3 * 60 * 1000;
            Shared.rescanIfOlderThan(fromGame ? 15 * 60 * 1000 : 60000);
        }
        hadStorage = granted;

        UpdateChecker.resumePendingInstall(this);
        if (webView != null) {
            UpdateChecker.check(this); // once a day at most; the first look is made at start-up
            RemoteConfig.refreshInBackground(this);
            RaCatalog.refreshInBackground(this);
        }
        if (SetupActivity.running && splash != null && splash.getVisibility() == View.VISIBLE) {
            bringSetupToFront();
            return;
        }
        // The wizard closed while this screen was behind it: act on that now, whether or not the message got through.
        Boolean closed = SetupActivity.running ? null : SetupActivity.takeClosed();
        if (closed != null) {
            onSetupClosed(closed);
            if (closed) return; // the screen is being rebuilt with the new settings
        }
        if (Prefs.setupDone(this)) ensureArtScreen();
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        // Losing it to one of the tracker's own windows (the date picker, a list of choices) isn't the game taking the
        // controller. Locked then, the tracker had no window left for the keys once that closed: no keyboard came up,
        // and the next button press made Android report the app as not responding.
        if (!hasFocus && !topResumed) giveControllerToGame();
    }

    // True while Android counts the tracker as the app in use. Its own pop-ups don't change that; touching the game does.
    private boolean topResumed;

    @Override
    public void onTopResumedActivityChanged(boolean isTopResumedActivity) {
        super.onTopResumedActivityChanged(isTopResumedActivity);
        topResumed = isTopResumedActivity;
        if (!isTopResumedActivity) giveControllerToGame();
    }

    /** The game was touched and took the controller back: lock it to the game again. */
    private void giveControllerToGame() {
        if (!ArtWatch.gameInFront() || isFinishing() || isDestroyed()) return;
        try {
            getWindow().addFlags(WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE);
        } catch (Exception ignored) {
        }
    }

    // Set when the tracker was out of sight (another app covered it) and is coming back, see onResume
    private boolean cameBackFromHidden;
    // False when the tracker was stopped because the screen went off. Sleeping and waking the device mid-game also
    // stops and restarts it, and that must not count as coming back from another app, or the controller left the game.
    private boolean stoppedWithScreenOn;

    @Override
    protected void onStop() {
        super.onStop();
        started = false;
        boolean on = true;
        try {
            android.os.PowerManager pm = (android.os.PowerManager) getSystemService(POWER_SERVICE);
            if (pm != null) on = pm.isInteractive();
        } catch (Exception ignored) {
        }
        stoppedWithScreenOn = on;
    }

    // On screen, even when something see-through is over it or the game's screen is the one in use
    private boolean started;

    @Override
    protected void onStart() {
        super.onStart();
        started = true;
    }

    /** True while the tracker can be seen, so no other app covers it. */
    static boolean showing() {
        final MainActivity a = current;
        return a != null && a.started && !a.isFinishing();
    }

    /**
     * Home was pressed on the tracker's own screen while a game runs. Android then hands the keys to the tracker, which
     * needs a window that can take them (see onResume). The game gets them back when its screen is touched.
     */
    static void takeController() {
        final MainActivity a = current;
        if (a == null) return;
        a.runOnUiThread(() -> {
            if (a.isFinishing() || a.isDestroyed()) return;
            try {
                a.getWindow().clearFlags(WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE);
            } catch (Exception ignored) {
            }
        });
    }

    @Override
    protected void onRestart() {
        super.onRestart();
        cameBackFromHidden = stoppedWithScreenOn;
    }

    @Override
    protected void onPause() {
        PadRouter.reset();
        if (webView != null) webView.onPause();
        super.onPause();
    }

    /** Sends a link picked in the in-app web viewer to the tracker page (saved as a walkthrough video). */
    static void deliverLink(final String url) {
        final MainActivity a = current;
        if (a == null) return;
        a.runOnUiThread(new Runnable() {
            @Override
            public void run() {
                if (a.webView == null) return;
                a.webView.evaluateJavascript("window.thorWalkthroughLink&&window.thorWalkthroughLink("
                        + JSONObject.quote(url) + ")", null);
            }
        });
    }

    @Override
    protected void onDestroy() {
        unwatchDisplay();
        if (root != null) {
            root.removeCallbacks(dimNow);
            root.removeCallbacks(refit);
            root.removeCallbacks(refitCheck);
        }
        if (current == this) current = null;
        if (relaunching && webView != null) {
            // reopened on the other screen: stop this copy of the page so its timers don't keep running
            try {
                root.removeView(webView);
                webView.destroy();
            } catch (Exception ignored) {
            }
            webView = null;
        }
        if (!relaunching) {
            PadRouter.detach(this);
            TopPanel.detachHost(this);
            SetupActivity.setListener(null);
        }
        super.onDestroy();
    }

    /**
     * Moves the running tracker to this screen. Android normally moves the window as it is, so nothing reloads. If it
     * doesn't move, the tracker is reopened on that screen and put back where you were.
     */
    static void moveTracker(final int displayId) {
        final MainActivity a = current;
        if (a == null || displayId < 0) return;
        a.runOnUiThread(new Runnable() {
            @Override
            public void run() {
                if (a.isFinishing() || a.isDestroyed()) return;
                if (DisplayPicker.displayOf(a) == displayId) {
                    a.releaseControllerIfIdle(); // already there
                    return;
                }
                Intent i = new Intent(a, MainActivity.class);
                i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_REORDER_TO_FRONT);
                i.putExtra(EXTRA_SCREEN_MOVE, true);
                try {
                    ActivityOptions options = ActivityOptions.makeBasic();
                    options.setLaunchDisplayId(displayId);
                    a.startActivity(i, options.toBundle());
                } catch (Exception ignored) {
                }
                a.root.postDelayed(new Runnable() {
                    @Override
                    public void run() {
                        if (current != a || a.isFinishing() || a.isDestroyed()) return;
                        if (DisplayPicker.trackerDisplayId(a) != displayId) return; // swapped again since
                        if (DisplayPicker.displayOf(a) != displayId) a.reopenOn(displayId);
                        else {
                            if (a.webView != null) a.applyViewport(a.webView); // in case the size change came early
                            a.releaseControllerIfIdle();
                        }
                    }
                }, MOVE_CHECK_MS);
            }
        });
    }

    /** The window couldn't be moved: open a new tracker on that screen, back where you were, and close this one. */
    private void reopenOn(final int displayId) {
        if (webView == null) return;
        webView.evaluateJavascript("window.thorSaveView?window.thorSaveView():null", new ValueCallback<String>() {
            @Override
            public void onReceiveValue(String value) {
                if (isFinishing() || isDestroyed()) return;
                pendingView = value; // a quoted string, ready to hand back to the page
                Intent again = new Intent(MainActivity.this, MainActivity.class);
                again.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_MULTIPLE_TASK);
                again.putExtra("movedToBottom", true);
                try {
                    ActivityOptions options = ActivityOptions.makeBasic();
                    options.setLaunchDisplayId(displayId);
                    startActivity(again, options.toBundle());
                    relaunching = true;
                    if (current == MainActivity.this) current = null;
                    finish();
                } catch (Exception e) {
                    pendingView = null; // stay where it is
                }
            }
        });
    }

    /** Moves the art screen to this screen, or reopens it there if it won't move. */
    static void moveArt(final int displayId) {
        final MainActivity a = current;
        if (a == null || displayId < 0) return;
        a.runOnUiThread(new Runnable() {
            @Override
            public void run() {
                if (a.isFinishing() || a.isDestroyed() || SetupActivity.running) return;
                if (!ArtActivity.alive) {
                    a.ensureArtScreen();
                    return;
                }
                if (ArtActivity.displayNow() == displayId) return;
                a.showArtScreen(); // the art screen is singleTask: this moves it to its screen
                a.root.postDelayed(new Runnable() {
                    @Override
                    public void run() {
                        if (a.isFinishing() || a.isDestroyed()) return;
                        if (DisplayPicker.artDisplayId(a) != displayId) return;
                        if (ArtActivity.alive && ArtActivity.displayNow() != displayId) {
                            ArtActivity.closeNow(); // it opens again on the right screen when it has gone
                            a.root.postDelayed(new Runnable() {
                                @Override
                                public void run() {
                                    if (!a.isFinishing() && !a.isDestroyed()) a.ensureArtScreen();
                                }
                            }, 300);
                        }
                    }
                }, MOVE_CHECK_MS);
            }
        });
    }

    /** If the tracker is running, puts the top screen's art in front of whatever covers it. */
    static void bringArtToFront() {
        final MainActivity a = current;
        if (a == null) return;
        a.runOnUiThread(new Runnable() {
            @Override
            public void run() {
                a.showArtScreen();
            }
        });
    }

    /** Brings the art screen to the front of its display (normally the top one), starting it if it is gone. */
    void showArtScreen() {
        if (isFinishing() || isDestroyed() || SetupActivity.running) return;
        int id = DisplayPicker.artDisplayId(this);
        if (id < 0) return;
        Intent i = new Intent(this, ArtActivity.class);
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_REORDER_TO_FRONT);
        try {
            ActivityOptions options = ActivityOptions.makeBasic();
            options.setLaunchDisplayId(id);
            startActivity(i, options.toBundle());
        } catch (Exception ignored) {
        }
    }

    private void ensureArtScreen() {
        if (ArtActivity.alive || SetupActivity.running) return;
        if (ArtWatch.gameInFront()) return; // the tracker was closed and opened again mid-game: don't cover the game
        int id = DisplayPicker.artDisplayId(this);
        if (id < 0) return;
        Intent i = new Intent(this, ArtActivity.class);
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        try {
            ActivityOptions options = ActivityOptions.makeBasic();
            options.setLaunchDisplayId(id);
            startActivity(i, options.toBundle());
        } catch (Exception ignored) {
        }
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        if (requestCode == CloudSync.REQ_SIGN_IN) {
            CloudSync.onSignInResult(this, resultCode, data);
            return;
        }
        if (requestCode == REQ_FILE) {
            if (filePathCallback != null) {
                filePathCallback.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(resultCode, data));
                filePathCallback = null;
            }
            return;
        }
        if (requestCode == REQ_SAVE_FOLDER) {
            final String emu = saveFolderEmu;
            if (resultCode != RESULT_OK || data == null || data.getData() == null) return;
            String path = PathUtil.fromTree(data.getData());
            if (path == null) {
                Toast.makeText(this, "Pick a folder on this device's storage or SD card.", Toast.LENGTH_LONG).show();
                return;
            }
            SaveManager.setPickedFolder(this, emu, path);
            if (webView != null) {
                webView.evaluateJavascript("window.thorSaveFolder&&window.thorSaveFolder("
                        + JSONObject.quote(emu) + "," + JSONObject.quote(path) + ")", null);
            }
            return;
        }
        if (requestCode == REQ_CONTROLS_FOLDER) {
            if (resultCode != RESULT_OK || data == null || data.getData() == null) return;
            try {
                getContentResolver().takePersistableUriPermission(data.getData(), Intent.FLAG_GRANT_READ_URI_PERMISSION);
            } catch (Exception ignored) { // then it lasts until this app is closed
            }
            ControlsReader.setTree(this, saveFolderEmu, data.getData());
            if (webView != null) webView.evaluateJavascript("window.thorControlsFolder&&window.thorControlsFolder()", null);
            return;
        }
        if (requestCode == REQ_PICK_ROMS) {
            if (resultCode != RESULT_OK || data == null) return;
            final java.util.List<Uri> uris = new java.util.ArrayList<Uri>();
            if (data.getClipData() != null) {
                for (int i = 0; i < data.getClipData().getItemCount(); i++) uris.add(data.getClipData().getItemAt(i).getUri());
            } else if (data.getData() != null) {
                uris.add(data.getData());
            }
            if (uris.isEmpty() || webView == null) return;
            new Thread(new Runnable() {
                @Override
                public void run() {
                    final String json = ThorBridge.describePicked(MainActivity.this, uris);
                    runOnUiThread(new Runnable() {
                        @Override
                        public void run() {
                            if (webView != null) {
                                webView.evaluateJavascript("window.thorRomsPicked&&window.thorRomsPicked("
                                        + JSONObject.quote(json) + ")", null);
                            }
                        }
                    });
                }
            }, "rom-pick").start();
            return;
        }
        super.onActivityResult(requestCode, resultCode, data);
    }

    /** Lets the person pick the folder an emulator keeps its saves in (Save Manager); the answer goes to window.thorSaveFolder. */
    void pickSaveFolder(final String emu) {
        runOnUiThread(new Runnable() {
            @Override
            public void run() {
                saveFolderEmu = emu == null ? "" : emu;
                Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
                try {
                    startActivityForResult(i, REQ_SAVE_FOLDER);
                } catch (Exception e) {
                    Toast.makeText(MainActivity.this, "No folder picker is available on this device.", Toast.LENGTH_LONG).show();
                }
            }
        });
    }

    /** Opens the folder picker at the folder an emulator shares there (Dolphin, Eden, Cemu), for the Controls card. */
    void pickControlsFolder(final String emu) {
        runOnUiThread(new Runnable() {
            @Override
            public void run() {
                saveFolderEmu = emu == null ? "" : emu;
                Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
                String provider = ControlsReader.provider(MainActivity.this, saveFolderEmu);
                // they all call their top folder "root"; a picker that can't open it starts where it was last
                if (provider != null) i.putExtra(android.provider.DocumentsContract.EXTRA_INITIAL_URI, android.provider.DocumentsContract.buildRootUri(provider, "root"));
                try {
                    startActivityForResult(i, REQ_CONTROLS_FOLDER);
                } catch (Exception e) {
                    Toast.makeText(MainActivity.this, "No folder picker is available on this device.", Toast.LENGTH_LONG).show();
                }
            }
        });
    }

    /** Lets the person pick one or more ROM files; the result goes to the page as window.thorRomsPicked. */
    void pickRoms() {
        runOnUiThread(new Runnable() {
            @Override
            public void run() {
                Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT);
                i.addCategory(Intent.CATEGORY_OPENABLE);
                i.setType("*/*");
                i.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
                Uri start = null;
                try {
                    String tree = Prefs.get(MainActivity.this, "romsTree", "");
                    if (!tree.isEmpty()) {
                        // the picker wants a document address, not the tree address saved by the setup wizard
                        Uri t = Uri.parse(tree);
                        start = android.provider.DocumentsContract.buildDocumentUriUsingTree(t, android.provider.DocumentsContract.getTreeDocumentId(t));
                    } else if (Config.ROMS_ROOT.startsWith("/storage/emulated/0/")) {
                        start = Uri.parse("content://com.android.externalstorage.documents/document/primary%3A"
                                + Uri.encode(Config.ROMS_ROOT.substring("/storage/emulated/0/".length())));
                    }
                } catch (Exception ignored) {
                }
                if (start != null) i.putExtra(android.provider.DocumentsContract.EXTRA_INITIAL_URI, start);
                try {
                    startActivityForResult(i, REQ_PICK_ROMS);
                } catch (Exception e) {
                    Toast.makeText(MainActivity.this, "No file picker is available on this device.", Toast.LENGTH_LONG).show();
                }
            }
        });
    }

    /** True while the tracker is on screen and should receive controller input. */
    boolean padActive() {
        return webView != null && splash != null && webView.getVisibility() == View.VISIBLE
                && splash.getVisibility() != View.VISIBLE && !SetupActivity.running;
    }

    /** Calls window.GLTPad.<call> on the tracker page. */
    void runPad(String call) {
        if (webView != null) webView.evaluateJavascript("window.GLTPad&&GLTPad." + call, null);
    }

    /** Calls window.GLTMirror.<call> on the tracker page (the top screen's header copy). */
    void runMirror(final String call) {
        runOnUiThread(new Runnable() {
            @Override
            public void run() {
                if (webView != null) webView.evaluateJavascript("window.GLTMirror&&GLTMirror." + call, null);
            }
        });
    }

    @Override
    public boolean dispatchKeyEvent(KeyEvent event) {
        SafeModeActivity.track(this, event); // Start + Select held for three seconds opens safe mode
        if (PadRouter.key(event)) return true;
        return super.dispatchKeyEvent(event);
    }

    @Override
    public boolean dispatchGenericMotionEvent(MotionEvent event) {
        if (PadRouter.motion(event)) return true;
        return super.dispatchGenericMotionEvent(event);
    }

    /** Lets the page open and close the on-screen keyboard (the page can't do it on its own). */
    private final class PadNative {
        /** The tracker page sends its header and profile card here for the top screen. */
        @JavascriptInterface
        public void pushPanel(String html, String bodyClass) {
            TopPanel.set(html, bodyClass);
        }

        /** True while the top screen is showing the header, so the page should hide its own. */
        /** The right stick scrolled the open menu, which is on the top screen. */
        @JavascriptInterface
        public void scrollTopMenu(double dy) {
            TopPanel.scrollMenu(dy);
        }

        @JavascriptInterface
        public boolean topPanelActive() {
            return TopPanel.viewAlive();
        }

        @JavascriptInterface
        public void showKeyboard() {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    if (webView == null) return;
                    webView.requestFocus();
                    final InputMethodManager imm = (InputMethodManager) getSystemService(Context.INPUT_METHOD_SERVICE);
                    if (imm == null) return;
                    // Asked for with a controller button, not a tap: Android ignores an "implicit" request then, and
                    // the page needs a moment to hand the focused text box to the keyboard. So wait for that, then
                    // reconnect the keyboard to the box and ask for it outright (flag 0).
                    webView.postDelayed(new Runnable() {
                        @Override
                        public void run() {
                            if (webView == null) return;
                            imm.restartInput(webView);
                            if (!imm.showSoftInput(webView, 0)) {
                                webView.postDelayed(new Runnable() {
                                    @Override
                                    public void run() {
                                        if (webView != null) imm.showSoftInput(webView, 0);
                                    }
                                }, 200);
                            }
                        }
                    }, 120);
                }
            });
        }

        /**
         * True while the controller is locked to a game (see lockForGame). Android's keyboard can't come up for the
         * tracker then, so the page opens its own keys when a text box is tapped.
         */
        @JavascriptInterface
        public boolean keysLocked() {
            return (getWindow().getAttributes().flags & WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE) != 0;
        }

        /**
         * A date picker or a list of choices is about to open over the tracker. Those are Android's own windows, and when
         * one closes the keys come back to the tracker, which has to be able to take them. The game gets the controller
         * back when its screen is touched.
         */
        @JavascriptInterface
        public void takeKeys() {
            takeController();
        }

        @JavascriptInterface
        public void hideKeyboard() {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    if (webView == null) return;
                    InputMethodManager imm = (InputMethodManager) getSystemService(Context.INPUT_METHOD_SERVICE);
                    if (imm != null) imm.hideSoftInputFromWindow(webView.getWindowToken(), 0);
                }
            });
        }
    }

    /**
     * The back button and the swipe-from-the-edge gesture only step back inside the tracker
     * (close the game profile, a pop-up or the menu). They never close the app; Home does that.
     */
    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        if (padActive()) runPad("back()");
    }
}
