// Checks what the Controls card makes of each emulator's button settings. Run: node tools/test_controls.mjs
import assert from 'node:assert';
import fs from 'node:fs';
const src = fs.readFileSync(new URL('../app/src/main/assets/www/js/controls-card.js', import.meta.url), 'utf8');
const mod = { exports: {} };
new Function('module', src)(mod);
const { model, words } = mod.exports;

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
console.log('Controls card: all checks passed');
