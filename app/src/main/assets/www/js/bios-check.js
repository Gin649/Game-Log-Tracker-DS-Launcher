// A line under Play when a RetroArch core is missing the BIOS it can't start without, or has one that isn't a known
// good copy (BiosCheck.java). Asked in the background when a profile opens, so Play never waits on it.
const biosCheck = (function(){
  const bios = new Map(); // gameId -> what BiosCheck said, when a BIOS is missing or wrong

  function draw(card){
    if(!card || !card.isConnected) return;
    const b = bios.get(String(card.dataset.gameId));
    let line = card.querySelector('#modal-bios-warn');
    if(!b){ if(line) line.remove(); return; }
    const row = card.querySelector('.play-row');
    if(!row) return;
    const text = b.wrong
      ? `Your ${b.file} isn't a version ${b.core} knows, so this ${b.what} game may not start.`
      : `${b.what} games in ${b.core} need a BIOS (${b.file}) in RetroArch's system folder or your BIOS folder. It wasn't found, so this game won't start.`;
    if(!line){
      line = document.createElement('div');
      line.id = 'modal-bios-warn';
      line.className = 'rom-warn';
    }
    // last of the warnings under Play
    const after = card.querySelector('#modal-rom-warn') || row;
    if(line.previousElementSibling !== after) after.insertAdjacentElement('afterend', line);
    line.textContent = '\u26A0 ' + text;
  }

  // From the Play row (controls-card.js) when a profile opens, and again when another emulator is chosen.
  async function profile(card, game, about){
    const id = String(game.gameId || '');
    if(!/^\d+$/.test(id) || !thorBridge || typeof thorBridge.biosCheck !== 'function') return;
    const neoGeo = /^arcade$/i.test(game.console || '') && typeof isNeoGeoGame === 'function' && isNeoGeoGame(game.gameId);
    let b = null;
    try{ b = await smAsk('biosCheck', [JSON.stringify({ gameId: Number(id), ...about, neoGeo })]); }catch(e){}
    if(card.dataset.gameId !== id) return;
    if(b && b.ok === false) bios.set(id, b); else bios.delete(id);
    draw(card);
  }

  return { profile };
})();
