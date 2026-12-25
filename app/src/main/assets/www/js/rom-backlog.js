// Add Game: bring in games from your ROM files. Pick files in the app's file picker, or add every game in
// a system folder. Each game is matched to the RetroAchievements list for its system by title; one that
// isn't on RA is added as a plain entry. They all go to the Backlog.

function showToast(text){
  let el = document.getElementById('glt-toast');
  if(!el){
    el = document.createElement('div');
    el.id = 'glt-toast';
    el.className = 'glt-toast';
    document.body.appendChild(el);
  }
  el.textContent = text;
  el.classList.add('show');
  clearTimeout(showToast.timer);
  showToast.timer = setTimeout(() => el.classList.remove('show'), 3500);
}

// A title with the tags, brackets and "The" taken out, for comparing a file name with RA's name.
function romMatchKey(title){
  return String(title == null ? '' : title)
    .normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/~[^~]*~/g, ' ')
    .replace(/\([^)]*\)|\[[^\]]*\]/g, ' ')
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .split(' ').filter(w => w && w !== 'the').join(' ');
}

// "Simpsons, The - Hit & Run (USA) [!]" becomes "The Simpsons - Hit & Run".
function romDisplayTitle(name){
  let t = String(name || '').replace(/\([^)]*\)|\[[^\]]*\]/g, ' ').replace(/\s+/g, ' ').trim();
  t = t.replace(/^(.+?),\s*(The|A|An)\b(.*)$/i, (m, a, art, rest) => art + ' ' + a + rest).replace(/\s+/g, ' ').trim();
  return t || String(name || '').trim();
}

function romConsoleFor(raNames, consoles){
  const key = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const names = (raNames || []).map(key).filter(Boolean);
  for(const c of consoles){
    const n = key(c.Name ?? c.name);
    if(names.includes(n)) return { id: Number(c.ID ?? c.id), name: c.Name ?? c.name };
  }
  return null;
}

// items: [{ title, folder, ra: [RA console names] }]. Returns how many games were added to the Backlog.
async function addRomsToBacklog(items){
  if(!items || !items.length) return 0;
  let consoles = [];
  try{ consoles = (await getConsoleList()) || []; }catch(e){}

  // group by RA system so each system's game list is read once
  const groups = new Map();
  items.forEach(it => {
    const c = romConsoleFor(it.ra, consoles);
    const gk = c ? 'ra:' + c.id : 'other:' + (it.ra && it.ra[0] || it.folder || '');
    if(!groups.has(gk)) groups.set(gk, { console: c, label: (it.ra && it.ra[0]) || it.folder || 'Other', items: [] });
    groups.get(gk).items.push(it);
  });

  const additions = [];
  let customSeq = 0;
  for(const grp of groups.values()){
    let byKey = null;
    if(grp.console){
      try{
        const list = await getGameListForConsole(grp.console.id);
        byKey = new Map();
        (list || []).forEach(g => {
          const raw = String(g.Title ?? g.title ?? '');
          const k = romMatchKey(raw);
          if(!k) return;
          const isHack = /~hack~/i.test(raw);
          const cur = byKey.get(k);
          if(!cur || (cur.hack && !isHack)) byKey.set(k, { g, hack: isHack });
        });
      }catch(e){ byKey = null; }
    }
    // a picked cartridge ROM is matched by its hash first: the same file RetroAchievements knows, whatever it is named
    let byHash = null;
    if(grp.console && grp.items.some(it => it.md5)){
      try{
        const hl = await getGameHashListForConsole(grp.console.id);
        byHash = new Map();
        (hl || []).forEach(g => (g.Hashes || []).forEach(h => byHash.set(String(h).toLowerCase(), g)));
      }catch(e){ byHash = null; }
    }
    // a game with no achievements isn't in that list but is still a RetroAchievements game (it shows in Recently
    // played); the full list is only read when something wasn't found
    let allByKey = null, allTried = false;
    const inAllList = async (title) => {
      if(!grp.console) return null;
      if(!allTried){
        allTried = true;
        try{
          const list = await getGameListForConsole(grp.console.id, true);
          allByKey = new Map();
          (list || []).forEach(g => {
            const raw = String(g.Title ?? g.title ?? '');
            const k = romMatchKey(raw);
            if(k && !/~hack~/i.test(raw) && !allByKey.has(k)) allByKey.set(k, g);
          });
        }catch(e){ allByKey = null; }
      }
      const g = allByKey && allByKey.get(romMatchKey(title));
      return g ? { g } : null;
    };
    for(const it of grp.items){
      const hashed = byHash && it.md5 && byHash.get(String(it.md5).toLowerCase());
      let hit = hashed ? { g: hashed } : (byKey && byKey.get(romMatchKey(it.title)));
      if(!hit && !/~hack~/i.test(it.title || '')) hit = await inAllList(it.title);
      if(hit){
        additions.push({ ra: true, g: hit.g, consoleId: grp.console.id, consoleName: grp.console.name, romPath: it.path || '' });
      }else{
        additions.push({ ra: false, title: romDisplayTitle(it.title), consoleName: grp.console ? grp.console.name : grp.label, seq: customSeq++, folder: it.folder || '', romPath: it.path || '' });
      }
    }
  }

  return enqueueTask(async () => {
    const manual = await loadManualGames();
    const existingIds = new Set(libraryData.map(x => x.GameID));
    const customKeys = new Set(libraryData.filter(x => x.customConsole).map(x => romMatchKey(x.Title) + '|' + x.ConsoleName));
    const base = Date.now() * 1000;
    const entries = [];
    additions.forEach(a => {
      if(a.ra){
        const id = Number(a.g.ID ?? a.g.id);
        if(existingIds.has(id)) return;
        existingIds.add(id);
        const raEntry = buildManualRaEntry(a.g, a.consoleId, a.consoleName);
        if(a.romPath) raEntry.romPath = a.romPath; // so Play starts this very file
        entries.push(raEntry);
      }else{
        const ck = romMatchKey(a.title) + '|' + a.consoleName;
        if(customKeys.has(ck)) return;
        customKeys.add(ck);
        entries.push({
          GameID: -(base + a.seq), // negative, so it never clashes with a real RA GameID
          Title: a.title,
          ConsoleID: null,
          ConsoleName: a.consoleName,
          ImageIcon: null, ImageBoxArt: null,
          MaxPossible: 0, NumAwarded: 0, NumAwardedHardcore: 0,
          HighestAwardKind: null, HighestAwardDate: null, MostRecentAwardedDate: null,
          pct: 0, lastPlayed: null,
          manual: true, customConsole: true,
          folder: a.folder, romPath: a.romPath, // where its ROM is, to look for its art
          genre: null, released: null,
          manualStarted: false, manualBeaten: false, manualBeatenDate: null,
        });
      }
    });
    if(entries.length){
      libraryData = [...libraryData, ...entries];
      await saveManualGames([...manual, ...entries]);
      renderLibraryViews();
    }
    showToast(`${entries.length} game${entries.length === 1 ? '' : 's'} added to your Backlog`);
    setTimeout(fillMissingCustomArt, 500);
    return entries.length;
  });
}

// Pictures for games that aren't on RetroAchievements: your frontend's media, SteamGridDB (with a key) and
// LaunchBox and SteamGridDB through the app. One game at a time, and each is only tried once a week.
const customArtWaiting = new Map(); // GameID -> resolve
let customArtRunning = false;

window.thorCustomArt = function(id, url){
  const done = customArtWaiting.get(String(id));
  if(done){ customArtWaiting.delete(String(id)); done(url || ''); }
};

function nativeCustomArt(entry){
  return new Promise(resolve => {
    const id = String(entry.GameID);
    const timer = setTimeout(() => { customArtWaiting.delete(id); resolve(''); }, 30000);
    customArtWaiting.set(id, (url) => { clearTimeout(timer); resolve(url); });
    try{ thorBridge.customArt(id, entry.Title, entry.folder || '', entry.romPath || '', entry.ConsoleName || entry.console || ''); }
    catch(e){ clearTimeout(timer); customArtWaiting.delete(id); resolve(''); }
  });
}

// Game profile pictures: your frontend's media, then LaunchBox. Resolves '' when none has
// one, so the caller keeps RetroAchievements' picture as the last fallback.
function betterBoxArt(gameId, title, consoleName, romPath){
  if(!(typeof thorBridge !== 'undefined' && thorBridge && typeof thorBridge.customArt === 'function')) return Promise.resolve('');
  let folder = '', path = romPath || '';
  try{
    const r = JSON.parse(thorBridge.findRom(JSON.stringify({ title, console: consoleName })));
    if(r && r.found){ folder = r.folder || ''; path = path || r.path || ''; }
  }catch(e){}
  return nativeCustomArt({ GameID: 'modal-' + gameId, Title: title, folder, romPath: path, ConsoleName: consoleName }).then(url => {
    // An empty answer can just mean ScreenScraper was busy or the phone was offline, so a cover found before is kept
    // rather than dropping back to RetroAchievements' picture (for arcade games that is usually a screenshot).
    try{ if(url) localStorage.setItem('betterArt3:' + gameId, url); }catch(e){}
    return url || window.cachedBoxArt(gameId);
  });
}
window.cachedBoxArt = function(gameId){ try{ return localStorage.getItem('betterArt3:' + gameId) || ''; }catch(e){ return ''; } };
window.betterBoxArt = betterBoxArt;

// Games added before this knew about RetroAchievements games without achievements: a plain entry that RA does have
// becomes the RA game (its own profile, and it moves to the Library once played).
async function relinkCustomGames(){
  if(typeof creds === 'undefined' || !creds) return false;
  const WEEK = 7 * 24 * 60 * 60 * 1000;
  const cands = libraryData.filter(g => g.manual && g.customConsole && !(g.raChecked && Date.now() - g.raChecked < WEEK));
  if(!cands.length) return false;
  let consoles = [];
  try{ consoles = (await getConsoleList()) || []; }catch(e){ return false; }
  const lists = new Map();
  const swaps = [];
  for(const g of cands){
    const c = romConsoleFor([g.ConsoleName], consoles);
    let hit = null;
    if(c && !/~hack~/i.test(g.Title || '')){
      if(!lists.has(c.id)){
        let m = null;
        try{
          const list = await getGameListForConsole(c.id, true);
          m = new Map();
          (list || []).forEach(x => {
            const raw = String(x.Title ?? x.title ?? '');
            const k = romMatchKey(raw);
            if(k && !/~hack~/i.test(raw) && !m.has(k)) m.set(k, x);
          });
        }catch(e){ m = null; }
        lists.set(c.id, m);
      }
      const m = lists.get(c.id);
      hit = m ? m.get(romMatchKey(g.Title)) : null;
      if(!m) continue; // the list couldn't be read: try again next time
    }
    swaps.push({ g, c, hit });
  }
  if(!swaps.length) return false;
  let changed = false;
  await enqueueTask(async () => {
    const manual = await loadManualGames();
    for(const { g, c, hit } of swaps){
      const mi = manual.findIndex(x => x.GameID === g.GameID);
      const li = libraryData.findIndex(x => x.GameID === g.GameID);
      if(!hit){
        if(mi >= 0) manual[mi].raChecked = Date.now();
        if(li >= 0) libraryData[li].raChecked = Date.now();
        continue;
      }
      changed = true;
      const e = buildManualRaEntry(hit, c.id, c.name);
      // the time played and the beaten date from before stay with the game, shown in its profile
      await rememberPreRa(e.GameID, li >= 0 ? libraryData[li] : g);
      if(g.romPath) e.romPath = g.romPath;
      if(g.manualStarted) e.manualStarted = true;
      const dup = libraryData.some(x => x.GameID === e.GameID);
      if(mi >= 0){ if(dup) manual.splice(mi, 1); else manual[mi] = e; }
      if(li >= 0){ if(dup) libraryData.splice(li, 1); else libraryData[li] = e; }
    }
    await saveManualGames(manual);
  });
  if(changed) renderLibraryViews();
  return changed;
}

// IGDB's cover for a game when nothing on the device or LaunchBox has one. Only an exact title match is used.
async function igdbCoverFor(title){
  try{
    const results = await searchIgdbGames(title);
    const want = romMatchKey(title);
    const hit = results.find(g => g.cover && romMatchKey(g.name) === want);
    return hit ? hit.cover : '';
  }catch(e){ return ''; }
}

// Covers saved on another device whose file isn't on this one (see artHere in ra-api.js).
const artChecked = new Map(); // address -> true when its file isn't here; each is checked once per start
function saveArtHere(){ try{ localStorage.setItem(ART_HERE_KEY, JSON.stringify(artHere)); }catch(e){} }
function checkArtFiles(urls){
  if(!thorBridge || typeof thorBridge.artMissing !== 'function') return;
  const fresh = [...new Set(urls)].filter(u => /^https?:\/\/[^/]+\/art\//.test(u || '') && !artChecked.has(u));
  if(!fresh.length) return;
  let gone;
  try{ gone = new Set(JSON.parse(thorBridge.artMissing(JSON.stringify(fresh)))); }catch(e){ return; }
  let back = false;
  fresh.forEach(u => {
    artChecked.set(u, gone.has(u));
    if(!gone.has(u) && artHere[u]){ delete artHere[u]; back = true; } // the file is here again (an SD card put back)
  });
  if(back) saveArtHere();
}
const artNotHere = (g) => { const u = g.ImageBoxArt || g.ImageIcon; checkArtFiles([u]); return artChecked.get(u) === true; };

// Finds this device's own cover for such a game. The saved address stays as it is, for the device it came from.
async function coverForHere(g){
  const DAY = 24 * 60 * 60 * 1000;
  const urls = [...new Set([g.ImageIcon, g.ImageBoxArt].filter(Boolean))];
  const known = artHere[urls[0]];
  if(known && (known.url || Date.now() - known.tried < DAY)) return known.url || '';
  if(navigator.onLine === false) return '';
  const url = await nativeCustomArt(g) || await igdbCoverFor(g.Title);
  checkArtFiles(urls);
  urls.forEach(u => { if(artChecked.get(u)) artHere[u] = { url, tried: Date.now() }; });
  saveArtHere();
  return url;
}
async function fillArtFromElsewhere(){
  checkArtFiles(libraryData.flatMap(g => [g.ImageIcon, g.ImageBoxArt]));
  let found = 0;
  for(const g of libraryData.filter(g => g.manual && artNotHere(g))){
    const had = (artHere[g.ImageIcon] || {}).url;
    const url = await coverForHere(g);
    if(url && !had && ++found % 8 === 0) renderLibraryViews();
  }
  if(found) renderLibraryViews();
}

async function fillMissingCustomArt(){
  try{ await relinkCustomGames(); }catch(e){}
  if(customArtRunning || typeof creds === 'undefined' || !creds) return;
  customArtRunning = true;
  try{ await fillArtFromElsewhere(); }catch(e){}
  customArtRunning = false;
  const WEEK = 7 * 24 * 60 * 60 * 1000;
  // a RAWG picture is a screenshot: look once more for a real cover for those
  const shot = g => /rawg\.io/.test(g.ImageIcon || '') && g.artVer !== 2;
  const todo = libraryData.filter(g => g.manual && g.customConsole && (!g.ImageIcon || shot(g)) && (shot(g) || !(g.artTried && Date.now() - g.artTried < WEEK)));
  if(!todo.length) return;
  customArtRunning = true;
  let found = 0;
  // what was tried is written to the saved list a few games at a time
  const tried = new Map(); // GameID -> { artTried, url }
  const saveTried = async () => {
    if(!tried.size) return;
    const batch = new Map(tried);
    tried.clear();
    await enqueueTask(async () => {
      const manual = await loadManualGames();
      batch.forEach((t, id) => {
        [libraryData.find(x => x.GameID === id), manual.find(x => x.GameID === id)].forEach(e => {
          if(!e) return;
          e.artTried = t.artTried;
          e.artVer = 2;
          if(t.url){ e.ImageIcon = t.url; e.ImageBoxArt = t.url; }
        });
      });
      await saveManualGames(manual);
    });
  };
  try{
    for(const g of todo){
      let url = '';
      if(thorBridge && typeof thorBridge.customArt === 'function') url = await nativeCustomArt(g);
      if(!url) url = await igdbCoverFor(g.Title);
      tried.set(g.GameID, { artTried: Date.now(), url });
      if(tried.size >= 8) await saveTried();
      if(url && ++found % 8 === 0) renderLibraryViews();
    }
  }finally{
    try{ await saveTried(); }catch(e){}
    customArtRunning = false;
  }
  if(found) renderLibraryViews();
}

// The page's side of the app's file picker.
window.thorRomsPicked = function(json){
  let items = [];
  try{ items = JSON.parse(json); }catch(e){}
  addRomsToBacklog(items);
};

function setupRomBacklogSection(){
  const box = document.getElementById('addgame-roms');
  if(!box || !thorBridge || typeof thorBridge.pickRoms !== 'function') return;
  box.style.display = 'block';
  const inApp = () => window.RomPick && typeof thorBridge.romSystems === 'function';
  // both open the app's own list of your ROMs folder (rom-picker.js); the system file picker is the fallback
  box.querySelector('#addgame-pick-roms').addEventListener('click', () => {
    if(inApp()) window.RomPick.open('pick');
    else{ try{ thorBridge.pickRoms(); }catch(e){} }
  });
  box.querySelector('#addgame-all-toggle').addEventListener('click', () => {
    if(inApp()) window.RomPick.open('folder');
  });
}
setupRomBacklogSection();
