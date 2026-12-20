'use strict';
/* De gids — gedeelde lijst in Supabase. Toegang via een persoonlijke link (#k=sleutel). */

const CATS = { wel: 'Mag wel', misschien: 'Misschien', niet: 'Mag niet' };
const $ = (s) => document.querySelector(s);

// ---------- Supabase ----------
const SB_URL = 'https://kegpsbtlfnqxrwiaeovc.supabase.co';
const SB_ANON = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImtlZ3BzYnRsZm5xeHJ3aWFlb3ZjIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzY1MjY0MzEsImV4cCI6MjA5MjEwMjQzMX0.fIPhKYNaA8B1if5l3iPE7eXzSyR5gdO9c8GHtNOA6co';
const TABLE = 'gids_items', BUCKET = 'gids';

// Sleutel uit de link halen en onthouden (zodat de app ook vanaf het beginscherm werkt)
let gidsKey = new URLSearchParams(location.hash.slice(1)).get('k');
if (gidsKey) {
  localStorage.setItem('gidsKey', gidsKey);
  history.replaceState(null, '', location.pathname + location.search);
} else gidsKey = localStorage.getItem('gidsKey');

const sb = gidsKey ? supabase.createClient(SB_URL, SB_ANON, {
  auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  global: { headers: { 'x-gids-key': gidsKey } },
}) : null;
let role = null; // 'owner' | 'viewer' | null
const isOwner = () => role === 'owner';

async function whoami() {
  if (!sb) return null;
  const { data, error } = await sb.rpc('gids_role');
  if (error) throw error;
  return data || null;
}
async function getAll() {
  const { data, error } = await sb.from(TABLE).select('*');
  if (error) throw error;
  return data;
}
async function insertItem(it, file) {
  if (file) {
    const path = it.id;
    const { error: e1 } = await sb.storage.from(BUCKET).upload(path, file, { upsert: true, contentType: it.type || file.type || 'video/mp4' });
    if (e1) throw e1;
    it.path = path;
  }
  const { error } = await sb.from(TABLE).upsert(rowOf(it));
  if (error) throw error;
}
async function updateItem(it) {
  const patch = isOwner() ? rowOf(it) : { cat: it.cat, updated: it.updated };
  const { error } = await sb.from(TABLE).update(patch).eq('id', it.id);
  if (error) throw error;
}
async function deleteItem(it) {
  if (it.path) { const { error } = await sb.storage.from(BUCKET).remove([it.path]); if (error) throw error; }
  const { error } = await sb.from(TABLE).delete().eq('id', it.id);
  if (error) throw error;
}
const rowOf = (it) => ({ id: it.id, cat: it.cat, title: it.title || '', note: it.note || '', url: it.url || null,
  path: it.path || null, type: it.type || null, thumb: it.thumb || null, created: it.created, updated: it.updated });

// Videobestanden ophalen (met sleutel) en in het geheugen bewaren
const blobs = new Map();
async function getBlob(it) {
  if (!blobs.has(it.id)) {
    const { data, error } = await sb.storage.from(BUCKET).download(it.path);
    if (error) throw error;
    blobs.set(it.id, data);
  }
  return blobs.get(it.id);
}

// ---------- State ----------
let items = [];
let current = localStorage.getItem('cat') || 'wel';
let blurOn = localStorage.getItem('blur') === '1';
let editing = null;   // item being edited, or null for new


// ---------- Helpers ----------
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.remove('show'), 2200);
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
        const w = 360, h = Math.round(w * (v.videoHeight / v.videoWidth || 9 / 16));
        const c = document.createElement('canvas'); c.width = w; c.height = h;
        c.getContext('2d').drawImage(v, 0, 0, w, h);
        finish(c.toDataURL('image/jpeg', 0.7));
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
      const img = document.createElement('img'); img.src = it.thumb; img.alt = ''; thumb.append(img);
    } else {
      const ph = document.createElement('span'); ph.className = 'ph'; ph.textContent = it.url ? '🔗' : '🎬'; thumb.append(ph);
    }
    const pi = document.createElement('span'); pi.className = 'play-ico'; pi.textContent = '▶'; thumb.append(pi);
    const meta = document.createElement('div'); meta.className = 'meta';
    const t = document.createElement('div'); t.className = 't'; t.textContent = it.title || 'Zonder titel';
    const n = document.createElement('div'); n.className = 'n'; n.textContent = it.note || '';
    meta.append(t, n);
    const more = document.createElement('button'); more.className = 'more'; more.textContent = '⋯';
    more.title = 'Opties';
    more.onclick = (e) => { e.stopPropagation(); openOptions(it); };
    card.append(more, thumb, meta);
    card.onclick = () => openPlayer(it);
    grid.append(card);
  }
}

function catList(cat) { return items.filter((i) => i.cat === cat).sort((a, b) => b.updated - a.updated); }

async function load() {
  try { items = await getAll(); render(); }
  catch (err) { console.error(err); toast('Laden mislukt: ' + err.message); }
}

async function move(it, cat) {
  if (it.cat === cat) return;
  const prev = it.cat;
  it.cat = cat; it.updated = Date.now(); render();
  try { await updateItem(it); toast('Verplaatst naar ' + CATS[cat]); }
  catch (err) { console.error(err); it.cat = prev; render(); toast('Verplaatsen mislukt: ' + err.message); }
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
      await updateItem(editing);
    } else {
      const src = document.querySelector('input[name=src]:checked').value;
      if (src === 'file') {
        const fs = [...$('#fileInput').files];
        if (!fs.length) { toast('Kies eerst een videobestand'); return; }
        let i = 0;
        for (const f of fs) {
          i++; btn.textContent = fs.length > 1 ? `Opslaan ${i}/${fs.length}…` : 'Opslaan…';
          const now = Date.now();
          if (f.size > 50 * 1048576) { toast(`${f.name} is groter dan 50 MB en is overgeslagen`); continue; }
          const it = { id: uid(), cat, note, created: now, updated: now + i,
            title: fs.length > 1 ? baseName(f.name) : (title || baseName(f.name)), type: f.type };
          const u = URL.createObjectURL(f);
          it.thumb = await makeThumb(u); URL.revokeObjectURL(u);
          await insertItem(it, f);
          blobs.set(it.id, f);
        }
        if (fs.length > 1) toast(`${fs.length} filmpjes opgeslagen in ${CATS[cat]}`);
      } else {
        const url = $('#urlInput').value.trim();
        if (!/^https?:\/\//i.test(url)) { toast('Vul een geldige link in'); return; }
        const it = { id: uid(), cat, title, note, created: Date.now(), updated: Date.now(), url };
        it.thumb = await makeThumb(url);
        await insertItem(it);
      }
      current = cat; localStorage.setItem('cat', cat);
    }
    $('#editDlg').close();
    await load();
    if (!document.querySelector('#toast.show')) toast('Opgeslagen');
  } catch (err) {
    console.error(err); toast('Opslaan mislukt: ' + err.message);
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
async function showVideo() {
  const it = viewList[viewIdx];
  if (playURL) { URL.revokeObjectURL(playURL); playURL = null; }
  seek.value = 0; $('#vTime').textContent = '0:00';
  player.removeAttribute('src');
  if (it.path) {
    $('#vTime').textContent = 'Laden…';
    try {
      const b = await getBlob(it);
      if (viewList[viewIdx] !== it || !isOpen()) return; // intussen weggeveegd of gesloten
      playURL = URL.createObjectURL(b); player.src = playURL;
    } catch (err) { console.error(err); toast('Filmpje laden mislukt'); return; }
  } else player.src = it.url;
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
  const it = optItem; $('#optDlg').close();
  try { await deleteItem(it); blobs.delete(it.id); await load(); toast('Verwijderd'); }
  catch (err) { console.error(err); toast('Verwijderen mislukt: ' + err.message); }
};

// ---------- Settings ----------
$('#settingsBtn').onclick = () => {
  $('#blurDefault').checked = localStorage.getItem('blur') === '1';
  $('#setDlg').showModal();
};
$('#setClose').onclick = () => $('#setDlg').close();
$('#blurDefault').onchange = (e) => { localStorage.setItem('blur', e.target.checked ? '1' : '0'); blurOn = e.target.checked; render(); };
$('#wipeAll').onclick = async () => {
  if (!confirm('Echt ALLE filmpjes wissen? Dit kan niet ongedaan worden.')) return;
  try {
    const paths = items.map((i) => i.path).filter(Boolean);
    if (paths.length) { const { error } = await sb.storage.from(BUCKET).remove(paths); if (error) throw error; }
    const { error } = await sb.from(TABLE).delete().neq('id', '');
    if (error) throw error;
    blobs.clear(); await load(); $('#setDlg').close(); toast('Alles gewist');
  } catch (err) { console.error(err); toast('Wissen mislukt: ' + err.message); }
};

// ---------- Export (back-up) / import (overzetten) ----------
$('#exportBtn').onclick = async () => {
  const withFiles = $('#exportFiles').checked;
  toast('Bezig met exporteren…');
  try {
    const out = [];
    for (const it of items) {
      if (!withFiles && !it.url) continue; // alleen links zonder bestanden
      out.push({
        id: it.id, cat: it.cat, title: it.title, note: it.note, url: it.url || null,
        created: it.created, updated: it.updated, type: it.type || null, thumb: it.thumb || null,
        blob: withFiles && it.path ? await blobToDataURL(await getBlob(it)) : null,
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
  } catch (err) { console.error(err); toast('Exporteren mislukt: ' + err.message); }
};
$('#importBtn').onclick = () => $('#importInput').click();
$('#importInput').onchange = async () => {
  const f = $('#importInput').files[0]; $('#importInput').value = '';
  if (!f) return;
  const btn = $('#importBtn'); btn.disabled = true;
  try {
    const data = JSON.parse(await f.text());
    if (data.app !== 'welniet' || !Array.isArray(data.items)) throw new Error('Geen geldig bestand');
    let n = 0, skipped = 0;
    const list = data.items.filter((x) => CATS[x.cat]);
    for (const x of list) {
      btn.textContent = `Overzetten ${n + skipped + 1}/${list.length}…`;
      const it = { id: String(x.id || uid()), cat: x.cat, title: String(x.title || ''), note: String(x.note || ''),
        created: x.created || Date.now(), updated: x.updated || Date.now() };
      if (x.url && /^https?:\/\//i.test(x.url)) it.url = x.url;
      let blob = null;
      if (x.blob) { blob = await dataURLToBlob(x.blob); it.type = x.type || blob.type; }
      if (!it.url && !blob) { skipped++; continue; }
      if (blob && blob.size > 50 * 1048576) { skipped++; continue; }
      if (x.thumb) it.thumb = typeof x.thumb === 'string' && x.thumb.startsWith('data:image') ? x.thumb : null;
      await insertItem(it, blob);
      if (blob) blobs.set(it.id, blob);
      n++;
    }
    await load(); $('#setDlg').close();
    toast(`${n} filmpje(s) overgezet` + (skipped ? `, ${skipped} overgeslagen` : ''));
  } catch (err) { console.error(err); toast('Importeren mislukt: ' + err.message); }
  finally { btn.disabled = false; btn.textContent = 'Importeren / overzetten'; }
};

// Lijst verversen als je terugkomt in de app (zodat je ziet wat de ander verplaatst heeft)
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && role && !isOpen()) load();
});

// ---------- Start ----------
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
function coverFlow() {
  return new Promise((res) => {
    const c = $('#cover');
    c.onclick = () => { c.classList.add('hidden'); res(); };
  });
}
async function access() {
  try { role = await whoami(); } catch (err) { console.error(err); role = null; }
  document.body.classList.toggle('viewer-mode', role !== 'owner');
  if (!role) { $('#nokey').classList.remove('hidden'); return false; }
  return true;
}
coverFlow().then(access).then((ok) => { if (ok) load(); });
