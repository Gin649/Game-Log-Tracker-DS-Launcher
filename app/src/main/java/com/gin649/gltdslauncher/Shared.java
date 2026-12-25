package com.gin649.gltdslauncher;

import android.content.Context;

import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicInteger;

/** App-wide state: the system list, the ROM index, and the "game being viewed" lookups. */
final class Shared {

    private static final ExecutorService IO = Executors.newSingleThreadExecutor();
    private static final AtomicInteger VIEW_TOKEN = new AtomicInteger();
    private static final RomIndex INDEX = new RomIndex();
    private static SystemMap systems;
    static Context appCtx;

    private Shared() {}

    static synchronized void init(Context ctx) {
        if (systems != null) return;
        appCtx = ctx.getApplicationContext();
        DiscInfo.init(appCtx);
        PatchedRoms.load(appCtx); // before the first match, so a patched copy is never taken for the original
        systems = SystemMap.load(ctx.getApplicationContext());
        loadSavedList(systems);
        rescan();
        PcRoms.refreshIfOld(appCtx); // does nothing unless a PC is set up
    }

    /** Re-read the system lists and rescan the ROM folders after the setup wizard changes something. */
    static synchronized void reload(Context ctx) {
        syncWanted = true;
        appCtx = ctx.getApplicationContext();
        systems = SystemMap.load(ctx.getApplicationContext());
        rescan();
    }

    static synchronized SystemMap systems() {
        return systems;
    }

    /** True once the ROM scan has finished (index() would wait up to a few seconds for it). */
    static boolean indexReady() {
        return INDEX.isReady();
    }

    /** True once the folders chosen now have been scanned. Just after they change, the list is still the old one. */
    static boolean indexCurrent() {
        return INDEX.isFor(systems());
    }

    static RomIndex index() {
        INDEX.awaitReady(4000);
        return INDEX;
    }

    private static final java.util.concurrent.atomic.AtomicBoolean RESCAN_QUEUED = new java.util.concurrent.atomic.AtomicBoolean();

    private static volatile long lastScanAsked;
    private static volatile boolean syncWanted; // the wizard changed something: sync even if the same ROMs are found
    private static boolean syncedOnce;          // these two are only touched on the scan thread
    private static int lastFound;

    /** Scans again when the last scan was asked for longer ago than this, so ROMs added while the app was open turn up. */
    static void rescanIfOlderThan(long millis) {
        if (android.os.SystemClock.elapsedRealtime() - lastScanAsked > millis) rescan();
    }

    /**
     * Puts the list saved by the last scan in use at once, before the folders are walked again, so screens don't wait
     * on the scan. Runs on the scan thread ahead of the first scan. A saved list that matches the files the scan then
     * finds also stands in for the database catch-up, which already happened when it was saved.
     */
    private static void loadSavedList(final SystemMap map) {
        if (appCtx == null || map == null) return;
        IO.execute(new Runnable() {
            @Override
            public void run() {
                RomIndex.Saved saved = RomIndex.load(appCtx.getFilesDir(), map);
                if (saved == null || INDEX.isReady()) return;
                INDEX.install(map, saved.roms);
                syncedOnce = true;
                lastFound = saved.fingerprint;
            }
        });
    }

    static void rescan() {
        final SystemMap map = systems();
        if (map == null) return;
        lastScanAsked = android.os.SystemClock.elapsedRealtime();
        // a scan already waiting for its turn will read the folders when it starts, so asking again adds nothing
        if (RESCAN_QUEUED.getAndSet(true)) return;
        IO.execute(new Runnable() {
            @Override
            public void run() {
                RESCAN_QUEUED.set(false);
                SystemMap now = systems() != null ? systems() : map;
                java.util.List<RomIndex.Rom> scanned = INDEX.scanAll(now);
                // The database only needs bringing in step when the ROMs found are not the ones found last time (or
                // the wizard changed something). Coming back to the app with nothing new skips it. "Last time" can be
                // the saved list from the last time the app was open, so an unchanged start skips it too.
                int found = RomIndex.fingerprint(scanned);
                boolean same = syncedOnce && found == lastFound;
                boolean wanted = syncWanted;
                // the same files as the list in use: keep that list, so nothing looked up from it has to be redone
                // (after a wizard change the list is always replaced, since the systems themselves were read again)
                if (!same || wanted || !INDEX.isFor(now)) INDEX.install(now, scanned);
                if (same && !wanted) return;
                syncWanted = false;
                syncedOnce = true;
                lastFound = found;
                boolean synced = false;
                try {
                    LibrarySync.syncAll(appCtx, INDEX, map);
                    synced = true;
                } catch (Exception ignored) {
                    // the database is a cache: a failed sync must never stop the app
                }
                // saved only once the database has caught up, so a start that finds these same files can skip it
                if (synced && appCtx != null) RomIndex.save(appCtx.getFilesDir(), now, INDEX.all(), found);
            }
        });
    }

    static RomIndex.Rom findRom(String title, String console) {
        INDEX.awaitReady(4000);
        SystemMap map = systems();
        if (map == null) return null;
        return MatchCache.find(INDEX, map, title, console);
    }

    /**
     * The ROM that Play starts for a game: the default picked for it, else the file the game keeps itself (added from a
     * ROM you picked, say; the copy in the preferred folder), else the one that fits its name best.
     */
    static RomIndex.Rom playRom(String title, String console, String file) {
        RomIndex.Rom picked = defaultRom(title, console);
        if (picked != null) return picked;
        RomIndex.Rom pinned = findRomByPath(file);
        return pinned != null ? INDEX.preferred(pinned) : findRom(title, console);
    }

    /** The default picked for a game with more than one ROM, or null. */
    static RomIndex.Rom defaultRom(String title, String console) {
        INDEX.awaitReady(4000);
        SystemMap map = systems();
        return map == null ? null : DefaultRoms.of(appCtx, INDEX, map, title, console);
    }

    /** Every ROM on the device that fits this game's name, the best fit first. */
    static java.util.List<RomIndex.Rom> romsFor(String title, String console) {
        INDEX.awaitReady(4000);
        SystemMap map = systems();
        if (map == null) return new java.util.ArrayList<RomIndex.Rom>();
        return MatchCache.all(INDEX, map, title, console);
    }

    /** The ROM in the list at exactly this path, or null. */
    static RomIndex.Rom findRomByPath(String path) {
        if (path == null || path.isEmpty()) return null;
        INDEX.awaitReady(4000);
        for (RomIndex.Rom r : INDEX.all()) {
            if (r.file.getPath().equals(path)) return r;
        }
        return null;
    }

    /** Resolve art for the game now open in the tracker and push it to the top screen. */
    static void showViewing(final String title, final String console, final String artUrl) {
        showViewing(title, console, artUrl, "");
    }

    /** The game on show as the tracker names it, for finding its cartridge: {title, console, tracker game id, cover}. */
    static volatile String[] viewingCart;

    static void showViewing(final String title, final String console, final String artUrl, final String trackerId) {
        viewingCart = new String[]{title == null ? "" : title, console == null ? "" : console,
                trackerId == null ? "" : trackerId, artUrl == null ? "" : artUrl};
        final int token = VIEW_TOKEN.incrementAndGet();
        IO.execute(new Runnable() {
            @Override
            public void run() {
                ArtBus.State s = new ArtBus.State();
                s.game = true;
                s.title = Matcher.display(title);
                s.console = console == null ? "" : console;
                s.remoteUrl = artUrl;
                RomIndex.Rom rom = findRom(title, console);
                LibraryScraper.viewingId = 0;
                if (rom != null) {
                    // your frontend's art in the order fan art, miximage, built miximage, marquee, box art; else what was downloaded
                    s.localPath = appCtx == null ? null : LibrarySync.artFor(appCtx, rom);
                    if (appCtx != null) {
                        com.gin649.gltdslauncher.database.GameEntity ge = LibrarySync.find(appCtx, rom);
                        s.gameId = ge == null ? 0 : ge.id;
                        FanArt.decorate(appCtx, ge, s);
                    }
                    if (appCtx != null) LibraryScraper.requestFor(appCtx, rom); // fetches art in the background if none yet
                } else if (appCtx != null) {
                    // no ROM on this device: still look up fan art online from the title and console
                    com.gin649.gltdslauncher.database.GameEntity v = FanArt.virtualFor(appCtx, title, console);
                    if (v != null) {
                        s.localPath = v.localMiximagePath;
                        s.gameId = v.id;
                        FanArt.decorate(appCtx, v, s);
                        LibraryScraper.requestVirtual(appCtx, v);
                    }
                }
                if (token == VIEW_TOKEN.get()) ArtBus.set(s);
            }
        });
    }

    /** Swipe on the top screen: switches the game on show to its next (1) or previous (-1) fan art. */
    static void swipeFan(final int delta) {
        final ArtBus.State cur = ArtBus.get();
        if (!cur.game || cur.gameId == 0 || cur.fanCount < 2 || appCtx == null) return;
        IO.execute(new Runnable() {
            @Override
            public void run() {
                com.gin649.gltdslauncher.database.GameEntity g = cur.gameId < 0 ? FanArt.virtualById(cur.gameId)
                        : com.gin649.gltdslauncher.database.GameRepository.get(appCtx).dao().getById(cur.gameId);
                if (g == null) return;
                String path = FanArt.step(appCtx, g, delta);
                if (path != null && ArtBus.get().gameId == cur.gameId) LibraryScraper.refreshTopScreen(appCtx, g, path);
            }
        });
    }

    /** A tap on the top screen: looks online for all of the game on show's fan art. False when no game is on show. */
    static boolean reloadFan() {
        final ArtBus.State cur = ArtBus.get();
        if (!cur.game || cur.gameId == 0 || appCtx == null || cur.gameId != LibraryScraper.viewingId) return false;
        IO.execute(new Runnable() {
            @Override
            public void run() {
                com.gin649.gltdslauncher.database.GameEntity g = cur.gameId < 0 ? FanArt.virtualById(cur.gameId)
                        : com.gin649.gltdslauncher.database.GameRepository.get(appCtx).dao().getById(cur.gameId);
                if (g != null) LibraryScraper.reloadFan(appCtx, g);
            }
        });
        return true;
    }

    static void showLogo() {
        viewingCart = null;
        VIEW_TOKEN.incrementAndGet();
        LibraryScraper.viewingId = 0;
        if (appCtx != null) LibraryScraper.leaving(appCtx, 0);
        ArtBus.set(ArtBus.State.logo());
    }
}
