// "Currently playing" at the top of Last Played, with Resume, and the same line in the game's profile above Play.
// The line under the game's name is RetroAchievements' rich presence: what the game reports about where you are
// ("World 3-2 | 4 lives | 12,400 points"), the same text your friends see on your RetroAchievements profile. It comes
// from your user summary, asked at most once a minute while a game runs (the emulator only sends it every couple of
// minutes anyway).
const nowPlaying = (function(){
  let summary = null;   // { id, title, console, rp }
  let askedAt = 0;
  let asking = null;

  async function refresh(force){
    if(typeof creds === 'undefined' || !creds || !creds.username) return summary;
    if(!force && Date.now() - askedAt < 60000) return summary;
    if(asking) return asking;
    asking = (async () => {
      try{
        const s = await raFetch('API_GetUserSummary.php', { u: creds.username, g: 1, a: 0 });
        askedAt = Date.now();
        if(s && s.LastGameID){
          summary = {
            id: Number(s.LastGameID),
            title: (s.LastGame && s.LastGame.Title) || '',
            console: (s.LastGame && s.LastGame.ConsoleName) || '',
            rp: String(s.RichPresenceMsg || '').trim(),
          };
        }
        // the game RetroAchievements last saw start, and when (UTC), for the check in ra-check.js
        const recent = s && Array.isArray(s.RecentlyPlayed) ? s.RecentlyPlayed[0] : null;
        if(summary && recent){
          summary.recentId = Number(recent.GameID) || 0;
          summary.recentAt = Date.parse(String(recent.LastPlayed || '').replace(' ', 'T') + 'Z') || 0;
        }
      }catch(e){}
      return summary;
    })().finally(() => { asking = null; });
    return asking;
  }

  function running(){
    try{ return !!(thorBridge && thorBridge.gameRunning()); }catch(e){ return false; }
  }

  // The game to show: the one running from here, otherwise the last one RetroAchievements saw you play.
  function current(){
    const run = running() && typeof thorSession !== 'undefined' && thorSession;
    let id = run ? thorSession.id : (summary ? String(summary.id) : '');
    if(!id && typeof recentGamesData !== 'undefined' && recentGamesData.length) id = String(recentGamesData[0].GameID);
    // a game taken off Recently played (views.js) isn't shown here either: the newest one still on the list is
    if(!run && id && Array.isArray(recentShownIds) && !recentShownIds.includes(id) && recentHiddenMap()[id]) id = recentShownIds[0] || '';
    if(!id) return null;
    const local = libraryData.find(g => String(g.GameID) === id) || recentGamesData.find(g => String(g.GameID) === id);
    const fromRa = summary && String(summary.id) === id;
    const port = run && thorSession.port ? thorSession.port : '';
    return {
      id, running: !!run, port,
      title: (local && local.Title) || (fromRa ? summary.title : ''),
      console: (local && local.ConsoleName) || (fromRa ? summary.console : ''),
      icon: local && local.ImageIcon ? imgUrl(local.ImageIcon) : '',
      rp: fromRa ? summary.rp : '',
    };
  }

  function hasRom(g){
    try{ return typeof thorBridge.hasRom !== 'function' || thorBridge.hasRom(JSON.stringify({ title: g.title, console: g.console })); }
    catch(e){ return true; }
  }

  // Resume: back into the running game without starting it again, or start the game when it isn't running. Anything
  // that needs a choice first (which disc, a playlist) goes through the game's profile, as Play does. A game that
  // can't start opens its profile too, with the reason under Play.
  function resume(g){
    if(g.running && typeof thorBridge.resumeGame === 'function' && thorBridge.resumeGame()) return;
    let res = null;
    try{ res = JSON.parse(thorBridge.launch(JSON.stringify({ gameId: g.id, title: g.title, console: g.console, art: '', file: '' }))); }catch(e){}
    if(res && res.ok){ thorLaunchAnswered(res, g.id, null, null); return; }
    openGameModal(/^\d+$/.test(g.id) ? Number(g.id) : g.id);
    if(!res || res.needDisc || res.needM3u) return;
    let tries = 0;
    const say = () => {
      const card = document.getElementById('modal-card');
      const msg = document.getElementById('modal-play-msg');
      if(msg && card && card.dataset.gameId === String(g.id)){ thorPlayMessage(msg, res); return; }
      if(++tries < 40) setTimeout(say, 75);
    };
    say();
  }

  function render(){
    const el = document.getElementById('now-playing');
    if(!el || !thorBridge) return;
    const g = current();
    if(!g || !g.title){ el.style.display = 'none'; el.npHtml = ''; return; }
    const canResume = g.running || hasRom(g);
    const warn = g.running && typeof raCheck !== 'undefined' ? raCheck.cardText(g.id) : '';
    const html = `
      ${canResume ? '<button type="button" class="np-resume">▶ Resume</button>' : ''}
      <div class="np-art">${g.icon ? `<img src="${esc(g.icon)}" alt="">` : ''}</div>
      <div class="np-info" role="button" data-game-id="${esc(g.id)}">
        <p class="np-label">${g.running ? (g.port ? 'Currently playing · Android port' : 'Currently playing') : 'Last played'}</p>
        <p class="np-title">${esc(g.title)}</p>
        <p class="np-sub">${esc(g.rp || (g.port ? g.port + ' · RA casual' : g.console))}</p>
        ${warn ? `<p class="np-warn">\u26A0 ${esc(warn)}</p>` : ''}
      </div>`;
    el.style.display = '';
    if(el.npHtml === html) return;
    // keep the controller's highlight on Resume or the game through the redraw
    const pad = window.GLTPad;
    const had = pad && typeof pad.focused === 'function' ? pad.focused() : null;
    const keep = had && el.contains(had) ? (had.matches('.np-resume') ? '.np-resume' : '.np-info') : null;
    el.npHtml = html;
    el.innerHTML = html;
    if(keep){ const again = el.querySelector(keep); if(again) pad.focus(again); }
    const btn = el.querySelector('.np-resume');
    if(btn) btn.addEventListener('click', () => resume(g));
    el.querySelector('.np-info').addEventListener('click', () => openGameModal(/^\d+$/.test(g.id) ? Number(g.id) : g.id));
  }

  // In the profile of the game that's running: "Currently playing" and its rich presence, above Play.
  function renderProfile(){
    const card = document.getElementById('modal-card');
    if(!card || !card.isConnected) return;
    const old = card.querySelector('#modal-now-rp');
    const g = current();
    const show = g && g.running && String(card.dataset.gameId) === g.id;
    if(!show){ if(old) old.remove(); return; }
    const lead = g.port ? 'Currently playing (' + g.port + ' port)' : 'Currently playing';
    const text = g.rp ? lead + ': ' + g.rp : lead;
    if(old){ if(old.textContent !== text) old.textContent = text; return; }
    const play = card.querySelector('#modal-play-btn');
    if(!play) return;
    const line = document.createElement('div');
    line.id = 'modal-now-rp';
    line.className = 'np-profile-line';
    line.textContent = text;
    const row = play.parentElement && play.parentElement.children.length > 1 ? play.parentElement : play;
    row.insertAdjacentElement('beforebegin', line);
  }

  // Called every 10 seconds while a game runs (thor.js) and when it closes; asks RetroAchievements at most once a
  // minute, and redraws only what changed.
  async function tick(force){
    await refresh(force);
    if(typeof raCheck !== 'undefined') raCheck.summary(summary);
    render();
    renderProfile();
  }

  return { tick, render, renderProfile };
})();

setTimeout(() => nowPlaying.tick(true), 2500);
