// Loading scripts only when they are needed, so the app starts with less to read.
// Help and the ROM patcher are big and most visits never open them.

const lazyScripts = {};
// Adds a script once and resolves when it has run. A failed load can be tried again later.
function loadScriptOnce(src){
  if(!lazyScripts[src]){
    lazyScripts[src] = new Promise((resolve, reject) => {
      const tag = document.createElement('script');
      tag.src = src;
      tag.onload = () => resolve();
      tag.onerror = () => { delete lazyScripts[src]; tag.remove(); reject(new Error('Could not load ' + src)); };
      document.body.appendChild(tag);
    });
  }
  return lazyScripts[src];
}

// Help: the words first, then the booklet that shows them.
function loadHelp(){
  return loadScriptOnce('js/help-content.js').then(() => loadScriptOnce('js/help.js'));
}
document.addEventListener('DOMContentLoaded', () => {
  const btn = document.getElementById('btn-help-open');
  if(btn) btn.addEventListener('click', () => {
    if(window.HelpBook) return; // help.js has its own click handler once it is in
    loadHelp().then(() => { if(window.HelpBook) window.HelpBook.open(); }).catch(() => {});
  });
  // Help also checks the website for a newer guide about 20 seconds after start, so it is read in quietly
  // once the app has settled, rather than at start.
  setTimeout(() => { loadHelp().catch(() => {}); }, 15000);
});
