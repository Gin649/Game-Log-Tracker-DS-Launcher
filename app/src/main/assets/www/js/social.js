// Social: the people you follow on RetroAchievements (API_GetUsersIFollow), with one
// API_GetUserSummary call each for what they're playing. Tapping a person shows their recent unlocks.
// The list is saved on the device, so the tab opens with the last known statuses and refreshes behind them.
const SOCIAL_MAX_FRIENDS = 100;           // RA's page size for the Following list
const SOCIAL_PLAYING_MS = 10 * 60 * 1000; // presence newer than this is "Playing now"
const SOCIAL_CACHE_MS = 2 * 60 * 1000;    // reopening within this reuses what's loaded
const SOCIAL_UNLOCK_DAYS = 14;
const SOCIAL_UNLOCK_SHOWN = 5;
const SOCIAL_AWARDS_SHOWN = 5;
const SOCIAL_WORKERS = 2;                 // summary requests at once (they also go through the background queue)
const SOCIAL_FRIENDS_URL = 'https://retroachievements.org/friends.php';
let socialFriends = [];   // [{ name, points, summary, failed }]
let socialTotal = 0;
let socialLoadedAt = 0;
let socialToken = 0;      // bumped on every load so an older load can't overwrite a newer one
let socialLoading = false;
let socialError = '';
let socialView = { mode: 'list', name: null };
const socialUnlocksCache = {}; // lowercased name -> { at, list }

// Only the fields the tab shows are kept, so the saved copy stays small.
// Achievements earned in the last game they played, from the same summary call (no extra request).
function socialProgress(s){
  const gid = s.LastGameID != null ? s.LastGameID : (s.LastGame ? s.LastGame.ID : null);
  const aw = gid != null && s.Awarded ? s.Awarded[gid] : null;
  if(!aw) return undefined;
  return { a: Number(aw.NumAchieved || 0), h: Number(aw.NumAchievedHardcore || 0), t: Number(aw.NumPossibleAchievements || 0) };
}
function socialProgressText(f){
  const p = f.summary && f.summary.LastProgress;
  if(!p || !p.t) return '';
  return (statsMode === 'hardcore' ? p.h : p.a) + '/' + p.t + ' achievements';
}

function socialSlim(s){
  if(!s) return null;
  const recent = Array.isArray(s.RecentlyPlayed) && s.RecentlyPlayed[0] ? s.RecentlyPlayed[0] : null;
  return {
    LastGame: s.LastGame ? { Title: s.LastGame.Title, ConsoleName: s.LastGame.ConsoleName } : undefined,
    RecentlyPlayed: recent ? [{ Title: recent.Title, LastPlayed: recent.LastPlayed }] : [],
    RichPresenceMsg: s.RichPresenceMsg,
    RichPresenceMsgDate: s.RichPresenceMsgDate,
    LastActivity: s.LastActivity ? { lastupdate: s.LastActivity.lastupdate } : undefined,
    LastProgress: socialProgress(s),
    TotalPoints: s.TotalPoints,
    TotalSoftcorePoints: s.TotalSoftcorePoints
  };
}
const socialStoreKey = () => `social-cache:${creds.username.trim().toLowerCase()}`;
async function socialLoadSaved(){
  try{
    const r = await window.storage.get(socialStoreKey(), false);
    if(r && r.value){
      const j = JSON.parse(r.value);
      if(j && Array.isArray(j.friends)){
        return {
          total: Number(j.total) || j.friends.length,
          friends: j.friends.filter(f => f && f.name).map(f => ({ name: f.name, points: f.points || 0, summary: f.summary || null, at: f.at || 0, failed: false }))
        };
      }
    }
  }catch(e){}
  return null;
}
async function socialSave(){
  try{
    await window.storage.set(socialStoreKey(), JSON.stringify({
      ts: Date.now(), total: socialTotal,
      friends: socialFriends.map(f => ({ name: f.name, points: f.points, summary: f.summary, at: f.at }))
    }), false);
  }catch(e){}
}
// How old a saved status may get before it's fetched again: always for anyone active in the last
// day, less often for people who have been quiet. Refresh ignores this.
function socialTtl(f){
  const info = socialInfo(f);
  // How often each person is asked about again. RetroAchievements limits your key, and this is one request per
  // person, so people who haven't played lately are asked far less often.
  if(!info.date) return 6 * 3600 * 1000;
  const idle = Date.now() - info.date.getTime();
  if(info.playing) return 60 * 1000;
  if(idle < 24 * 3600 * 1000) return 5 * 60 * 1000;
  if(idle < 30 * 86400 * 1000) return 60 * 60 * 1000;
  return 12 * 3600 * 1000;
}

function socialInitials(name){
  const s = String(name || '?').replace(/[^A-Za-z0-9]/g, '');
  return (s.slice(0, 2) || '?').toUpperCase();
}
function socialAgo(d){
  if(!d) return '';
  const diff = (Date.now() - d.getTime()) / 1000;
  if(diff < 60) return 'just now';
  if(diff < 3600) return Math.floor(diff / 60) + 'm ago';
  if(diff < 86400) return Math.floor(diff / 3600) + 'h ago';
  if(diff < 86400 * 30) return Math.floor(diff / 86400) + 'd ago';
  return formatDay(d); // state.js keeps this format ready, so a long friends list isn't slow
}
function socialInfo(f){
  const s = f.summary;
  if(!s) return { game: '', presence: '', date: null, playing: false };
  const lastGame = s.LastGame || {};
  const recent = Array.isArray(s.RecentlyPlayed) && s.RecentlyPlayed[0] ? s.RecentlyPlayed[0] : null;
  const presenceDate = parseRADate(s.RichPresenceMsgDate);
  const date = presenceDate
    || (recent && parseRADate(recent.LastPlayed))
    || (s.LastActivity && parseRADate(s.LastActivity.lastupdate))
    || null;
  return {
    game: lastGame.Title || (recent && recent.Title) || '',
    presence: s.RichPresenceMsg || '',
    date,
    playing: !!(presenceDate && (Date.now() - presenceDate.getTime()) < SOCIAL_PLAYING_MS)
  };
}
function socialStatusHtml(info){
  if(info.playing) return '<span class="soc-status playing"><span class="soc-dot" style="background:var(--teal)"></span>Playing now</span>';
  if(!info.date) return '<span class="soc-status"><span class="soc-dot" style="background:var(--muted)"></span>—</span>';
  const recent = (Date.now() - info.date.getTime()) < 86400 * 1000;
  return `<span class="soc-status"><span class="soc-dot" style="background:${recent ? 'var(--gold)' : 'var(--muted)'}"></span>${esc(socialAgo(info.date))}</span>`;
}
function socialAvatarHtml(name, cls){
  return `<span class="soc-av-wrap ${cls || ''}"><img loading="lazy" decoding="async" class="soc-av" src="${MEDIA}/UserPic/${encodeURIComponent(name)}.png" alt=""><span class="soc-av-fallback">${esc(socialInitials(name))}</span></span>`;
}
function socialWireAvatars(root){
  root.querySelectorAll('img.soc-av').forEach(img => {
    img.addEventListener('error', () => { img.style.display = 'none'; img.nextElementSibling.style.display = 'flex'; });
  });
}
function socialSorted(){
  return socialFriends.slice().sort((a, b) => {
    const ia = socialInfo(a), ib = socialInfo(b);
    if(ia.playing !== ib.playing) return ia.playing ? -1 : 1;
    const ta = ia.date ? ia.date.getTime() : 0, tb = ib.date ? ib.date.getTime() : 0;
    if(tb !== ta) return tb - ta;
    return a.name.toLowerCase().localeCompare(b.name.toLowerCase());
  });
}
const SOCIAL_FIND_HTML = `Want more people here? <a href="${SOCIAL_FRIENDS_URL}" target="_blank" rel="noopener">Find and follow friends on RetroAchievements ↗</a>`;

function renderSocialList(){
  socialView = { mode: 'list', name: null };
  setMenuView('social');
  const body = $('#social-body');
  let html = `<div class="soc-top"><span>People you follow on RetroAchievements</span>
      <button class="mm-btn" id="social-refresh-btn" type="button" ${socialLoading ? 'disabled' : ''}>${socialLoading ? 'Loading…' : 'Refresh'}</button></div>`;
  if(socialError){
    html += `<div class="error-box">Could not load your following list: ${esc(socialError)}${socialFriends.length ? ' Showing the last saved list.' : ''}</div>`;
  }
  if(socialFriends.length === 0){
    if(!socialError && socialLoading) html += '<div class="loading">Loading</div>';
    else if(!socialError) html += '<div class="empty">You\u2019re not following anyone on RetroAchievements yet.</div>';
  }else{
    html += '<div class="soc-list">' + socialSorted().map(f => {
      const info = socialInfo(f);
      const sub = f.failed ? '<p class="soc-rp">Couldn\u2019t load activity</p>'
        : !f.summary ? '<p class="soc-rp">Loading…</p>'
        : `<p class="soc-game">${esc(info.game || 'No recent games')}${socialProgressText(f) ? ` <span class="soc-console">\u00b7 ${esc(socialProgressText(f))}</span>` : ''}</p>${info.presence ? `<p class="soc-rp">${esc(info.presence)}</p>` : ''}`;
      return `<button class="soc-row" type="button" data-name="${esc(f.name)}" data-key="${esc(f.name)}">
          ${socialAvatarHtml(f.name)}
          <span class="soc-main"><span class="soc-name">${esc(f.name)}</span>${sub}</span>
          ${f.summary ? socialStatusHtml(info) : ''}
        </button>`;
    }).join('') + '</div>';
    if(socialTotal > socialFriends.length){
      html += `<p class="soc-note">Showing ${socialFriends.length} of ${socialTotal} people you follow.</p>`;
    }
  }
  html += `<p class="soc-find">${SOCIAL_FIND_HTML}</p>`;
  body.innerHTML = html;
  socialWireAvatars(body);
  body.querySelectorAll('.soc-row').forEach(row => {
    row.addEventListener('click', () => openSocialDetail(row.dataset.name));
  });
  const rb = $('#social-refresh-btn');
  if(rb) rb.addEventListener('click', () => loadSocial(true));
}

async function loadSocial(force){
  if(!creds || !creds.username || !creds.apiKey){
    $('#social-body').innerHTML = '<div class="empty">Connect RetroAchievements first to see the people you follow.</div>';
    return;
  }
  if(!force && socialFriends.length && (Date.now() - socialLoadedAt) < SOCIAL_CACHE_MS){
    renderSocialList();
    return;
  }
  const token = ++socialToken;
  socialLoading = true;
  socialError = '';
  // Show what's known straight away (this session's list or the saved copy), then refresh it in place.
  if(!socialFriends.length){
    const saved = await socialLoadSaved();
    if(token !== socialToken) return;
    if(saved){ socialFriends = saved.friends; socialTotal = saved.total; }
  }
  renderSocialList();
  try{
    const data = await raFetch('API_GetUsersIFollow.php', { c: SOCIAL_MAX_FRIENDS });
    if(token !== socialToken) return;
    const results = (data && (data.Results || data.results)) || [];
    socialTotal = Number((data && (data.Total ?? data.total)) || results.length);
    const prev = {};
    socialFriends.forEach(f => { prev[f.name.toLowerCase()] = f; });
    socialFriends = results.map(r => {
      const name = r.User || r.user;
      const old = name ? prev[name.toLowerCase()] : null;
      return { name, points: r.Points ?? r.points ?? 0, summary: old ? old.summary : null, at: old ? old.at || 0 : 0, failed: false };
    }).filter(f => f.name);
    renderSocialList();

    // Summaries for whoever needs one: nothing loaded yet first, then anyone older than socialTtl allows.
    const now = Date.now();
    const queue = socialFriends
      .filter(f => force || !f.summary || (now - (f.at || 0)) >= socialTtl(f))
      .sort((a, b) => {
        if(!a.summary !== !b.summary) return a.summary ? 1 : -1;
        const da = socialInfo(a).date, db = socialInfo(b).date;
        return (db ? db.getTime() : 0) - (da ? da.getTime() : 0);
      });
    let next = 0, done = 0;
    const worker = async () => {
      while(token === socialToken){
        const i = next++;
        if(i >= queue.length) return;
        const f = queue[i];
        try{
          // in the background queue: spaced out, waits while you open something else, and backs off on a 429
          f.summary = socialSlim(await raFetch('API_GetUserSummary.php', { u: f.name, g: 1, a: 0 }, { background: true }));
          f.at = Date.now();
          f.failed = false;
        }catch(e){
          if(!f.summary) f.failed = true; // a failed refresh keeps the older status
        }
        done++;
        if(token === socialToken && socialView.mode === 'list' && menuIsOpen() && menuSection() === 'social'){
          if(done % 4 === 0 || done === queue.length) renderSocialList();
        }
      }
    };
    await Promise.all(Array.from({ length: SOCIAL_WORKERS }, worker));
    if(token !== socialToken) return;
    socialLoadedAt = Date.now();
    socialSave();
  }catch(e){
    if(token !== socialToken) return;
    socialError = e && e.message ? e.message : String(e);
  }
  if(token === socialToken){
    socialLoading = false;
    if(socialView.mode === 'list') renderSocialList();
  }
}

// Hardcore or casual points, following the mode the app is in. The casual total is only known
// once the summary has been refreshed after this update, so an older saved copy falls back to hardcore.
function socialPointsText(f){
  const sum = f.summary || {};
  if(statsMode !== 'hardcore' && sum.TotalSoftcorePoints != null){
    return Number(sum.TotalSoftcorePoints || 0).toLocaleString() + ' casual points';
  }
  return Number(f.points || sum.TotalPoints || 0).toLocaleString() + ' hardcore points';
}

function renderSocialDetail(f, unlocks, unlocksError, awards, awardsError, keepScroll){
  const body = $('#social-body');
  const info = socialInfo(f);
  const profileUrl = 'https://retroachievements.org/user/' + encodeURIComponent(f.name);
  let html = `<button class="soc-back" id="social-back-btn" type="button">‹ Back</button>
      <div class="soc-head">
        ${socialAvatarHtml(f.name, 'lg')}
        <div style="min-width:0;flex:1;">
          <h2 style="margin:0 0 3px;">${esc(f.name)}</h2>
          <div>${f.summary ? socialStatusHtml(info) : ''}</div>
        </div>
      </div>`;
  if(f.summary){
    html += `<div class="soc-now">
        ${info.game ? `<p class="soc-game">${esc(info.game)}${f.summary.LastGame && f.summary.LastGame.ConsoleName ? ` <span class="soc-console">· ${esc(f.summary.LastGame.ConsoleName)}</span>` : ''}</p>` : ''}
        ${info.presence ? `<p class="soc-rp">${esc(info.presence)}</p>` : ''}
        <p class="soc-rp">${esc(socialPointsText(f))}</p>
      </div>`;
  }
  html += `<a class="btn-primary soc-profile-link" href="${profileUrl}" target="_blank" rel="noopener">View profile on RetroAchievements ↗</a>
      <div class="section-title" style="margin-top:18px;">Recent unlocks</div>`;
  if(unlocksError){
    html += `<div class="error-box">Could not load unlocks: ${esc(unlocksError)}</div>`;
  }else if(!unlocks){
    html += '<div class="loading">Loading</div>';
  }else if(unlocks.length === 0){
    html += `<div class="empty">No unlocks in the last ${SOCIAL_UNLOCK_DAYS} days.</div>`;
  }else{
    html += '<div class="unlock-list">' + unlocks.map(a => {
      const hc = Number(a.HardcoreMode) === 1;
      return `<div class="unlock">
          <div class="unlock-row">
            <img loading="lazy" decoding="async" src="${esc(imgUrl('/Badge/' + a.BadgeName + '.png'))}" alt="">
            <div class="info"><p class="t">${esc(a.Title)}</p><p class="g">${esc(a.GameTitle)}</p></div>
            ${hc ? '<span class="pill pill-muted">HC</span>' : ''}
            <div class="pts" style="color:${hc ? 'var(--muted)' : 'var(--teal)'}">${esc(a.Points)}</div>
            <div class="when">${esc(timeAgo(a.Date))}</div>
          </div>
          <p class="unlock-desc">${esc(a.Description || 'No description available.')}</p>
        </div>`;
    }).join('') + '</div>';
  }
  html += `<div class="section-title" style="margin-top:18px;">Recently beaten or mastered</div>`;
  if(awardsError){
    html += `<div class="error-box">Could not load games: ${esc(awardsError)}</div>`;
  }else if(!awards){
    html += '<div class="loading">Loading</div>';
  }else{
    const shown = awards.filter(g => awardCountsInMode(g.HighestAwardKind)).slice(0, SOCIAL_AWARDS_SHOWN);
    if(shown.length === 0){
      html += '<div class="empty">No beaten or mastered games found.</div>';
    }else{
      html += '<div class="unlock-list">' + shown.map(g => {
        const d = parseRADate(g.HighestAwardDate);
        return `<div class="unlock">
          <div class="unlock-row">
            <img loading="lazy" decoding="async" src="${esc(imgUrl(g.ImageIcon))}" alt="">
            <div class="info"><p class="t">${esc(g.Title)}</p><p class="g">${esc(g.ConsoleName || '')}</p></div>
            ${awardPill(g.HighestAwardKind)}
            <div class="when">${d ? esc(timeAgo(g.HighestAwardDate)) : ''}</div>
          </div>
        </div>`;
      }).join('') + '</div>';
    }
  }
  body.innerHTML = html;
  socialWireAvatars(body);
  $('#social-back-btn').addEventListener('click', renderSocialList);
  body.querySelectorAll('.unlock').forEach(row => {
    row.addEventListener('click', () => row.classList.toggle('expanded'));
  });
  if(!keepScroll) setMenuView('social:' + f.name); // a list that fills in later leaves the page where you scrolled it
}

async function openSocialDetail(name){
  const f = socialFriends.find(x => x.name === name);
  if(!f) return;
  socialView = { mode: 'detail', name };
  const key = name.toLowerCase();
  const cached = socialUnlocksCache[key];
  if(cached && (Date.now() - cached.at) < SOCIAL_CACHE_MS){
    renderSocialDetail(f, cached.list, '', cached.awards, '');
    return;
  }
  const entry = { at: Date.now(), list: null, awards: null, listErr: '', awardsErr: '' };
  let drawn = false;
  const show = () => {
    if(socialView.mode === 'detail' && socialView.name === name){
      renderSocialDetail(f, entry.list, entry.listErr, entry.awards, entry.awardsErr, drawn);
      drawn = true;
    }
  };
  show();
  const msg = e => e && e.message ? e.message : String(e);
  const time = d => { const x = parseRADate(d); return x ? x.getTime() : 0; };
  await Promise.all([
    raFetch('API_GetUserRecentAchievements.php', { u: name, m: SOCIAL_UNLOCK_DAYS * 1440 }).then(data => {
      entry.list = (Array.isArray(data) ? data : []).slice().sort((a, b) => time(b.Date) - time(a.Date)).slice(0, SOCIAL_UNLOCK_SHOWN);
    }).catch(e => { entry.listErr = msg(e); entry.list = []; }).then(show),
    raCompletionProgress({ u: name }).then(results => {
      entry.awards = results.filter(g => g.HighestAwardKind && g.HighestAwardDate && !isSubsetGame(g))
        .sort((a, b) => time(b.HighestAwardDate) - time(a.HighestAwardDate));
    }).catch(e => { entry.awardsErr = msg(e); entry.awards = []; }).then(show)
  ]);
  if(!entry.listErr && !entry.awardsErr) socialUnlocksCache[key] = entry;
}

// Menu, Social. Loading waits a moment, so stepping past it to another section with the controller asks for nothing.
let socialTimer = 0;
function showSocial(){
  clearTimeout(socialTimer);
  if(socialFriends.length) renderSocialList();
  socialTimer = setTimeout(() => { if(menuIsOpen() && menuSection() === 'social' && socialView.mode === 'list') loadSocial(false); }, 250);
}
