package com.gin649.gltdslauncher;

import android.content.ClipData;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.net.Uri;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/** How to start each standalone emulator. Read from emulators.json, so a fix never needs a rebuild. */
final class Recipes {

    static final class Recipe {
        String id;
        String label;
        String activity = "";
        String action = "";
        /** Other actions to try, in order, when the first one is not understood by the installed version; %PKG% is the emulator's package. */
        final List<String> actions = new ArrayList<String>();
        String category = "";
        String data = "none";   // none, saf (content address), safsystem (content address from the system folder), path, or fileuri (a file:// address)
        /**
         * "system": %ROMSAF% in the extras is the game's address as seen from its own system folder (Roms/psx, say)
         * rather than from the ROM folder chosen in setup. DuckStation only opens addresses under a folder it was
         * given itself, which is normally the system folder, as ES-DE does it. Older app versions skip this key.
         * "android_content": the same address written the way the rewritten DuckStation (late 2026) writes its own
         * folders, "/android_content/<provider>/tree@40E5-C676/Roms/psx/Game.chd", since it no longer opens a
         * content:// address handed to it. Only for a build at least safMinBuild (the number after "0.1-" in its
         * version, 0.1-12693 say); an older copy gets the system folder's content:// address, which it opens.
         */
        String saf = "";
        int safMinBuild;
        /** The data's type, for apps that only answer an intent with one ("application/octet-stream", say). */
        String mime = "";
        /** The extra this emulator also takes the game's address from, if it has one. See standIn. */
        String pathExtra = "";
        boolean noHistory;
        boolean clearTask;
        /** Emulator that shows both of a handheld's screens itself (DS, 3DS): it starts on the bottom screen. */
        boolean dual;
        /** Only used when picked for a system, never on its own ("optIn" in emulators.json). */
        boolean optIn;
        /** Other activity names to try, in order, when the first one is not in the installed version. */
        final List<String> activities = new ArrayList<String>();
        final List<String> packages = new ArrayList<String>();
        final List<String> labels = new ArrayList<String>();
        final Map<String, String> extras = new LinkedHashMap<String, String>();
        final Map<String, Boolean> boolExtras = new LinkedHashMap<String, Boolean>();
        final Map<String, Integer> intExtras = new LinkedHashMap<String, Integer>();
        final Map<String, Long> longExtras = new LinkedHashMap<String, Long>();
        /** Extras that are a list of strings; %ROM%, %ROMSAF%, %ROMFILEURI%, %ROMBASE% and %ROMID% work in each item. */
        final Map<String, List<String>> arrayExtras = new LinkedHashMap<String, List<String>>();
    }

    private Recipes() {}

    private static List<Recipe> cache;

    static synchronized List<Recipe> all(Context ctx) {
        if (cache != null) return cache;
        List<Recipe> out = new ArrayList<Recipe>();
        try {
            merge(out, read(RemoteConfig.open(ctx, "emulators.json")));
        } catch (Exception ignored) {
        }
        if (!Config.USER_DIR.isEmpty()) {
            File user = new File(Config.USER_DIR, "emulators.json");
            if (user.isFile()) {
                try {
                    merge(out, read(new FileInputStream(user)));
                } catch (Exception ignored) {
                }
            }
        }
        // your own launch commands from setup; an id can't clash with a built-in one, they all start with "custom-"
        try {
            out.addAll(CustomLaunch.recipes(ctx));
        } catch (Exception ignored) {
        }
        cache = out;
        return out;
    }

    /** Throws when the text isn't an emulators.json the app can read. */
    static void check(String json) throws Exception {
        merge(new ArrayList<Recipe>(), json);
    }

    static synchronized void reset() {
        cache = null;
    }

    static Recipe byId(Context ctx, String id) {
        for (Recipe r : all(ctx)) {
            if (r.id.equals(id)) return r;
        }
        return null;
    }

    private static String read(InputStream in) throws Exception {
        try {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[8192];
            int n;
            while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
            return out.toString("UTF-8");
        } finally {
            in.close();
        }
    }

    private static void merge(List<Recipe> list, String json) throws Exception {
        JSONArray arr = new JSONArray(json);
        for (int i = 0; i < arr.length(); i++) {
            JSONObject o = arr.getJSONObject(i);
            String id = o.getString("id");
            Recipe r = null;
            for (Recipe x : list) {
                if (x.id.equals(id)) r = x;
            }
            if (r == null) {
                r = new Recipe();
                r.id = id;
                list.add(r);
            }
            r.label = o.optString("label", r.label == null ? id : r.label);
            if (o.has("activity")) r.activity = o.getString("activity");
            if (o.has("action")) r.action = o.getString("action");
            if (o.has("actions")) fill(r.actions, o.getJSONArray("actions"));
            if (o.has("category")) r.category = o.getString("category");
            if (o.has("mime")) r.mime = o.getString("mime");
            if (o.has("pathExtra")) r.pathExtra = o.getString("pathExtra");
            if (o.has("data")) r.data = o.getString("data");
            if (o.has("saf")) r.saf = o.getString("saf");
            if (o.has("safMinBuild")) r.safMinBuild = o.getInt("safMinBuild");
            if (o.has("clearTask")) r.clearTask = o.getBoolean("clearTask");
            if (o.has("dual")) r.dual = o.getBoolean("dual");
            if (o.has("optIn")) r.optIn = o.getBoolean("optIn");
            if (o.has("activities")) fill(r.activities, o.getJSONArray("activities"));
            if (o.has("arrayExtras")) {
                r.arrayExtras.clear();
                JSONObject e = o.getJSONObject("arrayExtras");
                Iterator<String> keys = e.keys();
                while (keys.hasNext()) {
                    String k = keys.next();
                    List<String> items = new ArrayList<String>();
                    fill(items, e.getJSONArray(k));
                    r.arrayExtras.put(k, items);
                }
            }
            if (o.has("packages")) fill(r.packages, o.getJSONArray("packages"));
            if (o.has("labels")) fill(r.labels, o.getJSONArray("labels"));
            if (o.has("extras")) {
                r.extras.clear();
                JSONObject e = o.getJSONObject("extras");
                Iterator<String> keys = e.keys();
                while (keys.hasNext()) {
                    String k = keys.next();
                    r.extras.put(k, e.getString(k));
                }
            }
            if (o.has("boolExtras")) {
                r.boolExtras.clear();
                JSONObject e = o.getJSONObject("boolExtras");
                Iterator<String> keys = e.keys();
                while (keys.hasNext()) {
                    String k = keys.next();
                    r.boolExtras.put(k, e.getBoolean(k));
                }
            }
        }
    }

    private static void fill(List<String> to, JSONArray from) throws Exception {
        to.clear();
        for (int i = 0; i < from.length(); i++) to.add(from.getString(i));
    }

    private static boolean isInstalled(PackageManager pm, String pkg) {
        try {
            pm.getPackageInfo(pkg, 0);
            return true;
        } catch (PackageManager.NameNotFoundException e) {
            return false;
        }
    }

    /**
     * content://com.android.externalstorage.documents/tree/40E5-C676%3ARoms%2Fpsx/document/40E5-C676%3ARoms%2Fpsx%2FGame.chd
     * as /android_content/com.android.externalstorage.documents/tree@40E5-C676/Roms/psx/Game.chd, the way the
     * rewritten DuckStation lists its game folders. Null when the address isn't a document in a tree.
     */
    static String androidContentPath(Uri doc) {
        try {
            String tree = android.provider.DocumentsContract.getTreeDocumentId(doc);
            String file = android.provider.DocumentsContract.getDocumentId(doc);
            if (tree == null || file == null || !file.startsWith(tree)) return null;
            String rel = file.substring(tree.length());
            if (!rel.startsWith("/")) rel = "/" + rel;
            return "/android_content/" + doc.getAuthority() + "/tree@" + tree.replace(':', '/') + rel;
        } catch (Exception e) {
            return null;
        }
    }

    /**
     * The build number in an app's version name ("0.1-12693-gcc4a0d678" gives 12693), or Integer.MAX_VALUE when it
     * has none, so an unknown version is treated as a new one.
     */
    static int buildOf(Context ctx, String pkg) {
        try {
            String v = ctx.getPackageManager().getPackageInfo(pkg, 0).versionName;
            java.util.regex.Matcher m = java.util.regex.Pattern.compile("^\\d+\\.\\d+-(\\d+)").matcher(v == null ? "" : v);
            if (m.find()) return Integer.parseInt(m.group(1));
        } catch (Exception ignored) {
        }
        return Integer.MAX_VALUE;
    }

    /** Package name of an installed copy of this emulator, or null. Known names first, then app labels. */
    static String installedPackage(Context ctx, Recipe r) {
        PackageManager pm = ctx.getPackageManager();
        String saved = Prefs.get(ctx, "pkg." + r.id, "");
        if (!saved.isEmpty() && isInstalled(pm, saved)) return saved;
        for (String pkg : r.packages) {
            if (isInstalled(pm, pkg)) return pkg;
        }
        try {
            for (ApplicationInfo ai : pm.getInstalledApplications(0)) {
                String label = String.valueOf(pm.getApplicationLabel(ai)).toLowerCase(Locale.ROOT);
                for (String hint : r.labels) {
                    if (label.contains(hint)) return ai.packageName;
                }
            }
        } catch (Exception ignored) {
        }
        return null;
    }

    /** One intent per activity to try, best first. A recipe with no activity gives one intent aimed at the package. */
    static List<Intent> buildAll(Context ctx, Recipe r, String pkg, File rom) {
        List<String> acts = new ArrayList<String>();
        if (!r.activity.isEmpty()) acts.add(r.activity);
        for (String a : r.activities) {
            if (!acts.contains(a)) acts.add(a);
        }
        if (acts.isEmpty()) acts.add("");
        List<String> actions = new ArrayList<String>();
        if (!r.action.isEmpty()) actions.add(r.action);
        for (String a : r.actions) {
            String full = a.replace("%PKG%", pkg);
            if (!actions.contains(full)) actions.add(full);
        }
        if (actions.isEmpty()) actions.add("");
        List<Intent> out = new ArrayList<Intent>();
        for (String a : acts) {
            for (String action : actions) out.add(build(ctx, r, pkg, rom, a, action));
        }
        if (!r.pathExtra.isEmpty()) {
            for (Intent i : new ArrayList<Intent>(out)) {
                Intent other = standIn(i, r.pathExtra.replace("%PKG%", pkg), rom);
                if (other != null) out.add(other);
            }
        }
        return out;
    }

    /**
     * The same start with the game's address moved to an extra, and a made-up address in its old place. Tried when
     * the normal one is refused. Since Android 13 an app is only started with file names that fit the list it gives
     * Android, such as "ends in .wua". That check stops at the first dot and minds capitals, so "Mario Kart 8.wua"
     * fits but "New Super Mario Bros. U.wua" and "Mario Kart 8.WUA" don't. The made-up name always fits, and the
     * emulator looks at the extra first.
     */
    private static Intent standIn(Intent i, String extra, File rom) {
        Uri game = i.getData();
        if (game == null || !RomUri.isContent(game)) return null;
        String name = rom.getName();
        String ext = name.substring(name.lastIndexOf('.') + 1).toLowerCase(Locale.ROOT);
        Intent out = new Intent(i);
        out.putExtra(extra, game.toString());
        out.setDataAndType(Uri.parse("content://game/game." + ext), "application/octet-stream");
        return out;
    }

    static Intent build(Context ctx, Recipe r, String pkg, File rom) {
        return buildAll(ctx, r, pkg, rom).get(0);
    }

    private static String fillIn(String text, String uriText, String path, String base, String fileUri, File rom) {
        if (text.contains("%ROMID%")) text = text.replace("%ROMID%", gameId(rom, base));
        return text.replace("%ROMSAF%", uriText).replace("%ROMFILEURI%", fileUri).replace("%ROMBASE%", base).replace("%ROM%", path);
    }

    /**
     * The game's ID for emulators that start a game by its ID (Vita3K wants "PCSE00491"). ES-DE keeps Vita games as a
     * small file, like "Persona 4 Golden.psvita", with the ID written inside, so a small file gives its first line.
     * Otherwise the file name is used, for folders and files named by their ID.
     */
    private static String gameId(File rom, String base) {
        try {
            if (rom.isFile() && rom.length() > 0 && rom.length() < 1024) {
                java.io.BufferedReader in = new java.io.BufferedReader(new java.io.InputStreamReader(new FileInputStream(rom), "UTF-8"));
                try {
                    String line;
                    while ((line = in.readLine()) != null) {
                        line = line.trim();
                        if (!line.isEmpty()) return line;
                    }
                } finally {
                    in.close();
                }
            }
        } catch (Exception ignored) {
        }
        return base;
    }

    private static Intent build(Context ctx, Recipe r, String pkg, File rom, String activity, String action) {
        Intent i = new Intent();
        if (!action.isEmpty()) i.setAction(action);
        if (!r.category.isEmpty()) i.addCategory(r.category);
        if (!activity.isEmpty()) {
            i.setComponent(new ComponentName(pkg, activity.replace("%PKG%", pkg)));
        } else {
            i.setPackage(pkg);
        }

        String path = rom.getPath();
        String fileName = rom.getName();
        int dot = fileName.lastIndexOf('.');
        String base = dot > 0 ? fileName.substring(0, dot) : fileName;
        Uri uri = RomUri.forRom(ctx, rom);
        String uriText = RomUri.isContent(uri) ? uri.toString() : path;
        if ("system".equals(r.saf) || "android_content".equals(r.saf)) {
            Uri sys = RomUri.inSystemFolder(rom);
            if (sys != null && "android_content".equals(r.saf) && buildOf(ctx, pkg) >= r.safMinBuild) {
                String asPath = androidContentPath(sys);
                if (asPath != null) uriText = asPath;
            } else if (sys != null) {
                uriText = sys.toString();
            }
        }
        String fileUri = Uri.fromFile(rom).toString();

        Uri data = null;
        // True when the data is an address this app can't give permission for (the emulator uses its own)
        boolean notOurs = false;
        if ("saf".equals(r.data)) {
            data = uri;
        } else if ("safsystem".equals(r.data)) {
            Uri sys = RomUri.inSystemFolder(rom);
            data = sys != null ? sys : uri;
            notOurs = sys != null && !sys.equals(uri);
        } else if ("path".equals(r.data)) {
            data = new Uri.Builder().path(path).build();
        } else if ("fileuri".equals(r.data)) {
            data = Uri.fromFile(rom);
        }
        if (data != null && !r.mime.isEmpty()) i.setDataAndType(data, r.mime);
        else if (data != null) i.setData(data);
        else if (!r.mime.isEmpty()) i.setType(r.mime);

        for (Map.Entry<String, String> e : r.extras.entrySet()) {
            i.putExtra(e.getKey(), fillIn(e.getValue(), uriText, path, base, fileUri, rom));
        }
        for (Map.Entry<String, List<String>> e : r.arrayExtras.entrySet()) {
            String[] items = new String[e.getValue().size()];
            for (int n = 0; n < items.length; n++) items[n] = fillIn(e.getValue().get(n), uriText, path, base, fileUri, rom);
            i.putExtra(e.getKey(), items);
        }
        for (Map.Entry<String, Boolean> e : r.boolExtras.entrySet()) {
            i.putExtra(e.getKey(), e.getValue().booleanValue());
        }
        for (Map.Entry<String, Integer> e : r.intExtras.entrySet()) {
            i.putExtra(e.getKey(), e.getValue().intValue());
        }
        for (Map.Entry<String, Long> e : r.longExtras.entrySet()) {
            i.putExtra(e.getKey(), e.getValue().longValue());
        }

        // Asking Android to pass on a permission this app doesn't hold stops the start altogether
        if (RomUri.isContent(uri) && !notOurs) {
            i.setClipData(ClipData.newRawUri("rom", uri));
            i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        }
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        if (r.clearTask) i.addFlags(Intent.FLAG_ACTIVITY_CLEAR_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        if (r.noHistory) i.addFlags(Intent.FLAG_ACTIVITY_NO_HISTORY);
        return i;
    }
}
