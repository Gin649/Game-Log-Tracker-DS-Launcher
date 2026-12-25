// What each emulator's button settings mean, for the Controls card (controls-card.js draws it).
//
// The app hands over the settings files it could read as text (ControlsReader.java). Here they become a list of the
// console's buttons with the Thor buttons that press each one. Nothing here touches the page, so it can be checked with
// tools/test_controls.mjs.
(function(){
  // ---- The Thor's buttons ----

  const ALL = ['A', 'B', 'X', 'Y', 'L1', 'R1', 'L2', 'R2', 'L3', 'R3', 'Start', 'Select', 'DP', 'LS', 'RS'];
  const NAMES = { DP: 'D-pad', LS: 'Left stick', RS: 'Right stick' };
  const DIR_NAMES = { U: 'up', D: 'down', L: 'left', R: 'right' };
  const nameOf = id => id.includes(':') ? NAMES[id.slice(0, 2)] + ' ' + DIR_NAMES[id.slice(3)] : (NAMES[id] || id);

  // Android's number for a button to the letter printed on the Thor. The Thor has a switch for how it sends A, B, X
  // and Y: by the printed letter ("label"), or the way an Xbox pad does ("position"), where the bottom button is A.
  const KEYS = { 4: 'Back', 82: 'Menu', 110: 'Mode', 102: 'L1', 103: 'R1', 104: 'L2', 105: 'R2', 106: 'L3', 107: 'R3', 108: 'Start', 109: 'Select',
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

  // What a remap file does to the buttons (name = number: this button now does what that one does; -1 turns it off).
  function retroBy(remap){
    const does = RETRO_KEYS.map((k, i) => {
      const v = cfg(remap, 'input_player1_' + (i < 16 ? 'btn_' : 'stk_') + k);
      if(!/^-?\d+$/.test(v)) return i;
      return Number(v) >= 0 && Number(v) < 24 ? Number(v) : -1;
    });
    return {
      by: n => RETRO_IDS.filter((_, i) => does[i] === n), // the Thor's buttons that do what button n does
      dirs: (u, d, l, r) => group({ U: u, D: d, L: l, R: r }),
    };
  }

  // A core's N64 buttons after a remap file.
  function retroSlots(remap, opt, parallel){
    const { by, dirs } = retroBy(remap);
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
  // Marks what differs from the usual buttons, for the gold rings.
  function gold(c, usual){
    Object.keys(c.slots).forEach(k => {
      const a = c.slots[k], b = usual.slots[k] || { ids: [] };
      a.changed = words(a) !== words(b);
      const added = a.ids.filter(x => !b.ids.includes(x));
      if(a.changed && added.length) a.added = added;
    });
    return c;
  }
  // What RetroArch is set to, with gold for what this game's own file changes. null when its folder wasn't found.
  function retroRead(files, parallel){
    if(!files || !files.found) return null;
    return gold(retroSlots(files.remap, files.opt, parallel), retroSlots(files.remapAll, files.optAll, parallel));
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

  // ---- Every other controller ----
  //
  // The names on the left are the buttons of the drawing (controllers/*.json). "d", "l" and "r" are the D-pad, left stick
  // and right stick.

  // RetroArch: what each of the console's buttons is on RetroArch's own pad, from the cores' source. The numbers are
  // places in RETRO_KEYS. "cores" is who it is true for; "also" is what one core adds or has in another place; "busy" is
  // what a core uses for something that isn't on the drawing.
  const PS = { L1: 10, L2: 12, R1: 11, R2: 13, D: 'd', Select: 2, Start: 3, Sq: 1, Tri: 9, Cir: 8, Cro: 0, S1: 'l', S2: 'r', L3: 14, R3: 15 };
  const GEN = { D: 'd', Start: 3, X: 10, Y: 9, Z: 11, Mode: 2, C: 8, B: 0, A: 1 };
  const GB = { D: 'd', A: 8, B: 0, Select: 2, Start: 3 };
  const TURBO = { TA: 9, TB: 1 };
  const WII = { D: 'd', A: 8, B: 0, Home: 15 };
  const RETRO = {
    nes: { map: GB, cores: ['mesen', 'fceumm', 'nestopia'], also: { mesen: TURBO, fceumm: TURBO, nestopia: TURBO } },
    snes: { map: { L: 10, R: 11, D: 'd', Select: 2, Start: 3, X: 9, Y: 1, A: 8, B: 0 }, cores: ['snes9x', 'bsnes'] },
    gen: { map: GEN, cores: ['genesis_plus_gx', 'picodrive'] },
    sms: { map: { D: 'd', 1: 0, 2: 8, Pause: 3 }, cores: ['genesis_plus_gx', 'picodrive', 'smsplus'] },
    gg: { map: { D: 'd', 1: 0, 2: 8, Start: 3 }, cores: ['genesis_plus_gx', 'picodrive', 'smsplus'] },
    sat: { map: { L: 12, R: 13, D: 'd', Start: 3, X: 1, Y: 9, Z: 10, C: 11, B: 8, A: 0 }, cores: ['mednafen_saturn', 'yabasanshiro'],
      also: { yabasanshiro: { C: 10, Z: 11 } } },
    dc: { map: { L: 12, R: 13, S1: 'l', D: 'd', Start: 3, Y: 9, X: 1, B: 8, A: 0 }, cores: ['flycast'] },
    ps: { map: PS, cores: ['pcsx_rearmed', 'swanstation', 'mednafen_psx'] },
    tg: { map: { D: 'd', Select: 2, Run: 3, II: 0, I: 8, Six: 12 }, cores: ['mednafen_pce'] },
    jag: { map: { D: 'd', Pause: 2, Option: 3, A: 8, B: 0, C: 1, K0: 9, K1: 10, K2: 11, K3: 12, K4: 13, K5: 14, K6: 15 }, cores: ['virtualjaguar'] },
    neo: { map: { D: 'd', A: 0, B: 8, C: 1, Db: 9, Select: 2, Start: 3, BC: 10, AB: 12, CD: 14, ABC: 13, BCD: 15 }, cores: ['neocd'] },
    // FinalBurn Neo's classic layout; Select puts in a coin, and the Neo Geo's own Select button is on L3
    neogeo: { map: { D: 'd', A: 0, B: 8, C: 1, Db: 9, Select: 2, Start: 3, AB: 11, CD: 10, ABC: 13, BCD: 12 }, cores: ['fbneo'], busy: { fbneo: [14] } },
    gb: { map: GB, cores: ['gambatte', 'mgba'], also: { gambatte: TURBO, mgba: TURBO } },
    gba: { map: { ...GB, L: 10, R: 11 }, cores: ['mgba', 'vba_next'], also: { mgba: { ...TURBO, TL: 12, TR: 13 } }, busy: { mgba: [14, 15] } },
    vb: { map: { D: 'd', S2: 'r', Select: 2, Start: 3, A: 8, B: 0, L: 10, R: 11 }, cores: ['mednafen_vb'], busy: { mednafen_vb: [9] } },
    ws: { map: { YU: 13, YL: 10, YR: 11, YD: 12, D: 'd', Start: 3, A: 8, B: 0, Rot: 2 }, cores: ['mednafen_wswan'] },
    lynx: { map: { D: 'd', A: 8, B: 0, O1: 10, O2: 11, Pause: 3, Rot: 2 }, cores: ['handy'] },
    ngp: { map: { D: 'd', Option: 3, A: 0, B: 8 }, cores: ['mednafen_ngp'] },
    tdo: { map: { L: 10, R: 11, D: 'd', Stop: 2, Play: 3, Play2: 9, A: 1, B: 0, C: 8 }, cores: ['opera'] },
    ds: { map: { L: 10, R: 11, D: 'd', X: 9, A: 8, B: 0, Y: 1, Start: 3, Select: 2 }, cores: ['melonds'], busy: { melonds: [12, 13, 14, 15] } },
    n3ds: { map: { L: 10, ZL: 12, R: 11, ZR: 13, S1: 'l', D: 'd', S2: 'r', X: 9, A: 8, B: 0, Y: 1, Start: 3, Select: 2 }, cores: ['azahar', 'citra'],
      busy: { azahar: [14, 15] } },
    psp: { map: { L: 10, R: 11, D: 'd', S1: 'l', Tri: 9, Cir: 8, Cro: 0, Sq: 1, Select: 2, Start: 3 }, cores: ['ppsspp'] },
    gc: { map: { L: 12, R: 13, Z: 11, S1: 'l', D: 'd', Start: 3, Y: 1, X: 9, A: 8, B: 0, S2: 'r' }, cores: ['dolphin'] },
    wii: { map: { ...WII, C: 9, Z: 1, Minus: 10, Plus: 11, One: 3, Two: 2, S1: 'l', Tilt: 'r', ShakeN: 12, Shake: 13 }, cores: ['dolphin'] },
    wiicc: { map: { ...WII, X: 9, Y: 1, L: 12, R: 13, ZL: 10, ZR: 11, Plus: 3, Minus: 2, S1: 'l', S2: 'r' }, cores: ['dolphin'] },
    wiir: { map: { ...WII, One: 9, Two: 1, Plus: 3, Minus: 2, Shake: 13, Tilt: 'l' }, cores: ['dolphin'] },
    wiis: { map: { ...WII, One: 0, Two: 8, A: 9, B: 1, Plus: 3, Minus: 2, Shake: 13, Tilt: 'l' }, cores: ['dolphin'] },
  };
  RETRO.gbc = RETRO.gb;
  const RETRO_DIRS = { d: [4, 5, 6, 7], l: [19, 18, 17, 16], r: [23, 22, 21, 20] }; // up, down, left, right

  function retroPad(file, core, remap){
    const t = RETRO[file];
    const { by, dirs } = retroBy(remap);
    const name = Object.keys(t.also || {}).find(c => core.startsWith(c));
    const map = Object.assign({}, t.map, name ? t.also[name] : null);
    if(file === 'wiicc' && retroDevice(remap) % 6 === 5) Object.assign(map, { L: 10, R: 11, ZL: 12, ZR: 13 }); // the Classic Controller Pro
    const slots = {};
    Object.keys(map).forEach(id => {
      const v = map[id];
      if(typeof v === 'number'){ slots[id] = { ids: by(v) }; return; }
      const four = RETRO_DIRS[v].map(by);
      // the Virtual Boy's right D-pad is on four buttons as well as the right stick
      if(file === 'vb' && v === 'r') [12, 14, 13, 15].forEach((n, i) => four[i].push(...by(n)));
      slots[id] = dirs(...four);
    });
    // a stick set to work as the D-pad, for this core or game
    const stick = { 1: 'LS', 3: 'LS', 2: 'RS', 4: 'RS' }[cfg(remap, 'input_player1_analog_dpad_mode')];
    if(stick && slots.D && !Object.values(map).includes('l') && !Object.values(map).includes('r')){
      if(slots.D.four) slots.D.more = (slots.D.more || []).concat(stick);
      else slots.D.ids.push(stick);
    }
    const b = Object.keys(t.busy || {}).find(c => core.startsWith(c));
    return { slots, busy: b ? [].concat(...t.busy[b].map(by)) : [] };
  }
  // The kind of controller RetroArch's Dolphin core is set to: 0 and 7 the Wii Remote, 2 and 8 sideways, 3 and 9 with the
  // Nunchuk, 4 and 10 the Classic Controller, 5 and 11 the Classic Controller Pro.
  const retroDevice = remap => Number(cfg(remap, 'input_libretro_device_p1')) >> 8;

  // ---- Emulators with their own button settings ----

  // What they start out with, from their source. Numbers are Android's buttons (see KEYS).
  const XBOX = { A: 96, B: 97, X: 99, Y: 100 };
  const SONY = { Cro: 96, Cir: 97, Sq: 99, Tri: 100 };
  const REST = { D: 'DP', S1: 'LS', S2: 'RS', L3: 'L3', R3: 'R3' };
  const PS_STD = { ...SONY, ...REST, L1: 'L1', R1: 'R1', L2: 'L2', R2: 'R2', Start: 'Start', Select: 'Select' };
  const NIN = { ...XBOX, ...REST, L: 'L1', R: 'R1', ZL: 'L2', ZR: 'R2', Plus: 'Start', Minus: 'Select' };
  const START = {
    ps: PS_STD, ps2: PS_STD, ps3: PS_STD, wiiu: NIN, switch: NIN,
    psp: { ...SONY, D: 'DP', S1: 'LS', L: 'L1', R: 'R1', Start: 'Start', Select: 'Select', Menu: 'L2', FF: 'R2' },
    vita: { ...SONY, D: 'DP', S1: 'LS', S2: 'RS', L: 'L1', R: 'R1', Start: 'Start', Select: 'Select' },
    xbox: { ...XBOX, ...REST, LT: 'L2', RT: 'R2', White: 'L1', Black: 'R1', Start: 'Start', Back: 'Select' },
    x360: { ...XBOX, ...REST, LT: 'L2', RT: 'R2', LB: 'L1', RB: 'R1', Start: 'Start', Back: 'Select' },
    dc: { ...XBOX, D: 'DP', S1: 'LS', L: 'L2', R: 'R2', Start: 'Start' },
    ds: { A: 97, B: 96, X: 100, Y: 99, D: ['DP', 'LS'], L: 'L1', R: 'R1', Start: 'Start', Select: 'Select' },
    nes: { A: 96, B: 97, D: 'DP', Start: 'Start', Select: 'Select' },
  };
  // "read" understands the emulator's settings, "busy" are buttons it uses itself, "usual" marks an emulator whose own
  // defaults aren't known or that starts with none: the card then says it shows the usual layout.
  const YUZU = { read: edenRead };
  const EMUS = {
    ppsspp: { read: pspRead },
    armsx2: { usual: true }, armsx2_nightly: { usual: true }, watermelonds: {}, melonds: {}, hakux: {},
    flycast: { busy: ['Select'] },
    zaxnes: { busy: ['X', 'Y', 'L1', 'R1', 'L2', 'R2', 'RS'] },
    aps3e: { start: { L3: [], R3: [] }, usual: true },
    vita3k: { read: vitaRead }, vita3kplus: { read: vitaRead },
    cemu: { read: cemuRead }, watermelonu: { read: cemuRead }, cidemu: { read: cemuRead, usual: true },
    eden: YUZU, eden_nightly: YUZU,
    eden_duo: { ...YUZU, usual: true }, citron: { ...YUZU, usual: true }, peanuts_native: { ...YUZU, usual: true }, kenji_nx: { usual: true },
    azahar: { read: azaharRead, usual: true }, azahar_rf: { read: azaharRead, usual: true },
    dolphin: { read: dolphinRead, usual: true }, dolphincs: { read: dolphinRead, usual: true },
    duckstation: { usual: true }, duckstation_new: { usual: true }, armsx1: { usual: true }, nethersx2: { usual: true }, armsx3: { usual: true },
    x1box: { usual: true }, xendroid: { usual: true }, x360mobile: { usual: true }, redream: { usual: true }, yabasanshiro2: { usual: true }, gbads: { usual: true },
  };

  function startsWith(file, emu, mode){
    const t = START[file] && Object.assign({}, START[file], EMUS[emu].start);
    if(!t) return RETRO[file] ? retroPad(file, '', '') : null; // GameCube, Wii, 3DS, Saturn: same names, same places
    // A PlayStation pad goes by place, cross at the bottom, however the Thor's button switch is set. ARMSX2 and aPS3e go
    // by letter when new, which puts cross on the right with the switch on Odin, but that is the first thing people change.
    if(START[file] === PS_STD) mode = 'position';
    const slots = {};
    Object.keys(t).forEach(id => { slots[id] = { ids: [].concat(t[id]).map(v => (typeof v === 'number' ? keyId(v, mode) : v)) }; });
    return { slots, busy: EMUS[emu].busy || [] };
  }

  // Puts a reading together. "at" gives what presses one of the emulator's own names; a list of four names is up, down,
  // left and right. null when nothing at all is set: that is an emulator nobody has set up yet.
  function fromNames(names, at){
    const slots = {};
    let any = false;
    Object.keys(names).forEach(id => {
      const n = names[id];
      const got = (Array.isArray(n) ? n : [n]).map(x => [...new Set(at(x).filter(Boolean))]);
      slots[id] = Array.isArray(n) ? group({ U: got[0], D: got[1], L: got[2], R: got[3] }) : { ids: got[0] };
      if(slots[id].ids.length || slots[id].four) any = true;
    });
    return any ? { slots, busy: [] } : null;
  }
  // A settings file in sections: { section: { name: value } }.
  function ini(text){
    const out = { '': {} };
    let sec = out[''];
    String(text || '').split(/\r?\n/).forEach(line => {
      const head = /^\s*\[(.+?)\]\s*$/.exec(line);
      if(head){ sec = out[head[1]] = out[head[1]] || {}; return; }
      const eq = line.indexOf('=');
      if(eq > 0) sec[line.slice(0, eq).trim()] = line.slice(eq + 1).trim().replace(/^"(.*)"$/, '$1');
    });
    return out;
  }
  // A game's own reading with gold for what it changes; the one for every game when it has none.
  const withGame = (all, game) => (game && all ? gold(game, all) : game || all);

  // PPSSPP: controls.ini, "Cross = 10-96,1-54" (device-button; from 4000 on a stick, two numbers for each of its axes).
  // Devices 10 to 19 are controllers. A game with its own settings has all the buttons again in its own file.
  function pspRead(files, file, mode){
    const names = { Cro: 'Cross', Cir: 'Circle', Sq: 'Square', Tri: 'Triangle', L: 'L', R: 'R', Start: 'Start', Select: 'Select', Menu: 'Pause', FF: 'Fast-forward',
      D: ['Up', 'Down', 'Left', 'Right'], S1: ['An.Up', 'An.Down', 'An.Left', 'An.Right'] };
    const one = text => {
      const c = ini(text).ControlMapping;
      return c ? fromNames(names, n => String(c[n] || '').split(',').map(v => {
        const m = /^(\d+)-(\d+)$/.exec(v.trim());
        if(!m || m[1] < 10 || m[1] > 19) return '';
        const k = Number(m[2]) - 4000;
        return k < 0 ? keyId(Number(m[2]), mode) : AXES[(k >> 1) + (k % 2 ? '-' : '+')] || HAT[(k >> 1) + (k % 2 ? '-' : '+')] || '';
      })) : null;
    };
    return withGame(one(files.config), one(files.game));
  }

  // Azahar: config.ini, button_a = engine:gamepad,code:97 or axis:0,direction:1. A game's own file only has what it changes.
  function azaharRead(files, file, mode){
    const names = { A: 'button_a', B: 'button_b', X: 'button_x', Y: 'button_y', L: 'button_l', R: 'button_r', ZL: 'button_zl', ZR: 'button_zr',
      Start: 'button_start', Select: 'button_select', D: ['dpad_up', 'dpad_down', 'dpad_left', 'dpad_right'],
      S1: ['circlepad_up', 'circlepad_down', 'circlepad_left', 'circlepad_right'], S2: ['cstick_up', 'cstick_down', 'cstick_left', 'cstick_right'] };
    const at = c => n => {
      const p = params(c[n]);
      return [p.code ? keyId(Number(p.code), mode) : p.axis ? axis(p.axis, p.direction < 0) : ''];
    };
    const all = ini(files.config).Controls, game = ini(files.game).Controls;
    if(!all) return null;
    return withGame(fromNames(names, at(all)), game ? fromNames(names, at({ ...all, ...game })) : null);
  }

  // Eden and the others that come from yuzu: config.ini, player_0_button_a="engine:android,port:0,button:96", and for a
  // trigger or a stick "axis:17,invert:+" or "axis_x:0,axis_y:1".
  function edenRead(files, file, mode){
    const c = ini(files.config).Controls;
    if(!c) return null;
    const names = { A: 'button_a', B: 'button_b', X: 'button_x', Y: 'button_y', L: 'button_l', R: 'button_r', ZL: 'button_zl', ZR: 'button_zr',
      Plus: 'button_plus', Minus: 'button_minus', L3: 'button_lstick', R3: 'button_rstick',
      D: ['button_dup', 'button_ddown', 'button_dleft', 'button_dright'], S1: ['lstick:up', 'lstick:down', 'lstick:left', 'lstick:right'],
      S2: ['rstick:up', 'rstick:down', 'rstick:left', 'rstick:right'] };
    const press = p => (p.button ? keyId(Number(p.button), mode) : p.axis ? axis(p.axis, p.invert === '-') : '');
    return fromNames(names, n => {
      const [key, dir] = n.split(':');
      const p = params(c['player_0_' + key]);
      if(!dir) return [press(p)];
      if(p.axis_x && p.axis_y){
        const flip = (dir === 'left' || dir === 'right' ? p.invert_x : p.invert_y === '+' ? '-' : '+') === '-';
        const neg = dir === 'left' || dir === 'up';
        return [axis(dir === 'left' || dir === 'right' ? p.axis_x : p.axis_y, neg !== flip)];
      }
      return [press(params(String(p[dir] || '').replace(/\$0/g, ':').replace(/\$1/g, ',').replace(/\$2/g, '$')))];
    });
  }

  // Cemu: an .xml with each of the Wii U's buttons by number, and the Android button or stick that presses it. The
  // GamePad, the Pro Controller and the Classic Controller are numbered in their own ways.
  function cemuRead(files, file, mode){
    const text = String(files.config || '');
    const type = (/<type>\s*([^<]*?)\s*<\/type>/.exec(text) || [])[1] || '';
    if(/wiimote/i.test(type)) return null; // a Wii Remote isn't this drawing
    const on = {};
    (text.match(/<controller>[\s\S]*?<\/controller>/g) || []).filter(c => /<api>\s*Android\s*<\/api>/i.test(c)).forEach(c => {
      (c.match(/<entry>[\s\S]*?<\/entry>/g) || []).forEach(x => {
        const m = /<mapping>\s*(\d+)/.exec(x), b = /<button>\s*(\d+)/.exec(x);
        if(m && b) (on[m[1]] = on[m[1]] || []).push(Number(b[1]));
      });
    });
    const d = /gamepad/i.test(type) ? 11 : 12; // the GamePad's Home button is last, the others' comes before the D-pad
    const classic = /classic/i.test(type);
    const s = d + (classic ? 4 : 6);
    const names = { A: 1, B: 2, X: 3, Y: 4, L: 5, R: 6, ZL: 7, ZR: 8, Plus: 9, Minus: 10, D: [d, d + 1, d + 2, d + 3],
      S1: [s, s + 1, s + 2, s + 3], S2: [s + 4, s + 5, s + 6, s + 7] };
    if(!classic) Object.assign(names, { L3: d + 4, R3: d + 5 });
    const OWN = { 34: 'DP:U', 35: 'DP:D', 36: 'DP:L', 37: 'DP:R', 38: 'LS:R', 39: 'LS:D', 40: 'RS:R', 41: 'RS:D', 42: 'L2', 43: 'R2',
      44: 'LS:L', 45: 'LS:U', 46: 'RS:L', 47: 'RS:U', 48: 'L2', 49: 'R2' };
    return fromNames(names, n => (on[n] || []).map(v => OWN[v] || keyId(v, mode)));
  }

  // Vita3K: config.yml, controller-binds: a list with, for each button of a standard pad, the one that does its job.
  function vitaRead(files, file, mode){
    const text = String(files.config || '');
    if(!/^\s*[\w-]+:/m.test(text)) return null;
    const list = key => {
      const m = new RegExp('^' + key + ':[ \\t]*(\\[[^\\]]*\\]|(?:\\r?\\n[ \\t]*-[ \\t]*-?\\d+)*)', 'm').exec(text);
      return m ? (m[1].match(/-?\d+(?=\s*(?:[,\]\r\n]|$))/g) || []).map(Number) : [];
    };
    const SDL = [96, 97, 99, 100, 109, 110, 108, 106, 107, 102, 103, 19, 20, 21, 22];
    const binds = list('controller-binds'), sticks = list('controller-axis-binds');
    const at = i => { const v = binds.length > i ? binds[i] : i; return SDL[v] ? [keyId(SDL[v], mode)] : []; };
    const got = fromNames({ Cro: 0, Cir: 1, Sq: 2, Tri: 3, Select: 4, Start: 6, L: 9, R: 10, D: [11, 12, 13, 14] }, at);
    if(!got) return null;
    const stick = i => ({ ids: [(sticks.length > i ? sticks[i] : i) < 2 ? 'LS' : 'RS'] });
    got.slots.S1 = stick(0);
    got.slots.S2 = stick(2);
    return got;
  }

  // Dolphin: GCPadNew.ini and WiimoteNew.ini, "Buttons/A = `Button A`", "Main Stick/Up = `Axis 1-`". A game can be given
  // one of the saved profiles in its own settings; that profile then has all its buttons.
  const UDLR = ['Up', 'Down', 'Left', 'Right'];
  const four = (g, d) => (d || UDLR).map(x => g + '/' + x);
  const BTN = (pre, map) => Object.fromEntries(Object.entries(map).map(([id, n]) => [id, pre + 'Buttons/' + n]));
  const DOLPHIN_KEYS = { Start: 108, Select: 109, Up: 19, Down: 20, Left: 21, Right: 22, 'Button A': 96, 'Button B': 97, 'Button X': 99, 'Button Y': 100,
    'Button L1': 102, 'Button R1': 103, 'Button L2': 104, 'Button R2': 105, 'Button L3': 106, 'Button R3': 107 };
  const REMOTE = { ...BTN('', { A: 'A', B: 'B', Minus: '-', Plus: '+', Home: 'Home', One: '1', Two: '2' }), D: four('D-Pad') };
  const DOLPHIN = {
    gc: { ...BTN('', { A: 'A', B: 'B', X: 'X', Y: 'Y', Z: 'Z', Start: 'Start' }), L: 'Triggers/L', R: 'Triggers/R', D: four('D-Pad'), S1: four('Main Stick'), S2: four('C-Stick') },
    wii: { ...REMOTE, ...BTN('Nunchuk/', { C: 'C', Z: 'Z' }), S1: four('Nunchuk/Stick'), ShakeN: 'Nunchuk/Shake', Shake: 'Shake' },
    wiicc: { ...BTN('Classic/', { A: 'A', B: 'B', X: 'X', Y: 'Y', ZL: 'ZL', ZR: 'ZR', Minus: '-', Plus: '+', Home: 'Home' }), L: 'Classic/Triggers/L', R: 'Classic/Triggers/R',
      D: four('Classic/D-Pad'), S1: four('Classic/Left Stick'), S2: four('Classic/Right Stick') },
    wiir: { ...REMOTE, Shake: 'Shake' },
    wiis: { ...REMOTE, Shake: 'Shake' },
  };
  const dolphinPad = (files, wii) => {
    const own = ini(wii ? files.wiiGame : files.padGame).Profile;
    const all = ini(wii ? files.wii : files.pad)[wii ? 'Wiimote1' : 'GCPad1'];
    return { own: own || null, all: all || null };
  };
  function dolphinRead(files, file, mode){
    const { own, all } = dolphinPad(files, file !== 'gc');
    // The controller Dolphin was set up with is named in its file. The Thor's goes by "Odin" when it sends the printed
    // letters and as an Xbox controller otherwise, which may not be how its switch is set at the moment.
    const pad = ((own || all || {}).Device || '').toLowerCase();
    if(pad.includes('odin')) mode = 'label';
    else if(pad.includes('xbox') || pad.includes('x-box')) mode = 'position';
    const token = t => {
      const n = t.replace(/^.*:/, '').trim(), a = /^(?:Full )?Axis (\d+)([+-])/.exec(n);
      return a ? axis(a[1], a[2] === '-') : DOLPHIN_KEYS[n] ? keyId(DOLPHIN_KEYS[n], mode) : '';
    };
    const value = v => { const s = String(v || ''); return s.includes('`') ? (s.match(/`[^`]+`/g) || []).map(t => token(t.slice(1, -1))) : [token(s)]; };
    const one = c => {
      if(!c) return null;
      const at = n => (/(^|\/)Shake$/.test(n) ? ['X', 'Y', 'Z'].map(x => n + '/' + x) : /Triggers\/[LR]$/.test(n) ? [n, n + '-Analog'] : [n])
        .reduce((l, k) => l.concat(value(c[k])), []);
      const r = fromNames(DOLPHIN[file], at);
      if(!r || file === 'gc' || file === 'wiicc') return r;
      // pointing at the screen matters more than tilting, so it is the one shown when both are set
      const point = fromNames({ Tilt: four('IR') }, at), tilt = fromNames({ Tilt: four('Tilt', ['Forward', 'Backward', 'Left', 'Right']) }, at);
      r.slots.Tilt = point ? { ...point.slots.Tilt, caption: 'Point' } : tilt ? tilt.slots.Tilt : { ids: [] };
      return r;
    };
    return withGame(one(all), one(own));
  }

  // "a:1,b:2" to { a: '1', b: '2' }
  const params = v => Object.fromEntries(String(v || '').split(',').map(p => { const i = p.indexOf(':'); return i < 0 ? [p, ''] : [p.slice(0, i).trim(), p.slice(i + 1).trim()]; }));
  const HAT = { '15-': 'DP:L', '15+': 'DP:R', '16-': 'DP:U', '16+': 'DP:D', '12-': 'RS:L', '12+': 'RS:R', '13-': 'RS:U', '13+': 'RS:D' };
  const axis = (n, neg) => AXES[n + (neg ? '-' : '+')] || HAT[n + (neg ? '-' : '+')] || (['17', '18', '22', '23'].includes(String(n)) ? AXES[n + '+'] : '') || '';

  // Which of the Wii's four drawings the emulator is set to.
  const WII_FILES = ['wii', 'wiicc', 'wiir', 'wiis'];
  function pick(info, file){
    if(file !== 'wii') return file;
    const f = info.files || {};
    if(info.emu === 'retroarch') return { 2: 'wiis', 8: 'wiis', 3: 'wii', 9: 'wii', 4: 'wiicc', 5: 'wiicc', 10: 'wiicc', 11: 'wiicc' }[retroDevice(f.remap)] || 'wiir';
    const { own, all } = dolphinPad(f, true);
    const c = own || all;
    if(!c || !dolphinRead(f, 'wii', 'label') && !dolphinRead(f, 'wiicc', 'label')) return 'wii';
    const ext = c.Extension || 'None';
    if(ext === 'Nunchuk') return 'wii';
    if(ext === 'Classic') return 'wiicc';
    return /^true$/i.test(c['Options/Sideways Wiimote'] || '') ? 'wiis' : 'wiir';
  }

  // ---- What the card shows ----

  // { read, start } for a controller: what the emulator is set to now (null when it can't be read) and what it starts with.
  function known(info, file, mode){
    const core = String(info.core || '');
    if(file === 'n64'){
      const defaults = n64Defaults(info);
      if(!defaults) return null;
      const got = info.emu === 'joey64' ? joeyRead(info.files) : info.emu === 'retroarch' ? retroRead(info.files, core.startsWith('parallel')) : null;
      return { got, start: () => defaults(mode) };
    }
    if(info.emu === 'retroarch'){
      const t = RETRO[file], f = info.files;
      if(!t || !t.cores.some(c => core.startsWith(c))) return null;
      return { got: f && f.found ? gold(retroPad(file, core, f.remap), retroPad(file, core, f.remapAll)) : null, start: () => retroPad(file, core, '') };
    }
    const e = EMUS[info.emu];
    if(!e || !startsWith(file, info.emu, mode)) return null;
    return { got: e.read && info.files ? e.read(info.files, file, mode) : null, start: () => startsWith(file, info.emu, mode), usual: !!e.usual, reads: !!e.read };
  }

  // The same buttons with A and B, and X and Y, the other way round: for when the Thor's button switch was read wrong.
  const OTHER = { A: 'B', B: 'A', X: 'Y', Y: 'X' };
  function swapped(c){
    const turn = l => l && l.map(x => OTHER[x] || x);
    const slots = {};
    Object.keys(c.slots).forEach(k => {
      const s = c.slots[k];
      slots[k] = { ...s, ids: turn(s.ids) };
      ['four', 'more', 'added'].forEach(n => { if(s[n]) slots[k][n] = turn(s[n]); });
    });
    return { ...c, slots, busy: turn(c.busy) };
  }

  // Everything the card shows, or null when this emulator isn't known. "file" is the controller (controllers/*.json).
  function model(info, file){
    const mode = info.pad === 'label' ? 'label' : 'position';
    const k = known(info, file || 'n64', mode);
    if(!k) return null;
    const other = !!(k.got && k.got.other);
    const got = other ? null : k.got;
    const c = info.swap ? swapped(got || k.start()) : got || k.start();
    const used = new Set(c.busy);
    Object.values(c.slots).forEach(s => {
      s.ids.concat(s.four || [], s.more || []).forEach(x => { if(x) used.add(x.includes(':') ? x.slice(0, 2) : x); });
    });
    return {
      title: got ? 'Current Controls' : 'Default Controls',
      read: !!got, other, slots: c.slots, usual: !got && !!k.usual, reads: !!k.reads,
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

  // ---- Hotkeys ----
  //
  // The emulator's own shortcuts (close, save and load a state, rewind, fast forward, FPS), for the Hotkeys panel on the
  // card. Only for emulators whose hotkeys can be read: Joey64 (hotkeys.json in its settings copy) and PPSSPP
  // (controls.ini). RetroArch keeps its hotkeys in retroarch.cfg, which other apps can't read, so it has none here.
  const HK_MAIN = ['Close Emulator', 'Save State', 'Load State', 'Rewind', 'Fast Forward', 'FPS Toggle'];
  // What an emulator calls a hotkey, to the name the panel uses. Anything else keeps its own name, in words.
  function hkName(raw){
    const n = String(raw).replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ').trim();
    const t = n.toLowerCase();
    if(/exit|quit|close/.test(t)) return 'Close Emulator';
    if(/save ?state/.test(t) || t === 'save') return 'Save State';
    if(/load ?state/.test(t) || t === 'load') return 'Load State';
    if(/rewind/.test(t)) return 'Rewind';
    if(/fast ?forward|speed ?toggle|turbo ?speed/.test(t)) return 'Fast Forward';
    if(/fps|frame ?rate/.test(t)) return 'FPS Toggle';
    if(t === 'pause' || /menu/.test(t)) return 'Menu';
    return n.replace(/\b[a-z]/g, c => c.toUpperCase());
  }
  // The six that always show, in order (Not set when missing), then the others that have a button.
  function hkRows(found){
    const rows = HK_MAIN.map(name => found.get(name) || { name, combos: [] });
    found.forEach((r, name) => { if(!HK_MAIN.includes(name) && r.combos.length) rows.push(r); });
    return rows;
  }
  function hkAdd(found, raw, combos){
    const name = hkName(raw);
    const r = found.get(name) || { name, combos: [] };
    combos.forEach(c => { if(c.length && !r.combos.some(x => x.join() === c.join())) r.combos.push(c); });
    if(!found.has(name)) found.set(name, r);
  }
  function joeyHotkeys(files){
    let hot = null;
    try{ hot = files && files.hotkeys ? JSON.parse(files.hotkeys) : null; }catch(e){ return null; }
    if(!hot || !hot.keys || typeof hot.keys !== 'object') return null;
    const alone = new Set(Array.isArray(hot.alone) ? hot.alone : []);
    const found = new Map();
    Object.keys(hot.keys).forEach(k => {
      const code = Number(hot.keys[k]);
      if(code > 0) hkAdd(found, k, [[keyId(code, 'label')]]);
      if(alone.has(k)) (found.get(hkName(k)) || {}).alone = true;
    });
    return { enabler: keyId(Number(hot.button) > 0 ? Number(hot.button) : 109, 'label'), rows: hkRows(found) };
  }
  // PPSSPP's names for its buttons, which aren't hotkeys.
  const PSP_BUTTONS = /^(Up|Down|Left|Right|Cross|Circle|Square|Triangle|L|R|Start|Select|An\.\w+|RightAn\.\w+|Analog limiter|Analog Rotation.*)$/;
  function pspHotkeys(files, mode){
    const text = files && (files.game || files.config);
    const c = text ? ini(text).ControlMapping : null;
    if(!c) return null;
    const one = v => {
      const m = /^(\d+)-(\d+)$/.exec(v.trim());
      if(!m || m[1] < 10 || m[1] > 19) return '';
      const k = Number(m[2]) - 4000;
      return k < 0 ? keyId(Number(m[2]), mode) : AXES[(k >> 1) + (k % 2 ? '-' : '+')] || HAT[(k >> 1) + (k % 2 ? '-' : '+')] || '';
    };
    const found = new Map();
    Object.keys(c).forEach(k => {
      if(PSP_BUTTONS.test(k)) return;
      // "10-109:10-108" is two buttons pressed together; a comma starts another way to press it
      const combos = String(c[k] || '').split(',').map(alt => alt.split(':').map(one)).filter(cb => cb.length && cb.every(Boolean));
      hkAdd(found, k, combos);
    });
    return { enabler: '', rows: hkRows(found) };
  }
  // {enabler, rows: [{name, combos: [[ids]], alone}]}, or null when there are no hotkeys to show for this emulator.
  function hotkeys(info){
    if(!info || !info.files) return null;
    const mode = info.pad === 'label' ? 'label' : 'position';
    let h = null;
    if(info.emu === 'joey64') h = joeyHotkeys(info.files);
    else if(info.emu === 'ppsspp') h = pspHotkeys(info.files, mode);
    if(!h || !h.rows.some(r => r.combos.length)) return null;
    if(info.swap){
      const turn = id => OTHER[id] || id;
      h.enabler = h.enabler && turn(h.enabler);
      h.rows.forEach(r => { r.combos = r.combos.map(cb => cb.map(turn)); });
    }
    return h;
  }

  const api = { model, pick, words, nameOf, WII_FILES, NAMES, DIRS, hotkeys };
  if(typeof module !== 'undefined' && module.exports) module.exports = api;
  else window.glControls = api;
})();
