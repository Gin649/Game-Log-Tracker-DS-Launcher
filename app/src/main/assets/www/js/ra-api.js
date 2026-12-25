// RetroAchievements requests, the saved login, and playtime lookups.

function fetchWithTimeout(url, ms, opts){
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  return fetch(url, { ...(opts || {}), signal: ctrl.signal }).finally(() => clearTimeout(timer));
}

// The app calls RetroAchievements itself (no CORS), at /ra/<endpoint>. If that fails for any reason
// other than a rejected login or a 429, the request goes through the Cloudflare Worker instead.
// RetroAchievements rate-limits per key (HTTP 429). Background bulk loads (playtimes for the whole library)
// go through a small gate and step aside whenever something the person is waiting on is running; a 429 on
// them backs off and retries instead of trying every other route. Requests the person is waiting on
// (opening a game, the dashboard) always go straight out.
const RA_FG_PARALLEL = 4;
// kept low: a whole library at once was enough to run into RetroAchievements' limit
const RA_BG_PARALLEL = 2;
const RA_BG_GAP_MS = 400;
let raFgActive = 0;
let raBgActive = 0;
let raLastBgStart = 0;
let raCooldownUntil = 0;
let raPumpTimer = null;
const raFgQueue = [];
const raBgQueue = [];

function raStart(job, bg){
  if(bg){ raBgActive++; raLastBgStart = Date.now(); } else raFgActive++;
  job.run().then(job.resolve, job.reject).finally(() => {
    if(bg) raBgActive--; else raFgActive--;
    raPump();
  });
}

function raPump(){
  while(raFgQueue.length && raFgActive < RA_FG_PARALLEL) raStart(raFgQueue.shift(), false);
  while(!raFgActive && !raFgQueue.length && raBgQueue.length && raBgActive < RA_BG_PARALLEL){
    const wait = Math.max(raCooldownUntil, raLastBgStart + RA_BG_GAP_MS) - Date.now();
    if(wait > 0){
      clearTimeout(raPumpTimer);
      raPumpTimer = setTimeout(raPump, wait);
      return;
    }
    raStart(raBgQueue.shift(), true);
  }
}

function raGate(run, bg){
  return new Promise((resolve, reject) => {
    (bg ? raBgQueue : raFgQueue).push({ run, resolve, reject });
    raPump();
  });
}

// Calls whose answer is the same for everyone. They go to the Worker first, which keeps one answer and shares it
// with every user (SHARED_RA_ENDPOINTS in the Worker), so they usually don't count against your key at all.
const RA_SHARED_ENDPOINTS = new Set(['API_GetGameExtended.php', 'API_GetGameHashes.php', 'API_GetGameProgression.php',
  'API_GetGameList.php', 'API_GetConsoleIDs.php', 'API_GetActiveClaims.php']);

async function raFetch(endpoint, params, opts){
  const bg = !!(opts && opts.background);
  for(let tries = 0; ; tries++){
    try{ return await raGate(() => raFetchOnce(endpoint, params, bg), bg); }
    catch(e){
      if(!e.rateLimited || tries >= (bg ? 3 : 2)) throw e;
      // wait quietly and try again instead of showing an error or a popup
      const backoff = 3000 * Math.pow(2, tries);
      // background loads wait too, so they don't add to the limit while it lasts
      raCooldownUntil = Math.max(raCooldownUntil, Date.now() + backoff);
      await new Promise(r => setTimeout(r, backoff));
    }
  }
}

// When two parts of the app ask for the same thing at once, the second one waits for the first answer
// instead of sending its own request. Once the answer is in, the entry is dropped and the normal saved copy takes over.
const raInFlight = new Map();
function raOnce(key, run){
  if(raInFlight.has(key)) return raInFlight.get(key);
  const p = Promise.resolve().then(run).finally(() => raInFlight.delete(key));
  raInFlight.set(key, p);
  return p;
}

async function raFetchOnce(endpoint, params, background){
  const qs = new URLSearchParams({ u: creds.username, ...params, y: creds.apiKey }).toString(); // params.u lets Social ask about another user
  // Our Worker gets the key as the body of a POST instead, so it never shows up in the Worker's logs.
  // A plain-text POST doesn't need a CORS check first, so this costs no extra round trip.
  const workerQs = new URLSearchParams({ u: creds.username, ...params }).toString();
  const workerOpts = { method: 'POST', body: creds.apiKey, headers: { 'Content-Type': 'text/plain' } };

  async function attempt(label, url, ms, opts){
    let res;
    try{ res = await fetchWithTimeout(url, ms, opts); }
    catch(e){ throw new Error(`${label}: blocked (${e.message})`); }
    if(res.status === 401 || res.status === 403 || res.status === 422){
      // RetroAchievements answers 422 when the username itself isn't valid, 401 for a wrong key.
      const err = new Error('RetroAchievements did not accept your login (HTTP ' + res.status + '). Check your RetroAchievements username and Web API key in Launcher Settings.');
      err.authFailure = true;
      err.loginRefused = res.status !== 403; // a 403 can come from a filter in between, so it says nothing about the login
      throw err;
    }
    if(res.status === 404 && endpoint === 'API_GetUserProfile.php'){
      const err = new Error('RetroAchievements has no account with this username.');
      err.authFailure = true;
      err.loginRefused = true;
      throw err;
    }
    if(res.status === 429){
      const err = new Error('RetroAchievements is rate-limiting requests (HTTP 429). Try again in a minute.');
      err.rateLimited = true;
      throw err;
    }
    if(!res.ok) throw new Error(`${label}: HTTP ${res.status}`);
    let data;
    try{ data = await res.json(); }
    catch(e){ throw new Error(`${label}: response wasn't valid JSON`); }
    if(data && data.Error) throw new Error(data.Error);
    if(data === null || (Array.isArray(data) && data.length === 0 && endpoint.includes('Profile'))){
      throw new Error(`${label}: empty response`);
    }
    return data;
  }

  const workerUrl = `https://ra-proxy.gin649.workers.dev/${endpoint}?${workerQs}`;
  let workerErr = null;
  const shared = RA_SHARED_ENDPOINTS.has(endpoint);
  if(shared){
    try{ return await attempt('worker', workerUrl, 12000, workerOpts); }
    catch(e){
      if(e.authFailure || e.rateLimited) throw e;
      workerErr = e;
    }
  }

  let nativeErr = null;
  if(thorBridge){
    try{ return await attempt('app', `/ra/${endpoint}?${qs}`, 20000); }
    catch(e){
      // RetroAchievements limits the key, not the route, so after a 429 the other routes would only be limited too
      if(e.authFailure || e.rateLimited) throw e;
      nativeErr = e;
    }
  }
  if(!shared){
    try{
      return await attempt('worker', workerUrl, 12000, workerOpts);
    }catch(e){
      if(e.authFailure || background || e.rateLimited) throw e;
      workerErr = e;
    }
  }else if(background) throw workerErr || nativeErr;

  // The app and the Worker both failed for some other reason than a 429: try RetroAchievements directly.
  // The login only ever goes to RetroAchievements or to the app's own Worker, never to a public proxy.
  const target = `https://retroachievements.org/API/${endpoint}?${qs}`;

  try{
    return await attempt('direct', target, 12000);
  }catch(e){
    if(e.authFailure) throw e;
    const limited = [nativeErr, workerErr, e].find(x => x && x.rateLimited);
    if(limited) throw limited;
    throw new Error('Could not reach RetroAchievements (' + [nativeErr && nativeErr.message, workerErr && workerErr.message, e.message].filter(Boolean).join('; ') + ')');
  }
}

// A user's completion progress. RetroAchievements hands the list over 500 games at a time.
async function raCompletionProgress(params){
  const results = [];
  for(let page = 0; page < 40; page++){
    const progress = await raFetch('API_GetUserCompletionProgress.php', { ...(params || {}), c: 500, o: results.length });
    const got = (progress && progress.Results) || [];
    results.push(...got);
    if(got.length < 500 || results.length >= Number((progress && progress.Total) || 0)) break;
  }
  return results;
}

// A cover from one device's own files (ES-DE media on the Thor, say) is saved with the game as that file's address,
// and cloud sync brings the address to devices that don't have the file. Those devices look for a cover of their own
// (fillMissingCustomArt) and keep it here: saved address -> { url, tried }. Never synced.
const ART_HERE_KEY = 'artHere1';
let artHere = {};
try{ artHere = JSON.parse(localStorage.getItem(ART_HERE_KEY) || '{}') || {}; }catch(e){}

function imgUrl(path){
  if(!path) return '';
  if(artHere[path] && artHere[path].url) return artHere[path].url;
  return path.startsWith('http') ? path : MEDIA + path;
}

// The login is stored on this device only.
// Inside the Android app the keys live only in the app's private settings (the bridge), never in the tracker's
// storage, which is a plain-text file in shared storage. In a browser they stay in storage.
const keyBridge = () => (window.ThorBridge && typeof window.ThorBridge.setRaCreds === 'function') ? window.ThorBridge : null;
const bridgeConfig = () => { try{ return JSON.parse(window.ThorBridge.getConfig()); }catch(e){ return null; } };

async function saveCreds(username, apiKey){
  const b = keyBridge();
  if(b){ try{ b.setRaCreds(username || '', apiKey || ''); }catch(e){} return; }
  try{ await window.storage.set('ra-credentials', JSON.stringify({ username, apiKey }), false); }
  catch(e){}
}
async function loadCreds(){
  if(keyBridge()){
    const c = bridgeConfig();
    return (c && c.raUser && c.raKey) ? { username: c.raUser, apiKey: c.raKey } : null;
  }
  try{
    const r = await window.storage.get('ra-credentials', false);
    if(r && r.value) return JSON.parse(r.value);
  }catch(e){ /* none stored yet */ }
  return null;
}
async function clearCreds(){
  const b = keyBridge();
  if(b){ try{ b.setRaCreds('', ''); }catch(e){} return; }
  try{ await window.storage.delete('ra-credentials', false); }catch(e){}
}

// Casual/Hardcore mode is remembered across restarts.
async function saveStatsMode(mode){
  try{ await window.storage.set('stats-mode', mode, false); }catch(e){}
}
async function loadStatsMode(){
  try{
    const r = await window.storage.get('stats-mode', false);
    if(r && (r.value === 'hardcore' || r.value === 'casual')) return r.value;
  }catch(e){ /* none stored yet */ }
  return 'casual';
}
function applyStatsModeLabel(){
  document.querySelectorAll('.mode-btn').forEach(b => b.classList.toggle('on', b.dataset.mode === statsMode));
}

// Playtime: RA reports UserTotalPlaytime (seconds) in GetGameInfoAndUserProgress, but some
// emulators never send it. Then it is estimated from unlock times: for a beaten game, first unlock
// to last; otherwise unlocks grouped into sessions (gaps under 30 minutes count as one) and summed.
const SESSION_GAP_MIN = 30;
const SESSION_START_MIN = 5;

function estimateHoursFromTimestamps(msTimestamps){
  if(!msTimestamps || msTimestamps.length === 0) return null;
  const sorted = [...new Set(msTimestamps)].sort((a,b) => a - b);
  let totalMin = SESSION_START_MIN;
  for(let i = 1; i < sorted.length; i++){
    const diffMin = (sorted[i] - sorted[i-1]) / 60000;
    totalMin += diffMin <= SESSION_GAP_MIN ? diffMin : SESSION_START_MIN;
  }
  return totalMin / 60;
}

function beatenSpanHoursFromTimestamps(msTimestamps){
  if(!msTimestamps || msTimestamps.length === 0) return null;
  const sorted = [...new Set(msTimestamps)].sort((a,b) => a - b);
  return (sorted[sorted.length - 1] - sorted[0]) / 3600000;
}

// A game's playtime entry with the time in Android ports RetroAchievements doesn't see added (ports.js).
function ptWithPorts(gameId, est){
  return typeof withPortTime === 'function' ? withPortTime(gameId, est) : est;
}

function formatDuration(entry, short){
  if(!entry || entry.hours == null) return '—';
  const totalMinutes = Math.round(entry.hours * 60);
  if(totalMinutes < 60){
    return short ? `${totalMinutes}m` : `${totalMinutes} min${totalMinutes === 1 ? '' : 's'}`;
  }
  const days = Math.floor(totalMinutes / 1440);
  const hours = Math.floor((totalMinutes % 1440) / 60);
  const mins = totalMinutes % 60;
  if(days > 0){
    if(short) return hours > 0 ? `${days}d ${hours}h` : `${days}d`;
    const hrPart = hours > 0 ? ` ${hours} hr${hours === 1 ? '' : 's'}` : '';
    return `${days} day${days === 1 ? '' : 's'}${hrPart}`;
  }
  if(short) return mins > 0 ? `${hours}h ${mins}m` : `${hours}h`;
  const minPart = mins > 0 ? ` ${mins} min${mins === 1 ? '' : 's'}` : '';
  return `${hours} hr${hours === 1 ? '' : 's'}${minPart}`;
}

const CACHE_TTL_ACTIVE = 12 * 60 * 60 * 1000;
const CACHE_TTL_IDLE = 7 * 24 * 60 * 60 * 1000;
// A game that hasn't been played since its playtime was saved can't have gained any, so for a game left alone for a
// few days the saved playtime stands until its last-played date changes. It is still checked again after 90 days, in
// case it was played without RetroAchievements updating that date.
const CACHE_TTL_UNPLAYED = 90 * 24 * 60 * 60 * 1000;
const IDLE_AFTER_MS = 3 * 24 * 60 * 60 * 1000;

function findLibraryGame(gameId){
  return libraryData.find(g => g.GameID === gameId) || null;
}

// Background playtime lookups wait until the app has been open for a little while, so they don't pile onto the
// requests Last Played makes as it opens (that first-minute burst was where the last few 429s came from). Playtimes
// already saved on the device still show straight away; only the lookups from RetroAchievements wait.
const PLAYTIME_START_DELAY_MS = 12000;
const appOpenedAt = Date.now();
function waitForStartup(){
  const wait = appOpenedAt + PLAYTIME_START_DELAY_MS - Date.now();
  return wait > 0 ? new Promise(r => setTimeout(r, wait)) : Promise.resolve();
}

// played in the last day, going by the library's last played date
function playedLately(gameId){
  const g = findLibraryGame(gameId);
  const played = g && g.lastPlayed ? Date.parse(g.lastPlayed) : NaN;
  return !isNaN(played) && Date.now() - played < 24 * 60 * 60 * 1000;
}

// A game not played for a few days can't gain playtime, so its cache lasts longer.
// New unlocks still show up through awardedCountChanged().
function cachedDataTtl(gameId){
  const g = findLibraryGame(gameId);
  const played = g && g.lastPlayed ? Date.parse(g.lastPlayed) : NaN;
  const idle = !isNaN(played) && Date.now() - played > IDLE_AFTER_MS;
  return idle ? CACHE_TTL_IDLE : CACHE_TTL_ACTIVE;
}

// Cached entries keep the library's unlock count from when they were saved; a different count now means they are stale.
function awardedCountChanged(entry, gameId){
  if(entry.libAwarded == null) return false;
  const g = findLibraryGame(gameId);
  if(!g || g.NumAwarded == null) return false;
  return Number(g.NumAwarded) !== entry.libAwarded;
}

function libraryAwardedFor(gameId){
  const g = findLibraryGame(gameId);
  return g && g.NumAwarded != null ? Number(g.NumAwarded) : null;
}

const achCacheKey = (gameId) => `ra-ach:${raUserKey()}:${gameId}`;

async function readStoredAchList(gameId){
  try{
    const r = await window.storage.get(achCacheKey(gameId), false);
    if(!r || !r.value) return null;
    const entry = JSON.parse(r.value);
    if(!entry || !Array.isArray(entry.list)) return null;
    if(Date.now() - entry.ts >= cachedDataTtl(gameId)) return null;
    if(awardedCountChanged(entry, gameId)) return null;
    return entry.list;
  }catch(e){
    return null;
  }
}

async function storeAchList(gameId, list){
  const entry = { list, ts: Date.now(), libAwarded: libraryAwardedFor(gameId) };
  try{ await window.storage.set(achCacheKey(gameId), JSON.stringify(entry), false); }
  catch(e){}
}

// RA only reports playtime as of now, so the playtime at the moment a game was beaten or mastered
// is saved the first time a fresh award is seen. It can't be rebuilt later, so backups keep it.
const SNAP_WINDOW_MS = 24 * 60 * 60 * 1000;
const SNAP_SLOTS_BY_AWARD = {
  'beaten-softcore': ['beatCasual'],
  'beaten-hardcore': ['beatCasual', 'beatHardcore'],
  'completed': ['masterCasual'],
  'mastered': ['masterCasual', 'masterHardcore'],
};
const snapKey = (gameId) => `ra-snap:${raUserKey()}:${gameId}`;

// Older versions spelled a few keys the way the username was typed ("Gin649" as well as "gin649"), which split the
// data in two. Once per start, those are moved to the lowercase key; when both spellings exist they are merged, so
// nothing is lost.
let userKeyCaseDone = '';
async function migrateUserKeyCase(){
  if(typeof creds === 'undefined' || !creds || !creds.username) return;
  const me = raUserKey();
  if(userKeyCaseDone === me) return;
  userKeyCaseDone = me;
  const keyParts = name => {
    const m = /^priv:(ra-snap|ra-ach-tracker|ra-ach|ra-hours|ra-dash):([^:]+)(:.*)?$/.exec(String(name));
    return m && m[2] !== me && m[2].toLowerCase() === me ? m : null;
  };
  // This runs before your games show, so only the names are gone through. The values are read for the ones that need
  // moving, which is none of them on nearly every start.
  let all = [];
  try{ all = await window.storage._getAllRaw(name => !keyParts(name)); }catch(e){ return; }
  for(const e of all){
    const m = keyParts(e.key);
    if(!m) continue;
    const rest = m[3] || '';
    const oldKey = m[1] + ':' + m[2] + rest, newKey = m[1] + ':' + me + rest;
    try{
      if(m[1] === 'ra-snap' || m[1] === 'ra-ach-tracker'){
        let value = e.value;
        // asking for something that isn't saved is an error here, and usually nothing is saved under the new name yet
        const have = await window.storage.get(newKey, false).catch(() => null);
        if(have && have.value){
          try{
            const a = JSON.parse(have.value), b = JSON.parse(e.value);
            value = JSON.stringify(m[1] === 'ra-snap' ? { ...b, ...a } : mergeTrackerData(a, b));
          }catch(err){ value = have.value; }
        }
        await window.storage.set(newKey, value, false);
      }
      // the other three are saved lookups: the old copy just goes, and is fetched again under the new key
      await window.storage.delete(oldKey, false);
    }catch(err){}
  }
}
// Two copies of the Achievement Tracker's year: the one that reaches further is kept, with every unlock from both.
function mergeTrackerData(a, b){
  if(!a || !a.items) return b;
  if(!b || !b.items) return a;
  const base = (b.upTo || 0) > (a.upTo || 0) ? b : a, other = base === a ? b : a;
  return { ...base, items: { ...other.items, ...base.items } };
}

// Slots the game's top award could fill, only while the award is new.
function recentAwardSlots(gameId){
  const g = findLibraryGame(gameId);
  if(!g || !g.HighestAwardKind || !g.HighestAwardDate) return [];
  const at = parseRADate(g.HighestAwardDate);
  if(!at || Date.now() - at.getTime() > SNAP_WINDOW_MS) return [];
  return SNAP_SLOTS_BY_AWARD[g.HighestAwardKind] || [];
}

async function readSnap(gameId){
  try{
    const r = await window.storage.get(snapKey(gameId), false);
    return r && r.value ? JSON.parse(r.value) : null;
  }catch(e){
    return null;
  }
}

// 0 means RA had no playtime when the award was seen, so it isn't asked again.
async function saveSnap(gameId, existing, slots, hours){
  const next = { ...(existing || {}) };
  slots.forEach(s => { next[s] = hours; });
  try{ await window.storage.set(snapKey(gameId), JSON.stringify(next), false); }
  catch(e){}
}

// savedOnly: use what's saved on this device, however old, and don't ask RetroAchievements (older games at start).
async function getEstimatedHours(gameId, force, background, savedOnly){
  const memo = estHoursCache[gameId];
  if(!force && memo !== undefined && (!memo.stale || savedOnly)) return memo;
  // games added by hand that aren't on RetroAchievements have negative IDs, so there's nothing to ask it
  if(!(Number(gameId) > 0)) return (estHoursCache[gameId] = estHoursCache[gameId] || { hours: null, beaten: false, real: false });

  const localGame = findLibraryGame(gameId);
  const officialAward = !!(localGame && localGame.HighestAwardKind);
  // Many sets have no "beaten" award at all, so a 100% game counts as beaten for the estimate.
  const fullyCompleted = !!(localGame && Number(localGame.MaxPossible) > 0 &&
    Number(localGame.NumAwarded) >= Number(localGame.MaxPossible));
  const beaten = officialAward || fullyCompleted;
  const cacheKey = `ra-hours:${raUserKey()}:${gameId}`;
  const wantedSlots = recentAwardSlots(gameId);
  const snap = wantedSlots.length ? await readSnap(gameId) : null;
  const missingSlots = wantedSlots.filter(s => !snap || snap[s] === undefined);
  if(!force){
    try{
      const r = await window.storage.get(cacheKey, false);
      if(r && r.value){
        const parsed = JSON.parse(r.value);
        // A game with no playtime yet is only checked again soon if it was played lately (RA may still be
        // working it out). Older ones with nothing to show keep the normal wait, or they were asked about on every load.
        const ttl = parsed.hours == null && playedLately(gameId) ? 5 * 60 * 1000 : cachedDataTtl(gameId);
        // An estimate saved while the game counted as unbeaten (or the other way round) was worked out the other way.
        const sameMethod = !!parsed.real || (parsed.beaten === undefined ? !beaten : parsed.beaten === beaten);
        const lp = localGame ? (localGame.lastPlayed || null) : null;
        const notPlayedSince = parsed.hours != null && parsed.lp !== undefined && parsed.lp === lp
          && ttl === CACHE_TTL_IDLE && Date.now() - parsed.ts < CACHE_TTL_UNPLAYED;
        const upToDate = (Date.now() - parsed.ts < ttl || notPlayedSince) && !awardedCountChanged(parsed, gameId) && missingSlots.length === 0 && sameMethod;
        if(upToDate || savedOnly){
          // stale: shown for now, and looked up again when its profile is opened or the Library is sorted by playtime
          estHoursCache[gameId] = { hours: parsed.hours, beaten, real: !!parsed.real, stale: !upToDate };
          // The achievement list is only read here for games that are likely to be opened soon. An older game's
          // (subsets included) is read when its profile opens, so a big library doesn't read them all at start.
          if(!savedOnly && !achievementsListCache[gameId]){
            const stored = await readStoredAchList(gameId);
            if(stored) achievementsListCache[gameId] = stored;
          }
          return estHoursCache[gameId];
        }
      }
    }catch(e){}
  }
  if(savedOnly) return undefined; // nothing saved: looked up later, when it's needed

  let hours = null;
  let real = false;
  try{
    if(background) await waitForStartup();
    const data = await raFetch('API_GetGameInfoAndUserProgress.php', { g: gameId, a: 1 }, { background: !!background });

    if(data && data.Achievements){
      achievementsListCache[gameId] = Object.values(data.Achievements)
        .sort((a,b) => (a.DisplayOrder ?? 0) - (b.DisplayOrder ?? 0));
      await storeAchList(gameId, achievementsListCache[gameId]);
    }

    const realSeconds = Number(data && data.UserTotalPlaytime);
    if(realSeconds > 0){
      hours = realSeconds / 3600;
      real = true;
    }else{
      const achievements = (data && data.Achievements) ? Object.values(data.Achievements) : [];
      const dates = [];
      achievements.forEach(a => {
        const d1 = parseRADate(a.DateEarned);
        const d2 = parseRADate(a.DateEarnedHardcore);
        if(d1) dates.push(d1.getTime());
        if(d2) dates.push(d2.getTime());
      });
      hours = beaten ? beatenSpanHoursFromTimestamps(dates) : estimateHoursFromTimestamps(dates);
    }

    if(missingSlots.length) await saveSnap(gameId, snap, missingSlots, real ? hours : 0);

    // This call sees progress sooner than the bulk progress list, so use it to move a
    // manually added game out of the Backlog straight away.
    const hasRealProgress = real || Number(data && data.NumAwardedToUser) > 0;
    if(hasRealProgress){
      try{ await promoteManualGameToReal(gameId, data); }
      catch(e){ console.error('promoteManualGameToReal failed:', e); }
    }
  }catch(e){
    // RetroAchievements couldn't be reached (a background check gives up at once, e.g. when rate limited): keep
    // what was known instead of replacing it with nothing, which showed a playtime of zero.
    const known = estHoursCache[gameId];
    if(known && known.hours != null) return known;
    // not saved, so a failed lookup (busy RetroAchievements) is tried again next time instead of being remembered as no playtime
    estHoursCache[gameId] = { hours: null, beaten, real: false };
    return estHoursCache[gameId];
  }

  estHoursCache[gameId] = { hours, beaten, real };
  try{ await window.storage.set(cacheKey, JSON.stringify({ hours, real, beaten, ts: Date.now(), libAwarded: libraryAwardedFor(gameId), lp: (localGame && localGame.lastPlayed) || null }), false); }catch(e){}
  return estHoursCache[gameId];
}

// Games played in the last 90 days (and the ones on Last Played) are looked up when the app opens. Older ones only use
// what's saved on this device, and are looked up when their profile is opened or the Library is sorted by playtime
// (opts.all), so a big library doesn't send hundreds of requests to RetroAchievements at start.
const PLAYTIME_RECENT_MS = 90 * 24 * 60 * 60 * 1000;
function playedInLast90Days(g){
  const d = parseRADate(g.LastPlayed || g.lastPlayed);
  return !!d && Date.now() - d.getTime() < PLAYTIME_RECENT_MS;
}

// Whether a game's playtime is on its way, so the pulsing bar fits. Older games with nothing saved are only looked
// up when their profile is opened or the Library is sorted by playtime, so they show a dash until then rather than a
// bar that pulses forever (a big library could have hundreds running at once).
function playtimeComing(g){
  if(!g || !(Number(g.GameID) > 0)) return false;
  if(allPlaytimesAsked) return true;
  if(playedInLast90Days(g)) return true;
  return (typeof recentGamesData !== 'undefined' ? recentGamesData : []).some(x => Number(x.GameID) === Number(g.GameID));
}
const PT_PENDING_HTML = '<span class="pt-pending" title="Loading playtime…"></span>';
function ptPendingHtml(g){
  return playtimeComing(g) ? PT_PENDING_HTML : '—';
}

// Sorting the Library by playtime needs every game's, so the older ones skipped at start are looked up then
// (once per session), and the list is redrawn every few seconds as they come in.
let allPlaytimesAsked = false;
function loadAllPlaytimes(){
  if(allPlaytimesAsked) return;
  allPlaytimesAsked = true;
  let lastDraw = 0;
  const draw = () => { try{ libraryChanged(); }catch(e){ console.error('renderLibrary failed:', e); } };
  loadEstimatedHoursFor(libraryData, () => {
    if(Date.now() - lastDraw < 4000) return;
    lastDraw = Date.now();
    draw();
  }, null, { all: true }).then(draw);
}

async function loadEstimatedHoursFor(games, onProgress, forceIds, opts){
  const CONCURRENCY = 2;
  const all = !!(opts && opts.all);
  const onLastPlayed = new Set((typeof recentGamesData !== 'undefined' ? recentGamesData : []).map(g => g.GameID));
  const targets = games.filter(g => {
    if(!g || !(Number(g.GameID) > 0)) return false;
    const known = estHoursCache[g.GameID];
    return known === undefined || (all && known.stale) || (forceIds && forceIds.has(g.GameID));
  });
  let idx = 0;
  let doneSinceRender = 0;
  async function worker(){
    while(idx < targets.length){
      const g = targets[idx++];
      const force = !!(forceIds && forceIds.has(g.GameID));
      const savedOnly = !force && !all && !onLastPlayed.has(g.GameID) && !playedInLast90Days(g);
      await getEstimatedHours(g.GameID, force, true, savedOnly);
      doneSinceRender++;
      if(onProgress && doneSinceRender % 4 === 0) onProgress();
    }
  }
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, targets.length) }, worker));
  if(onProgress) onProgress();
}
