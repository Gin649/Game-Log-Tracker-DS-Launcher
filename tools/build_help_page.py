#!/usr/bin/env python3
"""Builds the web version of the Help guide (docs/user-guide.html) from the app's own files.

The words are in app/src/main/assets/www/js/help-content.js and the look in css/help.css, the same files the app's
Help window uses, so after changing the guide just run this again:

    python3 tools/build_help_page.py

The page goes in docs/ with its pictures beside it (docs/help/img, copied from the app), which is what GitHub Pages
serves. It also writes docs/help-guide.json, the same words as data, which the app's Help fetches to stay up to date.
"""
import base64
import json
import subprocess
import shutil
import pathlib
import re

ROOT = pathlib.Path(__file__).resolve().parent.parent
WWW = ROOT / "app/src/main/assets/www"
OUT = ROOT / "docs/user-guide.html"


GOOGLE_FONTS = "@import url('https://fonts.googleapis.com/css2?family=Space+Mono:wght@400;700&family=Inter:wght@400;500;600;700&family=Metal+Mania&family=Rubik+Distressed&family=Comic+Neue:wght@700&family=Pixelify+Sans:wght@400;500;600;700&family=Nunito:wght@400;600;700;800&family=Exo+2:wght@400;600;700&family=Open+Sans:wght@400;600;700&display=swap');"


def theme_css():
    """The fonts, the default colours (:root) and the three other themes, taken from the app's stylesheet."""
    css = (WWW / "css/style.css").read_text(encoding="utf-8")
    fonts = GOOGLE_FONTS  # the web guide loads them from Google; the app has its own copies (fonts/)
    root = re.search(r":root\{.*?\n  \}", css, re.S).group(0)
    themes = re.findall(r'html\[data-theme="(?:nintendo|playstation|xbox)"\]\{[^}]*\}', css)
    return "\n".join([fonts, root] + themes)


def main():
    logo = base64.b64encode((WWW / "logos/app.webp").read_bytes()).decode("ascii")
    help_css = (WWW / "css/help.css").read_text(encoding="utf-8")
    content_js = (WWW / "js/help-content.js").read_text(encoding="utf-8")
    help_js = (WWW / "js/help.js").read_text(encoding="utf-8")

    page = f"""<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Game Log Tracker: Instruction Booklet</title>
<meta name="description" content="User guide for Game Log Tracker, the RetroAchievements launcher for Android handhelds: setup, controller shortcuts, adding games, emulators, ROM hacks, backups and more.">
<link rel="canonical" href="https://gin649.github.io/Game-Log-Tracker-DS-Launcher/user-guide.html">
<meta property="og:type" content="website">
<meta property="og:title" content="Game Log Tracker: Instruction Booklet">
<meta property="og:description" content="User guide for Game Log Tracker, the RetroAchievements launcher for Android handhelds: setup, controller shortcuts, adding games, emulators, ROM hacks, backups and more.">
<meta property="og:url" content="https://gin649.github.io/Game-Log-Tracker-DS-Launcher/user-guide.html">
<meta property="og:image" content="https://gin649.github.io/Game-Log-Tracker-DS-Launcher/share.jpg">
<meta name="twitter:card" content="summary_large_image">
<link rel="icon" href="data:image/webp;base64,{logo}">
<style>
{theme_css()}
html,body{{margin:0;padding:0;background:var(--bg);color:var(--text);font-family:var(--font-ui);--status-h:0px;}}
body{{background-image:radial-gradient(circle at 20% 0%, rgba(var(--gold-rgb),0.07), transparent 40%),radial-gradient(circle at 80% 100%, rgba(var(--teal-rgb),0.06), transparent 40%);background-attachment:fixed;min-height:100vh;}}
*{{box-sizing:border-box;}}
{help_css}
.web-foot{{max-width:760px;margin:0 auto;padding:0 14px 48px;text-align:center;color:var(--muted);font-size:14px;}}
.web-foot a{{color:var(--gold);}}
.web-themes{{display:flex;flex-wrap:wrap;justify-content:center;gap:8px;margin:0 0 14px;}}
.web-themes button{{background:var(--panel);color:var(--text);border:1px solid var(--border);border-radius:999px;padding:6px 14px;font:inherit;font-size:13px;cursor:pointer;}}
.web-themes button.on{{background:var(--gold);color:var(--on-gold);border-color:var(--gold);}}
</style>
</head>
<body>
<div id="guide"></div>
<footer class="web-foot">
  <div class="web-themes" aria-label="Theme">
    <button data-t="retro" class="on">Retro</button><button data-t="nintendo">Nintendo</button><button data-t="playstation">Playstation</button><button data-t="xbox">Xbox</button>
  </div>
  <p><a href="https://gin649.github.io/Game-Log-Tracker-DS-Launcher/">Game Log Tracker home page</a>
  · <a href="https://github.com/Gin649/Game-Log-Tracker-DS-Launcher/releases" target="_blank" rel="noopener">Download the launcher</a>
  · <a href="https://discord.gg/Ebe4EVKQFR" target="_blank" rel="noopener">Community Discord</a></p>
</footer>
<script>
{content_js}
</script>
<script>
{help_js}
</script>
<script>
HelpBook.render(document.getElementById('guide'), {{ logo: 'data:image/webp;base64,{logo}' }});
document.querySelectorAll('.web-themes button').forEach(b => b.addEventListener('click', () => {{
  if(b.dataset.t === 'retro') document.documentElement.removeAttribute('data-theme');
  else document.documentElement.setAttribute('data-theme', b.dataset.t);
  document.querySelectorAll('.web-themes button').forEach(x => x.classList.toggle('on', x === b));
}}));
</script>
</body>
</html>
"""
    OUT.parent.mkdir(parents=True, exist_ok=True)
    img_out = OUT.parent / "help/img"
    if img_out.exists():
        shutil.rmtree(img_out)
    shutil.copytree(WWW / "help/img", img_out)
    OUT.write_text(page, encoding="utf-8")
    print(f"Wrote {OUT.relative_to(ROOT)} ({len(page) // 1024} KB)")

    # The same words as data, for the app: its Help fetches this file so it shows the latest guide without an app
    # update (see "The latest guide from the web" in help.js). Node reads help-content.js the way a browser would.
    guide = subprocess.run(
        ["node", "-e", "global.window={};require('vm').runInThisContext(require('fs').readFileSync(process.argv[1],'utf8'));"
                       "process.stdout.write(JSON.stringify(window.HELP_GUIDE))", str(WWW / "js/help-content.js")],
        check=True, capture_output=True, text=True).stdout
    data = json.loads(guide)
    out_json = OUT.parent / "help-guide.json"
    out_json.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"Wrote {out_json.relative_to(ROOT)} ({out_json.stat().st_size // 1024} KB, {len(data['chapters'])} chapters)")


if __name__ == "__main__":
    main()
