// Pull to refresh (reloads the data, not the page), the X button refresh, and swipe to close a profile.
(function(){
  let touchStartY = 0;
  let pulling = false;
  let currentPull = 0;
  const PULL_THRESHOLD = 40;
  const MAX_PULL = 56;
  const EDGE = 90; // a pull only starts when the finger lands this close to the top of the screen (px)

  const indicator = document.createElement('div');
  indicator.className = 'pull-refresh-indicator';
  indicator.textContent = 'Pull to refresh';
  document.body.insertBefore(indicator, document.body.firstChild);

  // dataset.gameId is text; the game data uses the real value, so look it up.
  const resolveGameId = (idText) => {
    const hit = libraryData.find(g => String(g.GameID) === idText)
      || recentGamesData.find(g => String(g.GameID) === idText);
    if(hit) return hit.GameID;
    return /^\d+$/.test(idText) ? Number(idText) : idText;
  };
  // A game tracked by hand has an id of its own that RetroAchievements has never heard of, so there is nothing to ask.
  const onRa = (gameId) => {
    const g = libraryData.find(x => x.GameID === gameId);
    return typeof gameId === 'number' && gameId > 0 && !(g && g.customConsole);
  };

  async function refreshOpenGameProfile(idText){
    const gameId = resolveGameId(idText);
    if(!onRa(gameId)) return;
    let fresh;
    try{
      // One call for this game: progress, award, achievements and playtime.
      fresh = await raFetch('API_GetGameInfoAndUserProgress.php', { g: gameId, a: 1 });
    }catch(e){
      return; // offline: leave the profile as it is
    }
    if(!fresh || fresh.ID === undefined && fresh.Title === undefined) return;

    const maxPossible = Number(fresh.NumAchievements ?? 0);
    const numAwarded = Number(fresh.NumAwardedToUser ?? 0);
    const numAwardedHC = Number(fresh.NumAwardedToUserHardcore ?? 0);
    const idx = libraryData.findIndex(g => g.GameID === gameId);
    if(idx !== -1){
      const old = libraryData[idx];
      libraryData[idx] = {
        ...old,
        MaxPossible: maxPossible || old.MaxPossible,
        NumAwarded: numAwarded,
        NumAwardedHardcore: numAwardedHC,
        HighestAwardKind: fresh.HighestAwardKind ?? null,
        HighestAwardDate: fresh.HighestAwardDate ?? null,
        pct: maxPossible ? Math.round((numAwarded / maxPossible) * 100) : 0,
      };
    }
    const rIdx = recentGamesData.findIndex(g => g.GameID === gameId);
    if(rIdx !== -1){
      recentGamesData[rIdx] = {
        ...recentGamesData[rIdx],
        NumPossibleAchievements: maxPossible || recentGamesData[rIdx].NumPossibleAchievements,
        NumAchieved: numAwarded,
        NumAchievedHardcore: numAwardedHC,
      };
    }

    // Drop this game's caches so the profile redraws with fresh data.
    delete gameExtendedCache[gameId];
    try{ await window.storage.delete(`ra-gameinfo:${gameId}`, false); }catch(e){}
    if(fresh.Achievements){
      achievementsListCache[gameId] = Object.values(fresh.Achievements)
        .sort((a, b) => (a.DisplayOrder ?? 0) - (b.DisplayOrder ?? 0));
    }else{
      delete achievementsListCache[gameId];
      try{ await window.storage.delete(achCacheKey(gameId), false); }catch(e){}
    }
    try{ await getEstimatedHours(gameId, true); }catch(e){}

    try{ renderRecentGames(recentGamesData); }catch(e){}
    renderLibraryViews();

    const card = $('#modal-card');
    if(!profileOpen() || card.dataset.gameId !== String(gameId)) return; // closed or another game opened
    const openPanels = openProfilePanelIds();
    const scrollTop = $('#modal-backdrop').scrollTop; // the profile scrolls itself; keep your place in it
    const padSpot = window.padHoldFocus ? window.padHoldFocus() : null; // and the controller's highlight
    stopWalkthroughPlayers(); // saves the watch position before the redraw
    try{
      await openGameModal(gameId, { restorePanels: openPanels, restoreScroll: scrollTop });
    }finally{
      if(window.padRestoreFocus){
        window.padRestoreFocus(padSpot);
        // a spot with no id of its own (a row in a list) is found by position once the lists have filled in
        if(padSpot && padSpot.sig && !padSpot.sig.id && !padSpot.sig.gid) setTimeout(() => window.padRestoreFocus(padSpot, true), 1800);
      }
    }
  }

  // While a game started from here is running, every 15 seconds the app asks RetroAchievements for your recent unlocks
  // (one small request), or every 5 seconds while a game profile is open. Nothing is redrawn unless there is a new one. When there is, the game it belongs to is brought up
  // to date (its count, percentage and award) on Last Played, the Library and the Backlog, Recent unlocks shows it, the
  // Achievement Tracker and your points catch up, and an open profile for that game updates where you are. Called from
  // thor.js.
  let liveBusy = false; // a slow answer from RA shouldn't have the next check start on top of it
  window.liveCheck = async function(){
    if(liveBusy || !creds) return;
    liveBusy = true;
    try{ await liveCheckOnce(); }catch(e){ console.error('Live check failed:', e); }finally{ liveBusy = false; }
  };
  // RetroAchievements gives out Beaten and Mastered a few seconds after the unlock that earns them, so the look right
  // after an unlock can still say In progress. A game that just had an unlock is looked at again on the next few checks
  // (one small request each) until its award shows up or the checks run out. A game already mastered is left alone.
  // These looks stay 15 seconds apart even when the check itself runs every 5 seconds, so they still cover about a
  // minute and don't add extra requests.
  const awardFollowUps = new Map(); // GameID -> checks left
  const followUpDueAt = new Map();  // GameID -> when its next look is due
  const AWARD_FOLLOW_UPS = 4;
  const FOLLOW_UP_GAP = 15000;
  const alreadyMastered = gameId => {
    const g = libraryData.find(x => x.GameID === gameId);
    return !!g && (statsMode === 'hardcore' ? g.HighestAwardKind === 'mastered' : g.HighestAwardKind === 'completed');
  };

  // When the game closes the regular checks stop, so the last unlocks and any award still on its way are looked for
  // here instead: once now, then every 15 seconds while an award is still expected.
  window.liveCheckAfterGame = function(){
    let runs = 0;
    const next = async () => {
      followUpDueAt.clear(); // these runs are already 15 seconds apart
      await window.liveCheck();
      if(++runs <= AWARD_FOLLOW_UPS && awardFollowUps.size) setTimeout(next, 15000);
    };
    next();
  };

  const unlockKey = a => a.AchievementID + ':' + a.Date + ':' + Number(a.HardcoreMode || 0);
  async function liveCheckOnce(){
    // Only the unlocks since the last check that got an answer, plus 2 minutes of overlap so none fall in a gap
    // (a failed check or the app being in the background just makes the next window longer). When there's nothing
    // to go from yet, the full 3 days Recent unlocks shows are asked for once.
    const askedAt = Date.now();
    const since = window.shownUnlockKeys ? window.unlocksCheckedAt : 0;
    const minutes = since ? Math.min(4320, Math.ceil((askedAt - since) / 60000) + 2) : 4320;
    let list;
    try{ list = await raFetch('API_GetUserRecentAchievements.php', { m: minutes }); }catch(e){ return; }
    if(!Array.isArray(list)) return;
    window.unlocksCheckedAt = askedAt;
    // What Recent unlocks shows now (renderUnlocks keeps it), so an unlock made before the first check still counts.
    if(!window.shownUnlockKeys){ renderUnlocks(list); return; } // nothing shown yet to compare with: this is the starting point
    const before = new Set(window.shownUnlockKeys);
    const fresh = list.filter(a => !before.has(unlockKey(a)));
    if(fresh.length && typeof raCheck !== 'undefined') raCheck.unlocks(fresh);
    if(!fresh.length && !awardFollowUps.size) return;

    if(fresh.length){
      // a short answer only has the new ones, so they go on top of what Recent unlocks already shows
      const merged = minutes >= 4320 ? list
        : fresh.concat(unlocksLast || []).sort((a, b) => String(b.Date).localeCompare(String(a.Date)));
      renderUnlocks(merged);
      try{ achTracker.addUnlocks(fresh); }catch(e){}
    }
    const freshIds = new Set(fresh.map(a => Number(a.GameID)).filter(n => n > 0));
    const dueFollowUps = [...awardFollowUps.keys()].filter(id => Date.now() >= (followUpDueAt.get(id) || 0));
    if(!fresh.length && !dueFollowUps.length) return;
    const gameIds = [...new Set([...freshIds, ...dueFollowUps])];
    let awardArrived = false;
    for(const gameId of gameIds){
      let awarded = false;
      try{ awarded = await liveUpdateGame(gameId); }catch(e){ console.error('Live update failed for game', gameId, e); }
      if(awarded) awardArrived = true;
      const left = freshIds.has(gameId) ? AWARD_FOLLOW_UPS : (awardFollowUps.get(gameId) || 1) - 1;
      if(left > 0 && !alreadyMastered(gameId)){
        awardFollowUps.set(gameId, left);
        followUpDueAt.set(gameId, Date.now() + FOLLOW_UP_GAP);
      }else{
        awardFollowUps.delete(gameId);
        followUpDueAt.delete(gameId);
      }
    }
    if(!fresh.length && !awardArrived) return; // a follow-up that found nothing new: nothing to redraw
    if(fresh.length){
      try{
        const points = await raFetch('API_GetUserPoints.php', {});
        if(points){ userPoints = points; if(lastProfile) renderProfile(lastProfile); }
      }catch(e){}
    }
    try{ renderRecentGames(recentGamesData); }catch(e){}
    renderLibraryViews();
  }

  // Brings one game up to date after a new unlock: its numbers and award everywhere, and its profile if it is open.
  // Returns true when its award (Beaten, Mastered) changed.
  async function liveUpdateGame(gameId){
    const idText = String(gameId);
    const fresh = await raFetch('API_GetGameInfoAndUserProgress.php', { g: gameId, a: 1 });
    if(!fresh || fresh.NumAwardedToUser === undefined) return false;
    const maxPossible = Number(fresh.NumAchievements ?? 0);
    const numAwarded = Number(fresh.NumAwardedToUser ?? 0);
    const numAwardedHC = Number(fresh.NumAwardedToUserHardcore ?? 0);
    const awardNow = fresh.HighestAwardKind ?? null;

    const lib0 = libraryData.find(g => g.GameID === gameId);
    const awardChanged = !!lib0 && awardNow !== (lib0.HighestAwardKind ?? null);
    if(lib0){
      const i = libraryData.indexOf(lib0);
      const total = maxPossible || lib0.MaxPossible;
      libraryData[i] = { ...lib0, MaxPossible: total, NumAwarded: numAwarded, NumAwardedHardcore: numAwardedHC,
        HighestAwardKind: awardNow, HighestAwardDate: fresh.HighestAwardDate ?? null,
        pct: total ? Math.round((numAwarded / total) * 100) : 0 };
    }
    const rIdx = recentGamesData.findIndex(g => g.GameID === gameId);
    if(rIdx !== -1) recentGamesData[rIdx] = { ...recentGamesData[rIdx], NumAchieved: numAwarded, NumAchievedHardcore: numAwardedHC,
      NumPossibleAchievements: maxPossible || recentGamesData[rIdx].NumPossibleAchievements };

    if(fresh.Achievements){
      const list = Object.values(fresh.Achievements).sort((a, b) => (a.DisplayOrder ?? 0) - (b.DisplayOrder ?? 0));
      try{ attachAchievementTypes(list, await getGameExtended(gameId)); }catch(e){}
      achievementsListCache[gameId] = list;
      try{ await storeAchList(gameId, list); }catch(e){}
    }
    delete gameExtendedCache[gameId];
    try{ await window.storage.delete(`ra-gameinfo:${gameId}`, false); }catch(e){}

    const card = $('#modal-card');
    if(!profileOpen() || !card || card.dataset.gameId !== idText) return awardChanged;
    // Just beaten or mastered: the profile is drawn again so its badge says so, with the sections you had open.
    if(awardChanged){
      const openPanels = openProfilePanelIds();
      stopWalkthroughPlayers();
      await openGameModal(gameId, { restorePanels: openPanels });
      return true;
    }
    // Otherwise only the numbers and the two achievement lists change; the rest of the profile stays as it is.
    const hc = statsMode === 'hardcore';
    const earnedNow = hc ? numAwardedHC : numAwarded;
    const total = maxPossible || (lib0 && lib0.MaxPossible) || 0;
    // The Achievements card at the top: count, percent and bar. The badge goes from NOT STARTED to IN PROGRESS
    // with the first unlock in this mode.
    const stat = card.querySelector('.gp-stats .gp-stat');
    if(stat && total){
      const pctNow = Math.round((earnedNow / total) * 100);
      const big = stat.querySelector('.gp-big');
      const pctEl = stat.querySelector('.gp-pct');
      const bar = stat.querySelector('.gp-bar b');
      if(big) big.textContent = `${earnedNow}/${total}`;
      if(pctEl) pctEl.textContent = `${pctNow}%`;
      if(bar) bar.style.width = `${pctNow}%`;
    }
    const badge = card.querySelector('.gp-status .gp-badge.muted');
    if(badge && earnedNow && badge.textContent !== 'In progress') badge.textContent = 'In progress';

    const list = achievementsListCache[gameId];
    const achWrap = card.querySelector('#modal-achievements');
    if(achWrap && list && achWrap.style.display !== 'none' && openAchievementsGameId != null && !achState(gameId).reorderMode){
      renderAchWrapContent(achWrap, gameId);
    }
    const beatenWrap = card.querySelector('#modal-beaten-achievements');
    if(beatenWrap && list && beatenWrap.style.display !== 'none' && openBeatenAchievementsGameId != null){
      beatenWrap.innerHTML = renderBeatenAchievementsList(list, hc);
    }
    return false;
  }

  // The profile scrolls itself (#modal-backdrop), so pulls there use its scrollTop.
  let profileMode = false;
  const profileEl = () => $('#modal-backdrop');
  const profileOpen = () => profileEl().classList.contains('open');
  // A touch inside a list that is itself scrolled down scrolls that list instead of refreshing.
  const insideScrolledChild = (node) => {
    for(let el = node; el && el !== profileEl(); el = el.parentElement){
      if(el.scrollTop > 1) return true;
    }
    return false;
  };

  // Controller X: the same refresh as a pull.
  let padRefreshing = false;
  window.padRefresh = () => {
    if(padRefreshing || !creds) return;
    let job;
    const onProfile = profileOpen() && $('#modal-card').dataset.gameId;
    if(onProfile){
      job = refreshOpenGameProfile($('#modal-card').dataset.gameId);
    }else if(!profileOpen() && $('#dashboard').style.display === 'block'){
      job = loadAll({ forceRecentPlaytime: true });
    }else{
      return;
    }
    padRefreshing = true;
    indicator.classList.toggle('over-profile', !!onProfile);
    indicator.textContent = 'Refreshing…';
    indicator.style.height = '32px';
    Promise.resolve(job).catch(() => {}).finally(() => {
      padRefreshing = false;
      indicator.style.height = '0px';
      indicator.classList.remove('over-profile');
    });
  };

  document.addEventListener('touchstart', (e) => {
    profileMode = false;
    const nearTop = e.touches.length === 1 && e.touches[0].clientY <= EDGE;
    if(profileOpen()){
      const card = $('#modal-card');
      pulling = !!creds && !!card.dataset.gameId && nearTop
        && e.touches.length === 1
        && profileEl().contains(e.target)
        && profileEl().scrollTop <= 1 // offsets can be fractional on scaled screens
        && !insideScrolledChild(e.target);
      profileMode = pulling;
    }else{
      pulling = nearTop && window.scrollY === 0 && !!creds && $('#dashboard').style.display === 'block';
    }
    if(pulling) touchStartY = e.touches[0].clientY;
  }, { passive: true });

  document.addEventListener('touchmove', (e) => {
    if(!pulling) return;
    // An achievement being dragged has already claimed this gesture.
    if(e.defaultPrevented){ pulling = false; currentPull = 0; indicator.style.height = '0px'; return; }
    const atTop = profileMode ? profileEl().scrollTop <= 1 : window.scrollY === 0;
    const delta = e.touches[0].clientY - touchStartY;
    if(delta > 0 && atTop){
      currentPull = Math.min(delta, MAX_PULL);
      indicator.classList.toggle('over-profile', profileMode);
      indicator.style.height = currentPull + 'px';
      indicator.textContent = currentPull > PULL_THRESHOLD ? 'Release to refresh' : 'Pull to refresh';
    }
  }, { passive: true });

  document.addEventListener('touchend', () => {
    if(!pulling) return;
    pulling = false;
    const wasProfile = profileMode;
    profileMode = false;
    if(currentPull > PULL_THRESHOLD){
      indicator.textContent = 'Refreshing…';
      let job;
      if(wasProfile && profileOpen()){
        job = refreshOpenGameProfile($('#modal-card').dataset.gameId);
      }else{
        job = loadAll({ forceRecentPlaytime: true });
      }
      Promise.resolve(job).catch(() => {}).finally(() => {
        indicator.style.height = '0px';
        indicator.classList.remove('over-profile');
      });
    } else {
      indicator.style.height = '0px';
      indicator.classList.remove('over-profile');
    }
    currentPull = 0;
  }, { passive: true });
})();

// Swipe left or right on a profile to close it.
(function(){
  const MIN_DISTANCE = 80; // px
  const MAX_TIME = 700;    // ms; a slow drag isn't a swipe
  const profile = $('#modal-backdrop');
  let start = null;

  // Not over things that use sideways movement: fields, the video player, reordering, sideways lists.
  function ignoresSwipe(target){
    if(target.closest('input, textarea, select, iframe, .yt-player-wrap')) return true;
    const row = target.closest('.ach-row');
    if(row && row.querySelector('.ach-reorder-controls')) return true;
    if(target.closest('.ach-tiles.reordering')) return true;
    for(let el = target; el && el !== profile; el = el.parentElement){
      const overflowX = getComputedStyle(el).overflowX;
      if((overflowX === 'auto' || overflowX === 'scroll') && el.scrollWidth > el.clientWidth + 1) return true;
    }
    return false;
  }
  const pageIsZoomed = () => window.visualViewport && window.visualViewport.scale > 1.05;

  profile.addEventListener('touchstart', (e) => {
    start = null;
    if(e.touches.length !== 1 || pageIsZoomed() || ignoresSwipe(e.target)) return;
    start = { x: e.touches[0].clientX, y: e.touches[0].clientY, time: Date.now() };
  }, { passive: true });
  profile.addEventListener('touchmove', (e) => {
    if(e.touches.length > 1 || e.defaultPrevented) start = null;
  }, { passive: true });
  profile.addEventListener('touchend', (e) => {
    if(!start) return;
    const touch = e.changedTouches[0];
    const dx = touch.clientX - start.x;
    const dy = touch.clientY - start.y;
    const quick = Date.now() - start.time < MAX_TIME;
    start = null;
    if(quick && Math.abs(dx) >= MIN_DISTANCE && Math.abs(dy) < Math.abs(dx) * 0.5) closeGameModal();
  }, { passive: true });
})();
