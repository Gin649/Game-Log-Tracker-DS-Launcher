// Screen motion: tabs slide in from the side you moved to, a game's profile zooms in as the page behind zooms
// through and fades, other windows fade and rise in and fade out, and the list slides over when you change console.
// Everything moves with opacity and transform only, which the graphics chip does by itself, so nothing is laid out
// or painted again while it moves. Display Options, Motion, Reduced turns it all off.
(function(){
  const KEY = 'app-motion';
  const root = document.documentElement;
  let reduced = false;

  function apply(v){
    reduced = v === 'reduced';
    root.classList.toggle('reduce-motion', reduced);
    document.querySelectorAll('.motion-btn').forEach(b => b.classList.toggle('on', b.dataset.motion === (reduced ? 'reduced' : 'smooth')));
  }
  apply(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches ? 'reduced' : 'smooth');
  (async () => {
    try{ const v = await window.storage.get(KEY, false); if(v && (v.value === 'smooth' || v.value === 'reduced')) apply(v.value); }catch(e){}
  })();
  document.querySelectorAll('.motion-btn').forEach(b => b.addEventListener('click', (e) => {
    e.stopPropagation();
    apply(b.dataset.motion === 'reduced' ? 'reduced' : 'smooth');
    if(reduced && !document.getElementById('modal-backdrop').classList.contains('open')) pageBack();
    try{ window.storage.set(KEY, reduced ? 'reduced' : 'smooth', false); }catch(err){}
  }));

  const IN = ['mo-in', 'mo-in-l', 'mo-in-r'];
  // Plays one of the slide-in animations on an element, starting over if one is already playing.
  function slideIn(el, dir){
    if(!el || reduced) return;
    el.classList.remove(...IN);
    void el.offsetWidth; // so the same animation can play again straight away
    const cls = dir > 0 ? 'mo-in-r' : dir < 0 ? 'mo-in-l' : 'mo-in';
    el.classList.add(cls);
    clearTimeout(el._moTimer);
    el._moTimer = setTimeout(() => el.classList.remove(cls), 320);
  }

  // Tabs: the new one comes in from the right when it's to the right of the old one, and from the left otherwise.
  let tabAt = 0;
  const tabBtns = () => Array.from(document.querySelectorAll('.tab-btn')).filter(b => b.style.display !== 'none');
  tabAt = Math.max(0, tabBtns().findIndex(b => b.classList.contains('active')));
  document.querySelectorAll('.tab-btn').forEach(btn => btn.addEventListener('click', () => {
    const at = tabBtns().indexOf(btn);
    if(at === -1 || at === tabAt){ tabAt = Math.max(at, 0); return; }
    const dir = at > tabAt ? 1 : -1;
    tabAt = at;
    slideIn(document.getElementById('tab-' + btn.getAttribute('data-tab')), dir);
  }));

  // Changing console (views.js pickSystem): the open tab's list slides over the same way.
  function consoleSwap(dir){
    const panel = document.querySelector('.tab-panel.active');
    if(!panel) return;
    const list = panel.querySelector('#lib-table-wrap, #year-wrap, #backlog-table-wrap') || panel;
    slideIn(list, dir);
  }

  // A game's profile: zoom through. The page behind grows a little and fades away as the profile settles in
  // from slightly smaller, and the reverse when it closes. The page is left invisible (not moved) while the profile
  // is open, so nothing on it stays transformed.
  const ZOOM_IN = 300, ZOOM_OUT = 240;
  const page = () => document.getElementById('dashboard');
  function zoomPage(opening){
    const pg = page();
    if(!pg) return;
    pg.getAnimations().forEach(a => a.cancel());
    // grow around the middle of what is on screen, not the middle of the whole long page
    pg.style.transformOrigin = `50% ${window.innerHeight / 2 - pg.getBoundingClientRect().top}px`;
    const shown = { transform: 'none', opacity: 1 }, gone = { transform: 'scale(1.08)', opacity: 0 };
    const a = pg.animate(opening ? [shown, gone] : [gone, shown],
      { duration: opening ? ZOOM_IN : ZOOM_OUT, easing: opening ? 'cubic-bezier(.2,.7,.2,1)' : 'ease-out' });
    if(opening){
      a.onfinish = () => { if(document.getElementById('modal-backdrop').classList.contains('open')) pg.style.opacity = '0'; };
    }else{
      pg.style.opacity = '';
    }
  }
  function pageBack(){
    const pg = page();
    if(!pg) return;
    pg.getAnimations().forEach(a => a.cancel());
    pg.style.opacity = '';
  }

  // Windows (a game's profile, About, Social...): fade and rise in when they open, fade out when they close.
  function watchWindows(){
    document.querySelectorAll('.modal-backdrop').forEach(bd => {
      if(bd._moWatched) return;
      bd._moWatched = true;
      let wasOpen = bd.classList.contains('open');
      new MutationObserver(() => {
        const open = bd.classList.contains('open');
        if(open === wasOpen) return;
        wasOpen = open;
        clearTimeout(bd._moTimer);
        const zoom = bd.id === 'modal-backdrop';
        bd.classList.remove('mo-open', 'mo-closing', 'mo-zoom');
        if(reduced){ if(zoom) pageBack(); return; }
        void bd.offsetWidth;
        if(zoom){
          bd.classList.add('mo-zoom');
          zoomPage(open);
        }
        bd.classList.add(open ? 'mo-open' : 'mo-closing');
        bd._moTimer = setTimeout(() => bd.classList.remove('mo-open', 'mo-closing', 'mo-zoom'), open ? ZOOM_IN + 20 : ZOOM_OUT + 10);
      }).observe(bd, { attributes: true, attributeFilter: ['class'] });
    });
  }
  watchWindows();
  setTimeout(watchWindows, 3000); // windows added by later scripts

  window.Motion = {
    reduced: () => reduced,
    consoleSwap,
    profileOpened(){} // openGameModal tells us when a profile opens; the zoom starts from the window itself
  };
})();
