'use strict';
/* De gids — gedeelde lijst in Supabase, alleen voor ingelogde accounts op de lijst. */

// ---------- Supabase ----------
// De anon key is openbaar (net als in FitnessApp) en geeft zelf geen toegang: de database
// laat alleen accounts uit toegestane_gebruikers toe (zie supabase/gids-opzetten.sql).
const SUPABASE_URL = 'https://kegpsbtlfnqxrwiaeovc.supabase.co';
const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImtlZ3BzYnRsZm5xeHJ3aWFlb3ZjIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzY1MjY0MzEsImV4cCI6MjA5MjEwMjQzMX0.fIPhKYNaA8B1if5l3iPE7eXzSyR5gdO9c8GHtNOA6co';
const TABLE = 'gids_items', BUCKET = 'gids';
const MAX_BYTES = 50 * 1024 * 1024; // limiet gratis abonnement
const MB = (n) => (n / 1048576).toFixed(1).replace('.', ',') + ' MB';
const CATS = { wel: 'Mag wel', misschien: 'Misschien', niet: 'Mag niet' };
const $ = (s) => document.querySelector(s);

// Oude sleutels uit de versie met persoonlijke links opruimen
localStorage.removeItem('gids-key'); localStorage.removeItem('gidsKey');
if (/(?:^#|&)k=/.test(location.hash)) history.replaceState(null, '', location.pathname + location.search);

const sb = window.supabase ? window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  // Eigen opslagsleutel: andere apps op dit adres gebruiken de standaardnaam.
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, storageKey: 'gids-auth' },
}) : null;

// ---------- State ----------
let items = [];
let started = false;
let current = localStorage.getItem('gids-cat') || 'wel';
let blurOn = localStorage.getItem('gids-blur') === '1';
let editing = null; // item being edited, or null for new

// ---------- Helpers ----------
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const now = () => Date.now();
const pathFor = (id) => 'items/' + String(id).replace(/[^A-Za-z0-9_-]/g, '_');
function toast(msg, ms = 2200) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.remove('show'), ms);
}
function fail(what, err) {
  console.error(what, err);
  toast(`${what}: ${err?.message || err || 'onbekende fout'}`, 4000);
}
function blobToDataURL(b) {
  return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(b); });
}
async function dataURLToBlob(u) { return (await fetch(u)).blob(); }

// Miniatuur (JPEG data-URL, 360 px breed) uit een videobron
function makeThumb(src) {
  return new Promise((resolve) => {
    const v = document.createElement('video');
    v.muted = true; v.playsInline = true; v.preload = 'metadata'; v.crossOrigin = 'anonymous';
    let done = false;
    const finish = (d) => { if (!done) { done = true; v.removeAttribute('src'); v.load(); resolve(d); } };
    setTimeout(() => finish(null), 8000);
    v.onloadedmetadata = () => { v.currentTime = Math.min(2, (v.duration || 2) * 0.25); };
    v.onseeked = () => {
      try { finish(drawThumb(v, v.videoWidth, v.videoHeight)); } catch { finish(null); }
    };
    v.onerror = () => finish(null);
    v.src = src;
  });
}
function drawThumb(source, sw, sh) {
  const w = 360, h = Math.round(w * (sh / sw || 9 / 16));
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  c.getContext('2d').drawImage(source, 0, 0, w, h);
  return c.toDataURL('image/jpeg', 0.72);
}
// Bestaande miniatuur (bijv. 480 px uit een oude export) verkleinen naar 360 px
function resizeThumb(dataURL) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => { try { resolve(drawThumb(img, img.naturalWidth, img.naturalHeight)); } catch { resolve(dataURL); } };
    img.onerror = () => resolve(null);
    img.src = dataURL;
  });
}

// ---------- Database ----------
async function load() {
  const { data, error } = await sb.from(TABLE).select('*').order('updated', { ascending: false });
  if (error) { fail('Laden mislukt', error); return false; }
  items = data || [];
  render();
  return true;
}
async function upsertRow(row) {
  const { error } = await sb.from(TABLE).upsert(row, { onConflict: 'id' });
  if (error) throw error;
}
async function uploadFile(path, blob, type) {
  if (blob.size > MAX_BYTES) throw new Error(`bestand is ${MB(blob.size)}, maximaal 50 MB`);
  const { error } = await sb.storage.from(BUCKET).upload(path, blob, { contentType: type || blob.type || 'video/mp4', upsert: true });
  if (error) throw error;
}
async function downloadFile(path) {
  const { data, error } = await sb.storage.from(BUCKET).download(path);
  if (error) throw error;
  return data;
}

// ---------- Render ----------
function render() {
  $('#catTitle').textContent = CATS[current].replace('Mag ', '').replace(/^./, (c) => c.toUpperCase());
  $('#catTitle').dataset.cat = current;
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
    if (typeof it.thumb === 'string' && it.thumb.startsWith('data:image/')) {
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

async function move(it, cat) {
  if (it.cat === cat) return;
  const old = { cat: it.cat, updated: it.updated };
  it.cat = cat; it.updated = now(); render();
  const { error } = await sb.from(TABLE).update({ cat: it.cat, updated: it.updated }).eq('id', it.id);
  if (error) { Object.assign(it, old); render(); return fail('Verplaatsen mislukt', error); }
  toast('Verplaatst naar ' + CATS[cat]);
}

// ---------- Tabs ----------
// ---------- Schermen: keuzescherm (3 knoppen) en categoriescherm ----------
function showMenu() {
  $('#list').classList.add('hidden'); $('#menu').classList.remove('hidden'); window.scrollTo(0, 0);
}
function openCat(cat) {
  current = cat; localStorage.setItem('gids-cat', cat);
  $('#menu').classList.add('hidden'); $('#list').classList.remove('hidden'); window.scrollTo(0, 0);
  render();
  history.pushState({ cat }, '');
}
document.querySelectorAll('.menu-btns .tab').forEach((t) => t.onclick = () => openCat(t.dataset.cat));
$('#backBtn').onclick = () => (history.state?.cat ? history.back() : showMenu());
$('#blurBtn').onclick = () => { blurOn = !blurOn; render(); };

// ---------- Toevoegen / bewerken ----------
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
  const fs = [...$('#fileInput').files];
  const multi = fs.length > 1;
  const big = fs.filter((f) => f.size > MAX_BYTES).length;
  $('#titleField').classList.toggle('hidden', multi);
  $('#fileCount').textContent = (multi ? `${fs.length} filmpjes gekozen — de bestandsnamen worden de titels. ` : '')
    + (big ? `${big} bestand(en) groter dan 50 MB worden overgeslagen.` : '');
  if (fs.length === 1 && !$('#titleInput').value) $('#titleInput').value = baseName(fs[0].name);
};

$('#editForm').onsubmit = async (e) => {
  e.preventDefault();
  const cat = document.querySelector('input[name=cat]:checked').value;
  const title = $('#titleInput').value.trim(), note = $('#noteInput').value.trim();
  const btn = $('#editSave'); btn.disabled = true;
  try {
    if (editing) {
      const patch = { cat, title, note, updated: now() };
      if (editing.url) patch.url = $('#urlInput').value.trim() || editing.url;
      const { error } = await sb.from(TABLE).update(patch).eq('id', editing.id);
      if (error) throw error;
      toast('Opgeslagen');
    } else {
      const src = document.querySelector('input[name=src]:checked').value;
      if (src === 'file') {
        const fs = [...$('#fileInput').files];
        if (!fs.length) { toast('Kies eerst een videobestand'); return; }
        let i = 0, ok = 0;
        const skipped = [];
        for (const f of fs) {
          i++;
          if (f.size > MAX_BYTES) { skipped.push(`${f.name} (${MB(f.size)})`); continue; }
          btn.textContent = fs.length > 1 ? `Uploaden ${i}/${fs.length}…` : 'Uploaden…';
          const id = uid(), path = pathFor(id), t = now();
          const u = URL.createObjectURL(f);
          const thumb = await makeThumb(u); URL.revokeObjectURL(u);
          await uploadFile(path, f, f.type);
          try {
            await upsertRow({ id, cat, note, path, type: f.type || null, thumb, created: t, updated: t + i,
              title: fs.length > 1 ? baseName(f.name) : (title || baseName(f.name)) });
          } catch (err) {
            await sb.storage.from(BUCKET).remove([path]); throw err;
          }
          ok++;
        }
        if (skipped.length) toast(`${ok} opgeslagen. Overgeslagen (groter dan 50 MB): ${skipped.join(', ')}`, 6000);
        else if (ok > 1) toast(`${ok} filmpjes opgeslagen in ${CATS[cat]}`);
        else toast('Opgeslagen');
      } else {
        const url = $('#urlInput').value.trim();
        if (!/^https?:\/\//i.test(url)) { toast('Vul een geldige link in'); return; }
        const t = now();
        await upsertRow({ id: uid(), cat, title, note, url, thumb: await makeThumb(url), created: t, updated: t });
        toast('Opgeslagen');
      }
      current = cat; localStorage.setItem('gids-cat', cat);
    }
    $('#editDlg').close();
    await load();
  } catch (err) {
    fail('Opslaan mislukt', err);
    await load();
  } finally { btn.disabled = false; btn.textContent = 'Opslaan'; }
};

// ---------- Video's ophalen (met kleine cache voor vlot swipen) ----------
const videoCache = new Map(); // id -> object-URL (maximaal 3)
async function videoURL(it) {
  if (!it.path) return it.url;
  if (videoCache.has(it.id)) {
    const u = videoCache.get(it.id); videoCache.delete(it.id); videoCache.set(it.id, u); return u;
  }
  const u = URL.createObjectURL(await downloadFile(it.path));
  videoCache.set(it.id, u);
  while (videoCache.size > 3) {
    const [oldId, oldU] = videoCache.entries().next().value;
    if (player.src === oldU) break;
    URL.revokeObjectURL(oldU); videoCache.delete(oldId);
  }
  return u;
}
function clearVideoCache() { videoCache.forEach((u) => URL.revokeObjectURL(u)); videoCache.clear(); }

// ---------- Player (schermvullend, eigen bediening) ----------
let idleT = null, loadToken = 0;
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
  const token = ++loadToken;
  player.pause(); player.removeAttribute('src');
  seek.value = 0; $('#vTime').textContent = '0:00';
  $('#viewerPos').textContent = viewList.length > 1 ? `${viewIdx + 1} / ${viewList.length}` : '';
  poke();
  const slow = setTimeout(() => { if (token === loadToken) viewer.classList.add('loading'); }, 150);
  try {
    const src = await videoURL(it);
    if (token !== loadToken || !isOpen()) return;
    player.src = src;
    player.play().catch(() => {});
    // Volgende alvast ophalen
    const next = viewList[viewIdx + 1];
    if (next?.path) videoURL(next).catch(() => {});
  } catch (err) {
    if (token === loadToken) fail('Filmpje laden mislukt', err);
  } finally {
    clearTimeout(slow);
    if (token === loadToken) viewer.classList.remove('loading');
  }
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
  loadToken++;
  viewer.classList.add('hidden'); viewer.classList.remove('paused', 'loading');
  document.body.classList.remove('viewing');
  player.classList.remove('anim'); player.style.transform = ''; player.style.opacity = '';
  player.pause(); player.removeAttribute('src'); player.load();
  if (!fromHistory && history.state?.viewer) history.back();
}
window.addEventListener('popstate', () => closePlayer(true));
// Terug vanaf het categoriescherm (terugknop of terugveeg van Android) = keuzescherm
window.addEventListener('popstate', () => { if (started && !isOpen() && !history.state?.cat) showMenu(); });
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
  if (!confirm('Dit filmpje verwijderen? Ook voor de anderen.')) return;
  const it = optItem; $('#optDlg').close();
  const { error } = await sb.from(TABLE).delete().eq('id', it.id);
  if (error) return fail('Verwijderen mislukt', error);
  if (it.path) await sb.storage.from(BUCKET).remove([it.path]); // bijbehorend bestand opruimen
  if (videoCache.has(it.id)) { URL.revokeObjectURL(videoCache.get(it.id)); videoCache.delete(it.id); }
  await load(); toast('Verwijderd');
};

// ---------- Instellingen ----------
$('#settingsBtn').onclick = () => {
  $('#blurDefault').checked = localStorage.getItem('gids-blur') === '1';
  $('#setDlg').showModal();
};
$('#menuSettingsBtn').onclick = () => $('#settingsBtn').onclick();
$('#setClose').onclick = () => $('#setDlg').close();
$('#blurDefault').onchange = (e) => { localStorage.setItem('gids-blur', e.target.checked ? '1' : '0'); blurOn = e.target.checked; render(); };

// Alles wissen: alle bestanden in de bucket en alle rijen
async function listAllFiles() {
  const out = [];
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await sb.storage.from(BUCKET).list('items', { limit: 1000, offset });
    if (error) throw error;
    out.push(...data.filter((f) => f.id).map((f) => 'items/' + f.name));
    if (data.length < 1000) return out;
  }
}
$('#wipeAll').onclick = async () => {
  if (!confirm('Echt ALLE filmpjes wissen, voor iedereen? Dit kan niet ongedaan worden.')) return;
  const btn = $('#wipeAll'); btn.disabled = true;
  try {
    const paths = [...new Set([...items.filter((i) => i.path).map((i) => i.path), ...await listAllFiles()])];
    for (let i = 0; i < paths.length; i += 100) {
      btn.textContent = `Wissen ${Math.min(i + 100, paths.length)}/${paths.length}…`;
      const { error } = await sb.storage.from(BUCKET).remove(paths.slice(i, i + 100));
      if (error) throw error;
    }
    const { error } = await sb.from(TABLE).delete().neq('id', '');
    if (error) throw error;
    clearVideoCache();
    $('#setDlg').close(); toast('Alles gewist');
  } catch (err) { fail('Wissen mislukt', err); }
  finally { btn.disabled = false; btn.textContent = 'Alles wissen'; await load(); }
};

// Back-up maken: zelfde JSON-formaat als de oude export
$('#backupBtn').onclick = async () => {
  const withFiles = $('#backupFiles').checked;
  const btn = $('#backupBtn'); btn.disabled = true;
  try {
    const out = [];
    let i = 0;
    for (const it of items) {
      i++;
      if (!withFiles && !it.url) continue; // zonder bestanden: alleen links
      btn.textContent = `Back-up ${i}/${items.length}…`;
      out.push({
        id: it.id, cat: it.cat, title: it.title, note: it.note, url: it.url || null,
        created: it.created, updated: it.updated, type: it.type || null, thumb: it.thumb || null,
        blob: withFiles && it.path ? await blobToDataURL(await downloadFile(it.path)) : null,
      });
    }
    const json = JSON.stringify({ app: 'welniet', version: 1, exported: now(), items: out });
    const file = new File([json], `de-gids-${new Date().toISOString().slice(0, 10)}.json`, { type: 'application/json' });
    if (navigator.canShare?.({ files: [file] })) {
      try { await navigator.share({ files: [file], title: 'De gids' }); return; }
      catch (e) { if (e.name === 'AbortError') return; }
    }
    const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = file.name;
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    toast(`Back-up van ${out.length} filmpje(s) gemaakt`);
  } catch (err) { fail('Back-up mislukt', err); }
  finally { btn.disabled = false; btn.textContent = 'Back-up maken'; }
};

// Importeren / overzetten: oude JSON-export naar Supabase (upsert op id, dus geen dubbele)
$('#importBtn').onclick = () => $('#importInput').click();
$('#importInput').onchange = async () => {
  const f = $('#importInput').files[0]; $('#importInput').value = '';
  if (!f) return;
  const btn = $('#importBtn'); btn.disabled = true;
  let ok = 0;
  const skipped = [];
  try {
    btn.textContent = 'Bestand lezen…';
    const data = JSON.parse(await f.text());
    if (data.app !== 'welniet' || !Array.isArray(data.items)) throw new Error('geen geldig exportbestand');
    const list = data.items;
    for (let i = 0; i < list.length; i++) {
      const x = list[i] || {};
      const label = String(x.title || x.id || `nr. ${i + 1}`);
      const msg = `Overzetten ${i + 1}/${list.length}…`;
      btn.textContent = msg; toast(msg, 60000);
      try {
        if (!CATS[x.cat]) throw new Error('onbekende categorie');
        const id = String(x.id || uid());
        const t = now();
        const row = { id, cat: x.cat, title: String(x.title || ''), note: String(x.note || ''),
          created: Number(x.created) || t, updated: Number(x.updated) || t,
          url: null, path: null, type: x.type ? String(x.type) : null, thumb: null };
        if (typeof x.url === 'string' && /^https?:\/\//i.test(x.url)) row.url = x.url;
        if (typeof x.thumb === 'string' && x.thumb.startsWith('data:image/')) row.thumb = await resizeThumb(x.thumb);
        if (typeof x.blob === 'string' && x.blob.startsWith('data:')) {
          const blob = await dataURLToBlob(x.blob);
          if (blob.size > MAX_BYTES) { skipped.push(`${label} (${MB(blob.size)})`); continue; }
          row.path = pathFor(id);
          row.type = row.type || blob.type || null;
          await uploadFile(row.path, blob, row.type);
        }
        if (!row.url && !row.path) { skipped.push(`${label} (geen video)`); continue; }
        await upsertRow(row);
        ok++;
      } catch (err) {
        console.error(err); skipped.push(`${label} (${err.message || err})`);
      }
    }
    $('#setDlg').close();
    toast(`${ok} filmpje(s) overgezet.` + (skipped.length ? ` Overgeslagen: ${skipped.join(', ')}` : ''), skipped.length ? 9000 : 3000);
  } catch (err) { fail('Importeren mislukt', err); }
  finally { btn.disabled = false; btn.textContent = 'Importeren / overzetten'; await load(); }
};

// Lijst verversen als de app weer zichtbaar wordt (wat hebben anderen veranderd?)
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && started) load();
});

// ---------- Start ----------
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});

function showGate(msg = 'Kan geen verbinding maken. Controleer je internet en probeer opnieuw.') {
  $('#gateMsg').textContent = msg;
  $('#gate').classList.remove('hidden');
}
function showLogin(msg = '') {
  $('#loginMsg').textContent = msg;
  $('#login').classList.remove('hidden');
}
// Alles van het scherm en uit het geheugen halen na uitloggen of een verlopen sessie
function lockApp() {
  started = false;
  closePlayer(true);
  document.querySelectorAll('dialog[open]').forEach((d) => d.close());
  items = []; render(); clearVideoCache();
  $('#menu').classList.add('hidden'); $('#list').classList.add('hidden'); $('#gate').classList.add('hidden');
  showLogin();
}

async function enter() {
  $('#gate').classList.add('hidden'); $('#login').classList.add('hidden');
  if (!sb) return showGate('Kan de verbinding niet opzetten. Controleer je internet en probeer opnieuw.');
  if (!navigator.onLine) return showGate();
  const { data: { session }, error } = await sb.auth.getSession();
  if (!session) return error?.name === 'AuthRetryableFetchError' ? showGate() : showLogin();
  // Zonder deze controle ziet een account dat niet op de lijst staat alleen een lege app.
  const { data: allowed, error: checkError } = await sb.rpc('is_toegestaan');
  if (checkError) return showGate();
  if (allowed !== true) {
    await sb.auth.signOut({ scope: 'local' });
    return showLogin('Dit account heeft geen toegang tot De gids.');
  }
  if (!await load()) return showGate();
  $('#accountMail').textContent = session.user.email || '';
  started = true; showMenu();
}

$('#loginForm').onsubmit = async (e) => {
  e.preventDefault();
  const btn = $('#loginBtn'); btn.disabled = true; btn.textContent = 'Inloggen…';
  $('#loginMsg').textContent = '';
  try {
    const { error } = await sb.auth.signInWithPassword({ email: $('#loginEmail').value.trim(), password: $('#loginPassword').value });
    if (error) {
      $('#loginMsg').textContent = error.code === 'invalid_credentials' ? 'E-mailadres of wachtwoord klopt niet.'
        : error.status === 429 ? 'Te veel pogingen. Wacht even en probeer opnieuw.'
        : 'Inloggen lukt nu niet. Controleer je internet en probeer opnieuw.';
      return;
    }
    $('#loginPassword').value = '';
    await enter();
  } finally { btn.disabled = false; btn.textContent = 'Inloggen'; }
};
// 'local': alleen De gids op dit apparaat; andere apps en apparaten blijven ingelogd.
$('#logoutBtn').onclick = () => sb.auth.signOut({ scope: 'local' });
sb?.auth.onAuthStateChange((event) => { if (event === 'SIGNED_OUT') lockApp(); });
$('#gateRetry').onclick = () => (window.supabase ? enter() : location.reload());
$('#cover').onclick = () => { $('#cover').classList.add('hidden'); enter(); };
