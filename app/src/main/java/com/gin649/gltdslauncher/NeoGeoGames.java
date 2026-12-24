package com.gin649.gltdslauncher;

import android.content.Context;

import java.io.BufferedReader;
import java.io.File;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;

import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Which of RetroAchievements' Arcade games are Neo Geo games, so the Library can give them a Neo Geo tab of their own.
 * RetroAchievements knows an arcade game by its set name ("mslug"): the hash it keeps is the MD5 of that name. So a
 * game is a Neo Geo game when one of its hashes is the hash of a name in FinalBurn Neo's list of Neo Geo sets
 * (assets/neogeo_sets.txt), or of a ROM in the neogeo folder. The answer is worked out again only when the list of
 * Arcade games or the ROMs change.
 */
final class NeoGeoGames {

    private NeoGeoGames() {}

    private static final Object LOCK = new Object();
    private static Set<String> setHashes;
    private static String answer = "[]";
    private static String answerFor = "";
    /** The ROM list the answer was worked out from. A scan that finds different files puts a new list in its place. */
    private static java.util.List<RomIndex.Rom> answerRoms;
    private static String idsText = "";
    private static Set<Integer> idSet = new HashSet<Integer>();

    /** The RetroAchievements IDs of the Neo Geo games, as a JSON list. "[]" until the Arcade list is on the device. */
    static String ids(Context c) {
        Context app = c.getApplicationContext();
        int arcade = RaCatalog.consoleId(app, "Arcade");
        if (arcade <= 0) arcade = 27;
        RomIndex index = Shared.index();
        java.util.List<RomIndex.Rom> roms = index.all();
        File list = RaCatalog.listFile(app, arcade);
        String key = list.length() + ":" + list.lastModified();
        // asked for every arcade tile in Cart view, so the ROM names are only hashed again when something changed
        synchronized (LOCK) {
            if (roms == answerRoms && key.equals(answerFor)) return answer;
        }
        Set<String> folderHashes = new HashSet<String>();
        for (RomIndex.Rom r : index.inFolder("neogeo")) folderHashes.add(md5(r.name.toLowerCase(Locale.ROOT)));
        String text = RaCatalog.list(app, arcade); // asks for the list to be kept when it isn't here yet
        if (text == null) return "[]";
        Set<String> want = new HashSet<String>(sets(app));
        want.addAll(folderHashes);
        JSONArray out = new JSONArray();
        try {
            JSONArray games = new JSONArray(text);
            for (int i = 0; i < games.length(); i++) {
                JSONObject g = games.getJSONObject(i);
                JSONArray h = g.optJSONArray("Hashes");
                for (int j = 0; h != null && j < h.length(); j++) {
                    if (want.contains(h.optString(j).toLowerCase(Locale.ROOT))) {
                        out.put(g.optInt("ID"));
                        break;
                    }
                }
            }
        } catch (Exception e) {
            return "[]";
        }
        synchronized (LOCK) {
            answer = out.toString();
            answerFor = key;
            answerRoms = roms;
            return answer;
        }
    }

    /** True for a RetroAchievements Arcade game that is a Neo Geo game. */
    static boolean has(Context c, String gameId) {
        if (gameId == null || !gameId.trim().matches("\\d+")) return false;
        String list = ids(c);
        Set<Integer> s;
        synchronized (LOCK) {
            if (!list.equals(idsText)) {
                idSet = new HashSet<Integer>();
                for (String n : list.replaceAll("[\\[\\]\\s]", "").split(",")) {
                    if (!n.isEmpty()) idSet.add(Integer.parseInt(n));
                }
                idsText = list;
            }
            s = idSet;
        }
        return s.contains(Integer.parseInt(gameId.trim()));
    }

    /** Works the answer out in the background, so the Library doesn't wait for it when it first opens. */
    static void warm(final Context c) {
        new Thread(new Runnable() {
            @Override
            public void run() {
                try {
                    ids(c);
                } catch (Exception ignored) {
                }
            }
        }, "neogeo-games").start();
    }

    private static Set<String> sets(Context app) {
        synchronized (LOCK) {
            if (setHashes != null) return setHashes;
        }
        Set<String> out = new HashSet<String>();
        try (BufferedReader in = new BufferedReader(new InputStreamReader(app.getAssets().open("neogeo_sets.txt"), StandardCharsets.UTF_8))) {
            String line;
            while ((line = in.readLine()) != null) {
                line = line.trim();
                if (!line.isEmpty() && !line.startsWith("#")) out.add(md5(line));
            }
        } catch (Exception ignored) {
        }
        synchronized (LOCK) {
            setHashes = out;
        }
        return out;
    }

    private static String md5(String s) {
        try {
            byte[] d = MessageDigest.getInstance("MD5").digest(s.getBytes(StandardCharsets.UTF_8));
            StringBuilder b = new StringBuilder();
            for (byte x : d) b.append(String.format(Locale.ROOT, "%02x", x));
            return b.toString();
        } catch (Exception e) {
            return "";
        }
    }
}
