// The menu: full screen, with its sections on the left and the chosen one on the right. On a narrow screen the
// sections are a list, and a section opens over it. On two screens the top screen draws it (mirror.js).

const MENU_SECTIONS = ['launcher', 'display', 'ra', 'pad', 'data', 'social', 'help', 'about'];
const mainMenu = $('#main-menu');
const menuIsOpen = () => mainMenu.classList.contains('open');
const menuSection = () => mainMenu.dataset.sec;
// The real menu is out of sight and the top screen is showing its copy
const menuIsAway = () => document.documentElement.classList.contains('menu-away');
const menuIsNarrow = () => !menuIsAway() && window.innerWidth < 640; // the same width as in menu.css

// What a section does each time it is shown, such as loading its list.
const menuOnShow = {};
function onMenuSection(name, fn){ (menuOnShow[name] = menuOnShow[name] || []).push(fn); }

// What the section is showing: its own page, or a page inside it (a friend in Social). A new page starts at its top.
function setMenuView(view){
  if(view.split(':')[0] !== menuSection() || mainMenu.dataset.view === view) return;
  mainMenu.dataset.view = view;
  $('#mm-body').scrollTop = 0;
}

function showMenuSection(name){
  if(!MENU_SECTIONS.includes(name)) return;
  mainMenu.dataset.sec = name;
  setMenuView(name);
  mainMenu.querySelectorAll('.mm-tab[data-sec]').forEach(t => t.classList.toggle('on', t.dataset.sec === name));
  mainMenu.querySelectorAll('.mm-panel').forEach(p => p.classList.toggle('on', p.dataset.sec === name));
  $('#mm-title').textContent = $('#mm-tab-' + name + ' .mm-tab-name').textContent;
  $('#mm-legend-step').textContent = 'Change section';
  (menuOnShow[name] || []).forEach(fn => { try{ fn(); }catch(e){} });
}

function openMenu(){
  if(menuIsOpen()) return;
  mainMenu.classList.remove('in'); // a narrow screen starts on the list of sections
  mainMenu.classList.add('open');
  menuListValues();
  if(menuIsNarrow()) return;       // and only loads a section once it is picked
  showMenuSection(menuSection());  // the section you were on last time
}
function closeMenu(){
  mainMenu.classList.remove('open', 'in');
}
// One step back: from a friend's page to the list, from a section to the list of sections (narrow screens), or out.
function menuBack(){
  const back = $('#mm-panel-' + menuSection() + ' .soc-back');
  const inSection = !menuIsNarrow() || mainMenu.classList.contains('in');
  if(back && inSection && back.getClientRects().length){ back.click(); return; }
  if(inSection && menuSection() === 'help' && helpQ.value){ clearHelpSearch(); return; }
  if(menuIsNarrow() && mainMenu.classList.contains('in')){ mainMenu.classList.remove('in'); return; }
  closeMenu();
}

// The values shown beside the sections in the narrow list.
function menuListValues(){
  const theme = document.querySelector('.theme-btn.on');
  $('#mm-val-display').textContent = theme ? theme.textContent : '';
  $('#mm-val-ra').textContent = typeof creds !== 'undefined' && creds && !raLoginRefused ? (statsMode === 'hardcore' ? 'Hardcore' : 'Casual') : 'Not connected';
}

$('#btn-menu').addEventListener('click', () => menuIsOpen() ? closeMenu() : openMenu());
$('#mm-close').addEventListener('click', closeMenu);
$('#mm-close-list').addEventListener('click', closeMenu);
$('#mm-back').addEventListener('click', menuBack);
mainMenu.querySelectorAll('.mm-tab[data-sec]').forEach(t => t.addEventListener('click', () => {
  mainMenu.classList.add('in');
  showMenuSection(t.dataset.sec);
}));
// With the menu on the top screen, touching the tracker underneath closes it. Only a real touch counts: presses passed
// on from the top screen and the controller are sent by the app.
document.addEventListener('click', (e) => {
  if(!e.isTrusted || !menuIsAway() || !menuIsOpen()) return;
  if(!e.target.closest('#main-menu, #btn-menu, .app-pop, .modal-backdrop, #pad-kb')) closeMenu();
});

// Launcher Settings: each page of the setup, and whether anything in it still needs doing.
function renderMenuSetup(){
  const tb = window.ThorBridge;
  if(!tb || typeof tb.setupStatus !== 'function') return;
  let st = {};
  try{ st = JSON.parse(tb.setupStatus()); }catch(e){}
  const hasRa = typeof creds !== 'undefined' && !!creds;
  const pages = [
    [1, 'Your Data', 'File access, save backups, crash reports, Google Drive, home app', !st.files ? 'File Access needed' : !st.usage ? 'Usage Access needed' : ''],
    [2, 'Accounts', 'RetroAchievements and SteamGridDB', !hasRa ? 'Not connected' : raLoginRefused ? 'Login not accepted' : ''],
    [3, 'Folders', 'ROMs, ES-DE, app data, PC shared folder', !st.roms ? 'No ROM folder' : st.esMissing ? 'ES-DE folder not chosen' : ''],
    [4, 'Emulators', 'Default emulator for each system', ''],
    [5, 'Screens', 'Tracker screen, game screen, display size', ''],
  ];
  const icons = {
    1: '<path d="M12 3l7 3v5c0 5-3 8-7 10-4-2-7-5-7-10V6z"/>',
    2: '<circle cx="12" cy="8" r="4"/><path d="M4 20c1-4 4-6 8-6s7 2 8 6"/>',
    3: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2.5h8a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
    4: '<rect x="6" y="6" width="12" height="12" rx="2"/><path d="M9 3v3M15 3v3M9 18v3M15 18v3M3 9h3M3 15h3M18 9h3M18 15h3"/>',
    5: '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>',
  };
  $('#mm-setup').innerHTML = pages.map(([n, name, what, needs]) =>
    `<button class="mm-go" id="mm-setup-${n}" data-page="${n}" type="button"><svg viewBox="0 0 24 24" aria-hidden="true">${icons[n]}</svg>
      <span><b>${name}</b><span class="mm-note">${what}</span></span><span class="mm-state${needs ? ' warn' : ''}">${needs || 'All Set'}</span></button>`).join('');
}
onMenuSection('launcher', renderMenuSetup);
$('#mm-setup').addEventListener('click', (e) => {
  const b = e.target.closest('.mm-go');
  if(!b) return;
  closeMenu();
  try{ window.ThorBridge.openSettingsAt(Number(b.dataset.page)); }catch(err){}
});

// RetroAchievements: who is connected.
function renderMenuRa(){
  const state = $('#mm-ra-state');
  const on = typeof creds !== 'undefined' && !!creds;
  $('#mm-ra-name').textContent = on ? creds.username : 'Not connected';
  state.className = 'mm-note ' + (on && !raLoginRefused ? 'good' : 'warn');
  state.textContent = !on ? 'Your games, progress and unlocks come from your RetroAchievements account.'
    : raLoginRefused ? "RetroAchievements didn't accept this login" : 'Connected';
  $('#mm-ra-login').textContent = on ? 'Change login' : 'Connect';
}
onMenuSection('ra', renderMenuRa);
$('#mm-ra-login').addEventListener('click', () => { closeMenu(); $('#btn-ra-note').click(); });

// Help: the guide, a chapter at a time, in the menu itself, so it is on whichever screen the menu is on.
const helpQ = $('#mm-help-q');
const helpChapter = () => menuSection() === 'help' ? (mainMenu.dataset.view.split(':')[1] || '') : '';
function showHelpList(){
  const box = $('#mm-help-chapters');
  const html = window.HelpBook.chapters().map((c, i) =>
    `<button id="mm-ch-${esc(c.id)}" data-ch="${esc(c.id)}" type="button"><i>${i + 1}</i>${esc(c.title)}</button>`).join('');
  if(box.innerHTML !== html) box.innerHTML = html;
  $('#mm-help-page').style.display = 'none';
  $('#mm-help-list').style.display = '';
  $('#mm-help-chapter').replaceChildren();
  $('#mm-legend-step').textContent = 'Change section';
  setMenuView('help');
}
function showHelpChapter(id){
  if(!window.HelpBook.chapter($('#mm-help-chapter'), id)) return;
  const all = window.HelpBook.chapters(), at = all.findIndex(c => c.id === id);
  $('#mm-help-prev').disabled = at === 0;
  $('#mm-help-next').disabled = at === all.length - 1;
  $('#mm-help-list').style.display = 'none';
  $('#mm-help-page').style.display = '';
  $('#mm-legend-step').textContent = 'Change chapter';
  setMenuView('help:' + id);
}
function stepHelp(delta){
  const all = window.HelpBook.chapters(), to = all[all.findIndex(c => c.id === helpChapter()) + delta];
  if(to) showHelpChapter(to.id);
}
function searchHelp(){
  const q = helpQ.value.trim();
  if(helpQ.getAttribute('value') !== helpQ.value) helpQ.setAttribute('value', helpQ.value); // the top screen's copy shows this
  const hits = window.HelpBook.search($('#mm-help-found'), q);
  $('#mm-help-chapters').style.display = q ? 'none' : '';
  $('#mm-help-clear').style.display = q ? '' : 'none';
  $('#mm-help-count').textContent = !q ? '' : hits ? hits + (hits === 1 ? ' topic' : ' topics') : 'Nothing found';
  $('#mm-body').scrollTop = 0;
}
function clearHelpSearch(){ helpQ.value = ''; searchHelp(); }
let helpTimer = 0;
helpQ.addEventListener('input', () => { clearTimeout(helpTimer); helpTimer = setTimeout(() => loadHelp().then(searchHelp).catch(() => {}), 200); });
helpQ.addEventListener('keydown', (e) => { if(e.key === 'Enter') helpQ.blur(); });
$('#mm-help-clear').addEventListener('click', clearHelpSearch);
$('#mm-help-back').addEventListener('click', showHelpList);
$('#mm-help-prev').addEventListener('click', () => stepHelp(-1));
$('#mm-help-next').addEventListener('click', () => stepHelp(1));
$('#mm-help-chapters').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if(b) showHelpChapter(b.dataset.ch);
});
// links between chapters
$('#mm-panel-help').addEventListener('click', (e) => {
  const a = e.target.closest('a[href^="#hp-"]');
  if(!a) return;
  e.preventDefault();
  showHelpChapter(a.getAttribute('href').slice(4));
});
onMenuSection('help', () => {
  loadHelp().then(() => { if(menuSection() === 'help') showHelpList(); }).catch(() => {});
});

onMenuSection('data', showData);
onMenuSection('social', showSocial);
onMenuSection('about', showAbout);

// About: the credits are a page of their own, with a way back.
function showCredits(on){
  $('#mm-about-main').style.display = on ? 'none' : '';
  $('#mm-about-credits').style.display = on ? '' : 'none';
  setMenuView(on ? 'about:credits' : 'about');
}
onMenuSection('about', () => showCredits(false));
$('#mm-credits-open').addEventListener('click', () => showCredits(true));
$('#mm-credits-back').addEventListener('click', () => showCredits(false));

// The licences of the parts other people made. Their texts are in the app (licences/) and open under their line.
const LICENCES = [
  ['JoeyOS', 'MIT', 'mit-joeyos'], ['console-logos', 'MIT', 'mit-console-logos'], ['libarchive.js', 'MIT', 'mit-libarchivejs'],
  ['libarchive', 'BSD', 'bsd-libarchive'], ['chdman (MAME)', 'GPL 2.0', 'gpl-2.0-chdman'], ['dolphin-tool (Dolphin)', 'GPL 2.0', 'gpl-2.0-dolphintool'],
  ['AndroidX, OkHttp, Apache Commons Compress, smbj and PDF.js', 'Apache 2.0', 'apache-2.0'],
  ['Fonts', 'SIL Open Font License', '../fonts/OFL'],
];
$('#mm-licences').innerHTML = LICENCES.map(([name, lic, file], i) =>
  `<button class="mm-lic" id="mm-lic-${i}" type="button" aria-expanded="false"><b>${name}</b><span>${lic} \u25b8</span></button><pre class="mm-lic-text" id="mm-lic-text-${i}" style="display:none;"></pre>`).join('')
  + '<p class="mm-note" style="padding:4px 12px 8px;">Also XZ for Java (public domain) and junrar (UnRar licence).</p>';
$('#mm-licences').addEventListener('click', async (e) => {
  const b = e.target.closest('.mm-lic');
  if(!b) return;
  const i = Number(b.id.slice(7)), box = $('#mm-lic-text-' + i), show = box.style.display === 'none';
  box.style.display = show ? '' : 'none';
  b.setAttribute('aria-expanded', String(show));
  b.querySelector('span').textContent = LICENCES[i][1] + (show ? ' \u25be' : ' \u25b8');
  if(show && !box.textContent){
    try{ box.textContent = await (await fetch('licences/' + LICENCES[i][2] + '.txt')).text(); }
    catch(err){ box.textContent = 'This licence could not be opened.'; }
  }
});

// Text size: every font size is in rem, so the size on <html> scales them all (art keeps its size).
const TEXTSIZE_MIN = 80, TEXTSIZE_MAX = 160, TEXTSIZE_STEP = 10, TEXTSIZE_DEFAULT = 100, TEXTSIZE_BASE_PX = 16;
const TEXTSIZE_KEY = 'app-text-size-pct';
const NINTENDO_TEXT_SCALE = 1.4;
let textSizePct = TEXTSIZE_DEFAULT;

function applyTextSize(){
  // Pixelify Sans (the Nintendo theme's font) draws its letters about 70% the size of the other themes' fonts,
  // so its text is made 1.4x larger to read the same. Keep in step with the Nintendo rule in style.css.
  const themeScale = document.documentElement.getAttribute('data-theme') === 'nintendo' ? NINTENDO_TEXT_SCALE : 1;
  document.documentElement.style.fontSize = (TEXTSIZE_BASE_PX * textSizePct / 100 * themeScale) + 'px';
  $('#textsize-label').textContent = textSizePct + '%';
  $('#textsize-dec').disabled = textSizePct <= TEXTSIZE_MIN;
  $('#textsize-inc').disabled = textSizePct >= TEXTSIZE_MAX;
}
async function saveTextSize(){
  try{ await window.storage.set(TEXTSIZE_KEY, String(textSizePct), false); }catch(e){}
}
async function initTextSize(){
  try{
    const saved = await window.storage.get(TEXTSIZE_KEY, false);
    const n = saved ? parseInt(saved.value, 10) : NaN;
    if(!isNaN(n) && n >= TEXTSIZE_MIN && n <= TEXTSIZE_MAX) textSizePct = n;
  }catch(e){}
  applyTextSize();
}
initTextSize();

$('#textsize-dec').addEventListener('click', (e) => {
  e.stopPropagation();
  textSizePct = Math.max(TEXTSIZE_MIN, textSizePct - TEXTSIZE_STEP);
  applyTextSize(); saveTextSize();
});
$('#textsize-inc').addEventListener('click', (e) => {
  e.stopPropagation();
  textSizePct = Math.min(TEXTSIZE_MAX, textSizePct + TEXTSIZE_STEP);
  applyTextSize(); saveTextSize();
});

// Game Library View: Game Library and Backlog as tiles (default) or as a list. A pinch sets the tiles per row, 2 to 6 (pinch-tiles.js).
const GAMEVIEW_KEY = 'app-game-view', TILECOLS_KEY = 'app-tile-cols', GAMEART_KEY = 'app-game-art';
function applyGameViewButtons(){
  document.querySelectorAll('.view-btn').forEach(b => b.classList.toggle('on', b.dataset.view === gameView));
  // Tile Display is greyed out unless Tiles is picked (and only in the app, which finds the cart pictures)
  const off = gameView !== 'tile';
  const row = $('#game-art-row');
  row.style.display = cartArtAvailable() ? '' : 'none';
  row.classList.toggle('off', off);
  document.querySelectorAll('.art-btn').forEach(x => { x.disabled = off; });
}
function applyGameArtButtons(){
  document.querySelectorAll('.art-btn').forEach(b => b.classList.toggle('on', b.dataset.art === gameArt));
}
function redrawGameViews(){
  try{ if(libraryData && libraryData.length){ renderLibrary(); renderBacklog(); } }catch(e){}
}
async function initGameView(){
  try{
    const v = await window.storage.get(GAMEVIEW_KEY, false);
    if(v && (v.value === 'tile' || v.value === 'list')) gameView = v.value;
    const c = await window.storage.get(TILECOLS_KEY, false);
    const n = c ? parseInt(c.value, 10) : NaN;
    if(n >= 1 && n <= 6) tileCols = n;
    const art = await window.storage.get(GAMEART_KEY, false);
    if(art && (art.value === 'art' || art.value === 'cart')) gameArt = art.value;
  }catch(e){}
  if(!cartArtAvailable()) gameArt = 'art'; // the cart pictures are found by the app itself, so there is nothing to choose in a browser
  applyGameArtButtons();
  applyGameViewButtons();
  redrawGameViews();
}
initGameView();
document.querySelectorAll('.view-btn').forEach(b => b.addEventListener('click', (e) => {
  e.stopPropagation();
  gameView = b.dataset.view === 'tile' ? 'tile' : 'list';
  applyGameViewButtons(); redrawGameViews();
  try{ window.storage.set(GAMEVIEW_KEY, gameView, false); }catch(err){}
}));
// Tile Display: the tiles show each game's icon, or its cartridge or disc where one is found (the rest keep their icon).
document.querySelectorAll('.art-btn').forEach(b => b.addEventListener('click', (e) => {
  e.stopPropagation();
  gameArt = b.dataset.art === 'cart' ? 'cart' : 'art';
  applyGameArtButtons(); redrawGameViews();
  try{ window.storage.set(GAMEART_KEY, gameArt, false); }catch(err){}
}));

// Theme picker (Display). RETRO is the original look; the rest set CSS variables on <html>.
(function(){
  const buttons = document.querySelectorAll('.theme-btn');
  function mark(id){ buttons.forEach(b => b.classList.toggle('on', b.dataset.themeId === id)); }
  function apply(id){
    if(id === 'retro') document.documentElement.removeAttribute('data-theme');
    else document.documentElement.setAttribute('data-theme', id);
    try{ localStorage.setItem('glt-theme', id); }catch(e){}
    try{ if(typeof thorBridge !== 'undefined' && thorBridge && thorBridge.setTheme) thorBridge.setTheme(id); }catch(e){} // the top screen follows
    mark(id);
    applyTextSize();
  }
  let cur = 'retro';
  try{ cur = localStorage.getItem('glt-theme') || 'retro'; }catch(e){}
  cur = ({ nes: 'nintendo', psx: 'playstation', snes: 'retro' })[cur] || cur; // renamed or removed themes
  mark(cur);
  try{ if(typeof thorBridge !== 'undefined' && thorBridge && thorBridge.setTheme) thorBridge.setTheme(cur); }catch(e){}
  buttons.forEach(b => b.addEventListener('click', (e) => { e.stopPropagation(); apply(b.dataset.themeId); }));
})();


