'use strict';
/* ================= Utilitaires ================= */
const $ = (s, r = document) => r.querySelector(s);
function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k in el) el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat()) {
    if (c == null || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const norm = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/œ/g, 'oe').replace(/æ/g, 'ae').trim().replace(/\s+/g, ' ');
const fmtQty = q => (q == null || q === '') ? '' : String(Math.round(q * 1000) / 1000).replace('.', ',');
const ABBR = new Set(['g', 'kg', 'mg', 'ml', 'cl', 'dl', 'l', 'L']);
function qtyLabel(it) {
  const q = fmtQty(it.qty), u = it.unit || '';
  if (!q && !u) return '';
  if (!u) return q;
  if (!q) return u;
  let unit = u;
  if (it.qty > 1 && !ABBR.has(u) && !/[sx]$/.test(u.split(' ')[0])) unit = u.replace(/^(\S+)/, '$1s');
  return q + ' ' + unit;
}

/* ================= Stockage (IndexedDB) ================= */
const DB = {
  db: null,
  open() {
    return new Promise((res, rej) => {
      const r = indexedDB.open('courses-app', 1);
      r.onupgradeneeded = () => { r.result.createObjectStore('kv'); r.result.createObjectStore('photos'); };
      r.onsuccess = () => { this.db = r.result; res(); };
      r.onerror = () => rej(r.error);
    });
  },
  tx(store, mode, fn) {
    return new Promise((res, rej) => {
      const t = this.db.transaction(store, mode);
      const r = fn(t.objectStore(store));
      t.oncomplete = () => res(r && r.result);
      t.onerror = () => rej(t.error);
      t.onabort = () => rej(t.error);
    });
  },
  get(st, k) { return this.tx(st, 'readonly', s => s.get(k)); },
  put(st, k, v) { return this.tx(st, 'readwrite', s => s.put(v, k)); },
  del(st, k) { return this.tx(st, 'readwrite', s => s.delete(k)); },
  keys(st) { return this.tx(st, 'readonly', s => s.getAllKeys()); },
  clear(st) { return this.tx(st, 'readwrite', s => s.clear()); }
};

/* ================= État ================= */
const DEFAULT_AISLES = [
  ['fl', '🥕', 'Fruits et légumes'], ['boul', '🥖', 'Boulangerie'], ['bouch', '🥩', 'Boucherie'],
  ['pois', '🐟', 'Poissonnerie'], ['frais', '🥓', 'Frais et traiteur'], ['lait', '🧀', 'Produits laitiers'],
  ['surg', '🧊', 'Surgelés'], ['epsal', '🥫', 'Épicerie salée'], ['epsuc', '🍪', 'Épicerie sucrée'],
  ['boiss', '🧃', 'Boissons'], ['cave', '🍷', 'Vins et alcools'], ['hyg', '🧴', 'Hygiène et beauté'],
  ['prep', '🍱', 'Plats préparés'], ['maisonf', '🍲', 'Plats faits maison'], ['entr', '🧽', 'Entretien'], ['bebe', '🍼', 'Bébé'], ['anim', '🐾', 'Animaux'], ['maison', '🏠', 'Maison'],
  ['autre', '📦', 'Autre']
].map(([id, icon, name]) => ({ id, icon, name }));
const DEFAULT_UNITS = ['pièce', 'g', 'kg', 'ml', 'cl', 'L', 'bouteille', 'pack', 'sachet', 'boîte', 'barquette', 'paquet', 'pot', 'tranche', 'botte', 'lot', 'rouleau'];
const SORTS = ['alpha', 'aisle', 'added'];
const MAX_PHOTOS = 3;
const APP_VERSION = 9; // à garder identique au numéro de VERSION dans sw.js

// Migrations appliquées une seule fois aux appareils déjà installés.
const MIGRATIONS = [
  st => { // v2 : rayons « Plats préparés » et « Plats faits maison »
    for (const id of ['prep', 'maisonf']) {
      const a = DEFAULT_AISLES.find(x => x.id === id);
      if (st.aisles.some(x => x.id === id || norm(x.name) === norm(a.name))) continue;
      const i = st.aisles.findIndex(x => x.id === 'entr' || x.id === 'autre');
      st.aisles.splice(i < 0 ? st.aisles.length : i, 0, { ...a });
    }
  }
];
function migrate() {
  const done = state.mig || 0;
  for (let i = done; i < MIGRATIONS.length; i++) MIGRATIONS[i](state);
  if (done < MIGRATIONS.length) { state.mig = MIGRATIONS.length; save(); }
}
function newListObj(name) { return { id: uid(), name, sort: 'aisle', createdAt: Date.now(), items: [] }; }
function defaultState() {
  const l = newListObj('Courses');
  return { v: 1, mig: MIGRATIONS.length, lists: [l], currentListId: l.id, aisles: DEFAULT_AISLES.map(a => ({ ...a })), units: [...DEFAULT_UNITS], history: {} };
}
let state;
let showChecked = false;
let view = 'home'; // 'home' (sommaire) ou 'list'
let homeEdit = false; // mode « Modifier » du sommaire (déplacer, renommer, supprimer)
let saveTimer;
function flush() { clearTimeout(saveTimer); return DB.put('kv', 'state', state).catch(e => toast('Erreur d’enregistrement : ' + e.message)); }
function save() { clearTimeout(saveTimer); saveTimer = setTimeout(flush, 150); }
const cur = () => state.lists.find(l => l.id === state.currentListId) || state.lists[0];
const AUTRE = { id: 'autre', icon: '📦', name: 'Autre' };
const aisleOf = id => state.aisles.find(a => a.id === id) || state.aisles.find(a => a.id === 'autre') || AUTRE;
function ensureState() {
  if (!state.lists.length) { const l = newListObj('Courses'); state.lists.push(l); }
  if (!state.lists.some(l => l.id === state.currentListId)) state.currentListId = state.lists[0].id;
  if (!state.aisles.some(a => a.id === 'autre')) state.aisles.push({ ...AUTRE });
}

/* ================= Photos ================= */
const photoCache = new Map();
async function getPhoto(id) {
  if (photoCache.has(id)) return photoCache.get(id);
  const p = await DB.get('photos', id);
  if (p) photoCache.set(id, p);
  return p;
}
async function putPhoto(id, rec) { photoCache.set(id, rec); await DB.put('photos', id, rec); }
function loadImg(src) {
  return new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('format non reconnu')); i.src = src; });
}
function resize(img, max, q) {
  const r = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(img.naturalWidth * r));
  c.height = Math.max(1, Math.round(img.naturalHeight * r));
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', q);
}
async function photoFromFile(file) {
  const url = URL.createObjectURL(file);
  try { const img = await loadImg(url); return { f: resize(img, 1280, 0.72), t: resize(img, 240, 0.7) }; }
  finally { URL.revokeObjectURL(url); }
}
async function gcPhotos() {
  const used = new Set();
  for (const l of state.lists) for (const i of l.items) i.photos.forEach(p => used.add(p));
  for (const k in state.history) (state.history[k].photos || []).forEach(p => used.add(p));
  for (const k of await DB.keys('photos')) if (!used.has(k)) { await DB.del('photos', k); photoCache.delete(k); }
}
function thumb(pid, cls, onclick) {
  const img = h('img', { class: cls, alt: 'Photo', onclick });
  getPhoto(pid).then(p => { if (p) img.src = p.t; });
  return img;
}
function viewPhotos(ids, start = 0) {
  const v = $('#viewer');
  const strip = h('div', { class: 'strip' });
  v.replaceChildren(strip, h('button', { class: 'vclose', 'aria-label': 'Fermer', onclick: () => { v.hidden = true; } }, '✕'));
  for (const id of ids) { const img = h('img', { alt: 'Photo' }); strip.append(h('div', { class: 'slide' }, img)); getPhoto(id).then(p => { if (p) img.src = p.f; }); }
  v.hidden = false;
  requestAnimationFrame(() => { strip.scrollLeft = start * strip.clientWidth; });
}

/* ================= Interface : liste ================= */
function sortItems(arr, mode) {
  const a = [...arr];
  if (mode === 'added') a.sort((x, y) => x.addedAt - y.addedAt);
  else a.sort((x, y) => x.name.localeCompare(y.name, 'fr', { sensitivity: 'base' }));
  return a;
}
function row(it) {
  const a = aisleOf(it.aisle), q = qtyLabel(it);
  return h('li', { class: 'item' + (it.checked ? ' checked' : '') },
    h('button', { class: 'check', 'aria-label': it.checked ? 'Décocher' : 'Cocher', onclick: e => { e.stopPropagation(); toggleCheck(it); } }, it.checked ? '✓' : ''),
    h('div', { class: 'body', onclick: () => openEditor(it) },
      h('div', { class: 'line1' }, h('span', { class: 'ai', title: a.name }, a.icon), h('span', { class: 'name' }, it.name), q ? h('span', { class: 'qty' }, q) : null),
      it.comment ? h('div', { class: 'comment' }, it.comment) : null),
    it.photos.length ? thumb(it.photos[0], 'thumb', () => viewPhotos(it.photos)) : null);
}
function openList(id) { state.currentListId = id; showChecked = false; view = 'list'; save(); closeSheet(); render(); window.scrollTo(0, 0); }
function goHome() { view = 'home'; homeEdit = false; closeSheet(); render(); window.scrollTo(0, 0); }
function renderHome() {
  $('#listName').textContent = 'Mes listes';
  const main = $('#list');
  main.replaceChildren(...[
    h('div', { class: 'homebar' }, h('button', { class: 'txt' + (homeEdit ? ' bold' : ''), onclick: () => { homeEdit = !homeEdit; render(); } }, homeEdit ? 'Terminé' : 'Modifier')),
    homeEdit ? h('p', { class: 'hint', style: 'margin:0 20px 8px' }, '≡ glisser pour déplacer · ✏️ renommer · 🗑 supprimer') : null,
    h('ul', { class: 'items lists' + (homeEdit ? ' editing' : '') }, state.lists.map(l => {
      const todo = l.items.filter(i => !i.checked);
      const icons = [...new Set(todo.map(i => aisleOf(i.aisle).icon))].slice(0, 8).join(' ');
      return h('li', { class: 'item', 'data-id': l.id, onclick: homeEdit ? null : () => openList(l.id) },
        h('div', { class: 'body' }, h('div', { class: 'line1' }, h('span', { class: 'name' }, l.name)),
          h('div', { class: 'comment' }, todo.length ? todo.length + ' article' + (todo.length > 1 ? 's' : '') + ' à acheter' + (icons ? '   ' + icons : '') : 'Rien à acheter')),
        homeEdit ? [
          h('button', { class: 'act', 'aria-label': 'Renommer « ' + l.name + ' »', onclick: () => renameList(l) }, '✏️'),
          h('button', { class: 'act', 'aria-label': 'Supprimer « ' + l.name + ' »', onclick: () => deleteList(l) }, '🗑'),
          h('span', { class: 'handle', 'aria-label': 'Déplacer', onpointerdown: startDrag }, '≡')
        ] : h('span', { class: 'go' }, '›'));
    })),
    homeEdit ? null : h('button', { class: 'btn', onclick: newList }, '＋ Nouvelle liste')].filter(Boolean));
}
// Glisser-déposer d'une liste par sa poignée (doigt ou souris).
function startDrag(e) {
  e.preventDefault();
  const li = e.currentTarget.closest('li'), ul = li.parentNode, pid = e.pointerId;
  li.classList.add('dragging');
  // Suivi sur toute la page : déplacer la ligne dans la page ferait perdre le suivi du doigt.
  const move = ev => {
    if (ev.pointerId !== pid) return;
    ev.preventDefault();
    const y = ev.clientY;
    let before = null;
    for (const s of ul.children) {
      if (s === li) continue;
      const r = s.getBoundingClientRect();
      if (y < r.top + r.height / 2) { before = s; break; }
    }
    if (before !== li.nextSibling) ul.insertBefore(li, before);
  };
  const end = ev => {
    if (ev.pointerId !== pid) return;
    document.removeEventListener('pointermove', move);
    document.removeEventListener('pointerup', end);
    document.removeEventListener('pointercancel', end);
    li.classList.remove('dragging');
    const order = [...ul.children].map(x => x.dataset.id);
    state.lists.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
    save();
  };
  document.addEventListener('pointermove', move, { passive: false });
  document.addEventListener('pointerup', end);
  document.addEventListener('pointercancel', end);
}
function render() {
  ensureState();
  document.body.classList.toggle('home', view === 'home');
  if (view === 'home') return renderHome();
  const l = cur();
  $('#listName').textContent = l.name;
  document.querySelectorAll('#sortSeg button').forEach(b => b.classList.toggle('on', b.dataset.s === l.sort));
  const main = $('#list');
  main.replaceChildren();
  const todo = l.items.filter(i => !i.checked), done = l.items.filter(i => i.checked);
  if (!todo.length) main.append(h('p', { class: 'empty' }, l.items.length ? 'Tout est dans le panier 🎉' : 'Liste vide. Appuyez sur + pour ajouter un article.'));
  if (l.sort === 'aisle') {
    const order = new Map(state.aisles.map((a, i) => [a.id, i]));
    const groups = new Map();
    for (const it of sortItems(todo, 'alpha')) { const id = aisleOf(it.aisle).id; if (!groups.has(id)) groups.set(id, []); groups.get(id).push(it); }
    [...groups.keys()].sort((a, b) => (order.get(a) ?? 999) - (order.get(b) ?? 999)).forEach(id => {
      const a = aisleOf(id);
      main.append(h('h2', { class: 'aisle' }, h('span', { class: 'ai' }, a.icon), a.name), h('ul', { class: 'items' }, groups.get(id).map(row)));
    });
  } else if (todo.length) main.append(h('ul', { class: 'items' }, sortItems(todo, l.sort).map(row)));
  if (done.length) {
    main.append(h('button', { class: 'link', onclick: () => { showChecked = !showChecked; render(); } },
      (showChecked ? 'Masquer' : 'Afficher') + ' les articles cochés (' + done.length + ')'));
    if (showChecked) {
      main.append(h('ul', { class: 'items done' }, [...done].sort((a, b) => (b.checkedAt || 0) - (a.checkedAt || 0)).map(row)),
        h('button', { class: 'link danger', onclick: clearChecked }, 'Supprimer définitivement les articles cochés'));
    }
  }
}
function toggleCheck(it) {
  it.checked = !it.checked;
  it.checkedAt = it.checked ? Date.now() : null;
  save(); render();
  if (it.checked) toast('« ' + it.name + ' » coché', { label: 'Annuler', fn: () => { it.checked = false; it.checkedAt = null; save(); render(); } });
}
function clearChecked() {
  const l = cur();
  if (!confirm('Supprimer définitivement les articles cochés de « ' + l.name + ' » ?')) return;
  l.items = l.items.filter(i => !i.checked); showChecked = false; save(); render();
}
let toastTimer;
function toast(msg, action) {
  const t = $('#toast');
  t.replaceChildren(h('span', {}, msg));
  if (action) t.append(h('button', { onclick: () => { t.hidden = true; action.fn(); } }, action.label));
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, action ? 5000 : 3000);
}

/* ================= Feuilles (panneaux) ================= */
function openSheet(...children) { const s = $('#sheet'); s.replaceChildren(...children.flat().filter(c => c != null && c !== false)); $('#sheetWrap').hidden = false; s.scrollTop = 0; }
function closeSheet() { $('#sheetWrap').hidden = true; $('#sheet').replaceChildren(); if (pendingReload) { pendingReload = false; reloadApp(); } }
function head(title, left, right) {
  const btn = (b, cls) => b ? h('button', { class: 'txt ' + cls, onclick: b[1] }, b[0]) : h('span');
  return h('div', { class: 'sh-head' }, btn(left, ''), h('strong', {}, title), btn(right, 'bold'));
}
const field = (label, ...el) => h('label', { class: 'field' }, h('span', { class: 'lbl' }, label), ...el);

/* ================= Suggestions ================= */
let CAT_N;
function suggest(q) {
  if (!CAT_N) CAT_N = CATALOG.map(c => ({ c, n: norm(c.name) }));
  const score = n => n === q ? 4 : n.startsWith(q) ? 3 : n.split(/[\s'’-]/).some(w => w.startsWith(q)) ? 2 : (q.length >= 3 && n.includes(q)) ? 1 : 0;
  const out = [], seen = new Set();
  Object.entries(state.history).map(([k, v]) => ({ k, v, s: score(k) })).filter(x => x.s > 0)
    .sort((a, b) => b.s - a.s || b.v.count - a.v.count || b.v.last - a.v.last).slice(0, 6)
    .forEach(x => { out.push({ name: x.v.name, h: x.v }); seen.add(x.k); });
  CAT_N.filter(x => !seen.has(x.n)).map(x => ({ ...x, s: score(x.n) })).filter(x => x.s > 0)
    .sort((a, b) => b.s - a.s || a.n.localeCompare(b.n)).slice(0, 10 - out.length)
    .forEach(x => out.push({ name: x.c.name, aisle: x.c.aisle }));
  return out;
}
function guessAisle(name) {
  const k = norm(name);
  if (!k) return null;
  if (state.history[k]) return state.history[k].aisle;
  const c = CATALOG.find(c => norm(c.name) === k);
  return c ? c.aisle : null;
}
function remember(rec, inc) {
  const k = norm(rec.name), p = state.history[k];
  state.history[k] = { name: rec.name, qty: rec.qty, unit: rec.unit, aisle: rec.aisle, comment: rec.comment, photos: [...rec.photos],
    count: ((p ? p.count : 0) + (inc ? 1 : 0)) || 1, last: Date.now() };
}

/* ================= Fiche article ================= */
function openEditor(item) {
  const isNew = !item, l = cur();
  const d = item ? { qty: item.qty, unit: item.unit, aisle: item.aisle, photos: [...item.photos] } : { qty: null, unit: '', aisle: 'autre', photos: [] };
  let aisleTouched = !isNew;
  const inListKeys = new Set(l.items.filter(i => !i.checked).map(i => norm(i.name)));

  const nameIn = h('input', { type: 'text', class: 'in', placeholder: 'Nom du produit', value: item ? item.name : '', autocomplete: 'off', autocapitalize: 'sentences', enterKeyHint: 'done' });
  const sugg = h('ul', { class: 'sugg' });
  const qtyIn = h('input', { type: 'text', class: 'in qty', inputMode: 'decimal', placeholder: 'Qté', value: fmtQty(d.qty) });
  const unitSel = h('select', { class: 'in' });
  const commentIn = h('textarea', { class: 'in', rows: 2, placeholder: 'Marque, variante, précision…', value: item ? item.comment : '' });
  const aisleGrid = h('div', { class: 'chips' });
  const photosBox = h('div', { class: 'photos' });

  function fillUnits() {
    unitSel.replaceChildren(h('option', { value: '' }, '—'), ...state.units.map(u => h('option', { value: u }, u)));
    if (d.unit && !state.units.includes(d.unit)) unitSel.append(h('option', { value: d.unit }, d.unit));
    unitSel.value = d.unit || '';
  }
  function fillAisles() {
    aisleGrid.replaceChildren(...state.aisles.map(a => h('button', { type: 'button', class: 'chip' + (a.id === aisleOf(d.aisle).id ? ' on' : ''),
      onclick: () => { d.aisle = a.id; aisleTouched = true; fillAisles(); } }, h('span', { class: 'ai' }, a.icon), a.name)));
  }
  const fileIn = h('input', { type: 'file', accept: 'image/*', hidden: true, onchange: async () => {
    const f = fileIn.files[0]; fileIn.value = '';
    if (!f) return;
    try { const rec = await photoFromFile(f); const id = uid(); await putPhoto(id, rec); d.photos.push(id); fillPhotos(); }
    catch (e) { alert('Photo impossible à lire : ' + e.message); }
  } });
  function fillPhotos() {
    photosBox.replaceChildren(
      ...d.photos.map((p, i) => h('div', { class: 'ph' }, thumb(p, '', () => viewPhotos(d.photos, i)),
        h('button', { type: 'button', class: 'x', 'aria-label': 'Retirer la photo', onclick: () => { d.photos.splice(i, 1); fillPhotos(); } }, '×'))),
      d.photos.length < MAX_PHOTOS ? h('button', { type: 'button', class: 'addph', onclick: () => fileIn.click() }, h('span', { class: 'big' }, '📷'), 'Ajouter') : null,
      fileIn);
  }
  function applySuggestion(s) {
    nameIn.value = s.name;
    sugg.replaceChildren();
    if (s.h) {
      d.qty = s.h.qty ?? null; d.unit = s.h.unit || ''; d.aisle = s.h.aisle || 'autre'; d.photos = [...(s.h.photos || [])];
      qtyIn.value = fmtQty(d.qty); commentIn.value = s.h.comment || ''; fillUnits(); fillPhotos();
    } else d.aisle = s.aisle;
    aisleTouched = true; fillAisles();
  }
  function updateSugg() {
    const q = norm(nameIn.value);
    sugg.replaceChildren(...(q ? suggest(q) : []).map(s => h('li', {}, h('button', { type: 'button', onclick: () => applySuggestion(s) },
      h('span', { class: 'ai' }, aisleOf(s.h ? s.h.aisle : s.aisle).icon),
      h('span', { class: 'sname' }, s.name),
      h('span', { class: 'shist' }, [s.h ? qtyLabel(s.h) : '', s.h ? 'déjà utilisé' : '', inListKeys.has(norm(s.name)) ? '✓ dans la liste' : ''].filter(Boolean).join(' · '))))));
  }
  nameIn.addEventListener('input', () => {
    updateSugg();
    if (!aisleTouched) { const g = guessAisle(nameIn.value); d.aisle = g || 'autre'; fillAisles(); }
  });
  nameIn.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); commit(); } });
  [qtyIn, unitSel, commentIn].forEach(el => el.addEventListener('focus', () => sugg.replaceChildren()));

  function commit() {
    const name = nameIn.value.trim().replace(/\s+/g, ' ');
    if (!name) { nameIn.focus(); return; }
    const qs = qtyIn.value.trim().replace(',', '.');
    const qty = qs === '' ? null : Number(qs);
    if (qs !== '' && !(qty > 0)) { alert('Quantité invalide.'); qtyIn.focus(); return; }
    const rec = { name, qty, unit: unitSel.value, aisle: aisleOf(d.aisle).id, comment: commentIn.value.trim(), photos: [...d.photos] };
    if (isNew) l.items.push({ id: uid(), ...rec, checked: false, checkedAt: null, addedAt: Date.now() });
    else Object.assign(item, rec);
    remember(rec, isNew);
    save(); closeSheet(); render();
  }
  function remove() {
    if (!confirm('Supprimer « ' + item.name + ' » de la liste ?')) return;
    l.items = l.items.filter(i => i !== item); save(); closeSheet(); render();
  }
  fillUnits(); fillAisles(); fillPhotos();
  openSheet(
    head(isNew ? 'Nouvel article' : 'Article', ['Annuler', closeSheet], [isNew ? 'Ajouter' : 'OK', commit]),
    h('div', { class: 'namebox' }, nameIn, sugg),
    h('div', { class: 'row2' }, field('Quantité', qtyIn), field('Unité', unitSel)),
    h('div', { class: 'field' }, h('span', { class: 'lbl' }, 'Rayon'), aisleGrid),
    field('Commentaire', commentIn),
    h('div', { class: 'field' }, h('span', { class: 'lbl' }, 'Photos (' + MAX_PHOTOS + ' max.)'), photosBox),
    isNew ? null : h('button', { class: 'btn danger', onclick: remove }, 'Supprimer l’article'));
  if (isNew) nameIn.focus();
}

/* ================= Listes ================= */
function openLists() {
  openSheet(head('Mes listes', null, ['Fermer', closeSheet]),
    h('button', { class: 'btn', style: 'margin:0 0 12px', onclick: goHome }, '‹ Retour au sommaire'),
    h('ul', { class: 'menu' }, state.lists.map(l => h('li', {}, h('button', { class: 'mi' + (l.id === state.currentListId ? ' on' : ''),
      onclick: () => openList(l.id) },
      h('span', {}, l.name), h('span', { class: 'count' }, String(l.items.filter(i => !i.checked).length)))))),
    h('button', { class: 'btn', onclick: newList }, '＋ Nouvelle liste'));
}
function newList() {
  const n = prompt('Nom de la nouvelle liste (ex. Leclerc, Picard…)');
  if (!n || !n.trim()) return;
  const l = newListObj(n.trim()); state.lists.push(l); openList(l.id);
}
function renameList(l = cur()) {
  const n = prompt('Nouveau nom de la liste', l.name);
  if (!n || !n.trim()) return;
  l.name = n.trim(); save(); closeSheet(); render();
}
function deleteList(l = cur()) {
  if (!confirm('Supprimer la liste « ' + l.name + ' » et tous ses articles ? Cette action est définitive.')) return;
  state.lists = state.lists.filter(x => x !== l); ensureState();
  if (!state.lists.some(x => x.id === state.currentListId)) state.currentListId = state.lists[0].id;
  save();
  if (view === 'home') render(); else goHome();
}

/* ================= Menu ================= */
const mi = (icon, label, fn, cls) => h('li', {}, h('button', { class: 'mi ' + (cls || ''), onclick: fn }, h('span', {}, icon + '  ' + label)));
function openMenu() {
  if (view === 'home') {
    openSheet(head('Mes listes', null, ['Fermer', closeSheet]),
      h('ul', { class: 'menu' },
        mi('＋', 'Nouvelle liste', newList),
        mi('📤', 'Envoyer des listes', openSendLists),
        mi('📥', 'Importer une liste ou une sauvegarde', () => $('#importInput').click()),
        mi('🏷️', 'Rayons et pictogrammes', openAisles),
        mi('⚖️', 'Unités', openUnits),
        mi('💾', 'Sauvegarder toutes les listes', prepareBackup)),
      h('p', { class: 'hint' }, 'Les listes sont enregistrées uniquement sur cet appareil. Pensez à sauvegarder de temps en temps (dans Fichiers ou iCloud Drive).'),
      offEl);
    offlineStatus().then(s => { offEl.textContent = 'Version ' + APP_VERSION + ' · Hors connexion : ' + s; });
    return;
  }
  sendPrep = prepareSend([cur()]);
  openSheet(head(cur().name, null, ['Fermer', closeSheet]),
    h('ul', { class: 'menu' },
      mi('📤', 'Envoyer cette liste', shareCurrentList),
      mi('📥', 'Importer une liste ou une sauvegarde', () => $('#importInput').click()),
      mi('✏️', 'Renommer la liste', () => renameList()),
      mi('🏷️', 'Rayons et pictogrammes', openAisles),
      mi('⚖️', 'Unités', openUnits),
      mi('💾', 'Sauvegarder toutes les listes', prepareBackup),
      mi('🗑️', 'Supprimer la liste', () => deleteList(), 'danger')),
    h('p', { class: 'hint' }, 'Les listes sont enregistrées uniquement sur cet appareil. Pensez à sauvegarder de temps en temps (dans Fichiers ou iCloud Drive).'),
    offEl);
  offlineStatus().then(s => { offEl.textContent = 'Version ' + APP_VERSION + ' · Hors connexion : ' + s; });
}
const offEl = h('p', { class: 'hint' });
async function offlineStatus() {
  if (!('serviceWorker' in navigator) || !window.caches) return 'non pris en charge par ce navigateur';
  const ctrl = !!navigator.serviceWorker.controller;
  let n = 0;
  try { for (const k of await caches.keys()) n += (await (await caches.open(k)).keys()).length; } catch {}
  return (ctrl && n >= 5) ? 'prêt ✓' : 'pas encore prêt (contrôle : ' + (ctrl ? 'oui' : 'non') + ', fichiers : ' + n + '). Rouvrez l’app avec du réseau.';
}

/* ================= Rayons ================= */
const EMOJIS = '🥕 🥦 🍎 🍌 🍇 🍓 🍅 🥑 🥔 🧅 🥖 🥐 🥩 🍗 🥓 🌭 🐟 🦐 🦪 🧀 🥛 🥚 🧈 🍦 🧊 🥫 🍝 🍱 🍲 🍚 🫒 🧂 🍪 🍫 🍬 🍯 ☕ 🍵 🧃 🥤 💧 🍷 🍺 🥂 🧴 🧼 🪥 🧻 🧽 🧺 🍼 🐾 🐱 🐶 🏠 💡 🔋 🌿 🎁 🛠️ 🌸 📦 🛒'.split(' ');
function pickEmoji(current, cb) {
  const wrap = h('div', { class: 'picker-wrap' });
  const close = () => wrap.remove();
  const custom = h('input', { class: 'in', placeholder: 'Ou tapez un emoji', maxLength: 8 });
  wrap.append(h('div', { class: 'picker' },
    h('div', { class: 'sh-head' }, h('button', { class: 'txt', onclick: close }, 'Annuler'), h('strong', {}, 'Pictogramme'),
      h('button', { class: 'txt bold', onclick: () => { const v = custom.value.trim(); if (v) { cb(v); close(); } } }, 'OK')),
    h('div', { class: 'emogrid' }, EMOJIS.map(e => h('button', { class: e === current ? 'on' : '', onclick: () => { cb(e); close(); } }, e))),
    custom));
  document.body.append(wrap);
}
function openAisles() {
  const ul = h('ul', { class: 'edit' });
  function move(i, dlt) { const a = state.aisles; [a[i], a[i + dlt]] = [a[i + dlt], a[i]]; save(); fill(); }
  function del(a) {
    if (!confirm('Supprimer le rayon « ' + a.name + ' » ? Ses articles passeront dans « Autre ».')) return;
    state.aisles = state.aisles.filter(x => x !== a);
    for (const l of state.lists) for (const it of l.items) if (it.aisle === a.id) it.aisle = 'autre';
    for (const k in state.history) if (state.history[k].aisle === a.id) state.history[k].aisle = 'autre';
    save(); fill();
  }
  function fill() {
    const n = state.aisles.length;
    ul.replaceChildren(...state.aisles.map((a, i) => h('li', {},
      h('button', { class: 'emo', onclick: () => pickEmoji(a.icon, e => { a.icon = e; save(); fill(); }) }, a.icon),
      h('input', { class: 'in', value: a.name, onchange: e => { const v = e.target.value.trim(); if (v) { a.name = v; save(); } else e.target.value = a.name; } }),
      h('button', { class: 'mv', 'aria-label': 'Monter', disabled: i === 0, onclick: () => move(i, -1) }, '▲'),
      h('button', { class: 'mv', 'aria-label': 'Descendre', disabled: i === n - 1, onclick: () => move(i, 1) }, '▼'),
      a.id === 'autre' ? h('span', { class: 'mv' }) : h('button', { class: 'mv danger', 'aria-label': 'Supprimer', onclick: () => del(a) }, '✕'))));
  }
  function add() {
    const n = prompt('Nom du nouveau rayon');
    if (!n || !n.trim()) return;
    pickEmoji('🛒', e => { const i = state.aisles.findIndex(a => a.id === 'autre'); state.aisles.splice(i < 0 ? state.aisles.length : i, 0, { id: uid(), icon: e, name: n.trim() }); save(); fill(); });
  }
  fill();
  openSheet(head('Rayons', null, ['OK', () => { closeSheet(); render(); }]),
    h('p', { class: 'hint' }, 'L’ordre ci-dessous est celui du tri « Rayon » : réglez-le selon votre parcours en magasin. Touchez un pictogramme pour le changer.'),
    ul, h('button', { class: 'btn', onclick: add }, '＋ Nouveau rayon'));
}

/* ================= Unités ================= */
function openUnits() {
  const ul = h('ul', { class: 'edit' });
  function fill() {
    ul.replaceChildren(...state.units.map((u, i) => h('li', {}, h('span', { class: 'uname' }, u),
      h('button', { class: 'mv', disabled: i === 0, onclick: () => { const a = state.units; [a[i], a[i - 1]] = [a[i - 1], a[i]]; save(); fill(); } }, '▲'),
      h('button', { class: 'mv danger', onclick: () => { state.units.splice(i, 1); save(); fill(); } }, '✕'))));
  }
  fill();
  openSheet(head('Unités', null, ['OK', closeSheet]), ul,
    h('button', { class: 'btn', onclick: () => { const n = prompt('Nouvelle unité (ex. flacon, filet, tube…)'); if (n && n.trim() && !state.units.includes(n.trim())) { state.units.push(n.trim()); save(); fill(); } } }, '＋ Nouvelle unité'));
}

/* ================= Envoi / sauvegarde (fichiers) ================= */
const safeName = s => (s || 'liste').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9 _-]/g, '').trim().replace(/\s+/g, '-') || 'liste';
const kb = n => n < 1024 * 1024 ? Math.max(1, Math.round(n / 1024)) + ' Ko' : (n / 1024 / 1024).toFixed(1).replace('.', ',') + ' Mo';
async function collectPhotos(ids) {
  const out = {};
  for (const id of ids) { const p = await getPhoto(id); if (p) out[id] = p; }
  return out;
}
const preloadPhotos = ids => Promise.all([...ids].map(id => getPhoto(id).catch(() => null)));
function photosFromCache(ids) { const out = {}; for (const id of ids) { const p = photoCache.get(id); if (p) out[id] = p; } return out; }
const toSend = l => l.items.filter(i => !i.checked);
const photoIdsOf = ls => new Set(ls.flatMap(l => toSend(l).flatMap(i => i.photos)));
// Fichier construit sans attente (photos déjà en mémoire) : iOS n'ouvre le menu de partage que juste après l'appui.
function buildListsFile(ls) {
  const sendable = ls.filter(l => toSend(l).length);
  const all = sendable.flatMap(toSend);
  const aisleIds = new Set(all.map(i => aisleOf(i.aisle).id));
  const pack = l => ({ name: l.name, sort: l.sort, items: toSend(l).map(({ name, qty, unit, aisle, comment, photos, addedAt }) => ({ name, qty, unit, aisle: aisleOf(aisle).id, comment, photos, addedAt })) });
  const common = { format: 'courses', exportedAt: new Date().toISOString(), aisles: state.aisles.filter(a => aisleIds.has(a.id)),
    units: [...new Set(all.map(i => i.unit).filter(Boolean))], photos: photosFromCache(new Set(all.flatMap(i => i.photos))) };
  const data = sendable.length === 1 ? { ...common, v: 1, kind: 'list', list: pack(sendable[0]) } : { ...common, v: 2, kind: 'lists', lists: sendable.map(pack) };
  const fname = (sendable.length === 1 ? safeName(sendable[0].name) : 'Listes-' + sendable.length) + '.courses.json';
  return new File([JSON.stringify(data)], fname, { type: 'application/json' });
}
function downloadFile(file) {
  const a = h('a', { href: URL.createObjectURL(file), download: file.name });
  document.body.append(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 10000);
}
const canShareFile = file => !!(navigator.canShare && navigator.canShare({ files: [file] }));
// À appeler directement dans le gestionnaire de l'appui.
function shareFile(file, title) {
  if (!canShareFile(file)) return offerReadyFile(file, title);
  navigator.share({ files: [file], title }).then(closeSheet, e => { if (e.name !== 'AbortError') offerReadyFile(file, title); });
}
function offerReadyFile(file, title, summary) {
  openSheet(head(title, ['Annuler', closeSheet], null),
    summary ? h('p', { class: 'summary' }, summary) : null,
    h('p', { class: 'hint' }, 'Fichier : ' + file.name + ' (' + kb(file.size) + ')'),
    h('button', { class: 'btn primary', onclick: () => {
      if (!canShareFile(file)) return downloadFile(file);
      navigator.share({ files: [file], title }).then(closeSheet, e => { if (e.name !== 'AbortError') downloadFile(file); });
    } }, 'Envoyer / Enregistrer…'));
}
function offerFile(data, fname, title, summary) { offerReadyFile(new File([JSON.stringify(data)], fname, { type: 'application/json' }), title, summary); }

// Envoi de la liste ouverte : les photos sont préchargées dès l'ouverture du menu ⋯.
let sendPrep = null;
function prepareSend(ls) { const p = { ready: false }; p.promise = preloadPhotos(photoIdsOf(ls)).then(() => { p.ready = true; }); return p; }
function shareCurrentList() {
  const l = cur();
  if (!toSend(l).length) { alert('Aucun article à envoyer (les articles cochés ne sont pas envoyés).'); return; }
  const title = 'Liste « ' + l.name + ' »';
  if (sendPrep && sendPrep.ready) return shareFile(buildListsFile([l]), title);
  (sendPrep ? sendPrep.promise : preloadPhotos(photoIdsOf([l]))).then(() => offerReadyFile(buildListsFile([l]), title));
}
// Envoi de plusieurs listes depuis le sommaire.
function openSendLists() {
  const sendable = state.lists.filter(l => toSend(l).length);
  if (!sendable.length) { alert('Aucune liste ne contient d’article à envoyer.'); return; }
  const sel = new Set(sendable.map(l => l.id));
  const prep = prepareSend(sendable);
  const btn = h('button', { class: 'btn primary', disabled: true, onclick: () => {
    const ls = state.lists.filter(l => sel.has(l.id));
    if (!ls.length) return;
    shareFile(buildListsFile(ls), ls.length === 1 ? 'Liste « ' + ls[0].name + ' »' : ls.length + ' listes de courses');
  } }, 'Préparation…');
  const label = () => { btn.textContent = sel.size ? 'Envoyer ' + (sel.size > 1 ? 'les ' + sel.size + ' listes' : 'la liste') : 'Cochez au moins une liste'; btn.disabled = !prep.ready || !sel.size; };
  prep.promise.then(label);
  openSheet(head('Envoyer des listes', ['Annuler', closeSheet], null),
    h('p', { class: 'hint' }, 'Cochez les listes à envoyer. Elles partent ensemble dans un seul fichier (articles non cochés, avec photos).'),
    h('ul', { class: 'menu' }, sendable.map(l => {
      const cb = h('input', { type: 'checkbox', checked: true, onchange: () => { cb.checked ? sel.add(l.id) : sel.delete(l.id); label(); } });
      return h('li', {}, h('label', { class: 'mi pick' }, cb, h('span', { class: 'pname' }, l.name), h('span', { class: 'count' }, String(toSend(l).length))));
    })),
    btn);
}
async function prepareBackup() {
  await flush();
  const data = { format: 'courses', v: 1, kind: 'backup', exportedAt: new Date().toISOString(), state, photos: await collectPhotos(await DB.keys('photos')) };
  offerFile(data, 'Courses-sauvegarde-' + new Date().toISOString().slice(0, 10) + '.json', 'Sauvegarde',
    state.lists.length + ' liste(s). Choisissez « Enregistrer dans Fichiers » (iCloud Drive conseillé). Pour restaurer : menu ⋯ › Importer.');
}

/* ----- Validation des fichiers reçus (données non fiables) ----- */
const str = (v, max = 500) => typeof v === 'string' ? v.slice(0, max) : '';
const isId = v => typeof v === 'string' && /^[A-Za-z0-9_-]{1,40}$/.test(v);
const isImg = v => typeof v === 'string' && v.length < 8e6 && /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(v);
const numOrNull = v => (typeof v === 'number' && isFinite(v) && v > 0) ? v : null;
async function storePhotos(photos) {
  const ok = new Set();
  if (!photos || typeof photos !== 'object') return ok;
  for (const [id, rec] of Object.entries(photos)) {
    if (!isId(id) || !rec || !isImg(rec.f)) continue;
    await putPhoto(id, { f: rec.f, t: isImg(rec.t) ? rec.t : rec.f }); ok.add(id);
  }
  return ok;
}
function cleanItem(raw, aisleMap, okPhotos) {
  if (!raw || typeof raw !== 'object') return null;
  const name = str(raw.name, 120).trim();
  if (!name) return null;
  return {
    name, qty: numOrNull(raw.qty), unit: str(raw.unit, 30).trim(), aisle: aisleMap(raw.aisle), comment: str(raw.comment, 1000).trim(),
    photos: (Array.isArray(raw.photos) ? raw.photos : []).filter(p => okPhotos.has(p)).slice(0, MAX_PHOTOS)
  };
}
function cleanAisles(arr) {
  return (Array.isArray(arr) ? arr : []).filter(a => a && isId(a.id) && str(a.name, 40).trim())
    .map(a => ({ id: a.id, icon: str(a.icon, 8) || '📦', name: str(a.name, 40).trim() }));
}
const validList = l => l && typeof l === 'object' && Array.isArray(l.items);
const countItems = l => l.items.filter(i => i && str(i.name).trim()).length;

async function importFile(file) {
  let data;
  try { data = JSON.parse(await file.text()); } catch { data = null; }
  if (!data || data.format !== 'courses') { alert('Ce fichier n’est pas une liste de courses de l’app.'); return; }
  if (data.v > 2) { alert('Ce fichier vient d’une version plus récente de l’app. Mettez l’app à jour (rouvrez-la avec du réseau).'); return; }
  if (data.kind === 'backup') return restoreBackup(data);
  if (data.kind === 'list' && validList(data.list)) return importListDialog(data);
  if (data.kind === 'lists' && Array.isArray(data.lists) && data.lists.some(validList)) return importListsDialog(data);
  alert('Type de fichier inconnu.');
}
function importListDialog(data) {
  const name = str(data.list.name, 80).trim() || 'Liste reçue';
  const sel = h('select', { class: 'in' }, state.lists.map(l => h('option', { value: l.id }, l.name)));
  const same = state.lists.find(l => norm(l.name) === norm(name));
  sel.value = same ? same.id : state.currentListId;
  openSheet(head('Liste reçue', ['Annuler', closeSheet], null),
    h('p', { class: 'summary' }, '« ' + name + ' » : ' + countItems(data.list) + ' article(s).'),
    h('button', { class: 'btn primary', onclick: () => importPlan(data, [{ raw: data.list, target: null }]) }, 'Créer une nouvelle liste'),
    h('div', { class: 'field' }, h('span', { class: 'lbl' }, 'Ou fusionner avec :'), sel),
    h('button', { class: 'btn', onclick: () => importPlan(data, [{ raw: data.list, target: sel.value }]) }, 'Fusionner'),
    h('p', { class: 'hint' }, 'Fusion : les articles identiques (nom, quantité, rayon, commentaire) ne sont gardés qu’une fois ; tous les autres sont ajoutés. Les quantités ne sont jamais additionnées.'));
}
function importListsDialog(data) {
  const lists = data.lists.filter(validList).slice(0, 50);
  const sels = lists.map(raw => {
    const name = str(raw.name, 80).trim() || 'Liste reçue';
    const same = state.lists.find(l => norm(l.name) === norm(name));
    const sel = h('select', { class: 'in' }, h('option', { value: '' }, 'Nouvelle liste'),
      state.lists.map(l => h('option', { value: l.id }, 'Fusionner avec « ' + l.name + ' »')));
    sel.value = same ? same.id : '';
    return { raw, name, sel };
  });
  openSheet(head(lists.length + ' listes reçues', ['Annuler', closeSheet], ['Importer', () => importPlan(data, sels.map(x => ({ raw: x.raw, target: x.sel.value || null })))]),
    h('p', { class: 'hint' }, 'Choisissez pour chaque liste : nouvelle liste, ou fusion avec une de vos listes (proposée d’office si le nom est le même).'),
    sels.map(x => h('div', { class: 'field' }, h('span', { class: 'lbl' }, x.name + ' — ' + countItems(x.raw) + ' article(s)'), x.sel)),
    h('button', { class: 'btn primary', onclick: () => importPlan(data, sels.map(x => ({ raw: x.raw, target: x.sel.value || null }))) }, 'Importer'));
}
async function importPlan(data, plan) {
  // Rayons : rapprochement par nom, sinon création.
  const map = {};
  for (const a of cleanAisles(data.aisles)) {
    let local = state.aisles.find(x => norm(x.name) === norm(a.name));
    if (!local) {
      local = { id: state.aisles.some(x => x.id === a.id) ? uid() : a.id, icon: a.icon, name: a.name };
      const i = state.aisles.findIndex(x => x.id === 'autre');
      state.aisles.splice(i < 0 ? state.aisles.length : i, 0, local);
    }
    map[a.id] = local.id;
  }
  for (const u of Array.isArray(data.units) ? data.units : []) { const s = str(u, 30).trim(); if (s && !state.units.includes(s)) state.units.push(s); }
  const okPhotos = await storePhotos(data.photos);
  const targets = [];
  let added = 0, same = 0;
  for (const { raw, target: targetId } of plan) {
    const items = raw.items.slice(0, 1000).map(r => cleanItem(r, id => map[id] || 'autre', okPhotos)).filter(Boolean);
    for (const it of items) { const k = norm(it.name); if (!state.history[k]) state.history[k] = { ...it, photos: [...it.photos], count: 0, last: Date.now() }; }
    let target = targetId && state.lists.find(l => l.id === targetId);
    if (target) { const n = mergeInto(target, items); added += n; same += items.length - n; }
    else {
      added += items.length;
      let name = str(raw.name, 80).trim() || 'Liste reçue';
      if (state.lists.some(l => norm(l.name) === norm(name))) name += ' (reçue)';
      target = newListObj(name);
      if (SORTS.includes(raw.sort)) target.sort = raw.sort;
      const t0 = Date.now();
      target.items = items.map((it, i) => ({ id: uid(), ...it, checked: false, checkedAt: null, addedAt: t0 + i }));
      state.lists.push(target);
    }
    targets.push(target);
  }
  showChecked = false;
  if (targets.length === 1) { state.currentListId = targets[0].id; view = 'list'; } else { view = 'home'; homeEdit = false; }
  await flush(); closeSheet(); render();
  const detail = added + ' article(s) ajouté(s)' + (same ? ', ' + same + ' déjà présent(s)' : '');
  toast(targets.length === 1 ? detail + ' dans « ' + targets[0].name + ' »' : targets.length + ' listes importées : ' + detail);
}
// Fusion : un article strictement identique (nom, quantité et unité, rayon, commentaire ;
// majuscules, accents et espaces ignorés) n'est gardé qu'une fois ; tous les autres sont ajoutés.
const itemKey = it => [norm(it.name), it.qty == null ? '' : String(it.qty), norm(it.unit), aisleOf(it.aisle).id, norm(it.comment)].join('|');
function mergeInto(target, items) {
  let t0 = Date.now(), added = 0;
  for (const it of items) {
    const k = itemKey(it);
    const ex = target.items.find(x => !x.checked && itemKey(x) === k);
    if (ex) { for (const p of it.photos) if (ex.photos.length < MAX_PHOTOS && !ex.photos.includes(p)) ex.photos.push(p); }
    else { target.items.push({ id: uid(), ...it, photos: [...it.photos], checked: false, checkedAt: null, addedAt: t0++ }); added++; }
  }
  return added;
}
async function restoreBackup(data) {
  const s = data.state;
  if (!s || !Array.isArray(s.lists) || !Array.isArray(s.aisles)) { alert('Sauvegarde invalide.'); return; }
  if (!confirm('Restaurer cette sauvegarde ? Toutes les listes actuelles de cet appareil seront remplacées.')) return;
  const aisles = cleanAisles(s.aisles);
  if (!aisles.some(a => a.id === 'autre')) aisles.push({ ...AUTRE });
  const valid = new Set(aisles.map(a => a.id));
  await DB.clear('photos'); photoCache.clear();
  const okPhotos = await storePhotos(data.photos);
  const amap = id => valid.has(id) ? id : 'autre';
  const lists = s.lists.filter(l => l && Array.isArray(l.items)).map(l => ({
    id: isId(l.id) ? l.id : uid(), name: str(l.name, 80).trim() || 'Liste', sort: SORTS.includes(l.sort) ? l.sort : 'aisle',
    createdAt: Number(l.createdAt) || Date.now(),
    items: l.items.map(r => { const it = cleanItem(r, amap, okPhotos); return it && { id: isId(r.id) ? r.id : uid(), ...it, checked: r.checked === true, checkedAt: Number(r.checkedAt) || null, addedAt: Number(r.addedAt) || Date.now() }; }).filter(Boolean)
  }));
  const history = {};
  if (s.history && typeof s.history === 'object') for (const v of Object.values(s.history)) {
    const it = cleanItem(v, amap, okPhotos);
    if (it) history[norm(it.name)] = { ...it, count: Number(v.count) || 1, last: Number(v.last) || 0 };
  }
  state = { v: 1, lists, currentListId: isId(s.currentListId) ? s.currentListId : '', aisles,
    units: (Array.isArray(s.units) ? s.units : DEFAULT_UNITS).map(u => str(u, 30).trim()).filter(Boolean), history };
  ensureState(); migrate(); showChecked = false; view = 'home';
  await flush(); closeSheet(); render();
  toast('Sauvegarde restaurée');
}

/* ================= Démarrage ================= */
function installHint() {
  const standalone = navigator.standalone || matchMedia('(display-mode: standalone)').matches;
  let dismissed = false;
  try { dismissed = localStorage.getItem('hintDismissed') === '1'; } catch {}
  if (standalone || dismissed) return;
  const b = h('div', { class: 'banner' },
    h('span', {}, 'Pour installer l’app : bouton Partager ', h('b', {}, '⎙'), ' puis « Sur l’écran d’accueil ».'),
    h('button', { 'aria-label': 'Fermer', onclick: () => { b.remove(); try { localStorage.setItem('hintDismissed', '1'); } catch {} } }, '✕'));
  document.body.prepend(b);
}
// Mises à jour automatiques : vérification à l'ouverture et au retour dans l'app, puis rechargement.
let pendingReload = false;
function reloadApp() {
  if (!$('#sheetWrap').hidden) { pendingReload = true; return; } // ne pas perdre une saisie en cours
  flush().finally(() => location.reload());
}
function setupUpdates() {
  const sw = navigator.serviceWorker, hadController = !!sw.controller;
  let reloading = false;
  sw.addEventListener('controllerchange', () => { if (hadController && !reloading) { reloading = true; reloadApp(); } });
  sw.register('sw.js').then(reg => {
    const check = () => { if (navigator.onLine !== false) reg.update().catch(() => {}); };
    check();
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') check(); });
  }).catch(() => {});
}
async function init() {
  try { await DB.open(); state = await DB.get('kv', 'state'); }
  catch (e) { alert('Stockage indisponible sur cet appareil : ' + e.message); }
  if (!state || !Array.isArray(state.lists)) state = defaultState();
  ensureState();
  migrate();
  $('#listBtn').addEventListener('click', () => { if (view === 'list') openLists(); });
  $('#backBtn').addEventListener('click', goHome);
  $('#menuBtn').addEventListener('click', openMenu);
  $('#addBtn').addEventListener('click', () => view === 'home' ? newList() : openEditor(null));
  document.querySelectorAll('#sortSeg button').forEach(b => b.addEventListener('click', () => { cur().sort = b.dataset.s; save(); render(); }));
  $('#importInput').addEventListener('change', e => { const f = e.target.files[0]; e.target.value = ''; if (f) { closeSheet(); importFile(f); } });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden' && DB.db) flush(); });
  render();
  installHint();
  if (DB.db) gcPhotos().catch(() => {});
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) setupUpdates();
}
init();
