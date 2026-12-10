// ==============================================================================
// GAME LOG TRACKER — RetroAchievements proxy (Cloudflare Worker)  
//
// A stateless pass-through: forwards a GET to retroachievements.org/API/<...>
// server-side (no CORS problem exists server-to-server) and returns the raw
// JSON response with CORS headers allowing the app's own origin. Logs
// nothing, stores nothing about *what* was requested — same trust level as
// calling RA directly.
//
// The one exception is an opt-in, privacy-preserving headcount: see the
// "USER HEADCOUNT" section below. Everything else is unchanged pass-through.
//
// Usage from the app:
//   https://ra-proxy.gin649.workers.dev/API_GetGameExtended.php?i=123&y=<key>&u=<user>
// becomes:
//   https://retroachievements.org/API/API_GetGameExtended.php?i=123&y=<key>&u=<user>
//
// REQUIRED SETUP for the headcount feature (skip if you don't want it):
//   1. Workers & Pages → KV → Create a namespace (any name, e.g. "ra_proxy_users").
//   2. This Worker's Settings → Bindings → add a KV Namespace binding named
//      exactly USER_HASHES, pointing at that namespace.
//   3. This Worker's Settings → Variables → add two SECRET text variables:
//        HASH_SALT  — any random string, e.g. generate one at random.org
//        STATS_KEY  — any random string; this becomes your private "password"
//                      for viewing the count (pick something only you know).
//   4. Deploy. Check your count anytime at:
//        https://ra-proxy.gin649.workers.dev/__stats?key=<your STATS_KEY>
//      The same key runs the club game pre-loading now (see GAME OF THE MONTH PRE-LOADING):
//        https://ra-proxy.gin649.workers.dev/__preload?key=<your STATS_KEY>
// If you skip this setup, the proxy still works fine — counting is skipped
// automatically whenever USER_HASHES isn't bound.
//
// Steam review scores (the /steam/score route below) need nothing set up: Steam's review lookup needs no key.
//
// IGDB lookups (the /igdb/score and /igdb/info routes below) need two more variables:
//   IGDB_CLIENT_ID and IGDB_CLIENT_SECRET (your Twitch developer credentials).
// Without them that route answers 503 and everything else keeps working.
//
// ScreenScraper lookups (the /ss/info, /ss/media and /ss/systems routes below) need these variables:
//   SS_DEV_ID, SS_DEV_PASSWORD  (secrets: your ScreenScraper developer login)
//   SS_SOFTNAME                 (plain text, optional: the name your software is registered under; defaults to GameLogTracker)
//   SS_USER_ID, SS_USER_PASSWORD (secrets, optional: your own ScreenScraper login, which gives a larger daily quota)
// Without the first two those routes answer 503 and everything else keeps working.
// ==============================================================================

const ALLOWED_ORIGINS = [
  'https://gin649.github.io',
  'https://appassets.androidplatform.net', // the tracker bundled inside the Game Log Tracker DS Launcher app
];

function corsHeaders(origin) {
  const allowOrigin = ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0];
  return {
    'Access-Control-Allow-Origin': allowOrigin,
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Vary': 'Origin',
  };
}

async function sha256Hex(text) {
  const data = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, '0')).join('');
}

// --- SCREENSCRAPER GAME INFO IN KV ---
// /ss/info answers are kept in Cloudflare's cache, but that cache belongs to one data centre, so someone served by
// another one made the Worker ask ScreenScraper again. Games ScreenScraper found are also saved in KV, which every
// data centre reads, so a game looked up once loads quickly for everyone and doesn't use up the ScreenScraper
// allowance again. Only the game info is saved, never pictures (those stay in the cache). Each saved game expires
// after 30 days, the same as the cache, so its rating and list of pictures are looked up again then. KV's free plan allows
// 1,000 writes a day shared with the user count and the club pre-loading, so at most SS_KV_DAILY_MAX games are saved a
// day; past that, lookups still work, they just aren't saved until the next day (counted from midnight UTC).
// The count is kept in each data centre's cache, so it's per data centre, not exact across all of them.
// If KV fails or is over its limit, the lookup carries on as if it weren't there.
const SS_KV_PREFIX = 'ss-info:';
const SS_KV_DAILY_MAX = 500;
const SS_KV_DAYS = 30;
// IGDB game info (/igdb/info) is saved the same way, with its own daily cap so the two together stay well under KV's
// 1,000 writes a day.
const IGDB_KV_PREFIX = 'igdb-info:';
const IGDB_KV_DAILY_MAX = 300;

async function ssKvKey(cacheUrl) {
  const q = cacheUrl.slice(cacheUrl.indexOf('?') + 1);
  // KV names can be at most 512 bytes; a long title or file name is shortened to a fingerprint instead
  return SS_KV_PREFIX + (q.length <= 400 ? q : 'h' + await sha256Hex(q));
}

async function ssKvGet(env, kvKey) {
  if (!env.USER_HASHES) return null;
  try { return await env.USER_HASHES.get(kvKey); } catch (e) { return null; }
}

// kind: 'ss' or 'igdb', each with its own daily count
function ssKvDayKey(kind) {
  return new Request('https://ss-cache.internal/kv-writes?k=' + (kind || 'ss') + '&d=' + new Date().toISOString().slice(0, 10));
}

async function ssKvSave(env, kvKey, body) {
  return kvSaveCapped(env, kvKey, body, 'ss', SS_KV_DAILY_MAX);
}

async function kvSaveCapped(env, kvKey, body, kind, max) {
  if (!env.USER_HASHES) return;
  try {
    const dayKey = ssKvDayKey(kind);
    const hit = await caches.default.match(dayKey);
    const done = hit ? Number(await hit.text()) || 0 : 0;
    if (done >= max) return;
    await env.USER_HASHES.put(kvKey, body, { expirationTtl: SS_KV_DAYS * 86400 });
    const secondsLeft = Math.max(60, Math.ceil((Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), new Date().getUTCDate() + 1) - Date.now()) / 1000));
    await caches.default.put(dayKey, new Response(String(done + 1), { headers: { 'Cache-Control': 'max-age=' + secondsLeft } }));
  } catch (e) {
    // over KV's daily limit, or KV is down: the game just isn't saved this time
  }
}

// --- USER HEADCOUNT ---
// Called best-effort after a successful RA response, never blocks or slows down
// the actual proxying. Each user is ONE key: a salted hash of their own API key
// (a key belongs to exactly one RA account, so looking up a friend in Social
// can't add a phantom user). The key itself is never stored, and neither is the
// username or which game/endpoint was requested.
//
// Keys start with "v2:". Entries without that prefix come from the old
// username-based counting and are reported separately as legacyUnverified.
const COUNTED_PREFIX = 'v2:';
const MAX_SEEN = 5000;
const seenThisIsolate = new Set(); // skips repeat KV reads while this Worker instance stays warm

async function countUserIfNew(env, apiKey) {
  if (!env.USER_HASHES || !env.HASH_SALT || !apiKey) return; // feature not configured — no-op
  try {
    const fingerprint = COUNTED_PREFIX + await sha256Hex(apiKey.trim() + env.HASH_SALT);
    if (seenThisIsolate.has(fingerprint)) return;
    const seen = await env.USER_HASHES.get(fingerprint);
    if (!seen) await env.USER_HASHES.put(fingerprint, '1');
    if (seenThisIsolate.size >= MAX_SEEN) seenThisIsolate.clear();
    seenThisIsolate.add(fingerprint);
  } catch (err) {
    // Counting is a nice-to-have, never let it break the actual proxy call.
  }
}

// RetroAchievements calls whose answer doesn't depend on who asks: the query values that pick the answer, and how
// long (in seconds) one answer is kept in Cloudflare's cache and shared by every user (see the pass-through at the
// bottom). The app sends these to the Worker first for that reason.
const SHARED_RA_ENDPOINTS = {
  'API_GetGameExtended.php': { params: ['i', 'f'], ttl: 86400 },
  'API_GetGameHashes.php': { params: ['i'], ttl: 86400 },
  'API_GetGameProgression.php': { params: ['i', 'h'], ttl: 86400 },
  'API_GetGameList.php': { params: ['i', 'f', 'h', 'c', 'o'], ttl: 86400 },
  'API_GetConsoleIDs.php': { params: ['a', 'g'], ttl: 86400 },
  'API_GetActiveClaims.php': { params: [], ttl: 3600 },
};

// ------------------------------------------------------------------------------
// GAME OF THE MONTH PRE-LOADING
// Once a day (the Worker's Cron Trigger) the Worker looks at the clubs in the app's data/clubs.json, plus PRGC's
// list and RetroAchievements' Achievement of the Week, and fetches each current game's info, hashes and playtime
// medians ahead of time with the Worker's own RetroAchievements login. They are kept in KV, which every Cloudflare
// data centre can read, so opening a club game in the app doesn't use anyone's key.
// A game already fetched is left alone until it's due again: weekly picks once a week, everything else once a month.
// Needs two secrets on this Worker: RA_USERNAME and RA_API_KEY. Without them the pre-loading is skipped.
// The answers go in the USER_HASHES namespace under the ra-shared: prefix (the headcount ignores them).
const CLUBS_JSON_URL = 'https://raw.githubusercontent.com/Gin649/Game-Log-Tracker-DS-Launcher/main/data/clubs.json';
const PRELOAD_ENDPOINTS = ['API_GetGameExtended.php', 'API_GetGameHashes.php', 'API_GetGameProgression.php'];
const SHARED_KV_PREFIX = 'ra-shared:';
const RA_USER_AGENT = 'GameLogTracker-Worker/1 (+https://github.com/Gin649/Game-Log-Tracker-DS-Launcher)';
const DAY = 86400;

// The text the shared cache and KV are keyed by, the same for every user: endpoint plus the values that pick the answer.
function sharedCacheId(endpoint, searchParams) {
  const shared = SHARED_RA_ENDPOINTS[endpoint];
  const p = new URLSearchParams();
  for (const name of shared.params) if (searchParams.has(name)) p.set(name, searchParams.get(name));
  return `${endpoint}?${p}`;
}

async function getJsonQuietly(url, init) {
  try {
    const r = await fetch(url, init);
    return r.ok ? await r.json() : null;
  } catch (e) { return null; }
}

// Every club game being played now: { id, weekly }.
async function currentClubGames(env) {
  const clubs = await getJsonQuietly(CLUBS_JSON_URL);
  const out = new Map();
  const add = (g) => {
    const id = Number(g && g.retroachievements_id);
    if (!(id > 0)) return;
    if (g.ends && Date.parse(g.ends) < Date.now()) return;
    const weekly = /week/i.test(`${g.event_name || ''} ${g.label || ''}`);
    // a game in both a weekly and a monthly pick is fetched on the weekly schedule
    out.set(id, { id, weekly: weekly || (out.get(id) || {}).weekly || false });
  };
  for (const c of (clubs && clubs.clubs) || []) {
    if (Array.isArray(c.games)) c.games.forEach(add);
    if (c.source === 'ra-aotw') {
      const d = await getJsonQuietly(`https://retroachievements.org/API/API_GetAchievementOfTheWeek.php?y=${encodeURIComponent(env.RA_API_KEY)}`,
        { headers: { 'Accept': 'application/json', 'User-Agent': RA_USER_AGENT } });
      if (d && d.Game) add({ retroachievements_id: d.Game.ID, event_name: 'Achievement of the Week' });
    } else if (c.source) {
      const src = await getJsonQuietly(c.source);
      ((src && src.playing) || []).forEach(add);
    }
  }
  return [...out.values()];
}

// Returns what it did, which the run-now link (/__preload) shows.
async function preloadClubGames(env) {
  if (!env.RA_USERNAME || !env.RA_API_KEY || !env.USER_HASHES) return { error: 'RA_USERNAME, RA_API_KEY or USER_HASHES missing' };
  const games = await currentClubGames(env);
  const report = { games: games.length, fetched: [], skipped: [], failed: [], stoppedBy429: false };
  for (const g of games) {
    const every = (g.weekly ? 7 : 30) * DAY;
    const metaKey = `${SHARED_KV_PREFIX}meta:${g.id}`;
    const last = Number(await env.USER_HASHES.get(metaKey)) || 0;
    if (Date.now() - last < every * 1000) { report.skipped.push(g.id); continue; } // fetched recently enough: same game, nothing to do
    let allOk = true;
    for (const endpoint of PRELOAD_ENDPOINTS) {
      const params = new URLSearchParams({ i: String(g.id) });
      const url = `https://retroachievements.org/API/${endpoint}?${params}&z=${encodeURIComponent(env.RA_USERNAME)}&y=${encodeURIComponent(env.RA_API_KEY)}`;
      let r;
      try { r = await fetch(url, { headers: { 'Accept': 'application/json', 'User-Agent': RA_USER_AGENT } }); }
      catch (e) { allOk = false; continue; }
      if (r.status === 429) { report.stoppedBy429 = true; return report; } // whatever is left waits for the next run
      const body = await r.text();
      if (!r.ok || looksLikeApiError(body)) { allOk = false; continue; }
      // kept a couple of days past the next refresh so it never runs out between runs
      await env.USER_HASHES.put(SHARED_KV_PREFIX + sharedCacheId(endpoint, params), body, { expirationTtl: every + 2 * DAY });
      await new Promise((res) => setTimeout(res, 1500)); // gently, one call every second and a half
    }
    if (allOk) {
      await env.USER_HASHES.put(metaKey, String(Date.now()), { expirationTtl: every + 2 * DAY });
      report.fetched.push(g.id);
    } else report.failed.push(g.id);
  }
  return report;
}

// ------------------------------------------------------------------------------
// RETROACHIEVEMENTS HASH LIST
// The app keeps its own copy of RetroAchievements' list of supported ROMs (game ID, title, icon, points and the
// MD5 hashes of every ROM a set supports), one file per console, so it can check ROMs and find renamed ones without
// asking RetroAchievements each time. The Worker builds that list with its own login, a few consoles per run of the
// hourly Cron Trigger, so it never makes more than a handful of calls at once and the daily club pre-loading keeps
// its own run. Each console is asked about once a day; when its list hasn't changed nothing is written.
// The list is kept in KV under the same name the pass-through uses for API_GetGameList.php?i=<id>&f=1&h=1, so the
// app's existing per-console requests are answered from it too.
//   GET /ra/hashes/index        { v, consoles: { <id>: { name, changed, checked, size } } }
//   GET /ra/hashes?c=<id>       that console's list, exactly as RetroAchievements sends it (ETag = when it changed)
//   /__hashes?key=<STATS_KEY>   runs one step now and shows what it did
const HASH_CRON = '41 * * * *';
const CLUB_CRON = '17 9 * * *';
const HASH_INDEX_KEY = 'ra-hashlist:index';
const HASH_CONSOLES_PER_RUN = 6;
const HASH_EVERY_MS = 22 * 3600 * 1000; // a little under a day, so each console fits in once a day whatever the run times
const HASH_KEEP_SECONDS = 7 * DAY; // kept for a week, so the app still has a list if the builds stop for a few days

function hashListKvKey(consoleId) {
  return SHARED_KV_PREFIX + sharedCacheId('API_GetGameList.php', new URLSearchParams({ i: String(consoleId), f: '1', h: '1' }));
}

async function readHashIndex(env) {
  try {
    const t = await env.USER_HASHES.get(HASH_INDEX_KEY);
    const o = t ? JSON.parse(t) : null;
    if (o && o.consoles) return o;
  } catch (e) {}
  return { v: 1, consoles: {}, listed: 0 };
}

// One step of the build: refreshes the console list once a day, then up to HASH_CONSOLES_PER_RUN consoles that are due.
async function buildHashListStep(env) {
  if (!env.RA_USERNAME || !env.RA_API_KEY || !env.USER_HASHES) return { error: 'RA_USERNAME, RA_API_KEY or USER_HASHES missing' };
  const auth = `z=${encodeURIComponent(env.RA_USERNAME)}&y=${encodeURIComponent(env.RA_API_KEY)}`;
  const raHeaders = { headers: { 'Accept': 'application/json', 'User-Agent': RA_USER_AGENT } };
  const index = await readHashIndex(env);
  const report = { checked: [], changed: [], failed: [], stoppedBy429: false };
  let dirty = false;

  if (Date.now() - (index.listed || 0) > HASH_EVERY_MS) {
    let r = null;
    try { r = await fetch(`https://retroachievements.org/API/API_GetConsoleIDs.php?a=1&g=1&${auth}`, raHeaders); } catch (e) {}
    if (r && r.status === 429) { report.stoppedBy429 = true; return report; }
    const list = r && r.ok ? await r.json().catch(() => null) : null;
    if (Array.isArray(list) && list.length) {
      const now = new Set();
      for (const c of list) {
        const id = String(c.ID || c.id || '');
        if (!(Number(id) > 0)) continue;
        now.add(id);
        const had = index.consoles[id] || { changed: 0, checked: 0, size: 0 };
        index.consoles[id] = { ...had, name: String(c.Name || c.name || '') };
      }
      // a console RetroAchievements no longer lists drops out of the index; its saved list runs out on its own
      for (const id of Object.keys(index.consoles)) if (!now.has(id)) delete index.consoles[id];
      index.listed = Date.now();
      dirty = true;
    }
  }

  const due = Object.entries(index.consoles)
    .filter(([, c]) => Date.now() - (c.checked || 0) > HASH_EVERY_MS)
    .sort((a, b) => (a[1].checked || 0) - (b[1].checked || 0))
    .slice(0, HASH_CONSOLES_PER_RUN);
  for (const [id, c] of due) {
    if (report.checked.length) await new Promise((res) => setTimeout(res, 1500)); // gently, one call every second and a half
    let r;
    try { r = await fetch(`https://retroachievements.org/API/API_GetGameList.php?i=${id}&f=1&h=1&${auth}`, raHeaders); }
    catch (e) { report.failed.push(id); continue; }
    if (r.status === 429) { report.stoppedBy429 = true; break; } // whatever is left waits for the next run
    const body = await r.text();
    // checked without reading the whole list into objects, which keeps each run light
    if (!r.ok || looksLikeApiError(body) || !/^\s*\[/.test(body)) { report.failed.push(id); continue; }
    const key = hashListKvKey(id);
    const old = await env.USER_HASHES.get(key);
    if (old !== body) {
      await env.USER_HASHES.put(key, body, { expirationTtl: HASH_KEEP_SECONDS });
      c.changed = Date.now();
      c.size = body.length;
      report.changed.push(id);
    } else if (Date.now() - (c.changed || 0) > (HASH_KEEP_SECONDS - 2 * DAY) * 1000) {
      // unchanged for a long while: write it again so it doesn't run out of KV
      await env.USER_HASHES.put(key, body, { expirationTtl: HASH_KEEP_SECONDS });
    }
    c.checked = Date.now();
    report.checked.push(id);
    dirty = true;
  }
  if (dirty) await env.USER_HASHES.put(HASH_INDEX_KEY, JSON.stringify(index));
  report.remaining = Object.values(index.consoles).filter((c) => Date.now() - (c.checked || 0) > HASH_EVERY_MS).length;
  return report;
}

async function handleHashIndex(env, headers) {
  if (!env.USER_HASHES) return new Response('{"v":1,"consoles":{}}', { status: 200, headers: { ...headers, 'Content-Type': 'application/json' } });
  const index = await readHashIndex(env);
  const consoles = {};
  // only consoles that have a list yet
  for (const [id, c] of Object.entries(index.consoles)) if (c.changed) consoles[id] = { name: c.name, changed: c.changed, checked: c.checked, size: c.size };
  return new Response(JSON.stringify({ v: 1, consoles }), {
    status: 200,
    headers: { ...headers, 'Content-Type': 'application/json', 'Cache-Control': 'max-age=600' },
  });
}

async function handleHashList(request, env, headers) {
  const id = new URL(request.url).searchParams.get('c') || '';
  if (!/^\d{1,4}$/.test(id) || !env.USER_HASHES) {
    return new Response('{"error":"Unknown console"}', { status: 404, headers: { ...headers, 'Content-Type': 'application/json' } });
  }
  const index = await readHashIndex(env);
  const c = index.consoles[id];
  const tag = c && c.changed ? `"${c.changed}"` : null;
  if (tag && request.headers.get('If-None-Match') === tag) return new Response(null, { status: 304, headers: { ...headers, 'ETag': tag } });
  const body = await env.USER_HASHES.get(hashListKvKey(id));
  if (!body) return new Response('{"error":"Not built yet"}', { status: 404, headers: { ...headers, 'Content-Type': 'application/json' } });
  const out = { ...headers, 'Content-Type': 'application/json', 'Cache-Control': 'max-age=600' };
  if (tag) out['ETag'] = tag;
  return new Response(body, { status: 200, headers: out });
}

async function handleHashRunNow(request, env, headers) {
  const key = new URL(request.url).searchParams.get('key');
  if (!env.STATS_KEY || !key || key !== env.STATS_KEY) {
    return new Response(JSON.stringify({ error: 'Not found' }), { status: 404, headers: { ...headers, 'Content-Type': 'application/json' } });
  }
  const report = await buildHashListStep(env);
  return new Response(JSON.stringify(report, null, 2), { status: 200, headers: { ...headers, 'Content-Type': 'application/json' } });
}

// RA reports some failures as a 200 with an error object, so check the body too.
function looksLikeApiError(body) {
  return /^\s*\{\s*"(Error|message|errors)"\s*:/.test(body.slice(0, 120));
}

// Run the pre-loading now instead of waiting for the daily run: /__preload?key=<your STATS_KEY>.
// Games already fetched recently are still skipped, so it's safe to open any time.
async function handlePreload(request, env, headers) {
  const key = new URL(request.url).searchParams.get('key');
  if (!env.STATS_KEY || !key || key !== env.STATS_KEY) {
    return new Response(JSON.stringify({ error: 'Not found' }), { status: 404, headers: { ...headers, 'Content-Type': 'application/json' } });
  }
  const report = await preloadClubGames(env);
  return new Response(JSON.stringify(report, null, 2), { status: 200, headers: { ...headers, 'Content-Type': 'application/json' } });
}

async function handleStats(request, env, headers) {
  const url = new URL(request.url);
  const key = url.searchParams.get('key');
  if (!env.STATS_KEY || !key || key !== env.STATS_KEY) {
    return new Response('Not found', { status: 404, headers });
  }
  if (!env.USER_HASHES) {
    return new Response(JSON.stringify({ error: 'Headcount not configured' }), {
      status: 200,
      headers: { ...headers, 'Content-Type': 'application/json' },
    });
  }

  // users = verified accounts counted since the key-based counting started.
  // legacyUnverified = old username-based entries (may include people who were only
  // looked up in Social); they are kept for reference and not added to users.
  let users = 0;
  let legacyUnverified = 0;
  let ssGamesSaved = 0; // ScreenScraper games saved in KV (see SCREENSCRAPER GAME INFO IN KV)
  let igdbGamesSaved = 0; // IGDB game info saved in KV (see IGDB_KV_PREFIX)
  let cursor;
  do {
    const page = await env.USER_HASHES.list({ cursor });
    for (const k of page.keys) {
      if (k.name.startsWith(COUNTED_PREFIX)) users++;
      else if (k.name.startsWith(SS_KV_PREFIX)) ssGamesSaved++;
      else if (k.name.startsWith(IGDB_KV_PREFIX)) igdbGamesSaved++;
      else if (k.name !== '__count' && !k.name.startsWith(SHARED_KV_PREFIX) && k.name !== HASH_INDEX_KEY) legacyUnverified++;
    }
    cursor = page.list_complete ? undefined : page.cursor;
  } while (cursor);

  // saved today, as counted by the data centre that answered this page
  let ssSavedToday = 0;
  let igdbSavedToday = 0;
  try { const hit = await caches.default.match(ssKvDayKey('ss')); ssSavedToday = hit ? Number(await hit.text()) || 0 : 0; } catch (e) {}
  try { const hit = await caches.default.match(ssKvDayKey('igdb')); igdbSavedToday = hit ? Number(await hit.text()) || 0 : 0; } catch (e) {}
  const hashIndex = await readHashIndex(env);
  const hashConsoles = Object.values(hashIndex.consoles);
  const hashList = {
    consoles: hashConsoles.length,
    built: hashConsoles.filter((c) => c.changed).length,
    lastChecked: hashConsoles.reduce((m, c) => Math.max(m, c.checked || 0), 0) ? new Date(hashConsoles.reduce((m, c) => Math.max(m, c.checked || 0), 0)).toISOString() : null,
  };
  return new Response(JSON.stringify({ users, legacyUnverified, ssGamesSaved, ssSavedToday, ssDailyMax: SS_KV_DAILY_MAX,
    igdbGamesSaved, igdbSavedToday, igdbDailyMax: IGDB_KV_DAILY_MAX, hashList }), {
    status: 200,
    headers: { ...headers, 'Content-Type': 'application/json' },
  });
}

// --- IGDB REVIEW SCORES ---
// GET /igdb/score?name=<game title>[&system=<console name>] returns { name, critic, user, criticCount, userCount }:
// IGDB's critic and user ratings out of 100 for the best title match, how many reviews each comes from, or nulls
// when it has nothing usable. With a console, a match released on that console is picked first.
// IGDB can't be called from a browser and needs a Twitch login token, so this does both.
// Nothing is stored; the token only lives in memory and is re-requested when it runs out.
let igdbToken = null; // { value, expires }

async function getIgdbToken(env, forceNew) {
  if (!forceNew && igdbToken && Date.now() < igdbToken.expires) return igdbToken.value;
  const res = await fetch(
    `https://id.twitch.tv/oauth2/token?client_id=${encodeURIComponent(env.IGDB_CLIENT_ID)}` +
    `&client_secret=${encodeURIComponent(env.IGDB_CLIENT_SECRET)}&grant_type=client_credentials`,
    { method: 'POST' }
  );
  if (!res.ok) throw new Error('Twitch token request failed: ' + res.status);
  const json = await res.json();
  const seconds = Math.max(60, (json.expires_in || 3600) - 3600); // renew an hour early
  igdbToken = { value: json.access_token, expires: Date.now() + seconds * 1000 };
  return igdbToken.value;
}

function igdbSearch(env, title, token) {
  const safe = title.replace(/[\\"]/g, ' ');
  return fetch('https://api.igdb.com/v4/games', {
    method: 'POST',
    headers: {
      'Client-ID': env.IGDB_CLIENT_ID,
      'Authorization': 'Bearer ' + token,
      'Accept': 'application/json',
    },
    body: `search "${safe}"; fields name,aggregated_rating,aggregated_rating_count,rating,rating_count,platforms; limit 20;`,
  });
}

function normTitle(s) {
  return String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

// Are two titles the same game? Used where an exact match isn't found. The old rule (one title starts with, or is
// inside, the other) mixed up numbered games: "Grand Theft Auto V" is inside "Grand Theft Auto VI". Now a title only
// counts as the same game when it is the same words once edition words ("Version", "Remastered", "Deluxe"...) and
// "The" are dropped, or when one is the other's main title before a colon ("Zelda: Link's Awakening" and "Zelda").
// A sequel number or roman numeral is never ignored, so GTA V, GTA VI and GTA IV stay different games.
const TITLE_EDITION_WORDS = new Set(['the', 'version', 'edition', 'remastered', 'remaster', 'remake', 'dx', 'hd', 'deluxe',
  'definitive', 'complete', 'ultimate', 'goty', 'enhanced', 'anniversary', 'special', 'standard', 'digital', 'game', 'of', 'year', 'directors', 'cut']);

function titleWords(s) {
  return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/&/g, ' and ').replace(/['\u2019`]/g, '')
    .replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter(Boolean);
}

function sameGameTitle(a, b) {
  const strip = w => w.filter(x => !TITLE_EDITION_WORDS.has(x)).join('');
  const wa = titleWords(a), wb = titleWords(b);
  if (!wa.length || !wb.length) return false;
  if (wa.join('') === wb.join('')) return true;
  if (strip(wa) && strip(wa) === strip(wb)) return true;
  // the main title before a colon (or " - ") on one side equals the whole other title
  const main = t => String(t || '').split(/\s*[:\u2013\u2014]\s*|\s+-\s+/)[0];
  const ma = strip(titleWords(main(a))), mb = strip(titleWords(main(b)));
  const fa = strip(wa), fb = strip(wb);
  if (/[:\u2013\u2014]|\s-\s/.test(String(a)) && ma && ma === fb) return true;
  if (/[:\u2013\u2014]|\s-\s/.test(String(b)) && mb && mb === fa) return true;
  // the part after the colon, when it is long enough to name the game on its own, equals the other title or its own
  // part after the colon: "999: Nine Hours, Nine Persons, Nine Doors" and "Nine Hours, Nine Persons, Nine Doors"
  const sub = t => String(t || '').split(/\s*[:\u2013\u2014]\s*|\s+-\s+/).slice(1).join(' ');
  const longSub = t => titleWords(sub(t)).length >= 3;
  const sa = strip(titleWords(sub(a))), sb = strip(titleWords(sub(b)));
  if (sa && longSub(a) && (sa === fb || sa === sb)) return true;
  if (sb && longSub(b) && sb === fa) return true;
  return false;
}

// IGDB's platform ids for each console, keyed by the ScreenScraper system ids above (so the same console names work),
// plus PC. A console that isn't here, or a game IGDB doesn't list on it, falls back to the best title match.
const IGDB_PLATFORMS_BY_SS = {
  3: [18, 99], 4: [19, 58], 14: [4], 9: [33], 10: [22], 12: [24], 15: [20], 17: [37], 13: [21], 16: [5], 18: [41],
  225: [130], 296: [508], 1: [29], 2: [64], 21: [35], 20: [78], 19: [30], 22: [32], 23: [23], 57: [7], 58: [8], 59: [9],
  60: [48], 284: [167], 61: [38], 62: [46], 32: [11], 33: [12], 34: [49], 75: [52], 31: [86], 114: [150], 105: [128],
  142: [80], 68: [79], 70: [136], 25: [119], 82: [120], 26: [59], 41: [60], 40: [66], 28: [61], 27: [62], 11: [87],
  29: [50], 45: [57], 46: [123], 48: [68], 115: [67], 113: [27], 116: [53], 106: [51], 211: [166], 102: [70], 104: [133],
  80: [127], 109: [84], 65: [25], 86: [75], 66: [15], 76: [26], 135: [13], 64: [16], 72: [274], 133: [117], 221: [125],
  208: [149], 79: [121], 42: [63], 43: [65], 73: [71], 52: [307], 122: [416],
  // arcade boards (FBNeo and MAME sets): IGDB files these games under Arcade
  6: [52], 7: [52], 8: [52], 53: [52], 56: [52],
};
// Neo Geo games are usually listed under Arcade on IGDB as well as the home console
IGDB_PLATFORMS_BY_SS[142] = [80, 79, 52];
IGDB_PLATFORMS_BY_SS[68] = [79, 52];
const IGDB_PC_NAMES = new Set(['pc', 'windows', 'microsoftwindows', 'pcmicrosoftwindows', 'pcwindows']);

function igdbPlatformIds(system) {
  const k = String(system || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  if (!k) return [];
  if (IGDB_PC_NAMES.has(k)) return [6];
  return IGDB_PLATFORMS_BY_SS[ssSystemId(system)] || [];
}

// Best match for the title that has a usable score: on the asked console first, then any console; within each, an
// exact title first, then close ones (the same game under another edition name, see sameGameTitle) so unrelated
// sequels don't lend their score.
function pickIgdbScores(results, title, platformIds) {
  const want = normTitle(title);
  if (!want || !Array.isArray(results)) return null;
  const exact = results.filter(g => normTitle(g.name) === want);
  const close = results.filter(g => normTitle(g.name) !== want && sameGameTitle(g.name, title));
  const onPlatform = g => (g.platforms || []).some(p => platformIds.includes(Number(p)));
  const order = platformIds && platformIds.length
    ? [...exact.filter(onPlatform), ...close.filter(onPlatform), ...exact, ...close]
    : [...exact, ...close];
  for (const g of order) {
    const critic = g.aggregated_rating > 0 ? Math.round(g.aggregated_rating) : null;
    const user = g.rating > 0 && g.rating_count >= 3 ? Math.round(g.rating) : null; // a couple of votes isn't a score
    if (critic != null || user != null) {
      return {
        name: g.name, critic, user,
        criticCount: critic != null && g.aggregated_rating_count > 0 ? g.aggregated_rating_count : null,
        userCount: user != null ? g.rating_count : null,
      };
    }
  }
  return null;
}

async function handleIgdbScore(request, env, headers) {
  const json = (body, status) => new Response(JSON.stringify(body), {
    status,
    headers: { ...headers, 'Content-Type': 'application/json' },
  });
  const params = new URL(request.url).searchParams;
  const title = (params.get('name') || '').trim();
  const system = (params.get('system') || '').trim();
  if (!title || title.length > 200) return json({ error: 'Missing or invalid name' }, 400);
  if (!env.IGDB_CLIENT_ID || !env.IGDB_CLIENT_SECRET) return json({ error: 'IGDB not configured' }, 503);

  try {
    let res = await igdbSearch(env, title, await getIgdbToken(env, false));
    if (res.status === 401) res = await igdbSearch(env, title, await getIgdbToken(env, true)); // token went stale
    if (!res.ok) return json({ error: 'IGDB request failed', status: res.status }, 502);
    const picked = pickIgdbScores(await res.json(), title, igdbPlatformIds(system));
    return json(picked || { name: null, critic: null, user: null, criticCount: null, userCount: null }, 200);
  } catch (err) {
    return json({ error: 'IGDB lookup failed', detail: String(err) }, 502);
  }
}

// --- IGDB GAME INFO ---
// GET /igdb/info?name=<game title>[&system=<console name>] returns { name, id, alts, beat, summary, cover, modes, releases, series }:
//   summary = IGDB's write-up of the game (or null)
//   alts = other names IGDB knows the game by (regional and alternative titles), for matching ROM files
//   beat = { hastily, normally, completely, count } in seconds, from IGDB's "time to beat" data, or null
//   modes = game modes and views, e.g. ["Single player", "Side view"]
//   releases = the first release in each region, [{ region: 'NA'|'EU'|'JP'|'WW'|…, date: 'YYYY-MM-DD' }]; with a
//              console, that console's releases when IGDB has them
//   series = the other games in its series, [{ name, platform, year }], oldest first
// The last three are for the app's Game Details; each is looked up on its own, so if one fails the rest still come back
// (as an empty list). Answers are kept for a day in this data centre's cache, and games IGDB found are also saved in KV
// for 30 days (see IGDB_KV_PREFIX), so a game anyone has opened loads quickly for everyone.
async function igdbCall(env, path, body) {
  const call = token => fetch('https://api.igdb.com/v4/' + path, {
    method: 'POST',
    headers: {
      'Client-ID': env.IGDB_CLIENT_ID,
      'Authorization': 'Bearer ' + token,
      'Accept': 'application/json',
    },
    body,
  });
  let res = await call(await getIgdbToken(env, false));
  if (res.status === 401) res = await call(await getIgdbToken(env, true)); // token went stale
  return res;
}

// The game whose title (or one of its alternative titles) matches best: exact first, then close ones.
// With a console the app knows, only a game IGDB lists on that console counts, so "RoboCop" for Arcade never gets
// Tiger's RoboCop wristwatch game and its write-up. No match is better than another system's game. A console that
// isn't mapped here is matched on the title alone, as before.
function pickIgdbGame(results, title, platformIds) {
  const want = normTitle(title);
  if (!want || !Array.isArray(results)) return null;
  const pool = platformIds && platformIds.length
    ? results.filter(g => (g.platforms || []).some(p => platformIds.includes(Number(p))))
    : results;
  const names = g => [g.name, ...((g.alternative_names || []).map(a => a.name))].map(normTitle).filter(Boolean);
  const exact = pool.find(g => names(g).includes(want));
  if (exact) return exact;
  return pool.find(g => names(g).some(n => n.length >= 4 && want.length >= 4 && (n.includes(want) || want.includes(n)))) || null;
}

// IGDB has two ways of saying a release's region: the older number, and the newer release_region with a name.
const IGDB_REGION_NUM = { 1: 'EU', 2: 'NA', 3: 'AU', 4: 'NZ', 5: 'JP', 6: 'CN', 7: 'AS', 8: 'WW', 9: 'KR', 10: 'BR' };
const IGDB_REGION_NAME = { europe: 'EU', north_america: 'NA', australia: 'AU', new_zealand: 'NZ', japan: 'JP', china: 'CN',
  asia: 'AS', worldwide: 'WW', korea: 'KR', brazil: 'BR' };

// Tries each field list in turn and returns the first answer IGDB accepts (it refuses a whole request over one
// field name it no longer knows), or null.
async function igdbFirstOk(env, path, bodies) {
  for (const body of bodies) {
    try {
      const res = await igdbCall(env, path, body);
      if (res.ok) return await res.json();
    } catch (e) {}
  }
  return null;
}

// Game modes and views, release dates by region, and the series, for Game Details.
async function igdbExtras(env, gameId, system) {
  const id = Number(gameId);
  const out = { modes: [], releases: [], series: [] };

  let meta = null;
  try {
    const rows = await igdbFirstOk(env, 'games', [
      `fields game_modes.name,player_perspectives.name,collections,franchises; where id = ${id}; limit 1;`,
      `fields game_modes.name,player_perspectives.name,franchises; where id = ${id}; limit 1;`,
    ]);
    meta = rows && rows[0];
    if (meta) {
      out.modes = [...(meta.game_modes || []), ...(meta.player_perspectives || [])].map(x => x && x.name).filter(Boolean).slice(0, 6);
    }
  } catch (e) {}

  try {
    const rows = await igdbFirstOk(env, 'release_dates', [
      `fields date,platform,region,release_region.region; where game = ${id}; limit 100;`,
      `fields date,platform,release_region.region; where game = ${id}; limit 100;`,
      `fields date,platform,region; where game = ${id}; limit 100;`,
    ]);
    if (Array.isArray(rows)) {
      const want = igdbPlatformIds(system);
      const onSystem = want.length ? rows.filter(r => want.includes(Number(r.platform))) : [];
      const pool = onSystem.length ? onSystem : rows;
      const first = {};
      for (const r of pool) {
        if (!(r.date > 0)) continue;
        const rr = r.release_region && typeof r.release_region === 'object' ? r.release_region.region : null;
        const region = (rr && IGDB_REGION_NAME[String(rr).toLowerCase()]) || IGDB_REGION_NUM[Number(r.region)] || null;
        if (!region) continue;
        if (!first[region] || r.date < first[region]) first[region] = r.date;
      }
      out.releases = Object.entries(first).map(([region, t]) => ({ region, date: new Date(t * 1000).toISOString().slice(0, 10) }));
    }
  } catch (e) {}

  try {
    const groups = meta && Array.isArray(meta.collections) && meta.collections.length ? ['collections', meta.collections]
      : meta && Array.isArray(meta.franchises) && meta.franchises.length ? ['franchises', meta.franchises] : null;
    if (groups) {
      const ids = groups[1].map(Number).filter(n => n > 0).slice(0, 3).join(',');
      const rows = await igdbFirstOk(env, 'games', [
        `fields name,first_release_date,platforms.id,platforms.abbreviation,platforms.name,release_dates.date,release_dates.platform,genres.name,cover.image_id; where ${groups[0]} = (${ids}) & id != ${id}; sort first_release_date asc; limit 100;`,
      ]);
      if (Array.isArray(rows)) {
        const want = igdbPlatformIds(system);
        out.series = rows.filter(g => g && g.name).map(g => {
          const plats = g.platforms || [];
          // The console it came out on first (NES for Mike Tyson's Punch-Out!!, not the arcade or a later re-release),
          // unless it is also on the console asked about. Arcade loses a tie, since arcade entries are often the
          // PlayChoice-10 cabinet of a home game.
          const firstOn = {};
          for (const r of g.release_dates || []) {
            if (!r || !r.platform || !r.date) continue;
            if (!(r.platform in firstOn) || r.date < firstOn[r.platform]) firstOn[r.platform] = r.date;
          }
          const isArcade = x => /arcade/i.test(x.name || '');
          const byFirst = plats.slice().sort((a, b) => {
            const da = firstOn[a.id] || Infinity, db = firstOn[b.id] || Infinity;
            if (Math.abs(da - db) > 31 * 86400) return da - db;
            return (isArcade(a) ? 1 : 0) - (isArcade(b) ? 1 : 0) || da - db;
          });
          const p = plats.find(x => want.includes(Number(x.id))) || byFirst[0] || {};
          return {
            id: g.id,
            name: g.name,
            platform: p.abbreviation || p.name || '',   // short, for showing
            platformName: p.name || '',                // full, for adding to the app
            platforms: plats.map(x => x.name).filter(Boolean),
            year: g.first_release_date ? new Date(g.first_release_date * 1000).getUTCFullYear() : null,
            released: g.first_release_date ? new Date(g.first_release_date * 1000).toISOString().slice(0, 10) : null,
            genres: (g.genres || []).map(x => x.name).filter(Boolean),
            cover: g.cover && g.cover.image_id ? `https://images.igdb.com/igdb/image/upload/t_cover_big/${g.cover.image_id}.jpg` : null,
          };
        });
      }
    }
  } catch (e) {}

  return out;
}

async function handleIgdbInfo(request, env, headers, ctx) {
  const json = (body, status) => new Response(JSON.stringify(body), {
    status,
    headers: { ...headers, 'Content-Type': 'application/json' },
  });
  const params = new URL(request.url).searchParams;
  const title = (params.get('name') || '').trim();
  const system = (params.get('system') || '').trim();
  if (!title || title.length > 200) return json({ error: 'Missing or invalid name' }, 400);
  if (!env.IGDB_CLIENT_ID || !env.IGDB_CLIENT_SECRET) return json({ error: 'IGDB not configured' }, 503);

  const sysKey = system.toLowerCase().replace(/[^a-z0-9]/g, '');
  const cacheReq = new Request(`https://igdb-cache.internal/info1?t=${encodeURIComponent(normTitle(title))}&s=${encodeURIComponent(sysKey)}`);
  const answer = (body) => new Response(body, { status: 200, headers: { ...headers, 'Content-Type': 'application/json' } });
  const keep = (body, found) => {
    ctx.waitUntil(caches.default.put(cacheReq, new Response(body, { headers: { 'Cache-Control': 'max-age=86400' } })));
    if (found) ctx.waitUntil(kvSaveCapped(env, kvKey, body, 'igdb', IGDB_KV_DAILY_MAX));
    return answer(body);
  };
  const cached = await caches.default.match(cacheReq);
  if (cached) return answer(cached.body);
  const q = cacheReq.url.slice(cacheReq.url.indexOf('?') + 1);
  const kvKey = IGDB_KV_PREFIX + (q.length <= 400 ? q : 'h' + await sha256Hex(q));
  const saved = await ssKvGet(env, kvKey);
  if (saved) {
    ctx.waitUntil(caches.default.put(cacheReq, new Response(saved, { headers: { 'Cache-Control': 'max-age=86400' } })));
    return answer(saved);
  }

  try {
    const safe = title.replace(/[\\"]/g, ' ');
    const res = await igdbCall(env, 'games', `search "${safe}"; fields name,summary,alternative_names.name,cover.image_id,platforms; limit 20;`);
    if (!res.ok) return json({ error: 'IGDB request failed', status: res.status }, 502);
    const game = pickIgdbGame(await res.json(), title, igdbPlatformIds(system));
    if (!game) return keep(JSON.stringify({ name: null, id: null, alts: [], beat: null, summary: null, cover: null, modes: [], releases: [], series: [] }), false);

    const seen = new Set([normTitle(game.name)]);
    const alts = [];
    for (const a of game.alternative_names || []) {
      const n = normTitle(a.name);
      if (a.name && n && !seen.has(n)) { seen.add(n); alts.push(a.name); }
      if (alts.length >= 15) break;
    }

    let beat = null;
    const tres = await igdbCall(env, 'game_time_to_beats', `fields hastily,normally,completely,count; where game_id = ${Number(game.id)}; limit 1;`);
    if (tres.ok) {
      const t = (await tres.json())[0];
      const pos = n => (typeof n === 'number' && n > 0) ? n : null;
      if (t && (pos(t.normally) || pos(t.completely) || pos(t.hastily))) {
        beat = { hastily: pos(t.hastily), normally: pos(t.normally), completely: pos(t.completely), count: Number(t.count) || 0 };
      }
    }
    const cover = game.cover && game.cover.image_id ? `https://images.igdb.com/igdb/image/upload/t_cover_big/${game.cover.image_id}.jpg` : null;
    let extras = { modes: [], releases: [], series: [] };
    try { extras = await igdbExtras(env, game.id, system); } catch (e) {}
    return keep(JSON.stringify({ name: game.name, id: game.id, alts, beat, summary: game.summary || null, cover, ...extras }), true);
  } catch (err) {
    return json({ error: 'IGDB lookup failed', detail: String(err) }, 502);
  }
}

// --- IGDB GAME SEARCH ---
// GET /igdb/search?q=<title>[&limit=<n>] returns { results: [{ id, name, platforms, genres, released, cover }] }:
// up to 10 games (or limit, at most 50) for the app's "Add a game" search, and for Game Details' "Also on" (which
// needs every entry IGDB has under the same title: a game's versions on different consoles can be separate entries).
//   platforms = platform names, genres = genre names, released = "YYYY-MM-DD" or null,
//   cover = a box art picture address or null.
async function handleIgdbSearch(request, env, headers) {
  const json = (body, status) => new Response(JSON.stringify(body), {
    status,
    headers: { ...headers, 'Content-Type': 'application/json' },
  });
  const sp = new URL(request.url).searchParams;
  const title = (sp.get('q') || '').trim();
  const limit = Math.min(50, Math.max(1, Number(sp.get('limit')) || 10));
  if (!title || title.length > 200) return json({ error: 'Missing or invalid q' }, 400);
  if (!env.IGDB_CLIENT_ID || !env.IGDB_CLIENT_SECRET) return json({ error: 'IGDB not configured' }, 503);

  try {
    const safe = title.replace(/[\\"]/g, ' ');
    const res = await igdbCall(env, 'games',
      `search "${safe}"; fields name,first_release_date,platforms.name,genres.name,cover.image_id; limit ${limit};`);
    if (!res.ok) return json({ error: 'IGDB request failed', status: res.status }, 502);
    const results = (await res.json()).map(g => ({
      id: g.id,
      name: g.name,
      platforms: (g.platforms || []).map(p => p.name).filter(Boolean),
      genres: (g.genres || []).map(x => x.name).filter(Boolean),
      released: g.first_release_date ? new Date(g.first_release_date * 1000).toISOString().slice(0, 10) : null,
      cover: g.cover && g.cover.image_id ? `https://images.igdb.com/igdb/image/upload/t_cover_big/${g.cover.image_id}.jpg` : null,
    }));
    return json({ results }, 200);
  } catch (err) {
    return json({ error: 'IGDB lookup failed', detail: String(err) }, 502);
  }
}

// --- SCREENSCRAPER ---
// The apps never see your ScreenScraper login: they ask this Worker, and it asks ScreenScraper.
//   GET /ss/info?title=<title>&system=<console name or folder>[&file=<rom file name>]
//       -> { found, id, name, synopsis, genre, released, players, rating, developer, publisher,
//            box, screenshot, wheel, fanart }   (the four pictures are addresses on this Worker)
//   GET /ss/media?j=<game id>&s=<system id>&m=<media name>[&w=<max width>]   -> the picture itself
//   GET /ss/systems                                                          -> ScreenScraper's own system list (to check ids)
// Answers are kept in Cloudflare's cache (a month for a found game, a day for a miss), so a game is only
// asked of ScreenScraper once however many people open it.

const SS_API = 'https://api.screenscraper.fr/api2';

// ScreenScraper system ids, by the console names RetroAchievements uses and the folder names ES-DE uses
// (lower case, letters and digits only). A console that isn't here is searched without a system.
// Check any id with /ss/systems.
const SS_SYSTEMS = {
  1: ['genesis', 'megadrive', 'genesismegadrive', 'segagenesis', 'segamegadrive', 'genesiswide', 'megadrivejp'],
  2: ['mastersystem', 'segamastersystem', 'sms'],
  3: ['nes', 'nesfamicom', 'famicom', 'nintendoentertainmentsystem'],
  4: ['snes', 'snessuperfamicom', 'sfc', 'superfamicom', 'supernintendo', 'snesna'],
  9: ['gb', 'gameboy', 'nintendogameboy'],
  10: ['gbc', 'gameboycolor'],
  11: ['virtualboy', 'vb'],
  12: ['gba', 'gameboyadvance'],
  13: ['gc', 'gamecube', 'nintendogamecube', 'ngc'],
  14: ['n64', 'nintendo64'],
  15: ['nds', 'nintendods', 'ds', 'nintendodsi', 'dsi'],
  16: ['wii', 'nintendowii'],
  17: ['3ds', 'nintendo3ds', 'n3ds'],
  18: ['wiiu', 'nintendowiiu'],
  19: ['sega32x', '32x', 'sega32'],
  20: ['segacd', 'megacd', 'segamegacd'],
  21: ['gamegear', 'gg', 'segagamegear'],
  22: ['saturn', 'segasaturn', 'saturnjp'],
  23: ['dreamcast', 'segadreamcast', 'dc'],
  26: ['atari2600', '2600'],
  27: ['atarijaguar', 'jaguar'],
  28: ['atarilynx', 'lynx'],
  29: ['3do', '3dointeractivemultiplayer'],
  31: ['pcengine', 'pcenginetg16', 'tg16', 'turbografx16', 'pcengineturbografx16', 'pcenginetruegrafx16'],
  32: ['xbox', 'microsoftxbox'],
  33: ['xbox360', 'microsoftxbox360'],
  41: ['atari7800', '7800'],
  45: ['wonderswan', 'ws'],
  46: ['wonderswancolor', 'wsc'],
  57: ['psx', 'ps1', 'playstation', 'sonyplaystation'],
  58: ['ps2', 'playstation2', 'sonyplaystation2'],
  59: ['ps3', 'playstation3', 'sonyplaystation3'],
  61: ['psp', 'playstationportable', 'sonyplaystationportable'],
  62: ['psvita', 'vita', 'playstationvita'],
  75: ['arcade', 'mame', 'fbneo', 'fba', 'mame2003', 'mame2000', 'mame2010', 'mame2015', 'mame2016'],
  6: ['cps1', 'capcomplaysystem'],
  7: ['cps2', 'capcomplaysystem2'],
  8: ['cps3', 'capcomplaysystem3'],
  82: ['ngpc', 'neogeopocketcolor'],
  114: ['pcenginecd', 'tg16cd', 'turbografxcd', 'pcenginecdrom2', 'pcenginecdturbografxcd', 'turbografxcdrom'],
  142: ['neogeo'],
  225: ['switch', 'nintendoswitch', 'nsw'],
  25: ['neogeopocket', 'ngp'],
  30: ['ngage'],
  34: ['xboxone'],
  40: ['atari5200', '5200'],
  42: ['atarist', 'ataristste'],
  43: ['atari800', 'atari8bit', 'atari5200computer'],
  48: ['colecovision', 'coleco'],
  52: ['gameandwatch', 'gamewatch'],
  53: ['atomiswave'],
  56: ['naomi'],
  60: ['ps4', 'playstation4'],
  64: ['amiga'],
  65: ['amstradcpc', 'cpc'],
  66: ['c64', 'commodore64', 'commodorec64128max', 'commodorec64'],
  68: ['neogeomvs'],
  70: ['neogeocd'],
  72: ['pcfx'],
  73: ['vic20', 'commodorevic20'],
  76: ['zxspectrum', 'zxs'],
  77: ['zx81'],
  79: ['x68000', 'sharpx68000'],
  80: ['channelf', 'fairchildchannelf'],
  86: ['apple2', 'appleii'],
  90: ['megaduck'],
  102: ['vectrex'],
  104: ['videopac', 'odyssey2', 'magnavoxodyssey2'],
  105: ['supergrafx', 'pcenginesupergrafx'],
  106: ['fds', 'famicomdisksystem', 'famicomdisk'],
  109: ['sg1000', 'sg1000segasg1000'],
  113: ['msx'],
  115: ['intellivision'],
  116: ['msx2'],
  117: ['msx2plus'],
  120: ['vsmile'],
  121: ['gamecom'],
  122: ['n64dd', 'nintendo64dd'],
  130: ['amigacd32', 'cd32'],
  133: ['cdi', 'philipscdi'],
  135: ['dos', 'pcdos', 'msdos'],
  138: ['windows', 'pc', 'pcwindows', 'pcmicrosoftwindows', 'microsoftwindows'],
  171: ['jaguarcd', 'atarijaguarcd'],
  205: ['ti994a', 'ti99'],
  207: ['supervision', 'watarasupervision'],
  208: ['pc98', 'pc9801'],
  211: ['pokemonmini'],
  221: ['pc88', 'pc8801'],
  250: ['segapico', 'pico'],
  253: ['fmtowns'],
  266: ['gamate'],
  284: ['ps5', 'playstation5'],
  296: ['switch2', 'nintendoswitch2'],
};
const SS_SYSTEM_BY_NAME = (() => {
  const m = {};
  for (const [id, names] of Object.entries(SS_SYSTEMS)) for (const n of names) m[n] = Number(id);
  return m;
})();

function ssSystemId(system) {
  const k = String(system || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
  if (!k) return 0;
  if (SS_SYSTEM_BY_NAME[k]) return SS_SYSTEM_BY_NAME[k];
  return 0;
}

// ScreenScraper files arcade games under several systems (Arcade, CPS1/2/3, Neo Geo, Naomi...), and an FBNeo or MAME
// folder holds all of them, so for an arcade ROM any of these counts as the right system.
const SS_ARCADE_FAMILY = new Set([75, 6, 7, 8, 142, 68, 53, 56]);
const ssSameSystem = (a, b) => a === b || (SS_ARCADE_FAMILY.has(a) && SS_ARCADE_FAMILY.has(b));

// Many arcade games sit under a maker's own system on ScreenScraper (RoboCop is under "Data East Classics"), each one
// a child of Arcade (75). Those ids come from ScreenScraper's system list, saved for a month.
let ssArcadeSet = null;
async function ssArcadeIds(env, ctx) {
  if (ssArcadeSet) return ssArcadeSet;
  const key = new Request('https://ss-cache.internal/arcade-ids');
  const hit = await caches.default.match(key);
  if (hit) { try { ssArcadeSet = new Set(await hit.json()); return ssArcadeSet; } catch (e) { /* fetch it again */ } }
  const ids = new Set(SS_ARCADE_FAMILY);
  try {
    const r = await fetch(`${SS_API}/systemesListe.php?${ssAuth(env)}`);
    const list = ((JSON.parse(await r.text()).response || {}).systemes) || [];
    for (const s of list) if (Number(s.id) === 75 || Number(s.parentid) === 75) ids.add(Number(s.id));
    if (list.length) {
      ssArcadeSet = ids;
      ctx.waitUntil(caches.default.put(key, new Response(JSON.stringify([...ids]), { headers: { 'Cache-Control': 'max-age=2592000' } })));
    }
  } catch (e) { /* the known arcade systems still count */ }
  return ids;
}
// ScreenScraper's placeholder entries ("ZZZ(notgame):...") are never the game.
const ssNotGame = g => (g.noms || []).some(n => /^zzz\(notgame\)/i.test(String(n.text || '')));

// ScreenScraper answers a wrong or unknown login with plain text starting "Erreur de login".
const ssLoginRefused = text => /^\s*Erreur de login/i.test(String(text || ''));

function ssAuth(env) {
  const p = new URLSearchParams({
    devid: String(env.SS_DEV_ID).trim(),
    devpassword: String(env.SS_DEV_PASSWORD).trim(),
    softname: String(env.SS_SOFTNAME || 'GameLogTracker').trim(),
    output: 'json',
  });
  if (env.SS_USER_ID && env.SS_USER_PASSWORD) { p.set('ssid', String(env.SS_USER_ID).trim()); p.set('sspassword', String(env.SS_USER_PASSWORD).trim()); }
  return p;
}

// GET /ss/check shows what the Worker received, without revealing any value: whether each is set, how long it is, and
// whether it has a space or quote at an end. Delete this route once ScreenScraper works.
function handleSsCheck(env, headers) {
  const f = v => {
    if (v === undefined || v === null) return { set: false };
    const t = String(v);
    return { set: true, length: t.length, spaceAtEnd: t !== t.trim(), hasQuote: /["']/.test(t), hasDot: undefined };
  };
  const body = {
    SS_DEV_ID: f(env.SS_DEV_ID),
    SS_DEV_PASSWORD: f(env.SS_DEV_PASSWORD),
    SS_SOFTNAME: f(env.SS_SOFTNAME),
    SS_USER_ID: f(env.SS_USER_ID),
    SS_USER_PASSWORD: f(env.SS_USER_PASSWORD),
    note: 'SS_USER_ID and SS_USER_PASSWORD are sent too when both are set; a wrong pair there can also give a login error.',
  };
  return new Response(JSON.stringify(body, null, 1), { headers: { ...headers, 'Content-Type': 'application/json' } });
}

// ScreenScraper stops answering (HTTP 429/430/431, closed servers) when a quota is used up. Remember that for a
// while, so the apps get a quick "try later" instead of each request spending more of the quota.
const SS_PAUSE_KEY = 'https://ss-cache.internal/pause';
async function ssPaused() {
  return !!(await caches.default.match(new Request(SS_PAUSE_KEY)));
}
async function ssPause(seconds) {
  await caches.default.put(new Request(SS_PAUSE_KEY), new Response('1', { headers: { 'Cache-Control': 'max-age=' + seconds } }));
}

function ssPick(list, regions) {
  for (const r of regions) {
    const hit = list.find(x => (x.region || '') === r);
    if (hit) return hit;
  }
  return list[0] || null;
}

function ssText(list, langs) {
  if (!Array.isArray(list)) return '';
  for (const l of langs) {
    const hit = list.find(x => (x.langue || x.region || '') === l && x.text);
    if (hit) return hit.text;
  }
  const any = list.find(x => x.text);
  return any ? any.text : '';
}

// The best of the games a search found: the same title, then the first one.
function ssBestGame(games, title) {
  const want = normTitle(title);
  const named = g => ssText(g.noms, ['us', 'wor', 'eu', 'ss', 'jp']);
  const exact = games.find(g => (g.noms || []).some(n => normTitle(n.text) === want));
  if (exact) return exact;
  // not the same words: only an edition or main-title match counts (never a different sequel number)
  return games.find(g => (g.noms || []).some(n => sameGameTitle(n.text, title))) || null;
}

function ssMediaName(medias, type, regions) {
  const list = (medias || []).filter(m => m.type === type && m.url);
  const m = ssPick(list, regions);
  if (!m) return null;
  return m.region ? `${m.type}(${m.region})` : m.type;
}

async function handleSsInfo(request, env, headers, ctx) {
  const json = (body, status, maxAge) => new Response(JSON.stringify(body), {
    status,
    headers: { ...headers, 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=' + (maxAge || 0) },
  });
  if (!env.SS_DEV_ID || !env.SS_DEV_PASSWORD) return json({ error: 'ScreenScraper not configured' }, 503);
  const u = new URL(request.url);
  const title = (u.searchParams.get('title') || '').trim();
  const system = (u.searchParams.get('system') || '').trim();
  const file = (u.searchParams.get('file') || '').trim();
  if (!title || title.length > 200) return json({ error: 'Missing or invalid title' }, 400);
  const sysId = ssSystemId(system);
  // A console the Worker doesn't know (Android, iOS...): ScreenScraper would be asked by title alone, which is slow and
  // can answer with the game on another console, so it's "not found" straight away and the apps use IGDB instead.
  if (!sysId) return json({ found: false }, 200, 86400);

  const key = new Request(`https://ss-cache.internal/info7?t=${encodeURIComponent(normTitle(title))}&s=${sysId}${file && sysId ? '&f=' + encodeURIComponent(file.toLowerCase()) : ''}`);
  const cached = await caches.default.match(key);
  if (cached) return new Response(cached.body, { status: 200, headers: { ...headers, 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=86400' } });
  // Not in this data centre's cache: a game anyone has looked up before is in KV, which every data centre can read.
  const kvKey = await ssKvKey(key.url);
  const saved = sysId ? await ssKvGet(env, kvKey) : null;
  if (saved) {
    // kept here for a day only, so a game doesn't outlive its 30 days in KV by another month in this cache
    ctx.waitUntil(caches.default.put(key, new Response(saved, { headers: { 'Cache-Control': 'max-age=86400' } })));
    return new Response(saved, { status: 200, headers: { ...headers, 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=86400' } });
  }
  if (await ssPaused()) return json({ error: 'ScreenScraper is busy, try later' }, 503, 300);

  try {
    // for an arcade folder, any arcade system counts (CPS1, Neo Geo, Data East Classics...)
    const arcadeIds = SS_ARCADE_FAMILY.has(sysId) ? await ssArcadeIds(env, ctx) : null;
    const sameSys = s => !!s && (Number(s.id) === sysId || (!!arcadeIds && (arcadeIds.has(Number(s.id)) || Number(s.parentid) === 75)));
    let game = null;
    let unsure = false; // ScreenScraper failed rather than saying "not found": then nothing is cached
    if (file && sysId) {
      // the ROM's own file name is the closest thing to what ScreenScraper matches on
      const p = ssAuth(env); p.set('systemeid', sysId); p.set('romtype', 'rom'); p.set('romnom', file);
      const r = await fetch(`${SS_API}/jeuInfos.php?${p}`, { headers: { 'Accept': 'application/json' } });
      if ([429, 430, 431, 423, 401, 403].includes(r.status)) { await ssPause(r.status === 430 ? 3600 : 600); return json({ error: 'ScreenScraper limit', status: r.status }, 503, 300); }
      const t1 = await r.text();
      if (ssLoginRefused(t1)) { await ssPause(600); return json({ error: 'ScreenScraper refused the login (check SS_DEV_ID, SS_DEV_PASSWORD and SS_SOFTNAME)' }, 503, 60); }
      if (!r.ok && r.status !== 404) unsure = true; // 404 is ScreenScraper's real "no such game"
      if (r.ok) {
        try { game = (JSON.parse(t1).response || {}).jeu || null; } catch (e) { game = null; unsure = true; }
        if (game && game.systeme && game.systeme.id && !sameSys(game.systeme)) game = null;
      }
    }
    // A PC game ScreenScraper doesn't have under Windows is looked for under DOS too (older PC games are often only
    // listed there). Both are PC, so it's still the game's own platform.
    const searchIds = sysId === 138 ? [138, 135] : [sysId];
    for (const searchId of searchIds) {
      if (game) break;
      const onThis = s => (searchId === sysId ? sameSys(s) : !!s && Number(s.id) === searchId);
      const p = ssAuth(env); p.set('recherche', title);
      if (searchId) p.set('systemeid', searchId);
      const r = await fetch(`${SS_API}/jeuRecherche.php?${p}`, { headers: { 'Accept': 'application/json' } });
      if ([429, 430, 431, 423, 401, 403].includes(r.status)) { await ssPause(r.status === 430 ? 3600 : 600); return json({ error: 'ScreenScraper limit', status: r.status }, 503, 300); }
      const t2 = await r.text();
      if (ssLoginRefused(t2)) { await ssPause(600); return json({ error: 'ScreenScraper refused the login (check SS_DEV_ID, SS_DEV_PASSWORD and SS_SOFTNAME)' }, 503, 60); }
      if (!r.ok && r.status !== 404) unsure = true;
      if (r.ok) {
        let games = [];
        try { games = ((JSON.parse(t2).response || {}).jeux || []).filter(g => g && g.id); } catch (e) { games = []; unsure = true; }
        // A search can return the same title on other systems (Dr. Mario on Game Boy as well as NES), so with a known
        // system only that system's entries count. No match is better than another system's box.
        games = games.filter(g => !ssNotGame(g));
        const onSystem = games.filter(g => g.systeme && g.systeme.id);
        const pool = sysId && onSystem.length ? onSystem.filter(g => onThis(g.systeme)) : games;
        game = ssBestGame(pool, title);
      }
    }

    // a failed lookup is tried again next time instead of being saved as "not found" for a day
    if (!game && unsure) return json({ error: 'ScreenScraper lookup failed, try later' }, 503, 60);
    let out = { found: false };
    if (game) {
      const regions = ['wor', 'us', 'eu', 'ss', 'jp'];
      const sid = Number((game.systeme || {}).id) || sysId || 0; // the game's own system: an arcade ROM can be CPS1 or Neo Geo
      const media = (type, w) => {
        const m = ssMediaName(game.medias, type, regions);
        return m ? `${u.origin}/ss/media?j=${encodeURIComponent(game.id)}&s=${sid}&m=${encodeURIComponent(m)}${w ? '&w=' + w : ''}` : null;
      };
      const rate = Number((game.note || {}).text);
      // every regional front cover, for the app's box art picker (no extra ScreenScraper call: the list is already here)
      const regionNames = { wor: 'World', us: 'USA', eu: 'Europe', jp: 'Japan', ss: 'ScreenScraper', fr: 'France', de: 'Germany', uk: 'UK', br: 'Brazil', kr: 'Korea', au: 'Australia', asi: 'Asia', cn: 'China' };
      const seenBox = new Set();
      const boxes = [];
      for (const m of (game.medias || [])) {
        if (m.type !== 'box-2D' || !m.url) continue;
        const rg = String(m.region || '');
        if (seenBox.has(rg)) continue;
        seenBox.add(rg);
        boxes.push({
          region: rg,
          label: regionNames[rg] || (rg ? rg.toUpperCase() : 'Box art'),
          url: `${u.origin}/ss/media?j=${encodeURIComponent(game.id)}&s=${sid}&m=${encodeURIComponent(rg ? `box-2D(${rg})` : 'box-2D')}&w=600`,
        });
        if (boxes.length >= 8) break;
      }
      // a picture of the cartridge or disc for each region, for the app's Cart view (it picks the US one first)
      const seenCart = new Set();
      const carts = [];
      for (const m of (game.medias || [])) {
        if (m.type !== 'support-2D' || !m.url) continue;
        const rg = String(m.region || '');
        if (seenCart.has(rg)) continue;
        seenCart.add(rg);
        carts.push({
          region: rg,
          url: `${u.origin}/ss/media?j=${encodeURIComponent(game.id)}&s=${sid}&m=${encodeURIComponent(rg ? `support-2D(${rg})` : 'support-2D')}&w=800`,
        });
        if (carts.length >= 8) break;
      }
      out = {
        found: true,
        id: Number(game.id),
        name: ssText(game.noms, regions),
        synopsis: ssText(game.synopsis, ['en']),
        genre: ssText(((game.genres || [])[0] || {}).noms, ['en']),
        released: ssText(game.dates, regions),
        players: (game.joueurs || {}).text || '',
        rating: rate > 0 ? Math.round(rate / 20 * 100) : null,
        developer: (game.developpeur || {}).text || '',
        publisher: (game.editeur || {}).text || '',
        box: media('box-2D', 600),
        boxes,
        carts,
        screenshot: media('ss', 640),
        wheel: media('wheel', 600),
        fanart: media('fanart', 1920),
      };
    }
    const body = JSON.stringify(out);
    ctx.waitUntil(caches.default.put(key, new Response(body, { headers: { 'Cache-Control': 'max-age=' + (out.found ? 2592000 : 86400) } })));
    // Only games it found ("not found" isn't kept), and only with a console the Worker knows: without one, ScreenScraper
    // answers with the title on any console, which mustn't be shared as this console's game.
    if (out.found && sysId) ctx.waitUntil(ssKvSave(env, kvKey, body));
    return json(out, 200, out.found ? 86400 : 3600);
  } catch (err) {
    return json({ error: 'ScreenScraper lookup failed', detail: String(err) }, 502);
  }
}

async function handleSsMedia(request, env, headers, ctx) {
  const err = (msg, status) => new Response(JSON.stringify({ error: msg }), { status, headers: { ...headers, 'Content-Type': 'application/json' } });
  if (!env.SS_DEV_ID || !env.SS_DEV_PASSWORD) return err('ScreenScraper not configured', 503);
  const u = new URL(request.url);
  const j = u.searchParams.get('j') || '', s = u.searchParams.get('s') || '', m = u.searchParams.get('m') || '';
  const w = Math.min(2000, Math.max(0, Number(u.searchParams.get('w')) || 0));
  if (!/^\d{1,9}$/.test(j) || !/^\d{1,4}$/.test(s) || !/^(box-2D|box-3D|support-2D|ss|sstitle|wheel|fanart|marquee|mixrbv1|mixrbv2)(\([a-z]{2,3}\))?$/i.test(m)) {
    return err('Bad media request', 400);
  }
  const key = new Request(`https://ss-cache.internal/media?j=${j}&s=${s}&m=${encodeURIComponent(m)}&w=${w}`);
  const cached = await caches.default.match(key);
  const send = (body, type) => new Response(body, { status: 200, headers: {
    ...headers, 'Content-Type': type, 'Cache-Control': 'public, max-age=2592000', 'Cross-Origin-Resource-Policy': 'cross-origin' } });
  if (cached) return send(cached.body, cached.headers.get('Content-Type') || 'image/png');
  if (await ssPaused()) return err('ScreenScraper is busy, try later', 503);

  try {
    const p = ssAuth(env); p.delete('output');
    if (Number(s)) p.set('systemeid', s);
    p.set('jeuid', j); p.set('media', m);
    if (w) p.set('maxwidth', String(w));
    const r = await fetch(`${SS_API}/mediaJeu.php?${p}`);
    if ([429, 430, 431, 423, 401, 403].includes(r.status)) { await ssPause(r.status === 430 ? 3600 : 600); return err('ScreenScraper limit', 503); }
    const type = r.headers.get('Content-Type') || '';
    if (!/^image\//i.test(type)) {
      const t3 = await r.text();
      if (ssLoginRefused(t3)) { await ssPause(600); return err('ScreenScraper refused the login', 503); }
    }
    if (!r.ok || !/^image\//i.test(type)) return err('No picture', 404); // ScreenScraper answers a missing media with plain text
    const bytes = await r.arrayBuffer();
    ctx.waitUntil(caches.default.put(key, new Response(bytes, { headers: { 'Content-Type': type, 'Cache-Control': 'max-age=2592000' } })));
    return send(bytes, type);
  } catch (e) {
    return err('ScreenScraper picture failed', 502);
  }
}

// --- SCREENSCRAPER MANUALS ---
// The app's second manual source, after Games Database:
//   GET /ss/manual/find?title=<title>&system=<console name or folder>[&file=<rom file name>]  -> { found, manuals: [{ region, path }] }
//   GET /ss/manual?j=<game id>&s=<system id>&m=manuel(<region>)        -> the PDF itself
// find reuses /ss/info to get the game (usually already cached or in KV), then asks ScreenScraper once for that game's
// media list, which /ss/info doesn't keep. Only asked when someone taps Download manual, and remembered for a month.
const SS_MANUAL_REGIONS = ['us', 'wor', 'eu', 'uk', 'ss', 'jp'];
const SS_MANUAL_MAX_BYTES = 60 * 1024 * 1024;

async function handleSsManualFind(request, env, headers, ctx) {
  const json = (body, status, maxAge) => new Response(JSON.stringify(body), {
    status,
    headers: { ...headers, 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=' + (maxAge || 0) },
  });
  if (!env.SS_DEV_ID || !env.SS_DEV_PASSWORD) return json({ error: 'ScreenScraper not configured' }, 503);
  const u = new URL(request.url);
  const title = (u.searchParams.get('title') || '').trim();
  const system = (u.searchParams.get('system') || '').trim();
  const file = (u.searchParams.get('file') || '').trim().slice(0, 255);
  if (!title || title.length > 200) return json({ error: 'Missing or invalid title' }, 400);
  const sysId = ssSystemId(system);
  if (!sysId) return json({ found: false, manuals: [] }, 200, 86400);

  const key = new Request(`https://ss-cache.internal/manual2?t=${encodeURIComponent(normTitle(title))}&s=${sysId}${file ? '&f=' + encodeURIComponent(file.toLowerCase()) : ''}`);
  const cached = await caches.default.match(key);
  if (cached) return new Response(cached.body, { status: 200, headers: { ...headers, 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=86400' } });

  // the game itself, the same way /ss/info finds it
  const infoUrl = new URL('/ss/info', u.origin);
  infoUrl.searchParams.set('title', title);
  infoUrl.searchParams.set('system', system);
  if (file) infoUrl.searchParams.set('file', file); // the ROM's file name matches more exactly than the title
  const infoRes = await handleSsInfo(new Request(infoUrl.toString(), { headers: request.headers }), env, headers, ctx);
  if (!infoRes.ok) return json({ error: 'ScreenScraper lookup failed, try later' }, 503, 60);
  const info = await infoRes.json();
  if (!info.found || !info.id) {
    const none = JSON.stringify({ found: false, manuals: [] });
    ctx.waitUntil(caches.default.put(key, new Response(none, { headers: { 'Cache-Control': 'max-age=86400' } })));
    return json({ found: false, manuals: [] }, 200, 3600);
  }
  if (await ssPaused()) return json({ error: 'ScreenScraper is busy, try later' }, 503, 300);

  try {
    const p = ssAuth(env); p.set('gameid', String(info.id)); p.set('systemeid', String(sysId));
    const r = await fetch(`${SS_API}/jeuInfos.php?${p}`, { headers: { 'Accept': 'application/json' } });
    if ([429, 430, 431, 423, 401, 403].includes(r.status)) { await ssPause(r.status === 430 ? 3600 : 600); return json({ error: 'ScreenScraper limit', status: r.status }, 503, 300); }
    const t = await r.text();
    if (ssLoginRefused(t)) { await ssPause(600); return json({ error: 'ScreenScraper refused the login' }, 503, 60); }
    if (!r.ok) return json({ error: 'ScreenScraper lookup failed, try later' }, 503, 60);
    let game = null;
    try { game = (JSON.parse(t).response || {}).jeu || null; } catch (e) { game = null; }
    if (!game) return json({ error: 'ScreenScraper lookup failed, try later' }, 503, 60);
    const sid = Number((game.systeme || {}).id) || sysId;

    // one manual per region, US first, then World, Europe and the rest
    const seen = new Set();
    const list = [];
    for (const m of (game.medias || [])) {
      if (m.type !== 'manuel' || !m.url) continue;
      if (m.format && String(m.format).toLowerCase() !== 'pdf') continue;
      const rg = String(m.region || '');
      if (seen.has(rg)) continue;
      seen.add(rg);
      list.push({ region: rg, path: `${game.id}:${sid}:${rg ? `manuel(${rg})` : 'manuel'}` });
    }
    const rank = rg => { const i = SS_MANUAL_REGIONS.indexOf(rg); return i < 0 ? SS_MANUAL_REGIONS.length : i; };
    list.sort((a, b) => rank(a.region) - rank(b.region));
    const out = { found: list.length > 0, manuals: list.slice(0, 6) };
    const body = JSON.stringify(out);
    ctx.waitUntil(caches.default.put(key, new Response(body, { headers: { 'Cache-Control': 'max-age=' + (out.found ? 2592000 : 604800) } })));
    return json(out, 200, 86400);
  } catch (err) {
    return json({ error: 'ScreenScraper lookup failed', detail: String(err) }, 502);
  }
}

async function handleSsManual(request, env, headers, ctx) {
  const err = (msg, status) => new Response(JSON.stringify({ error: msg }), { status, headers: { ...headers, 'Content-Type': 'application/json' } });
  if (!env.SS_DEV_ID || !env.SS_DEV_PASSWORD) return err('ScreenScraper not configured', 503);
  const u = new URL(request.url);
  const j = u.searchParams.get('j') || '', s = u.searchParams.get('s') || '', m = u.searchParams.get('m') || '';
  if (!/^\d{1,9}$/.test(j) || !/^\d{1,4}$/.test(s) || !/^manuel(\([a-z]{2,3}\))?$/i.test(m)) return err('Bad manual request', 400);

  const key = new Request(`https://ss-cache.internal/manual-pdf?j=${j}&s=${s}&m=${encodeURIComponent(m)}`);
  const send = (body, len) => new Response(body, { status: 200, headers: {
    ...headers, 'Content-Type': 'application/pdf', 'Cache-Control': 'public, max-age=2592000',
    'Access-Control-Expose-Headers': 'Content-Length', ...(len ? { 'Content-Length': String(len) } : {}) } });
  const cached = await caches.default.match(key);
  if (cached) return send(cached.body, cached.headers.get('Content-Length'));
  if (await ssPaused()) return err('ScreenScraper is busy, try later', 503);

  try {
    const p = ssAuth(env); p.delete('output');
    p.set('systemeid', s); p.set('jeuid', j); p.set('media', m);
    const r = await fetch(`${SS_API}/mediaManuelJeu.php?${p}`);
    if ([429, 430, 431, 423, 401, 403].includes(r.status)) { await ssPause(r.status === 430 ? 3600 : 600); return err('ScreenScraper limit', 503); }
    const type = r.headers.get('Content-Type') || '';
    if (!r.ok || /^text\//i.test(type)) {
      const t = await r.text().catch(() => '');
      if (ssLoginRefused(t)) { await ssPause(600); return err('ScreenScraper refused the login', 503); }
      return err('No manual', 404); // ScreenScraper answers a missing manual with plain text
    }
    const bytes = await r.arrayBuffer();
    if (bytes.byteLength > SS_MANUAL_MAX_BYTES) return err('Manual is too large', 413);
    const head = new TextDecoder().decode(new Uint8Array(bytes.slice(0, 5)));
    if (head !== '%PDF-') return err('No manual', 404);
    ctx.waitUntil(caches.default.put(key, new Response(bytes, { headers: { 'Content-Type': 'application/pdf', 'Content-Length': String(bytes.byteLength), 'Cache-Control': 'max-age=2592000' } })));
    return send(bytes, bytes.byteLength);
  } catch (e) {
    return err('ScreenScraper manual failed', 502);
  }
}

// ScreenScraper's own list of systems (id and name), for checking the ids in SS_SYSTEMS above.
async function handleSsSystems(request, env, headers) {
  if (!env.SS_DEV_ID || !env.SS_DEV_PASSWORD) return new Response(JSON.stringify({ error: 'ScreenScraper not configured' }), { status: 503, headers: { ...headers, 'Content-Type': 'application/json' } });
  try {
    const r = await fetch(`${SS_API}/systemesListe.php?${ssAuth(env)}`);
    const text = await r.text();
    if (ssLoginRefused(text)) return new Response(JSON.stringify({ error: 'ScreenScraper refused the login (check SS_DEV_ID, SS_DEV_PASSWORD and SS_SOFTNAME)', answer: text.slice(0, 200) }), { status: 401, headers: { ...headers, 'Content-Type': 'application/json' } });
    const data = JSON.parse(text);
    const list = ((data.response || {}).systemes || []).map(x => ({ id: x.id, name: ((x.noms || {}).nom_eu || (x.noms || {}).nom_us || (x.noms || {}).nom_recalbox || '') }));
    return new Response(JSON.stringify(list), { headers: { ...headers, 'Content-Type': 'application/json' } });
  } catch (e) {
    return new Response(JSON.stringify({ error: 'ScreenScraper lookup failed', detail: String(e) }), { status: 502, headers: { ...headers, 'Content-Type': 'application/json' } });
  }
}

// --- STEAM REVIEW SCORES ---
// GET /steam/score?name=<game title> returns { found, name, appid, positive, total }: how many Steam players
// recommend the game out of all who reviewed it (every language and every way of buying it). Steam's store search
// finds the game, then its review service gives the totals; neither needs a key. Answers are kept in Cloudflare's
// cache (a week for a found game, a day for a miss), so a game is only asked of Steam once a week.
async function handleSteamScore(request, env, headers, ctx) {
  const json = (body, status) => new Response(JSON.stringify(body), {
    status,
    headers: { ...headers, 'Content-Type': 'application/json' },
  });
  const title = (new URL(request.url).searchParams.get('name') || '').trim();
  if (!title || title.length > 200) return json({ error: 'Missing or invalid name' }, 400);

  const key = new Request(`https://steam-cache.internal/score1?t=${encodeURIComponent(normTitle(title))}`);
  const cached = await caches.default.match(key);
  if (cached) return new Response(cached.body, { status: 200, headers: { ...headers, 'Content-Type': 'application/json' } });

  try {
    const sr = await fetch(`https://store.steampowered.com/api/storesearch/?term=${encodeURIComponent(title)}&l=english&cc=US`,
      { headers: { 'Accept': 'application/json' } });
    if (!sr.ok) return json({ error: 'Steam search failed', status: sr.status }, 502);
    const items = ((await sr.json()).items || []).filter(x => x && x.id && x.name && (!x.type || x.type === 'app'));
    const want = normTitle(title);
    const app = items.find(x => normTitle(x.name) === want) || items.find(x => sameGameTitle(x.name, title)) || null;

    let out = { found: false };
    if (app) {
      const input = { appid: Number(app.id), languages: ['all'], purchase_type: 1, review_type: 0, num_per_page: 1 };
      const rr = await fetch(`https://api.steampowered.com/IUserReviewsService/GetAppReviews/v1/?input_json=${encodeURIComponent(JSON.stringify(input))}`,
        { headers: { 'Accept': 'application/json' } });
      if (!rr.ok) return json({ error: 'Steam reviews failed', status: rr.status }, 502);
      const body = await rr.json();
      const q = (body.response || body).query_summary || {};
      const positive = Number(q.total_positive), total = Number(q.total_reviews);
      if (total > 0 && positive >= 0 && positive <= total) {
        out = { found: true, name: app.name, appid: Number(app.id), positive, total };
      }
    }
    const text = JSON.stringify(out);
    ctx.waitUntil(caches.default.put(key, new Response(text, { headers: { 'Cache-Control': 'max-age=' + (out.found ? 604800 : 86400) } })));
    return json(out, 200);
  } catch (err) {
    return json({ error: 'Steam lookup failed', detail: String(err) }, 502);
  }
}

export default {
  // Two Cron Triggers: the daily club pre-loading, and the hourly hash list step (see RETROACHIEVEMENTS HASH LIST).
  async scheduled(event, env, ctx) {
    if (event.cron === HASH_CRON) ctx.waitUntil(buildHashListStep(env));
    else ctx.waitUntil(preloadClubGames(env));
  },

  async fetch(request, env, ctx) {
    const origin = request.headers.get('Origin') || '';
    const headers = corsHeaders(origin);

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers });
    }

    const url = new URL(request.url);

    // Private stats endpoint — only reachable with your STATS_KEY.
    if (url.pathname === '/__stats') {
      return handleStats(request, env, headers);
    }

    // Private run-now link for the club game pre-loading, also only reachable with your STATS_KEY.
    if (url.pathname === '/__preload') return handlePreload(request, env, headers);

    // Private run-now link for one step of the hash list build.
    if (url.pathname === '/__hashes') return handleHashRunNow(request, env, headers);

    // RetroAchievements requests can come as a POST with the user's Web API key as the body, so the key
    // isn't part of the web address (Cloudflare's logs keep the full address). See RA KEY below.
    const raPost = request.method === 'POST' && /^\/API_[A-Za-z0-9_]+\.php$/.test(url.pathname);
    if (request.method !== 'GET' && !raPost) {
      return new Response(JSON.stringify({ error: 'Method not allowed' }), {
        status: 405,
        headers: { ...headers, 'Content-Type': 'application/json' },
      });
    }

    // IGDB review scores for the app's score badge.
    if (url.pathname === '/igdb/score') {
      return handleIgdbScore(request, env, headers);
    }

    // IGDB alternative names and time to beat, for games RetroAchievements doesn't cover.
    if (url.pathname === '/igdb/info') {
      return handleIgdbInfo(request, env, headers, ctx);
    }

    // IGDB game search for the app's "Add a game" (games RetroAchievements doesn't list).
    if (url.pathname === '/igdb/search') {
      return handleIgdbSearch(request, env, headers);
    }

    // The app's copy of RetroAchievements' supported-ROM list (see RETROACHIEVEMENTS HASH LIST).
    if (url.pathname === '/ra/hashes/index') return handleHashIndex(env, headers);
    if (url.pathname === '/ra/hashes') return handleHashList(request, env, headers);

    // Steam players' review score, for PC games.
    if (url.pathname === '/steam/score') return handleSteamScore(request, env, headers, ctx);

    // ScreenScraper: game info, pictures and the system list.
    if (url.pathname === '/ss/info') return handleSsInfo(request, env, headers, ctx);
    if (url.pathname === '/ss/media') return handleSsMedia(request, env, headers, ctx);
    if (url.pathname === '/ss/manual/find') return handleSsManualFind(request, env, headers, ctx);
    if (url.pathname === '/ss/manual') return handleSsManual(request, env, headers, ctx);
    if (url.pathname === '/ss/systems') return handleSsSystems(request, env, headers);
    if (url.pathname === '/ss/check') return handleSsCheck(env, headers);

    const endpoint = url.pathname.replace(/^\/+/, '');
    if (!endpoint || !/^API_[A-Za-z0-9_]+\.php$/.test(endpoint)) {
      return new Response(JSON.stringify({ error: 'Unknown endpoint' }), {
        status: 400,
        headers: { ...headers, 'Content-Type': 'application/json' },
      });
    }

    // RA KEY: newer app versions send the key as the POST body and leave it out of the address.
    // Older versions still put it in the address as ?y=, and that keeps working until everyone has updated.
    let userKey = url.searchParams.get('y') || '';
    if (raPost) {
      const sent = (await request.text()).trim().slice(0, 200);
      if (sent) userKey = sent;
    }
    const raParams = new URLSearchParams(url.search);
    raParams.delete('y');
    if (userKey) raParams.set('y', userKey);
    const raUrl = `https://retroachievements.org/API/${endpoint}?${raParams.toString()}`;

    // Game info, hashes and the like are the same for everyone, so one answer is kept and shared by every user.
    // RetroAchievements limits each key, and opening game profiles used to ask for these with each person's key.
    // The cache key leaves out the user and their key.
    const shared = SHARED_RA_ENDPOINTS[endpoint];
    let sharedKey = null;
    if (shared) {
      const id = sharedCacheId(endpoint, url.searchParams);
      sharedKey = new Request(`https://ra-cache.internal/${id}`);
      const hit = await caches.default.match(sharedKey);
      if (hit) {
        ctx.waitUntil(countUserIfNew(env, userKey));
        return new Response(hit.body, { status: 200, headers: { ...headers, 'Content-Type': 'application/json' } });
      }
      // a pre-loaded club game (see GAME OF THE MONTH PRE-LOADING)
      const kept = env.USER_HASHES ? await env.USER_HASHES.get(SHARED_KV_PREFIX + id) : null;
      if (kept) {
        ctx.waitUntil(countUserIfNew(env, userKey));
        ctx.waitUntil(caches.default.put(sharedKey, new Response(kept, { headers: { 'Cache-Control': 'max-age=' + shared.ttl } })));
        return new Response(kept, { status: 200, headers: { ...headers, 'Content-Type': 'application/json' } });
      }
    }

    try {
      const raResponse = await fetch(raUrl, {
        headers: { 'Accept': 'application/json', 'User-Agent': RA_USER_AGENT },
        cf: { cacheTtl: 0, cacheEverything: false },
      });

      const body = await raResponse.text();

      // Only a request RA actually accepted counts, so typos and made-up keys don't.
      // Runs in the background but is kept alive until it finishes.
      if (raResponse.ok && !looksLikeApiError(body)) {
        ctx.waitUntil(countUserIfNew(env, userKey));
        if (sharedKey) {
          ctx.waitUntil(caches.default.put(sharedKey, new Response(body, { headers: { 'Cache-Control': 'max-age=' + shared.ttl } })));
        }
      }

      return new Response(body, {
        status: raResponse.status,
        headers: {
          ...headers,
          'Content-Type': raResponse.headers.get('Content-Type') || 'application/json',
        },
      });
    } catch (err) {
      return new Response(JSON.stringify({ error: 'Upstream fetch failed', detail: String(err) }), {
        status: 502,
        headers: { ...headers, 'Content-Type': 'application/json' },
      });
    }
  },
};