// Moving from the web app. The web app's About has "Move to the Android app": it saves GameLogTracker-move.json to
// Downloads (everything except the RetroAchievements Web API key) and opens the APK download. Once this app is set up,
// Last Played finds that file and offers to bring it over, with the same import the Data window uses.
(function(){
  const tb = window.ThorBridge;
  if(!tb || typeof tb.moveFileFind !== 'function') return;
  const SKIP_KEY = 'web-move-skipped'; // the file's date, once the user said No thanks to it

  function find(){
    try{ const raw = tb.moveFileFind(); return raw ? JSON.parse(raw) : null; }catch(e){ return null; }
  }

  function showBar(){
    const file = find();
    if(!file || !file.path) return;
    try{ if(localStorage.getItem(SKIP_KEY) === String(file.modified)) return; }catch(e){}
    const tab = document.getElementById('tab-overview');
    if(!tab || document.getElementById('web-move-bar')) return;
    const when = new Date(Number(file.modified) || Date.now());
    const day = typeof formatDay === 'function' ? formatDay(when) : when.toDateString();
    const bar = document.createElement('div');
    bar.id = 'web-move-bar';
    bar.className = 'crash-bar';
    bar.innerHTML = `<div class="crash-bar-text">Bring over your web app data?
        <span class="crash-bar-sub">Found your "Move to the Android app" file from ${day} in Downloads. Your library, backlog,
        play logs and settings come over. Your RetroAchievements key stays the one you entered here.</span></div>
      <div class="crash-bar-btns"><button type="button" class="crash-send">Bring it over</button><button type="button" class="crash-skip">No thanks</button></div>`;
    const crash = document.getElementById('crash-bar');
    tab.insertBefore(bar, crash ? crash.nextSibling : tab.firstChild);
    const text = bar.querySelector('.crash-bar-text');
    bar.querySelector('.crash-skip').addEventListener('click', () => {
      try{ localStorage.setItem(SKIP_KEY, String(file.modified)); }catch(e){}
      bar.remove();
    });
    const go = bar.querySelector('.crash-send');
    go.addEventListener('click', async () => {
      go.disabled = true;
      go.textContent = 'Bringing it over…';
      try{
        const payload = readDeviceBackup(file.path);
        if(!payload || payload.app !== 'Game Log Tracker') throw new Error("That file isn't a Game Log Tracker move file.");
        const launcher = await importPayload(payload);
        // it was only a copy for the move, so it doesn't stay in Downloads
        try{ tb.backupDelete(file.path); }catch(e){}
        const note = restoreDoneNote(launcher);
        text.textContent = 'Your web app data is here. ' + (note.text === 'Restored. Reloading…' ? 'Reloading…' : note.text);
        bar.querySelector('.crash-bar-btns').remove();
        setTimeout(() => window.location.reload(), Math.max(1500, note.wait));
      }catch(err){
        go.disabled = false;
        go.textContent = 'Try again';
        text.firstChild.textContent = (err && err.message ? err.message : "Couldn't bring it over.") + ' ';
      }
    });
  }
  if(document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => setTimeout(showBar, 1800));
  else setTimeout(showBar, 1800);
})();
