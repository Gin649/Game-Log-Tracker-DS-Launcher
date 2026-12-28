// Native Android ports of a game (recompiled or reimplemented), offered in the game profile.
// The list of ports is ports.json. Downloading, checking and installing are done by the app (ThorBridge port*).

// The list lives in the app's GitHub repo (data/ports.json), so a port can be added without a new release. The daily
// Ports check updates it at about 09:17 UTC (4:17 AM in Toronto). The app keeps the last copy it downloaded and looks
// for a newer one:
//  - the first time it starts after that day's check (or when its copy is more than six hours old), and
//  - each time the Ports tab or a game's ports are opened, by asking GitHub whether the list changed. GitHub answers
//    "no change" without sending the list again, so this costs almost nothing.
// With no copy at all it falls back to the one bundled in the app.
const PORTS_URL = 'https://raw.githubusercontent.com/Gin649/Game-Log-Tracker-DS-Launcher/main/data/ports.json';
const PORTS_CACHE_KEY = 'ports-catalog:v2'; // v2: entries can carry "ra" (the port has RetroAchievements)
const PORTS_CHECKED_KEY = 'ports-catalog:checked'; // when GitHub last said the copy is still current
const PORTS_MAX_AGE = 6 * 60 * 60 * 1000;
const PORTS_DAILY_DONE_UTC = 10; // the daily check is done by 10:00 UTC
const PORTS_ASK_EVERY = 2 * 60 * 1000; // asking GitHub at most every two minutes

let portsCatalog = null;
let portsLoading = null;
let portsHash = '';      // what the list we have looks like, to tell whether GitHub's copy changed
let portsAskedAt = 0;

// When the last daily check finished: today at 10:00 UTC, or yesterday's if it isn't 10:00 UTC yet.
function portsLastDailyCheck(){
  const d = new Date();
  const t = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), PORTS_DAILY_DONE_UTC);
  return t <= Date.now() ? t : t - 86400000;
}
function portsCopyIsDue(ts){
  ts = ts || 0;
  return Date.now() - ts > PORTS_MAX_AGE || ts < portsLastDailyCheck();
}

// A short fingerprint of the list's text (FNV-1a), so a list that hasn't changed isn't saved or drawn again.
function portsTextHash(text){
  let h = 0x811c9dc5;
  for(let i = 0; i < text.length; i++){ h ^= text.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(16) + ':' + text.length;
}

// GitHub's list. "no-cache" lets the WebView ask GitHub whether its stored copy is still current, so an unchanged
// list comes back without being downloaded again. Returns { list, hash } or null.
async function fetchRemotePorts(){
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 8000);
  try{
    const r = await fetch(PORTS_URL, { signal: ctl.signal, cache: 'no-cache' });
    if(!r.ok) return null;
    const text = await r.text();
    const list = (JSON.parse(text).ports) || [];
    return Array.isArray(list) && list.length ? { list, hash: portsTextHash(text) } : null;
  }catch(e){ return null; }
  finally{ clearTimeout(t); }
}

// Some ports were listed twice (their repo had been renamed) and are one entry now, with the other copy's id in "was".
// When this device saved something under one of those ids (time played, a ROM set up for it, the app it installed) and
// nothing under the entry's own id, the port keeps its old id here, so all of that is still found.
function portsWithOldIds(list){
  const b = window.ThorBridge;
  if(!b) return list;
  const used = (id, p) => {
    try{ if(typeof b.portPlaytime === 'function' && Number(b.portPlaytime(id)) > 0) return true; }catch(e){}
    try{ if(typeof b.portRomInfo === 'function' && b.portRomInfo(id)) return true; }catch(e){}
    // with a package in the list, the app is recognised whichever id it was installed under
    try{ return !p.package && !!JSON.parse(b.portState(id, '', '')).installed; }catch(e){ return false; }
  };
  return list.map(p => {
    if(!Array.isArray(p.was) || !p.was.length || used(p.id, p)) return p;
    const old = p.was.find(id => used(id, p));
    return old ? Object.assign({}, p, { id: old, was: [p.id].concat(p.was.filter(id => id !== old)) }) : p;
  });
}
// A port's id and the ones it had as a second copy.
function portIds(p){
  return [p.id].concat(p.was || []);
}

async function savePortsCopy(list, hash){
  try{ await window.storage.set(PORTS_CACHE_KEY, JSON.stringify({ ts: Date.now(), hash, ports: list }), false); }catch(e){}
}

// Asks GitHub whether the list changed and, when it did, takes the new one and tells the page ("ports-updated").
// Quietly does nothing while offline, and asks at most every two minutes.
async function refreshPortsIfChanged(force){
  if(!force && Date.now() - portsAskedAt < PORTS_ASK_EVERY) return false;
  portsAskedAt = Date.now();
  const got = await fetchRemotePorts();
  if(!got) return false;
  if(got.hash === portsHash){
    // same list: only note that it was checked, so the next start doesn't look again. The time is kept on its own, as
    // the list is half a megabyte and there is nothing new in it to save.
    try{ await window.storage.set(PORTS_CHECKED_KEY, JSON.stringify({ ts: Date.now() }), false); }catch(e){}
    return false;
  }
  portsCatalog = portsWithOldIds(got.list);
  portsHash = got.hash;
  savePortsCopy(got.list, got.hash);
  try{ window.dispatchEvent(new CustomEvent('ports-updated')); }catch(e){}
  return true;
}

async function loadPortsCatalog(){
  if(portsCatalog){
    // left open across the morning's daily check (or for hours): look for the new list in the background
    if(portsCopyIsDue(portsAskedAt || 0) && Date.now() - portsAskedAt > PORTS_ASK_EVERY) refreshPortsIfChanged();
    return portsCatalog;
  }
  if(portsLoading) return portsLoading;
  portsLoading = (async () => {
    let saved = null;
    try{
      const r = await window.storage.get(PORTS_CACHE_KEY, false);
      if(r && r.value) saved = JSON.parse(r.value);
      const c = saved ? await window.storage.get(PORTS_CHECKED_KEY, false) : null;
      if(c && c.value) saved.ts = Math.max(saved.ts || 0, JSON.parse(c.value).ts || 0);
    }catch(e){}

    let list = saved && Array.isArray(saved.ports) && saved.ports.length ? saved.ports : null;
    if(list){
      portsHash = saved.hash || '';
      portsAskedAt = saved.ts || 0;
      // Show what we have now and look for a newer list in the background.
      if(portsCopyIsDue(saved.ts)) refreshPortsIfChanged(true);
    }else{
      const got = await fetchRemotePorts();
      portsAskedAt = Date.now();
      if(got){ list = got.list; portsHash = got.hash; savePortsCopy(got.list, got.hash); }
    }
    if(!list){
      try{ list = ((await (await fetch('./ports.json')).json()).ports) || []; }catch(e){ list = []; }
    }
    if(!portsCatalog) portsCatalog = portsWithOldIds(list); // a newer list may already have come in while this ran
    return portsCatalog;
  })();
  return portsLoading;
}

// "The Legend of Zelda: Majora's Mask" and "Legend of Zelda, The - Majora's Mask (USA)" compare equal.
function portTitleKey(t){
  return foldText(String(t || ''))
    .replace(/\([^)]*\)|\[[^\]]*\]/g, ' ')
    .replace(/&/g, ' and ')
    .replace(/,\s*the\b/g, ' ')
    .replace(/^\s*the\s+/, '')
    .replace(/[^a-z0-9]+/g, '');
}

async function portsForGame(title){
  if(isHackTitle(title)) return [];
  const key = portTitleKey(title);
  if(key.length < 3) return [];
  const list = await loadPortsCatalog();
  return list.filter(p => (p.games || []).some(g => portTitleKey(g) === key));
}

// Ports belong to one system's version of a game: RetroAchievements keeps a separate set for each (Ocarina of Time on
// N64 and on 3DS), so a port of the N64 game goes with the N64 entry, never the 3DS one. These match a ports.json
// console id to the console names games are saved under (RA's names, and the names of games added by hand).
const PORT_CONSOLE_RE = {
  nes: /^(nes|famicom|nintendo entertainment system)\b/i, snes: /\bsnes\b|super nintendo|super famicom/i,
  n64: /^(nintendo 64|n64)$/i, gb: /^game ?boy$/i, gbc: /game ?boy colou?r/i, gba: /game ?boy advance|^gba$/i,
  ds: /^(nintendo )?ds$/i, nds: /^(nintendo )?ds$/i, '3ds': /3ds/i, gcn: /gamecube/i, gamecube: /gamecube/i,
  wii: /^(nintendo )?wii$/i, wiiu: /wii ?u/i, switch: /^(nintendo )?switch$/i, switch2: /switch ?2/i,
  ps1: /^(playstation|ps1|psx|psone)$/i, psx: /^(playstation|ps1|psx|psone)$/i, ps2: /playstation 2|^ps2$/i,
  ps3: /playstation 3|^ps3$/i, ps4: /playstation 4|^ps4$/i, ps5: /playstation 5|^ps5$/i,
  psp: /playstation portable|^psp$/i, psvita: /vita/i, xbox: /^xbox$/i, xbox360: /xbox ?360/i, xboxone: /xbox one/i,
  xboxseries: /xbox series/i, genesis: /genesis|mega ?drive/i, megadrive: /genesis|mega ?drive/i, saturn: /saturn/i,
  dreamcast: /dreamcast/i, sms: /master system/i, gg: /game gear/i, '32x': /32x/i, segacd: /sega cd|mega-?cd/i,
  arcade: /arcade/i, pce: /pc engine|turbografx/i, amiga: /amiga/i, neogeopocketcolor: /neo ?geo pocket/i,
  pc: /^(pc|windows|dos|ms-dos|linux|mac)\b(?! engine)|pc \(|windows/i, dos: /^(pc|windows|dos|ms-dos)\b(?! engine)|windows/i,
  mobile: /android|mobile|^ios$/i,
};
// Does this port fit a game saved under this console name? A port whose system isn't known fits any.
function portConsoleMatches(p, consoleName){
  const known = (p.consoles || []).filter(c => PORT_CONSOLE_RE[c]);
  if(!known.length || !consoleName) return true;
  return known.some(c => PORT_CONSOLE_RE[c].test(String(consoleName).trim()));
}
// Your game a port goes with: same title and same system, from a list of entries. The port's first title is tried
// first: the ones after it can be the title it was listed under before it was corrected, which a game added back then
// still has.
function portOwnedGame(p, games){
  const keys = (p.games || []).map(portTitleKey).filter(k => k.length >= 3);
  const fits = (games || []).filter(g => keys.includes(portTitleKey(g.Title)) && portConsoleMatches(p, g.ConsoleName));
  for(const k of keys){
    const hit = fits.find(g => portTitleKey(g.Title) === k);
    if(hit) return hit;
  }
  return null;
}

// A port that needs more than this device has (CPU type, Android version, Vulkan) is not offered at all.
let portDeviceInfo = null;
function portRunsHere(p){
  const r = p.requirements;
  if(!r) return true;
  if(!portDeviceInfo){
    try{ portDeviceInfo = JSON.parse(window.ThorBridge.portDevice()); }catch(e){ return true; }
  }
  const d = portDeviceInfo;
  if(r.abi && r.abi.length && d.abis && d.abis.length && !r.abi.some(a => d.abis.indexOf(a) >= 0)) return false;
  if(r.min_sdk && d.sdk && d.sdk < r.min_sdk) return false;
  if(r.vulkan && d.vulkan === false) return false;
  return true;
}

// "New port for your game" in a game's profile. A port counts as new for 7 days after it was added to the ports list
// (the same rule as the Ports tab's New badge), and once you've opened the section it isn't shown again for that port.
const PORT_NEW_SEEN_KEY = 'ports-new-seen';
function portIsNewForProfile(p){
  if(typeof portIsNew === 'function') return portIsNew(p);
  if(!p.added) return false;
  const t = Date.parse(p.added + 'T00:00:00Z');
  return !isNaN(t) && Date.now() - t < 7 * 86400000;
}
function portNewSeenList(){
  try{ return JSON.parse(localStorage.getItem(PORT_NEW_SEEN_KEY) || '{}') || {}; }catch(e){ return {}; }
}
function portNewSeen(id){
  return !!portNewSeenList()[id];
}
function markPortNewSeen(id){
  const seen = portNewSeenList();
  seen[id] = Date.now();
  // nothing stays in the list longer than a month, by then the port isn't new anyway
  const month = Date.now() - 30 * 86400000;
  Object.keys(seen).forEach(k => { if(seen[k] < month) delete seen[k]; });
  try{ localStorage.setItem(PORT_NEW_SEEN_KEY, JSON.stringify(seen)); }catch(e){}
}
// The little gold dot on a Library or Backlog game (tile, cart or list view) when a port with RetroAchievements came
// out for it in the last week. Same ports as the profile's NEW line. Opening the game clears its dot.
const NEW_PORT_DOT_SEEN_KEY = 'new-port-dot-seen';
let newPortIdx = null, newPortIdxOf = null, newPortIdxAt = 0;
// title key -> the new RA ports for it, worked out again at most once a minute (or when the list changes)
function newPortGameIndex(){
  const b = window.ThorBridge;
  if(!portsCatalog || !b || typeof b.portState !== 'function') return null;
  if(newPortIdx && newPortIdxOf === portsCatalog && Date.now() - newPortIdxAt < 60000) return newPortIdx;
  const m = new Map();
  portsCatalog.forEach(p => {
    if(!p.ra || p.gone || p.nobuild || !portIsNewForProfile(p) || portNewSeen(p.id) || !portRunsHere(p)) return;
    try{ if(JSON.parse(b.portState(p.id, p.name, p.package || '')).installed) return; }catch(e){}
    (p.games || []).forEach(t => {
      const k = portTitleKey(t);
      if(k.length < 3) return;
      if(!m.has(k)) m.set(k, []);
      m.get(k).push(p);
    });
  });
  newPortIdx = m;
  newPortIdxOf = portsCatalog;
  newPortIdxAt = Date.now();
  return m;
}
function newPortDotSeen(){
  try{ return JSON.parse(localStorage.getItem(NEW_PORT_DOT_SEEN_KEY) || '{}') || {}; }catch(e){ return {}; }
}
function newPortsForDot(g){
  if(!g || isHackTitle(g.Title)) return [];
  const idx = newPortGameIndex();
  if(!idx || !idx.size) return [];
  const ports = idx.get(portTitleKey(g.Title));
  if(!ports) return [];
  const seen = newPortDotSeen();
  return ports.filter(p => portConsoleMatches(p, g.ConsoleName) && !seen[String(g.GameID) + ':' + p.id]);
}
function newPortDotHtml(g){
  return newPortsForDot(g).length ? '<span class="np-dot" title="New port" aria-label="New port for this game"></span>' : '';
}
// Opening the game's profile clears its dot (the profile's own NEW line stays until its section is opened).
function clearNewPortDot(gameId){
  const g = (typeof libraryData !== 'undefined' ? libraryData : []).find(x => String(x.GameID) === String(gameId));
  const ports = newPortsForDot(g);
  if(!ports.length) return;
  const seen = newPortDotSeen();
  ports.forEach(p => { seen[String(g.GameID) + ':' + p.id] = Date.now(); });
  const month = Date.now() - 30 * 86400000;
  Object.keys(seen).forEach(k => { if(seen[k] < month) delete seen[k]; });
  try{ localStorage.setItem(NEW_PORT_DOT_SEEN_KEY, JSON.stringify(seen)); }catch(e){}
  document.querySelectorAll('[data-game-id="' + CSS.escape(String(gameId)) + '"] .np-dot').forEach(el => el.remove());
}
// The ports list loads after the first drawing of the lists, so once it's in, draw them again if any game has a dot.
(function(){
  const b = window.ThorBridge;
  if(!b || typeof b.portState !== 'function') return;
  setTimeout(async () => {
    try{ await loadPortsCatalog(); }catch(e){ return; }
    const idx = newPortGameIndex();
    if(idx && idx.size && typeof renderLibraryViews === 'function') renderLibraryViews();
  }, 2500);
})();

// "Dec 8" from the ports list's "2026-12-08"
function portAddedLabel(added){
  const t = Date.parse(String(added) + 'T00:00:00Z');
  if(isNaN(t)) return 'this week';
  return new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' });
}

function thorWirePorts(card, title, consoleName){
  const host = card.querySelector('#modal-port');
  if(!host || !window.ThorBridge || typeof window.ThorBridge.portState !== 'function') return;
  refreshPortsIfChanged(); // a change shows the next time a game is opened
  portsForGame(title).then(async ports => {
    ports = ports.filter(portRunsHere);
    // this version's ports first; ports of the game on other systems come after, under "Port of the N64 version"
    ports.forEach(q => { q._other = !portConsoleMatches(q, consoleName); });
    ports.sort((a, b) => (a._other ? 1 : 0) - (b._other ? 1 : 0));
    // Installed ports always show. The others show only when they really have an Android build; that check runs
    // in the background and takes a moment.
    const isInstalled = q => {
      try{ return !!JSON.parse(window.ThorBridge.portState(q.id, q.name, q.package || '')).installed; }catch(e){ return false; }
    };
    if(typeof window.ThorBridge.portAvailable === 'function'){
      const verdict = await Promise.all(ports.map(async q => {
        if(isInstalled(q)) return true;
        if(q.gone) return false; // its repo was removed: only someone who installed it still sees it
        for(let i = 0; i < 20; i++){
          if(!card.isConnected) return false;
          let a = 'unknown';
          try{ a = window.ThorBridge.portAvailable(q.repo, q.pattern || ''); }catch(e){}
          if(a === 'yes') return true;
          if(a === 'no' || a === 'unknown') return false;
          await new Promise(r => setTimeout(r, 600));
        }
        return false;
      }));
      ports = ports.filter((q, i) => verdict[i]);
    }
    if(!ports.length || !card.isConnected) return;
    // The ports sit in their own section, closed until you open it, so the Download and Play port buttons are never
    // right under the game's own Play button where they could be tapped by mistake.
    const installedCount = ports.filter(isInstalled).length;
    const working = ports.some(q => { try{ return JSON.parse(window.ThorBridge.portState(q.id, q.name, q.package || '')).state === 'working'; }catch(e){ return false; } });
    // A port with RetroAchievements that came out for this game in the last week gets a NEW line under Play and a
    // NEW pill on the section. Both go once you open the section (or after the week).
    const fresh = ports.filter(q => q.ra && !q._other && portIsNewForProfile(q) && !portNewSeen(q.id) && !isInstalled(q));
    const newLine = fresh.length
      ? `<div class="gd-port-newline"><span class="gd-port-newpill">NEW</span><span>An Android port of this game with RetroAchievements came out ${esc(portAddedLabel(fresh[0].added))}.</span><button class="gd-port-newlink" type="button">See port ↓</button></div>`
      : '';
    host.innerHTML = `${newLine}<button class="btn-view-achievements gd-ports-toggle" type="button"><span class="arrow">▸</span> Android Ports Available${ports.length > 1 ? ' (' + ports.length + ')' : ''}${installedCount ? ' · ' + installedCount + ' installed' : ''}${fresh.length ? ' <span class="gd-port-newpill">NEW</span>' : ''}</button><div class="gd-ports-body" style="display:none;"></div>`;
    const toggle = host.querySelector('.gd-ports-toggle');
    const body = host.querySelector('.gd-ports-body');
    toggle.addEventListener('click', () => {
      const open = body.style.display === 'none';
      body.style.display = open ? 'block' : 'none';
      toggle.classList.toggle('open', open);
      if(open && fresh.length){
        fresh.forEach(q => markPortNewSeen(q.id));
        const line = host.querySelector('.gd-port-newline');
        if(line) line.remove();
        const pill = toggle.querySelector('.gd-port-newpill');
        if(pill) pill.remove();
      }
    });
    const seeLink = host.querySelector('.gd-port-newlink');
    if(seeLink) seeLink.addEventListener('click', () => {
      if(body.style.display === 'none') toggle.click();
      try{ toggle.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }catch(e){}
    });
    if(ports.length > 1) body.innerHTML = '<div class="gd-port-multi">Multiple Android ports available</div>';
    let lastHint = '';
    ports.forEach((p, i) => {
      if(p._other){
        const sys = typeof portConsoleLabel === 'function' ? portConsoleLabel(p) : String((p.consoles || [])[0] || '').toUpperCase();
        if(sys !== lastHint){
          lastHint = sys;
          const h = document.createElement('div');
          h.className = 'gd-port-multi gd-port-other';
          h.textContent = 'Port of the ' + sys + ' version';
          body.appendChild(h);
        }
      }
      wirePort(card, body, p, ports.length > 1, i === 0 && !p._other, title, consoleName, i === ports.length - 1, !p._other);
    });
    if(working) toggle.click(); // a download is running: show it
  });
}

// own: the port is for this profile's system. A port of another system's version (own false) keeps its playtime and
// Backlog entry with that version's game, not this one.
function wirePort(card, host, p, several, first, title, consoleName, last, own){
  if(own === undefined) own = true;
  const b = window.ThorBridge;
  const esc = t => String(t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const tag = ' (' + esc(String(p.repo || p.name).split('/').pop()) + ')'; // the project's own name (Ghostship, sm64coopdx), shown for one port too
  const box = document.createElement('div');
  box.className = 'gd-port';
  // Set up ROM: a ROM button beside each port's Play, opening a drop-down (see wirePortRom)
  const romBtnHtml = `<button class="btn-emu gd-port-rom-btn" type="button" aria-expanded="false" aria-label="ROM for this port"><span class="gd-rom-dot" aria-hidden="true"></span><span class="gd-rom-label">ROM</span></button>`;
  box.innerHTML = `<div class="play-row"><button class="btn-view-achievements btn-play-thor gd-port-btn"></button>${romBtnHtml}</div>
    <button class="btn-view-achievements gd-port-update" style="display:none;"></button>
    <div class="gd-rom-drop" style="display:none;"></div>
    <div class="thor-play-msg gd-port-msg" style="display:none;"></div>
    ${portRaLineHtml(p)}
    ${last ? '<div class="gd-port-note">A native Android version of this game. It needs your own copy of the game.</div>' : ''}`;
  host.appendChild(box);
  const btn = box.querySelector('.gd-port-btn');
  const msg = box.querySelector('.gd-port-msg');
  const updBtn = box.querySelector('.gd-port-update');
  let updChecked = false;
  let timer = null;
  let waited = 0;

  const say = (text, error) => {
    msg.style.display = text ? 'block' : 'none';
    msg.classList.toggle('error', !!error);
    msg.textContent = text || '';
  };

  const read = () => {
    try{ return JSON.parse(b.portState(p.id, p.name, p.package || '')); }catch(e){ return { installed: false, state: 'idle' }; }
  };

  // An installed port is checked once for a newer build (looked up in the background, remembered for six hours).
  const checkUpdate = async () => {
    if(updChecked || typeof b.portUpdate !== 'function' || !p.repo) return;
    updChecked = true;
    for(let i = 0; i < 25; i++){
      if(!card.isConnected) return;
      let r = { status: 'unknown' };
      try{ r = JSON.parse(b.portUpdate(p.id, p.name, p.package || '', p.repo, p.pattern || '')); }catch(e){}
      if(r.status === 'yes'){
        updBtn.textContent = 'Update available' + (r.tag ? ' (' + r.tag + ')' : '') + '. Tap to update';
        updBtn.style.display = '';
        return;
      }
      if(r.status !== 'checking') return;
      await new Promise(res => setTimeout(res, 700));
    }
  };
  updBtn.addEventListener('click', () => {
    try{ b.portGet(p.id, p.repo, p.pattern || '', p.zip || ''); }catch(e){ say('Could not start the download.', true); return; }
    updBtn.style.display = 'none';
    updChecked = false; // checked again once this finishes
    render();
    start();
  });

  let gotHere = false; // Download was pressed in this profile: once installed, the game goes into the Backlog if needed
  const render = () => {
    const s = read();
    portRomTidy(p, s);
    if(s.state === 'working'){
      btn.disabled = true;
      btn.innerHTML = s.installed ? 'Updating the port…' : 'Getting the port…';
      updBtn.style.display = 'none';
      say((s.message || 'Working…') + (s.percent >= 0 && s.percent < 100 ? ' ' + s.percent + '%' : ''), false);
      return;
    }
    if(s.installed){
      btn.disabled = false;
      btn.innerHTML = '<span class="arrow">▶</span> Play installed Android port' + tag;
      btn.dataset.mode = 'play';
      if(gotHere){
        gotHere = false;
        if(typeof portEnsureEntry === 'function') portEnsureEntry(p, own ? card.dataset.gameId : null).catch(() => {});
      }
      // Play on the Ports tab opened this profile to start this port: start it once, now that it is ready
      const auto = window.portAutoPlay;
      if(auto && auto.id === p.id && Date.now() < auto.until){
        window.portAutoPlay = null;
        const toggle = card.querySelector('.gd-ports-toggle');
        if(toggle && !toggle.classList.contains('open')) toggle.click();
        setTimeout(() => btn.click(), 300);
      }
      if(s.state === 'ready') say('');
      else if(s.state === 'error') say(s.message || 'Could not update the port.', true);
      stop();
      checkUpdate();
      return;
    }
    btn.disabled = false;
    btn.dataset.mode = 'get';
    btn.innerHTML = s.state === 'error' ? 'Try again' + tag : (several ? 'Download and Install' : 'Download and Install the Android Port') + tag;
    if(s.state === 'error') say(s.message || 'Could not get the port.', true);
    else if(s.state === 'ready'){
      say(s.message || '', false);
      waited++;
      if(waited > 180) stop();
      return;
    }
    else say('');
    if(s.state !== 'ready') stop();
  };

  const start = () => {
    if(timer) return;
    waited = 0;
    timer = setInterval(() => { if(!card.isConnected){ stop(); return; } render(); }, 1000);
  };
  const stop = () => { if(timer){ clearInterval(timer); timer = null; } };

  btn.addEventListener('click', () => {
    if(btn.dataset.mode === 'play'){
      let res;
      // with its console, so the top screen can show that console's boot card (Ports.java)
      const portConsole = Array.isArray(p.consoles) && p.consoles.length ? String(p.consoles[0]) : '';
      try{ res = JSON.parse(typeof b.portPlayOn === 'function' ? b.portPlayOn(p.id, p.name, p.package || '', portConsole) : b.portPlay(p.id, p.name, p.package || '')); }catch(e){ res = { ok: false, message: 'Could not open the port.' }; }
      say(res.message || '', !res.ok);
      if(res.ok){
        if(own) portSessionStarted(card, p, card.dataset.gameId);
        else if(typeof portEnsureEntry === 'function'){
          // another system's port: its time and the move to the Library go to that version's game
          portEnsureEntry(p, null).then(id => { if(id != null) portSessionStarted(null, p, id); }).catch(() => {});
        }
      }
      return;
    }
    try{ b.portGet(p.id, p.repo, p.pattern || '', p.zip || ''); }catch(e){ say('Could not start the download.', true); return; }
    gotHere = true;
    render();
    start();
  });

  wirePortRom(box, card, p, title, consoleName);

  render();
  const s0 = read();
  if(s0.state === 'working' || s0.state === 'ready') start();
}


// "RetroAchievements: yes (casual only)" or "No RetroAchievements" under a port, so you can choose between the port
// and the original game. Ports can only unlock in casual (RetroAchievements' rule for ports), so in hardcore view it
// says your new unlocks won't count toward hardcore.
// Set up ROM. Ports can't open .zip or .chd files and need the exact version of the game, so the ROM button opens a
// drop-down that makes the plain file in the Roms for Ports folder (the app's data folder when other apps can reach
// it, otherwise Downloads) and checks it against the versions the ports list gives for the port ("rom" in
// ports.json: "file" and "versions"). Closed, the button only shows a gold dot until it's done, then a tick.
// The set-up ROM copy goes when its port is uninstalled. The app only knows the port was there by having seen it
// installed, so that's remembered per port; a ROM set up before the port is installed is left alone.
function portRomTidy(p, s){
  const b = window.ThorBridge;
  if(!b || typeof b.portRomInfo !== 'function' || !s || s.state === 'working') return;
  const key = 'port-seen-installed:' + p.id;
  try{
    if(s.installed){ if(!localStorage.getItem(key)) localStorage.setItem(key, '1'); return; }
    if(!localStorage.getItem(key)) return;
    localStorage.removeItem(key);
    if(b.portRomInfo(p.id)) b.portRomRemove(p.id);
  }catch(e){}
}

function wirePortRom(box, card, p, title, consoleName){
  const b = window.ThorBridge;
  const btn = box.querySelector('.gd-port-rom-btn');
  const drop = box.querySelector('.gd-rom-drop');
  if(!btn || !drop || !b || typeof b.portRomStart !== 'function') return;
  const esc = t => String(t == null ? '' : t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const shortPath = (x) => String(x || '').replace(/^\/storage\/emulated\/0\//, '');
  const mb = (n) => { n = Number(n) || 0; return n >= 1 << 30 ? (n / (1 << 30)).toFixed(1) + ' GB' : Math.max(1, Math.round(n / (1 << 20))) + ' MB'; };
  const spec = p.rom || null;
  const portName = String(p.name || 'the port');
  let job = null;   // the running job's id
  let wrong = '';   // the wrong-version message, until a new ROM is picked
  let error = '';
  let picked = null; // a ROM picked by hand: { path, name }

  const info = () => { try{ const raw = b.portRomInfo(p.id); return raw ? JSON.parse(raw) : null; }catch(e){ return null; } };
  const source = () => {
    if(picked) return picked;
    try{ const raw = b.portRomSource(title, consoleName); return raw ? JSON.parse(raw) : null; }catch(e){ return null; }
  };
  // Switch games are big and ports open them as they are, so there's nothing to unpack: the port is pointed at the
  // game's own file instead of making a second copy of it
  const asIs = (s) => !!(s && !spec && !p.delivery && /\.(nsp|xci|nup)$/i.test(s.path || s.name || ''));
  const folder = () => { try{ return b.portRomFolder(); }catch(e){ return ''; } };
  const needsLine = () => {
    if(!spec) return '';
    const vs = [...new Set((spec.versions || []).map(v => v.v).filter(Boolean))];
    const parts = [spec.file, vs.length ? vs.join(' or ') : ''].filter(Boolean);
    return parts.length ? `<p class="gd-rom-line">Needs: ${esc(parts.join(' · '))}</p>` : '';
  };

  function setButton(){
    const done = !!info() || (/switch/i.test(consoleName || '') && asIs(source()));
    btn.classList.toggle('done', done);
    btn.classList.toggle('todo', !done);
    btn.querySelector('.gd-rom-label').textContent = done ? 'ROM ✓' : 'ROM';
    btn.setAttribute('aria-label', done ? 'ROM is set up for this port' : 'Set up the ROM for this port');
  }

  function pickAnother(){
    if(!window.RomPick || typeof window.RomPick.open !== 'function') return;
    window.RomPick.open('one', {
      console: consoleName,
      title: 'Pick the ROM for ' + portName,
      onPick: (r) => {
        picked = { path: r.path, name: String(r.path).split('/').pop() };
        wrong = ''; error = '';
        if(asIs(picked)) draw(); else start();
      },
    });
  }

  function draw(){
    setButton();
    if(drop.style.display === 'none') return;
    const have = info();
    let html = '';
    if(job){
      html = `<div class="gd-rom-progress"><div class="gd-rom-ptop"><span class="gd-rom-phase">Starting…</span><span class="gd-rom-pct"></span></div>
        <div class="gd-rom-bar"><div></div></div><p class="gd-rom-line gd-rom-sub"></p></div>
        <div class="gd-rom-btns"><button type="button" class="gd-rom-cancel">Cancel</button></div>`;
    }else if(wrong){
      html = `<p class="gd-rom-line gd-rom-warn">${esc(wrong)}</p>
        <div class="gd-rom-btns"><button type="button" class="gd-rom-pick gold">Pick another ROM</button></div>`;
    }else if(have){
      html = `<p class="gd-rom-line gd-rom-ok">✓ ${esc(String(have.path).split('/').pop())}${have.version ? ' · ' + esc(have.version) : ''}</p>
        <p class="gd-rom-line">${esc(shortPath(String(have.path).replace(/\/[^/]*$/, '')))}</p>
        <div class="gd-rom-btns"><button type="button" class="gd-rom-remove">Remove the copy (${mb(have.size)})</button></div>`;
    }else{
      const src = source();
      const pcBtn = card.querySelector('.pc-get-btn');
      const copying = !!card.querySelector('.pc-progress');
      if(asIs(src)) html = `<p class="gd-rom-line gd-rom-ok">✓ ${esc(src.name)}${src.size ? ' · ' + mb(src.size) : ''}</p>
        <p class="gd-rom-line">Pick this file when the port asks for the game. It's in ${esc(shortPath(String(src.path).replace(/\/[^/]*$/, '')))}.</p>
        <div class="gd-rom-btns"><button type="button" class="gd-rom-pick">Pick another ROM</button></div>`;
      else if(!src && copying) html = `<p class="gd-rom-line">Copying from your PC. The progress is beside Play, at the top.</p>`;
      else html = needsLine()
        + (src ? `<p class="gd-rom-line">Your ROM: ${esc(src.name)}${src.size ? ' · ' + mb(src.size) : ''}</p>`
               : `<p class="gd-rom-line">No ROM for this game on this device.</p>`)
        + (error ? `<p class="gd-rom-line gd-rom-warn">${esc(error)}</p>` : '')
        + (src ? `<p class="gd-rom-line">Saves to: ${esc(shortPath(folder()))}</p>` : '')
        + `<div class="gd-rom-btns">${src ? '<button type="button" class="gd-rom-go gold-fill">Set up ROM</button>' : ''}`
        + (!src && pcBtn ? '<button type="button" class="gd-rom-pc teal">Get from PC</button>' : '')
        + `<button type="button" class="gd-rom-pick${src ? '' : ' gold'}">Pick another ROM</button></div>`;
    }
    drop.innerHTML = html;
    const on = (sel, fn) => { const el = drop.querySelector(sel); if(el) el.addEventListener('click', fn); };
    on('.gd-rom-go', start);
    on('.gd-rom-pick', pickAnother);
    on('.gd-rom-pc', () => { const pc = card.querySelector('.pc-get-btn'); if(pc) pc.click(); });
    on('.gd-rom-cancel', () => { try{ b.discPatchCancel(job); }catch(e){} });
    on('.gd-rom-remove', () => {
      let ok = false;
      try{ ok = b.portRomRemove(p.id); }catch(e){}
      if(!ok) error = "Couldn't remove the copy. It may be open in another app.";
      draw();
    });
  }

  function start(){
    if(job) return;
    const src = source();
    let r;
    try{
      r = JSON.parse(b.portRomStart(JSON.stringify(Object.assign({
        title: title, console: consoleName, port: p.id, portName: portName,
        romFile: spec && spec.file ? spec.file : '', versions: spec && spec.versions ? spec.versions : [],
        file: picked ? picked.path : '',
      }, p.delivery || {}))));
    }catch(e){ r = { ok: false, message: 'Could not start.' }; }
    if(!r.ok){ error = r.message || 'Could not start.'; draw(); return; }
    job = r.job;
    wrong = '';
    error = '';
    draw();
    const from = src ? src.name : '';
    const poll = () => {
      if(!card.isConnected){ job = null; return; }
      let st;
      try{ st = JSON.parse(b.discPatchStatus(job)); }catch(e){ st = { state: 'error', message: 'Lost contact with the app.' }; }
      if(st.state === 'running'){
        const pct = st.total > 0 ? Math.min(100, Math.round(st.done * 100 / st.total)) : -1;
        const ph = drop.querySelector('.gd-rom-phase');
        if(ph){
          ph.textContent = st.phase || 'Working';
          drop.querySelector('.gd-rom-pct').textContent = pct >= 0 ? pct + '%' : '';
          drop.querySelector('.gd-rom-bar div').style.width = (pct >= 0 ? pct : 5) + '%';
          drop.querySelector('.gd-rom-sub').textContent = from + (st.total > 0 ? ' · ' + mb(st.done) + ' of ' + mb(st.total) : '');
        }
        setTimeout(poll, 600);
        return;
      }
      job = null;
      picked = null;
      if(st.state === 'wrong') wrong = st.message || "This isn't a version the port works with.";
      else if(st.state !== 'done') error = st.message || 'Could not prepare the ROM.';
      draw();
    };
    setTimeout(poll, 400);
  }

  btn.addEventListener('click', () => {
    const open = drop.style.display === 'none';
    drop.style.display = open ? '' : 'none';
    btn.setAttribute('aria-expanded', open ? 'true' : 'false');
    btn.classList.toggle('open', open);
    if(open) draw();
  });
  // Get from PC found the game, is copying it, or is done
  card.addEventListener('pc-change', (e) => {
    if(!btn.isConnected || job) return;
    const path = e.detail && e.detail.path;
    if(path && !source()) picked = { path, name: String(path).split('/').pop() };
    draw();
  });
  setButton();
}

function portRaLineHtml(p){
  if(p.ra){
    const hc = typeof statsMode !== 'undefined' && statsMode === 'hardcore';
    return `<div class="gd-port-ra yes">RetroAchievements: yes, casual only${hc ? '. You’re in hardcore, so unlocks in this port won’t count toward hardcore.' : ''}</div>`;
  }
  return '<div class="gd-port-ra">No RetroAchievements in this port</div>';
}

// Port sessions: which game was played through a port, and when. Used for "Currently playing (Android port)", the
// PORT tag on recent unlocks made while a port ran, and showing a casual beat in hardcore view for games you played
// through a port. Kept on this device: [{ g: gameId, n: port name, s: start ms, e: last seen running ms }]
// Kept in the app's own storage, so backups and cloud sync carry it to a new install or another device.
const PORT_SESSIONS_KEY = 'port-sessions';
let portSessionsCache = null;
function portSessions(){
  return portSessionsCache || [];
}
function savePortSessions(list){
  portSessionsCache = list.slice(-300);
  if(typeof portSecMemo !== 'undefined') portSecMemo.clear();
  try{ window.storage.set(PORT_SESSIONS_KEY, JSON.stringify(portSessionsCache), false); }catch(e){}
}
(async () => {
  try{
    const r = await window.storage.get(PORT_SESSIONS_KEY, false);
    if(r && r.value) portSessionsCache = JSON.parse(r.value) || [];
  }catch(e){}
  if(!portSessionsCache) portSessionsCache = [];
  setTimeout(fillPortTime, 4000);
})();
// Once, after the update that brought it: the app looks up time played in ports over the last days that it never
// counted. It knows itself when it's done, and is asked again at the next start when it couldn't yet.
async function fillPortTime(){
  const b = window.ThorBridge;
  if(!b || typeof b.portTimeWanted !== 'function' || !portSessions().length) return;
  try{ if(!b.portTimeWanted()) return; }catch(e){ return; }
  let list = null;
  try{ list = await loadPortsCatalog(); }catch(e){}
  if(!list || !list.length) return; // which app a port is stands in the list
  const known = new Map(list.flatMap(p => portIds(p).map(id => [id, p.package || ''])));
  try{ b.fillPortTime(JSON.stringify(portSessions().map(x => ({ i: x.i || '', n: x.n || '', p: known.get(x.i) || '', s: x.s })))); }catch(e){}
}
function portSessionStarted(card, p, gameId){
  if(gameId == null || gameId === '') return;
  const now = Date.now();
  const list = portSessions();
  list.push({ g: String(gameId), i: p.id, r: !!p.ra, n: p.name || String(p.repo || '').split('/').pop(), s: now, e: now });
  savePortSessions(list);
  // the same start as Play: playtime, Now Playing, the live unlock check and moving it out of the Backlog
  const idv = /^-?\d+$/.test(String(gameId)) ? Number(gameId) : gameId;
  if(typeof thorStarted === 'function') thorStarted(card, idv);
  if(typeof thorSession !== 'undefined' && thorSession) thorSession.port = list[list.length - 1].n;
}
// The port session running now, if a port started from here is still open.
function portSessionNow(){
  let running = false;
  try{ running = !!(window.ThorBridge && window.ThorBridge.gameRunning()); }catch(e){}
  if(!running || typeof thorSession === 'undefined' || !thorSession || !thorSession.port) return null;
  return { gameId: thorSession.id, name: thorSession.port };
}
// Was this game ever played through a port on this device?
// Port sessions grouped by game, made again only when the session list changes. Award checks ask this for every game
// on each redraw (in hardcore view), and going through up to 300 sessions each time added up.
let portByGame = null, portByGameOf = null, portByGameLen = -1;
function portSessionsByGame(){
  const list = portSessions();
  if(portByGame && portByGameOf === list && portByGameLen === list.length) return portByGame;
  const m = new Map();
  list.forEach(x => {
    if(!m.has(x.g)) m.set(x.g, []);
    m.get(x.g).push(x);
  });
  portByGame = m;
  portByGameOf = list;
  portByGameLen = list.length;
  return m;
}
function portPlayedGame(gameId){
  return portSessionsByGame().has(String(gameId));
}
// Was a port of this game running when this unlock happened? (RetroAchievements doesn't say where an unlock came from.)
function portUnlockTag(gameId, when){
  const t = when instanceof Date ? when.getTime() : Number(when);
  if(!t) return null;
  const id = String(gameId);
  const hit = portSessions().find(x => x.g === id && t >= x.s - 60000 && t <= x.e + 180000);
  return hit ? hit.n : null;
}
// While a port runs, its session's end keeps moving.
setInterval(() => {
  const now = portSessionNow();
  if(!now) return;
  const list = portSessions();
  for(let i = list.length - 1; i >= 0; i--){
    if(list[i].g === String(now.gameId)){ list[i].e = Date.now(); savePortSessions(list); break; }
  }
}, 15000);

// Playtime with ports: a port with RetroAchievements reports to RA like an emulator, so RA's playtime already has it.
// A port without RA is counted here instead (Ports.play counts the time it is on screen), and that time is added to
// the game's playtime, so the total is everything played: RA's time plus the time in ports RA doesn't see.
// A game that isn't on RA itself (a PC game you added, say) gets no time from RA, so all its ports are counted here,
// also one marked as having RetroAchievements.
// Kept quick, as it runs for every game each time a list is drawn (switching consoles redraws the Library): the ports
// are indexed by title once per ports list, and each game's answer is kept for a short
// while. Only games that have a port, or a port session, ask the device for any time.
let portTitleIndex = null, portTitleIndexOf = null;
function portsByTitle(){
  if(!Array.isArray(portsCatalog)) return null;
  if(portTitleIndex && portTitleIndexOf === portsCatalog) return portTitleIndex;
  const idx = new Map();
  portsCatalog.forEach(p => {
    (p.games || []).forEach(t => {
      const k = portTitleKey(t);
      if(!k) return;
      if(!idx.has(k)) idx.set(k, []);
      idx.get(k).push(p);
    });
  });
  portTitleIndex = idx;
  portTitleIndexOf = portsCatalog;
  return idx;
}
const portSecMemo = new Map(); // game id -> { sec, at }
// Your games by id, so finding one doesn't go through the whole library for every game in a list.
let libById = null, libByIdOf = null, libByIdLen = -1;
function libraryGameById(id){
  const lib = typeof libraryData !== 'undefined' ? libraryData : [];
  if(!libById || libByIdOf !== lib || libByIdLen !== lib.length){
    libById = new Map();
    lib.forEach(g => libById.set(String(g.GameID), g));
    libByIdOf = lib;
    libByIdLen = lib.length;
  }
  return libById.get(String(id)) || null;
}
const PORT_SEC_TTL = 20000;
function portSecondsFor(gameId){
  const b = window.ThorBridge;
  if(!b || typeof b.portPlaytime !== 'function' || gameId == null) return 0;
  const id = String(gameId);
  const now = Date.now();
  const memo = portSecMemo.get(id);
  if(memo && now - memo.at < PORT_SEC_TTL) return memo.sec;
  const seen = new Set();
  let sec = 0;
  const add = (portId) => {
    if(!portId || seen.has(portId)) return;
    seen.add(portId);
    try{ sec += Number(b.portPlaytime(portId)) || 0; }catch(e){}
  };
  const g = libraryGameById(id);
  const raCounts = !(g && g.customConsole); // RA has a playtime for this game, with its RetroAchievements ports in it
  (portSessionsByGame().get(id) || []).forEach(x => { if(x.i && !(x.r && raCounts)) add(x.i); });
  // and any port of this game's own version with time counted, found through the ports list (so the time still adds
  // up if the play history was lost)
  const idx = portsByTitle();
  if(idx){
    const list = g ? idx.get(portTitleKey(g.Title)) : null;
    if(list) list.forEach(p => { if(!(p.ra && raCounts) && portConsoleMatches(p, g.ConsoleName)) portIds(p).forEach(add); });
  }
  portSecMemo.set(id, { sec, at: now });
  return sec;
}
// A playtime entry ({ hours, real, beaten }) with the game's time in ports without RA added. An estimate (no real
// time yet) becomes the port time alone, as that is time really played.
function withPortTime(gameId, est){
  const sec = portSecondsFor(gameId);
  if(sec < 60) return est;
  const hours = sec / 3600;
  if(est && est.real && est.hours != null) return Object.assign({}, est, { hours: Number(est.hours) + hours });
  return { hours, real: true, beaten: false };
}

// Coming back to the app (after a game, or the next morning): look for the day's new list if it's due.
document.addEventListener('visibilitychange', () => {
  if(!document.hidden) portSecMemo.clear(); // and show the time just played in a port
  if(document.hidden || !portsCatalog) return;
  if(portsCopyIsDue(portsAskedAt)) refreshPortsIfChanged();
});
