// Cloudflare Worker for the Manual section of a game profile.
// Deploy it as its own Worker named "manuals-proxy" (separate from ra-proxy), then keep
// MANUAL_WORKER in js/manuals.js pointed at its URL.
//
// Two routes, both locked to the app's origin:
//   GET /manual/find?system=..&game=..[&year=..&pub=..]  ->  { found, path }
//   GET /manual/find?...&all=1                           ->  { found, paths: [..] }
//   GET /manual/pdf?path=/Media/SYSTEM/...pdf            ->  the PDF itself
// It only ever talks to gamesdatabase.org and only hands out manual PDFs, so it can't
// be used as a general proxy.

const ALLOWED_ORIGINS = [
  'https://gin649.github.io',
  'https://appassets.androidplatform.net', // the tracker bundled inside the Game Log Tracker app
];
const SITE = 'www.gamesdatabase.org';
const MAX_PDF_BYTES = 60 * 1024 * 1024;
const FETCH_TIMEOUT_MS = 9000;
const PDF_TIMEOUT_MS = 90000; // a big scanned manual can take a while to come through
const UA = 'GameLogTracker-manuals/1.0';

// Only good answers are kept by Cloudflare. A failed one (the site busy or refusing us for a moment)
// used to be kept for a whole day, so one bad answer stuck to that manual until the next day.
const CACHE_BY_STATUS = { '200-299': 86400, '404': 3600, '300-399': 0, '400-403': 0, '405-599': 0 };
// Changed once so nothing saved under the old rules is served again.
const CACHE_ROUND = 'r2';

// /Media/SYSTEM/<system folder>/(/)Manual/formated/<file>.pdf, with any capitalisation
// of Manual/formated (the site isn't consistent) and no way to climb out of the folder.
const PDF_PATH = /^\/Media\/SYSTEM\/[^/?#\\]+\/{1,2}manual\/formated\/[^/?#\\]+\.pdf$/i;

function corsHeaders(origin){
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'GET, OPTIONS',
    'Access-Control-Expose-Headers': 'Content-Length',
    'Vary': 'Origin',
  };
}

function json(body, status, origin){
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...corsHeaders(origin) },
  });
}

// https first, plain http if the site doesn't answer on it.
// Every request names the site's own page, the way a browser does, so the site treats it like a visit.
async function siteFetch(path, init, referer, timeoutMs){
  const headers = { 'User-Agent': UA, 'Referer': referer || `https://${SITE}/` };
  const opts = { ...(init || {}), headers, redirect: 'follow', cf: { cacheTtlByStatus: CACHE_BY_STATUS, cacheEverything: true } };
  const sep = path.includes('?') ? '&' : '?';
  let lastErr;
  for(const scheme of ['https', 'http']){
    try{
      return await fetch(`${scheme}://${SITE}${path}${sep}c=${CACHE_ROUND}`, { ...opts, signal: AbortSignal.timeout(timeoutMs || FETCH_TIMEOUT_MS) });
    }catch(e){ lastErr = e; }
  }
  throw lastErr;
}

// The site's own URL slugs: "&" becomes "and", a few characters vanish, spaces become dashes.
function pageSlug(name){
  return String(name).replace(/&/g, 'and').replace(/['+\\/:]/g, '').replace(/ {2,}/g, ' ').trim().replace(/ /g, '-');
}
function folderName(system){ return String(system).replace(/[":&/ ]/g, '_'); }
function fileName(name){ return String(name).replace(/['?":&*/]/g, '-').replace(/ /g, '_'); }

// The game page a manual belongs to, worked out from the manual's folder (Nintendo_NES -> Nintendo-NES).
function refererFor(path){
  const folder = (String(path).match(/^\/Media\/SYSTEM\/([^/]+)\//i) || [])[1];
  return folder ? `https://${SITE}/system/${folder.replace(/_/g, '-')}` : `https://${SITE}/`;
}

function cleanPath(href){
  let p = String(href).replace(/&amp;/g, '&').trim();
  try{
    const u = new URL(p, `https://${SITE}/`);
    if(u.hostname.replace(/^www\./, '') !== SITE.replace(/^www\./, '')) return null;
    p = decodeURI(u.pathname);
  }catch(e){ return null; }
  return PDF_PATH.test(p) && !p.includes('..') ? p : null;
}

// A game's page links its manual PDF(s); pull every manual link out of the HTML.
async function manualsFromGamePage(system, game){
  const res = await siteFetch(`/game/${pageSlug(system)}/${pageSlug(game)}`);
  if(!res.ok) return [];
  const html = await res.text();
  const re = /href\s*=\s*["']([^"']+\.pdf)["']/gi;
  const found = [];
  let m;
  while((m = re.exec(html))){
    const path = cleanPath(m[1]);
    if(path && !found.includes(path)) found.push(path);
  }
  return found;
}
async function manualFromGamePage(system, game){
  return (await manualsFromGamePage(system, game))[0] || null;
}

// Last resort: build the file name the way the site does (title, year, publisher) and check it exists.
async function manualFromGuess(system, game, year, pub){
  if(!year) return null;
  let name = fileName(game) + '_-_' + year;
  if(pub) name += '_-_' + fileName(pub);
  const path = `/Media/SYSTEM/${folderName(system)}//Manual/formated/${name}.pdf`;
  if(!PDF_PATH.test(path)) return null;
  const res = await siteFetch(path, { method: 'HEAD' }, refererFor(path));
  const type = res.headers.get('Content-Type') || '';
  return res.ok && /pdf/i.test(type) ? path : null;
}

async function handleFind(url, origin){
  const systems = url.searchParams.getAll('system').slice(0, 4);
  const games = url.searchParams.getAll('game').slice(0, 6);
  const year = /^\d{4}$/.test(url.searchParams.get('year') || '') ? url.searchParams.get('year') : '';
  const pub = (url.searchParams.get('pub') || '').slice(0, 80);
  if(!systems.length || !games.length) return json({ error: 'system and game are required' }, 400, origin);

  // all=1 is the "look for an alternative" search: every distinct manual across the systems
  // and spellings sent, in the order sent, instead of stopping at the first.
  if(url.searchParams.get('all') === '1'){
    const tries = await Promise.allSettled(systems.flatMap(system => games.map(game => manualsFromGamePage(system, game))));
    const paths = [];
    let reached = false;
    for(const t of tries){
      if(t.status !== 'fulfilled') continue;
      reached = true;
      t.value.forEach(p => { if(!paths.includes(p)) paths.push(p); });
    }
    if(!reached) return json({ error: 'gamesdatabase.org could not be reached' }, 502, origin);
    return json({ found: paths.length > 0, paths }, 200, origin);
  }

  let reachedSite = false;
  for(const system of systems){
    // All the spellings at once; the first one (in the order sent) that has a manual wins.
    const tries = await Promise.allSettled(games.map(game => manualFromGamePage(system, game)));
    for(const t of tries){
      if(t.status !== 'fulfilled') continue;
      reachedSite = true;
      if(t.value) return json({ found: true, path: t.value }, 200, origin);
    }
    for(const game of games.slice(0, 1)){
      try{
        const path = await manualFromGuess(system, game, year, pub);
        reachedSite = true;
        if(path) return json({ found: true, path }, 200, origin);
      }catch(e){ /* try the next one */ }
    }
  }
  // Every request failing means the site is down or blocking us, which isn't the same as "no manual".
  if(!reachedSite) return json({ error: 'gamesdatabase.org could not be reached' }, 502, origin);
  return json({ found: false }, 200, origin);
}

async function handlePdf(url, origin){
  const path = url.searchParams.get('path') || '';
  if(!PDF_PATH.test(path) || path.includes('..')) return json({ error: 'not a manual path' }, 400, origin);

  let upstream;
  try{ upstream = await siteFetch(path, null, refererFor(path), PDF_TIMEOUT_MS); }
  catch(e){
    console.log('manual pdf: site not reached', path, String(e));
    return json({ error: 'gamesdatabase.org could not be reached' }, 502, origin);
  }
  if(!upstream.ok){
    // written to the Worker's logs so a failure shows what the site actually answered
    console.log('manual pdf: site answered', upstream.status, path);
    return json({ error: 'manual not found', site: upstream.status }, upstream.status === 404 ? 404 : 502, origin);
  }

  const length = Number(upstream.headers.get('Content-Length')) || 0;
  if(length > MAX_PDF_BYTES) return json({ error: 'manual is too large' }, 413, origin);

  const headers = { 'Content-Type': 'application/pdf', 'Cache-Control': 'public, max-age=86400', ...corsHeaders(origin) };
  if(length) headers['Content-Length'] = String(length);
  return new Response(upstream.body, { status: 200, headers });
}

export default {
  async fetch(request){
    const origin = request.headers.get('Origin') || '';
    if(!ALLOWED_ORIGINS.includes(origin)) return new Response('Forbidden', { status: 403 });
    if(request.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders(origin) });
    if(request.method !== 'GET') return json({ error: 'method not allowed' }, 405, origin);

    const url = new URL(request.url);
    if(url.pathname === '/manual/find') return handleFind(url, origin);
    if(url.pathname === '/manual/pdf') return handlePdf(url, origin);
    return json({ error: 'not found' }, 404, origin);
  },
};
