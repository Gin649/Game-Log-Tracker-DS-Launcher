package com.gin649.gltdslauncher;

import android.content.Context;
import android.content.pm.ApplicationInfo;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.Iterator;
import java.util.List;
import java.util.Set;

/** Which RetroArch cores are installed, and which systems each one plays. */
final class RaCores {
    private RaCores() {
    }

    /** A RetroArch's name in lists, so its versions can be told apart. */
    static String versionName(String pkg) {
        return "com.retroarch.aarch64".equals(pkg) ? "RetroArch 64-bit" : "com.retroarch.ra32".equals(pkg) ? "RetroArch 32-bit" : "RetroArch";
    }

    private static JSONObject map;

    private static JSONObject map(Context ctx) {
        if (map != null) return map;
        try {
            InputStream in = RemoteConfig.open(ctx, "cores.json");
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[8192];
            int n;
            while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
            in.close();
            map = new JSONObject(out.toString("UTF-8"));
        } catch (Exception e) {
            map = new JSONObject();
        }
        return map;
    }

    /**
     * Cores this app used to offer that RetroArch doesn't have on Android, and what to use instead. Choices saved with
     * the old name (or brought back by a backup) still work this way.
     */
    private static String replacement(String core) {
        if (core.equals("mupen64plus_next")) return "mupen64plus_next_gles3";
        if (core.equals("kronos")) return "mednafen_saturn";
        return null;
    }

    /** The core to use for this name in this RetroArch: the one asked for when it is really there, else its replacement. */
    static String usable(Context ctx, String pkg, String core) {
        String instead = core == null ? null : replacement(core);
        if (instead == null) return core;
        Set<String> have = installed(ctx, pkg);
        return have != null && have.contains(core) ? core : instead;
    }

    /** A saved emulator choice ("retroarch:core" or "retroarch:core@package") with an old core name brought up to date. */
    static String usableChoice(Context ctx, String choice) {
        if (choice == null || !choice.startsWith("retroarch:")) return choice;
        String rest = choice.substring("retroarch:".length());
        int at = rest.indexOf('@');
        String core = at < 0 ? rest : rest.substring(0, at);
        String pkg = at < 0 ? Config.RA_PACKAGE : rest.substring(at + 1);
        return "retroarch:" + usable(ctx, pkg, core) + (at < 0 ? "" : rest.substring(at));
    }

    /**
     * Names of the cores found in this RetroArch's cores folder, or null when the folder cannot be read
     * (Android keeps another app's private files closed, so it often cannot).
     */
    static Set<String> installed(Context ctx, String pkg) {
        if (pkg == null || pkg.isEmpty()) return null;
        Cached c = cache.get(pkg);
        if (c != null && System.currentTimeMillis() - c.at < 30000) return c.cores;
        Set<String> r = scan(ctx, pkg);
        cache.put(pkg, new Cached(r));
        return r;
    }

    private static final class Cached {
        final Set<String> cores;
        final long at = System.currentTimeMillis();

        Cached(Set<String> cores) {
            this.cores = cores;
        }
    }

    private static final java.util.Map<String, Cached> cache = new java.util.HashMap<String, Cached>();

    /** Forget what was found, so the next look reads the folders again. */
    static void refresh() {
        cache.clear();
    }

    private static Set<String> scan(Context ctx, String pkg) {
        List<File> dirs = new ArrayList<File>();
        try {
            ApplicationInfo ai = ctx.getPackageManager().getApplicationInfo(pkg, 0);
            dirs.add(new File(ai.dataDir, "cores"));
            dirs.add(new File(ai.nativeLibraryDir));
        } catch (Exception ignored) {
        }
        dirs.add(new File("/data/data/" + pkg + "/cores"));
        dirs.add(new File("/data/user/0/" + pkg + "/cores"));
        dirs.add(new File("/storage/emulated/0/Android/data/" + pkg + "/files/cores"));
        // the shared location most setups use for cores; reading it needs the app's file access
        File shared = android.os.Environment.getExternalStorageDirectory();
        dirs.add(new File(shared, "RetroArch/cores"));
        dirs.add(new File(shared, "RetroArch/Cores"));
        dirs.add(new File(shared, "retroarch/cores"));
        Set<String> found = new HashSet<String>();
        for (File d : dirs) {
            try {
                String[] names = d.list();
                if (names == null) continue;
                for (String name : names) {
                    int i = name.indexOf("_libretro");
                    if (i <= 0 || !name.endsWith(".so")) continue;
                    String core = name.substring(0, i);
                    if (core.startsWith("lib")) core = core.substring(3);
                    if (!core.isEmpty()) found.add(core);
                }
            } catch (Exception ignored) {
            }
        }
        return found.isEmpty() ? null : found;
    }

    /**
     * The cores to offer for a system: the ones it already lists, then any other installed core that plays it. When the
     * installed cores can be read, only those are kept (plus the system's current pick). Otherwise the system's own list.
     */
    static List<String> forSystem(Context ctx, SystemMap.Sys sys, String pkg, String current) {
        List<String> base = new ArrayList<String>();
        if (!sys.core.isEmpty()) base.add(sys.core);
        for (String c : sys.cores) if (!c.isEmpty() && !base.contains(c)) base.add(c);
        Set<String> have = installed(ctx, pkg);
        JSONObject all = map(ctx);
        if (have == null) {
            // the installed cores can't be read: offer every core RetroArch has for this system
            List<String> extra = new ArrayList<String>();
            Iterator<String> it = all.keys();
            while (it.hasNext()) {
                String c = it.next();
                JSONArray folders = all.optJSONArray(c);
                if (folders == null || base.contains(c)) continue;
                for (int i = 0; i < folders.length(); i++) {
                    if (folders.optString(i).equals(sys.folder)) {
                        extra.add(c);
                        break;
                    }
                }
            }
            java.util.Collections.sort(extra);
            base.addAll(extra);
            return base;
        }
        List<String> out = new ArrayList<String>();
        for (String c : base) if (have.contains(c) || c.equals(current)) out.add(c);
        JSONObject m = map(ctx);
        List<String> extra = new ArrayList<String>(have);
        java.util.Collections.sort(extra);
        for (String c : extra) {
            if (out.contains(c)) continue;
            JSONArray folders = m.optJSONArray(c);
            if (folders == null) continue;
            for (int i = 0; i < folders.length(); i++) {
                if (folders.optString(i).equals(sys.folder)) {
                    out.add(c);
                    break;
                }
            }
        }
        return out.isEmpty() ? base : out;
    }
}
