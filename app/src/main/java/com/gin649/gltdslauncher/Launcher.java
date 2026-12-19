package com.gin649.gltdslauncher;

import android.app.Activity;
import android.content.Context;
import android.app.ActivityOptions;
import android.content.ComponentName;
import android.content.Intent;
import android.os.Environment;
import android.os.Handler;
import android.os.Looper;
import android.widget.Toast;

import org.json.JSONObject;

import java.io.File;
import java.util.ArrayList;
import java.util.List;

/** Starts a game on the top display, in RetroArch or in a standalone emulator. */
final class Launcher {

    private Launcher() {}

    private static JSONObject result(boolean ok, String message) {
        JSONObject o = new JSONObject();
        try {
            o.put("ok", ok);
            o.put("message", message);
        } catch (Exception ignored) {
        }
        return o;
    }

    /**
     * Games whose emulator is opened a moment after Play (the start-up animation or a screen swap comes first). The page
     * is told "pending" with a ticket, then asks how it went with launchOutcome, so a game that never opened isn't
     * counted as played. Kept here, not in the page, because a screen swap can open the page again.
     */
    private static final java.util.Map<String, JSONObject> OUTCOMES = new java.util.concurrent.ConcurrentHashMap<String, JSONObject>();
    private static final java.util.concurrent.atomic.AtomicLong TICKETS =
            new java.util.concurrent.atomic.AtomicLong(System.currentTimeMillis());

    private static String newTicket() {
        String t = String.valueOf(TICKETS.incrementAndGet());
        OUTCOMES.put(t, state("waiting", ""));
        return t;
    }

    private static JSONObject state(String state, String message) {
        JSONObject o = new JSONObject();
        try {
            o.put("state", state);
            o.put("message", message);
        } catch (Exception ignored) {
        }
        return o;
    }

    private static void settle(String ticket, boolean ok, String message) {
        OUTCOMES.put(ticket, state(ok ? "started" : "failed", message));
        MainActivity.callPage("window.thorSettleLaunches&&window.thorSettleLaunches()");
    }

    /** How a pending start went: waiting, started, failed (with the reason), or unknown after the app was restarted. */
    static JSONObject launchOutcome(String ticket) {
        JSONObject o = ticket == null ? null : OUTCOMES.get(ticket);
        return o == null ? state("unknown", "") : o;
    }

    /** "Starting..." with anything worth knowing if it doesn't open, and the ticket when it hasn't opened yet. */
    private static JSONObject starting(RomIndex.Rom rom, String started, String hint, String ticket) {
        JSONObject o = result(true, "Starting " + rom.name + " in " + started + "...");
        try {
            if (!hint.isEmpty()) o.put("hint", hint);
            if (ticket != null) o.put("pending", ticket);
        } catch (Exception ignored) {
        }
        return o;
    }

    private static boolean isInstalled(Context c, String pkg) {
        try {
            c.getPackageManager().getPackageInfo(pkg, 0);
            return true;
        } catch (Exception e) {
            return false;
        }
    }

    /** Why a game can't be started in this RetroArch, or null when it is installed. */
    private static String retroArchMissing(Context c, String pkg, String system) {
        if (isInstalled(c, pkg)) return null;
        for (String other : RA_PACKAGES) {
            if (!other.equals(pkg) && isInstalled(c, other)) {
                return "The RetroArch version chosen for this game isn't installed, but another one is. Pick it with the "
                        + "emulator button next to Play, or in Launcher Settings for every game.";
            }
        }
        return "RetroArch isn't installed. Install it, or pick another emulator for " + system + " in Launcher Settings.";
    }

    /** Why the game's file can't be opened, or null when it is there. */
    private static String fileMissing(File rom) {
        if (rom.exists()) return null;
        for (Config.RomFolder f : Config.ROM_FOLDERS) {
            if (rom.getPath().startsWith(f.path + "/") && !new File(f.path).exists()) {
                return "Your ROM folder can't be reached. If it's on an SD card or USB drive, check that it's connected.";
            }
        }
        return "The game's file isn't there any more: " + rom.getName() + ". It may have been moved, renamed or deleted.";
    }

    /** What went wrong opening an emulator, in plain words instead of Android's own error. */
    private static String startError(String started, Exception e) {
        if (e instanceof android.content.ActivityNotFoundException) {
            return "Could not start " + started + ". The installed version can't be opened from here. Update it, or pick "
                    + "another emulator.";
        }
        if (e instanceof SecurityException) {
            return "Could not start " + started + ". Android didn't allow it to be opened from here. Update it, or pick "
                    + "another emulator.";
        }
        return "Could not start " + started + (e.getMessage() == null ? "." : ": " + e.getMessage());
    }

    /** What a system will be played in: a standalone emulator, or a RetroArch core. */
    private static final class Plan {
        Recipes.Recipe recipe;
        String pkg;
        String core;
        String raPkg;
        String error;
    }

    /**
     * Works out the emulator for a system from the wizard's choice. The choice is "standalone:id" or
     * "retroarch:core"; older installs saved plain "standalone" or "retroarch", which mean the system's first
     * emulator of that kind. With no choice, a standalone emulator is used when one is installed, else RetroArch.
     */
    private static Plan plan(Context act, SystemMap.Sys sys, String choice) {
        Plan p = new Plan();
        p.raPkg = Config.RA_PACKAGE;
        boolean wantRa = choice.startsWith("retroarch");
        boolean wantSa = choice.startsWith("standalone");
        String raCore = choice.startsWith("retroarch:") ? choice.substring("retroarch:".length()) : "";
        int at = raCore.indexOf('@'); // "core@package": a game that runs in another RetroArch install, such as the 32-bit one
        if (at >= 0) {
            p.raPkg = raCore.substring(at + 1);
            raCore = raCore.substring(0, at);
        }
        String saId = choice.startsWith("standalone:") ? choice.substring("standalone:".length()) : "";

        if (!wantRa) {
            List<String> ids = new ArrayList<String>();
            if (!saId.isEmpty()) ids.add(saId);
            else {
                // with nothing picked, your own launch commands and opt-in emulators are never used on their own:
                // only when chosen
                for (String id : sys.standalones) {
                    if (id.startsWith(CustomLaunch.ID_PREFIX)) continue;
                    Recipes.Recipe r = Recipes.byId(act, id);
                    if (r != null && r.optIn) continue;
                    ids.add(id);
                }
            }
            Recipes.Recipe first = null;
            for (String id : ids) {
                Recipes.Recipe r = Recipes.byId(act, id);
                if (r == null) continue;
                if (first == null) first = r;
                String pkg = Recipes.installedPackage(act, r);
                if (pkg != null) {
                    p.recipe = r;
                    p.pkg = pkg;
                    return p;
                }
            }
            if (wantSa) {
                String name = first == null ? "the standalone emulator" : first.label;
                p.error = name + " is not installed. Install it or pick another emulator for " + sys.folder + " in Launcher settings.";
                return p;
            }
        }

        String core = raCore.isEmpty() ? sys.core : raCore;
        if (core.isEmpty()) {
            // one that is installed but is only used when picked: say so, rather than asking for it to be installed
            for (String id : sys.standalones) {
                Recipes.Recipe r = Recipes.byId(act, id);
                if (r == null || !r.optIn || Recipes.installedPackage(act, r) == null) continue;
                p.error = r.label + " is installed but hasn't been picked for " + sys.folder + " yet. Pick it with the "
                        + "emulator button next to Play, or in Launcher Settings for every game.";
                return p;
            }
            if (!sys.standalones.isEmpty()) {
                StringBuilder names = new StringBuilder();
                for (String id : sys.standalones) {
                    Recipes.Recipe r = Recipes.byId(act, id);
                    if (names.length() > 0) names.append(" or ");
                    names.append(r == null ? id : r.label);
                }
                p.error = "Install " + names + " to play " + sys.folder + " games.";
            } else {
                p.error = "No emulator is set for " + sys.folder + ". Add a core in " + Config.USER_DIR + "/systems.json.";
            }
            return p;
        }
        p.core = RaCores.usable(act, p.raPkg, core);
        return p;
    }

    /** Writes the playlist for a multi-disc game next to its discs and returns it, or null. */
    static File makeM3u(RomIndex.Rom rom) {
        if (rom.discs == null || rom.discs.size() < 2) return null;
        File dir = rom.file.getParentFile();
        String name = RomIndex.discGame(rom.name);
        File m3u = new File(dir, name + ".m3u");
        try {
            StringBuilder sb = new StringBuilder();
            for (File d : rom.discs) sb.append(d.getName()).append("\n");
            java.io.FileOutputStream out = new java.io.FileOutputStream(m3u);
            try {
                out.write(sb.toString().getBytes("UTF-8"));
            } finally {
                out.close();
            }
            return m3u;
        } catch (Exception e) {
            return null;
        }
    }

    /** The discs of a multi-disc game, in order: from the .m3u when the entry is a playlist, else the grouped discs. */
    static List<File> discFiles(RomIndex.Rom rom) {
        List<File> out = new ArrayList<File>();
        if (rom.discs != null) {
            out.addAll(rom.discs);
        } else if (rom.file.getName().toLowerCase(java.util.Locale.ROOT).endsWith(".m3u")) {
            try {
                java.io.BufferedReader in = new java.io.BufferedReader(new java.io.InputStreamReader(new java.io.FileInputStream(rom.file), "UTF-8"));
                try {
                    String line;
                    while ((line = in.readLine()) != null) {
                        line = line.trim();
                        if (line.isEmpty() || line.startsWith("#")) continue;
                        File f = new File(line);
                        if (!f.isAbsolute()) f = new File(rom.file.getParentFile(), line);
                        if (f.isFile()) out.add(f);
                    }
                } finally {
                    in.close();
                }
            } catch (Exception ignored) {
            }
        }
        return out;
    }

    /**
     * The emulator a game starts in, for Save Manager: {"retroarch", "RetroArch", core} or a standalone's
     * {id, label, ""}. Null when nothing is set up to play it.
     */
    static String[] emulatorOf(Context act, RomIndex.Rom rom) {
        String gameChoice = Prefs.get(act, gameKey(rom), "");
        Plan p = plan(act, rom.sys, gameChoice.isEmpty() ? Prefs.get(act, "emu." + rom.sys.folder, "") : gameChoice);
        if (p.error != null) return null;
        if (p.recipe == null) return new String[]{"retroarch", "RetroArch", p.core == null ? "" : p.core};
        return new String[]{p.recipe.id, p.recipe.label, ""};
    }

    /** True when this game would start in RetroArch (which understands .m3u), false for a standalone emulator. */
    private static boolean usesRetroArch(Activity act, RomIndex.Rom rom) {
        String gameChoice = Prefs.get(act, gameKey(rom), "");
        Plan p = plan(act, rom.sys, gameChoice.isEmpty() ? Prefs.get(act, "emu." + rom.sys.folder, "") : gameChoice);
        return p.error == null && p.recipe == null;
    }

    /** mode: "" = ask first when a multi-disc game has no playlist, "create" = make one and play it, "first" = disc 1 only. */
    static JSONObject launch(Activity act, String title, String console, String mode, String file) {
        // A game added from a ROM you picked keeps that file's path: play that game, not a look-alike by name.
        // When the same game is in more than one ROM folder, the copy in the preferred folder is played.
        RomIndex.Rom pinned = Shared.findRomByPath(file);
        // a file saved since the last scan of the ROM folders (a ROM hack just patched, say) is started as it is
        if (pinned == null && file != null && !file.isEmpty()) {
            File f = new File(file);
            if (f.isFile() && Config.inRomFolders(f)) return launchFile(act, f);
        }
        RomIndex.Rom r = pinned != null ? Shared.index().preferred(pinned) : Shared.findRom(title, console);
        // Standalone emulators such as Dolphin don't read .m3u playlists: ask which disc to start instead
        if (r != null && !usesRetroArch(act, r)) {
            List<File> discs = discFiles(r);
            if (discs.size() > 1) {
                if (mode.startsWith("pick:")) {
                    int n = -1;
                    try {
                        n = Integer.parseInt(mode.substring(5));
                    } catch (Exception ignored) {
                    }
                    if (n < 0 || n >= discs.size()) return result(false, "That disc is not there.");
                    return launchRom(act, new RomIndex.Rom(r.sys, discs.get(n), r.name, r.rel));
                }
                JSONObject o = result(false, "Which disc?");
                try {
                    org.json.JSONArray names = new org.json.JSONArray();
                    for (File d : discs) names.put(d.getName());
                    o.put("needDisc", true);
                    o.put("discs", names);
                } catch (Exception ignored) {
                }
                return o;
            }
        }
        if (r != null && r.discs != null && r.discs.size() > 1) {
            String skipKey = "m3uskip." + r.sys.folder + "/" + RomIndex.discGame(r.rel);
            if (mode.equals("create")) {
                File m3u = makeM3u(r);
                if (m3u == null) return result(false, "Could not write the playlist in that folder.");
                Shared.rescan();
                return launchFile(act, m3u);
            }
            if (mode.equals("first")) {
                Prefs.put(act, skipKey, "1");
            } else if (Prefs.get(act, skipKey, "").isEmpty()) {
                JSONObject o = result(false, "This game has " + r.discs.size() + " discs.");
                try {
                    o.put("needM3u", true);
                    o.put("discs", r.discs.size());
                } catch (Exception ignored) {
                }
                return o;
            }
        }
        if (r != null && pinned != null) {
            if (!Environment.isExternalStorageManager()) {
                return result(false, "Allow \"All files access\" for this app in Android settings, then try again.");
            }
            return launchRom(act, r);
        }
        return launch(act, title, console);
    }

    static JSONObject launch(Activity act, String title, String console) {
        if (!Environment.isExternalStorageManager()) {
            return result(false, "Allow \"All files access\" for this app in Android settings, then try again.");
        }

        RomIndex.Rom rom = Shared.findRom(title, console);
        if (rom == null) {
            List<String> folders = new ArrayList<String>();
            for (SystemMap.Sys s : Shared.systems().forConsole(console)) {
                if (s.present()) folders.add(s.folder);
            }
            String where = folders.isEmpty() ? "no Roms folder matches " + console : "looked in " + folders;
            return result(false, "No ROM found for " + Matcher.display(title.split("\\|")[0].trim()) + " (" + where + ").");
        }
        return launchRom(act, rom);
    }

    /** Starts a file that may not be in the ROM list yet, such as a ROM hack that was just saved. */
    static JSONObject launchFile(Activity act, File file) {
        if (!Environment.isExternalStorageManager()) {
            return result(false, "Allow \"All files access\" for this app in Android settings, then try again.");
        }
        if (file == null || !file.isFile()) return result(false, "That file is not there any more.");

        SystemMap map = Shared.systems();
        SystemMap.Sys sys = null;
        File sysDir = null;
        if (map != null) {
            String full = file.getPath();
            for (SystemMap.Sys s : map.all) {
                File d = s.dirOf(full);
                if (d != null && (sysDir == null || d.getPath().length() > sysDir.getPath().length())) {
                    sys = s;
                    sysDir = d;
                }
            }
        }
        if (sys == null) return result(false, "That file is not inside one of your system folders.");

        String name = file.getName();
        int dot = name.lastIndexOf('.');
        String base = dot > 0 ? name.substring(0, dot) : name;
        String rel = file.getPath().substring(sysDir.getPath().length() + 1);
        int relDot = rel.lastIndexOf('.');
        if (relDot > 0) rel = rel.substring(0, relDot);
        return launchRom(act, new RomIndex.Rom(sys, file, base, rel));
    }

    /** Prefs key holding the emulator picked for this one game (empty = the system's choice). */
    static String gameKey(RomIndex.Rom rom) {
        return "gemu." + rom.sys.folder + "/" + rom.rel;
    }

    private static final String[] RA_PACKAGES = {"com.retroarch.aarch64", "com.retroarch", "com.retroarch.ra32"};

    /** The emulators a game can use: [{value,label}], plus the current pick. */
    static JSONObject emulatorOptions(Activity act, RomIndex.Rom rom) {
        JSONObject out = new JSONObject();
        try {
            org.json.JSONArray opts = new org.json.JSONArray();
            SystemMap.Sys sys = rom.sys;
            for (String id : sys.standalones) {
                Recipes.Recipe r = Recipes.byId(act, id);
                if (r == null || Recipes.installedPackage(act, r) == null) continue;
                opts.put(new JSONObject().put("value", "standalone:" + id).put("label", r.label));
            }
            List<String> pkgs = new ArrayList<String>();
            for (String pkg : RA_PACKAGES) {
                try {
                    act.getPackageManager().getPackageInfo(pkg, 0);
                    pkgs.add(pkg);
                } catch (Exception ignored) {
                }
            }
            for (String pkg : pkgs) {
                List<String> cores = RaCores.forSystem(act, sys, pkg, "");
                String name = pkgs.size() > 1 ? RaCores.versionName(pkg) : "RetroArch";
                for (String c : cores) {
                    opts.put(new JSONObject().put("value", "retroarch:" + c + "@" + pkg).put("label", name + ": " + c));
                }
            }
            out.put("ok", true);
            out.put("options", opts);
            out.put("current", RaCores.usableChoice(act, Prefs.get(act, gameKey(rom), "")));
            out.put("system", sys.folder);
        } catch (Exception e) {
            return result(false, "Could not list emulators.");
        }
        return out;
    }

    static JSONObject launchRom(Activity act, RomIndex.Rom rom) {
        SystemMap.Sys sys = rom.sys;
        String gameChoice = Prefs.get(act, gameKey(rom), "");
        Plan plan = plan(act, sys, gameChoice.isEmpty() ? Prefs.get(act, "emu." + sys.folder, "") : gameChoice);
        if (plan.error != null) return result(false, plan.error);
        String missing = fileMissing(rom.file);
        if (missing == null && plan.recipe == null) missing = retroArchMissing(act, plan.raPkg, sys.folder);
        if (missing != null) return result(false, missing);

        boolean standalone = plan.recipe != null;
        List<Intent> intents = new ArrayList<Intent>();
        String started;
        if (standalone) {
            intents = Recipes.buildAll(act, plan.recipe, plan.pkg, rom.file);
            started = plan.recipe.label;
        } else {
            Intent intent = new Intent();
            intent.setComponent(new ComponentName(plan.raPkg, Config.RA_ACTIVITY));
            intent.putExtra("ROM", rom.file.getPath());
            intent.putExtra("LIBRETRO", "/data/data/" + plan.raPkg + "/cores/" + plan.core + "_libretro_android.so");
            intent.putExtra("CONFIGFILE", "/storage/emulated/0/Android/data/" + plan.raPkg + "/files/retroarch.cfg");
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            intents.add(intent);
            started = "RetroArch (" + plan.core + ")";
        }

        // An emulator that is handed the game through your ROM folder's permission can't open it without one, and
        // stops at its own menu. That happens after a backup is put back on a new install, so say what to do.
        String hint = "";
        if (standalone && "saf".equals(plan.recipe.data) && !RomUri.isContent(RomUri.forRom(act, rom.file))) {
            hint = "If it stops at the emulator's menu, open Setup and choose your ROM folder again.";
        }
        // Only said when the installed cores can be seen, and never a reason to stop: Android often hides the folder
        // RetroArch really uses, so what can be seen may not be everything.
        if (!standalone) {
            java.util.Set<String> cores = RaCores.installed(act, plan.raPkg);
            if (cores != null && !cores.contains(plan.core)) {
                hint = "The " + plan.core + " core may not be installed. If the game doesn't open, download it in "
                        + "RetroArch (Load Core, then Download a Core).";
            }
        }
        final String fhint = hint;

        // A handheld emulator that draws both screens itself starts on the bottom screen and puts its top
        // screen on the other display; everything else runs on the top screen.
        int display = DisplayPicker.gameDisplayId(act, standalone && plan.recipe.dual);

        // "Tracker on top screen": the tracker goes back underneath and the art on top first, then all goes on as usual.
        final long swapMs = ScreenSwap.toGameLayout(act);
        if (swapMs > 0) {
            final Activity sact = act;
            final List<Intent> sintents = intents;
            final int sdisplay = display;
            final String sstarted = started;
            final RomIndex.Rom srom = rom;
            final boolean sdual = standalone && plan.recipe.dual;
            final String spkg = standalone ? plan.pkg : plan.raPkg;
            final String ticket = newTicket();
            new Handler(Looper.getMainLooper()).postDelayed(new Runnable() {
                @Override
                public void run() {
                    JSONObject r = startGame(sact, sintents, sdisplay, sstarted, spkg, srom, sdual, fhint, ticket);
                    if (r.has("pending")) return; // the animation is playing: it settles the ticket when it's done
                    if (!r.optBoolean("ok")) Toast.makeText(sact, r.optString("message"), Toast.LENGTH_LONG).show();
                    settle(ticket, r.optBoolean("ok"), r.optString("message"));
                }
            }, swapMs);
            return starting(rom, started, fhint, ticket);
        }
        return startGame(act, intents, display, started, standalone ? plan.pkg : plan.raPkg, rom,
                standalone && plan.recipe.dual, fhint, null);
    }

    /**
     * Plays the start-up animation if it is on, then starts the emulator and watches it. ticket is the one the page
     * already has when a screen swap came first, otherwise null.
     */
    private static JSONObject startGame(Activity act, List<Intent> intents, int display, String started, String emuPkg,
                                        RomIndex.Rom rom, boolean dual, final String fhint, String ticket) {
        final Activity fact = act;
        final List<Intent> fintents = intents;
        final int fdisplay = display;
        final String fstarted = started;
        final String pkg = emuPkg;
        final RomIndex.Rom from = rom;

        // The old-TV animation plays on the top screen first, then the emulator opens over it.
        boolean wantAnim = !"0".equals(Prefs.get(act, "startupAnim", "1"));
        // The top screen always gets it. The screen the launcher is on gets it too when the game uses both screens,
        // or when there is only the one.
        // A cartridge floating on the top screen goes in first, so the game waits that much longer.
        final long cartMs = wantAnim ? ArtActivity.cartInsertMs() : 0;
        // the boot card goes by the built-in system: a folder named your own way ("tg16", "TurboGrafx-16") stands
        // for one (base), and the card knows the built-in names
        String bootFolder = rom.sys == null ? "" : (rom.sys.base != null && !rom.sys.base.isEmpty() ? rom.sys.base : rom.sys.folder);
        boolean onTop = wantAnim && ArtActivity.playStartup(rom.name, bootFolder);
        boolean onHere = wantAnim && (dual || !DisplayPicker.topScreenInUse(act)) && MainActivity.playStartupHere();
        boolean animOn = onTop || onHere;
        if (animOn) {
            final String fticket = ticket != null ? ticket : newTicket();
            new Handler(Looper.getMainLooper()).postDelayed(new Runnable() {
                @Override
                public void run() {
                    ArtActivity.noteLaunch(pkg);
                    Exception e = startIntents(fact, fintents, fdisplay);
                    if (e != null) {
                        ArtActivity.stopStartup();
                        MainActivity.stopStartupHere();
                        ScreenSwap.toMenuLayout(fact);
                        String why = startError(fstarted, e);
                        Toast.makeText(fact, why, Toast.LENGTH_LONG).show();
                        settle(fticket, false, why);
                        return;
                    }
                    ArtWatch.start(fact, pkg, Playtime.key(fact, from));
                    SaveManager.gameStarted(from);
                    LibrarySync.markPlayed(fact, from);
                    settle(fticket, true, "");
                }
            }, (onTop ? bootStartDelay(act, pkg) + cartMs : START_DELAY_MS));
            return starting(rom, started, fhint, fticket);
        }

        Exception last = startIntents(act, intents, display);
        if (last != null) {
            ScreenSwap.toMenuLayout(act);
            return result(false, startError(started, last));
        }

        ArtWatch.start(act, pkg, Playtime.key(act, rom));
        SaveManager.gameStarted(rom);
        LibrarySync.markPlayed(act, rom);
        return starting(rom, started, fhint, null);
    }

    /** When the emulator is started, so it opens over the end of the 2-second animation. */
    private static final long START_DELAY_MS = 1000;
    /**
     * With the top screen's animation: 0.5 seconds of static, then the system's boot card for 2.2 seconds, so the
     * card ends this long after the static starts.
     */
    static final long BOOT_CARD_END_MS = 2700;
    /** How long an emulator takes to open before it has been timed on this device. */
    private static final long OPEN_GUESS_MS = 1000;

    /**
     * When to start the emulator (after the static starts) so that it appears just as the boot card ends. Each
     * emulator's own opening time is measured every time it opens over the card (rememberOpenTime) and kept, so
     * this gets it right for that emulator on this device. Never before the static is over.
     */
    static long bootStartDelay(Context c, String pkg) {
        long open = OPEN_GUESS_MS;
        if (pkg != null && !pkg.isEmpty()) {
            try {
                open = Long.parseLong(Prefs.get(c, "openMs." + pkg, String.valueOf(OPEN_GUESS_MS)));
            } catch (NumberFormatException ignored) {
            }
        }
        return Math.max(500, BOOT_CARD_END_MS - open);
    }

    /** An emulator opened over the boot card this long after it was started: blended into what's kept for it. */
    static void rememberOpenTime(Context c, String pkg, long ms) {
        if (pkg == null || pkg.isEmpty() || ms < 100 || ms > 5000) return;
        long was = -1;
        try {
            was = Long.parseLong(Prefs.get(c, "openMs." + pkg, "-1"));
        } catch (NumberFormatException ignored) {
        }
        // the newest time counts for a third, so one slow start doesn't throw it off
        long keep = was < 0 ? ms : (was * 2 + ms) / 3;
        Prefs.put(c, "openMs." + pkg, String.valueOf(keep));
    }

    /** Starts the first of the intents that works; null when one did, otherwise the last error. */
    private static Exception startIntents(Activity act, List<Intent> intents, int display) {
        Exception last = null;
        for (Intent intent : intents) {
            try {
                if (display >= 0) {
                    ActivityOptions options = ActivityOptions.makeBasic();
                    options.setLaunchDisplayId(display);
                    act.startActivity(intent, options.toBundle());
                } else {
                    act.startActivity(intent);
                }
                return null;
            } catch (Exception e) {
                last = e; // this activity is not in the installed version; the next one may be
            }
        }
        return last;
    }
}
