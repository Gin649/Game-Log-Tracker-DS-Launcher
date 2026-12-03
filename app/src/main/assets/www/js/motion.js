// Screen motion: tabs slide in from the side you moved to, a game's profile rises in (its cover flies up from the
// tile you picked), windows fade out as they close, and the list slides over when you change console.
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

  // The tile or row last pressed, so its picture can fly up into the profile that opens.
  let pressed = null;
  document.addEventListener('click', (e) => {
    const el = e.target && e.target.closest ? e.target.closest('[data-game-id]') : null;
    pressed = el ? { el, at: Date.now() } : null;
  }, true);

  function coverFly(card){
    if(!pressed || Date.now() - pressed.at > 700) return;
    const src = pressed.el.querySelector('img');
    pressed = null;
    const wrap = card.querySelector('.modal-art-wrap');
    if(!src || !wrap || !src.complete || !src.naturalWidth) return;
    const a = src.getBoundingClientRect(), t = wrap.getBoundingClientRect();
    if(a.width < 8 || a.height < 8 || t.width < 8 || a.bottom < 0 || a.top > innerHeight) return;
    // Lands at the same shape as it started, as big as fits where the profile's picture goes
    const s = Math.min(t.width / a.width, (t.width * 0.75) / a.height);
    const ex = t.left + (t.width - a.width * s) / 2, ey = t.top + (t.width * 0.75 - a.height * s) / 2;
    const ghost = document.createElement('img');
    ghost.src = src.currentSrc || src.src;
    ghost.className = 'mo-ghost';
    ghost.style.cssText = `left:${a.left}px;top:${a.top}px;width:${a.width}px;height:${a.height}px;`
      + `object-fit:${getComputedStyle(src).objectFit || 'contain'};border-radius:${getComputedStyle(src).borderRadius};`;
    document.body.appendChild(ghost);
    const move = ghost.animate([
      { transform: 'translate(0,0) scale(1)', opacity: 1 },
      { transform: `translate(${ex - a.left}px,${ey - a.top}px) scale(${s})`, opacity: 1, offset: 0.8 },
      { transform: `translate(${ex - a.left}px,${ey - a.top}px) scale(${s})`, opacity: 0 }
    ], { duration: 380, easing: 'cubic-bezier(.2,.7,.2,1)', fill: 'forwards' });
    const done = () => ghost.remove();
    move.onfinish = done;
    setTimeout(done, 800); // in case the animation never finishes (the page was hidden meanwhile)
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
        bd.classList.remove('mo-open', 'mo-closing');
        if(reduced) return;
        void bd.offsetWidth;
        bd.classList.add(open ? 'mo-open' : 'mo-closing');
        bd._moTimer = setTimeout(() => bd.classList.remove('mo-open', 'mo-closing'), open ? 320 : 170);
      }).observe(bd, { attributes: true, attributeFilter: ['class'] });
    });
  }
  watchWindows();
  setTimeout(watchWindows, 3000); // windows added by later scripts

  window.Motion = {
    reduced: () => reduced,
    consoleSwap,
    // openGameModal calls this once the profile's frame is on screen
    profileOpened(card){ if(!reduced) coverFly(card); else pressed = null; }
  };
})();
