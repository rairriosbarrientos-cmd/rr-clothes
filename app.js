'use strict';

/* =========================================================
   Ajustes de respaldo. Si Supabase está configurado,
   se sobrescriben con los del panel (/admin → Ajustes).
   ========================================================= */
const STORE = {
  name: 'RR Clothes',
  whatsapp: '',
  instagram: 'https://instagram.com/',
  freeShipping: 1500,
  fitDiscount: 0.10,
  customPrice: 150,   // costo de nombre o número en la espalda
  customMax: 12,
  scratch: true,      // rasca y gana encendido
  dropName: '', dropAt: null, dropNote: '',
};

/* Sin catálogo de respaldo: las prendas se suben desde /admin. */
const FALLBACK = [];

/* =========================================================
   Utilidades
   ========================================================= */
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const MXN = (() => {
  try { return new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN', minimumFractionDigits: 0, maximumFractionDigits: 0 }); }
  catch { return null; }
})();
const money = n => { const v = Math.round(Number(n) || 0); return MXN ? MXN.format(v) : '$' + v.toLocaleString('es-MX'); };
const esc = s => String(s ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const norm = s => String(s).toLocaleLowerCase('es').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
/* WhatsApp México: 52 + 10 dígitos. El "1" de 521 es formato viejo y rompe el enlace. */
const waNumber = n => { const d = String(n || '').replace(/\D/g, ''); return /^521\d{10}$/.test(d) ? '52' + d.slice(3) : /^\d{10}$/.test(d) ? '52' + d : d; };

let PRODUCTS = [];
let VARIANTS = [];
const byId = id => PRODUCTS.find(p => p.id === id);
const colorOf = (p, c) => (p && p.colors.find(x => x.key === c)) || null;
const colorName = (p, c) => (colorOf(p, c) || { name: c }).name;
const modelOf = (p, c) => (p && p.models && p.models[c]) || '';
/* Las fotos generadas (hf_*.png) tienen al lado una versión ligera *_min.webp para las tarjetas */
const thumb = u => /\/hf_[^/]+\.png$/.test(u) ? u.replace(/\.png$/, '_min.webp') : u;
const img = (pid, c) => { const col = colorOf(byId(pid), c); return col ? col.image : ''; };
/* Inventario: null = no se controla; número = piezas que quedan de ese color y talla */
const left = (p, c, s) => {
  const st = p.stock;
  if (!st || typeof st !== 'object' || !st[c] || typeof st[c] !== 'object' || !(s in st[c])) return null;
  return Math.max(0, Number(st[c][s]) || 0);
};
const isOut = (p, c, s) => p.soldOut.includes(s) || left(p, c, s) === 0;
const colorLeft = (p, c) => { const v = p.sizes.map(s => left(p, c, s)); return v.some(x => x === null) ? null : v.reduce((a, b) => a + b, 0); };
/* Las fotos JPG no traen fondo transparente: se muestran a todo el recuadro */
const isPhoto = url => /\.jpe?g(\?|$)/i.test(url);
const imgBox = url => isPhoto(url) ? ' is-photo' : '';
const available = (p, c) => p.sizes.filter(s => !isOut(p, c, s));

/* =========================================================
   Color dominante de cada prenda (tiñe destacados y ficha)
   ========================================================= */
const PAPER = [236, 235, 230]; // hueso de RR
const tintCache = new Map();
const mix = (a, b, t) => a.map((v, i) => Math.round(v * (1 - t) + b[i] * t));
const rgb = c => `rgb(${c[0]} ${c[1]} ${c[2]})`;
const lum = c => (0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2]) / 255;

function tintOf(url) {
  if (!url || isPhoto(url)) return Promise.resolve(null);
  if (tintCache.has(url)) return tintCache.get(url);
  const job = new Promise(resolve => {
    const im = new Image();
    im.crossOrigin = 'anonymous';
    im.decoding = 'async';
    im.onload = () => {
      try {
        const c = document.createElement('canvas');
        c.width = c.height = 40;
        const ctx = c.getContext('2d', { willReadFrequently: true });
        ctx.drawImage(im, 0, 0, 40, 40);
        const d = ctx.getImageData(0, 0, 40, 40).data;
        let r = 0, g = 0, b = 0, n = 0;
        for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 200) { r += d[i]; g += d[i + 1]; b += d[i + 2]; n++; }
        resolve(n > 20 ? [r / n, g / n, b / n].map(Math.round) : null);
      } catch { resolve(null); } // imagen sin CORS: se queda neutro
    };
    im.onerror = () => resolve(null);
    im.src = url;
  });
  tintCache.set(url, job);
  return job;
}
const stageTint = c => rgb(mix(c, PAPER, lum(c) < 0.25 ? 0.72 : 0.8));
/* Letras: sombra más profunda del color para que la prenda resalte encima */
const wordTint = c => rgb(lum(c) < 0.16 ? c : mix(c, [0, 0, 0], lum(c) > 0.6 ? 0.34 : 0.58));

/* =========================================================
   Carga del catálogo (Supabase → respaldo)
   ========================================================= */
function fromRow(r) {
  const colors = (Array.isArray(r.colors) ? r.colors : [])
    .filter(c => c && c.key && c.image)
    .map(c => ({ key: String(c.key), name: String(c.name || c.key), image: String(c.image) }));
  return {
    id: String(r.slug), name: String(r.name), cat: String(r.category),
    slot: ['top', 'layer', 'cap', 'bottom'].includes(r.slot) ? r.slot : 'none',
    gender: ['mujer', 'hombre'].includes(r.gender) ? r.gender : 'unisex',
    price: Number(r.price) || 0,
    compareAt: r.compare_at && Number(r.compare_at) > Number(r.price) ? Number(r.compare_at) : null,
    tag: r.tag || '', desc: r.description || '',
    details: Array.isArray(r.details) ? r.details : [],
    sizes: Array.isArray(r.sizes) && r.sizes.length ? r.sizes : ['Única'],
    soldOut: Array.isArray(r.sold_out) ? r.sold_out : [],
    colors, guide: Array.isArray(r.guide) ? r.guide : [],
    // Fotos de un modelo usando cada color: { color_key: url }
    models: r.model_images && typeof r.model_images === 'object' ? Object.fromEntries(Object.entries(r.model_images).filter(([, u]) => typeof u === 'string' && u)) : {},
    featured: !!r.featured,
    edition: Math.max(0, Number(r.edition_size) || 0),  // "Quedan X de N"
    custom: !!r.customizable,                          // nombre o número en la espalda
    stock: r.stock && typeof r.stock === 'object' ? r.stock : null,
    created: r.created_at ? Date.parse(r.created_at) : 0,
  };
}

async function loadCatalog() {
  const cfg = window.RR_CONFIG || {};
  if (!cfg.supabaseUrl || !cfg.supabaseAnonKey) return { products: FALLBACK, source: 'local' };
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 6000);
  const headers = { apikey: cfg.supabaseAnonKey, Authorization: `Bearer ${cfg.supabaseAnonKey}` };
  const base = cfg.supabaseUrl.replace(/\/$/, '') + '/rest/v1';
  try {
    const [pr, st] = await Promise.all([
      fetch(`${base}/rr_products?select=*&active=eq.true&order=sort.asc,created_at.asc`, { headers, signal: ctrl.signal }),
      fetch(`${base}/rr_store_settings?select=*&id=eq.1`, { headers, signal: ctrl.signal }),
    ]);
    if (!pr.ok) throw new Error(`products ${pr.status}`);
    const rows = await pr.json();
    if (st.ok) {
      const s = (await st.json())[0];
      if (s) {
        STORE.name = s.name || STORE.name;
        STORE.whatsapp = s.whatsapp || STORE.whatsapp;
        STORE.instagram = s.instagram || STORE.instagram;
        STORE.freeShipping = Number(s.free_shipping) || 0;
        STORE.fitDiscount = Number(s.fit_discount) || 0;
        STORE.customPrice = Math.max(0, Number(s.custom_price) || 0);
        STORE.customMax = Math.max(1, Number(s.custom_max) || 12);
        STORE.scratch = s.scratch_enabled !== false;
        STORE.dropName = s.drop_name || ''; STORE.dropAt = s.drop_at || null; STORE.dropNote = s.drop_note || '';
      }
    }
    return { products: rows.map(fromRow).filter(p => p.colors.length), source: 'supabase' };
  } catch (err) {
    console.warn('Catálogo de respaldo:', err);
    return { products: FALLBACK, source: 'local' };
  } finally { clearTimeout(timer); }
}

/* =========================================================
   Estado
   ========================================================= */
let category = 'Todo';
let query = '';
let bag = loadBag();
/* Cupón activo (del rasca y gana o escrito a mano): { code, kind: 'pct' | 'envio', value } */
let COUPON = (() => { try { const c = JSON.parse(localStorage.getItem('rr-coupon') || 'null'); return c && c.code ? c : null; } catch { return null; } })();
function setCoupon(c) { COUPON = c && c.code ? c : null; try { localStorage.setItem('rr-coupon', JSON.stringify(COUPON)); } catch { /* sin almacenamiento */ } }
const couponOff = sub => COUPON && COUPON.kind === 'pct' ? Math.round(sub * COUPON.value / 100) : 0;
const couponLabel = c => c.kind === 'envio' ? 'Envío gratis' : `−${c.value}%`;
let toastTimer;

function loadBag() {
  try { const v = JSON.parse(localStorage.getItem('rr-bag') || '[]'); return Array.isArray(v) ? v : []; }
  catch { return []; }
}
function saveBag() { try { localStorage.setItem('rr-bag', JSON.stringify(bag)); } catch { /* sin almacenamiento */ } }

/* Quita de la bolsa lo que ya no existe o se agotó */
function pruneBag() {
  const ok = (pid, c, size) => { const p = byId(pid); return !!(p && colorOf(p, c) && p.sizes.includes(size) && !isOut(p, c, size)); };
  const before = bag.length;
  bag = bag.filter(l => l.type === 'fit'
    ? Array.isArray(l.parts) && l.parts.every(x => { const p = byId(x.pid); return p && ok(x.pid, x.c, lineSize(x, l)); })
    : ok(l.pid, l.c, l.size));
  if (bag.length < before) toast('Quitamos de tu bolsa algo que ya no está disponible');
}

function toast(msg) {
  clearTimeout(toastTimer);
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('on');
  toastTimer = setTimeout(() => t.classList.remove('on'), 2600);
}

function withTransition(fn) {
  if (document.startViewTransition && !reduced) document.startViewTransition(fn);
  else fn();
}

/* =========================================================
   Diálogos
   ========================================================= */
function open(id) {
  const d = document.getElementById(id);
  if (!d.open) d.showModal();
  document.body.classList.add('locked');
  updateBagbar();
}
function close(d) { if (d && d.open) d.close(); }
$$('dialog').forEach(d => {
  d.addEventListener('close', () => { if (!$('dialog[open]')) document.body.classList.remove('locked'); updateBagbar(); });
  d.addEventListener('click', e => { if (e.target === d) close(d); });
});

/* =========================================================
   Tienda
   ========================================================= */
const isNew = p => p.created && Date.now() - p.created < 14 * 864e5; // subida hace menos de 14 días
const priceHTML = p => p.compareAt ? `<s>${money(p.compareAt)}</s> ${money(p.price)}` : money(p.price);

/* Hombre / Mujer: cada lado ve su ropa más lo unisex (como dice /admin) */
const GENDER_KEY = 'rr-gender';
let gender = (() => { try { const g = localStorage.getItem(GENDER_KEY); return g === 'hombre' || g === 'mujer' ? g : 'todo'; } catch { return 'todo'; } })();
const genderOk = p => gender === 'todo' || p.gender === gender || p.gender === 'unisex';
const GENDER_TILES = [['hombre', 'Hombre', ''], ['mujer', 'Mujer', '']];

function setGender(g) {
  gender = g === gender ? 'todo' : g; // tocar el lado activo regresa a todo
  try { localStorage.setItem(GENDER_KEY, gender); } catch { /* sin almacenamiento */ }
  renderFilters();
  withTransition(renderGrid);
}

function renderGender() {
  const box = $('#gender');
  const n = g => VARIANTS.filter(v => v.p.gender === g || v.p.gender === 'unisex').length;
  box.hidden = false;
  box.classList.toggle('picked', gender !== 'todo');
  box.innerHTML = GENDER_TILES.map(([g, t, bg]) => `<button class="gtile" type="button" data-gender="${g}" aria-pressed="${g === gender}" style="--bg:${bg ? `url('${bg}')` : 'none'}"><span class="display">${t}</span><small>${n(g)} prendas</small></button>`).join('')
    + `<button class="gall" type="button" data-gender="todo"${gender === 'todo' ? ' hidden' : ''}>Ver toda la tienda</button>`;
}

function renderFilters() {
  renderGender();
  const gv = VARIANTS.filter(v => genderOk(v.p));
  const cats = ['Todo', ...new Set(gv.map(v => v.p.cat))];
  if (!cats.includes(category)) category = 'Todo';
  $('#filters').innerHTML = cats.map(c => {
    const n = c === 'Todo' ? gv.length : gv.filter(v => v.p.cat === c).length;
    return `<button class="chip" type="button" data-cat="${esc(c)}" aria-pressed="${c === category}">${esc(c)}<sup>${n}</sup></button>`;
  }).join('');
}

function matches(v) {
  if (!genderOk(v.p)) return false;
  if (category !== 'Todo' && v.p.cat !== category) return false;
  if (!query) return true;
  return norm(`${v.p.name} ${v.p.cat} ${v.col.name}`).includes(norm(query));
}

function cardHTML(v) {
  const { p, col } = v;
  const soldOut = !available(p, col.key).length;
  const few = colorLeft(p, col.key);
  const tag = soldOut ? '<span class="tag tag-out">Agotado</span>'
    : few !== null && few <= 3 ? '<span class="tag tag-few">Últimas piezas</span>'
    : p.compareAt ? `<span class="tag tag-sale">−${Math.round((1 - p.price / p.compareAt) * 100)}%</span>`
    : (v.i === 0 && (p.tag || isNew(p)) ? `<span class="tag">${esc(p.tag || 'Nuevo')}</span>` : '');
  const quick = soldOut ? '' : `<div class="quick" role="group" aria-label="Agregar rápido"><span>Agregar</span>${p.sizes.map(s =>
    `<button type="button" data-quick="${esc(p.id)}|${esc(col.key)}|${esc(s)}" ${isOut(p, col.key, s) ? 'disabled' : ''} aria-label="Agregar ${esc(p.name)} ${esc(col.name)} talla ${esc(s)}">${esc(s)}</button>`).join('')}</div>`;
  return `<article class="card${soldOut ? ' is-out' : ''}" style="--vt:c-${esc(p.id)}-${esc(col.key)}">
    <button class="card-open" type="button" data-open="${esc(p.id)}|${esc(col.key)}" aria-label="Ver ${esc(p.name)} en ${esc(col.name)}, ${money(p.price)}">
      <div class="card-img${imgBox(col.image)}${modelOf(p, col.key) ? ' has-model' : ''}">${tag}<img src="${esc(col.image)}" alt="" loading="lazy" decoding="async" width="600" height="600">${modelOf(p, col.key) ? `<img class="card-model" src="${esc(thumb(modelOf(p, col.key)))}" alt="" loading="lazy" decoding="async">` : ''}</div>
      <div class="card-meta"><h3>${esc(p.name)}</h3><span class="c">${esc(col.name)}</span><span class="pr">${priceHTML(p)}</span></div>
    </button>${quick}
  </article>`;
}

function renderGrid() {
  const list = VARIANTS.filter(matches);
  $('#grid').innerHTML = list.map(cardHTML).join('');
  $('#grid').removeAttribute('aria-busy');
  revealCards();
  $('#empty').hidden = list.length > 0;
  $('#empty-q').textContent = query;
  $$('#filters .chip').forEach(b => b.setAttribute('aria-pressed', b.dataset.cat === category));
}

function renderSkeleton() {
  $('#grid').setAttribute('aria-busy', 'true');
  $('#grid').innerHTML = Array.from({ length: 8 }, () => '<div class="card skel"><div class="card-img"></div><div class="card-meta"><i></i><i></i></div></div>').join('');
}

function setCategory(c) {
  category = c; query = '';
  withTransition(renderGrid);
}

/* =========================================================
   Producto
   ========================================================= */
let cur = null; // { p, c, size }

function openProduct(pid, c) {
  const p = byId(pid);
  if (!p) return;
  const ck = colorOf(p, c) ? c : p.colors[0].key;
  const avail = available(p, ck);
  cur = { p, c: ck, size: p.sizes.length === 1 && avail.length === 1 ? avail[0] : null, custom: '' };
  const col = colorOf(p, cur.c);
  const guide = p.guide.length ? `<details class="guide"><summary>Guía de tallas</summary>
      <table><thead><tr><th>Talla</th><th>Pecho</th><th>Largo</th></tr></thead>
      <tbody>${p.guide.map(g => `<tr><td>${esc(g[0])}</td><td>${esc(g[1])} cm</td><td>${esc(g[2])} cm</td></tr>`).join('')}</tbody>
      <caption>Medidas de la prenda extendida, pecho de axila a axila.</caption></table></details>` : '';
  $('#p-body').innerHTML = `
    <div class="p-gallery${imgBox(col.image)}" id="p-gallery"><img id="p-img" src="${esc(col.image)}" alt="${esc(p.name)} en color ${esc(col.name)}">
      <img id="p-model" class="p-model" alt="" hidden>
      <div class="p-views" id="p-views" role="group" aria-label="Cómo verla" hidden><button type="button" data-view="model">Modelada</button><button type="button" data-view="item">Prenda</button></div></div>
    <div class="p-info">
      <p class="crumb">${esc(p.cat)}</p>
      <h2 id="p-name">${esc(p.name)}</h2>
      ${p.desc ? `<p class="d">${esc(p.desc)}</p>` : ''}
      ${p.details.length ? `<ul>${p.details.map(d => `<li>${esc(d)}</li>`).join('')}</ul>` : ''}
    </div>
    <div class="p-buy">
      <p class="p-price">${priceHTML(p)}</p>
      ${editionHTML(p)}
      <div><p class="lbl">Color <span id="p-color">${esc(col.name)}</span></p>
        <div class="colors" role="group" aria-label="Color">${p.colors.map(k =>
          `<button class="color" type="button" data-color="${esc(k.key)}" aria-pressed="${k.key === cur.c}" aria-label="${esc(k.name)}"><img src="${esc(k.image)}" alt=""></button>`).join('')}</div></div>
      <div><p class="lbl">Talla</p>
        <div class="sizes" role="group" aria-label="Talla">${p.sizes.map(s =>
          `<button class="size" type="button" data-size="${esc(s)}" aria-pressed="${s === cur.size}" ${isOut(p, cur.c, s) ? 'disabled aria-label="' + esc(s) + ', agotada"' : ''}>${esc(s)}</button>`).join('')}</div>
        <p class="size-msg" id="size-msg">${!avail.length ? 'Agotado en todas las tallas.' : cur.size ? `Talla ${esc(cur.size)}.` : 'Elige tu talla.'}</p></div>
      ${guide}
      ${p.sizes.length > 1 ? '<button class="sizehelp-btn" type="button" data-sizehelp>¿Qué talla soy? <span>Calcúlala en 10 segundos</span></button>' : ''}
      ${customHTML(p)}
      <div class="p-cta"><button class="btn btn-dark btn-wide" id="p-add" type="button" ${avail.length ? '' : 'disabled'}>${avail.length ? `Agregar a la bolsa · ${money(p.price)}` : 'Agotado'}</button></div>
    </div>`;
  open('product');
  $('#product').scrollTop = 0;
  paintSheet(col.image);
  paintModel();
  // Deslizar la foto cambia entre el modelo y la prenda
  const g = $('#p-gallery');
  let x0 = null;
  g.addEventListener('touchstart', e => { x0 = e.touches[0].clientX; }, { passive: true });
  g.addEventListener('touchend', e => {
    if (x0 === null || !modelOf(cur.p, cur.c)) return;
    const dx = e.changedTouches[0].clientX - x0; x0 = null;
    if (Math.abs(dx) > 40) { cur.view = cur.view === 'model' ? 'item' : 'model'; paintModel(); }
  }, { passive: true });
}

/* Piezas numeradas: "Quedan X de N" con el inventario real de todos los colores y tallas */
function editionHTML(p) {
  if (!p.edition || !p.stock) return '';
  const leftAll = p.colors.reduce((a, c) => a + (colorLeft(p, c.key) || 0), 0);
  const n = Math.min(p.edition, leftAll);
  return `<div class="edition"><p><b>Edición limitada</b> · Quedan <strong>${n}</strong> de ${p.edition}</p><div class="ed-bar"><i style="transform:scaleX(${(n / p.edition).toFixed(3)})"></i></div></div>`;
}
/* Personaliza tu prenda: nombre o número en la espalda */
function customHTML(p) {
  if (!p.custom) return '';
  return `<div class="custom" id="custom">
    <p class="lbl">Personalízala <span>+${money(STORE.customPrice)}</span></p>
    <div class="custom-prev" id="custom-prev" aria-hidden="true"><span id="custom-txt">TU NOMBRE</span></div>
    <label class="sr-only" for="custom-in">Nombre o número para la espalda</label>
    <input id="custom-in" type="text" maxlength="${STORE.customMax}" placeholder="Nombre o número (opcional)" autocomplete="off" autocapitalize="characters" enterkeyhint="done">
    <p class="fine">Hasta ${STORE.customMax} letras o números. Se estampa en la espalda.</p>
  </div>`;
}

/* Muestra al modelo con el color actual, si hay foto; si no, solo la prenda */
function paintModel() {
  const m = modelOf(cur.p, cur.c), el = $('#p-model'), g = $('#p-gallery');
  if (!el) return;
  if (!cur.view) cur.view = 'model';
  const show = !!m && cur.view === 'model';
  if (m && el.getAttribute('src') !== m) el.src = m;
  el.alt = m ? `${cur.p.name} en color ${colorName(cur.p, cur.c)}, modelada` : '';
  el.hidden = !show;
  g.classList.toggle('show-model', show);
  g.classList.toggle('has-model', !!m);
  $('#p-views').hidden = !m;
  $$('#p-views [data-view]').forEach(b => b.setAttribute('aria-pressed', b.dataset.view === (show ? 'model' : 'item')));
}

function paintSheet(url) {
  const g = $('#p-gallery');
  g.style.removeProperty('--tint');
  tintOf(url).then(c => { if (c && cur && img(cur.p.id, cur.c) === url) g.style.setProperty('--tint', stageTint(c)); });
}

function setColor(k) {
  if (!cur || k === cur.c) return;
  const col = colorOf(cur.p, k);
  if (!col) return;
  cur.c = k;
  const el = $('#p-img');
  el.classList.add('swap');
  const next = new Image();
  next.src = col.image;
  const done = () => { $('#p-gallery').classList.toggle('is-photo', isPhoto(col.image)); el.src = col.image; el.alt = `${cur.p.name} en color ${col.name}`; requestAnimationFrame(() => el.classList.remove('swap')); };
  next.decode ? next.decode().then(done, done) : (next.onload = done);
  $('#p-color').textContent = col.name;
  paintSheet(col.image);
  paintModel();
  refreshSizes();
  $$('#p-body [data-color]').forEach(b => b.setAttribute('aria-pressed', b.dataset.color === k));
}

function setSize(s) {
  if (isOut(cur.p, cur.c, s)) return;
  cur.size = s;
  $$('#p-body [data-size]').forEach(b => b.setAttribute('aria-pressed', b.dataset.size === s));
  const m = $('#size-msg'); m.classList.remove('err');
  const n = left(cur.p, cur.c, s);
  m.textContent = n !== null && n <= 3 ? `¡${n === 1 ? 'Queda 1' : `Quedan ${n}`} en talla ${s}!` : `Talla ${s}.`;
}

/* Al cambiar de color, las tallas disponibles cambian */
function refreshSizes() {
  const avail = available(cur.p, cur.c);
  $$('#p-body [data-size]').forEach(b => {
    const out = isOut(cur.p, cur.c, b.dataset.size);
    b.disabled = out;
    if (out) b.setAttribute('aria-label', `${b.dataset.size}, agotada`); else b.removeAttribute('aria-label');
  });
  if (cur.size && isOut(cur.p, cur.c, cur.size)) cur.size = null;
  if (!cur.size && cur.p.sizes.length === 1 && avail.length === 1) cur.size = avail[0];
  $$('#p-body [data-size]').forEach(b => b.setAttribute('aria-pressed', b.dataset.size === cur.size));
  const m = $('#size-msg'); m.classList.remove('err');
  if (!avail.length) m.textContent = 'Este color está agotado.';
  else if (cur.size) setSize(cur.size);
  else m.textContent = 'Elige tu talla.';
  const add = $('#p-add');
  add.disabled = !avail.length;
  add.textContent = avail.length ? `Agregar a la bolsa · ${money(cur.p.price + (cur.custom ? STORE.customPrice : 0))}` : 'Agotado en este color';
}

/* =========================================================
   Bolsa
   ========================================================= */
function addItem(pid, c, size, silent, custom = '') {
  const p = byId(pid);
  if (!p || !colorOf(p, c) || isOut(p, c, size)) return;
  custom = p.custom ? String(custom || '').trim().toUpperCase().slice(0, STORE.customMax) : '';
  const key = `${pid}|${c}|${size}|${custom}`;
  const found = bag.find(l => l.type === 'item' && l.key === key);
  const n = left(p, c, size);
  if (n !== null && inBag(pid, c, size) >= n) { toast(`Solo ${n === 1 ? 'queda 1' : `quedan ${n}`} de ${p.name} ${colorName(p, c)} en talla ${size}`); return; }
  if (found) found.qty++;
  else bag.push({ type: 'item', key, pid, c, size, qty: 1, custom });
  commit();
  if (!silent) toast(`${p.name} ${colorName(p, c)}, talla ${size}, en tu bolsa`);
}

/* Cuántas piezas de un color/talla ya hay en la bolsa (sueltas o dentro de fits) */
function inBag(pid, c, size) {
  return bag.reduce((n, l) => n + (l.type === 'fit'
    ? l.parts.filter(x => x.pid === pid && x.c === c && lineSize(x, l) === size).length * l.qty
    : (l.pid === pid && l.c === c && l.size === size ? l.qty : 0)), 0);
}

function linePrice(l) {
  if (l.type === 'fit') {
    const base = l.parts.reduce((s, x) => s + byId(x.pid).price, 0);
    return { unit: Math.round(base * (1 - STORE.fitDiscount)), base };
  }
  const pr = byId(l.pid).price + (l.custom ? STORE.customPrice : 0);
  return { unit: pr, base: pr };
}

function totals() {
  let sub = 0, full = 0, n = 0;
  bag.forEach(l => { const { unit, base } = linePrice(l); sub += unit * l.qty; full += base * l.qty; n += l.qty * (l.type === 'fit' ? l.parts.length : 1); });
  return { sub, save: full - sub, n };
}

function commit(quiet) {
  bag = bag.filter(l => l.qty > 0);
  order = null; orderErr = '';
  saveBag();
  const { n } = totals();
  const cnt = $('#bag-count');
  cnt.textContent = n;
  if (!quiet) { cnt.classList.remove('bump'); void cnt.offsetWidth; cnt.classList.add('bump'); }
  $('#bag-open').setAttribute('aria-label', `Abrir bolsa, ${n} ${n === 1 ? 'artículo' : 'artículos'}`);
  if ($('#bag').open) renderBag();
  updateBagbar();
}

const partsText = l => l.parts.map(x => `${byId(x.pid).name} ${colorName(byId(x.pid), x.c)} (${lineSize(x, l)})`).join(', ');

function renderBag() {
  const { sub, save: saved, n } = totals();
  $('#bag-n').textContent = n ? `(${n})` : '';
  const left = STORE.freeShipping - sub;
  $('#ship').innerHTML = !bag.length || !STORE.freeShipping ? '' :
    `${left > 0 ? `Te faltan <b>${money(left)}</b> para el envío gratis.` : '<b>Tu envío es gratis.</b>'}
     <div class="bar"><i style="transform:scaleX(${Math.min(1, sub / STORE.freeShipping)})"></i></div>`;

  if (!bag.length) {
    $('#bag-lines').innerHTML = `<div class="bag-empty"><h3>Tu bolsa está vacía</h3><p>Elige algo de la tienda o arma un fit completo.</p><button class="btn btn-dark" type="button" data-go="#tienda">Ir a la tienda</button></div>`;
    $('#bag-foot').innerHTML = '';
    return;
  }

  $('#bag-lines').innerHTML = bag.map((l, i) => {
    const { unit } = linePrice(l);
    if (l.type === 'fit') {
      return `<div class="line"><div class="thumb fitthumb">${l.parts.map(x => `<img src="${esc(img(x.pid, x.c))}" alt="">`).join('')}</div>
        <div><h3>Fit completo</h3><p class="v">${esc(partsText(l))}.</p>${lineBottom(i, l, unit)}</div></div>`;
    }
    const p = byId(l.pid);
    return `<div class="line"><div class="thumb${imgBox(img(l.pid, l.c))}"><img src="${esc(img(l.pid, l.c))}" alt=""></div>
      <div><h3>${esc(p.name)}</h3><p class="v">${esc(colorName(p, l.c))}, talla ${esc(l.size)}${l.custom ? ` · Espalda: “${esc(l.custom)}”` : ''}</p>${lineBottom(i, l, unit)}</div></div>`;
  }).join('');

  const off = couponOff(sub);
  const freeShip = (STORE.freeShipping && sub >= STORE.freeShipping) || (COUPON && COUPON.kind === 'envio');
  $('#bag-foot').innerHTML = `
    ${saved ? `<div class="sum save"><span>Ahorro por fit</span><span>−${money(saved)}</span></div>` : ''}
    ${COUPON ? `<div class="sum save coupon-on"><span>Cupón ${esc(COUPON.code)} <button type="button" class="rm" data-uncoupon>Quitar</button></span><span>${COUPON.kind === 'envio' ? 'Envío gratis' : `−${money(off)}`}</span></div>`
      : `<form class="coupon-form" id="coupon-form"><label class="sr-only" for="coupon-in">Cupón</label><input id="coupon-in" placeholder="¿Tienes cupón?" autocomplete="off" autocapitalize="characters" maxlength="20"><button class="btn" type="submit">Aplicar</button></form><p class="fine err-msg" id="coupon-err" hidden></p>`}
    <div class="sum total"><span>Total</span><span>${money(sub - off)}</span></div>
    <p class="fine">${freeShip ? 'Envío gratis incluido.' : 'El envío se calcula en el chat según tu código postal.'}</p>
    <div id="checkout-box">${checkoutHTML()}</div>`;
}

function lineBottom(i, l, unit) {
  return `<div class="line-bottom"><div class="qty">
      <button type="button" data-q="${i}" data-d="-1" aria-label="Quitar uno">−</button><span>${l.qty}</span>
      <button type="button" data-q="${i}" data-d="1" aria-label="Agregar uno">+</button></div>
      <span>${money(unit * l.qty)}</span></div>
    <button class="rm" type="button" data-rm="${i}">Eliminar</button>`;
}

let order = null;   // { id, code } del pedido guardado para la bolsa actual
let orderBusy = false;
let orderErr = '';

function checkoutHTML() {
  if (order) return `
    <div class="order-ok">
      <p><b>Pedido ${esc(order.code)} listo.</b> Ábrelo en WhatsApp y dale enviar.</p>
      <a class="btn btn-dark btn-wide wa" id="checkout" href="${esc(checkoutUrl(order))}" target="_blank" rel="noopener">Abrir WhatsApp</a>
    </div>`;
  return `
    ${orderErr ? `<p class="fine err-msg">${esc(orderErr)}</p>` : ''}
    <button class="btn btn-dark btn-wide wa" id="place-order" type="button" ${orderBusy ? 'disabled' : ''}>${orderBusy ? 'Preparando tu pedido…' : 'Enviar pedido por WhatsApp'}</button>
    <p class="fine">Te llega el pedido con link a las fotos de cada prenda.</p>
    ${orderErr ? `<a class="fine" href="${esc(checkoutUrl(null))}" target="_blank" rel="noopener">O mándalo solo como texto</a>` : ''}`;
}

const orderLink = id => `${location.origin}${location.pathname.replace(/[^/]*$/, '')}pedido/?id=${encodeURIComponent(id)}`;

async function placeOrder() {
  const cfg = window.RR_CONFIG || {};
  if (!cfg.supabaseUrl || !cfg.supabaseAnonKey) { order = { id: '', code: '' }; $('#checkout-box').innerHTML = checkoutHTML(); return; }
  orderBusy = true; orderErr = ''; $('#checkout-box').innerHTML = checkoutHTML();
  const lines = bag.map(l => l.type === 'fit'
    ? { type: 'fit', parts: l.parts.map(x => ({ slug: x.pid, color: x.c, size: lineSize(x, l) })), size: l.size, qty: l.qty }
    : { type: 'item', slug: l.pid, color: l.c, size: l.size, qty: l.qty, custom: l.custom || '' });
  try {
    const res = await fetch(cfg.supabaseUrl.replace(/\/$/, '') + '/rest/v1/rpc/rr_create_order', {
      method: 'POST',
      headers: { apikey: cfg.supabaseAnonKey, Authorization: `Bearer ${cfg.supabaseAnonKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_lines: lines, p_coupon: COUPON ? COUPON.code : '' }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.message || 'No se pudo guardar el pedido');
    order = { id: data.id, code: data.code };
  } catch (err) {
    if (/cup[oó]n/i.test(err.message)) { setCoupon(null); orderErr = 'Ese cupón ya se acabó. Lo quitamos; vuelve a enviar tu pedido.'; renderBag(); }
    else orderErr = /disponible|agotada|inválid|quedan|espalda|personalizar/i.test(err.message) ? `${err.message}. Revisa tu bolsa.` : 'No pudimos guardar el pedido. Intenta otra vez.';
  }
  orderBusy = false;
  if ($('#checkout-box')) $('#checkout-box').innerHTML = checkoutHTML();
}

function orderSent() {
  const code = order && order.code;
  bag = []; order = null; orderErr = '';
  setCoupon(null); // el cupón ya se usó en este pedido
  commit(true);
  renderBag();
  $('#bag-lines').innerHTML = `<div class="bag-empty"><h3>¡Gracias!${code ? ` Pedido ${esc(code)}` : ''}</h3><p>Te contestamos por WhatsApp para confirmar existencias, pago y envío.</p><button class="btn btn-dark" type="button" data-go="#tienda">Seguir viendo</button></div>`;
}

function checkoutUrl(ord) {
  const { sub, save: saved } = totals();
  const rows = bag.map(l => {
    const { unit } = linePrice(l);
    if (l.type === 'fit') return `• Fit completo: ${partsText(l)} ×${l.qty}: ${money(unit * l.qty)}`;
    const p = byId(l.pid);
    return `• ${p.name} ${colorName(p, l.c)}, talla ${l.size}${l.custom ? `, espalda “${l.custom}”` : ''} ×${l.qty}: ${money(unit * l.qty)}`;
  });
  const lines = ord && ord.id
    ? [`Hola ${STORE.name}, quiero hacer este pedido (${ord.code}):`, `Fotos del pedido: ${orderLink(ord.id)}`, '', ...rows, '']
    : [`Hola ${STORE.name}, quiero hacer este pedido:`, '', ...rows, ''];
  if (saved) lines.push(`Ahorro por fit: −${money(saved)}`);
  if (COUPON) lines.push(`Cupón ${COUPON.code}: ${COUPON.kind === 'envio' ? 'envío gratis' : `−${money(couponOff(sub))}`}`);
  lines.push(`Total: ${money(sub - couponOff(sub))}`);
  lines.push((STORE.freeShipping && sub >= STORE.freeShipping) || (COUPON && COUPON.kind === 'envio') ? 'Con envío gratis.' : 'Mi código postal es: ');
  return `https://wa.me/${waNumber(STORE.whatsapp)}?text=${encodeURIComponent(lines.join('\n'))}`;
}

/* =========================================================
   Arma tu fit
   ========================================================= */
const SLOTS = ['cap', 'top', 'layer', 'bottom'];
const fit = { cap: null, top: null, layer: null, bottom: null, size: 'M', size2: '' };
const slotVariants = slot => VARIANTS.filter(v => v.p.slot === slot && available(v.p, v.col.key).length);
const partSize = (p, size) => p.sizes.length === 1 ? p.sizes[0] : size;
/* El pantalón ("bottom") lleva su propia talla; gorra, arriba y capa comparten la de arriba */
const slotSize = slot => slot === 'bottom' ? fit.size2 : fit.size;
const fitPartSize = (slot, p) => partSize(p, slotSize(slot));
const lineSize = (x, l) => x.s || partSize(byId(x.pid), l.size);
const SLOT_NONE = { cap: 'Sin gorra', layer: 'Sin capa', bottom: 'Sin pantalón' };

function initFit() {
  const hasTop = slotVariants('top').length > 0;
  $('#fit').hidden = !hasTop;
  $$('a[href="#fit"]').forEach(a => { a.hidden = !hasTop; });
  if (!hasTop) return;
  SLOTS.forEach(slot => { const v = slotVariants(slot)[0]; fit[slot] = v ? [v.p.id, v.col.key] : null; });
  $$('.fit-row').forEach(row => {
    const slot = $('.fit-opts', row)?.dataset.slot;
    if (slot && slot !== 'top') row.hidden = !slotVariants(slot).length;
  });
  const allSizes = [...new Set(PRODUCTS.filter(p => ['top', 'layer', 'cap'].includes(p.slot) && p.sizes.length > 1).flatMap(p => p.sizes))];
  if (!allSizes.includes(fit.size)) fit.size = allSizes[0] || 'Única';
  const sizes2 = [...new Set(PRODUCTS.filter(p => p.slot === 'bottom' && p.sizes.length > 1).flatMap(p => p.sizes))];
  if (!sizes2.includes(fit.size2)) fit.size2 = sizes2[0] || 'Única';
  $$('.fit-opts').forEach(box => {
    const slot = box.dataset.slot;
    const none = slot !== 'top' ? `<button class="opt opt-none" type="button" data-fit="${slot}|none" aria-pressed="false">${SLOT_NONE[slot]}</button>` : '';
    box.innerHTML = slotVariants(slot).map(v => `<button class="opt" type="button" data-fit="${slot}|${esc(v.p.id)}|${esc(v.col.key)}" aria-pressed="false" aria-label="${esc(v.p.name)} ${esc(v.col.name)}"><img src="${esc(v.col.image)}" alt=""></button>`).join('') + none;
  });
  $('#fit-sizes').closest('.fit-row').hidden = !allSizes.length;
  $('#fit-sizes').innerHTML = allSizes.map(s => `<button class="size" type="button" data-fitsize="${esc(s)}" aria-pressed="${s === fit.size}">${esc(s)}</button>`).join('');
  $('#fit-sizes2').innerHTML = sizes2.map(s => `<button class="size" type="button" data-fitsize2="${esc(s)}" aria-pressed="${s === fit.size2}">${esc(s)}</button>`).join('');
  $('#fit-sizes2').closest('.fit-row').dataset.has = sizes2.length ? '1' : '';
  renderFit();
}

function fitProblem() {
  for (const slot of SLOTS) {
    if (!fit[slot]) continue;
    const p = byId(fit[slot][0]);
    const s = fitPartSize(slot, p);
    if (!p.sizes.includes(s)) return `${p.name} no viene en ${s}`;
    if (isOut(p, fit[slot][1], s)) return `${p.name} ${colorName(p, fit[slot][1])} está agotada en ${s}`;
  }
  return '';
}

function renderFit(changed) {
  SLOTS.forEach(slot => {
    const el = $(`.fl[data-slot="${slot}"]`);
    const v = fit[slot];
    const key = v ? `${slot}|${v[0]}|${v[1]}` : `${slot}|none`;
    $$(`.fit-opts[data-slot="${slot}"] .opt`).forEach(b => b.setAttribute('aria-pressed', b.dataset.fit === key));
    if (!v) { el.classList.add('gone'); return; }
    const src = img(v[0], v[1]);
    if (slot === changed && !reduced) {
      el.classList.add('out');
      setTimeout(() => { el.src = src; el.classList.remove('gone'); requestAnimationFrame(() => requestAnimationFrame(() => el.classList.remove('out'))); }, 180);
    } else { el.src = src; el.classList.remove('gone', 'out'); }
    el.alt = `${byId(v[0]).name} ${colorName(byId(v[0]), v[1])}`;
  });
  $('#fit-stage').classList.toggle('has-bottom', !!fit.bottom);
  const row2 = $('#fit-sizes2').closest('.fit-row');
  row2.hidden = !(fit.bottom && row2.dataset.has);
  const parts = SLOTS.filter(s => fit[s]).map(s => fit[s]);
  const base = parts.reduce((s, x) => s + byId(x[0]).price, 0);
  const full = parts.length >= 3 && STORE.fitDiscount > 0;
  const price = full ? Math.round(base * (1 - STORE.fitDiscount)) : base;
  const pct = Math.round(STORE.fitDiscount * 100);
  $('#fit-count').textContent = `${parts.length} ${parts.length === 1 ? 'pieza' : 'piezas'}${full ? ` · −${pct}%` : ''}`;
  $('#fit-was').textContent = full ? money(base) : '';
  $('#fit-price').textContent = money(price);
  const problem = fitProblem();
  const btn = $('#fit-add');
  btn.disabled = !!problem;
  btn.textContent = problem || (parts.length >= 3 ? 'Agregar el fit a la bolsa' : `Agregar ${parts.length} ${parts.length === 1 ? 'pieza' : 'piezas'} a la bolsa`);
}

function shuffleFit() {
  const stage = $('#fit-stage');
  stage.classList.add('shuffling');
  SLOTS.forEach((slot, k) => {
    const opts = slotVariants(slot);
    if (!opts.length) return;
    setTimeout(() => {
      let v = opts[Math.floor(Math.random() * opts.length)];
      if (opts.length > 1 && fit[slot] && v.p.id === fit[slot][0] && v.col.key === fit[slot][1]) v = opts[(opts.indexOf(v) + 1) % opts.length];
      fit[slot] = [v.p.id, v.col.key];
      renderFit(slot);
      if (k === SLOTS.length - 1) setTimeout(() => stage.classList.remove('shuffling'), 400);
    }, reduced ? 0 : k * 160);
  });
}

function addFit() {
  if (fitProblem()) return;
  const parts = SLOTS.filter(s => fit[s]).map(s => ({ pid: fit[s][0], c: fit[s][1], s: fitPartSize(s, byId(fit[s][0])) }));
  if (parts.length >= 3 && STORE.fitDiscount > 0) {
    const key = parts.map(x => `${x.pid}-${x.c}-${x.s}`).join('+');
    const found = bag.find(l => l.type === 'fit' && l.key === key);
    if (found) found.qty++;
    else bag.push({ type: 'fit', key, parts, size: fit.size, qty: 1 });
    commit();
    toast(`Fit completo en tu bolsa, ahorras ${Math.round(STORE.fitDiscount * 100)}%`);
  } else {
    parts.forEach(x => addItem(x.pid, x.c, x.s, true));
    toast(`${parts.length} ${parts.length === 1 ? 'pieza agregada' : 'piezas agregadas'} a tu bolsa`);
  }
}

/* =========================================================
   Búsqueda en vivo
   ========================================================= */
const srHTML = v => `<button class="sr" type="button" data-open="${esc(v.p.id)}|${esc(v.col.key)}"><div class="card-img${imgBox(v.col.image)}"><img src="${esc(v.col.image)}" alt="" loading="lazy"></div><b>${esc(v.p.name)}</b><span>${esc(v.col.name)}, ${money(v.p.price)}</span></button>`;

function renderSearch() {
  const q = $('#q').value.trim();
  const box = $('#search-results');
  if (!q) {
    box.innerHTML = `<p class="hint">Busca por prenda o color.</p>` + VARIANTS.filter(v => v.i === 0).map(srHTML).join('');
    return;
  }
  const list = VARIANTS.filter(v => norm(`${v.p.name} ${v.p.cat} ${v.col.name}`).includes(norm(q)));
  box.innerHTML = list.length ? list.map(srHTML).join('') : `<p class="hint">Nada coincide con “${esc(q)}”. Prueba con otra prenda o color.</p>`;
}

/* =========================================================
   Header y profundidad del hero
   ========================================================= */
const heroEl = () => $('.hero');

function initScroll() {
  const header = $('#header');
  const layers = $$('[data-depth]', $('.hero'));
  let lastY = scrollY, ticking = false;
  const onScroll = () => {
    const y = scrollY;
    const heroH = heroEl().offsetHeight;
    header.classList.toggle('solid', y > heroH - 80);
    header.classList.toggle('hide', y > heroH && y > lastY + 4 && !$('dialog[open]'));
    if (y < lastY - 4) header.classList.remove('hide');
    if (!reduced && y < heroH) layers.forEach(l => { l.style.transform = `translate3d(0,${y * Number(l.dataset.depth)}px,0)`; });
    updateBagbar();
    pinShowcase();
    lastY = y; ticking = false;
  };
  addEventListener('scroll', () => { if (!ticking) { requestAnimationFrame(onScroll); ticking = true; } }, { passive: true });
  onScroll();
}

/* =========================================================
   Eventos
   ========================================================= */
document.addEventListener('click', e => {
  const b = e.target.closest('button, a');
  if (!b || b.disabled) return;
  const d = b.dataset;

  if ('close' in d) return close(b.closest('dialog'));
  if (d.cat) return setCategory(d.cat);
  if (d.open) { const [pid, c] = d.open.split('|'); close($('#search')); return openProduct(pid, c); }
  if (d.quick) { const [pid, c, s] = d.quick.split('|'); return addItem(pid, c, s); }
  if (d.color) return setColor(d.color);
  if (d.size) return setSize(d.size);
  if (d.view) { cur.view = d.view; return paintModel(); }
  if (b.id === 'p-add') {
    if (!cur.size) {
      const m = $('#size-msg'); m.textContent = 'Elige una talla para agregar.'; m.classList.add('err');
      const f = $('#p-body .size:not([disabled])'); f?.focus({ preventScroll: true }); f?.scrollIntoView({ block: 'center', behavior: reduced ? 'auto' : 'smooth' });
      return;
    }
    addItem(cur.p.id, cur.c, cur.size, false, cur.custom); return close($('#product'));
  }
  if (d.fit) {
    const [slot, pid, c] = d.fit.split('|');
    fit[slot] = pid === 'none' ? null : [pid, c];
    return renderFit(slot);
  }
  if (d.fitsize2) { fit.size2 = d.fitsize2; $$('#fit-sizes2 .size').forEach(x => x.setAttribute('aria-pressed', x.dataset.fitsize2 === fit.size2)); return renderFit(); }
  if (d.fitsize) { fit.size = d.fitsize; $$('#fit-sizes .size').forEach(x => x.setAttribute('aria-pressed', x.dataset.fitsize === fit.size)); return renderFit(); }
  if (b.id === 'place-order') return placeOrder();
  if (b.id === 'checkout') { setTimeout(orderSent, 400); return; }
  if (b.id === 'fit-add') return addFit();
  if (b.id === 'fit-shuffle') return shuffleFit();
  if (d.gender) return setGender(d.gender);
  if ('uncoupon' in d) { setCoupon(null); return renderBag(); }
  if (b.id === 'bagbar') { renderBag(); return open('bag'); }
  if (d.sccolor) return swapSlide(d.sccolor);
  if (d.q !== undefined) {
    const l = bag[+d.q];
    if (+d.d > 0 && l.type === 'item') { const n = left(byId(l.pid), l.c, l.size); if (n !== null && inBag(l.pid, l.c, l.size) >= n) return toast(`Solo ${n === 1 ? 'queda 1' : `quedan ${n}`} en talla ${l.size}`); }
    l.qty += +d.d; return commit();
  }
  if (d.rm !== undefined) { bag.splice(+d.rm, 1); return commit(); }
  if (d.go) { close($('#bag')); return document.querySelector(d.go).scrollIntoView({ behavior: reduced ? 'auto' : 'smooth' }); }
  if (b.id === 'clear-search') { query = ''; return withTransition(renderGrid); }
});

$('#bag-open').addEventListener('click', () => { renderBag(); open('bag'); });
document.addEventListener('submit', async e => {
  if (e.target.id !== 'coupon-form') return;
  e.preventDefault();
  const code = $('#coupon-in').value.trim().toUpperCase();
  const msg = $('#coupon-err');
  if (!code) return;
  const cfg = window.RR_CONFIG || {};
  try {
    const res = await fetch(cfg.supabaseUrl.replace(/\/$/, '') + '/rest/v1/rpc/rr_check_coupon', {
      method: 'POST', headers: { apikey: cfg.supabaseAnonKey, Authorization: `Bearer ${cfg.supabaseAnonKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_code: code }) });
    const data = await res.json();
    if (!data || !data.ok) { msg.hidden = false; msg.textContent = 'Ese cupón no existe o ya se acabó.'; return; }
    setCoupon({ code: data.code, kind: data.kind, value: data.value });
    renderBag(); toast(`Cupón ${data.code} aplicado: ${couponLabel(data)}`);
  } catch { msg.hidden = false; msg.textContent = 'No pudimos revisar el cupón. Intenta otra vez.'; }
});
$('#search-open').addEventListener('click', () => { $('#q').value = ''; renderSearch(); open('search'); setTimeout(() => $('#q').focus(), 50); });
$('#q').addEventListener('input', renderSearch);
$('#q').addEventListener('keydown', e => {
  if (e.key !== 'Enter') return;
  query = $('#q').value.trim(); category = 'Todo';
  close($('#search')); renderGrid();
  $('#tienda').scrollIntoView({ behavior: reduced ? 'auto' : 'smooth' });
});

/* =========================================================
   Destacados: nombre gigante detrás de la prenda
   ========================================================= */
let slides = [];
let scIndex = -1;
const pinMQ = matchMedia('(min-width: 1000px)');

function initShowcase() {
  const sec = $('#drop');
  const cut = PRODUCTS.filter(p => p.colors.length && !isPhoto(p.colors[0].image));
  let list = cut.filter(p => p.featured);
  if (!list.length) list = cut.slice(0, 4);
  list = list.slice(0, 8);
  sec.hidden = !list.length;
  $('[data-nav-drop]').hidden = !list.length;
  if (!list.length) return;

  $('#sc-total').textContent = String(list.length).padStart(2, '0');
  $('#sc-dots').innerHTML = list.map(() => '<i></i>').join('');
  $('#sc-track').innerHTML = list.map((p, i) => {
    const col = p.colors[0];
    const longest = Math.max(...p.name.split(/\s+/).map(w => w.length));
    const fs = Math.min(1, 5.4 / Math.max(longest, 1)).toFixed(3);
    const colors = p.colors.filter(c => !isPhoto(c.image));
    return `<article class="slide" data-i="${i}" aria-roledescription="diapositiva" aria-label="${i + 1} de ${list.length}: ${esc(p.name)}">
      <p class="sc-word" aria-hidden="true" style="--fs:${fs}">${esc(p.name)}</p>
      <button class="sc-open" type="button" data-open="${esc(p.id)}|${esc(col.key)}" aria-label="Ver ${esc(p.name)}">
        <img class="sc-img" src="${esc(col.image)}" alt="${esc(p.name)} en ${esc(col.name)}" ${i > 0 ? 'loading="lazy"' : ''} decoding="async">
      </button>
      <div class="sc-meta">
        <div><p class="sc-cat">${esc(p.cat)}</p><h3>${esc(p.name)}</h3><p class="sc-price">${priceHTML(p)}</p></div>
        <div class="sc-right">
          ${colors.length > 1 ? `<div class="sc-colors" role="group" aria-label="Colores">${colors.map((c, k) =>
            `<button type="button" data-sccolor="${i}|${esc(c.key)}" aria-pressed="${k === 0}" aria-label="${esc(c.name)}"><img src="${esc(c.image)}" alt="" loading="lazy"></button>`).join('')}</div>` : ''}
          <button class="btn btn-dark" type="button" data-open="${esc(p.id)}|${esc(col.key)}">Ver prenda</button>
        </div>
      </div>
    </article>`;
  }).join('');
  slides = $$('#sc-track .slide').map((el, i) => ({ el, p: list[i] }));
  slides.forEach(({ el, p }) => paintSlide(el, p.colors[0].image));

  const track = $('#sc-track');
  track.addEventListener('scroll', () => requestAnimationFrame(swipeShowcase), { passive: true });
  track.addEventListener('keydown', e => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    e.preventDefault();
    goSlide(Math.max(0, Math.min(slides.length - 1, scIndex + (e.key === 'ArrowRight' ? 1 : -1))));
  });
  pinMQ.addEventListener('change', layoutShowcase);
  addEventListener('resize', () => requestAnimationFrame(layoutShowcase), { passive: true });
  layoutShowcase();
}

function paintSlide(el, url) {
  tintOf(url).then(c => {
    if (!c) return;
    el.style.setProperty('--bg', stageTint(c));
    el.style.setProperty('--word', wordTint(c));
  });
}

function swapSlide(v) {
  const [i, key] = v.split('|');
  const s = slides[+i];
  if (!s) return;
  const col = colorOf(s.p, key);
  if (!col) return;
  const im = $('.sc-img', s.el);
  im.classList.add('swap');
  const pre = new Image();
  pre.src = col.image;
  const done = () => { im.src = col.image; im.alt = `${s.p.name} en ${col.name}`; requestAnimationFrame(() => im.classList.remove('swap')); };
  pre.decode ? pre.decode().then(done, done) : (pre.onload = done);
  $$('[data-sccolor]', s.el).forEach(b => b.setAttribute('aria-pressed', b.dataset.sccolor === v));
  $$('[data-open]', s.el).forEach(b => { b.dataset.open = `${s.p.id}|${key}`; });
  paintSlide(s.el, col.image);
}

const isPinned = () => pinMQ.matches && !reduced && slides.length > 1;

function layoutShowcase() {
  const sec = $('#drop');
  if (!slides.length) return;
  sec.classList.toggle('pinned', isPinned());
  sec.style.setProperty('--n', slides.length);
  $('#sc-track').style.transform = '';
  if (isPinned()) pinShowcase(); else swipeShowcase();
}

function setOffsets(pos) {
  slides.forEach(({ el }, i) => el.style.setProperty('--o', reduced ? 0 : Math.max(-1.2, Math.min(1.2, i - pos)).toFixed(3)));
  const now = Math.round(pos);
  if (now !== scIndex) {
    scIndex = now;
    $('#sc-now').textContent = String(now + 1).padStart(2, '0');
    $$('#sc-dots i').forEach((d, k) => d.classList.toggle('on', k === now));
  }
}

function swipeShowcase() {
  if (!slides.length || isPinned()) return;
  const t = $('#sc-track');
  setOffsets(t.scrollLeft / Math.max(1, t.clientWidth));
}

function pinShowcase() {
  if (!slides.length || !isPinned()) return;
  const sec = $('#drop');
  const r = sec.getBoundingClientRect();
  const span = sec.offsetHeight - innerHeight;
  const prog = Math.max(0, Math.min(1, -r.top / Math.max(1, span)));
  const pos = prog * (slides.length - 1);
  $('#sc-track').style.transform = `translate3d(${-pos * 100}vw,0,0)`;
  setOffsets(pos);
}

function goSlide(i) {
  if (isPinned()) {
    const sec = $('#drop');
    const top = sec.getBoundingClientRect().top + scrollY;
    scrollTo({ top: top + (sec.offsetHeight - innerHeight) * (i / (slides.length - 1)), behavior: reduced ? 'auto' : 'smooth' });
  } else {
    const t = $('#sc-track');
    t.scrollTo({ left: i * t.clientWidth, behavior: reduced ? 'auto' : 'smooth' });
  }
}

/* =========================================================
   Marquee que acelera con el scroll
   ========================================================= */
function initMarquee() {
  const box = $('#mq');
  const cats = [...new Set(PRODUCTS.map(p => p.cat))];
  const pics = VARIANTS.filter(v => !isPhoto(v.col.image)).map(v => v.col.image);
  const words = [STORE.name, ...cats];
  let k = 0;
  const one = words.map((w, i) => `<span class="mq-word${i % 2 ? ' hollow' : ''}">${esc(w)}</span>` +
    (pics.length ? `<img class="mq-img" src="${esc(pics[k++ % pics.length])}" alt="" loading="lazy" decoding="async">` : '')).join('');
  box.innerHTML = one + one; // doble para que el ciclo no tenga corte
  if (reduced) return;
  let x = 0, last = performance.now(), vel = 0, lastScroll = scrollY, visible = false, raf = 0;
  const tick = now => {
    const dt = Math.min(64, now - last); last = now;
    const dy = scrollY - lastScroll; lastScroll = scrollY;
    vel += (Math.abs(dy) * 0.9 - vel) * 0.12;
    x -= (0.06 + Math.min(vel, 60) * 0.02) * dt;
    const half = box.scrollWidth / 2;
    if (half && -x > half) x += half;
    box.style.transform = `translate3d(${x}px,0,0)`;
    raf = visible ? requestAnimationFrame(tick) : 0;
  };
  new IntersectionObserver(([e]) => {
    visible = e.isIntersecting;
    if (visible && !raf) { last = performance.now(); lastScroll = scrollY; raf = requestAnimationFrame(tick); }
  }).observe(box.parentElement);
}

/* =========================================================
   Tarjetas: aparecen al hacer scroll y se inclinan con el mouse
   ========================================================= */
let revealIO = null;
function revealCards() {
  if (reduced || !('IntersectionObserver' in window)) return;
  revealIO?.disconnect();
  revealIO = new IntersectionObserver(entries => entries.forEach(e => {
    if (!e.isIntersecting) return;
    e.target.classList.add('in');
    revealIO.unobserve(e.target);
  }), { rootMargin: '0px 0px -8% 0px' });
  $$('#grid .card').forEach((c, i) => {
    c.classList.add('rv');
    c.style.setProperty('--d', i % 4);
    revealIO.observe(c);
  });
}

function initTilt() {
  if (reduced || !matchMedia('(hover: hover)').matches) return;
  const grid = $('#grid');
  grid.addEventListener('pointermove', e => {
    const box = e.target.closest('.card-img');
    if (!box) return;
    const r = box.getBoundingClientRect();
    const px = (e.clientX - r.left) / r.width - 0.5;
    const py = (e.clientY - r.top) / r.height - 0.5;
    box.style.setProperty('--ry', `${(px * 14).toFixed(2)}deg`);
    box.style.setProperty('--rx', `${(-py * 14).toFixed(2)}deg`);
  });
  grid.addEventListener('pointerout', e => {
    const box = e.target.closest('.card-img');
    if (box && !box.contains(e.relatedTarget)) { box.style.removeProperty('--rx'); box.style.removeProperty('--ry'); }
  });
}

/* =========================================================
   Bolsa flotante en celular
   ========================================================= */
function updateBagbar() {
  const bar = $('#bagbar');
  if (!bar) return;
  const { sub, n } = totals();
  if (!n) { bar.hidden = true; return; }
  bar.hidden = false;
  const pics = bag.flatMap(l => l.type === 'fit' ? l.parts.map(x => img(x.pid, x.c)) : [img(l.pid, l.c)]).slice(0, 3);
  const key = pics.join('|');
  if (bar.dataset.k !== key) { $('#bb-thumbs').innerHTML = pics.map(u => `<img src="${esc(u)}" alt="">`).join(''); bar.dataset.k = key; }
  $('#bb-text').textContent = `${n} ${n === 1 ? 'pieza' : 'piezas'} · ${money(sub)}`;
  const heroH = heroEl().offsetHeight;
  bar.classList.toggle('away', scrollY < heroH * 0.5 || !!$('dialog[open]'));
}

/* =========================================================
   Inicio
   ========================================================= */
function applySettings() {
  $$('[data-store-name]').forEach(el => { el.textContent = STORE.name; });
  $$('[data-free-shipping]').forEach(el => { el.textContent = money(STORE.freeShipping); });
  $$('[data-fit-discount]').forEach(el => { el.textContent = `${Math.round(STORE.fitDiscount * 100)}%`; });
  $('#announce').hidden = !STORE.freeShipping;
  $('#wa-link').hidden = !STORE.whatsapp;
  $('#wa-link').href = `https://wa.me/${waNumber(STORE.whatsapp)}`;
  $('#ig-link').href = STORE.instagram;
  document.title = `${STORE.name} · Streetwear`;
}

/* Si abres la página con ?debug, cualquier error se muestra en pantalla */
const DEBUG = /[?&]debug\b/.test(location.search);
function report(where, err) {
  console.error(`[${where}]`, err);
  if (!DEBUG) return;
  let box = document.getElementById('debug-box');
  if (!box) {
    box = document.createElement('pre');
    box.id = 'debug-box';
    box.style.cssText = 'position:fixed;z-index:9999;left:8px;right:8px;top:8px;max-height:45vh;overflow:auto;background:#fff3f3;color:#8a0010;border:2px solid #8a0010;border-radius:8px;padding:10px;font:12px/1.4 ui-monospace,monospace;white-space:pre-wrap';
    document.body.appendChild(box);
  }
  box.textContent += `[${where}] ${err && err.message ? err.message : err}\n${err && err.stack ? String(err.stack).split('\n').slice(0, 3).join('\n') : ''}\n\n`;
}
addEventListener('error', e => report('global', e.error || e.message));
addEventListener('unhandledrejection', e => report('promesa', e.reason));

function step(name, fn) { try { fn(); } catch (err) { report(name, err); } }

async function boot() {
  step('año', () => { $('#year').textContent = new Date().getFullYear(); });
  step('scroll', initScroll);
  step('esqueleto', renderSkeleton);
  let products = FALLBACK;
  try { products = (await loadCatalog()).products; } catch (err) { report('catálogo', err); }
  PRODUCTS = products.length ? products : FALLBACK;
  VARIANTS = PRODUCTS.flatMap(p => p.colors.map((col, i) => ({ p, col, i })));
  step('ajustes', applySettings);
  step('bolsa', pruneBag);
  step('filtros', renderFilters);
  step('tienda', renderGrid);
  step('destacados', initShowcase);
  step('marquee', initMarquee);
  step('fit', initFit);
  step('extras', () => { window.__rrCatalogDone = true; if (window.RR) window.RR.afterCatalog(); });
  step('inclinación', initTilt);
  step('contador', () => commit(true));
  if (DEBUG) report('ok', `Arrancó con ${PRODUCTS.length} prendas`);
}
boot();
