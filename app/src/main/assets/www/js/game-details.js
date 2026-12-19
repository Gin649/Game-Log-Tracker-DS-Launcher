// Game Details: other players' median playtime from RA (in the current mode), your own times,
// a write-up (ES-DE, LaunchBox or IGDB) and the manual (manuals.js).

const PLAYTIME_TTL = 7 * 24 * 60 * 60 * 1000; // medians barely move
const PLAYTIME_MISS_TTL = 10 * 60 * 1000;
const DESCRIPTION_TTL = 30 * 24 * 60 * 60 * 1000;
const DESCRIPTION_MISS_TTL = 24 * 60 * 60 * 1000;

// Median times in seconds for casual and hardcore. The profile calls both 100% times "time to master".
async function getPlaytimeStats(gameId){
  const cacheKey = `ra-playtime-stats:${gameId}`;
  try{
    const r = await window.storage.get(cacheKey, false);
    if(r && r.value){
      const parsed = JSON.parse(r.value);
      const has = parsed.stats && [parsed.stats.casual, parsed.stats.hardcore].some(m => m.beat || m.master);
      if(Date.now() - parsed.ts < (has ? PLAYTIME_TTL : PLAYTIME_MISS_TTL)) return parsed.stats;
    }
  }catch(e){}

  const data = await raFetch('API_GetGameProgression.php', { i: gameId });
  const secs = n => (Number(n) > 0 ? Number(n) : null);
  const count = n => (Number(n) > 0 ? Number(n) : 0);
  const stats = {
    casual: {
      beat: secs(data && data.MedianTimeToBeat), beatN: count(data && data.TimesUsedInBeatMedian),
      master: secs(data && data.MedianTimeToComplete), masterN: count(data && data.TimesUsedInCompletionMedian),
    },
    hardcore: {
      beat: secs(data && data.MedianTimeToBeatHardcore), beatN: count(data && data.TimesUsedInHardcoreBeatMedian),
      master: secs(data && data.MedianTimeToMaster), masterN: count(data && data.TimesUsedInMasteryMedian),
    },
  };
  try{ await window.storage.set(cacheKey, JSON.stringify({ stats, ts: Date.now() }), false); }catch(e){}
  return stats;
}

// The write-up your own frontend saved (ES-DE gamelist.xml). Only inside the launcher app; "" or null when none.
function getEsdeDescription(title, consoleName){
  if(typeof thorBridge === 'undefined' || !thorBridge || !thorBridge.esdeDescription || !consoleName) return Promise.resolve(null);
  const clean = String(title).replace(/^(?:~[^~]*~\s*)+/, '').trim();
  return new Promise(resolve => setTimeout(() => {
    try{
      const t = tidyDescription(thorBridge.esdeDescription(clean, consoleName));
      resolve(t.length >= 40 ? t : null);
    }catch(e){ resolve(null); }
  }, 0));
}

// Descriptions from the app's own lookups run in the background, so the page never waits on the network.
const descWaiting = new Map();
let descSeq = 0;
window.thorDescription = function(id, text){
  const f = descWaiting.get(id);
  if(f){ descWaiting.delete(id); f(text || ''); }
};
function nativeDescribe(kind, title, consoleName){
  return new Promise(resolve => {
    if(typeof thorBridge.describeAsync !== 'function'){ resolve(''); return; }
    const id = 'd' + (++descSeq);
    const timer = setTimeout(() => { descWaiting.delete(id); resolve(''); }, 30000);
    descWaiting.set(id, t => { clearTimeout(timer); resolve(t); });
    try{ thorBridge.describeAsync(id, kind, title, consoleName); }
    catch(e){ clearTimeout(timer); descWaiting.delete(id); resolve(''); }
  });
}

// ScreenScraper's write-up, asked through the app's Worker (which holds the ScreenScraper login). Inside the launcher the
// app asks and remembers it; in the browser the answer is kept in storage, a month for a game found and a day for a miss.
const SS_WORKER = 'https://ra-proxy.gin649.workers.dev';
function getScreenScraperDescription(title, consoleName){
  if(!consoleName) return Promise.resolve(null);
  const clean = String(title).replace(/^(?:~[^~]*~\s*)+/, '').trim();
  const done = text => { const t = tidyDescription(text || ''); return t.length >= 40 ? t : null; };
  if(typeof thorBridge !== 'undefined' && thorBridge && thorBridge.screenscraperDescription){
    return nativeDescribe('ss', clean, consoleName).then(done);
  }
  return (async () => {
    const key = `ss-info:${String(consoleName).toLowerCase()}:${clean.toLowerCase()}`;
    try{
      const r = await window.storage.get(key, false);
      if(r && r.value){
        const p = JSON.parse(r.value);
        if(Date.now() - p.ts < (p.found ? 30 : 1) * 24 * 60 * 60 * 1000) return p.found ? done(p.synopsis) : null;
      }
    }catch(e){}
    try{
      const res = await fetchWithTimeout(`${SS_WORKER}/ss/info?title=${encodeURIComponent(clean)}&system=${encodeURIComponent(consoleName)}`, 15000);
      if(!res.ok) return null; // busy or not set up: nothing is kept, so it is tried again next time
      const j = await res.json();
      try{ await window.storage.set(key, JSON.stringify({ found: !!j.found, synopsis: j.synopsis || '', ts: Date.now() }), false); }catch(e){}
      return j.found ? done(j.synopsis) : null;
    }catch(e){ return null; }
  })();
}

// ScreenScraper's screenshot address for a game, asked only when See more is opened. Inside the launcher the app asks and
// remembers it; in the browser the same lookup goes to the Worker.
function getScreenScraperShot(title, consoleName){
  if(!consoleName) return Promise.resolve(null);
  const clean = String(title).replace(/^(?:~[^~]*~\s*)+/, '').trim();
  if(typeof thorBridge !== 'undefined' && thorBridge && thorBridge.screenscraperScreenshot){
    return nativeDescribe('shot', clean, consoleName).then(u => /^https:\/\//.test(u || '') ? u : null);
  }
  return fetchWithTimeout(`${SS_WORKER}/ss/info?title=${encodeURIComponent(clean)}&system=${encodeURIComponent(consoleName)}`, 15000)
    .then(r => r.ok ? r.json() : null).then(j => (j && j.found && j.screenshot) || null).catch(() => null);
}

// A hack's own write-up or screenshot (kind "hack-desc" or "hack-shot"), never the original game's: the app only takes
// what your frontend has for the hack's ROM, or an online entry under the hack's very name. Only inside the launcher.
function getHackExtra(kind, title, consoleName){
  if(typeof thorBridge === 'undefined' || !thorBridge || !thorBridge.describeAsync || !thorBridge.patchedList || !consoleName) return Promise.resolve(null);
  return nativeDescribe(kind, title, consoleName).then(t => t || null).catch(() => null);
}

// LaunchBox's write-up, used to fill the gaps when ES-DE has none. Only inside the launcher app.
function getLaunchBoxDescription(title, consoleName){
  if(typeof thorBridge === 'undefined' || !thorBridge || !thorBridge.launchboxDescription || !consoleName) return Promise.resolve(null);
  const clean = String(title).replace(/^(?:~[^~]*~\s*)+/, '').trim();
  return nativeDescribe('lb', clean, consoleName).then(d => { const t = tidyDescription(d || ''); return t.length >= 40 ? t : null; });
}

// RA hacks are titled "~Hack~ Name". The original game's description would be wrong for them, so they show "Hack" and a
// link to the hack's page on RomHacking.net (that site is behind a bot check, so it opens in the viewer, not in the app).
const isHackTitle = t => /^\s*~hack~/i.test(String(t || ''));
const hackSearchUrl = t => 'https://www.romhacking.net/hacks/?title=' + encodeURIComponent(String(t || '').replace(/^(?:\s*~[^~]*~)+\s*/, '').trim());

function cleanDescription(raw){
  let text = String(raw || '').replace(/\r/g, '').trim();
  // Text sources often add a Spanish copy after a line that just says "Español".
  const es = text.search(/\n\s*espa[ñn]ol\s*:?\s*(\n|$)/i);
  if(es > 0) text = text.slice(0, es).trim();
  text = tidyDescription(text);
  return text.length >= 40 ? text : null;
}

// The text has line breaks mid-sentence. A break only stays between a sentence end and a new
// sentence; the rest become spaces.
function tidyDescription(text){
  return String(text || '').replace(/\r/g, '').split(/\n{2,}/).map(para => {
    const lines = para.split('\n').map(l => l.trim()).filter(Boolean);
    let out = '';
    lines.forEach((line, i) => {
      if(i === 0){ out = line; return; }
      const endsSentence = /[.!?:)"'”’…]$/.test(out);
      const startsNew = /^[A-Z0-9"“'‘(\[¡¿]/.test(line);
      out += (endsSentence && startsNew ? '\n\n' : ' ') + line;
    });
    return out;
  }).filter(Boolean).join('\n\n');
}

function achievementType(a){
  return String((a && (a.Type || a.type)) || '').toLowerCase();
}

// RA doesn't report your own time to beat or master, so both come from your unlock dates. Beating
// ends at the unlock that completed the requirements (every progression achievement plus a win
// condition). The master time is RA's tracked playtime when there is one, otherwise an estimate.
async function getMyTimes(gameId){
  const list = await getAchievementsList(gameId);
  if(!list || !list.length) return null;
  try{ attachAchievementTypes(list, await getGameExtended(gameId)); }
  catch(e){}
  const cached = estHoursCache[gameId];
  const real = cached && cached.real ? cached.hours : null;
  const snap = await readSnap(gameId);

  // Unlocks in either mode. The share made by the beat moment, scaled to RA's real playtime,
  // beats the raw unlock gaps as an estimate.
  const anyStamps = list
    .map(a => { const d = parseRADate(a.DateEarned || a.DateEarnedHardcore); return d ? d.getTime() : null; })
    .filter(t => t != null);
  const estTotal = estimateHoursFromTimestamps(anyStamps);

  const timesFor = (hard) => {
    const earned = list.map(a => {
      const d = parseRADate(hard ? a.DateEarnedHardcore : (a.DateEarned || a.DateEarnedHardcore));
      return d ? d.getTime() : null;
    });
    const out = { beat: null, master: null };

    const progression = [];
    const wins = [];
    list.forEach((a, i) => {
      const t = achievementType(a);
      if(t === 'progression') progression.push(earned[i]);
      else if(t === 'win_condition') wins.push(earned[i]);
    });
    const winTimes = wins.filter(t => t != null);
    const beaten = progression.length + wins.length > 0
      && !progression.includes(null)
      && (wins.length === 0 || winTimes.length > 0);
    const saved = snap && snap[hard ? 'beatHardcore' : 'beatCasual'];
    if(saved > 0){
      out.beat = { hours: saved, est: false };
    }else if(beaten){
      const beatAt = Math.max(...progression, wins.length ? Math.min(...winTimes) : -Infinity);
      const hours = estimateHoursFromTimestamps(anyStamps.filter(t => t <= beatAt));
      if(hours != null){
        out.beat = { hours: (real != null && estTotal) ? (hours / estTotal) * real : hours, est: true };
      }
    }

    const savedMaster = snap && snap[hard ? 'masterHardcore' : 'masterCasual'];
    if(savedMaster > 0){
      out.master = { hours: savedMaster, est: false };
    }else if(earned.every(t => t != null)){
      if(real != null){
        out.master = { hours: real, est: false };
      }else{
        const hours = estimateHoursFromTimestamps(earned);
        if(hours != null) out.master = { hours, est: true };
      }
    }
    return out;
  };

  return { casual: timesFor(false), hardcore: timesFor(true) };
}

function playtimeBox(label, seconds, players, mine){
  const value = seconds ? formatDuration({ hours: seconds / 3600 }, true) : '—';
  const n = players ? `${players} player${players === 1 ? '' : 's'}` : '';
  const you = mine
    ? `<div class="gd-you"><div class="gd-k">YOUR TIME</div><div class="gd-v">${mine.est ? '~' : ''}${formatDuration({ hours: mine.hours }, true)}</div></div>`
    : '';
  return `<div class="gd-box"><div class="gd-main"><div class="gd-k">${label}</div><div class="gd-v">${value}</div><div class="gd-n">${n}</div></div>${you}</div>`;
}

// The screenshot under the write-up (ScreenScraper, or a hack's own). Looked up once Game Details opens.
function gdScreenshot(ctx){
  if(!ctx || !ctx.consoleName) return Promise.resolve(null);
  return (isHackTitle(ctx.title)
    ? getHackExtra('hack-shot', ctx.title, ctx.consoleName).then(u => /^https:\/\//.test(u || '') ? u : null)
    : getScreenScraperShot(ctx.title, ctx.consoleName)).catch(() => null);
}

// "Jan 1989" from "1989-01-15" (or just the year when that's all there is)
function gdMonthYear(d){
  const m = /^(\d{4})(?:-(\d{2}))?/.exec(String(d || ''));
  if(!m) return '';
  if(!m[2]) return m[1];
  return new Date(Date.UTC(+m[1], +m[2] - 1, 1)).toLocaleDateString(undefined, { month: 'short', year: 'numeric', timeZone: 'UTC' });
}

// Game Details, top to bottom: the title as a marquee (shown only full screen), the box art with the game's facts,
// RetroAchievements' player counts, the average playtime, About (open, with a screenshot and the manual), the
// series, then the other consoles it's on with the best-reviewed one picked out.
// aboutOnly: non-RA games have no RetroAchievements data, so those parts are left out.
function renderGameDetails(wrap, stats, description, aboutOnly, ctx, mine, hack, igdb){
  if(description) description = tidyDescription(description); // fixes write-ups cached before tidying existed
  const hard = statsMode === 'hardcore';
  const m = (!aboutOnly && stats) ? (hard ? stats.hardcore : stats.casual) : null;
  const my = (!aboutOnly && mine) ? (hard ? mine.hardcore : mine.casual) : null;
  // Games RetroAchievements has no playtime for borrow IGDB's: a normal playthrough, and everything done.
  const ib = (aboutOnly && igdb && igdb.beat && (igdb.beat.normally || igdb.beat.completely)) ? igdb.beat : null;
  const hasTimes = !!(m && (m.beat || m.master)) || !!(my && (my.beat || my.master));
  const val = v => v && v !== '—' ? v : '';
  const fact = (k, v, wide) => v ? `<div class="gd-fact${wide ? ' wide' : ''}"><span class="gd-k">${k}</span><div class="gd-fv">${v}</div></div>` : '';

  let html = `<div class="gd-marquee"><h1>${esc(ctx.title)}</h1><small>${esc(ctx.consoleName || '')}</small></div>`;

  // box art and the facts
  const modes = igdb && igdb.modes && igdb.modes.length ? igdb.modes : null;
  const order = ['NA', 'EU', 'JP'];
  const rel = igdb && igdb.releases && igdb.releases.length
    ? igdb.releases.slice().sort((a, b) => (order.indexOf(a.region) + 1 || 9) - (order.indexOf(b.region) + 1 || 9)).slice(0, 4)
    : null;
  const released = rel
    ? `<div class="gd-rel">${rel.map(x => `<span><b>${esc(x.region)}</b>${esc(gdMonthYear(x.date))}</span>`).join('')}</div>`
    : esc(val(ctx.released));
  html += `<div class="gd-card gd-top">
      ${ctx.art ? `<img class="gd-art" src="${esc(ctx.art)}" alt="">` : ''}
      <div class="gd-facts">
        ${fact('Genre', esc(val(ctx.genre)), true)}
        ${modes ? fact('Game modes', `<div class="gd-pills">${modes.map(x => `<span>${esc(x)}</span>`).join('')}</div>`, true) : ''}
        ${fact('Developer', esc(val(ctx.developer)))}
        ${fact('Publisher', esc(val(ctx.publisher)))}
        ${fact('Released', released, true)}
      </div>
    </div>`;

  // on RetroAchievements: players, and how many beat and mastered it (in the current mode)
  if(!aboutOnly && (ctx.players || (m && (m.beatN || m.masterN)))){
    const n = v => v ? Number(v).toLocaleString() : '—';
    html += `<div class="gd-card"><span class="gd-k gd-sec">On RetroAchievements</span>
      <div class="gd-counts"><div><b>${n(ctx.players)}</b><span>players</span></div>
      <div><b>${n(m && m.beatN)}</b><span>beaten</span></div><div><b>${n(m && m.masterN)}</b><span>mastered</span></div></div></div>`;
  }

  // average playtime
  if(ib){
    html += `<div class="gd-card"><div class="gd-head"><span class="gd-k">Average playtime</span><span class="gd-mode">IGDB</span></div>
      <div class="gd-boxes">${playtimeBox('TIME TO BEAT', ib.normally, ib.count, null)}${playtimeBox('TIME TO 100%', ib.completely, ib.count, null)}</div></div>`;
  }else if(!aboutOnly){
    html += `<div class="gd-card"><div class="gd-head"><span class="gd-k">Average playtime</span><span class="gd-mode">${hard ? 'Hardcore' : 'Casual'}</span></div>
      ${hasTimes
        ? `<div class="gd-boxes">${playtimeBox('TIME TO BEAT', m && m.beat, m && m.beatN, my && my.beat)}${playtimeBox('TIME TO MASTER', m && m.master, m && m.masterN, my && my.master)}</div>`
        : '<div class="gd-empty">No playtime data yet.</div>'}</div>`;
  }

  // About: the whole write-up, the screenshot at half size, and the manual
  html += `<div class="gd-card gd-about-card"><span class="gd-k gd-sec">About</span>
      ${description ? '<div class="gd-about"></div>' : (hack ? '<div class="gd-about">Hack</div>' : '<div class="gd-empty">No write-up available for this game yet.</div>')}
      ${hack ? `<div class="gd-hack"><a href="${esc(hack.url)}" target="_blank" rel="noopener">Click here for details</a></div>` : ''}
      <div class="gd-shot-slot"></div><div class="gd-manual-slot"></div>
    </div>`;

  // the other consoles it's on: filled in after (see gdAlsoOn)
  html += `<div class="gd-card gd-also" style="display:none"><button type="button" class="gd-series-toggle gd-also-toggle"><span class="gd-k">Reviews of the Game on Other Consoles</span>
      <span class="gd-series-n gd-also-n"></span><span class="gd-chev">▾</span></button><div class="gd-also-rows" style="display:none"></div>
      <button type="button" class="gd-more gd-also-more" style="display:none">See more</button></div>`;

  // the other games in the series, last and closed (it can be a long list): opened, it lists them all
  // Other versions of this same game (Super Punch-Out!! on another console) are in "Reviews of the Game on Other Consoles", not the series list
  const ownKey = ctx && ctx.title ? romMatchKey(ctx.title) : null;
  const seriesAll = igdb && Array.isArray(igdb.series) ? igdb.series.filter(x => x && x.name && romMatchKey(x.name) !== ownKey) : [];
  const series = seriesAll.length ? seriesAll : null;
  if(series){
    html += `<div class="gd-card gd-series"><button type="button" class="gd-series-toggle"><span class="gd-k">Other games in the same series</span>
      <span class="gd-series-n">${series.length}</span><span class="gd-chev">▾</span></button><div class="gd-list" style="display:none"></div></div>`;
  }

  wrap.innerHTML = html;
  const aboutEl = wrap.querySelector('.gd-about');
  if(aboutEl && description) aboutEl.textContent = description;

  gdScreenshot(ctx).then(url => {
    if(!url || !wrap.isConnected) return;
    const slot = wrap.querySelector('.gd-shot-slot');
    if(!slot) return;
    const img = new Image();
    img.className = 'gd-shot';
    img.alt = 'Screenshot';
    img.onload = () => { if(slot.isConnected) slot.appendChild(img); };
    img.src = url;
  });
  const manualSlot = wrap.querySelector('.gd-manual-slot');
  if(manualSlot) afterProfileExtras(null, null, () => { if(manualSlot.isConnected) addManualSection(manualSlot, ctx); }); // manuals.js may still be on its way
  gdAlsoOn(wrap, ctx);
  if(series) gdSeries(wrap, series);
}

// ---------- Open it, or add it to your Backlog (Also on, Series) ----------
// The game in your app with this title on this console, if it's there.
function gdInLibrary(title, consoleName, cid){
  const k = romMatchKey(title), c = String(consoleName || '').toLowerCase();
  return libraryData.find(g => romMatchKey(g.Title) === k &&
    ((cid && Number(g.ConsoleID) === Number(cid)) || String(g.ConsoleName || '').toLowerCase() === c)) || null;
}
// RetroAchievements' own game for this title on this console (only one with achievements), or null.
async function gdRaGame(title, cid){
  if(!cid) return null;
  try{
    const k = romMatchKey(title);
    return (await getGameListForConsole(cid) || []).find(g => romMatchKey(g.Title ?? g.title) === k) || null;
  }catch(e){ return null; }
}
// The button on a row: In Library (opens it) when you have the game, + Backlog when you don't. Adding takes RetroAchievements' game
// when it has one on that console (achievements and all), otherwise the game as IGDB has it.
// item: { title, consoleName, cid, raGame, igdb: { id, name, platforms, genres, released, cover }, platformName }
function gdActionButton(btn, item){
  const draw = () => {
    const have = gdInLibrary(item.title, item.consoleName, item.cid);
    btn.disabled = false;
    btn.textContent = have ? 'In Library' : '+ Backlog';
    btn.classList.toggle('gd-act-open', !!have);
    return have;
  };
  draw();
  btn.addEventListener('click', async (e) => {
    e.stopPropagation();
    const have = gdInLibrary(item.title, item.consoleName, item.cid);
    if(have){
      if(typeof window.glFsExit === 'function') window.glFsExit();
      openGameModal(have.GameID);
      return;
    }
    btn.disabled = true;
    btn.textContent = 'Adding…';
    try{
      if(item.raGame) await addManualGamesBulk([{ g: item.raGame, consoleId: item.cid, consoleName: item.consoleName }]);
      else if(item.igdb) await addManualGameFromSearch(Object.assign({}, item.igdb, { name: item.igdb.name || item.title }), item.platformName || item.consoleName);
    }catch(err){}
    draw();
  });
}
// RetroAchievements' console for an IGDB platform name, only when RA's own name for it agrees.
function gdRaConsole(platform, consoles){
  const hitMap = PLATFORM_TO_RA_CONSOLE[String(oneConsoleName(platform) || '').toLowerCase()];
  if(!hitMap) return null;
  const c = (consoles || []).find(x => Number(x.ID ?? x.id) === hitMap[0]);
  const name = c ? (c.Name ?? c.name) : '';
  return name && hitMap[1].test(name) ? { cid: hitMap[0], name } : null;
}

// Other games in the series: the list is drawn the first time it's opened.
function gdSeries(wrap, series){
  const box = wrap.querySelector('.gd-series');
  if(!box) return;
  const toggle = box.querySelector('.gd-series-toggle'), list = box.querySelector('.gd-list');
  let drawn = false;
  toggle.addEventListener('click', async () => {
    const open = list.style.display === 'none';
    list.style.display = open ? '' : 'none';
    box.classList.toggle('open', open);
    if(!open || drawn) return;
    drawn = true;
    let consoles = [];
    try{ consoles = (await getConsoleList()) || []; }catch(e){}
    list.innerHTML = series.map((x, i) => {
      const ra = gdRaConsole(x.platformName || x.platform, consoles);
      x._console = ra ? ra.name : (x.platformName || x.platform || '');
      x._cid = ra ? ra.cid : null;
      return `<div class="gd-li" data-i="${i}"><span class="gd-li-name">${esc(x.name)}<small>${esc([x.platform, x.year].filter(Boolean).join(' · '))}</small></span>
        <span class="gd-also-chips"></span><button type="button" class="gd-act" disabled>…</button></div>`;
    }).join('');
    series.forEach(async (x, i) => {
      const row = list.querySelector(`[data-i="${i}"]`);
      if(!row) return;
      const raGame = await gdRaGame(x.name, x._cid);
      if(raGame) row.querySelector('.gd-also-chips').innerHTML = '<span class="gd-chip gd-chip-ra">RA</span>';
      gdActionButton(row.querySelector('.gd-act'), {
        title: raGame ? (raGame.Title ?? raGame.title) : x.name, consoleName: x._console, cid: x._cid, raGame,
        igdb: { id: x.id, name: x.name, platforms: x.platforms || [], genres: x.genres || [], released: x.released || null, cover: x.cover || null },
        platformName: x.platformName || x.platform,
      });
    });
  });
}

// "Also on & best reviewed": every console the game came out on, each with its review score (the same blend as the
// profile's badge, looked up per console and kept a month). The best score is picked out once two or more are in.
// IGDB often lists one game's versions as separate entries (the NES RoboCop, and another for the computer versions),
// so every entry with the same title is gathered. Each console says whether RetroAchievements has the game there and
// whether it's in your ROMs folder, and has a button to open it (when it's in your app) or add it to your Backlog.
const GD_ALSO_PAGE = 5; // consoles filled in at a time in "Reviews of the Game on Other Consoles"
async function gdAlsoOn(wrap, ctx){
  const box = wrap.querySelector('.gd-also');
  if(!box || !ctx || !ctx.title || isHackTitle(ctx.title)) return;
  const key = romMatchKey(ctx.title);
  let results;
  try{ results = await searchIgdbGames(cleanTitle(ctx.title), 50); }catch(e){ return; }
  if(!box.isConnected) return;
  const hits = (results || []).filter(g => g && romMatchKey(g.name) === key && Array.isArray(g.platforms));
  if(!hits.length) return;
  let consoles = [];
  try{ consoles = (await getConsoleList()) || []; }catch(e){}

  const rows = [], seen = new Set();
  hits.forEach(g => g.platforms.filter(Boolean).forEach(p => {
    const ra = gdRaConsole(p, consoles);
    const name = ra ? ra.name : p;
    if(seen.has(name.toLowerCase())) return;
    seen.add(name.toLowerCase());
    rows.push({ name, p, cid: ra ? ra.cid : null, src: g,
      here: (ra && ctx.consoleId && ra.cid === Number(ctx.consoleId)) || name === ctx.consoleName });
  }));
  if(!rows.some(r => r.here) && ctx.consoleName) rows.unshift({ name: ctx.consoleName, p: ctx.consoleName, cid: Number(ctx.consoleId) || null, here: true, src: null });
  if(rows.length < 2) return; // only on this console: nothing to compare
  // this one first, then the rest as IGDB lists them
  rows.sort((a, b) => (b.here ? 1 : 0) - (a.here ? 1 : 0));

  // Closed to begin with: nothing is looked up for the other consoles until it's opened. Opened, the first
  // GD_ALSO_PAGE consoles are filled in, and See more adds the next ones, so a game on many consoles doesn't send a
  // lookup for every one of them.
  const toggle = box.querySelector('.gd-also-toggle');
  const rowsEl = box.querySelector('.gd-also-rows');
  const more = box.querySelector('.gd-also-more');
  box.querySelector('.gd-also-n').textContent = String(rows.length);
  box.style.display = '';
  const rowEl = (i) => rowsEl.querySelector(`[data-i="${i}"]`);
  const scores = new Array(rows.length).fill(null);
  let shown = 0;

  // each row: the game's name with its console under it, then lined-up columns: BEST, the RA badge, the score, and
  // In Library (opens it) or + Backlog
  const rowHtml = (r, i) => `<div class="gd-also-row${r.here ? ' here' : ''}" data-i="${i}">
      <div class="gd-also-sys">${esc(r.src && r.src.name ? r.src.name : ctx.title)}<small>${esc(r.name)}${r.here ? ' · this one' : ''}</small></div>
      <span class="gd-also-best"></span><span class="gd-also-ra"></span><span class="gd-also-score">…</span>
      <span class="gd-also-act">${r.here ? (ctx.aboutOnly || gdInLibrary(ctx.title, ctx.consoleName, Number(ctx.consoleId) || null) || ctx.gameId ? '<span class="gd-lib">In Library</span>' : '') : '<button type="button" class="gd-act" disabled>…</button>'}</span></div>`;

  // BEST goes on the highest score among the consoles shown so far (none on a tie or with fewer than two scores)
  const markBest = () => {
    rowsEl.querySelectorAll('.gd-also-row.best').forEach(el => {
      el.classList.remove('best');
      el.querySelector('.gd-also-best').textContent = '';
    });
    const rated = scores.filter(x => x);
    if(rated.length < 2) return;
    const best = Math.max(...rated);
    if(rated.filter(x => x === best).length > 1) return;
    const el = rowEl(scores.indexOf(best));
    if(el){ el.classList.add('best'); el.querySelector('.gd-also-best').textContent = 'BEST'; }
  };

  async function showMore(){
    const from = shown, to = Math.min(rows.length, shown + GD_ALSO_PAGE);
    if(from >= to) return;
    shown = to;
    rowsEl.insertAdjacentHTML('beforeend', rows.slice(from, to).map((r, k) => rowHtml(r, from + k)).join(''));
    more.style.display = box.classList.contains('open') && shown < rows.length ? '' : 'none';

    // on RetroAchievements there (with achievements), and the In Library / + Backlog button
    for(let i = from; i < to; i++){
      const r = rows[i];
      gdRaGame(ctx.title, r.cid).then(raGame => {
        const el = rowEl(i);
        if(el && (raGame || (r.here && !ctx.aboutOnly && r.cid))) el.querySelector('.gd-also-ra').innerHTML = '<span class="gd-chip gd-chip-ra">RA</span>';
        const btn = el && el.querySelector('.gd-act');
        if(btn) gdActionButton(btn, {
          title: raGame ? (raGame.Title ?? raGame.title) : ctx.title, consoleName: r.name, cid: r.cid, raGame,
          igdb: r.src ? { id: r.src.id, name: r.src.name, platforms: [r.p], genres: r.src.genres || [], released: r.src.released || null, cover: r.src.cover || null } : null,
          platformName: r.p,
        });
      }).catch(() => {});
    }

    // the scores, two consoles at a time, then the best
    let next = from;
    const worker = async () => {
      while(next < to){
        const i = next++;
        let sc = null;
        try{ const r = await getGameRating(ctx.title, rows[i].name); sc = r && r.score ? r.score : null; }catch(e){}
        scores[i] = sc;
        const el = rowEl(i);
        if(!el) return;
        el.querySelector('.gd-also-score').textContent = sc ? String(sc) : '—';
      }
    };
    await Promise.all([worker(), worker()]);
    if(box.isConnected) markBest();
  }

  toggle.addEventListener('click', () => {
    const open = rowsEl.style.display === 'none';
    rowsEl.style.display = open ? '' : 'none';
    box.classList.toggle('open', open);
    more.style.display = open && shown && shown < rows.length ? '' : 'none';
    if(open && !shown) showMore();
  });
  more.addEventListener('click', () => showMore());
}

function setupGameDetailsUI(gameId, title, card, opts){
  const aboutOnly = !!(opts && opts.aboutOnly);
  const o = opts || {};
  // everything Game Details shows besides what it looks up itself
  const manualCtx = { gameId, title, consoleName: o.consoleName, consoleId: o.consoleId, developer: o.developer, publisher: o.publisher,
    genre: o.genre, released: o.released, players: o.players, art: '', aboutOnly };
  const btn = card.querySelector('#modal-details-btn');
  const wrap = card.querySelector('#modal-details');
  if(!btn || !wrap) return;

  // Loads in the background just after the profile opens, so it's usually ready when tapped.
  let pending = null;
  const igdbText = () => getIgdbInfo(title, o.consoleName).then(i => {
    const t = i && i.summary ? tidyDescription(i.summary) : '';
    return t.length >= 40 ? t : null;
  }).catch(() => null);
  // Your frontend's own text first, then ScreenScraper, then LaunchBox, then IGDB.
  const descP = () => {
    const consoleName = opts && opts.consoleName;
    if(isHackTitle(title)){ // only a write-up that is the hack's own; with none, the plain "Hack" note shows as before
      return getHackExtra('hack-desc', title, consoleName).then(d => { const t = tidyDescription(d || ''); return t.length >= 40 ? t : null; });
    }
    return getEsdeDescription(title, consoleName)
      .then(d => d || getScreenScraperDescription(title, consoleName))
      .then(d => d || getLaunchBoxDescription(title, consoleName))
      .then(d => d || igdbText())
      .catch(() => null);
  };
  let descPromise = null;
  const load = () => pending || (pending = (descPromise = descP(), Promise.allSettled([
    aboutOnly ? Promise.resolve(null) : getPlaytimeStats(gameId),
    Promise.resolve(null),
    Promise.resolve(isHackTitle(title) ? { url: hackSearchUrl(title) } : null),
    aboutOnly ? Promise.resolve(null) : getMyTimes(gameId),
    isHackTitle(title) ? Promise.resolve(null) : getIgdbInfo(title, o.consoleName).catch(() => null),
  ])));
  setTimeout(load, 400);

  let loaded = false;
  btn.addEventListener('click', async () => {
    const nowOpen = wrap.style.display === 'none';
    wrap.style.display = nowOpen ? 'block' : 'none';
    btn.classList.toggle('open', nowOpen);
    if(!nowOpen || loaded) return;

    loaded = true;
    wrap.innerHTML = '<div class="achievements-list-loading">Loading details…</div>';
    const [statsRes, , hackRes, mineRes, igdbRes] = await load();
    // The write-up can come late (IGDB is the slow one): wait a moment for it, then show the rest and fill it in after.
    const early = await Promise.race([descPromise, new Promise(r => setTimeout(() => r(undefined), 2500))]);
    if(card.dataset.gameId !== String(gameId)) return; // another game was opened meanwhile

    const stats = statsRes.status === 'fulfilled' ? statsRes.value : null;
    const hack = hackRes.status === 'fulfilled' ? hackRes.value : null;
    const mine = mineRes.status === 'fulfilled' ? mineRes.value : null;
    const igdb = igdbRes && igdbRes.status === 'fulfilled' ? igdbRes.value : null;
    const art = card.querySelector('.modal-art');
    manualCtx.art = art && art.currentSrc ? art.currentSrc : (art ? art.src : '');
    const draw = (description) => renderGameDetails(wrap, stats, description, aboutOnly, manualCtx, mine, hack, igdb);
    draw(early || null);
    if(early === undefined){
      descPromise.then(text => {
        if(text && card.dataset.gameId === String(gameId)){
          // the write-up came late: put it in place, leaving the rest (and its lookups) as they are
          const empty = wrap.querySelector('.gd-about-card .gd-empty');
          if(empty){
            const d = document.createElement('div');
            d.className = 'gd-about';
            d.textContent = tidyDescription(text);
            empty.replaceWith(d);
          }else draw(text);
        }else if(!stats && !hack){ loaded = false; pending = null; }
      });
    }else if(!stats && !early && !hack){ loaded = false; pending = null; } // all failed: retry next time
  });
}
