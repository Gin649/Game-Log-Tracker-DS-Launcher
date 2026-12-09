// Revised sets: RetroAchievements sometimes adds achievements to a set after you've beaten or mastered it. Your award
// stays, but the game gets a teal asterisk in the Library and a note in its profile saying how many are new.
//
// How it's known: every achievement has the date it was made. The ones made after your award that you haven't earned
// were added since. Each beaten or mastered game is checked once, in the background and slowly (one game every few
// seconds), and again only when its number of achievements changes, which is what a revision does.
// Until a game has been checked, a mastered game with fewer achievements than the set holds is flagged anyway.
const REVISED_GAP_MS = 4000;    // between two checks
const REVISED_START_MS = 20000; // after the app opens, so it never slows the start
let revisedChecks = null;       // gameId -> { n: set size when checked, added }
let revisedQueue = [];
let revisedRunning = false;
let revisedRedraw = 0;
const revisedTried = new Set(); // asked about this session, so a game that can't be checked isn't asked again and again

const revisedKey = () => 'revised-check1:' + (typeof raUserKey === 'function' ? raUserKey() : '');
function revisedLoad(){
  if(revisedChecks && revisedChecks._for === revisedKey()) return revisedChecks;
  try{ revisedChecks = JSON.parse(localStorage.getItem(revisedKey()) || '{}') || {}; }catch(e){ revisedChecks = {}; }
  Object.defineProperty(revisedChecks, '_for', { value: revisedKey(), enumerable: false });
  return revisedChecks;
}
function revisedSave(){
  try{ localStorage.setItem(revisedKey(), JSON.stringify(revisedChecks || {})); }catch(e){}
}

const revisedAwarded = kind => kind === 'mastered' || kind === 'completed' || kind === 'beaten-hardcore' || kind === 'beaten-softcore';

// { added, mastered } when achievements were added since your award, otherwise null.
function revisedInfo(g){
  if(!g || g.customConsole || !revisedAwarded(g.HighestAwardKind)) return null;
  const total = Number(g.MaxPossible || g.NumPossibleAchievements || 0);
  if(!total) return null;
  const mastered = g.HighestAwardKind === 'mastered' || g.HighestAwardKind === 'completed';
  const rec = revisedLoad()[String(g.GameID)];
  if(rec && rec.n === total) return rec.added > 0 ? { added: rec.added, mastered } : null;
  revisedAsk(g.GameID);
  if(mastered){
    const have = g.HighestAwardKind === 'mastered' ? Number(g.NumAwardedHardcore || 0) : Number(g.NumAwarded || 0);
    if(have > 0 && have < total) return { added: total - have, mastered };
  }
  return null;
}

function revisedAsk(gameId){
  const id = Number(gameId);
  if(!id || id < 0 || revisedTried.has(id)) return;
  revisedTried.add(id);
  revisedQueue.push(id);
  if(!revisedRunning){
    revisedRunning = true;
    const wait = (performance.now() < REVISED_START_MS) ? REVISED_START_MS - performance.now() : REVISED_GAP_MS;
    setTimeout(revisedNext, wait);
  }
}

async function revisedNext(){
  const id = revisedQueue.shift();
  if(id == null || typeof creds === 'undefined' || !creds){ revisedRunning = false; return; }
  const g = typeof findLibraryGame === 'function' ? findLibraryGame(id) : null;
  const awardAt = g && revisedAwarded(g.HighestAwardKind) ? parseRADate(g.HighestAwardDate) : null;
  if(awardAt){
    try{
      const d = await raFetch('API_GetGameInfoAndUserProgress.php', { g: id, a: 1 }, { background: true });
      const list = Object.values((d && d.Achievements) || {});
      if(list.length){
        // a hardcore award counts what you earned in hardcore; a softcore one anything you earned
        const hard = g.HighestAwardKind === 'mastered' || g.HighestAwardKind === 'beaten-hardcore';
        const added = list.filter(a => {
          const made = parseRADate(a.DateCreated);
          const earned = hard ? a.DateEarnedHardcore : (a.DateEarned || a.DateEarnedHardcore);
          return made && made > awardAt && !earned;
        }).length;
        // the set size as the Library knows it, so the game is checked again when that changes
        revisedLoad()[String(id)] = { n: Number(g.MaxPossible || g.NumPossibleAchievements || list.length), added };
        revisedSave();
        if(added){
          clearTimeout(revisedRedraw);
          revisedRedraw = setTimeout(() => { if(typeof renderLibraryViews === 'function') renderLibraryViews(); }, 1500);
        }
      }
    }catch(e){
      if(e && e.rateLimited) revisedQueue.push(id); // tried again at the end
    }
  }
  if(revisedQueue.length) setTimeout(revisedNext, REVISED_GAP_MS);
  else revisedRunning = false;
}

// Only shown when the award counts in the current mode, the same as the award pill.
function revisedStar(g){
  if(!g || (typeof awardCountsInMode === 'function' && !awardCountsInMode(g.HighestAwardKind, g.GameID))) return '';
  const r = revisedInfo(g);
  if(!r) return '';
  return `<span class="revised-star" title="Set revised: ${r.added} new achievement${r.added === 1 ? '' : 's'}">*</span>`;
}

function revisedNoteHtml(g){
  const r = revisedInfo(g);
  if(!r) return '';
  const n = `${r.added} new achievement${r.added === 1 ? '' : 's'}`;
  return `<div class="revised-note"><span class="revised-star">*</span> Set revised: ${n} added since you ${r.mastered ? 'mastered' : 'beat'} it.
    Your ${r.mastered ? 'Mastered' : 'Beaten'} award stays.</div>`;
}
window.revisedStar = revisedStar;
window.revisedNoteHtml = revisedNoteHtml;
