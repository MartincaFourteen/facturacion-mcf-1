// Generación de la factura en Word (a partir de la plantilla original) y en PDF (mismo diseño).

export const EMISOR = {
  nombre: 'Martinca Fourteen, S.L.',
  nif: 'B56592686',
  dir1: 'C/ Valliciergo, 3, portal 1, 2º B',
  dir2: '28005 – Madrid (España)',
  titular: 'Martinca Fourteen, S.L.',
  iban: 'ES73 0182 9060 9502 0164 7407',
  entidad: 'BBVA, S.A.',
  registro: 'REGISTRO MERCANTIL DE MADRID, Tomo 45.934, Folio 141, Hoja número M807223.',
  notaIva: '*Entidad acogida en I.V.A. al Régimen especial del criterio de caja.',
};

// ---------- utilidades ----------
export function euros(cents) {
  const neg = cents < 0; let c = Math.abs(Math.round(cents));
  const ent = Math.floor(c / 100).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const dec = String(c % 100).padStart(2, '0');
  return (neg ? '-' : '') + ent + ',' + dec + ' €';
}
export function pct(p) { return String(p).replace('.', ','); }
export function fechaES(iso) { const [y, m, d] = iso.split('-'); return `${d}/${m}/${y}`; }

export function nombreArchivo(f, ext) {
  const cli = (f.cliente.nombre || 'Cliente')
    .replace(/,?\s*\b(S\.?\s?L\.?\s?U\.?|S\.?\s?L\.?\s?P\.?|S\.?\s?L\.?|S\.?\s?A\.?|S\.?\s?C\.?\s?P\.?|C\.?\s?B\.?)\s*$/i, '')
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^A-Za-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
  const num = f.numero.replace('/', '-').replace(/-/, '_').replace(/[^A-Za-z0-9_-]/g, '');
  return `Factura_${num}_${cli}.${ext}`;
}

function xmlEsc(s) {
  return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
function multiline(s) {
  return xmlEsc(s).split(/\r?\n/).join('</w:t><w:br/><w:t xml:space="preserve">');
}

let _tpl = null;
async function plantilla() {
  if (!_tpl) {
    const r = await fetch('assets/plantilla.docx');
    _tpl = await r.arrayBuffer();
  }
  return _tpl;
}

// ---------- Word ----------
export async function generarDocx(f) {
  const zip = await JSZip.loadAsync(await plantilla());
  const vals = {
    NUMERO: xmlEsc(f.numero), FECHA: xmlEsc(fechaES(f.fecha)),
    CLI_NOMBRE: xmlEsc(f.cliente.nombre), CLI_NIF: xmlEsc(f.cliente.nif),
    CLI_DOM1: xmlEsc(f.cliente.dom1), CLI_DOM2: xmlEsc(f.cliente.dom2),
    CLI_TEL: xmlEsc(f.cliente.tel), CLI_EMAIL: xmlEsc(f.cliente.email),
    CONCEPTO: multiline(f.concepto), BASE: xmlEsc(euros(f.base)), IVA_PCT: xmlEsc(pct(f.ivaPct)),
    CUOTA: xmlEsc(euros(f.cuota)), TOTAL: xmlEsc(euros(f.total)),
  };
  for (const name of ['word/header2.xml', 'word/document.xml']) {
    let x = await zip.file(name).async('string');
    x = x.replace(/\{\{([A-Z_0-9]+)\}\}/g, (m, k) => (k in vals ? vals[k] : m));
    zip.file(name, x);
  }
  return zip.generateAsync({
    type: 'blob', compression: 'DEFLATE',
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  });
}

// ---------- PDF ----------
const FONTS = [
  ['Carlito', 'normal', 'Carlito-Regular.ttf'], ['Carlito', 'bold', 'Carlito-Bold.ttf'],
  ['Carlito', 'italic', 'Carlito-Italic.ttf'], ['Carlito', 'bolditalic', 'Carlito-BoldItalic.ttf'],
  ['Arial', 'normal', 'LiberationSans-Regular.ttf'], ['Arial', 'bold', 'LiberationSans-Bold.ttf'],
  ['Arial', 'italic', 'LiberationSans-Italic.ttf'], ['Arial', 'bolditalic', 'LiberationSans-BoldItalic.ttf'],
];
let _fonts = null;
async function fuentes() {
  if (!_fonts) {
    _fonts = await Promise.all(FONTS.map(async ([fam, st, file]) => {
      const buf = await (await fetch('assets/fonts/' + file)).arrayBuffer();
      let bin = ''; const b = new Uint8Array(buf);
      for (let i = 0; i < b.length; i += 0x8000) bin += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000));
      return [fam, st, file, btoa(bin)];
    }));
  }
  return _fonts;
}

export async function generarPdf(f) {
  const { jsPDF } = window.jspdf;
  const doc = new jsPDF({ unit: 'pt', format: 'a4', compress: true });
  for (const [fam, st, file, b64] of await fuentes()) {
    doc.addFileToVFS(file, b64); doc.addFont(file, fam, st);
  }
  doc.setProperties({ title: 'Factura ' + f.numero, author: EMISOR.nombre, creator: 'Facturación MCF' });
  doc.setLineWidth(0.5); doc.setDrawColor(0);

  const ASC = { Carlito: 0.952, Arial: 0.905 }; // ascendente aprox. (para posicionar por la parte superior)
  const T = (txt, x, top, { fam = 'Arial', st = 'normal', size = 10, color = 0, align = 'left' } = {}) => {
    doc.setFont(fam, st); doc.setFontSize(size);
    if (Array.isArray(color)) doc.setTextColor(...color); else doc.setTextColor(color);
    doc.text(String(txt), x, top + size * ASC[fam] * 0.93, { align, baseline: 'alphabetic' });
  };
  const W = (txt, fam, st, size) => { doc.setFont(fam, st); doc.setFontSize(size); return doc.getTextWidth(String(txt)); };
  const fit = (txt, fam, st, size, max) => { let s = size; while (s > 6 && W(txt, fam, st, s) > max) s -= 0.25; return s; };
  // Etiqueta + valor en la misma línea
  const LV = (label, value, x, top, lab, val, max) => {
    const sz = fit(label + ' ' + value, val.fam, val.st, val.size, max);
    T(label, x, top, { ...lab, size: Math.min(lab.size, sz) });
    const w = W(label + ' ', lab.fam, lab.st, Math.min(lab.size, sz));
    T(value, x + w, top, { ...val, size: sz });
  };
  const line = (x1, y1, x2, y2) => doc.line(x1, y1, x2, y2);

  // --- Nº de factura ---
  doc.rect(383, 35.7, 85, 15); doc.rect(468, 35.7, 85, 15);
  T('FACTURA Nº', 425.5, 39.4, { st: 'bolditalic', size: 11, color: [166, 166, 166], align: 'center' });
  T(f.numero, 510.5, 40.4, { st: 'bold', size: fit(f.numero, 'Arial', 'bold', 10, 80), color: [192, 192, 192], align: 'center' });

  // --- Emisor ---
  const ey = [50.7, 63.5, 78.3, 90.8, 104.3, 118.5];
  doc.rect(321, ey[0], 232, ey[5] - ey[0]);
  for (let i = 1; i < 5; i++) line(321, ey[i], 553, ey[i]);
  T('Fecha: ' + fechaES(f.fecha), 324.6, 53.2, { st: 'bold', size: 10 });
  T(EMISOR.nombre, 324.6, 65.9, { st: 'bold', size: 12 });
  T('N.I.F.: ' + EMISOR.nif, 324.6, 80.5, { st: 'bold', size: 10 });
  T(EMISOR.dir1, 324.6, 94.0, { st: 'bold', size: 10 });
  T(EMISOR.dir2, 324.6, 108.2, { st: 'bold', size: 10 });

  // --- Cliente ---
  const c = f.cliente, cy = [228.5, 245.7, 260, 281.2, 295.4, 318.9], cw = 236;
  doc.rect(36, cy[0], 244, cy[5] - cy[0]);
  for (let i = 1; i < 5; i++) line(36, cy[i], 280, cy[i]);
  LV('Cliente:', c.nombre || '', 39.6, 234.4, { fam: 'Arial', st: 'bolditalic', size: 11 }, { fam: 'Arial', st: 'normal', size: 11 }, cw);
  LV('N.I.F.', c.nif || '', 39.6, 249.7, { fam: 'Arial', st: 'bolditalic', size: 10 }, { fam: 'Arial', st: 'italic', size: 10 }, cw);
  LV('Domicilio:', c.dom1 || '', 39.6, 261.5, { fam: 'Arial', st: 'bolditalic', size: 9 }, { fam: 'Arial', st: 'normal', size: 9 }, cw);
  if (c.dom2) T(c.dom2, 39.6, 271.8, { size: fit(c.dom2, 'Arial', 'normal', 9, cw) });
  LV('Telf: /Fax.', c.tel || '', 39.6, 284.1, { fam: 'Arial', st: 'italic', size: 11 }, { fam: 'Arial', st: 'italic', size: 11 }, cw);
  LV('e-mail:', c.email || '', 39.6, 307.6, { fam: 'Arial', st: 'italic', size: 11 }, { fam: 'Arial', st: 'italic', size: 11 }, cw);

  // --- Tabla de importes ---
  const X0 = 34.6, X1 = 554.8, C1 = 376.2, C2 = 455, Y0 = 400, YH = 433.3;
  const CB = { fam: 'Carlito', st: 'bold', size: 12 };
  doc.setFont('Carlito', 'bold'); doc.setFontSize(12);
  const lines = [];
  for (const par of String(f.concepto || '').split(/\r?\n/)) lines.push(...(par ? doc.splitTextToSize(par, C2 - X0 - 16) : ['']));
  const LH = 14.65;
  // Igual que en Word: la celda tiene el texto más cuatro párrafos vacíos.
  const hConcepto = (Math.max(1, lines.length) + 4) * LH + 0.25;
  const YI = YH + hConcepto, YT = YI + 30.2, YF = YT + 58.5;

  doc.setFillColor(255, 242, 204);
  doc.rect(X0, Y0, X1 - X0, YH - Y0, 'F');
  doc.rect(C1, YT, X1 - C1, YF - YT, 'F');
  doc.rect(X0, Y0, X1 - X0, YF - Y0);
  line(X0, YH, X1, YH); line(X0, YI, X1, YI); line(C1, YT, X1, YT);
  line(C2, Y0, C2, YF); line(C1, YI, C1, YF);

  T('CONCEPTO', (X0 + C2) / 2, 403, { ...CB, align: 'center' });
  T('TOTAL', (C2 + X1) / 2, 403, { ...CB, align: 'center' });
  lines.forEach((l, i) => T(l, (X0 + C2) / 2, 436.2 + i * LH, { ...CB, align: 'center' }));
  T(euros(f.base), (C2 + X1) / 2, 436.2, { ...CB, align: 'center' });

  const ivaTxt = `I.V.A. (${pct(f.ivaPct)}%)`;
  const wIva = W(ivaTxt, 'Carlito', 'bold', 12) + W('*', 'Carlito', 'normal', 12);
  const xIva = (C1 + C2) / 2 - wIva / 2;
  T(ivaTxt, xIva, YI + 3.1, CB);
  T('*', xIva + W(ivaTxt, 'Carlito', 'bold', 12), YI + 3.1, { fam: 'Carlito', st: 'normal', size: 12 });
  T(euros(f.cuota), (C2 + X1) / 2, YI + 3.1, { ...CB, align: 'center' });
  T('TOTAL', (C1 + C2) / 2, YT + 17.5, { ...CB, align: 'center' });
  T(euros(f.total), (C2 + X1) / 2, YT + 17.5, { ...CB, align: 'center' });

  const CI = { fam: 'Carlito', st: 'italic', size: 12 }, CBI = { fam: 'Carlito', st: 'bolditalic', size: 12 };
  T('Abonar mediante transferencia bancaria a la siguiente cuenta:', 40, YI + 32.4, CI);
  LV('Titular:', EMISOR.titular, 40, YI + 47.1, CBI, CI, 330);
  LV('IBAN:', EMISOR.iban, 40, YI + 61.7, CBI, CI, 330);
  T('Entidad: ' + EMISOR.entidad, 40, YI + 76.4, CBI);

  T(EMISOR.notaIva, 36.1, YF + 4.1, { fam: 'Carlito', st: 'normal', size: 8 });
  T(EMISOR.registro, 36.1, 784, { st: 'bolditalic', size: 9 });

  return doc.output('blob');
}
