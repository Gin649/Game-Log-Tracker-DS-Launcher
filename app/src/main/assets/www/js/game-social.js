// Social in a game profile: the people you follow on RetroAchievements and how far they are in this game, next to
// you. Nothing loads until the button is opened, so the profile itself opens as fast as before. One
// API_GetGameInfoAndUserProgress call per person (a few at a time); the answer is kept for a few minutes.
const GAME_SOCIAL_MS = 5 * 60 * 1000;
const GAME_SOCIAL_WORKERS = 4;
const gameSocialCache = new Map(); // gameId -> { at, rows }

// Who you follow: the Social tab's list when it's loaded or saved, otherwise one call.
async function gameSocialFriends(){
  if(typeof socialFriends !== 'undefined' && socialFriends.length) return socialFriends.map(f => f.name);
  if(typeof socialLoadSaved === 'function'){
    const saved = await socialLoadSaved();
    if(saved && saved.friends.length) return saved.friends.map(f => f.name);
  }
  const data = await raFetch('API_GetUsersIFollow.php', { c: 100 });
  return ((data && data.Results) || []).map(x => x.User).filter(Boolean);
}

function gameSocialRow(name, d){
  const total = Number(d.NumAchievements || 0);
  return {
    name,
    total,
    soft: Number(d.NumAwardedToUser || 0),
    hard: Number(d.NumAwardedToUserHardcore || 0),
    kind: d.HighestAwardKind || null,
    date: d.HighestAwardDate || null,
  };
}

async function gameSocialLoad(gameId){
  const hit = gameSocialCache.get(gameId);
  if(hit && Date.now() - hit.at < GAME_SOCIAL_MS) return hit.rows;
  const me = creds.username.trim();
  const names = [me, ...(await gameSocialFriends()).filter(n => n.toLowerCase() !== me.toLowerCase())];
  const rows = [];
  let next = 0;
  const work = async () => {
    while(next < names.length){
      const name = names[next++];
      try{
        const d = await raFetch('API_GetGameInfoAndUserProgress.php', { u: name, g: gameId, a: 1 });
        rows.push(gameSocialRow(name, d || {}));
      }catch(e){ rows.push({ name, failed: true }); }
    }
  };
  await Promise.all(Array.from({ length: GAME_SOCIAL_WORKERS }, work));
  gameSocialCache.set(gameId, { at: Date.now(), rows });
  return rows;
}

// Their award in plain words, whichever mode the app is in: a hardcore award is gold and says hardcore, a softcore one teal.
function gameSocialAward(r){
  switch(r.kind){
    case 'mastered': return { label: 'Mastered', cls: 'pill-gold', hard: true };
    case 'completed': return { label: 'Mastered', cls: 'pill-teal' };
    case 'beaten-hardcore': return { label: 'Beaten', cls: 'pill-gold', hard: true };
    case 'beaten-softcore': return { label: 'Beaten', cls: 'pill-teal' };
    default: return null;
  }
}
const gameSocialRank = r => ({ mastered: 0, completed: 1, 'beaten-hardcore': 2, 'beaten-softcore': 3 }[r.kind] ?? 4);

function gameSocialHtml(rows){
  const hard = statsMode === 'hardcore';
  const me = creds.username.trim().toLowerCase();
  const got = r => hard ? r.hard : r.soft;
  const ok = rows.filter(r => !r.failed);
  const played = ok.filter(r => r.name.toLowerCase() === me || got(r) > 0 || r.kind);
  const notPlayed = ok.length - played.length;
  const failed = rows.length - ok.length;
  played.sort((a, b) => gameSocialRank(a) - gameSocialRank(b) || got(b) - got(a) || a.name.localeCompare(b.name));
  const rowHtml = r => {
    const pct = r.total ? Math.round(got(r) / r.total * 100) : 0;
    const aw = gameSocialAward(r);
    const d = aw && r.date ? parseRADate(r.date) : null;
    const isMe = r.name.toLowerCase() === me;
    return `<div class="gsoc-row${isMe ? ' me' : ''}">
        ${socialAvatarHtml(r.name, 'gsoc-av')}
        <div class="gsoc-main">
          <div class="gsoc-top"><span class="gsoc-name">${esc(isMe ? r.name + ' (you)' : r.name)}</span>
            ${aw ? `<span class="pill ${aw.cls}">${aw.label}${aw.hard ? ' · hardcore' : ''}</span>` : ''}</div>
          <div class="gsoc-bar"><b style="width:${pct}%"></b></div>
          <div class="gsoc-sub"><span>${got(r)}/${r.total || '?'} · ${pct}%</span>${d ? `<span>${esc(d.toLocaleDateString())}</span>` : ''}</div>
        </div>
      </div>`;
  };
  let html = played.length > 1 ? played.map(rowHtml).join('')
    : (played.map(rowHtml).join('') + '<div class="gsoc-note">None of the people you follow have played this one yet.</div>');
  if(notPlayed && played.length > 1) html += `<div class="gsoc-note">${notPlayed} other${notPlayed === 1 ? '' : 's'} you follow haven't played it.</div>`;
  if(failed) html += `<div class="gsoc-note">Couldn't load ${failed} ${failed === 1 ? 'person' : 'people'}. Close and open Social to try again.</div>`;
  html += `<div class="gsoc-note">Achievements counted in ${hard ? 'hardcore' : 'softcore'}, like the rest of the app.</div>`;
  return html;
}

function setupGameSocial(card, gameId){
  const btn = card.querySelector('#modal-social-btn');
  const panel = card.querySelector('#modal-social-panel');
  if(!btn || !panel) return;
  let token = 0;
  btn.addEventListener('click', async () => {
    const opening = panel.style.display === 'none';
    panel.style.display = opening ? 'block' : 'none';
    btn.classList.toggle('open', opening);
    if(!opening) return;
    const mine = ++token;
    const hit = gameSocialCache.get(gameId);
    if(!(hit && Date.now() - hit.at < GAME_SOCIAL_MS)) panel.innerHTML = '<div class="achievements-list-loading">Loading the people you follow…</div>';
    try{
      const rows = await gameSocialLoad(gameId);
      if(mine !== token || card.dataset.gameId !== String(gameId)) return;
      panel.innerHTML = gameSocialHtml(rows);
      socialWireAvatars(panel);
    }catch(e){
      if(mine === token) panel.innerHTML = `<div class="gsoc-note">Couldn't load Social: ${esc(e.message || String(e))}</div>`;
    }
  });
}
window.setupGameSocial = setupGameSocial;
