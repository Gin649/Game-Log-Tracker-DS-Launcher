// Console boot screens: after a short burst of static, the top screen shows a 2-second start-up card for the game's
// system while the emulator opens over it. crt-start.js calls GLTBoot.show() when the static is done.
//
// Each family of systems shares one look (an LCD drop for the Game Boys, a spinning disc for CD systems...), with its
// own colours and the system's logo from logos/consoles. Each has a short start-up sound, which the app plays
// (TopBridge.bootSound), since the page couldn't always play sounds itself.
(function(){
  // id: [look, background, accent, sound]. The id is also the logo's file name.
  const SYSTEMS = {
    gb: ['lcd', 'radial-gradient(circle at 50% 45%, #b7c96a 0%, #8fa53f 70%, #6e8430 100%)', '#1f2a14', 'gb'],
    gbc: ['lcd', 'radial-gradient(circle at 50% 45%, #d9d2f2 0%, #8f7fd0 75%, #5b4aa8 100%)', '#1c1638', 'gbc'],
    gba: ['lcd', 'radial-gradient(circle at 50% 45%, #c9c2f5 0%, #5a4fc7 75%, #2f2687 100%)', '#14103a', 'gba'],
    pokemonmini: ['lcd', 'radial-gradient(circle at 50% 45%, #c7d6b4 0%, #93a77c 80%)', '#26301c', 'blip'],
    megaduck: ['lcd', 'radial-gradient(circle at 50% 45%, #b8c39a 0%, #7e8a5d 80%)', '#262c18', 'blip'],
    supervision: ['lcd', 'radial-gradient(circle at 50% 45%, #b9c6a8 0%, #7f8f6b 80%)', '#232b1c', 'blip'],
    neogeopocket: ['lcd', 'radial-gradient(circle at 50% 45%, #e6e1d2 0%, #a79f86 80%)', '#1d1a14', 'blip'],
    wonderswan: ['lcd', 'radial-gradient(circle at 50% 45%, #d5dbe3 0%, #8f9aa9 80%)', '#1a1f27', 'blip'],
    gamegear: ['lcd', 'radial-gradient(circle at 50% 45%, #2b3a8f 0%, #0e1440 80%)', '#05071c', 'sega'],
    lynx: ['lcd', 'radial-gradient(circle at 50% 45%, #f0a43a 0%, #a8541a 80%)', '#2a1406', 'blip'],
    nes: ['pop', 'radial-gradient(circle at 50% 40%, #3a3a3a 0%, #0d0d0d 75%)', '#d8343c,#d8343c,#9a9a9a,#9a9a9a', 'coin'],
    fds: ['pop', 'radial-gradient(circle at 50% 40%, #3a1414 0%, #0d0505 75%)', '#e2b23a,#d8343c,#e2b23a,#d8343c', 'coin'],
    snes: ['pop', 'radial-gradient(circle at 50% 40%, #2a2640 0%, #0b0a12 75%)', '#d8343c,#f2c230,#2fa34a,#3a63c9', 'snes'],
    genesis: ['speed', '#05060d', '#3d7bff', 'sega'],
    '32x': ['speed', '#0d0505', '#e8352b', 'sega'],
    mastersystem: ['speed', '#08080c', '#e8352b', 'sega'],
    sg1000: ['speed', '#06080e', '#5aa0ff', 'sega'],
    pcengine: ['speed', '#0a0a0a', '#f07a2a', 'coin'],
    segacd: ['disc', 'radial-gradient(circle at 50% 50%, #1b2c66 0%, #070b1c 70%)', '#070b1c', 'sega'],
    pcenginecd: ['disc', 'radial-gradient(circle at 50% 50%, #3b2a14 0%, #0d0905 70%)', '#0d0905', 'coin'],
    pcfx: ['disc', 'radial-gradient(circle at 50% 50%, #2a1a3e 0%, #0a0610 70%)', '#0a0610', 'blip'],
    neogeocd: ['disc', 'radial-gradient(circle at 50% 50%, #3e3410 0%, #0e0b03 70%)', '#0e0b03', 'coin'],
    jaguarcd: ['disc', 'radial-gradient(circle at 50% 50%, #3e1010 0%, #0e0303 70%)', '#0e0303', 'blip'],
    '3do': ['disc', 'radial-gradient(circle at 50% 50%, #1f2a3a 0%, #070a10 70%)', '#070a10', 'blip'],
    ps1: ['sweep', '#000', '#8d8d8d', 'ps1'],
    ps2: ['sweep', 'radial-gradient(circle at 50% 50%, #0c1a44 0%, #000 70%)', '#6f8fd8', 'ps2'],
    ps3: ['sweep', 'linear-gradient(160deg, #1a0d2a, #000 60%)', '#b9a9d8', 'ps3'],
    psp: ['sweep', 'linear-gradient(180deg, #0f1f33, #03060c)', '#9cc3ea', 'psp'],
    vita: ['sweep', 'radial-gradient(circle at 50% 40%, #0f2540 0%, #02060d 70%)', '#8bd0ff', 'psp'],
    xbox: ['sweep', 'radial-gradient(circle at 50% 50%, #0d3a12 0%, #000 70%)', '#7ddc4a', 'xbox'],
    xbox360: ['sweep', 'radial-gradient(circle at 50% 50%, #e9f3e3 0%, #9fbf8f 80%)', '#2a4f1c', 'xbox'],
    n64: ['spin', 'radial-gradient(ellipse at 50% 45%, #2a1f4a 0%, #08060f 70%)', '', 'n64'],
    gamecube: ['spin', 'radial-gradient(ellipse at 50% 45%, #3a2a6a 0%, #0b0716 70%)', '', 'gamecube'],
    saturn: ['spin', 'radial-gradient(ellipse at 50% 45%, #1c2f56 0%, #050912 70%)', '', 'sega'],
    dreamcast: ['spin', 'radial-gradient(ellipse at 50% 45%, #f6f6f6 0%, #c9cdd6 80%)', '', 'sega'],
    jaguar: ['spin', 'radial-gradient(ellipse at 50% 45%, #3a0d0d 0%, #0a0202 70%)', '', 'blip'],
    nds: ['split', 'linear-gradient(180deg, #e9ecf2, #b9c0cc)', '#2c3340', 'nds'],
    dsi: ['split', 'linear-gradient(180deg, #f1f1f1, #c2c2c2)', '#2c2c2c', 'nds'],
    '3ds': ['split', 'linear-gradient(180deg, #f5f7fa, #c8ced8)', '#c8102e', '3ds'],
    wiiu: ['split', 'linear-gradient(180deg, #f6fbff, #c9dbe8)', '#1aa1d6', 'wiiu'],
    switch: ['split', 'linear-gradient(90deg, #00b6e1 0 50%, #ff5a4a 50% 100%)', '#fff', 'switch'],
    switch2: ['dock', 'radial-gradient(circle at 50% 50%, #2b2b33 0%, #0b0b0f 75%)', '#1fb6e6,#ff5a4a', 'switch2'],
    wii: ['ripple', 'radial-gradient(circle at 50% 50%, #ffffff 0%, #dfe6ee 80%)', '#3aa7e0', 'wii'],
    atari2600: ['stripes', '#000', '#e8352b,#f07a2a,#f2c230,#e0a020', 'blip'],
    atari5200: ['stripes', '#000', '#3a63c9,#5aa0ff,#9cc3ea,#e8e8e8', 'blip'],
    atari7800: ['stripes', '#000', '#e8352b,#f2c230,#2fa34a,#3a63c9', 'blip'],
    colecovision: ['stripes', '#000', '#e8352b,#f07a2a,#f2c230,#2fa34a', 'blip'],
    intellivision: ['stripes', '#000', '#c9a23a,#8a6a2e,#c9a23a,#e8d9a8', 'blip'],
    odyssey2: ['stripes', '#000', '#3a63c9,#e8352b,#f2c230,#2fa34a', 'blip'],
    channelf: ['stripes', '#000', '#e07a2a,#7a4a1a,#e8c89a,#e07a2a', 'blip'],
    arcadia2001: ['stripes', '#000', '#5a4fc7,#3a63c9,#59c9a5,#f2c230', 'blip'],
    vectrex: ['vector', '#000', '#e8f4ff', 'blip'],
    virtualboy: ['vector', '#000', '#ff1a1a', 'blip'],
    c64: ['computer', '#3f3fcf', '#a5a5ff', 'blip'],
    amiga: ['computer', '#0055aa', '#ffffff', 'blip'],
    msx: ['computer', '#2a2ad8', '#ffffff', 'blip'],
    zxspectrum: ['computer', '#cfcfcf', '#000000', 'blip'],
    appleii: ['computer', '#000', '#33ff66', 'blip'],
    amstradcpc: ['computer', '#000080', '#ffff00', 'blip'],
    pc88: ['computer', '#000', '#ffffff', 'blip'],
    dos: ['computer', '#000', '#c0c0c0', 'blip'],
    windows: ['sweep', 'linear-gradient(160deg, #0a2a5a, #000 70%)', '#5aa0ff', 'blip'],
    arcade: ['coin', '#000', '#f2c230', 'blip'],
    neogeo: ['coin', 'radial-gradient(circle at 50% 45%, #2a2208 0%, #000 70%)', '#e4c060', 'coin'],
  };
  // The app's system folders (data/config/systems.json) to the cards above. A folder that isn't here gets none.
  const FOLDERS = {
    gb: 'gb', gbh: 'gb', gbc: 'gbc', gbch: 'gbc', gba: 'gba', gbah: 'gba', pokemini: 'pokemonmini', megaduck: 'megaduck',
    supervision: 'supervision', ngp: 'neogeopocket', ngpc: 'neogeopocket', wonderswan: 'wonderswan', wonderswancolor: 'wonderswan',
    gamegear: 'gamegear', atarilynx: 'lynx', nes: 'nes', famicom: 'nes', nesh: 'nes', fds: 'fds', snes: 'snes', sfc: 'snes',
    snesh: 'snes', 'snes-msu1': 'snes', genesis: 'genesis', megadrive: 'genesis', genh: 'genesis', 'msu-md': 'genesis',
    sega32x: '32x', mastersystem: 'mastersystem', 'sg-1000': 'sg1000', pcengine: 'pcengine', tg16: 'pcengine', segacd: 'segacd',
    'tg-cd': 'pcenginecd', tgcd: 'pcenginecd', megacd: 'segacd', megadrivejp: 'genesis', mark3: 'mastersystem',
    pcenginecd: 'pcenginecd', pcfx: 'pcfx', neogeocd: 'neogeocd', atarijaguarcd: 'jaguarcd', '3do': '3do', psx: 'ps1',
    ps2: 'ps2', ps3: 'ps3', psp: 'psp', psvita: 'vita', xbox: 'xbox', xbox360: 'xbox360', n64: 'n64', gc: 'gamecube',
    saturn: 'saturn', dreamcast: 'dreamcast', atarijaguar: 'jaguar', nds: 'nds', n3ds: '3ds', wiiu: 'wiiu', switch: 'switch',
    switch2: 'switch2',
    wii: 'wii', atari2600: 'atari2600', atari5200: 'atari5200', atari7800: 'atari7800', colecovision: 'colecovision',
    intellivision: 'intellivision', odyssey2: 'odyssey2', channelf: 'channelf', arcadia: 'arcadia2001', vectrex: 'vectrex',
    virtualboy: 'virtualboy', msx: 'msx', amiga: 'amiga', amstradcpc: 'amstradcpc', apple2: 'appleii', pc8800: 'pc88',
    arcade: 'arcade', naomi: 'arcade', naomi2: 'arcade', atomiswave: 'arcade', neogeo: 'neogeo',
  };

  // Android ports' console names (data/ports.json) that differ from the cards' own names. A port gets its console's
  // card with a PORT tag (keys start with "port:").
  const PORT_NAMES = {
    pc: 'windows', x360: 'xbox360', 'og xbox': 'xbox', gcn: 'gamecube', ds: 'nds', psvita: 'vita', gen: 'genesis', ami: 'amiga',
    neogeopocketcolor: 'neogeopocket', sms: 'mastersystem', gg: 'gamegear',
  };
  // The card for a system folder, or for "port:<console>"; '' when there is none.
  function cardFor(key){
    const k = String(key || '').toLowerCase();
    if(k.startsWith('port:')){
      const c = k.slice(5);
      const id = PORT_NAMES[c] || c;
      return SYSTEMS[id] ? id : '';
    }
    return FOLDERS[k] || '';
  }

  const e = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
  const img = (id, cls, extra) => `<img class="${cls}" src="logos/consoles/${id}.webp" alt=""${extra || ''}>`;

  function html(id, s){
    const [look, bg, acc] = s;
    const c = String(acc).split(',');
    const c4 = i => e(c[i] || c[0]);
    const logo = cls => img(id, cls);
    switch(look){
      case 'lcd': return `<div class="bc-frame" style="background:${e(c[0])}">${logo('bc-logo bc-lcd')}</div>
        <div class="bc-power" style="color:${e(c[0])}"><span></span>POWER</div>`;
      case 'pop': return `<div class="bc-col">${logo('bc-logo bc-pop')}<div class="bc-dots">${[0, 1, 2, 3].map(i => `<span style="background:${c4(i)};animation-delay:${0.7 + i * 0.15}s"></span>`).join('')}</div></div>`;
      case 'speed': return `<div class="bc-line" style="top:150px;width:70%;height:4px;background:linear-gradient(90deg,transparent,${e(c[0])})"></div>
        <div class="bc-line" style="top:270px;width:80%;height:6px;background:linear-gradient(90deg,transparent,#fff);animation-delay:.1s;animation-duration:.55s"></div>
        <div class="bc-line" style="top:380px;width:60%;height:3px;background:linear-gradient(90deg,transparent,${e(c[0])});animation-delay:.05s;animation-duration:.8s"></div>
        ${logo('bc-logo bc-slide')}<div class="bc-flash"></div>`;
      case 'disc': return `<div class="bc-disc"><div style="background:${e(c[0])}"></div></div>${logo('bc-logo bc-popup')}`;
      case 'sweep': return `<div class="bc-col"><div class="bc-sweepbox">${logo('bc-logo bc-fade')}<div class="bc-shine"></div></div><div class="bc-rule" style="background:${e(c[0])}"></div></div>`;
      case 'spin': return `<div class="bc-col">${logo('bc-logo bc-spin')}${img(id, 'bc-logo bc-mirror', ' aria-hidden="true"')}</div>`;
      case 'split': return `<div class="bc-col"><div class="bc-halves">${logo('bc-top')}${img(id, 'bc-bottom', ' aria-hidden="true"')}</div><div class="bc-rule bc-rule-fast" style="background:${e(c[0])}"></div></div>`;
      // two bars slide in and lock on to the logo's tile (a bigger picture than the one on the console bar)
      case 'dock': return `<div class="bc-ring bc-dockring"></div><div class="bc-dock"><span class="bc-bar bc-bar-l" style="background:${e(c[0])}"></span>${img(id + '-boot', 'bc-docklogo')}<span class="bc-bar bc-bar-r" style="background:${e(c[1] || c[0])}"></span></div>`;
      case 'ripple': return [0, 0.3, 0.6].map(d => `<div class="bc-ring" style="border-color:${e(c[0])};animation-delay:${d}s"></div>`).join('') + logo('bc-logo bc-late');
      case 'stripes': return `<div class="bc-col">${logo('bc-logo bc-after')}<div class="bc-bars">${[0, 1, 2, 3].map(i => `<div style="background:${c4(i)};animation-delay:${i * 0.15}s"></div>`).join('')}</div></div>`;
      case 'vector': return logo('bc-logo bc-vector" style="filter:drop-shadow(0 0 6px ' + e(c[0]) + ') drop-shadow(0 0 18px ' + e(c[0]) + ')');
      case 'computer': return `<div class="bc-term" style="color:${e(c[0])};box-shadow:inset 0 0 0 36px ${e(c[0])}22">
        <div class="bc-type">LOAD "GAME"</div><div class="bc-type" style="animation-delay:.7s;animation-duration:.5s">LOADING...</div>
        <div><span class="bc-cursor" style="background:${e(c[0])}"></span></div>${logo('bc-logo bc-termlogo')}</div>`;
      case 'coin': return `<div class="bc-col bc-arcade" style="color:${e(c[0])}">${logo('bc-logo bc-zoom')}
        <div class="bc-credit"><span class="bc-insert">INSERT COIN</span><span class="bc-cr">CREDIT 01</span></div></div>`;
    }
    return '';
  }

  let el = null, soundTimer = 0;
  window.GLTBoot = {
    // True when the folder has a card. Only says, shows nothing.
    has(folder){ return !!cardFor(folder); },
    // Shows the card in the start-up animation's frame, and asks the app for its sound (on the LCD drop, when the
    // logo lands; with the side bars, when they lock on). False when this system has no card.
    show(folder, frame){
      const id = cardFor(folder);
      const s = SYSTEMS[id];
      if(!s || !frame) return false;
      if(!el){ el = document.createElement('div'); el.id = 'boot-card'; }
      el.style.background = s[1];
      el.className = 'bc look-' + s[0];
      el.innerHTML = html(id, s) + (String(folder).toLowerCase().startsWith('port:') ? '<div class="bc-port">PORT</div>' : '');
      frame.appendChild(el);
      el.style.display = 'flex';
      clearTimeout(soundTimer);
      try{ if(window.TopBridge && TopBridge.bootSound) TopBridge.bootSound(s[3], s[0] === 'lcd' ? 500 : s[0] === 'dock' ? 770 : 0); }catch(err){}
      return true;
    },
    hide(){
      clearTimeout(soundTimer);
      if(el){ el.style.display = 'none'; el.innerHTML = ''; }
    },
  };
})();
