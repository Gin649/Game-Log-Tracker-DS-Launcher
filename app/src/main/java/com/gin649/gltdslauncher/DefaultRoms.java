package com.gin649.gltdslauncher;

import android.content.Context;

import java.io.File;
import java.util.List;

/**
 * The ROM picked as the default for a game that has more than one on the device (hold Play, "Set the default ROM").
 * Play starts that one, and the emulator choice, Save Manager and the ROM check go with it. Without a pick the app
 * chooses by itself (see Matcher.best).
 *
 * Saved per game, under its console and name, as the file's path. A backup or the cloud copy can bring that to another
 * device, where the folders are different: the file of the same name is used there.
 */
final class DefaultRoms {

    private DefaultRoms() {}

    private static final String PREFIX = "rom.";
    /** Saved when a game goes back to the app's choice, so its playtime still counts what was played on the other ROM. */
    private static final String AUTO = "auto";

    private static String key(SystemMap map, String title, String console) {
        if (map == null || title == null) return null;
        List<SystemMap.Sys> systems = map.forConsole(console);
        if (systems.isEmpty()) return null;
        int bar = title.indexOf('|'); // other names can follow the game's own (see ThorBridge.matchTitle)
        String name = Matcher.norm(bar < 0 ? title : title.substring(0, bar));
        if (name.isEmpty()) return null;
        return PREFIX + map.baseOf(systems.get(0).folder) + "/" + (Matcher.wantsHack(title) ? "~hack~ " : "") + name;
    }

    private static String saved(Context c, SystemMap map, String title, String console) {
        String key = c == null ? null : key(map, title, console);
        return key == null ? "" : Prefs.get(c, key, "");
    }

    /** The default picked for this game, or null when there is none or its file isn't here. */
    static RomIndex.Rom of(Context c, RomIndex index, SystemMap map, String title, String console) {
        String path = saved(c, map, title, console);
        if (path.isEmpty() || path.equals(AUTO)) return null;
        for (RomIndex.Rom r : index.all()) {
            if (r.file.getPath().equals(path)) return r;
        }
        // another device, or the file was moved to another folder
        String file = new File(path).getName();
        List<RomIndex.Rom> here = index.forSystems(map.forConsole(console));
        for (RomIndex.Rom r : here) {
            if (r.file.getName().equalsIgnoreCase(file)) return r;
        }
        // a first disc whose game has a playlist by now, which stands for all of its discs
        int dot = file.lastIndexOf('.');
        String game = RomIndex.discGame(dot > 0 ? file.substring(0, dot) : file);
        for (RomIndex.Rom r : here) {
            if (RomIndex.discGame(r.name).equalsIgnoreCase(game)) return r;
        }
        return null;
    }

    /** True when a default was ever picked for this game, even if it has gone back to the app's choice. */
    static boolean touched(Context c, SystemMap map, String title, String console) {
        return !saved(c, map, title, console).isEmpty();
    }

    /** Picks the default for a game. An empty path leaves the choice to the app again. */
    static boolean set(Context c, SystemMap map, String title, String console, String path) {
        String key = key(map, title, console);
        if (key == null) return false;
        Prefs.put(c, key, path == null || path.isEmpty() ? AUTO : path);
        return true;
    }
}
