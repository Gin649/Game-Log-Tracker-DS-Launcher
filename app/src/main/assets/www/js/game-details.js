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

// The See more button: opens the rest of a long write-up and shows a ScreenScraper screenshot under the text. The
// screenshot is only looked up the first time it is opened, never when the profile opens.
function wireSeeMore(wrap, anchor, clampable, manualCtx){
  const more = wrap.querySelector('.gd-more');
  if(!more) return;
  if(clampable) anchor.classList.add('clamp');
  let shotEl = null, shotAsked = false, open = false;
  more.addEventListener('click', () => {
    open = !open;
    if(clampable) anchor.classList.toggle('clamp', !open);
    more.textContent = open ? 'See less' : 'See more';
    if(shotEl) shotEl.style.display = open ? '' : 'none';
    if(open && !shotAsked && manualCtx && manualCtx.consoleName){
      shotAsked = true;
      const shot = isHackTitle(manualCtx.title)
        ? getHackExtra('hack-shot', manualCtx.title, manualCtx.consoleName).then(u => /^https:\/\//.test(u || '') ? u : null)
        : getScreenScraperShot(manualCtx.title, manualCtx.consoleName);
      shot.then(url => {
        if(!url || !more.isConnected) return;
        const img = new Image();
        img.className = 'gd-shot';
        img.alt = 'Screenshot';
        img.onload = () => {
          if(!more.isConnected) return;
          shotEl = img;
          if(!open) img.style.display = 'none'; // closed again while it loaded
          more.insertAdjacentElement('beforebegin', img);
        };
        img.src = url;
      }).catch(() => {});
    }
  });
}

// aboutOnly: non-RA games have no playtime data, so only the write-up shows.
function renderGameDetails(wrap, stats, description, aboutOnly, manualCtx, mine, hack, igdb){
  if(description) description = tidyDescription(description); // fixes write-ups cached before tidying existed
  const hard = statsMode === 'hardcore';
  const m = (!aboutOnly && stats) ? (hard ? stats.hardcore : stats.casual) : null;
  const my = (!aboutOnly && mine) ? (hard ? mine.hardcore : mine.casual) : null;
  // Games RetroAchievements has no playtime for borrow IGDB's: a normal playthrough, and everything done.
  const ib = (aboutOnly && igdb && igdb.beat && (igdb.beat.normally || igdb.beat.completely)) ? igdb.beat : null;
  const hasTimes = !!(m && (m.beat || m.master)) || !!(my && (my.beat || my.master));

  // The developer, first (the profile's top leaves it out to stay clean)
  const dev = manualCtx && manualCtx.developer && manualCtx.developer !== '—'
    ? `<div class="gd-dev"><span class="gd-label">DEVELOPER</span><span class="gd-dev-v">${esc(manualCtx.developer)}</span></div>` : '';
  if(!hasTimes && !ib && !description && !hack){
    wrap.innerHTML = `${dev}<div class="gd-empty">${aboutOnly ? 'No write-up available for this game yet.' : 'No details available for this game yet.'}</div><button class="gd-more">See more</button>`;
    wireSeeMore(wrap, wrap.querySelector('.gd-empty'), false, manualCtx);
    addManualSection(wrap, manualCtx);
    return;
  }

  let html = dev;
  if(ib){
    html += `<div class="gd-head"><span class="gd-label">AVERAGE PLAYTIME</span><span class="gd-mode">IGDB</span></div>`;
    html += `<div class="gd-boxes">${playtimeBox('TIME TO BEAT', ib.normally, ib.count, null)}${playtimeBox('TIME TO 100%', ib.completely, ib.count, null)}</div>`;
  }
  if(!aboutOnly){
    html += `<div class="gd-head"><span class="gd-label">AVERAGE PLAYTIME</span><span class="gd-mode">${hard ? 'Hardcore' : 'Casual'}</span></div>`;
    html += hasTimes
      ? `<div class="gd-boxes">${playtimeBox('TIME TO BEAT', m && m.beat, m && m.beatN, my && my.beat)}${playtimeBox('TIME TO MASTER', m && m.master, m && m.masterN, my && my.master)}</div>`
      : '<div class="gd-empty">No playtime data yet.</div>';
  }

  if(description){
    html += `<div class="gd-label${aboutOnly && !ib ? '' : ' gd-about-label'}">ABOUT</div><div class="gd-about"></div>`;
    // a hack with a write-up of its own still gets its RomHacking.net link, under the text
    if(hack) html += `<div class="gd-hack"><a href="${esc(hack.url)}" target="_blank" rel="noopener">Click here for details</a></div>`;
  }else if(hack){
    html += `<div class="gd-label${aboutOnly && !ib ? '' : ' gd-about-label'}">ABOUT</div><div class="gd-hack">Hack<br><br><a href="${esc(hack.url)}" target="_blank" rel="noopener">Click here for details</a></div>`;
  }
  html += '<button class="gd-more">See more</button>';
  wrap.innerHTML = html;

  const aboutEl = wrap.querySelector('.gd-about');
  if(aboutEl) aboutEl.textContent = description;
  // long write-ups are cut short until See more; short ones (or none) only gain the screenshot
  wireSeeMore(wrap, aboutEl || null, !!(aboutEl && description.length > 280), manualCtx);
  addManualSection(wrap, manualCtx);
}

function setupGameDetailsUI(gameId, title, card, opts){
  const aboutOnly = !!(opts && opts.aboutOnly);
  const manualCtx = { gameId, title, consoleName: opts && opts.consoleName, developer: opts && opts.developer };
  const btn = card.querySelector('#modal-details-btn');
  const wrap = card.querySelector('#modal-details');
  if(!btn || !wrap) return;

  // Loads in the background just after the profile opens, so it's usually ready when tapped.
  let pending = null;
  const igdbText = () => getIgdbInfo(title).then(i => {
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
    aboutOnly && !isHackTitle(title) ? getIgdbInfo(title) : Promise.resolve(null),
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
    const draw = (description) => renderGameDetails(wrap, stats, description, aboutOnly, manualCtx, mine, hack, igdb);
    draw(early || null);
    if(early === undefined){
      descPromise.then(text => {
        if(text && card.dataset.gameId === String(gameId)) draw(text);
        else if(!stats && !hack){ loaded = false; pending = null; }
      });
    }else if(!stats && !early && !hack){ loaded = false; pending = null; } // all failed: retry next time
  });
}
