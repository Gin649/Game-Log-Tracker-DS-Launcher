// Ports tab: every Android port in the list (ports.json), with filters, a RetroAchievements column, and Download /
// Update right here. A port is always played through its game's profile: Play opens the profile and starts the port
// from there, Game profile opens the profile without starting anything. That way playtime, Now Playing and the
// live unlock check work exactly as they do for a game played from the profile.

const PORTS_TAB_FILTER_KEY = 'ports-tab-filter';
let portsTabFilter = 'all';      // all | installed
// RA and ROM narrow whichever list is picked, alone or together: RA = ports with RetroAchievements, ROM = ports of
// games whose ROM is on this device (some ports need it to set up)
const portsTabOnly = { ra: false, rom: false };
const PORTS_TAB_ONLY_KEY = 'ports-tab-only';
// how the list is ordered: A to Z by game, Newest (added to the list most recently), Updated (newest Android build)
// or Popular (most downloaded Android builds on GitHub, counted by the daily Ports check)
const PORTS_TAB_SORTS = [['az', 'A–Z'], ['new', 'Newest'], ['upd', 'Updated'], ['pop', 'Popular']];
const PORTS_TAB_SORT_KEY = 'ports-tab-sort';
let portsTabSort = 'az';
// a port added to the list in the last 7 days gets a gold New badge
const PORTS_NEW_DAYS = 7;
function portIsNew(p){
  if(!p.added) return false;
  const t = Date.parse(p.added + 'T00:00:00Z');
  return !isNaN(t) && Date.now() - t < PORTS_NEW_DAYS * 86400000;
}
let portsTabRomIds = null;       // ids of ports whose game has a ROM here (only worked out while ROM is on)
let portsTabRomSig = '';         // what the ROM list and ports list looked like when that was worked out
let portsTabInstalled = {};      // port id -> package, read in one go when the tab opens
let portsTabUpdates = {};        // port id -> newer tag, for installed ports with a newer build
let portsTabRendered = 0;        // how many rows are drawn (more are added as you scroll)
const PORTS_TAB_PAGE = 60;

// ports.json console ids, as people read them
const PORT_CONSOLE_LABEL = {
  nes: 'NES', snes: 'SNES', n64: 'N64', gcn: 'GameCube', gamecube: 'GameCube', wii: 'Wii', wiiu: 'Wii U', switch: 'Switch',
  switch2: 'Switch 2', gb: 'Game Boy', gbc: 'Game Boy Color', gba: 'GBA', ds: 'DS', nds: 'DS', '3ds': '3DS', ps1: 'PS1',
  psx: 'PS1', ps2: 'PS2', ps3: 'PS3', ps4: 'PS4', psp: 'PSP', psvita: 'PS Vita', xbox: 'Xbox', xbox360: 'Xbox 360',
  genesis: 'Genesis', megadrive: 'Genesis', saturn: 'Saturn', dreamcast: 'Dreamcast', sms: 'Master System', gg: 'Game Gear',
  '32x': '32X', segacd: 'Sega CD', arcade: 'Arcade', amiga: 'Amiga', pc: 'PC', dos: 'DOS', mobile: 'Mobile', other: 'Other',
  neogeopocketcolor: 'Neo Geo Pocket Color', pce: 'TurboGrafx-16',
};
// ports.json console ids -> RetroAchievements console ids, to find a port's game when it isn't in your Library
const PORT_RA_CONSOLE = {
  genesis: 1, megadrive: 1, n64: 2, snes: 3, gb: 4, gba: 5, gbc: 6, nes: 7, pce: 8, segacd: 9, '32x': 10, sms: 11,
  ps1: 12, psx: 12, gg: 15, gcn: 16, gamecube: 16, ds: 18, nds: 18, wii: 19, ps2: 21, arcade: 27, saturn: 39,
  dreamcast: 40, psp: 41, '3ds': 62, neogeopocketcolor: 14,
};

function portConsoleLabel(p){
  const c = (p.consoles || [])[0] || 'other';
  return PORT_CONSOLE_LABEL[c] || String(c).toUpperCase();
}

// Every game you have (Library, Backlog, recently played). A port is yours when one of them has the same title on the
// same system (portOwnedGame in ports.js).
function portsTabOwnedKeys(){
  return [...(libraryData || []), ...(recentGamesData || [])];
}

// The port's game on RetroAchievements, found in RA's game list for the port's system: { g, cid } or null.
async function portFindRa(p){
  const keys = (p.games || []).map(portTitleKey).filter(k => k.length >= 3);
  for(const c of p.consoles || []){
    const cid = PORT_RA_CONSOLE[c];
    if(!cid || typeof getGameListForConsole !== 'function') continue;
    let list = [];
    try{ list = (await getGameListForConsole(cid, true)) || []; }catch(e){ list = []; }
    const hit = list.find(g => {
      const t = String(g.Title ?? g.title ?? '');
      return !/~(hack|homebrew|demo|prototype|unlicensed)~/i.test(t) && keys.includes(portTitleKey(t));
    });
    if(hit) return { g: hit, cid };
  }
  return null;
}

// The game profile a port belongs to: your own entry for the game when you have one, otherwise the game on
// RetroAchievements. null when neither is found.
async function portProfileId(p){
  const own = portOwnedGame(p, portsTabOwnedKeys());
  if(own) return own.GameID;
  const ra = await portFindRa(p);
  return ra ? Number(ra.g.ID ?? ra.g.id) : null;
}

// What a game without RetroAchievements is filed under when its port adds it: the system the port is for
// (a Megabonk port goes to PC, a Halo port to Xbox).
const PORT_CUSTOM_CONSOLE = {
  pc: 'PC', dos: 'PC', windows: 'PC', linux: 'PC', xbox: 'Xbox', xbox360: 'Xbox 360', xboxone: 'Xbox One',
  xboxseries: 'Xbox Series X|S', ps1: 'PlayStation', ps2: 'PlayStation 2', ps3: 'PlayStation 3', ps4: 'PlayStation 4',
  ps5: 'PlayStation 5', psp: 'PlayStation Portable', psvita: 'PlayStation Vita', switch: 'Nintendo Switch',
  switch2: 'Nintendo Switch 2', wiiu: 'Wii U', wii: 'Wii', gcn: 'GameCube', gamecube: 'GameCube', n64: 'Nintendo 64',
  '3ds': 'Nintendo 3DS', ds: 'Nintendo DS', mobile: 'Android', other: 'PC',
};

// Installing a port gives its game a profile: when the game isn't in your Library or Backlog yet, it goes into the
// Backlog, as the RetroAchievements game when RA has it, otherwise as a game added by hand under the port's system.
// Playing the port then moves it to the Library, the same as Play does. Returns the game's id (null if nothing fit).
async function portEnsureEntry(p, knownId){
  const inLibrary = id => libraryData.some(g => String(g.GameID) === String(id));
  if(knownId != null && knownId !== '' && inLibrary(knownId)) return knownId;
  const own = portOwnedGame(p, libraryData || []);
  if(own) return own.GameID;
  // an RA game: the profile you're on, or the port's game found on RA
  let raGame = null, cid = null;
  if(knownId != null && /^\d+$/.test(String(knownId)) && Number(knownId) > 0){
    try{
      const d = await raFetch('API_GetGameInfoAndUserProgress.php', { g: Number(knownId), a: 1 });
      if(d && d.Title){
        raGame = { ID: Number(knownId), Title: d.Title, ImageIcon: d.ImageIcon, NumAchievements: d.NumAchievements, ConsoleName: d.ConsoleName };
        cid = d.ConsoleID;
      }
    }catch(e){}
  }
  if(!raGame){
    const ra = await portFindRa(p);
    if(ra){ raGame = ra.g; cid = ra.cid; }
  }
  if(raGame && typeof addManualGamesBulk === 'function'){
    const id = Number(raGame.ID ?? raGame.id);
    if(!inLibrary(id)) await addManualGamesBulk([{ g: raGame, consoleId: cid, consoleName: raGame.ConsoleName || '' }]);
    return id;
  }
  // not on RetroAchievements: added by hand under the port's system
  if(typeof addManualGameFromSearch !== 'function') return null;
  const title = (p.games || [])[0] || p.name;
  const sys = PORT_CUSTOM_CONSOLE[(p.consoles || [])[0]] || portConsoleLabel(p);
  // looked up the same way Add Game does (IGDB), so it comes in with its cover, genres and release date rather than
  // as a blank tile: the same title, on the port's system when IGDB lists it there
  let found = { name: title, cover: null, genres: [], released: null };
  try{
    if(typeof searchIgdbGames === 'function'){
      const key = portTitleKey(title);
      const results = (await searchIgdbGames(title)) || [];
      const same = results.filter(g => portTitleKey(g.name) === key);
      const onSystem = same.find(g => (g.platforms || []).some(pl => portConsoleMatches(p, pl)));
      const hit = onSystem || same[0];
      if(hit) found = Object.assign({}, hit, { name: hit.name || title });
    }
  }catch(e){ /* no match or no connection: added with its title alone, and art fills in when its profile opens */ }
  await addManualGameFromSearch(found, sys);
  const added = libraryData.filter(g => g.customConsole && (portTitleKey(g.Title) === portTitleKey(found.name) || portTitleKey(g.Title) === portTitleKey(title))).pop();
  return added ? added.GameID : null;
}

// Opens the port's game profile; with play, the profile starts the port as soon as its Ports section is ready.
async function portsTabOpen(p, play, msgEl){
  if(msgEl){ msgEl.textContent = 'Finding the game…'; msgEl.style.display = ''; }
  const id = portsTabInstalled[p.id] ? await portEnsureEntry(p, null) : await portProfileId(p);
  if(id == null){
    if(msgEl) msgEl.textContent = 'No game profile was found for this port. Add the game with Add Game, then play the port from its profile.';
    return;
  }
  if(msgEl){ msgEl.textContent = ''; msgEl.style.display = 'none'; }
  if(play) window.portAutoPlay = { id: p.id, until: Date.now() + 30000 };
  openGameModal(id);
}

function portsTabReadInstalled(list){
  portsTabInstalled = {};
  if(!window.ThorBridge || typeof window.ThorBridge.portInstalledMany !== 'function') return;
  try{
    portsTabInstalled = JSON.parse(window.ThorBridge.portInstalledMany(JSON.stringify(
      list.map(p => ({ id: p.id, name: p.name, package: p.package || '' }))))) || {};
  }catch(e){ portsTabInstalled = {}; }
}

// Installed ports are checked for a newer build in the background (the app remembers the answer for six hours).
async function portsTabCheckUpdates(list){
  const b = window.ThorBridge;
  if(!b || typeof b.portUpdate !== 'function') return;
  const installed = list.filter(p => portsTabInstalled[p.id] && p.repo);
  let changed = false;
  await Promise.all(installed.map(async p => {
    for(let i = 0; i < 25; i++){
      let r = { status: 'unknown' };
      try{ r = JSON.parse(b.portUpdate(p.id, p.name, p.package || '', p.repo, p.pattern || '')); }catch(e){}
      if(r.status === 'yes'){ if(!portsTabUpdates[p.id]){ portsTabUpdates[p.id] = r.tag || 'new'; changed = true; } return; }
      if(r.status !== 'checking'){ if(portsTabUpdates[p.id]){ delete portsTabUpdates[p.id]; changed = true; } return; }
      await new Promise(res => setTimeout(res, 700));
    }
  }));
  if(changed && activeTab === 'ports') renderPortsList();
}

// RetroAchievements' console names, which is how the ROM folders are matched to systems
const PORT_ROM_CONSOLE = {
  nes: 'NES/Famicom', snes: 'SNES/Super Famicom', n64: 'Nintendo 64', gb: 'Game Boy', gbc: 'Game Boy Color',
  gba: 'Game Boy Advance', ds: 'Nintendo DS', nds: 'Nintendo DS', '3ds': 'Nintendo 3DS', gcn: 'GameCube',
  gamecube: 'GameCube', wii: 'Wii', wiiu: 'Wii U', ps1: 'PlayStation', psx: 'PlayStation', ps2: 'PlayStation 2',
  ps3: 'PlayStation 3', psp: 'PlayStation Portable', genesis: 'Genesis/Mega Drive', megadrive: 'Genesis/Mega Drive',
  saturn: 'Saturn', dreamcast: 'Dreamcast', sms: 'Master System', gg: 'Game Gear', '32x': '32X', segacd: 'Sega CD',
  arcade: 'Arcade', pce: 'PC Engine/TurboGrafx-16', neogeopocketcolor: 'Neo Geo Pocket', xbox: 'Xbox',
  xbox360: 'Xbox 360', dos: 'DOS',
};
// Which ports' games have a ROM here. Only while the ROM button is on, and only again once the ROM list (how many
// games are in each system folder) or the ports list has changed since the last time.
function portsTabReadRoms(list){
  if(!portsTabOnly.rom) return;
  const b = window.ThorBridge;
  if(!b || typeof b.portsWithRom !== 'function'){ portsTabRomIds = new Set(); return; }
  let sig = list.length + ':';
  try{ sig += typeof b.romSystems === 'function' ? b.romSystems() : ''; }catch(e){}
  if(portsTabRomIds && sig === portsTabRomSig) return;
  portsTabRomSig = sig;
  portsTabRomIds = new Set();
  const ask = [];
  list.forEach(p => (p.consoles || []).forEach(c => {
    if(PORT_ROM_CONSOLE[c]) (p.games || []).slice(0, 2).forEach(t => ask.push({ id: p.id, title: t, console: PORT_ROM_CONSOLE[c] }));
  }));
  try{ JSON.parse(b.portsWithRom(JSON.stringify(ask))).forEach(id => portsTabRomIds.add(id)); }catch(e){}
}

// Does a port pass the RA / ROM buttons?
function portsTabPassesOnly(p){
  if(portsTabOnly.ra && !p.ra) return false;
  if(portsTabOnly.rom && !(portsTabRomIds && portsTabRomIds.has(p.id))) return false;
  return true;
}
// A port that can show at all: on GitHub (or installed) and with a build this device can run.
function portsTabListable(p){
  const installed = !!portsTabInstalled[p.id];
  if(p.gone && !installed) return false;
  if(p.nobuild && !installed) return false;          // no Android build out right now (the daily Ports check says)
  if(!installed && typeof portRunsHere === 'function' && !portRunsHere(p)) return false;
  return true;
}

function portsTabVisible(list){
  const owned = portsTabOwnedKeys();
  const q = portsTabQuery;
  const qk = q ? portTitleKey(q) : '';
  const ql = q.toLowerCase();
  return list.filter(p => {
    const installed = !!portsTabInstalled[p.id];
    if(!portsTabListable(p)) return false;             // removed from GitHub: only someone who has it still sees it
    if(portsTabFilter === 'installed' && !installed) return false;
    if(!portsTabPassesOnly(p)) return false;
    if(q){
      // the title, the port's name and who made it, and its system in short and in full ("N64", "Nintendo 64")
      const systems = (p.consoles || []).flatMap(c => [c, PORT_CONSOLE_LABEL[c] || '', PORT_CUSTOM_CONSOLE[c] || '']);
      const hay = [p.name, p.repo, ...(p.games || []), ...systems].join(' ').toLowerCase();
      if(!hay.includes(ql) && !(qk && (p.games || []).some(g => portTitleKey(g).includes(qk)))) return false;
    }
    return true;
  }).sort((a, b) => {
    // All Ports: the ones you don't have first and your installed ones at the end; then A to Z by game
    const ia = portsTabInstalled[a.id] ? 1 : 0, ib = portsTabInstalled[b.id] ? 1 : 0;
    if(ia !== ib) return ia - ib;
    if(portsTabSort === 'new' && (a.added || '') !== (b.added || '')) return (b.added || '').localeCompare(a.added || '');
    if(portsTabSort === 'upd' && (a.updated || '') !== (b.updated || '')) return (b.updated || '').localeCompare(a.updated || '');
    if(portsTabSort === 'pop' && (a.downloads || 0) !== (b.downloads || 0)) return (b.downloads || 0) - (a.downloads || 0);
    return String((a.games || [])[0] || a.name).localeCompare(String((b.games || [])[0] || b.name));
  });
}

let portsTabQuery = '';  // the search, once Enter is pressed
let portsTabList = [];   // everything in ports.json
let portsTabShown = [];  // after the filter and search

function portRowHtml(p, i){
  const installed = !!portsTabInstalled[p.id];
  const upd = portsTabUpdates[p.id];
  const game = (p.games || [])[0] || p.name;
  const project = String(p.repo || '').split('/').pop();
  const owner = String(p.repo || '').split('/')[0];
  const portName = p.name && p.name !== game ? p.name : project;
  // kept small so more of the title fits: a green tick before the title when installed, RA only when the port has
  // it, a plain play symbol, and the update arrow, teal only when there's a newer build (greyed out otherwise)
  const tick = installed ? '<span class="pt-tick" title="Installed" aria-label="Installed">✓</span>' : '';
  const isNew = portIsNew(p) ? '<span class="pill pill-gold pt-new" title="Added to the list this week">New</span>' : '';
  const ra = p.ra ? '<span class="pill pill-gold pt-ra" title="This port has RetroAchievements (casual only)">RA</span>' : '';
  const btns = installed
    ? `${upd ? `<button class="btn-ghost pt-get pt-upd" data-i="${i}" title="Update to the newer build" aria-label="Update">↑</button>`
             : `<button class="btn-ghost pt-upd-none" disabled title="Up to date" aria-label="Up to date">↑</button>`}
       <button class="btn-primary pt-play" data-i="${i}" title="Play" aria-label="Play">▶</button>
       <button class="btn-ghost pt-profile" data-i="${i}">Game profile</button>`
    : `<button class="btn-primary pt-get" data-i="${i}">Download</button>
       <button class="btn-ghost pt-profile" data-i="${i}">Game profile</button>`;
  return `<div class="pt-row" data-i="${i}">
    <button class="pt-main pt-name" data-i="${i}" title="Open this port's GitHub page">
      <span class="pt-game">${tick}${isNew}${esc(game)}</span>
      <span class="pt-sub">${esc(portName)} · ${esc(portConsoleLabel(p))} · by ${esc(owner)}</span>
    </button>
    <div class="pt-col-ra">${ra}</div>
    <div class="pt-btns">${btns}</div>
    <div class="pt-msg" style="display:none;"></div>
  </div>`;
}

function renderPortsList(){
  const wrap = $('#ports-wrap');
  if(!wrap) return;
  portsTabShown = portsTabVisible(portsTabList);
  // the counts on All Ports and Ports Installed follow the RA and ROM buttons
  const counts = { all: 0, installed: 0 };
  portsTabList.forEach(p => {
    if(!portsTabListable(p) || !portsTabPassesOnly(p)) return;
    counts.all++;
    if(portsTabInstalled[p.id]) counts.installed++;
  });
  document.querySelectorAll('#ports-filters [data-f]').forEach(b => {
    const f = b.getAttribute('data-f');
    b.classList.toggle('active', f === portsTabFilter);
    b.setAttribute('aria-pressed', f === portsTabFilter ? 'true' : 'false');
    const n = f === 'installed' ? counts.installed : f === 'all' ? counts.all : null;
    const base = b.getAttribute('data-label');
    b.textContent = n == null ? base : base + ' (' + n + ')';
  });
  const sortBtn = document.getElementById('ports-sort');
  if(sortBtn){
    const cur = PORTS_TAB_SORTS.find(x => x[0] === portsTabSort) || PORTS_TAB_SORTS[0];
    // a small up/down arrows icon instead of the word "Sort:", so All Ports, Ports Installed, the sort, RA and ROM
    // stay on one row on the bottom screen
    sortBtn.innerHTML = '<svg class="pt-sort-ico" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 4v16M3 8l4-4 4 4M17 20V4M13 16l4 4 4-4"/></svg>' + cur[1];
    sortBtn.setAttribute('aria-label', 'Sort: ' + cur[1]);
  }
  document.querySelectorAll('#ports-filters [data-t]').forEach(b => {
    const on = !!portsTabOnly[b.getAttribute('data-t')];
    b.classList.toggle('active', on);
    b.setAttribute('aria-pressed', on ? 'true' : 'false');
  });
  $('#ports-count').textContent = portsTabShown.length ? '(' + portsTabShown.length + ')' : '';
  if(!portsTabShown.length){
    const narrowed = portsTabQuery || portsTabOnly.ra || portsTabOnly.rom;
    const why = narrowed ? 'No ports match.'
      : portsTabFilter === 'installed' ? 'No ports installed yet.'
      : 'No ports match.';
    wrap.innerHTML = `<div class="empty">${why}</div>`;
    portsTabRendered = 0;
    return;
  }
  portsTabRendered = Math.min(PORTS_TAB_PAGE, portsTabShown.length);
  wrap.innerHTML = portsTabShown.slice(0, portsTabRendered).map((p, i) => portRowHtml(p, i)).join('')
    + (portsTabRendered < portsTabShown.length ? '<button class="btn-ghost pt-more">Show more</button>' : '');
}

// Download or update a port from the list; the row shows how it goes.
function portsTabGet(p, row){
  const b = window.ThorBridge;
  const msg = row.querySelector('.pt-msg');
  const say = (t, err) => { msg.style.display = t ? '' : 'none'; msg.textContent = t || ''; msg.classList.toggle('error', !!err); };
  try{ b.portGet(p.id, p.repo, p.pattern || '', p.zip || ''); }catch(e){ say('Could not start the download.', true); return; }
  row.querySelectorAll('button').forEach(x => { x.disabled = true; });
  let waited = 0;
  const poll = () => {
    if(!row.isConnected) return;
    let s;
    try{ s = JSON.parse(b.portState(p.id, p.name, p.package || '')); }catch(e){ s = { state: 'error' }; }
    if(s.state === 'working'){
      say((s.message || 'Working…') + (s.percent >= 0 && s.percent < 100 ? ' ' + s.percent + '%' : ''));
      setTimeout(poll, 1000);
      return;
    }
    if(s.state === 'error'){ say(s.message || 'Could not get the port.', true); row.querySelectorAll('button').forEach(x => { x.disabled = false; }); return; }
    if(s.installed){
      portsTabInstalled[p.id] = 'yes';
      delete portsTabUpdates[p.id];
      portEnsureEntry(p, null).finally(renderPortsList);
      return;
    }
    // "ready": Android's installer is showing; wait for the person to finish it
    say(s.message || 'Finish installing in the window Android opened.');
    if(++waited < 180) setTimeout(poll, 1000);
    else row.querySelectorAll('button').forEach(x => { x.disabled = false; });
  };
  setTimeout(poll, 500);
}

async function renderPorts(){
  if(typeof loadPortsCatalog !== 'function') return;
  try{
    const r = await window.storage.get(PORTS_TAB_FILTER_KEY, false);
    if(r && r.value) portsTabFilter = r.value;
    const so = await window.storage.get(PORTS_TAB_SORT_KEY, false);
    if(so && so.value && PORTS_TAB_SORTS.some(x => x[0] === so.value)) portsTabSort = so.value;
    const o = await window.storage.get(PORTS_TAB_ONLY_KEY, false);
    if(o && o.value){ const v = JSON.parse(o.value); portsTabOnly.ra = !!v.ra; portsTabOnly.rom = !!v.rom; }
  }catch(e){}
  // filters that were taken out: Updates, and Has RA (now the RA button)
  if(portsTabFilter === 'updates') portsTabFilter = 'installed';
  if(portsTabFilter === 'ra'){ portsTabFilter = 'all'; portsTabOnly.ra = true; }
  if(portsTabFilter === 'foryou'){ portsTabFilter = 'all'; portsTabOnly.rom = true; } // My Games: the ROM button does it
  if(!portsTabList.length) $('#ports-wrap').innerHTML = '<div class="loading">Loading</div>';
  portsTabList = (await loadPortsCatalog()) || [];
  portsTabReadInstalled(portsTabList);
  portsTabReadRoms(portsTabList);
  renderPortsList();
  portsTabCheckUpdates(portsTabList);
  if(typeof refreshPortsIfChanged === 'function') refreshPortsIfChanged(); // a changed list redraws the tab (below)
}

// A newer ports list came in: the Ports tab redraws if it's open, and the Library and Backlog redraw for new port dots.
window.addEventListener('ports-updated', () => {
  if(typeof activeTab !== 'undefined' && activeTab === 'ports' && typeof renderPorts === 'function') renderPorts();
  if(typeof renderLibraryViews === 'function') renderLibraryViews();
});

// Tapping a port's name asks, in the app's own pop-up, whether to open its GitHub page outside the app, to read
// what the port is (two ports can share a name).
function portsTabAskGithub(p, from){
  const old = document.getElementById('port-github-pop'); if(old) old.remove();
  const pop = document.createElement('div');
  pop.id = 'port-github-pop';
  pop.className = 'app-pop';
  pop.innerHTML = `<div class="app-pop-card">
    <div class="app-pop-title">Open GitHub?</div>
    <div class="app-pop-sub">${esc(p.repo)}</div>
    <button class="btn-primary" id="port-github-yes">Yes</button>
    <button class="btn-ghost" id="port-github-no">No</button>
  </div>`;
  document.body.appendChild(pop);
  const close = () => { pop.remove(); if(from && from.isConnected) from.focus(); };
  pop.querySelector('#port-github-yes').addEventListener('click', () => {
    pop.remove();
    const url = 'https://github.com/' + p.repo;
    try{
      if(typeof thorBridge !== 'undefined' && thorBridge && typeof thorBridge.openExternal === 'function') thorBridge.openExternal(url);
      else window.open(url, '_blank', 'noopener');
    }catch(e){}
  });
  pop.querySelector('#port-github-no').addEventListener('click', close);
  pop.addEventListener('click', (e) => { if(e.target === pop) close(); });
  pop.querySelector('#port-github-yes').focus();
}

(function(){
  const btn = document.getElementById('tab-ports-btn');
  if(!btn || !window.ThorBridge || typeof window.ThorBridge.portState !== 'function') return; // only inside the launcher
  btn.style.display = '';
  // the search runs when Enter (or the keyboard's Go / Search) is pressed, not while typing; emptying the box
  // shows everything again straight away
  const search = $('#ports-search');
  const runSearch = () => {
    const q = (search.value || '').trim();
    if(q === portsTabQuery) return;
    portsTabQuery = q;
    renderPortsList();
  };
  search.addEventListener('keydown', (ev) => {
    if(ev.key === 'Enter' || ev.keyCode === 13){ ev.preventDefault(); runSearch(); search.blur(); }
  });
  search.addEventListener('change', runSearch);
  search.addEventListener('input', () => { if(!search.value.trim() && portsTabQuery) runSearch(); });
  document.getElementById('ports-filters').addEventListener('click', (ev) => {
    if(ev.target.closest('#ports-sort')){
      // each press moves to the next order: A–Z, Newest, Updated, then back to A–Z
      const i = PORTS_TAB_SORTS.findIndex(x => x[0] === portsTabSort);
      portsTabSort = PORTS_TAB_SORTS[(i + 1) % PORTS_TAB_SORTS.length][0];
      try{ window.storage.set(PORTS_TAB_SORT_KEY, portsTabSort, false); }catch(e){}
      renderPortsList();
      return;
    }
    const t = ev.target.closest('[data-t]');
    if(t){
      const k = t.getAttribute('data-t');
      portsTabOnly[k] = !portsTabOnly[k];
      if(k === 'rom') portsTabReadRoms(portsTabList);
      try{ window.storage.set(PORTS_TAB_ONLY_KEY, JSON.stringify(portsTabOnly), false); }catch(e){}
      renderPortsList();
      return;
    }
    const f = ev.target.closest('[data-f]');
    if(!f) return;
    portsTabFilter = f.getAttribute('data-f');
    try{ window.storage.set(PORTS_TAB_FILTER_KEY, portsTabFilter, false); }catch(e){}
    renderPortsList();
  });
  $('#ports-wrap').addEventListener('click', (ev) => {
    if(ev.target.closest('.pt-more')){
      const wrap = $('#ports-wrap');
      const more = wrap.querySelector('.pt-more');
      const next = Math.min(portsTabRendered + PORTS_TAB_PAGE, portsTabShown.length);
      more.insertAdjacentHTML('beforebegin', portsTabShown.slice(portsTabRendered, next).map((p, k) => portRowHtml(p, portsTabRendered + k)).join(''));
      portsTabRendered = next;
      if(portsTabRendered >= portsTabShown.length) more.remove();
      return;
    }
    const b = ev.target.closest('button[data-i]');
    if(!b) return;
    const p = portsTabShown[Number(b.getAttribute('data-i'))];
    const row = b.closest('.pt-row');
    if(!p || !row) return;
    if(b.classList.contains('pt-get')) portsTabGet(p, row);
    else if(b.classList.contains('pt-play')) portsTabOpen(p, true, row.querySelector('.pt-msg'));
    else if(b.classList.contains('pt-profile')) portsTabOpen(p, false, row.querySelector('.pt-msg'));
    else if(b.classList.contains('pt-name') && p.repo) portsTabAskGithub(p, b);
  });
})();
