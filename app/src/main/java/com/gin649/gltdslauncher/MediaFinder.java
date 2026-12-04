package com.gin649.gltdslauncher;

import org.w3c.dom.Element;
import org.w3c.dom.Node;
import org.w3c.dom.NodeList;

import java.io.File;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

import javax.xml.parsers.DocumentBuilderFactory;

/**
 * Finds art your frontend already has for a ROM. The top screen uses, best first: fan art, a finished
 * miximage, a miximage built from the screenshot, box art and marquee (LibrarySync.buildMiximage), art fetched
 * online (LibraryScraper), the marquee, then box art.
 * It looks in ES-DE's downloaded_media/[system]/[type]/, gamelist.xml files, media folders (a flat
 * folder of pictures counts as box art) and next to the ROMs. Folder listings are cached briefly.
 */
final class MediaFinder {

    /** What the art found for one ROM is, so the caller can pick or build the best top-screen picture. */
    static final class Found {
        /** Ready to show as it is (fan art or a finished miximage); else null. */
        String direct;
        /** The marquee or box art, shown only when nothing better is found here or online. */
        String fallback;
        /** Parts for building a miximage; any may be null. Only filled in when direct is null. */
        String screen, box, logo;
        /** The cartridge or disc picture (ES-DE physicalmedia). Only looked for when the parts are asked for. */
        String physical;

        /** A miximage can be built: there is no ready picture but there is a screenshot to use as the background. */
        boolean canBuild() {
            return direct == null && screen != null;
        }
    }

    private static final int FANART = 0, MIX = 1, MARQUEE = 2, BOX = 3, SCREEN = 4, PHYSICAL = 5;
    /** ES-DE type folders for each kind, best first. */
    private static final String[][] ES_TYPES = {
            {"fanart"}, {"miximages"}, {"marquees"}, {"covers", "3dboxes"}, {"screenshots", "titlescreens"},
            {"physicalmedia"}
    };
    /** Sub-folders other tools use under a system folder (Skraper, ES classic). */
    private static final String[][] SUBS = {
            {"fanart", "media/fanart"},
            {"miximages", "miximage", "media/miximages"},
            {"marquees", "wheel", "media/marquees", "media/wheel"},
            {"covers", "boxart", "box2dfront", "media/covers", "media/box2dfront", "media/boxart", "", "images", "image", "media", "media/images"},
            {"screenshots", "snaps", "titlescreens", "media/screenshots"},
            {"physicalmedia", "cartridges", "cartridge", "media/physicalmedia", "media/cartridges", "media/cartridge"}
    };
    private static final String[] EXTS = {"png", "jpg", "jpeg", "webp"};
    private static final long TTL_MS = 60 * 1000;

    private static final class Listing {
        final long at = System.currentTimeMillis();
        final Map<String, String> byName = new HashMap<String, String>(); // lower-case base name -> full path
    }

    private static final Map<String, Listing> LISTINGS = new HashMap<String, Listing>();
    private static final Map<String, Object[]> GAMELISTS = new HashMap<String, Object[]>(); // path -> {lastModified, map}

    private MediaFinder() {}

    /** Forget cached folder listings (call before a big scan). */
    static synchronized void reset() {
        LISTINGS.clear();
        GAMELISTS.clear();
        DESCS.clear();
    }

    static Found lookup(RomIndex.Rom rom) {
        return look(rom.sys.folder, rom.rel, rom.name, rom.file.getName());
    }

    /**
     * Same lookup for a ROM that is only known by its system folder and full path, such as a database row.
     * Art is named after the ROM file, in the same sub-folder the ROM sits in.
     */
    static Found lookup(String systemFolder, String romPath) {
        Found none = new Found();
        String root = sysRoot(systemFolder, romPath);
        if (root == null) return none;
        String rel = romPath.substring(root.length());
        String fileName = rel.substring(rel.lastIndexOf('/') + 1);
        int dot = rel.lastIndexOf('.');
        if (dot > rel.lastIndexOf('/')) rel = rel.substring(0, dot);
        String name = rel.substring(rel.lastIndexOf('/') + 1);
        return look(systemFolder, rel, name, fileName);
    }

    /** Just the screenshot your frontend has for a ROM, even when it also has fan art. Null when none. */
    static String screenshot(RomIndex.Rom rom) {
        return look(rom.sys.folder, rom.rel, rom.name, rom.file.getName(), true).screen;
    }

    /** Just the box art (ES-DE covers, 3D boxes and the like) for a ROM, even when it also has fan art. Null when none. */
    static String boxArt(String systemFolder, String romPath) {
        String root = sysRoot(systemFolder, romPath);
        if (root == null) return null;
        String rel = romPath.substring(root.length());
        String fileName = rel.substring(rel.lastIndexOf('/') + 1);
        int dot = rel.lastIndexOf('.');
        if (dot > rel.lastIndexOf('/')) rel = rel.substring(0, dot);
        String name = rel.substring(rel.lastIndexOf('/') + 1);
        return look(systemFolder, rel, name, fileName, true).box;
    }

    /** Just the cartridge or disc picture your frontend has for a ROM (ES-DE's physicalmedia). Null when none. */
    static String physical(RomIndex.Rom rom) {
        return look(rom.sys.folder, rom.rel, rom.name, rom.file.getName(), true).physical;
    }

    /** ES-DE's manuals folder and the folders other tools keep manuals in beside the ROMs. */
    private static final String[] MANUAL_SUBS = {"manuals", "manual", "media/manuals", "media/manual"};

    /**
     * The PDF manual your frontend already has for a ROM (ES-DE's downloaded_media/[system]/manuals/, or a manuals
     * folder beside the ROMs), or null when there is none.
     */
    static String manual(RomIndex.Rom rom) {
        String rel = rom.rel;
        String relParent = rel.contains("/") ? rel.substring(0, rel.lastIndexOf('/')) : "";
        List<File> dirs = new ArrayList<File>();
        if (!Config.MEDIA_ROOT.isEmpty()) {
            File esBase = child(new File(Config.MEDIA_ROOT), rom.sys.folder);
            if (esBase == null) {
                SystemMap sm = Shared.systems();
                String base = sm == null ? rom.sys.folder : sm.baseOf(rom.sys.folder);
                if (!base.equals(rom.sys.folder)) esBase = child(new File(Config.MEDIA_ROOT), base);
            }
            if (esBase != null) dirs.add(new File(esBase, "manuals"));
        }
        for (File d : sysDirs(rom.sys.folder)) {
            for (String sub : MANUAL_SUBS) dirs.add(new File(d, sub));
        }
        for (File dir : dirs) {
            String hit = pdfIn(relParent.isEmpty() ? dir : new File(dir, relParent), rom.name);
            if (hit == null && !relParent.isEmpty()) hit = pdfIn(dir, rom.name);
            if (hit != null) return hit;
        }
        return null;
    }

    /** The PDF in dir named base (any capitalisation), or null. */
    private static String pdfIn(File dir, String base) {
        File exact = new File(dir, base + ".pdf");
        if (exact.isFile()) return exact.getPath();
        File[] files = dir.listFiles();
        if (files == null) return null;
        String want = (base + ".pdf").toLowerCase(Locale.ROOT);
        for (File f : files) {
            if (f.isFile() && f.getName().toLowerCase(Locale.ROOT).equals(want)) return f.getPath();
        }
        return null;
    }

    /**
     * The folder of this system that holds the ROM, ending in "/", or null when it isn't in one. A system can have a
     * folder in each ROM folder, so the one the ROM is actually in is used.
     */
    private static String sysRoot(String systemFolder, String romPath) {
        if (systemFolder == null || romPath == null) return null;
        SystemMap sm = Shared.systems();
        SystemMap.Sys sys = sm == null ? null : sm.byFolder(systemFolder);
        File d = sys == null ? null : sys.dirOf(romPath);
        if (d != null) return d.getPath() + "/";
        if (Config.ROMS_ROOT.isEmpty()) return null;
        String root = Config.ROMS_ROOT + "/" + systemFolder + "/";
        return romPath.startsWith(root) ? root : null;
    }

    /** Every folder of this system, the preferred first (gamelist.xml files and art beside the ROMs are looked for in each). */
    private static List<File> sysDirs(String systemFolder) {
        List<File> out = new ArrayList<File>();
        SystemMap sm = Shared.systems();
        SystemMap.Sys sys = sm == null ? null : sm.byFolder(systemFolder);
        if (sys != null) out.addAll(sys.dirs);
        if (out.isEmpty() && !Config.ROMS_ROOT.isEmpty()) out.add(new File(Config.ROMS_ROOT, systemFolder));
        return out;
    }

    /** Everything one lookup needs, worked out once. */
    private static final class Where {
        File esBase;
        final List<Map<String, Map<Integer, String>>> gamelists = new ArrayList<Map<String, Map<Integer, String>>>();
        final List<File> sysDirs = new ArrayList<File>();
        String relParent, name, fileName;
    }

    private static Found look(String systemFolder, String rel, String name, String fileName) {
        return look(systemFolder, rel, name, fileName, false);
    }

    private static Found look(String systemFolder, String rel, String name, String fileName, boolean parts) {
        Where w = new Where();
        w.relParent = rel.contains("/") ? rel.substring(0, rel.lastIndexOf('/')) : "";
        w.name = name;
        w.fileName = fileName;

        if (!Config.MEDIA_ROOT.isEmpty()) {
            w.esBase = child(new File(Config.MEDIA_ROOT), systemFolder);
            if (w.esBase == null) {
                // ES-DE names its media folders by its own system names ("gc"), while your ROM folder may be called
                // "GameCube": look under the built-in name that folder stands for.
                SystemMap sm = Shared.systems();
                String base = sm == null ? systemFolder : sm.baseOf(systemFolder);
                if (!base.equals(systemFolder)) w.esBase = child(new File(Config.MEDIA_ROOT), base);
            }
        }

        List<File> gamelistDirs = sysDirs(systemFolder);
        w.sysDirs.addAll(gamelistDirs);
        for (File d : gamelistDirs) {
            Map<String, Map<Integer, String>> m = gamelist(d);
            if (m != null) w.gamelists.add(m);
        }

        Found f = new Found();
        String top = of(w, FANART);
        if (top == null) top = of(w, MIX);
        if (top != null && !parts) {
            f.direct = top;
            return f;
        }
        f.screen = of(w, SCREEN);
        f.box = of(w, BOX);
        f.logo = of(w, MARQUEE);
        if (parts) f.physical = of(w, PHYSICAL);
        if (f.screen == null) { // nothing to build a miximage on: the marquee, then box art as the last resort
            f.fallback = f.logo != null ? f.logo : f.box;
        }
        return f;
    }

    /** The first picture of one kind, looking in ES-DE, then gamelist.xml files, then ROM folders. */
    private static String of(Where w, int kind) {
        if (w.esBase != null) {
            for (String type : ES_TYPES[kind]) {
                File typeDir = new File(w.esBase, type);
                String hit = inDir(w.relParent.isEmpty() ? typeDir : new File(typeDir, w.relParent), w.name);
                if (hit == null && !w.relParent.isEmpty()) hit = inDir(typeDir, w.name);
                if (hit != null) return hit;
            }
        }
        for (Map<String, Map<Integer, String>> m : w.gamelists) {
            Map<Integer, String> e = m.get(w.fileName.toLowerCase(Locale.ROOT));
            if (e == null) e = m.get(w.name.toLowerCase(Locale.ROOT));
            if (e != null && e.get(kind) != null) return e.get(kind);
        }
        for (File d : w.sysDirs) {
            for (String sub : SUBS[kind]) {
                File dir = sub.isEmpty() ? d : new File(d, sub);
                String hit = inDir(w.relParent.isEmpty() ? dir : new File(dir, w.relParent), w.name);
                if (hit == null && !w.relParent.isEmpty()) hit = inDir(dir, w.name);
                if (hit != null) return hit;
            }
        }
        return null;
    }

    /** A sub-folder by name, ignoring upper/lower case ("GBA" vs "gba"). */
    private static File child(File parent, String name) {
        File exact = new File(parent, name);
        if (exact.isDirectory()) return exact;
        File[] kids = parent.listFiles();
        if (kids == null) return null;
        for (File k : kids) {
            if (k.isDirectory() && k.getName().equalsIgnoreCase(name)) return k;
        }
        return null;
    }

    /** First image in dir named base (any of the usual extensions), via a cached listing of the folder. */
    private static synchronized String inDir(File dir, String base) {
        String key = dir.getPath();
        Listing l = LISTINGS.get(key);
        if (l == null || System.currentTimeMillis() - l.at > TTL_MS) {
            l = new Listing();
            File[] files = dir.listFiles();
            if (files != null) {
                for (String ext : EXTS) {
                    for (File f : files) {
                        String n = f.getName();
                        int dot = n.lastIndexOf('.');
                        if (dot <= 0 || !f.isFile()) continue;
                        if (!n.substring(dot + 1).toLowerCase(Locale.ROOT).equals(ext)) continue;
                        String k = n.substring(0, dot).toLowerCase(Locale.ROOT);
                        if (!l.byName.containsKey(k)) l.byName.put(k, f.getPath()); // earlier extension wins
                    }
                }
            }
            LISTINGS.put(key, l);
        }
        return l.byName.get(base.toLowerCase(Locale.ROOT));
    }

    // gamelist.xml
    /** ROM file name or base name (lower case) -> kind -> image path, for one folder's gamelist.xml; null if none. */
    @SuppressWarnings("unchecked")
    private static synchronized Map<String, Map<Integer, String>> gamelist(File dir) {
        File xml = new File(dir, "gamelist.xml");
        if (!xml.isFile()) return null;
        Object[] cached = GAMELISTS.get(xml.getPath());
        if (cached != null && ((Long) cached[0]) == xml.lastModified()) {
            return (Map<String, Map<Integer, String>>) cached[1];
        }
        Map<String, Map<Integer, String>> map = readGamelist(xml);
        GAMELISTS.put(xml.getPath(), new Object[]{xml.lastModified(), map});
        return map;
    }

    /**
     * fanart tag is fan art, miximage is a finished picture, image is used as the screenshot, marquee is the marquee
     * and thumbnail is box art.
     */
    private static Map<String, Map<Integer, String>> readGamelist(File xml) {
        Map<String, Map<Integer, String>> out = new HashMap<String, Map<Integer, String>>();
        try {
            org.w3c.dom.Document doc = DocumentBuilderFactory.newInstance().newDocumentBuilder().parse(xml);
            NodeList games = doc.getElementsByTagName("game");
            File base = xml.getParentFile();
            // <image> is often box art or a screenshot, so it is only used to build a miximage, never as a finished one
            String[] tags = {"fanart", "miximage", "image", "marquee", "thumbnail"};
            int[] kinds = {FANART, MIX, SCREEN, MARQUEE, BOX};
            for (int i = 0; i < games.getLength(); i++) {
                Node n = games.item(i);
                if (n.getNodeType() != Node.ELEMENT_NODE) continue;
                Element g = (Element) n;
                String path = tag(g, "path");
                if (path.isEmpty()) continue;
                Map<Integer, String> e = new HashMap<Integer, String>();
                for (int t = 0; t < tags.length; t++) {
                    String img = tag(g, tags[t]);
                    if (img.isEmpty()) continue;
                    File f = img.startsWith("/") ? new File(img) : new File(base, img.startsWith("./") ? img.substring(2) : img);
                    if (f.isFile()) e.put(kinds[t], f.getPath());
                }
                if (e.isEmpty()) continue;
                String fn = path.substring(path.replace('\\', '/').lastIndexOf('/') + 1).toLowerCase(Locale.ROOT);
                out.put(fn, e);
                int dot = fn.lastIndexOf('.');
                if (dot > 0 && !out.containsKey(fn.substring(0, dot))) out.put(fn.substring(0, dot), e);
            }
        } catch (Exception ignored) {
            // a gamelist that can't be read is simply not used
        }
        return out;
    }

    private static final Map<String, Object[]> DESCS = new HashMap<String, Object[]>(); // path -> {lastModified, map}

    /**
     * The description ES-DE (or another frontend) has saved for a ROM in a gamelist.xml: ES-DE's own gamelists/[system]/
     * folder first, then one beside the ROMs. "" when the game was never scraped.
     */
    static String description(String systemFolder, String romFileName) {
        if (systemFolder == null || romFileName == null) return "";
        List<File> xmls = new ArrayList<File>();
        if (!Config.ES_ROOT.isEmpty()) {
            File gl = child(new File(Config.ES_ROOT), "gamelists");
            if (gl != null) {
                File d = child(gl, systemFolder);
                if (d == null) {
                    SystemMap sm = Shared.systems();
                    String base = sm == null ? systemFolder : sm.baseOf(systemFolder);
                    if (!base.equals(systemFolder)) d = child(gl, base);
                }
                if (d != null) xmls.add(new File(d, "gamelist.xml"));
            }
        }
        for (File d : sysDirs(systemFolder)) xmls.add(new File(d, "gamelist.xml"));
        String fn = romFileName.toLowerCase(Locale.ROOT);
        int dot = fn.lastIndexOf('.');
        String bare = dot > 0 ? fn.substring(0, dot) : fn;
        for (File xml : xmls) {
            Map<String, String> m = descriptions(xml);
            if (m == null) continue;
            String d = m.get(fn);
            if (d == null) d = m.get(bare);
            if (d != null && !d.isEmpty()) return d;
        }
        return "";
    }

    @SuppressWarnings("unchecked")
    private static synchronized Map<String, String> descriptions(File xml) {
        if (!xml.isFile()) return null;
        Object[] cached = DESCS.get(xml.getPath());
        if (cached != null && ((Long) cached[0]) == xml.lastModified()) return (Map<String, String>) cached[1];
        Map<String, String> out = new HashMap<String, String>();
        try {
            org.w3c.dom.Document doc = DocumentBuilderFactory.newInstance().newDocumentBuilder().parse(xml);
            NodeList games = doc.getElementsByTagName("game");
            for (int i = 0; i < games.getLength(); i++) {
                Node n = games.item(i);
                if (n.getNodeType() != Node.ELEMENT_NODE) continue;
                Element g = (Element) n;
                String path = tag(g, "path");
                String desc = tag(g, "desc");
                if (path.isEmpty() || desc.isEmpty()) continue;
                String fn = path.substring(path.replace('\\', '/').lastIndexOf('/') + 1).toLowerCase(Locale.ROOT);
                out.put(fn, desc);
                int dot = fn.lastIndexOf('.');
                if (dot > 0 && !out.containsKey(fn.substring(0, dot))) out.put(fn.substring(0, dot), desc);
            }
        } catch (Exception ignored) {
            // a gamelist that can't be read is simply not used
        }
        DESCS.put(xml.getPath(), new Object[]{xml.lastModified(), out});
        return out;
    }

    private static String tag(Element parent, String name) {
        NodeList nl = parent.getElementsByTagName(name);
        if (nl.getLength() == 0 || nl.item(0).getTextContent() == null) return "";
        return nl.item(0).getTextContent().trim();
    }
}
