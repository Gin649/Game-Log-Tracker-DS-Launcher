package com.gin649.gltdslauncher;

import android.content.Context;
import android.view.InputDevice;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.InputStream;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;

/**
 * The button settings of the emulator a game plays in, for the Controls card (controls-card.js works out what they
 * mean). Only reads, never writes.
 *
 * Joey64 is the one that can be read: when you pick your own data folder in it, it keeps a copy of its settings there,
 * settings/Joey64 settings.zip. Inside are files/controls/all.json (every game), files/controls/games/[game].json (a
 * game with its own buttons) and files/controls/hotkeys.json. Mupen64Plus AE keeps its buttons in its own private
 * storage, and RetroArch isn't read yet, so the card shows those emulators' default buttons.
 */
final class ControlsReader {

    private ControlsReader() {}

    private static final String JOEY_ZIP = "settings/Joey64 settings.zip";
    private static final String ALL = "files/controls/all.json";
    private static final String HOTKEYS = "files/controls/hotkeys.json";
    private static final String GAMES = "files/controls/games/";
    /** These files are a few KB each; anything far bigger isn't one of them. */
    private static final int MAX_BYTES = 1024 * 1024;

    /** {ok, emu, emuLabel, core} and, when full, {pad, folder, files:{all, game, hotkeys}} with files left out when they can't be read. */
    static JSONObject info(Context c, RomIndex.Rom rom, boolean full) throws Exception {
        JSONObject o = new JSONObject();
        String[] emu = Launcher.emulatorOf(c, rom);
        if (emu == null) return o.put("ok", false).put("message", "No emulator is set up to play this game.");
        o.put("ok", true).put("emu", emu[0]).put("emuLabel", emu[1]).put("core", emu[2]);
        if (!full) return o;
        o.put("pad", sendsLetters() ? "label" : "position");
        if (!"joey64".equals(emu[0])) return o;
        String folder = SaveManager.pickedFolder(c, "joey64");
        o.put("folder", folder);
        if (folder.isEmpty() || !SaveManager.filesAccess()) return o;
        Map<String, String> found = joeyFiles(new File(folder), rom.file.getName());
        if (found.containsKey("all")) o.put("files", new JSONObject(found));
        return o;
    }

    /**
     * Joey64's button files as text: "all", "game" (only when this game has its own) and "hotkeys". Empty when the copy
     * isn't there or can't be read whole. Looked for in the folder, and one up in case its saves folder was picked.
     */
    static Map<String, String> joeyFiles(File folder, String romName) {
        File zip = new File(folder, JOEY_ZIP);
        if (!zip.isFile() && folder.getParentFile() != null) zip = new File(folder.getParentFile(), JOEY_ZIP);
        Map<String, String> out = new HashMap<String, String>();
        if (!zip.isFile()) return out;
        String game = GAMES + joeyName(romName) + ".json";
        try {
            ZipInputStream in = new ZipInputStream(new FileInputStream(zip));
            try {
                ZipEntry e;
                while ((e = in.getNextEntry()) != null) {
                    String key = null;
                    if (e.getName().equals(ALL)) key = "all";
                    else if (e.getName().equals(HOTKEYS)) key = "hotkeys";
                    else if (e.getName().equalsIgnoreCase(game)) key = "game";
                    if (key == null) continue;
                    String text = read(in);
                    if (text != null) out.put(key, text);
                }
            } finally {
                in.close();
            }
        } catch (Exception e) {
            return new HashMap<String, String>(); // half read: better the defaults than half of your buttons
        }
        return out;
    }

    /** The name Joey64 files a game's settings under: the ROM's name with no extension and no characters a file can't have. */
    static String joeyName(String romName) {
        int dot = romName.lastIndexOf('.');
        String n = dot < 0 ? romName : romName.substring(0, dot);
        n = n.replaceAll("[\\\\/:*?\"<>|\\x00-\\x1f]", "_");
        return n.length() > 150 ? n.substring(0, 150) : n;
    }

    private static String read(InputStream in) throws Exception {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] buf = new byte[8192];
        int n;
        while ((n = in.read(buf)) > 0) {
            out.write(buf, 0, n);
            if (out.size() > MAX_BYTES) return null;
        }
        return out.toString("UTF-8");
    }

    /**
     * True when this device's own buttons are sent by the letter printed on them (the Thor's button switch on Odin),
     * false when they are sent by position, as an Xbox pad does. AYN's pad has a different id for each.
     */
    private static boolean sendsLetters() {
        for (int id : InputDevice.getDeviceIds()) {
            InputDevice d = InputDevice.getDevice(id);
            if (d == null || d.getVendorId() != 0x2020 || d.getProductId() != 0x0111) continue;
            String name = d.getName() == null ? "" : d.getName().toLowerCase(Locale.ROOT);
            if (name.contains("odin")) return true; // a Bluetooth pad AYN passes on has the same id and its own name
        }
        return false;
    }
}
