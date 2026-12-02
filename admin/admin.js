'use strict';

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const MXN = (() => { try { return new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN', minimumFractionDigits: 0, maximumFractionDigits: 0 }); } catch { return null; } })();
const money = n => { const v = Math.round(Number(n) || 0); return MXN ? MXN.format(v) : '$' + v.toLocaleString('es-MX'); };
const slugify = s => String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
const splitList = s => String(s).split(',').map(x => x.trim()).filter(Boolean);
const uniq = a => [...new Set(a)];

const BUCKET = 'rr-products';
const BG_LIB = 'https://cdn.jsdelivr.net/npm/@imgly/background-removal@1.4.5/+esm';
const MAX_SIDE = 1200;

let sb = null;
let products = [];
let editing = null; // { row, colors: [{ key, name, image, busy }] }
let dirty = false;
let toastTimer;

/* ---------- UI básicos ---------- */
function show(id) { $$('.screen').forEach(s => { s.hidden = s.id !== id; }); }
function toast(msg, bad) {
  clearTimeout(toastTimer);
  const t = $('#toast');
  const host = $('dialog[open]') || document.body; // dentro del diálogo abierto para que se vea encima
  if (t.parentElement !== host) host.appendChild(t);
  t.textContent = msg;
  t.classList.toggle('bad', !!bad);
  t.classList.add('on');
  toastTimer = setTimeout(() => t.classList.remove('on'), bad ? 4500 : 2400);
}
function friendly(err) {
  const m = String(err?.message || err || '');
  if (/Invalid login credentials/i.test(m)) return 'Correo o contraseña incorrectos.';
  if (/row-level security|permission denied|not authorized/i.test(m)) return 'Tu cuenta no tiene permiso para hacer esto.';
  if (/duplicate key.*slug/i.test(m)) return 'Ya existe una prenda con ese nombre. Cámbiale el nombre.';
  if (/Failed to fetch|NetworkError|network/i.test(m)) return 'Sin conexión. Revisa tu internet e intenta otra vez.';
  if (/Payload too large|exceeded the maximum/i.test(m)) return 'La foto pesa demasiado. Prueba con otra.';
  return m || 'Algo salió mal.';
}

/* ---------- Arranque y sesión ---------- */
async function boot() {
  const cfg = window.RR_CONFIG || {};
  if (!cfg.supabaseUrl || !cfg.supabaseAnonKey || !window.supabase) return show('s-setup');
  sb = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey, { auth: { persistSession: true, autoRefreshToken: true } });
  const { data } = await sb.auth.getSession();
  await route(data.session);
  sb.auth.onAuthStateChange((event, session) => { if (event === 'SIGNED_OUT') route(null); });
}

async function route(session) {
  if (!session) { show('s-login'); $('#login-email').focus(); return; }
  // Cada usuario solo puede leer su propia fila en admins: si existe, es admin.
  const { data: adminRow, error } = await sb.from('rr_admins').select('user_id').eq('user_id', session.user.id).maybeSingle();
  if (error || !adminRow) {
    $('#denied-email').textContent = session.user.email || '';
    return show('s-denied');
  }
  show('s-app');
  await Promise.all([loadProducts(), loadSettings(), loadOrders()]);
  showTab('dash');
}

$('#login-form').addEventListener('submit', async e => {
  e.preventDefault();
  const btn = $('#login-btn');
  $('#login-err').textContent = '';
  const email = $('#login-email').value.trim();
  const password = $('#login-pass').value;
  if (!email || !password) { $('#login-err').textContent = 'Escribe tu correo y contraseña.'; return; }
  btn.disabled = true; btn.textContent = 'Entrando…';
  const { data, error } = await sb.auth.signInWithPassword({ email, password });
  btn.disabled = false; btn.textContent = 'Entrar';
  if (error) { $('#login-err').textContent = friendly(error); return; }
  $('#login-pass').value = '';
  route(data.session);
});

document.addEventListener('click', async e => {
  if (e.target.closest('[data-logout]')) { await sb.auth.signOut(); route(null); }
});

/* ---------- Pestañas ---------- */
$$('[data-tab]').forEach(b => b.addEventListener('click', () => {
  $$('[data-tab]').forEach(x => x.setAttribute('aria-selected', x === b));
  showTab(b.dataset.tab);
}));
function showTab(tab) {
  $$('[data-tab]').forEach(x => x.setAttribute('aria-selected', x.dataset.tab === tab));
  ['dash', 'products', 'orders', 'promos', 'wall', 'settings'].forEach(t => { $(`#t-${t}`).hidden = tab !== t; });
  if (tab === 'promos') loadPromos();
  if (tab === 'wall') loadWall();
  if (tab === 'orders') loadOrders();
  if (tab === 'dash') loadDash();
  if (tab === 'settings') tgStatus();
}

/* ---------- Lista de productos ---------- */
async function loadProducts() {
  const { data, error } = await sb.from('rr_products').select('*').order('sort', { ascending: true }).order('created_at', { ascending: true });
  if (error) { toast(friendly(error), true); return; }
  products = data || [];
  $('#cats').innerHTML = uniq(products.map(p => p.category)).map(c => `<option value="${esc(c)}">`).join('');
  renderList();
}

function renderList() {
  const q = slugify($('#filter').value);
  const list = products.filter(p => !q || slugify(`${p.name} ${p.category}`).includes(q));
  const visible = products.filter(p => p.active).length;
  $('#summary').textContent = `${products.length} ${products.length === 1 ? 'prenda' : 'prendas'}, ${visible} visibles en la tienda`;
  if (!list.length) {
    $('#list').innerHTML = `<li class="empty">${products.length ? 'Nada coincide con tu búsqueda.' : 'Todavía no hay prendas. Toca “Nueva prenda” para subir la primera.'}</li>`;
    return;
  }
  const filtering = !!q;
  $('#list').innerHTML = list.map(p => {
    const i = products.indexOf(p);
    const cover = (p.colors || [])[0]?.image;
    const out = (p.sold_out || []).length;
    const allOut = out && out >= (p.sizes || []).length;
    const badges = [
      !p.active && '<span class="badge off">Oculta</span>',
      allOut ? '<span class="badge warn">Agotada</span>' : out ? `<span class="badge warn">${out} ${out === 1 ? 'talla agotada' : 'tallas agotadas'}</span>` : '',
      p.compare_at > p.price && '<span class="badge">Oferta</span>',
      p.slot !== 'none' && '<span class="badge">En fit</span>',
      p.featured && '<span class="badge star">Destacada</span>',
      p.release_at && new Date(p.release_at) > new Date() && `<span class="badge">Sale ${new Date(p.release_at).toLocaleDateString('es-MX', { day: 'numeric', month: 'short' })}</span>`,
      p.edition_size && `<span class="badge">Edición de ${p.edition_size}</span>`,
      p.customizable && '<span class="badge">Personalizable</span>',
      p.stock && `<span class="badge">${Object.values(p.stock).reduce((a, r) => a + Object.values(r || {}).reduce((b, v) => b + (Number(v) || 0), 0), 0)} en inventario</span>`,
    ].filter(Boolean).join('');
    return `<li class="row${p.active ? '' : ' is-off'}">
      <div class="row-thumb">${cover ? `<img src="${esc(assetUrl(cover))}" alt="" loading="lazy">` : ''}</div>
      <button class="row-main" type="button" data-edit="${esc(p.id)}">
        <b>${esc(p.name)}</b>
        <span>${esc(p.category)}, ${money(p.price)}, ${(p.colors || []).length} ${(p.colors || []).length === 1 ? 'color' : 'colores'}</span>
        ${badges ? `<div class="badges">${badges}</div>` : ''}
      </button>
      <div class="row-side">
        <button class="move more" type="button" data-menu="${esc(p.id)}" aria-label="Opciones de ${esc(p.name)}">⋯</button>
        <button class="move" type="button" data-move="${esc(p.id)}" data-dir="-1" aria-label="Subir ${esc(p.name)}" ${filtering || i === 0 ? 'disabled' : ''}>↑</button>
        <button class="move" type="button" data-move="${esc(p.id)}" data-dir="1" aria-label="Bajar ${esc(p.name)}" ${filtering || i === products.length - 1 ? 'disabled' : ''}>↓</button>
      </div>
    </li>`;
  }).join('');
}

/* Las fotos de respaldo viven en /assets de la tienda: ajusta la ruta desde /admin */
const assetUrl = u => /^https?:\/\//.test(u) ? u : `../${u}`;

$('#filter').addEventListener('input', renderList);

$('#list').addEventListener('click', async e => {
  const b = e.target.closest('button');
  if (!b || b.disabled) return;
  if (b.dataset.edit) return openEditor(products.find(p => p.id === b.dataset.edit));
  if (b.dataset.menu) return openMenu(products.find(p => p.id === b.dataset.menu));
  if (b.dataset.move) {
    const i = products.findIndex(x => x.id === b.dataset.move);
    const j = i + Number(b.dataset.dir);
    if (j < 0 || j >= products.length) return;
    const order = products.slice();
    [order[i], order[j]] = [order[j], order[i]];
    const changes = order.map((p, k) => ({ p, sort: (k + 1) * 10 })).filter(x => x.p.sort !== x.sort);
    products = order; changes.forEach(x => { x.p.sort = x.sort; }); renderList();
    const results = await Promise.all(changes.map(x => sb.from('rr_products').update({ sort: x.sort }).eq('id', x.p.id)));
    const bad = results.find(r => r.error);
    if (bad) { toast(friendly(bad.error), true); loadProducts(); }
  }
});

/* ---------- Editor ---------- */
$('#new-product').addEventListener('click', () => openEditor(null));

function openEditor(row) {
  editing = {
    row,
    colors: (row?.colors || []).map(c => ({ key: c.key, name: c.name, image: c.image, busy: false })),
  };
  if (!editing.colors.length) editing.colors.push({ key: '', name: '', image: '', busy: false });
  editing.stockRows = editing.colors.map(c => ({ ...((row?.stock || {})[c.key] || {}) }));
  editing.cost = null;
  $('#ed-title').textContent = row ? 'Editar prenda' : 'Nueva prenda';
  $('#f-active').checked = row ? !!row.active : true;
  $('#f-featured').checked = !!row?.featured;
  $('#f-name').value = row?.name || '';
  $('#f-cat').value = row?.category || '';
  $('#f-tag').value = row?.tag || '';
  $('#f-price').value = row?.price ?? '';
  $('#f-compare').value = row?.compare_at ?? '';
  $('#f-desc').value = row?.description || '';
  $('#f-details').value = (row?.details || []).join('\n');
  $('#f-sizes').value = (row?.sizes || ['CH', 'M', 'G', 'XG']).join(', ');
  $('#f-guide').value = (row?.guide || []).map(g => g.join(', ')).join('\n');
  $('#f-slot').value = row?.slot || 'none';
  $('#f-gender').value = row?.gender || 'unisex';
  $('#f-track').checked = !!row?.stock;
  $('#f-release').value = row?.release_at ? toLocalInput(row.release_at) : '';
  $('#f-edition').value = row?.edition_size ?? '';
  $('#f-custom').checked = !!row?.customizable;
  $('#f-cost').value = '';
  showMargin();
  if (row) {
    const session = editing;
    sb.from('rr_product_costs').select('cost').eq('product_id', row.id).maybeSingle().then(({ data }) => {
      if (editing !== session || !data) return;
      editing.cost = data.cost; $('#f-cost').value = data.cost; showMargin();
    });
  }
  $('#ed-err').textContent = '';
  $('#ed-delete').hidden = !row;
  renderSoldOut(row?.sold_out || []);
  renderColors();
  renderStock();
  dirty = false;
  $('#editor').showModal();
  document.body.classList.add('locked');
  $('#editor').scrollTop = 0;
}

function closeEditor(force) {
  if (!force && dirty && !confirm('Tienes cambios sin guardar. ¿Salir sin guardar?')) return;
  if (!force && editing?.colors.some(c => c.busy) && !confirm('Todavía se está subiendo una foto. ¿Salir de todos modos?')) return;
  $('#editor').close();
}
$('#editor').addEventListener('close', () => { document.body.classList.remove('locked'); editing = null; });
$('#editor').addEventListener('cancel', e => { e.preventDefault(); closeEditor(); });
$('#editor [data-close]').addEventListener('click', () => closeEditor());
$('#ed-form').addEventListener('input', () => { dirty = true; });

/* Tallas y agotadas */
function currentSizes() { return uniq(splitList($('#f-sizes').value)); }
function renderSoldOut(selected) {
  const sel = new Set(selected ?? $$('#f-soldout [aria-pressed=true]').map(b => b.dataset.s));
  $('#f-soldout').innerHTML = currentSizes().map(s => `<button type="button" data-s="${esc(s)}" aria-pressed="${sel.has(s)}">${esc(s)}</button>`).join('');
}
$('#f-sizes').addEventListener('input', () => { renderSoldOut(); renderStock(); });
$('#f-track').addEventListener('change', renderStock);
$('#f-price').addEventListener('input', showMargin);
$('#f-cost').addEventListener('input', showMargin);

function showMargin() {
  const price = Number($('#f-price').value), cost = Number($('#f-cost').value);
  $('#f-margin').textContent = price > 0 && $('#f-cost').value !== ''
    ? `Ganas ${money(price - cost)} por pieza (${Math.round((price - cost) / price * 100)}% de margen).` : '';
  $('#f-margin').className = `small ${price - cost < 0 ? 'err' : 'muted'}`;
}

function renderStock() {
  const box = $('#f-stock');
  if (!$('#f-track').checked) { box.innerHTML = ''; return; }
  const sizes = currentSizes();
  if (!sizes.length) { box.innerHTML = '<p class="muted small">Escribe primero las tallas.</p>'; return; }
  let total = 0;
  const rows = editing.colors.map((c, i) => `<tr><td>${esc(c.name || `Color ${i + 1}`)}</td>${sizes.map(sz => {
    const v = editing.stockRows[i]?.[sz] ?? 0; total += Number(v) || 0;
    return `<td><input type="number" min="0" step="1" inputmode="numeric" data-stock="${i}|${esc(sz)}" value="${esc(v)}" class="${Number(v) ? '' : 'zero'}" aria-label="${esc(c.name || `Color ${i + 1}`)} talla ${esc(sz)}"></td>`;
  }).join('')}</tr>`).join('');
  box.innerHTML = `<table><thead><tr><th></th>${sizes.map(sz => `<th>${esc(sz)}</th>`).join('')}</tr></thead><tbody>${rows}</tbody></table>
    <p class="stock-total" id="stock-total">${total} piezas en total</p>`;
}
$('#f-stock').addEventListener('input', e => {
  const t = e.target.dataset.stock;
  if (!t) return;
  const [i, sz] = t.split('|');
  const v = Math.max(0, Math.floor(Number(e.target.value) || 0));
  (editing.stockRows[+i] ||= {})[sz] = v;
  e.target.classList.toggle('zero', !v);
  const tot = editing.stockRows.reduce((a, r) => a + currentSizes().reduce((b, sz2) => b + (Number(r?.[sz2]) || 0), 0), 0);
  $('#stock-total').textContent = `${tot} piezas en total`;
  dirty = true;
});
$('#f-soldout').addEventListener('click', e => {
  const b = e.target.closest('button');
  if (!b) return;
  b.setAttribute('aria-pressed', b.getAttribute('aria-pressed') !== 'true');
  dirty = true;
});
$$('[data-preset]').forEach(b => b.addEventListener('click', () => {
  $('#f-sizes').value = b.dataset.preset;
  renderSoldOut([]);
  dirty = true;
}));

/* Colores */
function renderColors() {
  $('#f-colors').innerHTML = editing.colors.map((c, i) => `
    <div class="color-row" data-i="${i}">
      <label class="photo${c.busy ? ' busy' : ''}" data-status="${esc(c.busy || '')}" aria-label="Foto del color ${esc(c.name || i + 1)}">
        ${c.image ? `<img src="${esc(assetUrl(c.image))}" alt="">` : '<em>Toca para subir foto</em>'}
        <input type="file" accept="image/*" data-file="${i}" ${c.busy ? 'disabled' : ''}>
      </label>
      <div class="color-fields">
        <label>Color<input data-cname="${i}" value="${esc(c.name)}" maxlength="30" placeholder="Negro"></label>
        <div class="inline">
          <label><input type="checkbox" data-bg="${i}" ${c.removeBg === false ? '' : 'checked'}> Quitar fondo</label>
          ${editing.colors.length > 1 ? `<button type="button" class="rm" data-rmcolor="${i}">Quitar color</button>` : ''}
        </div>
        ${c.note ? `<p class="note${c.note.endsWith('✓') ? ' ok' : ''}" role="status">${esc(c.note)}</p>` : ''}
      </div>
    </div>`).join('');
}

$('#add-color').addEventListener('click', () => {
  editing.colors.push({ key: '', name: '', image: '', busy: false });
  editing.stockRows.push({});
  renderColors();
  renderStock();
  dirty = true;
  $(`[data-cname="${editing.colors.length - 1}"]`).focus();
});

$('#f-colors').addEventListener('input', e => {
  const i = e.target.dataset.cname;
  if (i !== undefined) editing.colors[+i].name = e.target.value;
});
$('#f-colors').addEventListener('focusout', e => { if (e.target.dataset.cname !== undefined) renderStock(); });
$('#f-colors').addEventListener('change', e => {
  if (e.target.dataset.bg !== undefined) editing.colors[+e.target.dataset.bg].removeBg = e.target.checked;
  if (e.target.dataset.file !== undefined && e.target.files[0]) handlePhoto(+e.target.dataset.file, e.target.files[0]);
});
$('#f-colors').addEventListener('click', e => {
  const b = e.target.closest('[data-rmcolor]');
  if (!b) return;
  editing.colors.splice(+b.dataset.rmcolor, 1);
  editing.stockRows.splice(+b.dataset.rmcolor, 1);
  renderColors();
  renderStock();
  dirty = true;
});

function setBusy(i, status) {
  if (!editing || !editing.colors[i]) return;
  editing.colors[i].busy = status;
  const ph = $(`.color-row[data-i="${i}"] .photo`);
  if (!ph) return;
  ph.classList.toggle('busy', !!status);
  ph.dataset.status = status || '';
  $('input[type=file]', ph).disabled = !!status;
  $('#ed-save').disabled = editing.colors.some(c => c.busy);
}

async function handlePhoto(i, file) {
  const color = editing.colors[i];
  const wantCut = color.removeBg !== false;
  const session = editing;
  try {
    if (!file.type.startsWith('image/')) throw new Error('Ese archivo no es una imagen.');
    color.note = '';
    let source = file;
    let cut = false;
    // Si ya viene recortada (PNG con transparencia, p. ej. "Copiar sujeto" del iPhone), se respeta tal cual
    const alreadyCut = /png|webp/.test(file.type) && (await alphaShare(file)) < 0.9;
    if (alreadyCut) cut = true;
    else if (wantCut) {
      setBusy(i, 'Quitando fondo…');
      try {
        source = await removeBg(file, pct => setBusy(i, `Quitando fondo… ${pct}%`));
        // Si casi todo quedó opaco, el recorte no separó la prenda: mejor subirla como foto
        if ((await alphaShare(source)) > 0.93) { source = file; throw new Error('recorte vacío'); }
        cut = true;
      } catch (err) {
        console.warn(err);
        source = file;
        color.note = 'No se pudo separar la prenda del fondo. Se subió como foto completa. Para que quede recortada: tómale foto sola sobre un fondo liso, o en el iPhone mantén presionada la prenda en Fotos → Copiar/Compartir y sube ese PNG.';
      }
    }
    setBusy(i, 'Optimizando…');
    const { blob, ext } = await optimize(source, cut, MAX_SIDE, !cut);
    setBusy(i, 'Subiendo…');
    const folder = slugify($('#f-name').value) || 'sin-nombre';
    const path = `${folder}/${Date.now()}-${Math.random().toString(36).slice(2, 7)}.${ext}`;
    const { error } = await sb.storage.from(BUCKET).upload(path, blob, { contentType: blob.type, cacheControl: '31536000', upsert: false });
    if (error) throw error;
    const { data } = sb.storage.from(BUCKET).getPublicUrl(path);
    if (editing !== session) return; // cerraron el editor mientras subía
    color.image = data.publicUrl;
    if (cut) color.note = alreadyCut ? 'Ya venía recortada ✓' : 'Fondo quitado ✓';
    else if (!wantCut) color.note = '';
    dirty = true;
  } catch (err) {
    toast(friendly(err), true);
  } finally {
    if (editing === session) { setBusy(i, false); renderColors(); $('#ed-save').disabled = editing.colors.some(c => c.busy); }
  }
}

/* Proporción de píxeles opacos (0 a 1). 1 = foto sin transparencia */
async function alphaShare(blob) {
  try {
    const bmp = await createImageBitmap(blob);
    const k = Math.min(1, 200 / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(bmp.width * k)); c.height = Math.max(1, Math.round(bmp.height * k));
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(bmp, 0, 0, c.width, c.height);
    bmp.close?.();
    const d = ctx.getImageData(0, 0, c.width, c.height).data;
    let op = 0;
    for (let j = 3; j < d.length; j += 4) if (d[j] > 240) op++;
    return op / (d.length / 4);
  } catch { return 1; }
}

let bgModule = null;
async function removeBg(file, onProgress) {
  if (!bgModule) bgModule = await import(BG_LIB);
  const fn = bgModule.removeBackground || bgModule.default;
  return fn(file, {
    output: { format: 'image/png' },
    progress: (key, current, total) => { if (total) onProgress(Math.round((current / total) * 100)); },
  });
}

/* Redimensiona, recorta el espacio transparente y convierte a WebP (o PNG/JPEG si el navegador no sabe WebP) */
async function optimize(blob, transparent, maxSide = MAX_SIDE, asPhoto = false) {
  const bmp = await createImageBitmap(blob);
  let sx = 0, sy = 0, sw = bmp.width, sh = bmp.height;
  if (transparent) {
    const probe = document.createElement('canvas');
    const k = Math.min(1, 600 / Math.max(sw, sh));
    probe.width = Math.round(sw * k); probe.height = Math.round(sh * k);
    const pc = probe.getContext('2d', { willReadFrequently: true });
    pc.drawImage(bmp, 0, 0, probe.width, probe.height);
    const { data, width, height } = pc.getImageData(0, 0, probe.width, probe.height);
    let x0 = width, y0 = height, x1 = -1, y1 = -1;
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      if (data[(y * width + x) * 4 + 3] > 12) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    }
    if (x1 > x0 && y1 > y0) {
      const pad = 0.03;
      sx = Math.max(0, (x0 / k) - sw * pad); sy = Math.max(0, (y0 / k) - sh * pad);
      sw = Math.min(bmp.width - sx, (x1 - x0) / k + sw * pad * 2); sh = Math.min(bmp.height - sy, (y1 - y0) / k + sh * pad * 2);
    }
  }
  const scale = Math.min(1, maxSide / Math.max(sw, sh));
  const c = document.createElement('canvas');
  c.width = Math.round(sw * scale); c.height = Math.round(sh * scale);
  const ctx = c.getContext('2d');
  if (!transparent) { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height); }
  ctx.drawImage(bmp, sx, sy, sw, sh, 0, 0, c.width, c.height);
  bmp.close?.();
  const toBlob = (type, q) => new Promise(r => c.toBlob(r, type, q));
  // Las fotos sin recortar van en JPEG: la tienda las reconoce por la extensión y las muestra a todo el recuadro
  if (asPhoto) return { blob: await toBlob('image/jpeg', 0.84), ext: 'jpg' };
  let out = await toBlob('image/webp', 0.86);
  if (out && out.type === 'image/webp') return { blob: out, ext: 'webp' };
  // Safari (iPhone) no genera WebP: JPEG más comprimido para que no pese de más
  if (!transparent) {
    const k = Math.min(1, 1000 / Math.max(c.width, c.height));
    if (k < 1) {
      const small = document.createElement('canvas');
      small.width = Math.round(c.width * k); small.height = Math.round(c.height * k);
      small.getContext('2d').drawImage(c, 0, 0, small.width, small.height);
      return { blob: await new Promise(r => small.toBlob(r, 'image/jpeg', 0.8)), ext: 'jpg' };
    }
    return { blob: await toBlob('image/jpeg', 0.8), ext: 'jpg' };
  }
  return { blob: await toBlob('image/png'), ext: 'png' };
}

/* ---------- Guardar ---------- */
function collect() {
  const name = $('#f-name').value.trim();
  const category = $('#f-cat').value.trim();
  const price = Number($('#f-price').value);
  const compareRaw = $('#f-compare').value.trim();
  const compare = compareRaw ? Number(compareRaw) : null;
  const sizes = currentSizes();
  const soldOut = $$('#f-soldout [aria-pressed=true]').map(b => b.dataset.s).filter(s => sizes.includes(s));

  if (!name) return { error: 'Ponle nombre a la prenda.', focus: '#f-name' };
  if (!category) return { error: 'Escribe la categoría, por ejemplo “Hoodies”.', focus: '#f-cat' };
  if (!$('#f-price').value || !Number.isFinite(price) || price < 0) return { error: 'Escribe un precio válido.', focus: '#f-price' };
  if (compare !== null && (!Number.isFinite(compare) || compare <= price)) return { error: 'El precio anterior debe ser mayor al precio actual, o déjalo vacío.', focus: '#f-compare' };
  if (!sizes.length) return { error: 'Escribe al menos una talla.', focus: '#f-sizes' };

  const keys = new Set();
  const colors = [];
  const stock = {};
  for (const [i, c] of editing.colors.entries()) {
    const cname = c.name.trim();
    if (!cname && !c.image) continue; // fila vacía
    if (!cname) return { error: `Ponle nombre al color ${i + 1}.`, focus: `[data-cname="${i}"]` };
    if (!c.image) return { error: `Sube la foto del color “${cname}”.` };
    let key = slugify(cname) || `color-${i + 1}`;
    let n = 2; while (keys.has(key)) key = `${slugify(cname)}-${n++}`;
    keys.add(key);
    colors.push({ key, name: cname, image: c.image });
    stock[key] = Object.fromEntries(sizes.map(sz => [sz, Math.max(0, Math.floor(Number(editing.stockRows[i]?.[sz]) || 0))]));
  }
  if (!colors.length) return { error: 'Agrega al menos un color con su foto.' };

  const guide = [];
  for (const line of $('#f-guide').value.split('\n').map(l => l.trim()).filter(Boolean)) {
    const [t, chest, len] = line.split(',').map(x => x.trim());
    if (!t || !Number(chest) || !Number(len)) return { error: `Revisa la guía de tallas: “${line}”. Usa el formato: talla, pecho, largo.`, focus: '#f-guide' };
    guide.push([t, Number(chest), Number(len)]);
  }

  const row = {
    name, category, price: Math.round(price), compare_at: compare === null ? null : Math.round(compare),
    tag: $('#f-tag').value.trim(), description: $('#f-desc').value.trim(),
    details: $('#f-details').value.split('\n').map(x => x.trim()).filter(Boolean),
    sizes, sold_out: soldOut, colors, guide,
    slot: $('#f-slot').value, gender: $('#f-gender').value, active: $('#f-active').checked, featured: $('#f-featured').checked,
    stock: $('#f-track').checked ? stock : null,
    release_at: $('#f-release').value ? new Date($('#f-release').value).toISOString() : null,
    edition_size: $('#f-edition').value ? Math.max(1, Math.round(Number($('#f-edition').value))) : null,
    customizable: $('#f-custom').checked,
  };
  if (row.edition_size && !row.stock) return { error: 'Para mostrar “Quedan X de N” activa “Controlar piezas por color y talla” en Inventario.', focus: '#f-track' };
  if (!editing.row) {
    let slug = slugify(name) || 'prenda';
    const taken = new Set(products.map(p => p.slug));
    let n = 2; const base = slug; while (taken.has(slug)) slug = `${base}-${n++}`;
    row.slug = slug;
    row.sort = products.length ? Math.min(...products.map(p => p.sort)) - 10 : 10; // lo nuevo sale primero
  }
  return { row };
}

$('#ed-form').addEventListener('submit', async e => {
  e.preventDefault();
  if (editing.colors.some(c => c.busy)) return;
  const { row, error, focus } = collect();
  $('#ed-err').textContent = error || '';
  if (error) { if (focus) $(focus)?.focus(); else $('#ed-err').scrollIntoView({ block: 'center' }); return; }
  const btn = $('#ed-save');
  btn.disabled = true; btn.textContent = 'Guardando…';
  const q = editing.row
    ? sb.from('rr_products').update(row).eq('id', editing.row.id).select().single()
    : sb.from('rr_products').insert(row).select().single();
  const { data: saved, error: err } = await q;
  if (!err && $('#f-cost').value !== '') {
    const cost = Math.max(0, Math.round(Number($('#f-cost').value) || 0));
    const { error: cErr } = await sb.from('rr_product_costs').upsert({ product_id: saved.id, cost, updated_at: new Date().toISOString() });
    if (cErr) toast('La prenda se guardó, pero el costo no: ' + friendly(cErr), true);
  }
  btn.disabled = false; btn.textContent = 'Guardar';
  if (err) { $('#ed-err').textContent = friendly(err); return; }
  const wasNew = !editing.row;
  closeEditor(true);
  await loadProducts();
  toast(wasNew ? `${row.name} ya está en la tienda` : 'Cambios guardados');
});

/* ---------- Borrar ---------- */
async function deleteProduct(p) {
  if (!confirm(`¿Borrar “${p.name}”? Se quita de la tienda y no se puede deshacer.`)) return false;
  const { error } = await sb.from('rr_products').delete().eq('id', p.id);
  if (error) { toast(friendly(error), true); return false; }
  // Solo borra fotos que ninguna otra prenda usa (por si la duplicaste)
  const marker = `/storage/v1/object/public/${BUCKET}/`;
  const inUse = new Set(products.filter(x => x.id !== p.id).flatMap(x => (x.colors || []).map(c => c.image)));
  const paths = (p.colors || []).map(c => c.image).filter(u => u && u.includes(marker) && !inUse.has(u)).map(u => decodeURIComponent(u.split(marker)[1].split('?')[0]));
  if (paths.length) await sb.storage.from(BUCKET).remove(paths);
  await loadProducts();
  toast(`${p.name} se borró`);
  return true;
}
$('#ed-delete').addEventListener('click', async () => {
  if (await deleteProduct(editing.row)) closeEditor(true);
});

/* ---------- Menú ⋯ de cada prenda ---------- */
let menuFor = null;
function openMenu(p) {
  menuFor = p;
  $('#menu-title').textContent = p.name;
  $('[data-act="toggle"]').textContent = p.active ? 'Ocultar de la tienda' : 'Mostrar en la tienda';
  $('#row-menu').showModal();
}
$('#row-menu').addEventListener('click', async e => {
  if (e.target === $('#row-menu')) return $('#row-menu').close();
  const b = e.target.closest('[data-act]');
  if (!b) return;
  const p = menuFor;
  $('#row-menu').close();
  if (!p || b.dataset.act === 'cancel') return;
  if (b.dataset.act === 'edit') return openEditor(p);
  if (b.dataset.act === 'del') return deleteProduct(p);
  if (b.dataset.act === 'toggle') {
    const { error } = await sb.from('rr_products').update({ active: !p.active }).eq('id', p.id);
    if (error) return toast(friendly(error), true);
    p.active = !p.active; renderList();
    return toast(p.active ? `${p.name} ya se ve en la tienda` : `${p.name} quedó oculta`);
  }
  if (b.dataset.act === 'dup') {
    const taken = new Set(products.map(x => x.slug));
    const base = (slugify(p.name) || 'prenda').slice(0, 50) + '-copia';
    let slug = base, n = 2; while (taken.has(slug)) slug = `${base}-${n++}`;
    const { id, created_at, updated_at, ...rest } = p;
    const zeroStock = p.stock ? Object.fromEntries(Object.entries(p.stock).map(([k, v]) => [k, Object.fromEntries(Object.keys(v || {}).map(sz => [sz, 0]))])) : null;
    const copy = { ...rest, slug, stock: zeroStock, name: `${p.name} (copia)`.slice(0, 80), active: false, featured: false, sort: Math.min(...products.map(x => x.sort)) - 10 };
    const { data, error } = await sb.from('rr_products').insert(copy).select().single();
    if (error) return toast(friendly(error), true);
    const { data: c0 } = await sb.from('rr_product_costs').select('cost').eq('product_id', p.id).maybeSingle();
    if (c0) await sb.from('rr_product_costs').insert({ product_id: data.id, cost: c0.cost });
    await loadProducts();
    toast('Copia creada, oculta hasta que la guardes visible');
    openEditor(products.find(x => x.id === data.id) || data);
  }
});

/* ---------- Pedidos ---------- */
const STATUS = { nuevo: 'Nuevo', confirmado: 'Confirmado', enviado: 'Enviado', entregado: 'Entregado', cancelado: 'Cancelado' };
let orders = [];
let orderFilter = 'todos';
const isPhotoUrl = u => /\.jpe?g(\?|$)/i.test(u);
const imgTag = (u, alt = '') => `<img src="${esc(assetUrl(u))}" alt="${esc(alt)}" loading="lazy"${isPhotoUrl(u) ? ' class="photo"' : ''}>`;
function ago(d) {
  const m = Math.round((Date.now() - new Date(d)) / 60000);
  if (m < 1) return 'ahorita';
  if (m < 60) return `hace ${m} min`;
  if (m < 1440) return `hace ${Math.round(m / 60)} h`;
  return new Date(d).toLocaleDateString('es-MX', { day: 'numeric', month: 'short' });
}

async function loadOrders() {
  const { data, error } = await sb.from('rr_orders').select('*').order('created_at', { ascending: false }).limit(200);
  if (error) { $('#orders-summary').textContent = friendly(error); return; }
  orders = data || [];
  renderOrders();
}

function renderOrders() {
  const nuevos = orders.filter(o => o.status === 'nuevo').length;
  const badge = $('#orders-badge');
  badge.hidden = !nuevos; badge.textContent = nuevos;
  const list = orders.filter(o => orderFilter === 'todos' || o.status === orderFilter);
  const money30 = orders.filter(o => o.status !== 'cancelado' && Date.now() - new Date(o.created_at) < 30 * 864e5).reduce((s, o) => s + o.total, 0);
  $('#orders-summary').textContent = `${orders.length} ${orders.length === 1 ? 'pedido' : 'pedidos'} · ${nuevos} ${nuevos === 1 ? 'nuevo' : 'nuevos'} · ${money(money30)} en los últimos 30 días`;
  if (!list.length) { $('#orders').innerHTML = `<li class="empty">${orders.length ? 'No hay pedidos con ese estado.' : 'Todavía no llegan pedidos. Cuando alguien toque “Enviar pedido por WhatsApp”, aparece aquí.'}</li>`; return; }
  $('#orders').innerHTML = list.map(o => {
    const pics = o.items.flatMap(it => it.type === 'fit' ? it.parts.map(x => x.image) : [it.image]);
    const pieces = o.items.reduce((s, it) => s + it.qty * (it.type === 'fit' ? it.parts.length : 1), 0);
    const lines = o.items.map(it => it.type === 'fit'
      ? `<div class="o-line">${imgTag(it.parts[1]?.image || it.parts[0].image, 'Fit')}<div><b>Fit completo ×${it.qty}</b><small>${it.parts.map(x => `${esc(x.name)} ${esc(x.color_name)} (${esc(x.size || it.size)})`).join(' + ')}</small><small>${money(it.total)}</small></div></div>`
      : `<div class="o-line">${imgTag(it.image, it.name)}<div><b>${esc(it.name)} ×${it.qty}</b><small>${esc(it.color_name)} · talla ${esc(it.size)}${it.custom ? ` · Espalda: “${esc(it.custom)}”` : ''}</small><small>${money(it.total)}</small></div></div>`).join('');
    return `<li><details class="order">
      <summary>
        <div><span class="code">${esc(o.code)}</span> <span class="when">${ago(o.created_at)} · ${pieces} ${pieces === 1 ? 'pieza' : 'piezas'}</span></div>
        <div class="tot">${money(o.total)}</div>
        <div class="thumbs">${pics.slice(0, 8).map(u => imgTag(u)).join('')}</div>
        <span class="st ${esc(o.status)}" style="grid-column:1/-1;justify-self:start">${STATUS[o.status] || esc(o.status)}</span>
      </summary>
      <div class="order-body">
        ${lines}
        ${o.discount ? `<p class="small muted">Ahorro por fit: −${money(o.discount)}</p>` : ''}
        ${o.coupon ? `<p class="small muted">Cupón ${esc(o.coupon)}: ${o.free_shipping ? 'envío gratis' : `−${money(o.coupon_discount)}`}</p>` : ''}
        <div class="order-actions">
          <select data-status="${esc(o.id)}" aria-label="Estado del pedido ${esc(o.code)}">
            ${Object.entries(STATUS).map(([k, v]) => `<option value="${k}" ${k === o.status ? 'selected' : ''}>${v}</option>`).join('')}
          </select>
          <a href="../pedido/?id=${esc(o.id)}" target="_blank" rel="noopener">Ver página del pedido</a>
          <button type="button" class="del" data-delorder="${esc(o.id)}">Borrar</button>
        </div>
      </div>
    </details></li>`;
  }).join('');
}

$('#order-filter').addEventListener('click', e => {
  const b = e.target.closest('[data-of]');
  if (!b) return;
  orderFilter = b.dataset.of;
  $$('#order-filter [data-of]').forEach(x => x.setAttribute('aria-pressed', x === b));
  renderOrders();
});
$('#orders-refresh').addEventListener('click', loadOrders);
$('#orders').addEventListener('change', async e => {
  const sel = e.target.closest('[data-status]');
  if (!sel) return;
  const o = orders.find(x => x.id === sel.dataset.status);
  const prev = o.status;
  const { error } = await sb.from('rr_orders').update({ status: sel.value }).eq('id', o.id);
  if (error) { sel.value = prev; return toast(friendly(error), true); }
  o.status = sel.value;
  toast(`${o.code}: ${STATUS[o.status]}${['confirmado', 'cancelado'].includes(o.status) ? ' · inventario actualizado' : ''}`);
  renderOrders();
  loadProducts();
});
$('#orders').addEventListener('click', async e => {
  const b = e.target.closest('[data-delorder]');
  if (!b) return;
  const o = orders.find(x => x.id === b.dataset.delorder);
  if (!confirm(`¿Borrar el pedido ${o.code}? No se puede deshacer.`)) return;
  const { error } = await sb.from('rr_orders').delete().eq('id', o.id);
  if (error) return toast(friendly(error), true);
  orders = orders.filter(x => x.id !== o.id);
  renderOrders();
  toast(`Pedido ${o.code} borrado`);
});
// Revisa pedidos nuevos cada minuto mientras el panel está abierto
setInterval(() => { if (sb && !$('#s-app').hidden && !document.hidden) loadOrders(); }, 60000);

/* ---------- Ajustes ---------- */
async function loadSettings() {
  const { data, error } = await sb.from('rr_store_settings').select('*').eq('id', 1).maybeSingle();
  if (error || !data) return;
  $('#s-name').value = data.name;
  $('#s-wa').value = data.whatsapp;
  $('#s-ig').value = data.instagram;
  $('#s-ship').value = data.free_shipping;
  $('#s-fit').value = Math.round(Number(data.fit_discount) * 100);
  $('#s-url').value = data.site_url || '';
}

$('#settings-form').addEventListener('submit', async e => {
  e.preventDefault();
  const err = $('#settings-err');
  let wa = $('#s-wa').value.replace(/\D/g, '');
  if (/^\d{10}$/.test(wa)) wa = '52' + wa;              // solo 10 dígitos
  if (/^521\d{10}$/.test(wa)) wa = '52' + wa.slice(3); // formato viejo con 1
  const ship = Number($('#s-ship').value || 0);
  const fitPct = Number($('#s-fit').value || 0);
  const name = $('#s-name').value.trim();
  const ig = $('#s-ig').value.trim();
  const url = $('#s-url').value.trim().replace(/\/+$/, '');
  err.textContent = '';
  if (!name) { err.textContent = 'Escribe el nombre de la tienda.'; return; }
  if (wa && !/^52\d{10}$/.test(wa)) { err.textContent = 'Escribe tus 10 dígitos de WhatsApp (puedes poner el 52 adelante).'; return; }
  if (ig && !/^https?:\/\//.test(ig)) { err.textContent = 'El Instagram debe ser un enlace completo, con https://'; return; }
  if (url && !/^https:\/\//.test(url)) { err.textContent = 'La dirección de la tienda empieza con https://'; return; }
  if (ship < 0 || fitPct < 0 || fitPct > 80) { err.textContent = 'Revisa el envío gratis y el descuento.'; return; }
  const { error } = await sb.from('rr_store_settings').update({ name, whatsapp: wa, instagram: ig, free_shipping: Math.round(ship), fit_discount: fitPct / 100, site_url: url }).eq('id', 1);
  if (error) { err.textContent = friendly(error); return; }
  $('#s-wa').value = wa;
  toast('Ajustes guardados');
});

boot();


/* =========================================================
   Telegram
   ========================================================= */
async function tgStatus() {
  const { data, error } = await sb.rpc('rr_telegram_status');
  const st = $('#tg-state');
  if (error) { st.textContent = friendly(error); return; }
  st.innerHTML = data.chat_id ? '<b class="up">Conectado ✓</b> Te llegan los pedidos nuevos con fotos.'
    : data.has_token ? 'Bot guardado. Falta el paso 3: ábrelo en Telegram, toca Iniciar y luego Conectar.'
    : 'Todavía no hay bot. Sigue estos pasos (2 minutos):';
  $('#tg-test').disabled = !data.chat_id;
  $('#tg-connect').disabled = !data.has_token;
}
$('#tg-save').addEventListener('click', async () => {
  const token = $('#tg-token').value.trim();
  $('#tg-err').textContent = '';
  if (!token) { $('#tg-err').textContent = 'Pega el token que te dio @BotFather.'; return; }
  const { error } = await sb.rpc('rr_telegram_set_token', { p_token: token });
  if (error) { $('#tg-err').textContent = friendly(error); return; }
  $('#tg-token').value = '';
  toast('Bot guardado');
  tgStatus();
});
$('#tg-connect').addEventListener('click', async () => {
  const b = $('#tg-connect');
  $('#tg-err').textContent = '';
  b.disabled = true; b.textContent = 'Conectando…';
  try {
    const { data: req, error } = await sb.rpc('rr_telegram_connect_start');
    if (error) throw error;
    for (let k = 0; k < 8; k++) {
      await new Promise(r => setTimeout(r, 1200));
      const { data, error: e2 } = await sb.rpc('rr_telegram_connect_finish', { p_req: req });
      if (e2) throw e2;
      if (data.pending) continue;
      if (!data.ok) { $('#tg-err').textContent = data.error; break; }
      toast(`Conectado${data.name ? ' con ' + data.name : ''}. Revisa tu Telegram.`);
      break;
    }
  } catch (err) { $('#tg-err').textContent = friendly(err); }
  b.textContent = 'Conectar';
  tgStatus();
});
$('#tg-test').addEventListener('click', async () => {
  const { error } = await sb.rpc('rr_telegram_test');
  if (error) { $('#tg-err').textContent = friendly(error); return; }
  toast('Prueba enviada, revisa tu Telegram');
});

/* =========================================================
   Dashboard
   ========================================================= */
const SOLD = ['confirmado', 'enviado', 'entregado'];
let dash = { orders: [], expenses: [], costs: {}, period: 'month' };

async function loadDash() {
  const [o, e, c] = await Promise.all([
    sb.from('rr_orders').select('id,code,items,total,discount,status,created_at').order('created_at', { ascending: true }),
    sb.from('rr_expenses').select('*').order('spent_on', { ascending: false }).order('created_at', { ascending: false }),
    sb.from('rr_product_costs').select('product_id,cost'),
  ]);
  const err = o.error || e.error || c.error;
  if (err) { $('#dash').innerHTML = `<p class="err">${esc(friendly(err))}</p>`; return; }
  const bySlug = {};
  (c.data || []).forEach(r => { const p = products.find(x => x.id === r.product_id); if (p) bySlug[p.slug] = r.cost; });
  dash.orders = o.data || []; dash.expenses = e.data || []; dash.costs = bySlug;
  renderDash();
  renderExpenses();
}

function range(period) {
  const now = new Date();
  const y = now.getFullYear(), m = now.getMonth();
  if (period === 'month') return [new Date(y, m, 1), now];
  if (period === 'prev') return [new Date(y, m - 1, 1), new Date(y, m, 1)];
  if (period === '30') return [new Date(now - 30 * 864e5), now];
  if (period === 'year') return [new Date(y, 0, 1), now];
  return [new Date(2000, 0, 1), now];
}
/* Gastos se guardan por día (AAAA-MM-DD): se comparan por día, incluyendo hoy */
const ymd = d => { const x = new Date(d); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`; };
const dayIn = (day, [a, b]) => day >= ymd(a) && (Date.now() - b < 5000 ? day <= ymd(b) : day < ymd(b));
const inRange = (d, [a, b]) => { const t = new Date(d); return t >= a && t < b || (t >= a && +t === +b); };

function orderCost(o) {
  let cost = 0, missing = new Set();
  o.items.forEach(it => {
    const parts = it.type === 'fit' ? it.parts : [it];
    parts.forEach(pt => {
      const c = pt.cost ?? dash.costs[pt.slug];
      if (!c) missing.add(pt.name);
      cost += (c || 0) * it.qty;
    });
  });
  return { cost, missing };
}

function stats(win) {
  const sold = dash.orders.filter(o => SOLD.includes(o.status) && inRange(o.created_at, win));
  const pending = dash.orders.filter(o => o.status === 'nuevo' && inRange(o.created_at, win));
  let cogs = 0; const missing = new Set();
  sold.forEach(o => { const r = orderCost(o); cogs += r.cost; r.missing.forEach(n => missing.add(n)); });
  const sales = sold.reduce((a, o) => a + o.total, 0);
  const exp = dash.expenses.filter(x => x.kind === 'gasto' && dayIn(x.spent_on, win));
  const gastos = exp.reduce((a, x) => a + x.amount, 0);
  const units = sold.reduce((a, o) => a + o.items.reduce((b, it) => b + it.qty * (it.type === 'fit' ? it.parts.length : 1), 0), 0);
  return { sold, pending, sales, cogs, gross: sales - cogs, gastos, net: sales - cogs - gastos, exp, missing, units,
    pendingTotal: pending.reduce((a, o) => a + o.total, 0) };
}

const pct = (a, b) => b ? Math.round(a / b * 100) : 0;
function delta(now, before) {
  if (!before) return '';
  const d = Math.round((now - before) / Math.abs(before) * 100);
  return `<small class="${d >= 0 ? 'up' : 'down'}">${d >= 0 ? '▲' : '▼'} ${Math.abs(d)}% vs periodo anterior</small>`;
}

function salesChart(st, win) {
  const [a, b] = win;
  const days = Math.max(1, Math.ceil((b - a) / 864e5));
  const byMonth = days > 62;
  const buckets = new Map();
  if (byMonth) {
    const start = dash.period === 'all' && st.sold.length ? new Date(st.sold[0].created_at) : a;
    for (let d = new Date(start.getFullYear(), start.getMonth(), 1); d <= b; d.setMonth(d.getMonth() + 1)) buckets.set(`${d.getFullYear()}-${d.getMonth()}`, { label: d.toLocaleDateString('es-MX', { month: 'short' }), v: 0 });
  } else {
    for (let d = new Date(a.getFullYear(), a.getMonth(), a.getDate()); d < b; d.setDate(d.getDate() + 1)) buckets.set(d.toDateString(), { label: String(d.getDate()), v: 0 });
  }
  st.sold.forEach(o => {
    const d = new Date(o.created_at);
    const k = byMonth ? `${d.getFullYear()}-${d.getMonth()}` : new Date(d.getFullYear(), d.getMonth(), d.getDate()).toDateString();
    if (buckets.has(k)) buckets.get(k).v += o.total;
  });
  const arr = [...buckets.values()].slice(-36);
  const max = Math.max(1, ...arr.map(x => x.v));
  const W = 320, H = 120, bw = W / arr.length;
  const every = Math.ceil(arr.length / 8);
  return `<svg class="chart" viewBox="0 0 ${W} ${H + 16}" role="img" aria-label="Ventas por ${byMonth ? 'mes' : 'día'}">
    ${arr.map((x, i) => { const h = x.v ? Math.max(3, x.v / max * H) : 1; return `<rect x="${i * bw + bw * 0.15}" y="${H - h}" width="${bw * 0.7}" height="${h}" rx="2" fill="${x.v ? '#000' : '#d3d3cf'}"><title>${x.label}: ${money(x.v)}</title></rect>`; }).join('')}
    ${arr.map((x, i) => i % every === 0 ? `<text x="${i * bw + bw / 2}" y="${H + 12}" text-anchor="middle">${esc(x.label)}</text>` : '').join('')}
  </svg>`;
}

function renderDash() {
  const win = range(dash.period);
  const st = stats(win);
  const span = win[1] - win[0];
  const prev = dash.period === 'all' ? null : stats(dash.period === 'month' ? range('prev') : [new Date(win[0] - span), win[0]]);
  const ticket = st.sold.length ? Math.round(st.sales / st.sold.length) : 0;
  const margin = pct(st.net, st.sales);

  // Inversión (de siempre)
  const all = stats(range('all'));
  const inv = dash.expenses.filter(x => x.kind === 'inversion').reduce((a, x) => a + x.amount, 0);
  const recovered = all.sales - all.gastos;
  const recPct = inv ? Math.max(0, Math.min(100, Math.round(recovered / inv * 100))) : 0;

  // Inventario
  let units = 0, atCost = 0, atPrice = 0;
  products.forEach(p => {
    if (!p.stock) return;
    const n = Object.values(p.stock).reduce((a, r) => a + Object.values(r || {}).reduce((b, v) => b + (Number(v) || 0), 0), 0);
    units += n; atCost += n * (dash.costs[p.slug] || 0); atPrice += n * p.price;
  });

  // Top prendas del periodo
  const top = new Map();
  st.sold.forEach(o => o.items.forEach(it => {
    const parts = it.type === 'fit' ? it.parts : [it];
    const base = it.type === 'fit' ? parts.reduce((a, p2) => a + (p2.price || 0), 0) || 1 : 1;
    parts.forEach(pt => {
      const k = `${pt.name}|${pt.color_name}`;
      const rev = it.type === 'fit' ? Math.round(it.total * (pt.price || 0) / base) : it.total;
      const cur = top.get(k) || { name: pt.name, color: pt.color_name, image: pt.image, units: 0, rev: 0 };
      cur.units += it.qty; cur.rev += rev; top.set(k, cur);
    });
  }));
  const topList = [...top.values()].sort((a, b) => b.rev - a.rev).slice(0, 5);

  // Gastos por categoría
  const cats = new Map();
  st.exp.forEach(x => cats.set(x.category, (cats.get(x.category) || 0) + x.amount));
  const catList = [...cats.entries()].sort((a, b) => b[1] - a[1]);
  const catMax = Math.max(1, ...catList.map(c => c[1]));

  const fmax = Math.max(1, st.sales);
  const flow = (label, v, cls = '') => `<div class="flow-row ${cls}"><span>${label}</span><b>${v < 0 ? '−' : ''}${money(Math.abs(v))}</b><div class="bar-bg"><i style="width:${Math.min(100, Math.abs(v) / fmax * 100)}%"></i></div></div>`;

  $('#dash').innerHTML = `
    <div class="kpis">
      <div class="kpi hero"><span>Utilidad neta</span><b class="${st.net < 0 ? 'down' : ''}">${st.net < 0 ? '−' : ''}${money(Math.abs(st.net))}</b>
        <small>${st.sales ? `${margin}% de margen · ` : ''}lo que te queda después de costos y gastos</small>${prev ? delta(st.net, prev.net) : ''}</div>
      <div class="kpi"><span>Ventas</span><b>${money(st.sales)}</b>${prev ? delta(st.sales, prev.sales) : '<small>&nbsp;</small>'}</div>
      <div class="kpi"><span>Pedidos</span><b>${st.sold.length}</b><small>${st.units} ${st.units === 1 ? 'pieza' : 'piezas'} vendidas</small></div>
      <div class="kpi"><span>Ticket promedio</span><b>${money(ticket)}</b><small>por pedido</small></div>
      <div class="kpi"><span>Por confirmar</span><b>${money(st.pendingTotal)}</b><small>${st.pending.length} ${st.pending.length === 1 ? 'pedido nuevo' : 'pedidos nuevos'}</small></div>
    </div>

    <section class="panel-card">
      <h2>De dónde sale tu utilidad</h2>
      <div class="flow">
        ${flow('Ventas', st.sales)}
        ${flow('− Costo de la mercancía vendida', -st.cogs, 'minus')}
        ${flow('= Utilidad bruta', st.gross)}
        ${flow('− Gastos', -st.gastos, 'minus')}
        ${flow('= Utilidad neta', st.net, `total${st.net < 0 ? ' neg' : ''}`)}
      </div>
      ${st.missing.size ? `<p class="small down">Falta el costo de: ${[...st.missing].map(esc).join(', ')}. Ponlo en cada prenda para que la utilidad sea exacta.</p>` : ''}
    </section>

    <section class="panel-card">
      <h2>Ventas ${dash.period === 'year' || dash.period === 'all' ? 'por mes' : 'por día'}</h2>
      ${st.sold.length ? salesChart(st, win) : '<p class="muted small">Sin ventas confirmadas en este periodo. Solo cuentan los pedidos confirmados, enviados o entregados.</p>'}
    </section>

    <section class="panel-card">
      <h2>Tu inversión</h2>
      ${inv ? `
        <div class="progress" role="progressbar" aria-valuenow="${recPct}" aria-valuemin="0" aria-valuemax="100"><i style="width:${recPct}%"></i></div>
        <p class="small">Invertiste <b>${money(inv)}</b>. Llevas recuperado <b>${money(Math.max(0, recovered))}</b> (${recPct}%).</p>
        <p class="small ${recovered >= inv ? 'up' : 'muted'}">${recovered >= inv ? `¡Ya recuperaste todo! Ganancia libre: <b>${money(recovered - inv)}</b>` : `Te faltan ${money(inv - Math.max(0, recovered))} para recuperarla.`}</p>`
      : '<p class="muted small">Registra como <b>Inversión</b> lo que has metido al negocio (mercancía, equipo, fotos) para ver cuánto llevas recuperado.</p>'}
    </section>

    <div class="two-col">
      <section class="panel-card">
        <h2>Lo que más se vende</h2>
        ${topList.length ? `<ul class="top-list">${topList.map(t => `<li><img src="${esc(assetUrl(t.image))}" alt=""><div>${esc(t.name)}<small>${esc(t.color)} · ${t.units} ${t.units === 1 ? 'pieza' : 'piezas'}</small></div><b>${money(t.rev)}</b></li>`).join('')}</ul>` : '<p class="muted small">Aquí vas a ver tus prendas estrella.</p>'}
      </section>
      <section class="panel-card">
        <h2>Gastos por categoría</h2>
        ${catList.length ? catList.map(([c, v]) => `<div class="cat-row"><span>${esc(c)}</span><b>${money(v)}</b><div class="bar-bg"><i style="width:${v / catMax * 100}%"></i></div></div>`).join('') : '<p class="muted small">Sin gastos en este periodo.</p>'}
      </section>
    </div>

    <section class="panel-card">
      <h2>Inventario</h2>
      ${units ? `<div class="kpis">
        <div class="kpi"><span>Piezas</span><b>${units}</b></div>
        <div class="kpi"><span>Vale a costo</span><b>${money(atCost)}</b></div>
        <div class="kpi"><span>Vale a precio</span><b>${money(atPrice)}</b></div>
        <div class="kpi"><span>Ganancia si vendes todo</span><b>${money(atPrice - atCost)}</b></div>
      </div>` : '<p class="muted small">Activa “Controlar piezas” en tus prendas para ver cuánto vale tu inventario.</p>'}
    </section>`;
}

$('#period').addEventListener('click', e => {
  const b = e.target.closest('[data-p]');
  if (!b) return;
  dash.period = b.dataset.p;
  $$('#period [data-p]').forEach(x => x.setAttribute('aria-pressed', x === b));
  renderDash();
});

/* ---------- Gastos e inversión ---------- */
function renderExpenses() {
  const list = dash.expenses.slice(0, 40);
  $('#expenses').innerHTML = list.length ? list.map(x => `<li class="exp">
      <div>${esc(x.category)}${x.kind === 'inversion' ? '<span class="inv">INVERSIÓN</span>' : ''}<small>${new Date(x.spent_on + 'T12:00:00').toLocaleDateString('es-MX', { day: 'numeric', month: 'short', year: 'numeric' })}${x.note ? ' · ' + esc(x.note) : ''}</small></div>
      <b>${money(x.amount)}</b>
      <button type="button" data-delexp="${esc(x.id)}" aria-label="Borrar ${esc(x.category)} de ${money(x.amount)}">×</button>
    </li>`).join('') : '<li class="empty">Anota aquí lo que gastas (envíos, publicidad, empaques) y lo que inviertes (mercancía, equipo).</li>';
}

$('#add-expense').addEventListener('click', () => {
  $('#exp-form').reset();
  $('#e-date').value = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  $('#exp-err').textContent = '';
  kindHelp();
  $('#exp-dlg').showModal();
  $('#e-amount').focus();
});
function kindHelp() {
  const inv = $('#exp-form').kind.value === 'inversion';
  $('#kind-help').textContent = inv ? 'Inversión: lo que metes para arrancar o crecer (mercancía, equipo, fotos). Se va recuperando con tus ventas.'
    : 'Gasto: lo que cuesta operar (envíos, publicidad, empaques, comisiones).';
  $('#e-cat').placeholder = inv ? 'Mercancía' : 'Envíos';
}
$('#exp-form').addEventListener('change', e => { if (e.target.name === 'kind') kindHelp(); });
$('#exp-dlg [data-close]').addEventListener('click', () => $('#exp-dlg').close());
$('#exp-form').addEventListener('submit', async e => {
  e.preventDefault();
  const amount = Math.round(Number($('#e-amount').value));
  const category = $('#e-cat').value.trim();
  const spent_on = $('#e-date').value;
  if (!amount || amount < 1) { $('#exp-err').textContent = 'Escribe el monto.'; return $('#e-amount').focus(); }
  if (!category) { $('#exp-err').textContent = 'Escribe la categoría.'; return $('#e-cat').focus(); }
  if (!spent_on) { $('#exp-err').textContent = 'Elige la fecha.'; return; }
  const { error } = await sb.from('rr_expenses').insert({ amount, category, spent_on, kind: $('#exp-form').kind.value, note: $('#e-note').value.trim() });
  if (error) { $('#exp-err').textContent = friendly(error); return; }
  $('#exp-dlg').close();
  toast('Guardado');
  loadDash();
});
$('#expenses').addEventListener('click', async e => {
  const b = e.target.closest('[data-delexp]');
  if (!b) return;
  const x = dash.expenses.find(y => y.id === b.dataset.delexp);
  if (!confirm(`¿Borrar ${x.category} de ${money(x.amount)}?`)) return;
  const { error } = await sb.from('rr_expenses').delete().eq('id', x.id);
  if (error) return toast(friendly(error), true);
  loadDash();
});


/* =========================================================
   Fechas para <input type="datetime-local">
   ========================================================= */
function toLocalInput(iso) {
  const d = new Date(iso);
  if (isNaN(d)) return '';
  const p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

/* =========================================================
   Promos: próximo drop, avísame, rasca y gana, personalización y cupones
   ========================================================= */
let coupons = [];
async function loadPromos() {
  const [st, cp, wl] = await Promise.all([
    sb.from('rr_store_settings').select('drop_name,drop_at,drop_note,custom_price,custom_max,scratch_enabled').eq('id', 1).maybeSingle(),
    sb.from('rr_coupons').select('*').order('created_at', { ascending: false }),
    sb.from('rr_waitlist').select('*').order('created_at', { ascending: false }).limit(500),
  ]);
  const err = st.error || cp.error || wl.error;
  if (err) { toast(friendly(err), true); return; }
  const d = st.data || {};
  $('#d-name').value = d.drop_name || '';
  $('#d-at').value = d.drop_at ? toLocalInput(d.drop_at) : '';
  $('#d-note').value = d.drop_note || '';
  $('#c-price').value = d.custom_price ?? 150;
  $('#c-max').value = d.custom_max ?? 12;
  $('#sc-on').checked = d.scratch_enabled !== false;
  coupons = cp.data || [];
  renderCoupons();
  renderWaitlist(wl.data || []);
}

$('#drop-form').addEventListener('submit', async e => {
  e.preventDefault();
  const name = $('#d-name').value.trim(), at = $('#d-at').value, note = $('#d-note').value.trim();
  if ((name && !at) || (!name && at)) { $('#drop-err').textContent = 'Pon nombre y fecha juntos, o deja los dos vacíos para quitar la cuenta regresiva.'; return; }
  $('#drop-err').textContent = '';
  const { error } = await sb.from('rr_store_settings').update({ drop_name: name, drop_at: at ? new Date(at).toISOString() : null, drop_note: note }).eq('id', 1);
  if (error) return toast(friendly(error), true);
  toast(name ? `Cuenta regresiva de “${name}” activa` : 'Cuenta regresiva quitada');
});

$('#extras-form').addEventListener('submit', async e => {
  e.preventDefault();
  const price = Math.max(0, Math.round(Number($('#c-price').value) || 0));
  const max = Math.min(20, Math.max(1, Math.round(Number($('#c-max').value) || 12)));
  const { error } = await sb.from('rr_store_settings').update({ custom_price: price, custom_max: max, scratch_enabled: $('#sc-on').checked }).eq('id', 1);
  if (error) return toast(friendly(error), true);
  toast('Guardado');
});

function renderCoupons() {
  const box = $('#coupons');
  if (!coupons.length) { box.innerHTML = '<li class="empty">Todavía no hay cupones. Crea uno arriba: los que tengan “Sale en el rasca y gana” aparecen en la tarjeta de la tienda.</li>'; return; }
  box.innerHTML = coupons.map(c => {
    const left = c.uses_left === null ? 'sin límite' : `${c.uses_left} ${c.uses_left === 1 ? 'queda' : 'quedan'}`;
    const off = !c.active || c.uses_left === 0;
    return `<li class="row nothumb${off ? ' is-off' : ''}">
      <div class="row-main static"><b>${esc(c.code)}</b>
        <span>${c.kind === 'envio' ? 'Envío gratis' : `${c.value}% de descuento`} · ${left} · usado ${c.used} ${c.used === 1 ? 'vez' : 'veces'}</span>
        <div class="badges">${c.in_scratch ? '<span class="badge star">Rasca y gana</span>' : ''}${off ? '<span class="badge off">Apagado</span>' : ''}</div></div>
      <div class="row-side">
        <button class="move more" type="button" data-ctoggle="${esc(c.id)}" aria-label="${c.active ? 'Apagar' : 'Encender'} ${esc(c.code)}">${c.active ? '⏸' : '▶'}</button>
        <button class="move" type="button" data-cdel="${esc(c.id)}" aria-label="Borrar ${esc(c.code)}">✕</button>
      </div></li>`;
  }).join('');
}

$('#cp-kind').addEventListener('change', () => { $('#cp-value-row').hidden = $('#cp-kind').value === 'envio'; });
$('#coupon-new').addEventListener('submit', async e => {
  e.preventDefault();
  const code = $('#cp-code').value.trim().toUpperCase().replace(/\s+/g, '');
  const kind = $('#cp-kind').value;
  const value = kind === 'envio' ? 0 : Math.round(Number($('#cp-value').value));
  const usesRaw = $('#cp-uses').value.trim();
  const err = $('#cp-err');
  err.textContent = '';
  if (!/^[A-Z0-9-]{3,20}$/.test(code)) { err.textContent = 'El código lleva de 3 a 20 letras, números o guiones. Ejemplo: RR10'; return; }
  if (kind === 'pct' && !(value >= 1 && value <= 90)) { err.textContent = 'El descuento va de 1% a 90%.'; return; }
  const row = { code, kind, value, uses_left: usesRaw === '' ? null : Math.max(0, Math.round(Number(usesRaw))), in_scratch: $('#cp-scratch').checked };
  const { error } = await sb.from('rr_coupons').insert(row);
  if (error) { err.textContent = /duplicate/i.test(error.message) ? 'Ya existe un cupón con ese código.' : friendly(error); return; }
  $('#coupon-new').reset(); $('#cp-value-row').hidden = false;
  toast(`Cupón ${code} creado`);
  loadPromos();
});
$('#coupons').addEventListener('click', async e => {
  const b = e.target.closest('button');
  if (!b) return;
  const c = coupons.find(x => x.id === (b.dataset.ctoggle || b.dataset.cdel));
  if (!c) return;
  if (b.dataset.cdel) {
    if (!confirm(`¿Borrar el cupón ${c.code}?`)) return;
    const { error } = await sb.from('rr_coupons').delete().eq('id', c.id);
    if (error) return toast(friendly(error), true);
  } else {
    const { error } = await sb.from('rr_coupons').update({ active: !c.active }).eq('id', c.id);
    if (error) return toast(friendly(error), true);
  }
  loadPromos();
});

let waitlist = [];
function renderWaitlist(rows) {
  waitlist = rows;
  $('#wl-summary').textContent = `${rows.length} ${rows.length === 1 ? 'persona' : 'personas'} esperando`;
  $('#wl-copy').hidden = !rows.length;
  $('#waitlist').innerHTML = rows.length ? rows.map(w => `<li class="row nothumb"><div class="row-main static"><b>${esc(w.name)}</b><span>${esc(w.contact)}${w.drop_name ? ` · ${esc(w.drop_name)}` : ''} · ${ago(w.created_at)}</span></div>
      <div class="row-side">${/^\+?[\d\s-]{10,}$/.test(w.contact) ? `<a class="move more" href="https://wa.me/${w.contact.replace(/\D/g, '').replace(/^(\d{10})$/, '52$1')}" target="_blank" rel="noopener" aria-label="Escribir a ${esc(w.name)} por WhatsApp">💬</a>` : ''}
      <button class="move" type="button" data-wldel="${esc(w.id)}" aria-label="Quitar a ${esc(w.name)}">✕</button></div></li>`).join('')
    : '<li class="empty">Nadie se ha apuntado todavía. La lista se llena desde la cuenta regresiva de la tienda.</li>';
}
$('#waitlist').addEventListener('click', async e => {
  const b = e.target.closest('[data-wldel]');
  if (!b) return;
  const { error } = await sb.from('rr_waitlist').delete().eq('id', b.dataset.wldel);
  if (error) return toast(friendly(error), true);
  loadPromos();
});
$('#wl-copy').addEventListener('click', async () => {
  const txt = waitlist.map(w => `${w.name}: ${w.contact}`).join('\n');
  try { await navigator.clipboard.writeText(txt); toast('Lista copiada'); } catch { prompt('Copia la lista:', txt); }
});

/* =========================================================
   La banda: fotos de clientes por aprobar
   ========================================================= */
const WALL_BUCKET = 'rr-wall';
let wallRows = [];
async function loadWall() {
  const { data, error } = await sb.from('rr_wall').select('*').order('approved', { ascending: true }).order('created_at', { ascending: false });
  if (error) return toast(friendly(error), true);
  wallRows = data || [];
  const pend = wallRows.filter(w => !w.approved).length;
  $('#wall-summary').textContent = `${pend} por revisar · ${wallRows.length - pend} publicadas`;
  const badge = $('#wall-badge'); badge.hidden = !pend; badge.textContent = pend;
  $('#wall-list').innerHTML = wallRows.length ? wallRows.map(w => {
    const url = sb.storage.from(WALL_BUCKET).getPublicUrl(w.image_path).data.publicUrl;
    return `<li class="wall-card${w.approved ? ' ok' : ''}"><img src="${esc(url)}" alt="Foto de ${esc(w.name)}" loading="lazy">
      <div><b>${esc(w.name)}</b> <span class="muted small">${esc(w.handle)} · ${ago(w.created_at)}</span></div>
      <div class="wall-acts">${w.approved ? '<button type="button" class="btn btn-ghost" data-wapp="0" data-wid="' + esc(w.id) + '">Ocultar</button>' : '<button type="button" class="btn" data-wapp="1" data-wid="' + esc(w.id) + '">Publicar</button>'}
        <button type="button" class="btn btn-ghost" data-wdel="${esc(w.id)}">Borrar</button></div></li>`;
  }).join('') : '<li class="empty">Todavía no llegan fotos. Los clientes las suben desde “La banda” en la tienda.</li>';
}
$('#wall-list').addEventListener('click', async e => {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.wapp !== undefined) {
    const { error } = await sb.from('rr_wall').update({ approved: b.dataset.wapp === '1' }).eq('id', b.dataset.wid);
    if (error) return toast(friendly(error), true);
    toast(b.dataset.wapp === '1' ? 'Publicada en la pared' : 'Ocultada');
  }
  if (b.dataset.wdel) {
    const w = wallRows.find(x => x.id === b.dataset.wdel);
    if (!w || !confirm(`¿Borrar la foto de ${w.name}?`)) return;
    const { error } = await sb.from('rr_wall').delete().eq('id', w.id);
    if (error) return toast(friendly(error), true);
    await sb.storage.from(WALL_BUCKET).remove([w.image_path]);
    toast('Foto borrada');
  }
  loadWall();
});
