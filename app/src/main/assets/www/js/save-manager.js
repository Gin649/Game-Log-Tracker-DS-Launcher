// Save Manager: the last section of a game's profile, inside the Android app only. It shows the game's in-game save
// for RetroArch, WatermelonDS, melonDS, Joey64, Azahar, PPSSPP and ARMSX2 (and the PS2 emulators like it, with folder
// memory cards), plus RetroArch's auto save state (no other save states), and
// lets you back them up (one copy on this device in GameLogTracker/Backup saves and one on Google Drive when cloud sync
// is on), share the save, import (the save and auto state come in together, and what was there is kept first) and go
// back to the old save. The work is done by the app (SaveManager.java); nothing
// loads until the section is opened, and nothing can be changed while a game is running.
const SM_DISCORD = 'https://discord.gg/Ebe4EVKQFR';
const SM_3DS = ['azahar', 'azahar_rf'];
const SM_PS2 = ['armsx2', 'armsx2_nightly', 'nethersx2'];

function saveManagerHtml(){
  if(typeof thorBridge === 'undefined' || !thorBridge || typeof thorBridge.savesInfo !== 'function') return '';
  return `
      <button class="btn-view-achievements" id="modal-saves-btn"><span class="arrow">▸</span> Save Manager</button>
      <div class="guide-panel sm-panel" id="modal-saves-panel" style="display:none;"></div>`;
}

// Calls to the app answer through window.thorDescription (game-details.js), like its other background work.
function smAsk(method, args){
  return new Promise(resolve => {
    const id = 'sm' + (++descSeq);
    const timer = setTimeout(() => { descWaiting.delete(id); resolve({ ok: false, message: 'The app took too long to answer. Try again.' }); }, 120000);
    descWaiting.set(id, text => {
      clearTimeout(timer);
      try{ resolve(JSON.parse(text || '{}')); }catch(e){ resolve({ ok: false, message: 'Something went wrong.' }); }
    });
    try{ thorBridge[method](id, ...args); }
    catch(e){ clearTimeout(timer); descWaiting.delete(id); resolve({ ok: false, message: 'Something went wrong.' }); }
  });
}

// Dates: "Today, 9:12 am", "Yesterday, 8:40 pm", "Dec 2, 8:40 pm", and the year only when it isn't this year.
function smDate(ms){
  if(!ms) return '';
  const d = new Date(ms);
  const now = new Date();
  const time = d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }).replace('AM', 'am').replace('PM', 'pm');
  const day = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const then = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const diff = Math.round((day - then) / 86400000);
  if(diff === 0) return 'Today, ' + time;
  if(diff === 1) return 'Yesterday, ' + time;
  const opts = { month: 'short', day: 'numeric' };
  if(d.getFullYear() !== now.getFullYear()) opts.year = 'numeric';
  return d.toLocaleDateString('en-US', opts) + ', ' + time;
}

function smSize(bytes){
  if(bytes >= 1048576) return (bytes / 1048576).toFixed(1).replace(/\.0$/, '') + ' MB';
  return Math.max(1, Math.round(bytes / 1024)) + ' KB';
}

function smHtml(s, importOpen){
  const e = esc;
  if(s.noRom || (!s.ok && !('supported' in s))) return `<div class="sm-note">${e(s.message || 'Save Manager isn\'t available for this game.')}</div>`;
  const where = `<div class="sm-where">${e(s.emuLabel || '')}${s.core ? ' · ' + e(s.core) + ' core' : ''}</div>`;
  if(!s.supported){
    return where + `<div class="sm-note">Saves for this emulator are kept where other apps can't reach them or Game Log Tracker has not been
      configured for it. Use the emulator's own export and ask for it to be added on the <a href="${SM_DISCORD}" target="_blank" rel="noopener">Discord</a>.</div>`;
  }
  if(s.needFolder){
    return where + `<div class="sm-note">${SM_3DS.includes(s.emu)
      ? 'Where is Azahar\'s user folder? Choose the folder you picked when you first set up Azahar (it has an sdmc folder in it).'
      : s.emu === 'ppsspp'
      ? 'Where is PPSSPP\'s memory stick folder? Choose the folder set in PPSSPP\'s settings (it has a PSP folder with SAVEDATA in it).'
      : SM_PS2.includes(s.emu)
      ? `Where are ${e(s.emuLabel)}'s memory cards? Choose its memcards folder. Save Manager works with folder memory cards (set in ${e(s.emuLabel)}'s memory card settings).`
      : `Where does ${e(s.emuLabel)} keep its saves? Choose the folder you picked in ${e(s.emuLabel)}'s settings.`}</div>
      <button class="sm-act sm-wide" data-sm="folder">Choose folder</button>`;
  }
  const what = s.hasState ? 'save and auto save state' : 'save';
  let h = where + `<div class="sm-intro">${s.auto
    ? `Your ${what} ${s.hasState ? 'are' : 'is'} backed up each time you close the game. To use a save from another device or a friend, press Import.`
    : `Press Back up to keep a copy of your ${what}. To use a save from another device or a friend, press Import.`}</div>`;
  if(s.problem) h += `<div class="sm-note">${e(s.problem)}</div>`;
  if(s.save){
    h += `<div class="sm-row"><span class="sm-ico" aria-hidden="true">▣</span><div class="sm-name">In-game save
      <small>${smSize(s.save.size)}${s.save.files > 1 ? ' · ' + s.save.files + ' files' : ''} · ${smDate(s.save.modified)}</small></div></div>`;
  }
  if(s.state){
    h += `<div class="sm-row"><span class="sm-ico" aria-hidden="true">◷</span><div class="sm-name">Auto save state
      <small>${smSize(s.state.size)} · ${smDate(s.state.modified)}</small></div></div>`;
  }
  if(s.save || s.state){
    // found something, so no "no save" note
  }else if(!s.problem && !s.folder && !['watermelonds', 'melonds'].includes(s.emu)){
    // no save folder chosen yet: the save is most likely somewhere the app hasn't been told about
    h += `<div class="sm-note">No save found. If you've already saved in game, choose ${e(s.emuLabel)}'s save folder below. You only need to do this once.</div>`;
  }else if(!s.problem){
    h += `<div class="sm-note">No in-game save yet. Saves from games that use a battery appear here once you've saved in game.</div>`;
  }
  if(s.backup || s.drive || s.cloud || (s.auto && (s.save || s.state))){
    h += `<div class="sm-box"><div class="sm-k">Backups</div>
      <div class="sm-line"><span>This device</span><b>${s.backup ? smDate(s.backup.modified) : 'None yet'}</b></div>
      ${s.cloud ? `<div class="sm-line"><span>Google Drive</span><b>${s.drive ? smDate(s.drive.modified) + (s.drive.device ? ' · ' + e(s.drive.device) : '')
        : (s.driveSignIn ? 'Sign in again in Cloud sync' : (s.driveError ? 'Couldn\'t check' : 'None yet'))}</b></div>` : ''}
      ${s.auto ? `<div class="sm-auto">${s.autoAt ? 'Backed up automatically: ' + smDate(s.autoAt) : `Backed up automatically each time you close the game, when the ${what} changed`}</div>` : ''}
    </div>`;
  }
  if(s.running){
    h += `<div class="sm-note sm-gold">Please close the game to manage your saves.</div>`;
  }else{
    h += `<div class="sm-grid">
      ${s.save || s.state ? '<button class="sm-act" data-sm="backup">Back up</button>' : ''}
      ${s.save ? '<button class="sm-act" data-sm="share">Share</button>' : ''}
      ${s.canImport ? '<button class="sm-act" data-sm="import">Import</button>' : ''}
      ${s.old ? '<button class="sm-act sm-undo" data-sm="goback">Go back to old save</button>' : ''}
    </div>`;
    if(s.old) h += `<div class="sm-small">Old save: your save from before the last import (${smDate(s.old.modified)})</div>`;
    if(importOpen && s.canImport){
      const newest = [s.drive && ['drive', s.drive.modified], s.backup && ['device', s.backup.modified]].filter(Boolean).sort((a, b) => b[1] - a[1])[0];
      h += `<div class="sm-import"><div class="sm-title">Import a save</div>
        <div class="sm-small">${s.hasState
          ? 'The save and auto save state come in together. What you have now is kept first, so you can go back to it.'
          : 'Your current save is kept first, so you can go back to it.'}</div>
        ${s.drive ? `<button class="sm-row sm-pick" data-sm="from-drive"><div class="sm-name">From Google Drive
          <small>${smDate(s.drive.modified)}${s.drive.device ? ' · from ' + e(s.drive.device) : ''}</small></div>${newest && newest[0] === 'drive' ? '<span class="sm-new">NEWEST</span>' : '<span class="sm-chev">›</span>'}</button>` : ''}
        ${s.backup ? `<button class="sm-row sm-pick" data-sm="from-device"><div class="sm-name">From this device
          <small>${smDate(s.backup.modified)}</small></div>${newest && newest[0] === 'device' && s.drive ? '<span class="sm-new">NEWEST</span>' : '<span class="sm-chev">›</span>'}</button>` : ''}
        ${s.previous ? `<button class="sm-row sm-pick" data-sm="from-previous"><div class="sm-name">Previous backup
          <small>${smDate(s.previous.modified)} · the backup before the latest one</small></div><span class="sm-chev">›</span></button>` : ''}
        <button class="sm-row sm-pick" data-sm="from-file"><div class="sm-name">From a shared file<small>${s.hasState ? 'A save or auto save state (.state.auto) a friend sent you' : 'A save a friend sent you'}</small></div><span class="sm-chev">›</span></button>
        <div class="sm-end"><button class="btn-ghost" data-sm="cancel">Cancel</button></div>
        <input type="file" class="sm-file" style="display:none">
      </div>`;
    }
  }
  h += `<div class="sm-warn">Unlocking achievements with someone else's save goes against RetroAchievements rules.</div>`;
  if(s.pickable){
    const label = SM_3DS.includes(s.emu) ? 'Azahar folder: ' : s.emu === 'ppsspp' ? 'PPSSPP folder: ' : SM_PS2.includes(s.emu) ? 'Memory card folder: ' : 'Save folder: ';
    h += `<div class="sm-folder">${s.folder ? label + e(s.folder) : (['watermelonds', 'melonds'].includes(s.emu) ? 'Saves next to the game' : '')}
      <button class="sm-link" data-sm="folder">${s.folder ? 'Change' : 'Choose a save folder'}</button></div>`;
  }
  return h;
}

function setupSaveManager(card, game){
  const btn = card.querySelector('#modal-saves-btn');
  const panel = card.querySelector('#modal-saves-panel');
  if(!btn || !panel) return;
  const args = JSON.stringify({ gameId: Number(game.gameId) || 0, title: game.title || '', console: game.console || '', file: game.file || '' });
  let state = null;
  let importOpen = false;
  let busy = false;
  const alive = () => card.dataset.gameId === String(game.gameId);

  const draw = () => { if(alive() && state) panel.innerHTML = smHtml(state, importOpen); };
  const load = async () => {
    panel.innerHTML = '<div class="achievements-list-loading">Looking for saves…</div>';
    const s = await smAsk('savesInfo', [args]);
    if(!alive()) return;
    state = s;
    draw();
  };
  // runs a change, then shows the answer's state and message
  const act = async (method, extra, done) => {
    if(busy) return;
    busy = true;
    panel.classList.add('sm-busy');
    const s = await smAsk(method, [args, ...extra]);
    busy = false;
    panel.classList.remove('sm-busy');
    if(!alive()) return;
    if('supported' in s) state = s;
    if(done && done(s)) return;
    importOpen = false;
    draw();
    if(s.message && typeof showToast === 'function') showToast(s.message);
  };

  btn.addEventListener('click', () => {
    const opening = panel.style.display === 'none';
    panel.style.display = opening ? 'block' : 'none';
    btn.classList.toggle('open', opening);
    if(opening) load();
  });

  panel.addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-sm]');
    if(!b || busy) return;
    const what = b.dataset.sm;
    if(what === 'folder'){
      if(state && state.emu) thorBridge.savesPickFolder(state.emu);
    }else if(what === 'backup'){
      act('savesBackup', [false], s => {
        if(!s.confirmOlder) return false;
        thorChoice('Replace your backup?', 'This save is older than your backup from ' + smDate(s.backupDate) + '. Replace it?', [
          ['Replace it', () => act('savesBackup', [true])],
        ]);
        draw();
        return true;
      });
    }else if(what === 'share'){
      act('savesShare', []);
    }else if(what === 'import'){
      importOpen = !importOpen;
      draw();
    }else if(what === 'cancel'){
      importOpen = false;
      draw();
    }else if(what === 'from-drive'){
      act('savesImport', ['drive', '', '']);
    }else if(what === 'from-device'){
      act('savesImport', ['device', '', '']);
    }else if(what === 'from-previous'){
      act('savesImport', ['previous', '', '']);
    }else if(what === 'from-file'){
      const input = panel.querySelector('.sm-file');
      if(!input) return;
      input.onchange = () => {
        const f = input.files && input.files[0];
        if(!f) return;
        if(f.size > 64 * 1048576){ showToast('That file is too big to be a save.'); return; }
        const fr = new FileReader();
        fr.onload = () => act('savesImport', ['file', f.name, String(fr.result).split(',')[1] || '']);
        fr.readAsDataURL(f);
      };
      input.click();
    }else if(what === 'goback'){
      const st = state && state.hasState;
      thorChoice('Go back to old save?', st
        ? 'Your save and auto save state from before the last import go back in place. The ones there now become the old save.'
        : 'Your save from before the last import goes back in place. The save there now becomes the old save.', [
        ['Go back', () => act('savesGoBack', [])],
      ]);
    }
  });

  // a folder picked for an emulator: the open profile looks again
  smReload = () => { if(alive() && panel.style.display !== 'none') load(); };
}
let smReload = null;
window.thorSaveFolder = function(){ if(smReload) smReload(); };
window.setupSaveManager = setupSaveManager;
