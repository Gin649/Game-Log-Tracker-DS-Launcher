// Glue between the tracker and the Android app (window.ThorBridge).
const thorBridge = window.ThorBridge || null;

// The WebView has no navigator.getBattery(), which the battery readout needs.
if(thorBridge && typeof navigator.getBattery !== 'function'){
  const battery = new EventTarget();
  battery.level = 1;
  battery.charging = false;
  const read = () => {
    try{
      const b = JSON.parse(thorBridge.battery());
      const before = battery.level;
      battery.level = b.level;
      battery.charging = !!b.charging;
      if(before !== battery.level) battery.dispatchEvent(new Event('levelchange'));
    }catch(e){}
  };
  read();
  setInterval(read, 30000);
  navigator.getBattery = () => Promise.resolve(battery);
}

let thorViewingInfo = null; // the game whose profile is open, as the top screen was told
function thorViewing(info){
  thorViewingInfo = info;
  try{ thorBridge.setViewing(JSON.stringify(info)); }catch(e){}
}

function thorClearViewing(){
  thorViewingInfo = null;
  try{ thorBridge.clearViewing(); }catch(e){}
}

// Games started from here. When the app is back in front, one that is still a Backlog entry has now
// been played, so it moves to the Library even if RetroAchievements has no playtime for it.
const thorLaunched = new Set();
// The game of the session running now, and its RetroAchievements playtime (in hours) when it started, so its
// profile can add the time played since (thorLivePlaytime).
let thorSession = null; // { id: '123', baseHours: number | null, startedAt: ms }
let thorAfterGamePending = false; // a game started from here hasn't had its after-game check yet (thorAfterGame)
function thorMarkLaunched(gameId){
  if(gameId) thorLaunched.add(Number(gameId));
  if(gameId){
    const known = typeof estHoursCache !== 'undefined' ? estHoursCache[gameId] || estHoursCache[Number(gameId)] : null;
    thorSession = { id: String(gameId), baseHours: known && known.real && known.hours != null ? Number(known.hours) : null, startedAt: Date.now() };
    thorAfterGamePending = true;
  }
}

async function thorPromoteLaunched(){
  const ids = [...thorLaunched];
  thorLaunched.clear();
  for(const id of ids){
    const entry = libraryData.find(g => Number(g.GameID) === id);
    if(!entry){
      // an RA game that isn't in the library yet (one with no achievements, opened from Recently played): playing it adds it
      if(id > 0 && typeof addLaunchedRealGame === 'function'){
        try{
          const data = await raFetch('API_GetGameInfoAndUserProgress.php', { g: id, a: 1 });
          if(data && (data.Title || data.ID)) addLaunchedRealGame(id, data);
        }catch(e){ thorLaunched.add(id); } // RetroAchievements couldn't be reached: tried again next time
      }
      continue;
    }
    if(!entry.manual || entry.customConsole) continue;
    try{
      const data = await raFetch('API_GetGameInfoAndUserProgress.php', { g: id, a: 1 });
      if(data && (data.Title || data.ID)) await promoteManualGameToReal(id, data);
    }catch(e){ thorLaunched.add(id); }
  }
}

// After a full load: games started from here that still aren't in the Library, because RetroAchievements couldn't be
// reached when they were started. One still in the Backlog, or on RA's recently played list, is looked up again.
function thorRetryMissing(){
  window.thorSettleLaunches(true);
  const launched = thorLaunchTimes();
  const recent = new Set(recentGamesData.map(g => String(g.GameID)));
  Object.keys(launched).forEach(id => {
    if(!(Number(id) > 0)) return;
    const entry = libraryData.find(g => String(g.GameID) === id);
    if(entry ? (entry.manual && !entry.customConsole) : recent.has(id)) thorLaunched.add(Number(id));
  });
  if(thorLaunched.size) thorPromoteLaunched();
}

// A game has just started from here: move it out of the Backlog now, without waiting for it to close.
// An RA game is looked up and moved to the Library; a game RA doesn't list gets "Now Playing" ticked.
// When each game was last started from here (any game, RA or not), so Recently played can put it first at once.
function thorLaunchTimes(){
  try{ return JSON.parse(localStorage.getItem('glt-launch-times') || '{}') || {}; }catch(e){ return {}; }
}
function thorRecordLaunch(gameId){
  try{
    const t = thorLaunchTimes();
    t[String(gameId)] = new Date().toISOString();
    const keep = Object.entries(t).sort((a, b) => b[1].localeCompare(a[1])).slice(0, 40);
    localStorage.setItem('glt-launch-times', JSON.stringify(Object.fromEntries(keep)));
  }catch(e){}
  try{ if(typeof recentGamesData !== 'undefined') renderRecentGames(recentGamesData); }catch(e){}
  // the Library's recently played games too
  try{ updateLastPlayedDates(); if(libraryData.length) libraryChanged(); }catch(e){}
}

function thorStarted(card, gameId){
  thorRecordLaunch(gameId);
  thorMarkLaunched(gameId);
  thorPromoteLaunched();
  const entry = libraryData.find(g => Number(g.GameID) === Number(gameId) || g.GameID === gameId);
  // a game added by hand: remember when it was played, so it moves to the top of Recently played
  if(entry && entry.manual && typeof updateManualGame === 'function') updateManualGame(entry.GameID, { lastPlayed: new Date().toISOString() });
  if(entry && entry.manual && entry.customConsole && !entry.manualStarted && !entry.manualBeaten){
    const cb = card && card.querySelector('#manual-started-checkbox');
    if(cb && !cb.checked){
      cb.checked = true;
      cb.dispatchEvent(new Event('change')); // saves it and refreshes the status line
    }else if(!cb){
      updateManualStartedStatus(entry.GameID, true);
    }
  }
}

// With the start-up animation or a screen swap, the emulator opens a moment after Play. Those games wait here until
// the launcher says whether they really opened, so one that didn't isn't moved to the Library or Recently played.
// Saved as well, because a screen swap can load this page again in between.
const THOR_PENDING_KEY = 'glt-launch-pending';
let thorPending = []; // { ticket, id, mark }: mark is true when the game is only noted as started (patched games)
try{ thorPending = JSON.parse(localStorage.getItem(THOR_PENDING_KEY) || '[]') || []; }catch(e){}
const thorPendingUi = new Map(); // ticket -> { card, msg }, for the ones started since this page opened
function thorSavePending(){
  try{ localStorage.setItem(THOR_PENDING_KEY, JSON.stringify(thorPending)); }catch(e){}
}

// Called with the answer to every Play. Counts the game as started now, or once it has really opened.
function thorLaunchAnswered(res, gameId, card, msg, mark){
  if(!res || !res.ok || res.resumed) return; // resumed: back into a game that was left with Home
  if(!res.pending){
    if(mark) thorMarkLaunched(gameId); else thorStarted(card, gameId);
    return;
  }
  thorPending.push({ ticket: res.pending, id: gameId, mark: !!mark });
  thorPendingUi.set(res.pending, { card, msg });
  thorSavePending();
  thorSettleLaunches(); // in case it opened before this ran
}

// The launcher calls this when a pending game has opened or failed to. It is also checked on coming back to the app
// and after a full load (loaded), which covers a page that was loaded again while the game was opening.
window.thorSettleLaunches = function(loaded){
  if(!thorPending.length) return;
  const done = [];
  thorPending = thorPending.filter(p => {
    const ui = thorPendingUi.get(p.ticket);
    if(!ui && loaded !== true) return true; // started before this page opened: the Library has to be loaded first
    let o = { state: 'unknown' };
    try{ o = JSON.parse(thorBridge.launchOutcome(p.ticket)); }catch(e){}
    if(o.state === 'waiting') return true;
    done.push([p, o, ui || {}]);
    return false;
  });
  if(!done.length) return;
  thorSavePending();
  done.forEach(([p, o, ui]) => {
    thorPendingUi.delete(p.ticket);
    if(o.state === 'failed'){
      if(ui.msg && ui.msg.isConnected) thorPlayMessage(ui.msg, { ok: false, message: o.message });
      return;
    }
    // unknown: the app was closed while the game was opening, which only happens once the game is in front
    if(p.mark){ thorMarkLaunched(p.id); return; }
    const card = ui.card && ui.card.dataset.gameId === String(p.id) ? ui.card : null; // another game may be open by now
    thorStarted(card, p.id);
  });
};

// The line under Play: what is happening, or why the game didn't start.
function thorPlayMessage(msg, res){
  msg.style.display = 'block';
  msg.classList.toggle('error', !res.ok);
  msg.textContent = (res.message || (res.ok ? 'Starting the game…' : 'Could not start the game.')) + (res.hint ? ' ' + res.hint : '');
  msg.thorSaid = { at: Date.now(), ok: !!res.ok, hint: res.hint || '' };
}

// Coming back to the app (after quitting a game) clears the "Starting…" line under the Play button. An error that was
// only just shown stays (the screens swapping back also counts as coming back), and so does the advice for a game
// that doesn't open, when you are back within half a minute.
// The app says so itself, and the page also notices that it is showing again. One of the two is enough.
let thorResumedAt = 0;
window.thorResumed = function(){
  if(Date.now() - thorResumedAt < 700) return;
  try{ thorCameBack(); }finally{ thorResumedAt = Date.now(); }
};
function thorCameBack(){
  thorForgetTimes();
  window.thorSettleLaunches();
  document.querySelectorAll('.thor-play-msg').forEach(m => {
    const said = m.thorSaid;
    const age = said ? Date.now() - said.at : Infinity;
    if(said && !said.ok && age < 5000) return;
    if(said && said.ok && said.hint && age < 30000){ m.textContent = said.hint; return; }
    m.style.display = 'none'; m.textContent = '';
  });
  thorPromoteLaunched();
  thorRefreshPlayed();
  let running = false;
  try{ running = !!thorBridge && thorBridge.gameRunning(); }catch(e){}
  if(!running) thorAfterGame();
  if(!running && typeof fillPortTime === 'function') fillPortTime(); // Usage Access was just switched on, say
}
document.addEventListener('visibilitychange', () => { if(!document.hidden) window.thorResumed(); });

// The times read from the app are kept for a few seconds (devicePlaytimeSec, portSecondsFor): read them again.
function thorForgetTimes(){
  if(typeof portSecMemo !== 'undefined') portSecMemo.clear();
  if(typeof devicePtMemo !== 'undefined') devicePtMemo.clear();
}
// The app found time that wasn't counted while you played (Android had paused or closed it): show it everywhere.
window.thorTimeAdded = function(){
  thorForgetTimes();
  thorRefreshPlayed();
  thorLivePlaytime(false);
  if(typeof window.cloudSyncSoon === 'function') window.cloudSyncSoon(3000);
};

// While a game runs, every 30 seconds (5 while a game profile is open) the app looks for new unlocks (see liveCheck in gestures.js), which brings
// Last Played, Recent unlocks, the Achievement Tracker, your points, the Library and an open profile up to date when
// there is one, and the playing game's time counts up on its card and in its profile. Only while the tracker is on screen, so a
// single-screen device stops when you are in the game. The same check catches the game closing when the tracker
// never left the screen (two screens), which is when the Library's playtime and last played are brought up to date.
// Last Played and the Library only redraw when something on them has actually changed.
function thorRefreshPlayed(library){
  try{ if(recentGamesData.length || libraryData.some(g => g.customConsole && g.lastPlayed)) renderRecentGames(recentGamesData); }catch(e){}
  try{ if(library !== false && libraryData.length) libraryChanged(); }catch(e){}
}
// A game left with the Home button is still open but paused, so there is nothing new to look for until it is back.
function thorGameLeft(){
  try{ return typeof thorBridge.gameLeft === 'function' && !!thorBridge.gameLeft(); }catch(e){ return false; }
}
if(thorBridge){
  let wasRunning = false;
  let playTicks = 0;
  setInterval(() => {
    if(document.hidden) return;
    let running = false;
    try{ running = thorBridge.gameRunning(); }catch(e){}
    if(running && !thorGameLeft()){
      thorRefreshPlayed(false);
      window.thorPatchLiveCard();
      thorLivePlaytime(++playTicks % 10 === 0); // RA's own playtime every 5 minutes
      if(typeof nowPlaying !== 'undefined') nowPlaying.tick(false); // asks RA at most once a minute
      if(typeof window.liveCheck === 'function') window.liveCheck();
    }
    if(!running && wasRunning){
      if(typeof portSecMemo !== 'undefined') portSecMemo.clear(); // a port's last seconds count as well
      if(typeof nowPlaying !== 'undefined') nowPlaying.tick(true); // the game closed: "Last played" and Resume
      thorRefreshPlayed();
      thorAfterGame();
      if(typeof window.cloudSyncSoon === 'function') window.cloudSyncSoon(3000); // the game's playtime goes to the cloud
    }
    wasRunning = running;
  }, 30000); // every 30 seconds keeps Wi-Fi and the processor quieter while you play

  // While a game runs and a game profile is open, the unlock check also runs between the regular ones, so it comes
  // every 5 seconds there. Only that one small request: playtime, Last Played and the rest keep to 30 seconds.
  let fastTicks = 0;
  setInterval(() => {
    if(++fastTicks % 6 === 0) return; // this one lines up with the regular check above
    if(document.hidden || typeof window.liveCheck !== 'function') return;
    if(!document.getElementById('modal-backdrop')?.classList.contains('open')) return;
    let running = false;
    try{ running = thorBridge.gameRunning(); }catch(e){}
    if(running && !thorGameLeft()) window.liveCheck();
  }, 5000);
}

// Once a game started from here has closed: a last look for unlocks and for a Beaten or Mastered award that
// RetroAchievements gave out after the game's last check (two screens: the check above sees it close; one screen:
// coming back to the app). RA's playtime is asked for once more as well, so the time you see is the final one, and what
// changed goes to the cloud copy.
function thorAfterGame(){
  if(!thorAfterGamePending) return;
  thorAfterGamePending = false;
  if(typeof window.liveCheckAfterGame === 'function') window.liveCheckAfterGame();
  if(typeof window.cloudSyncSoon === 'function') window.cloudSyncSoon(3000);
  const id = thorSession ? Number(thorSession.id) : 0;
  if(id > 0 && typeof getEstimatedHours === 'function'){
    getEstimatedHours(id, true, true).then(() => { thorRefreshPlayed(); thorLivePlaytime(false); }).catch(() => {});
  }
}

// The playtime of the game playing now: it counts up from RA's real playtime when the game started, or from nothing
// for a game RA has no playtime for yet (its first session), and shows RA's own number once that is ahead. null for
// any other game.
function thorSessionEntry(idText, fresh){
  const session = thorSession && thorSession.id === String(idText) ? thorSession : null;
  if(!session) return null;
  const raHours = fresh && fresh.real && fresh.hours != null ? Number(fresh.hours) : 0;
  if(session.baseHours == null) session.baseHours = raHours;
  let played = 0;
  try{ played = Number(thorBridge.sessionSeconds()) || 0; }catch(e){}
  return { hours: Math.max(raHours, session.baseHours + played / 3600), beaten: false, real: true };
}

// The playing game's card on Last Played shows its time counting up too. Called every 10 seconds while it runs, and
// by renderRecentGames after it redraws the cards, so a redraw never puts the older time back.
window.thorPatchLiveCard = function(){
  if(!thorSession || !thorBridge) return;
  let running = false;
  try{ running = thorBridge.gameRunning(); }catch(e){}
  if(!running) return;
  const idText = thorSession.id;
  const cardEl = document.querySelector(`#recent-games .cart[data-game-id="${CSS.escape(idText)}"] .hours`);
  if(!cardEl) return;
  const g = recentGamesData.find(x => String(x.GameID) === idText);
  if(!g || g._custom) return; // games tracked on this device already count up on their own
  const entry = thorSessionEntry(idText, ptWithPorts(g.GameID, typeof estHoursCache !== 'undefined' ? estHoursCache[g.GameID] : null));
  if(!entry) return;
  const text = formatDuration(entry);
  const val = cardEl.querySelector('.val');
  if(val){ if(val.textContent !== text) val.textContent = text; }
  else cardEl.innerHTML = `<span class="val" style="color:var(--gold)">${text}</span>`;
};

// While a game runs, the open profile's Playtime keeps up, checked every 30 seconds. Time counted on this device
// (games RetroAchievements doesn't track) is read as it is. For RetroAchievements games, RA only adds to its
// playtime every few minutes, so the profile shows RA's total from when the game started plus the time played
// since, as counted here (ArtWatch), and RA's own number once it is ahead. RA is asked again every 5 minutes (withRa):
// its answer comes with the game's whole achievement list, and the time counted here fills in between.
let thorPlaytimeBusy = false;
function thorLivePlaytime(withRa){
  const card = document.getElementById('modal-card');
  const backdrop = document.getElementById('modal-backdrop');
  if(!card || !backdrop || !backdrop.classList.contains('open')) return;
  const info = thorViewingInfo;
  if(info && card.querySelector('#manual-playtime-val')) thorFillPlaytime(card, info.title || '', info.console || '');
  if(typeof card.refreshPlayLog === 'function') card.refreshPlayLog();
  const valEl = card.querySelector('#modal-playtime-val');
  const idText = card.dataset.gameId;
  if(!valEl || !idText) return;
  const hit = libraryData.find(g => String(g.GameID) === idText) || recentGamesData.find(g => String(g.GameID) === idText);
  const gameId = hit ? hit.GameID : (/^\d+$/.test(idText) ? Number(idText) : idText);
  const show = (fresh) => {
    if(card.dataset.gameId !== idText) return;
    const withPorts = ptWithPorts(gameId, fresh);
    const entry = thorSessionEntry(idText, withPorts) || withPorts;
    if(!entry || entry.hours == null) return;
    const text = formatDuration(entry);
    if(valEl.textContent !== text) valEl.textContent = text;
    const labelEl = card.querySelector('#modal-playtime-label');
    const label = entry.real ? 'Playtime' : (entry.beaten ? 'Time to beat' : 'Est. playtime');
    if(labelEl && labelEl.textContent !== label) labelEl.textContent = label;
  };
  // Between RA checks, the last answer plus the time played since.
  const last = typeof estHoursCache !== 'undefined' ? estHoursCache[gameId] : null;
  show(last || null);
  if(!withRa || thorPlaytimeBusy || typeof getEstimatedHours !== 'function') return;
  thorPlaytimeBusy = true;
  getEstimatedHours(gameId, true, true).then(show).catch(() => {}).finally(() => { thorPlaytimeBusy = false; });
}

// One game per row (pinch the Library or Backlog down to 1): the highlighted game shows on the top screen as its
// profile would, and X plays it. Leaving the single view, or a tile that isn't one, puts the top screen back,
// unless a profile is open, which tells the top screen itself.
let thorTileShown = null;
function thorTileInfo(tile){
  const id = tile && tile.dataset.gameId;
  if(!id) return null;
  const local = typeof findGameLocal === 'function' ? findGameLocal(/^\d+$/.test(id) ? Number(id) : id) : null;
  if(!local) return null;
  const img = tile.querySelector('img.art');
  return { gameId: String(id), title: local.Title || '', console: local.ConsoleName || '', art: img ? img.src : '', file: local.romPath || '' };
}
window.thorTileFocus = function(el){
  if(!thorBridge) return;
  const profileOpen = document.getElementById('modal-backdrop')?.classList.contains('open');
  if(profileOpen) return;
  const single = el && el.matches && el.matches('.tile-grid.cols-1 > .cart');
  if(single){
    const info = thorTileInfo(el);
    if(info && (!thorTileShown || thorTileShown.gameId !== info.gameId)){
      thorTileShown = info;
      thorViewing(info);
    }
  }else if(thorTileShown){
    thorTileShown = null;
    thorClearViewing();
  }
};
// X on a game in the single view: its profile's Play, without opening the profile (so discs, ports and messages
// all work the same): the profile is opened out of sight, Play pressed, and the profile closed again.
window.thorQuickPlay = function(tile){
  const id = tile && tile.dataset.gameId;
  if(!id || typeof openGameModal !== 'function') return;
  const backdrop = document.getElementById('modal-backdrop');
  backdrop.classList.add('quick-play');
  openGameModal(/^\d+$/.test(id) ? Number(id) : id);
  let tries = 0;
  const press = () => {
    const btn = document.getElementById('modal-play-btn');
    if(btn){
      btn.click();
      setTimeout(() => {
        // A question (which disc) or an error shows the profile with it; a game that started closes it again.
        const msg = document.getElementById('modal-play-msg');
        const asking = document.querySelector('.app-pop');
        const failed = msg && msg.classList.contains('error') && msg.style.display !== 'none';
        backdrop.classList.remove('quick-play');
        if(!asking && !failed && typeof closeGameModal === 'function') closeGameModal();
        thorTileShown = null; // the profile told the top screen itself; the next highlight tells it again
      }, 400);
      return;
    }
    if(++tries < 40) setTimeout(press, 75);
    else backdrop.classList.remove('quick-play');
  };
  setTimeout(press, 75);
};

function thorPlayButtonHtml(){
  if(!thorBridge) return '';
  // Play with an arrow on its end for the emulator; the Controls button joins them when the console has one (controls-card.js)
  return `<div class="play-row split"><button class="btn-view-achievements btn-play-thor" id="modal-play-btn"><span class="arrow">▶</span> <span class="play-text">Play on this device</span></button>
    <button class="btn-emu" id="modal-emu-btn" aria-label="Change emulator" title="Change emulator"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9.5l6 6 6-6"/></svg></button></div>
      <div class="thor-play-msg" id="modal-play-msg" style="display:none;"></div>
      <div id="modal-port"></div>`;
}

// Tells the app which game is open (for the top-screen art) and wires the Play button.
// Other names IGDB knows a game by, joined the way the matcher reads RetroAchievements' own "Name | Other name".
function thorMatchTitle(title, alts){
  return alts && alts.length ? title + ' | ' + alts.join(' | ') : title;
}

// The time played on this device (for games RetroAchievements has no playtime for), in the profile's Playtime row.
function thorFillPlaytime(card, title, consoleName){
  try{
    if(usesPlayLog(consoleName)){ // the play log's total, which has the time in its ports too
      const gameId = card.dataset.gameId;
      const mins = playLogTotal(libraryData.find(g => String(g.GameID) === gameId));
      const val = card.querySelector('#manual-playtime-val');
      if(val && mins){ val.textContent = playLogTime(mins); val.style.color = 'var(--gold)'; }
      return;
    }
    let sec = (thorBridge && thorBridge.playtime) ? Number(thorBridge.playtime(title, consoleName)) : 0;
    if(typeof portSecondsFor === 'function') sec += portSecondsFor(card.dataset.gameId); // and time in its Android ports
    const el = card.querySelector('#manual-playtime-val');
    if(el && sec >= 60){
      const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60);
      el.textContent = (h ? h + 'h ' : '') + m + 'm';
      el.style.color = 'var(--gold)';
    }
  }catch(e){}
}

// The ROMs RetroAchievements supports for a game: [{ md5, name }], kept for a week (an empty list when it has none on
// file, or null when it couldn't be asked).
async function thorRaHashes(gameId){
  const key = 'ra-hashes2:' + gameId;
  try{
    const r = await window.storage.get(key, false);
    const saved = r && r.value ? JSON.parse(r.value) : null;
    if(saved && Date.now() - saved.ts < 7 * 24 * 3600 * 1000) return saved.list;
  }catch(e){}
  try{
    const data = await raFetch('API_GetGameHashes.php', { i: gameId });
    const rows = (data && (data.Results || data.results)) || [];
    const list = rows.map(x => ({ md5: String(x.MD5 || x.Md5 || x.Hash || '').toLowerCase(), name: String(x.Name || ''),
      patch: !!(x.PatchUrl || x.patchUrl) })).filter(x => x.md5);
    try{ await window.storage.set(key, JSON.stringify({ ts: Date.now(), list }), false); }catch(e){}
    return list;
  }catch(e){ return null; }
}

// The hashes of the ROMs RetroAchievements supports for a game from the device's own copy of the list (RaCatalog.java),
// or null when the game isn't in it. No call to RetroAchievements; the app reads the console's list in the background.
function thorLocalHashes(gameId, consoleName){
  return new Promise(resolve => {
    if(typeof thorBridge.raCatalogHashesAsync !== 'function'){ resolve(null); return; }
    const rid = 'lh' + (++descSeq);
    const timer = setTimeout(() => { descWaiting.delete(rid); resolve(null); }, 20000);
    descWaiting.set(rid, t => {
      clearTimeout(timer);
      try{
        const list = t ? JSON.parse(t) : null;
        resolve(Array.isArray(list) && list.length ? list.map(h => String(h).toLowerCase()) : null);
      }catch(e){ resolve(null); }
    });
    try{ thorBridge.raCatalogHashesAsync(rid, String(gameId), consoleName || ''); }
    catch(e){ clearTimeout(timer); descWaiting.delete(rid); resolve(null); }
  });
}

// The path of a file in the console's ROM folders whose hash is one RetroAchievements lists for this game, or ''.
// Cartridge, arcade and PlayStation, PS2 and PSP disc games (the ones RaHash can work out). Runs in the background
// on the device.
async function thorFindByHash(gameId, consoleName){
  const id = Number(gameId);
  if(!(id > 0) || typeof thorBridge.findRomByHashAsync !== 'function') return '';
  let md5s = await thorLocalHashes(id, consoleName);
  if(!md5s){
    const known = await thorRaHashes(id);
    if(!known || !known.length) return '';
    md5s = known.map(k => k.md5);
  }
  return new Promise(resolve => {
    const rid = 'fh' + (++descSeq);
    const timer = setTimeout(() => { descWaiting.delete(rid); resolve(''); }, 120000);
    descWaiting.set(rid, t => { clearTimeout(timer); try{ resolve(JSON.parse(t).path || ''); }catch(e){ resolve(''); } });
    try{ thorBridge.findRomByHashAsync(rid, JSON.stringify({ console: consoleName || '', md5s: md5s })); }
    catch(e){ clearTimeout(timer); descWaiting.delete(rid); resolve(''); }
  });
}

// Under Play: a line when the ROM Play would start isn't one RetroAchievements supports, so achievements wouldn't
// unlock. Cartridge and arcade games, and PlayStation, PS2 and PSP discs (see RaHash.java and DiscId.java); the check
// runs in the background and says nothing when the ROM is supported or can't be checked.
async function thorRomCheck(card, gameId, info, msg){
  const id = Number(gameId);
  if(!(id > 0) || typeof thorBridge.romCheckAsync !== 'function') return;
  const turn = card.romCheckTurn = (card.romCheckTurn || 0) + 1; // checked again when the default ROM is changed
  // The device's copy of the list answers the usual case (a supported ROM) without asking RetroAchievements. It can
  // be a day old, so a ROM it doesn't list is checked against RetroAchievements before anything is said.
  const local = await thorLocalHashes(id, info.console);
  if(!card.isConnected || card.dataset.gameId !== String(gameId)) return;
  let known = null;
  if(!local){
    known = await thorRaHashes(id);
    if(!known || !known.length || !card.isConnected) return;
  }
  const res = await new Promise(resolve => {
    const rid = 'rc' + (++descSeq);
    // a disc in a CHD is read through chdman the first time, which can take a little while
    const timer = setTimeout(() => { descWaiting.delete(rid); resolve(null); }, 90000);
    descWaiting.set(rid, t => { clearTimeout(timer); try{ resolve(JSON.parse(t)); }catch(e){ resolve(null); } });
    try{ thorBridge.romCheckAsync(rid, JSON.stringify(info)); }
    catch(e){ clearTimeout(timer); descWaiting.delete(rid); resolve(null); }
  });
  if(!res || !res.hash || !card.isConnected || card.dataset.gameId !== String(gameId)) return;
  if(local && local.includes(res.hash)) return;
  if(!known){
    known = await thorRaHashes(id);
    if(!known || !known.length || !card.isConnected || card.dataset.gameId !== String(gameId)) return;
  }
  const ok = new Set(known.map(k => k.md5));
  if(ok.has(res.hash) || card.romCheckTurn !== turn) return;
  const good = (res.copies || []).find(c => c.hash && ok.has(c.hash));
  let text;
  if(good){
    text = `This copy isn't a ROM RetroAchievements supports, so achievements won't unlock. Your copy ${good.name} is supported: hold Play to pick it.`;
  }else{
    const names = [...new Set(known.map(k => k.name).filter(Boolean))];
    text = "This ROM isn't one RetroAchievements supports, so achievements won't unlock."
      + (names.length ? ' Supported: ' + names.slice(0, 2).join(', ') + (names.length > 2 ? ` and ${names.length - 2} more.` : '.') : '');
  }
  let warn = card.querySelector('#modal-rom-warn');
  if(!warn){
    warn = document.createElement('div');
    warn.id = 'modal-rom-warn';
    warn.className = 'rom-warn';
    msg.insertAdjacentElement('afterend', warn);
  }
  warn.textContent = '\u26A0 ' + text;
  // RetroAchievements has patches for this game, and ROM Hacks checks which were made for your exact ROM: offer it.
  const hacksBtn = card.querySelector('#modal-patch-btn');
  if(!good && hacksBtn && known.some(k => k.patch)){
    const fix = document.createElement('button');
    fix.type = 'button';
    fix.className = 'gd-act rom-warn-fix';
    fix.textContent = 'Look for a fix in ROM Hacks';
    fix.addEventListener('click', () => {
      const panel = card.querySelector('#modal-patch-panel');
      if(panel && panel.style.display === 'none') hacksBtn.click();
      hacksBtn.scrollIntoView({ block: 'start', behavior: 'smooth' });
    });
    warn.appendChild(fix);
  }
}

// What to call each ROM in the list: its file's name, with its ending or its folder when two have the same name.
function thorRomLabels(list){
  return list.map(c => {
    const twins = list.filter(x => x.name.toLowerCase() === c.name.toLowerCase());
    let t = c.name;
    if(c.ext && new Set(twins.map(x => x.ext)).size > 1) t += '.' + c.ext;
    if(c.where && new Set(twins.map(x => x.where)).size > 1) t += ' (' + c.where + ')';
    return c.kind === 'patch' || c.patched ? t + ' (patched)' : t;
  });
}

function thorWirePlay(card, gameId, title, consoleName, artUrl, romPath){
  if(!thorBridge) return;
  const info = { gameId: String(gameId), title: title, console: consoleName, art: artUrl || '', file: romPath || '' };
  thorViewing(info);

  const btn = card.querySelector('#modal-play-btn');
  const msg = card.querySelector('#modal-play-msg');
  if(!btn || !msg) return;
  if(typeof thorWirePorts === 'function') thorWirePorts(card, title, consoleName);
  const play = (disc) => {
    let res;
    try{ res = JSON.parse(thorBridge.launch(JSON.stringify(Object.assign({}, info, { disc: disc || '' })))); }
    catch(e){ res = { ok: false, message: 'Could not reach the launcher.' }; }
    if(res.needDisc){
      thorChoice('Which disc?', 'This emulator plays one disc at a time. Swap discs from its own menu.',
        res.discs.map((n, i) => [n.replace(/\.[^.]+$/, ''), () => play('pick:' + i)]));
      return;
    }
    if(res.needM3u){
      thorChoice('Multi-disc game', 'This game has ' + res.discs + ' discs. A playlist (.m3u) lets the emulator switch discs in-game.', [
        ['Create playlist and play', () => play('create')],
        ['Play disc 1 only', () => play('first')],
      ]);
      return;
    }
    thorPlayMessage(msg, res);
    thorLaunchAnswered(res, gameId, card, msg);
  };
  // A game can have more than one ROM here: another region or version, the same file in another ROM folder, or a patched
  // copy. Play starts the default (picked by you, else by the app). Hold Play, by touch or with the confirm button, to
  // play another one this once or to change the default. Hacks are games of their own and aren't offered here.
  const isOwnGame = (path) => libraryData.some(g => String(g.GameID) !== String(gameId) && g.romPath === path
    && (g.customConsole || isHackTitle(g.Title)));
  const romList = () => {
    try{
      if(typeof thorBridge.patchedList !== 'function') return [];
      const list = (JSON.parse(thorBridge.patchedList(JSON.stringify(info))) || []).filter(c => c.kind === 'main' || !isOwnGame(c.path));
      return list.length > 1 ? list : [];
    }catch(e){ return []; }
  };
  const playFile = (path) => {
    let res;
    try{ res = JSON.parse(thorBridge.launchFile(path)); }catch(e){ res = { ok: false, message: 'Could not reach the launcher.' }; }
    thorPlayMessage(msg, res);
    thorLaunchAnswered(res, gameId, card, msg);
  };
  const setDefault = (path, label) => {
    let ok = false;
    try{ ok = thorBridge.setDefaultRom(JSON.stringify(Object.assign({}, info, { pick: path }))); }catch(e){}
    msg.style.display = 'block';
    msg.classList.toggle('error', !ok);
    msg.textContent = !ok ? 'Could not save the choice.' : path ? 'Play now starts ' + label + '.' : 'The app chooses the ROM for this game again.';
    if(!ok) return;
    // what the profile says about the ROM: its emulator, whether achievements work with it, its saves and time played
    thorEmuChanged(btn, info);
    const warn = card.querySelector('#modal-rom-warn');
    if(warn) warn.remove();
    thorRomCheck(card, gameId, info, msg);
    if(typeof window.thorSaveFolder === 'function') window.thorSaveFolder();
    if(card.querySelector('#manual-playtime-val')) thorFillPlaytime(card, thorMatchTitle(title, info.alts), consoleName);
  };
  const chooseDefault = (list, labels) => {
    const picked = list.some(c => c.def);
    const rows = [[(picked ? '' : '\u25cf ') + 'Let the app choose', () => { if(picked) setDefault('', ''); }]]
      .concat(list.map((c, i) => [(c.def ? '\u25cf ' : '') + labels[i], () => setDefault(c.path, labels[i])]));
    thorChoice('Default ROM', 'Play always starts the one you pick. Most emulators keep saves for each ROM file, so another ROM usually starts without your current save.', rows);
  };
  const chooseRom = () => {
    const list = romList();
    if(!list.length || btn.disabled) return false;
    const labels = thorRomLabels(list);
    const rows = list.map((c, i) => c.kind === 'main'
      ? ['\u25cf ' + labels[i], () => play('')]
      : [labels[i], () => playFile(c.path)]);
    if(typeof thorBridge.setDefaultRom === 'function'){
      rows.push(['Change the default ROM', () => chooseDefault(list, labels), 'btn-ghost']);
    }
    thorChoice('Which one?', 'Play starts the one with the dot. Pick another to play it just this once.', rows);
    return true;
  };
  let holdTimer = null, held = false;
  const stopHold = () => { clearTimeout(holdTimer); holdTimer = null; };
  btn.addEventListener('pointerdown', () => {
    held = false; // a new press: an earlier hold whose tap never arrived must not swallow this one
    stopHold();
    holdTimer = setTimeout(() => { holdTimer = null; held = chooseRom(); }, 550);
  });
  ['pointerup', 'pointerleave', 'pointercancel'].forEach(t => btn.addEventListener(t, stopHold));
  btn.addEventListener('contextmenu', (e) => e.preventDefault());
  btn.addEventListener('padhold', chooseRom); // the controller's confirm button held down (see gamepad.js)
  btn.addEventListener('click', () => {
    if(held){ held = false; return; } // the tap that ends a hold
    play('');
  });
  setTimeout(() => {
    const list = card.isConnected ? romList() : [];
    if(!list.length) return;
    btn.setAttribute('data-hold', '1');
    if(msg.style.display === 'none'){ msg.style.display = 'block'; msg.textContent = 'Hold Play to choose another ROM.'; }
  }, 0);

  thorRomCheck(card, gameId, info, msg);
  if(typeof nowPlaying !== 'undefined') nowPlaying.renderProfile(); // "Currently playing" above Play while it runs

  // No ROM for this game on the device: say so instead of offering Play.
  const emuBtn0 = card.querySelector('#modal-emu-btn');
  setTimeout(() => {
    let has = true;
    try{ has = typeof thorBridge.hasRom !== 'function' || thorBridge.hasRom(JSON.stringify(info)); }catch(e){}
    if(has || !card.isConnected) return;
    btn.disabled = true;
    btn.classList.add('no-rom');
    btn.innerHTML = 'Not located on this device';
    if(emuBtn0){ emuBtn0.style.display = 'none'; emuBtn0.parentElement.classList.remove('split'); }

    const playable = () => {
      btn.disabled = false;
      btn.classList.remove('no-rom');
      btn.style.display = '';
      btn.innerHTML = '<span class="arrow">\u25b6</span> <span class="play-text">Play on this device</span>';
      if(emuBtn0){ emuBtn0.style.display = ''; emuBtn0.parentElement.classList.add('split'); }
      thorEmuChanged(btn, info);
      card.querySelectorAll('.pc-get').forEach(el => el.remove()); // found after all: Get from PC isn't needed
    };

    // Get from PC: only when a PC shared folder is set up in Launcher settings, and only when the PC has the game.
    thorPcOffer(card, info, btn, playable);

    // Not found under the game's own name: look for a file whose hash RetroAchievements knows for this game (a ROM
    // hack's patched file is named after the patch, or the file was renamed). Found once, the path is remembered.
    thorFindByHash(gameId, consoleName).then(path => {
      if(!path){ tryAltNames(); return; }
      const g = typeof findLibraryGame === 'function' ? findLibraryGame(Number(gameId)) : null;
      if(g) g.romPath = path;
      if(typeof rememberRomPath === 'function') rememberRomPath(Number(gameId), path).catch(() => {});
      if(!card.isConnected || card.dataset.gameId !== String(gameId)) return;
      info.file = path; // used by Play and the emulator choice from here on
      playable();
    }).catch(() => tryAltNames());

    // Then the other names IGDB has for it (regional and alternative titles).
    function tryAltNames(){
      if(typeof getIgdbInfo !== 'function' || (typeof isHackTitle === 'function' && isHackTitle(title))) return;
      getIgdbInfo(title, consoleName).then(g => {
        if(!g || !g.alts || !g.alts.length || !card.isConnected) return;
        let found = false;
        try{ found = thorBridge.hasRom(JSON.stringify(Object.assign({}, info, { alts: g.alts }))); }catch(e){}
        if(!found) return;
        info.alts = g.alts; // used by Play and the emulator choice from here on
        playable();
        thorFillPlaytime(card, thorMatchTitle(title, g.alts), consoleName);
      }).catch(() => {});
    }
  }, 0);

  const emuBtn = card.querySelector('#modal-emu-btn');
  if(emuBtn) emuBtn.addEventListener('click', () => {
    let r;
    try{ r = JSON.parse(thorBridge.emuOptions(JSON.stringify(info))); }catch(e){ r = { ok: false, message: 'Could not reach the launcher.' }; }
    if(!r.ok){
      msg.style.display = 'block'; msg.classList.add('error');
      msg.textContent = r.message || 'Could not list emulators.';
      return;
    }
    const mark = v => (v === r.current ? '\u25cf ' : '');
    const rows = [[mark('') + 'Default for ' + r.system, () => thorSetEmu(info, '', msg)]];
    (r.options || []).forEach(o => rows.push([mark(o.value) + o.label, () => thorSetEmu(info, o.value, msg)]));
    thorChoice('Emulator for this game', 'Only this game uses it. Other games keep the system setting.', rows);
  });
}

// Tells the Play row which emulator to name, and whose controls to show, after either may have changed.
function thorEmuChanged(el, info){
  const row = el && el.closest('.play-row');
  if(row) row.dispatchEvent(new CustomEvent('emuchanged', { detail: info }));
}

function thorSetEmu(info, value, msg){
  let ok = false;
  try{ ok = thorBridge.setEmu(JSON.stringify(Object.assign({}, info, { value: value }))); }catch(e){}
  msg.style.display = 'block';
  msg.classList.toggle('error', !ok);
  msg.textContent = ok ? (value ? 'This game will now use the chosen emulator.' : 'This game uses the system default again.') : 'Could not save the choice.';
  if(ok) thorEmuChanged(msg.parentElement.querySelector('#modal-play-btn'), info);
}

// A small list popup: rows of [label, action], plus Cancel.
// ---------------------------------------------------------------------------------------------------------------
// Get from PC (PcRoms.java): a game that isn't on this device can be copied from the PC's shared folder over Wi-Fi.
// The app keeps a list of the file names on the PC, so the button only shows up when the PC has the game.
function thorPcAsk(info){
  return new Promise(resolve => {
    if(typeof thorBridge.pcFindAsync !== 'function'){ resolve({ state: 'off' }); return; }
    const rid = 'pc' + (++descSeq);
    const timer = setTimeout(() => { descWaiting.delete(rid); resolve({ state: 'none' }); }, 60000);
    descWaiting.set(rid, t => { clearTimeout(timer); try{ resolve(JSON.parse(t) || { state: 'none' }); }catch(e){ resolve({ state: 'none' }); } });
    try{ thorBridge.pcFindAsync(rid, JSON.stringify(info)); }
    catch(e){ clearTimeout(timer); descWaiting.delete(rid); resolve({ state: 'none' }); }
  });
}

function thorPcOffer(card, info, btn, playable){
  let setUp = false;
  try{ setUp = typeof thorBridge.pcSetUp === 'function' && thorBridge.pcSetUp(); }catch(e){}
  if(!setUp) return;
  const row = btn.closest('.play-row');
  if(!row) return;
  const esc = t => String(t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const pcIcon = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="3" y="4" width="18" height="12" rx="1"/><path d="M8 20h8M12 16v4"/></svg>';

  const line = (html, cls) => {
    let el = card.querySelector('.pc-line');
    if(!el){
      el = document.createElement('div');
      el.className = 'pc-get pc-line';
      row.insertAdjacentElement('afterend', el);
    }
    el.className = 'pc-get pc-line' + (cls ? ' ' + cls : '');
    el.innerHTML = html;
    return el;
  };
  const clearLine = () => { const el = card.querySelector('.pc-line'); if(el) el.remove(); };
  const getBtn = () => card.querySelector('.pc-get-btn');
  // tells the ports' ROM drop-downs (ports.js), which have a Get from PC button of their own
  const tell = (path) => card.dispatchEvent(new CustomEvent('pc-change', { detail: { path: path || '' } }));

  const showButton = (res) => {
    let b = getBtn();
    if(!b){
      b = document.createElement('button');
      b.type = 'button';
      b.className = 'pc-get pc-get-btn';
      b.innerHTML = pcIcon + '<span>Get from PC</span>';
      btn.insertAdjacentElement('afterend', b);
    }
    b.onclick = () => choose(res);
    tell();
  };

  const choose = (res) => {
    const m = res.matches || [];
    if(!m.length) return;
    const where = (res.free ? res.free : '') + (res.dest ? (res.free ? '. ' : '') + 'It goes to ' + res.dest + '.' : '');
    if(m.length === 1){
      const g = m[0];
      if(!g.enough){ thorChoice('Not enough space', g.name + ' needs ' + g.sizeText + '. ' + where, []); return; }
      thorChoice('Found on your PC', g.name + ' · ' + g.sizeText + '. ' + where, [['Copy to Thor', () => copy(g)]]);
      return;
    }
    thorChoice(m.length + ' copies on your PC', 'Pick which one to copy. ' + where,
      m.map((g, i) => [(i === 0 ? 'Best match: ' : '') + g.name + ' · ' + g.sizeText + (g.enough ? '' : ' (not enough space)'),
        () => { if(g.enough) copy(g); else thorChoice('Not enough space', g.name + ' needs ' + g.sizeText + '. ' + where, []); }]));
  };

  const progress = () => {
    btn.style.display = 'none';
    const b = getBtn(); if(b) b.style.display = 'none';
    clearLine();
    let p = card.querySelector('.pc-progress');
    if(!p){
      p = document.createElement('div');
      p.className = 'pc-get pc-progress';
      p.innerHTML = '<div class="pc-progress-main"><div class="pc-progress-top"><span class="pc-progress-label">Copying from PC…</span><span class="pc-progress-pct"></span></div>' +
        '<div class="pc-progress-bar"><div></div></div><div class="pc-progress-sub"></div></div>' +
        '<button type="button" class="pc-progress-cancel">Cancel</button>';
      row.insertBefore(p, btn);
      p.querySelector('.pc-progress-cancel').addEventListener('click', () => { try{ thorBridge.pcCopyCancel(); }catch(e){} });
      tell();
    }
    return p;
  };

  const restore = () => {
    const p = card.querySelector('.pc-progress'); if(p) p.remove();
    btn.style.display = '';
    const b = getBtn(); if(b) b.style.display = '';
    tell();
  };

  const watch = () => {
    const p = progress();
    const tick = () => {
      if(!card.isConnected) return; // the copy carries on; the profile picks it up when opened again
      let st = {};
      try{ st = JSON.parse(thorBridge.pcCopyStatus()) || {}; }catch(e){}
      p.querySelector('.pc-progress-pct').textContent = (st.percent || 0) + '%';
      p.querySelector('.pc-progress-bar div').style.width = (st.percent || 0) + '%';
      p.querySelector('.pc-progress-sub').textContent = [st.progress, st.speed, st.left].filter(Boolean).join(' · ');
      if(st.running){ setTimeout(tick, 500); return; }
      if(st.path){
        const done = card.querySelector('.pc-progress'); if(done) done.remove();
        const b = getBtn(); if(b) b.remove();
        info.file = st.path; // used by Play from here on
        playable();
        line('Copied from your PC. Ready to play.', 'ok');
        tell(st.path);
        // the copied file gets the same RetroAchievements check as any ROM on the device
        const msgEl = card.querySelector('#modal-play-msg');
        if(msgEl && typeof thorRomCheck === 'function') thorRomCheck(card, info.gameId, info, msgEl);
        return;
      }
      restore();
      if(st.error === 'cancelled') line('Copy cancelled.');
      else line(esc(st.error || 'The copy stopped.'), 'error');
    };
    tick();
  };

  const copy = (g) => {
    let ok = false;
    try{ ok = thorBridge.pcCopy(g.id); }catch(e){}
    if(!ok){ line('Another game is still copying. Try again when it’s done.', 'error'); return; }
    watch();
  };

  const lookup = () => {
    thorPcAsk(info).then(res => {
      if(!card.isConnected || btn.classList.contains('no-rom') === false) return; // closed, or the ROM turned up
      // a copy of this game still running from earlier: show its progress again
      let st = {};
      try{ st = JSON.parse(thorBridge.pcCopyStatus()) || {}; }catch(e){}
      if(st.running && (res.matches || []).some(g => g.name === st.name)){ watch(); return; }

      if(res.state === 'found' && res.reachable){ clearLine(); showButton(res); return; }
      if(res.state === 'found'){
        const el = line('On your PC, but the PC can’t be reached right now. Is it on? <button type="button" class="pc-line-btn">Try again</button>', 'muted');
        el.querySelector('.pc-line-btn').addEventListener('click', () => { line('Checking your PC…', 'muted'); lookup(); });
        return;
      }
      if(res.state === 'nofolder' && (res.folders || []).length){
        const el = line('Couldn’t tell which folder on your PC holds ' + esc(info.console || 'this system') + ' games. <button type="button" class="pc-line-btn">Choose folder</button>', 'muted');
        el.querySelector('.pc-line-btn').addEventListener('click', () => {
          thorChoice('Which folder on your PC?', 'Pick the folder that holds your ' + (info.console || '') + ' games. It’s remembered for next time.',
            res.folders.map(f => [f, () => { try{ thorBridge.pcSetFolder(f, res.base || ''); }catch(e){} line('Checking your PC…', 'muted'); lookup(); }]));
        });
        return;
      }
      clearLine();
    });
  };
  lookup();
}

function thorChoice(title, sub, rows){
  const old = document.getElementById('thor-choice'); if(old) old.remove();
  const e = t => String(t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const pop = document.createElement('div');
  pop.id = 'thor-choice';
  pop.className = 'app-pop';
  pop.innerHTML = '<div class="app-pop-card"><div class="app-pop-title">' + e(title) + '</div><div class="app-pop-sub">' + e(sub) + '</div>' +
    rows.map((r, i) => '<button class="' + (r[2] || 'btn-primary') + '" data-i="' + i + '">' + e(r[0]) + '</button>').join('') +
    '<button class="btn-ghost" data-i="x">Cancel</button></div>';
  document.body.appendChild(pop);
  pop.addEventListener('click', (ev) => {
    if(ev.target === pop){ pop.remove(); return; }
    const b = ev.target.closest('button'); if(!b) return;
    pop.remove();
    if(b.dataset.i !== 'x') rows[+b.dataset.i][1]();
  });
}

// A WebView can't save blob downloads itself, so exports go to the app, which writes them to Downloads.
function thorSaveBlobUrl(url, name){
  fetch(url)
    .then(r => r.blob())
    .then(blob => new Promise((resolve, reject) => {
      const fr = new FileReader();
      fr.onload = () => resolve(String(fr.result).split(',')[1] || '');
      fr.onerror = reject;
      fr.readAsDataURL(blob);
    }))
    .then(b64 => { thorBridge.saveFile(name, b64); })
    .catch(() => { alert('Could not save the file.'); });
}

if(thorBridge){
  const nativeClick = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function(){
    if(this.download && /^blob:/.test(this.href)){
      thorSaveBlobUrl(this.href, this.download);
      return;
    }
    return nativeClick.apply(this, arguments);
  };
}

// Older versions kept a copy of the keys in the tracker's storage (a plain-text file in shared storage). Move any
// key that exists only there into the app's private settings, then delete the copy.
async function thorSeedCredentials(){
  if(!thorBridge || typeof thorBridge.setRaCreds !== 'function') return;
  let cfg = null;
  try{ cfg = JSON.parse(thorBridge.getConfig()); }catch(e){ return; }
  if(!cfg) return;
  try{
    const r = await window.storage.get('ra-credentials', false).catch(() => null);
    if(r && r.value){
      if(!(cfg.raUser && cfg.raKey)){
        const old = JSON.parse(r.value);
        if(old && old.username && old.apiKey) thorBridge.setRaCreds(old.username, old.apiKey);
      }
      await window.storage.delete('ra-credentials', false);
    }
  }catch(e){}
  try{ await window.storage.delete('rawg-credentials', false); }catch(e){} // RAWG isn't used any more
}

function onDomReady(fn){
  if(document.readyState === 'loading') document.addEventListener('DOMContentLoaded', fn);
  else fn();
}

// Game art is found game by game as each profile opens (no "fetch all": it would use up the art sources'
// daily limits).

// Pins the hamburger menu button to the top right of the screen (see .thor-app in the stylesheet).
onDomReady(() => { if(thorBridge) document.body.classList.add('thor-app'); });

// "Exit app" closes the launcher completely. It's hidden while the launcher is the home app, since Android would
// only open it again; checked again on coming back, in case the home app was changed in Launcher settings.
onDomReady(() => {
  const b = document.getElementById('btn-thor-exit');
  if(!thorBridge || !b) return;
  const update = () => {
    let home = false;
    try{ home = !!(thorBridge.isHomeApp && thorBridge.isHomeApp()); }catch(e){}
    const want = home ? 'none' : '';
    if(b.style.display === want) return;
    b.style.display = want;
  };
  update();
  document.addEventListener('visibilitychange', () => { if(!document.hidden) update(); });
  window.addEventListener('focus', update);
  b.addEventListener('click', () => { try{ thorBridge.exitApp(); }catch(e){} });
});

// Safety net: if a selection ever does appear outside a text box, drop it so the page never stays tinted.
document.addEventListener('selectionchange', () => {
  if(!thorBridge) return;
  const sel = window.getSelection && window.getSelection();
  if(!sel || sel.isCollapsed) return;
  const a = document.activeElement;
  if(a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA')) return;
  sel.removeAllRanges();
});

// Display: the old-TV start-up animation on the top screen when a game starts.
(function(){
  const row = document.getElementById('startup-anim-row'), sw = document.getElementById('startup-anim-switch');
  if(!row || !sw || typeof thorBridge === 'undefined' || !thorBridge || typeof thorBridge.startupAnim !== 'function') return;
  row.style.display = '';
  const show = on => { sw.classList.toggle('on', on); sw.setAttribute('aria-checked', String(on)); };
  let on = true;
  try{ on = !!thorBridge.startupAnim(); }catch(e){}
  show(on);
  sw.addEventListener('click', (e) => {
    e.stopPropagation();
    on = !on;
    show(on);
    try{ thorBridge.setStartupAnim(on); }catch(err){}
  });
})();

// Display: dim the bottom screen while a game runs (MainActivity). Two-screen devices only; off unless switched on.
(function(){
  const row = document.getElementById('dim-play-row'), sw = document.getElementById('dim-play-switch');
  if(!row || !sw || !thorBridge || typeof thorBridge.dimWhilePlaying !== 'function') return;
  let two = false;
  try{ two = !!thorBridge.twoScreensForDim(); }catch(e){}
  if(!two) return;
  row.style.display = '';
  const show = on => { sw.classList.toggle('on', on); sw.setAttribute('aria-checked', String(on)); };
  let on = false;
  try{ on = !!thorBridge.dimWhilePlaying(); }catch(e){}
  show(on);
  sw.addEventListener('click', (e) => {
    e.stopPropagation();
    on = !on;
    show(on);
    try{ thorBridge.setDimWhilePlaying(on); }catch(err){}
  });
})();
// Asked by the app just before it dims: is a guide, a manual or a walkthrough video open?
window.glReading = function(){
  return !!(document.querySelector('#guide-reader-overlay.open')
    || document.documentElement.classList.contains('manual-reader-open')
    || document.querySelector('iframe[title="Walkthrough video"]'));
};

// When the tracker can't be moved to the other screen as it is, the app opens it again there. These carry over the
// tab, the open game and how far down the page was.
window.thorSaveView = function(){
  const card = document.getElementById('modal-card');
  const open = document.getElementById('modal-backdrop').classList.contains('open');
  return JSON.stringify({ tab: activeTab, game: open && card ? (card.dataset.gameId || '') : '', y: window.scrollY || 0 });
};
window.thorRestoreView = function(json){
  let v = null;
  try{ v = JSON.parse(json); }catch(e){ return; }
  if(!v) return;
  const btn = document.querySelector('.tab-btn[data-tab="' + v.tab + '"]');
  if(btn && v.tab !== activeTab) btn.click();
  const started = Date.now();
  // the games load a moment after the page does, so wait for the open game to be there
  (function tryRestore(){
    if(!v.game){ window.scrollTo(0, v.y || 0); return; }
    const all = (typeof libraryData !== 'undefined' ? libraryData : []).concat(typeof recentGamesData !== 'undefined' ? recentGamesData : []);
    const hit = all.find(g => String(g.GameID) === String(v.game));
    if(hit){ window.scrollTo(0, v.y || 0); openGameModal(hit.GameID); return; }
    if(Date.now() - started < 15000) setTimeout(tryRestore, 300);
  })();
};

