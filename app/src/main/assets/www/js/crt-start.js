// The start-up animation on the top screen: full-screen TV static, held until the emulator opens over it. On the top
// screen, when the game's system has a boot card (boot-screens.js), the static is a short burst and the card follows.
// ArtActivity calls GLTCrt.start() when Play is pressed and GLTCrt.stop() when the emulator takes over. When the game
// closes, GLTCrt.powerOff() switches the screen off like an old TV before the fan art comes back.
(function(){
  const W = 960, H = 540;   // drawn at this size, then scaled to cover the screen
  let root, noise, nctx, nimg, bar, built = false;
  let raf = 0, t0 = 0, audio = null, failsafe = 0, bootTimer = 0;
  // How long the static plays before a boot card takes over (the launcher waits for it too, Launcher.java)
  const STATIC_MS = 500;

  function build(){
    root = document.createElement('div');
    root.id = 'crt-root';
    root.innerHTML = '<div id="crt-full"><canvas id="crt-n" width="240" height="135"></canvas>' +
      '<div id="crt-b"></div><div id="crt-sl"></div></div>';
    document.body.appendChild(root);
    noise = root.querySelector('#crt-n');
    nctx = noise.getContext('2d');
    nimg = nctx.createImageData(240, 135);
    bar = root.querySelector('#crt-b');
    built = true;
  }

  // Full-screen static, held until the emulator opens over it.
  function draw(t){
    const u32 = new Uint32Array(nimg.data.buffer);
    for(let i = 0; i < u32.length; i++){ const v = (Math.random() * 255) | 0; u32[i] = 0xff000000 | (v << 16) | (v << 8) | v; }
    nctx.putImageData(nimg, 0, 0);
    bar.style.top = (((t * 1.4) % 1) * 680 - 140) + 'px';
    bar.style.opacity = 0.7;
  }

  function loop(now){
    draw((now - t0) / 1000);
    raf = requestAnimationFrame(loop);
  }

  window.GLTCrt = {
    // quiet: the app plays the sound itself (the top screen does)
    // folder: the game's system folder, for its boot card (top screen only)
    start(title, quiet, folder){
      if(!built) build();
      root.style.display = 'block';
      // fills the screen: the 16:9 picture is scaled to cover it
      root.querySelector('#crt-full').style.transform = 'scale(' + Math.max(window.innerWidth / W, window.innerHeight / H) + ')';
      cancelAnimationFrame(raf);
      t0 = performance.now();
      draw(0);
      raf = requestAnimationFrame(loop);
      if(!quiet) try{
        if(!audio) audio = new Audio('crt-start.wav');
        audio.currentTime = 0;
        audio.play().catch(() => {});
      }catch(e){ /* no sound is fine */ }
      clearTimeout(bootTimer);
      if(window.GLTBoot) GLTBoot.hide();
      if(folder && window.GLTBoot && GLTBoot.has(folder)){
        bootTimer = setTimeout(() => {
          if(root.style.display === 'none') return;
          cancelAnimationFrame(raf); raf = 0; // the static stops under the card
          GLTBoot.show(folder, root.querySelector('#crt-full'));
        }, STATIC_MS);
      }
      clearTimeout(failsafe);
      failsafe = setTimeout(() => window.GLTCrt.stop(), 12000); // never leave it covering the screen
    },
    // About a second: a bright picture squashes to a line, then to a dot that fades. ArtActivity plays the sound and
    // brings the fan art back when it's done.
    // It waits for the screen to really be drawing again (the page comes back from behind the emulator a moment after
    // the app does), so the animation isn't over before it can be seen. TopBridge.powerOffStart plays the sound as it
    // starts, TopBridge.powerOffDone brings the fan art back.
    powerOff(){
      if(!built) build();
      cancelAnimationFrame(raf); raf = 0;
      clearTimeout(bootTimer);
      clearTimeout(failsafe);
      if(window.GLTBoot) GLTBoot.hide();
      const full = root.querySelector('#crt-full');
      let off = full.querySelector('#crt-off');
      if(!off){ off = document.createElement('div'); off.id = 'crt-off'; full.appendChild(off); }
      off.innerHTML = '';
      off.style.display = 'block';
      root.style.display = 'block';
      const bridge = name => { try{ if(window.TopBridge && TopBridge[name]) TopBridge[name](); }catch(e){} };
      let tries = 0;
      const go = () => {
        // the screen's size is known again once it's drawing
        if(!(window.innerWidth > 0 && window.innerHeight > 0) && ++tries < 60){ requestAnimationFrame(go); return; }
        full.style.transform = 'scale(' + Math.max(window.innerWidth / W, window.innerHeight / H) + ')';
        off.innerHTML = '<div class="off-pic"></div><div class="off-dot"></div>';
        bridge('powerOffStart');
        failsafe = setTimeout(() => {
          off.style.display = 'none'; off.innerHTML = ''; root.style.display = 'none';
          bridge('powerOffDone');
        }, 1100);
      };
      // two frames: the first one drawn after coming back, then start
      requestAnimationFrame(() => requestAnimationFrame(go));
    },
    stop(){
      clearTimeout(failsafe);
      const off = root && root.querySelector('#crt-off');
      if(off){ off.style.display = 'none'; off.innerHTML = ''; }
      clearTimeout(bootTimer);
      if(window.GLTBoot) GLTBoot.hide();
      cancelAnimationFrame(raf); raf = 0;
      if(root) root.style.display = 'none';
      try{ if(audio) audio.pause(); }catch(e){}
    }
  };
})();
