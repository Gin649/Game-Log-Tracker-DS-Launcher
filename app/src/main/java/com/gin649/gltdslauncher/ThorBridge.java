package com.gin649.gltdslauncher;

import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.os.BatteryManager;
import android.os.Environment;
import android.util.Base64;
import android.webkit.JavascriptInterface;
import android.widget.Toast;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/** What the tracker's JavaScript can call. Exposed to the page as window.ThorBridge. */
final class ThorBridge {

    private final MainActivity act;

    /** ROM files the page may read, by token. The page asks for /rom/<token>, MainActivity streams the file. */
    private static final Map<String, File> ROM_TOKENS = new ConcurrentHashMap<String, File>();
    /** ROM files being written in pieces by the ROM patcher, by session id. */
    private static final Map<String, FileOutputStream> SAVES = new HashMap<String, FileOutputStream>();
    private static final Map<String, File> SAVE_FILES = new HashMap<String, File>();
    private static int counter = 1;

    ThorBridge(MainActivity act) {
        this.act = act;
        warmApps(act);
    }

    /** The file behind a /rom/<token> address, or null. Only files inside the ROM folders are ever served. */
    static File romForToken(String token) {
        File f = ROM_TOKENS.get(token);
        if (f == null) return null;
        return Config.inRomFolders(f) && f.isFile() ? f : null;
    }

    private static synchronized String nextId() {
        return String.valueOf(counter++);
    }

    // The app's own version (from the release tag), shown in About.
    @JavascriptInterface
    public String appVersion() {
        return BuildConfig.VERSION_NAME;
    }

    @JavascriptInterface
    public void setViewing(String json) {
        try {
            JSONObject o = new JSONObject(json);
            Shared.showViewing(o.optString("title"), o.optString("console"), o.optString("art"), o.optString("gameId"));
        } catch (Exception ignored) {
        }
    }

    @JavascriptInterface
    public void clearViewing() {
        Shared.showLogo();
    }

    /** Seconds played in this game on this device (for games RetroAchievements doesn't track), or 0. */
    @JavascriptInterface
    public long playtime(String title, String console) {
        try {
            RomIndex.Rom rom = Shared.findRom(title, console);
            if (!DefaultRoms.touched(act, Shared.systems(), title, console)) {
                return rom == null ? 0 : Playtime.seconds(act, Playtime.key(act, rom));
            }
            // time is kept per ROM: a game that was switched to another one adds up what was played on each
            java.util.Set<String> keys = new java.util.HashSet<String>();
            if (rom != null) keys.add(Playtime.key(act, rom));
            RomIndex.Rom picked = Shared.defaultRom(title, console);
            if (picked != null) keys.add(Playtime.key(act, picked));
            for (RomIndex.Rom r : Shared.romsFor(title, console)) keys.add(Playtime.key(act, r));
            long total = 0;
            for (String k : keys) total += Playtime.seconds(act, k);
            return total;
        } catch (Exception e) {
            return 0;
        }
    }

    /**
     * The same as playtime(), for lists that ask about many games: it never waits for the ROM folders to be read.
     * Returns -1 while that first read is still going, so the page shows nothing for now and asks again later
     * instead of freezing for a few seconds per game.
     */
    @JavascriptInterface
    public long playtimeNow(String title, String console) {
        if (!Shared.indexReady()) return -1;
        return playtime(title, console);
    }

    /** The time counted on this device for every game, for the tracker's backup file. */
    @JavascriptInterface
    public String playtimeExport() {
        return Playtime.exportJson(act);
    }

    /** Puts the times from a backup file back (a game keeps the longer of the two). */
    @JavascriptInterface
    public boolean playtimeImport(String json) {
        return Playtime.importJson(act, json == null ? "{}" : json);
    }

    // Backups (see Backup): the launcher's own settings, and backup files kept in the data folder

    /** The launcher's settings and game rows for a backup, as JSON. Logins and keys are left out. */
    @JavascriptInterface
    public String appBackupExport() {
        try {
            return Backup.appSettings(act).toString();
        } catch (Exception e) {
            return "{}";
        }
    }

    /** Puts a backup's launcher settings back. Returns {ok, message, regrant:[folders to pick again in setup]}. */
    @JavascriptInterface
    public String appBackupImport(String json) {
        try {
            return Backup.restore(act, new JSONObject(json)).toString();
        } catch (Exception e) {
            return "{\"ok\":false,\"message\":\"That backup's launcher settings can't be read.\"}";
        }
    }

    /** True when today's automatic backup hasn't been made yet. */
    @JavascriptInterface
    public boolean backupDue() {
        return Backup.due(act);
    }

    /** Starts writing a backup file (kind auto, manual or before-restore). Send the text with backupPut, then backupEnd. */
    @JavascriptInterface
    public String backupBegin(String kind) {
        return Backup.begin(act, kind == null ? "manual" : kind);
    }

    @JavascriptInterface
    public boolean backupPut(String id, String piece) {
        return Backup.chunk(id, piece == null ? "" : piece);
    }

    /** {ok, name, path} or {ok:false, message}. */
    @JavascriptInterface
    public String backupEnd(String id) {
        return Backup.end(act, id).toString();
    }

    /** The backup files on this device, newest first: [{name, path, size, time, kind}]. */
    @JavascriptInterface
    public String backupList() {
        return Backup.list(act).toString();
    }

    /** Where backup files are kept, to show in the Data window. */
    @JavascriptInterface
    public String backupFolder() {
        return Backup.dir(act).getPath();
    }

    /** How many pieces backupGet splits a backup file into, or -1. Only files in the Backups folder can be read. */
    @JavascriptInterface
    public int backupChunks(String path) {
        return Backup.chunks(act, path);
    }

    @JavascriptInterface
    public String backupGet(String path, int index) {
        return Backup.readChunk(act, path, index);
    }

    /** The web app's "Move to the Android app" file in Downloads, if there is one (see Backup.findMoveFile). */
    @JavascriptInterface
    public String moveFileFind() {
        return Backup.findMoveFile();
    }

    @JavascriptInterface
    public boolean backupDelete(String path) {
        return Backup.delete(act, path);
    }

    /** Looks in the ROM folders again, for games added while the app was open. */
    @JavascriptInterface
    public void rescanRoms() {
        Shared.rescan();
    }

    /** The game's title followed by the other names given for it (" | " separated), which the ROM matcher tries too. */
    private static String matchTitle(JSONObject o) {
        String title = o.optString("title");
        org.json.JSONArray alts = o.optJSONArray("alts");
        if (alts == null) return title;
        StringBuilder sb = new StringBuilder(title);
        for (int i = 0; i < alts.length(); i++) {
            String a = alts.optString(i);
            if (!a.isEmpty()) sb.append(" | ").append(a);
        }
        return sb.toString();
    }

    /** "Dim bottom screen while playing" (off unless switched on). Only offered on two-screen devices. */
    @JavascriptInterface
    public boolean dimWhilePlaying() {
        return MainActivity.dimWhilePlaying(act);
    }

    @JavascriptInterface
    public void setDimWhilePlaying(boolean on) {
        MainActivity.setDimWhilePlaying(act, on);
    }

    @JavascriptInterface
    public boolean twoScreensForDim() {
        return DisplayPicker.hasTwoScreens(act) && !DisplayPicker.singleScreen(act);
    }

    /** The start-up animation on the top screen when a game starts (on unless switched off). */
    @JavascriptInterface
    public boolean startupAnim() {
        return !"0".equals(Prefs.get(act, "startupAnim", "1"));
    }

    @JavascriptInterface
    public void setStartupAnim(boolean on) {
        Prefs.put(act, "startupAnim", on ? "1" : "0");
    }

    /** The tracker is on the top screen (Launcher Settings, Screens). */
    @JavascriptInterface
    public boolean trackerOnTop() {
        return "1".equals(Prefs.get(act, "trackerOnTop", "0"));
    }

    @JavascriptInterface
    public void setTrackerOnTop(boolean on) {
        ScreenSwap.setWanted(act, on);
    }

    /** The setting is only offered when both screens are in use (not with "use one screen only"). */
    @JavascriptInterface
    public boolean canSwapScreens() {
        return DisplayPicker.hasTwoScreens(act) && !DisplayPicker.singleScreen(act);
    }

    /** Only a device with a second screen has a top screen for the cartridge to float on. */
    @JavascriptInterface
    public boolean hasTopScreen() {
        return DisplayPicker.hasTwoScreens(act);
    }

    // Cloud sync (see CloudSync and js/cloud-sync.js). The slow calls answer through window.thorCloudDone(id, json).

    @JavascriptInterface
    public String cloudStatus() {
        return CloudSync.status(act).toString();
    }

    @JavascriptInterface
    public void cloudSignIn(final String id) {
        act.runOnUiThread(new Runnable() {
            @Override
            public void run() {
                CloudSync.signIn(act, id);
            }
        });
    }

    @JavascriptInterface
    public void cloudSignOut(String id, boolean deleteCopy) {
        CloudSync.signOut(act, id, deleteCopy);
    }

    @JavascriptInterface
    public void cloudMeta(String id) {
        CloudSync.meta(act, id);
    }

    @JavascriptInterface
    public void cloudDownload(String id, String fileId) {
        CloudSync.download(act, id, fileId);
    }

    @JavascriptInterface
    public String cloudChunk(int i) {
        return CloudSync.chunk(i);
    }

    @JavascriptInterface
    public void cloudPutBegin() {
        CloudSync.putBegin();
    }

    @JavascriptInterface
    public void cloudPut(String piece) {
        CloudSync.put(piece);
    }

    @JavascriptInterface
    public void cloudPutEnd(String id, String fileId, String rev) {
        CloudSync.putEnd(act, id, fileId, rev);
    }

    /**
     * A number that changes whenever a launcher setting that goes in the cloud copy is changed, so the page can tell
     * whether a new copy is needed without putting one together.
     */
    @JavascriptInterface
    public int settingsStamp() {
        return Prefs.stamp();
    }

    /** What this device last synced: {rev, hash, rebase}, kept here so backups and restores leave it alone. */
    @JavascriptInterface
    public String cloudState() {
        return Prefs.get(act, CloudSync.PREF_STATE, "{}");
    }

    @JavascriptInterface
    public void cloudSetState(String json) {
        Prefs.put(act, CloudSync.PREF_STATE, json);
    }

    /** The app theme (retro, nes, snes, psx or xbox), kept here so the top screen can follow it. */
    @JavascriptInterface
    public void setTheme(String id) {
        String t = id == null ? "retro" : id.replaceAll("[^a-z]", "");
        Prefs.put(act, "theme", t.isEmpty() ? "retro" : t);
        ArtActivity.applyTheme();
    }

    @JavascriptInterface
    public String launch(String json) {
        try {
            JSONObject o = new JSONObject(json);
            SaveManager.nextGameId = o.optLong("gameId", 0);
            return Launcher.launch(act, matchTitle(o), o.optString("console"), o.optString("disc"), o.optString("file")).toString();
        } catch (Exception e) {
            return "{\"ok\":false,\"message\":\"Bad launch request.\"}";
        }
    }

    /** How a start that launch or launchFile called "pending" went: {state, message} (see Launcher.launchOutcome). */
    @JavascriptInterface
    public String launchOutcome(String ticket) {
        return Launcher.launchOutcome(ticket).toString();
    }

    /**
     * The description your frontend (ES-DE gamelist.xml) has for the game's ROM, or "" when it was never scraped. The
     * first game of a system reads that system's whole gamelist.xml, so the page asks through describeAsync ("esde").
     */
    private String esdeDescription(String title, String console) {
        try {
            RomIndex.Rom rom = Shared.findRom(title, console);
            if (rom == null) return "";
            return MediaFinder.description(rom.sys.folder, rom.file.getName());
        } catch (Exception ignored) {
            return "";
        }
    }

    private static final java.util.concurrent.ExecutorService DESC_IO = java.util.concurrent.Executors.newFixedThreadPool(2);
    /** For answers that only need files on the device, so they never wait behind a slow website in DESC_IO. */
    private static final java.util.concurrent.ExecutorService LOCAL_IO = java.util.concurrent.Executors.newSingleThreadExecutor();

    /**
     * Asks for a description without holding the page up: kind is "esde" (your frontend's), "ss" (ScreenScraper) or
     * "lb" (LaunchBox). The answer comes back to window.thorDescription(reqId, text) when it is ready (empty when there is none).
     */
    // Crash reports (see CrashReports): the tracker's "closed unexpectedly" bar, the Always send switch, and the
    // screen and script errors that go with a report.

    /** {"at","kind","error","auto"} for a report waiting to be sent, or "". */
    @JavascriptInterface
    public String crashPending() {
        return CrashReports.pending(act);
    }

    /** Don't send: the waiting report is deleted. (Send goes through describeAsync, kind "crash-send".) */
    @JavascriptInterface
    public void crashDiscard() {
        CrashReports.discard(act);
    }

    @JavascriptInterface
    public boolean crashAutoSend() {
        return CrashReports.autoSend(act);
    }

    @JavascriptInterface
    public void setCrashAutoSend(boolean on) {
        CrashReports.setAutoSend(act, on);
    }

    /** What is on screen (a tab, a game profile), so a crash report can say where it happened. */
    @JavascriptInterface
    public void crashScreen(String name) {
        CrashReports.setScreen(name);
    }

    /** A script error in the tracker. The last few go with a crash report; nothing is sent for them alone. */
    @JavascriptInterface
    public void jsError(String text) {
        CrashReports.noteJsError(act, text);
    }

    @JavascriptInterface
    public void describeAsync(final String reqId, final String kind, final String title, final String console) {
        ("esde".equals(kind) ? LOCAL_IO : DESC_IO).execute(new Runnable() {
            @Override
            public void run() {
                String text = "";
                try {
                    if ("esde".equals(kind)) text = esdeDescription(title, console);
                    else if ("lb".equals(kind)) text = launchboxDescription(title, console);
                    else if ("hack-desc".equals(kind)) text = hackDescription(title, console);
                    else if ("hack-shot".equals(kind)) text = hackScreenshot(title, console);
                    else if ("shot".equals(kind)) text = screenscraperScreenshot(title, console);
                    else if ("ss-rate".equals(kind)) text = screenscraperRating(title, console);
                    else if ("lb-rate".equals(kind)) text = launchboxRating(title, console);
                    else if ("crash-send".equals(kind)) text = CrashReports.send(act) ? "ok" : "fail";
                    else text = screenscraperDescription(title, console);
                } catch (Exception ignored) {
                }
                MainActivity.deliverDescription(reqId, text == null ? "" : text);
            }
        });
    }

    /**
     * Every cover the app can find for a game, for the cover picker: your frontend's box art, LaunchBox's front and
     * ScreenScraper's regional covers. Only asked for when you start browsing covers in a game's profile. The answer
     * comes back to window.thorDescription(reqId, json) as [{"label":..,"url":..}] ("[]" when there are none).
     */
    @JavascriptInterface
    public void boxCandidatesAsync(final String reqId, final String title, final String folder, final String romPath, final String console) {
        DESC_IO.execute(new Runnable() {
            @Override
            public void run() {
                org.json.JSONArray out = new org.json.JSONArray();
                java.util.HashSet<String> seen = new java.util.HashSet<String>();
                try {
                    String fold = folder == null ? "" : folder;
                    if (fold.isEmpty() && console != null && !console.isEmpty()) {
                        SystemMap map = Shared.systems();
                        java.util.List<SystemMap.Sys> L = map == null ? null : map.forConsole(console);
                        if (L != null && !L.isEmpty()) fold = L.get(0).folder;
                    }
                    if (Config.useEsdeMedia() && !fold.isEmpty()) {
                        try {
                            String p = romPath == null || romPath.isEmpty() ? null : MediaFinder.boxArt(fold, romPath);
                            if (p == null) {
                                java.util.List<RomIndex.Rom> pool = new java.util.ArrayList<RomIndex.Rom>();
                                for (RomIndex.Rom r : Shared.index().all()) if (r.sys.folder.equals(fold)) pool.add(r);
                                RomIndex.Rom r = Matcher.best(pool, title);
                                if (r != null) p = MediaFinder.boxArt(r.sys.folder, r.file.getPath());
                            }
                            if (p != null && new File(p).isFile()) {
                                String token = Base64.encodeToString(p.getBytes("UTF-8"), Base64.URL_SAFE | Base64.NO_WRAP | Base64.NO_PADDING);
                                addCandidate(out, seen, "ES-DE", "https://" + Config.APP_HOST_BUILTIN + "/art/" + token);
                            }
                        } catch (Exception ignored) {
                        }
                    }
                    if (Config.LAUNCHBOX_ART && !fold.isEmpty()) {
                        try {
                            addCandidate(out, seen, "LaunchBox", LaunchBoxArt.frontUrl(act, fold, title));
                        } catch (Exception ignored) {
                        }
                    }
                    // a console with no ROM folder here is asked for by its name, so its regional covers still show
                    String ssSystem = !fold.isEmpty() ? fold : (console == null ? "" : console);
                    if (!ssSystem.isEmpty()) {
                        try {
                            ScreenScraperClient.Info si = ScreenScraperClient.lookup(act, title, ssSystem);
                            if (si != null) {
                                if (si.boxes.isEmpty()) addCandidate(out, seen, "ScreenScraper", si.box);
                                for (String[] b : si.boxes) addCandidate(out, seen, "ScreenScraper \u00b7 " + b[0], b[1]);
                            }
                        } catch (Exception ignored) {
                        }
                    }
                } catch (Exception ignored) {
                }
                MainActivity.deliverDescription(reqId, out.toString());
            }
        });
    }

    private static final okhttp3.OkHttpClient COVER_HTTP = new okhttp3.OkHttpClient.Builder()
            .connectTimeout(10, java.util.concurrent.TimeUnit.SECONDS)
            .readTimeout(20, java.util.concurrent.TimeUnit.SECONDS)
            .build();

    /**
     * Drops repeated covers from the cover picker's list: the same picture from two places (your frontend's copy and
     * ScreenScraper's, say), even sized or cropped differently. Of each repeat the biggest copy stays, in the place
     * of the first one listed. Covers from two different regions are never merged, even with the same art, so every
     * region's cover still shows; a cover with no region (your frontend's, LaunchBox's, IGDB's) can merge with one. The list is [{"label":..,"url":..}] and the answer, in the same form, comes back to
     * window.thorDescription(reqId, json). A cover that can't be fetched is kept as it is.
     */
    @JavascriptInterface
    public void boxDedupeAsync(final String reqId, final String listJson) {
        DESC_IO.execute(new Runnable() {
            @Override
            public void run() {
                String answer = listJson;
                try {
                    JSONArray in = new JSONArray(listJson);
                    int n = in.length();
                    Object[] prints = new Object[n];
                    for (int i = 0; i < n; i++) prints[i] = FanArt.printOf(coverBytes(in.getJSONObject(i).optString("url")));
                    int[] group = new int[n];
                    String[] region = new String[n];
                    for (int i = 0; i < n; i++) {
                        group[i] = i;
                        region[i] = regionOf(in.getJSONObject(i).optString("label"));
                    }
                    String[] groupRegion = region.clone();
                    for (int i = 0; i < n; i++) {
                        if (group[i] != i || prints[i] == null) continue;
                        for (int j = i + 1; j < n; j++) {
                            if (group[j] != j || prints[j] == null) continue;
                            if (!groupRegion[i].isEmpty() && !region[j].isEmpty() && !groupRegion[i].equals(region[j])) continue;
                            if (!FanArt.sameImage(prints[i], prints[j])) continue;
                            group[j] = i;
                            if (groupRegion[i].isEmpty()) groupRegion[i] = region[j];
                        }
                    }
                    JSONArray out = new JSONArray();
                    for (int i = 0; i < n; i++) {
                        if (group[i] != i) continue;
                        int best = i;
                        for (int j = i + 1; j < n; j++) {
                            if (group[j] == i && FanArt.pixelsOf(prints[j]) > FanArt.pixelsOf(prints[best])) best = j;
                        }
                        JSONObject keep = new JSONObject(in.getJSONObject(best).toString());
                        if (i == 0 && best != 0) {
                            keep.put("label", in.getJSONObject(0).optString("label")); // still the one shown now
                        } else if (region[best].isEmpty() && !groupRegion[i].isEmpty()) {
                            keep.put("label", keep.optString("label") + " \u00b7 " + groupRegion[i]); // say whose cover it matches
                        }
                        out.put(keep);
                    }
                    answer = out.toString();
                } catch (Exception ignored) {
                }
                MainActivity.deliverDescription(reqId, answer);
            }
        });
    }

    /** The region in a cover's label ("ScreenScraper · Japan" gives "Japan"), or "" when it has none. */
    private static String regionOf(String label) {
        int at = label == null ? -1 : label.lastIndexOf('\u00b7');
        return at < 0 ? "" : label.substring(at + 1).trim();
    }

    /** A cover's bytes: your frontend's file for the app's own /art/ addresses, else downloaded. Null on failure. */
    private static byte[] coverBytes(String url) {
        if (url == null || url.isEmpty()) return null;
        try {
            String local = "https://" + Config.APP_HOST_BUILTIN + "/art/";
            if (url.startsWith(local)) {
                String path = new String(Base64.decode(url.substring(local.length()), Base64.URL_SAFE | Base64.NO_WRAP | Base64.NO_PADDING), "UTF-8");
                File f = new File(path);
                if (!f.isFile() || f.length() > 20L * 1024 * 1024) return null;
                java.io.FileInputStream in = new java.io.FileInputStream(f);
                try {
                    ByteArrayOutputStream bo = new ByteArrayOutputStream();
                    byte[] buf = new byte[65536];
                    int r;
                    while ((r = in.read(buf)) > 0) bo.write(buf, 0, r);
                    return bo.toByteArray();
                } finally {
                    in.close();
                }
            }
            if (!url.startsWith("http")) return null;
            okhttp3.Response r = COVER_HTTP.newCall(new okhttp3.Request.Builder().url(url).build()).execute();
            try {
                if (!r.isSuccessful() || r.body() == null) return null;
                long len = r.body().contentLength();
                if (len > 20L * 1024 * 1024) return null;
                return r.body().bytes();
            } finally {
                r.close();
            }
        } catch (Exception e) {
            return null;
        }
    }

    private static void addCandidate(org.json.JSONArray out, java.util.HashSet<String> seen, String label, String url) {
        if (url == null || url.isEmpty() || !seen.add(url)) return;
        try {
            out.put(new org.json.JSONObject().put("label", label).put("url", url));
        } catch (org.json.JSONException ignored) {
        }
    }

    /** ScreenScraper's write-up for a game (asked through the app's Worker, no setup needed), or "". Blocks on the network. */
    @JavascriptInterface
    public String screenscraperDescription(String title, String console) {
        try {
            ScreenScraperClient.Info i = ScreenScraperClient.lookup(act, title, console);
            return i == null ? "" : i.synopsis;
        } catch (Exception ignored) {
            return "";
        }
    }

    /** The file name of the ROM found for a game ("Game (USA).gba"), or "" when there is none. Quick, no network. */
    @JavascriptInterface
    public String romFileName(String title, String console) {
        try {
            RomIndex.Rom rom = Shared.findRom(title, console);
            return rom == null ? "" : rom.file.getName();
        } catch (Exception ignored) {
            return "";
        }
    }

    /**
     * The address of the PDF manual your frontend already has for a game's ROM (ES-DE's manuals folder), or "".
     * Only looks at files on the device, so it is quick.
     */
    @JavascriptInterface
    public String frontendManual(String title, String console) {
        try {
            if (!Config.useEsdeMedia()) return "";
            RomIndex.Rom rom = Shared.findRom(title, console);
            String p = rom == null ? null : MediaFinder.manual(rom);
            if (p == null || !new File(p).isFile()) return "";
            String token = Base64.encodeToString(p.getBytes("UTF-8"), Base64.URL_SAFE | Base64.NO_WRAP | Base64.NO_PADDING);
            return "https://" + Config.APP_HOST_BUILTIN + "/art/" + token;
        } catch (Exception ignored) {
            return "";
        }
    }

    /**
     * The address of a screenshot for a game, or "". ScreenScraper is asked first (through the app's Worker). When it
     * has none, the screenshot your frontend already has for the game's ROM is used, and after that LaunchBox's.
     * Blocks on the network.
     */
    @JavascriptInterface
    public String screenscraperScreenshot(String title, String console) {
        try {
            ScreenScraperClient.Info i = ScreenScraperClient.lookup(act, title, console);
            if (i != null && i.screenshot != null && !i.screenshot.isEmpty()) return i.screenshot;
        } catch (Exception ignored) {
        }
        try {
            RomIndex.Rom rom = Config.useEsdeMedia() ? Shared.findRom(title, console) : null;
            String p = rom == null ? null : MediaFinder.screenshot(rom);
            if (p != null && new File(p).isFile()) {
                String token = Base64.encodeToString(p.getBytes("UTF-8"), Base64.URL_SAFE | Base64.NO_WRAP | Base64.NO_PADDING);
                return "https://" + Config.APP_HOST_BUILTIN + "/art/" + token;
            }
        } catch (Exception ignored) {
        }
        try {
            SystemMap map = Config.LAUNCHBOX_ART ? Shared.systems() : null;
            if (map != null) {
                for (SystemMap.Sys sys : map.forConsole(console)) {
                    String u = LaunchBoxArt.screenUrl(act, sys.folder, title);
                    if (u != null && !u.isEmpty()) return u;
                }
            }
        } catch (Exception ignored) {
        }
        return "";
    }

    // A hack ("~Hack~ Name") must never get the original game's write-up or screenshot. Its own ROM's entry in your
    // frontend is safe. Online, only an entry under the hack's very name counts.

    private static boolean sameName(String a, String b) {
        String x = Matcher.norm(a);
        return !x.isEmpty() && x.equals(Matcher.norm(b));
    }

    /** A hack's own write-up: your frontend's, else ScreenScraper's or LaunchBox's entry of that name. "" when none. */
    private String hackDescription(String title, String console) {
        String name = Matcher.display(title);
        try {
            RomIndex.Rom rom = Shared.findRom(title, console);
            String d = rom == null ? "" : MediaFinder.description(rom.sys.folder, rom.file.getName());
            if (d != null && !d.trim().isEmpty()) return d;
        } catch (Exception ignored) {
        }
        try {
            ScreenScraperClient.Info i = ScreenScraperClient.lookup(act, name, console);
            if (i != null && sameName(name, i.name) && i.synopsis != null && !i.synopsis.trim().isEmpty()) return i.synopsis;
        } catch (Exception ignored) {
        }
        try {
            SystemMap map = Shared.systems();
            if (map != null) {
                for (SystemMap.Sys sys : map.forConsole(console)) {
                    String d = LaunchBoxArt.description(act, sys.folder, name, true);
                    if (d != null && !d.isEmpty()) return d;
                }
            }
        } catch (Exception ignored) {
        }
        return "";
    }

    /** A hack's own screenshot, from the same places in the same order. "" when none. */
    private String hackScreenshot(String title, String console) {
        String name = Matcher.display(title);
        try {
            RomIndex.Rom rom = Config.useEsdeMedia() ? Shared.findRom(title, console) : null;
            String p = rom == null ? null : MediaFinder.screenshot(rom);
            if (p != null && new File(p).isFile()) {
                String token = Base64.encodeToString(p.getBytes("UTF-8"), Base64.URL_SAFE | Base64.NO_WRAP | Base64.NO_PADDING);
                return "https://" + Config.APP_HOST_BUILTIN + "/art/" + token;
            }
        } catch (Exception ignored) {
        }
        try {
            ScreenScraperClient.Info i = ScreenScraperClient.lookup(act, name, console);
            if (i != null && sameName(name, i.name) && i.screenshot != null && !i.screenshot.isEmpty()) return i.screenshot;
        } catch (Exception ignored) {
        }
        try {
            SystemMap map = Config.LAUNCHBOX_ART ? Shared.systems() : null;
            if (map != null) {
                for (SystemMap.Sys sys : map.forConsole(console)) {
                    String u = LaunchBoxArt.screenUrl(act, sys.folder, name, true);
                    if (u != null && !u.isEmpty()) return u;
                }
            }
        } catch (Exception ignored) {
        }
        return "";
    }

    /** LaunchBox's community rating for a game as "stars|votes" (stars out of 5), or "" when it has none. */
    public String launchboxRating(String title, String console) {
        try {
            SystemMap map = Shared.systems();
            if (map == null) return "";
            for (SystemMap.Sys sys : map.forConsole(console)) {
                double[] r = LaunchBoxArt.rating(act, sys.folder, title);
                if (r != null) return r[0] + "|" + (long) r[1];
            }
        } catch (Exception ignored) {
        }
        return "";
    }

    /** ScreenScraper's rating for a game out of 100, as text, or "" when it has none. Blocks on the network. */
    public String screenscraperRating(String title, String console) {
        try {
            ScreenScraperClient.Info i = ScreenScraperClient.lookup(act, title, console, false, true);
            return i == null || i.rating <= 0 ? "" : String.valueOf(i.rating);
        } catch (Exception ignored) {
            return "";
        }
    }

    /** LaunchBox's description for a game (used when RetroAchievements has none), or "". Blocks on the network. */
    @JavascriptInterface
    public String launchboxDescription(String title, String console) {
        try {
            SystemMap map = Shared.systems();
            if (map == null) return "";
            for (SystemMap.Sys sys : map.forConsole(console)) {
                String d = LaunchBoxArt.description(act, sys.folder, title);
                if (d != null && !d.isEmpty()) return d;
            }
        } catch (Exception ignored) {
        }
        return "";
    }

    /** Seconds the running game has been played this session (see ArtWatch), so its profile's playtime can count up live. */
    @JavascriptInterface
    public long sessionSeconds() {
        return ArtWatch.sessionSeconds();
    }

    /** True while a game started from here is still running (needs Usage access). */
    @JavascriptInterface
    public boolean gameRunning() {
        return ArtWatch.gameRunning();
    }

    /**
     * Brings the running game back in front, on the screen games use, without starting it again (like tapping the
     * emulator's icon). False when no game started from here is running, so the caller can start one instead.
     */
    @JavascriptInterface
    public boolean resumeGame() {
        final String p = ArtWatch.runningPackage();
        if (p == null) return false;
        if (ArtWatch.gameLeft()) return resumeLeftGame(act);
        return openRunning(act, p);
    }

    /** Brings back a game that was left with the Home button, just as it was. */
    static boolean resumeLeftGame(final android.app.Activity act) {
        final String p = ArtWatch.runningPackage();
        if (p == null) return false;
        EmuCloser.bringToFront(act, p, new Runnable() {
            @Override
            public void run() {
                openRunning(act, p);
            }
        });
        ArtWatch.checkSoon();
        return true;
    }

    /** True while a game that was started from here is paused, left with the Home button. */
    @JavascriptInterface
    public boolean gameLeft() {
        return ArtWatch.gameLeft();
    }

    private static boolean openRunning(final android.app.Activity act, String p) {
        final Intent i = act.getPackageManager().getLaunchIntentForPackage(p);
        if (i == null) return false;
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_RESET_TASK_IF_NEEDED);
        act.runOnUiThread(new Runnable() {
            @Override
            public void run() {
                try {
                    int display = DisplayPicker.gameDisplayId(act, false);
                    if (display >= 0) {
                        android.app.ActivityOptions o = android.app.ActivityOptions.makeBasic();
                        o.setLaunchDisplayId(display);
                        act.startActivity(i, o.toBundle());
                    } else {
                        act.startActivity(i);
                    }
                } catch (Exception ignored) {
                }
            }
        });
        return true;
    }

    /**
     * Ports tab, ROM filter: which ports' games have a ROM on this device, in one call. In: [{id, title, console}]
     * (a port listed once per system it is for); out: the ids that have one.
     */
    @JavascriptInterface
    public String portsWithRom(String json) {
        JSONArray out = new JSONArray();
        try {
            JSONArray list = new JSONArray(json);
            java.util.HashSet<String> hit = new java.util.HashSet<String>();
            for (int i = 0; i < list.length(); i++) {
                JSONObject o = list.optJSONObject(i);
                if (o == null) continue;
                String id = o.optString("id", "");
                if (id.isEmpty() || hit.contains(id)) continue;
                String console = o.optString("console", "");
                if (console.isEmpty()) continue;
                if (Shared.findRom(o.optString("title", ""), console) != null) {
                    hit.add(id);
                    out.put(id);
                }
            }
        } catch (Exception ignored) {
        }
        return out.toString();
    }

    /** True when a ROM for this game is on the device. */
    @JavascriptInterface
    public boolean hasRom(String json) {
        try {
            JSONObject o = new JSONObject(json);
            // a game that keeps its own file's path (a ROM hack patched in ROM Hacks, say) is found by that path
            String file = o.optString("file");
            if (!file.isEmpty()) {
                File f = new File(file);
                if (f.isFile() && insideRoms(f)) return true;
            }
            return Shared.findRom(matchTitle(o), o.optString("console")) != null;
        } catch (Exception e) {
            return true; // when unsure, leave Play usable
        }
    }

    /** The emulators this game can use, and the one picked for it alone: {ok, options:[{value,label}], current}. */
    @JavascriptInterface
    public String emuOptions(String json) {
        try {
            JSONObject o = new JSONObject(json);
            RomIndex.Rom rom = Shared.playRom(matchTitle(o), o.optString("console"), o.optString("file"));
            if (rom == null) return "{\"ok\":false,\"message\":\"No ROM found for this game on the device.\"}";
            return Launcher.emulatorOptions(act, rom).toString();
        } catch (Exception e) {
            return "{\"ok\":false,\"message\":\"Could not list emulators.\"}";
        }
    }

    /** Sets (or with an empty value clears) the emulator for one game. */
    @JavascriptInterface
    public boolean setEmu(String json) {
        try {
            JSONObject o = new JSONObject(json);
            RomIndex.Rom rom = Shared.playRom(matchTitle(o), o.optString("console"), o.optString("file"));
            if (rom == null) return false;
            String v = o.optString("value");
            if (v.isEmpty()) Prefs.remove(act, Launcher.gameKey(rom));
            else Prefs.put(act, Launcher.gameKey(rom), v);
            return true;
        } catch (Exception e) {
            return false;
        }
    }

    /** The apps on this device that have a launcher icon (not this app), sorted by name: [{pkg, label}]. */
    @JavascriptInterface
    public String appsList() {
        return appsJson(act);
    }

    // Reading an app's name means opening its resources, which is slow across a hundred apps. The names are kept
    // per install (the path changes when an app is updated) and language, and read once in the background at
    // start-up, so opening the Apps tab doesn't hold up the page.
    private static final Map<String, String[]> APP_LABELS = new java.util.concurrent.ConcurrentHashMap<String, String[]>();

    static void warmApps(Context ctx) {
        final Context app = ctx.getApplicationContext();
        Thread t = new Thread(new Runnable() {
            @Override
            public void run() {
                appsJson(app);
            }
        }, "apps-warm");
        t.setPriority(Thread.MIN_PRIORITY);
        t.start();
    }

    private static String appsJson(Context ctx) {
        JSONArray arr = new JSONArray();
        try {
            PackageManager pm = ctx.getPackageManager();
            Intent main = new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER);
            String lang = java.util.Locale.getDefault().toString();
            Map<String, String> found = new java.util.TreeMap<String, String>();
            Map<String, String> names = new HashMap<String, String>();
            java.util.Set<String> seen = new java.util.HashSet<String>();
            for (ResolveInfo ri : pm.queryIntentActivities(main, 0)) {
                String pkg = ri.activityInfo.packageName;
                if (pkg.equals(ctx.getPackageName()) || !seen.add(pkg)) continue;
                String src = ri.activityInfo.applicationInfo == null ? "" : String.valueOf(ri.activityInfo.applicationInfo.sourceDir);
                String key = pkg + "\u0000" + src + "\u0000" + lang;
                String[] l = APP_LABELS.get(key);
                if (l == null) {
                    CharSequence label = ri.loadLabel(pm);
                    String sortBy = (label == null ? pkg : label.toString()).toLowerCase(java.util.Locale.ROOT);
                    String shown = sortBy;
                    try {
                        shown = pm.getApplicationLabel(pm.getApplicationInfo(pkg, 0)).toString();
                    } catch (Exception ignored) {
                    }
                    l = new String[]{sortBy, shown};
                    APP_LABELS.put(key, l);
                }
                found.put(l[0] + "\u0000" + pkg, pkg);
                names.put(pkg, l[1]);
            }
            for (Map.Entry<String, String> e : found.entrySet()) {
                arr.put(new JSONObject().put("pkg", e.getValue()).put("label", names.get(e.getValue())));
            }
        } catch (Exception ignored) {
        }
        return arr.toString();
    }

    /** Starts an app from the Apps tab, on the top screen when there are two, and keeps the art screen from covering it. */
    @JavascriptInterface
    public String launchApp(String pkg) {
        return launchAppOn(pkg, "top");
    }

    /**
     * Same, on the chosen screen: "top" (the default) or "bottom". With one screen it just starts the app.
     * While a game is running the app opens on the tracker's screen whatever was chosen, so it never lands on top of
     * the game, and the game goes on being watched (its playtime, and the art coming back when it closes).
     */
    @JavascriptInterface
    public String launchAppOn(String pkg, String screen) {
        try {
            Intent i = act.getPackageManager().getLaunchIntentForPackage(pkg);
            if (i == null) return "{\"ok\":false,\"message\":\"That app can't be opened.\"}";
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            boolean left = ArtWatch.gameLeft(); // a game left with Home isn't in the way, and stays as it is
            int beside = ArtWatch.playingGame() && !left ? DisplayPicker.trackerDisplayId(act) : -1;
            int display = beside >= 0 ? beside : DisplayPicker.appDisplayId(act, !"bottom".equals(screen));
            if (display >= 0) {
                android.app.ActivityOptions options = android.app.ActivityOptions.makeBasic();
                options.setLaunchDisplayId(display);
                act.startActivity(i, options.toBundle());
            } else {
                act.startActivity(i);
            }
            if (beside < 0 && !left) ArtWatch.startApp(act, pkg);
            return "{\"ok\":true}";
        } catch (Exception e) {
            return "{\"ok\":false,\"message\":\"Could not open that app.\"}";
        }
    }

    /** Keys from the setup wizard, so the tracker can fill in its own settings. */
    @JavascriptInterface
    public String getConfig() {
        JSONObject o = new JSONObject();
        try {
            o.put("raUser", Prefs.get(act, "raUser", ""));
            o.put("raKey", Prefs.get(act, "raKey", ""));
            o.put("rev", Prefs.get(act, "credsRev", ""));
        } catch (Exception ignored) {
        }
        return o.toString();
    }

    /** The tracker's RetroAchievements login, kept in the app's private settings only. */
    @JavascriptInterface
    public void setRaCreds(String user, String key) {
        Prefs.put(act, "raUser", user == null ? "" : user.trim());
        Prefs.put(act, "raKey", key == null ? "" : key.trim());
        Prefs.put(act, "credsRev", String.valueOf(System.currentTimeMillis()));
    }

    /** True when the launcher is the device's home app (the menu then hides Close App: Android would just reopen it). */
    @JavascriptInterface
    public boolean isHomeApp() {
        return HomeApp.isHome(act);
    }

    /** Closes the whole app: the tracker, the top screen and the setup window. */
    @JavascriptInterface
    public void exitApp() {
        Playtime.flush(act); // time counted for a game still running, before the app is stopped
        act.runOnUiThread(new Runnable() {
            @Override
            public void run() {
                // The top screen (and the setup window) run in tasks of their own. Ending only this one and stopping
                // the app left the top screen's task behind, and Android started the app again to bring it back.
                // So every task the app has is closed first, then the app stops.
                try {
                    android.app.ActivityManager am = (android.app.ActivityManager) act.getSystemService(android.content.Context.ACTIVITY_SERVICE);
                    if (am != null) {
                        for (android.app.ActivityManager.AppTask t : am.getAppTasks()) {
                            try {
                                t.finishAndRemoveTask();
                            } catch (Exception ignored) {
                            }
                        }
                    }
                } catch (Exception ignored) {
                }
                act.finishAndRemoveTask();
                new android.os.Handler(android.os.Looper.getMainLooper()).postDelayed(new Runnable() {
                    @Override
                    public void run() {
                        android.os.Process.killProcess(android.os.Process.myPid());
                    }
                }, 500);
            }
        });
    }

    /** Launcher Settings, straight on one of its pages (1 Your Data, 2 Accounts, 3 Folders, 4 Emulators, 5 Screens). */
    @JavascriptInterface
    public void openSettingsAt(int page) {
        SetupActivity.openAtPage = page;
        openSettings();
    }

    /** Launcher Settings, straight on the page with the RetroAchievements login. */
    @JavascriptInterface
    public void openAccountSettings() {
        openSettingsAt(2);
    }

    /** What the menu's Launcher Settings list needs to know: whether each page still has something to do. */
    @JavascriptInterface
    public String setupStatus() {
        return SetupActivity.status(act).toString();
    }

    @JavascriptInterface
    public void openSettings() {
        act.runOnUiThread(new Runnable() {
            @Override
            public void run() {
                act.openSetup();
            }
        });
    }

    /** Battery level (0 to 1) and charging state, for the tracker's clock and battery readout. */
    @JavascriptInterface
    public String battery() {
        JSONObject o = new JSONObject();
        try {
            Intent i = act.registerReceiver(null, new IntentFilter(Intent.ACTION_BATTERY_CHANGED));
            int level = i == null ? -1 : i.getIntExtra(BatteryManager.EXTRA_LEVEL, -1);
            int scale = i == null ? -1 : i.getIntExtra(BatteryManager.EXTRA_SCALE, -1);
            int status = i == null ? -1 : i.getIntExtra(BatteryManager.EXTRA_STATUS, -1);
            double fraction = (level >= 0 && scale > 0) ? (double) level / scale : 1.0;
            o.put("level", fraction);
            o.put("charging", status == BatteryManager.BATTERY_STATUS_CHARGING
                    || status == BatteryManager.BATTERY_STATUS_FULL);
        } catch (Exception ignored) {
        }
        return o.toString();
    }

    /**
     * Starts fetching art for the games in the tracker's Library and Backlog (not every ROM in your folders).
     * gamesJson is [{title, console}]. Safe to call again.
     */
    @JavascriptInterface
    public void scrapeAll(String gamesJson) {
        List<String[]> games = new java.util.ArrayList<String[]>();
        try {
            JSONArray a = new JSONArray(gamesJson);
            for (int i = 0; i < a.length(); i++) {
                JSONObject o = a.optJSONObject(i);
                if (o != null) games.add(new String[]{o.optString("title"), o.optString("console")});
            }
        } catch (Exception ignored) {
        }
        LibraryScraper.scrapeAll(act, games);
    }

    @JavascriptInterface
    public String scrapeStatus() {
        return LibraryScraper.status(act);
    }

    // Pictures for games that aren't on RetroAchievements

    private static final java.util.concurrent.ExecutorService ART_IO = java.util.concurrent.Executors.newSingleThreadExecutor();

    /** The picture file behind an /art/<token> address, or null. Only files in folders the app already reads are served. */
    static File artForToken(String token) {
        try {
            // the address carries the file's own path, so a saved address still works after a restart
            File f = new File(new String(Base64.decode(token, Base64.URL_SAFE | Base64.NO_WRAP), "UTF-8"));
            if (!f.isFile()) return null;
            if (Config.inRomFolders(f)) return f;
            String p = f.getCanonicalPath();
            String r = Config.MEDIA_ROOT;
            if (!r.isEmpty() && p.startsWith(new File(r).getCanonicalPath() + "/")) return f;
            // fan art this app downloaded (shown behind the profile's panels)
            if (Shared.appCtx != null && p.startsWith(new File(DataStore.root(Shared.appCtx), "fanart").getCanonicalPath() + "/")) return f;
        } catch (Exception ignored) {
        }
        return null;
    }

    /** Which of these picture addresses (a JSON list) point to a file that isn't on this device, as a JSON list. */
    @JavascriptInterface
    public String artMissing(String json) {
        JSONArray out = new JSONArray();
        try {
            String local = "https://" + Config.APP_HOST_BUILTIN + "/art/";
            JSONArray in = new JSONArray(json);
            for (int i = 0; i < in.length(); i++) {
                String u = in.optString(i);
                if (u.startsWith(local) && artForToken(u.substring(local.length())) == null) out.put(u);
            }
        } catch (Exception ignored) {
        }
        return out.toString();
    }

    /**
     * Looks for a box-art style picture for a game the tracker has no art for: your frontend's media, then
     * ScreenScraper, then LaunchBox, then SteamGridDB (with a key). The page gets the address in window.thorCustomArt(id, url),
     * with an empty url when nothing was found .
     */
    @JavascriptInterface
    public void customArt(final String id, final String title, final String folder, final String romPath, final String console) {
        ART_IO.execute(new Runnable() {
            @Override
            public void run() {
                String url = "";
                try {
                    String fold = folder;
                    // No ROM for this exact system (a NES game when you only own the Game Boy one): use the game's own
                    // system, so the art is never taken from the same title on another system.
                    SystemMap.Sys own = null;
                    if (fold.isEmpty() && console != null && !console.isEmpty()) {
                        SystemMap map = Shared.systems();
                        java.util.List<SystemMap.Sys> L = map == null ? null : map.forConsole(console);
                        if (L != null && !L.isEmpty()) {
                            own = L.get(0);
                            fold = own.folder;
                        }
                    }
                    final boolean systemKnown = !fold.isEmpty();
                    if (Config.useEsdeMedia()) {
                        String p = fold.isEmpty() ? null : MediaFinder.boxArt(fold, romPath); // box art only, never the fan art
                        if (p == null) {
                            // no usable ROM path (added by name, or a picker address): find the ROM file by its title
                            java.util.List<RomIndex.Rom> pool = new java.util.ArrayList<RomIndex.Rom>();
                            for (RomIndex.Rom r : Shared.index().all()) {
                                if (systemKnown ? r.sys.folder.equals(fold) : console == null || console.isEmpty()) pool.add(r);
                            }
                            RomIndex.Rom r = Matcher.best(pool, title);
                            if (r != null) {
                                fold = r.sys.folder;
                                p = MediaFinder.boxArt(fold, r.file.getPath());
                            }
                        }
                        if (p != null && new File(p).isFile()) {
                            String token = Base64.encodeToString(p.getBytes("UTF-8"), Base64.URL_SAFE | Base64.NO_WRAP | Base64.NO_PADDING);
                            url = "https://" + Config.APP_HOST_BUILTIN + "/art/" + token;
                        }
                    }
                    // ScreenScraper next, so a phone with no ES-DE media still gets proper box art
                    if (url.isEmpty() && !fold.isEmpty()) {
                        try {
                            ScreenScraperClient.Info si = ScreenScraperClient.lookup(act, title, fold);
                            if (si != null && si.box != null) url = si.box;
                        } catch (java.io.IOException ignored) {
                        }
                    }
                    if (url.isEmpty() && Config.LAUNCHBOX_ART && !fold.isEmpty()) {
                        try {
                            String g = LaunchBoxArt.boxUrl(act, fold, title);
                            if (g != null) url = g;
                        } catch (java.io.IOException ignored) {
                        }
                    }
                    // A game that isn't on RetroAchievements has no other picture, so SteamGridDB's cover is the last
                    // resort. Game profiles (ids start with "modal-") never use it.
                    if (url.isEmpty() && !id.startsWith("modal-") && SteamGridDbClient.enabled(act)) {
                        try {
                            String g = SteamGridDbClient.gridFor(act, title);
                            if (g != null) url = g;
                        } catch (java.io.IOException ignored) {
                        }
                    }
                } catch (Exception ignored) {
                }
                MainActivity.deliverCustomArt(id, url);
            }
        });
    }

    // Adding games to the backlog from your ROM files

    /** Opens the system file picker (several files at once). The page gets the result in window.thorRomsPicked. */
    @JavascriptInterface
    public void pickRoms() {
        act.pickRoms();
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Save Manager (SaveManager.java). Each call works in the background and answers window.thorDescription(reqId, json)
    // with {ok, message, ...the game's save state}. The game is {gameId, title, console, file}.

    private static final String CLOSE_GAME = "Please close the game to manage your saves.";

    private interface SaveJob {
        JSONObject run(RomIndex.Rom rom, SaveManager.Where w, long gameId) throws Exception;
    }

    private void saveJob(final String reqId, final String json, final boolean writes, final SaveJob job) {
        SaveManager.IO.execute(new Runnable() {
            @Override
            public void run() {
                JSONObject out;
                try {
                    JSONObject o = new JSONObject(json);
                    long gameId = o.optLong("gameId", 0);
                    RomIndex.Rom rom = SaveManager.findRom(matchTitle(o), o.optString("console"), o.optString("file"));
                    if (rom == null) {
                        out = new JSONObject().put("ok", false).put("noRom", true)
                                .put("message", "Save Manager works with games you have a ROM for on this device.");
                    } else if (!SaveManager.filesAccess()) {
                        out = new JSONObject().put("ok", false)
                                .put("message", "Allow \"All files access\" for this app in Android settings, then try again.");
                    } else if (writes && ArtWatch.gameRunning()) {
                        out = saveState(rom, SaveManager.locate(act, rom), gameId).put("ok", false).put("message", CLOSE_GAME);
                    } else {
                        out = job.run(rom, SaveManager.locate(act, rom), gameId);
                    }
                } catch (Exception e) {
                    out = new JSONObject();
                    try {
                        out.put("ok", false).put("message", e.getMessage() == null ? "Something went wrong." : e.getMessage());
                    } catch (Exception ignored) {
                    }
                }
                MainActivity.deliverDescription(reqId, out.toString());
            }
        });
    }

    /** Everything the Save Manager section shows for a game. */
    private JSONObject saveState(RomIndex.Rom rom, SaveManager.Where w, long gameId) throws Exception {
        JSONObject o = new JSONObject();
        o.put("ok", true);
        o.put("emu", w.emu).put("emuLabel", w.emuLabel).put("core", w.core).put("supported", w.supported);
        o.put("needFolder", w.needFolder).put("folder", w.folder);
        o.put("pickable", SaveManager.needsPick(w.emu) || "retroarch".equals(w.emu));
        o.put("problem", w.problem);
        o.put("running", ArtWatch.gameRunning());
        o.put("multi", w.multi);
        o.put("canImport", w.supported && !w.needFolder && w.problem.isEmpty()
                && (w.multi || w.newTarget != null || !w.files.isEmpty() || w.stateTarget != null));
        o.put("hasState", w.hasState);
        if (!w.files.isEmpty()) {
            o.put("save", new JSONObject().put("name", SaveManager.fileName(w))
                    .put("size", SaveManager.size(w.files)).put("modified", SaveManager.newest(w.files))
                    .put("files", w.files.size()));
        }
        if (w.state != null) {
            o.put("state", new JSONObject().put("size", w.state.length()).put("modified", w.state.lastModified()));
        }
        // each backup line shows the newer of the save's and the auto state's copies
        JSONObject local = latest(SaveManager.localBackup(act, rom), SaveManager.stateBackup(act, rom));
        if (local != null) o.put("backup", local);
        JSONObject prev = latest(SaveManager.previousBackup(act, rom), SaveManager.statePrevious(act, rom));
        if (prev != null) o.put("previous", prev);
        JSONObject old = latest(SaveManager.oldSave(act, rom), SaveManager.stateOld(act, rom));
        if (old != null) o.put("old", old);
        o.put("auto", SaveManager.autoOn(act));
        long autoAt = SaveManager.autoAt(act, rom);
        if (autoAt > 0) o.put("autoAt", autoAt);
        o.put("cloud", CloudSync.isOn(act));
        if (CloudSync.isOn(act)) {
            try {
                String token = CloudSync.saveToken(act);
                if (token == null) {
                    o.put("driveSignIn", true);
                } else {
                    JSONObject best = null;
                    String[] names = w.hasState
                            ? new String[] {SaveManager.driveName(gameId, rom), SaveManager.stateDriveName(gameId, rom)}
                            : new String[] {SaveManager.driveName(gameId, rom)};
                    for (String n : names) {
                        JSONObject f = CloudSync.saveFind(token, n);
                        if (!f.has("id")) continue;
                        JSONObject p = f.optJSONObject("appProperties");
                        long saved = p == null ? 0 : Long.parseLong(p.optString("saved", "0"));
                        if (best != null && best.optLong("modified") >= saved) continue;
                        best = new JSONObject().put("modified", saved)
                                .put("device", p == null ? "" : p.optString("device")).put("name", p == null ? "" : p.optString("file"));
                    }
                    if (best != null) o.put("drive", best);
                }
            } catch (Exception e) {
                o.put("driveError", true);
            }
        }
        return o;
    }

    /** {modified} for the newer of two backup files (either can be null), or null when there's neither. */
    private static JSONObject latest(File a, File b) throws Exception {
        File f = a == null ? b : (b == null || a.lastModified() >= b.lastModified() ? a : b);
        return f == null ? null : new JSONObject().put("modified", f.lastModified()).put("name", f.getName());
    }

    @JavascriptInterface
    public void savesInfo(String reqId, String json) {
        saveJob(reqId, json, false, (rom, w, gameId) -> saveState(rom, w, gameId));
    }

    /** Backs the save up on the device and on Drive; asks first (confirmOlder) when the save is older than the backup. */
    @JavascriptInterface
    public void savesBackup(String reqId, String json, final boolean force) {
        saveJob(reqId, json, true, (rom, w, gameId) -> {
            if (w.files.isEmpty() && w.state == null) {
                return saveState(rom, w, gameId).put("ok", false).put("message", "There's no in-game save to back up yet.");
            }
            File local = SaveManager.localBackup(act, rom);
            if (!force && !w.files.isEmpty() && local != null && local.lastModified() > SaveManager.newest(w.files)) {
                return saveState(rom, w, gameId).put("ok", false).put("confirmOlder", true).put("backupDate", local.lastModified());
            }
            String msg = SaveManager.backup(act, w, gameId, false);
            return saveState(rom, w, gameId).put("message", msg);
        });
    }

    @JavascriptInterface
    public void savesShare(String reqId, String json) {
        saveJob(reqId, json, true, (rom, w, gameId) -> {
            if (w.files.isEmpty()) return saveState(rom, w, gameId).put("ok", false).put("message", "There's no in-game save to share yet.");
            SaveManager.share(act, SaveManager.fileName(w), SaveManager.pack(w));
            return saveState(rom, w, gameId);
        });
    }

    /**
     * source: "device" (this game's backup), "previous" (the backup before it), "drive" (the Google Drive backup) or
     * "file" (name and base64 given).
     */
    @JavascriptInterface
    public void savesImport(String reqId, String json, final String source, final String name, final String base64) {
        saveJob(reqId, json, true, (rom, w, gameId) -> {
            // the save and the auto save state come in together; either can be missing
            byte[] save = null, state = null;
            String saveName = "";
            if ("device".equals(source) || "previous".equals(source)) {
                boolean prev = "previous".equals(source);
                File s = prev ? SaveManager.previousBackup(act, rom) : SaveManager.localBackup(act, rom);
                File st = !w.hasState ? null : (prev ? SaveManager.statePrevious(act, rom) : SaveManager.stateBackup(act, rom));
                if (s == null && st == null) return saveState(rom, w, gameId).put("ok", false).put("message", "There's no backup on this device.");
                if (s != null) {
                    save = SaveManager.readAll(s);
                    saveName = s.getName();
                }
                if (st != null) state = SaveManager.readAll(st);
            } else if ("drive".equals(source)) {
                String token = CloudSync.saveToken(act);
                if (token == null) return saveState(rom, w, gameId).put("ok", false).put("message", "Sign in to Google again in Cloud sync.");
                JSONObject f = CloudSync.saveFind(token, SaveManager.driveName(gameId, rom));
                JSONObject fs = w.hasState ? CloudSync.saveFind(token, SaveManager.stateDriveName(gameId, rom)) : new JSONObject();
                if (!f.has("id") && !fs.has("id")) {
                    return saveState(rom, w, gameId).put("ok", false).put("message", "There's no backup of this game on Google Drive.");
                }
                if (f.has("id")) {
                    save = CloudSync.saveDownload(token, f.getString("id"));
                    JSONObject p = f.optJSONObject("appProperties");
                    saveName = p == null ? "" : p.optString("file");
                }
                if (fs.has("id")) state = CloudSync.saveDownload(token, fs.getString("id"));
            } else {
                byte[] data = SaveManager.unb64(base64);
                String n = name == null ? "" : name;
                if (w.hasState && SaveManager.isStateName(n)) {
                    state = data;
                } else {
                    save = data;
                    saveName = n;
                }
            }
            if (save != null && save.length == 0) save = null;
            if (state != null && state.length == 0) state = null;
            if (save == null && state == null) return saveState(rom, w, gameId).put("ok", false).put("message", "That save is empty.");
            boolean hadSomething = !w.files.isEmpty() || w.state != null;
            SaveManager.importPair(act, w, saveName, save, state);
            String what = save != null && state != null ? "Save and auto save state imported."
                    : (save != null ? "Save imported." : "Auto save state imported.");
            return saveState(rom, SaveManager.locate(act, rom), gameId).put("message", hadSomething
                    ? what + " Your old save is kept: Go back to old save puts it back."
                    : what);
        });
    }

    /** Puts back the save (and auto state) from before the last import; what it replaces becomes the old save, so it can be undone. */
    @JavascriptInterface
    public void savesGoBack(String reqId, String json) {
        saveJob(reqId, json, true, (rom, w, gameId) -> {
            if (!SaveManager.goBack(act, w)) return saveState(rom, w, gameId).put("ok", false).put("message", "There's no old save to go back to.");
            return saveState(rom, SaveManager.locate(act, rom), gameId).put("message", "Your old save is back.");
        });
    }

    /** Asks for the folder an emulator keeps its saves in; the answer goes to window.thorSaveFolder(emu, path). */
    @JavascriptInterface
    public void savesPickFolder(String emu) {
        act.pickSaveFolder(emu);
    }

    /** Asks for the folder an emulator shares in the picker, for the Controls card; then calls window.thorControlsFolder(). */
    @JavascriptInterface
    public void controlsPickFolder(String emu) {
        act.pickControlsFolder(emu);
    }

    /** Forgets that folder again. */
    @JavascriptInterface
    public void controlsForgetFolder(String emu) {
        ControlsReader.forgetTree(act, emu);
    }

    /**
     * The emulator a game plays in and, when full, its button settings if they can be read, for the Controls card. The
     * answer goes to window.thorDescription(reqId, json) (see ControlsReader).
     */
    @JavascriptInterface
    public void controlsInfo(final String reqId, final String json, final boolean full) {
        DESC_IO.execute(new Runnable() {
            @Override
            public void run() {
                String out = "{\"ok\":false}";
                try {
                    JSONObject o = new JSONObject(json);
                    RomIndex.Rom rom = SaveManager.findRom(matchTitle(o), o.optString("console"), o.optString("file"));
                    if (rom != null) out = ControlsReader.info(act, rom, full).toString();
                } catch (Exception ignored) {
                }
                MainActivity.deliverDescription(reqId, out);
            }
        });
    }

    /**
     * Whether a game's RetroArch core has the BIOS it needs, for a line under Play. The answer goes to
     * window.thorDescription(reqId, json) (see BiosCheck).
     */
    @JavascriptInterface
    public void biosCheck(final String reqId, final String json) {
        DESC_IO.execute(new Runnable() {
            @Override
            public void run() {
                String out = "{\"ok\":true}";
                try {
                    JSONObject o = new JSONObject(json);
                    RomIndex.Rom rom = SaveManager.findRom(matchTitle(o), o.optString("console"), o.optString("file"));
                    if (rom != null) out = BiosCheck.check(act, rom, o.optString("console"), o.optBoolean("neoGeo")).toString();
                } catch (Exception ignored) {
                }
                MainActivity.deliverDescription(reqId, out);
            }
        });
    }

    /** The systems that have ROMs, as [{folder, ra:[names], count}]. */
    @JavascriptInterface
    public String romSystems() {
        JSONArray out = new JSONArray();
        try {
            Map<String, SystemMap.Sys> sysOf = new java.util.TreeMap<String, SystemMap.Sys>();
            Map<String, Integer> counts = new HashMap<String, Integer>();
            for (Map.Entry<SystemMap.Sys, Integer> e : Shared.index().systemCounts().entrySet()) {
                String folder = e.getKey().folder;
                sysOf.put(folder, e.getKey());
                Integer n = counts.get(folder);
                counts.put(folder, n == null ? e.getValue() : n + e.getValue());
            }
            for (Map.Entry<String, SystemMap.Sys> e : sysOf.entrySet()) {
                JSONObject o = new JSONObject();
                o.put("folder", e.getKey());
                o.put("ra", new JSONArray(e.getValue().ra));
                o.put("count", counts.get(e.getKey()));
                out.put(o);
            }
        } catch (Exception ignored) {
        }
        return out.toString();
    }

    /** Every game in one system folder, as [{title, folder, ra:[names]}]. */
    @JavascriptInterface
    public String romsIn(String folder) {
        JSONArray out = new JSONArray();
        try {
            RomIndex index = Shared.index();
            for (RomIndex.Rom r : index.inFolder(folder)) {
                // a game in more than one ROM folder is listed once, as the copy in the preferred folder
                if (index.preferred(r) != r) continue;
                out.put(romJson(r.name, r.sys, r.file.getPath()));
            }
        } catch (Exception ignored) {
        }
        return out.toString();
    }

    /** The RetroAchievements hash of one ROM file picked in the app's own ROM picker, or "" (see romMd5). */
    @JavascriptInterface
    public String romHash(String path) {
        if (path == null || path.isEmpty()) return "";
        try {
            File f = new File(path);
            return f.isFile() ? romMd5(f) : "";
        } catch (Exception e) {
            return "";
        }
    }

    private static final java.util.Set<String> HASH_EXT =new java.util.HashSet<String>(java.util.Arrays.asList(
            "gb", "gbc", "gba", "nes", "sfc", "smc", "fig", "swc", "md", "gen", "smd", "bin", "sms", "gg", "pce", "sg", "sc",
            "z64", "v64", "n64", "lnx", "a78", "a26", "ngp", "ngc", "ws", "wsc", "vb", "col", "int", "32x", "nds", "mx1", "mx2"));

    /**
     * The MD5 RetroAchievements uses to identify a cartridge ROM, or "" when it can't be worked out here (discs,
     * zip files, big files). Copier headers that RetroAchievements leaves out are skipped: iNES (NES), the 512 byte
     * SNES header, Lynx and 7800 headers; N64 files are put in big-endian order first.
     */
    static String romMd5(File f) {
        try {
            String n = f.getName().toLowerCase(java.util.Locale.ROOT);
            int dot = n.lastIndexOf('.');
            String ext = dot >= 0 ? n.substring(dot + 1) : "";
            if (!HASH_EXT.contains(ext) || f.length() > 64L * 1024 * 1024 || f.length() == 0) return "";
            byte[] data = new byte[(int) f.length()];
            java.io.FileInputStream in = new java.io.FileInputStream(f);
            try {
                int off = 0;
                while (off < data.length) {
                    int r = in.read(data, off, data.length - off);
                    if (r < 0) break;
                    off += r;
                }
            } finally {
                in.close();
            }
            int start = 0;
            if (ext.equals("nes") && data.length > 16 && data[0] == 'N' && data[1] == 'E' && data[2] == 'S' && data[3] == 0x1A) start = 16;
            else if ((ext.equals("sfc") || ext.equals("smc") || ext.equals("fig") || ext.equals("swc")) && data.length % 1024 == 512) start = 512;
            else if (ext.equals("lnx") && data.length > 64 && data[0] == 'L' && data[1] == 'Y' && data[2] == 'N' && data[3] == 'X') start = 64;
            else if (ext.equals("a78") && data.length > 128 && data[1] == 'A' && data[2] == 'T' && data[3] == 'A' && data[4] == 'R' && data[5] == 'I') start = 128;
            if (ext.equals("z64") || ext.equals("v64") || ext.equals("n64")) {
                int b0 = data.length > 3 ? (data[0] & 0xff) : 0;
                if (b0 == 0x37) { // v64: every two bytes swapped
                    for (int i = 0; i + 1 < data.length; i += 2) { byte t = data[i]; data[i] = data[i + 1]; data[i + 1] = t; }
                } else if (b0 == 0x40) { // n64: every four bytes reversed
                    for (int i = 0; i + 3 < data.length; i += 4) {
                        byte t = data[i]; data[i] = data[i + 3]; data[i + 3] = t;
                        t = data[i + 1]; data[i + 1] = data[i + 2]; data[i + 2] = t;
                    }
                }
            }
            java.security.MessageDigest md = java.security.MessageDigest.getInstance("MD5");
            md.update(data, start, data.length - start);
            StringBuilder sb = new StringBuilder();
            for (byte b : md.digest()) sb.append(String.format("%02x", b));
            return sb.toString();
        } catch (Throwable e) {
            return "";
        }
    }

    /**
     * RetroAchievements' list of games with achievements for a console (as GetGameList with f=1 and h=1 gives it),
     * from the copy on the device, or "" when it isn't here yet (it is then fetched for next time). See RaCatalog.
     */
    @JavascriptInterface
    public String raCatalogList(int consoleId) {
        String s = RaCatalog.list(act, consoleId);
        return s == null ? "" : s;
    }

    /** RetroAchievements' IDs of the Arcade games that are Neo Geo games, as a JSON list (NeoGeoGames). */
    @JavascriptInterface
    public String neoGeoIds() {
        try {
            return NeoGeoGames.ids(act);
        } catch (Exception e) {
            return "[]";
        }
    }

    /**
     * The hashes of every ROM RetroAchievements supports for a game, as a JSON list, from the copy on the device;
     * "" when the game isn't in it (ask RetroAchievements then). The first game of a console reads that console's list,
     * so the answer comes back to window.thorDescription(reqId, json) instead of holding the page up.
     */
    @JavascriptInterface
    public void raCatalogHashesAsync(final String reqId, final String gameId, final String console) {
        LOCAL_IO.execute(new Runnable() {
            @Override
            public void run() {
                String out = "";
                try {
                    String[] h = RaCatalog.hashes(act, Integer.parseInt(gameId.trim()), console);
                    if (h != null) {
                        JSONArray a = new JSONArray();
                        for (String x : h) a.put(x);
                        out = a.toString();
                    }
                } catch (Exception ignored) {
                }
                MainActivity.deliverDescription(reqId, out);
            }
        });
    }

    /**
     * For the note under Play: RetroAchievements' fingerprint (hash) of the ROM Play would start, and of its other
     * copies, worked out in the background. The answer comes back to window.thorDescription(reqId, json) as
     * {"hash":"..","copies":[{"name":"..","hash":".."}]}; a hash is "" when it can't be worked out here (discs, DS),
     * and then nothing is said about that ROM.
     */
    @JavascriptInterface
    public void romCheckAsync(final String reqId, final String json) {
        DESC_IO.execute(new Runnable() {
            @Override
            public void run() {
                JSONObject out = new JSONObject();
                try {
                    JSONObject o = new JSONObject(json);
                    RomIndex.Rom rom = Shared.playRom(matchTitle(o), o.optString("console"), o.optString("file"));
                    if (rom != null) {
                        out.put("hash", RaHash.of(rom.file, RaHash.folderOf(rom)));
                        org.json.JSONArray copies = new org.json.JSONArray();
                        java.util.List<RomIndex.Rom> list = Shared.index().copiesOf(rom);
                        for (RomIndex.Rom c : list) {
                            if (c.file.equals(rom.file)) continue;
                            copies.put(new JSONObject().put("name", c.file.getName())
                                    .put("hash", RaHash.of(c.file, RaHash.folderOf(c))));
                        }
                        out.put("copies", copies);
                    }
                } catch (Exception ignored) {
                }
                MainActivity.deliverDescription(reqId, out.toString());
            }
        });
    }

    /**
     * Looks through the console's ROM folders for a file whose RetroAchievements hash is one of these, for a game its
     * title didn't find (a ROM hack's patched file is named after the patch, or a file was renamed). Answers {path}
     * through deliverDescription, with an empty path when nothing matches. The newest files are hashed first, since
     * a patched hack is usually the most recent file, and hashes are kept while the app runs (RaHash).
     */
    // Get from PC (PcRoms): only offered once a PC shared folder is set up in Launcher settings.

    @JavascriptInterface
    public boolean pcSetUp() {
        return PcRoms.setUp(act);
    }

    /** Looks for a game on the PC in the background; the answer comes back through thorDescription. */
    @JavascriptInterface
    public void pcFindAsync(final String reqId, final String json) {
        DESC_IO.execute(new Runnable() {
            @Override
            public void run() {
                String r = "{\"state\":\"none\"}";
                try {
                    JSONObject o = new JSONObject(json);
                    r = PcRoms.find(act, matchTitle(o), o.optString("console")).toString();
                } catch (Exception ignored) {
                }
                MainActivity.deliverDescription(reqId, r);
            }
        });
    }

    @JavascriptInterface
    public boolean pcCopy(String id) {
        return PcRoms.startCopy(act, id);
    }

    @JavascriptInterface
    public String pcCopyStatus() {
        return PcRoms.status().toString();
    }

    @JavascriptInterface
    public void pcCopyCancel() {
        PcRoms.cancel();
    }

    /** Remembers which system a PC folder holds, picked by hand in a game profile. */
    @JavascriptInterface
    public void pcSetFolder(String folder, String base) {
        PcRoms.setFolder(act, folder, base);
    }

    @JavascriptInterface
    public void findRomByHashAsync(final String reqId, final String json) {
        DESC_IO.execute(new Runnable() {
            @Override
            public void run() {
                JSONObject out = new JSONObject();
                try {
                    JSONObject o = new JSONObject(json);
                    JSONArray want = o.optJSONArray("md5s");
                    java.util.Set<String> md5s = new java.util.HashSet<String>();
                    for (int i = 0; want != null && i < want.length(); i++) md5s.add(want.optString(i).toLowerCase(java.util.Locale.ROOT));
                    String found = "";
                    SystemMap map = Shared.systems();
                    if (!md5s.isEmpty() && map != null) {
                        Shared.index().awaitReady(4000);
                        List<RomIndex.Rom> roms = new java.util.ArrayList<RomIndex.Rom>(Shared.index().forSystems(map.forConsole(o.optString("console"))));
                        java.util.Collections.sort(roms, new java.util.Comparator<RomIndex.Rom>() {
                            @Override
                            public int compare(RomIndex.Rom a, RomIndex.Rom b) {
                                return Long.compare(b.file.lastModified(), a.file.lastModified());
                            }
                        });
                        for (RomIndex.Rom r : roms) {
                            String h = RaHash.of(r.file, RaHash.folderOf(r));
                            if (!h.isEmpty() && md5s.contains(h)) { found = r.file.getPath(); break; }
                        }
                    }
                    out.put("path", found);
                } catch (Exception ignored) {
                }
                MainActivity.deliverDescription(reqId, out.toString());
            }
        });
    }

    /** Unpacks a 7z or rar patch download (base64) for ROM Hacks: see ArchiveUnpack. */
    @JavascriptInterface
    public String unpackArchive(String base64) {
        return ArchiveUnpack.unpack(base64);
    }

    /** True only while describing files the person picked: hashing every ROM in a folder would be slow. */
    private static boolean pickedHash;

    private static JSONObject romJson(String title, SystemMap.Sys sys, String path) throws org.json.JSONException {
        JSONObject o = new JSONObject();
        o.put("title", title);
        o.put("path", path == null ? "" : path);
        o.put("folder", sys == null ? "" : sys.folder);
        o.put("ra", sys == null ? new JSONArray() : new JSONArray(sys.ra));
        if (pickedHash && path != null) o.put("md5", romMd5(new File(path)));
        return o;
    }

    /** Describes files picked with the file picker: their titles and, where it can be told, their system. */
    static String describePicked(android.content.Context ctx, java.util.List<android.net.Uri> uris) {
        JSONArray out = new JSONArray();
        List<RomIndex.Rom> all = Shared.index().all();
        SystemMap map = Shared.systems();
        java.util.Set<String> seenGames = new java.util.HashSet<String>();
        pickedHash = true;
        for (android.net.Uri u : uris) {
            try {
                String path = PathUtil.fromDocument(u);
                String name = path != null ? new File(path).getName() : displayName(ctx, u);
                if (name == null || name.isEmpty()) continue;
                int dot = name.lastIndexOf('.');
                String title = dot > 0 ? name.substring(0, dot) : name;

                SystemMap.Sys sys = null;
                if (path != null) {
                    for (RomIndex.Rom r : all) {
                        if (r.file.getPath().equals(path)) {
                            sys = r.sys;
                            break;
                        }
                    }
                    if (sys == null && map != null) {
                        String parent = new File(path).getParentFile() == null ? "" : new File(path).getParentFile().getName();
                        for (SystemMap.Sys s : map.all) {
                            if (s.folder.equalsIgnoreCase(parent)) {
                                sys = s;
                                break;
                            }
                        }
                    }
                }
                if (sys == null && path != null && map != null) { // a disc the list doesn't hold: find the system by folder
                    int best = -1;
                    for (SystemMap.Sys s : map.all) {
                        File d = s.dirOf(path);
                        if (d != null && d.getPath().length() > best) {
                            sys = s;
                            best = d.getPath().length();
                        }
                    }
                }
                // Any disc of a multi-disc game stands for the whole game: one entry, pointing at the playlist when
                // there is one, else at disc 1. Picking several discs, or the playlist too, still adds it once.
                if (path != null) {
                    File picked = new File(path);
                    boolean isM3u = name.toLowerCase(java.util.Locale.ROOT).endsWith(".m3u");
                    if (isM3u || RomIndex.discNo(name) > 0) {
                        String game = RomIndex.discGame(title);
                        File dir = picked.getParentFile();
                        File target = picked;
                        if (dir != null) {
                            File m3u = new File(dir, game + ".m3u");
                            if (m3u.isFile()) target = m3u;
                            else if (!isM3u) {
                                File[] sibs = dir.listFiles();
                                File first = picked;
                                int firstNo = RomIndex.discNo(name);
                                String ext = name.substring(name.lastIndexOf('.') + 1).toLowerCase(java.util.Locale.ROOT);
                                if (sibs != null) {
                                    for (File f : sibs) {
                                        String fn = f.getName();
                                        if (!fn.toLowerCase(java.util.Locale.ROOT).endsWith("." + ext)) continue;
                                        int d = fn.lastIndexOf('.');
                                        String fb = d > 0 ? fn.substring(0, d) : fn;
                                        if (RomIndex.discNo(fn) > 0 && RomIndex.discGame(fb).equalsIgnoreCase(game) && RomIndex.discNo(fn) < firstNo) {
                                            first = f;
                                            firstNo = RomIndex.discNo(fn);
                                        }
                                    }
                                }
                                target = first;
                            }
                        }
                        String key = (dir == null ? "" : dir.getPath()) + "/" + game.toLowerCase(java.util.Locale.ROOT);
                        if (!seenGames.add(key)) continue;
                        path = target.getPath();
                        title = game;
                    }
                }
                out.put(romJson(title, sys, path));
            } catch (Exception ignored) {
            }
        }
        pickedHash = false;
        return out.toString();
    }

    private static String displayName(android.content.Context ctx, android.net.Uri u) {
        android.database.Cursor c = null;
        try {
            c = ctx.getContentResolver().query(u, new String[]{android.provider.OpenableColumns.DISPLAY_NAME}, null, null, null);
            if (c != null && c.moveToFirst()) return c.getString(0);
        } catch (Exception ignored) {
        } finally {
            if (c != null) c.close();
        }
        return null;
    }

    // The tracker's saved data, kept as files in the app's data folder (see DataStore). window.storage uses these.

    /** The keys that start with prefix, as a JSON array. */
    @JavascriptInterface
    public String dataList(String prefix) {
        String s = new org.json.JSONArray(DataStore.list(act, prefix == null ? "" : prefix)).toString();
        return s;
    }

    /** Every saved value up to 256K characters in one go, as a JSON object (name -> text), so the page can start without hundreds of calls. */
    @JavascriptInterface
    public String dataPreload() {
        String s = DataStore.preload(act, 256 * 1024, 12 * 1024 * 1024);
        return s;
    }

    /** One saved value in a single call, or null when there is none. */
    @JavascriptInterface
    public String dataGet(String key) {
        String s = DataStore.get(act, key);
        if (s != null && s.length() > 1000000) return "\u0000big"; // too large for one call: the page reads it in pieces
        return s;
    }

    /** Number of pieces the value is read in, or -1 when there is none. */
    @JavascriptInterface
    public int dataChunks(String key) {
        int n = DataStore.chunks(act, key);
        return n;
    }

    @JavascriptInterface
    public String dataChunk(String key, int index) {
        String s = DataStore.chunk(act, key, index);
        return s;
    }

    @JavascriptInterface
    public boolean dataPut(String key, int index, String piece, boolean last) {
        return DataStore.put(act, key, index, piece, last);
    }

    @JavascriptInterface
    public boolean dataDelete(String key) {
        return DataStore.delete(act, key);
    }

    /** Where the app's files are kept, for the settings screen. */
    @JavascriptInterface
    public String dataLocation() {
        JSONObject o = new JSONObject();
        try {
            java.io.File root = DataStore.root(act);
            o.put("path", root.getPath());
            o.put("private", root.equals(act.getFilesDir()));
        } catch (Exception ignored) {
        }
        return o.toString();
    }

    // ROM hacks: use the ROM the launcher already found, and save the patched one beside it
    /**
     * Looks for the ROM of a game the same way Play does. Returns {found, name, folder, path, size, token}. The page
     * reads the file from /rom/<token>, so a big ROM never has to be pushed through this bridge as text.
     */
    @JavascriptInterface
    public String findRom(String json) {
        JSONObject o = new JSONObject();
        try {
            JSONObject in = new JSONObject(json);
            if (!Environment.isExternalStorageManager()) {
                o.put("found", false);
                o.put("reason", "access");
                return o.toString();
            }
            // the default picked for the game, unless that is a patched copy: patches go on the original
            RomIndex.Rom rom = Shared.defaultRom(in.optString("title"), in.optString("console"));
            PatchedRoms.load(act);
            if (rom == null || PatchedRoms.is(rom.file)) rom = Shared.findRom(in.optString("title"), in.optString("console"));
            if (rom == null) {
                o.put("found", false);
                return o.toString();
            }
            String token = nextId() + "-" + Long.toHexString(System.nanoTime());
            ROM_TOKENS.put(token, rom.file);
            o.put("found", true);
            o.put("name", rom.file.getName());
            o.put("folder", rom.sys.folder);
            o.put("path", rom.file.getPath());
            o.put("size", rom.file.length());
            o.put("token", token);
        } catch (Exception e) {
            try {
                o.put("found", false);
            } catch (Exception ignored) {
            }
        }
        return o.toString();
    }

    /**
     * Looks beside the ROM for a patched copy saved earlier that holds exactly these bytes (same length and CRC-32), so
     * applying the same patch again doesn't save a second file. Only the name the patch is saved under, and the
     * numbered copies of it, are looked at. Returns {found, name, path}.
     */
    @JavascriptInterface
    public String romSaveFindSame(String basePath, String fileName, String size, String crcHex) {
        JSONObject o = new JSONObject();
        try {
            o.put("found", false);
            File base = new File(basePath);
            File dir = base.getParentFile();
            if (dir == null || !insideRoms(base)) return o.toString();
            long wantSize = Long.parseLong(size);
            long wantCrc = Long.parseLong(crcHex, 16);
            String safe = fileName.replaceAll("[\\\\/:*?\"<>|]", "_");
            int dot = safe.lastIndexOf('.');
            String stem = dot > 0 ? safe.substring(0, dot) : safe;
            String ext = dot > 0 ? safe.substring(dot) : "";
            File f = new File(dir, safe);
            // the numbering has no gaps unless a copy was deleted by hand, so a few misses in a row end the search
            for (int n = 1, missing = 0; missing < 3 && n < 200; n++) {
                if (f.isFile()) {
                    missing = 0;
                    if (f.length() == wantSize && crcOf(f) == wantCrc) {
                        o.put("found", true);
                        o.put("name", f.getName());
                        o.put("path", f.getPath());
                        return o.toString();
                    }
                } else {
                    missing++;
                }
                f = new File(dir, stem + " (" + n + ")" + ext);
            }
        } catch (Exception ignored) {
        }
        return o.toString();
    }

    private static long crcOf(File f) throws java.io.IOException {
        java.util.zip.CRC32 crc = new java.util.zip.CRC32();
        byte[] buf = new byte[1 << 16];
        java.io.FileInputStream in = new java.io.FileInputStream(f);
        try {
            int n;
            while ((n = in.read(buf)) > 0) crc.update(buf, 0, n);
        } finally {
            in.close();
        }
        return crc.getValue();
    }

    /** ROM Hacks tells the app that a patched copy is a hack with its own entry, so it isn't offered as the original. */
    @JavascriptInterface
    public void patchedIsHack(String patchedPath) {
        try {
            File patched = new File(patchedPath);
            if (insideRoms(patched) && patched.isFile()) PatchedRoms.noteHack(act, patched);
        } catch (Exception ignored) {
        }
    }

    /** ROM Hacks tells the app each patched copy it saved or found again, and the ROM it came from. */
    @JavascriptInterface
    public void patchedNote(String patchedPath, String basePath) {
        try {
            File patched = new File(patchedPath);
            File base = new File(basePath);
            if (insideRoms(patched) && insideRoms(base) && patched.isFile()) PatchedRoms.note(act, patched, base);
        } catch (Exception ignored) {
        }
    }

    /**
     * What holding Play offers when a game has more than one ROM: [{name, ext, path, kind, where, def}], empty when it
     * has just the one. The ROM Play starts comes first (kind "main"), then the others that fit the game's name
     * (kind "copy"), then the patched copies made from them in ROM Hacks (kind "patch"). Hacks are left out: they are
     * games of their own. def marks the one picked as
     * the game's default.
     */
    @JavascriptInterface
    public String patchedList(String json) {
        org.json.JSONArray out = new org.json.JSONArray();
        try {
            JSONObject o = new JSONObject(json);
            PatchedRoms.load(act);
            String title = matchTitle(o);
            String console = o.optString("console");
            RomIndex.Rom played = Shared.playRom(title, console, o.optString("file"));
            if (played == null) return "[]";
            RomIndex.Rom def = Shared.defaultRom(title, console);

            // by path, so nothing is listed twice
            java.util.Map<String, File> roms = new java.util.LinkedHashMap<String, File>();
            java.util.Map<String, File> patched = new java.util.LinkedHashMap<String, File>();
            java.util.List<RomIndex.Rom> all = new java.util.ArrayList<RomIndex.Rom>(Shared.index().copiesOf(played));
            // the game's own file, when a default was picked that isn't it
            RomIndex.Rom own = Shared.findRomByPath(o.optString("file"));
            if (own != null) all.add(own);
            all.addAll(Shared.romsFor(title, console));
            for (RomIndex.Rom r : all) {
                (PatchedRoms.is(r.file) ? patched : roms).put(r.file.getPath(), r.file);
            }
            for (File f : new java.util.ArrayList<File>(roms.values())) {
                for (File p : PatchedRoms.of(f)) patched.put(p.getPath(), p);
            }
            patched.keySet().removeAll(PatchedRoms.hacks(act)); // a hack is a game of its own, played from its own entry
            String first = played.file.getPath();
            roms.remove(first);
            patched.remove(first);
            if (roms.isEmpty() && patched.isEmpty()) return "[]";

            String defPath = def == null ? "" : def.file.getPath();
            out.put(choiceJson(played.file, "main", defPath).put("patched", PatchedRoms.is(played.file)));
            for (File f : roms.values()) out.put(choiceJson(f, "copy", defPath));
            for (File f : patched.values()) out.put(choiceJson(f, "patch", defPath));
        } catch (Exception ignored) {
        }
        return out.toString();
    }

    private static JSONObject choiceJson(File f, String kind, String defPath) throws org.json.JSONException {
        JSONObject e = new JSONObject();
        String n = f.getName();
        int dot = n.lastIndexOf('.');
        e.put("name", dot > 0 ? n.substring(0, dot) : n);
        e.put("ext", dot > 0 ? n.substring(dot + 1) : "");
        e.put("path", f.getPath());
        e.put("kind", kind);
        e.put("def", f.getPath().equals(defPath));
        int i = Config.romFolderOf(f);
        e.put("where", i < 0 ? "" : Config.folderLabel(Config.ROM_FOLDERS.get(i).path));
        return e;
    }

    /**
     * Picks the ROM a game starts from now on. "pick" is the file's path, or empty to leave the choice to the app
     * again. The emulator chosen for this game goes along when the new ROM has none of its own.
     */
    @JavascriptInterface
    public boolean setDefaultRom(String json) {
        try {
            JSONObject o = new JSONObject(json);
            String title = matchTitle(o);
            String console = o.optString("console");
            String pick = o.optString("pick");
            if (!pick.isEmpty()) {
                File f = new File(pick);
                if (!f.isFile() || !insideRoms(f)) return false;
            }
            RomIndex.Rom before = Shared.playRom(title, console, o.optString("file"));
            if (!DefaultRoms.set(act, Shared.systems(), title, console, pick)) return false;
            RomIndex.Rom now = Shared.playRom(title, console, o.optString("file"));
            if (before != null && now != null && before.sys.folder.equals(now.sys.folder)) {
                String emu = Prefs.get(act, Launcher.gameKey(before), "");
                if (!emu.isEmpty() && Prefs.get(act, Launcher.gameKey(now), "").isEmpty()) {
                    Prefs.put(act, Launcher.gameKey(now), emu);
                }
            }
            return true;
        } catch (Exception e) {
            return false;
        }
    }

    /** True when this file is still there, inside the ROMs folder. Used to check a patched disc made earlier. */
    @JavascriptInterface
    public boolean romFileExists(String path) {
        try {
            File f = new File(path);
            return insideRoms(f) && f.isFile();
        } catch (Exception e) {
            return false;
        }
    }

    /**
     * Starts saving a patched ROM in the same folder as the ROM it was made from. Returns {ok, id, name, path}.
     * Send the bytes with romSaveChunk, then call romSaveEnd.
     */
    @JavascriptInterface
    public String romSaveBegin(String basePath, String fileName) {
        JSONObject o = new JSONObject();
        try {
            File base = new File(basePath);
            File dir = base.getParentFile();
            if (dir == null || !Config.inRomFolders(base)) {
                o.put("ok", false);
                o.put("message", "That ROM is not inside one of your ROM folders.");
                return o.toString();
            }
            String safe = fileName.replaceAll("[\\\\/:*?\"<>|]", "_");
            File out = new File(dir, safe);
            int n = 1;
            while (out.exists()) {
                int dot = safe.lastIndexOf('.');
                String stem = dot > 0 ? safe.substring(0, dot) : safe;
                String ext = dot > 0 ? safe.substring(dot) : "";
                out = new File(dir, stem + " (" + (n++) + ")" + ext);
            }
            FileOutputStream fos = new FileOutputStream(out);
            String id = nextId();
            synchronized (SAVES) {
                SAVES.put(id, fos);
                SAVE_FILES.put(id, out);
            }
            o.put("ok", true);
            o.put("id", id);
            o.put("name", out.getName());
            o.put("path", out.getPath());
        } catch (Exception e) {
            try {
                o.put("ok", false);
                o.put("message", e.getMessage() == null ? "Could not create the file." : e.getMessage());
            } catch (Exception ignored) {
            }
        }
        return o.toString();
    }

    @JavascriptInterface
    public boolean romSaveChunk(String id, String base64) {
        FileOutputStream fos;
        synchronized (SAVES) {
            fos = SAVES.get(id);
        }
        if (fos == null) return false;
        try {
            fos.write(Base64.decode(base64, Base64.DEFAULT));
            return true;
        } catch (Exception e) {
            romSaveAbort(id);
            return false;
        }
    }

    /** Finishes the file, adds it to the ROM list and returns {ok, name, path}. */
    @JavascriptInterface
    public String romSaveEnd(String id) {
        JSONObject o = new JSONObject();
        FileOutputStream fos;
        File file;
        synchronized (SAVES) {
            fos = SAVES.remove(id);
            file = SAVE_FILES.remove(id);
        }
        try {
            if (fos == null || file == null) {
                o.put("ok", false);
                o.put("message", "The save was interrupted.");
                return o.toString();
            }
            fos.close();
            o.put("ok", true);
            o.put("name", file.getName());
            o.put("path", file.getPath());
            Shared.rescan();
        } catch (Exception e) {
            try {
                o.put("ok", false);
                o.put("message", e.getMessage() == null ? "Could not finish the file." : e.getMessage());
            } catch (Exception ignored) {
            }
        }
        return o.toString();
    }

    private void romSaveAbort(String id) {
        FileOutputStream fos;
        File file;
        synchronized (SAVES) {
            fos = SAVES.remove(id);
            file = SAVE_FILES.remove(id);
        }
        try {
            if (fos != null) fos.close();
        } catch (Exception ignored) {
        }
        if (file != null) file.delete();
    }

    // Disc images (CD and DVD games) are patched here in pieces; they are far too big for the page.

    /** One disc patch running (or finished) in the background. */
    private static final class DiscJob {
        volatile String state = "running"; // running | done | error
        volatile String phase = "Starting";
        volatile long done, total;
        volatile String message, name, path, playPath, notes;
        volatile boolean cancel;
    }

    private static final Map<String, DiscJob> DISC_JOBS = new ConcurrentHashMap<String, DiscJob>();
    private static final Map<String, ByteArrayOutputStream> PATCH_STAGE = new HashMap<String, ByteArrayOutputStream>();

    /** A disc image can be patched here? Returns {ok, message}. */
    @JavascriptInterface
    public String discCheck(String path) {
        JSONObject o = new JSONObject();
        try {
            File f = new File(path);
            DiscPatcher.setTools(new File(act.getApplicationInfo().nativeLibraryDir, "libchdman.so"),
                    new File(act.getApplicationInfo().nativeLibraryDir, "libdolphintool.so"));
            String why = insideRoms(f) ? DiscPatcher.unsupportedReason(f) : "That file is not inside one of your ROM folders.";
            o.put("ok", why == null);
            if (why != null) o.put("message", why);
            else if (DiscPatcher.noteFor(f) != null) o.put("note", DiscPatcher.noteFor(f));
        } catch (Exception e) {
            try {
                o.put("ok", false);
                o.put("message", "Could not look at that file.");
            } catch (Exception ignored) {
            }
        }
        return o.toString();
    }

    private static boolean insideRoms(File f) {
        return Config.inRomFolders(f);
    }

    /** Starts handing over a patch file (small) in pieces. Returns the id for patchStageChunk / discPatchStart. */
    @JavascriptInterface
    public String patchStageBegin() {
        String id = nextId();
        synchronized (PATCH_STAGE) {
            PATCH_STAGE.put(id, new ByteArrayOutputStream());
        }
        return id;
    }

    @JavascriptInterface
    public boolean patchStageChunk(String id, String base64) {
        ByteArrayOutputStream b;
        synchronized (PATCH_STAGE) {
            b = PATCH_STAGE.get(id);
        }
        if (b == null) return false;
        try {
            byte[] d = Base64.decode(base64, Base64.DEFAULT);
            b.write(d, 0, d.length);
            return b.size() < 256 * 1024 * 1024;
        } catch (Exception e) {
            return false;
        }
    }

    /** Patches the disc image at basePath with the staged patch, in the background. Returns {ok, job} or {ok:false, message}. */
    @JavascriptInterface
    public String discPatchStart(String basePath, String patchId, String outName) {
        JSONObject o = new JSONObject();
        try {
            final File base = new File(basePath);
            DiscPatcher.setTools(new File(act.getApplicationInfo().nativeLibraryDir, "libchdman.so"),
                    new File(act.getApplicationInfo().nativeLibraryDir, "libdolphintool.so"));
            ByteArrayOutputStream staged;
            synchronized (PATCH_STAGE) {
                staged = PATCH_STAGE.remove(patchId);
            }
            if (staged == null) {
                o.put("ok", false);
                o.put("message", "The patch was not received.");
                return o.toString();
            }
            if (!insideRoms(base) || !base.isFile()) {
                o.put("ok", false);
                o.put("message", "That disc image is not inside your ROMs folder.");
                return o.toString();
            }
            final byte[] patch = staged.toByteArray();
            final String stem = outName;
            final String jobId = nextId();
            final DiscJob job = new DiscJob();
            DISC_JOBS.put(jobId, job);
            Thread t = new Thread(new Runnable() {
                public void run() {
                    try {
                        DiscPatcher.Result r = DiscPatcher.run(base, patch, stem, new DiscPatcher.Progress() {
                            public void update(String phase, long done, long total) {
                                job.phase = phase;
                                job.done = done;
                                job.total = total;
                            }

                            public boolean cancelled() {
                                return job.cancel;
                            }
                        });
                        job.name = r.playable().getName();
                        job.path = r.playable().getPath();
                        StringBuilder n = new StringBuilder();
                        for (String s : r.notes) n.append(n.length() > 0 ? "\n" : "").append(s);
                        job.notes = n.toString();
                        Shared.rescan();
                        job.state = "done";
                    } catch (Throwable e) {
                        android.util.Log.e("RomExport", "prepare failed", e);
                        job.message = e instanceof OutOfMemoryError ? "Ran out of memory while patching this disc."
                                : (e.getMessage() == null ? "Patching failed." : e.getMessage());
                        job.state = "error";
                    }
                }
            }, "disc-patch");
            t.setDaemon(true);
            t.start();
            o.put("ok", true);
            o.put("job", jobId);
        } catch (Exception e) {
            try {
                o.put("ok", false);
                o.put("message", e.getMessage() == null ? "Could not start." : e.getMessage());
            } catch (Exception ignored) {
            }
        }
        return o.toString();
    }

    /** Progress of a disc patch: {state, phase, done, total, message, name, path, notes}. */
    @JavascriptInterface
    public String discPatchStatus(String jobId) {
        JSONObject o = new JSONObject();
        try {
            DiscJob j = DISC_JOBS.get(jobId);
            if (j == null) {
                o.put("state", "error");
                o.put("message", "That patch is no longer running.");
                return o.toString();
            }
            o.put("state", j.state);
            o.put("phase", j.phase);
            o.put("done", j.done);
            o.put("total", j.total);
            if (j.message != null) o.put("message", j.message);
            if (j.name != null) o.put("name", j.name);
            if (j.path != null) o.put("path", j.path);
            if (j.notes != null) o.put("notes", j.notes);
            if (!"running".equals(j.state)) DISC_JOBS.remove(jobId);
        } catch (Exception ignored) {
        }
        return o.toString();
    }

    @JavascriptInterface
    public void discPatchCancel(String jobId) {
        DiscJob j = DISC_JOBS.get(jobId);
        if (j != null) j.cancel = true;
    }

    /**
     * Set up ROM: unpacks or converts the game's ROM into the Roms for Ports folder (see RomExport.outDir), checks it
     * is a version the port works with when the ports list says which (see PortRom), and remembers it for the port.
     * "file" is a ROM the user picked instead of the one found for the game. Poll with discPatchStatus; a wrong
     * version ends with state "wrong". Returns {ok, job} or {ok:false, message}.
     */
    @JavascriptInterface
    public String portRomStart(String json) {
        JSONObject o = new JSONObject();
        try {
            if (!Environment.isExternalStorageManager()) {
                o.put("ok", false);
                o.put("message", "Allow access to all files first (Settings).");
                return o.toString();
            }
            JSONObject in = new JSONObject(json);
            final String picked = in.optString("file", "");
            final File source;
            if (!picked.isEmpty()) {
                File f = new File(picked);
                source = f.isFile() ? f : null;
            } else {
                RomIndex.Rom found = Shared.findRom(in.optString("title"), in.optString("console"));
                source = found == null ? null : found.file;
            }
            final String delMode = in.optString("mode", "");
            final String delPath = in.optString("path", "");
            final String romName = in.optString("romFile", ""); // the file name the port wants, from its "rom" entry
            final String delFile = in.optString("filename", "").isEmpty() ? romName : in.optString("filename", "");
            final String portId = in.optString("port", "");
            final String portName = in.optString("portName", "the port");
            final JSONArray versions = in.optJSONArray("versions");
            if (source == null) {
                o.put("ok", false);
                o.put("message", "No ROM found for this game on this device.");
                return o.toString();
            }
            DiscPatcher.setTools(new File(act.getApplicationInfo().nativeLibraryDir, "libchdman.so"),
                    new File(act.getApplicationInfo().nativeLibraryDir, "libdolphintool.so"));
            final String jobId = nextId();
            final DiscJob job = new DiscJob();
            job.phase = "Starting";
            DISC_JOBS.put(jobId, job);
            Thread t = new Thread(new Runnable() {
                public void run() {
                    try {
                        DiscPatcher.Progress prog = new DiscPatcher.Progress() {
                            public void update(String phase, long done, long total) {
                                job.phase = phase;
                                job.done = done;
                                job.total = total;
                            }

                            public boolean cancelled() {
                                return job.cancel;
                            }
                        };
                        File out = RomExport.run(act, source, delMode, delPath, delFile, prog);
                        String version = PortRom.verify(out, source, versions, portName, prog);
                        PortRom.remember(act, portId, out, version);
                        job.name = out.getName();
                        job.path = out.getPath();
                        job.notes = version;
                        job.state = "done";
                    } catch (PortRom.WrongVersion e) {
                        job.message = e.getMessage();
                        job.state = "wrong";
                    } catch (Throwable e) {
                        job.message = e instanceof OutOfMemoryError ? "Ran out of memory preparing this ROM."
                                : (e.getMessage() == null ? "Could not prepare the ROM." : e.getMessage());
                        job.state = "error";
                    }
                }
            }, "port-rom");
            t.setDaemon(true);
            t.start();
            o.put("ok", true);
            o.put("job", jobId);
        } catch (Exception e) {
            try {
                o.put("ok", false);
                o.put("message", e.getMessage() == null ? "Could not start." : e.getMessage());
            } catch (Exception ignored) {
            }
        }
        return o.toString();
    }

    /** The port's set-up ROM copy: {"path","size","version","at","folder"}, or "" when there is none. */
    @JavascriptInterface
    public String portRomInfo(String portId) {
        return PortRom.info(act, portId == null ? "" : portId);
    }

    /** Deletes the port's set-up ROM copy (only ever inside a Roms for Ports folder). */
    @JavascriptInterface
    public boolean portRomRemove(String portId) {
        return PortRom.remove(act, portId == null ? "" : portId);
    }

    /** The ROM Set up ROM would start from for this game: {"name","size","path"}, or "" when none is on the device. */
    @JavascriptInterface
    public String portRomSource(String title, String console) {
        try {
            RomIndex.Rom rom = Shared.findRom(title, console);
            if (rom == null || rom.file == null || !rom.file.isFile()) return "";
            JSONObject o = new JSONObject();
            o.put("name", rom.file.getName());
            o.put("size", rom.file.length());
            o.put("path", rom.file.getAbsolutePath());
            return o.toString();
        } catch (Exception e) {
            return "";
        }
    }

    /** Where Set up ROM saves to right now (shown in the drop-down before anything is set up). */
    @JavascriptInterface
    public String portRomFolder() {
        return RomExport.outDir(act).getAbsolutePath();
    }

    // Native Android ports of games (see Ports.java)
    @JavascriptInterface
    public String portState(String slug, String name, String pkg) {
        return Ports.state(act, slug, name, pkg);
    }

    /** Seconds played in this port on this device (counted while it was started from here). */
    @JavascriptInterface
    public long portPlaytime(String slug) {
        try {
            return Playtime.seconds(act, Ports.timeKey(slug == null ? "" : slug));
        } catch (Exception e) {
            return 0;
        }
    }

    /** False when Usage Access is off: nothing played here is counted then. */
    @JavascriptInterface
    public boolean countsTime() {
        return ArtWatch.hasUsageAccess(act);
    }

    /** Should the page call fillPortTime? Not once that has been done, or while Usage Access is off. */
    @JavascriptInterface
    public boolean portTimeWanted() {
        return Prefs.getInt(act, "portTimeFilledV1", 0) != 1 && ArtWatch.hasUsageAccess(act);
    }

    /** Once, in the background: port time of the last days that was never counted. See ArtWatch.fillPorts. */
    @JavascriptInterface
    public void fillPortTime(final String json) {
        new Thread(new Runnable() {
            @Override
            public void run() {
                ArtWatch.fillPorts(act, json == null ? "[]" : json);
            }
        }, "port-time").start();
    }

    /** Ports tab: which of these ports are installed, in one go. See Ports.installedMany. */
    @JavascriptInterface
    public String portInstalledMany(String json) {
        return Ports.installedMany(act, json);
    }

    /** "yes", "no" or "checking": does this port have an Android build in its recent releases? */
    @JavascriptInterface
    public String portAvailable(String repo, String pattern) {
        return Ports.available(act, repo, pattern);
    }

    /** For an installed port: {status: yes | no | checking | unknown, tag}. "yes" means a newer build is out. */
    @JavascriptInterface
    public String portUpdate(String slug, String name, String pkg, String repo, String pattern) {
        return Ports.update(act, slug, name, pkg, repo, pattern);
    }

    /** What this device can run: {abis, sdk, vulkan}. */
    @JavascriptInterface
    public String portDevice() {
        return Ports.device(act);
    }

    @JavascriptInterface
    public void portGet(String slug, String repo, String pattern, String zipEntry) {
        Ports.get(act, slug, repo, pattern, zipEntry);
    }

    @JavascriptInterface
    public String portPlay(final String slug, final String name, final String pkg) {
        return portPlayOn(slug, name, pkg, "");
    }

    /** The same, with the port's console (from data/ports.json), so it gets that console's boot card. */
    @JavascriptInterface
    public String portPlayOn(final String slug, final String name, final String pkg, final String console) {
        final String[] out = new String[1];
        final java.util.concurrent.CountDownLatch done = new java.util.concurrent.CountDownLatch(1);
        act.runOnUiThread(new Runnable() {
            @Override
            public void run() {
                try {
                    out[0] = Ports.play(act, slug, name, pkg, console);
                } finally {
                    done.countDown();
                }
            }
        });
        try {
            done.await(10, java.util.concurrent.TimeUnit.SECONDS);
        } catch (InterruptedException ignored) {
        }
        return out[0] == null ? "{\"ok\":false,\"message\":\"Could not open the port.\"}" : out[0];
    }

    /** Plays a ROM file by its path, such as a patched ROM that was just saved. */
    @JavascriptInterface
    public String launchFile(final String path) {
        final String[] out = new String[1];
        final java.util.concurrent.CountDownLatch done = new java.util.concurrent.CountDownLatch(1);
        act.runOnUiThread(new Runnable() {
            @Override
            public void run() {
                try {
                    out[0] = Launcher.launchFile(act, new File(path)).toString();
                } catch (Exception e) {
                    out[0] = "{\"ok\":false,\"message\":\"Could not start the game.\"}";
                } finally {
                    done.countDown();
                }
            }
        });
        try {
            done.await(10, java.util.concurrent.TimeUnit.SECONDS);
        } catch (InterruptedException ignored) {
        }
        return out[0] == null ? "{\"ok\":false,\"message\":\"Could not start the game.\"}" : out[0];
    }

    // In-app web pages (YouTube searches, links)
    /**
     * Opens a web page in the app's own viewer, which Back, a swipe or Close leaves. Pass mode "walkthrough" to
     * show a Save video button that sends the open YouTube link back to the tracker.
     */
    @JavascriptInterface
    public void openViewer(final String url, final String mode) {
        act.runOnUiThread(new Runnable() {
            @Override
            public void run() {
                WebViewerActivity.open(act, url, mode);
            }
        });
    }

    /**
     * Opens a web link outside the app: Android hands it to the app that owns it (Discord for a Discord invite, where
     * most people are already signed in) or to the default browser. Only http and https links are passed on.
     */
    @JavascriptInterface
    public void openExternal(final String url) {
        final android.net.Uri u = android.net.Uri.parse(url == null ? "" : url);
        String scheme = u.getScheme() == null ? "" : u.getScheme().toLowerCase(java.util.Locale.ROOT);
        if (!scheme.equals("http") && !scheme.equals("https")) return;
        act.runOnUiThread(new Runnable() {
            @Override
            public void run() {
                try {
                    act.startActivity(new Intent(Intent.ACTION_VIEW, u).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
                } catch (Exception e) {
                    WebViewerActivity.open(act, u.toString(), ""); // nothing on the device can open it: the app's viewer
                }
            }
        });
    }

    @JavascriptInterface
    public void saveFile(String name, String base64) {
        try {
            String safe = name.replaceAll("[\\\\/:*?\"<>|]", "_");
            File dir = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS);
            dir.mkdirs();
            File out = new File(dir, safe);
            int n = 1;
            while (out.exists()) {
                int dot = safe.lastIndexOf('.');
                String stem = dot > 0 ? safe.substring(0, dot) : safe;
                String ext = dot > 0 ? safe.substring(dot) : "";
                out = new File(dir, stem + " (" + (n++) + ")" + ext);
            }
            FileOutputStream fos = new FileOutputStream(out);
            try {
                fos.write(Base64.decode(base64, Base64.DEFAULT));
            } finally {
                fos.close();
            }
            toast("Saved to Downloads: " + out.getName());
        } catch (Exception e) {
            toast("Could not save the file: " + e.getMessage());
        }
    }

    private void toast(final String msg) {
        act.runOnUiThread(new Runnable() {
            @Override
            public void run() {
                Toast.makeText(act, msg, Toast.LENGTH_LONG).show();
            }
        });
    }
}
