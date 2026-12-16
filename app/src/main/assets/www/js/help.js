// Help: the instruction booklet (words in help-content.js). In the app the menu's Help section shows it a chapter at a
// time, and the same code draws the web version of the guide as one page (tools/build_help_page.py).
//
// The booklet has a cover, a contents page and one "page" per chapter. Typing in the search box keeps only the
// sections that have every word typed, with the words highlighted.
(function(){
  let G = window.HELP_GUIDE;
  if(!G) return;

  const SIZE_KEY = 'help-text-size';
  const SIZES = [0.85, 0.92, 1, 1.1, 1.22, 1.36];

  const escHtml = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const fold = s => String(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

  // The photo of the Thor with a numbered marker by each button, and the list of what they do underneath, like the
  // "names of parts" page of an old manual. Marker spots are in the photos' own pixels (thor.jpg was 1666 x 2212 and
  // the shoulder photo 2576 x 620): [number, button x, button y, marker x, marker y].
  const THOR_MARKS = [
    [5, 330, 390, 250, 300],
    [6, 610, 1330, 540, 1260],
    [7, 370, 1210, 370, 1100],
    [8, 1318, 1207, 1318, 1100],
    [9, 262, 1380, 110, 1250],
    [10, 262, 1680, 105, 1540],
    [11, 1432, 1297, 1570, 1215],
    [12, 1345, 1383, 1265, 1290],
    [13, 1522, 1383, 1600, 1480],
    [14, 1437, 1468, 1520, 1570],
    [15, 1420, 1690, 1580, 1830],
    [16, 355, 1903, 215, 1985],
    [17, 1330, 1903, 1470, 1985],
  ];
  const SHOULDER_MARKS = [
    [1, 330, 80, 650, 75],
    [2, 290, 170, 650, 210],
    [3, 2250, 95, 1930, 75],
    [4, 2290, 175, 1930, 210],
  ];
  const PARTS = [
    ['L2', 'Previous tab'],
    ['L1', 'Previous console (previous chapter in Help, page up in a manual)'],
    ['R2', 'Next tab'],
    ['R1', 'Next console (next chapter in Help, page down in a manual)'],
    ['Top screen', 'Fan art, the floating cartridge and the header. Games play here.'],
    ['Bottom screen', 'The tracker. Touch works everywhere.'],
    ['Select (\u25a1)', 'Open or close the menu'],
    ['Start (\u25b7)', 'Used by your games'],
    ['Left stick', 'Move the highlight'],
    ['D-pad', 'Move the highlight'],
    ['X', 'Search, or Play in a game profile'],
    ['Y', 'Refresh'],
    ['A', 'Go back'],
    ['B', 'Confirm'],
    ['Right stick', 'Scroll quickly'],
    ['Home', "Android's Home (opens the launcher when it is your home app)"],
    ['Back', 'Go back, the same as A'],
  ];
  function marks(list, r){
    return list.map(([n, bx, by, mx, my]) =>
      `<line class="hm-line" x1="${bx}" y1="${by}" x2="${mx}" y2="${my}"/><circle class="hm-dot" cx="${bx}" cy="${by}" r="${r * 0.22}"/>` +
      `<g class="hm-mark"><circle cx="${mx}" cy="${my}" r="${r}"/><text x="${mx}" y="${my + r * 0.36}" font-size="${r}">${n}</text></g>`).join('');
  }
  function diagram(){
    const legend = PARTS.map(([name, what], i) =>
      `<li><span class="hm-no">${i + 1}</span><span><b>${escHtml(name)}</b> ${escHtml(what)}</span></li>`).join('');
    return `<figure class="hp-thor">
      <div class="hp-photo"><img src="help/img/thor-shoulders.webp" alt="The top edge of the Thor with the L1, L2, R1 and R2 buttons" loading="lazy" decoding="async">
        <svg viewBox="0 0 2576 620" aria-hidden="true">${marks(SHOULDER_MARKS, 56)}</svg></div>
      <div class="hp-photo"><img src="help/img/thor.webp" alt="The AYN Thor, open, with every button numbered" loading="lazy" decoding="async">
        <svg viewBox="0 0 1666 2212" aria-hidden="true">${marks(THOR_MARKS, 44)}</svg></div>
      <figcaption>Names of parts</figcaption>
      <ol class="hp-parts">${legend}</ol>
    </figure>`;
  }

  function chapterHtml(ch, n){
    const secs = ch.sections.map((s, i) =>
      `<article class="hp-sec" data-sec="${n}.${i + 1}"><h3><span class="hp-sec-no">${n}.${i + 1}</span>${escHtml(s.h)}</h3>${s.html}</article>`).join('');
    return `<section class="hp-chapter" id="hp-${ch.id}" data-ch="${n}">
        <header class="hp-ch-head"><span class="hp-ch-no">${n}</span><h2>${escHtml(ch.title)}</h2></header>
        ${secs}
        <footer class="hp-folio">· ${n} ·</footer>
      </section>`;
  }

  // Wraps every place a word appears in <mark>, inside the text only (never inside tags or the drawing).
  function highlight(sec, words){
    const walker = document.createTreeWalker(sec, NodeFilter.SHOW_TEXT, {
      acceptNode: n => n.parentNode.closest('svg, script, style') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT,
    });
    const nodes = [];
    while(walker.nextNode()) nodes.push(walker.currentNode);
    const re = new RegExp('(' + words.map(w => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') + ')', 'gi');
    nodes.forEach(n => {
      if(!re.test(n.nodeValue)) return;
      re.lastIndex = 0;
      const span = document.createElement('span');
      span.innerHTML = escHtml(n.nodeValue).replace(re, '<mark>$1</mark>');
      n.replaceWith(...span.childNodes);
    });
  }

  // Draws the whole booklet into `root`. opts.logo is the cover picture. (The web guide; the app's menu shows it a chapter at a time, below.)
  function render(root, opts){
    opts = opts || {};
    const contents = G.chapters.map((ch, i) =>
      `<li><a href="#hp-${ch.id}" data-go="hp-${ch.id}"><span class="hp-toc-no">${i + 1}</span><span class="hp-toc-t">${escHtml(ch.title)}</span><span class="hp-toc-dots"></span><span class="hp-toc-pg">${ch.sections.length} topics</span></a></li>`).join('');
    root.innerHTML = `<div class="hp-book">
      <div class="hp-bar">
        <div class="hp-search">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/></svg>
          <input type="search" class="hp-search-input" placeholder="Search the guide" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="search" aria-label="Search the guide">
          <button class="hp-search-clear" type="button" aria-label="Clear search">×</button>
        </div>
        <span class="hp-count" aria-live="polite"></span>
      </div>
      <div class="hp-pages">
        <section class="hp-cover">
          <div class="hp-cover-frame">
            ${opts.logo ? `<img class="hp-cover-logo" src="${opts.logo}" alt="">` : ''}
            <div class="hp-cover-title">${escHtml(G.title)}</div>
            <div class="hp-cover-sub">${escHtml(G.subtitle)}</div>
            <p class="hp-cover-note">Please read this booklet to get the most out of your launcher. Keep it handy: it's always
            in the menu under Help.</p>
          </div>
        </section>
        <nav class="hp-contents" aria-label="Contents">
          <h2>Contents</h2>
          <ol>${contents}</ol>
        </nav>
        ${G.chapters.map((ch, i) => chapterHtml(ch, i + 1)).join('')}
        <div class="hp-empty" hidden>Nothing in the guide matches that. Try fewer or different words.</div>
      </div>
    </div>`;
    root.querySelectorAll('[data-diagram="thor"]').forEach(el => { el.outerHTML = diagram(); });

    const book = root.querySelector('.hp-book');
    const input = root.querySelector('.hp-search-input');
    const count = root.querySelector('.hp-count');
    const empty = root.querySelector('.hp-empty');
    const secs = Array.from(root.querySelectorAll('.hp-sec'));
    const original = new Map(secs.map(s => [s, s.innerHTML]));

    // Jumps inside the booklet (the contents and links between chapters) scroll to the chapter and leave the address alone.
    root.addEventListener('click', (e) => {
      const a = e.target.closest('a[href^="#hp-"]');
      if(!a) return;
      e.preventDefault();
      if(input.value) setQuery('');
      goTo(root.querySelector(a.getAttribute('href')));
    });

    function goTo(el){
      if(!el) return;
      const bar = root.querySelector('.hp-bar');
      window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY - (bar ? bar.offsetHeight : 0) - 8 });
    }

    function setQuery(q){
      input.value = q;
      search();
    }

    let timer = 0;
    function search(){
      clearTimeout(timer);
      const q = fold(input.value.trim());
      const words = q.split(/\s+/).filter(Boolean);
      book.classList.toggle('hp-searching', words.length > 0);
      secs.forEach(s => { s.innerHTML = original.get(s); s.hidden = false; });
      root.querySelectorAll('.hp-chapter').forEach(c => { c.hidden = false; });
      if(!words.length){ count.textContent = ''; empty.hidden = true; return; }
      let hits = 0;
      root.querySelectorAll('.hp-chapter').forEach(ch => {
        const chTitle = fold(ch.querySelector('.hp-ch-head').textContent);
        let shown = 0;
        ch.querySelectorAll('.hp-sec').forEach(s => {
          const text = fold(s.textContent) + ' ' + chTitle;
          const ok = words.every(w => text.includes(w));
          s.hidden = !ok;
          if(ok){ shown++; highlight(s, words); }
        });
        ch.hidden = shown === 0;
        hits += shown;
      });
      count.textContent = hits ? hits + (hits === 1 ? ' topic' : ' topics') : '';
      empty.hidden = hits > 0;
      window.scrollTo(0, 0);
    }
    input.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(search, 150); });
    input.addEventListener('keydown', (e) => { if(e.key === 'Enter'){ search(); input.blur(); } });
    root.querySelector('.hp-search-clear').addEventListener('click', () => { setQuery(''); input.focus(); });
  }

  // ---------- The latest guide from the web ----------
  // The guide inside the app is the one it was released with. The online user guide is updated whenever the guide
  // changes, and publishes its words as help-guide.json too: the app fetches that a little after it opens, keeps the
  // last copy it got, and shows it from then on (the built-in guide is used until then, and whenever there's no
  // copy). Pictures still come from the app, and only one it doesn't have yet is loaded from the website (fill).
  // Only words and pictures are taken from it: anything that could run is removed, and it must have the
  // guide's shape or it's ignored.
  const SITE = 'https://gin649.github.io/Game-Log-Tracker-DS-Launcher/';
  const LATEST_KEY = 'help-guide-latest';

  function cleanHtml(html){
    return String(html)
      .replace(/<\s*(script|iframe|object|style)\b[\s\S]*?<\s*\/\s*\1\s*>/gi, '')
      .replace(/<\s*(script|iframe|object|embed|style|link|meta|base|form)\b[^>]*>/gi, '')
      .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
      .replace(/(href|src)\s*=\s*(["']?)\s*(javascript|data|vbscript):/gi, '$1=$2#blocked:');
  }
  function fromWeb(g){
    const str = v => typeof v === 'string';
    if(!g || !str(g.title) || !Array.isArray(g.chapters) || !g.chapters.length) return null;
    const ok = g.chapters.every(ch => ch && str(ch.id) && /^[a-z0-9-]+$/.test(ch.id) && str(ch.title) && Array.isArray(ch.sections)
      && ch.sections.every(sec => sec && str(sec.h) && str(sec.html)));
    if(!ok) return null;
    return {
      rev: Number(g.rev) || 0,
      title: g.title,
      subtitle: str(g.subtitle) ? g.subtitle : (G.subtitle || ''),
      chapters: g.chapters.map(ch => ({ id: ch.id, title: ch.title, sections: ch.sections.map(sec => ({ h: sec.h, html: cleanHtml(sec.html) })) })),
    };
  }
  function useLatest(g){
    if((g.rev || 0) < (G.rev || 0)) return false; // written for an older version of the app than this one
    G = g;
    return true;
  }
  if(document.getElementById('main-menu')){ // in the app
    try{
      const saved = fromWeb(JSON.parse(localStorage.getItem(LATEST_KEY) || 'null'));
      if(saved) useLatest(saved);
    }catch(e){}
    setTimeout(async () => {
      if(navigator.onLine === false) return;
      try{
        const ctl = new AbortController();
        const stop = setTimeout(() => ctl.abort(), 8000);
        const res = await fetch(SITE + 'help-guide.json', { cache: 'no-cache', signal: ctl.signal });
        clearTimeout(stop);
        if(!res.ok) return;
        const text = await res.text();
        if(text.length > 2000000) return;
        const g = fromWeb(JSON.parse(text));
        if(!g) return;
        try{ localStorage.setItem(LATEST_KEY, text); }catch(e){}
        useLatest(g);
      }catch(e){}
    }, 20000); // after the app's own start-up work
  }

  // ---------- In the app: the menu's Help section (menu.js) ----------
  let size = 2; // the guide's own text size, kept between visits
  try{
    const saved = localStorage.getItem(SIZE_KEY);
    if(saved !== null && Number(saved) >= 0 && Number(saved) < SIZES.length) size = Number(saved);
  }catch(e){}

  function fill(box, html){
    const page = document.createElement('div');
    page.className = 'hp-book';
    page.style.setProperty('--hp-scale', SIZES[size]);
    page.innerHTML = html;
    page.querySelectorAll('[data-diagram="thor"]').forEach(el => { el.outerHTML = diagram(); });
    page.querySelectorAll('img').forEach(img => {
      img.removeAttribute('loading');
      // Pictures come from the app. One added to the guide after this release isn't in the app yet: load it from the
      // website instead (the next release builds it in).
      if(/^help\/img\//.test(img.getAttribute('src'))){
        img.addEventListener('error', () => { img.src = SITE + img.getAttribute('src'); }, { once: true });
      }
    });
    box.replaceChildren(page);
    return page;
  }

  window.HelpBook = {
    render,
    chapters: () => G.chapters.map(c => ({ id: c.id, title: c.title })),
    // Draws one chapter. False when there is no chapter of that name.
    chapter(box, id){
      const i = G.chapters.findIndex(c => c.id === id);
      if(i < 0) return false;
      fill(box, chapterHtml(G.chapters[i], i + 1));
      return true;
    },
    // Draws the topics that have every word typed, with the words marked, and returns how many there are.
    search(box, text){
      const words = fold(text.trim()).split(/\s+/).filter(Boolean);
      if(!words.length){ box.replaceChildren(); return 0; }
      const page = fill(box, G.chapters.map((ch, i) => chapterHtml(ch, i + 1)).join(''));
      let hits = 0;
      page.querySelectorAll('.hp-chapter').forEach(ch => {
        const title = fold(ch.querySelector('.hp-ch-head').textContent);
        ch.querySelectorAll('.hp-folio').forEach(x => x.remove());
        ch.querySelectorAll('.hp-sec').forEach(s => {
          const words2 = fold(s.textContent) + ' ' + title;
          if(words.every(w => words2.includes(w))){ hits++; highlight(s, words); }
          else s.remove();
        });
        if(!ch.querySelector('.hp-sec')) ch.remove();
      });
      return hits;
    },
    textSize(box, dir){
      size = Math.max(0, Math.min(SIZES.length - 1, size + dir));
      box.querySelectorAll('.hp-book').forEach(b => b.style.setProperty('--hp-scale', SIZES[size]));
      try{ localStorage.setItem(SIZE_KEY, String(size)); }catch(e){}
    },
  };
})();
