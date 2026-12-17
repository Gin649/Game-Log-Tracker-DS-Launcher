// Controls: a picture of the console's own controller, with a line from each button to the Thor button that presses it.
// It opens from the Controls button under Play, over the whole screen. It only shows the buttons, it never changes them.
//
// The title says Current Controls when the emulator's own settings could be read, and Default Controls when they
// couldn't (then it shows the buttons that emulator starts out with). The app does the reading (ControlsReader.java);
// working out what the settings mean is done here.
//
// Each controller is one file in controllers/ (n64.json): the picture, and where each button's line and Thor button go.
// A console with no file there has no Controls button.
(function(){
  // ---- What each emulator's settings mean ----

  const ALL = ['A', 'B', 'X', 'Y', 'L1', 'R1', 'L2', 'R2', 'L3', 'R3', 'Start', 'Select', 'DP', 'LS', 'RS'];
  const NAMES = { DP: 'D-pad', LS: 'Left stick', RS: 'Right stick' };
  const DIR_NAMES = { U: 'up', D: 'down', L: 'left', R: 'right' };
  const nameOf = id => id.includes(':') ? NAMES[id.slice(0, 2)] + ' ' + DIR_NAMES[id.slice(3)] : (NAMES[id] || id);

  // Android's number for a button to the letter printed on the Thor. The Thor has a switch for how it sends A, B, X
  // and Y: by the printed letter ("label"), or the way an Xbox pad does ("position"), where the bottom button is A.
  const KEYS = { 102: 'L1', 103: 'R1', 104: 'L2', 105: 'R2', 106: 'L3', 107: 'R3', 108: 'Start', 109: 'Select',
    19: 'DP:U', 20: 'DP:D', 21: 'DP:L', 22: 'DP:R' };
  const BY_LABEL = { 96: 'A', 97: 'B', 99: 'X', 100: 'Y' };
  const BY_POSITION = { 96: 'B', 97: 'A', 99: 'Y', 100: 'X' };
  const AXES = { '0-': 'LS:L', '0+': 'LS:R', '1-': 'LS:U', '1+': 'LS:D', '11-': 'RS:L', '11+': 'RS:R', '14-': 'RS:U', '14+': 'RS:D',
    '17+': 'L2', '23+': 'L2', '18+': 'R2', '22+': 'R2' };
  const keyId = (code, mode) => KEYS[code] || (mode === 'label' ? BY_LABEL : BY_POSITION)[code] || 'Key ' + code;

  const DIRS = ['U', 'D', 'L', 'R'];

  // Four directions, each a list of what presses it, as one slot: a whole stick or D-pad when all four match, else
  // the four buttons on their own. More inputs on top of those are named in words.
  function group(lists){
    const whole = n => {
      const g = (lists.U[n] || '').slice(0, 2);
      return NAMES[g] && DIRS.every(d => lists[d][n] === g + ':' + d) ? g : '';
    };
    const ids = [];
    let n = 0;
    while(whole(n)) ids.push(whole(n++));
    const rest = [];
    DIRS.forEach(d => lists[d].slice(ids.length ? n : 1).forEach(x => { if(!rest.includes(x)) rest.push(x); }));
    if(ids.length) return { ids: ids.concat(rest) };
    const four = DIRS.map(d => lists[d][0] || '');
    return four.some(Boolean) ? { ids: [], four, more: rest } : { ids: [] };
  }

  const std = () => ({
    L: { ids: ['L1'] }, R: { ids: ['R1'] }, Start: { ids: ['Start'] }, Z: { ids: ['L2'] },
    A: { ids: ['B'] }, B: { ids: ['Y'] }, D: { ids: ['DP'] }, C: { ids: ['RS'] }, Stick: { ids: ['LS'] },
  });

  // The buttons each N64 emulator starts out with, from its own source. "busy" are Thor buttons the game doesn't use
  // but the emulator does, so they aren't listed as unused.
  const N64_DEFAULTS = {
    joey64: () => ({ slots: std(), busy: ['Select'] }), // Select is its hotkey button
    mupen64plusae: mode => { // its "Android Gamepad" profile; the other two face buttons open its menu
      const s = std();
      s.A = { ids: [keyId(96, mode)] };
      s.B = { ids: [keyId(99, mode)] };
      s.Z = { ids: ['L2', 'L3'] };
      s.Start = { ids: ['Start', 'R3'] };
      return { slots: s, busy: [keyId(97, mode), keyId(100, mode)] };
    },
    mupen64plus_next: () => retroSlots('', '', false),
    parallel_n64: () => retroSlots('', '', true),
  };

  // ---- RetroArch ----

  // RetroArch numbers a controller's buttons 0 to 15 and its sticks' directions 16 to 23. These are the names it gives
  // them in a remap file, in that order, and the Thor's own for each.
  const RETRO_KEYS = ['b', 'y', 'select', 'start', 'up', 'down', 'left', 'right', 'a', 'x', 'l', 'r', 'l2', 'r2', 'l3', 'r3',
    'l_x+', 'l_x-', 'l_y+', 'l_y-', 'r_x+', 'r_x-', 'r_y+', 'r_y-'];
  const RETRO_IDS = ['B', 'Y', 'Select', 'Start', 'DP:U', 'DP:D', 'DP:L', 'DP:R', 'A', 'X', 'L1', 'R1', 'L2', 'R2', 'L3', 'R3',
    'LS:R', 'LS:L', 'LS:D', 'LS:U', 'RS:R', 'RS:L', 'RS:D', 'RS:U'];
  const cfg = (text, name) => {
    const line = String(text || '').split('\n').find(l => l.slice(0, l.indexOf('=')).trim() === name);
    return line ? line.slice(line.indexOf('=') + 1).trim().replace(/"/g, '') : '';
  };

  // A core's N64 buttons after a remap file (name = number: this button now does what that one does; -1 turns it off).
  function retroSlots(remap, opt, parallel){
    const does = RETRO_KEYS.map((k, i) => {
      const v = cfg(remap, 'input_player1_' + (i < 16 ? 'btn_' : 'stk_') + k);
      if(!/^-?\d+$/.test(v)) return i;
      return Number(v) >= 0 && Number(v) < 24 ? Number(v) : -1;
    });
    const by = n => RETRO_IDS.filter((_, i) => does[i] === n); // the Thor's buttons that do what button n does
    const dirs = (u, d, l, r) => group({ U: u, D: d, L: l, R: r });
    // "Independent C-button Controls": every C button has a button of its own
    const apart = /^(true|enabled)$/i.test(cfg(opt, parallel ? 'parallel-n64-alt-map' : 'mupen64plus-alt-map'));
    const s = {
      A: { ids: by(0) }, B: { ids: by(1) }, Z: { ids: by(12) }, Start: { ids: by(3) },
      L: { ids: by(apart ? 2 : 10) }, R: { ids: by(apart ? 13 : 11) },
      D: dirs(by(4), by(5), by(6), by(7)), Stick: dirs(by(19), by(18), by(17), by(16)),
      C: apart ? dirs(by(23).concat(by(9)), by(22).concat(by(8)), by(21).concat(by(10)), by(20).concat(by(11)))
        : dirs(by(23), by(22), by(21), by(20)),
    };
    const busy = [];
    if(!apart){
      // holding R2 turns the four face buttons into the C buttons
      const hold = by(13);
      if(hold.length){
        s.C.note = (s.C.ids.length || s.C.four ? 'or hold ' : 'hold ') + hold.map(nameOf).join(' or ');
        busy.push(...hold, ...by(8), ...by(9));
      }
      if(parallel) busy.push(...by(2)); // Select, held, changes its button layout
    }
    return { slots: s, busy };
  }
  // What RetroArch is set to, with gold for what this game's own file changes. null when its folder wasn't found.
  function retroRead(files, parallel){
    if(!files || !files.found) return null;
    const c = retroSlots(files.remap, files.opt, parallel);
    const usual = retroSlots(files.remapAll, files.optAll, parallel);
    Object.keys(c.slots).forEach(k => {
      const a = c.slots[k], b = usual.slots[k];
      a.changed = words(a) !== words(b);
      const added = a.ids.filter(x => !b.ids.includes(x));
      if(a.changed && added.length) a.added = added;
    });
    return c;
  }

  function n64Defaults(info){
    if(info.emu !== 'retroarch') return N64_DEFAULTS[info.emu] || null;
    const core = String(info.core || '');
    if(core.startsWith('mupen64plus_next')) return N64_DEFAULTS.mupen64plus_next;
    if(core.startsWith('parallel_n64')) return N64_DEFAULTS.parallel_n64;
    return null;
  }

  // Joey64's names for its rows, as they are in its settings files.
  const JOEY_BUTTONS = ['A', 'B', 'Z', 'Start', 'L', 'R'];
  const JOEY_D = { U: 'DUp', D: 'DDown', L: 'DLeft', R: 'DRight' };
  const JOEY_C = { U: 'CUp', D: 'CDown', L: 'CLeft', R: 'CRight' };
  const JOEY_ROWS = JOEY_BUTTONS.concat(Object.values(JOEY_D), Object.values(JOEY_C));
  const JOEY_DEFAULT = { A: 'k97', B: 'k100', Z: 'k104', Start: 'k108', L: 'k102', R: 'k103', DUp: 'k19', DDown: 'k20', DLeft: 'k21',
    DRight: 'k22', CUp: 'a14-', CDown: 'a14+', CLeft: 'a11-', CRight: 'a11+' };
  const JOEY_STICK = { LeftStick: ['LS'], RightStick: ['RS'], DPad: ['DP'], LeftStickDPad: ['LS', 'DP'] };

  // What presses a row: its own input first, then any more it was given.
  function joeyRow(p, row){
    const first = p && p.buttons && row in p.buttons ? p.buttons[row] : JOEY_DEFAULT[row];
    const more = p && p.extra && Array.isArray(p.extra[row]) ? p.extra[row] : [];
    return first ? [first].concat(more) : [];
  }
  const joeyStick = p => (p && JOEY_STICK[p.stick] ? p.stick : 'LeftStick');
  const joeyHold = p => (p && p.cHold) || '';

  // Joey64 always saves the Thor's own buttons by their printed letters, whichever way the Thor's switch is set.
  function joeyId(v){
    if(/^k\d+$/.test(v)) return keyId(Number(v.slice(1)), 'label');
    if(/^a\d+[+-]$/.test(v)) return AXES[v.slice(1)] || 'Axis ' + v.slice(1);
    return '';
  }

  // Player 1's buttons: the ones for every game, with the rows this game changed put on top. null when the files can't
  // be understood, or player 1 uses another controller (then the Thor's buttons aren't what's being played with).
  function joeyRead(files){
    if(!files || !files.all) return null;
    let all, game = null, hot = null;
    try{ all = JSON.parse(files.all); }catch(e){ return null; }
    try{ game = files.game ? JSON.parse(files.game) : null; }catch(e){ return null; }
    try{ hot = files.hotkeys ? JSON.parse(files.hotkeys) : null; }catch(e){}
    const p = all && Array.isArray(all.players) ? all.players[0] : null;
    if(!p) return null;
    const kind = p.device && p.device.kind;
    if(kind && kind !== 'builtin') return { other: true };
    const g = game && Array.isArray(game.players) ? game.players[0] : null;
    const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

    let own = [];
    if(g && Array.isArray(game.own)) own = Array.isArray(game.own[0]) ? game.own[0].map(String) : [];
    else if(g){
      // a file from before Joey64 noted which rows are the game's: those that differ from every game's and the default
      own = JOEY_ROWS.filter(r => !same(joeyRow(g, r), joeyRow(p, r)) && !same(joeyRow(g, r), joeyRow(null, r)));
      if(joeyStick(g) !== joeyStick(p) && joeyStick(g) !== 'LeftStick') own.push('Stick');
      if(joeyHold(g) !== joeyHold(p) && joeyHold(g)) own.push('CHold');
    }
    const from = row => (own.includes(row) ? g : p);
    const ids = row => joeyRow(from(row), row).map(joeyId).filter(Boolean);
    const dirs = map => group({ U: ids(map.U), D: ids(map.D), L: ids(map.L), R: ids(map.R) });

    const slots = {};
    JOEY_BUTTONS.forEach(b => {
      slots[b] = { ids: ids(b), changed: own.includes(b) };
      // a game that only adds a second button: the ring goes on the added one
      const usual = joeyRow(p, b).map(joeyId);
      const added = slots[b].ids.filter(x => !usual.includes(x));
      if(slots[b].changed && added.length) slots[b].added = added;
    });
    const stick = joeyStick(from('Stick'));
    slots.Stick = { ids: JOEY_STICK[stick], changed: own.includes('Stick') };
    slots.D = dirs(JOEY_D);
    if(stick.includes('DPad')){
      // with the D-pad on the stick it no longer presses the N64's D-pad
      slots.D.ids = slots.D.ids.filter(x => x !== 'DP');
    }
    slots.D.changed = DIRS.some(d => own.includes(JOEY_D[d]));
    slots.C = dirs(JOEY_C);
    slots.C.changed = own.includes('CHold') || DIRS.some(d => own.includes(JOEY_C[d]));
    const hold = joeyId(joeyHold(from('CHold')));
    if(hold) slots.C.note = 'hold ' + nameOf(hold);

    // Buttons Joey64 uses itself: the hotkey button, hotkeys that work on their own, and macros.
    const busy = hold ? [hold] : [];
    const code = n => { if(Number(n) > 0) busy.push(keyId(Number(n), 'label')); };
    code(hot && Number(hot.button) > 0 ? hot.button : 109);
    if(hot && Array.isArray(hot.alone) && hot.keys) hot.alone.forEach(a => code(hot.keys[a]));
    const macros = from('Macros') && from('Macros').macros;
    if(Array.isArray(macros)) macros.forEach(m => { if(m && !m.withHotkey) code(m.key); });
    return { slots, busy };
  }

  // Everything the card shows, or null when this emulator isn't known.
  function model(info){
    const defaults = n64Defaults(info);
    if(!defaults) return null;
    const mode = info.pad === 'label' ? 'label' : 'position';
    let got = info.emu === 'joey64' ? joeyRead(info.files)
      : info.emu === 'retroarch' ? retroRead(info.files, String(info.core).startsWith('parallel')) : null;
    const other = !!(got && got.other);
    if(other) got = null;
    const c = got || defaults(mode);
    const used = new Set(c.busy);
    Object.values(c.slots).forEach(s => {
      s.ids.concat(s.four || [], s.more || []).forEach(x => { if(x) used.add(x.includes(':') ? x.slice(0, 2) : x); });
    });
    return {
      title: got ? 'Current Controls' : 'Default Controls',
      read: !!got, other, slots: c.slots,
      anyChanged: Object.values(c.slots).some(s => s.changed),
      unused: ALL.filter(x => !used.has(x)),
    };
  }
  // In words, for screen readers and the list under the picture on a phone.
  function words(s){
    let t = s.four ? DIRS.map((d, i) => DIR_NAMES[d] + ' ' + (s.four[i] ? nameOf(s.four[i]) : 'not set')).join(', ') : s.ids.map(nameOf).join(' or ');
    if(s.more && s.more.length) t += ', also ' + s.more.map(nameOf).join(', ');
    if(s.note) t += (t ? ', ' : '') + s.note;
    return t || 'Not set';
  }

  if(typeof module !== 'undefined' && module.exports){ module.exports = { model, words, nameOf }; return; } // for tools/test_controls.mjs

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
  function slotSvg(slot, s){
    const [x, y] = slot.at;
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
      h += txt(x, y + 5, 'Not set', 15, '#a8a1c6');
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
        (isBig(ids[0]) ? under : tagWords).push('or ' + rest.map(nameOf).join(', '));
      }
    }
    if(s.note) (slot.tag ? tagWords : under).push(s.note);
    if(slot.tag){
      const words2 = tagWords.concat(under).join(' ');
      if(words2) h += txt(slot.tag[0], slot.tag[1], words2, 15, '', slot.tag[2]);
    }else{
      under.concat(tagWords).forEach((w, i) => { h += txt(x, y + 57 + i * 18, w, i ? 14 : 15, i ? '#c9c3e0' : ''); });
    }
    if(slot.caption) h += txt(slot.caption[1], slot.caption[2], slot.caption[0], 15);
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
    const label = id === 'Start' || id === 'Select' || isBig(id) ? `<span>${e(nameOf(id))}</span>` : '';
    return `<li aria-label="${e(nameOf(id))}">${label}<svg viewBox="${box.join(' ')}" class="${/^[LR][12]$/.test(id) ? 'wide' : ''}" aria-hidden="true">${art(id)}</svg></li>`;
  }

  // ---- The card ----

  const CONTROLLERS = { 'Nintendo 64': 'n64' }; // RetroAchievements' console name to the file in controllers/
  const fileFor = consoleName => CONTROLLERS[String(consoleName || '').trim()] || '';
  const layouts = {};
  async function layout(name){
    if(!layouts[name]){
      const r = await fetch('controllers/' + name + '.json');
      if(!r.ok) throw new Error('no layout');
      layouts[name] = await r.json();
    }
    return layouts[name];
  }

  let el = null, reload = null;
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
      else if(b.dataset.act === 'folder') thorBridge.savesPickFolder('joey64');
    });
    document.addEventListener('keydown', ev => { if(ev.key === 'Escape' && isOpen()) close(); });
    window.addEventListener('popstate', () => { if(isOpen()) close(); }); // Back closes the profile behind it, so close with it
    return el;
  }
  function close(){
    if(!el) return;
    el.classList.remove('open');
    el.innerHTML = '';
    reload = null;
    document.documentElement.classList.remove('controls-open');
  }
  window.glControlsExit = () => { if(!isOpen()) return false; close(); return true; };

  // Why the buttons shown aren't your own, when that can be put right.
  function noteHtml(info, m){
    if(m.read || info.emu !== 'joey64') return '';
    if(m.other) return '<p class="ctl-note">Joey64 is set to play with another controller.</p>';
    const why = info.folder ? 'Joey64\'s settings aren\'t in the folder you chose.' : 'Joey64\'s settings weren\'t found. Choose the data folder you picked in Joey64.';
    return `<p class="ctl-note">${why} <button type="button" data-act="folder">Choose folder</button></p>`;
  }

  function draw(L, info, m){
    const emu = info.emu === 'retroarch' ? 'RetroArch · ' + (String(info.core).startsWith('parallel') ? 'ParaLLEl N64' : 'Mupen64Plus-Next') : info.emuLabel;
    const [bx, by, bw, bh] = L.box;
    const slots = L.slots.map(s => [s, m.slots[s.id] || { ids: [] }]);
    el.innerHTML = `
      <div class="ctl-head">
        <img class="ctl-logo" src="controllers/${e(L.logo)}" alt="${e(L.name)}">
        <div class="ctl-title"><h2>${m.title}</h2><p><span>${e(emu)}</span>${m.anyChanged ? ' <b>Gold: changed for this game</b>' : ''}</p></div>
        <button type="button" class="ctl-close" data-act="close" aria-label="Close">✕</button>
      </div>
      ${noteHtml(info, m)}
      <div class="ctl-pic"><svg viewBox="0 54 720 492" role="img" aria-label="${e(L.name)} controller">${DEFS}
        <image href="controllers/${e(L.picture)}" x="${bx}" y="${by}" width="${bw}" height="${bh}"/>
        ${L.letters.map(([t, x, y, size, fill]) => txt(x, y, t, size, fill, 'middle', 700)).join('')}
        ${L.slots.map(s => lineSvg(s.line)).join('')}
        ${slots.map(([a, b]) => slotSvg(a, b)).join('')}
      </svg></div>
      <dl class="ctl-list">${slots.map(([a, b]) => `<div class="${b.changed ? 'changed' : ''}"><dt>${e(a.name)}</dt><dd>${e(words(b))}</dd></div>`).join('')}</dl>
      ${m.unused.length ? `<div class="ctl-unused"><h3>Unused Thor buttons</h3><ul>${m.unused.map(chip).join('')}</ul></div>` : ''}`;
  }

  async function open(args, file){
    build();
    el.innerHTML = '<div class="ctl-wait">Looking at your buttons…</div>';
    el.classList.add('open');
    document.documentElement.classList.add('controls-open');
    const run = async () => {
      let L, info;
      try{ [L, info] = await Promise.all([layout(file), smAsk('controlsInfo', [args, true])]); }catch(err){ info = null; }
      if(!isOpen() || reload !== run) return;
      const m = info && info.ok ? model(info) : null;
      if(!m){
        close();
        showToast((info && info.message) || 'Controls aren\'t known for this emulator yet.');
        return;
      }
      draw(L, info, m);
    };
    reload = run;
    run();
  }

  // a folder picked for Joey64 (here or in Save Manager): look again
  const before = window.thorSaveFolder;
  window.thorSaveFolder = function(){
    if(before) before.apply(this, arguments);
    if(isOpen() && reload) reload();
  };

  // The button goes under Play, only for a console with a controller drawing and an emulator whose buttons are known.
  async function setup(card, game){
    const file = fileFor(game.console);
    if(!file || !thorBridge || typeof thorBridge.controlsInfo !== 'function') return;
    const row = card.querySelector('.play-row');
    if(!row) return;
    const args = JSON.stringify({ gameId: Number(game.gameId) || 0, title: game.title || '', console: game.console || '', file: game.file || '' });
    const info = await smAsk('controlsInfo', [args, false]);
    if(card.dataset.gameId !== String(game.gameId) || !row.isConnected || card.querySelector('#modal-controls-btn')) return;
    if(!info || !info.ok || !model(info)) return;
    const btn = document.createElement('button');
    btn.className = 'btn-view-achievements btn-controls';
    btn.id = 'modal-controls-btn';
    btn.innerHTML = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2.5" y="7" width="19" height="11" rx="5.5"/><path d="M7.5 10.5v4M5.5 12.5h4M15.5 11.2v.1M17.8 13.800v.1"/></svg> Controls';
    btn.addEventListener('click', () => open(args, file));
    row.insertAdjacentElement('afterend', btn);
  }
  window.setupControlsCard = setup;
})();
