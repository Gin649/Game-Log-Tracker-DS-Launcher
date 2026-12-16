// The top screen's copy of the tracker's header and profile card.
// The tracker page (mirror.js) sends the markup whenever it changes; this page only draws it,
// scaled to fill the screen, and passes taps back so the real menu does the work.
(function(){
  const stage = document.getElementById('stage');
  const DESIGN_WIDTH = 720; // the width the tracker lays this out at

  const MENU_WIDTH = 960;   // the open menu fills the screen and is laid out wider (the same in menu.css, menu-away)
  let stageZoom = 1;

  const openMenu = () => stage.querySelector('#main-menu.open');

  function fit(){
    const menu = openMenu();
    stage.classList.toggle('menu-on', !!menu);
    stage.style.zoom = 1;
    if(menu){
      stageZoom = Math.max(0.5, window.innerWidth / MENU_WIDTH);
      menu.style.height = (window.innerHeight / stageZoom) + 'px';
    }else{
      const natural = stage.offsetHeight || 1;
      stageZoom = Math.max(0.5, Math.min(window.innerWidth * 0.97 / DESIGN_WIDTH, window.innerHeight * 0.97 / natural));
    }
    stage.style.zoom = stageZoom;
  }

  // Keeps the controller highlight in view by scrolling the section it is in (never the page), and only when it has
  // moved: a tap redraws the menu with the highlight where it was, and that shouldn't move the list.
  let lastFocusKey = '';
  function keepFocusInMenu(){
    const menu = openMenu();
    const el = menu && menu.querySelector('.pad-focus');
    if(!el){ lastFocusKey = ''; return; }
    const key = menu.dataset.view + ':' + Array.prototype.indexOf.call(menu.querySelectorAll('*'), el);
    if(key === lastFocusKey) return;
    lastFocusKey = key;
    const box = el.closest('#mm-body, #mm-nav');
    if(!box) return;
    for(let i = 0; i < 3; i++){
      const m = box.getBoundingClientRect(), r = el.getBoundingClientRect();
      if(r.top < m.top + 8) box.scrollTop -= (m.top + 8 - r.top) / stageZoom + 2;
      else if(r.bottom > m.bottom - 8) box.scrollTop += (r.bottom - m.bottom + 8) / stageZoom + 2;
      else break;
    }
  }

  // Changes the page to match new markup, keeping every element that is still there. Pictures don't blink and lists
  // stay where they were scrolled.
  function update(old, next){
    if(old.nodeType !== next.nodeType || old.nodeName !== next.nodeName || (old.id || '') !== (next.id || '')){ old.replaceWith(next); return; }
    if(old.nodeType !== 1){ if(old.nodeValue !== next.nodeValue) old.nodeValue = next.nodeValue; return; }
    Array.from(old.attributes).forEach(a => { if(!next.hasAttribute(a.name)) old.removeAttribute(a.name); });
    Array.from(next.attributes).forEach(a => { if(old.getAttribute(a.name) !== a.value) old.setAttribute(a.name, a.value); });
    updateInside(old, next);
  }
  function updateInside(old, next){
    const to = Array.from(next.childNodes), from = Array.from(old.childNodes);
    to.forEach((n, i) => { if(from[i]) update(from[i], n); else old.appendChild(n); });
    from.slice(to.length).forEach(n => n.remove());
  }

  let lastView = '';
  window.GLTTop = {
    set(html, bodyClass){
      const page = document.createElement('template');
      page.innerHTML = html;
      updateInside(stage, page.content);
      document.body.className = bodyClass || '';
      fit();
      const menu = openMenu();
      const view = menu ? menu.dataset.view : '';
      if(menu && view !== lastView) menu.querySelector('#mm-body').scrollTop = 0; // another section starts at its top
      lastView = view;
      keepFocusInMenu();
    },
    // The controller's right stick (or D-pad past the end) scrolls the menu here, not the tracker page.
    scrollMenu(dy){
      const box = stage.querySelector('#main-menu.open #mm-body');
      if(box) box.scrollTop += dy * 0.6;
    },
  };
  window.addEventListener('resize', fit);

  // A tap on anything with an id is passed to the real element. In the menu only what can be pressed counts.
  document.addEventListener('click', (e) => {
    const link = e.target.closest('a[href]');
    if(link){ // a link on the copy is opened by the real one
      e.preventDefault();
      if(link.id) try{ window.TopBridge.tap(link.id); }catch(err){ /* not inside the app */ }
      return;
    }
    const withId = openMenu() ? e.target.closest('button[id], input[id]') : e.target.closest('[id]');
    if(withId ? withId.disabled : openMenu()) return;
    const id = withId && !/^(stage|menu-wrap|profile-hero)$/.test(withId.id) ? withId.id : '';
    try{ window.TopBridge.tap(id); }catch(err){ /* not inside the app */ }
  });
})();
