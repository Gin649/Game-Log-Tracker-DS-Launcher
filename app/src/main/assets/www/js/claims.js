// "Set in Development" in the profile of a game with no achievements yet, when someone on RetroAchievements has
// claimed it to make a set. Tapping the badge shows who is making it, when they started, and how long the claim
// runs. RetroAchievements' list of active claims is kept for six hours.
const CLAIMS_MAX_AGE = 6 * 3600 * 1000;
let claimsLoading = null;

async function raActiveClaims(){
  try{
    const r = await window.storage.get('ra-claims', false);
    const s = r && r.value ? JSON.parse(r.value) : null;
    if(s && Date.now() - s.ts < CLAIMS_MAX_AGE) return s.list;
  }catch(e){}
  if(claimsLoading) return claimsLoading;
  claimsLoading = (async () => {
    try{
      const data = await raFetch('API_GetActiveClaims.php', {});
      const list = (Array.isArray(data) ? data : []).map(c => ({
        gameId: Number(c.GameID), title: String(c.GameTitle || ''), console: String(c.ConsoleName || ''),
        user: String(c.User || ''), jr: !!Number(c.UserIsJrDev), setType: Number(c.SetType) || 0,
        claimType: Number(c.ClaimType) || 0, created: c.Created || '', done: c.DoneTime || '',
      }));
      try{ await window.storage.set('ra-claims', JSON.stringify({ ts: Date.now(), list }), false); }catch(e){}
      return list;
    }catch(e){ return []; }
  })().finally(() => { claimsLoading = null; });
  return claimsLoading;
}

const claimKey = t => (typeof romMatchKey === 'function' ? romMatchKey(t) : String(t || '').toLowerCase().replace(/[^a-z0-9]/g, ''));
const consoleKey = c => String(c || '').toLowerCase().replace(/[^a-z0-9]/g, '');

// The claims for one game: by its RetroAchievements ID, or for a game you added by hand, by title and console.
function claimsFor(list, o){
  if(o.raId) return list.filter(c => c.gameId === Number(o.raId));
  const t = claimKey(o.title), ck = consoleKey(o.console);
  return list.filter(c => claimKey(c.title) === t && (!ck || !consoleKey(c.console) || consoleKey(c.console) === ck
    || consoleKey(c.console).includes(ck) || ck.includes(consoleKey(c.console))));
}

function claimDate(s){
  const t = Date.parse(String(s).replace(' ', 'T') + 'Z');
  return t ? new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : '';
}

async function showSetInDevelopment(card, o){
  if(!card || typeof creds === 'undefined' || !creds || !creds.username) return;
  const gid = String(card.dataset.gameId);
  const mine = claimsFor(await raActiveClaims(), o);
  if(!mine.length || !card.isConnected || String(card.dataset.gameId) !== gid) return;
  const status = card.querySelector('.gp-status');
  if(!status || status.querySelector('.gp-dev-badge')) return;

  const badge = document.createElement('button');
  badge.type = 'button';
  badge.className = 'pill pill-gold gp-dev-badge';
  badge.textContent = 'Set in Development';
  status.appendChild(badge);

  const info = document.createElement('div');
  info.className = 'gp-dev-info';
  info.style.display = 'none';
  const lines = mine.map(c => {
    const who = `${esc(c.user)}${c.jr ? ' (junior developer)' : ''}`;
    const role = c.claimType === 1 ? 'helping make it' : 'making it';
    const kind = c.setType === 1 ? 'a revision of the existing set' : 'a new achievement set';
    return `<p><b>${who}</b> is ${role}: ${kind}.${c.created ? ` Started ${claimDate(c.created)}.` : ''}${c.done ? ` Claim runs until ${claimDate(c.done)}.` : ''}</p>`;
  }).join('');
  const raId = mine[0].gameId;
  info.innerHTML = `${lines}<p class="gp-dev-note">Achievements could arrive any time before the claim ends, or later if it's extended.</p>`
    + (raId ? `<a href="https://retroachievements.org/game/${raId}" target="_blank" rel="noopener">See it on RetroAchievements ↗</a>` : '');
  status.insertAdjacentElement('afterend', info);
  badge.addEventListener('click', () => { info.style.display = info.style.display === 'none' ? '' : 'none'; });
}
