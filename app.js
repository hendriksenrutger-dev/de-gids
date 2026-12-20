'use strict';
/* De gids — alles blijft lokaal op dit toestel (IndexedDB). */

const CATS = { wel: 'Mag wel', misschien: 'Misschien', niet: 'Mag niet' };
const $ = (s) => document.querySelector(s);

// ---------- IndexedDB ----------
const DB_NAME = 'welniet', STORE = 'videos';
let dbP;
function db() {
  dbP ??= new Promise((res, rej) => {
    const r = indexedDB.open(DB_NAME, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE, { keyPath: 'id' });
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  return dbP;
}
async function tx(mode, fn) {
  const d = await db();
  return new Promise((res, rej) => {
    const t = d.transaction(STORE, mode);
    const out = fn(t.objectStore(STORE));
    t.oncomplete = () => res(out && 'result' in out ? out.result : undefined);
    t.onerror = () => rej(t.error);
  });
}
const getAll = () => tx('readonly', (s) => s.getAll());
const put = (v) => tx('readwrite', (s) => s.put(v));
const del = (id) => tx('readwrite', (s) => s.delete(id));
const clear = () => tx('readwrite', (s) => s.clear());

// ---------- State ----------
let items = [];
let current = localStorage.getItem('cat') || 'wel';
let blurOn = localStorage.getItem('blur') === '1';
let editing = null;   // item being edited, or null for new

const urls = new Map(); // id -> object URL for thumbs

// ---------- Helpers ----------
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.remove('show'), 2200);
}
async function sha(s) {
  const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('wn:' + s));
  return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
}
function blobToDataURL(b) {
  return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(b); });
}
async function dataURLToBlob(u) { return (await fetch(u)).blob(); }

// Make a thumbnail (JPEG blob) from a video source
function makeThumb(src) {
  return new Promise((resolve) => {
    const v = document.createElement('video');
    v.muted = true; v.playsInline = true; v.preload = 'metadata'; v.crossOrigin = 'anonymous';
    let done = false;
    const finish = (b) => { if (!done) { done = true; v.removeAttribute('src'); v.load(); resolve(b); } };
    setTimeout(() => finish(null), 8000);
    v.onloadedmetadata = () => { v.currentTime = Math.min(2, (v.duration || 2) * 0.25); };
    v.onseeked = () => {
      try {
        const w = 480, h = Math.round(w * (v.videoHeight / v.videoWidth || 9 / 16));
        const c = document.createElement('canvas'); c.width = w; c.height = h;
        c.getContext('2d').drawImage(v, 0, 0, w, h);
        c.toBlob((b) => finish(b), 'image/jpeg', 0.75);
      } catch { finish(null); }
    };
    v.onerror = () => finish(null);
    v.src = src;
  });
}

// ---------- Render ----------
function render() {
  document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('active', t.dataset.cat === current));
  for (const c of Object.keys(CATS)) $('#cnt-' + c).textContent = items.filter((i) => i.cat === c).length;
  $('#blurBtn').classList.toggle('on', blurOn);
  const grid = $('#grid');
  grid.classList.toggle('blurred', blurOn);
  grid.innerHTML = '';
  const list = catList(current);
  $('#empty').classList.toggle('hidden', list.length > 0);
  for (const it of list) {
    const card = document.createElement('div');
    card.className = 'card';
    const thumb = document.createElement('div'); thumb.className = 'thumb';
    if (it.thumb) {
      if (!urls.has(it.id)) urls.set(it.id, URL.createObjectURL(it.thumb));
      const img = document.createElement('img'); img.src = urls.get(it.id); img.alt = ''; thumb.append(img);
    } else {
      const ph = document.createElement('span'); ph.className = 'ph'; ph.textContent = it.url ? '🔗' : '🎬'; thumb.append(ph);
    }
    const pi = document.createElement('span'); pi.className = 'play-ico'; pi.textContent = '▶'; thumb.append(pi);
    const meta = document.createElement('div'); meta.className = 'meta';
    const t = document.createElement('div'); t.className = 't'; t.textContent = it.title || 'Zonder titel';
    const n = document.createElement('div'); n.className = 'n'; n.textContent = it.note || '';
    meta.append(t, n);
    const quick = document.createElement('div'); quick.className = 'quick';
    for (const [c, label] of Object.entries(CATS)) {
      const b = document.createElement('button');
      b.className = c + (it.cat === c ? ' cur' : '');
      b.textContent = { wel: 'Wel', misschien: 'Misschien', niet: 'Niet' }[c];
      b.onclick = (e) => { e.stopPropagation(); move(it, c); };
      quick.append(b);
    }
    const more = document.createElement('button'); more.className = 'more'; more.textContent = '⋯';
    more.title = 'Opties';
    more.onclick = (e) => { e.stopPropagation(); openOptions(it); };
    card.append(more, thumb, meta, quick);
    card.onclick = () => openPlayer(it);
    grid.append(card);
  }
}

function catList(cat) { return items.filter((i) => i.cat === cat).sort((a, b) => b.updated - a.updated); }

async function load() { items = await getAll(); render(); }

async function move(it, cat) {
  if (it.cat === cat) return;
  it.cat = cat; it.updated = Date.now();
  await put(it); render(); toast('Verplaatst naar ' + CATS[cat]);
}

// ---------- Tabs ----------
document.querySelectorAll('.tab').forEach((t) => t.onclick = () => {
  current = t.dataset.cat; localStorage.setItem('cat', current); render();
});
$('#blurBtn').onclick = () => { blurOn = !blurOn; render(); };

// ---------- Add / edit ----------
function setSource(src) {
  document.querySelector(`input[name=src][value=${src}]`).checked = true;
  $('#fileField').classList.toggle('hidden', src !== 'file');
  $('#urlField').classList.toggle('hidden', src !== 'url');
}
document.querySelectorAll('input[name=src]').forEach((r) => r.onchange = () => setSource(r.value));

function openEdit(it = null) {
  editing = it;
  $('#editForm').reset();
  $('#editTitle').textContent = it ? 'Bewerken' : 'Filmpje toevoegen';
  $('#sourceSwitch').classList.toggle('hidden', !!it);
  $('#titleField').classList.remove('hidden'); $('#fileCount').textContent = '';
  if (it) {
    $('#fileField').classList.add('hidden'); $('#urlField').classList.toggle('hidden', !it.url);
    $('#urlInput').value = it.url || '';
    $('#titleInput').value = it.title || ''; $('#noteInput').value = it.note || '';
    document.querySelector(`input[name=cat][value=${it.cat}]`).checked = true;
  } else {
    setSource('file');
    document.querySelector(`input[name=cat][value=${current}]`).checked = true;
  }
  $('#editDlg').showModal();
}
$('#addBtn').onclick = () => openEdit();
$('#editCancel').onclick = () => $('#editDlg').close();
const baseName = (n) => n.replace(/\.[^.]+$/, '');
$('#fileInput').onchange = () => {
  const fs = $('#fileInput').files;
  const multi = fs.length > 1;
  $('#titleField').classList.toggle('hidden', multi);
  $('#fileCount').textContent = multi ? `${fs.length} filmpjes gekozen — de bestandsnamen worden de titels` : '';
  if (fs.length === 1 && !$('#titleInput').value) $('#titleInput').value = baseName(fs[0].name);
};

$('#editForm').onsubmit = async (e) => {
  e.preventDefault();
  const cat = document.querySelector('input[name=cat]:checked').value;
  const title = $('#titleInput').value.trim(), note = $('#noteInput').value.trim();
  const btn = $('#editSave'); btn.disabled = true;
  try {
    if (editing) {
      Object.assign(editing, { cat, title, note, updated: Date.now() });
      if (editing.url) editing.url = $('#urlInput').value.trim() || editing.url;
      await put(editing);
    } else {
      const src = document.querySelector('input[name=src]:checked').value;
      if (src === 'file') {
        const fs = [...$('#fileInput').files];
        if (!fs.length) { toast('Kies eerst een videobestand'); return; }
        let i = 0;
        for (const f of fs) {
          i++; btn.textContent = fs.length > 1 ? `Opslaan ${i}/${fs.length}…` : 'Opslaan…';
          const now = Date.now();
          const it = { id: uid(), cat, note, created: now, updated: now + i,
            title: fs.length > 1 ? baseName(f.name) : (title || baseName(f.name)), blob: f, type: f.type };
          const u = URL.createObjectURL(f);
          it.thumb = await makeThumb(u); URL.revokeObjectURL(u);
          await put(it);
        }
        if (fs.length > 1) toast(`${fs.length} filmpjes opgeslagen in ${CATS[cat]}`);
      } else {
        const url = $('#urlInput').value.trim();
        if (!/^https?:\/\//i.test(url)) { toast('Vul een geldige link in'); return; }
        const it = { id: uid(), cat, title, note, created: Date.now(), updated: Date.now(), url };
        it.thumb = await makeThumb(url);
        await put(it);
      }
      current = cat; localStorage.setItem('cat', cat);
    }
    $('#editDlg').close();
    await load();
    if (!document.querySelector('#toast.show')) toast('Opgeslagen');
  } catch (err) {
    console.error(err); toast('Opslaan mislukt: ' + (err.name === 'QuotaExceededError' ? 'geen opslagruimte' : err.message));
  } finally { btn.disabled = false; btn.textContent = 'Opslaan'; }
};

// ---------- Player (schermvullend, eigen bediening) ----------
let playURL = null, idleT = null;
const viewer = $('#viewer'), player = $('#player'), seek = $('#vSeek');
let viewList = [], viewIdx = 0;
const isOpen = () => !viewer.classList.contains('hidden');
const fmt = (t) => { t = Math.max(0, Math.floor(t || 0)); return Math.floor(t / 60) + ':' + String(t % 60).padStart(2, '0'); };

function openPlayer(it) {
  viewList = catList(it.cat);
  viewIdx = Math.max(0, viewList.findIndex((x) => x.id === it.id));
  viewer.classList.remove('hidden');
  document.body.classList.add('viewing');
  // Terugknop / terugveeg van Android sluit de speler
  history.pushState({ viewer: 1 }, '');
  showVideo();
}
function showVideo() {
  const it = viewList[viewIdx];
  if (playURL) URL.revokeObjectURL(playURL);
  playURL = it.blob ? URL.createObjectURL(it.blob) : null;
  player.src = playURL || it.url;
  seek.value = 0; $('#vTime').textContent = '0:00';
  player.play().catch(() => {});
  $('#viewerPos').textContent = viewList.length > 1 ? `${viewIdx + 1} / ${viewList.length}` : '';
  poke();
}
function step(dir) {
  const n = viewIdx + dir;
  if (n < 0 || n >= viewList.length) { bounce(); return false; }
  viewIdx = n; showVideo(); return true;
}
function bounce() {
  player.classList.add('anim'); player.style.transform = '';
  toast(viewIdx === 0 ? 'Dit is het eerste filmpje' : 'Dit is het laatste filmpje');
}
function togglePlay() { if (player.paused) player.play().catch(() => {}); else player.pause(); poke(); }

player.addEventListener('play', () => viewer.classList.remove('paused'));
player.addEventListener('pause', () => viewer.classList.add('paused'));
player.addEventListener('timeupdate', () => {
  if (!seeking && player.duration) seek.value = (player.currentTime / player.duration) * 1000;
  $('#vTime').textContent = `${fmt(player.currentTime)} / ${fmt(player.duration)}`;
});
let seeking = false;
seek.addEventListener('input', () => {
  seeking = true;
  if (player.duration) player.currentTime = (seek.value / 1000) * player.duration;
  poke();
});
seek.addEventListener('change', () => { seeking = false; });

// Swipen: omhoog/links = volgende, omlaag/rechts = vorige. Tikken = pauze/afspelen.
let sx = 0, sy = 0, dx = 0, dy = 0, axis = null, swiping = false, pid = null;
viewer.addEventListener('pointerdown', (e) => {
  poke();
  if (e.target.closest('.vbar, .viewer-close') || swiping) return;
  swiping = true; pid = e.pointerId; axis = null; sx = e.clientX; sy = e.clientY; dx = dy = 0;
  player.classList.remove('anim');
  viewer.setPointerCapture?.(e.pointerId);
});
viewer.addEventListener('pointermove', (e) => {
  poke();
  if (!swiping || e.pointerId !== pid) return;
  dx = e.clientX - sx; dy = e.clientY - sy;
  if (!axis && Math.hypot(dx, dy) > 12) axis = Math.abs(dy) > Math.abs(dx) ? 'y' : 'x';
  if (axis) player.style.transform = axis === 'y' ? `translateY(${dy}px)` : `translateX(${dx}px)`;
});
function endSwipe(e) {
  if (!swiping || e.pointerId !== pid) return; swiping = false;
  if (!axis) { if (e.type === 'pointerup') togglePlay(); return; }
  const d = axis === 'y' ? dy : dx;
  const size = axis === 'y' ? window.innerHeight : window.innerWidth;
  const ax = axis;
  player.classList.add('anim');
  if (Math.abs(d) > Math.min(90, size * 0.18)) {
    const dir = d < 0 ? 1 : -1, n = viewIdx + dir;
    if (n < 0 || n >= viewList.length) { bounce(); return; }
    const out = d < 0 ? -size : size;
    const tr = (v) => (ax === 'y' ? `translateY(${v}px)` : `translateX(${v}px)`);
    player.style.transform = tr(out); player.style.opacity = '0';
    setTimeout(() => {
      player.classList.remove('anim');
      player.style.transform = tr(-out);
      step(dir);
      requestAnimationFrame(() => requestAnimationFrame(() => {
        player.classList.add('anim'); player.style.transform = ''; player.style.opacity = '';
      }));
    }, 200);
  } else {
    player.style.transform = '';
  }
}
viewer.addEventListener('pointerup', endSwipe);
viewer.addEventListener('pointercancel', endSwipe);

document.addEventListener('keydown', (e) => {
  if (!isOpen()) return;
  if (e.key === 'Escape') closePlayer();
  else if (e.key === 'ArrowDown' || e.key === 'ArrowRight' || e.key === 'PageDown') { e.preventDefault(); step(1); }
  else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft' || e.key === 'PageUp') { e.preventDefault(); step(-1); }
  else if (e.key === ' ') { e.preventDefault(); togglePlay(); }
});

function closePlayer(fromHistory = false) {
  if (!isOpen()) return;
  viewer.classList.add('hidden'); viewer.classList.remove('paused');
  document.body.classList.remove('viewing');
  player.classList.remove('anim'); player.style.transform = ''; player.style.opacity = '';
  player.pause(); player.removeAttribute('src'); player.load();
  if (playURL) { URL.revokeObjectURL(playURL); playURL = null; }
  if (!fromHistory && history.state?.viewer) history.back();
}
window.addEventListener('popstate', () => closePlayer(true));
function poke() {
  viewer.classList.remove('idle'); clearTimeout(idleT);
  idleT = setTimeout(() => { if (!player.paused && !seeking) viewer.classList.add('idle'); }, 2500);
}
$('#viewerClose').onclick = () => closePlayer();

// ---------- Opties per filmpje ----------
let optItem = null;
function openOptions(it) {
  optItem = it;
  $('#optTitle').textContent = it.title || 'Zonder titel';
  $('#optNote').textContent = it.note || '';
  document.querySelectorAll('[data-move]').forEach((b) => b.classList.toggle('cur', b.dataset.move === it.cat));
  $('#optDlg').showModal();
}
$('#optClose').onclick = () => $('#optDlg').close();
document.querySelectorAll('[data-move]').forEach((b) => b.onclick = async () => {
  await move(optItem, b.dataset.move);
  document.querySelectorAll('[data-move]').forEach((x) => x.classList.toggle('cur', x.dataset.move === optItem.cat));
});
$('#optPlay').onclick = () => { $('#optDlg').close(); openPlayer(optItem); };
$('#optEdit').onclick = () => { $('#optDlg').close(); openEdit(optItem); };
$('#optDelete').onclick = async () => {
  if (!confirm('Dit filmpje verwijderen?')) return;
  const id = optItem.id; $('#optDlg').close();
  if (urls.has(id)) { URL.revokeObjectURL(urls.get(id)); urls.delete(id); }
  await del(id); await load(); toast('Verwijderd');
};

// ---------- Settings ----------
async function storageInfo() {
  if (!navigator.storage?.estimate) return;
  const { usage = 0, quota = 0 } = await navigator.storage.estimate();
  const mb = (n) => (n / 1048576).toFixed(0) + ' MB';
  $('#storageInfo').textContent = `Opslag: ${mb(usage)} gebruikt van ca. ${mb(quota)}. Alles staat alleen op dit toestel.`;
}
$('#settingsBtn').onclick = () => {
  $('#blurDefault').checked = localStorage.getItem('blur') === '1';
  $('#newPin').value = '';
  storageInfo();
  navigator.storage?.persist?.();
  $('#setDlg').showModal();
};
$('#setClose').onclick = () => $('#setDlg').close();
$('#blurDefault').onchange = (e) => { localStorage.setItem('blur', e.target.checked ? '1' : '0'); blurOn = e.target.checked; render(); };
$('#setPin').onclick = async () => {
  const p = $('#newPin').value.trim();
  if (!/^\d{4,8}$/.test(p)) return toast('Pincode moet 4–8 cijfers zijn');
  localStorage.setItem('pin', await sha(p)); $('#newPin').value = ''; toast('Pincode ingesteld');
};
$('#clearPin').onclick = () => { localStorage.removeItem('pin'); toast('Pincode verwijderd'); };
$('#wipeAll').onclick = async () => {
  if (!confirm('Echt ALLE filmpjes wissen? Dit kan niet ongedaan worden.')) return;
  await clear(); urls.forEach((u) => URL.revokeObjectURL(u)); urls.clear();
  await load(); $('#setDlg').close(); toast('Alles gewist');
};

// ---------- Export / import (delen) ----------
$('#exportBtn').onclick = async () => {
  const withFiles = $('#exportFiles').checked;
  toast('Bezig met exporteren…');
  try {
    const out = [];
    for (const it of items) {
      if (!withFiles && !it.url) continue; // alleen links zonder bestanden
      out.push({
        id: it.id, cat: it.cat, title: it.title, note: it.note, url: it.url || null,
        created: it.created, updated: it.updated, type: it.type || null,
        thumb: it.thumb ? await blobToDataURL(it.thumb) : null,
        blob: withFiles && it.blob ? await blobToDataURL(it.blob) : null,
      });
    }
    const json = JSON.stringify({ app: 'welniet', version: 1, exported: Date.now(), items: out });
    const file = new File([json], `welniet-${new Date().toISOString().slice(0, 10)}.json`, { type: 'application/json' });
    if (navigator.canShare?.({ files: [file] })) {
      try { await navigator.share({ files: [file], title: 'De gids' }); return; }
      catch (e) { if (e.name === 'AbortError') return; }
    }
    const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = file.name;
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    toast(`${out.length} filmpje(s) geëxporteerd`);
  } catch (err) { console.error(err); toast('Exporteren mislukt (te groot?)'); }
};
$('#importBtn').onclick = () => $('#importInput').click();
$('#importInput').onchange = async () => {
  const f = $('#importInput').files[0]; $('#importInput').value = '';
  if (!f) return;
  try {
    const data = JSON.parse(await f.text());
    if (data.app !== 'welniet' || !Array.isArray(data.items)) throw new Error('Geen geldig bestand');
    let n = 0;
    for (const x of data.items) {
      if (!CATS[x.cat]) continue;
      const it = { id: String(x.id || uid()), cat: x.cat, title: String(x.title || ''), note: String(x.note || ''),
        created: x.created || Date.now(), updated: x.updated || Date.now() };
      if (x.url && /^https?:\/\//i.test(x.url)) it.url = x.url;
      if (x.blob) { it.blob = await dataURLToBlob(x.blob); it.type = x.type; }
      if (!it.url && !it.blob) continue;
      if (x.thumb) it.thumb = await dataURLToBlob(x.thumb);
      await put(it); n++;
    }
    await load(); $('#setDlg').close(); toast(`${n} filmpje(s) geïmporteerd`);
  } catch (err) { console.error(err); toast('Importeren mislukt: ' + err.message); }
};

// ---------- Lock ----------
async function unlockFlow() {
  const pin = localStorage.getItem('pin');
  if (!pin) return;
  $('#lock').classList.remove('hidden');
  $('#pinInput').value = ''; setTimeout(() => $('#pinInput').focus(), 50);
  return new Promise((res) => {
    const tryIt = async () => {
      if (await sha($('#pinInput').value) === pin) { $('#lock').classList.add('hidden'); res(); }
      else { $('#lockMsg').textContent = 'Onjuiste pincode'; $('#pinInput').value = ''; }
    };
    $('#pinBtn').onclick = tryIt;
    $('#pinInput').onkeydown = (e) => { if (e.key === 'Enter') tryIt(); };
  });
}
// Opnieuw vergrendelen als de app naar de achtergrond gaat
document.addEventListener('visibilitychange', () => {
  if (document.hidden && localStorage.getItem('pin')) {
    closePlayer(); if ($('#optDlg').open) $('#optDlg').close();
    unlockFlow();
  }
});

// ---------- Start ----------
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
function coverFlow() {
  return new Promise((res) => {
    const c = $('#cover');
    c.onclick = () => { c.classList.add('hidden'); res(); };
  });
}
coverFlow().then(unlockFlow).then(load);
