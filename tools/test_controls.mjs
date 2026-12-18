// Checks what the Controls card makes of each emulator's button settings. Run: node tools/test_controls.mjs
import assert from 'node:assert';
import fs from 'node:fs';
const src = fs.readFileSync(new URL('../app/src/main/assets/www/js/controls-maps.js', import.meta.url), 'utf8');
const mod = { exports: {} };
new Function('module', src)(mod);
const { model, words, pick } = mod.exports;

const DEF = { A: 'k97', B: 'k100', Z: 'k104', Start: 'k108', L: 'k102', R: 'k103', DUp: 'k19', DDown: 'k20', DLeft: 'k21', DRight: 'k22',
  CUp: 'a14-', CDown: 'a14+', CLeft: 'a11-', CRight: 'a11+' };
const player = (buttons, more) => Object.assign({ device: { kind: 'builtin' }, buttons: { ...DEF, ...buttons }, stick: 'LeftStick', cHold: '' }, more);
const set = (p, own) => JSON.stringify(Object.assign({ version: 1, players: [p, {}, {}, {}] }, own ? { own: [own, [], [], []] } : {}));
const joey = files => model({ emu: 'joey64', emuLabel: 'Joey64', core: '', pad: 'position', files });
const text = m => Object.fromEntries(Object.entries(m.slots).map(([k, s]) => [k, words(s)]));
const gold = m => Object.keys(m.slots).filter(k => m.slots[k].changed);
const same = { L: 'L1', R: 'R1', Start: 'Start', Z: 'L2', A: 'B', B: 'Y', D: 'D-pad', C: 'Right stick', Stick: 'Left stick' };

// nothing could be read: the defaults, and it says so
let m = joey(undefined);
assert.equal(m.title, 'Default Controls');
assert.deepEqual(text(m), same);
assert.deepEqual(m.unused, ['A', 'X', 'R2', 'L3', 'R3']);

// read, and never changed
m = joey({ all: set(player()) });
assert.equal(m.title, 'Current Controls');
assert.deepEqual(text(m), same);
assert.deepEqual(m.unused, ['A', 'X', 'R2', 'L3', 'R3']);

// changed for every game: shown, with no gold ring
m = joey({ all: set(player({ Z: 'k105' })) });
assert.equal(words(m.slots.Z), 'R2');
assert.deepEqual(gold(m), []);

// changed for this game: gold only on the rows it changed, and every game's change still comes through
m = joey({ all: set(player({ Z: 'k105' })), game: set(player({ Z: 'k104', A: 'k96' }, { extra: { B: ['k99'] } }), ['A', 'B']) });
assert.equal(words(m.slots.Z), 'R2');
assert.equal(words(m.slots.A), 'A');
assert.equal(words(m.slots.B), 'Y or X');
assert.deepEqual(gold(m).sort(), ['A', 'B']);
assert.deepEqual(m.slots.B.added, ['X']); // Y was there before, so only X gets the ring

// an older game file with no "own"
m = joey({ all: set(player()), game: set(player({ L: 'k105' })) });
assert.deepEqual(gold(m), ['L']);

// C buttons on the face buttons while R2 is held, and the D-pad on the stick
m = joey({ all: set(player({ CUp: 'k99', CDown: 'k97', CLeft: 'k100', CRight: 'k96' }, { cHold: 'k105', stick: 'DPad' })) });
assert.deepEqual(m.slots.C.four, ['X', 'B', 'Y', 'A']);
assert.match(words(m.slots.C), /hold R2$/);
assert.equal(words(m.slots.Stick), 'D-pad');
assert.equal(words(m.slots.D), 'Not set');
assert.ok(!m.unused.includes('R2') && m.unused.includes('RS'));

// a second set of C buttons on top of the stick, a cleared button, a hotkey that works on its own, a macro
m = joey({ all: set(player({ R: '' }, { extra: { CUp: ['k99'], CRight: ['k96'] }, macros: [{ key: 106, withHotkey: false }] })),
  hotkeys: JSON.stringify({ button: 109, keys: { FastForward: 107, Save: 103 }, alone: ['FastForward'] }) });
assert.equal(words(m.slots.C), 'Right stick or X or A');
assert.equal(words(m.slots.R), 'Not set');
assert.deepEqual(m.unused, ['R1', 'R2']);

// player 1 on another controller, or files that make no sense: the defaults
m = joey({ all: set(player({}, { device: { kind: 'pad', name: '8BitDo 64' } })) });
assert.ok(m.other && m.title === 'Default Controls');
assert.equal(joey({ all: '{oops' }).title, 'Default Controls');
assert.equal(joey({ all: set(player()), game: '{oops' }).title, 'Default Controls');

// Mupen64Plus AE, with the Thor's button switch each way
m = model({ emu: 'mupen64plusae', core: '', pad: 'position' });
assert.equal(words(m.slots.A) + words(m.slots.B), 'BY');
assert.equal(words(m.slots.Z), 'L2 or L3');
assert.equal(words(m.slots.Start), 'Start or R3');
assert.deepEqual(m.unused, ['R2', 'Select']);
m = model({ emu: 'mupen64plusae', core: '', pad: 'label' });
assert.equal(words(m.slots.A) + words(m.slots.B), 'AX');

// RetroArch's two N64 cores
m = model({ emu: 'retroarch', core: 'mupen64plus_next_gles3', pad: 'position' });
assert.equal(words(m.slots.C), 'Right stick, or hold R2');
assert.deepEqual(m.unused, ['L3', 'R3', 'Select']);
assert.equal(m.title, 'Default Controls');

// RetroArch, read from its own files
const retro = (files, core) => model({ emu: 'retroarch', core: core || 'mupen64plus_next_gles3', pad: 'position', files });
const usual = { ...same, C: 'Right stick, or hold R2' };
m = retro({ found: '1', opt: 'mupen64plus-alt-map = "False"\n' });
assert.equal(m.title, 'Current Controls');
assert.deepEqual(text(m), usual);
assert.deepEqual(gold(m), []);

// Z moved from L2 to R1 for the whole core, R1's old job to L2: no gold
const core = 'input_libretro_device_p1 = "1"\ninput_player1_btn_l2 = "11"\ninput_player1_btn_r = "12"\ninput_player2_btn_b = "8"\n';
m = retro({ found: '1', remap: core, remapAll: core });
assert.equal(words(m.slots.Z) + words(m.slots.R), 'R1L2');
assert.deepEqual(gold(m), []);

// the same file for one game only: gold. RetroArch uses that file alone, not on top of the core's.
m = retro({ found: '1', remap: core });
assert.deepEqual(gold(m).sort(), ['R', 'Z']);
m = retro({ found: '1', remap: 'input_player1_btn_x = "1"', remapAll: core });
assert.equal(words(m.slots.Z), 'L2');
assert.equal(words(m.slots.B), 'Y or X');
assert.deepEqual(m.slots.B.added, ['X']);

// a button turned off, and a button doing a stick's job
m = retro({ found: '1', remap: 'input_player1_btn_r2 = "-1"\ninput_player1_stk_r_y- = "-1"\ninput_player1_btn_l3 = "23"' });
assert.equal(words(m.slots.C), 'up L3, down Right stick down, left Right stick left, right Right stick right');
assert.ok(m.unused.includes('R2') && m.unused.includes('A') && !m.unused.includes('L3'));

// the independent C buttons option
m = retro({ found: '1', opt: 'mupen64plus-alt-map = "True"', optAll: 'mupen64plus-alt-map = "True"' });
assert.equal(words(m.slots.L) + words(m.slots.R), 'SelectR2');
assert.equal(words(m.slots.C), 'Right stick or X or A or L1 or R1');
m = retro({ found: '1', opt: 'parallel-n64-alt-map = "enabled"' }, 'parallel_n64');
assert.equal(words(m.slots.L), 'Select');
assert.deepEqual(model({ emu: 'retroarch', core: 'parallel_n64', pad: 'position' }).unused, ['L3', 'R3']);

// emulators nothing is known about get no card
assert.equal(model({ emu: 'custom:1', core: '', pad: 'position' }), null);
assert.equal(model({ emu: 'retroarch', core: 'snes9x', pad: 'position' }), null);

// ---- every other controller ----
const www = new URL('../app/src/main/assets/www/', import.meta.url);
const card = fs.readFileSync(new URL('js/controls-card.js', www), 'utf8');
const consoles = Object.fromEntries([...card.slice(card.indexOf('const CONTROLLERS'), card.indexOf('const fileFor')).matchAll(/'([^']+)': '([^']+)'/g)].map(x => [x[1], x[2]]));
const systems = JSON.parse(fs.readFileSync(new URL('../data/config/systems.json', import.meta.url), 'utf8'));
const layout = f => JSON.parse(fs.readFileSync(new URL(`controllers/${f}.json`, www), 'utf8'));

// each drawing has its picture and logo, and every emulator and core the app offers for its console has buttons for it,
// with a place on the drawing for each
for(const sys of systems){
  for(const name of sys.ra){
    if(!consoles[name]) continue;
    const [file, logo] = consoles[name].split(' ');
    for(const f of file === 'wii' ? ['wii', 'wiicc', 'wiir', 'wiis'] : [file]){
      const L = layout(f);
      assert.ok(fs.existsSync(new URL('controllers/' + L.picture, www)), L.picture);
      assert.ok(fs.existsSync(new URL(/\./.test(L.logo) ? 'controllers/' + L.logo : `logos/consoles/${logo || L.logo}.webp`, www)), name);
      const ids = new Set(L.slots.map(s => s.id));
      const play = [].concat(sys.core || [], sys.cores || []).map(c => ['retroarch', c]).concat([].concat(sys.standalone || [], sys.standalones || []).map(x => [x, '']));
      for(const [emu, c] of play){
        const x = model({ emu, core: c, pad: 'position' }, f);
        assert.ok(x, `${name}: ${emu} ${c} has no buttons`);
        Object.keys(x.slots).forEach(id => assert.ok(ids.has(id), `${f}: nowhere to show ${id} (${emu} ${c})`));
        L.slots.filter(s => !s.opt).forEach(s => assert.ok(x.slots[s.id], `${f}: ${emu} ${c} says nothing about ${s.id}`));
      }
    }
  }
}
assert.ok(!consoles.Arcade);
// Neo Geo games are Arcade games to RetroAchievements, with a card of their own in FinalBurn Neo only
{
  const L = layout('neogeo'), ids = new Set(L.slots.map(s => s.id));
  assert.equal(consoles['Neo Geo'], 'neogeo');
  assert.ok(fs.existsSync(new URL('controllers/' + L.picture, www)) && fs.existsSync(new URL(`logos/consoles/${L.logo}.webp`, www)));
  const x = model({ emu: 'retroarch', core: 'fbneo', pad: 'position' }, 'neogeo');
  Object.keys(x.slots).forEach(id => assert.ok(ids.has(id), id));
  assert.equal(['A', 'B', 'C', 'Db', 'Select', 'AB', 'CD', 'ABC', 'BCD'].map(id => words(x.slots[id])).join(' '), 'B A Y X Select R1 L1 R2 L2');
  assert.ok(!x.unused.includes('L3'));
  assert.equal(model({ emu: 'retroarch', core: 'mame2003_plus', pad: 'position' }, 'neogeo'), null);
  assert.equal(model({ emu: 'mame4droid', core: '', pad: 'position' }, 'neogeo'), null);
}

const look = (emu, file, files, more) => model({ emu, core: '', pad: 'position', files, ...more }, file);
const some = (m, ids) => ids.split(' ').map(id => words(m.slots[id])).join(' | ');

// RetroArch: Super Nintendo with A and B swapped for one game
m = look('retroarch', 'snes', { found: '1', remap: 'input_player1_btn_a = "0"\ninput_player1_btn_b = "8"\n' }, { core: 'snes9x' });
assert.equal(some(m, 'A B X'), 'B | A | X');
assert.deepEqual(gold(m).sort(), ['A', 'B']);
// the left stick set to work as the D-pad, and a core that isn't known
assert.equal(some(look('retroarch', 'nes', { found: '1', remap: 'input_player1_analog_dpad_mode = "1"' }, { core: 'mesen' }), 'D TA'), 'D-pad or Left stick | X');
assert.equal(look('retroarch', 'nes', undefined, { core: 'quicknes' }), null);
// the Wii's controller in RetroArch's Dolphin core
assert.equal(pick({ emu: 'retroarch', files: { found: '1', remap: 'input_libretro_device_p1 = "769"' } }, 'wii'), 'wii');
assert.equal(pick({ emu: 'retroarch', files: { found: '1', remap: 'input_libretro_device_p1 = "513"' } }, 'wii'), 'wiis');
assert.equal(some(look('retroarch', 'wiicc', { found: '1', remap: 'input_libretro_device_p1 = "1281"', remapAll: 'input_libretro_device_p1 = "1281"' }, { core: 'dolphin' }), 'L ZL'), 'L1 | L2');

// the Thor's button switch: the bottom button is cross either way it is named
assert.equal(some(look('armsx2', 'ps2'), 'Cro Cir Sq Tri'), 'B | A | Y | X');
assert.equal(some(look('flycast', 'dc'), 'A B X Y'), 'B | A | Y | X');
assert.equal(some(look('flycast', 'dc', undefined, { pad: 'label' }), 'A B X Y'), 'A | B | X | Y');
assert.equal(some(look('watermelonds', 'ds'), 'A B X Y'), 'A | B | X | Y');
// but a PlayStation pad always goes by place
for(const pad of ['label', 'position']) for(const [emu, f] of [['duckstation', 'ps'], ['armsx2', 'ps2'], ['aps3e', 'ps3']])
  assert.equal(some(look(emu, f, undefined, { pad }), 'Cro Cir Sq Tri'), 'B | A | Y | X');
assert.ok(look('duckstation', 'ps').usual && !look('watermelonds', 'ds').usual);

// PPSSPP, with a game that moves one button
const psp = cross => `[ControlMapping]\nUp = 1-19,10-19,10-4033\nDown = 10-20,10-4032\nLeft = 10-21,10-4031\nRight = 10-22,10-4030\nCircle = 10-97\nCross = ${cross}\nSquare = 10-99\n`
  + 'Triangle = 10-100\nStart = 10-108\nSelect = 10-109\nL = 10-102\nR = 10-103\nAn.Up = 10-4003\nAn.Down = 10-4002\nAn.Left = 10-4001\nAn.Right = 10-4000\nFast-forward = 10-4036\nPause = \n';
m = look('ppsspp', 'psp', { config: psp('10-96') });
assert.equal(m.title, 'Current Controls');
assert.equal(some(m, 'Cro D S1 FF Menu'), 'B | D-pad | Left stick | R2 | Not set');
m = look('ppsspp', 'psp', { config: psp('10-96'), game: psp('10-96,10-105') });
assert.equal(some(m, 'Cro'), 'B or R2');
assert.deepEqual(gold(m), ['Cro']);
assert.deepEqual(gold(look('ppsspp', 'psp', { config: psp('10-96'), game: '[Graphics]\nFrameSkip = 0\n' })), []);

// Azahar: a game's file only has what it changes
const azahar = '[Controls]\nbutton_a=engine:gamepad,code:97\nbutton_b=engine:gamepad,code:96\nbutton_zl=engine:gamepad,axis:17,threshold:0.5,direction:1\n'
  + 'circlepad_up=engine:gamepad,axis:1,direction:-1\ncirclepad_down=engine:gamepad,axis:1,direction:1\ncirclepad_left=engine:gamepad,axis:0,direction:-1\ncirclepad_right=engine:gamepad,axis:0,direction:1\n';
m = look('azahar', 'n3ds', { config: azahar, game: '[Controls]\nbutton_b=engine:gamepad,code:103\n' });
assert.equal(some(m, 'A B ZL S1 X'), 'A | R1 | L2 | Left stick | Not set');
assert.deepEqual(gold(m), ['B']);
m = look('azahar', 'n3ds', { config: '[Controls]\nbutton_a=\n' }); // nobody has set it up yet
assert.ok(m.title === 'Default Controls' && m.usual && m.reads);

// Eden
const eden = '[Controls]\nplayer_0_button_a\\default=false\nplayer_0_button_a="engine:android,port:0,guid:00002020,button:97"\nplayer_0_button_zl="engine:android,axis:17,threshold:0.5,invert:+"\n'
  + ['up:16:-', 'down:16:+', 'left:15:-', 'right:15:+'].map(x => x.split(':')).map(([d, a, i]) => `player_0_button_d${d}="engine:android,axis:${a},threshold:0.5,invert:${i}"\n`).join('')
  + 'player_0_lstick="engine:android,axis_x:0,axis_y:1,offset_x:0,offset_y:0,invert_x:+,invert_y:-"\nplayer_0_rstick="engine:android,axis_x:11,axis_y:14,invert_x:+,invert_y:-"\n';
m = look('eden', 'switch', { config: eden });
assert.equal(some(m, 'A ZL D S1 S2'), 'A | L2 | D-pad | Left stick | Right stick');

// Cemu: the GamePad and the Pro Controller number the D-pad differently
const cemu = (type, list) => `<?xml version="1.0"?><emulated_controller><type>${type}</type><controller><api>Android</api><uuid>x</uuid><mappings>${
  list.map(([a, b]) => `<entry><mapping>${a}</mapping><button>${b}</button></entry>`).join('')}</mappings></controller></emulated_controller>`;
m = look('cemu', 'wiiu', { config: cemu('Wii U Pro Controller', [[1, 97], [7, 42], [12, 34], [13, 35], [14, 36], [15, 37], [18, 45], [19, 39], [20, 44], [21, 38]]) });
assert.equal(some(m, 'A ZL D S1'), 'A | L2 | D-pad | Left stick');
m = look('cemu', 'wiiu', { config: cemu('Wii U GamePad', [[1, 96], [11, 19], [12, 20], [13, 21], [14, 22], [15, 106]]) });
assert.equal(some(m, 'A D L3'), 'B | D-pad | L3');

// Vita3K: cross and circle swapped, and a list written on one line
const binds = [1, 0, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14];
for(const text of ['controller-binds:\n' + binds.map(x => `  - ${x}`).join('\n') + '\nnext: 1\n', `x: 1\ncontroller-binds: [${binds.join(', ')}]\n`]){
  m = look('vita3k', 'vita', { config: text });
  assert.equal(some(m, 'Cro Cir Sq L D S2'), 'A | B | Y | L1 | D-pad | Right stick');
}
assert.equal(some(look('vita3k', 'vita', { config: 'a: 1\ncontroller-binds:\n  []\n' }), 'Cro'), 'B');

// Dolphin: GameCube, with a saved profile for one game
const pad = a => `Device = Android/0/Xbox Wireless Controller\nButtons/A = ${a}\nButtons/B = \`Button A\`\nButtons/Z = \`Button R1\`\nTriggers/L = \`Axis 17+\`\nTriggers/L-Analog = \`Axis 17+\`\n`
  + 'Main Stick/Up = `Axis 1-`\nMain Stick/Down = `Axis 1+`\nMain Stick/Left = `Axis 0-`\nMain Stick/Right = `Axis 0+`\nD-Pad/Up = Up\nD-Pad/Down = Down\nD-Pad/Left = Left\nD-Pad/Right = Right\n';
m = look('dolphin', 'gc', { pad: '[GCPad1]\n' + pad('`Button B`') + '[GCPad2]\nButtons/A = `Button X`\n', padGame: '[Profile]\n' + pad('`Button B` | `Button L1`') });
assert.equal(some(m, 'A B Z L S1 D Y'), 'A or L1 | B | R1 | L2 | Left stick | D-pad | Not set');
assert.deepEqual(gold(m), ['A']);
assert.ok(look('dolphin', 'gc', { pad: '[GCPad1]\nDevice = Android/0/Touchscreen\n' }).usual);
// a C-Stick set the other way round is still the right stick, with a word saying so
const cs = (l, r, u, d) => some(look('dolphin', 'gc', { pad: `[GCPad1]\nC-Stick/Up = \`Axis ${u}\`\nC-Stick/Down = \`Axis ${d}\`\nC-Stick/Left = \`Axis ${l}\`\nC-Stick/Right = \`Axis ${r}\`\n` }), 'S2');
assert.equal(cs('11-', '11+', '14-', '14+'), 'Right stick');
assert.equal(cs('11+', '11-', '14-', '14+'), 'Right stick, left/right reversed');
assert.equal(cs('11-', '11+', '14+', '14-'), 'Right stick, up/down reversed');
assert.equal(cs('11+', '11-', '14+', '14-'), 'Right stick, all ways reversed');
// the controller named in Dolphin's file decides which letters are meant, and the card's own swap turns them round
const named = (device, more) => some(look('dolphin', 'gc', { pad: `[GCPad1]\nDevice = Android/0/${device}\nButtons/A = \`Button A\`\nButtons/X = \`Button X\` | \`Button L1\`\n` }, more), 'A X');
assert.equal(named('Odin Controller', { pad: 'position' }), 'A | X or L1');
assert.equal(named('Xbox Wireless Controller', { pad: 'label' }), 'B | Y or L1');
assert.equal(named('Something else', { pad: 'label' }), 'A | X or L1');
assert.equal(named('Odin Controller', { swap: true }), 'B | Y or L1');
// and the Wii: the tab follows what is plugged into the Wii Remote, and pointing is shown on the stick that does it
const wii = more => `[Wiimote1]\nButtons/A = \`Button B\`\nButtons/- = \`Select\`\nIR/Up = \`Axis 14-\`\nIR/Down = \`Axis 14+\`\nIR/Left = \`Axis 11-\`\nIR/Right = \`Axis 11+\`\nShake/X = \`Button R2\`\nShake/Y = \`Button R2\`\n${more}`;
const tab = more => pick({ emu: 'dolphin', files: { wii: wii(more) } }, 'wii');
assert.equal(tab('Extension = Nunchuk\n') + tab('Extension = Classic\n') + tab('Options/Sideways Wiimote = True\n') + tab(''), 'wiiwiiccwiiswiir');
assert.equal(pick({ emu: 'dolphin' }, 'wii'), 'wii');
m = look('dolphin', 'wii', { wii: wii('Extension = Nunchuk\nNunchuk/Buttons/Z = `Button L2`\n') });
assert.equal(some(m, 'A Minus Z Tilt Shake ShakeN'), 'A | Select | L2 | Right stick | R2 | Not set');
assert.equal(m.slots.Tilt.caption, 'Point');

console.log('Controls card: all checks passed');
