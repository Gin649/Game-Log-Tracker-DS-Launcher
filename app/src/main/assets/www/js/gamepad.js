// Controller support for retro handhelds.
//
//   D-pad / left stick  move the highlight      confirm / back: the Thor's bottom button (labelled B) confirms,
//                                               the right one (labelled A) goes back; Android names them the other way round
//   Right stick         scroll quickly          Select  the menu (L1 / R1 change section in it)
//   In a guide: L2 / R2 text size, X search, Y full screen (in Help, L1 / R1 change chapter and the rest is the same)
//   Y (labelled on the Thor; Android calls it X)   refresh    X (Android's Y)  play / search
//                   L1 / R1  previous / next console (on the GotM tab, club)
//                                                       L2 / R2  previous / next tab
//
// The Android app turns controller input into calls on window.GLTPad (see PadRouter.java).
// This file decides what each button does on the page. A and B can be swapped from the
// menu (Controller). Touch works exactly as before; touching the screen hides the
// highlight again.
(function(){
  const SWAP_KEY = 'pad-swap-ab';
  const REPEAT_FIRST = 380;   // ms before a held direction starts repeating
  const REPEAT_EVERY = 105;   // ms between repeats
  const SCROLL_MAX = 2400;    // px per second with the right stick fully pushed
  const STEP_SCROLL = 140;    // px per D-pad press when there is nothing to move to
  const DIRS = ['up', 'down', 'left', 'right'];

  // Everything on the page that can be activated. The first group is natively interactive; the
  // second group is the app's own clickable rows and cards (they are plain divs / table rows).
  const CLICKABLE = [
    'a[href]', 'button:not(.tile-remove):not(.app-star)', 'input', 'select', 'textarea', 'summary',
    '[tabindex]', '[role="button"]', '[role="switch"]',
    '.cart', '.unlock', '.year-item', '.subset-head', '.ag-result', '.soc-row',
    '.lib-table th[data-key]', '.lib-table tbody tr:not(.lib-sec)', '.modal-art',
  ].join(',');

  let swapAB = false;
  let padMode = false;        // true while the highlight is showing
  let focusEl = null;
  let focusSig = null;        // lets the highlight find its element again after a redraw
  const memory = new WeakMap(); // last highlighted element per screen (dashboard, profile, ...)
  const held = {};
  const timers = {};
  let rs = 0;                 // right stick, -1 (up) .. 1 (down)

  const nativePad = window.PadNative || null;
  const showKeyboard = (on) => {
    try{ if(nativePad) on ? nativePad.showKeyboard() : nativePad.hideKeyboard(); }catch(e){}
  };

  // Typing in a text box with the controller: the controller keyboard (pad-keyboard.js), or Android's if it's missing.
  function typeInto(el){
    if(!el) return;
    if(window.PadKeyboard && window.PadKeyboard.canType(el)){
      window.PadKeyboard.open(el, (box) => { if(box.isConnected && padMode) setFocus(box); });
      return;
    }
    el.focus();
    showKeyboard(true);
  }

  // What is on screen
  const isVisible = (el) => {
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0; // display:none gives an empty box
  };
  const isTextField = (el) => !!el && (el.tagName === 'TEXTAREA'
    || (el.tagName === 'INPUT' && !/^(checkbox|radio|button|submit|reset|file|range|color)$/.test(el.type)));

  // The menu has the controller while it's open, except under a small choice box (Turn off sync?, Restore?)
  function menuOpen(){ return menuIsOpen() && !document.querySelector('.app-pop'); }

  // The topmost full-screen layer, if any. Later modals sit above earlier ones.
  function topOverlay(){
    // a small choice box (Which disc?, Get from PC, Open on which screen?) sits above everything else
    const pops = document.querySelectorAll('.app-pop');
    if(pops.length) return { type: 'pop', el: pops[pops.length - 1] };
    const zoom = $('#img-zoom-overlay');
    if(zoom.classList.contains('open')) return { type: 'zoom', el: zoom };
    const controls = document.querySelector('.controls-card.open'); // the controller picture (controls-card.js)
    if(controls) return { type: 'controls', el: controls };
    const manual = document.querySelector('.manual-reader.open'); // the PDF manual viewer (manuals.js)
    if(manual) return { type: 'manual', el: manual };
    const guide = $('#guide-reader-overlay');
    if(guide.classList.contains('open')) return { type: 'guide', el: guide };
    const modals = document.querySelectorAll('.modal-backdrop.open');
    if(modals.length) return { type: 'modal', el: modals[modals.length - 1] };
    return null;
  }

  // Where the highlight is allowed to move right now.
  function getRoot(){
    if(menuOpen()) return menuIsNarrow() ? $(mainMenu.classList.contains('in') ? '.mm-main' : '#mm-nav') : mainMenu;
    const top = topOverlay();
    if(top && top.type === 'modal'){
      // a full-screen panel (Game Details, achievements) covers the profile: move among its own buttons only
      const fs = top.el.querySelector('.fs-panel');
      if(fs && isVisible(fs)) return fs;
    }
    return top ? top.el : document.body;
  }

  // With the header on the top screen the open menu is drawn and scrolled there, so the stick and the
  // D-pad scroll that menu and leave the tracker page on the bottom screen where it is.
  const TOP_MENU = { topMenu: true };
  const topPanelOn = () => document.documentElement.classList.contains('top-panel');

  // What the right stick scrolls.
  function getScroller(){
    if(menuOpen()) return menuIsAway() ? TOP_MENU : $(menuIsNarrow() && !mainMenu.classList.contains('in') ? '#mm-nav' : '#mm-body');
    if(!menuOpen()){
      const top = topOverlay();
      if(top){
        if(top.type === 'guide') return $('#guide-reader-body');
        if(top.type === 'manual') return top.el.querySelector('.manual-reader-body');
        if(top.type === 'controls') return top.el;
        if(top.type === 'modal'){
          // a full-screen panel (Game Details, achievements) scrolls itself, over the profile
          const fs = document.querySelector('.fs-panel');
          if(fs && isVisible(fs)) return fs;
          return top.el; // modals and the game profile scroll themselves
        }
        return null;
      }
    }
    return window;
  }
  // Glide instead of jump when the highlight moves the page (not when animations are off in Android's settings)
  const glide = () => !(window.Motion && window.Motion.reduced());
  function scrollBy(sc, dy, smooth){
    if(!sc) return;
    if(sc === TOP_MENU){
      try{ if(nativePad) nativePad.scrollTopMenu(dy); }catch(e){}
      return;
    }
    const behavior = smooth && glide() ? 'smooth' : 'auto';
    if(sc === window) window.scrollBy({ top: dy, behavior }); else sc.scrollBy({ top: dy, behavior });
  }

  // near: only what is within about a screen and a half above or below this element. A Library of hundreds of games has
  // thousands of things to go through, and where the highlight can go next is almost always close by (see nextFrom).
  function candidates(root, near){
    const out = [];
    let from = -Infinity, to = Infinity;
    if(near){
      const c = near.getBoundingClientRect(), reach = Math.max(400, window.innerHeight * 1.5);
      from = c.top - reach; to = c.bottom + reach;
    }
    // With the header on the top screen, its hidden copy here is only reachable through the menu.
    const skipHeader = root === document.body && document.documentElement.classList.contains('top-panel');
    root.querySelectorAll(CLICKABLE).forEach(el => {
      const r = el.getBoundingClientRect();
      if(r.width <= 0 || r.height <= 0) return; // on a tab that isn't open, or hidden
      if(r.bottom < from || r.top > to) return;
      if(skipHeader && el.closest('.brand')) return;
      if(el.disabled || el.getAttribute('aria-disabled') === 'true') return;
      if(el.getAttribute('tabindex') === '-1') return;
      if(el.tagName === 'INPUT' && /^(hidden|file)$/.test(el.type)) return;
      if(el.closest('.mo-closing')) return; // a window fading away as it closes (motion.js)
      if(el.matches('.tile-remove, .app-star')) return; // a tile's ✕ and an app's star are for touch only
      if(el.closest('#main-menu .hp-book, .mm-touch')) return; // the guide is scrolled, its links are for touch
      if(el.matches('.ag-result .ag-checkbox')) return; // a search result's tick box: B on the row ticks it
      out.push({ el, r });
    });
    return out;
  }

  const TILE = '.cart, .app-launch, .year-item';
  // What stays put at the top of the page while the rest scrolls (position:sticky in the stylesheet).
  const PINNED = '.tabs, .chip-row, .panel-head, .lib-table th';

  // The highlight
  const cls = (el) => el.className.replace(/\bpad-focus\b/, '').trim();
  // key: what else names an element that is drawn again in place. A column heading has its column, an app its package.
  const keyOf = (el) => el.getAttribute('data-key') || el.getAttribute('data-pkg') || '';
  const signature = (el) => ({ id: el.id, gid: el.getAttribute('data-game-id'), key: keyOf(el), tag: el.tagName, cls: cls(el),
    inSection: !!el.closest('.mm-main') });

  function refind(list, sig){
    if(sig.id){
      const hit = list.find(i => i.el.id === sig.id);
      if(hit) return hit.el;
    }
    if(sig.gid){
      const hit = list.find(i => i.el.tagName === sig.tag && i.el.getAttribute('data-game-id') === sig.gid && cls(i.el) === sig.cls);
      if(hit) return hit.el;
    }
    if(sig.key){
      // sorting by a heading draws the table again, and opening Apps draws its list again: stay where you were
      const hit = list.find(i => i.el.tagName === sig.tag && keyOf(i.el) === sig.key);
      if(hit) return hit.el;
    }
    return null;
  }

  // opts.smooth: the page glides to the highlight (a D-pad move). opts.noScroll: the page isn't moved at all.
  function setFocus(el, opts){
    if(focusEl && focusEl !== el) focusEl.classList.remove('pad-focus');
    focusEl = el;
    if(!el){ focusSig = null; return; }
    focusSig = signature(el);
    el.classList.add('pad-focus');
    memory.set(getRoot(), el);
    if(typeof warmGameProfileSoon === 'function') warmGameProfileSoon(el);
    const o = opts || {};
    if(!o.noScroll && !(menuIsAway() && mainMenu.contains(el))){ // the top screen scrolls its own copy of the menu (top.js)
      // Something taller than the room under the pinned heading (a big game tile) can be left with its top under the
      // search bar: line its top up just below the heading instead.
      const inPage = !el.closest(PINNED) && !el.closest('.modal-backdrop, .fs-panel, #main-menu') && el.closest('.tab-panel');
      const under = inPage ? (parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--stk-all')) || 0) : 0;
      if(o.smooth && glide()){
        // the page can't be measured mid-glide, so the room under the heading is given as the margin to keep
        if(under) el.style.scrollMarginTop = Math.max(110, under + 8) + 'px';
        el.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
      }else{
        el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
        const top = el.getBoundingClientRect().top;
        if(under && top < under) window.scrollBy(0, top - under - 8);
      }
    }
    if(window.thorTileFocus) window.thorTileFocus(el);
  }

  // A profile that has just opened: the highlight goes on Play, but the profile stays at its top, cover and all,
  // instead of scrolling down to bring Play to the middle (a wide cover pushes Play further down).
  function focusPlayAtTop(play){
    setFocus(play, { noScroll: true });
    const bd = $('#modal-backdrop');
    if(bd) bd.scrollTop = 0;
  }

  function initialFocus(list){
    if(menuOpen()){
      // what it was on is gone (a list drawn again): stay in the section instead of jumping back to its tab
      const inside = focusSig && focusSig.inSection ? list.filter(i => i.el.closest('.mm-body')) : [];
      if(inside.length) return inside.sort((a, b) => (a.r.top - b.r.top) || (a.r.left - b.r.left))[0].el;
      const on = list.find(i => i.el.classList.contains('mm-tab') && i.el.classList.contains('on'));
      if(on) return on.el;
    }
    const tab = list.find(i => i.el.classList.contains('tab-btn') && i.el.classList.contains('active'));
    if(tab) return tab.el;
    const h = window.innerHeight;
    const onScreen = list.filter(i => i.r.bottom > 0 && i.r.top < h);
    const pool = onScreen.length ? onScreen : list;
    pool.sort((a, b) => (a.r.top - b.r.top) || (a.r.left - b.r.left));
    return pool[0].el;
  }

  // Makes sure the highlight sits on something usable on the current screen and returns it.
  let profileShown = null; // the game whose profile last got its first highlight
  let profileSeen = null, profileSeenAt = 0; // the profile on screen, and when it opened
  function ensureFocus(){
    const root = getRoot();
    const profileOpen = $('#modal-backdrop').classList.contains('open');
    if(!profileOpen) profileShown = null;
    if(focusEl && focusEl.isConnected && root.contains(focusEl) && isVisible(focusEl)) return focusEl;
    const list = candidates(root);
    if(!list.length){ setFocus(null); return null; }
    // A game's profile opens with the highlight on Play on this device (coming back to it from a guide or the
    // achievements keeps where you were)
    if(profileOpen && root.id === 'modal-backdrop'){
      const card = $('#modal-card'), gid = card ? String(card.dataset.gameId || '') : '';
      if(gid !== profileSeen){ profileSeen = gid; profileSeenAt = Date.now(); }
      const play = list.find(i => i.el.id === 'modal-play-btn');
      if(play && gid !== profileShown){
        profileShown = gid;
        focusPlayAtTop(play.el);
        return play.el;
      }
    }
    let el = focusSig ? refind(list, focusSig) : null;
    if(!el){
      const saved = memory.get(root);
      if(saved && list.some(i => i.el === saved)) el = saved;
    }
    if(!el) el = initialFocus(list);
    setFocus(el);
    // A profile that has just opened without Play (a game not on this device) starts at its top as well
    if(profileOpen && root.id === 'modal-backdrop' && Date.now() - profileSeenAt < 1500){
      const bd = $('#modal-backdrop');
      if(bd) bd.scrollTop = 0;
    }
    return el;
  }

  const gap = (a1, a2, b1, b2) => Math.max(0, Math.max(a1, b1) - Math.min(a2, b2));

  // The nearest candidate in a direction: close along that direction, and lined up across it.
  function pick(cur, dir, list){
    if(dir === 'up' || dir === 'down'){
      // Up and down go to the next row, even when that row is shorter (three recent tiles above a row of five):
      // take the nearest row first, then the closest one across within it.
      const c0 = cur.getBoundingClientRect();
      let rowTop = dir === 'down' ? Infinity : -Infinity;
      const ahead = [];
      // The console row's blades have different heights, so the small ones start lower than the big one in the
      // middle. They are still the same row: up and down leave the row, they never step to another blade.
      const chipRow = cur.closest('#system-chips');
      for(const it of list){
        if(it.el === cur || cur.contains(it.el)) continue; // up and down leave the row, never step inside it
        if(chipRow && chipRow.contains(it.el)) continue;
        if(dir === 'down' ? it.r.top <= c0.top + 12 : it.r.top >= c0.top - 12) continue; // same row, or behind
        // Something beside this that is shorter (Resume next to the last-played game, whose text runs to two lines)
        // starts lower down but isn't below it. Taken as the next row, nothing was found and the page scrolled instead.
        const mid = it.r.top + it.r.height / 2, mid0 = c0.top + c0.height / 2;
        if(dir === 'down' ? mid <= mid0 + 1 : mid >= mid0 - 1) continue;
        ahead.push(it);
        rowTop = dir === 'down' ? Math.min(rowTop, it.r.top) : Math.max(rowTop, it.r.top);
      }
      // The headings, the console row and the search bar stay pinned at the top while the games scroll under them.
      // A row of games that has slid under them is then higher up the screen than they are, so going by position
      // alone, up from a game would jump to the search bar. Pinned things count as being above all the games:
      // up from a game goes to what is above it in its own tab first, and from a pinned thing up and down stay
      // among the pinned things while there are any that way.
      const pinned = (el) => !!el.closest(PINNED);
      const curPinned = pinned(cur);
      const panel = cur.closest('.tab-panel');
      let pool = ahead;
      if(curPinned){
        const want = ahead.filter(it => pinned(it.el));
        if(want.length) pool = want;
      }else if(dir === 'up' && panel){
        const want = ahead.filter(it => !pinned(it.el) && panel.contains(it.el));
        if(want.length) pool = want;
      }
      if(pool !== ahead){
        rowTop = dir === 'down' ? Infinity : -Infinity;
        for(const it of pool) rowTop = dir === 'down' ? Math.min(rowTop, it.r.top) : Math.max(rowTop, it.r.top);
      }
      list = pool.filter(it => Math.abs(it.r.top - rowTop) <= 12);
      if(cur.closest('#modal-card')){
        // In a game profile, down and up follow the left edge: Play, then Play port, and so on, not the buttons beside them.
        let hit = null, bestD = Infinity;
        for(const it of list){
          const d = Math.abs(it.r.left - c0.left);
          if(d < bestD){ bestD = d; hit = it.el; }
        }
        return hit;
      }
    }
    const c = cur.getBoundingClientRect();
    if((dir === 'left' || dir === 'right') && cur.closest('#ports-filters')){
      // Ports tab filters: left and right stay on the row (All Ports, Ports Installed, RA, ROM). RA sits at the far
      // end, so the first port's Download below was nearer and used to win.
      const row = list.filter(it => it.el.closest('#ports-filters'));
      if(row.length) list = row;
    }
    if((dir === 'left' || dir === 'right') && cur.closest('.pt-row')){
      // a port's row: left and right go between its name and its buttons, never up to the filters
      const rowEl = cur.closest('.pt-row');
      list = list.filter(it => rowEl.contains(it.el));
    }
    if((dir === 'left' || dir === 'right') && cur.matches(TILE) && !cur.closest(PINNED)){
      // Left and right on a game tile stay on its row of games. The search bar pinned above the first row (and the
      // header beside it) sit so close that they used to win, so the middle games of the first row couldn't be reached.
      const row = list.filter(it => it.el.matches(TILE) && !it.el.closest(PINNED)
        && it.r.top < c.bottom - 4 && it.r.bottom > c.top + 4);
      list = row;
    }
    const cx = c.left + c.width / 2, cy = c.top + c.height / 2;
    let best = null, bestScore = Infinity;
    for(const it of list){
      if(it.el === cur) continue;
      const r = it.r;
      const rx = r.left + r.width / 2, ry = r.top + r.height / 2;
      let ahead, primary, cross;
      if(dir === 'left' || dir === 'right'){
        ahead = dir === 'right' ? rx - cx : cx - rx;
        primary = dir === 'right' ? r.left - c.right : c.left - r.right;
        cross = gap(r.top, r.bottom, c.top, c.bottom);
      }else{
        ahead = dir === 'down' ? ry - cy : cy - ry;
        primary = dir === 'down' ? r.top - c.bottom : c.top - r.bottom;
        cross = gap(r.left, r.right, c.left, c.right);
      }
      if(ahead <= 1) continue; // not actually that way
      const score = Math.max(0, primary) + cross * 3 + Math.hypot(rx - cx, ry - cy) * 0.05;
      if(score < bestScore){ bestScore = score; best = it.el; }
    }
    return best;
  }

  // Where a press goes from here: what is close by is looked at first, and the whole page only when that isn't enough.
  function nextFrom(cur, dir){
    const root = getRoot();
    const look = (near) => pick(cur, dir, candidates(root, near).filter(i => !i.el.matches('.manual-remove')));
    const next = look(cur);
    if(!next) return look(null);
    // Pinned things (the headings, the search bar) come after everything else in the tab on the way up, and before it
    // from another pinned thing (see pick). So when the choice went the other way, something further off may come first.
    const curPinned = !!cur.closest(PINNED), nextPinned = !!next.closest(PINNED);
    const panel = cur.closest('.tab-panel');
    const farther = curPinned ? (dir === 'up' || dir === 'down') && !nextPinned
      : dir === 'up' && panel && (nextPinned || !panel.contains(next));
    return farther ? look(null) : next;
  }

  function move(dir){
    const ae = document.activeElement;
    if(isTextField(ae)){
      if(dir === 'left' || dir === 'right'){ // inside a text box, left/right move the cursor
        try{
          const p = ae.selectionStart;
          const n = dir === 'left' ? Math.max(0, p - 1) : Math.min(ae.value.length, p + 1);
          ae.setSelectionRange(n, n);
        }catch(e){ /* field type without a cursor */ }
        return;
      }
      if(ae !== focusEl && ae.isConnected) setFocus(ae);
      ae.blur();
      showKeyboard(false);
    }
    const cur = ensureFocus();
    if(!cur) return;
    // One game per row: left and right go to the previous and next game.
    if((dir === 'left' || dir === 'right') && cur.matches('.tile-grid.cols-1 > .cart') && !menuOpen() && !topOverlay()){
      const next = dir === 'right' ? cur.nextElementSibling : cur.previousElementSibling;
      if(next && next.classList.contains('cart')) setFocus(next);
      return;
    }
    if((dir === 'left' || dir === 'right') && cur.classList.contains('tab-btn') && !menuOpen() && !topOverlay()){
      // On the headings, left and right switch the tab at once (like L2 / R2) and the highlight goes with it.
      const tabs = Array.from(document.querySelectorAll('.tab-btn')).filter(isVisible);
      const at = tabs.indexOf(cur);
      if(at >= 0 && tabs.length > 1){
        const to = tabs[(at + (dir === 'right' ? 1 : -1) + tabs.length) % tabs.length];
        to.click();
        setFocus(to);
      }
      return;
    }
    if((dir === 'left' || dir === 'right') && cur.closest('#system-chips') && cur.classList.contains('chip')
       && !cur.closest('#system-chips').classList.contains('editing') && !menuOpen() && !topOverlay()){
      switchSystem(dir === 'right' ? 1 : -1, true); // on the console row, left and right change console at once, like L1 / R1
      return;
    }
    // The small ✕ that removes a game is only reached on purpose. In a list that is right from its game (left
    // goes back to the game), and nothing else lands on it. On a tile it is for touch only (see candidates).
    let from = cur;
    if(cur.matches('.manual-remove')){
      const game = cur.closest('.lib-table tbody tr');
      if(game){
        if(dir === 'left'){ setFocus(game); return; }
        if(dir === 'right') return;
        from = game; // up and down step to the next game as if the highlight were on this one
      }
    }else if(dir === 'right' && cur.matches('.lib-table tbody tr')){
      const x = cur.querySelector('.manual-remove');
      if(x && isVisible(x)){ setFocus(x); return; }
    }
    if(cur.matches('.lib-table th') && (dir === 'left' || dir === 'right')){
      // Left and right on a heading step along the headings that sort, and stop at the ends. Without this the
      // row of games underneath, which is as wide as the table, counted as "to the right".
      let th = cur;
      do{ th = dir === 'right' ? th.nextElementSibling : th.previousElementSibling; }while(th && !th.matches('th[data-key]'));
      if(th) setFocus(th);
      return;
    }
    if(menuOpen() && moveInMenu(cur, dir)) return;
    let next = nextFrom(from, dir);
    if(next && (dir === 'up' || dir === 'down')){
      // Entering a row of headings or filters lands on the one you are on: the Game heading, the current
      // console, the current tab.
      const grid = next.matches(TILE) ? next.closest('.tile-grid, .cart-grid, .apps-grid, .year-icons') : null;
      if(grid && !grid.contains(cur)){
        // Coming into any grid of tiles lands on the first tile of the row, at the left. Inside the grid, up and down
        // stay in the same column (the tile straight above or below).
        const top = next.getBoundingClientRect().top;
        let left = next, l = next.getBoundingClientRect().left;
        grid.querySelectorAll(TILE).forEach(t => {
          const r = t.getBoundingClientRect();
          if(r.width > 0 && Math.abs(r.top - top) <= 12 && r.left < l){ l = r.left; left = t; }
        });
        next = left;
      }else if(next.matches('.lib-table th') && !cur.matches('.lib-table th')){
        next = next.closest('tr').querySelector('th') || next;
      }else if(next.closest('#system-chips') && !cur.closest('#system-chips')){
        next = document.querySelector('#system-chips .chip.active') || next;
      }else if(next.classList.contains('tab-btn') && !cur.classList.contains('tab-btn')){
        next = document.querySelector('.tab-btn.active') || next;
      }
    }
    if(next) setFocus(next, { smooth: true });
    else if(dir === 'up' || dir === 'down') scrollBy(getScroller(), dir === 'down' ? STEP_SCROLL : -STEP_SCROLL, true);
  }

  // The menu: up and down on the sections show each one as you reach it, right goes into it, and left comes back out.
  function moveInMenu(cur, dir){
    const narrow = menuIsNarrow();
    const nav = $('#mm-nav');
    if(nav.contains(cur)){
      if(dir === 'left') return true;
      if(dir === 'right'){
        if(!narrow) focusMenuSection();
        return true;
      }
      const tabs = candidates(nav).map(i => i.el);
      const to = tabs[tabs.indexOf(cur) + (dir === 'down' ? 1 : -1)];
      if(!to) return true;
      if(!narrow && to.dataset.sec) showMenuSection(to.dataset.sec);
      setFocus(to);
      return true;
    }
    const c = cur.getBoundingClientRect();
    if(helpChapter() && (dir === 'up' || dir === 'down')){ // reading: the page moves, not the highlight
      scrollBy(getScroller(), dir === 'down' ? STEP_SCROLL : -STEP_SCROLL, true);
      return true;
    }
    const here = candidates($('.mm-main'));
    if(dir === 'left' || dir === 'right'){
      const row = here.filter(i => i.el !== cur && i.r.top < c.bottom - 4 && i.r.bottom > c.top + 4);
      const next = pick(cur, dir, row);
      if(next) setFocus(next);
      else if(dir === 'left' && !narrow) setFocus($('#mm-tab-' + menuSection()));
      return true;
    }
    const next = pick(cur, dir, here);
    if(next) setFocus(next, { smooth: true });
    else scrollBy(getScroller(), dir === 'down' ? STEP_SCROLL : -STEP_SCROLL, true);
    return true;
  }
  // The first thing in the section that can be used.
  function focusMenuSection(){
    const list = candidates($('#mm-panel-' + menuSection()));
    if(list.length) setFocus(list.sort((a, b) => (a.r.top - b.r.top) || (a.r.left - b.r.left))[0].el);
  }
  // Help in the menu: L2 / R2 text size and X to search, as in a game guide. (Android calls the labelled X "y".)
  function helpKey(name){
    if(!menuOpen() || menuSection() !== 'help' || !window.HelpBook) return false;
    if(menuIsNarrow() && !mainMenu.classList.contains('in')) return false;
    if(name === 'l2' || name === 'r2'){ window.HelpBook.textSize($('#mm-panel-help'), name === 'r2' ? 1 : -1); return true; }
    if(name === 'y'){
      if(helpChapter()) showHelpList();
      setFocus(helpQ);
      typeInto(helpQ);
      return true;
    }
    return false;
  }
  // L1 / R1 step through the sections, from anywhere in the menu.
  function stepMenu(delta){
    if(!menuOpen()) return false;
    if(menuIsNarrow() && !mainMenu.classList.contains('in')) return true;
    if(helpChapter()){ stepHelp(delta); focusMenuSection(); return true; }
    const all = MENU_SECTIONS;
    showMenuSection(all[(all.indexOf(menuSection()) + delta + all.length) % all.length]);
    if(menuIsNarrow()) focusMenuSection();
    else setFocus($('#mm-tab-' + menuSection()));
    return true;
  }

  // Puts the highlight on the first game of the tab that is showing: the first recently played
  // card, library or backlog row, or Beaten by Year tile. Does nothing if there is no game yet.
  function focusFirstGame(tries){
    if(menuOpen() || topOverlay()) return;
    const panel = document.querySelector('.tab-panel.active');
    if(!panel) return;
    const first = candidates(panel).find(i => i.el.matches('.cart, .lib-table tbody tr:not(.lib-sec), .year-item, .app-launch, .pt-row .pt-btns button:not([disabled])'));
    if(first) setFocus(first.el);
    else if((panel.id === 'tab-apps' || panel.id === 'tab-ports') && (tries || 0) < 8) setTimeout(() => focusFirstGame((tries || 0) + 1), 250); // the app list fills in a moment after the tab opens
  }

  // Buttons
  function confirm(){
    const el = ensureFocus();
    if(!el) return;
    if(el.classList.contains('chip') && el.closest('#system-chips')){
      el.click();          // picking a console starts you on its first game
      focusFirstGame();
      return;
    }
    if(isTextField(el)){ typeInto(el); return; }
    if(menuOpen() && el.classList.contains('mm-tab') && el.dataset.sec){
      el.click(); // on a section: into it
      focusMenuSection();
      return;
    }
    if(menuOpen()){
      const view = mainMenu.dataset.view;
      el.click();
      if(menuOpen() && mainMenu.dataset.view !== view) focusMenuSection(); // a page inside the section (a friend, Credits)
      return;
    }
    if(el.tagName === 'SELECT'){ // the native picker can't be opened from here, so step through the options
      if(!el.options.length) return;
      el.selectedIndex = (el.selectedIndex + 1) % el.options.length;
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      return;
    }
    el.click();
  }

  // Closes or steps back out of whatever is open. Returns true if it did something.
  function goBack(){
    if(window.PadKeyboard && window.PadKeyboard.isOpen()){ window.PadKeyboard.close(); return true; }
    const ae = document.activeElement;
    if(isTextField(ae)){ ae.blur(); showKeyboard(false); return true; }
    if(menuOpen()){
      const section = mainMenu.classList.contains('in') ? menuSection() : '';
      const view = mainMenu.dataset.view;
      menuBack();
      if(menuIsOpen() && mainMenu.dataset.view !== view && padMode){ focusMenuSection(); return true; }
      // back on the list of sections: the one you were in
      if(section && menuIsOpen() && menuIsNarrow() && !mainMenu.classList.contains('in') && padMode) setFocus($('#mm-tab-' + section));
      return true;
    }
    const top = topOverlay();
    // After a search, Back first clears it (the words and what was found), then works as usual
    if(clearSearch(top)) return true;
    if(top){
      if(top.type === 'pop'){
        const cancel = top.el.querySelector('.btn-ghost');
        if(cancel) cancel.click(); else top.el.remove();
        return true;
      }
      if(top.type === 'zoom'){ $('#img-zoom-close').click(); return true; }
      if(top.type === 'controls') return window.glControlsExit && window.glControlsExit();
      if(top.type === 'manual'){
        const close = top.el.querySelector('[data-act="close"]');
        if(close){ close.click(); return true; }
        return false;
      }
      if(top.type === 'guide'){
        if($('#guide-find-bar').classList.contains('open')){ $('#guide-find-close').click(); return true; }
        if($('#guide-marks-panel').classList.contains('open')){ $('#guide-marks-btn').click(); return true; }
        if($('#guide-text-panel').classList.contains('open')){ $('#guide-text-btn').click(); return true; }
        $('#guide-reader-close').click();
        return true;
      }
      if(top.el.id === 'modal-backdrop'){
        // in a game profile, Back first leaves a section shown full screen, then closes the open section
        // (achievements, guides, ROM hacks...), then the profile
        if(window.glFsExit && window.glFsExit()) return true;
        const open = top.el.querySelector('#modal-card .btn-view-achievements.open');
        if(open){
          open.click();
          return true;
        }
      }
      const back = top.el.querySelector('.soc-back, #patch-back-btn, #rompick-back');
      if(back && isVisible(back)){ back.click(); return true; }
      const close = top.el.querySelector('.modal-close');
      if(close){ close.click(); return true; }
      if(top.el.id === 'modal-backdrop'){ closeGameModal(); return true; }
      return false;
    }
    return false;
  }

  // The search box of what's on screen: Add your game(s), or the Library, Backlog or Apps tab.
  function clearSearch(top){
    if(top){
      if(top.el.id !== 'addgame-backdrop') return false;
      const box = $('#addgame-title'), results = $('#addgame-results');
      if(!box.value && !results.children.length) return false;
      if(typeof clearAddGameSearch === 'function') clearAddGameSearch();
      else{ box.value = ''; results.innerHTML = ''; }
      if(padMode) setFocus(box);
      return true;
    }
    const box = document.querySelector('#tab-library.active #lib-search, #tab-backlog.active #backlog-search, #tab-apps.active #apps-search, #tab-ports.active #ports-search');
    if(!box || !box.value) return false;
    box.value = '';
    box.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  }

  function toggleMenu(){
    const wrap = $('#menu-wrap');
    if(!wrap || !wrap.getClientRects().length) return; // not connected yet, no menu to open
    if(menuIsOpen()){ closeMenu(); return; }
    for(let i = 0; i < 8 && topOverlay(); i++) goBack(); // the menu lives on the main screen
    openMenu();
    const tab = $('#mm-tab-' + menuSection());
    if(tab) setFocus(tab);
  }

  function switchTab(delta){
    if(menuOpen() || topOverlay()) return;
    const tabs = Array.from(document.querySelectorAll('.tab-btn')).filter(isVisible);
    if(!tabs.length) return;
    const cur = Math.max(0, tabs.findIndex(t => t.classList.contains('active')));
    const next = (cur + delta + tabs.length) % tabs.length; // past the last tab wraps to the first, and back
    if(next !== cur){
      tabs[next].click();
      focusFirstGame();
    }
  }

  // Centres the chosen console in the row, then makes sure the chip at the left edge shows its whole name
  // instead of a cut-off piece.
  function revealChip(row, active){
    if(row.classList.contains('blades')) return; // the blades turn to put the chosen console in the middle, nothing scrolls
    row.scrollLeft = chipScrollTarget(row, active); // "All" stays pinned; the others scroll in whole chips beside it
  }

  // Library, Beaten by Year and Backlog share a row of console filters; step through it.
  function switchSystem(delta, keepFocus){
    if(menuOpen() || topOverlay()) return;
    // GotM tab: L1 / R1 go to the previous / next club, wrapping around at either end
    const gotm = document.querySelector('#tab-gotm.active .club-tabs');
    if(gotm){
      const clubs = Array.from(gotm.querySelectorAll('.club-tab'));
      if(clubs.length < 2) return;
      const at = Math.max(0, clubs.findIndex(c => c.classList.contains('on')));
      const id = clubs[(at + delta + clubs.length) % clubs.length].dataset.club;
      clubs[(at + delta + clubs.length) % clubs.length].click(); // redraws the tabs, so look the new one up again
      const now = document.querySelector('#tab-gotm.active .club-tab[data-club="' + CSS.escape(id || '') + '"]');
      if(now) setFocus(now);
      return;
    }
    const row = $('#system-chips');
    if(!row || !row.classList.contains('visible')) return;
    if(row.classList.contains('editing')) return;
    const chips = Array.from(row.querySelectorAll('.chip'));
    if(!chips.length) return;
    const cur = Math.max(0, chips.findIndex(c => c.classList.contains('active')));
    const next = (cur + delta + chips.length) % chips.length; // wraps around at either end
    if(next === cur) return;
    chips[next].click(); // redraws the row, so look the active chip up again afterwards
    const active = row.querySelector('.chip.active');
    if(active) revealChip(row, active);
    // light up the L or R at the end of the row for a moment, so it's clear which button did it
    const key = row.querySelector(`.blade-key[data-step="${delta < 0 ? -1 : 1}"]`);
    if(key){ key.classList.add('lit'); setTimeout(() => key.classList.remove('lit'), 220); }
    if(keepFocus && active) setFocus(active);
    else focusFirstGame();
  }

  // In the manual viewer L1 / R1 turn a page up or down and L2 / R2 zoom out or in. Each returns
  // false when no manual is open, so the same buttons keep their normal job everywhere else.
  function manualPage(dir){
    const top = topOverlay();
    if(!top || top.type !== 'manual') return false;
    const body = top.el.querySelector('.manual-reader-body');
    if(body) body.scrollBy({ top: dir * body.clientHeight * 0.9, behavior: glide() ? 'smooth' : 'auto' });
    return true;
  }
  function manualZoom(dir){
    const top = topOverlay();
    if(!top || top.type !== 'manual') return false;
    const btn = top.el.querySelector(dir > 0 ? '[data-act="zin"]' : '[data-act="zout"]');
    if(btn) btn.click();
    return true;
  }

  // The button labelled X on the Thor (Android calls it Y): in a game's window it presses Play on this
  // device; anywhere else it jumps to the search box of the Library or Backlog.
  function searchOrPlay(){
    if(menuOpen()) return;
    const top = topOverlay();
    if(top){
      const play = top.el.querySelector('#modal-play-btn');
      if(play) play.click();
      return;
    }
    // One game per row: X plays the highlighted game, as in its profile.
    if(focusEl && focusEl.matches('.tile-grid.cols-1 > .cart') && window.thorQuickPlay){
      window.thorQuickPlay(focusEl);
      return;
    }
    const find = () => document.querySelector('#tab-library.active #lib-search, #tab-backlog.active #backlog-search, #tab-apps.active #apps-search, #tab-ports.active #ports-search');
    let input = find();
    if(!input){
      const lib = document.querySelector('.tab-btn[data-tab="library"]');
      if(lib) lib.click();
      input = find();
    }
    if(!input || !isVisible(input)) return; // hidden until an account is connected
    input.scrollIntoView({ block: 'center' });
    typeInto(input);
  }

  // Inside a game guide: L2 / R2 shrink and enlarge the text, the button labelled X opens the search box and the
  // one labelled Y hides or shows the menu for a full-screen read. (Android calls the labelled X "y" and the Y "x".)
  function guideKey(name){
    const top = topOverlay();
    if(!top || top.type !== 'guide') return false;
    const el = top.el;
    const click = sel => { const b = el.querySelector(sel); if(b) b.click(); };
    if(name === 'l2'){ click('#guide-font-dec'); return true; }
    if(name === 'r2'){ click('#guide-font-inc'); return true; }
    if(name === 'x'){ setReaderMenuHidden(!el.classList.contains('menu-hidden')); return true; }
    if(name === 'y'){
      if(el.classList.contains('menu-hidden')) setReaderMenuHidden(false);
      if(!$('#guide-find-bar').classList.contains('open')) click('#guide-find-btn');
      const input = $('#guide-find-input');
      if(input) typeInto(input);
      return true;
    }
    return false;
  }

  // The box art viewer: left/right browse covers, the confirm button keeps the one on screen, the back button closes it.
  function zoomKey(name, confirmKey){
    const zoom = $('#img-zoom-overlay');
    if(!zoom.classList.contains('open')) return false;
    const pick = zoom.classList.contains('can-pick');
    if(name === 'left' || name === 'right'){
      if(pick && !zoom.classList.contains('zoomed')) $(name === 'left' ? '#zoom-prev' : '#zoom-next').click();
      return true;
    }
    if(name === 'up' || name === 'down') return true;
    if(name === confirmKey){
      const use = $('#zoom-use');
      if(pick && use && !use.disabled) use.click();
      return true;
    }
    return false;
  }

  function press(name){
    const wasShowing = padMode;
    if(!padMode){ padMode = true; document.body.classList.add('pad-mode'); }
    const confirmKey = swapAB ? 'b' : 'a';
    if(window.PadKeyboard && window.PadKeyboard.key(name, confirmKey)) return; // the controller keyboard is open
    if(!menuOpen() && guideKey(name)) return;
    if(helpKey(name)) return;
    if(!menuOpen() && window.RomPick && window.RomPick.key(name)) return; // L1/R1 change console in the ROM picker
    if(!menuOpen() && window.ArrangeConsoles && window.ArrangeConsoles.key(name, confirmKey)) return; // Arrange Consoles (views.js)
    if(zoomKey(name, confirmKey)) return;
    if(DIRS.includes(name)){
      if(!wasShowing) ensureFocus(); // first press just shows where the highlight is
      else move(name);
    }else if(name === confirmKey){
      if(!wasShowing) ensureFocus();
      else{
        const el = ensureFocus();
        if(el && el.hasAttribute('data-hold')){
          // A button with something behind a long press: a short press is the usual click, sent when the button
          // is let go, and holding it sends "padhold" to the button.
          holdKey = name;
          holdEl = el;
          clearTimeout(holdTimer);
          holdTimer = setTimeout(() => { holdTimer = null; el.dispatchEvent(new CustomEvent('padhold')); }, HOLD_MS);
        }else confirm();
      }
    }else if(name === 'a' || name === 'b'){
      goBack();
    }else if(name === 'select'){
      toggleMenu();
    }else if(name === 'x'){
      if(window.padRefresh) window.padRefresh();
    }else if(name === 'y'){
      searchOrPlay();
    }else if(name === 'l1'){
      if(!stepMenu(-1) && !manualPage(-1)) switchSystem(-1);
    }else if(name === 'r1'){
      if(!stepMenu(1) && !manualPage(1)) switchSystem(1);
    }else if(name === 'l2'){
      if(!manualZoom(-1)) switchTab(-1);
    }else if(name === 'r2'){
      if(!manualZoom(1)) switchTab(1);
    }
  }

  const HOLD_MS = 550;
  let holdKey = null, holdEl = null, holdTimer = null;

  // Called by the app for every button change. Directions repeat while held.
  function b(name, down){
    if(down){
      if(held[name]) return;
      held[name] = true;
      press(name);
      if(DIRS.includes(name)){
        const again = () => {
          if(!held[name]) return;
          press(name);
          timers[name] = setTimeout(again, REPEAT_EVERY);
        };
        timers[name] = setTimeout(again, REPEAT_FIRST);
      }
    }else{
      held[name] = false;
      clearTimeout(timers[name]);
      if(window.PadKeyboard && window.PadKeyboard.isOpen()) window.PadKeyboard.up(name);
      if(name === holdKey){
        holdKey = null;
        if(holdTimer){ // let go before it counted as a hold
          clearTimeout(holdTimer);
          holdTimer = null;
          if(holdEl && holdEl.isConnected && !holdEl.disabled) holdEl.click();
        }
        holdEl = null;
      }
    }
  }

  // Right stick: smooth scrolling that speeds up the further it is pushed.
  let raf = 0, lastT = 0;
  function tick(t){
    raf = 0;
    if(!rs) return;
    const dt = Math.min(50, t - lastT);
    lastT = t;
    scrollBy(getScroller(), Math.sign(rs) * rs * rs * SCROLL_MAX * dt / 1000);
    raf = requestAnimationFrame(tick);
  }
  function setRightStick(v){
    rs = v;
    if(rs && !raf){ lastT = performance.now(); raf = requestAnimationFrame(tick); }
  }

  function reset(){
    Object.keys(held).forEach(k => { held[k] = false; clearTimeout(timers[k]); });
    clearTimeout(holdTimer); holdTimer = null; holdKey = null; holdEl = null;
    setRightStick(0);
  }

  window.GLTPad = { b, rs: setRightStick, reset, touched: () => touched(), back: goBack, focused: () => focusEl, focus: (el) => setFocus(el) };

  // A refresh redraws the game profile. These let it note where the highlight is, keep it from jumping to the
  // first button while the page is rebuilt, and put it back afterwards.
  window.padHoldFocus = () => {
    if(!padMode || !focusEl) return null;
    holdFocusUntil = Date.now() + 8000;
    const list = candidates(getRoot());
    return { sig: focusSig, idx: Math.max(0, list.findIndex(i => i.el === focusEl)) };
  };
  let restoredEl = null;
  window.padRestoreFocus = (state, onlyIfUnmoved) => {
    holdFocusUntil = 0;
    if(!state || !state.sig || !padMode) return;
    if(onlyIfUnmoved && focusEl !== restoredEl) return; // you have moved on since
    const list = candidates(getRoot());
    if(!list.length) return;
    const el = refind(list, state.sig) || list[Math.min(state.idx, list.length - 1)].el;
    setFocus(el);
    restoredEl = el;
  };

  // Touching the screen hides the highlight; the controller brings it back.
  const touched = () => {
    padMode = false;
    document.body.classList.remove('pad-mode');
  };
  ['touchstart', 'mousedown'].forEach(type => document.addEventListener(type, touched, { passive: true, capture: true }));

  // The page redraws often (refreshes, tab changes, pop-ups). Whenever that leaves the highlight
  // without an element, put it back on the nearest equivalent so it never just disappears.
  let restoreTimer = 0;
  let holdFocusUntil = 0;
  new MutationObserver(() => {
    if(!padMode || restoreTimer || Date.now() < holdFocusUntil) return;
    restoreTimer = setTimeout(() => {
      restoreTimer = 0;
      const ok = focusEl && focusEl.isConnected && getRoot().contains(focusEl) && isVisible(focusEl);
      if(padMode && !ok) ensureFocus();
      else if(padMode && profileSeen && profileSeen !== profileShown && Date.now() - profileSeenAt < 3000
          && $('#modal-backdrop').classList.contains('open')){
        // Play on this device is added a moment after the profile opens: move onto it when it shows up
        const play = document.getElementById('modal-play-btn'), card = $('#modal-card');
        if(play && isVisible(play) && card && String(card.dataset.gameId || '') === profileSeen){
          profileShown = profileSeen;
          focusPlayAtTop(play);
        }
      }
    }, 120);
  }).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'style'] });

  // Menu, Controller
  function syncSwapUi(){
    const sw = $('#pad-swap-switch');
    sw.classList.toggle('on', swapAB);
    sw.setAttribute('aria-checked', swapAB ? 'true' : 'false');
    $('#pad-swap-note').textContent = swapAB ? 'A (right) confirms, B (bottom) goes back' : 'B (bottom) confirms, A (right) goes back';
    $('.mm-ok').textContent = swapAB ? 'A' : 'B';
    $('.mm-no').textContent = swapAB ? 'B' : 'A';
  }
  $('#pad-swap-switch').addEventListener('click', async (e) => {
    e.stopPropagation();
    swapAB = !swapAB;
    syncSwapUi();
    try{ await window.storage.set(SWAP_KEY, swapAB ? '1' : '0', false); }catch(err){}
  });
  (async () => {
    try{
      const saved = await window.storage.get(SWAP_KEY, false);
      swapAB = !!saved && saved.value === '1';
    }catch(e){}
    syncSwapUi();
  })();
})();
