package com.gin649.gltdslauncher;

import java.util.List;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Remembers which ROM a title matched. Working that out compares the title with every ROM of its console, and the
 * page asks again for the same game each time its profile opens or a list is drawn. The answers are only good for
 * the ROM list and system list they were worked out from, so a rescan or a change in the setup wizard starts afresh.
 */
final class MatchCache {

    private MatchCache() {}

    private static final java.util.regex.Pattern HACK_TAG =
            java.util.regex.Pattern.compile("[\\(\\[][^\\)\\]]*\\bhack\\b", java.util.regex.Pattern.CASE_INSENSITIVE);
    private static final Object NONE = new Object(); // stands for "no ROM matched", which is worth remembering too

    private static final class Answers {
        final SystemMap map;
        final List<RomIndex.Rom> roms;
        final ConcurrentHashMap<String, Object> found = new ConcurrentHashMap<String, Object>();
        final ConcurrentHashMap<String, List<RomIndex.Rom>> lists = new ConcurrentHashMap<String, List<RomIndex.Rom>>();

        Answers(SystemMap map, List<RomIndex.Rom> roms) {
            this.map = map;
            this.roms = roms;
        }
    }

    private static volatile Answers answers;

    /** Forgets every answer, for a change the ROM list itself doesn't show (a file newly known as a patched copy). */
    static void reset() {
        answers = null;
    }

    private static Answers answers(RomIndex index, SystemMap map) {
        // the scan swaps in a new list when it finishes, so a different list means the old answers are out of date
        List<RomIndex.Rom> roms = index.all();
        Answers a = answers;
        if (a == null || a.map != map || a.roms != roms) {
            a = new Answers(map, roms);
            answers = a;
        }
        return a;
    }

    /** Every ROM that fits the title, the best fit first. The list is shared: don't change it. */
    static List<RomIndex.Rom> all(RomIndex index, SystemMap map, String title, String console) {
        Answers a = answers(index, map);
        String key = title + "\u0000" + console;
        List<RomIndex.Rom> list = a.lists.get(key);
        if (list == null) {
            list = Matcher.matches(index.forSystems(map.forConsole(console)), title);
            // a hack is a different game, even when it has the original's name: leave out the ones in your hack folders
            // and the ones with a tag that says so, like "[Hack by ...]"
            if (!Matcher.wantsHack(title)) {
                for (java.util.Iterator<RomIndex.Rom> it = list.iterator(); it.hasNext(); ) {
                    RomIndex.Rom r = it.next();
                    if (r.sys.hack || HACK_TAG.matcher(r.name).find()) it.remove();
                }
            }
            a.lists.put(key, list);
        }
        return list;
    }

    static RomIndex.Rom find(RomIndex index, SystemMap map, String title, String console) {
        Answers a = answers(index, map);
        String key = title + "\u0000" + console;
        Object hit = a.found.get(key);
        if (hit != null) return hit == NONE ? null : (RomIndex.Rom) hit;
        RomIndex.Rom rom = Matcher.best(index.forSystems(map.forConsole(console)), title);
        a.found.put(key, rom == null ? NONE : rom);
        return rom;
    }
}
