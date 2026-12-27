// Loading the library from RA, connect/disconnect, and the casual/hardcore toggle.

const dashCacheKey = () => `ra-dash:${raUserKey()}`;

async function loadDashCache(){
  try{
    const r = await window.storage.get(dashCacheKey(), false);
    return r && r.value ? JSON.parse(r.value) : null;
  }catch(e){
    return null;
  }
}

async function saveDashCache(dash){
  try{ await window.storage.set(dashCacheKey(), JSON.stringify(dash), false); }catch(e){}
}

// Builds libraryData from RA's completion progress, plus manually added games RA doesn't show yet.
async function buildLibraryFromProgress(results){
  libraryData = results.map(g => ({
    ...g,
    pct: Number(g.MaxPossible) ? Math.round((Number(g.NumAwarded)/Number(g.MaxPossible))*100) : 0,
    lastPlayed: g.LastPlayed || g.MostRecentAwardedDate || null,
  }));

  // Manually added games not played yet; ones RA now lists are dropped.
  const realIds = new Set(libraryData.map(g => g.GameID));
  const manual = await loadManualGames();
  const pendingReal = await loadPendingRealGames();
  // their ROM paths are kept before the entries go, and given to the Library entries RA's list made
  const romPaths = await loadRomPaths();
  let pathsChanged = false;
  [...manual, ...pendingReal].forEach(g => {
    if(g.romPath && romPaths[g.GameID] !== g.romPath){ romPaths[g.GameID] = g.romPath; pathsChanged = true; }
  });
  if(pathsChanged) await saveRomPaths(romPaths);
  libraryData.forEach(g => { if(!g.romPath && romPaths[g.GameID]) g.romPath = romPaths[g.GameID]; });
  const stillManual = manual.filter(g => !realIds.has(g.GameID));
  const renamed = await normalizeCustomConsoleNames(stillManual);
  if(stillManual.length !== manual.length || renamed) await saveManualGames(stillManual);
  libraryData = [...libraryData, ...stillManual];

  // Games promoteManualGameToReal() saw progress on that this list doesn't have yet.
  const stillPending = pendingReal.filter(g => !realIds.has(g.GameID));
  const pendingDates = stillPending.map(g => g.lastPlayed);
  libraryData = [...libraryData, ...stillPending];
  updateLastPlayedDates();
  // these only have the date saved with them, so a newer one is saved too
  const datesChanged = stillPending.some((g, i) => g.lastPlayed !== pendingDates[i]);
  if(stillPending.length !== pendingReal.length || datesChanged) await savePendingRealGames(stillPending);
}

// When each Library game was last played: the newest of the date it has (RA's progress list only knows the last
// unlock), RA's recently played list, and the last time it was started from here. Without the last two, a game
// played with no unlocks stayed where it was. Saved as ISO strings, so the column sorts right.
function updateLastPlayedDates(){
  const recentPlayed = new Map(recentGamesData.map(r => [String(r.GameID), r.LastPlayed]));
  const launched = (typeof thorLaunchTimes === 'function') ? thorLaunchTimes() : {};
  libraryData.forEach(g => {
    const id = String(g.GameID);
    const times = [g.lastPlayed, recentPlayed.get(id), launched[id]]
      .map(parseRADate).filter(Boolean).map(d => d.getTime());
    g.lastPlayed = times.length ? new Date(Math.max(...times)).toISOString() : null;
  });
}

// Redraws everything that depends on the library. One view failing doesn't stop the others.
function renderLibraryViews(){
  const safe = (fn, wrapSel, what) => {
    try{ fn(); }
    catch(e){ if(wrapSel) $(wrapSel).innerHTML = `<div class="error-box">Couldn't display ${what}: ${e.message}</div>`; }
  };
  safe(renderSystemChips);
  // Only one of the Library, Backlog and Beaten lists can be on screen. That one is drawn now and the others when
  // their tab is opened (renderStaleView), as drawing all three on every change made start-up and updates heavier.
  const lists = [
    ['backlog', renderBacklog, '#backlog-table-wrap', 'your backlog'],
    ['library', renderLibrary, '#lib-table-wrap', 'your library'],
    ['year', renderByYear, '#year-wrap', 'beaten by year'],
  ];
  lists.forEach(([tab, fn, wrapSel, what]) => {
    if(tab === activeTab || typeof staleViews === 'undefined'){
      if(typeof staleViews !== 'undefined') staleViews.delete(tab);
      safe(fn, wrapSel, what);
    }else{
      staleViews.add(tab);
    }
  });
  if(typeof warmStaleViews === 'function') warmStaleViews(); // the hidden lists are drawn while the app is idle
  safe(() => { if(recentGamesData.length || libraryData.some(g => g.customConsole && g.lastPlayed)) renderRecentGames(recentGamesData); }); // award labels and hidden subsets
  safe(() => { if(typeof clubs !== 'undefined') clubs.render(); }); // the progress on the Game of the Month cards
  // games from systems RA doesn't have get their pictures filled in once they are on screen
  clearTimeout(renderLibraryViews.artTimer);
  renderLibraryViews.artTimer = setTimeout(() => { if(typeof fillMissingCustomArt === 'function') fillMissingCustomArt(); }, 3000);
}

async function loadAll(opts){
  const forcePlaytimeRefresh = !!(opts && opts.forceRecentPlaytime);
  // a refresh you asked for also looks in your ROM folders again, for games added since the app started
  if(forcePlaytimeRefresh && thorBridge && typeof thorBridge.rescanRoms === 'function'){ try{ thorBridge.rescanRoms(); }catch(e){} }
  await enqueueTask(async () => {
    await migrateUserKeyCase();
    // Show the last saved copy while fresh data loads (not on an explicit refresh).
    await loadPreRaInfo();
    await loadNoSetMarks();
    const cached = forcePlaytimeRefresh ? null : await loadDashCache();
    const dash = cached ? { ...cached } : {};
    const fromCache = {};
    let gotFresh = false;

    if(cached){
      try{
        if(cached.profile){ renderProfile(cached.profile); fromCache.profile = true; }
        if(cached.points){ userPoints = cached.points; }
        if(cached.recent){ recentGamesData = cached.recent; renderRecentGames(recentGamesData); fromCache.recent = true; }
        if(cached.unlocks){ renderUnlocks(cached.unlocks); fromCache.unlocks = true; }
        achTracker.show();
        if(cached.progress){
          await buildLibraryFromProgress(cached.progress);
          renderLibraryViews();
          fromCache.library = true;
        }
        if(lastProfile) renderProfile(lastProfile);
      }catch(e){
        console.error('Showing the saved dashboard failed:', e);
      }
    }

    if(!fromCache.recent) $('#recent-games').innerHTML = '<div class="loading">Loading</div>';
    if(!fromCache.unlocks) $('#recent-unlocks').innerHTML = '<div class="loading">Loading</div>';
    if(!fromCache.library){
      $('#backlog-table-wrap').innerHTML = '<div class="loading">Loading</div>';
      $('#lib-table-wrap').innerHTML = '<div class="loading">Loading</div>';
    }

    try{
      // a refusal is asked about twice, so one odd answer doesn't hide your games
      const profile = await raFetch('API_GetUserProfile.php', {}).catch(async e => {
        if(!e.loginRefused) throw e;
        if(!raLoginRefused) await new Promise(r => setTimeout(r, 1000));
        return raFetch('API_GetUserProfile.php', {});
      });
      setRaLoginRefused(false);
      dash.profile = profile; gotFresh = true;
      renderProfile(profile);
    }catch(e){
      if(e.loginRefused){ setRaLoginRefused(true); return; } // everything else would only be refused too
      if(fromCache.profile) console.error('Profile refresh failed:', e);
      else $('#profile-hero').innerHTML = `<div class="error-box">Could not load profile: ${e.message}</div>`;
    }

    try{
      const points = await raFetch('API_GetUserPoints.php', {});
      userPoints = points;
      dash.points = points; gotFresh = true;
      if(lastProfile) renderProfile(lastProfile);
    }catch(e){
      console.error('Failed to load user points:', e);
    }

    try{
      const recent = await raFetch('API_GetUserRecentlyPlayedGames.php', { c: 12 });
      recentGamesData = recent || [];
      dash.recent = recentGamesData; gotFresh = true;
      renderRecentGames(recentGamesData);
    }catch(e){
      if(fromCache.recent) console.error('Recent games refresh failed:', e);
      else $('#recent-games').innerHTML = `<div class="error-box">Could not load recently played games: ${e.message}</div>`;
    }

    try{
      const unlocksAskedAt = Date.now();
      const unlocks = await raFetch('API_GetUserRecentAchievements.php', { m: 4320 });
      window.unlocksCheckedAt = unlocksAskedAt; // the live check only asks for unlocks since this
      dash.unlocks = unlocks; gotFresh = true;
      renderUnlocks(unlocks);
    }catch(e){
      if(fromCache.unlocks) console.error('Recent unlocks refresh failed:', e);
      else $('#recent-unlocks').innerHTML = `<div class="error-box">Could not load recent unlocks: ${e.message}</div>`;
    }

    achTracker.refresh(); // in the background, it is not waited for

    try{
      const results = await raCompletionProgress();
      dash.progress = results; gotFresh = true;
      await buildLibraryFromProgress(results);

      if(lastProfile) renderProfile(lastProfile);
    }catch(e){
      console.error('Failed to load live library data:', e);
      if(!fromCache.library){
        // Still show the manually added games.
        try{
          libraryData = await loadManualGames();
        }catch(e2){
          libraryData = [];
        }
        if(libraryData.length === 0){
          $('#lib-table-wrap').innerHTML = `<div class="error-box">Could not load your library: ${e.message}</div>`;
          $('#backlog-table-wrap').innerHTML = `<div class="error-box">Could not load your backlog: ${e.message}</div>`;
          $('#year-wrap').innerHTML = `<div class="error-box">Could not load completions: ${e.message}</div>`;
          return;
        }
        if(lastProfile) renderProfile(lastProfile);
      }
    }

    renderLibraryViews();
    if(typeof thorRetryMissing === 'function') thorRetryMissing();
    if(gotFresh) await saveDashCache(dash);
  });

  if(raLoginRefused) return;

  // An explicit refresh fetches playtime again for recent games played in the last 24 hours.
  let forceIds;
  if(forcePlaytimeRefresh){
    const cutoff = Date.now() - 24 * 60 * 60 * 1000;
    forceIds = new Set(
      recentGamesData
        .filter(g => { const d = parseRADate(g.LastPlayed); return d && d.getTime() >= cutoff; })
        .map(g => g.GameID)
    );
  }

  // Playtime loads most recently played first, so the games on screen fill in first.
  const recentIds = new Set(recentGamesData.map(g => g.GameID));
  const remainingByRecency = libraryData
    .filter(g => !recentIds.has(g.GameID))
    .slice()
    .sort((a, b) => {
      const ta = a.lastPlayed ? (parseRADate(a.lastPlayed) || 0).getTime?.() || 0 : 0;
      const tb = b.lastPlayed ? (parseRADate(b.lastPlayed) || 0).getTime?.() || 0 : 0;
      return tb - ta;
    });

  // The games on the Last Played tab load first and on their own, so it is usable straight away. The rest of the
  // library follows a few seconds later in the background, and the library list is redrawn at most every few seconds.
  loadEstimatedHoursFor(recentGamesData, () => {
    renderRecentGames(recentGamesData);
  }, forceIds).then(() => {
    renderRecentGames(recentGamesData);
    setTimeout(() => {
      let lastDraw = 0;
      // The library list is only redrawn while you are looking at it. Otherwise it is marked and drawn when you open it.
      const redraw = (last) => {
        if(activeTab !== 'library'){
          // drawn while the app is idle, but only once all the playtimes are in, not after every batch
          if(typeof staleViews !== 'undefined'){ staleViews.add('library'); if(last === true) warmStaleViews(); } else libraryDirty = true;
          return;
        }
        libraryDirty = false;
        try{ renderLibrary(); }catch(e){ console.error('renderLibrary failed:', e); }
      };
      loadEstimatedHoursFor(remainingByRecency, () => {
        const now = Date.now();
        if(now - lastDraw < 4000) return;
        lastDraw = now;
        redraw();
      }).then(() => redraw(true));
    }, 3000);
  });
}

// Without an account the tabs are still there, with a note under them on how to connect one (see .no-ra in the
// stylesheet). Nothing shows until the saved login has been looked for, so the note doesn't flash by at every start.
// A login RetroAchievements refuses is treated the same way, with the reason in the note.
let raLoginLookedFor = false;
let raLoginRefused = false;
function setRaLoginRefused(refused){
  if(raLoginRefused === refused) return;
  raLoginRefused = refused;
  updateRaConnectionView();
}
function updateRaConnectionView(){
  const hasRa = !!creds && !raLoginRefused;
  $('#ra-note-sub').textContent = creds && raLoginRefused
    ? "RetroAchievements didn't accept the username or Web API key you entered."
    : 'Your games, progress and unlocks will show up here.';
  const el = $('#ra-content');
  el.classList.toggle('no-ra', !hasRa);
  el.style.display = hasRa || raLoginLookedFor ? 'block' : 'none';
  if(typeof renderMenuRa === 'function') renderMenuRa();
}
$('#btn-ra-note').addEventListener('click', () => {
  if(thorBridge && typeof thorBridge.openAccountSettings === 'function'){
    try{ thorBridge.openAccountSettings(); return; }catch(e){}
  }
  openRaConnectModal();
});
function showDashboard(){
  $('#dashboard').style.display = 'block';
  $('#menu-wrap').style.display = 'block';
  updateRaConnectionView();
}

async function connectToRa(username, apiKey){
  creds = { username, apiKey };
  try{
    const profile = await raFetch('API_GetUserProfile.php', {});
    if(!profile || !profile.User){ throw new Error('Unexpected response. Check your username and key.'); }
    await saveCreds(username, apiKey);
    showDashboard();
    loadAll();
    return true;
  }catch(e){
    creds = null;
    throw e;
  }
}

function openRaConnectModal(){
  $('#connect-error').innerHTML = '';
  $('#ra-connect-backdrop').classList.add('open');
}
function closeRaConnectModal(){
  $('#ra-connect-backdrop').classList.remove('open');
}
$('#ra-connect-close-btn').addEventListener('click', closeRaConnectModal);
$('#ra-connect-backdrop').addEventListener('click', (e) => {
  if(e.target.id === 'ra-connect-backdrop') closeRaConnectModal();
});

$('#btn-connect').addEventListener('click', async () => {
  const username = $('#in-user').value.trim();
  const apiKey = $('#in-key').value.replace(/\s+/g, '');
  $('#connect-error').innerHTML = '';
  if(!username || !apiKey){ showError('Enter both a username and an API key.'); return; }

  const btn = $('#btn-connect');
  btn.disabled = true; btn.textContent = 'Connecting…';
  try{
    await connectToRa(username, apiKey);
    closeRaConnectModal();
  }catch(e){
    showError(`Connection failed: ${e.message}. Double-check your username and Web API key.`);
  }finally{
    btn.disabled = false; btn.textContent = 'Connect';
  }
});

// Menu, RetroAchievements: casual or hardcore progress
document.querySelectorAll('.mode-btn').forEach(b => b.addEventListener('click', () => {
  if(statsMode === b.dataset.mode) return;
  statsMode = b.dataset.mode;
  applyStatsModeLabel();
  saveStatsMode(statsMode);
  if(lastProfile) renderProfile(lastProfile);
  renderRecentGames(recentGamesData);
  achTracker.render();
  renderLibraryViews();
  if(openAchievementsGameId != null){
    const achWrap = document.getElementById('modal-achievements');
    renderAchWrapContent(achWrap, openAchievementsGameId);
  }
  if(openBeatenAchievementsGameId != null){
    const list = achievementsListCache[openBeatenAchievementsGameId];
    const beatenAchWrap = document.getElementById('modal-beaten-achievements');
    if(beatenAchWrap && list) beatenAchWrap.innerHTML = renderBeatenAchievementsList(list, statsMode === 'hardcore');
  }
  refreshOpenSubsetPanels();
}));
// Searching redraws the list a moment after the last key, not once for every letter typed.
function afterTyping(fn){
  let timer = 0;
  return () => { clearTimeout(timer); timer = setTimeout(fn, 120); };
}
$('#lib-search').addEventListener('input', afterTyping(renderLibrary));

// Game Library: Hide beaten / Show beaten. Remembered between visits.
function syncHideDoneButton(){
  const btn = $('#btn-hide-done');
  btn.textContent = libraryHideDone ? 'Show Beaten' : 'Hide Beaten';
  btn.classList.toggle('active', libraryHideDone);
  btn.setAttribute('aria-pressed', String(libraryHideDone));
}
$('#btn-hide-done').addEventListener('click', async () => {
  libraryHideDone = !libraryHideDone;
  syncHideDoneButton();
  renderSystemChips();
  // Hiding can leave the picked system empty; fall back to All.
  if(systemFilter !== 'All' && !$('#system-chips .chip.active')){ systemFilter = 'All'; renderSystemChips(); }
  renderLibrary();
  try{ await window.storage.set('library-hide-done', libraryHideDone ? '1' : '0', false); }catch(e){}
});
(async () => {
  try{
    const saved = await window.storage.get('library-hide-done', false);
    if(saved && saved.value === '1'){
      libraryHideDone = true;
      syncHideDoneButton();
      if(libraryData && libraryData.length){ renderSystemChips(); renderLibrary(); }
    }
  }catch(e){}
})();
$('#backlog-search').addEventListener('input', afterTyping(renderBacklog));
