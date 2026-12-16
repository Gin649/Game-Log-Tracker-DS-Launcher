// On two screens the header (logo, menu) and profile card show on the top screen. The real elements
// stay here, hidden, so buttons and controller navigation keep working: a copy is sent to the top
// screen whenever they change, and a tap on the copy presses the real button. The menu is sent the same way.
(function(){
  const native = window.PadNative || null;
  let active = false, timer = 0, last = null, ids = 0;

  function snapshot(){
    const wrap = $('#menu-wrap');
    if(!wrap || wrap.style.display === 'none') return null;
    // The open menu is shown there in place of the header. Taps come back by id, so anything that can be pressed and
    // has none is given one.
    if(menuIsAway() && menuIsOpen()){
      mainMenu.querySelectorAll('a[href]:not([id]), button:not([id])').forEach(el => { el.id = 'mm-a' + (++ids); });
      return { html: mainMenu.outerHTML, body: document.body.classList.contains('pad-mode') ? 'pad-mode' : '' };
    }
    const hero = $('#profile-hero');
    const heroShown = hero.children.length > 0 && $('#ra-content').style.display !== 'none';
    return {
      html: document.querySelector('.brand').outerHTML + (heroShown ? hero.outerHTML : ''),
      body: document.body.classList.contains('pad-mode') ? 'pad-mode' : '',
    };
  }

  function push(){
    timer = 0;
    if(!active || !native) return;
    const s = snapshot();
    const key = s ? s.body + '|' + s.html : '';
    if(key === last) return;
    last = key;
    try{ native.pushPanel(s ? s.html : '', s ? s.body : ''); }catch(e){}
  }
  const schedule = () => { if(active && !timer) timer = setTimeout(push, 60); };

  const watch = { subtree: true, childList: true, attributes: true, characterData: true };
  new MutationObserver(schedule).observe(document.querySelector('.brand'), watch);
  new MutationObserver(schedule).observe($('#profile-hero'), watch);
  new MutationObserver(schedule).observe($('#ra-content'), { attributes: true, attributeFilter: ['style'] });
  new MutationObserver(schedule).observe(document.body, { attributes: true, attributeFilter: ['class'] });
  new MutationObserver(schedule).observe(mainMenu, watch);

  function setActive(on){
    active = !!on;
    document.documentElement.classList.toggle('top-panel', active);
    // The menu goes wherever the top screen is: in the header's copy, or here when the tracker itself is on top.
    let here = false;
    try{ here = !!(window.ThorBridge.trackerOnTop() && window.ThorBridge.canSwapScreens()); }catch(e){}
    document.documentElement.classList.toggle('menu-away', active && !here);
    last = null;
    if(active) push();
  }

  window.GLTMirror = {
    setActive,
    // The top screen's copy was tapped; '' means a tap outside the menu.
    click(id){
      if(id !== '' && !/^[\w-]+$/.test(id)) return;
      const el = id ? document.getElementById(id) : document.body;
      if(window.GLTPad) window.GLTPad.touched(); // a touch there hides the controller's highlight, like one here
      // a text box tapped there is typed into here, with the app's own keys
      if(el && el.tagName === 'INPUT' && window.PadKeyboard && window.PadKeyboard.canType(el)) window.PadKeyboard.open(el);
      else if(el) el.click();
    },
  };

  try{ if(native && native.topPanelActive()) setActive(true); }catch(e){}
})();
