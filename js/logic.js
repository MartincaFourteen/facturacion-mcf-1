// Reglas de negocio puras (sin interfaz): numeración, emisión, programación.
import { uid } from './store.js';

export const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
export const FRECUENCIAS = { semanal: 'Semanal', mensual: 'Mensual', trimestral: 'Trimestral', semestral: 'Semestral', anual: 'Anual' };

export function hoy() {
  const t = new Date();
  return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`;
}

export function parseEuros(s) {
  let t = String(s ?? '').replace(/[€\s]/g, '');
  if (!t) return NaN;
  if (t.includes(',')) t = t.replace(/\./g, '').replace(',', '.');
  else if ((t.match(/\./g) || []).length > 1) t = t.replace(/\./g, '');
  const v = Number(t);
  return isFinite(v) ? Math.round(v * 100) : NaN;
}
export function centsToInput(c) { return (c / 100).toFixed(2).replace('.', ','); }

export function calcular(baseCents, ivaPct) {
  const cuota = Math.round(baseCents * ivaPct / 100);
  return { base: baseCents, cuota, total: baseCents + cuota };
}

export function ultimoNumero(d, anio) {
  const y = String(anio);
  const enLista = d.facturas.filter(f => String(f.anio) === y).reduce((m, f) => Math.max(m, f.n), 0);
  return Math.max(enLista, Number(d.config.contadores[y] || 0));
}
export function formatoNumero(d, anio, n) { return `${d.config.prefijo || ''}${n}/${anio}`; }
export function siguienteNumero(d, anio) { return formatoNumero(d, anio, ultimoNumero(d, anio) + 1); }

export function ultimaFactura(d, anio) {
  return d.facturas.filter(f => String(f.anio) === String(anio)).sort((a, b) => b.n - a.n)[0] || null;
}

export function validarFactura(d, f) {
  if (!f.clienteId) return 'Elige un cliente.';
  if (!f.concepto || !f.concepto.trim()) return 'Escribe el concepto.';
  if (!isFinite(f.base) || f.base === 0) return 'Indica el importe (base imponible).';
  if (!(f.ivaPct >= 0 && f.ivaPct <= 100)) return 'El tipo de IVA no es válido.';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(f.fecha || '')) return 'Indica la fecha de la factura.';
  const ult = ultimaFactura(d, f.fecha.slice(0, 4));
  if (ult && ult.fecha > f.fecha) {
    const [y, m, dd] = ult.fecha.split('-');
    return `La fecha no puede ser anterior a la de la última factura de la serie (${ult.numero}, ${dd}/${m}/${y}).`;
  }
  return null;
}

// Emite una factura sobre los datos más recientes. Devuelve la factura creada.
export function emitir(d, form) {
  const err = validarFactura(d, form);
  if (err) throw new Error(err);
  const cli = d.clientes.find(c => c.id === form.clienteId);
  if (!cli) throw new Error('El cliente ya no existe.');
  const anio = Number(form.fecha.slice(0, 4));
  const n = ultimoNumero(d, anio) + 1;
  const { base, cuota, total } = calcular(form.base, form.ivaPct);
  const f = {
    id: uid(), numero: formatoNumero(d, anio, n), anio, n, fecha: form.fecha,
    clienteId: cli.id,
    cliente: { nombre: cli.nombre, nif: cli.nif, dom1: cli.dom1, dom2: cli.dom2, tel: cli.tel, email: cli.email },
    concepto: form.concepto.trim(), base, ivaPct: form.ivaPct, cuota, total,
    programadaId: form.programadaId || null, cobro: null, creada: new Date().toISOString(),
  };
  d.facturas.push(f);
  d.config.contadores[String(anio)] = n;
  if (form.programadaId) {
    const p = d.programadas.find(x => x.id === form.programadaId);
    if (p) avanzar(p, f.id);
  }
  return f;
}

export function puedeEliminar(d, f) {
  const ult = ultimaFactura(d, f.anio);
  return ult && ult.id === f.id && Number(d.config.contadores[String(f.anio)] || 0) === f.n;
}
export function eliminarUltima(d, id) {
  const f = d.facturas.find(x => x.id === id);
  if (!f || !puedeEliminar(d, f)) throw new Error('Solo se puede eliminar la última factura emitida de la serie, para no romper la numeración correlativa.');
  d.facturas = d.facturas.filter(x => x.id !== id);
  d.config.contadores[String(f.anio)] = f.n - 1;
  return f;
}

// ---------- Programadas ----------
function diasMes(y, m) { return new Date(y, m, 0).getDate(); } // m: 1..12
export function sumarPeriodo(iso, frecuencia, cada = 1, diaBase) {
  const [y, m, d] = iso.split('-').map(Number);
  if (frecuencia === 'semanal') {
    const t = new Date(y, m - 1, d + 7 * cada);
    return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`;
  }
  const meses = { mensual: 1, trimestral: 3, semestral: 6, anual: 12 }[frecuencia] * cada;
  let mm = m - 1 + meses; const yy = y + Math.floor(mm / 12); mm = (mm % 12) + 1;
  const dd = Math.min(diaBase || d, diasMes(yy, mm));
  return `${yy}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}`;
}

export function avanzar(p, facturaId) {
  p.historial = p.historial || [];
  p.historial.push({ fecha: p.proxima, facturaId: facturaId || null, omitida: !facturaId });
  if (p.tipo === 'unica') { p.activa = false; return; }
  const sig = sumarPeriodo(p.proxima, p.frecuencia, p.cada || 1, Number(p.inicio.slice(8, 10)));
  if (p.fin && sig > p.fin) { p.activa = false; p.proxima = sig; return; }
  p.proxima = sig;
}

export function pendientes(d, ref = hoy()) {
  return d.programadas.filter(p => p.activa && p.proxima <= ref).sort((a, b) => a.proxima.localeCompare(b.proxima));
}
export function proximas(d, ref = hoy()) {
  return d.programadas.filter(p => p.activa && p.proxima > ref).sort((a, b) => a.proxima.localeCompare(b.proxima));
}

// Sustituye {MES}, {MES_ANTERIOR}, {AÑO}, {TRIMESTRE} según la fecha prevista.
export function aplicarMarcadores(texto, iso) {
  const [y, m] = iso.split('-').map(Number);
  const mesAnt = MESES[(m + 10) % 12];
  return String(texto)
    .replace(/\{MES\}/gi, MESES[m - 1])
    .replace(/\{MES_ANTERIOR\}/gi, mesAnt)
    .replace(/\{A(Ñ|N)O\}/gi, String(y))
    .replace(/\{TRIMESTRE\}/gi, `${Math.ceil(m / 3)}T`);
}

export function describirProgramada(p) {
  if (p.tipo === 'unica') return 'Una vez';
  const cada = p.cada > 1 ? `cada ${p.cada} ` : '';
  const base = { semanal: 'semanas', mensual: 'meses', trimestral: 'trimestres', semestral: 'semestres', anual: 'años' }[p.frecuencia];
  return cada ? `${cada}${base}` : FRECUENCIAS[p.frecuencia];
}

// Archivo .ics para que el calendario del iPhone/Outlook avise en la fecha.
export function icsProgramada(p, cliente) {
  const rr = { semanal: 'WEEKLY', mensual: 'MONTHLY', trimestral: 'MONTHLY', semestral: 'MONTHLY', anual: 'YEARLY' };
  const mult = { semanal: 1, mensual: 1, trimestral: 3, semestral: 6, anual: 1 };
  const dt = p.proxima.replace(/-/g, '');
  const esc = s => String(s).replace(/([,;\\])/g, '\\$1').replace(/\n/g, '\\n');
  const lines = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Facturacion MCF//ES', 'BEGIN:VEVENT',
    `UID:${p.id}@facturacion-mcf`, `DTSTAMP:${new Date().toISOString().replace(/[-:]/g, '').slice(0, 15)}Z`,
    `DTSTART;VALUE=DATE:${dt}`,
    `SUMMARY:${esc('Emitir factura · ' + (cliente ? cliente.nombre : ''))}`,
    `DESCRIPTION:${esc('Abre Facturación MCF para revisar y emitir: ' + p.concepto)}`,
  ];
  if (p.tipo === 'periodica') {
    let r = `RRULE:FREQ=${rr[p.frecuencia]};INTERVAL=${mult[p.frecuencia] * (p.cada || 1)}`;
    if (p.fin) r += `;UNTIL=${p.fin.replace(/-/g, '')}`;
    lines.push(r);
  }
  lines.push('BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:Emitir factura', 'TRIGGER:PT9H', 'END:VALARM', 'END:VEVENT', 'END:VCALENDAR');
  return lines.join('\r\n');
}

// ---------- Resúmenes ----------
export function resumenTrimestres(d, anio) {
  const q = [1, 2, 3, 4].map(t => ({ t, base: 0, cuota: 0, total: 0, n: 0, cuotaCobrada: 0 }));
  for (const f of d.facturas) {
    if (String(f.anio) === String(anio)) {
      const t = Math.ceil(Number(f.fecha.slice(5, 7)) / 3) - 1;
      q[t].base += f.base; q[t].cuota += f.cuota; q[t].total += f.total; q[t].n++;
    }
    if (f.cobro && f.cobro.slice(0, 4) === String(anio)) {
      const t = Math.ceil(Number(f.cobro.slice(5, 7)) / 3) - 1;
      q[t].cuotaCobrada += f.cuota;
    }
  }
  return q;
}

export function csvFacturas(d, anio) {
  const sep = ';';
  const fmt = c => (c / 100).toFixed(2).replace('.', ',');
  const q = s => `"${String(s ?? '').replace(/"/g, '""').replace(/\r?\n/g, ' ')}"`;
  const rows = [['Número', 'Fecha', 'Cliente', 'NIF', 'Concepto', 'Base imponible', 'Tipo IVA', 'Cuota IVA', 'Total', 'Fecha de cobro'].map(q).join(sep)];
  d.facturas.filter(f => String(f.anio) === String(anio)).sort((a, b) => a.n - b.n).forEach(f => {
    rows.push([q(f.numero), q(f.fecha.split('-').reverse().join('/')), q(f.cliente.nombre), q(f.cliente.nif), q(f.concepto),
      fmt(f.base), String(f.ivaPct).replace('.', ','), fmt(f.cuota), fmt(f.total), q(f.cobro ? f.cobro.split('-').reverse().join('/') : '')].join(sep));
  });
  return '﻿' + rows.join('\r\n');
}
