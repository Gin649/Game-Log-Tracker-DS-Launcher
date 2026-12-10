// Crash reports (launcher only). If the app closed unexpectedly last time, the app kept a report of what went wrong on
// the device. Last Played then shows a small bar: Send report or Don't send. Nothing is sent without one of those, unless
// "Always send crash reports" is on in Launcher Settings (then the app sends it by itself and no bar shows).
// Script errors here are passed to the app too, only to go along with a crash report. They are never sent alone.
(function(){
  const tb = window.ThorBridge;
  if(!tb || typeof tb.crashPending !== 'function') return;

  let lastErr = '';
  function note(text){
    text = String(text || '').slice(0, 800);
    if(!text || text === lastErr) return;
    lastErr = text;
    try{ tb.jsError(text); }catch(e){}
  }
  window.addEventListener('error', (e) => {
    const where = e.filename ? String(e.filename).split('/').pop() + ':' + e.lineno + ':' + e.colno : '';
    note((e.message || 'Error') + (where ? ' @ ' + where : '') + (e.error && e.error.stack ? '\n' + e.error.stack : ''));
  });
  window.addEventListener('unhandledrejection', (e) => {
    const r = e.reason;
    note('Unhandled: ' + (r && (r.stack || r.message) ? (r.stack || r.message) : String(r)));
  });

  // Where the user is, so a report can say which screen was open
  window.crashScreen = function(name){ try{ tb.crashScreen(String(name || '')); }catch(e){} };

  function showBar(){
    let info = null;
    try{ const raw = tb.crashPending(); info = raw ? JSON.parse(raw) : null; }catch(e){ info = null; }
    if(!info || info.auto) return; // Always send is on: the app is sending it already
    const tab = document.getElementById('tab-overview');
    if(!tab || document.getElementById('crash-bar')) return;
    const bar = document.createElement('div');
    bar.id = 'crash-bar';
    bar.className = 'crash-bar';
    bar.innerHTML = `<div class="crash-bar-text">Game Log Tracker closed unexpectedly last time. Send a report so it can be fixed?
        <span class="crash-bar-sub">It has the error, app version and device model. Never your username, keys or game files.</span></div>
      <div class="crash-bar-btns"><button type="button" class="crash-send">Send report</button><button type="button" class="crash-skip">Don't send</button></div>`;
    tab.insertBefore(bar, tab.firstChild);
    const text = bar.querySelector('.crash-bar-text');
    bar.querySelector('.crash-skip').addEventListener('click', () => {
      try{ tb.crashDiscard(); }catch(e){}
      bar.remove();
    });
    const send = bar.querySelector('.crash-send');
    send.addEventListener('click', async () => {
      send.disabled = true;
      send.textContent = 'Sending…';
      const res = typeof nativeDescribe === 'function' ? await nativeDescribe('crash-send', '', '') : '';
      if(res === 'ok'){
        text.textContent = 'Report sent. Thank you!';
        bar.querySelector('.crash-bar-btns').remove();
        setTimeout(() => bar.remove(), 4000);
      }else{
        send.disabled = false;
        send.textContent = 'Try again';
        text.firstChild.textContent = "Couldn't send the report. Check the connection and try again. ";
      }
    });
  }
  if(document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => setTimeout(showBar, 1500));
  else setTimeout(showBar, 1500);
})();
