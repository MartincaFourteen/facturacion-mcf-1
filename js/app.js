import { LocalStore, OneDriveStore, OfflineError, getSettings, setSettings, mutate, datosIniciales, uid } from './store.js';
import { generarDocx, generarPdf, nombreArchivo, euros, fechaES, pct } from './docgen.js';
import * as L from './logic.js';

const S = { store: null, data: null, settings: getSettings(), offline: false, archivos: {} };
const $ = (s, el = document) => el.querySelector(s);
const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const main = () => $('#main');
const IVAS = [21, 10, 4, 0];

// ---------------- utilidades de interfaz ----------------
function toast(msg, tipo = 'ok') {
  const t = document.createElement('div');
  t.className = 'toast ' + tipo; t.textContent = msg;
  $('#toasts').appendChild(t);
  setTimeout(() => t.classList.add('out'), 3800);
  setTimeout(() => t.remove(), 4300);
}
function busy(on, txt = 'Guardando…') {
  const b = $('#busy'); b.hidden = !on; $('#busy span').textContent = txt;
}
function go(hash) { if (location.hash === hash) render(); else location.hash = hash; }
const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

async function entregar(archivos) {
  // archivos: [{blob, name, type}]
  const files = archivos.map(a => new File([a.blob], a.name, { type: a.type }));
  if (isIOS && navigator.canShare && navigator.canShare({ files })) {
    try { await navigator.share({ files }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  for (const f of files) {
    const url = URL.createObjectURL(f);
    const a = document.createElement('a'); a.href = url; a.download = f.name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
    await new Promise(r => setTimeout(r, 350));
  }
}

async function cambiar(fn, okMsg) {
  if (S.offline) { toast('Sin conexión con OneDrive: los cambios se harán cuando vuelvas a estar en línea.', 'err'); return null; }
  busy(true);
  try {
    const { data, result } = await mutate(S.store, fn);
    S.data = data;
    if (okMsg) toast(okMsg);
    return result;
  } catch (e) {
    console.error(e);
    toast(e instanceof OfflineError ? 'Sin conexión. Inténtalo de nuevo cuando tengas red.' : e.message, 'err');
    return null;
  } finally { busy(false); }
}

// ---------------- arranque ----------------
async function boot() {
  window.addEventListener('hashchange', render);
  window.addEventListener('online', () => { if (S.offline) recargar(); });
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});

  S.settings = getSettings();
  if (!S.settings.modo) return renderBienvenida();
  try {
    if (S.settings.modo === 'onedrive') {
      S.store = new OneDriveStore(S.settings);
      const ok = await S.store.init();
      if (!ok) return renderLoginOneDrive();
    } else {
      S.store = new LocalStore();
    }
    await recargar();
  } catch (e) {
    console.error(e);
    renderError(e.message);
  }
}

async function recargar() {
  try {
    const { data } = await S.store.load();
    S.offline = false;
    if (!data) {
      // Primera vez: crear el archivo de datos (si había datos locales, se suben).
      const local = S.store.kind === 'onedrive' ? JSON.parse(localStorage.getItem('mcf.datos') || 'null') : null;
      const ini = local || datosIniciales();
      await S.store.save(ini, null);
      S.data = ini;
      if (local) toast('Tus datos locales se han copiado a OneDrive.');
    } else S.data = data;
    S.lastLoad = Date.now();
  } catch (e) {
    if (e instanceof OfflineError && S.store.cached && S.store.cached()) {
      S.data = S.store.cached(); S.offline = true;
    } else throw e;
  }
  render();
}

// ---------------- enrutado ----------------
function render() {
  if (!S.data) return;
  $('#app').classList.remove('bare');
  const [ruta, arg] = (location.hash.slice(1) || 'inicio').split('/');
  document.querySelectorAll('.nav a').forEach(a => a.classList.toggle('on', a.dataset.r === ruta || (a.dataset.r === 'facturas' && ruta === 'factura') || (a.dataset.r === 'clientes' && ruta === 'cliente') || (a.dataset.r === 'programadas' && ruta === 'programada')));
  $('#estado').innerHTML = estadoHTML();
  const pend = L.pendientes(S.data).length;
  document.querySelectorAll('.badge-pend').forEach(b => { b.textContent = pend; b.hidden = !pend; });
  const v = {
    inicio: vInicio, facturas: vFacturas, factura: vFactura, nueva: vNueva, clientes: vClientes, cliente: vCliente,
    programadas: vProgramadas, programada: vProgramada, ajustes: vAjustes,
  }[ruta] || vInicio;
  main().innerHTML = '';
  v(arg);
  main().scrollTop = 0; window.scrollTo(0, 0);
}

function estadoHTML() {
  if (S.offline) return '<span class="dot off"></span>Sin conexión · solo lectura';
  if (S.store.kind === 'onedrive') return `<span class="dot on"></span>OneDrive · ${esc(S.store.cuenta || '')}`;
  return '<span class="dot loc"></span>Solo este dispositivo';
}

// ---------------- pantallas de inicio de sesión ----------------
function shell(html) { $('#app').classList.add('bare'); main().innerHTML = html; }

function renderBienvenida() {
  shell(`
  <section class="welcome">
    <div class="logo-big">MCF</div>
    <h1>Facturación MCF</h1>
    <p class="muted">Martinca Fourteen, S.L.</p>
    <p>¿Dónde quieres guardar las facturas, los clientes y la numeración?</p>
    <button class="btn primary wide" id="w-od">Carpeta de OneDrive <small>Recomendado · iPhone y PC comparten datos</small></button>
    <button class="btn wide" id="w-loc">Solo en este dispositivo <small>Para probar; podrás pasarlo a OneDrive después</small></button>
  </section>`);
  $('#w-loc').onclick = () => { setSettings({ modo: 'local' }); location.reload(); };
  $('#w-od').onclick = () => { setSettings({ modo: 'onedrive' }); location.reload(); };
}

function renderLoginOneDrive() {
  const s = S.settings;
  shell(`
  <section class="welcome">
    <div class="logo-big">MCF</div>
    <h1>Conectar OneDrive</h1>
    <p>Los datos se guardarán en <b>OneDrive › ${esc(s.carpeta)}</b> (datos.json y las facturas en Word y PDF).</p>
    <button class="btn primary wide" id="l-in">Iniciar sesión con Microsoft</button>
    <button class="btn ghost wide" id="l-loc">Usar solo en este dispositivo</button>
  </section>`);
  $('#l-in').onclick = () => S.store.login();
  $('#l-loc').onclick = () => { setSettings({ modo: 'local' }); location.reload(); };
}

function renderError(msg) {
  const s = S.settings;
  shell(`
  <section class="welcome">
    <h1>No se pudo abrir</h1>
    <p class="err-box">${esc(msg)}</p>
    ${s.modo === 'onedrive' ? `
    <form id="cfg" class="card">
      <label>Client ID de Azure (Id. de aplicación)<input name="clientId" value="${esc(s.clientId)}" placeholder="00000000-0000-0000-0000-000000000000" autocomplete="off"></label>
      <label>Carpeta de OneDrive<input name="carpeta" value="${esc(s.carpeta)}"></label>
      <p class="hint">URI de redirección que debes registrar en Azure (tipo «Aplicación de página única»):<br><code>${esc(location.origin + location.pathname.replace(/index\.html$/, ''))}</code></p>
      <button class="btn primary wide">Guardar y reintentar</button>
    </form>` : ''}
    <button class="btn ghost wide" id="e-loc">Usar solo en este dispositivo</button>
  </section>`);
  const f = $('#cfg');
  if (f) f.onsubmit = e => { e.preventDefault(); const fd = new FormData(f); setSettings({ clientId: fd.get('clientId').trim(), carpeta: fd.get('carpeta').trim() || 'Facturacion MCF' }); location.reload(); };
  $('#e-loc').onclick = () => { setSettings({ modo: 'local' }); location.reload(); };
}

// ---------------- Inicio ----------------
function vInicio() {
  const d = S.data, y = new Date().getFullYear();
  const pend = L.pendientes(d), prox = L.proximas(d).slice(0, 3);
  const ult = [...d.facturas].sort((a, b) => (b.creada || '').localeCompare(a.creada || '')).slice(0, 5);
  const totAnio = d.facturas.filter(f => f.anio === y).reduce((s, f) => s + f.base, 0);
  const pendCobro = d.facturas.filter(f => !f.cobro).reduce((s, f) => s + f.total, 0);
  main().innerHTML = `
  <header class="page-h"><h1>Inicio</h1></header>
  <button class="btn primary big" id="i-nueva"><span>＋</span> Nueva factura <small>Se emitirá como ${esc(L.siguienteNumero(d, y))}</small></button>
  ${pend.length ? `
  <section class="card warn">
    <h2>Facturas programadas pendientes de emitir</h2>
    ${pend.map(p => filaProgramada(p, true)).join('')}
  </section>` : ''}
  <div class="kpis">
    <div class="kpi"><span>Facturado ${y} (base)</span><b>${euros(totAnio)}</b></div>
    <div class="kpi"><span>Pendiente de cobro</span><b>${euros(pendCobro)}</b></div>
  </div>
  <section class="card">
    <div class="card-h"><h2>Últimas facturas</h2><a href="#facturas">Ver todas</a></div>
    ${ult.length ? ult.map(filaFactura).join('') : '<p class="muted">Aún no hay facturas emitidas desde la aplicación.</p>'}
  </section>
  ${prox.length ? `<section class="card"><div class="card-h"><h2>Próximas programadas</h2><a href="#programadas">Ver todas</a></div>${prox.map(p => filaProgramada(p)).join('')}</section>` : ''}`;
  $('#i-nueva').onclick = () => go('#nueva');
  bindProgramadas();
}

function filaFactura(f) {
  return `<a class="row" href="#factura/${f.id}">
    <div><b>${esc(f.numero)}</b> <span class="muted">· ${fechaES(f.fecha)}</span><br><span class="sub">${esc(f.cliente.nombre)}</span></div>
    <div class="r"><b>${euros(f.total)}</b><br>${f.cobro ? '<span class="tag ok">Cobrada</span>' : '<span class="tag">Pendiente</span>'}</div>
  </a>`;
}

function filaProgramada(p, accion = false) {
  const c = S.data.clientes.find(x => x.id === p.clienteId);
  return `<div class="row ${accion ? 'pend' : ''}">
    <a href="#programada/${p.id}" class="grow"><b>${esc(c ? c.nombre : '¿Cliente eliminado?')}</b><br>
      <span class="sub">${esc(L.aplicarMarcadores(p.concepto, p.proxima))}</span><br>
      <span class="muted">${fechaES(p.proxima)} · ${esc(L.describirProgramada(p))} · ${euros(L.calcular(p.base, p.ivaPct).total)}</span></a>
    ${accion ? `<div class="acts"><button class="btn primary sm" data-emitir="${p.id}">Revisar y emitir</button><button class="btn ghost sm" data-saltar="${p.id}">Omitir</button></div>` : ''}
  </div>`;
}
function bindProgramadas() {
  main().querySelectorAll('[data-emitir]').forEach(b => b.onclick = () => go('#nueva/p:' + b.dataset.emitir));
  main().querySelectorAll('[data-saltar]').forEach(b => b.onclick = async () => {
    if (!confirm('¿Omitir esta emisión? No se emitirá factura para esta fecha y la programación pasará a la siguiente.')) return;
    await cambiar(d => { const p = d.programadas.find(x => x.id === b.dataset.saltar); if (p) L.avanzar(p, null); }, 'Emisión omitida.');
    render();
  });
}

// ---------------- Nueva factura ----------------
function vNueva(arg) {
  const d = S.data;
  let pre = { clienteId: '', fecha: L.hoy(), concepto: '', base: '', ivaPct: d.config.ivaPorDefecto ?? 21, programadaId: '' };
  let titulo = 'Nueva factura';
  if (arg && arg.startsWith('p:')) {
    const p = d.programadas.find(x => x.id === arg.slice(2));
    if (p) {
      const ult = L.ultimaFactura(d, p.proxima.slice(0, 4));
      const fecha = ult && ult.fecha > p.proxima ? L.hoy() : p.proxima;
      pre = { clienteId: p.clienteId, fecha, concepto: L.aplicarMarcadores(p.concepto, p.proxima), base: L.centsToInput(p.base), ivaPct: p.ivaPct, programadaId: p.id };
      titulo = 'Emitir factura programada';
    }
  } else if (arg && arg.startsWith('d:')) {
    const f = d.facturas.find(x => x.id === arg.slice(2));
    if (f) { pre = { ...pre, clienteId: f.clienteId, concepto: f.concepto, base: L.centsToInput(f.base), ivaPct: f.ivaPct }; titulo = 'Nueva factura (copia de ' + f.numero + ')'; }
  } else if (arg && arg.startsWith('c:')) pre.clienteId = arg.slice(2);

  const otro = !IVAS.includes(Number(pre.ivaPct));
  main().innerHTML = `
  <header class="page-h"><a class="back" href="#inicio">‹</a><h1>${esc(titulo)}</h1></header>
  <form id="fn" class="card form" autocomplete="off">
    <label>Cliente
      <div class="inline">
        <select name="clienteId" required>
          <option value="">— Elige un cliente —</option>
          ${[...d.clientes].sort((a, b) => a.nombre.localeCompare(b.nombre)).map(c => `<option value="${c.id}" ${c.id === pre.clienteId ? 'selected' : ''}>${esc(c.nombre)}</option>`).join('')}
        </select>
        <a class="btn sm" href="#cliente/nuevo?volver=nueva">＋ Nuevo</a>
      </div>
    </label>
    <div class="cli-prev" id="cli-prev"></div>
    <label>Fecha de la factura<input type="date" name="fecha" value="${pre.fecha}" required></label>
    <label>Concepto<textarea name="concepto" rows="3" required placeholder="Intermediación asunto…">${esc(pre.concepto)}</textarea></label>
    <div class="grid2">
      <label>Importe (base imponible)<input name="base" inputmode="decimal" value="${esc(pre.base)}" placeholder="0,00" required></label>
      <label>IVA aplicable
        <select name="iva">
          ${IVAS.map(v => `<option value="${v}" ${!otro && Number(pre.ivaPct) === v ? 'selected' : ''}>${v} %</option>`).join('')}
          <option value="otro" ${otro ? 'selected' : ''}>Otro…</option>
        </select>
      </label>
    </div>
    <label id="iva-otro" ${otro ? '' : 'hidden'}>Tipo de IVA (%)<input name="ivaOtro" inputmode="decimal" value="${otro ? pct(pre.ivaPct) : ''}"></label>
    <div class="totales" id="tot"></div>
    <p class="numero-prev" id="num-prev"></p>
    <input type="hidden" name="programadaId" value="${esc(pre.programadaId)}">
    <button class="btn primary wide big">Emitir factura</button>
    <p class="hint">Una vez emitida, la factura queda numerada y no se puede modificar. Solo la última de la serie puede eliminarse.</p>
  </form>`;
  const f = $('#fn');
  const leer = () => {
    const fd = new FormData(f);
    const ivaSel = fd.get('iva');
    const ivaPct = ivaSel === 'otro' ? Number(String(fd.get('ivaOtro')).replace(',', '.')) : Number(ivaSel);
    return { clienteId: fd.get('clienteId'), fecha: fd.get('fecha'), concepto: fd.get('concepto'), base: L.parseEuros(fd.get('base')), ivaPct, programadaId: fd.get('programadaId') || null };
  };
  const upd = () => {
    const v = leer();
    $('#iva-otro').hidden = f.iva.value !== 'otro';
    const c = d.clientes.find(x => x.id === v.clienteId);
    $('#cli-prev').innerHTML = c ? `${esc(c.nif)}<br>${esc(c.dom1)} ${esc(c.dom2)}` : '';
    if (isFinite(v.base) && isFinite(v.ivaPct)) {
      const t = L.calcular(v.base, v.ivaPct);
      $('#tot').innerHTML = `<div><span>Base imponible</span><b>${euros(t.base)}</b></div><div><span>I.V.A. (${pct(v.ivaPct)} %)</span><b>${euros(t.cuota)}</b></div><div class="t"><span>TOTAL</span><b>${euros(t.total)}</b></div>`;
    } else $('#tot').innerHTML = '';
    const y = (v.fecha || L.hoy()).slice(0, 4);
    $('#num-prev').textContent = 'Número que se asignará: ' + L.siguienteNumero(d, y);
  };
  f.addEventListener('input', upd); f.addEventListener('change', upd); upd();
  f.onsubmit = async e => {
    e.preventDefault();
    const v = leer();
    const err = L.validarFactura(S.data, v);
    if (err) return toast(err, 'err');
    const fac = await cambiar(dd => L.emitir(dd, v));
    if (!fac) return;
    toast(`Factura ${fac.numero} emitida.`);
    go('#factura/' + fac.id);
    copiaOneDrive(fac);
  };
}

async function archivosDe(f) {
  if (!S.archivos[f.id]) {
    S.archivos[f.id] = Promise.all([generarDocx(f), generarPdf(f)]).then(([docx, pdf]) => ({
      docx: { blob: docx, name: nombreArchivo(f, 'docx'), type: docx.type },
      pdf: { blob: pdf, name: nombreArchivo(f, 'pdf'), type: 'application/pdf' },
    }));
    S.archivos[f.id].catch(() => { delete S.archivos[f.id]; });
  }
  return S.archivos[f.id];
}

async function copiaOneDrive(f) {
  if (S.store.kind !== 'onedrive' || !S.settings.copiaOneDrive) return;
  try {
    const a = await archivosDe(f);
    await S.store.uploadFile(`Facturas/${f.anio}/${a.docx.name}`, a.docx.blob);
    await S.store.uploadFile(`Facturas/${f.anio}/${a.pdf.name}`, a.pdf.blob);
    toast('Copia en OneDrive guardada (Word y PDF).');
  } catch (e) { console.error(e); toast('No se pudo guardar la copia en OneDrive: ' + e.message, 'err'); }
}

// ---------------- Detalle de factura ----------------
function vFactura(id) {
  const d = S.data, f = d.facturas.find(x => x.id === id);
  if (!f) { main().innerHTML = '<p class="card">Factura no encontrada.</p>'; return; }
  main().innerHTML = `
  <header class="page-h"><a class="back" href="#facturas">‹</a><h1>Factura ${esc(f.numero)}</h1></header>
  <section class="card dl">
    <h2>Descargar</h2>
    <div class="dl-btns">
      <button class="btn primary" data-dl="docx" disabled>Word (.docx)</button>
      <button class="btn primary" data-dl="pdf" disabled>PDF</button>
      <button class="btn" data-dl="ambos" disabled>Ambos</button>
    </div>
    <p class="hint" id="dl-st">Preparando documentos…</p>
  </section>
  <section class="card factura-prev">
    <div class="fp-h"><div><span class="muted">Fecha</span><b>${fechaES(f.fecha)}</b></div><div><span class="muted">Número</span><b>${esc(f.numero)}</b></div></div>
    <div class="fp-cli"><b>${esc(f.cliente.nombre)}</b><br>N.I.F. ${esc(f.cliente.nif)}<br>${esc(f.cliente.dom1)}<br>${esc(f.cliente.dom2)}${f.cliente.email ? '<br>' + esc(f.cliente.email) : ''}</div>
    <div class="fp-con">${esc(f.concepto).replace(/\n/g, '<br>')}</div>
    <div class="totales"><div><span>Base imponible</span><b>${euros(f.base)}</b></div><div><span>I.V.A. (${pct(f.ivaPct)} %)</span><b>${euros(f.cuota)}</b></div><div class="t"><span>TOTAL</span><b>${euros(f.total)}</b></div></div>
  </section>
  <section class="card">
    <h2>Cobro</h2>
    <form id="cobro" class="inline">
      <input type="date" name="cobro" value="${f.cobro || ''}">
      <button class="btn sm">${f.cobro ? 'Actualizar' : 'Marcar como cobrada'}</button>
      ${f.cobro ? '<button type="button" class="btn ghost sm" id="nocobro">Quitar</button>' : ''}
    </form>
    <p class="hint">Útil con el criterio de caja: el resumen trimestral muestra el IVA cobrado por trimestre.</p>
  </section>
  <section class="card acts-row">
    <a class="btn" href="#nueva/d:${f.id}">Duplicar como nueva</a>
    ${S.store.kind === 'onedrive' ? '<button class="btn" id="resubir">Guardar copia en OneDrive</button>' : ''}
    ${L.puedeEliminar(d, f) ? '<button class="btn danger" id="del">Eliminar (última de la serie)</button>' : ''}
  </section>`;
  const btns = main().querySelectorAll('[data-dl]');
  archivosDe(f).then(a => {
    btns.forEach(b => b.disabled = false);
    $('#dl-st').textContent = `${a.docx.name.replace(/\.docx$/, '')} · Word y PDF listos.`;
    btns.forEach(b => b.onclick = () => entregar(b.dataset.dl === 'ambos' ? [a.docx, a.pdf] : [a[b.dataset.dl]]));
  }).catch(e => { console.error(e); $('#dl-st').textContent = 'Error al generar los documentos: ' + e.message; });

  $('#cobro').onsubmit = async e => {
    e.preventDefault();
    const v = new FormData(e.target).get('cobro');
    if (!v) return toast('Indica la fecha de cobro.', 'err');
    await cambiar(dd => { const x = dd.facturas.find(z => z.id === id); if (x) x.cobro = v; }, 'Fecha de cobro guardada.');
    render();
  };
  const nc = $('#nocobro'); if (nc) nc.onclick = async () => { await cambiar(dd => { const x = dd.facturas.find(z => z.id === id); if (x) x.cobro = null; }); render(); };
  const rs = $('#resubir'); if (rs) rs.onclick = () => copiaOneDrive(f);
  const del = $('#del');
  if (del) del.onclick = async () => {
    if (!confirm(`¿Eliminar la factura ${f.numero}? El contador volverá a ${f.n - 1} y el siguiente número será ${f.numero}.`)) return;
    const r = await cambiar(dd => L.eliminarUltima(dd, id), 'Factura eliminada.');
    if (r) go('#facturas');
  };
}

// ---------------- Listado de facturas ----------------
function vFacturas() {
  const d = S.data;
  const anios = [...new Set([new Date().getFullYear(), ...d.facturas.map(f => f.anio)])].sort((a, b) => b - a);
  const sel = Number(sessionStorage.getItem('mcf.anio')) || anios[0];
  main().innerHTML = `
  <header class="page-h"><h1>Facturas</h1><a class="btn primary sm" href="#nueva">＋ Nueva</a></header>
  <div class="filters">
    <select id="f-anio">${anios.map(a => `<option ${a === sel ? 'selected' : ''}>${a}</option>`).join('')}</select>
    <input id="f-q" type="search" placeholder="Buscar cliente, concepto o número">
    <select id="f-est"><option value="">Todas</option><option value="p">Pendientes de cobro</option><option value="c">Cobradas</option></select>
  </div>
  <div id="f-list" class="card"></div>
  <section class="card">
    <div class="card-h"><h2>Resumen por trimestre</h2><button class="btn sm" id="csv">Exportar CSV</button></div>
    <div id="f-res"></div>
  </section>`;
  const pinta = () => {
    const y = Number($('#f-anio').value); sessionStorage.setItem('mcf.anio', y);
    const q = $('#f-q').value.trim().toLowerCase(), est = $('#f-est').value;
    const list = d.facturas.filter(f => f.anio === y)
      .filter(f => !q || [f.numero, f.cliente.nombre, f.concepto, f.cliente.nif].join(' ').toLowerCase().includes(q))
      .filter(f => !est || (est === 'c' ? f.cobro : !f.cobro))
      .sort((a, b) => b.n - a.n);
    const contador = L.ultimoNumero(d, y);
    $('#f-list').innerHTML = (list.length ? list.map(filaFactura).join('') : '<p class="muted">No hay facturas que coincidan.</p>') +
      `<p class="hint">Último número de la serie ${y}: ${contador ? L.formatoNumero(d, y, contador) : '—'}${contador && !d.facturas.some(f => f.anio === y && f.n === 1) ? ' (los anteriores se emitieron fuera de la aplicación)' : ''}</p>`;
    const r = L.resumenTrimestres(d, y);
    $('#f-res').innerHTML = `<table class="tbl"><thead><tr><th></th><th>Nº</th><th>Base</th><th>IVA repercutido</th><th>IVA cobrado</th></tr></thead><tbody>
      ${r.map(t => `<tr><td>${t.t}T</td><td>${t.n}</td><td>${euros(t.base)}</td><td>${euros(t.cuota)}</td><td>${euros(t.cuotaCobrada)}</td></tr>`).join('')}
      <tr class="sum"><td>Año</td><td>${r.reduce((s, t) => s + t.n, 0)}</td><td>${euros(r.reduce((s, t) => s + t.base, 0))}</td><td>${euros(r.reduce((s, t) => s + t.cuota, 0))}</td><td>${euros(r.reduce((s, t) => s + t.cuotaCobrada, 0))}</td></tr>
    </tbody></table><p class="hint">«IVA repercutido» por fecha de factura; «IVA cobrado» por fecha de cobro (criterio de caja). Solo incluye facturas emitidas desde la aplicación.</p>`;
  };
  ['#f-anio', '#f-q', '#f-est'].forEach(s => $(s).addEventListener('input', pinta));
  pinta();
  $('#csv').onclick = () => {
    const y = $('#f-anio').value;
    entregar([{ blob: new Blob([L.csvFacturas(d, y)], { type: 'text/csv' }), name: `Facturas_MCF_${y}.csv`, type: 'text/csv' }]);
  };
}

// ---------------- Clientes ----------------
function vClientes() {
  const d = S.data;
  main().innerHTML = `
  <header class="page-h"><h1>Clientes</h1><a class="btn primary sm" href="#cliente/nuevo">＋ Nuevo</a></header>
  <div class="filters"><input id="c-q" type="search" placeholder="Buscar por nombre o NIF"></div>
  <div id="c-list" class="card"></div>`;
  const pinta = () => {
    const q = $('#c-q').value.trim().toLowerCase();
    const l = [...d.clientes].filter(c => !q || (c.nombre + ' ' + c.nif).toLowerCase().includes(q)).sort((a, b) => a.nombre.localeCompare(b.nombre));
    $('#c-list').innerHTML = l.length ? l.map(c => {
      const fs = d.facturas.filter(f => f.clienteId === c.id);
      return `<a class="row" href="#cliente/${c.id}"><div><b>${esc(c.nombre)}</b><br><span class="sub">${esc(c.nif)}</span></div><div class="r muted">${fs.length} fact.<br>${euros(fs.reduce((s, f) => s + f.total, 0))}</div></a>`;
    }).join('') : '<p class="muted">No hay clientes.</p>';
  };
  $('#c-q').addEventListener('input', pinta); pinta();
}

function vCliente(arg) {
  const d = S.data;
  const [id, qs] = String(arg || 'nuevo').split('?');
  const volver = new URLSearchParams(qs || '').get('volver');
  const nuevo = id === 'nuevo';
  const c = nuevo ? { nombre: '', nif: '', dom1: '', dom2: '', tel: '', email: '' } : d.clientes.find(x => x.id === id);
  if (!c) { main().innerHTML = '<p class="card">Cliente no encontrado.</p>'; return; }
  const fs = nuevo ? [] : d.facturas.filter(f => f.clienteId === id).sort((a, b) => b.fecha.localeCompare(a.fecha));
  main().innerHTML = `
  <header class="page-h"><a class="back" href="#${volver || 'clientes'}">‹</a><h1>${nuevo ? 'Nuevo cliente' : esc(c.nombre)}</h1></header>
  <form id="fc" class="card form" autocomplete="off">
    <label>Razón social / nombre<input name="nombre" value="${esc(c.nombre)}" required></label>
    <label>N.I.F.<input name="nif" value="${esc(c.nif)}" required autocapitalize="characters"></label>
    <label>Domicilio (línea 1)<input name="dom1" value="${esc(c.dom1)}" placeholder="Avda. …, nº, piso"></label>
    <label>Domicilio (línea 2)<input name="dom2" value="${esc(c.dom2)}" placeholder="Ciudad (CP), Provincia, País"></label>
    <div class="grid2">
      <label>Teléfono / Fax<input name="tel" value="${esc(c.tel)}" inputmode="tel"></label>
      <label>E-mail<input name="email" type="email" value="${esc(c.email)}"></label>
    </div>
    <button class="btn primary wide">${nuevo ? 'Crear cliente' : 'Guardar cambios'}</button>
    ${nuevo ? '' : '<p class="hint">Los cambios no alteran las facturas ya emitidas, que conservan los datos del cliente en su fecha.</p>'}
  </form>
  ${nuevo ? '' : `
  <section class="card acts-row"><a class="btn" href="#nueva/c:${id}">Nueva factura a este cliente</a><a class="btn" href="#programada/nueva?cliente=${id}">Programar factura</a>
    ${fs.length || d.programadas.some(p => p.clienteId === id) ? '' : '<button class="btn danger" id="cdel">Eliminar cliente</button>'}</section>
  <section class="card"><h2>Facturas</h2>${fs.length ? fs.map(filaFactura).join('') : '<p class="muted">Sin facturas.</p>'}</section>`}`;
  $('#fc').onsubmit = async e => {
    e.preventDefault();
    const v = Object.fromEntries(new FormData(e.target).entries());
    for (const k in v) v[k] = String(v[k]).trim();
    const dup = d.clientes.find(x => x.nif.replace(/\W/g, '').toUpperCase() === v.nif.replace(/\W/g, '').toUpperCase() && x.id !== id);
    if (dup && !confirm(`Ya existe un cliente con ese NIF (${dup.nombre}). ¿Guardar de todas formas?`)) return;
    const nid = await cambiar(dd => {
      if (nuevo) { const n = { id: uid(), ...v, creado: new Date().toISOString() }; dd.clientes.push(n); return n.id; }
      Object.assign(dd.clientes.find(x => x.id === id), v); return id;
    }, nuevo ? 'Cliente creado.' : 'Cliente guardado.');
    if (!nid) return;
    if (volver === 'nueva') go('#nueva/c:' + nid);
    else if (volver && volver.startsWith('programada')) go('#programada/nueva?cliente=' + nid);
    else go('#cliente/' + nid);
  };
  const del = $('#cdel');
  if (del) del.onclick = async () => {
    if (!confirm('¿Eliminar este cliente?')) return;
    const ok = await cambiar(dd => { dd.clientes = dd.clientes.filter(x => x.id !== id); return true; }, 'Cliente eliminado.');
    if (ok) go('#clientes');
  };
}

// ---------------- Programadas ----------------
function vProgramadas() {
  const d = S.data;
  const pend = L.pendientes(d), prox = L.proximas(d), fin = d.programadas.filter(p => !p.activa);
  main().innerHTML = `
  <header class="page-h"><h1>Programadas</h1><a class="btn primary sm" href="#programada/nueva">＋ Programar</a></header>
  <p class="hint pad">Cuando llegue la fecha, la factura aparecerá en Inicio como pendiente para que la revises y la emitas. Puedes añadir un aviso a tu calendario desde cada programación.</p>
  ${pend.length ? `<section class="card warn"><h2>Pendientes de emitir</h2>${pend.map(p => filaProgramada(p, true)).join('')}</section>` : ''}
  <section class="card"><h2>Activas</h2>${prox.length ? prox.map(p => filaProgramada(p)).join('') : '<p class="muted">No hay facturas programadas.</p>'}</section>
  ${fin.length ? `<section class="card"><h2>Finalizadas</h2>${fin.map(p => filaProgramada(p)).join('')}</section>` : ''}`;
  bindProgramadas();
}

function vProgramada(arg) {
  const d = S.data;
  const [id, qs] = String(arg || 'nueva').split('?');
  const nuevo = id === 'nueva';
  const preCli = new URLSearchParams(qs || '').get('cliente') || '';
  const p = nuevo
    ? { clienteId: preCli, concepto: '', base: 0, ivaPct: d.config.ivaPorDefecto ?? 21, tipo: 'periodica', frecuencia: 'mensual', cada: 1, inicio: L.hoy(), fin: '', activa: true }
    : d.programadas.find(x => x.id === id);
  if (!p) { main().innerHTML = '<p class="card">Programación no encontrada.</p>'; return; }
  const cli = d.clientes.find(c => c.id === p.clienteId);
  const hist = (p.historial || []).slice().reverse();
  main().innerHTML = `
  <header class="page-h"><a class="back" href="#programadas">‹</a><h1>${nuevo ? 'Programar factura' : 'Factura programada'}</h1></header>
  <form id="fp" class="card form" autocomplete="off">
    <label>Cliente
      <div class="inline">
        <select name="clienteId" required>
          <option value="">— Elige un cliente —</option>
          ${[...d.clientes].sort((a, b) => a.nombre.localeCompare(b.nombre)).map(c => `<option value="${c.id}" ${c.id === p.clienteId ? 'selected' : ''}>${esc(c.nombre)}</option>`).join('')}
        </select>
        <a class="btn sm" href="#cliente/nuevo?volver=programada">＋ Nuevo</a>
      </div>
    </label>
    <label>Concepto<textarea name="concepto" rows="3" required placeholder="Honorarios {MES} {AÑO}">${esc(p.concepto)}</textarea></label>
    <p class="hint">Puedes usar {MES}, {MES_ANTERIOR}, {AÑO} y {TRIMESTRE}: se sustituyen según la fecha de cada emisión (p. ej. «Honorarios {MES} {AÑO}» → «Honorarios enero 2027»).</p>
    <div class="grid2">
      <label>Importe (base imponible)<input name="base" inputmode="decimal" value="${p.base ? L.centsToInput(p.base) : ''}" required placeholder="0,00"></label>
      <label>IVA (%)<input name="ivaPct" inputmode="decimal" value="${pct(p.ivaPct)}" required></label>
    </div>
    <div class="seg">
      <label><input type="radio" name="tipo" value="unica" ${p.tipo === 'unica' ? 'checked' : ''}> Una fecha concreta</label>
      <label><input type="radio" name="tipo" value="periodica" ${p.tipo === 'periodica' ? 'checked' : ''}> Periódica</label>
    </div>
    <label><span id="lbl-ini">${p.tipo === 'unica' ? 'Fecha' : 'Primera emisión'}</span><input type="date" name="inicio" value="${nuevo ? p.inicio : p.proxima}" required></label>
    <div id="per" ${p.tipo === 'unica' ? 'hidden' : ''}>
      <div class="grid2">
        <label>Periodicidad<select name="frecuencia">${Object.entries(L.FRECUENCIAS).map(([k, v]) => `<option value="${k}" ${p.frecuencia === k ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
        <label>Cada<input name="cada" type="number" min="1" max="24" value="${p.cada || 1}"></label>
      </div>
      <label>Hasta (opcional)<input type="date" name="fin" value="${p.fin || ''}"></label>
    </div>
    ${!nuevo ? `<label class="chk"><input type="checkbox" name="activa" ${p.activa ? 'checked' : ''}> Activa</label>` : ''}
    <div class="totales" id="ptot"></div>
    <button class="btn primary wide">${nuevo ? 'Programar' : 'Guardar cambios'}</button>
  </form>
  ${nuevo ? '' : `
  <section class="card acts-row">
    <button class="btn" id="ics">Añadir aviso al calendario</button>
    ${p.activa ? `<a class="btn" href="#nueva/p:${p.id}">Emitir ahora</a>` : ''}
    <button class="btn danger" id="pdel">Eliminar programación</button>
  </section>
  ${hist.length ? `<section class="card"><h2>Historial</h2>${hist.map(h => {
    const f = h.facturaId && d.facturas.find(x => x.id === h.facturaId);
    return `<div class="row"><div>${fechaES(h.fecha)}</div><div class="r">${f ? `<a href="#factura/${f.id}">${esc(f.numero)}</a>` : '<span class="muted">Omitida</span>'}</div></div>`;
  }).join('')}</section>` : ''}`}`;
  const f = $('#fp');
  const upd = () => {
    const t = f.tipo.value;
    $('#per').hidden = t !== 'periodica';
    $('#lbl-ini').textContent = t === 'unica' ? 'Fecha' : 'Primera emisión';
    const b = L.parseEuros(f.base.value), iv = Number(f.ivaPct.value.replace(',', '.'));
    if (isFinite(b) && isFinite(iv)) {
      const x = L.calcular(b, iv);
      $('#ptot').innerHTML = `<div><span>I.V.A.</span><b>${euros(x.cuota)}</b></div><div class="t"><span>TOTAL por emisión</span><b>${euros(x.total)}</b></div>`;
    } else $('#ptot').innerHTML = '';
  };
  f.addEventListener('input', upd); f.addEventListener('change', upd); upd();
  f.onsubmit = async e => {
    e.preventDefault();
    const fd = new FormData(f);
    const v = {
      clienteId: fd.get('clienteId'), concepto: String(fd.get('concepto')).trim(), base: L.parseEuros(fd.get('base')),
      ivaPct: Number(String(fd.get('ivaPct')).replace(',', '.')), tipo: fd.get('tipo'), frecuencia: fd.get('frecuencia'),
      cada: Math.max(1, Number(fd.get('cada')) || 1), inicio: fd.get('inicio'), fin: fd.get('fin') || '',
    };
    if (!v.clienteId || !v.concepto || !isFinite(v.base) || !v.base || !(v.ivaPct >= 0) || !v.inicio) return toast('Completa cliente, concepto, importe, IVA y fecha.', 'err');
    if (v.tipo === 'periodica' && v.fin && v.fin < v.inicio) return toast('La fecha final es anterior a la primera emisión.', 'err');
    const rid = await cambiar(dd => {
      if (nuevo) {
        const n = { id: uid(), ...v, proxima: v.inicio, activa: true, historial: [], creada: new Date().toISOString() };
        dd.programadas.push(n); return n.id;
      }
      const x = dd.programadas.find(z => z.id === id);
      const cambioFecha = x.proxima !== v.inicio;
      Object.assign(x, v, { activa: fd.get('activa') === 'on' });
      if (cambioFecha) { x.proxima = v.inicio; if (x.tipo === 'periodica') x.inicio = v.inicio; }
      else x.inicio = p.inicio;
      return id;
    }, nuevo ? 'Factura programada.' : 'Cambios guardados.');
    if (rid) go('#programada/' + rid);
  };
  if (!nuevo) {
    $('#ics').onclick = () => entregar([{ blob: new Blob([L.icsProgramada(p, cli)], { type: 'text/calendar' }), name: 'Aviso_factura_programada.ics', type: 'text/calendar' }]);
    $('#pdel').onclick = async () => {
      if (!confirm('¿Eliminar esta programación? Las facturas ya emitidas no se ven afectadas.')) return;
      const ok = await cambiar(dd => { dd.programadas = dd.programadas.filter(x => x.id !== id); return true; }, 'Programación eliminada.');
      if (ok) go('#programadas');
    };
  }
}

// ---------------- Ajustes ----------------
function vAjustes() {
  const d = S.data, s = S.settings, y = new Date().getFullYear();
  const anios = [...new Set([y, y + 1, ...Object.keys(d.config.contadores).map(Number), ...d.facturas.map(f => f.anio)])].sort((a, b) => b - a);
  main().innerHTML = `
  <header class="page-h"><h1>Ajustes</h1></header>
  <section class="card">
    <h2>Almacenamiento</h2>
    <p>${estadoHTML()}</p>
    ${s.modo === 'onedrive' ? `
      <p class="hint">Carpeta: OneDrive › ${esc(s.carpeta)} (datos.json y Facturas/año/…)</p>
      <label class="chk"><input type="checkbox" id="copia" ${s.copiaOneDrive ? 'checked' : ''}> Guardar automáticamente cada factura (Word y PDF) en OneDrive</label>
      <div class="acts-row"><button class="btn" id="sync">Actualizar ahora</button><button class="btn ghost" id="logout">Cerrar sesión</button></div>`
    : `<p class="hint">Los datos solo están en este navegador. Para usar la app en el iPhone y en el PC con los mismos datos, conecta OneDrive: tus datos actuales se copiarán allí.</p>
      <button class="btn primary" id="to-od">Conectar OneDrive</button>`}
  </section>
  <section class="card form">
    <h2>Numeración</h2>
    <p class="hint">Formato: ${esc(d.config.prefijo)}número/año. La numeración se reinicia cada año. Corrige aquí el último número emitido si hiciste facturas fuera de la aplicación.</p>
    <label>Prefijo<input id="pref" value="${esc(d.config.prefijo)}"></label>
    <div class="grid2">
      <label>Año<select id="c-anio">${anios.map(a => `<option ${a === y ? 'selected' : ''}>${a}</option>`).join('')}</select></label>
      <label>Último número emitido<input id="c-num" type="number" min="0"></label>
    </div>
    <p class="hint" id="c-sig"></p>
    <label>IVA por defecto (%)<input id="iva-def" inputmode="decimal" value="${pct(d.config.ivaPorDefecto ?? 21)}"></label>
    <button class="btn primary" id="g-num">Guardar</button>
  </section>
  <section class="card form">
    <h2>Conexión con Microsoft (OneDrive)</h2>
    <label>Client ID de Azure<input id="cid" value="${esc(s.clientId)}" placeholder="00000000-0000-0000-0000-000000000000"></label>
    <label>Carpeta de OneDrive<input id="carp" value="${esc(s.carpeta)}"></label>
    <p class="hint">URI de redirección para registrar en Azure:<br><code>${esc(location.origin + location.pathname.replace(/index\.html$/, ''))}</code></p>
    <button class="btn" id="g-cid">Guardar conexión</button>
  </section>
  <section class="card">
    <h2>Copia de seguridad</h2>
    <div class="acts-row"><button class="btn" id="exp">Exportar copia (JSON)</button><label class="btn">Importar copia<input type="file" id="imp" accept="application/json,.json" hidden></label></div>
    <p class="hint">Importar sustituye todos los datos actuales (clientes, facturas, programadas y numeración).</p>
  </section>
  <p class="hint pad">Facturación MCF · Emisor: Martinca Fourteen, S.L. (B56592686)</p>`;

  const cAnio = $('#c-anio'), cNum = $('#c-num');
  const pintaC = () => { const a = cAnio.value; cNum.value = L.ultimoNumero(d, a); $('#c-sig').textContent = 'Siguiente factura de ' + a + ': ' + L.siguienteNumero(d, a); };
  cAnio.onchange = pintaC; pintaC();
  cNum.oninput = () => { $('#c-sig').textContent = 'Siguiente factura de ' + cAnio.value + ': ' + d.config.prefijo + (Number(cNum.value) + 1) + '/' + cAnio.value; };
  $('#g-num').onclick = async () => {
    const a = cAnio.value, n = Math.max(0, Math.floor(Number(cNum.value) || 0));
    const maxApp = d.facturas.filter(f => String(f.anio) === a).reduce((m, f) => Math.max(m, f.n), 0);
    if (n < maxApp) return toast(`No puede ser menor que ${maxApp}: ya hay facturas emitidas con ese número en ${a}.`, 'err');
    const iva = Number($('#iva-def').value.replace(',', '.'));
    await cambiar(dd => { dd.config.contadores[a] = n; dd.config.prefijo = $('#pref').value.trim(); if (isFinite(iva)) dd.config.ivaPorDefecto = iva; }, 'Ajustes guardados.');
    render();
  };
  $('#g-cid').onclick = () => {
    S.settings = setSettings({ clientId: $('#cid').value.trim(), carpeta: $('#carp').value.trim() || 'Facturacion MCF' });
    toast('Conexión guardada.');
    if (s.modo === 'onedrive') location.reload();
  };
  const to = $('#to-od');
  if (to) to.onclick = () => {
    localStorage.setItem('mcf.datos', JSON.stringify(S.data));
    setSettings({ modo: 'onedrive' }); location.reload();
  };
  const cp = $('#copia'); if (cp) cp.onchange = () => { S.settings = setSettings({ copiaOneDrive: cp.checked }); };
  const sy = $('#sync'); if (sy) sy.onclick = async () => { busy(true, 'Actualizando…'); try { await recargar(); toast('Datos actualizados.'); } catch (e) { toast(e.message, 'err'); } finally { busy(false); } };
  const lo = $('#logout'); if (lo) lo.onclick = () => { if (confirm('¿Cerrar sesión de OneDrive en este dispositivo?')) S.store.logout(); };
  $('#exp').onclick = () => entregar([{ blob: new Blob([JSON.stringify(S.data, null, 1)], { type: 'application/json' }), name: `Copia_Facturacion_MCF_${L.hoy()}.json`, type: 'application/json' }]);
  $('#imp').onchange = async e => {
    const file = e.target.files[0]; if (!file) return;
    try {
      const nd = JSON.parse(await file.text());
      if (!nd || !Array.isArray(nd.facturas) || !Array.isArray(nd.clientes) || !nd.config) throw new Error('El archivo no es una copia válida.');
      if (!confirm(`La copia contiene ${nd.clientes.length} clientes y ${nd.facturas.length} facturas. ¿Sustituir los datos actuales?`)) return;
      await cambiar(dd => { Object.keys(dd).forEach(k => delete dd[k]); Object.assign(dd, nd); dd.programadas = dd.programadas || []; }, 'Copia importada.');
      render();
    } catch (err) { toast(err.message, 'err'); }
  };
}

window.addEventListener('focus', () => {
  // Al volver a la app, refrescar por si se emitió algo desde otro dispositivo.
  if (S.store && S.store.kind === 'onedrive' && S.data && Date.now() - (S.lastLoad || 0) > 60000 && !$('#fn') && !$('#fp') && !$('#fc')) recargar().catch(() => {});
});

boot();
