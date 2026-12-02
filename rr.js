'use strict';
/* =========================================================
   RR Clothes: lo que se agregó sobre la base de la tienda.
   - Moneda 3D del logo en la portada (se gira con el dedo)
   - Próximo drop con cuenta regresiva y "Avísame"
   - Rasca y gana (cupones de /admin → Promos)
   - ¿Qué talla soy?
   - Personaliza tu prenda (vista previa en vivo)
   - Pared de la banda (fotos de clientes con aprobación)
   Usa lo que define app.js: $, $$, esc, money, STORE, PRODUCTS, cur, open, close, toast, setCoupon, couponLabel, tintOf, img, setSize.
   ========================================================= */
(() => {
  const cfg = () => window.RR_CONFIG || {};
  const api = path => cfg().supabaseUrl.replace(/\/$/, '') + path;
  const headers = (extra = {}) => ({ apikey: cfg().supabaseAnonKey, Authorization: `Bearer ${cfg().supabaseAnonKey}`, ...extra });
  const rpc = async (fn, body = {}) => {
    const r = await fetch(api(`/rest/v1/rpc/${fn}`), { method: 'POST', headers: headers({ 'Content-Type': 'application/json' }), body: JSON.stringify(body) });
    const data = await r.json().catch(() => null);
    if (!r.ok) throw new Error((data && data.message) || `Error ${r.status}`);
    return data;
  };
  const pad = n => String(Math.max(0, n)).padStart(2, '0');

  /* ---------------- Moneda 3D ---------------- */
  function coin() {
    const cv = $('#coin3d');
    const fallback = () => { cv.hidden = true; $('#coin-fallback').hidden = false; };
    if (!window.THREE) return fallback();
    let r;
    try { r = new THREE.WebGLRenderer({ canvas: cv, antialias: true, alpha: true }); } catch { return fallback(); }
    r.setPixelRatio(Math.min(2, devicePixelRatio || 1));
    r.outputEncoding = THREE.sRGBEncoding;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 1.15;
    const scene = new THREE.Scene();
    const cam = new THREE.PerspectiveCamera(35, 1, 0.1, 100);
    // Reflejos: un cuarto oscuro con paneles de luz
    const pm = new THREE.PMREMGenerator(r), env = new THREE.Scene();
    env.add(new THREE.Mesh(new THREE.BoxGeometry(20, 20, 20), new THREE.MeshBasicMaterial({ color: 0x0a1426, side: THREE.BackSide })));
    [[0, 6, -2, 8, 2, 0xffffff], [-7, 0, 2, 2, 8, 0x4f8cff], [7, 1, 3, 2, 6, 0xdfe8ff], [0, -6, 4, 10, 1, 0x1d4470]].forEach(([x, y, z, w, h, c]) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: c, side: THREE.DoubleSide }));
      m.position.set(x, y, z); m.lookAt(0, 0, 0); env.add(m);
    });
    scene.environment = pm.fromScene(env, 0.04).texture;
    scene.add(new THREE.AmbientLight(0x8fa8c8, 0.35));
    const d1 = new THREE.DirectionalLight(0xffffff, 1.6); d1.position.set(3, 4, 6); scene.add(d1);
    const p1 = new THREE.PointLight(0x4f8cff, 3, 20); p1.position.set(-4, -2, 4); scene.add(p1);
    const p2 = new THREE.PointLight(0xffffff, 2, 20); p2.position.set(4, 2, -4); scene.add(p2);

    const face = (im, mirror) => {
      const c = document.createElement('canvas'); c.width = c.height = 1024;
      const x = c.getContext('2d');
      const g = x.createRadialGradient(420, 380, 40, 512, 512, 520);
      g.addColorStop(0, '#2b5a92'); g.addColorStop(0.6, '#193b61'); g.addColorStop(1, '#0d2440');
      x.fillStyle = g; x.beginPath(); x.arc(512, 512, 512, 0, 7); x.fill();
      if (mirror) { x.translate(1024, 0); x.scale(-1, 1); }
      x.drawImage(im, 72, 72, 880, 880);
      const t = new THREE.CanvasTexture(c);
      t.encoding = THREE.sRGBEncoding; t.anisotropy = 8; t.center.set(0.5, 0.5); t.rotation = Math.PI / 2;
      return t;
    };
    const ec = document.createElement('canvas'); ec.width = 512; ec.height = 16;
    const ex = ec.getContext('2d');
    for (let i = 0; i < 512; i += 4) { ex.fillStyle = i % 8 ? '#9aa6b6' : '#e8eef6'; ex.fillRect(i, 0, 4, 16); }
    const et = new THREE.CanvasTexture(ec); et.wrapS = THREE.RepeatWrapping; et.repeat.set(6, 1);
    const edge = new THREE.MeshStandardMaterial({ color: 0xd9e1ec, metalness: 1, roughness: 0.22, map: et });
    const chrome = new THREE.MeshStandardMaterial({ color: 0xe6ecf4, metalness: 1, roughness: 0.15 });
    const group = new THREE.Group(); scene.add(group);
    const im = new Image();
    im.onload = () => {
      const mat = m => new THREE.MeshStandardMaterial({ map: face(im, m), metalness: 0.45, roughness: 0.35 });
      const mesh = new THREE.Mesh(new THREE.CylinderGeometry(2, 2, 0.3, 128, 1), [edge, mat(false), mat(true)]);
      mesh.rotation.x = Math.PI / 2; group.add(mesh);
      [0.155, -0.155].forEach(z => { const t = new THREE.Mesh(new THREE.TorusGeometry(2, 0.07, 24, 160), chrome); t.position.z = z; group.add(t); });
      draw();
    };
    im.src = 'assets/logo-white.png';
    // Polvo flotando
    const n = 600, pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const rr = 4 + Math.random() * 9, th = Math.random() * 6.28, ph = Math.acos(2 * Math.random() - 1);
      pos[i * 3] = rr * Math.sin(ph) * Math.cos(th); pos[i * 3 + 1] = rr * Math.sin(ph) * Math.sin(th) * 0.6; pos[i * 3 + 2] = rr * Math.cos(ph) - 4;
    }
    const pg = new THREE.BufferGeometry(); pg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const dust = new THREE.Points(pg, new THREE.PointsMaterial({ color: 0x193b61, size: 0.03, transparent: true, opacity: 0.35, depthWrite: false }));
    scene.add(dust);

    function size() {
      const w = cv.clientWidth, h = cv.clientHeight;
      if (!w || !h) return;
      r.setSize(w, h, false); cam.aspect = w / h;
      cam.position.z = w < 700 ? (w / h < 0.6 ? 15 : 12.5) : 9.5;
      cam.updateProjectionMatrix();
    }
    size(); addEventListener('resize', size);

    // Girar con el dedo o el mouse (con inercia); si no lo tocan, gira solo
    let spin = 0.006, rotY = 0.4, tiltX = 0, drag = null, vel = 0, visible = true, raf = 0;
    cv.addEventListener('pointerdown', e => { drag = { x: e.clientX, y: e.clientY }; vel = 0; cv.setPointerCapture(e.pointerId); cv.classList.add('grab'); });
    cv.addEventListener('pointermove', e => {
      if (!drag) return;
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      drag = { x: e.clientX, y: e.clientY };
      vel = dx * 0.012; rotY += vel; tiltX = Math.max(-0.7, Math.min(0.7, tiltX + dy * 0.006));
      if (reduced) draw();
    });
    const up = () => { drag = null; cv.classList.remove('grab'); };
    cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
    if ('IntersectionObserver' in window) new IntersectionObserver(([e]) => { visible = e.isIntersecting; if (visible && !raf && !reduced) raf = requestAnimationFrame(frame); }).observe(cv);

    function draw() {
      group.rotation.y = rotY; group.rotation.x = tiltX;
      const pr = Math.min(1, scrollY / innerHeight);
      group.position.y = (innerWidth < 700 ? 1.7 : 0.35) + pr * 2;
      dust.rotation.y += 0.0006;
      r.render(scene, cam);
    }
    function frame() {
      raf = 0;
      if (!visible || document.hidden) return;
      if (!drag) { rotY += spin + vel; vel *= 0.95; tiltX *= 0.96; }
      draw();
      raf = requestAnimationFrame(frame);
    }
    if (reduced) { draw(); setTimeout(draw, 400); } else raf = requestAnimationFrame(frame);
    document.addEventListener('visibilitychange', () => { if (!document.hidden && !raf && !reduced) raf = requestAnimationFrame(frame); });
  }

  /* ---------------- Próximo drop ---------------- */
  let cdTimer = null;
  function launch() {
    const sec = $('#lanzamiento');
    const at = STORE.dropAt ? Date.parse(STORE.dropAt) : NaN;
    if (!STORE.dropName || !Number.isFinite(at) || at <= Date.now()) { sec.hidden = true; return; }
    sec.hidden = false;
    $('#launch-title').textContent = STORE.dropName;
    $('#launch-note').textContent = STORE.dropNote;
    $('#launch-note').hidden = !STORE.dropNote;
    const tick = () => {
      const ms = at - Date.now();
      if (ms <= 0) { clearInterval(cdTimer); $('#launch-note').hidden = false; $('#launch-note').textContent = '¡Ya salió! Recarga la página para verlo.'; return; }
      const s = Math.floor(ms / 1000);
      $('#cd-d').textContent = pad(Math.floor(s / 86400)); $('#cd-h').textContent = pad(Math.floor(s % 86400 / 3600));
      $('#cd-m').textContent = pad(Math.floor(s % 3600 / 60)); $('#cd-s').textContent = pad(s % 60);
    };
    tick(); clearInterval(cdTimer); cdTimer = setInterval(tick, 1000);
  }
  $('#notify').addEventListener('submit', async e => {
    e.preventDefault();
    const name = $('#n-name').value.trim(), contact = $('#n-contact').value.trim(), msg = $('#notify-msg');
    if (!name || contact.length < 3) { msg.textContent = 'Escribe tu nombre y tu WhatsApp o correo.'; return; }
    const btn = $('#n-btn'); btn.disabled = true;
    try {
      const r = await fetch(api('/rest/v1/rr_waitlist'), { method: 'POST', headers: headers({ 'Content-Type': 'application/json', Prefer: 'return=minimal' }),
        body: JSON.stringify({ name: name.slice(0, 60), contact: contact.slice(0, 80), drop_name: STORE.dropName.slice(0, 40) }) });
      if (!r.ok) throw new Error(r.status);
      $('#notify').hidden = true;
      msg.textContent = `Listo, ${name}. Te avisamos en cuanto salga.`;
      try { localStorage.setItem('rr-notified', STORE.dropName); } catch { /* sin almacenamiento */ }
    } catch { msg.textContent = 'No se pudo guardar. Intenta otra vez.'; }
    btn.disabled = false;
  });

  /* ---------------- Rasca y gana ---------------- */
  let prize = null;
  async function scratch() {
    const sec = $('#rasca');
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem('rr-scratch') || 'null'); } catch { /* nada */ }
    if (saved && saved.code) { showPrize(saved, true); sec.hidden = false; return; }
    if (!STORE.scratch) return;
    try { prize = await rpc('rr_scratch'); } catch { return; }
    if (!prize || prize.none) return; // no hay cupones activos: la sección no sale
    sec.hidden = false;
    paintCover();
  }
  function showPrize(p, done) {
    $('#sp-value').textContent = couponLabel(p);
    $('#sp-code').textContent = `Código ${p.code}`;
    if (done) {
      $('#scratch-canvas').hidden = true;
      $('#scratch-msg').textContent = `Tu premio: ${couponLabel(p)} con el código ${p.code}. Ya está en tu bolsa.`;
    }
  }
  function paintCover() {
    const cv = $('#scratch-canvas'), box = $('#scratch-card');
    const w = box.clientWidth, h = box.clientHeight, k = Math.min(2, devicePixelRatio || 1);
    cv.width = w * k; cv.height = h * k;
    const x = cv.getContext('2d', { willReadFrequently: true });
    x.scale(k, k);
    const g = x.createLinearGradient(0, 0, w, h);
    g.addColorStop(0, '#9aa6b6'); g.addColorStop(0.5, '#e8eef6'); g.addColorStop(1, '#8a96a8');
    x.fillStyle = g; x.fillRect(0, 0, w, h);
    x.fillStyle = 'rgba(25,59,97,.55)';
    x.font = `400 ${Math.round(h * 0.2)}px Anton, Impact, sans-serif`;
    x.textAlign = 'center'; x.textBaseline = 'middle';
    x.fillText('RASCA AQUÍ', w / 2, h / 2);
    showPrize(prize, false);
    let down = false, last = null, checked = 0, won = false;
    const at = e => { const b = cv.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; };
    const rub = e => {
      if (!down || won) return;
      const [px, py] = at(e);
      x.globalCompositeOperation = 'destination-out';
      x.lineWidth = Math.max(28, w * 0.09); x.lineCap = 'round';
      x.beginPath(); x.moveTo(...(last || [px, py])); x.lineTo(px, py); x.stroke();
      last = [px, py];
      if (++checked % 8 === 0 && cleared() > 0.5) reveal();
    };
    const cleared = () => {
      const d = x.getImageData(0, 0, cv.width, cv.height).data;
      let clear = 0, n = 0;
      for (let i = 3; i < d.length; i += 64) { n++; if (d[i] < 40) clear++; }
      return clear / n;
    };
    const reveal = () => {
      won = true;
      cv.classList.add('gone');
      setCoupon({ code: prize.code, kind: prize.kind, value: prize.value });
      try { localStorage.setItem('rr-scratch', JSON.stringify(prize)); } catch { /* sin almacenamiento */ }
      $('#scratch-msg').textContent = `¡Ganaste ${couponLabel(prize)}! Código ${prize.code}. Ya quedó aplicado en tu bolsa.`;
      toast(`Ganaste ${couponLabel(prize)}: código ${prize.code}`);
      if (typeof commit === 'function') commit(true);
    };
    cv.addEventListener('pointerdown', e => { down = true; last = null; cv.setPointerCapture(e.pointerId); rub(e); });
    cv.addEventListener('pointermove', rub);
    ['pointerup', 'pointercancel'].forEach(ev => cv.addEventListener(ev, () => { down = false; last = null; }));
  }

  /* ---------------- ¿Qué talla soy? ---------------- */
  const RANK = { XS: 0, ECH: 0, S: 1, CH: 1, M: 2, L: 3, G: 3, XL: 4, XG: 4, XXL: 5, '2XL': 5, XXG: 5, '3XL': 6, XXXL: 6 };
  function recommend(h, w, pref, sizes) {
    let r = w < 58 ? 1 : w < 70 ? 2 : w < 83 ? 3 : w < 96 ? 4 : 5;
    if (h >= 185) r = Math.max(r, 3); else if (h <= 158) r = Math.min(r, 2);
    r = Math.max(0, Math.min(6, r + pref));
    const ranked = sizes.map(s => [s, RANK[String(s).toUpperCase()]]).filter(([, k]) => k !== undefined);
    if (!ranked.length) return null;
    ranked.sort((a, b) => Math.abs(a[1] - r) - Math.abs(b[1] - r) || b[1] - a[1]);
    return ranked[0][0];
  }
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-sizehelp]');
    if (!b) return;
    $('#sh-result').hidden = true;
    try { const s = JSON.parse(localStorage.getItem('rr-body') || 'null'); if (s) { $('#sh-h').value = s.h; $('#sh-w').value = s.w; } } catch { /* nada */ }
    $('#sizehelp').showModal();
  });
  $('#sh-form').addEventListener('submit', e => {
    e.preventDefault();
    const h = Number($('#sh-h').value), w = Number($('#sh-w').value);
    const pref = Number(($('input[name="sh-fit"]:checked') || {}).value || 0);
    const out = $('#sh-result'); out.hidden = false;
    if (!(h >= 130 && h <= 215) || !(w >= 35 && w <= 180)) { out.innerHTML = '<p class="err-msg">Revisa tu estatura (en cm) y tu peso (en kg).</p>'; return; }
    try { localStorage.setItem('rr-body', JSON.stringify({ h, w })); } catch { /* nada */ }
    const sizes = cur && cur.p ? cur.p.sizes : ['CH', 'M', 'G', 'XG'];
    const s = recommend(h, w, pref, sizes);
    if (!s) { out.innerHTML = '<p>Esta prenda usa otro tipo de tallas. Revisa su guía de medidas.</p>'; return; }
    out.innerHTML = `<p class="sh-kicker">Tu talla</p><p class="sh-size display">${esc(s)}</p>
      ${cur && cur.p ? `<button class="btn btn-dark btn-wide" type="button" id="sh-use">Usar talla ${esc(s)}</button>` : ''}`;
    $('#sh-use')?.addEventListener('click', () => { close($('#sizehelp')); if (cur && !isOut(cur.p, cur.c, s)) setSize(s); else toast(`La talla ${s} está agotada en este color`); });
  });

  /* ---------------- Personaliza tu prenda ---------------- */
  const CLEAN = /[^A-ZÁÉÍÓÚÑÜ0-9 .#&-]/g;
  document.addEventListener('input', e => {
    if (e.target.id !== 'custom-in' || !cur) return;
    const v = e.target.value.toUpperCase().replace(CLEAN, '').slice(0, STORE.customMax);
    if (v !== e.target.value) e.target.value = v;
    cur.custom = v.trim();
    paintCustom();
  });
  function paintCustom() {
    const box = $('#custom-prev');
    if (!box || !cur) return;
    $('#custom-txt').textContent = cur.custom || 'TU NOMBRE';
    box.classList.toggle('empty', !cur.custom);
    const add = $('#p-add');
    if (add && !add.disabled) add.textContent = `Agregar a la bolsa · ${money(cur.p.price + (cur.custom ? STORE.customPrice : 0))}`;
    tintOf(img(cur.p.id, cur.c)).then(c => { if (c && $('#custom-prev')) box.style.setProperty('--shirt', `rgb(${c[0]} ${c[1]} ${c[2]})`); });
  }
  // Al abrir la ficha o cambiar de color, se vuelve a pintar la vista previa
  new MutationObserver(() => paintCustom()).observe($('#p-body'), { childList: true });
  document.addEventListener('click', e => { if (e.target.closest('[data-color]')) setTimeout(paintCustom, 0); });

  /* ---------------- Pared de la banda ---------------- */
  const wallUrl = path => api(`/storage/v1/object/public/rr-wall/${path.split('/').map(encodeURIComponent).join('/')}`);
  async function wall() {
    try {
      const r = await fetch(api('/rest/v1/rr_wall?select=name,handle,image_path&approved=eq.true&order=created_at.desc&limit=24'), { headers: headers() });
      const rows = r.ok ? await r.json() : [];
      $('#wall-grid').innerHTML = rows.map(w => `<figure class="wall-item"><img src="${esc(wallUrl(w.image_path))}" alt="${esc(w.name)} usando RR Clothes" loading="lazy" decoding="async"><figcaption><b>${esc(w.name)}</b>${w.handle ? `<span>${esc(w.handle)}</span>` : ''}</figcaption></figure>`).join('');
      $('#wall-empty').hidden = rows.length > 0;
    } catch { $('#wall-empty').hidden = false; }
  }
  let wallBlob = null;
  $('#wall-open').addEventListener('click', () => { $('#wall-err').textContent = ''; $('#wall-dlg').showModal(); });
  $('#wall-file').addEventListener('change', async e => {
    const f = e.target.files[0];
    $('#wall-err').textContent = '';
    if (!f || !f.type.startsWith('image/')) { wallBlob = null; return; }
    try {
      wallBlob = await shrink(f, 1400);
      const pv = $('#wall-prev'); pv.src = URL.createObjectURL(wallBlob); pv.hidden = false; $('#wall-pick-txt').hidden = true;
    } catch { wallBlob = null; $('#wall-err').textContent = 'No pudimos leer esa foto. Prueba con otra.'; }
  });
  async function shrink(file, max) {
    const bmp = await createImageBitmap(file);
    const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height); bmp.close?.();
    return new Promise((res, rej) => c.toBlob(b => b ? res(b) : rej(new Error('sin imagen')), 'image/jpeg', 0.84));
  }
  $('#wall-form').addEventListener('submit', async e => {
    e.preventDefault();
    const err = $('#wall-err'), name = $('#wall-name').value.trim();
    let handle = $('#wall-ig').value.trim().replace(/\s+/g, '');
    if (handle && !handle.startsWith('@')) handle = '@' + handle;
    if (!wallBlob) { err.textContent = 'Elige tu foto.'; return; }
    if (!name) { err.textContent = 'Escribe tu nombre.'; return; }
    if (!$('#wall-ok').checked) { err.textContent = 'Marca la casilla para que podamos publicarla.'; return; }
    const btn = $('#wall-send'); btn.disabled = true; btn.textContent = 'Subiendo…'; err.textContent = '';
    const path = `wall/${Date.now()}-${Math.random().toString(36).slice(2, 10)}.jpg`;
    try {
      const up = await fetch(api(`/storage/v1/object/rr-wall/${path}`), { method: 'POST', headers: headers({ 'Content-Type': 'image/jpeg', 'x-upsert': 'false' }), body: wallBlob });
      if (!up.ok) throw new Error('foto');
      const ins = await fetch(api('/rest/v1/rr_wall'), { method: 'POST', headers: headers({ 'Content-Type': 'application/json', Prefer: 'return=minimal' }),
        body: JSON.stringify({ name: name.slice(0, 40), handle: handle.slice(0, 40), image_path: path }) });
      if (!ins.ok) throw new Error('fila');
      close($('#wall-dlg'));
      $('#wall-form').reset(); wallBlob = null; $('#wall-prev').hidden = true; $('#wall-pick-txt').hidden = false;
      toast('¡Gracias! Tu foto sale en la pared cuando la revisemos.');
    } catch { err.textContent = 'No se pudo subir. Revisa tu conexión e intenta otra vez.'; }
    btn.disabled = false; btn.textContent = 'Enviar foto';
  });

  /* ---------------- Avísame desde la tienda vacía ---------------- */
  $('#notify2').addEventListener('submit', async e => {
    e.preventDefault();
    const name = $('#n2-name').value.trim(), contact = $('#n2-contact').value.trim(), msg = $('#notify2-msg');
    if (!name || contact.length < 3) { msg.textContent = 'Escribe tu nombre y tu WhatsApp o correo.'; return; }
    try {
      const r = await fetch(api('/rest/v1/rr_waitlist'), { method: 'POST', headers: headers({ 'Content-Type': 'application/json', Prefer: 'return=minimal' }),
        body: JSON.stringify({ name: name.slice(0, 60), contact: contact.slice(0, 80), drop_name: (STORE.dropName || 'Drop 01').slice(0, 40) }) });
      if (!r.ok) throw new Error(r.status);
      $('#notify2').hidden = true;
      msg.textContent = `Listo, ${name}. Eres de los primeros en saber.`;
    } catch { msg.textContent = 'No se pudo guardar. Intenta otra vez.'; }
  });

  /* ---------------- Puerta ENTER (una vez por visita) ---------------- */
  let gateRedes = () => {};
  function intro() {
    let seen = false;
    try { seen = sessionStorage.getItem('rr-gate') === '1'; } catch { /* sin almacenamiento */ }
    const el = $('#gate'), n = $('#g-n'), btn = $('#g-enter');
    if (seen) { el.hidden = true; return; }
    $('#g-year').textContent = new Date().getFullYear();
    const ig = STORE.instagram && STORE.instagram !== 'https://instagram.com/' ? STORE.instagram : '';
    gateRedes = () => { $('#g-redes').innerHTML = [
      ig && `<a href="${esc(ig)}" target="_blank" rel="noopener" aria-label="Instagram"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.5" cy="6.5" r="1" fill="currentColor"/></svg></a>`,
      STORE.whatsapp && `<a href="https://wa.me/${esc(waNumber(STORE.whatsapp))}" target="_blank" rel="noopener" aria-label="WhatsApp"><svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2.5a9.5 9.5 0 0 0-8.2 14.3L2.5 21.5l4.8-1.3A9.5 9.5 0 1 0 12 2.5zm5.3 13.3c-.2.6-1.3 1.2-1.8 1.2-.5.1-1 .2-3.4-.8a12 12 0 0 1-4.6-4.1c-.4-.5-1-1.5-1-2.8s.7-2 1-2.3c.3-.3.6-.4.8-.4h.6c.2 0 .4 0 .6.5l.9 2.1c.1.2.1.4 0 .6l-.4.6-.4.4c-.1.2-.3.3-.1.6.2.3.8 1.3 1.7 2.1 1.2 1 2.1 1.3 2.4 1.5.3.1.5.1.7-.1l.9-1.1c.2-.3.4-.2.7-.1l2 1c.3.1.5.2.5.3.1.1.1.6-.1 1.2z"/></svg></a>`,
    ].filter(Boolean).join(''); };
    el.hidden = false;
    document.body.classList.add('locked');
    let k = 0;
    const ready = () => { btn.disabled = false; n.textContent = 'Drop 01'; };
    const step = () => { if (!btn.disabled) return; k = Math.min(100, k + Math.ceil(Math.random() * 8)); n.textContent = String(k).padStart(3, '0'); if (k < 100) setTimeout(step, 30); else ready(); };
    if (reduced) ready(); else { step(); setTimeout(() => { if (btn.disabled) ready(); }, 2400); }
    btn.addEventListener('click', () => {
      try { sessionStorage.setItem('rr-gate', '1'); } catch { /* sin almacenamiento */ }
      el.classList.add('out');
      document.body.classList.remove('locked');
      scrollTo(0, 0);
      setTimeout(() => { el.hidden = true; }, reduced ? 0 : 950);
    });
  }

  /* ---------------- Manifiesto: se ilumina palabra por palabra ---------------- */
  function manifesto() {
    const box = $('#manif-t');
    const words = [];
    [...box.childNodes].forEach(node => {
      const out = node.nodeType === 1;
      const frag = document.createDocumentFragment();
      node.textContent.split(/(\s+)/).forEach(w => {
        if (!w.trim()) { frag.appendChild(document.createTextNode(w)); return; }
        const sp = document.createElement('span'); sp.className = 'w' + (out ? ' out' : ''); sp.textContent = w; frag.appendChild(sp); words.push(sp);
      });
      box.replaceChild(frag, node);
    });
    const paint = () => {
      const r = box.getBoundingClientRect();
      const p = reduced ? 1 : Math.max(0, Math.min(1, (innerHeight * 0.85 - r.top) / (r.height + innerHeight * 0.35)));
      const on = Math.round(p * words.length);
      words.forEach((w, i) => w.classList.toggle('on', i < on));
    };
    addEventListener('scroll', () => requestAnimationFrame(paint), { passive: true });
    paint();
  }

  /* ---------------- Cursor propio ---------------- */
  function cursor() {
    if (!matchMedia('(hover: hover) and (pointer: fine)').matches) return;
    const c = $('#cur');
    let x = innerWidth / 2, y = innerHeight / 2, tx = x, ty = y;
    addEventListener('pointermove', e => { if (e.pointerType === 'mouse') { tx = e.clientX; ty = e.clientY; } }, { passive: true });
    const loop = () => { x += (tx - x) * 0.22; y += (ty - y) * 0.22; c.style.transform = `translate(${x}px,${y}px)`; requestAnimationFrame(loop); };
    loop();
    document.addEventListener('pointerover', e => {
      const card = e.target.closest('.card-open,.sc-open');
      const link = e.target.closest('a,button,input,select,label');
      const coinEl = e.target.closest('#coin3d');
      c.classList.toggle('big', !!card || !!coinEl);
      c.classList.toggle('link', !card && !coinEl && !!link);
      c.textContent = card ? 'VER' : coinEl ? 'GIRA' : '';
    });
  }

  /* ---------------- Arranque ---------------- */
  window.RR = {
    afterCatalog() {
      const none = !PRODUCTS.length;
      $('#soon').hidden = !none;
      if (none) { $('#empty').hidden = true; $('#gender').hidden = true; $('#filters').hidden = true; }
      try { gateRedes(); } catch (err) { console.error(err); }
      launch();
      scratch();
      wall();
    },
  };
  try { intro(); manifesto(); cursor(); } catch (err) { console.error(err); }
  if (window.__rrCatalogDone) window.RR.afterCatalog();
  try { coin(); } catch (err) { console.error(err); $('#coin3d').hidden = true; $('#coin-fallback').hidden = false; }
})();
