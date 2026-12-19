// Controls: a picture of the console's own controller, with a line from each button to the Thor button that presses it.
// It opens from the Controls button under Play, over the whole screen. It only shows the buttons, it never changes them.
//
// The title says Current Controls when the emulator's own settings could be read, and Default Controls when they
// couldn't (then it shows the buttons that emulator starts out with). The app does the reading (ControlsReader.java);
// controls-maps.js works out what the settings mean, and this draws it.
//
// Each controller is one file in controllers/ (n64.json): the picture, and where each button's line and Thor button go.
// A console with no file there has no Controls button.
(function(){
  const { model, pick, words, nameOf, WII_FILES, NAMES, DIRS, hotkeys } = window.glControls; // controls-maps.js

  // ---- Drawing the Thor's buttons ----

  const e = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const FACE = { X: ['#3d56bd', '#1f3391', '#121f61'], Y: ['#24875f', '#0c5f40', '#053a26'], A: ['#f4475a', '#dc1a33', '#98091c'], B: ['#ffd050', '#f5b01a', '#c27f05'] };
  const stops = list => list.map(([o, c]) => `<stop offset="${o}" stop-color="${c}"/>`).join('');
  const DEFS = `<defs>
    <radialGradient id="ctl-dish" cx="0.5" cy="0.35" r="0.7">${stops([[0, '#efe9e6'], [1, '#b9b0b4']])}</radialGradient>
    <linearGradient id="ctl-petal" x1="0" y1="0" x2="0" y2="1">${stops([[0, '#4a4e57'], [1, '#1d1f25']])}</linearGradient>
    <linearGradient id="ctl-shell" x1="0" y1="0" x2="0" y2="1">${stops([[0, '#f7f3f0'], [0.55, '#dcd5d3'], [1, '#aba2a6']])}</linearGradient>
    <linearGradient id="ctl-well" x1="0" y1="0" x2="1" y2="1">${stops([[0, '#8f8789'], [0.5, '#cfc6c4'], [1, '#f4efec']])}</linearGradient>
    <radialGradient id="ctl-rub" cx="0.4" cy="0.3" r="0.8">${stops([[0, '#555964'], [1, '#17191f']])}</radialGradient>
    <radialGradient id="ctl-cup" cx="0.6" cy="0.7" r="0.8">${stops([[0, '#3f434d'], [1, '#1f2127']])}</radialGradient>
    ${Object.keys(FACE).map(k => `<radialGradient id="ctl-f${k}" cx="0.4" cy="0.3" r="0.85">${stops([[0, FACE[k][0]], [0.6, FACE[k][1]], [1, FACE[k][2]]])}</radialGradient>`).join('')}
  </defs>`;
  const ring = shape => `<${shape} fill="none" stroke="#e4a93f" stroke-width="3.5"/>`;
  const txt = (x, y, s, size, fill, anchor, weight) =>
    `<text x="${x}" y="${y}" text-anchor="${anchor || 'middle'}" font-size="${size}" font-weight="${weight || 600}" fill="${fill || '#ece8f7'}">${e(s)}</text>`;

  function faceArt(k){
    const edge = k === 'B' ? ' stroke="#6b4300" stroke-width="3" paint-order="stroke" stroke-linejoin="round"' : '';
    return `<circle r="27" fill="url(#ctl-dish)" stroke="#8f8794"/><ellipse cx="2.5" cy="3" rx="22.5" ry="22" fill="#4b4348" opacity="0.45"/>
      <circle r="22" fill="url(#ctl-f${k})" stroke="#0d0a12" stroke-opacity="0.55" stroke-width="1.2"/>
      <path d="M-17 -6A18 18 0 0 1 -4 -17.5" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" opacity="0.6"/>
      <text y="8.5" text-anchor="middle" font-size="24" font-weight="600" fill="#fff"${edge}>${k}</text>`;
  }
  function stickArt(label){
    return `<circle r="38" fill="url(#ctl-shell)" stroke="#857d84"/><circle r="33" fill="url(#ctl-well)"/><circle r="29" fill="#4d474c" opacity="0.55"/>
      <circle cx="1.5" cy="3" r="25" fill="#08090c" opacity="0.6"/><circle r="24.5" fill="url(#ctl-rub)" stroke="#0b0c10"/>
      <circle r="21" fill="none" stroke="#8b909b" stroke-width="3.6" stroke-dasharray="1 1.7" opacity="0.55"/>
      <circle r="17" fill="url(#ctl-cup)" stroke="#0c0d11" stroke-width="1.5"/>
      <path d="M-13 -9A16 16 0 0 1 4 -15.5" fill="none" stroke="#a4a9b4" stroke-width="1.3" stroke-linecap="round" opacity="0.7"/>
      ${label ? `<text y="7" text-anchor="middle" font-size="20" font-weight="700" fill="#fff">${label}</text>` : ''}`;
  }
  function dpadArt(){
    const petal = a => `<g transform="rotate(${a})"><path d="M-10.5 -28a4 4 0 0 1 4-4h13a4 4 0 0 1 4 4V-13L0 -2.5-10.5 -13z" fill="url(#ctl-petal)"/>
      <path d="M-8.5 -29.5a3 3 0 0 1 2.5-1.2h12a3 3 0 0 1 2.5 1.2" fill="none" stroke="#c3c8cf" stroke-width="1.3" stroke-linecap="round"/>
      <path d="M0 -24.5l4 4.5h-8zM-4 -17.8h8" fill="none" stroke="#868c96" stroke-width="1.2" stroke-linejoin="round" stroke-linecap="round"/></g>`;
    return `<circle r="39" fill="url(#ctl-dish)" stroke="#8f8794" stroke-width="1.5"/>
      <path d="M-9 -35h18a5 5 0 0 1 5 5v16h16a5 5 0 0 1 5 5v18a5 5 0 0 1-5 5h-16v16a5 5 0 0 1-5 5h-18a5 5 0 0 1-5-5v-16h-16a5 5 0 0 1-5-5v-18a5 5 0 0 1 5-5h16v-16a5 5 0 0 1 5-5z" fill="#08080b"/>
      ${[0, 90, 180, 270].map(petal).join('')}`;
  }
  // Start has a small triangle pressed into it, Select a small square.
  function smallArt(k){
    return `<circle r="20" fill="url(#ctl-dish)"/><circle cx="1" cy="1.5" r="17.5" fill="#2a2228"/><circle r="16" fill="url(#ctl-shell)"/>
      <path d="${k === 'Select' ? 'M-5.5 -5.5h11v11h-11z' : 'M-4.5 -6.5 7 0 -4.5 6.5z'}" fill="#bfb6b6" stroke="#5c5459" stroke-width="1.7" stroke-linejoin="round"/>`;
  }
  // L1 and R1 are flat bars that curl down at the outer end; L2 and R2 are the domes above them.
  function shoulderArt(k){
    const bar = k[1] === '1';
    const d = bar ? 'M-40 20L-40 3C-40 -10 -33 -15 -24 -15L35 -15Q40 -15 40 -10L38 9Q37 14 31 14L-21 14C-31 14 -36 16 -40 20z'
      : 'M-37 20L-34 4C-29 -16 -12 -25 8 -25C26 -25 36 -13 37 3L37 15Q37 20 32 20z';
    const shine = bar ? 'M-33 -7C-30 -11 -27 -12 -22 -12L34 -12' : 'M-28 -4C-23 -16 -10 -22 8 -22C18 -22 25 -18 29 -12';
    return `<g transform="scale(${k[0] === 'R' ? -1 : 1} 1)"><path d="${d}" fill="#0b0910" opacity="0.7" transform="translate(0 3)"/>
      <path d="${d}" fill="url(#ctl-shell)" stroke="#857d84" stroke-linejoin="round"/><path d="${shine}" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" opacity="0.85"/></g>
      <text y="${bar ? 6.5 : 8}" text-anchor="middle" font-size="19" font-weight="700" fill="#39323a">${k}</text>`;
  }
  function art(id){
    if(FACE[id]) return faceArt(id);
    if(id === 'DP') return dpadArt();
    if(id === 'LS' || id === 'RS') return stickArt('');
    if(id === 'L3' || id === 'R3') return stickArt(id);
    if(id === 'Start' || id === 'Select') return smallArt(id);
    if(/^[LR][12]$/.test(id)) return shoulderArt(id);
    if(id.includes(':')) return `<circle r="25" fill="#211b33" stroke="#8c80b8" stroke-width="2"/><path transform="rotate(${{ U: 0, R: 90, D: 180, L: 270 }[id.slice(3)]})" d="M0 -11 11 8h-22z" fill="#ece8f7"/>`;
    return `<rect x="-38" y="-16" width="76" height="32" rx="9" fill="#211b33" stroke="#8c80b8"/><text y="5" text-anchor="middle" font-size="14" font-weight="600" fill="#ece8f7">${e(id)}</text>`;
  }
  function ringFor(id){
    if(FACE[id]) return ring('circle r="32"');
    if(/^[LR][12]$/.test(id)) return ring('rect x="-46" y="-31" width="92" height="57" rx="14"');
    if(id === 'Start' || id === 'Select') return ring('circle r="25"');
    return ring('circle r="43"');
  }
  const put = (id, x, y, changed, scale) => `<g transform="translate(${x} ${y})${scale ? ` scale(${scale})` : ''}">${changed ? ringFor(id) : ''}${art(id)}</g>`;

  const isBig = id => !!NAMES[id];
  // Words centred at x, moved in when they would run off the picture.
  const near = (x, y, t, size, fill) => {
    const half = t.length * size * 0.27 + 6;
    // a dark edge, so a line running behind doesn't make them hard to read
    return `<g stroke="#15121f" stroke-width="5" stroke-linejoin="round" paint-order="stroke">${txt(Math.round(Math.max(half, Math.min(720 - half, x))), y, t, size, fill)}</g>`;
  };
  function slotSvg(slot, s){
    // a button with no place of its own on the drawing, such as pressing a stick: words only
    if(slot.text) return near(slot.text[0], slot.text[1], slot.name + ': ' + (s.ids.join() === slot.name ? 'press' : words(s)), 15, s.changed ? '#e4a93f' : '');
    const [x, y] = slot.at;
    const captions = s.caption ? [[s.caption, ...slot.captions[0].slice(1)]] : slot.captions || [];
    let h = '', under = []; // under: words below a stick, a D-pad or four small buttons
    const tagWords = [];
    const ids = s.ids;
    const gold = id => !!s.changed && (!s.added || s.added.includes(id));
    if(s.four){
      const r = 27, at = [[0, -r], [0, r], [-r, 0], [r, 0]];
      if(s.changed) h += `<g transform="translate(${x} ${y})">${ring('circle r="46"')}</g>`;
      s.four.forEach((id, i) => { if(id) h += put(id, x + at[i][0], y + at[i][1], false, 0.48); });
      if(s.more && s.more.length) under.push('also ' + s.more.map(nameOf).join(', '));
    }else if(!ids.length){
      h += `<rect x="${x - 34}" y="${y - 14}" width="68" height="28" rx="9" fill="#1d172c" stroke="#4a4069"/>` + txt(x, y + 5, 'Not set', 15, '#a8a1c6');
    }else{
      h += put(ids[0], x, y, gold(ids[0]));
      const rest = ids.slice(1);
      if(ids[0] === 'Start' || ids[0] === 'Select') tagWords.push(ids[0]);
      if(isBig(ids[0])) under.push(nameOf(ids[0]));
      if(rest.length && slot.alt && !isBig(ids[0])){
        h += txt(slot.or[0], slot.or[1], 'or', 15) + put(rest[0], slot.alt[0], slot.alt[1], gold(rest[0]));
        if(rest[0] === 'Start' || rest[0] === 'Select') tagWords.push('or ' + rest[0]);
        if(rest.length > 1) tagWords.push('or ' + rest.slice(1).map(nameOf).join(', '));
      }else if(rest.length){
        const or = 'or ' + rest.map(nameOf).join(', ');
        (isBig(ids[0]) || (slot.tag && slot.tag[2] === 'end') ? under : tagWords).push(or);
      }
    }
    // words go beside the button where the drawing has a place for them, else under it, below any caption there
    const side = slot.tag && slot.tag[2] === 'end' && !slot.alt;
    if(s.note) (slot.tag && !side ? tagWords : under).push(s.note);
    if(slot.tag && !side){
      const words2 = tagWords.concat(under).join(' ');
      if(words2) h += txt(slot.tag[0], slot.tag[1], words2, 15, '', slot.tag[2]);
    }else{
      let list = under;
      if(side && tagWords.length) h += txt(slot.tag[0], slot.tag[1], tagWords.join(' '), 15, '', 'end');
      else list = under.concat(tagWords);
      const big = s.four || isBig(ids[0]) || ids[0] === 'L3' || ids[0] === 'R3';
      let top = y + (big ? 57 : 45);
      captions.filter(c => Math.abs(c[1] - x) < 60).map(c => c[2]).sort((p, q) => p - q)
        .forEach(v => { if(list.length && v > top - 15 && v < top + list.length * 18 - 3) top = v + 18; });
      list.forEach((w, i) => { h += near(x, top + i * 18, w, i ? 14 : 15, w.startsWith('or ') && s.added && !gold(ids[0]) ? '#e4a93f' : i ? '#c9c3e0' : ''); });
    }
    if(slot.caption) h += txt(slot.caption[1], slot.caption[2], slot.caption[0], 15);
    captions.forEach(c => { h += near(c[1], c[2], c[0], 15); });
    return h;
  }
  function lineSvg(p){
    const [x, y] = p.split(' ')[0].split(',');
    return `<polyline points="${p}" fill="none" stroke="#15121f" stroke-width="6.5" stroke-linejoin="round" stroke-linecap="round"/><circle cx="${x}" cy="${y}" r="6.5" fill="#15121f"/>
      <polyline points="${p}" fill="none" stroke="#fff" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round"/><circle cx="${x}" cy="${y}" r="4" fill="#fff"/>`;
  }
  // One Thor button on its own, for the strip of unused ones.
  function chip(id){
    const box = isBig(id) || id === 'L3' || id === 'R3' ? [-40, -40, 80, 80] : /^[LR][12]$/.test(id) ? [-42, -28, 84, 54] : FACE[id] ? [-28, -28, 56, 56] : [-22, -22, 44, 44];
    const label = id === 'Start' || id === 'Select' ? `<span>${e(id)}</span>` : '';
    return `<li aria-label="${e(nameOf(id))}">${label}<svg viewBox="${box.join(' ')}" class="${/^[LR][12]$/.test(id) ? 'wide' : ''}" aria-hidden="true">${id === 'LS' || id === 'RS' ? stickArt(id[0]) : art(id)}</svg></li>`;
  }

  // A Thor button drawn small, inside a line of words (the Hotkeys panel).
  function keySvg(id){
    const box = isBig(id) || id === 'L3' || id === 'R3' ? [-40, -40, 80, 80] : /^[LR][12]$/.test(id) ? [-42, -28, 84, 54] : FACE[id] ? [-28, -28, 56, 56] : id.includes(':') ? [-26, -26, 52, 52] : [-22, -22, 44, 44];
    const wide = /^[LR][12]$/.test(id) ? ' wide' : '';
    const label = id === 'Start' || id === 'Select' ? `<span>${e(id)}</span>` : '';
    return `<span class="ctl-key${wide}" title="${e(nameOf(id))}">${label}<svg viewBox="${box.join(' ')}" role="img" aria-label="${e(nameOf(id))}">${id === 'LS' || id === 'RS' ? stickArt(id[0]) : art(id)}</svg></span>`;
  }
  // The Hotkeys panel: over the picture, opened from the Hotkeys button beside Options.
  function hotkeysHtml(h, emu){
    const combo = cb => cb.map(keySvg).join('<span class="ctl-plus">+</span>');
    const rows = h.rows.map(r => `<div class="${r.combos.length ? '' : 'unset'}"><dt>${e(r.name)}</dt><dd>${r.combos.length
      ? r.combos.map(combo).join('<span class="ctl-or">or</span>') + (h.enabler && r.alone ? '<span class="ctl-or">on its own</span>' : '')
      : 'Not set'}</dd></div>`).join('');
    const lead = h.enabler ? `Hold ${keySvg(h.enabler)} then press:` : 'Press these together:';
    return `<div class="ctl-hk" hidden role="region" aria-label="${e(emu)} hotkeys">
      <p class="ctl-hk-lead">${lead}</p><dl class="ctl-hk-list">${rows}</dl></div>`;
  }

  // ---- The card ----

  // RetroAchievements' console name to the drawing in controllers/, and the logo when it isn't the drawing's own.
  // Arcade has none on purpose: every cabinet was different.
  const CONTROLLERS = {
    'Nintendo 64': 'n64', 'GameCube': 'gc', 'Wii': 'wii', 'Wii U': 'wiiu', 'Nintendo Switch': 'switch',
    'SNES/Super Famicom': 'snes', 'NES/Famicom': 'nes', 'Famicom Disk System': 'nes fds', 'Virtual Boy': 'vb',
    'Game Boy': 'gb', 'Game Boy Color': 'gbc', 'Game Boy Advance': 'gba', 'Nintendo DS': 'ds', 'Nintendo DSi': 'ds dsi', 'Nintendo 3DS': 'n3ds',
    'Genesis/Mega Drive': 'gen', 'Sega CD': 'gen segacd', '32X': 'gen 32x', 'Master System': 'sms', 'Game Gear': 'gg',
    'Saturn': 'sat', 'Sega Saturn': 'sat', 'Dreamcast': 'dc',
    'PlayStation': 'ps', 'PlayStation 2': 'ps2', 'PlayStation 3': 'ps3', 'PlayStation Portable': 'psp', 'PlayStation Vita': 'vita',
    'Xbox': 'xbox', 'Original Xbox': 'xbox', 'Xbox 360': 'x360',
    'PC Engine/TurboGrafx-16': 'tg', 'PC Engine CD/TurboGrafx-CD': 'tg pcenginecd',
    'Atari Lynx': 'lynx', 'Atari Jaguar': 'jag', 'Neo Geo CD': 'neo', 'Neo Geo': 'neogeo', 'Neo Geo Pocket': 'ngp', 'WonderSwan': 'ws', '3DO Interactive Multiplayer': 'tdo',
  };
  const fileFor = consoleName => CONTROLLERS[String(consoleName || '').trim()] || '';
  const TABS = { wii: 'Nunchuk', wiicc: 'Classic', wiir: 'Remote', wiis: 'Sideways' }; // the Wii's four ways to play
  const layouts = {};
  async function layout(name){
    if(!layouts[name]){
      const r = await fetch('controllers/' + name + '.json');
      if(!r.ok) throw new Error('no layout');
      layouts[name] = await r.json();
    }
    return layouts[name];
  }

  let el = null, reload = null, seen = null; // seen: what was read, for the Wii's tabs
  const isOpen = () => !!(el && el.classList.contains('open'));
  function build(){
    if(el) return el;
    el = document.createElement('div');
    el.className = 'controls-card';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-label', 'Controls');
    document.body.appendChild(el);
    el.addEventListener('click', ev => {
      const b = ev.target.closest('[data-act]');
      if(!b) return;
      if(b.dataset.act === 'close') close();
      else if(b.dataset.act === 'folder') thorBridge.savesPickFolder(b.dataset.emu);
      else if(b.dataset.act === 'tree') thorBridge.controlsPickFolder(b.dataset.emu);
      else if(b.dataset.act === 'options' && seen) options(seen.info);
      else if(b.dataset.act === 'tab' && seen) show(b.dataset.file, true);
      else if(b.dataset.act === 'hotkeys') toggleHotkeys();
    });
    document.addEventListener('keydown', ev => { if(ev.key === 'Escape' && isOpen() && !document.querySelector('.app-pop') && !toggleHotkeys(false)) close(); });
    window.addEventListener('popstate', () => { if(isOpen()) close(); }); // Back closes the profile behind it, so close with it
    return el;
  }
  function close(){
    if(!el) return;
    el.classList.remove('open');
    el.innerHTML = '';
    document.querySelectorAll('.ctl-pop').forEach(p => p.remove());
    reload = seen = null;
    document.documentElement.classList.remove('controls-open');
  }
  window.glControlsExit = () => { if(!isOpen()) return false; if(!toggleHotkeys(false)) close(); return true; };
  // Opens or closes the Hotkeys panel (open: true or false, or the other way from now). True when something changed.
  function toggleHotkeys(open){
    const panel = el && el.querySelector('.ctl-hk'), btn = el && el.querySelector('[data-act="hotkeys"]');
    if(!panel || !btn) return false;
    const now = !panel.hidden, want = open === undefined ? !now : open;
    if(want === now) return false;
    panel.hidden = !want;
    btn.setAttribute('aria-pressed', String(want));
    btn.focus();
    return true;
  }

  // Why the buttons shown aren't your own, with a way to put that right when there is one.
  const FOLDERS = { joey64: 'the data folder you picked in Joey64', ppsspp: 'the folder PPSSPP keeps its files in (the one with PSP in it)', azahar: 'the folder you picked in Azahar', azahar_rf: 'the folder you picked in Azahar RF' };
  function noteHtml(info, m){
    if(m.read) return '';
    if(m.other) return '<p class="ctl-note">Joey64 is set to play with another controller.</p>';
    const emu = e(info.emuLabel), id = e(info.emu);
    const button = act => ` <button type="button" data-act="${act}" data-emu="${id}">Choose folder</button>`;
    const usual = m.usual ? 'This is the usual layout. ' : '';
    if(FOLDERS[info.emu]){
      const why = info.folder ? `${emu}'s button settings aren't in the folder you chose.` : `${emu}'s button settings weren't found. Choose ${FOLDERS[info.emu]}.`;
      return `<p class="ctl-note">${usual}${info.files ? `No buttons are set in ${emu} yet.` : why + button('folder')}</p>`;
    }
    if(m.reads && info.linked && !info.found) return `<p class="ctl-note">${usual}There are no ${emu} button settings in the folder you chose (${e(info.where)}).${button('tree')}</p>`;
    if(m.reads && info.files) return `<p class="ctl-note">${usual}No buttons for this controller are set in ${emu} yet.</p>`;
    if(m.reads && info.shares) return `<p class="ctl-note">${usual}To see your own, let this app read ${emu}'s folder once: pick ${emu} in the list, then Use this folder.${button('tree')}</p>`;
    return m.usual ? `<p class="ctl-note">${emu} doesn't let other apps see its buttons, so this is the usual layout.</p>` : '';
  }

  function draw(L, info, m, file, logo){
    const emu = info.emu === 'retroarch' ? 'RetroArch · ' + (info.coreLabel || info.core) : info.emuLabel;
    const [bx, by, bw, bh] = L.box;
    const slots = L.slots.filter(s => !s.opt || hasAny(m.slots[s.id])).map(s => [s, m.slots[s.id] || { ids: [] }]);
    const logoSrc = /\./.test(L.logo) ? 'controllers/' + L.logo : `logos/consoles/${logo || L.logo}.webp`;
    const tabs = !TABS[file] ? '' : `<div class="ctl-tabs" role="group" aria-label="Wii controller">${WII_FILES.map(f =>
      `<button type="button" data-act="tab" data-file="${f}" aria-pressed="${f === file}">${TABS[f]}</button>`).join('')}</div>`;
    // a stick that isn't used goes without its press
    const unused = m.unused.filter(x => !(x === 'L3' && m.unused.includes('LS')) && !(x === 'R3' && m.unused.includes('RS')));
    const hk = hotkeys(info);
    el.innerHTML = `
      <div class="ctl-head${tabs ? ' tabbed' : ''}">
        <img class="ctl-logo" src="${e(logoSrc)}" alt="${e(L.name)}">
        <div class="ctl-title"><h2>${m.title}</h2><p><span>${e(emu)}</span> <button type="button" class="ctl-options" data-act="options">Options</button>${hk ? ' <button type="button" class="ctl-options" data-act="hotkeys" aria-pressed="false">Hotkeys</button>' : ''}${m.anyChanged ? ' <b>Gold: changed for this game</b>' : ''}</p></div>
        ${tabs}
        <button type="button" class="ctl-close" data-act="close" aria-label="Close">✕</button>
      </div>
      ${noteHtml(info, m)}
      <div class="ctl-pic"><svg viewBox="0 54 720 492" role="img" aria-label="${e(L.name)} controller">${DEFS}
        <image href="controllers/${e(L.picture)}" x="${bx}" y="${by}" width="${bw}" height="${bh}"/>
        ${L.letters.map(([t, x, y, size, fill]) => txt(x, y, t, size, fill, 'middle', 700)).join('')}
        ${slots.map(([a]) => (a.line ? lineSvg(a.line) : '')).join('')}
        ${slots.map(([a, b]) => slotSvg(a, b)).join('')}
        ${(L.notes || []).map(([t, x, y]) => txt(x, y, t, 15)).join('')}
      </svg>${hk ? hotkeysHtml(hk, info.emuLabel) : ''}</div>
      <dl class="ctl-list">${slots.map(([a, b]) => `<div class="${b.changed ? 'changed' : ''}"><dt>${e(b.caption || a.name)}</dt><dd>${e(words(b))}</dd></div>`).join('')}</dl>
      ${unused.length ? `<div class="ctl-unused"><h3>Unused buttons on your handheld</h3><ul>${unused.map(chip).join('')}</ul></div>` : ''}`;
  }
  const hasAny = s => !!(s && (s.ids.length || s.four));

  // Whether A/B and X/Y are shown the other way round for an emulator, kept on this device.
  const swapKey = emu => 'gltControlsSwap:' + emu;
  function swapOn(emu){ try{ return localStorage.getItem(swapKey(emu)) === '1'; }catch(err){ return false; } }

  // Where the buttons were read, with a way to choose again or let go of the folder, and the A/B swap.
  function options(info){
    const emu = info.emuLabel, id = info.emu;
    const tree = !!(info.linked || info.shares) && typeof thorBridge.controlsForgetFolder === 'function';
    const lines = [];
    if(info.where) lines.push('Looking in: ' + info.where);
    if(info.found) lines.push('Found: ' + info.found);
    else if(info.linked) lines.push(`No ${emu} button settings are in this folder.`);
    if(!lines.length) lines.push(tree ? 'No folder is connected.' : `${emu}'s own settings weren't read.`);
    if(FOLDERS[id] && info.folder) lines.push('Save Manager uses the folder you choose too.');
    const pop = document.createElement('div');
    pop.className = 'app-pop ctl-pop';
    pop.innerHTML = `<div class="app-pop-card" role="dialog" aria-label="Controls options">
      <div class="app-pop-title">${e(emu)}</div>
      ${lines.map(l => `<div class="app-pop-sub">${e(l)}</div>`).join('')}
      ${tree || FOLDERS[id] ? `<button class="btn-primary" data-do="pick">${info.linked || info.folder ? 'Choose another folder' : 'Choose folder'}</button>` : ''}
      ${info.linked && tree ? '<button class="btn-primary" data-do="forget">Disconnect folder</button>' : ''}
      <button class="btn-primary" data-do="swap">${info.swap ? 'Undo the A/B and X/Y swap' : 'Swap A/B and X/Y on this card'}</button>
      <div class="app-pop-sub">The swap only changes what the card shows for ${e(emu)}.</div>
      <button class="btn-ghost" data-do="close">Close</button>
    </div>`;
    document.body.appendChild(pop);
    pop.addEventListener('click', ev => {
      const b = ev.target.closest('[data-do]');
      if(!b && ev.target !== pop) return;
      pop.remove();
      const act = b && b.dataset.do;
      if(act === 'pick'){ if(tree) thorBridge.controlsPickFolder(id); else thorBridge.savesPickFolder(id); return; }
      if(act === 'forget') thorBridge.controlsForgetFolder(id);
      else if(act === 'swap'){ try{ if(info.swap) localStorage.removeItem(swapKey(id)); else localStorage.setItem(swapKey(id), '1'); }catch(err){} }
      else return;
      if(reload) reload();
    });
  }

  // Draws one controller from what was read; keepFocus when a tab was pressed, so a gamepad stays on it.
  async function show(file, keepFocus){
    const now = seen;
    let L, m = null;
    try{ L = await layout(file); m = now.info && now.info.ok ? model(now.info, file) : null; }catch(err){}
    if(!isOpen() || seen !== now) return;
    if(!m){
      close();
      showToast((now.info && now.info.message) || 'Controls aren\'t known for this emulator yet.');
      return;
    }
    draw(L, now.info, m, file, now.logo);
    if(keepFocus){ const b = el.querySelector('.ctl-tabs [aria-pressed="true"]'); if(b) b.focus(); }
  }

  async function open(args, file){
    build();
    el.innerHTML = '<div class="ctl-wait">Looking at your buttons…</div>';
    el.classList.add('open');
    document.documentElement.classList.add('controls-open');
    const [name, logo] = file.split(' ');
    const run = async () => {
      let info = null;
      try{ info = await smAsk('controlsInfo', [args, true]); }catch(err){}
      if(!isOpen() || reload !== run) return;
      if(info) info.swap = swapOn(info.emu);
      seen = { info, logo };
      show(info && info.ok ? pick(info, name) : name);
    };
    reload = run;
    run();
  }

  // a folder picked for an emulator (here or in Save Manager): look again
  const before = window.thorSaveFolder;
  window.thorSaveFolder = function(){
    if(before) before.apply(this, arguments);
    if(isOpen() && reload) reload();
  };
  window.thorControlsFolder = () => { if(isOpen() && reload) reload(); };

  // The row with Play: names the emulator on Play, and adds a button with the console's own controller, only for a
  // console with a drawing and an emulator whose buttons are known. Done again when another emulator is chosen.
  async function setup(card, game){
    if(!thorBridge || typeof thorBridge.controlsInfo !== 'function') return;
    const row = card.querySelector('.play-row'), play = row && row.querySelector('#modal-play-btn');
    if(!play || row.dataset.controls) return;
    row.dataset.controls = '1';
    // a Neo Geo game is an Arcade game to RetroAchievements; it has a controller of its own (views.js)
    const neo = /^arcade$/i.test(game.console || '') && typeof isNeoGeoGame === 'function' && isNeoGeoGame(game.gameId);
    const file = fileFor(neo ? 'Neo Geo' : game.console);
    let turn = 0;
    const update = async about => {
      const mine = ++turn;
      const args = JSON.stringify({ gameId: Number(game.gameId) || 0, ...about });
      const info = await smAsk('controlsInfo', [args, false]);
      if(mine !== turn || !row.isConnected || card.dataset.gameId !== String(game.gameId)) return;
      const ok = !!(info && info.ok);
      if(typeof biosCheck !== 'undefined') biosCheck.profile(card, game, about);
      const text = play.querySelector('.play-text');
      if(text) text.textContent = ok && info.emuLabel ? 'Play in ' + info.emuLabel : 'Play on this device';
      let btn = row.querySelector('#modal-controls-btn');
      if(!ok || !file || !model(info, file.split(' ')[0])){ if(btn) btn.remove(); return; }
      if(!btn){
        let pic = file.split(' ')[0] + '.webp';
        try{ pic = (await layout(file.split(' ')[0])).picture || pic; }catch(err){} // Neo Geo uses the Neo Geo CD's picture
        if(mine !== turn || row.querySelector('#modal-controls-btn')) return;
        btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'btn-controls';
        btn.id = 'modal-controls-btn';
        btn.title = 'Controls';
        btn.setAttribute('aria-label', 'Controls');
        btn.innerHTML = `<img src="controllers/${e(pic)}" alt="" decoding="async">`;
        row.appendChild(btn);
      }
      btn.onclick = () => open(args, file);
    };
    row.addEventListener('emuchanged', ev => update(ev.detail));
    update({ title: game.title || '', console: game.console || '', file: game.file || '' });
  }
  window.setupControlsCard = setup;
})();
