// Dashboard, library, backlog and Beaten by Year rendering.

function renderProfile(p){
  lastProfile = p;

  // Unlock count and "started games beaten" come from the library (RA has no field for either),
  // so they fill in when renderProfile() runs again after the library loads.
  let unlocksLabel = '—';
  let startedBeatenLabel = '—';
  if(libraryData && libraryData.length > 0){
    let casualUnlocks = 0, hardcoreUnlocks = 0;
    let startedCasual = 0, beatenCasual = 0;
    let startedHardcore = 0, beatenHardcore = 0;
    libraryData.forEach(g => {
      if(g.customConsole) return; // non-RA games don't count
      const awarded = Number(g.NumAwarded || 0);
      const hardcore = Number(g.NumAwardedHardcore || 0);
      casualUnlocks += Math.max(0, awarded - hardcore);
      hardcoreUnlocks += hardcore;
      if(awarded > 0){
        startedCasual++;
        if(g.HighestAwardKind === 'completed' || g.HighestAwardKind === 'beaten-softcore') beatenCasual++;
      }
      if(hardcore > 0){
        startedHardcore++;
        if(g.HighestAwardKind === 'beaten-hardcore' || g.HighestAwardKind === 'mastered') beatenHardcore++;
      }
    });
    const unlocks = statsMode === 'hardcore' ? hardcoreUnlocks : casualUnlocks;
    const started = statsMode === 'hardcore' ? startedHardcore : startedCasual;
    const beaten = statsMode === 'hardcore' ? beatenHardcore : beatenCasual;
    unlocksLabel = unlocks.toLocaleString();
    startedBeatenLabel = started > 0 ? ((beaten / started) * 100).toFixed(2) + '%' : '0%';
  }

  // Hardcore and softcore points from API_GetUserPoints.php (two separate totals).
  const points = userPoints
    ? (statsMode === 'hardcore' ? Number(userPoints.Points || 0) : Number(userPoints.SoftcorePoints || 0))
    : (statsMode === 'hardcore' ? null : Number(p.TotalSoftcorePoints || 0)); // until the points call has loaded
  const pointsLabel = points == null ? '—' : points.toLocaleString();
  const modeColor = statsMode === 'hardcore' ? 'var(--gold)' : 'var(--teal)';
  const ptsLabel = statsMode === 'hardcore' ? 'hardcore pts' : 'casual pts';
  const unlocksLbl = statsMode === 'hardcore' ? 'achievements unlocked (hardcore)' : 'achievements unlocked (casual)';

  $('#profile-hero').innerHTML = `
      <img class="avatar" src="${imgUrl(p.UserPic)}" alt="${p.User}">
      <div class="who">
        <h2>${p.User}</h2>
        <p class="motto">${p.Motto ? p.Motto : 'Member since ' + (parseRADate(p.MemberSince) ? parseRADate(p.MemberSince).toLocaleDateString() : '—')}</p>
      </div>
      <div class="stat-row">
        <div class="stat"><div class="num" style="color:${modeColor}">${pointsLabel}</div><div class="lbl">${ptsLabel}</div></div>
        <div class="stat"><div class="num" style="color:${modeColor}">${unlocksLabel}</div><div class="lbl">${unlocksLbl}</div></div>
        <div class="stat"><div class="num" style="color:${modeColor}">${startedBeatenLabel}</div><div class="lbl">started games beaten</div></div>
      </div>
    `;
}

// The two modes are kept apart: hardcore shows only hardcore awards, casual only casual ones.
// gameId (optional): in hardcore view, a casual beat or mastery of a game you played through an Android port counts
// too, since ports can only unlock in casual. It shows teal and says casual, and stays out of the hardcore totals.
function portCasualAward(kind, gameId){
  return statsMode === 'hardcore' && gameId != null && (kind === 'beaten-softcore' || kind === 'completed')
    && typeof portPlayedGame === 'function' && portPlayedGame(gameId);
}
function awardCountsInMode(kind, gameId){
  if(portCasualAward(kind, gameId)) return true;
  if(statsMode === 'hardcore') return kind === 'mastered' || kind === 'beaten-hardcore';
  return kind === 'completed' || kind === 'beaten-softcore';
}

// Label and color class for a game's award in the current mode, or null when it has none.
function awardInfo(kind, gameId){
  if(!awardCountsInMode(kind, gameId)) return gameId != null && noSetBeaten(gameId) ? { label: 'Beaten', cls: 'pill-teal' } : null;
  if(portCasualAward(kind, gameId)){
    return kind === 'completed' ? { label: 'Mastered (casual)', cls: 'pill-teal' } : { label: 'Beaten (casual)', cls: 'pill-teal' };
  }
  if(statsMode === 'hardcore'){
    return kind === 'mastered'
      ? { label: 'Mastered', cls: 'pill-gold' }
      : { label: 'Beaten', cls: 'pill-gold' };
  }
  return kind === 'completed'
    ? { label: 'Mastered', cls: 'pill-teal' }
    : { label: 'Beaten', cls: 'pill-teal' };
}

function awardPill(kind, gameId){
  const info = awardInfo(kind, gameId);
  if(!info) return '<span class="pill pill-muted">In progress</span>';
  return `<span class="pill ${info.cls}">${info.label}</span>`;
}

// RetroAchievements' recent games plus the games added by hand (not on RA) that were played from here, newest first.
function recentWithCustom(games){
  const launched = (typeof thorLaunchTimes === 'function') ? thorLaunchTimes() : {};
  const t = g => { const d = parseRADate(g.LastPlayed); return d ? d.getTime() : 0; };
  const list = (games || []).map(g => {
    const mine = launched[String(g.GameID)];
    // started from here more recently than RetroAchievements has heard about: it goes first
    if(mine && Date.parse(mine) > t(g)) return Object.assign({}, g, { LastPlayed: mine });
    return g;
  });
  const have = new Set(list.map(g => String(g.GameID)));
  libraryData.forEach(g => {
    if(have.has(String(g.GameID))) return;
    const when = launched[String(g.GameID)] || (g.manual && g.customConsole ? g.lastPlayed : '');
    if(!when) return;
    const custom = !!(g.manual && g.customConsole);
    list.push({
      GameID: g.GameID, Title: g.Title, ConsoleName: g.ConsoleName,
      ImageIcon: g.ImageIcon || g.ImageBoxArt || '',
      NumPossibleAchievements: custom ? 0 : Number(g.MaxPossible || 0),
      NumAchieved: custom ? 0 : Number(g.NumAwarded || 0),
      NumAchievedHardcore: custom ? 0 : Number(g.NumAwardedHardcore || 0),
      LastPlayed: when, _custom: custom,
    });
  });
  return list.sort((a, b) => t(b) - t(a));
}

// Time played on this device, from the app's own tracking (RetroAchievements has none for these games).
// Seconds counted on this device for a game RetroAchievements doesn't track (0 when none, or outside the launcher).
function customPlaySeconds(g){
  try{
    return devicePlaytimeSec(g.Title, g.ConsoleName);
  }catch(e){ return 0; }
}

// The time counted on this device for a game, asked of the app at most every 15 seconds per game. Each ask goes
// through the bridge and can wait on the ROM list, and a list of games asked it for every game on each redraw.
// Coming back to the app (after a game) forgets the kept answers so the new time shows straight away.
const devicePtMemo = new Map();
const DEVICE_PT_TTL = 15000;
function devicePlaytimeSec(title, consoleName){
  const k = String(title) + '\u0001' + String(consoleName);
  const now = Date.now();
  const m = devicePtMemo.get(k);
  if(m && now - m.at < DEVICE_PT_TTL) return m.sec;
  let sec = 0;
  try{
    const b = window.ThorBridge;
    if(b && b.playtimeNow){
      // -1: the app is still reading the ROM folders. Nothing is kept, so the next redraw asks again.
      sec = Number(b.playtimeNow(title, consoleName));
      if(sec < 0) return 0;
      sec = sec || 0;
    }else if(b && b.playtime) sec = Number(b.playtime(title, consoleName)) || 0;
  }catch(e){}
  devicePtMemo.set(k, { sec, at: now });
  return sec;
}
document.addEventListener('visibilitychange', () => { if(!document.hidden) devicePtMemo.clear(); });
window.addEventListener('focus', () => devicePtMemo.clear());

function customPlaytimeHtml(g){
  const portSec = typeof portSecondsFor === 'function' ? portSecondsFor(g.GameID) : 0; // time in its Android ports
  if(typeof usesPlayLog === 'function' && usesPlayLog(g.ConsoleName)){ // PS4, PS5, Xbox One, Xbox Series X|S, Switch 2, PC: the hand-kept play log
    const mins = playLogMinutes(libraryData.find(x => x.GameID === g.GameID)) + Math.floor(portSec / 60);
    return mins ? `<span class="val" style="color:var(--gold)">${playLogTime(mins)}</span>` : '';
  }
  try{
    const sec = portSec + devicePlaytimeSec(g.Title, g.ConsoleName);
    if(sec >= 30) return `<span class="val" style="color:var(--gold)">${formatDuration({ hours: sec / 3600 })}</span>`;
  }catch(e){}
  return '';
}

// Taking a game off Recently played by hand, for one opened by mistake. Hold its card (touch, or the controller's
// confirm button). The game is kept off with the time it was taken off, so it comes back by itself once it is played
// again. Nothing changes on RetroAchievements, and the game's progress and playtime stay.
const RECENT_HIDDEN_KEY = 'glt-recent-hidden';
let recentShownIds = null; // the games on Recently played now, newest first (the Last played card uses it)
function recentHiddenMap(){
  try{ return JSON.parse(localStorage.getItem(RECENT_HIDDEN_KEY) || '{}') || {}; }catch(e){ return {}; }
}
function isHiddenFromRecent(g, map){
  const at = map[String(g.GameID)];
  if(!at) return false;
  const d = parseRADate(g.LastPlayed);
  return !d || d.getTime() <= at;
}
function hideFromRecent(gameId){
  const map = recentHiddenMap();
  map[String(gameId)] = Date.now();
  const keep = Object.entries(map).sort((a, b) => b[1] - a[1]).slice(0, 200);
  try{ localStorage.setItem(RECENT_HIDDEN_KEY, JSON.stringify(Object.fromEntries(keep))); }catch(e){}
  if(typeof recentGamesData !== 'undefined') renderRecentGames(recentGamesData);
}
function askHideFromRecent(gameId, title){
  const old = document.getElementById('recent-hide-pop'); if(old) old.remove();
  const pop = document.createElement('div');
  pop.id = 'recent-hide-pop';
  pop.className = 'app-pop';
  pop.innerHTML = `<div class="app-pop-card">
    <div class="app-pop-title">Remove from Recently played?</div>
    <div class="app-pop-sub">${esc(title || 'This game')} comes back here the next time you play it. Its progress and playtime stay, and nothing changes on RetroAchievements.</div>
    <button class="btn-primary" id="recent-hide-yes">Remove</button>
    <button class="btn-ghost" id="recent-hide-no">Cancel</button>
  </div>`;
  document.body.appendChild(pop);
  const yes = pop.querySelector('#recent-hide-yes');
  yes.addEventListener('click', () => { pop.remove(); hideFromRecent(gameId); });
  pop.querySelector('#recent-hide-no').addEventListener('click', () => pop.remove());
  pop.addEventListener('click', (e) => { if(e.target === pop) pop.remove(); });
  if(document.body.classList.contains('pad-mode') && window.GLTPad) window.GLTPad.focus(yes);
}
// A long press on a card asks; a tap still opens the game. Moving the finger (scrolling) cancels the press.
function wireRecentHold(card){
  const ask = () => {
    const t = card.querySelector('.title');
    askHideFromRecent(card.getAttribute('data-game-id'), t ? t.textContent : '');
  };
  card.addEventListener('padhold', ask); // the controller's confirm button held (gamepad.js)
  let timer = 0, x = 0, y = 0, fired = false;
  const stop = () => clearTimeout(timer);
  card.addEventListener('pointerdown', (e) => {
    if(e.pointerType === 'mouse' && e.button !== 0) return;
    fired = false; x = e.clientX; y = e.clientY;
    stop();
    timer = setTimeout(() => { fired = true; ask(); }, 600);
  });
  card.addEventListener('pointermove', (e) => { if(Math.abs(e.clientX - x) > 10 || Math.abs(e.clientY - y) > 10) stop(); });
  card.addEventListener('pointerup', stop);
  card.addEventListener('pointercancel', stop);
  card.addEventListener('pointerleave', stop);
  card.addEventListener('contextmenu', (e) => e.preventDefault());
  // the tap that ends a long press doesn't open the game as well
  card.addEventListener('click', (e) => { if(fired){ fired = false; e.preventDefault(); e.stopImmediatePropagation(); } }, true);
}

function renderRecentGames(games){
  const el = $('#recent-games');
  const hidden = recentHiddenMap();
  const shown = recentWithCustom(games).filter(g => !isSubsetGame(g) && !isHiddenFromRecent(g, hidden)); // subsets live in their base game's profile
  recentShownIds = shown.slice(0, 12).map(g => String(g.GameID));
  if(shown.length === 0){ el.recentHtml = ''; el.innerHTML = '<div class="empty">No recently played games found.</div>'; return; }
  const libById = new Map(libraryData.map(x => [x.GameID, x]));
  const html = shown.slice(0, 12).map(g => {
    const total = Number(g.NumPossibleAchievements || g.AchievementsTotal || 0);
    const earned = statsMode === 'hardcore' ? Number(g.NumAchievedHardcore || 0) : Number(g.NumAchieved || 0);
    const pct = total ? Math.round((earned/total)*100) : 0;
    const est = ptWithPorts(g.GameID, estHoursCache[g.GameID]);
    const hoursHtml = g._custom ? customPlaytimeHtml(g) : est
      ? `<span class="val" style="color:var(--gold)">${est.real ? '' : '≈ '}${formatDuration(est)}</span>`
      : '<span class="pt-pending" title="Loading playtime…"></span>';
    const artSrc = g._custom && typeof cachedBoxArt === 'function' && cachedBoxArt(g.GameID) || imgUrl(g.ImageIcon);
    const lib = libById.get(g.GameID);
    const award = lib && isGameAwarded(lib) ? awardInfo(lib.HighestAwardKind, lib.GameID) : null;
    const badge = award ? `<span class="pill pill-corner ${award.cls}">${award.label}</span>` : '';
    return `
        <div class="cart" data-hold data-game-id="${g.GameID}">
          <div class="art-wrap"><img loading="lazy" decoding="async" class="art" src="${artSrc}" alt="${esc(g.Title)}">${badge}</div>
          <div class="body">
            <p class="title">${esc(g.Title)}</p>
            <p class="console">${esc(g.ConsoleName)}</p>
            <div class="cart-progress-group">
              <div class="progress-track"><div class="progress-fill ${pct>=100?'complete':''} ${statsMode==='hardcore'?'hardcore':''}" style="width:${pct}%"></div></div>
              <div class="prog-lbl"><span>${earned}/${total}</span><span>${pct}%</span></div>
              <div class="hours">${hoursHtml}</div>
            </div>
          </div>
        </div>
      `;
  }).join('');
  // Nothing has changed since the last time, so the cards are left alone (no flicker, pictures don't reload).
  if(el.recentHtml === html && el.querySelector('.cart')) return;
  el.recentHtml = html;
  el.innerHTML = html;
  el.querySelectorAll('.cart').forEach(card => {
    wireRecentHold(card);
    card.addEventListener('click', () => openGameModal(Number(card.getAttribute('data-game-id'))));
  });
  if(typeof window.thorPatchLiveCard === 'function') window.thorPatchLiveCard(); // the playing game's time, as it is now
  if(typeof nowPlaying !== 'undefined') nowPlaying.render(); // Currently playing / Last played above the list
}

// Recent unlocks shows three; More shows the rest (up to 10) and Less goes back to three.
let unlocksAll = false;
let unlocksLast = null;
(function setupUnlocksMore(){
  if(document.readyState === 'loading'){ document.addEventListener('DOMContentLoaded', setupUnlocksMore); return; }
  const btn = document.getElementById('recent-unlocks-more');
  if(!btn) return;
  btn.addEventListener('click', () => {
    unlocksAll = !unlocksAll;
    if(unlocksLast) renderUnlocks(unlocksLast);
  });
})();

function renderUnlocks(list){
  const el = $('#recent-unlocks');
  // kept so the check while a game runs (gestures.js) can tell which unlocks are new
  window.shownUnlockKeys = (list || []).map(a => a.AchievementID + ':' + a.Date + ':' + Number(a.HardcoreMode || 0));
  unlocksLast = list;
  const more = document.getElementById('recent-unlocks-more');
  const total = Math.min(10, (list || []).length);
  if(more){
    more.style.display = total > 3 ? '' : 'none';
    more.textContent = unlocksAll ? 'Less' : 'More';
  }
  if(!list || list.length === 0){ el.innerHTML = '<div class="empty">No unlocks in the last few days. Go play something!</div>'; return; }
  el.innerHTML = list.slice(0, unlocksAll ? 10 : 3).map(a => {
    const isHardcore = Number(a.HardcoreMode) === 1;
    const viaPort = typeof portUnlockTag === 'function' ? portUnlockTag(a.GameID, parseRADate(a.Date)) : null;
    return `
      <div class="unlock">
        <div class="unlock-row">
          <img loading="lazy" decoding="async" src="${imgUrl('/Badge/' + a.BadgeName + '.png')}" alt="">
          <div class="info">
            <p class="t">${esc(a.Title)}</p>
            <p class="g">${esc(a.GameTitle)}</p>
          </div>
          ${viaPort ? `<span class="pill pill-port" title="Unlocked while the ${esc(viaPort)} port was running">PORT</span>` : ''}
          ${isHardcore ? '<span class="pill pill-muted">HC</span>' : ''}
          <div class="pts" style="color:${isHardcore ? 'var(--muted)' : 'var(--teal)'}">${a.Points}</div>
          <div class="when">${timeAgo(a.Date)}</div>
        </div>
        <p class="unlock-desc">${esc(a.Description || 'No description available.')}</p>
      </div>
    `;
  }).join('');
  el.querySelectorAll('.unlock').forEach(row => {
    row.addEventListener('click', () => row.classList.toggle('expanded'));
  });
}

// Console tabs can be put in your own order and renamed. Both are saved and shared by Library, Beaten by Year and Backlog.
let consoleOrder = [];       // ConsoleNames in the order you chose
let consoleNames = {};       // ConsoleName -> the name shown on its tab
let consolePrefsState = 0;   // 0 not loaded, 1 loading, 2 loaded

// The console a game sits under on the console bar. PC games arrive under several names (IGDB's "PC (Microsoft
// Windows)", a ROM folder's "PC" or "Windows", RA's and IGDB's "DOS"), so they all share one PC console there. The
// game keeps its own name for everything else (Play, its art, RetroAchievements).
const PC_NAMES = new Set(['pc', 'windows', 'microsoftwindows', 'pcmicrosoftwindows', 'pcwindows', 'win',
  'dos', 'msdos', 'pcdos', 'pcmsdos']);
// RetroAchievements puts Neo Geo games under Arcade; on the bar they get a Neo Geo console of their own. Which ones
// they are comes from the app (NeoGeoGames.java), asked once.
let neoGeoSet = null, neoGeoAsked = 0;
function isNeoGeoGame(id){
  // asked again a minute later while the list is empty: RetroAchievements' Arcade list may still be on its way
  if(!neoGeoSet || (!neoGeoSet.size && Date.now() - neoGeoAsked > 60000)){
    neoGeoAsked = Date.now();
    neoGeoSet = new Set();
    try{ if(thorBridge && typeof thorBridge.neoGeoIds === 'function') JSON.parse(thorBridge.neoGeoIds()).forEach(n => neoGeoSet.add(Number(n))); }catch(e){}
  }
  return neoGeoSet.has(Number(id));
}
// Neo Geo games added by hand can be saved as Neo Geo AES or Neo Geo MVS (IGDB's names): they all go under one Neo
// Geo console. Neo Geo CD and Neo Geo Pocket stay consoles of their own.
const NEO_GEO_NAMES = new Set(['neogeo', 'neogeoaes', 'neogeomvs', 'snkneogeo', 'snkneogeoaes', 'snkneogeomvs']);
function barConsole(name, g){
  const key = String(name || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  if(key === 'arcade' && g && isNeoGeoGame(g.GameID || g.ID)) return 'Neo Geo';
  if(NEO_GEO_NAMES.has(key)) return 'Neo Geo';
  return PC_NAMES.has(key) ? 'PC' : name;
}
// A place in your order made before consoles were joined (the PC ones, the Neo Geo ones): the joined console takes
// the place of the first of them.
function joinPcInOrder(){
  let changed = false;
  ['PC', 'Neo Geo'].forEach(joined => {
    const i = consoleOrder.findIndex(n => barConsole(n) === joined);
    if(i === -1 || consoleOrder.filter(n => barConsole(n) === joined).join() === joined) return;
    const out = [];
    consoleOrder.forEach((n, k) => { if(k === i) out.push(joined); else if(barConsole(n) !== joined) out.push(n); });
    consoleOrder = out;
    changed = true;
  });
  return changed;
}

async function loadConsolePrefs(){
  if(consolePrefsState) return;
  consolePrefsState = 1;
  try{
    const o = await window.storage.get('console-order', false);
    if(o && o.value) consoleOrder = JSON.parse(o.value) || [];
    const n = await window.storage.get('console-names', false);
    if(n && n.value) consoleNames = JSON.parse(n.value) || {};
  }catch(e){}
  consolePrefsState = 2;
  if(joinPcInOrder()) saveConsolePrefs();
  try{ renderSystemChips(); }catch(e){}
}
function saveConsolePrefs(){
  try{ window.storage.set('console-order', JSON.stringify(consoleOrder), false); }catch(e){}
  try{ window.storage.set('console-names', JSON.stringify(consoleNames), false); }catch(e){}
}
const consoleLabel = sys => (consoleNames[sys] || sys);

// Your order first, then any console you haven't placed yet by number of games.
function orderedSystems(counts){
  const names = Object.keys(counts);
  // a Neo Geo tab you haven't placed yet goes right after Arcade, where its games were before
  const rank = n => { const i = consoleOrder.indexOf(n); return i !== -1 ? i : n === 'Neo Geo' && consoleOrder.includes('Arcade') ? consoleOrder.indexOf('Arcade') + 0.5 : Infinity; };
  return names.sort((a, b) => {
    const ra = rank(a), rb = rank(b);
    if(ra !== rb) return ra === Infinity ? 1 : rb === Infinity ? -1 : ra - rb;
    return counts[b] - counts[a];
  });
}

// Puts the visible consoles in the order given. They take the places those consoles already had in the saved
// order, so consoles that aren't on this tab keep theirs and Library and Backlog stay in step.
function applyConsoleOrder(arrangement){
  const full = consoleOrder.slice();
  arrangement.forEach(n => { if(!full.includes(n)) full.push(n); });
  const slots = [];
  full.forEach((n, i) => { if(arrangement.includes(n)) slots.push(i); });
  slots.forEach((slot, k) => { full[slot] = arrangement[k]; });
  consoleOrder = full;
  saveConsolePrefs();
}

// Arrange Consoles: holding a console on the console bar opens a full-screen list of this tab's consoles, one big row
// each. Touch: drag a row up or down by its handle, or anywhere on it after a short hold (moving sooner scrolls the
// list); the pencil renames. Controller: the confirm button picks the highlighted console up, up/down move it, confirm
// or Back puts it down, the button labelled Y renames, and Back with nothing picked up closes. Every move is saved
// straight away, in the same order Library and Backlog share.
const GRIP_SVG = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><g fill="currentColor"><circle cx="9" cy="6" r="1.7"/><circle cx="15" cy="6" r="1.7"/><circle cx="9" cy="12" r="1.7"/><circle cx="15" cy="12" r="1.7"/><circle cx="9" cy="18" r="1.7"/><circle cx="15" cy="18" r="1.7"/></g></svg>';
const PENCIL_SVG = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" d="M4 20h4L19 9l-4-4L4 16v4zM13.5 6.5l4 4"/></svg>';
// Every console in the Library or the Backlog, in the shared order: one list, so arranging it once puts both tabs
// (and any console that is only in one of them so far) in the same order.
function arrangeConsoleList(){
  const counts = {}, inLib = new Set(), inBacklog = new Set();
  libraryData.forEach(g => {
    if(!g.ConsoleName) return;
    const sys = barConsole(g.ConsoleName, g);
    counts[sys] = (counts[sys] || 0) + 1;
    (isBacklogGame(g) ? inBacklog : inLib).add(sys);
  });
  const where = sys => inLib.has(sys) && inBacklog.has(sys) ? '' : inLib.has(sys) ? 'Library only' : 'Backlog only';
  return { systems: orderedSystems(counts), where };
}

function openArrangeConsoles(startSys){
  if(document.getElementById('arrange-consoles')) return;
  const { systems, where } = arrangeConsoleList();
  if(!systems.length) return;
  const attr = t => String(t).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
  const pop = document.createElement('div');
  pop.id = 'arrange-consoles';
  pop.className = 'app-pop arrange-pop';
  pop.innerHTML = `<div class="arrange-card">
    <div class="arrange-head"><span class="arrange-title">Arrange Consoles</span><button class="btn-primary arrange-done" id="arrange-done">Done</button></div>
    <div class="arrange-list" id="arrange-list">${systems.map(sys => `
      <div class="arrange-row" role="button" tabindex="0" data-sys="${attr(sys)}">
        <span class="arrange-grip">${GRIP_SVG}</span>
        <span class="arrange-name">${attr(consoleLabel(sys))}${where(sys) ? `<small class="arrange-where">${where(sys)}</small>` : ''}</span>
        <button class="arrange-rename" aria-label="Rename ${attr(consoleLabel(sys))}">${PENCIL_SVG}</button>
      </div>`).join('')}
    </div>
    <div class="arrange-legend"><span class="arrange-touch">Drag a console to move it. The pencil renames it.</span><span class="arrange-pad"><b>B</b> pick up / put down &nbsp; <b>&uarr;&darr;</b> move &nbsp; <b>Y</b> rename</span></div>
  </div>`;
  document.body.appendChild(pop);
  const list = pop.querySelector('#arrange-list');
  const rows = () => Array.from(list.querySelectorAll('.arrange-row'));
  const save = () => { applyConsoleOrder(rows().map(r => r.getAttribute('data-sys'))); renderSystemChips(); };
  const padOn = () => document.body.classList.contains('pad-mode');
  let carried = null; // the row picked up with the controller

  const close = () => { drop(); save(); pop.remove(); }; // saving here fixes the order of consoles never moved too
  pop.querySelector('#arrange-done').addEventListener('click', close);

  const rename = (row) => {
    const sys = row.getAttribute('data-sys');
    renameConsoleTab(sys, () => {
      const name = consoleLabel(sys);
      row.querySelector('.arrange-name').firstChild.textContent = name;
      row.querySelector('.arrange-rename').setAttribute('aria-label', 'Rename ' + name);
      if(padOn() && window.GLTPad) window.GLTPad.focus(row);
    });
  };
  const pickUp = (row) => { carried = row; row.classList.add('carried'); };
  function drop(){
    if(!carried) return;
    carried.classList.remove('carried');
    carried = null;
    save();
  }
  const moveCarried = (dir) => {
    const row = carried;
    if(dir < 0 && row.previousElementSibling) list.insertBefore(row, row.previousElementSibling);
    else if(dir > 0 && row.nextElementSibling) list.insertBefore(row.nextElementSibling, row);
    row.scrollIntoView({ block: 'nearest' });
    if(window.GLTPad) window.GLTPad.focus(row);
  };

  rows().forEach(row => {
    // a tap does nothing (dragging moves it); the controller's confirm button picks it up or puts it down
    row.addEventListener('click', (e) => {
      if(e.target.closest('.arrange-rename') || !padOn()) return;
      if(carried === row) drop(); else { drop(); pickUp(row); }
    });
    row.querySelector('.arrange-rename').addEventListener('click', (e) => { e.stopPropagation(); drop(); rename(row); });
  });

  // Touch dragging. The handle picks the row up at once; the rest of the row after a short hold.
  let drag = null;
  list.addEventListener('touchmove', (e) => { if(drag && drag.lifted) e.preventDefault(); }, { passive: false });
  const place = () => {
    const row = drag.row;
    const lr = list.getBoundingClientRect();
    // swap with a neighbour once the finger passes its middle
    let prev = row.previousElementSibling, next = row.nextElementSibling;
    while(prev && drag.y < prev.getBoundingClientRect().top + prev.offsetHeight / 2){ list.insertBefore(row, prev); prev = row.previousElementSibling; }
    while(next && drag.y > next.getBoundingClientRect().top + next.offsetHeight / 2){ list.insertBefore(next, row); next = row.nextElementSibling; }
    const want = drag.y - lr.top + list.scrollTop - drag.grab;
    row.style.transform = `translateY(${want - row.offsetTop}px)`;
  };
  const lift = () => {
    drag.lifted = true;
    drop();
    drag.row.classList.add('dragging');
    try{ drag.row.setPointerCapture(drag.id); }catch(err){}
    drag.scroller = setInterval(() => { // the list slides when the finger is near its top or bottom
      const r = list.getBoundingClientRect();
      if(drag.y < r.top + 40) list.scrollTop -= 8;
      else if(drag.y > r.bottom - 40) list.scrollTop += 8;
      place();
    }, 16);
    place();
  };
  list.addEventListener('pointerdown', (e) => {
    const row = e.target.closest('.arrange-row');
    if(drag || !row || e.target.closest('.arrange-rename')) return;
    if(e.pointerType === 'mouse' && e.button !== 0) return;
    drag = { row, id: e.pointerId, y: e.clientY, y0: e.clientY, grab: e.clientY - row.getBoundingClientRect().top, lifted: false, timer: null, scroller: null };
    if(e.target.closest('.arrange-grip')){ e.preventDefault(); lift(); }
    else drag.timer = setTimeout(() => { if(drag && !drag.lifted) lift(); }, 250);
  });
  list.addEventListener('pointermove', (e) => {
    if(!drag || e.pointerId !== drag.id) return;
    drag.y = e.clientY;
    if(!drag.lifted){
      if(Math.abs(e.clientY - drag.y0) > 10){ clearTimeout(drag.timer); drag = null; } // that was a scroll
      return;
    }
    place();
  });
  const end = (e) => {
    if(!drag || e.pointerId !== drag.id) return;
    clearTimeout(drag.timer); clearInterval(drag.scroller);
    const d = drag; drag = null;
    if(!d.lifted) return;
    d.row.classList.remove('dragging');
    d.row.style.transform = '';
    save();
  };
  list.addEventListener('pointerup', end);
  list.addEventListener('pointercancel', end);
  list.addEventListener('contextmenu', (e) => e.preventDefault());

  // Controller keys while the list is the topmost window (gamepad.js asks first). Returns true when used.
  window.ArrangeConsoles = {
    key(name, confirmKey){
      const pops = document.querySelectorAll('.app-pop');
      if(!pop.isConnected || pops[pops.length - 1] !== pop) return false;
      const back = (name === 'a' || name === 'b') && name !== confirmKey;
      if(carried){
        if(name === 'up' || name === 'down'){ moveCarried(name === 'up' ? -1 : 1); return true; }
        if(name === confirmKey || back){ const row = carried; drop(); if(window.GLTPad) window.GLTPad.focus(row); return true; }
        return true; // nothing else while a console is picked up
      }
      if(back){ close(); return true; }
      if(name === 'x'){ // labelled Y on the Thor
        const f = window.GLTPad && window.GLTPad.focused();
        const row = f && f.closest ? f.closest('.arrange-row') : null;
        if(row && list.contains(row)) rename(row);
        return true;
      }
      return false;
    }
  };

  const first = rows().find(r => r.getAttribute('data-sys') === startSys) || rows()[0];
  if(first){
    first.scrollIntoView({ block: 'center' });
    if(padOn() && window.GLTPad) window.GLTPad.focus(first);
  }
}

function renameConsoleTab(sys, after){
  const old = document.getElementById('chip-rename'); if(old) old.remove();
  const esc2 = t => String(t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const pop = document.createElement('div');
  pop.id = 'chip-rename';
  pop.className = 'app-pop';
  pop.innerHTML = `<div class="app-pop-card">
    <div class="app-pop-title">Rename tab</div>
    <div class="app-pop-sub">${esc2(sys)}</div>
    <input type="text" id="chip-rename-input" value="${esc2(consoleLabel(sys))}" maxlength="40" style="width:100%;">
    <button class="btn-primary" id="chip-rename-save">Save</button>
    <button class="btn-ghost" id="chip-rename-reset">Use original name</button>
    <button class="btn-ghost" id="chip-rename-cancel">Cancel</button>
  </div>`;
  document.body.appendChild(pop);
  const done = () => { pop.remove(); renderSystemChips(); if(after) after(); };
  pop.querySelector('#chip-rename-save').addEventListener('click', () => {
    const v = pop.querySelector('#chip-rename-input').value.trim();
    if(v && v !== sys) consoleNames[sys] = v; else delete consoleNames[sys];
    saveConsolePrefs(); done();
  });
  pop.querySelector('#chip-rename-reset').addEventListener('click', () => { delete consoleNames[sys]; saveConsolePrefs(); done(); });
  pop.querySelector('#chip-rename-cancel').addEventListener('click', () => pop.remove());
  pop.addEventListener('click', (e) => { if(e.target === pop) pop.remove(); });
}

function renderSystemChips(){
  const chipRow = $('#system-chips');
  if(!consolePrefsState) loadConsolePrefs();
  const counts = {};
  const source = activeTab === 'year'
    ? libraryData.filter(g => {
        if(g.customConsole) return g.manualBeaten && g.manualBeatenDate;
        if(noSetBeaten(g.GameID)) return !!noSetMark(g.GameID).beatenDate;
        if(!g.HighestAwardKind || !g.HighestAwardDate) return false;
        return awardCountsInMode(g.HighestAwardKind, g.GameID);
      })
    : activeTab === 'backlog'
    ? libraryData.filter(isBacklogGame)
    : libraryData.filter(g => !isBacklogGame(g) && !(activeTab === 'library' && libraryHideDone && isGameAwarded(g)));
  source.forEach(g => { const sys = barConsole(g.ConsoleName, g); counts[sys] = (counts[sys] || 0) + 1; });
  const yearTab = activeTab === 'year'; // Beaten stays in order of games beaten, with your tab names
  const systems = yearTab ? Object.keys(counts).sort((a, b) => counts[b] - counts[a]) : orderedSystems(counts);
  const label = consoleLabel; // your tab names are used here too

  if(systems.length === 0){ chipRow.innerHTML = ''; chipRow.classList.remove('blades', 'logos'); return; }
  const attr = t => String(t).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');


  // The consoles are a ring of blades. The one you are on sits in the middle with its whole name, the two on
  // each side show a short name, and the rest are thin slivers.
  const chips = ['All', ...systems];
  const at = chips.indexOf(systemFilter);
  chipRow.classList.add('blades');
  chipRow.classList.toggle('logos', true);
  chipRow._blades = {
    chips, attr, yearTab,
    at: Math.max(0, at),
    known: at !== -1,
    full: sys => sys === 'All' ? 'All' : attr(label(sys)) + (yearTab ? ` (${counts[sys]})` : ''),
    count: sys => yearTab && sys !== 'All' ? counts[sys] : 0
  };
  wireBlades(chipRow);
  drawBlades(chipRow, chipRow._blades.at);
}

// Short names for the narrow blades beside the console you are on.
const BLADE_CODES = {
  nesfamicom:'NES', nes:'NES', famicomdisksystem:'FDS', snessuperfamicom:'SNES', snes:'SNES', supernintendo:'SNES',
  nintendo64:'N64', gamecube:'GCN', wii:'WII', wiiu:'WIIU', gameboy:'GB', gameboycolor:'GBC', gameboyadvance:'GBA',
  nintendods:'NDS', nintendodsi:'DSI', nintendo3ds:'3DS', virtualboy:'VB', pokemonmini:'PKMN', nintendoswitch:'NSW',
  genesismegadrive:'GEN', genesis:'GEN', megadrive:'MD', mastersystem:'SMS', gamegear:'GG', segacd:'SCD', '32x':'32X',
  saturn:'SAT', dreamcast:'DC', sg1000:'SG1K', playstation:'PS1', playstation2:'PS2', playstation3:'PS3',
  playstationportable:'PSP', playstationvita:'VITA', pcengineturbografx16:'PCE', pcengine:'PCE', turbografx16:'TG16',
  pcenginecdturbografxcd:'PCCD', pcfx:'PCFX', neogeopocket:'NGP', neogeocd:'NGCD', neogeo:'NEO', atari2600:'2600',
  atari5200:'5200', atari7800:'7800', atarilynx:'LYNX', atarijaguar:'JAG', atarijaguarcd:'JCD', arcade:'ARC',
  '3dointeractivemultiplayer':'3DO', colecovision:'CV', intellivision:'INTV', msx:'MSX', wonderswan:'WS',
  magnavoxodyssey2:'ODY2', vectrex:'VEC', appleii:'APL2', pc80008800:'PC88', amstradcpc:'CPC', fairchildchannelf:'CHF',
  arduboy:'ARDU', wasm4:'WASM', watarasupervision:'SV', megaduck:'DUCK', uzebox:'UZE', arcadia2001:'2001',
  intertonvc4000:'VC4K', elektortvgamescomputer:'TVGC', standalone:'SOLO', xbox:'XBOX', xbox360:'X360', pc:'PC',
  windows:'WIN', dos:'DOS', commodore64:'C64', amiga:'AMI', zxspectrum:'ZX', ports:'PORT', android:'AND'
};
const bladeNorm = s => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '');
function bladeCode(sys){
  if(sys === 'All') return 'ALL';
  const yours = consoleNames[sys];
  if(yours && yours.length <= 5) return yours.toUpperCase(); // a short name of your own is used as it is
  const known = BLADE_CODES[bladeNorm(sys)] || (yours && BLADE_CODES[bladeNorm(yours)]);
  if(known) return known;
  const name = String(yours || sys);
  if(name.length <= 5) return name.toUpperCase();
  const words = name.split(/[^A-Za-z0-9]+/).filter(Boolean);
  if(words.length > 1) return words.map(w => /^\d+$/.test(w) ? w : w[0]).join('').slice(0, 5).toUpperCase();
  return name.slice(0, 4).toUpperCase();
}

// The console's logo for the console bar , or '' when there is none and the
// name is shown as before. A name of your own is tried first, so a tab renamed Mega Drive gets the Mega Drive logo.
function consoleLogo(sys){
  if(typeof CONSOLE_LOGOS === 'undefined' || sys === 'All') return '';
  const yours = consoleNames[sys];
  const file = (yours && CONSOLE_LOGOS[bladeNorm(yours)]) || CONSOLE_LOGOS[bladeNorm(sys)];
  return file ? `logos/consoles/${file}.webp` : '';
}

// Draws the ring with the console at place `at` in the middle. The blades run in the consoles' own order from
// left to right, wrapping past the last one back to All.
function drawBlades(chipRow, at){
  const b = chipRow._blades;
  const n = b.chips.length;
  const right = Math.ceil((n - 1) / 2), left = n - 1 - right;
  const logos = chipRow.classList.contains('logos');
  const blade = (off) => {
    const sys = b.chips[((at + off) % n + n) % n];
    const d = Math.abs(off);
    const cls = d === 0 ? 'centre' + (b.known ? ' active' : '') : d === 1 ? 'near' : d === 2 ? 'near far' : 'sliver';
    const name = b.full(sys);
    // All keeps an outline wherever it is, so you can see where the list starts
    const logo = logos && d <= 2 ? consoleLogo(sys) : '';
    const count = logo && d === 0 && b.count(sys) ? `<span class="blade-count">(${b.count(sys)})</span>` : '';
    const inside = logo ? `<img src="${logo}" alt="" draggable="false">${count}` : d === 0 ? name : d <= 2 ? b.attr(bladeCode(sys)) : '';
    const hold = sys !== 'All' && !b.yearTab ? ' data-hold' : ''; // holding the controller's confirm button arranges them
    return `<button class="chip ${cls}${sys === 'All' && d ? ' first' : ''}" data-sys="${b.attr(sys)}" aria-label="${name}"${hold}>${inside}</button>`;
  };
  let l = '', r = '';
  for(let off = -left; off < 0; off++) l += blade(off);
  for(let off = 1; off <= right; off++) r += blade(off);
  // L and R at either end show which shoulder buttons change console. Tapping one does the same.
  chipRow.innerHTML = `<span class="blade-key" data-step="-1" aria-hidden="true">L</span><div class="blade-side left">${l}</div>${blade(0)}<div class="blade-side">${r}</div><span class="blade-key" data-step="1" aria-hidden="true">R</span>`;
}

// Changing console only changes the Library, Backlog and Beaten lists, and only one of them is on screen. Drawing all
// of them (plus Last Played and GotM, which don't depend on the console) is what made turning the blades slow, so
// the one on show is drawn now and the others when their tab is opened.
const staleViews = new Set();
const CONSOLE_VIEWS = { library: () => renderLibrary(), backlog: () => renderBacklog(), year: () => renderByYear() };
function renderForConsole(){
  try{ renderSystemChips(); }catch(e){}
  Object.keys(CONSOLE_VIEWS).forEach(t => staleViews.add(t));
  renderStaleView(activeTab);
  // any tab that isn't one of these three can't change the console, but just in case, draw everything
  if(!CONSOLE_VIEWS[activeTab]) renderLibraryViews();
  warmStaleViews();
}
function renderStaleView(tab){
  if(!staleViews.has(tab) || !CONSOLE_VIEWS[tab]) return;
  staleViews.delete(tab);
  try{ CONSOLE_VIEWS[tab](); }catch(e){}
}

// Something in the Library changed (a playtime, a last played date): drawn now when it is on screen, otherwise it is
// marked and drawn with the other hidden lists.
function libraryChanged(){
  if(activeTab === 'library'){ staleViews.delete('library'); renderLibrary(); return; }
  staleViews.add('library');
  warmStaleViews();
}

// The lists that aren't on screen are drawn quietly while the app is idle, one at a time, so switching tabs usually has
// nothing left to draw and the new tab shows at once. Not while a game runs, so the game keeps the CPU.
let staleWarmTimer = 0;
function warmStaleViews(){
  clearTimeout(staleWarmTimer);
  staleWarmTimer = setTimeout(function next(){
    const tab = Object.keys(CONSOLE_VIEWS).find(t => t !== activeTab && staleViews.has(t));
    if(!tab) return;
    let running = false;
    try{ running = !!thorBridge && thorBridge.gameRunning(); }catch(e){}
    if(running || document.hidden){ staleWarmTimer = setTimeout(next, 30000); return; }
    const go = () => { if(staleViews.has(tab) && tab !== activeTab) renderStaleView(tab); staleWarmTimer = setTimeout(next, 150); };
    if(window.requestIdleCallback) requestIdleCallback(go, { timeout: 3000 }); else go();
  }, 1500); // waits for things to settle, so a burst of updates is drawn once
}

function pickSystem(sys){
  // which way the ring turned, so the list can slide in from that side (motion.js)
  const b = $('#system-chips')._blades;
  let dir = 0;
  if(b && b.chips){
    const n = b.chips.length, from = b.chips.indexOf(systemFilter), to = b.chips.indexOf(sys);
    if(from !== -1 && to !== -1 && from !== to) dir = ((to - from + n) % n) <= n / 2 ? 1 : -1;
  }
  systemFilter = sys;
  renderForConsole();
  if(dir && window.Motion) Motion.consoleSwap(dir);
}

// Touch on the blades: a tap picks that console, a sideways drag turns the ring a console at a time, and holding
// one opens reorder mode. The row is redrawn while you drag, so the row itself follows your finger, not the blades.
let bladeTouchAt = 0;
function wireBlades(chipRow){
  if(chipRow._bladesWired) return;
  chipRow._bladesWired = true;
  // the controller held its confirm button on a console (gamepad.js sends "padhold", which doesn't bubble)
  chipRow.addEventListener('padhold', (e) => {
    const chip = e.target.closest ? e.target.closest('.chip[data-sys]') : null;
    const b = chipRow._blades;
    if(!chip || !b || b.yearTab || chip.getAttribute('data-sys') === 'All') return;
    openArrangeConsoles(chip.getAttribute('data-sys'));
  }, true);
  const STEP = 34; // how far a finger moves to turn the ring by one console
  let drag = null;
  const finish = (e, cancelled) => {
    if(!drag || e.pointerId !== drag.id) return;
    const d = drag;
    drag = null;
    clearTimeout(d.timer);
    try{ chipRow.releasePointerCapture(d.id); }catch(_){}
    if(!chipRow.classList.contains('blades')) return;
    bladeTouchAt = Date.now();
    if(d.moved){
      const sys = chipRow._blades.chips[d.at];
      if(sys !== systemFilter) pickSystem(sys); else renderSystemChips();
      return;
    }
    if(cancelled || d.held) return;
    const hit = document.elementFromPoint(e.clientX, e.clientY);
    const key = hit && hit.closest ? hit.closest('#system-chips .blade-key') : null;
    if(key){ bladeStep(chipRow, +key.getAttribute('data-step')); return; }
    const chip = hit && hit.closest ? hit.closest('#system-chips .chip') : null;
    if(chip && chip.getAttribute('data-sys') !== systemFilter) pickSystem(chip.getAttribute('data-sys'));
  };
  chipRow.addEventListener('pointerdown', (e) => {
    if(!chipRow.classList.contains('blades') || drag) return;
    if(e.pointerType === 'mouse' && e.button !== 0) return;
    const b = chipRow._blades;
    const chip = e.target.closest ? e.target.closest('.chip') : null;
    drag = { id: e.pointerId, x: e.clientX, x0: e.clientX, y0: e.clientY, at: b.at, moved: false, held: false, timer: null };
    try{ chipRow.setPointerCapture(e.pointerId); }catch(_){}
    if(chip && chip.getAttribute('data-sys') !== 'All' && !b.yearTab){
      const d = drag;
      d.timer = setTimeout(() => {
        if(drag !== d || d.moved) return;
        d.held = true; openArrangeConsoles(chip.getAttribute('data-sys'));
      }, 600);
    }
  });
  chipRow.addEventListener('pointermove', (e) => {
    if(!drag || e.pointerId !== drag.id || drag.held) return;
    if(Math.hypot(e.clientX - drag.x0, e.clientY - drag.y0) > 10) clearTimeout(drag.timer);
    const steps = Math.trunc((e.clientX - drag.x) / STEP);
    if(!steps) return;
    const n = chipRow._blades.chips.length;
    drag.x += steps * STEP;
    drag.moved = true;
    drag.at = ((drag.at - steps) % n + n) % n; // dragging left brings the next console in
    drawBlades(chipRow, drag.at);
  });
  chipRow.addEventListener('pointerup', (e) => finish(e, false));
  chipRow.addEventListener('pointercancel', (e) => finish(e, true));
  chipRow.addEventListener('contextmenu', (e) => { if(chipRow.classList.contains('blades')) e.preventDefault(); });
  // The controller (and a mouse) picks a blade with a plain click. A touch was already dealt with above.
  chipRow.addEventListener('click', (e) => {
    if(!chipRow.classList.contains('blades') || Date.now() - bladeTouchAt < 500) return;
    const key = e.target.closest ? e.target.closest('.blade-key') : null;
    if(key){ bladeStep(chipRow, +key.getAttribute('data-step')); return; }
    const chip = e.target.closest ? e.target.closest('.chip') : null;
    if(chip) pickSystem(chip.getAttribute('data-sys'));
  });
}

// The console before (-1) or after (1) the one in the middle, as L and R do.
function bladeStep(chipRow, step){
  const b = chipRow._blades;
  if(!b || !step) return;
  const n = b.chips.length;
  pickSystem(b.chips[((b.at + step) % n + n) % n]);
}

// Title comparison everywhere ignores case and accents ("Pokémon" = "Pokemon"). Lists fold every title on each
// redraw, and a sort does it twice per comparison, so the answers are kept (a few thousand short strings at most).
const foldMemo = new Map();
function foldText(s){
  const str = String(s == null ? '' : s);
  let out = foldMemo.get(str);
  if(out === undefined){
    out = str.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    if(foldMemo.size > 8000) foldMemo.clear();
    foldMemo.set(str, out);
  }
  return out;
}

// Sorting ignores leading tags like "~Hack~", so those games sort under their real title.
const sortTitleMemo = new Map();
function sortableTitle(title){
  const str = String(title || '');
  let out = sortTitleMemo.get(str);
  if(out === undefined){
    out = foldText(str.replace(/^(?:~[^~]*~\s*)+/, ''));
    if(sortTitleMemo.size > 8000) sortTitleMemo.clear();
    sortTitleMemo.set(str, out);
  }
  return out;
}
// The same order localeCompare gives, without setting up the comparison again for every pair.
const titleCollator = new Intl.Collator();
function compareTitles(a, b){
  return titleCollator.compare(sortableTitle(a.Title), sortableTitle(b.Title));
}

// Where a game falls in the Award column: 0 mastered, 1 beaten, 2 in progress.
function awardRank(g){
  if(g.customConsole) return g.manualBeaten ? 1 : 2;
  const info = awardInfo(g.HighestAwardKind, g.GameID);
  return !info ? 2 : (info.label.startsWith('Mastered') ? 0 : 1);
}

// The first press on a Library heading sorts this way, the next press the other way. Game has a third press
// that goes back to the usual order.
const LIBRARY_SORT_FIRST = { Title: 'asc', HighestAwardKind: 'asc', pct: 'desc', estHours: 'asc', lastPlayed: 'desc' };
function pressLibrarySort(k){
  if(k === 'Title'){
    if(librarySort.key !== 'Title'){ librarySort.key = 'Title'; librarySort.dir = 'asc'; }
    else if(librarySort.dir === 'asc') librarySort.dir = 'desc';
    else{ librarySort.key = ''; librarySort.dir = 'asc'; }
  }else if(librarySort.key === k){
    librarySort.dir = librarySort.dir === 'asc' ? 'desc' : 'asc';
  }else{
    librarySort.key = k;
    librarySort.dir = LIBRARY_SORT_FIRST[k] || 'desc';
  }
}
// The Backlog starts A to Z, so the first press on Game turns it round. Achievements is most points first.
function pressBacklogSort(k){
  if(backlogSort.key === k) backlogSort.dir = backlogSort.dir === 'asc' ? 'desc' : 'asc';
  else{ backlogSort.key = k; backlogSort.dir = k === 'Title' ? 'asc' : 'desc'; }
}

// Whether a game shows as done in the current mode (the same rule awardPill() uses).
function isGameAwarded(g){
  if(g.customConsole) return !!g.manualBeaten;
  return awardCountsInMode(g.HighestAwardKind, g.GameID) || noSetBeaten(g.GameID);
}

// A manually added RA game stays in the Backlog until RA reports progress; a non-RA game until
// "Now Playing" is ticked. Beaten without started counts as started (older saves).
function isBacklogGame(g){
  if(g.manual !== true) return false;
  if(!g.customConsole) return !noSetStarted(g.GameID); // a game with no set leaves when you tick Now Playing or beat it
  const started = g.manualStarted === true || g.manualBeaten === true;
  return !started;
}

function renderLibrary(){
  const wrap = $('#lib-table-wrap');
  const searchVal = foldText($('#lib-search').value || '');
  let rows = libraryData.filter(g =>
    !isBacklogGame(g) &&
    !isSubsetGame(g) &&
    !(libraryHideDone && isGameAwarded(g)) &&
    foldText(g.Title).includes(searchVal) &&
    (systemFilter === 'All' || barConsole(g.ConsoleName, g) === systemFilter)
  );
  // playtime with port time added, for the games being shown (only the Playtime sort uses it)
  rows.forEach(g => { const e = ptWithPorts(g.GameID, estHoursCache[g.GameID]); g.estHours = (e && e.hours) ?? -1; });

  const { key, dir } = librarySort;
  const byTitle = compareTitles;
  if(!key || key === 'Title'){
    rows = rows.slice().sort((a, b) => (key && dir === 'desc' ? -1 : 1) * byTitle(a, b));
  }else{
    // What a game is sorted by in this column, or null when it has nothing (never played, no playtime yet).
    // Those stay at the bottom whichever way the column is sorted.
    const value = (g) => {
      if(key === 'HighestAwardKind') return awardRank(g);
      if(key === 'lastPlayed'){ const d = parseRADate(g.lastPlayed); return d ? d.getTime() : null; }
      if(key === 'estHours'){
        if(g.customConsole){ const sec = customPlaySeconds(g); return sec >= 30 ? sec / 3600 : null; }
        return g.estHours >= 0 ? g.estHours : null;
      }
      return Number(g[key]) || 0;
    };
    const sign = dir === 'asc' ? 1 : -1;
    rows = rows.map(g => ({ g, v: value(g) })).sort((a, b) => {
      if((a.v === null) !== (b.v === null)) return a.v === null ? 1 : -1;
      if(a.v !== b.v) return (a.v < b.v ? -1 : 1) * sign;
      return byTitle(a.g, b.g);
    }).map(x => x.g);
  }

  // Default order: the three most recently played (on the picked console, if any), then by name.
  let recentSet = null; // the games shown first, with a label over them
  if(!key && !searchVal){
    const recent = rows
      .filter(g => parseRADate(g.lastPlayed))
      .sort((a, b) => parseRADate(b.lastPlayed) - parseRADate(a.lastPlayed))
      .slice(0, 3);
    if(recent.length){
      const picked = new Set(recent);
      rows = [...recent, ...rows.filter(g => !picked.has(g))];
      recentSet = picked;
    }
  }

  $('#lib-count').textContent = rows.length ? `(${rows.length} ${rows.length === 1 ? 'game' : 'games'})` : '';

  if(rows.length === 0){
    wrap.innerHTML = `<div class="empty">${libraryHideDone && !searchVal && systemFilter === 'All' ? 'No games in progress.' : 'No games match.'}</div>`;
    return;
  }

  if(gameView === 'tile'){ renderTiles(wrap, rows, recentSet, false); return; }

  const showAward = !libraryHideDone; // with beaten games hidden, every game left is in progress
  const cols = showAward ? 5 : 4;
  setGamesHtml(wrap, `
      <table class="lib-table">
        <thead><tr>
          <th data-key="Title">Game</th>
          ${showAward ? '<th data-key="HighestAwardKind">Award</th>' : ''}
          <th data-key="pct">Progress</th>
          <th data-key="estHours" title="In-progress games: estimated active playtime. Beaten/completed games: time from first unlock to the award.">Playtime</th>
          <th data-key="lastPlayed">Last played</th>
        </tr></thead>
        <tbody>
          ${rows.map((g, i) => {
          const label = recentSet
            ? (i === 0 ? `<tr class="lib-sec"><td colspan="${cols}">RECENTLY PLAYED</td></tr>`
              : (i === recentSet.size ? `<tr class="lib-sec alt"><td colspan="${cols}">ALL GAMES A\u2013Z</td></tr>` : ''))
            : '';
          const isCustom = g.customConsole === true;
          const est = ptWithPorts(g.GameID, estHoursCache[g.GameID]);
          const hoursLabel = isCustom ? (customPlaytimeHtml(g) || '—') : (est ? formatDuration(est, true) : ptPendingHtml(g));
          const awardCell = isCustom
            ? (g.manualBeaten ? '<span class="pill pill-teal">Beaten</span>' : '<span class="pill pill-muted">In progress</span>')
            : awardPill(g.HighestAwardKind, g.GameID);
          const isHardcoreMode = statsMode === 'hardcore';
          const awardedForMode = isHardcoreMode ? Number(g.NumAwardedHardcore || 0) : Number(g.NumAwarded || 0);
          const pctForMode = Number(g.MaxPossible) ? Math.round((awardedForMode / Number(g.MaxPossible)) * 100) : 0;
          const progressCell = isCustom
            ? '<span style="color:var(--muted);font-size:0.75rem;">—</span>'
            : `
                <div class="bar">
                  <div class="progress-track"><div class="progress-fill ${pctForMode>=100?'complete':''} ${isHardcoreMode?'hardcore':''}" style="width:${pctForMode}%"></div></div>
                </div>
                <span style="font-family:'Space Mono',monospace;font-size:0.6875rem;color:var(--muted)">${awardedForMode}/${g.MaxPossible} · ${pctForMode}%</span>
              `;
          const lastPlayedLabel = isCustom
            ? (g.lastPlayed ? timeAgoShort(g.lastPlayed) : (parseLocalDay(g.manualBeatenDate) ? shortDay(parseLocalDay(g.manualBeatenDate)) : 'Never'))
            : (g.lastPlayed ? timeAgoShort(g.lastPlayed) : 'Never');
          return label + `
            <tr data-game-id="${g.GameID}">
              <td><div class="g-title"><img src="${imgUrl(g.ImageIcon)}" alt="" loading="lazy" decoding="async"><span>${esc(g.Title)}${preRaStar(g.GameID)}${typeof revisedStar === 'function' ? revisedStar(g) : ''}${typeof newPortDotHtml === 'function' ? newPortDotHtml(g) : ''}</span>${g.manual ? `<button class="manual-remove" data-remove-id="${g.GameID}" title="Remove">✕</button>` : ''}</div></td>
              ${showAward ? `<td>${awardCell}</td>` : ''}
              <td>${progressCell}</td>
              <td style="font-family:'Space Mono',monospace;font-size:0.75rem;color:var(--gold)">${hoursLabel}</td>
              <td style="color:var(--muted);font-size:0.75rem;">${lastPlayedLabel}</td>
            </tr>
          `;
        }).join('')}
        </tbody>
      </table>
    `);
}

// Cart view (Display, Tile Display), for the Library and Backlog tiles: the app looks for a picture of the game's cartridge or disc and answers
// at this address. The address is the same every time for a game, so a list that is drawn again stays identical.
// A game with no picture of its cartridge gets one made from its console's blank shell and its cover.
const CART_ART_BASE = 'https://appassets.androidplatform.net/cart/art';
function cartArtAvailable(){
  return !!window.ThorBridge;
}
function cartArtHtml(g){
  if(gameArt !== 'cart' || !cartArtAvailable()) return '';
  const title = String(g.Title || '');
  if(!title || !g.ConsoleName) return '';
  // g: the game (for the cover you picked), i: its usual picture, h: a hack or the like, which never takes the
  // original game's cartridge or cover
  const tagged = /^\s*~/.test(title) ? '&h=1' : '';
  // the box art its profile found, when it has been opened; else the picture the list has
  const found = typeof cachedBoxArt === 'function' ? cachedBoxArt(g.GameID) : '';
  const pic = found || imgUrl(g.ImageBoxArt || g.ImageIcon || '');
  // v: pictures are kept for a week, so raise it when a fix should make the app look at them all again
  const src = `${CART_ART_BASE}?v=2&t=${encodeURIComponent(title)}&c=${encodeURIComponent(g.ConsoleName)}&g=${encodeURIComponent(g.GameID)}&i=${encodeURIComponent(pic)}${tagged}`;
  return `<img class="media" src="${src}" alt="" loading="lazy" decoding="async" draggable="false">`;
}

// Cart view: a cartridge or disc picture that loads takes the icon's place in its tile. One that isn't there is
// taken away and the tile stays as it was. These events don't bubble, so they are caught on the way down.
function wireCartArt(wrap){
  if(wrap.cartArtWired) return;
  wrap.cartArtWired = true;
  wrap.addEventListener('load', (e) => {
    const img = e.target;
    if(img && img.classList && img.classList.contains('media') && img.parentNode) img.parentNode.classList.add('has-media');
  }, true);
  wrap.addEventListener('error', (e) => {
    const img = e.target;
    if(img && img.classList && img.classList.contains('media')) img.remove();
  }, true);
}

// Tile view (Display): the Last Played cards, in a grid with 3 to 5 tiles per row.
function tileHtml(g, backlog){
  const isCustom = g.customConsole === true;
  const remove = g.manual ? `<button class="manual-remove tile-remove" data-remove-id="${g.GameID}" title="Remove">✕</button>` : '';
  let badge = '', foot = '';
  if(backlog){
    const n = isCustom ? 'Not on RA' : (Number(g.MaxPossible) || 0) + ' achievements';
    foot = `<div class="cart-progress-group"><div class="prog-lbl"><span>${n}</span></div></div>`;
  }else if(isCustom){
    // a game RetroAchievements doesn't track: the time counted on this device (or its play log), when there is any
    const played = customPlaytimeHtml(g);
    foot = `<div class="cart-progress-group"><div class="prog-lbl"><span>${g.manualBeaten ? 'Beaten' : 'In progress'}</span></div>${played ? `<div class="hours">${played}</div>` : ''}</div>`;
  }else{
    const hard = statsMode === 'hardcore';
    const total = Number(g.MaxPossible) || 0;
    const earned = hard ? Number(g.NumAwardedHardcore || 0) : Number(g.NumAwarded || 0);
    const pct = total ? Math.round((earned / total) * 100) : 0;
    const est = ptWithPorts(g.GameID, estHoursCache[g.GameID]);
    const hoursHtml = est
      ? `<span class="val" style="color:var(--gold)">${est.real ? '' : '≈ '}${formatDuration(est)}</span>`
      : ptPendingHtml(g);
    const award = isGameAwarded(g) ? awardInfo(g.HighestAwardKind, g.GameID) : null;
    if(award) badge = `<span class="pill pill-corner ${award.cls}">${award.label}</span>`;
    foot = `<div class="cart-progress-group">
              <div class="progress-track"><div class="progress-fill ${pct >= 100 ? 'complete' : ''} ${hard ? 'hardcore' : ''}" style="width:${pct}%"></div></div>
              <div class="prog-lbl"><span>${earned}/${total}</span><span>${pct}%</span></div>
              <div class="hours">${hoursHtml}</div>
            </div>`;
  }
  return `<div class="cart" data-game-id="${g.GameID}">
      <div class="art-wrap"><img class="art" src="${imgUrl(g.ImageIcon)}" alt="${esc(g.Title)}" loading="lazy" decoding="async">${cartArtHtml(g)}${badge}${remove}${typeof newPortDotHtml === 'function' ? newPortDotHtml(g) : ''}</div>
      <div class="body"><p class="title">${esc(g.Title)}${preRaStar(g.GameID)}${typeof revisedStar === 'function' ? revisedStar(g) : ''}</p><p class="console">${esc(g.ConsoleName || '')}</p>${foot}</div>
    </div>`;
}

// rows: games in order. recentSet: the games to show first under a "Recently played" label, or null.
function renderTiles(wrap, rows, recentSet, backlog){
  const cols = Math.min(6, Math.max(1, tileCols));
  const first = recentSet ? rows.filter(g => recentSet.has(g)) : [];
  const rest = recentSet ? rows.filter(g => !recentSet.has(g)) : rows;
  let html = '';
  if(first.length){
    html += `<div class="tile-sec">RECENTLY PLAYED</div><div class="tile-grid cols-${cols}" style="--tile-cols:${cols}">${first.map(g => tileHtml(g, backlog)).join('')}</div>`;
    html += '<div class="tile-sec alt">ALL GAMES A\u2013Z</div>';
  }
  html += `<div class="tile-grid cols-${cols}" style="--tile-cols:${cols}">${rest.map(g => tileHtml(g, backlog)).join('')}</div>`;
  setGamesHtml(wrap, html);
}

// Tiles off screen aren't laid out until they scroll near it (content-visibility in the stylesheet), so the browser
// needs a guess at their height. The first few rows are measured for it.
function guessTileHeight(wrap){
  const grids = wrap ? wrap.querySelectorAll('.tile-grid') : [];
  const grid = grids[grids.length - 1];
  if(!grid || !grid.offsetWidth) return; // a list, or on a tab that isn't open: measured when it is
  const cols = Math.min(6, Math.max(1, tileCols));
  const tiles = Array.from(grid.children).slice(0, cols * 3);
  if(!tiles.length) return;
  tiles.forEach(t => { t.style.contentVisibility = 'visible'; });
  const cs = getComputedStyle(tiles[0]);
  const edge = ['paddingTop', 'paddingBottom', 'borderTopWidth', 'borderBottomWidth'].reduce((n, k) => n + (parseFloat(cs[k]) || 0), 0);
  const rows = tiles.filter((t, i) => i % cols === 0).map(t => t.offsetHeight - edge);
  tiles.forEach(t => { t.style.contentVisibility = ''; });
  const h = rows.reduce((n, x) => n + x, 0) / rows.length;
  if(h > 0) wrap.style.setProperty('--tile-h', Math.round(h) + 'px');
}
function guessOpenTileHeight(){
  const wrap = document.querySelector('#tab-library.active #lib-table-wrap, #tab-backlog.active #backlog-table-wrap');
  if(wrap) guessTileHeight(wrap);
}
let tileGuessTimer = 0;
window.addEventListener('resize', () => { clearTimeout(tileGuessTimer); tileGuessTimer = setTimeout(guessOpenTileHeight, 200); });

// Puts a game list (tiles or table) on the page. A sync or a tab switch often asks for the list that is already
// showing, and building hundreds of tiles again for nothing is the slow part, so that case is skipped.
function setGamesHtml(wrap, html){
  wireGames(wrap);
  if(wrap.gamesHtml === html && wrap.querySelector('.tile-grid, .lib-table')) return;
  const asked = [gameView, gameArt, tileCols, systemFilter, libraryHideDone, librarySort.key, librarySort.dir, backlogSort.key, backlogSort.dir,
    $('#lib-search').value, $('#backlog-search').value].join('|');
  const back = wrap.gamesAsked === asked ? holdTilePlace(wrap) : null;
  wrap.gamesAsked = asked;
  wrap.gamesHtml = html;
  wrap.innerHTML = html;
  guessTileHeight(wrap);
  if(back) back();
}
// New tiles don't have their real heights until they are near the screen, so when the same list is drawn again with
// something changed (a playtime that came in), the page would move under you. This remembers where the first games on
// screen are and gives back a function that puts them there again. A few games are remembered, since one of them may
// have just moved to Recently played or been removed: the page follows the one that moved least.
function holdTilePlace(wrap){
  const box = wrap.getBoundingClientRect();
  if(!box.height || box.top >= 0 || !wrap.querySelector('.tile-grid')) return null; // not on screen, or at its top
  const seen = [];
  for(const t of wrap.querySelectorAll('.tile-grid .cart')){
    const r = t.getBoundingClientRect();
    if(r.bottom <= 0) continue;
    seen.push({ id: t.getAttribute('data-game-id'), top: r.top });
    if(seen.length === 4) break;
  }
  return () => {
    let shift = null;
    seen.forEach(s => {
      const now = wrap.querySelector(`.tile-grid .cart[data-game-id="${s.id}"]`);
      if(!now) return;
      const d = now.getBoundingClientRect().top - s.top;
      if(shift === null || Math.abs(d) < Math.abs(shift)) shift = d;
    });
    if(shift) window.scrollBy({ top: shift, behavior: 'instant' });
  };
}

// One click handler for the whole list, set up once: a tile or table row opens the game, ✕ removes a manually
// added game, and a column heading in the Library table sorts by it.
function wireGames(wrap){
  if(wrap.gamesWired) return;
  wrap.gamesWired = true;
  wireCartArt(wrap);
  wrap.addEventListener('click', (e) => {
    const hit = (sel) => { const el = e.target.closest(sel); return el && wrap.contains(el) ? el : null; };
    const remove = hit('.manual-remove');
    if(remove){
      e.stopPropagation();
      removeManualGame(Number(remove.getAttribute('data-remove-id')));
      return;
    }
    const th = hit('th[data-key]');
    if(th){
      const k = th.getAttribute('data-key');
      if(wrap.id === 'backlog-table-wrap'){ pressBacklogSort(k); renderBacklog(); }
      else{ pressLibrarySort(k); renderLibrary(); if(k === 'estHours') loadAllPlaytimes(); }
      return;
    }
    const game = hit('.cart, .lib-table tbody tr:not(.lib-sec)');
    if(game) openGameModal(Number(game.getAttribute('data-game-id')));
  });
}

// A backlog game's total points come from RetroAchievements' list for its console (kept for a week, so this is
// one request per console at most). They are kept in their own saved list, by game. Keeping them on the games
// themselves lost them: a sync reads the backlog from storage again and puts fresh copies in the library.
const BACKLOG_POINTS_KEY = 'backlog-points';
let backlogPoints = null; // game id -> points, null until the saved list has been read
let backlogPointsReading = false;
const backlogPointsAsked = new Set();
function backlogPointsOf(g){
  if(g.customConsole) return null;
  if(g.Points != null) return Number(g.Points);
  const p = backlogPoints ? backlogPoints[g.GameID] : null;
  return p != null ? Number(p) : null;
}
function fillBacklogPoints(rows){
  if(backlogPoints === null){
    if(backlogPointsReading) return;
    backlogPointsReading = true;
    (async () => {
      let saved = {};
      try{
        const r = await window.storage.get(BACKLOG_POINTS_KEY, false);
        const v = r && r.value ? JSON.parse(r.value) : null;
        if(v && typeof v === 'object') saved = v;
      }catch(e){}
      backlogPoints = saved;
      renderBacklog(); // draws what was saved, and asks for the rest
    })();
    return;
  }
  const need = rows.filter(g => !g.customConsole && g.ConsoleID && backlogPointsOf(g) === null && !backlogPointsAsked.has(g.GameID));
  if(!need.length || typeof getGameListForConsole !== 'function') return;
  need.forEach(g => backlogPointsAsked.add(g.GameID));
  const consoles = [...new Set(need.map(g => Number(g.ConsoleID)))];
  (async () => {
    let found = 0;
    for(const cid of consoles){
      try{
        const list = await getGameListForConsole(cid);
        const byId = new Map((list || []).map(x => [Number(x.ID ?? x.id), x]));
        need.forEach(g => {
          const hit = Number(g.ConsoleID) === cid ? byId.get(Number(g.GameID)) : null;
          const pts = hit ? (hit.Points ?? hit.points) : null;
          if(pts != null){ backlogPoints[g.GameID] = Number(pts); found++; }
        });
      }catch(e){
        need.forEach(g => { if(Number(g.ConsoleID) === cid) backlogPointsAsked.delete(g.GameID); }); // offline: ask again later
      }
    }
    if(!found) return;
    try{ await window.storage.set(BACKLOG_POINTS_KEY, JSON.stringify(backlogPoints), false); }catch(e){}
    renderBacklog();
  })();
}

// Games added but not played yet.
function renderBacklog(){
  const wrap = $('#backlog-table-wrap');
  if(!wrap) return;
  const searchInput = $('#backlog-search');
  const searchVal = foldText(searchInput ? searchInput.value : '');
  let rows = libraryData.filter(g =>
    isBacklogGame(g) &&
    foldText(g.Title).includes(searchVal) &&
    (systemFilter === 'All' || barConsole(g.ConsoleName, g) === systemFilter)
  );
  fillBacklogPoints(rows);
  const byTitle = compareTitles;
  const sign = backlogSort.dir === 'asc' ? 1 : -1;
  if(backlogSort.key === 'points'){
    // games with no points to show (not on RetroAchievements, or not looked up yet) stay at the bottom either way
    const pts = backlogPointsOf;
    rows = rows.slice().sort((a, b) => {
      const av = pts(a), bv = pts(b);
      if((av === null) !== (bv === null)) return av === null ? 1 : -1;
      if(av !== bv) return (av < bv ? -1 : 1) * sign;
      return byTitle(a, b);
    });
  }else{
    rows = rows.slice().sort((a, b) => sign * byTitle(a, b));
  }

  const countEl = $('#backlog-count');
  if(countEl) countEl.textContent = rows.length ? `(${rows.length} ${rows.length === 1 ? 'game' : 'games'})` : '';

  if(rows.length === 0){
    wrap.innerHTML = '<div class="empty">Nothing in your backlog. Add a game to start tracking it.</div>';
    return;
  }

  if(gameView === 'tile'){ renderTiles(wrap, rows, null, true); return; }

  const showSystem = systemFilter === 'All'; // on one console's list every row would say the same thing
  setGamesHtml(wrap, `
      <table class="lib-table">
        <thead><tr>
          <th data-key="Title">Game</th>
          ${showSystem ? '<th>System</th>' : ''}
          <th data-key="points">Achievements</th>
        </tr></thead>
        <tbody>
          ${rows.map(g => `
            <tr data-game-id="${g.GameID}">
              <td><div class="g-title"><img src="${imgUrl(g.ImageIcon)}" alt="" loading="lazy" decoding="async"><span>${esc(g.Title)}${preRaStar(g.GameID)}${typeof revisedStar === 'function' ? revisedStar(g) : ''}${typeof newPortDotHtml === 'function' ? newPortDotHtml(g) : ''}</span>${g.manual ? `<button class="manual-remove" data-remove-id="${g.GameID}" title="Remove">✕</button>` : ''}</div></td>
              ${showSystem ? `<td style="color:var(--muted);font-size:0.75rem;">${esc(g.ConsoleName || '—')}</td>` : ''}
              <td style="font-family:'Space Mono',monospace;font-size:0.75rem;color:var(--muted)">${g.customConsole ? 'Not on RA' : (Number(g.MaxPossible) || 0) + (backlogPointsOf(g) != null ? ' / ' + backlogPointsOf(g) + ' pts' : '')}</td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    `);
}

// Small floating label with a game's title, used when a Beaten by Year tile is held.
let yearTipEl = null, yearTipTimer = null;
function showYearTip(item){
  if(!yearTipEl){
    yearTipEl = document.createElement('div');
    yearTipEl.className = 'year-tip';
    document.body.appendChild(yearTipEl);
  }
  yearTipEl.textContent = item.getAttribute('title') || '';
  yearTipEl.classList.add('show');
  const r = item.getBoundingClientRect();
  const w = yearTipEl.offsetWidth, h = yearTipEl.offsetHeight;
  const left = Math.max(8, Math.min(window.innerWidth - w - 8, r.left + r.width / 2 - w / 2));
  const top = r.top - h - 8 >= 8 ? r.top - h - 8 : r.bottom + 8;
  yearTipEl.style.left = left + 'px';
  yearTipEl.style.top = top + 'px';
  clearTimeout(yearTipTimer);
  yearTipTimer = setTimeout(hideYearTip, 2500);
}
function hideYearTip(){
  if(yearTipEl) yearTipEl.classList.remove('show');
}
window.addEventListener('scroll', hideYearTip, { passive: true });

function renderByYear(){
  const el = $('#year-wrap');
  wireYearItems(el);
  const raBeaten = libraryData.filter(g => {
    if(g.customConsole || !g.HighestAwardKind || !g.HighestAwardDate) return false;
    if(systemFilter !== 'All' && barConsole(g.ConsoleName, g) !== systemFilter) return false;
    return awardCountsInMode(g.HighestAwardKind, g.GameID);
  });
  const manualBeaten = libraryData.filter(g =>
    (g.customConsole ? g.manualBeaten && g.manualBeatenDate : noSetBeaten(g.GameID) && noSetMark(g.GameID).beatenDate) &&
    (systemFilter === 'All' || barConsole(g.ConsoleName, g) === systemFilter)
  );
  const done = [...raBeaten, ...manualBeaten];
  if(done.length === 0){
    el.innerHTML = '<div class="empty">No completions yet. Beat or master a game and it\'ll show up here.</div>';
    el.yearHtml = '';
    return;
  }

  const casualFirst = { 'beaten-softcore': 0, 'completed': 1, 'beaten-hardcore': 2, 'mastered': 3 };
  const byYear = {};
  done.forEach(g => {
    let year;
    if(g.customConsole || noSetBeaten(g.GameID)){
      const d = parseLocalDay(g.customConsole ? g.manualBeatenDate : noSetMark(g.GameID).beatenDate);
      if(!d) return;
      year = d.getFullYear();
    }else{
      const parsed = parseRADate(g.HighestAwardDate);
      if(!parsed) return;
      year = parsed.getFullYear();
    }
    if(!byYear[year]) byYear[year] = [];
    byYear[year].push(g);
  });

  const years = Object.keys(byYear).sort((a,b) => b - a);
  const html = years.map(year => {
    const games = byYear[year].slice().sort((a,b) =>
      (casualFirst[a.HighestAwardKind] ?? (a.customConsole ? -1 : 9)) - (casualFirst[b.HighestAwardKind] ?? (b.customConsole ? -1 : 9))
    );
    return `
        <div class="year-group">
          <div class="year-heading">${year} <span class="n">${games.length} completion${games.length===1?'':'s'}</span></div>
          <div class="year-icons">
            ${games.map(g => {
              // Only Mastered gets a pill; a plain beat is what this tab shows anyway.
              const award = g.customConsole ? null : awardInfo(g.HighestAwardKind, g.GameID);
              const pill = award && award.label.startsWith('Mastered')
                ? `<span class="pill pill-year ${award.cls}">Mastered</span>`
                : award && award.label === 'Beaten (casual)' ? `<span class="pill pill-year ${award.cls}">Casual</span>` : '';
              return `
              <div class="year-item" data-game-id="${g.GameID}" title="${esc(g.Title)}">
                <img src="${imgUrl(g.ImageIcon)}" alt="${esc(g.Title)}" loading="lazy" decoding="async">
                ${pill}${typeof revisedStar === 'function' && !g.customConsole && revisedStar(g) ? '<span class="year-revised" title="Set revised: new achievements since you beat it">*</span>' : ''}
              </div>
            `;
            }).join('')}
          </div>
        </div>
      `;
  }).join('');
  // A sync often draws the same grid again; building every icon again for nothing is skipped
  if(el.yearHtml === html && el.querySelector('.year-group')) return;
  el.yearHtml = html;
  el.innerHTML = html;
}

// Taps and long presses on the Beaten icons, set up once on the grid instead of on every icon each time it's drawn.
function wireYearItems(el){
  if(el.yearWired) return;
  el.yearWired = true;
  let lastLongPress = 0;
  let holdTimer = null, startX = 0, startY = 0, held = false, holdItem = null;
  const itemOf = (e) => { const it = e.target.closest ? e.target.closest('.year-item') : null; return it && el.contains(it) ? it : null; };
  const cancelHold = () => { clearTimeout(holdTimer); holdTimer = null; };
  el.addEventListener('click', (e) => {
    const item = itemOf(e);
    if(!item) return;
    if(Date.now() - lastLongPress < 600) return; // letting go of a long press isn't a tap
    openGameModal(Number(item.getAttribute('data-game-id')));
  });
  // Holding a tile shows the game's title (no hover on touch screens).
  el.addEventListener('touchstart', (e) => {
    holdItem = itemOf(e);
    held = false;
    cancelHold();
    if(!holdItem) return;
    const t = e.touches[0];
    startX = t.clientX; startY = t.clientY;
    const it = holdItem;
    holdTimer = setTimeout(() => { held = true; showYearTip(it); }, 450);
  }, { passive: true });
  el.addEventListener('touchmove', (e) => {
    if(!holdTimer) return;
    const t = e.touches[0];
    if(Math.abs(t.clientX - startX) > 10 || Math.abs(t.clientY - startY) > 10) cancelHold();
  }, { passive: true });
  el.addEventListener('touchend', (e) => {
    cancelHold();
    if(held){ held = false; lastLongPress = Date.now(); if(e.cancelable) e.preventDefault(); }
  });
  el.addEventListener('touchcancel', cancelHold);
  el.addEventListener('contextmenu', (e) => { if(itemOf(e)) e.preventDefault(); });
}
