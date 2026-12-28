#!/usr/bin/env python3
"""Checks data/ports.json against GitHub and writes a report (Markdown) of what needs a look.

  Health of the listed ports:
    - the repo moved (renamed or transferred), is archived, or is gone
    - it has no Android build in its recent releases any more
  New ports:
    - ports in Recompa's catalog, Joey's list and the Android Ports catalog (androidports.games) that are not listed
    - repos that look like a recompiled, decompiled or reimplemented game with an Android build, and are not listed

RetroAchievements: each port gets "ra": true in ports.json when its repo has RetroAchievements built in (rcheevos, RA's
own library, or code named for it), so the app can show it. A repo is only looked at again when it has new commits
(data/ports-ra-cache.json remembers the answers), and data/ports-ra.txt can set a repo by hand ("owner/repo yes" or
"owner/repo no").

With --update-ports, ports.json is kept current for the two things that need no judgement: a repo that moved gets its
new name (the port's id stays, so installed ports are still recognised), and a repo that is gone gets "gone": true (and
loses it if the repo comes back). Entries are never deleted, so a port you installed stays in its game's profile and
keeps working. The one exception is a port listed twice: the two become one entry, which keeps the other's id in "was" so
the app still finds what it saved under it. New ports are only reported: a new port needs the game's name(s) and its system added by hand. Uses the GitHub CLI (`gh api`), which is authenticated on GitHub Actions through GH_TOKEN.

    python tools/check_ports.py --out report.md
"""
import argparse
import urllib.request
import json
import re
import subprocess
import sys
import time
import unicodedata
from datetime import datetime, timezone

SEARCHES = [
    "topic:decompilation topic:android",
    "topic:recompilation topic:android",
    "topic:game-port topic:android",
    "decompilation android apk in:name,description,readme",
    "recompiled android port apk in:name,description",
    "android port of in:description decompilation",
    "reimplementation android apk game engine in:description",
]
RECOMPA_URL = "https://recompa.app/index.json"
JOEY_URL = "https://raw.githubusercontent.com/JoeysRetroHandhelds/JoeyOS/data/ports/android.json"
APG_URL = "https://catalog.androidports.games/v1/manifest.json"  # the Android Ports catalog (androidports.games), the one PORTAL reads
# The Android Ports catalog names systems in full; these are the console ids ports.json already uses.
APG_SYSTEMS = {
    "pc": "pc", "windows": "pc", "pc windows": "pc", "pc (windows)": "pc", "pc (microsoft windows)": "pc", "linux": "pc", "mac": "pc", "dos": "dos", "ms-dos": "dos",
    "nes": "nes", "entertainment system": "nes", "famicom": "nes", "snes": "snes", "super nintendo": "snes",
    "super nintendo entertainment system": "snes", "super famicom": "snes", "64": "n64", "n64": "n64",
    "gamecube": "gcn", "wii": "wii", "wii u": "wiiu", "switch": "switch", "switch 2": "switch2", "64dd": "n64", "new 3ds": "3ds", "new nintendo 3ds": "3ds",
    "game boy": "gb", "game boy color": "gbc", "game boy advance": "gba", "ds": "ds", "3ds": "3ds",
    "playstation": "ps1", "playstation 1": "ps1", "ps1": "ps1", "psx": "ps1", "playstation 2": "ps2", "ps2": "ps2",
    "playstation 3": "ps3", "ps3": "ps3", "playstation 4": "ps4", "ps4": "ps4", "playstation portable": "psp",
    "psp": "psp", "playstation vita": "psvita", "ps vita": "psvita", "vita": "psvita",
    "xbox": "xbox", "original xbox": "xbox", "xbox 360": "xbox360", "x360": "xbox360",
    "genesis": "genesis", "mega drive": "genesis", "genesis / mega drive": "genesis", "genesis/mega drive": "genesis",
    "saturn": "saturn", "dreamcast": "dreamcast", "master system": "sms", "game gear": "gg", "32x": "32x",
    "arcade": "arcade", "amiga": "amiga", "neo geo pocket color": "neogeopocketcolor",
    "android": "mobile", "ios": "mobile", "mobile": "mobile", "legacy mobile device": "mobile",
}
# Paths that mean a repo has RetroAchievements built in. "achievement" alone could be the port's own achievements,
# so a repo with only those also needs its README to mention RetroAchievements.
RA_STRONG = re.compile(r"rcheevos|retroachievement|(^|/)rc_client|cheevos|(^|/)ra_client|_ra\.(c|cc|cpp|h|hpp)$")
# notes and plans aren't code: a doc about adding RetroAchievements doesn't mean the port has it
RA_DOCS = re.compile(r"(^|/)docs?/|\.(md|txt|rst)$")
RA_WEAK = re.compile(r"achievement")
MIN_STARS = 25
MAX_AGE_DAYS = 400


def gh(path, *params):
    cmd = ["gh", "api", path] + [a for p in params for a in ("-f", p)]
    for attempt in range(3):
        r = subprocess.run(cmd, capture_output=True, text=True)
        if r.returncode == 0:
            try:
                return json.loads(r.stdout)
            except ValueError:
                return None
        err = (r.stderr or "") + (r.stdout or "")
        if "404" in err or "Not Found" in err or "451" in err:
            return {"_missing": True}
        if "rate limit" in err.lower():
            time.sleep(20 * (attempt + 1))
            continue
        if "403" in err:
            return None  # not allowed to read this repo: reported as "could not be checked", no point retrying
        time.sleep(2)
    return None


def has_android_build(releases, pattern=None):
    pat = re.compile(pattern) if pattern else None
    for rel in releases or []:
        if rel.get("draft"):
            continue
        for a in rel.get("assets") or []:
            n = a.get("name", "")
            ok = bool(pat.search(n)) if pat else n.lower().endswith(".apk")
            low = n.lower()
            if ok and not any(x in low for x in ("x86", "x64", "armeabi", "armv7", "debug")):
                return rel
    return None


def android_downloads(releases, pattern=None):
    """How many times the port's Android builds were downloaded from GitHub, over the releases we can see."""
    pat = re.compile(pattern) if pattern else None
    total = 0
    for rel in releases or []:
        if rel.get("draft"):
            continue
        for a in rel.get("assets") or []:
            n = a.get("name", "")
            ok = bool(pat.search(n)) if pat else n.lower().endswith(".apk")
            if ok:
                total += int(a.get("download_count") or 0)
    return total


def round_count(n):
    """Two significant figures (12,345 -> 12,000), so ports.json doesn't change every day for a few downloads."""
    if n < 100:
        return n
    digits = len(str(n)) - 2
    return int(round(n / 10 ** digits) * 10 ** digits)


def fetch_json(url):
    try:
        req = urllib.request.Request(url, headers={"User-Agent": "GLT-DS-Launcher ports check (weekly)"})
        with urllib.request.urlopen(req, timeout=60) as r:
            return json.load(r)
    except Exception as e:
        print("Could not read %s: %s" % (url, e))
        return None


def slug(text):
    return re.sub(r"[^a-z0-9]+", "-", str(text).lower()).strip("-")


def title_key(t):
    """The same game written two ways compares equal, like portTitleKey in the app's ports.js."""
    t = unicodedata.normalize("NFKD", str(t or "")).encode("ascii", "ignore").decode().lower()
    t = re.sub(r"\([^)]*\)|\[[^\]]*\]", " ", t).replace("&", " and ")
    t = re.sub(r",\s*the\b", " ", t)
    return re.sub(r"[^a-z0-9]+", "", re.sub(r"^\s*the\s+", "", t))


def port_ids(ports):
    """Every id in use, with the ids of second copies that were merged away."""
    return {i for p in ports for i in [p["id"]] + p.get("was", [])}


def merge_into(keep, other):
    """Folds a second copy of a port into the entry that stays."""
    was = keep.get("was", []) + [other["id"]] + other.get("was", [])
    was = [i for n, i in enumerate(was) if i != keep["id"] and i not in was[:n]]
    if was:
        keep["was"] = was
    # the other copy's titles go after the first one: a game added under one of them still finds its port
    keys = {title_key(t) for t in keep["games"]}
    for t in other["games"]:
        if title_key(t) not in keys:
            keep["games"].append(t)
            keys.add(title_key(t))
    if keep["consoles"] == ["other"]:
        keep["consoles"] = list(other["consoles"])
    elif other["consoles"] == ["other"] and "pc" not in keep["consoles"]:
        keep["consoles"].append("pc")  # the app files games of an "other" port under PC, and those still have to match
    for k, v in other.items():
        if k not in keep:
            keep[k] = v


def merge_twice(ports):
    """Two entries for the same download of the same game become one (the older stays). Entries of one repo for
    different games are left alone: some ports are one app with several games. Returns [(kept, dropped)]."""
    done, first = [], {}
    for p in list(ports):
        for k in first.setdefault((p["repo"].lower(), p.get("pattern"), p.get("zip")), []):
            if k["id"] == p["id"] or {title_key(t) for t in k["games"]} & {title_key(t) for t in p["games"]}:
                merge_into(k, p)
                ports[:] = [q for q in ports if q is not p]
                done.append((k, p))
                break
        else:
            first[(p["repo"].lower(), p.get("pattern"), p.get("zip"))].append(p)
    return done


def settle_names(lists, known, ids):
    """The catalogs can go on using a repo's old name after it was renamed, which made a port we already have look new.
    So every new port's repo is looked up first, and it only stays in the lists when it really isn't listed yet.
    A repo that can't be read now is left for another day. Returns the ones that were already listed: [(old, new)]."""
    already = []
    for items in lists:
        for x in list(items):
            repo = x["entry"]["repo"]
            if x["entry"]["id"] in ids:
                items.remove(x)
                continue
            meta = gh("repos/" + repo)
            full = meta.get("full_name") if isinstance(meta, dict) else None
            if not full:
                items.remove(x)
                continue
            if full.lower() in known:
                items.remove(x)
                if full.lower() != repo.lower():
                    already.append((repo, full))
                continue
            known.add(full.lower())
            if full.lower() != repo.lower():
                x["entry"]["repo"] = full
                x["repos"] = [full]
    return already


def recompa_entry(p, f):
    """One fork of a Recompa port, as a ports.json entry (same fields the app reads)."""
    base = f.get("name") or p.get("name", "")
    e = {"id": slug(f["repo"]), "name": "%s (%s)" % (base, f["repo"].split("/")[0]) if len(p.get("forks", [])) > 1 else base,
         "repo": f["repo"], "games": [p.get("name", "")], "consoles": [p.get("original_platform") or "other"]}
    if f.get("package"):
        e["package"] = f["package"]
    pat = f.get("asset_pattern")
    if pat and pat != "(?i)\\.apk$":
        e["pattern"] = pat
    if f.get("zip_entry"):
        e["zip"] = f["zip_entry"]
    if p.get("requirements"):
        e["requirements"] = p["requirements"]
    return e


def joey_entry(p):
    games = [g for g in (p.get("games") or []) if g]
    return {"id": slug(p["repository"]), "name": p.get("name", "") or games[0], "repo": p["repository"], "games": games,
            "consoles": [c for c in (p.get("consoles") or [])][:3] or ["other"]}


def source_candidates(known):
    """Ports in Recompa's catalog and Joey's list (the sources ports.json was built from) that ports.json lacks.
    Returns (recompa_new, joey_new, ok, fill): items with game, platform, repos, released and the ready-made ports.json
    `entry`; ok says which lists could be read; fill maps repo -> fields Recompa knows for entries already listed."""
    rec_new, joey_new, ok, fill = [], [], {"recompa": False, "joey": False}, {}
    seen = set(known)
    rc = fetch_json(RECOMPA_URL)
    if rc and isinstance(rc.get("ports"), list):
        ok["recompa"] = True
        for p in rc["ports"]:
            if p.get("type") == "emulator":
                continue
            for f in p.get("forks", []):
                if not f.get("repo"):
                    continue
                e = recompa_entry(p, f)
                if f["repo"].lower() in known:
                    fill[f["repo"].lower()] = e
                    continue
                if f["repo"].lower() in seen or not (f.get("release") or {}).get("asset"):
                    continue
                seen.add(f["repo"].lower())
                rec_new.append({"game": p.get("name", ""), "name": e["name"], "platform": p.get("original_platform", ""),
                                "type": p.get("type", ""), "repos": [f["repo"]], "apk": True,
                                "released": (f.get("release") or {}).get("published_at", "")[:10],
                                "added": (p.get("added_at") or "")[:10], "entry": e})
    jy = fetch_json(JOEY_URL)
    if jy and isinstance(jy.get("ports"), list):
        ok["joey"] = True
        for p in jy["ports"]:
            repo = p.get("repository")
            # only real game ports with a build: his list also holds emulators, tools and plain open-source games
            if not repo or repo.lower() in seen or p.get("type") != "port" or not p.get("games") or not p.get("apkUrl"):
                continue
            seen.add(repo.lower())
            joey_new.append({"game": "; ".join(p.get("games") or [])[:60], "name": p.get("name", ""), "platform": ", ".join(p.get("consoles") or []),
                             "type": "port", "repos": [repo], "apk": True, "released": "", "added": "", "entry": joey_entry(p)})
    rec_new.sort(key=lambda x: x["added"], reverse=True)
    apg_new, ok["apg"], ok["apg_unmapped"] = apg_candidates(seen)
    return rec_new, joey_new, apg_new, ok, fill


def apg_console(name):
    """Turns the catalog's system name ("Nintendo GameCube", "Sony PlayStation 2") into a ports.json console id."""
    n = re.sub(r"\s+", " ", str(name).lower().replace("\u00ae", "").replace("\u2122", "")).strip()
    if n in APG_SYSTEMS:
        return APG_SYSTEMS[n]
    for maker in ("nintendo ", "sony ", "microsoft ", "sega ", "snk ", "commodore "):
        if n.startswith(maker) and n[len(maker):] in APG_SYSTEMS:
            return APG_SYSTEMS[n[len(maker):]]
    return None


def apg_entry(g):
    """One catalog game as a ports.json entry. The catalog writes most names as "Game (Port name)"."""
    gh_ref = (g.get("links") or {}).get("github") or {}
    repo = "%s/%s" % (gh_ref["owner"], gh_ref["repo"])
    full = (g.get("name") or "").strip()
    m = re.match(r"^(.*?)\s*\(([^()]+)\)$", full)
    game, name = (m.group(1).strip(), m.group(2).strip()) if m and m.group(1).strip() else (full, full)
    consoles = []
    for sysname in g.get("platforms") or []:
        c = apg_console(sysname)
        if c and c not in consoles:
            consoles.append(c)
    e = {"id": slug(repo), "name": name, "repo": repo, "games": [game], "consoles": consoles[:3] or ["other"]}
    if g.get("packageName"):
        e["package"] = g["packageName"]
    return e


def apg_candidates(seen):
    """New ports from the Android Ports catalog. Only free community ports on GitHub that aren't delisted: paid,
    official (store) releases can't be fetched from a GitHub release, so the app couldn't download them anyway.
    Returns (new_items, ok, unmapped_systems)."""
    out, unmapped = [], {}
    man = fetch_json(APG_URL)
    if not man or not isinstance(man.get("files"), dict) or "games" not in man["files"]:
        return out, False, unmapped
    data = fetch_json(APG_URL.rsplit("/v1/", 1)[0] + "/" + man["files"]["games"]["path"])
    if not data or not isinstance(data.get("items"), list):
        return out, False, unmapped
    for g in data["items"]:
        port = g.get("port") or {}
        flags = g.get("flags") or {}
        price = g.get("pricing") or {}
        gh_ref = (g.get("links") or {}).get("github")
        if not gh_ref or not gh_ref.get("owner") or not gh_ref.get("repo"):
            continue
        if flags.get("delisted") or price.get("isFree") is False or "official" in str(port.get("type") or "").lower():
            continue
        e = apg_entry(g)
        if e["repo"].lower() in seen or not e["games"][0]:
            continue
        seen.add(e["repo"].lower())
        for sysname in g.get("platforms") or []:
            if not apg_console(sysname):
                unmapped[sysname] = unmapped.get(sysname, 0) + 1
        out.append({"game": e["games"][0], "name": e["name"], "platform": ", ".join(g.get("platforms") or []),
                    "type": ", ".join(port.get("methods") or []), "repos": [e["repo"]], "apk": True,
                    "released": ((g.get("dates") or {}).get("lastRelease") or "")[:10],
                    "added": ((g.get("dates") or {}).get("added") or "")[:10], "entry": e})
    out.sort(key=lambda x: x["added"], reverse=True)
    return out, True, unmapped


def ra_overrides(path="data/ports-ra.txt"):
    out = {}
    try:
        for line in open(path, encoding="utf-8"):
            parts = line.split("#")[0].split()
            if len(parts) >= 2 and parts[1].lower() in ("yes", "no", "force"):
                # yes: has RetroAchievements (still checked in the Android build), no: never, force: always
                w = parts[1].lower()
                out[parts[0].lower()] = "force" if w == "force" else w == "yes"
    except OSError:
        pass
    return out


# What RetroAchievements leaves in an app's code: its library's name and its website, which stay readable in a
# built .so or .dex file. Code can have RetroAchievements while only the PC builds turn it on, so a port tagged RA
# also needs these inside its Android build.
RA_APK_MARKERS = (b"rcheevos", b"retroachievements.org", b"rc_client_")
RA_APK_MAX = 500 * 1024 * 1024  # bigger builds aren't downloaded; the code check's answer stands


def android_asset(rel, pattern=None):
    pat = re.compile(pattern) if pattern else None
    for a in rel.get("assets") or []:
        n = a.get("name", "")
        ok = bool(pat.search(n)) if pat else n.lower().endswith(".apk")
        low = n.lower()
        if ok and low.endswith(".apk") and not any(x in low for x in ("x86", "x64", "armeabi", "armv7", "debug")):
            return a
    return None


def apk_has_ra(asset):
    """True / False: RetroAchievements is in this Android build. None when it couldn't be looked at."""
    import tempfile
    import zipfile
    if not asset or (asset.get("size") or 0) > RA_APK_MAX:
        return None
    try:
        req = urllib.request.Request(asset["browser_download_url"], headers={"User-Agent": "GLT-DS-Launcher ports check"})
        with tempfile.NamedTemporaryFile(suffix=".apk") as tmp:
            with urllib.request.urlopen(req, timeout=300) as r:
                while True:
                    chunk = r.read(1 << 20)
                    if not chunk:
                        break
                    tmp.write(chunk)
            tmp.flush()
            with zipfile.ZipFile(tmp.name) as z:
                for info in z.infolist():
                    name = info.filename.lower()
                    if not (name.endswith(".so") or name.endswith(".dex")):
                        continue
                    data = z.read(info).lower()
                    if any(m in data for m in RA_APK_MARKERS):
                        return True
        return False
    except Exception as e:
        print("  could not look inside %s: %s" % (asset.get("name"), e))
        return None


def ra_scan(repo, branch):
    """(has RetroAchievements, why) for a repo, from its file list (and its README when only "achievement" shows)."""
    tree = gh("repos/%s/git/trees/%s?recursive=1" % (repo, branch or "HEAD"))
    if not isinstance(tree, dict) or tree.get("_missing") or "tree" not in tree:
        return None, ""
    weak = False
    for e in tree["tree"]:
        path = e.get("path", "").lower()
        if RA_STRONG.search(path) and (not RA_DOCS.search(path) or "rcheevos" in path):
            return True, e.get("path", "")
        if RA_WEAK.search(path.rsplit("/", 1)[-1]):
            weak = True
    if weak:
        rd = gh("repos/%s/readme" % repo)
        if isinstance(rd, dict) and rd.get("content"):
            import base64
            try:
                text = base64.b64decode(rd["content"]).decode("utf-8", "ignore").lower()
            except Exception:
                text = ""
            if "retroachievements" in text or "retro achievements" in text:
                return True, "README"
    return False, ""


def gone_set(gone):
    return set(gone)


def age_days(iso):
    try:
        d = datetime.fromisoformat(iso.replace("Z", "+00:00"))
        return (datetime.now(timezone.utc) - d).days
    except Exception:
        return 99999


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--ports", default="data/ports.json")
    ap.add_argument("--out", default="ports-report.md")
    ap.add_argument("--update-ports", action="store_true", help="write moved repos and gone flags back to ports.json")
    ap.add_argument("--limit", type=int, default=0, help="only check this many listed repos (for a quick test)")
    args = ap.parse_args()

    ports = json.load(open(args.ports, encoding="utf-8"))["ports"]
    by_repo = {}
    for p in ports:
        by_repo.setdefault(p["repo"], []).append(p)
    repos = sorted(by_repo)
    if args.limit:
        repos = repos[:args.limit]

    moved, archived, gone, nobuild, errors = [], [], [], [], []
    ra_cache_path = "data/ports-ra-cache.json"
    try:
        ra_cache = json.load(open(ra_cache_path, encoding="utf-8"))
    except (OSError, ValueError):
        ra_cache = {}
    ra_by_hand = ra_overrides()
    ra_found = {}  # repo (lower case) -> True / False, for every repo looked at this run
    built = {}  # repo (lower case) -> date of its newest Android build
    build_found = {}  # repo (lower case) -> True / False: has an Android build in its latest releases
    downloads = {}  # repo (lower case) -> Android build downloads on GitHub, rounded
    alive = set()  # repos GitHub answered for, whatever they hold
    known = {r.lower() for r in by_repo}
    for repo in repos:
        meta = gh("repos/" + repo)
        if meta is None or not isinstance(meta, dict):
            errors.append(repo)
            continue
        if meta.get("_missing"):
            gone.append(repo)
            continue
        full = meta.get("full_name", repo)
        alive.add(repo)
        if full.lower() != repo.lower():
            moved.append((repo, full))
            known.add(full.lower())
        if meta.get("archived"):
            archived.append(repo)
        # RetroAchievements: looked at again only when the repo has new commits since the last answer
        key = full.lower()
        pushed = meta.get("pushed_at", "")
        hand = ra_by_hand.get(key)
        if hand is not None:
            ra_found[repo.lower()] = hand is not False
        elif ra_cache.get(key, {}).get("pushed") == pushed and "ra" in ra_cache[key]:
            ra_found[repo.lower()] = ra_cache[key]["ra"]
        else:
            has, why = ra_scan(full, meta.get("default_branch"))
            if has is not None:
                ra_cache[key] = {"pushed": pushed, "ra": has, "why": why}
                ra_found[repo.lower()] = has
        if repo.lower() in ra_found:
            ra_found[key] = ra_found[repo.lower()]  # the new name too, for a repo that moved
        rels = gh("repos/%s/releases?per_page=100" % repo)  # as far back as the app looks for a download
        if rels is None or isinstance(rels, dict):
            errors.append(repo)
            continue
        pattern = next((p.get("pattern") for p in by_repo[repo] if p.get("pattern")), None)
        rel = has_android_build(rels, pattern)
        has_build = bool(rel)  # True / False
        if rel:
            # when the newest Android build came out, for the Recently Updated sort
            built[repo.lower()] = built[key] = (rel.get("published_at") or rel.get("created_at") or "")[:10]
        build_found[repo.lower()] = has_build
        build_found[key] = has_build
        # RetroAchievements in the code isn't enough: it has to be in the Android build too (some ports only turn it on
        # for PC). Each build is looked inside once; a new release is looked at again.
        if ra_found.get(repo.lower()) and hand != "force" and rel:
            asset = android_asset(rel, pattern)
            entry = ra_cache.setdefault(key, {})
            if asset and entry.get("apk") == asset.get("id") and "apk_ra" in entry:
                in_apk = entry["apk_ra"]
            else:
                in_apk = apk_has_ra(asset)
                if in_apk is not None:
                    entry["apk"] = asset.get("id")
                    entry["apk_ra"] = in_apk
            if in_apk is False:
                ra_found[repo.lower()] = ra_found[key] = False
        # popularity: Android build downloads, used to pick which ports get ROM details first (and a Popular sort)
        downloads[repo.lower()] = downloads[key] = round_count(android_downloads(rels, pattern))
        if not has_build:
            nobuild.append((repo, meta.get("pushed_at", "")[:10]))


    ignored = set()  # repos you decided not to list: data/ports-ignored.txt, one owner/repo per line, # for notes
    try:
        for line in open("data/ports-ignored.txt", encoding="utf-8"):
            line = line.split("#")[0].strip().lower()
            if line:
                ignored.add(line)
    except OSError:
        pass
    rec_new, joey_new, apg_new, src_ok, fill = source_candidates(known | ignored)
    known |= ignored
    already = settle_names((rec_new, joey_new, apg_new), known, port_ids(ports))

    added, ra_new, merged = [], [], []
    if args.update_ports:
        # a run where GitHub mostly failed to answer must not mark everything gone
        if len(gone) > max(10, len(repos) // 10):
            print("Too many repos look gone (%d): not touching ports.json." % len(gone))
        else:
            ren = dict(moved)
            changed = 0
            for p in ports:
                if p["repo"] in ren:
                    p["repo"] = ren[p["repo"]]
                    changed += 1
                if p["repo"] in gone_set(gone) and not p.get("gone"):
                    p["gone"] = True
                    changed += 1
                elif p.get("gone") and p["repo"] in alive:
                    del p["gone"]
                    changed += 1
            # a rename can turn two listed repos into the same one
            merged = merge_twice(ports)
            changed += len(merged)
            # new ports from Recompa's catalog and Joey's list; ids stay unique
            ids = port_ids(ports)
            for x in rec_new + joey_new + apg_new:
                e = dict(x["entry"])
                if e["id"] in ids or not e.get("games") or not e["games"][0]:
                    continue
                ids.add(e["id"])
                e["added"] = time.strftime("%Y-%m-%d", time.gmtime())  # for the New badge and the Newest sort
                ports.append(e)
                added.append(x)
                changed += 1
            # "nobuild": true on ports with no Android build in their latest releases right now, so the Ports tab
            # doesn't offer a Download that would fail; it goes again once a build is out
            for p in ports:
                has = build_found.get(p["repo"].lower())
                if has is None:
                    continue
                if not has and not p.get("nobuild"):
                    p["nobuild"] = True
                    changed += 1
                elif has and p.get("nobuild"):
                    del p["nobuild"]
                    changed += 1
            # "downloads": how many times its Android builds were downloaded (two significant figures)
            for p in ports:
                n = downloads.get(p["repo"].lower())
                if n is not None and p.get("downloads") != n:
                    p["downloads"] = n
                    changed += 1
            # "updated": the date of the newest Android build, for the Ports tab's Recently Updated sort
            for p in ports:
                day = built.get(p["repo"].lower())
                if day and p.get("updated") != day:
                    p["updated"] = day
                    changed += 1
            # RetroAchievements: "ra": true on ports that have it, and none on the others
            ra_new = []
            for p in ports:
                has = ra_found.get(p["repo"].lower())
                if has is None:
                    continue
                if has and not p.get("ra"):
                    p["ra"] = True
                    ra_new.append(p)
                    changed += 1
                elif not has and p.get("ra"):
                    del p["ra"]
                    changed += 1
            # entries that lack a package, pattern, zip or requirements get them from Recompa when it has them
            for p in ports:
                src = fill.get(p["repo"].lower())
                if not src:
                    continue
                for k in ("package", "pattern", "zip", "requirements"):
                    if k not in p and k in src:
                        p[k] = src[k]
                        changed += 1
            with open(ra_cache_path, "w", encoding="utf-8") as f:
                json.dump(ra_cache, f, indent=1, sort_keys=True)
                f.write("\n")
            if changed:
                with open(args.ports, "w", encoding="utf-8") as f:
                    json.dump({"ports": ports}, f, indent=1, ensure_ascii=False)
                    f.write("\n")
                print("ports.json updated (%d changes)." % changed)

    # new candidates
    seen, cands = set(), []
    for q in SEARCHES:
        res = gh("search/repositories?per_page=50&sort=stars&order=desc", "q=" + q + " archived:false")
        time.sleep(3)
        for r in (res or {}).get("items", []) if isinstance(res, dict) else []:
            full = r["full_name"]
            if full.lower() in known or full.lower() in ignored or full.lower() in seen:
                continue
            seen.add(full.lower())
            if r.get("fork") or r.get("stargazers_count", 0) < MIN_STARS or age_days(r.get("pushed_at", "")) > MAX_AGE_DAYS:
                continue
            cands.append(r)
    listed = []
    for r in sorted(cands, key=lambda r: -r.get("stargazers_count", 0))[:60]:
        rels = gh("repos/%s/releases?per_page=15" % r["full_name"])
        rel = has_android_build(rels) if isinstance(rels, list) else None
        if rel:
            listed.append((r, rel))

    out = ["# Android ports check", "", "Run on %s. Checked %d listed repos." % (datetime.now(timezone.utc).strftime("%Y-%m-%d"), len(repos)), ""]
    problems = bool(moved or archived or gone or nobuild or listed)
    if args.update_ports:
        head = "**Added to ports.json: %d** (Recompa %d, Joey's list %d, Android Ports catalog %d) · **Other new on GitHub: %d** · " % (
            len(added), sum(1 for x in added if x in rec_new), sum(1 for x in added if x in joey_new),
            sum(1 for x in added if x in apg_new), len(listed))
    else:
        head = "**New in Recompa: %d** · **New in Joey's list: %d** · **New in the Android Ports catalog: %d** · **Other new on GitHub: %d** · " % (
            len(rec_new), len(joey_new), len(apg_new), len(listed))
    out[3:3] = [head + "**Gone (404): %d** · **No Android build any more: %d** · **Archived: %d** · **Moved: %d**" % (
        len(gone), len(nobuild), len(archived), len(moved)), ""]
    if moved:
        out += [("## Moved (repo name fixed in ports.json)" if args.update_ports else "## Moved (update `repo` in data/ports.json)"), ""] + ["- %s → **%s**" % m for m in moved] + [""]
    if merged:
        out += ["## Listed twice, now one entry", ""] + ["- %s: %s (was also %s)" % (k["repo"], k["name"], p["name"]) for k, p in merged] + [""]
    if already:
        out += ["_Skipped, already listed under the repo's new name: %s_" % ", ".join("%s (now %s)" % a for a in already), ""]
    if gone:
        out += [("## Gone (404, flagged in ports.json; kept for anyone who installed it)" if args.update_ports else "## Gone (404)"), ""] + ["- %s (%s)" % (r, ", ".join(p["name"] for p in by_repo[r])) for r in gone] + [""]
    if archived:
        out += ["## Archived (no more updates)", ""] + ["- %s" % r for r in archived] + [""]
    if nobuild:
        out += ["## No Android build in the latest releases (the app already hides these)", ""] + ["- %s (last push %s)" % m for m in nobuild] + [""]
    def line(x):
        links = ", ".join("[%s](https://github.com/%s)" % (r, r) for r in x["repos"])
        return "- %s%s (%s%s): %s%s%s" % (x["game"] or x["name"], " / " + x["name"] if x["game"] and x["name"] and x["game"] != x["name"] else "",
                                          x["platform"], ", " + x["type"] if x["type"] else "", links,
                                          ", latest " + x["released"] if x["released"] else "", "" if x["apk"] else " (no APK in its release)")
    if not src_ok["recompa"]:
        out += ["_Recompa's list could not be read this time._", ""]
    if not src_ok["joey"]:
        out += ["_Joey's list could not be read this time._", ""]
    if not src_ok["apg"]:
        out += ["_The Android Ports catalog could not be read this time._", ""]
    if src_ok.get("apg_unmapped"):
        out += ["_Android Ports catalog systems with no console id yet (listed as other): %s_" % ", ".join(
            "%s (%d)" % kv for kv in sorted(src_ok["apg_unmapped"].items(), key=lambda kv: -kv[1])), ""]
    ra_all = sorted({p["repo"] for p in ports if p.get("ra")} if args.update_ports else {r for r in by_repo if ra_found.get(r.lower())})
    out += ["**Ports with RetroAchievements: %d**%s" % (len(ra_all), (" (%d new this run)" % len(ra_new)) if ra_new else ""), ""]
    if ra_new:
        out += ["## New with RetroAchievements this run", ""] + ["- %s: [%s](https://github.com/%s)" % (p["name"], p["repo"], p["repo"]) for p in ra_new] + [""]
    if args.update_ports:
        if added:
            out += ["## Added to ports.json this run", ""] + [line(x) for x in added] + [""]
        problems = problems or bool(added)
    else:
        if rec_new:
            out += ["## New in Recompa's list (not in ports.json)", ""] + [line(x) for x in rec_new] + [""]
        if joey_new:
            out += ["## New in Joey's list only (not in ports.json or Recompa)", ""] + [line(x) for x in joey_new] + [""]
        if apg_new:
            out += ["## New in the Android Ports catalog only", ""] + [line(x) for x in apg_new] + [""]
        problems = problems or bool(rec_new or joey_new or apg_new)
    if listed:
        out += ["## Other new ports found by searching GitHub", "",
                "Each has an Android build in its releases and is not in the list. Check the game and system, then add it.", ""]
        for r, rel in listed:
            out.append("- [%s](%s) ★%d, last push %s, latest build `%s`: %s" % (
                r["full_name"], r["html_url"], r["stargazers_count"], (r.get("pushed_at") or "")[:10], rel.get("tag_name", ""),
                (r.get("description") or "").strip()[:140]))
        out.append("")
    if errors:
        out += ["_Could not be checked this time (GitHub did not answer): %s_" % ", ".join(errors[:30]), ""]
    if not problems:
        out += ["Nothing needs attention.", ""]
    text = "\n".join(out)
    if len(text) > 60000:  # a GitHub issue holds 65,536 characters
        text = text[:60000].rsplit("\n", 1)[0] + "\n\n_The list was cut to fit. Add repos you don't want to see to data/ports-ignored.txt._\n"
    open(args.out, "w", encoding="utf-8").write(text)
    print(text)
    return 0


if __name__ == "__main__":
    sys.exit(main())
