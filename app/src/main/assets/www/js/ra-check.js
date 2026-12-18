// A line under Play when RetroAchievements won't work the way you expect in the emulator a game plays in.
//
// Before you play: the app reads the emulator's own settings (ControlsReader.raSettings) in the background when the
// profile opens, and keeps them until the file changes, so nothing waits on it. In casual it checks that RA is on and
// logged in (as you); in hardcore, that hardcore is on too. That works for emulators whose settings other apps can read
// (PPSSPP, Dolphin once its folder is picked, RetroArch only where retroarch.cfg can be read). For the others nothing
// shows before Play.
//
// While you play, for every emulator: RetroAchievements' user summary (asked once a minute by now-playing.js anyway)
// says which game it last saw you start. If it still hasn't seen this one a couple of minutes in, RA probably isn't on
// or logged in there. And in hardcore mode, an unlock that comes in as softcore means hardcore is off in the emulator.
// Both use answers the app already gets, so they cost no extra requests.
//
// The same place also says when a RetroArch core is missing a BIOS it can't start without (BiosCheck.java).
const raCheck = (function(){
  const before = new Map(); // gameId -> what the emulator's settings said
  const bios = new Map(); // gameId -> what BiosCheck said, when a BIOS is missing or wrong
  const run = { id: '', startedAt: 0, seen: false, notSeen: false, soft: false };
  const SEEN_WAIT = 150000; // RetroAchievements gets a few minutes before "hasn't seen this game start" shows

  const me = () => (typeof creds !== 'undefined' && creds && creds.username ? String(creds.username) : '');
  const hardcore = () => typeof statsMode !== 'undefined' && statsMode === 'hardcore';

  function beforeText(r){
    if(!r || !r.known) return '';
    const emu = r.emuLabel || 'the emulator';
    if(!r.enabled) return `RetroAchievements is turned off in ${emu}, so achievements won't unlock.`;
    if(!r.loggedIn) return `${emu} isn't logged in to RetroAchievements, so achievements won't unlock.`;
    const you = me();
    if(you && r.user && r.user.toLowerCase() !== you.toLowerCase()) return `${emu} is logged in to RetroAchievements as ${r.user}, not ${you}.`;
    if(hardcore() && !r.hardcore) return `You're in hardcore mode, but hardcore is off in ${emu}. Unlocks will count as softcore.`;
    return '';
  }
  function howText(r){
    if(r.emu === 'retroarch') return 'In RetroArch: Settings › Achievements. Turn on Achievements and log in there. For hardcore, also turn on Hardcore Mode.';
    return `In ${r.emuLabel}'s settings, open RetroAchievements: log in and turn achievements on. For hardcore, also turn on Hardcore Mode.`;
  }

  // The running game from here, when it's one RetroAchievements knows (not a port, not a game added by hand).
  function playing(){
    let on = false;
    try{ on = !!(thorBridge && thorBridge.gameRunning()); }catch(e){}
    const s = on && typeof thorSession !== 'undefined' ? thorSession : null;
    if(!s || s.port || !/^\d+$/.test(s.id)) return null;
    if(run.id !== s.id || run.startedAt !== s.startedAt) Object.assign(run, { id: s.id, startedAt: s.startedAt || Date.now(), seen: false, notSeen: false, soft: false });
    return run;
  }
  function duringText(id){
    const r = playing();
    if(!r || r.id !== String(id)) return '';
    if(r.soft) return "That unlock counted as softcore: hardcore is off in the emulator.";
    if(r.notSeen) return "RetroAchievements hasn't seen this game start. Check that RA is on and logged in in the emulator, and that the ROM is supported.";
    return '';
  }

  // The line in the profile: what was seen while playing first, else what the emulator's settings said.
  function draw(card){
    if(!card || !card.isConnected) return;
    const id = card.dataset.gameId;
    const during = duringText(id);
    const r = before.get(String(id));
    const text = during || beforeText(r);
    let line = card.querySelector('#modal-ra-warn');
    if(!text){ if(line) line.remove(); return; }
    const row = card.querySelector('.play-row');
    if(!row) return;
    if(!line){
      line = document.createElement('div');
      line.id = 'modal-ra-warn';
      line.className = 'rom-warn';
      (card.querySelector('#modal-rom-warn') || row).insertAdjacentElement('afterend', line);
    }
    const html = `<span>\u26A0 ${esc(text)}</span>${!during && r ? `<button type="button" class="gd-act rom-warn-fix" aria-expanded="false">How to fix it</button><span class="ra-warn-how" hidden>${esc(howText(r))}</span>` : ''}`;
    if(line.raHtml === html) return;
    line.raHtml = html;
    line.innerHTML = html;
    const btn = line.querySelector('button');
    if(btn) btn.addEventListener('click', () => {
      const how = line.querySelector('.ra-warn-how');
      how.hidden = !how.hidden;
      btn.setAttribute('aria-expanded', String(!how.hidden));
    });
  }
  // The BIOS line, under the RetroAchievements one: only when a BIOS the core needs is missing or not a good copy.
  function drawBios(card){
    if(!card || !card.isConnected) return;
    const b = bios.get(String(card.dataset.gameId));
    let line = card.querySelector('#modal-bios-warn');
    if(!b){ if(line) line.remove(); return; }
    const row = card.querySelector('.play-row');
    if(!row) return;
    const text = b.wrong
      ? `Your ${b.file} isn't a version ${b.core} knows, so this ${b.what} game may not start.`
      : `${b.what} games in ${b.core} need a BIOS (${b.file}) in RetroArch's system folder or your BIOS folder. It wasn't found, so this game won't start.`;
    if(!line){
      line = document.createElement('div');
      line.id = 'modal-bios-warn';
      line.className = 'rom-warn';
    }
    // always last of the warnings under Play
    const after = card.querySelector('#modal-ra-warn') || card.querySelector('#modal-rom-warn') || row;
    if(line.previousElementSibling !== after) after.insertAdjacentElement('afterend', line);
    line.textContent = '\u26A0 ' + text;
  }

  function redraw(){
    const card = document.getElementById('modal-card');
    if(card && document.getElementById('modal-backdrop')?.classList.contains('open')) draw(card);
    if(typeof nowPlaying !== 'undefined') nowPlaying.render();
  }

  // From the Play row (controls-card.js) when a profile opens, and again when another emulator is chosen.
  async function profile(card, game, about){
    const id = String(game.gameId || '');
    if(!/^\d+$/.test(id) || !thorBridge || typeof thorBridge.raSettings !== 'function') return;
    let r = null;
    try{ r = await smAsk('raSettings', [JSON.stringify({ gameId: Number(id), ...about })]); }catch(e){}
    if(card.dataset.gameId !== id) return;
    if(r && r.known) before.set(id, r); else before.delete(id);
    draw(card);
    drawBios(card);
    if(typeof thorBridge.biosCheck !== 'function') return;
    const neoGeo = /^arcade$/i.test(game.console || '') && typeof isNeoGeoGame === 'function' && isNeoGeoGame(game.gameId);
    let b = null;
    try{ b = await smAsk('biosCheck', [JSON.stringify({ gameId: Number(id), ...about, neoGeo })]); }catch(e){}
    if(card.dataset.gameId !== id) return;
    if(b && b.ok === false) bios.set(id, b); else bios.delete(id);
    drawBios(card);
  }

  // From now-playing.js after each user summary: did RetroAchievements see this game start?
  function summary(s){
    const r = playing();
    if(!r || r.seen) return;
    if(s && String(s.recentId) === r.id && s.recentAt >= r.startedAt - 300000){ r.seen = true; r.notSeen = false; }
    else if(Date.now() - r.startedAt > SEEN_WAIT) r.notSeen = true;
    redraw();
  }

  // From the live unlock check (gestures.js): new unlocks prove RA works, and in hardcore one in softcore is a sign.
  function unlocks(fresh){
    const r = playing();
    if(!r || !Array.isArray(fresh)) return;
    const mine = fresh.filter(a => String(a.GameID) === r.id);
    if(!mine.length) return;
    r.seen = true; r.notSeen = false;
    if(hardcore() && mine.some(a => !Number(a.HardcoreMode))) r.soft = true;
    redraw();
  }

  // A short form for the Currently playing card.
  function cardText(id){
    const r = playing();
    if(!r || r.id !== String(id)) return '';
    return r.soft ? 'Unlocks are counting as softcore' : r.notSeen ? "RetroAchievements hasn't seen this game start" : '';
  }

  return { profile, summary, unlocks, cardText };
})();
