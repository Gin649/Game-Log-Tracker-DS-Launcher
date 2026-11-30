// Revised sets: RetroAchievements sometimes adds achievements to a set after you've beaten or mastered it. Your award
// stays, but the game gets a teal asterisk in the Library and a note in its profile saying how many are new.
//   Mastered: you have fewer than the set now holds.
//   Beaten: the set is bigger than it was when the app first saw your award (remembered on this device).
const REVISED_KEY = 'set-size-at-award';
let revisedSizes = null;
function revisedLoad(){
  if(revisedSizes) return revisedSizes;
  try{ revisedSizes = JSON.parse(localStorage.getItem(REVISED_KEY) || '{}') || {}; }catch(e){ revisedSizes = {}; }
  return revisedSizes;
}
let revisedSaveTimer = 0;
function revisedSave(){
  clearTimeout(revisedSaveTimer);
  revisedSaveTimer = setTimeout(() => { try{ localStorage.setItem(REVISED_KEY, JSON.stringify(revisedSizes || {})); }catch(e){} }, 500);
}

// { added, mastered } when the set has grown since your award, otherwise null.
function revisedInfo(g){
  if(!g || g.customConsole) return null;
  const kind = g.HighestAwardKind;
  const total = Number(g.MaxPossible || g.NumPossibleAchievements || 0);
  if(!kind || !total) return null;
  if(kind === 'mastered' || kind === 'completed'){
    const have = kind === 'mastered' ? Number(g.NumAwardedHardcore || 0) : Number(g.NumAwarded || 0);
    return have > 0 && have < total ? { added: total - have, mastered: true } : null;
  }
  if(kind === 'beaten-hardcore' || kind === 'beaten-softcore'){
    const sizes = revisedLoad();
    const id = String(g.GameID);
    const base = Number(sizes[id] || 0);
    if(!base || total < base){ sizes[id] = total; revisedSave(); return null; }
    return total > base ? { added: total - base, mastered: false } : null;
  }
  return null;
}

// Only shown when the award counts in the current mode, the same as the award pill.
function revisedStar(g){
  const r = revisedInfo(g);
  if(!r || (typeof awardCountsInMode === 'function' && !awardCountsInMode(g.HighestAwardKind))) return '';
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
