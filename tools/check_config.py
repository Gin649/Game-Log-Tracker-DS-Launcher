#!/usr/bin/env python3
"""Checks the emulator and system setups in data/config before they go out to the app.

Run by the "Publish emulator setups" workflow. It stops the publish (and leaves the copy the app already has in
place) when a file doesn't read, an entry is missing its id, an id is listed twice, a system points at an emulator
that doesn't exist, or a file has lost a lot of what the last published copy had.

    python3 tools/check_config.py data/config [--previous old/config]
"""
import argparse
import json
import os
import sys

FILES = ["manifest.json", "emulators.json", "systems.json", "cores.json", "folder_aliases.json"]
STRING_FIELDS = ["id", "label", "activity", "action", "category", "data", "mime", "pathExtra"]


def load(folder, name):
    with open(os.path.join(folder, name), encoding="utf-8") as f:
        return json.load(f)


def check(folder, previous):
    problems = []
    data = {}
    for name in FILES:
        try:
            data[name] = load(folder, name)
        except FileNotFoundError:
            problems.append(f"{name}: missing")
        except json.JSONDecodeError as e:
            problems.append(f"{name}: doesn't read as JSON ({e})")
    if problems:
        return problems

    if not isinstance(data["manifest.json"].get("format"), int):
        problems.append("manifest.json: \"format\" must be a whole number")

    emus = data["emulators.json"]
    ids = set()
    if not isinstance(emus, list):
        problems.append("emulators.json: must be a list")
        emus = []
    for i, e in enumerate(emus):
        where = f"emulators.json entry {i + 1}"
        if not isinstance(e, dict) or not isinstance(e.get("id"), str) or not e["id"].strip():
            problems.append(f"{where}: needs an \"id\"")
            continue
        where = f"emulators.json \"{e['id']}\""
        if e["id"] in ids:
            problems.append(f"{where}: listed twice")
        ids.add(e["id"])
        for k in STRING_FIELDS:
            if k in e and not isinstance(e[k], str):
                problems.append(f"{where}: \"{k}\" must be text")
        for k in ["packages", "labels", "actions", "activities"]:
            if k in e and not (isinstance(e[k], list) and all(isinstance(x, str) for x in e[k])):
                problems.append(f"{where}: \"{k}\" must be a list of text")
        for k in ["dual", "optIn", "clearTask"]:
            if k in e and not isinstance(e[k], bool):
                problems.append(f"{where}: \"{k}\" must be true or false")
        for k in ["extras", "boolExtras", "arrayExtras"]:
            if k in e and not isinstance(e[k], dict):
                problems.append(f"{where}: \"{k}\" must be an object")
        if not e.get("packages"):
            problems.append(f"{where}: needs at least one package")

    systems = data["systems.json"]
    folders = set()
    if not isinstance(systems, list):
        problems.append("systems.json: must be a list")
        systems = []
    for i, s in enumerate(systems):
        if not isinstance(s, dict) or not isinstance(s.get("folder"), str) or not s["folder"].strip():
            problems.append(f"systems.json entry {i + 1}: needs a \"folder\"")
            continue
        where = f"systems.json \"{s['folder']}\""
        if s["folder"] in folders:
            problems.append(f"{where}: listed twice")
        folders.add(s["folder"])
        for k in ["ra", "cores", "standalones"]:
            if k in s and not (isinstance(s[k], list) and all(isinstance(x, str) for x in s[k])):
                problems.append(f"{where}: \"{k}\" must be a list of text")
        for emu in ([s["standalone"]] if s.get("standalone") else []) + list(s.get("standalones") or []):
            if isinstance(emu, str) and emu not in ids:
                problems.append(f"{where}: emulator \"{emu}\" isn't in emulators.json")

    for name in ["cores.json", "folder_aliases.json"]:
        o = data[name]
        if not isinstance(o, dict):
            problems.append(f"{name}: must be an object")
            continue
        for k, v in o.items():
            if not (isinstance(v, list) and all(isinstance(x, str) for x in v)):
                problems.append(f"{name} \"{k}\": must be a list of text")

    # The app refuses a download that has lost more than a fifth of the entries it already has, so catch it here.
    if previous and os.path.isdir(previous):
        for name, key in [("emulators.json", "id"), ("systems.json", "folder"), ("cores.json", None),
                          ("folder_aliases.json", None)]:
            try:
                old = load(previous, name)
            except Exception:
                continue
            new = data[name]
            old_keys = {x.get(key) for x in old} if key else set(old)
            new_keys = {x.get(key) for x in new if isinstance(x, dict)} if key else set(new)
            if old_keys and len(old_keys & new_keys) * 10 < len(old_keys) * 8:
                problems.append(f"{name}: lost more than a fifth of its entries since the last publish")
    return problems


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("folder")
    ap.add_argument("--previous")
    a = ap.parse_args()
    problems = check(a.folder, a.previous)
    if problems:
        print("The setups were not published:")
        for p in problems:
            print("  - " + p)
        sys.exit(1)
    print("All setup files look right.")


if __name__ == "__main__":
    main()
