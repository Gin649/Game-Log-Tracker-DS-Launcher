// Data window: every guide you imported and every manual you downloaded, with its size, so ones you no longer need
// can be deleted from one place (they stay on the device until deleted, and aren't in backups).
// A delete button asks once: the first press turns it into "Delete?", the second deletes.
(function(){
  const btn = document.getElementById('data-saved-btn');
  const box = document.getElementById('data-saved');
  if(!btn || !box) return;

  const sizeLabel = n => typeof manualSizeLabel === 'function' ? (manualSizeLabel(n) || '0 KB')
    : (n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB');
  const gameName = id => {
    const g = typeof findLibraryGame === 'function' ? findLibraryGame(isNaN(id) ? id : Number(id)) || findLibraryGame(String(id)) : null;
    return g && g.Title ? g.Title : 'Game ' + id;
  };

  async function listGuides(){
    if(typeof creds === 'undefined' || !creds || !creds.username) return [];
    const prefix = 'priv:guide:' + creds.username.trim().toLowerCase() + ':';
    const out = [];
    for(const e of await window.storage._getAllRaw()){
      const key = String(e.key);
      if(!key.startsWith(prefix)) continue;
      const gameId = key.slice(prefix.length);
      let list = [];
      try{ const v = JSON.parse(e.value); list = Array.isArray(v) ? v : (v ? [v] : []); }catch(err){}
      list.forEach((g, i) => {
        if(!g || typeof g !== 'object') return;
        out.push({ kind: 'guide', gameId, id: g.id || 'legacy-' + i, name: g.filename || 'Guide', size: String(g.content || '').length, game: gameName(gameId) });
      });
    }
    return out;
  }
  async function listManuals(){
    if(typeof manualDbRun !== 'function') return [];
    try{
      const recs = await manualDbRun('readonly', s => s.getAll());
      return (recs || []).map(r => ({ kind: 'manual', gameId: String(r.id), id: String(r.id), name: r.name || 'Manual', size: Number(r.size || 0), game: gameName(r.id) }));
    }catch(e){ return []; }
  }

  const rowHtml = it => `<div class="saved-row" data-kind="${it.kind}" data-game="${esc(it.gameId)}" data-id="${esc(it.id)}">
      <div class="saved-main"><div class="saved-game">${esc(it.game)}</div><div class="saved-file">${esc(it.name)} · ${sizeLabel(it.size)}</div></div>
      <button class="btn-line saved-del" type="button">Delete</button>
    </div>`;
  const section = (title, items, empty) => {
    const total = items.reduce((n, it) => n + it.size, 0);
    return `<div class="saved-sec">${title}${items.length ? ` <span>${items.length} · ${sizeLabel(total)}</span>` : ''}</div>`
      + (items.length ? items.sort((a, b) => b.size - a.size).map(rowHtml).join('') : `<div class="saved-empty">${empty}</div>`);
  };

  async function render(){
    box.innerHTML = '<div class="achievements-list-loading">Looking…</div>';
    const [guides, manuals] = await Promise.all([listGuides().catch(() => []), listManuals()]);
    box.innerHTML = section('Guides', guides, 'No imported guides.') + section('Manuals', manuals, 'No downloaded manuals.');
  }

  btn.addEventListener('click', () => {
    const show = box.style.display === 'none';
    box.style.display = show ? 'block' : 'none';
    btn.textContent = show ? 'Saved guides and manuals ▾' : 'Saved guides and manuals ▸';
    if(show) render();
  });

  box.addEventListener('click', async ev => {
    const del = ev.target.closest('.saved-del');
    if(!del) return;
    if(!del.classList.contains('armed')){
      box.querySelectorAll('.saved-del.armed').forEach(b => { b.classList.remove('armed'); b.textContent = 'Delete'; });
      del.classList.add('armed');
      del.textContent = 'Delete?';
      return;
    }
    const row = del.closest('.saved-row');
    del.disabled = true;
    try{
      if(row.dataset.kind === 'guide') await deleteGuide(row.dataset.game, row.dataset.id);
      else await manualFileDelete(row.dataset.id);
    }catch(e){}
    render();
  });
})();
