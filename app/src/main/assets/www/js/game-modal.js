// Game profile screens (custom and RA games) and the box art zoom viewer.

function showError(msg){
  $('#connect-error').innerHTML = `<div class="error-box">${msg}</div>`;
}

async function getGameExtended(gameId, opts){
  if(gameExtendedCache[gameId]) return gameExtendedCache[gameId];
  // background and normal asks are kept apart, so opening a game never waits behind the slower background queue
  const bg = !!(opts && opts.background);
  return raOnce('gameinfo:' + gameId + (bg ? ':bg' : ''), () => loadGameExtended(gameId, opts));
}

async function loadGameExtended(gameId, opts){
  if(gameExtendedCache[gameId]) return gameExtendedCache[gameId];

  const cacheKey = `ra-gameinfo:${gameId}`;
  try{
    const r = await window.storage.get(cacheKey, false);
    if(r && r.value){
      const parsed = JSON.parse(r.value);
      if(Date.now() - parsed.ts < 7 * 24 * 60 * 60 * 1000){
        gameExtendedCache[gameId] = parsed.data;
        return parsed.data;
      }
    }
  }catch(e){}

  const data = await raFetch('API_GetGameExtended.php', { i: gameId }, opts);
  gameExtendedCache[gameId] = data;
  try{ await window.storage.set(cacheKey, JSON.stringify({ data, ts: Date.now() }), false); }catch(e){}
  return data;
}

// Resting the controller on a game for a moment reads what its profile needs from this device ahead of time (its
// game info, achievement list and playtime), so pressing B opens it almost at once. Only what is already saved is
// read: nothing is asked of RetroAchievements here, the profile still does that itself when it opens.
let warmTimer = 0;
const warmedGames = new Set();
function warmGameProfileSoon(el){
  clearTimeout(warmTimer);
  const holder = el && el.closest && el.closest('[data-game-id]');
  const id = holder ? Number(holder.getAttribute('data-game-id')) : 0;
  if(!(id > 0) || warmedGames.has(id)) return;
  warmTimer = setTimeout(() => { warmGameProfile(id).catch(() => {}); }, 300);
}
async function warmGameProfile(gameId){
  if(warmedGames.has(gameId)) return;
  warmedGames.add(gameId);
  if(!gameExtendedCache[gameId]){
    try{
      const r = await window.storage.get(`ra-gameinfo:${gameId}`, false);
      const parsed = r && r.value ? JSON.parse(r.value) : null;
      if(parsed && Date.now() - parsed.ts < 7 * 24 * 60 * 60 * 1000 && !gameExtendedCache[gameId]) gameExtendedCache[gameId] = parsed.data;
    }catch(e){}
  }
  if(!achievementsListCache[gameId]){
    const stored = await readStoredAchList(gameId);
    if(stored && !achievementsListCache[gameId]) achievementsListCache[gameId] = stored;
  }
  try{ await getEstimatedHours(gameId, false, true, true); }catch(e){} // savedOnly: never asks RetroAchievements
}

function findGameLocal(gameId){
  return libraryData.find(g => g.GameID === gameId) || recentGamesData.find(g => g.GameID === gameId) || null;
}

// A score resting on only a few reviews gets a *: fewer than this many votes in all, counting the sources that say
// how many people voted. A single source that doesn't say (ScreenScraper) gets one too.
const RATING_FEW_VOTES = 20;
function ratingIsThin(rating){
  if(!rating || !rating.sources.length) return false;
  const counted = rating.sources.filter(s => s.votes != null);
  if(counted.length === rating.sources.length) return counted.reduce((n, s) => n + s.votes, 0) < RATING_FEW_VOTES;
  return rating.sources.length === 1;
}

// The review score badge: the average of every source's score (see igdb.js), with a * when it rests on few reviews.
// Tapping the badge shows each source's score in a bubble, with a button to look the score up again.
function attachRatingLookup(gameId, title, consoleName, card){
  const badge = card.querySelector('#rating-badge');
  if(badge) badge.innerHTML = `<span class="rawg-score tier-muted">…</span>`;

  const closeBubble = () => card.querySelectorAll('.rating-bubble').forEach(b => b.remove());

  const showBubble = (rating, runLookup) => {
    closeBubble();
    const row = card.querySelector('.rawg-badge-row');
    if(!row) return;
    const lines = rating && rating.sources.length
      ? rating.sources.map(s => `<div class="rating-src"><span class="n">${esc(s.label)}</span>`
          + `${s.votes ? `<span class="v">${s.votes.toLocaleString()} ${s.votes === 1 ? 'vote' : 'votes'}</span>` : ''}`
          + `<span class="s">${s.score}</span></div>`).join('')
      : '<p class="rating-none">No review site has a score for this game.</p>';
    const one = ratingIsThin(rating) ? '<p class="rating-note">* Based on only a few reviews.</p>' : '';
    const bubble = document.createElement('div');
    bubble.className = 'rating-bubble';
    bubble.innerHTML = `<p class="rating-head">Review score${rating ? `: ${rating.score}${ratingIsThin(rating) ? '*' : ''}` : ''}</p>`
      + `${lines}${one}<button class="rating-again" type="button">Look up again</button>`;
    bubble.addEventListener('click', e => e.stopPropagation());
    bubble.querySelector('.rating-again').addEventListener('click', () => { closeBubble(); runLookup(true); });
    row.appendChild(bubble);
  };

  const runLookup = (force) => {
    const badgeEl0 = card.querySelector('#rating-badge');
    if(force && badgeEl0) badgeEl0.innerHTML = `<span class="rawg-score tier-muted">…</span>`;
    getGameRating(title, consoleName, force).then(rating => {
      if(card.dataset.gameId !== String(gameId)) return; // another game was opened meanwhile
      const badgeEl = card.querySelector('#rating-badge');
      if(!badgeEl) return;

      const label = rating ? `${rating.score}${ratingIsThin(rating) ? '*' : ''}` : 'NR'; // not rated
      const tier = !rating ? 'tier-muted' : rating.score >= 80 ? 'tier-green' : rating.score >= 50 ? 'tier-yellow' : 'tier-red';
      badgeEl.innerHTML = `<span class="rawg-score ${tier}" id="rating-retry" role="button" title="Tap to see where the score comes from">${label}</span>`;

      const scoreEl = card.querySelector('#rating-retry');
      if(scoreEl){
        scoreEl.style.cursor = 'pointer';
        scoreEl.addEventListener('click', e => {
          e.stopPropagation();
          if(card.querySelector('.rating-bubble')) closeBubble();
          else showBubble(rating, runLookup);
        });
      }
    });
  };
  if(!card.dataset.ratingCloser){
    card.dataset.ratingCloser = '1';
    card.addEventListener('click', () => card.querySelectorAll('.rating-bubble').forEach(b => b.remove()));
  }
  runLookup(false);
}

// Saves changes to a manually added game and redraws the lists.
function updateManualGame(gameId, changes){
  return enqueueTask(async () => {
    const idx = libraryData.findIndex(g => g.GameID === gameId);
    if(idx === -1) return;
    libraryData[idx] = { ...libraryData[idx], ...changes };

    const manual = await loadManualGames();
    const manualIdx = manual.findIndex(g => g.GameID === gameId);
    if(manualIdx !== -1){
      manual[manualIdx] = { ...manual[manualIdx], ...changes };
      await saveManualGames(manual);
    }
    renderLibraryViews();
  });
}
function updateManualBeatenStatus(gameId, beaten, dateStr){
  return updateManualGame(gameId, { manualBeaten: beaten, manualBeatenDate: beaten ? dateStr : null });
}
// "Now Playing" is ticked while you're playing a non-RA game, which puts it in the library. A beaten game is in the
// library either way, so beating it unticks Now Playing (tick it again when you replay it).
// Now Playing and Mark as beaten on a game RetroAchievements lists with no achievements. They work like the ones on
// a game tracked by hand: beating it unticks Now Playing, and unticking the beat puts it back to playing.
function wireNoSetMarks(card, gameId, statusHtml){
  const started = card.querySelector('#noset-started-checkbox');
  const beaten = card.querySelector('#noset-beaten-checkbox');
  const dateWrap = card.querySelector('#noset-beaten-date-wrap');
  const dateInput = card.querySelector('#noset-beaten-date');
  if(!started || !beaten) return;
  const refresh = () => {
    const el = card.querySelector('#noset-status-val');
    if(el) el.innerHTML = statusHtml();
  };
  started.addEventListener('change', async () => {
    await saveNoSetMark(gameId, { started: started.checked });
    refresh();
  });
  beaten.addEventListener('change', async () => {
    dateWrap.style.display = beaten.checked ? 'block' : 'none';
    if(beaten.checked && !dateInput.value) dateInput.value = playLogToday(); // today here, not in UTC
    started.checked = !beaten.checked;
    await saveNoSetMark(gameId, { started: !beaten.checked, beaten: beaten.checked, beatenDate: beaten.checked ? (dateInput.value || null) : null });
    refresh();
  });
  dateInput.addEventListener('change', async () => {
    if(!beaten.checked) return;
    await saveNoSetMark(gameId, { beatenDate: dateInput.value || null });
    refresh();
  });
}

function updateManualStartedStatus(gameId, started){
  return updateManualGame(gameId, { manualStarted: started });
}

// The top of a game profile, built to fit one screen (so a screenshot of a game you've beaten shows it all): the
// cover on the left; beside it the title and console, the status (BEATEN and the date), the progress and playtime
// cards, then the genre, release date and publisher. The cover itself (.modal-art-wrap) is moved into place
// afterwards by placeHeroCover, so everything that already works on it (zoom, rating, box art choice) carries on.
function profileHeroHtml(o){
  const details = (o.details || []).filter(d => d && d[1] && d[1] !== '—');
  return `
      <div class="gp-hero">
        <div class="gp-cover"></div>
        <div class="gp-info">
          <div><h2 class="gp-title">${esc(o.title)}</h2><p class="gp-console">${esc(o.console)}</p></div>
          <div class="gp-status"${o.statusId ? ` id="${o.statusId}"` : ''}>${o.statusHtml}</div>
          <div class="gp-stats">${o.leftStat}${o.rightStat}</div>
          ${details.length ? `<div class="gp-details">${details.map(d =>
            `<div${d[2] ? ' class="wide"' : ''}><span class="gp-k">${d[0]}</span><div class="v">${esc(d[1])}</div></div>`).join('')}</div>` : ''}
        </div>
      </div>`;
}
// The title never breaks inside a word ("Snowboardi / ng"): it gets smaller until its longest word fits on a line and
// the whole title fits in three lines, down to a floor that stays readable.
function fitHeroTitle(card){
  const t = card && card.querySelector('.gp-title');
  if(!t || !t.isConnected) return;
  t.style.fontSize = '';
  const go = () => {
    if(!t.clientWidth) return; // not on screen yet
    let size = parseFloat(getComputedStyle(t).fontSize) || 28;
    const floor = size * 0.55;
    const tooBig = () => {
      const lh = parseFloat(getComputedStyle(t).lineHeight) || size * 1.1;
      return t.scrollWidth > t.clientWidth + 1 || t.getBoundingClientRect().height > lh * 3 + 2;
    };
    while(size > floor && tooBig()){
      size = Math.max(floor, size * 0.93);
      t.style.fontSize = size + 'px';
    }
  };
  go();
  // the theme's font may still be loading; measure again once it is in
  if(document.fonts && document.fonts.ready) document.fonts.ready.then(() => { t.style.fontSize = ''; go(); });
}

function placeHeroCover(card){
  const slot = card.querySelector('.gp-cover'), art = card.querySelector('.modal-art-wrap');
  if(slot && art) slot.appendChild(art);
  // A landscape box (most North American SNES and N64 boxes) would shrink to a strip beside the text, so it gets its
  // own layout: the cover big on the left with the title and status beside it, the cards and details across below.
  const hero = card.querySelector('.gp-hero'), img = card.querySelector('.modal-art');
  if(!hero || !img) return;
  const fit = () => {
    if(!img.naturalWidth || !img.naturalHeight) return;
    hero.classList.toggle('gp-wide', img.naturalWidth / img.naturalHeight > 1.15);
    fitHeroTitle(card);
  };
  fitHeroTitle(card);
  img.addEventListener('load', fit); // also when another box art is picked
  if(img.complete) fit();
}
// The status badge: BEATEN or MASTERED (with the date) once done, otherwise a quieter IN PROGRESS / NOT STARTED.
function heroStatusHtml(label, tone, date, extra){
  return `<span class="gp-badge ${tone || ''}">${esc(label)}</span>${date ? `<span class="gp-date">${esc(date)}</span>` : ''}${extra || ''}`;
}
function manualHeroStatus(local){
  if(local.manualBeaten) return heroStatusHtml('Beaten', '', formatManualBeatenDate(local.manualBeatenDate));
  return heroStatusHtml(local.manualStarted ? 'In progress' : 'Not started', 'muted');
}

function renderCustomGameModal(gameId, local, card){
  const boxArt = imgUrl(local.ImageBoxArt || local.ImageIcon || '');
  card.querySelector('.modal-art').src = (typeof cachedBoxArt === 'function' && cachedBoxArt(gameId)) || boxArt;

  let releasedLabel = '—';
  if(local.released){
    const d = parseLocalDay(local.released);
    releasedLabel = d ? d.toLocaleDateString() : local.released;
  }
  const beatenDateValue = local.manualBeatenDate || '';

  card.querySelector('.modal-body').innerHTML = `
      ${profileHeroHtml({
        title: local.Title, console: local.ConsoleName,
        statusId: 'manual-status-val', statusHtml: manualHeroStatus(local),
        leftStat: `<div class="gp-stat"><div class="gp-k">Achievements</div><div class="gp-big" style="color:var(--muted);font-size:0.95rem">Not on RA</div></div>`,
        rightStat: `<div class="gp-stat"><div class="gp-k">Playtime</div><div class="gp-pt"><span class="gp-big" id="manual-playtime-val" style="color:var(--muted)">—</span></div>
          <div class="gp-k" id="manual-last-row" style="display:none;margin-top:4px;">Last played <span id="manual-last-val" style="text-transform:none;letter-spacing:0"></span></div></div>`,
        details: [['Genre', local.genre || '—'], ['Released', releasedLabel], ['Publisher', local.publisher || '', true]],
      })}

      ${usesPlayLog(local.ConsoleName) ? `
      <button class="btn-view-achievements" id="modal-playlog-btn" style="margin-top:0;margin-bottom:14px;"><span class="arrow">▸</span> Play log</button>
      <div class="guide-panel" id="modal-playlog-panel" style="display:none;margin-bottom:14px;"></div>
      ` : ''}

      <div class="field" style="text-align:left;margin-bottom:14px;">
        <label style="display:flex; align-items:center; gap:8px; cursor:pointer; font-family:inherit; font-size:0.8125rem; color:var(--text);">
          <input type="checkbox" id="manual-started-checkbox" ${local.manualStarted ? 'checked' : ''} style="width:16px;height:16px;">
          <span>Now Playing</span>
        </label>
      </div>

      <div class="field" style="text-align:left;margin-bottom:14px;">
        <label style="display:flex; align-items:center; gap:8px; cursor:pointer; font-family:inherit; font-size:0.8125rem; color:var(--text);">
          <input type="checkbox" id="manual-beaten-checkbox" ${local.manualBeaten ? 'checked' : ''} style="width:16px;height:16px;">
          <span>Mark as beaten</span>
        </label>
        <div id="manual-beaten-date-wrap" style="margin-top:10px; ${local.manualBeaten ? '' : 'display:none;'}">
          <label>Date beaten</label>
          <input type="date" id="manual-beaten-date" value="${beatenDateValue}">
        </div>
      </div>

      ${thorPlayButtonHtml()}

      <button class="btn-view-achievements" id="modal-details-btn"><span class="arrow">▸</span> Game Details<span class="fs-expand" role="button" tabindex="-1" aria-label="Full screen" title="Full screen"></span></button>
      <div class="gd-wrap" id="modal-details" style="display:none;"></div>

      <button class="btn-view-achievements" id="modal-guide-btn"><span class="arrow">▸</span> Game Guide</button>
      <div class="guide-panel" id="modal-guide-panel" style="display:none;"></div>

      <button class="btn-view-achievements" id="modal-cheats-btn"><span class="arrow">↗</span> Need Cheats?</button>

      <button class="btn-view-achievements" id="modal-link-ra-btn"><span class="arrow">▸</span> Link to RetroAchievements</button>
      <div class="guide-panel" id="modal-link-ra-panel" style="display:none;"></div>

      ${canPatchConsole(local.ConsoleName) ? `
      <button class="btn-view-achievements" id="modal-patch-btn"><span class="arrow">▸</span> ROM Hacks</button>
      <div class="guide-panel" id="modal-patch-panel" style="display:none;"></div>
      ` : ''}

      <button class="btn-view-achievements" id="modal-yt-btn"><span class="arrow">▸</span> Search YouTube</button>
      <div class="guide-panel" id="modal-yt-panel" style="display:none;"></div>
      ${saveManagerHtml()}

      <div class="modal-links">
        <a href="https://howlongtobeat.com/?q=${encodeURIComponent(local.Title)}" target="_blank" rel="noopener">Search HowLongToBeat ↗</a>
      </div>

      <p class="modal-note">Not on RetroAchievements: tracked by hand and left out of RetroAchievements stats. Ratings via <a href="https://www.igdb.com" target="_blank" rel="noopener" style="color:var(--teal)">IGDB</a>.</p>
    `;

  placeHeroCover(card);
  // a set being made for it on RetroAchievements (claims.js)
  if(typeof showSetInDevelopment === 'function') showSetInDevelopment(card, { raId: null, title: local.Title, console: local.ConsoleName });
  const startedCheckbox = card.querySelector('#manual-started-checkbox');
  const checkbox = card.querySelector('#manual-beaten-checkbox');
  const dateWrap = card.querySelector('#manual-beaten-date-wrap');
  const dateInput = card.querySelector('#manual-beaten-date');

  const refreshManualStatus = () => {
    const el = card.querySelector('#manual-status-val');
    if(el) el.innerHTML = manualHeroStatus(local);
  };

  // Unticking Now Playing on a game that isn't beaten moves it back to the Backlog; a beaten game stays in the library.
  // Play log (PS4, PS5, Xbox One, Xbox Series X|S, Switch 2, PC): the total is the game's Playtime and the newest session is when it was last played.
  const showPlayLog = () => {
    if(!usesPlayLog(local.ConsoleName)) return;
    const fresh = libraryData.find(g => g.GameID === gameId) || local;
    const mins = playLogTotal(fresh);
    const ptEl = card.querySelector('#manual-playtime-val');
    if(ptEl){ ptEl.textContent = mins ? playLogTime(mins) : '—'; ptEl.style.color = mins ? 'var(--gold)' : 'var(--muted)'; }
    const lastRow = card.querySelector('#manual-last-row');
    const sessions = playLogSessions(fresh);
    if(lastRow){
      const days = sessions.map(s => s.date);
      const port = playLogPortLast(gameId);
      if(port) days.push(playLogDay(new Date(port)));
      lastRow.style.display = days.length ? '' : 'none';
      if(days.length) card.querySelector('#manual-last-val').textContent = playLogDateLabel(days.sort().pop());
    }
    // the first logged session ticks Now Playing
    if(fresh.manualStarted && !local.manualStarted){
      local.manualStarted = true;
      startedCheckbox.checked = true;
      refreshManualStatus();
    }
  };
  if(usesPlayLog(local.ConsoleName)){
    showPlayLog();
    setupPlayLogUI(gameId, card, showPlayLog);
  }

  startedCheckbox.addEventListener('change', async () => {
    const nowStarted = startedCheckbox.checked;
    await updateManualStartedStatus(gameId, nowStarted);
    local.manualStarted = nowStarted;
    refreshManualStatus();
  });

  checkbox.addEventListener('change', async () => {
    dateWrap.style.display = checkbox.checked ? 'block' : 'none';
    if(checkbox.checked && !dateInput.value){
      dateInput.value = playLogToday(); // today here, not in UTC
    }
    // Beaten: no longer playing, and still in the library. Unticked again: back to playing, so it stays in the
    // library rather than dropping to the Backlog.
    const playing = !checkbox.checked;
    if(startedCheckbox.checked !== playing){
      startedCheckbox.checked = playing;
      await updateManualStartedStatus(gameId, playing);
      local.manualStarted = playing;
    }
    await updateManualBeatenStatus(gameId, checkbox.checked, dateInput.value || null);
    local.manualBeaten = checkbox.checked; local.manualBeatenDate = dateInput.value || null;
    refreshManualStatus();
  });
  dateInput.addEventListener('change', async () => {
    if(checkbox.checked){
      await updateManualBeatenStatus(gameId, true, dateInput.value || null);
      local.manualBeatenDate = dateInput.value || null;
      refreshManualStatus();
    }
  });

  thorWirePlay(card, gameId, local.Title, local.ConsoleName, boxArt, local.romPath);
  setupSaveManager(card, { gameId, title: local.Title, console: local.ConsoleName, file: local.romPath });
  afterProfileExtras(card, gameId, () => setupControlsCard(card, { gameId, title: local.Title, console: local.ConsoleName, file: local.romPath }));
  applyBoxPick(card, gameId, local.Title, local.ConsoleName, boxArt, local.romPath);
  // its cover is a file on another device: find one for this device
  if(local.ImageIcon && typeof artNotHere === 'function' && artNotHere(local)){
    coverForHere(local).then(url => {
      if(url && card.dataset.gameId === String(gameId) && !card.dataset.boxPicked) card.querySelector('.modal-art').src = url;
    }).catch(() => {});
  }
  if(typeof betterBoxArt === 'function' && !local.ImageIcon){
    betterBoxArt(gameId, local.Title, local.ConsoleName, local.romPath).then(url => {
      if(url && card.dataset.gameId === String(gameId) && !card.dataset.boxPicked) card.querySelector('.modal-art').src = url;
    }).catch(() => {});
  }
  // Games RetroAchievements doesn't know: the time played on this device, counted while the game is on screen.
  if(!usesPlayLog(local.ConsoleName)) thorFillPlaytime(card, local.Title, local.ConsoleName);
  attachRatingLookup(gameId, local.Title, local.ConsoleName, card);
  setupGameDetailsUI(gameId, local.Title, card, { aboutOnly: true, consoleName: local.ConsoleName, developer: local.developer,
    publisher: local.publisher, genre: local.genre, released: releasedLabel });
  afterProfileExtras(card, gameId, () => setupGameGuideUI(gameId, local.Title, card, local.ConsoleID));
  setupCheatsUI(gameId, local.Title, card, local.ConsoleName);
  setupWalkthroughUI(gameId, local.Title, card, local.ConsoleName);
  setupLinkRaUI(gameId, local, card);
  if(canPatchConsole(local.ConsoleName)) openRomPatchUI(gameId, local.Title, card, local.ConsoleName);
}

// "Link to RetroAchievements": find a non-RA game on RA and convert it.
function setupLinkRaUI(gameId, local, card){
  const btn = card.querySelector('#modal-link-ra-btn');
  const panel = card.querySelector('#modal-link-ra-panel');
  if(!btn || !panel) return;
  let built = false;

  btn.addEventListener('click', async () => {
    const nowOpen = panel.style.display === 'none';
    panel.style.display = nowOpen ? 'block' : 'none';
    btn.classList.toggle('open', nowOpen);
    if(!nowOpen || built) return;
    built = true;

    panel.innerHTML = `
        <div class="field">
          <label>System</label>
          <select id="link-ra-system"><option>Loading systems…</option></select>
        </div>
        <div class="field">
          <label>Game title</label>
          <input id="link-ra-title" type="text" value="${local.Title.replace(/"/g, '&quot;')}" autocomplete="off">
        </div>
        <button class="btn-primary" id="link-ra-search-btn">Search</button>
        <div id="link-ra-results"></div>
      `;

    const sel = panel.querySelector('#link-ra-system');
    try{
      const consoles = await getConsoleList();
      const sorted = (consoles || [])
        .map(c => ({ id: c.ID ?? c.id, name: c.Name ?? c.name }))
        .filter(c => c.id != null && c.name)
        .sort((a, b) => a.name.localeCompare(b.name));
      sel.innerHTML = sorted.map(c => `<option value="${c.id}">${esc(c.name)}</option>`).join('');
    }catch(e){
      sel.innerHTML = '<option value="">Could not load systems</option>';
    }

    const runSearch = async () => {
      const consoleId = sel.value;
      const query = panel.querySelector('#link-ra-title').value.trim();
      const resultsEl = panel.querySelector('#link-ra-results');
      if(!query || !consoleId){
        resultsEl.innerHTML = '<div class="ag-empty">Pick a system and enter a title.</div>';
        return;
      }
      resultsEl.innerHTML = '<div class="loading">Searching</div>';
      try{
        const list = await getGameListForConsole(consoleId);
        const matches = rankGames(list, query);
        if(matches.length === 0){
          resultsEl.innerHTML = '<div class="ag-empty">No matching games found on this system.</div>';
          return;
        }
        const consoleName = sel.options[sel.selectedIndex] ? sel.options[sel.selectedIndex].textContent : '';
        resultsEl.innerHTML = matches.map(g => {
          const id = g.ID ?? g.id;
          const title = g.Title ?? g.title;
          const icon = g.ImageIcon ?? g.imageIcon;
          const numAch = g.NumAchievements ?? g.numAchievements ?? 0;
          return `
              <div class="ag-result" data-game-id="${id}">
                <img loading="lazy" decoding="async" src="${imgUrl(icon)}" alt="">
                <span class="t">${esc(title)}</span>
                <span class="n">${numAch} ach.</span>
              </div>
            `;
        }).join('');
        resultsEl.querySelectorAll('.ag-result').forEach(el => {
          el.addEventListener('click', () => {
            const id = Number(el.getAttribute('data-game-id'));
            const match = matches.find(g => Number(g.ID ?? g.id) === id);
            if(match) convertCustomToRaGame(gameId, match, consoleId, consoleName);
          });
        });
      }catch(e){
        resultsEl.innerHTML = `<div class="error-box">Search failed: ${e.message}</div>`;
      }
    };
    panel.querySelector('#link-ra-search-btn').addEventListener('click', runSearch);
    panel.querySelector('#link-ra-title').addEventListener('keydown', (e) => {
      if(e.key === 'Enter') runSearch();
    });
  });
}

let openAchievementsGameId = null; // game whose achievements panel is showing, so a mode switch can redraw it
let openBeatenAchievementsGameId = null; // same, for Beaten Achievements

// Opening a profile adds a history entry, so Back closes the profile instead of leaving the app.
// Closing it any other way removes the entry again.
let profileHistoryPushed = false;
function pushProfileHistory(){
  if(profileHistoryPushed) return; // already open (redrawn by pull-to-refresh)
  profileHistoryPushed = true;
  history.pushState({ gltProfile: true }, '');
}
window.addEventListener('popstate', () => {
  if(!profileHistoryPushed) return;
  profileHistoryPushed = false;
  if($('#modal-backdrop').classList.contains('open')) closeGameModal({ fromHistory: true });
});

// Ids of the profile's expanded section buttons.
function openProfilePanelIds(){
  return Array.from($('#modal-card').querySelectorAll('.btn-view-achievements.open'))
    .map(btn => btn.id)
    .filter(Boolean);
}

// Expands those sections again after the profile is redrawn.
function reopenProfilePanels(card, ids){
  ids.forEach(id => {
    const btn = card.querySelector('#' + id);
    if(btn && btn.style.display !== 'none' && !btn.classList.contains('open')) btn.click();
  });
}

// opts.restorePanels: ids from openProfilePanelIds(), to keep sections open across a pull-to-refresh.
async function openGameModal(gameId, opts){
  if(typeof window.crashScreen === 'function') window.crashScreen('profile');
  if(typeof clearNewPortDot === 'function') clearNewPortDot(gameId);
  const restorePanels = (opts && opts.restorePanels) || [];
  const card = $('#modal-card');
  const local = findGameLocal(gameId);
  if(window.glFsExit) window.glFsExit(); // a section left full screen closes with its game
  card.dataset.gameId = gameId;
  card.dataset.awardKind = (local && local.HighestAwardKind) || ''; // the pill of the full-screen achievements
  openAchievementsGameId = null;
  openBeatenAchievementsGameId = null;
  if(typeof resetBeatenAchSearch === 'function') resetBeatenAchSearch(); // a new game starts with no search
  clearSubsetPanels();
  pushProfileHistory();
  $('#modal-backdrop').classList.add('open');
  card.innerHTML = `
      <button class="modal-close" id="modal-close-btn">✕</button>
      <div class="modal-art-wrap">
        <img class="modal-art" src="" alt="">
        <div class="rawg-badge-row"><span id="rating-badge"></span></div>
      </div>
      <div class="modal-body"><div class="loading">Loading game info</div></div>
    `;
  $('#modal-close-btn').addEventListener('click', closeGameModal);
  if(window.Motion) Motion.profileOpened(card); // the cover flies up from the tile you picked

  if(local && local.customConsole){
    renderCustomGameModal(gameId, local, card);
    return;
  }

  let ext;
  try{
    ext = await getGameExtended(gameId);
  }catch(e){
    if(card.dataset.gameId !== String(gameId)) return;
    card.querySelector('.modal-body').innerHTML = `<div class="error-box">Could not load game details: ${e.message}</div>`;
    return;
  }
  if(card.dataset.gameId !== String(gameId)) return; // another game was opened meanwhile

  const title = ext.Title || (local && local.Title) || 'Unknown game';
  const console_ = ext.ConsoleName || (local && local.ConsoleName) || '—';
  const genre = ext.Genre || '—';
  const developer = ext.Developer || '—';
  const publisher = ext.Publisher || '—';
  const released = ext.Released ? parseRADate(ext.Released) : null;
  const releasedLabel = released ? released.toLocaleDateString(undefined, { timeZone: 'UTC', year:'numeric', month:'long', day: ext.ReleasedAtGranularity === 'year' ? undefined : 'numeric' }) : '—';
  const boxArt = imgUrl(ext.ImageBoxArt || (local && local.ImageIcon));

  const totalAch = Number(ext.NumAchievements || (local && (local.MaxPossible || local.NumPossibleAchievements)) || 0);

  const isHardcoreMode = statsMode === 'hardcore';
  const earned = local ? (isHardcoreMode ? Number(local.NumAwardedHardcore ?? 0) : Number(local.NumAwarded ?? local.NumAchieved ?? 0)) : 0;
  const pct = totalAch ? Math.round((earned/totalAch)*100) : 0;
  const est = ptWithPorts(gameId, estHoursCache[gameId]);
  const awardKind = local ? local.HighestAwardKind : null;
  // The award date shows only when the badge says done in the current mode.
  const raBeatenDateLabel = (local && local.HighestAwardDate && awardCountsInMode(awardKind, gameId))
    ? formatBeatenDate(parseRADate(local.HighestAwardDate)) : '';

  const preRa = preRaFor(gameId); // what it had while it was tracked by hand, if it ever was
  // RA lists the game but has no achievements for it, so it can never report a beat: you mark it yourself
  const noSet = !totalAch && !!local && !local.customConsole;
  const mark = (noSet && noSetMark(gameId)) || {};
  const noSetStatus = () => {
    const m = noSetMark(gameId) || {};
    if(m.beaten) return heroStatusHtml('Beaten', '', formatManualBeatenDate(m.beatenDate));
    const played = m.started || !local.manual || Number(estHoursCache[gameId] && estHoursCache[gameId].hours) > 0;
    return heroStatusHtml(played ? 'In progress' : 'Not started', 'muted');
  };
  const raUrl = `https://retroachievements.org/game/${gameId}`;
  const hltbUrl = `https://howlongtobeat.com/?q=${encodeURIComponent(title)}`;

  card.querySelector('.modal-art').src = (typeof cachedBoxArt === 'function' && cachedBoxArt(gameId)) || boxArt;
  card.dataset.gameId = gameId;
  card.querySelector('.modal-body').innerHTML = `
      ${profileHeroHtml({
        title, console: console_, statusId: noSet ? 'noset-status-val' : '',
        statusHtml: noSet ? noSetStatus() : (() => {
          const award = awardInfo(awardKind, gameId);
          if(award) return heroStatusHtml(award.label, award.cls === 'pill-gold' ? 'gold' : '', raBeatenDateLabel, preRaStar(gameId));
          // played counts too: a game in the Library (not the Backlog) is one RetroAchievements has seen you play,
          // even with no achievements yet
          const played = earned || (local && !local.manual) || Number(estHoursCache[gameId] && estHoursCache[gameId].hours) > 0;
          return heroStatusHtml(played ? 'In progress' : 'Not started', 'muted', '', preRaStar(gameId));
        })(),
        leftStat: `<div class="gp-stat gp-stat-ach" id="modal-ach-stat" role="button" tabindex="0" aria-label="Open achievements full screen"><div class="gp-k gp-krow"><span>Achievements</span><span class="gp-pct">${pct}%</span></div>
          <div><span class="gp-big">${earned}/${totalAch || '?'}</span></div>
          <div class="gp-bar"><b style="width:${pct}%"></b></div></div>`,
        rightStat: `<div class="gp-stat"><div class="gp-k" id="modal-playtime-label">${est && est.real ? 'Playtime' : (est && est.beaten ? 'Time to beat' : 'Est. playtime')}</div>
          <div class="gp-pt"><span class="gp-big" id="modal-playtime-val">${est ? formatDuration(est) : '—'}</span>
          <button id="modal-playtime-refresh" class="pt-refresh-btn" title="Re-check playtime with RetroAchievements" aria-label="Refresh playtime">⟳</button></div></div>`,
        details: [['Genre', genre], ['Released', releasedLabel], ['Publisher', publisher, true]],
      })}
      ${typeof revisedNoteHtml === 'function' && local && awardCountsInMode(awardKind, gameId) ? revisedNoteHtml({ GameID: gameId, customConsole: false, HighestAwardKind: awardKind,
        MaxPossible: totalAch, NumAwarded: local.NumAwarded ?? local.NumAchieved, NumAwardedHardcore: local.NumAwardedHardcore }) : ''}
      ${preRa && (preRa.minutes || preRa.beaten) ? `<div class="modal-progress gp-notes">
        ${preRa.minutes ? `<div class="row"><span>Playtime before RetroAchievements</span><span style="color:var(--gold)">${playLogTime(preRa.minutes)}</span></div>` : ''}
        ${preRa.beaten ? `<div class="row pre-ra-note"><span>* Beaten${formatManualBeatenDate(preRa.beatenDate) ? ' on ' + formatManualBeatenDate(preRa.beatenDate) : ''}, before it was tracked on RetroAchievements.</span></div>` : ''}
      </div>` : ''}

      ${noSet ? `
      <div class="field" style="text-align:left;margin-bottom:14px;">
        <label style="display:flex; align-items:center; gap:8px; cursor:pointer; font-family:inherit; font-size:0.8125rem; color:var(--text);">
          <input type="checkbox" id="noset-started-checkbox" ${mark.started ? 'checked' : ''} style="width:16px;height:16px;">
          <span>Now Playing</span>
        </label>
      </div>
      <div class="field" style="text-align:left;margin-bottom:14px;">
        <label style="display:flex; align-items:center; gap:8px; cursor:pointer; font-family:inherit; font-size:0.8125rem; color:var(--text);">
          <input type="checkbox" id="noset-beaten-checkbox" ${mark.beaten ? 'checked' : ''} style="width:16px;height:16px;">
          <span>Mark as beaten</span>
        </label>
        <div id="noset-beaten-date-wrap" style="margin-top:10px; ${mark.beaten ? '' : 'display:none;'}">
          <label>Date beaten</label>
          <input type="date" id="noset-beaten-date" value="${esc(mark.beatenDate || '')}">
        </div>
      </div>
      ` : ''}

      ${thorPlayButtonHtml()}

      <button class="btn-view-achievements" id="modal-details-btn"><span class="arrow">▸</span> Game Details<span class="fs-expand" role="button" tabindex="-1" aria-label="Full screen" title="Full screen"></span></button>
      <div class="gd-wrap" id="modal-details" style="display:none;"></div>

      <button class="btn-view-achievements" id="modal-view-ach-btn"><span class="arrow">▸</span> View Achievements</button>
      <div class="achievements-list" id="modal-achievements" style="display:none;"></div>

      <button class="btn-view-achievements" id="modal-view-beaten-ach-btn"><span class="arrow">▸</span> View Beaten Achievements</button>
      <div class="achievements-list" id="modal-beaten-achievements" style="display:none;"></div>

      <button class="btn-view-achievements" id="modal-subsets-btn" style="display:none;"><span class="arrow">▸</span> Subsets</button>
      <div class="subsets-list" id="modal-subsets"></div>

      <button class="btn-view-achievements" id="modal-guide-btn"><span class="arrow">▸</span> Game Guide</button>
      <div class="guide-panel" id="modal-guide-panel" style="display:none;"></div>

      <button class="btn-view-achievements" id="modal-cheats-btn"><span class="arrow">↗</span> Need Cheats?</button>

      ${canPatchConsole(console_) ? `
      <button class="btn-view-achievements" id="modal-patch-btn"><span class="arrow">▸</span> ROM Hacks</button>
      <div class="guide-panel" id="modal-patch-panel" style="display:none;"></div>
      ` : ''}

      ${totalAch ? `
      <button class="btn-view-achievements" id="modal-social-btn"><span class="arrow">▸</span> Social</button>
      <div class="guide-panel" id="modal-social-panel" style="display:none;"></div>
      ` : ''}

      <button class="btn-view-achievements" id="modal-yt-btn"><span class="arrow">▸</span> Search YouTube</button>
      <div class="guide-panel" id="modal-yt-panel" style="display:none;"></div>
      ${saveManagerHtml()}

      <div class="modal-links">
        <a href="${raUrl}" target="_blank" rel="noopener">RetroAchievements page ↗</a>
        <a href="${hltbUrl}" target="_blank" rel="noopener">Search HowLongToBeat ↗</a>
      </div>

      <p class="modal-note">Ratings via <a href="https://www.igdb.com" target="_blank" rel="noopener" style="color:var(--teal)">IGDB</a>.</p>
    `;

  placeHeroCover(card);
  if(noSet) wireNoSetMarks(card, gameId, noSetStatus);
  // no achievements yet: a set may be being made for it (claims.js)
  if(!totalAch && typeof showSetInDevelopment === 'function') showSetInDevelopment(card, { raId: gameId, title, console: console_ });
  // An older game's playtime isn't looked up when the app opens, so it's done here, quietly, when you open the game.
  if(gameId > 0 && (!est || est.stale)){
    getEstimatedHours(gameId).then(fresh => {
      if(!fresh || card.dataset.gameId !== String(gameId)) return; // nothing found, or you moved on to another game
      const valEl = card.querySelector('#modal-playtime-val');
      const labelEl = card.querySelector('#modal-playtime-label');
      const shown = ptWithPorts(gameId, fresh);
      if(valEl) valEl.textContent = formatDuration(shown);
      if(labelEl) labelEl.textContent = shown.real ? 'Playtime' : (shown.beaten ? 'Time to beat' : 'Est. playtime');
      try{ libraryChanged(); }catch(e){ /* non-fatal */ }
    }).catch(() => {});
  }
  const ptRefreshBtn = card.querySelector('#modal-playtime-refresh');
  if(ptRefreshBtn){
    ptRefreshBtn.addEventListener('click', async () => {
      ptRefreshBtn.disabled = true;
      ptRefreshBtn.classList.add('spinning');
      try{
        const fresh = await getEstimatedHours(gameId, true);
        if(card.dataset.gameId !== String(gameId)) return;
        const valEl = card.querySelector('#modal-playtime-val');
        const labelEl = card.querySelector('#modal-playtime-label');
        const shown = ptWithPorts(gameId, fresh);
        if(valEl) valEl.textContent = formatDuration(shown);
        if(labelEl) labelEl.textContent = shown.real ? 'Playtime' : (shown.beaten ? 'Time to beat' : 'Est. playtime');
        renderRecentGames(recentGamesData);
        try{ libraryChanged(); }catch(e){}
      }catch(e){
      }finally{
        if(card.dataset.gameId === String(gameId)){
          ptRefreshBtn.disabled = false;
          ptRefreshBtn.classList.remove('spinning');
        }
      }
    });
  }

  // The top of the profile (cover, title, progress, playtime) is on the page now. It is drawn before the sections
  // further down are set up, so the profile shows at once and the rest fills in a moment later.
  await new Promise(r => requestAnimationFrame(() => setTimeout(r, 0)));
  if(card.dataset.gameId !== String(gameId)) return; // another game was opened meanwhile

  attachRatingLookup(gameId, title, console_, card);
  setupGameDetailsUI(gameId, title, card, { consoleName: console_, consoleId: ext.ConsoleID || (local && local.ConsoleID), developer, publisher, genre,
    released: releasedLabel, players: Number(ext.NumDistinctPlayers || ext.NumDistinctPlayersCasual || 0) || null });
  afterProfileExtras(card, gameId, () => setupGameGuideUI(gameId, title, card, ext.ConsoleID || (local && local.ConsoleID)));
  setupCheatsUI(gameId, title, card, console_);
  setupWalkthroughUI(gameId, title, card, console_);
  if(canPatchConsole(console_)) openRomPatchUI(gameId, title, card, console_);
  if(typeof setupGameSocial === 'function') setupGameSocial(card, gameId);

  const achBtn = card.querySelector('#modal-view-ach-btn');
  const achWrap = card.querySelector('#modal-achievements');
  let achLoaded = false;
  achBtn.addEventListener('click', async () => {
    const nowOpen = achWrap.style.display === 'none';
    achWrap.style.display = nowOpen ? 'flex' : 'none';
    achWrap.style.flexDirection = 'column';
    achBtn.classList.toggle('open', nowOpen);
    if(nowOpen && !achLoaded){
      achLoaded = true;
      resetAchState(gameId);
      achWrap.innerHTML = '<div class="achievements-list-loading">Loading achievements…</div>';
      try{
        const list = await getAchievementsList(gameId);
        attachAchievementTypes(list, ext);
        await loadAchOrder(gameId);
        if(card.dataset.gameId !== String(gameId)) return;
        renderAchWrapContent(achWrap, gameId);
        openAchievementsGameId = gameId;
      }catch(e){
        if(card.dataset.gameId !== String(gameId)) return;
        achWrap.innerHTML = `<div class="achievements-list-loading">Could not load achievements: ${e.message}</div>`;
        achLoaded = false;
      }
    }
  });

  // Tapping the Achievements card at the top opens the achievements list straight to full screen.
  const achStat = card.querySelector('#modal-ach-stat');
  if(achStat){
    achStat.addEventListener('click', () => achBtn.click()); // the bar itself goes full screen (fullscreen-panels.js)
  }

  const beatenAchBtn = card.querySelector('#modal-view-beaten-ach-btn');
  thorWirePlay(card, gameId, title, console_, boxArt, local && local.romPath);
  setupSaveManager(card, { gameId, title, console: console_, file: local && local.romPath });
  afterProfileExtras(card, gameId, () => setupControlsCard(card, { gameId, title, console: console_, file: local && local.romPath }));
  applyBoxPick(card, gameId, title, console_, boxArt, local && local.romPath);
  if(typeof betterBoxArt === 'function'){
    betterBoxArt(gameId, title, console_, local && local.romPath).then(url => {
      if(url && card.dataset.gameId === String(gameId) && !card.dataset.boxPicked) card.querySelector('.modal-art').src = url;
    }).catch(() => {});
  }
  const beatenAchWrap = card.querySelector('#modal-beaten-achievements');
  let beatenAchLoaded = false;
  beatenAchBtn.addEventListener('click', async () => {
    const nowOpen = beatenAchWrap.style.display === 'none';
    beatenAchWrap.style.display = nowOpen ? 'flex' : 'none';
    beatenAchWrap.style.flexDirection = 'column';
    beatenAchBtn.classList.toggle('open', nowOpen);
    if(nowOpen && !beatenAchLoaded){
      beatenAchLoaded = true;
      beatenAchWrap.innerHTML = '<div class="achievements-list-loading">Loading achievements…</div>';
      try{
        const list = await getAchievementsList(gameId);
        attachAchievementTypes(list, ext);
        if(card.dataset.gameId !== String(gameId)) return;
        beatenAchWrap.innerHTML = renderBeatenAchievementsList(list, statsMode === 'hardcore');
        openBeatenAchievementsGameId = gameId;
      }catch(e){
        if(card.dataset.gameId !== String(gameId)) return;
        beatenAchWrap.innerHTML = `<div class="achievements-list-loading">Could not load achievements: ${e.message}</div>`;
        beatenAchLoaded = false;
      }
    }
  });

  // The Subsets button only appears once its lookup finishes, so wait for it if it was open.
  const subsetsReady = setupSubsetsUI(card, gameId, ext);
  if(restorePanels.includes('modal-subsets-btn')) await subsetsReady.catch(() => {});
  if(card.dataset.gameId !== String(gameId)) return;
  reopenProfilePanels(card, restorePanels);
  // Put the profile back where it was. Sections (the achievements list, for one) fill in after a moment,
  // so the position is set again a few times until the page is tall enough, unless you scroll yourself.
  if(opts && opts.restoreScroll > 0){
    const scroller = $('#modal-backdrop');
    const target = opts.restoreScroll;
    let touched = false;
    const stop = () => { touched = true; };
    scroller.addEventListener('touchstart', stop, { once: true, passive: true });
    scroller.addEventListener('wheel', stop, { once: true, passive: true });
    [0, 100, 300, 600, 1000, 1600].forEach(ms => setTimeout(() => {
      if(!touched && card.dataset.gameId === String(gameId) && scroller.scrollTop !== target) scroller.scrollTop = target;
    }, ms));
  }
}

function closeGameModal(opts){
  $('#modal-backdrop').classList.remove('open');
  thorClearViewing();
  openAchievementsGameId = null;
  openBeatenAchievementsGameId = null;
  clearSubsetPanels();
  stopWalkthroughPlayers();
  if(typeof closeGuideReader === 'function') closeGuideReader(); // guides.js is read a few seconds after start
  // Closed by something other than Back: drop the history entry (opts may be a click event).
  if(profileHistoryPushed && !(opts && opts.fromHistory === true)){
    profileHistoryPushed = false;
    history.back();
  }
}

// Box art viewer with pinch zoom and pan, and the cover picker (see box-art-pick.js). Tap the box art to open it.
(function(){
  const overlay = $('#img-zoom-overlay');
  const img = $('#img-zoom-target');
  const closeBtn = $('#img-zoom-close');
  const hint = $('#img-zoom-hint');
  const prevBtn = $('#zoom-prev'), nextBtn = $('#zoom-next');
  const useBtn = $('#zoom-use'), autoBtn = $('#zoom-auto');
  const pickLabel = $('#zoom-pick-label'), pickDots = $('#zoom-pick-dots');
  if(!overlay || !img || !closeBtn) return;

  const MIN_SCALE = 1, MAX_SCALE = 5;
  let scale = 1, panX = 0, panY = 0;
  const pointers = new Map();
  let lastDist = null, lastMid = null, dragStart = null, lastTapTime = 0;

  // Cover picker state: the covers for the game whose profile opened the viewer. Nothing is fetched until you move.
  let pick = null; // { ctx, list: [{label,url}], idx, loaded, loading, chosen }
  let swipe = null, multi = false;

  function renderPick(){
    if(!pick) return;
    const n = pick.list.length;
    const cur = pick.list[pick.idx];
    pickLabel.textContent = pick.loading ? 'Looking for covers…'
      : (n > 1 ? `${cur.label}  (${pick.idx + 1}/${n})` : (pick.loaded ? 'No other covers found' : 'Swipe to look for other covers'));
    pickDots.innerHTML = n > 1 ? pick.list.map((_, i) => `<i class="${i === pick.idx ? 'on' : ''}"></i>`).join('') : '';
    const isChosen = !!pick.chosen && cur && pick.chosen === cur.url;
    useBtn.textContent = isChosen ? 'Saved ✓' : 'Use this one';
    useBtn.disabled = !cur || isChosen;
    autoBtn.style.display = pick.chosen ? '' : 'none';
  }
  async function ensureCovers(){
    if(!pick || pick.loaded || pick.loading) return;
    pick.loading = true; renderPick();
    const mine = pick;
    let list = [];
    try{ list = await loadBoxCandidates(pick.ctx); }catch(e){}
    if(pick !== mine) return; // the viewer was closed or reopened meanwhile
    const head = mine.list[mine.idx];
    const shown = head && head.url;
    // keep what is on screen first, then the others. A cover you chose earlier may be a smaller copy of one in the
    // list: then the two are one entry, the bigger copy, shown in its place.
    let full;
    const same = list.find(c => c.url === shown);
    if(same || !head){
      full = (same ? [{ label: same.label, url: shown }] : []).concat(list.filter(c => c.url !== shown));
    }else{
      full = await dropRepeatCovers([head].concat(list));
      if(pick !== mine) return;
    }
    mine.list = full.length ? full : [head];
    mine.idx = 0;
    if(mine.list[0] && mine.list[0].url !== shown) img.src = mine.list[0].url;
    mine.loading = false; mine.loaded = true;
    renderPick();
  }
  async function step(dir){
    if(!pick) return;
    if(!pick.loaded){ await ensureCovers(); if(!pick || pick.list.length < 2) return; }
    const n = pick.list.length;
    if(n < 2) return;
    pick.idx = (pick.idx + dir + n) % n;
    img.src = pick.list[pick.idx].url;
    resetTransform();
    renderPick();
  }
  function setZoomedClass(){ overlay.classList.toggle('zoomed', scale > MIN_SCALE + 0.02); }

  function applyTransform(){
    img.style.transform = `translate(${panX}px, ${panY}px) scale(${scale})`;
  }
  function resetTransform(){
    scale = 1; panX = 0; panY = 0; applyTransform(); setZoomedClass();
  }
  async function openZoom(src, ctx){
    if(!src) return;
    img.src = src;
    resetTransform();
    pick = null;
    overlay.classList.remove('can-pick');
    if(ctx && ctx.gameId){
      const chosen = await getBoxPick(ctx.gameId).catch(() => null);
      pick = { ctx, list: [{ label: chosen && chosen === src ? 'Your choice' : 'Current', url: src }], idx: 0, loaded: false, loading: false, chosen };
      overlay.classList.add('can-pick');
      renderPick();
    }
    overlay.classList.add('open');
    if(hint) hint.classList.remove('hidden');
  }
  function closeZoom(){
    pick = null; swipe = null;
    overlay.classList.remove('open', 'can-pick', 'zoomed');
    pointers.clear();
    lastDist = null; lastMid = null; dragStart = null;
  }

  // Any box art image in the game profile opens the zoom viewer.
  document.addEventListener('click', (e) => {
    const art = e.target.closest('.modal-art');
    if(!art || !art.src) return;
    const card = art.closest('.modal-card, [data-game-id]') || art.parentElement;
    const host = art.closest('[data-game-id]');
    const ctx = host && host.dataset.boxTitle !== undefined ? {
      gameId: host.dataset.gameId,
      title: host.dataset.boxTitle,
      consoleName: host.dataset.boxConsole,
      original: host.dataset.boxOriginal,
      romPath: host.dataset.boxRom,
    } : null;
    openZoom(art.src, ctx);
  });

  prevBtn.addEventListener('click', (e) => { e.stopPropagation(); step(-1); });
  nextBtn.addEventListener('click', (e) => { e.stopPropagation(); step(1); });
  useBtn.addEventListener('click', async (e) => {
    e.stopPropagation();
    if(!pick) return;
    const cur = pick.list[pick.idx]; if(!cur) return;
    await setBoxPick(pick.ctx.gameId, cur.url);
    pick.chosen = cur.url;
    // the profile behind shows the new cover straight away
    const host = document.querySelector(`[data-game-id="${pick.ctx.gameId}"] .modal-art`);
    if(host){ host.src = cur.url; const c = host.closest('[data-game-id]'); if(c) c.dataset.boxPicked = '1'; }
    renderPick();
    if(typeof showToast === 'function') showToast('Cover saved');
  });
  autoBtn.addEventListener('click', async (e) => {
    e.stopPropagation();
    if(!pick) return;
    await setBoxPick(pick.ctx.gameId, null);
    pick.chosen = null;
    const host = document.querySelector(`[data-game-id="${pick.ctx.gameId}"]`);
    if(host){ // go back to the automatic order
      delete host.dataset.boxPicked;
      const art = host.querySelector('.modal-art');
      const auto = (typeof cachedBoxArt === 'function' && cachedBoxArt(pick.ctx.gameId)) || host.dataset.boxOriginal;
      if(art && auto) art.src = auto;
    }
    renderPick();
    if(typeof showToast === 'function') showToast('Cover back to automatic');
  });

  closeBtn.addEventListener('click', closeZoom);
  overlay.addEventListener('click', (e) => { if(e.target === overlay) closeZoom(); });

  function dist(a, b){ return Math.hypot(a.x - b.x, a.y - b.y); }
  function mid(a, b){ return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }; }

  img.addEventListener('pointerdown', (e) => {
    img.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if(pointers.size === 1){ swipe = { x: e.clientX, y: e.clientY }; multi = false; }
    else multi = true;

    if(pointers.size === 1){
      const now = Date.now();
      if(now - lastTapTime < 320){ // double-tap: toggle zoom
        if(scale > MIN_SCALE){ resetTransform(); }
        else { scale = 2.5; applyTransform(); }
        setZoomedClass();
        lastTapTime = 0;
      } else {
        lastTapTime = now;
      }
      dragStart = { x: e.clientX - panX, y: e.clientY - panY };
    } else if(pointers.size === 2){
      if(hint) hint.classList.add('hidden');
      const pts = [...pointers.values()];
      lastDist = dist(pts[0], pts[1]);
      lastMid = mid(pts[0], pts[1]);
      dragStart = null;
    }
  });

  img.addEventListener('pointermove', (e) => {
    if(!pointers.has(e.pointerId)) return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if(pointers.size === 2){
      const pts = [...pointers.values()];
      const newDist = dist(pts[0], pts[1]);
      const newMid = mid(pts[0], pts[1]);
      if(lastDist){
        const factor = newDist / lastDist;
        scale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, scale * factor));
        panX += newMid.x - lastMid.x;
        panY += newMid.y - lastMid.y;
        applyTransform(); setZoomedClass();
      }
      lastDist = newDist; lastMid = newMid;
    } else if(pointers.size === 1 && dragStart && scale > MIN_SCALE){
      panX = e.clientX - dragStart.x;
      panY = e.clientY - dragStart.y;
      applyTransform();
    }
  });

  function endPointer(e){
    // a clear sideways swipe on an unzoomed cover moves to the next or previous one
    if(e.type === 'pointerup' && swipe && !multi && pointers.size === 1 && scale <= MIN_SCALE + 0.02 && pick){
      const dx = e.clientX - swipe.x, dy = e.clientY - swipe.y;
      if(Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) step(dx < 0 ? 1 : -1);
    }
    if(pointers.size <= 1) swipe = null;
    pointers.delete(e.pointerId);
    if(pointers.size < 2){ lastDist = null; lastMid = null; }
    if(pointers.size === 1){
      const [p] = pointers.values();
      dragStart = { x: p.x - panX, y: p.y - panY };
    } else if(pointers.size === 0){
      dragStart = null;
      if(scale <= MIN_SCALE + 0.02) resetTransform();
      setZoomedClass();
    }
  }
  img.addEventListener('pointerup', endPointer);
  img.addEventListener('pointercancel', endPointer);

  document.addEventListener('keydown', (e) => {
    if(!overlay.classList.contains('open')) return;
    if(e.key === 'Escape') closeZoom();
    else if(e.key === 'ArrowLeft') step(-1);
    else if(e.key === 'ArrowRight') step(1);
  });
})();

$('#modal-backdrop').addEventListener('click', (e) => {
  if(e.target.id === 'modal-backdrop') closeGameModal();
});
document.addEventListener('keydown', (e) => {
  if(e.key === 'Escape'){ closeGameModal(); closeAddGameModal(); closeRaConnectModal(); closeMenu(); }
});

// Only one section of a game profile is open at a time: opening one closes the one that was open.
// (Capture phase, so the open one is closed before the new one starts opening.)
document.addEventListener('click', (ev) => {
  const btn = ev.target.closest && ev.target.closest('#modal-card .btn-view-achievements');
  if(!btn || btn.classList.contains('open') || btn.classList.contains('btn-play-thor') || btn.id === 'modal-cheats-btn') return;
  $('#modal-card').querySelectorAll('.btn-view-achievements.open').forEach(other => { if(other !== btn) other.click(); });
}, true);

// A denylist on purpose: hiding the button from a cartridge system by mistake is worse than showing it somewhere odd.
function isCartridgeConsole(consoleName){
  const denylist = [
    'playstation', 'ps2', 'psp', 'vita', 'saturn', 'dreamcast', 'sega cd', 'mega cd',
    'pc-fx', '3do', 'neo geo cd', 'pc engine cd', 'turbografx-cd', 'turbografx cd',
    'jaguar cd', 'cd-i', 'wii', 'gamecube', 'xbox', 'dos', 'windows', 'arcade',
    'pc-8000', 'pc-9800', 'msx', 'apple ii', 'commodore', 'colecovision', 'amiga',
  ];
  const n = String(consoleName || '').toLowerCase();
  return !denylist.some(d => n.includes(d));
}

// CD and DVD systems, patched by the app on storage (the images are too big for the page).
function isDiscConsole(consoleName){
  if(!thorBridge || typeof thorBridge.discPatchStart !== 'function') return false;
  const n = String(consoleName || '').toLowerCase();
  if(n.includes('vita') || n.includes('wii u')) return false;
  return ['playstation', 'ps2', 'psp', 'saturn', 'dreamcast', 'sega cd', 'mega cd', 'pc-fx', '3do', 'neo geo cd',
    'pc engine cd', 'turbografx-cd', 'turbografx cd', 'jaguar cd', 'cd-i', 'wii', 'gamecube'].some(d => n.includes(d));
}
function canPatchConsole(consoleName){
  return isCartridgeConsole(consoleName) || isDiscConsole(consoleName);
}

// The patcher itself (rom-patcher.js) is only read in when a profile that can use it is opened.
function openRomPatchUI(gameId, title, card, consoleName){
  loadScriptOnce('js/rom-patcher.js')
    .then(() => { if(card.isConnected) setupRomPatchUI(gameId, title, card, consoleName); })
    .catch(() => {});
}
