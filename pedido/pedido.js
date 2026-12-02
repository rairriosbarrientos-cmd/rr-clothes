'use strict';
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const MXN = (() => { try { return new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN', minimumFractionDigits: 0, maximumFractionDigits: 0 }); } catch { return null; } })();
const money = n => { const v = Math.round(Number(n) || 0); return MXN ? MXN.format(v) : '$' + v.toLocaleString('es-MX'); };
const src = u => /^https?:\/\//.test(u) ? u : `../${u}`;           // fotos de respaldo viven en /assets
const photo = u => /\.jpe?g(\?|$)/i.test(u) ? ' photo' : '';
const STATUS = { nuevo: 'Nuevo', confirmado: 'Confirmado', enviado: 'Enviado', entregado: 'Entregado', cancelado: 'Cancelado' };

function fail(msg) {
  $('#o-main').innerHTML = `<p class="o-muted">${esc(msg)}</p><a class="btn" href="../">Ir a la tienda</a>`;
}

async function load() {
  const id = new URLSearchParams(location.search).get('id') || '';
  const cfg = window.RR_CONFIG || {};
  if (!/^[0-9a-f-]{36}$/i.test(id)) return fail('Este link de pedido no es válido.');
  if (!cfg.supabaseUrl || !cfg.supabaseAnonKey) return fail('La tienda no está conectada.');
  let o = null;
  try {
    const res = await fetch(cfg.supabaseUrl.replace(/\/$/, '') + '/rest/v1/rpc/rr_get_order', {
      method: 'POST',
      headers: { apikey: cfg.supabaseAnonKey, Authorization: `Bearer ${cfg.supabaseAnonKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_id: id }),
    });
    if (!res.ok) throw new Error(res.status);
    o = await res.json();
  } catch { return fail('No pudimos cargar el pedido. Revisa tu conexión y vuelve a abrir el link.'); }
  if (!o) return fail('No encontramos este pedido.');

  document.title = `Pedido ${o.code} · RR Clothes`;
  const date = new Date(o.created_at).toLocaleString('es-MX', { dateStyle: 'medium', timeStyle: 'short' });
  const items = (o.items || []).map(it => it.type === 'fit' ? `
    <article class="o-fit">
      <header><b>Fit completo</b><span>${money(it.total)}</span></header>
      <div class="parts">${(it.parts || []).map(p => `
        <div class="part"><div class="o-img${photo(p.image)}"><img src="${esc(src(p.image))}" alt="${esc(p.name)} ${esc(p.color_name)}"></div>
        <span>${esc(p.name)}<br>${esc(p.color_name)} · ${esc(p.size || it.size)}</span></div>`).join('')}</div>
      <p class="v">${it.qty} ${it.qty === 1 ? 'fit' : 'fits'} · ${money(it.unit)} c/u con descuento</p>
    </article>` : `
    <article class="o-item">
      <div class="o-img${photo(it.image)}"><img src="${esc(src(it.image))}" alt="${esc(it.name)} ${esc(it.color_name)}"></div>
      <div><h3>${esc(it.name)}</h3>
        <p class="v">Color ${esc(it.color_name)} · Talla ${esc(it.size)} · ${it.qty} ${it.qty === 1 ? 'pieza' : 'piezas'}</p>
        ${it.custom ? `<p class="v">Espalda: “${esc(it.custom)}”</p>` : ''}
        <p class="pr">${money(it.total)}${it.qty > 1 ? ` <span class="o-muted">(${money(it.unit)} c/u)</span>` : ''}</p></div>
    </article>`).join('');

  $('#o-main').innerHTML = `
    <div class="o-head">
      <div><p>Pedido</p><h1>${esc(o.code)}</h1><p>${esc(date)}</p></div>
      <span class="status ${esc(o.status)}">${esc(STATUS[o.status] || o.status)}</span>
    </div>
    <div class="o-items">${items}</div>
    <div class="o-sum">
      ${o.discount ? `<div class="save"><span>Ahorro por fit</span><span>−${money(o.discount)}</span></div>` : ''}
      ${o.coupon ? `<div class="save"><span>Cupón ${esc(o.coupon)}</span><span>${o.free_shipping ? 'Envío gratis' : `−${money(o.coupon_discount)}`}</span></div>` : ''}
      <div class="total"><span>Total</span><span>${money(o.total)}</span></div>
      <p class="o-muted">${o.free_shipping ? 'Con envío gratis.' : 'El envío se confirma por WhatsApp.'}</p>
    </div>
    <a class="btn" href="../">Ver la tienda</a>`;
}
load();
