// Game of the Month clubs, on the GotM tab (between Beaten and Apps): a tab for each club (yours, PRGC, RH GotX and
// Club Retro) with the games it is playing now, your progress on each, and In Library / + Backlog.
// RetroAchievements' Achievement of the Week comes in clubs.json too, but it's shown on Last Played instead, between
// the Achievement Tracker and Recent unlocks (older versions of the app still show it as a club tab).
//
// The list of clubs is data/clubs.json in the app's GitHub repo, so a club or a pick can be changed without a new
// release. A club either lists its games there or names a source in the same format as PRGC's current.json
// (https://www.playretrogamesclub.com/api/). Both are kept on the device and looked at again at most every 30 minutes,
// as PRGC asks. A game shows until its "ends" time.
const CLUBS_URL = 'https://raw.githubusercontent.com/Gin649/Game-Log-Tracker-DS-Launcher/main/data/clubs.json';
const CLUBS_MAX_AGE = 30 * 60 * 1000;

const clubs = (function(){
  let list = null;        // [{ id, name, discord, games: [...] }], games already read from each club's source
  let aotw = null;        // the Achievement of the Week's game, for Last Played
  let shownTab = null;    // the club whose tab is open
  let loading = null;
  const covers = {};      // RA game id -> box art address, filled in as they are looked up

  async function saved(key){
    try{ const r = await window.storage.get(key, false); return r && r.value ? JSON.parse(r.value) : null; }catch(e){ return null; }
  }
  function keep(key, data){
    try{ window.storage.set(key, JSON.stringify({ ts: Date.now(), data }), false); }catch(e){}
  }
  async function getJson(url){
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 8000);
    try{
      const r = await fetch(url, { signal: ctl.signal, cache: 'no-store' });
      return r.ok ? await r.json() : null;
    }catch(e){ return null; }
    finally{ clearTimeout(t); }
  }
  // The saved copy while it is fresh, otherwise a new one (or the saved copy again when the network is down).
  async function cached(key, url){
    const s = await saved(key);
    if(s && Date.now() - (s.ts || 0) < CLUBS_MAX_AGE) return s.data;
    const fresh = await getJson(url);
    if(fresh){ keep(key, fresh); return fresh; }
    return s ? s.data : null;
  }

  // RetroAchievements' Achievement of the Week, as a club with one game: the week's achievement and the game it's in.
  // Asked with your RetroAchievements login, at most every 30 minutes.
  async function aotwGames(){
    if(typeof creds === 'undefined' || !creds || !creds.username) return [];
    const s0 = await saved('clubs:aotw');
    let d = s0 && Date.now() - (s0.ts || 0) < CLUBS_MAX_AGE ? s0.data : null;
    if(!d){
      try{ d = await raFetch('API_GetAchievementOfTheWeek.php', {}); if(d && d.Achievement) keep('clubs:aotw', d); }
      catch(e){ d = s0 ? s0.data : null; }
    }
    if(!d || !d.Achievement || !d.Game) return [];
    const start = Date.parse(d.StartAt);
    return [{
      event_name: 'Achievement of the Week', label: '', title: d.Game.Title, console_short: d.Console ? d.Console.Title : '',
      retroachievements_id: d.Game.ID, starts: d.StartAt || null,
      ends: start ? new Date(start + 7 * 86400000).toISOString() : null,
      aotw: { id: Number(d.Achievement.ID), title: d.Achievement.Title || '', description: d.Achievement.Description || '',
        points: Number(d.Achievement.Points) || 0 },
    }];
  }

  // The week's achievement above its game: its badge, what to do, its points, and whether you've earned it in the mode
  // you're in (from the game's achievement list, loaded once and kept up to date while you play).
  const aotwAsked = new Set();
  function aotwHtml(g){
    const a = g.aotw;
    const list = typeof achievementsListCache !== 'undefined' ? achievementsListCache[g.raId] : null;
    if(!list && g.raId && !aotwAsked.has(g.raId) && typeof getAchievementsList === 'function'){
      aotwAsked.add(g.raId);
      getAchievementsList(g.raId).then(() => render()).catch(() => {});
    }
    const me = list ? list.find(x => Number(x.ID) === a.id) : null;
    const earned = me && (statsMode === 'hardcore' ? me.DateEarnedHardcore : me.DateEarned);
    const badge = me && me.BadgeName ? `https://media.retroachievements.org/Badge/${me.BadgeName}.png` : '';
    const pill = me ? (earned ? '<span class="pill pill-gold">Earned</span>' : '<span class="pill pill-teal">Not yet</span>') : '';
    return `<div class="club-ach">
        <div class="club-art">${badge ? `<img loading="lazy" decoding="async" src="${esc(badge)}" alt="">` : ''}</div>
        <div class="club-info"><p class="club-title">${esc(a.title)}${a.points ? ` \u00b7 ${a.points} pts` : ''}</p><p class="club-ach-desc">${esc(a.description)}</p></div>
        <div class="club-right">${pill}</div>
      </div>`;
  }

  // One shape for every game, whichever club it comes from.
  function readGame(g){
    const id = Number(g.retroachievements_id);
    return {
      event: g.event_name || '', label: g.label || '', title: g.title || '', console: g.console_short || '',
      raId: id > 0 ? id : null, cover: g.cover || null, starts: g.starts || null, ends: g.ends || null, theme: g.theme || '',
      altIds: (Array.isArray(g.alt_ids) ? g.alt_ids : []).map(Number).filter(n => n > 0),
      altTitles: Array.isArray(g.alt_titles) ? g.alt_titles.map(String) : [],
      aotw: g.aotw || null,
      vote: g.next && g.next.vote && g.next.vote.status === 'open' ? { label: g.next.label || '', closes: g.next.vote.closes } : null,
    };
  }

  async function load(){
    if(loading) return loading;
    loading = (async () => {
      const data = await cached('clubs:list', CLUBS_URL);
      const out = [];
      let week = null;
      for(const c of (data && Array.isArray(data.clubs) ? data.clubs : [])){
        if(!c || !c.id || !c.name) continue;
        let games = Array.isArray(c.games) ? c.games : [];
        if(c.source === 'ra-aotw'){
          const w = await aotwGames();
          week = w.length ? readGame(w[0]) : null;
          continue;
        }else if(c.source){
          const src = await cached('clubs:src:' + c.id, c.source);
          games = src && Array.isArray(src.playing) ? src.playing : [];
        }
        out.push({ id: String(c.id), name: String(c.name), discord: c.discord || null, footer: c.footer || '',
          anyVersion: c.any_version === true, games: games.map(readGame) });
      }
      list = out;
      aotw = week;
      if(!shownTab || !list.some(c => c.id === shownTab)) shownTab = list.length ? list[0].id : null;
      render();
    })().finally(() => { loading = null; });
    return loading;
  }

  // "Ends Dec 31": the club's last day, the same for everyone wherever they are. A club's "ends" is the midnight that
  // starts the next period (in UTC for PRGC, in Toronto time for yours), so the day 12 hours before it, in UTC, is that
  // last day. Near the end it says "Ends today" or "Ends in 3 days".
  function endsText(ends){
    const end = Date.parse(ends);
    if(!end) return '';
    const days = Math.ceil((end - Date.now()) / 86400000);
    if(days <= 1) return 'Ends today';
    if(days <= 7) return `Ends in ${days} days`;
    return 'Ends ' + new Date(end - 12 * 3600000).toLocaleDateString(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' });
  }
  function voteText(v){
    const closes = Date.parse(v.closes);
    const when = closes ? new Date(closes).toLocaleDateString(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' }) : '';
    return `${v.label ? v.label + ' vote' : 'Vote'} open${when ? ' until ' + when : ''}`;
  }

  const artKey = g => 'clubArt:' + titleKey(g.title) + '|' + String(g.console || '').toLowerCase();
  function coverFor(g){
    if(!g.raId){
      if(g.cover) return g.cover;
      if(covers[artKey(g)]) return covers[artKey(g)];
      try{ return localStorage.getItem(artKey(g)) || ''; }catch(e){ return ''; }
    }
    const own = typeof cachedBoxArt === 'function' && cachedBoxArt(g.raId);
    return own || covers[g.raId] || g.cover || '';
  }
  // Box art from RetroAchievements for any game that has no cover yet (kept by getGameExtended, so asked once a week).
  function fetchCovers(games){
    // A game with no RetroAchievements set (a PC game, say) gets art the way the app finds it for your own PC games:
    // your frontend's media or LaunchBox, then IGDB. Kept on the device so it is looked up only once.
    games.forEach(g => {
      if(g.raId || g.cover || coverFor(g) || covers[artKey(g)] !== undefined) return;
      covers[artKey(g)] = '';
      (async () => {
        let url = '';
        if(typeof thorBridge !== 'undefined' && thorBridge && typeof thorBridge.customArt === 'function' && typeof nativeCustomArt === 'function'){
          url = await nativeCustomArt({ GameID: 'club-' + titleKey(g.title), Title: g.title, folder: '', romPath: '', ConsoleName: g.console });
        }
        if(!url && typeof igdbCoverFor === 'function') url = await igdbCoverFor(g.title);
        if(!url) return;
        covers[artKey(g)] = url;
        try{ localStorage.setItem(artKey(g), url); }catch(e){}
        render();
      })().catch(() => {});
    });
    games.forEach(g => {
      // "in" rather than a plain check: the mark below can be an empty address, which would let the game be asked
      // for again on every redraw while its cover is still on the way
      if(!g.raId || g.raId in covers || (typeof cachedBoxArt === 'function' && cachedBoxArt(g.raId))) return;
      covers[g.raId] = g.cover || ''; // asked only once per session
      // in the background queue, so a tab full of club games is asked for a few at a time
      getGameExtended(g.raId, { background: true }).then(ext => {
        if(ext && ext.ImageBoxArt){ covers[g.raId] = imgUrl(ext.ImageBoxArt); render(); }
      }).catch(() => {});
    });
  }

  // Your copy of a club game. For a club that counts any version ("any_version" in clubs.json), that is any game in your
  // Library with the same title on any console, or one listed in alt_ids / alt_titles, and the one you've got furthest
  // with counts: beaten or mastered first, then the most achievements.
  // Every card compares its title with every game in your Library, so each title's key is worked out once and kept.
  const titleKeyMemo = new Map();
  const titleKey = t => {
    const str = String(t || '');
    let k = titleKeyMemo.get(str);
    if(k === undefined){
      k = typeof romMatchKey === 'function' ? romMatchKey(str) : str.toLowerCase().replace(/[^a-z0-9]/g, '');
      if(titleKeyMemo.size > 8000) titleKeyMemo.clear();
      titleKeyMemo.set(str, k);
    }
    return k;
  };
  function localFor(g, anyVersion){
    // a game that isn't on RetroAchievements (a PC game): the one you added by hand with the same title
    // (or one RetroAchievements lists with no achievements, which you mark beaten yourself the same way)
    if(!g.raId){
      const keys = new Set([g.title, ...g.altTitles].map(titleKey).filter(Boolean));
      return libraryData.find(x => x.customConsole && keys.has(titleKey(x.Title)))
        || libraryData.find(x => isNoSetGame(x) && keys.has(titleKey(x.Title))) || null;
    }
    const own = g.raId ? libraryData.find(x => x.GameID === g.raId) : null;
    if(!anyVersion) return own;
    const keys = new Set([g.title, ...g.altTitles].map(titleKey).filter(Boolean));
    const hits = libraryData.filter(x => x === own || g.altIds.includes(x.GameID) || (!x.customConsole && keys.has(titleKey(x.Title))));
    if(!hits.length) return null;
    const hc = statsMode === 'hardcore';
    const score = x => (isGameAwarded(x) ? 1e6 : 0) + (Number(hc ? x.NumAwardedHardcore : x.NumAwarded) || 0) / Math.max(1, Number(x.MaxPossible) || 1);
    return hits.sort((a, b) => score(b) - score(a))[0];
  }

  function cardHtml(g, i, showEvent, anyVersion){
    const local = localFor(g, anyVersion);
    const hc = statsMode === 'hardcore';
    const sub = [g.console, showEvent ? g.event : g.label, endsText(g.ends)].filter(Boolean).join(' · ');
    let right = '';
    let bar = '';
    if(local){
      const total = Number(local.MaxPossible || 0);
      const earned = hc ? Number(local.NumAwardedHardcore || 0) : Number(local.NumAwarded || 0);
      // a game tracked by hand is Beaten when you mark it, and In progress once Now Playing is ticked
      const award = !isGameAwarded(local) ? null : local.customConsole ? { label: 'Beaten' } : awardInfo(local.HighestAwardKind, local.GameID);
      if(!award && !earned && (local.customConsole ? local.manualStarted : noSetStarted(local.GameID))){
        right = '<span class="pill pill-teal">In progress</span>';
      }
      // where you are with it: Beaten or Mastered, In progress, or Backlog
      // Beaten and Mastered are yellow here in both modes, so they never look like the green Backlog and In progress
      if(award) right = `<span class="pill pill-gold">${award.label}</span>`;
      else if(right){ /* set above */ }
      // a Library game (not Backlog) has been played, even before its first achievement
      else if(earned || (!local.manual && !local.customConsole)) right = '<span class="pill pill-teal">In progress</span>';
      else right = isBacklogGame(local) ? '<span class="pill pill-teal">Backlog</span>' : '<span class="pill pill-muted">Not started</span>';
      if(earned && total && !award) bar = `<div class="club-bar"><b style="width:${Math.round(earned / total * 100)}%"></b></div>`;
    }else{
      right = '<span class="gd-act club-add">+ Backlog</span>'; // picking the card adds it, then opens its profile
    }
    const art = coverFor(g);
    const openId = local ? local.GameID : g.raId; // the version you have opens, or the club's one
    return `<div class="club-card" role="button" data-i="${i}"${openId ? ` data-game-id="${openId}"` : ''}>
        <div class="club-art">${art ? `<img loading="lazy" decoding="async" src="${esc(art)}" alt="">` : ''}</div>
        <div class="club-info"><p class="club-title">${esc(g.title)}</p><p class="club-sub">${esc(sub)}</p>${bar}</div>
        <div class="club-right">${right}</div>
      </div>`;
  }

  // Picking a card (tap, or B on the controller) opens the game's profile. A game you don't have yet is added to
  // your Backlog first, then its profile opens.
  function bindCards(el, games){
    el.querySelectorAll('.club-card').forEach(card => card.addEventListener('click', async () => {
      const g = games[Number(card.dataset.i)];
      const id = Number(card.dataset.gameId);
      if(!g) return;
      // not on RetroAchievements: added as a game you track by hand (Now Playing and Mark as beaten in its profile)
      if(!id && !g.raId){
        if(card.dataset.busy) return;
        card.dataset.busy = '1';
        const label = card.querySelector('.club-add');
        if(label) label.textContent = 'Adding…';
        try{
          await addManualGameFromSearch({ name: g.title, cover: coverFor(g) || null }, g.console || '');
        }catch(err){}
        delete card.dataset.busy;
        const added = localFor(g, true);
        if(added) openGameModal(added.GameID);
        else if(label) label.textContent = '+ Backlog';
        return;
      }
      if(!id) return;
      const have = libraryData.some(x => x.GameID === id);
      if(!have){
        if(card.dataset.busy) return;
        card.dataset.busy = '1';
        const label = card.querySelector('.club-add');
        if(label) label.textContent = 'Adding…';
        try{
          const ext = await getGameExtended(id);
          await addManualGamesBulk([{ g: Object.assign({ ID: id }, ext), consoleId: ext.ConsoleID, consoleName: ext.ConsoleName }]);
        }catch(err){
          delete card.dataset.busy;
          if(label) label.textContent = '+ Backlog';
          return;
        }
      }
      openGameModal(id);
    }));
  }

  // Retro Achievement of the Week on Last Played: the week's achievement, then its game as a card like the clubs'.
  // Hidden when there isn't one (not signed in, or RetroAchievements didn't answer and nothing is saved).
  function renderAotw(){
    const box = document.getElementById('aotw-section');
    const el = document.getElementById('aotw');
    if(!box || !el) return;
    const g = aotw && (!aotw.ends || Date.parse(aotw.ends) > Date.now()) ? aotw : null;
    if(!g){ box.style.display = 'none'; el.innerHTML = ''; el.clubsHtml = ''; return; }
    box.style.display = '';
    const html = aotwHtml(g) + `<div class="club-list">${cardHtml(g, 0, false, false)}</div>`;
    if(el.clubsHtml === html) return;
    const pad = window.GLTPad;
    const had = pad && typeof pad.focused === 'function' ? pad.focused() : null;
    const keep = had && el.contains(had) && had.closest('.club-card');
    el.clubsHtml = html;
    el.innerHTML = html;
    if(keep){ const again = el.querySelector('.club-card'); if(again) pad.focus(again); }
    bindCards(el, [g]);
    fetchCovers([g]);
  }

  function render(){
    renderAotw();
    const el = document.getElementById('clubs');
    if(!el) return;
    if(!list || !list.length){ el.innerHTML = ''; el.style.display = 'none'; el.clubsHtml = ''; return; }
    el.style.display = '';
    const club = list.find(c => c.id === shownTab) || list[0];
    const now = Date.now();
    const games = club.games.filter(g => !g.ends || Date.parse(g.ends) > now);
    // your club's picks: the ones ending soonest first, then the oldest pick first
    if(!club.games.some(g => g.event && g.event !== 'Game of the Month')){
      games.sort((a, b) => (Date.parse(a.ends) || 0) - (Date.parse(b.ends) || 0) || (Date.parse(a.starts) || 0) - (Date.parse(b.starts) || 0));
    }
    const showEvent = new Set(games.map(g => g.event)).size > 1; // a club with several events names each one
    // a month's theme ("Novemb-her"), once per event
    const themes = [];
    games.forEach(g => { if(g.theme && !themes.some(t => t.event === g.event && t.theme === g.theme)) themes.push({ event: g.event, theme: g.theme }); });
    const themeHtml = themes.map(t => `<p class="club-theme">${esc((showEvent && t.event ? t.event + ' theme: ' : 'Theme: ') + t.theme)}</p>`).join('');
    const votes = games.filter(g => g.vote).map(g => `<p class="club-vote">${esc((showEvent ? g.event + ': ' : '') + voteText(g.vote))}</p>`).join('');
    const html = `
      <div class="section-title">Game of the Month</div>
      <div class="club-tabs">${list.map(c => `<button type="button" class="club-tab${c.id === club.id ? ' on' : ''}" data-club="${esc(c.id)}">${esc(c.name)}</button>`).join('')}</div>
      ${club.discord ? `<button type="button" class="club-discord">Join ${esc(club.name)} on Discord \u2197</button>` : ''}
      ${themeHtml}
      <div class="club-list">${games.length ? games.map((g, i) => cardHtml(g, i, showEvent, club.anyVersion)).join('')
        : '<div class="empty">No games picked right now. Check back soon.</div>'}</div>
      ${votes}
      ${club.footer ? `<p class="club-footer">${esc(club.footer)}</p>` : ''}`;
    if(el.clubsHtml === html) return; // nothing changed, so nothing is redrawn
    // The controller's highlight stays on the same tab, card or button through the redraw. Without this it would
    // lose its element and jump back to the top of the tab.
    const pad = window.GLTPad;
    const had = pad && typeof pad.focused === 'function' ? pad.focused() : null;
    let keep = null;
    if(had && el.contains(had)){
      const card = had.closest('.club-card');
      if(had.matches('.club-tab')) keep = [`.club-tab[data-club="${CSS.escape(had.dataset.club || '')}"]`];
      else if(had.matches('.club-discord')) keep = ['.club-discord'];
      else if(card) keep = [`.club-card[data-i="${card.dataset.i}"]`];
    }
    el.clubsHtml = html;
    el.innerHTML = html;
    if(keep){
      const again = keep.map(sel => el.querySelector(sel)).find(Boolean) || el.querySelector('.club-tab.on');
      if(again) pad.focus(again);
    }
    el.querySelectorAll('.club-tab').forEach(b => b.addEventListener('click', () => { shownTab = b.dataset.club; render(); }));
    bindCards(el, games);
    // Discord opens outside the app (in the Discord app, where most people are signed in, or the browser)
    const dc = el.querySelector('.club-discord');
    if(dc) dc.addEventListener('click', () => {
      try{
        if(typeof thorBridge !== 'undefined' && thorBridge && typeof thorBridge.openExternal === 'function') thorBridge.openExternal(club.discord);
        else window.open(club.discord, '_blank', 'noopener');
      }catch(e){}
    });
    fetchCovers(games);
  }

  return { load, render };
})();

// Drawn once the saved copies are read, looked at again every 30 minutes while the app is open (and when you open the
// tab, if it's been longer), and redrawn whenever your Library changes (renderLibraryViews), so the progress on each
// card stays current.
setTimeout(() => clubs.load(), 1500);
(function(){
  const btn = document.querySelector('.tab-btn[data-tab="gotm"]');
  if(btn) btn.addEventListener('click', () => clubs.load());
})();
setInterval(() => { if(!document.hidden) clubs.load(); }, CLUBS_MAX_AGE);
