'use strict';
/* =========================================================================
   Presupuesto del Hogar — app
   Datos en el teléfono (localStorage) + sincronización opcional con una
   hoja de Google Sheets (Apps Script) para compartir entre los dos.
   ========================================================================= */

const KEY = 'hogar.v1';
const MESES = ['Enero','Febrero','Marzo','Abril','Mayo','Junio','Julio','Agosto','Septiembre','Octubre','Noviembre','Diciembre'];
const PALETTE = ['#4F6D9A','#7FA88B','#D9785F','#E3B55B','#D98BA6','#9C8FC7','#5FA8A6','#C9A27E','#B5838D','#6D8A96','#A3B86C','#E09F7D'];
const TABLES = ['movimientos','presupuesto','ingresos','config','usuarios','ahorros','compras'];

/* ---------------- utilidades ---------------- */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const pad = n => String(n).padStart(2, '0');
const ym = (y, m) => `${y}-${pad(m)}`;
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));
const nf = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 0 });
const money = v => (v < 0 ? '-$\u00A0' : '$\u00A0') + nf.format(Math.abs(Math.round(v || 0)));
const pctTxt = v => (isFinite(v) ? Math.round(v * 100) : 0) + '%';
const todayISO = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const isNum = v => v !== '' && v !== null && v !== undefined && isFinite(Number(v));

// Acepta "38.569,48", "38569.48", "1.700.000", "53.099.14", "$ 450000"
function parseMonto(txt) {
  let s = String(txt ?? '').replace(/[^\d.,-]/g, '');
  if (!s) return NaN;
  if (/^\d{1,3}(,\d{3})+$/.test(s)) s = s.replace(/,/g, '');          // 1,588 / 1,588,000 → coma de miles
  else if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  else {
    const parts = s.split('.');
    if (parts.length > 2) {
      const last = parts.pop();
      s = parts.join('') + (last.length === 3 ? last : '.' + last);
    } else if (parts.length === 2 && parts[1].length === 3) s = parts.join('');
  }
  return Number(s);
}

// Generador pseudoaleatorio con semilla (para que las manchas no "salten")
function rng(seed) { let s = seed >>> 0 || 1; return () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296; }
function hash(str) { let h = 2166136261; for (const c of String(str)) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; }

// Mancha orgánica cerrada
function blob(cx, cy, rx, ry, seed, pts = 9, wob = .22) {
  const r = rng(seed), P = [];
  for (let i = 0; i < pts; i++) {
    const a = (i / pts) * Math.PI * 2, k = 1 - wob + r() * wob * 2;
    P.push([cx + Math.cos(a) * rx * k, cy + Math.sin(a) * ry * k]);
  }
  let d = `M${P[0][0].toFixed(1)},${P[0][1].toFixed(1)}`;
  for (let i = 0; i < pts; i++) {
    const p0 = P[(i - 1 + pts) % pts], p1 = P[i], p2 = P[(i + 1) % pts], p3 = P[(i + 2) % pts];
    const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
    const c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
    d += `C${c1[0].toFixed(1)},${c1[1].toFixed(1)} ${c2[0].toFixed(1)},${c2[1].toFixed(1)} ${p2[0].toFixed(1)},${p2[1].toFixed(1)}`;
  }
  return d + 'Z';
}
const dot = (color, cls = '', seed = 1) =>
  `<svg class="dot ${cls}" viewBox="0 0 24 24"><path d="${blob(12, 12, 8.2, 8.2, seed, 7, .1)}" fill="${color}" fill-opacity=".78" filter="url(#wash-dot)"/></svg>`;

/* ---------------- datos iniciales (planilla de mayo 2026) ---------------- */
const CATS0 = [
  ['Vivienda', '#4F6D9A'], ['Servicios', '#5FA8A6'], ['Alimentación e higiene', '#7FA88B'],
  ['Transporte', '#E3B55B'], ['Bienestar y salud', '#D98BA6'], ['Educación e hijos', '#A3B86C'],
  ['Comunicaciones', '#9C8FC7'], ['Suscripciones', '#6D8A96'], ['Deudas', '#D9785F'],
  ['Gustos / no esenciales', '#B5838D'], ['Imprevistos', '#E09F7D'], ['Otros', '#C9A27E'],
];
const PRES0 = [
  ['Alquiler','Vivienda','C',450000,1], ['Agua','Servicios','C',40000,1], ['Luz / electricidad','Servicios','C',53099.14,1],
  ['Internet del hogar','Servicios','C',33000,1], ['Garrafa de gas','Servicios','C',19000,3],
  ['Comida y artículos de higiene','Alimentación e higiene','C',600000,1],
  ['Automóvil (servicio / mantenimiento)','Transporte','C',150000,1], ['Combustible auto','Transporte','C',72000,1],
  ['Taekwondo Juli','Bienestar y salud','C',25000,1], ['Gym','Bienestar y salud','1',40000,1], ['Gym','Bienestar y salud','2',40000,1],
  ['Teléfono móvil','Comunicaciones','1',28500,1], ['Teléfono móvil','Comunicaciones','2',41000,1],
  ['Claude IA','Suscripciones','1',40000,1], ['Canva','Suscripciones','1',43000,1],
  ['Préstamo personal','Deudas','1',500000,1], ['Tarjeta de crédito','Deudas','2',300000,1],
];
const MOV0 = [
  ['Alquiler','Vivienda','C',450000], ['Agua','Servicios','C',38569.48], ['Luz / electricidad','Servicios','C',42743.39],
  ['Internet del hogar','Servicios','C',36515.73], ['Comida y artículos de higiene','Alimentación e higiene','C',500000],
  ['Automóvil (servicio / mantenimiento)','Transporte','C',342000,'150.000 repuestos; correas y mano de obra 192.000'],
  ['Combustible auto','Transporte','C',80000], ['Moto','Transporte','C',580147,'Opcional en la planilla original'],
  ['Taekwondo Juli','Bienestar y salud','C',25000], ['Gym','Bienestar y salud','1',30000], ['Gym','Bienestar y salud','2',30000],
  ['Teléfono móvil','Comunicaciones','1',43833], ['Teléfono móvil','Comunicaciones','2',45061],
  ['Claude IA','Suscripciones','1',28000], ['Claude IA','Suscripciones','2',28000], ['Canva','Suscripciones','1',43000],
  ['Préstamo personal','Deudas','1',405000], ['Tarjeta de crédito','Deudas','1',75000], ['Tarjeta de crédito','Deudas','2',500000],
  ['Compras remeras Red Maker','Gustos / no esenciales','1',40000],
];

function defaultState() {
  const s = {
    config: { id: 'config', n1: 'Él', n2: 'Ella', base1: 1700000, base2: 1200000,
              cats: CATS0.map(([name, color]) => ({ name, color })), updatedAt: 1 },
    ingresos: {}, presupuesto: {}, movimientos: {}, usuarios: {}, ahorros: {}, compras: {}, me: null, lockOnOpen: true,
    dirty: {}, sync: { url: '', token: '', last: 0, status: 'off', msg: '' },
  };
  PRES0.forEach(([concepto, cat, tipo, monto, freq], i) => {
    const id = 'seed-p' + (i + 1);
    s.presupuesto[id] = { id, concepto, cat, tipo, monto, freq, updatedAt: 1 };
  });
  MOV0.forEach(([concepto, cat, tipo, monto, nota], i) => {
    const id = 'seed-m' + (i + 1);
    s.movimientos[id] = { id, fecha: '2026-05-01', concepto, cat, tipo, monto, nota: nota || '', updatedAt: 1 };
  });
  return s;
}

function load() {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) { const s = JSON.parse(raw); s.dirty ||= {}; s.usuarios ||= {}; s.ahorros ||= {}; s.compras ||= {}; s.sync ||= { url: '', token: '', last: 0, status: 'off' }; return s; }
  } catch (e) { /* datos dañados: se empieza de nuevo */ }
  return defaultState();
}
let S = load();
const persist = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { toast('No se pudo guardar en el teléfono'); } };

function put(table, rec) {
  rec.updatedAt = Date.now();
  if (S.me && (table === 'movimientos' || table === 'presupuesto' || table === 'ingresos')) {
    if (!rec.por) { rec.por = S.me; rec.creado_en = rec.updatedAt; }
    rec.editadoPor = S.me;
  }
  if (S.me && table === 'ahorros') rec.editadoPor = S.me;
  if (table === 'config') S.config = rec; else S[table][rec.id] = rec;
  (S.dirty[table] ||= {})[rec.id] = 1;
  persist();
  scheduleSync();
}

/* ---------------- cálculos ---------------- */
const C = () => S.config;
/* ---- personas del hogar ----
   Persona 1 y 2 usan config.n1/n2/base1/base2 (como siempre). Las que se suman van en config.extra:
   [{ id: '3', name, base, desde: 'AAAA-MM', hasta?: 'AAAA-MM', deleted? }]. Cada persona entra en el reparto
   desde el mes "desde", así sumar a alguien no cambia las cuentas de los meses anteriores. */
const PCOL = [
  { c: '#4F6D9A', bg: '#E3EAF4', fg: '#36507A', bd: '#C9D5E8', seed: 3 },
  { c: '#D98BA6', bg: '#F7E3EB', fg: '#9A4867', bd: '#EFCFDB', seed: 5 },
  { c: '#6E9B7B', bg: '#E2EEE5', fg: '#3F6B4B', bd: '#C6DDCC', seed: 7 },
  { c: '#D9A441', bg: '#F6EBD3', fg: '#8A6417', bd: '#EBD9AE', seed: 9 },
  { c: '#8E7FC2', bg: '#EAE6F5', fg: '#5A4C8C', bd: '#D4CCEB', seed: 11 },
  { c: '#4E9C9A', bg: '#DDEFEE', fg: '#2E6967', bd: '#BFDFDD', seed: 13 },
  { c: '#D9785F', bg: '#F7E2DC', fg: '#9A4A35', bd: '#EDC7BC', seed: 15 },
  { c: '#9B7B5E', bg: '#EFE6DD', fg: '#6A5240', bd: '#DDCDBE', seed: 17 },
];
const pcol = id => PCOL[(Math.max(1, parseInt(id, 10) || 1) - 1) % PCOL.length];
function allPeople() {
  const c = C();
  return [{ id: '1', name: c.n1 || 'Persona 1', base: +c.base1 || 0 }, { id: '2', name: c.n2 || 'Persona 2', base: +c.base2 || 0 }]
    .concat((Array.isArray(c.extra) ? c.extra : []).map(p => ({ ...p, id: String(p.id), base: +p.base || 0 })));
}
const isIn = (p, k) => !p.deleted && (!p.desde || k >= p.desde) && (!p.hasta || k <= p.hasta);
const peopleIn = k => allPeople().filter(p => isIn(p, k));
// las personas de hoy en adelante (para elegir en formularios)
const people = () => allPeople().filter(p => !p.deleted && (!p.hasta || p.hasta >= curYM()));
const PIDS = () => people().map(p => p.id);
const pName = id => (allPeople().find(p => p.id === String(id)) || {}).name || `Persona ${id}`;
const pdot = (id, size = '') => dot(pcol(id).c, size, pcol(id).seed);
const many = () => people().length > 2;
const tipoChoices = cur => { const P = people(); return cur && cur !== 'C' && !P.some(p => p.id === cur) ? P.concat([{ id: cur, name: pName(cur) }]) : P; };
const entre = () => many() ? 'entre todos' : 'entre los dos';
const nameOf = t => t === 'C' ? 'Compartido' : pName(t);
const colorOfTipo = t => t === 'C' ? 'var(--shared)' : pcol(t).c;
// lista "Él, Ella y Graciela"
const listY = a => a.length <= 1 ? (a[0] || '') : a.slice(0, -1).join(', ') + ' y ' + a[a.length - 1];
// colores por persona para las clases .p1, .p2, .p3… (etiquetas "Cargó", tildes, tarjetas)
(function personStyles() {
  let css = ':root{' + PCOL.map((p, i) => `--p${i + 1}:${p.c};`).join('') + '}';
  for (let i = 1; i <= 24; i++) {
    const p = PCOL[(i - 1) % PCOL.length];
    css += `.by.p${i},.item .txt .by-line span.by.p${i},.fixed .txt .by-line span.by.p${i}{background:${p.bg};color:${p.fg}}`
      + `.inc-pct.p${i}{color:${p.fg}}.dep.p${i} .dn::before{content:"";display:inline-block;width:8px;height:8px;border-radius:50%;background:${p.c};margin-right:5px}`
      + `.chk-row.p${i}{border-color:${p.bd}}.sh-p.p${i}{background:${p.bg}}.seg button.on[data-t="${i}"]{background:${p.c}}`;
  }
  const st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);
})();
const catColor = name => (C().cats.find(c => c.name === name) || {}).color || '#C9A27E';
const live = table => Object.values(S[table]).filter(r => !r.deleted);
const tipoLabel = t => t === 'C' ? 'Compartido' : 'De ' + nameOf(t);
const byName = w => w ? pName(w) : '';
function ago(ts) {
  if (!ts) return '';
  const d = (Date.now() - ts) / 60000;
  if (d < 1) return 'recién';
  if (d < 60) return `hace ${Math.round(d)} min`;
  if (d < 24 * 60) return `hace ${Math.round(d / 60)} h`;
  return new Date(ts).toLocaleDateString('es-AR', { day: 'numeric', month: 'short' });
}
// etiqueta "Cargó Él / Cargó Ella" (o "Del Excel" para lo importado)
function byPill(x, withTime) {
  if (!x.por) return String(x.id || '').startsWith('seed-') ? '<span class="by xl-src">Del Excel</span>' : '';
  const n = byName(x.por);
  return `<span class="by p${x.por}"><svg viewBox="0 0 24 24"><circle cx="12" cy="8.5" r="3.6"/><path d="M5 20c.8-3.6 3.6-5.6 7-5.6s6.2 2 7 5.6"/></svg>Cargó ${esc(n)}${withTime && x.creado_en ? ` · ${ago(x.creado_en)}` : ''}</span>`;
}

// Ingresos del mes: sueldo (o el base) + extra de cada persona que está en el hogar ese mes.
// t[id] = ingreso, p[id] = parte del total (lo que pone de cada gasto compartido)
function income(y, m) {
  const k = ym(y, m), r = S.ingresos[k] || {}, P = peopleIn(k), t = {}, p = {};
  let tot = 0;
  for (const q of P) { const v = (isNum(r['s' + q.id]) ? +r['s' + q.id] : q.base) + (+r['x' + q.id] || 0); t[q.id] = v; tot += v; }
  for (const q of P) p[q.id] = tot ? t[q.id] / tot : 1 / P.length;
  return { ids: P.map(q => q.id), t, p, tot };
}
// cuánto le toca a cada uno de un gasto: { id: monto }
function split(mov, inc) {
  const v = +mov.monto || 0;
  if (mov.tipo !== 'C') return { [mov.tipo]: v };
  if (!inc) { const [y, m] = mov.fecha.split('-').map(Number); inc = income(y, m); }
  const o = {}; for (const id of inc.ids) o[id] = v * inc.p[id];
  return o;
}
const sumv = o => Object.values(o || {}).reduce((a, v) => a + (+v || 0), 0);
const movsOf = (y, m) => live('movimientos').filter(x => x.fecha && x.fecha.startsWith(ym(y, m)));

// Resumen del mes. "Real" = gastos pagados; "pl" = gastos previstos (planificados) aún no pagados.
// Por persona (objetos { id: monto }): sh compartidos, pe personales, eg gastado, li libre. Totales: eg, li, pl.eg, pj.eg, pj.li
function summary(y, m) {
  const inc = income(y, m), L = movsOf(y, m);
  const s = { inc, n: 0, sh: {}, pe: {}, pl: { n: 0, sh: {}, pe: {} } };
  for (const x of L) {
    const d = split(x, inc), t = x.plan ? s.pl : s, o = x.tipo === 'C' ? t.sh : t.pe;
    t.n++;
    for (const id in d) o[id] = (o[id] || 0) + d[id];
  }
  // personas de este mes + cualquiera que tenga gastos propios cargados (aunque ya no esté)
  const extra = new Set([...Object.keys(s.pe), ...Object.keys(s.pl.pe)].filter(id => !inc.ids.includes(id)));
  s.ids = inc.ids.concat(allPeople().map(p => p.id).filter(id => extra.has(id)));
  const p = s.pl, z = o => { for (const id of s.ids) o[id] = o[id] || 0; return o; };
  [s.sh, s.pe, p.sh, p.pe].forEach(z);
  s.egP = {}; s.liP = {}; p.egP = {}; s.pj = { egP: {}, liP: {} };
  for (const id of s.ids) {
    s.egP[id] = s.sh[id] + s.pe[id]; s.liP[id] = (inc.t[id] || 0) - s.egP[id];
    p.egP[id] = p.sh[id] + p.pe[id];
    s.pj.egP[id] = s.egP[id] + p.egP[id]; s.pj.liP[id] = s.liP[id] - p.egP[id];
  }
  s.eg = sumv(s.egP); s.li = inc.tot - s.eg; p.eg = sumv(p.egP);
  s.shT = sumv(s.sh); s.peT = sumv(s.pe); p.shT = sumv(p.sh);
  // proyección: si se pagan todos los previstos
  s.pj.eg = s.eg + p.eg; s.pj.li = s.li - p.eg;
  s.created = !!(S.ingresos[ym(y, m)] && S.ingresos[ym(y, m)].creado);
  s.any = s.n + p.n > 0;
  return s;
}
const curYM = () => ym(now.getFullYear(), now.getMonth() + 1);
const isFuture = (y, m) => ym(y, m) > curYM();
const pct1 = v => (isFinite(v) ? (v * 100).toLocaleString('es-AR', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) : '0') + '%';
const monthlyBudget = p => (+p.monto || 0) / Math.max(1, +p.freq || 1);

/* ---------------- estado de la interfaz ---------------- */
const now = new Date();
const UI = { tab: 'mes', y: now.getFullYear(), m: now.getMonth() + 1, year: now.getFullYear(), filter: 'all', horizon: 12, basis: 'budget' };

/* ---------------- animación de entrada ---------------- */
// Él (azul) y Ella (rosa) caminan uno hacia el otro con un paso natural (cadera, rodilla, brazos,
// balanceo del cuerpo), se dan la mano y se funden en el logo. Dura 6 s; tocar la pantalla la saltea.
const SP_COLORS = { el: '#4F6D9A', ella: '#D98BA6' };
function spPart(cls, w, h, inner, back) {
  return `<div class="sp-p ${cls}${back ? ' back' : ''}"><svg viewBox="0 0 ${w} ${h}">${inner}</svg></div>`;
}
function spFigureHTML(kind) {
  const col = SP_COLORS[kind], f = `fill="${col}" fill-opacity=".8"`;
  const limbF = `filter="url(#wash-sm)"`;
  const leg = back => `<div class="sp-p sp-thigh${back ? ' back' : ''}" data-p="${back ? 'thighB' : 'thighF'}">
      <svg viewBox="0 0 16 60"><rect x="1" y="0" width="14" height="60" rx="7" ${f} ${limbF}/></svg>
      <div class="sp-shin" data-p="${back ? 'shinB' : 'shinF'}"><svg viewBox="0 0 26 62"><path d="M1 7 Q1 0 8 0 Q15 0 15 7 L15 50 Q24 50 25 56 Q25 61 18 61 L6 61 Q1 61 1 55 Z" ${f} ${limbF}/></svg></div></div>`;
  const arm = back => spPart(`sp-arm" data-p="${back ? 'armB' : 'armF'}`, 12, 64, `<rect x="0.5" y="0" width="11" height="64" rx="5.5" ${f} ${limbF}/>`, back);
  const torso = kind === 'el'
    ? spPart('sp-torso-el', 36, 80, `<path d="M5 14 Q5 2 18 2 Q31 2 31 14 L33 70 Q33 78 25 78 L11 78 Q3 78 3 70 Z" ${f} filter="url(#wash-sm)"/>`)
    : spPart('sp-torso-ella', 52, 100, `<path d="M16 14 Q16 2 26 2 Q36 2 36 14 L38 42 L50 90 Q51 98 43 98 L9 98 Q1 98 2 90 L14 42 Z" ${f} filter="url(#wash-sm)"/>`);
  const head = `<div class="sp-p sp-head" data-p="head"><svg viewBox="0 0 38 38"><circle cx="19" cy="19" r="17.5" ${f} filter="url(#wash-dot)"/></svg></div>`;
  const bun = kind === 'ella' ? spPart('sp-bun', 20, 20, `<circle cx="10" cy="10" r="8.5" ${f} filter="url(#wash-dot)"/>`) : '';
  return arm(true) + leg(true) + leg(false) + torso + bun + head + arm(false);
}

const SPT = { walk: 3.5, reach: 3.45, fuse: 4.25, end: 7.05 };   // 7 s: el nombre queda un segundo más
let spRaf = 0, spTimers = [];
function playSplash() {
  const el = $('#splash'); if (!el) return;
  cancelAnimationFrame(spRaf); spTimers.forEach(clearTimeout); spTimers = [];
  const figs = { el: $('#spEl'), ella: $('#spElla') };
  figs.el.innerHTML = spFigureHTML('el'); figs.ella.innerHTML = spFigureHTML('ella');
  $$('.sp-fig', el).forEach(f => f.classList.remove('fuse'));
  el.classList.remove('play', 'skip'); void el.offsetWidth;   // reinicia las animaciones CSS
  el.classList.add('play');
  const reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const parts = k => Object.fromEntries($$('[data-p]', figs[k]).map(n => [n.dataset.p, n]));
  const P = { el: parts('el'), ella: parts('ella') };
  const startX = Math.max(innerWidth, 360) / 2 + 80, endX = 27, D = startX - endX;
  const stride = 78;                                    // px que avanza un ciclo completo de pasos
  const t0 = performance.now();
  const ease = x => x < 0 ? 0 : x > 1 ? 1 : x * x * (3 - 2 * x);
  const rot = (n, d) => { if (n) n.style.transform = `rotate(${d.toFixed(2)}deg)`; };
  const frame = now => {
    const t = (now - t0) / 1000;
    const p = Math.min(1, t / SPT.walk);
    // avance con frenada suave al final (el paso se acorta solo)
    const dist = D * (1 - Math.pow(1 - p, 2.1));
    const speed = p < 1 ? (D * 2.1 * Math.pow(1 - p, 1.1)) / SPT.walk : 0;
    const A = Math.min(1, speed / (D / SPT.walk * 1.05));            // amplitud del paso según la velocidad
    const ph = (dist / stride) * Math.PI * 2;
    const s = Math.sin(ph), c = Math.cos(ph);
    const r = ease((t - SPT.reach) / 0.55);                          // se dan la mano
    for (const k of ['el', 'ella']) {
      const q = P[k], x = startX - dist;
      const bob = -4.2 * A * c * c + 2 * A;                          // sube en el apoyo medio
      const lean = -3 * A - 2.5 * r;
      const sign = k === 'el' ? -1 : 1;
      figs[k].style.transform = `translate(${(sign * x).toFixed(1)}px, ${bob.toFixed(2)}px)${k === 'ella' ? ' scaleX(-1)' : ''} rotate(${lean.toFixed(2)}deg)`;
      rot(q.thighF, -25 * A * s); rot(q.thighB, 25 * A * s);
      rot(q.shinF, 34 * A * Math.pow(Math.max(0, c), 1.4)); rot(q.shinB, 34 * A * Math.pow(Math.max(0, -c), 1.4));
      rot(q.armB, -20 * A * s + 4);
      rot(q.armF, (20 * A * s - 4) * (1 - r) - 44 * r);              // el brazo de adelante busca la mano del otro
      rot(q.head, 2 * A * Math.sin(ph * 2) + 8 * r);
    }
    if (t < SPT.fuse + 0.8 && el.classList.contains('play')) spRaf = requestAnimationFrame(frame);
  };
  if (!reduce) spRaf = requestAnimationFrame(frame);
  spTimers.push(setTimeout(() => $$('.sp-fig', el).forEach(f => f.classList.add('fuse')), SPT.fuse * 1000));
  spTimers.push(setTimeout(() => { el.classList.remove('play'); cancelAnimationFrame(spRaf); }, SPT.end * 1000 + 100));
}
function skipSplash() {
  const el = $('#splash'); if (!el || !el.classList.contains('play')) return;
  el.classList.add('skip'); spTimers.forEach(clearTimeout); cancelAnimationFrame(spRaf);
  spTimers = [setTimeout(() => { el.classList.remove('play', 'skip'); maybeMonthlyCheck(); }, 300)];
}
document.addEventListener('pointerdown', e => { if (e.target.closest && e.target.closest('#splash')) skipSplash(); }, true);


/* ---------------- lista de compras (súper) ---------------- */
// Dos listas compartidas entre los dos: Alimentos y Limpieza. En el súper anotan el precio de cada cosa
// que meten al carrito y arriba ven el total en vivo. Al terminar, la compra se carga como gasto.
const LISTAS = { alim: 'Alimentos', limp: 'Limpieza' };
const SHOP_SUGG = {
  alim: ['Leche', 'Pan', 'Huevos', 'Yerba', 'Café', 'Azúcar', 'Arroz', 'Fideos', 'Aceite', 'Harina', 'Queso', 'Manteca', 'Yogur', 'Carne', 'Pollo', 'Frutas', 'Verduras', 'Papas', 'Tomates', 'Cebollas', 'Galletitas', 'Agua'],
  limp: ['Lavandina', 'Detergente', 'Jabón en polvo', 'Suavizante', 'Papel higiénico', 'Rollo de cocina', 'Esponjas', 'Limpiador de piso', 'Bolsas de residuos', 'Desodorante de ambiente', 'Jabón de tocador', 'Shampoo', 'Pasta dental', 'Trapo de piso', 'Guantes'],
};
const shopList = () => UI.lista || 'alim';
const shopItems = L => live('compras').filter(x => x.lista === L);
const itemSub = x => (+x.cant || 1) * (+x.precio || 0);
function shopTotals(L) {
  const it = shopItems(L), cart = it.filter(x => x.carrito), pend = it.filter(x => !x.carrito);
  return {
    it, cart, pend,
    tot: cart.reduce((a, x) => a + itemSub(x), 0),
    sinPrecio: cart.filter(x => !(+x.precio > 0)).length,
    falta: pend.reduce((a, x) => a + (+x.cant || 1) * (+x.antes || 0), 0),
    faltaConPrecio: pend.filter(x => +x.antes > 0).length,
  };
}
function shopCat(L) {
  const pref = (S.shopPrefs || {})[L], names = C().cats.map(c => c.name);
  if (pref && names.includes(pref.cat)) return pref.cat;
  const re = L === 'alim' ? /aliment|comida|super/i : /limpi/i;
  return names.find(n => re.test(n)) || (L === 'limp' ? names.find(n => /higiene/i.test(n)) : '') || names[0];
}
// presupuesto mensual de la categoría y cuánto se usó este mes (para ver si la compra entra)
function shopBudget(cat) {
  const b = live('presupuesto').filter(p => p.cat === cat).reduce((a, p) => a + monthlyBudget(p), 0);
  const [y, m] = curYM().split('-').map(Number);
  const used = movsOf(y, m).filter(x => x.cat === cat && !x.plan).reduce((a, x) => a + (+x.monto || 0), 0);
  return { b, used };
}

function viewSuper() {
  const L = shopList(), T = shopTotals(L), O = L === 'alim' ? 'limp' : 'alim', TO = shopTotals(O);
  const cat = shopCat(L), B = shopBudget(cat);
  let h = `<div class="seg two-seg shop-seg">${Object.entries(LISTAS).map(([k, n]) => {
      const t = shopTotals(k); return `<button class="${k === L ? 'on' : ''}" data-action="shop-list" data-l="${k}">${n}${t.it.length ? ` <small>${t.cart.length}/${t.it.length}</small>` : ''}</button>`; }).join('')}</div>`;
  h += `<section class="hero shop-hero">${heroWash(true, L === 'alim' ? 61 : 67)}
    <p class="label">En el carrito · ${LISTAS[L]}</p>
    <p class="big" id="shopTot">${money(T.tot)}</p>
    <p class="sub" id="shopSub">${shopSubTxt(T)}</p>
    ${B.b ? `<p class="proj" id="shopBud">${shopBudTxt(B, T.tot, cat)}</p>` : ''}
    ${TO.tot ? `<p class="proj">Con ${LISTAS[O].toLowerCase()} (${money(TO.tot)}): <b id="shopBoth">${money(T.tot + TO.tot)}</b> en total</p>` : ''}
    ${T.cart.length ? `<button class="btn shop-done" data-action="shop-finish">Terminar compra</button>` : ''}
  </section>`;
  h += `<form class="shop-add" id="shopAdd" autocomplete="off"><input class="input" id="shopNew" enterkeyhint="done" placeholder="Agregar a ${LISTAS[L].toLowerCase()}… (ej: 2 leche)"><button class="btn" type="submit" aria-label="Agregar">+</button></form>`;
  const have = new Set(T.it.map(x => x.nombre.toLowerCase()));
  const sugg = SHOP_SUGG[L].filter(n => !have.has(n.toLowerCase()));
  if (T.it.length < 5 && sugg.length) h += `<div class="chips shop-sugg">${sugg.slice(0, 8).map(n => `<button class="chip" data-action="shop-sugg" data-n="${esc(n)}">+ ${esc(n)}</button>`).join('')}</div>`;
  if (!T.it.length) return h + emptyArt(`La lista de ${LISTAS[L].toLowerCase()} está vacía`, 'Agregá lo que tienen que comprar. En el súper, anotá el precio de cada cosa que metés al carrito y arriba vas a ver el total.');
  const ord = (a, b) => (a.orden || 0) - (b.orden || 0) || a.nombre.localeCompare(b.nombre);
  if (T.pend.length) h += `<section class="card shop-card"><h3>Para comprar <span class="aside">${T.pend.length}</span></h3>${T.pend.sort(ord).map(shopRow).join('')}</section>`;
  if (T.cart.length) h += `<section class="card shop-card"><h3>En el carrito <span class="aside">${T.cart.length}</span></h3>${T.cart.sort(ord).map(shopRow).join('')}</section>`;
  h += `<button class="btn soft" data-action="shop-menu" style="margin-bottom:16px">Más opciones de la lista</button>`;
  return h;
}
function shopSubTxt(T) {
  const p = [`${T.cart.length} en el carrito`];
  if (T.pend.length) p.push(`faltan ${T.pend.length}`);
  if (T.sinPrecio) p.push(`${T.sinPrecio} sin precio`);
  let s = p.join(' · ');
  if (T.falta > 0) s += `<br>Lo que falta, a precios de la vez pasada: ~${money(T.falta)}`;
  return s;
}
function shopBudTxt(B, tot, cat) {
  const queda = B.b - B.used - tot;
  return `Presupuesto de ${esc(cat)}: ${money(B.b)} · ${queda >= 0 ? `con esta compra quedan <b>${money(queda)}</b>` : `<b class="neg">te pasás ${money(-queda)}</b>`}`;
}
function shopRow(x) {
  const sub = itemSub(x);
  return `<div class="shop-item ${x.carrito ? 'in' : ''}" data-id="${x.id}">
    <button class="shop-chk" data-action="shop-toggle" data-id="${x.id}" aria-label="${x.carrito ? 'Sacar del carrito' : 'Meter al carrito'}"><svg viewBox="0 0 24 24"><path d="M6 12.5l4 4 8-9"/></svg></button>
    <div class="shop-main">
      <div class="shop-name"><b>${esc(x.nombre)}</b><span class="shop-sub" data-sub="${x.id}">${sub ? money(sub) : ''}</span></div>
      <div class="shop-ctrl">
        <div class="qty"><button data-action="shop-qty" data-id="${x.id}" data-d="-1" aria-label="Uno menos">−</button><b>${nf.format(+x.cant || 1)}</b><button data-action="shop-qty" data-id="${x.id}" data-d="1" aria-label="Uno más">+</button></div>
        <label class="shop-price"><span>$</span><input inputmode="decimal" data-price="${x.id}" value="${+x.precio > 0 ? nf.format(x.precio) : ''}" placeholder="${+x.antes > 0 ? 'antes ' + nf.format(x.antes) : 'precio'}"></label>
        <button class="shop-del" data-action="shop-del" data-id="${x.id}" aria-label="Borrar">×</button>
      </div>
    </div></div>`;
}
// total en vivo mientras escriben el precio (sin redibujar la pantalla, para no perder el teclado)
function shopLive() {
  const L = shopList(), T = shopTotals(L), TO = shopTotals(L === 'alim' ? 'limp' : 'alim');
  const set = (id, v) => { const e = $('#' + id); if (e) e.innerHTML = v; };
  set('shopTot', money(T.tot)); set('shopSub', shopSubTxt(T));
  const cat = shopCat(L), B = shopBudget(cat); if (B.b) set('shopBud', shopBudTxt(B, T.tot, cat));
  set('shopBoth', money(T.tot + TO.tot));
  renderTopSafe();
}
function shopAdd(txt) {
  const L = shopList();
  for (const part of String(txt).split(/[,\n]/)) {
    let t = part.trim(); if (!t) continue;
    let cant = 1; const m = t.match(/^(\d+(?:[.,]\d+)?)\s*(?:x\s*)?(.+)$/i);
    if (m) { cant = parseFloat(m[1].replace(',', '.')) || 1; t = m[2].trim(); }
    t = t.charAt(0).toUpperCase() + t.slice(1);
    const old = shopItems(L).find(x => x.nombre.toLowerCase() === t.toLowerCase());
    if (old) { put('compras', { ...old, cant: old.carrito ? old.cant : cant }); continue; }
    const borrado = Object.values(S.compras).find(x => x.lista === L && x.deleted && x.nombre.toLowerCase() === t.toLowerCase());
    put('compras', { ...(borrado || {}), id: borrado ? borrado.id : uid(), lista: L, nombre: t, cant, precio: '', carrito: false, antes: borrado ? borrado.antes || '' : '', orden: Date.now(), deleted: false });
  }
}
document.addEventListener('submit', e => {
  if (e.target.id !== 'shopAdd') return;
  e.preventDefault();
  const i = $('#shopNew'); if (!i.value.trim()) return;
  shopAdd(i.value); render();
  const n = $('#shopNew'); if (n) n.focus();
});
document.addEventListener('input', e => {
  const id = e.target.dataset && e.target.dataset.price; if (!id) return;
  const r = S.compras[id]; if (!r) return;
  const v = parseMonto(e.target.value);
  r.precio = v > 0 ? v : '';
  if (v > 0) r.carrito = true;                    // anotar el precio = lo metiste al carrito
  const row = e.target.closest('.shop-item'); if (row) row.classList.toggle('in', !!r.carrito);
  const s = $(`[data-sub="${id}"]`); if (s) s.textContent = itemSub(r) ? money(itemSub(r)) : '';
  shopLive();
});
document.addEventListener('change', e => {
  const id = e.target.dataset && e.target.dataset.price; if (!id || !S.compras[id]) return;
  const r = S.compras[id], v = parseMonto(e.target.value);
  put('compras', { ...r, precio: v > 0 ? v : '' });
  if (v > 0) e.target.value = nf.format(v);
});

function shopFinish() {
  const L = shopList(), T = shopTotals(L), c = C();
  if (!T.cart.length) return;
  const pref = (S.shopPrefs || {})[L] || {};
  const st = { tipo: pref.tipo || 'C' };
  const cat = shopCat(L);
  openSheet(`<h2>Terminar compra</h2>
    <p class="note" style="margin-top:-6px">${T.cart.length} producto${T.cart.length > 1 ? 's' : ''} de ${LISTAS[L].toLowerCase()}${T.sinPrecio ? ` · <b>${T.sinPrecio} sin precio</b>` : ''}</p>
    <div class="field"><label>Total que pagaron</label><div class="amount-wrap"><span>$</span><input class="amount" id="fTot" inputmode="decimal" value="${nf.format(Math.round(T.tot * 100) / 100)}"></div>
      <p class="note" style="margin:6px 0 0">Si en la caja el total fue otro (descuentos, bolsas…), cambialo.</p></div>
    <div class="field"><div class="lbl">¿De quién es el gasto?</div><div class="seg tipo-seg" id="fTipo">
      <button data-t="C">Compartido</button>${people().map(p => `<button data-t="${p.id}">${esc(p.name)}</button>`).join('')}</div></div>
    <div class="field"><label>Categoría</label><select class="input" id="fCat">${c.cats.map(k => `<option ${k.name === cat ? 'selected' : ''}>${esc(k.name)}</option>`).join('')}</select></div>
    <div class="stack" style="margin-top:14px"><button class="btn" id="fSave">Cargar el gasto</button>
      <button class="btn soft" id="fOnly">Terminar sin cargar gasto</button></div>`, sh => {
    const paint = () => $$('#fTipo button', sh).forEach(b => b.classList.toggle('on', b.dataset.t === st.tipo));
    $('#fTipo', sh).onclick = e => { const b = e.target.closest('button'); if (b) { st.tipo = b.dataset.t; paint(); } };
    paint();
    const reset = () => {
      for (const x of T.cart) put('compras', { ...x, carrito: false, antes: +x.precio > 0 ? +x.precio : x.antes || '', precio: '' });
    };
    $('#fSave', sh).onclick = () => {
      const tot = parseMonto($('#fTot', sh).value);
      if (!(tot > 0)) return toast('Escribí el total');
      const catSel = $('#fCat', sh).value;
      (S.shopPrefs ||= {})[L] = { cat: catSel, tipo: st.tipo };
      const d = new Date(), f = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      put('movimientos', { id: uid(), fecha: f, concepto: `Súper – ${LISTAS[L]}`, cat: catSel, tipo: st.tipo, monto: tot, plan: false,
        nota: T.cart.map(x => `${+x.cant > 1 ? nf.format(x.cant) + ' ' : ''}${x.nombre}`).join(', ').slice(0, 300) });
      reset(); closeSheet(); render(); toast(`Gasto cargado: ${money(tot)}. La lista queda lista para la próxima`);
    };
    $('#fOnly', sh).onclick = () => { reset(); closeSheet(); render(); toast('Compra terminada'); };
  });
}
function shopMenu() {
  const L = shopList(), T = shopTotals(L);
  openSheet(`<h2>Lista de ${LISTAS[L].toLowerCase()}</h2>
    <div class="stack">
      <button class="btn soft" id="mUncheck" ${T.cart.length ? '' : 'disabled'}>Sacar todo del carrito</button>
      <button class="btn soft" id="mShare" ${T.it.length ? '' : 'disabled'}>Compartir la lista por WhatsApp</button>
      <button class="btn danger" id="mClear" ${T.it.length ? '' : 'disabled'}>Borrar toda la lista</button>
      <button class="btn soft" data-action="close-sheet">Cerrar</button></div>`, sh => {
    $('#mUncheck', sh).onclick = () => { T.cart.forEach(x => put('compras', { ...x, carrito: false })); closeSheet(); render(); };
    $('#mShare', sh).onclick = () => {
      const txt = `🛒 ${LISTAS[L]}\n` + T.it.map(x => `${x.carrito ? '✅' : '▫️'} ${+x.cant > 1 ? nf.format(x.cant) + ' ' : ''}${x.nombre}${+x.precio > 0 ? ' — ' + money(itemSub(x)) : ''}`).join('\n') + (T.tot ? `\nTotal en el carrito: ${money(T.tot)}` : '');
      if (window.AndroidBridge && AndroidBridge.shareText) AndroidBridge.shareText(txt); else if (navigator.clipboard) navigator.clipboard.writeText(txt).then(() => toast('Lista copiada'));
    };
    $('#mClear', sh).onclick = () => confirmDlg(`¿Borrar la lista de ${LISTAS[L].toLowerCase()}?`, 'Se borra para los dos.', 'Sí, borrar', () => { T.it.forEach(x => put('compras', { ...x, deleted: true })); render(); toast('Lista borrada'); });
  });
}

/* ---------------- render ---------------- */
function render() {
  renderTop();
  const v = $('#view');
  v.innerHTML = (UI.tab === 'mes' ? trialBanner() : '') + { mes: viewMes, gastos: viewGastos, super: viewSuper, ahorro: viewAhorro, anio: viewAnio, ajustes: viewAjustes }[UI.tab]();
  $$('.tab').forEach(b => b.classList.toggle('on', b.dataset.tab === UI.tab));
  $('.fab').classList.toggle('hide', UI.tab === 'ajustes' || UI.tab === 'super');
  syncReminder();
}

const ICON = {
  prev: '<svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg>',
  next: '<svg viewBox="0 0 24 24"><path d="M9 5l7 7-7 7"/></svg>',
  sync: '<svg viewBox="0 0 24 24"><path d="M20 11a8 8 0 0 0-14.3-4.9M4 5v4h4M4 13a8 8 0 0 0 14.3 4.9M20 19v-4h-4"/></svg>',
  edit: '<svg viewBox="0 0 24 24"><path d="M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4"/></svg>',
};

function renderTop() {
  const t = $('#top'); const st = syncOn() ? (S.sync.status || 'pending') : 'off';
  const dotEl = `<span class="sync-dot ${st}"></span>`;
  if (UI.tab === 'mes' || UI.tab === 'gastos') {
    const fut = isFuture(UI.y, UI.m);
    t.innerHTML = `<button class="round-btn" data-action="month" data-d="-1" aria-label="Mes anterior">${ICON.prev}</button>
      <button class="title month-pick" data-action="month-menu" aria-label="Elegir mes">
        <span>${MESES[UI.m - 1]}<svg viewBox="0 0 24 24"><path d="M6 9l6 6 6-6"/></svg></span>
        <small>${UI.y}${fut ? ' · planificación' : ym(UI.y, UI.m) === curYM() ? ' · este mes' : ''}</small></button>
      <button class="round-btn" data-action="month" data-d="1" aria-label="Mes siguiente">${ICON.next}</button>${dotEl}`;
  } else if (UI.tab === 'anio') {
    t.innerHTML = `<button class="round-btn" data-action="year" data-d="-1" aria-label="Año anterior">${ICON.prev}</button>
      <div class="title">${UI.year}<small>Resumen anual</small></div>
      <button class="round-btn" data-action="year" data-d="1" aria-label="Año siguiente">${ICON.next}</button>${dotEl}`;
  } else if (UI.tab === 'super') {
    const T = shopTotals(shopList());
    t.innerHTML = `<div class="round-btn" style="visibility:hidden"></div><div class="title">Lista de compras<small>${T.cart.length ? `Carrito: <b class="shop-top">${money(T.tot)}</b>` : LISTAS[shopList()]}</small></div>
      <button class="round-btn" data-action="shop-menu" aria-label="Opciones de la lista"><svg viewBox="0 0 24 24"><circle cx="6" cy="12" r="1.3"/><circle cx="12" cy="12" r="1.3"/><circle cx="18" cy="12" r="1.3"/></svg></button>${dotEl}`;
  } else if (UI.tab === 'ahorro') {
    t.innerHTML = `<div class="round-btn" style="visibility:hidden"></div><div class="title">Ahorro<small>Proyección</small></div>
      <button class="round-btn" data-action="sav-settings" aria-label="Meta de ahorro">${ICON.edit}</button>${dotEl}`;
  } else {
    t.innerHTML = `<div class="round-btn" style="visibility:hidden"></div><div class="title">Ajustes<small>Hogar</small></div>
      <button class="round-btn" data-action="sync-now" aria-label="Sincronizar">${ICON.sync}</button>${dotEl}`;
  }
}

function heroWash(positive, seed) {
  const cols = positive ? ['#9FC3A8', '#A9BEDD', '#E9D29A'] : ['#E7A893', '#E3B9C9', '#E9D29A'];
  return `<svg class="wash" viewBox="0 0 400 300" preserveAspectRatio="none" aria-hidden="true">
    <path d="${blob(330, 40, 150, 95, seed + 1)}" fill="${cols[0]}" fill-opacity=".55" filter="url(#wash)"/>
    <path d="${blob(395, 190, 115, 105, seed + 2)}" fill="${cols[1]}" fill-opacity=".5" filter="url(#wash)"/>
    <path d="${blob(250, -20, 80, 55, seed + 3)}" fill="${cols[2]}" fill-opacity=".55" filter="url(#wash)"/>
  </svg>`;
}

// barra de acuarela: tramo pagado (sólido) + tramo previsto (claro)
function bar(frac, color, seed, fracPlan = 0) {
  const W = 296, w = Math.max(0, Math.min(1, frac)) * W;
  const wp = Math.max(0, Math.min(1, frac + fracPlan)) * W;
  return `<svg class="bar" viewBox="0 0 300 14" preserveAspectRatio="none" aria-hidden="true">
    <rect x="2" y="3" width="${W}" height="8" rx="4" fill="#EFE7DA"/>
    ${wp > w + .5 ? `<rect x="2" y="2" width="${wp.toFixed(1)}" height="10" rx="5" fill="${color}" fill-opacity=".3" filter="url(#wash-sm)"/>` : ''}
    ${w > 0 ? `<rect x="2" y="2" width="${w.toFixed(1)}" height="10" rx="5" fill="${color}" fill-opacity=".8" filter="url(#wash-sm)"/>` : ''}
  </svg>`;
}

// barra de reparto de ingresos: un tramo por persona, del ancho de su %
function splitBar(inc) {
  const W = 330; let x = 5, out = '';
  for (const id of inc.ids) {
    const w = Math.max(0, Math.min(1, inc.p[id] || 0)) * W;
    if (w > 1) out += `<rect x="${x.toFixed(1)}" y="4" width="${w.toFixed(1)}" height="26" rx="13" fill="${pcol(id).c}" fill-opacity=".75" filter="url(#wash-sm)"/>`;
    x += w;
  }
  return `<svg class="splitbar" viewBox="0 0 340 34" preserveAspectRatio="none" aria-hidden="true">${out}</svg>`;
}

function incomeCard(s) {
  const r = S.ingresos[ym(UI.y, UI.m)] || {}, i = s.inc;
  const isBase = i.ids.every(id => !isNum(r['s' + id]) && !(+r['x' + id]));
  const bad = i.ids.find(id => salaryLooksWrong(i.t[id]));
  const badBase = bad && !isNum(r['s' + bad]);
  return `<section class="card">
    <h3>Ingresos del mes <span class="aside">${isBase ? 'sueldo base' : 'cargados'}</span></h3>
    ${splitBar(i)}
    ${i.ids.map(id => `<div class="inc-row">${pdot(id)}
      <div class="txt"><b>${esc(pName(id))}</b><span>${money(i.t[id])}${+r['x' + id] ? ` · incluye extra ${money(r['x' + id])}` : ''}${isNum(r['s' + id]) || isBase ? '' : ' · sueldo base'}</span></div>
      <div class="inc-pct p${id}">${pct1(i.p[id])}</div></div>`).join('')}
    <div class="inc-total"><span>Total del hogar</span><b>${money(i.tot)}</b></div>
    <p class="inc-sum">${i.ids.map(id => money(i.t[id])).join(' + ')} = ${money(i.tot)}${isBase ? ' · sueldos base' : ''}</p>
    ${bad ? `<p class="note warn" style="margin:8px 0 0">El sueldo ${badBase ? 'base ' : ''}de ${esc(pName(bad))} es ${money(i.t[bad])}: parece mal cargado. Corregilo en ${badBase ? 'Ajustes › Personas y sueldos' : '"Cargar ingresos"'}.</p>` : ''}
    <p class="split" style="margin:12px 0 14px">Cada gasto compartido se reparte ${listY(i.ids.map(id => `<b>${pct1(i.p[id])}</b> ${esc(pName(id))}`))}.
</p>
    <button class="btn soft" data-action="set-income">Cargar ingresos de ${MESES[UI.m - 1]}</button>
  </section>`;
}

// Todos los gastos compartidos del mes juntos: se suman y se reparten según el % de ingreso de cada uno
function sharedCard(y, m) {
  const c = C(), i = income(y, m);
  const all = movsOf(y, m), L = all.filter(x => x.tipo === 'C');
  // compartidos del presupuesto que todavía no se cargaron este mes (ni pagados ni previstos)
  const pend = live('presupuesto').filter(p => p.tipo === 'C' && !all.some(x => x.concepto === p.concepto && x.tipo === p.tipo));
  const groups = {};
  const add = (name, cat, v, kind, id) => {
    const k = String(name || 'Sin nombre').trim().toLowerCase();
    const g = groups[k] ||= { name: String(name || 'Sin nombre').trim(), cat, tot: 0, paid: 0, plan: 0, pres: 0, n: 0, ids: [] };
    g.tot += v; g[kind] += v; if (id) { g.n++; g.ids.push(id); }
  };
  for (const x of L) add(x.concepto, x.cat, +x.monto || 0, x.plan ? 'plan' : 'paid', x.id);
  for (const p of pend) add(p.concepto, p.cat, monthlyBudget(p), 'pres');
  const G = Object.values(groups).sort((a, b) => b.tot - a.tot);
  if (!G.length) return `<section class="card shared"><h3>Gastos compartidos</h3>
    <p class="note" style="margin:0">Todavía no hay gastos compartidos en ${MESES[m - 1].toLowerCase()}. Al cargar un gasto elegí <b>Compartido</b> y acá van a ver cuánto paga cada uno.</p></section>`;
  const tot = G.reduce((a, g) => a + g.tot, 0), paid = G.reduce((a, g) => a + g.paid, 0), planT = G.reduce((a, g) => a + g.plan, 0), pres = G.reduce((a, g) => a + g.pres, 0);
  const parts = [paid && `${money(paid)} pagado`, planT && `${money(planT)} previsto`, pres && `${money(pres)} del presupuesto sin cargar`].filter(Boolean);
  const share = Object.fromEntries(i.ids.map(id => [id, tot * i.p[id]]));
  const showAll = UI.shAll || G.length <= 8, vis = showAll ? G : G.slice(0, 7);
  let h = `<section class="card shared">
    <h3>Gastos compartidos <span class="aside">${G.length} concepto${G.length > 1 ? 's' : ''}</span></h3>
    <div class="sh-total"><span>Total compartido</span><b>${money(tot)}</b></div>
    ${parts.length > 1 || !paid ? `<p class="sh-sub">${parts.join(' + ')}</p>` : ''}
    <div class="sh-who">
      ${i.ids.map(id => `<div class="sh-p p${id}">${pdot(id)}<span>Paga ${esc(pName(id))}</span><b>${money(share[id])}</b><small>${pct1(i.p[id])} del total</small></div>`).join('')}
    </div>
    <p class="sh-sum">${i.ids.map(id => money(share[id])).join(' + ')} = ${money(tot)}</p>
    <div class="sh-scroll"><table class="sh-list"><tr><th>Gasto</th><th>Total</th>${i.ids.map(id => `<th>${esc(pName(id))}</th>`).join('')}</tr>
    ${vis.map(g => `<tr ${g.n === 1 ? `data-action="edit-gasto" data-id="${g.ids[0]}"` : ''}><td><span class="sh-dot" style="background:${catColor(g.cat)}"></span>${esc(g.name)}${g.n > 1 ? ` <em>×${g.n}</em>` : ''}${g.plan ? ' <span class="tag prev">Previsto</span>' : ''}${g.pres && !g.n ? ' <span class="tag pres">Sin cargar</span>' : ''}</td>
      <td>${nf.format(Math.round(g.tot))}</td>${i.ids.map(id => `<td>${nf.format(Math.round(g.tot * i.p[id]))}</td>`).join('')}</tr>`).join('')}
    ${showAll ? '' : `<tr class="more"><td colspan="${2 + i.ids.length}"><button class="lock-link" data-action="sh-all">Ver los ${G.length} gastos</button></td></tr>`}
    <tr class="tot"><td>Total</td><td>${nf.format(Math.round(tot))}</td>${i.ids.map(id => `<td>${nf.format(Math.round(share[id]))}</td>`).join('')}</tr>
    </table></div>
  </section>`;
  return h;
}

function viewMes() {
  const s = summary(UI.y, UI.m), c = C(), pl = s.pl, fut = isFuture(UI.y, UI.m);
  // mes futuro sin crear: invitación a planificarlo
  if (fut && !s.created && !s.any) {
    return emptyArt(`${MESES[UI.m - 1]} todavía no está planificado`,
      'Cargá los ingresos esperados y sumá los gastos fijos como previstos para ver cuánto les va a quedar.') +
      `<button class="btn" data-action="plan-month" data-y="${UI.y}" data-m="${UI.m}" style="margin-top:8px">Planificar ${MESES[UI.m - 1]} ${UI.y}</button>`;
  }
  const proj = pl.n > 0;
  const LP = proj ? s.pj.liP : s.liP, LT = proj ? s.pj.li : s.li;
  const pos = LT >= 0;
  let sub;
  if (proj) sub = `${s.n ? `${s.n} pagado${s.n > 1 ? 's' : ''} · ` : ''}${pl.n} previsto${pl.n > 1 ? 's' : ''} por ${money(pl.eg)} · ${pctTxt(s.inc.tot ? s.pj.eg / s.inc.tot : 0)} del ingreso`;
  else if (s.n) sub = `${s.n} gasto${s.n > 1 ? 's' : ''} pagado${s.n > 1 ? 's' : ''} · ${pctTxt(s.inc.tot ? s.eg / s.inc.tot : 0)} del ingreso usado`;
  else sub = 'Todavía no hay gastos este mes';
  let h = `<section class="hero">${heroWash(pos, UI.y * 12 + UI.m)}
    <p class="label">${proj ? 'Dinero libre proyectado' : 'Dinero libre del hogar'}</p>
    <p class="big ${pos ? '' : 'neg'}">${money(LT)}</p>
    <p class="sub">${sub}</p>
    ${proj && s.n ? `<p class="proj">Libre hoy, con lo ya pagado: <b class="${s.li < 0 ? 'neg' : ''}">${money(s.li)}</b></p>` : ''}
    <div class="people ${s.ids.length > 2 ? 'many' : ''}">
      ${s.ids.map(id => `<div class="person"><div class="who">${pdot(id)}${esc(pName(id))}</div><div class="val ${LP[id] < 0 ? 'neg' : ''}">${money(LP[id])}</div></div>`).join('')}
    </div></section>`;

  if (!syncOn()) {
    const oName = othersTxt();
    h += `<section class="card connect">${dot('#5FA8A6', 'lg', 35)}<div><h3 style="margin-bottom:4px">Conectá con ${esc(oName)}</h3>
      <p class="note" style="margin:0 0 12px">Así lo que carga cada uno aparece en el celular de los demás.</p>
      <button class="btn sm" data-action="set-sync">Conectar</button></div></section>`;
  }
  h += incomeCard(s);
  h += sharedCard(UI.y, UI.m);

  const nm = v => (v < 0 ? '-' : '') + nf.format(Math.abs(Math.round(v || 0)));
  const td = v => `<td class="${v < 0 ? 'neg' : ''}">${nm(v)}</td>`;
  const row = (lbl, o, t, cls = '') => `<tr class="${cls}"><td>${lbl}</td>${s.ids.map(id => td(o[id] || 0)).join('')}${td(t)}</tr>`;
  h += `<section class="card"><h3>Balance <span class="aside">en $</span></h3>
    <div class="sh-scroll"><table class="balance"><tr><th></th>${s.ids.map(id => `<th>${esc(pName(id))}</th>`).join('')}<th>Total</th></tr>
    ${row('Ingresos', s.inc.t, s.inc.tot)}
    ${row('Compartidos', s.sh, s.shT)}
    ${row('Personales', s.pe, s.peT)}
    ${row('Pagado', s.egP, s.eg, 'total')}
    ${row('Libre hoy', s.liP, s.li, 'total')}
    ${proj ? row('Previsto', pl.egP, pl.eg, 'plan') + row('Libre proyectado', s.pj.liP, s.pj.li, 'total') : ''}
    </table></div></section>`;

  // Por categoría (pagado + previsto)
  const real = {}, plan = {}, prev = {};
  movsOf(UI.y, UI.m).forEach(x => { const o = x.plan ? prev : real; o[x.cat] = (o[x.cat] || 0) + (+x.monto || 0); });
  live('presupuesto').forEach(p => plan[p.cat] = (plan[p.cat] || 0) + monthlyBudget(p));
  const cats = c.cats.filter(k => real[k.name] || plan[k.name] || prev[k.name]);
  h += `<section class="card"><h3>Por categoría <span class="aside">${proj ? 'pagado + previsto' : 'real'} / presupuesto</span></h3>`;
  if (!cats.length) h += `<p class="note">Cargá el presupuesto en Ajustes para ver cuánto queda en cada categoría.</p>`;
  cats.forEach((k, i) => {
    const r = real[k.name] || 0, pv = prev[k.name] || 0, p = plan[k.name] || 0, tot = r + pv, over = p ? tot > p + .5 : tot > 0;
    h += `<div class="cat-row"><div class="cat-head">${dot(k.color, '', hash(k.name))}<span class="name">${esc(k.name)}</span>
      <span class="amt">${money(tot)}</span><span class="of">/ ${p ? money(p) : '—'}</span></div>
      ${bar(p ? r / p : (r ? 1 : 0), over ? '#D2694F' : k.color, i, p ? pv / p : (pv && !r ? 1 : 0))}
      ${pv ? `<div class="cat-note">${money(pv)} previsto${r ? `, ${money(r)} pagado` : ''}</div>` : ''}
      ${p && tot && !pv ? `<div class="cat-note ${over ? 'over' : ''}">${over ? `Te pasaste ${money(tot - p)}` : `Quedan ${money(p - tot)}`}</div>` : ''}
      ${!p && tot ? `<div class="cat-note over">Sin presupuesto</div>` : ''}</div>`;
  });
  h += `</section>`;

  // Pagos fijos y previstos
  const L = movsOf(UI.y, UI.m), planned = L.filter(x => x.plan), paid = L.filter(x => !x.plan);
  const P = live('presupuesto').sort((a, b) => (a.tipo > b.tipo) - (a.tipo < b.tipo) || a.concepto.localeCompare(b.concepto));
  const match = (x, p) => x.concepto === p.concepto && x.tipo === p.tipo;
  const pendBudget = (fut && !s.created) ? [] : P.filter(p => !paid.some(x => match(x, p)) && !planned.some(x => match(x, p)));
  const donePaid = paid.filter(x => P.some(p => match(x, p)) || x.fromPlan);
  const total = planned.length + pendBudget.length + donePaid.length;
  if (total) {
    const pendAmt = planned.reduce((a, x) => a + (+x.monto || 0), 0) + pendBudget.filter(p => +p.freq <= 1).reduce((a, p) => a + (+p.monto || 0), 0);
    h += `<section class="card"><h3>Pagos del mes <span class="aside">${donePaid.length} de ${total} pagados</span></h3>
      ${pendAmt ? `<p class="note" style="margin:-6px 0 8px">Falta pagar ${money(pendAmt)}</p>` : ''}`;
    planned.sort((a, b) => a.fecha.localeCompare(b.fecha) || a.concepto.localeCompare(b.concepto)).forEach(x => {
      h += `<div class="fixed">${dot(catColor(x.cat), '', hash(x.id))}<button class="txt" data-action="edit-gasto" data-id="${x.id}" style="text-align:left"><b>${esc(x.concepto)}</b>
        <span><span class="tag prev">Previsto</span> ${esc(nameOf(x.tipo))} · ${money(x.monto)}</span></button>
        <button class="btn sm" data-action="pay-plan" data-id="${x.id}">Pagar</button></div>`;
    });
    pendBudget.forEach(p => {
      h += `<div class="fixed">${dot(catColor(p.cat), '', hash(p.id))}<div class="txt"><b>${esc(p.concepto)}</b>
        <span>${esc(nameOf(p.tipo))} · ${money(p.monto)}${+p.freq > 1 ? ` · cada ${p.freq} meses` : ''}</span></div>
        <button class="btn sm" data-action="pay" data-id="${p.id}">Pagar</button></div>`;
    });
    donePaid.forEach(x => {
      h += `<button class="fixed done" style="width:100%;text-align:left" data-action="edit-gasto" data-id="${x.id}"><svg class="check" viewBox="0 0 30 30"><path d="${blob(15, 15, 12, 12, hash(x.id), 7, .08)}" fill="#7FA88B" fill-opacity=".75" filter="url(#wash-dot)"/><path d="M9.5 15.5l4 4 7-8" fill="none" stroke="#fff" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>
        <div class="txt"><b>${esc(x.concepto)}</b><span>${esc(tipoLabel(x.tipo))} · ${money(x.monto)}</span>${x.por ? `<div class="by-line">${byPill(x)}</div>` : ''}</div></button>`;
    });
    h += `</section>`;
  }
  const recent = live('movimientos').filter(x => x.por && x.creado_en).sort((a, b) => b.creado_en - a.creado_en).slice(0, 4);
  if (recent.length) {
    h += `<section class="card"><h3>Últimos cargados <span class="aside">${esc(listY(people().map(p => p.name)))}</span></h3>`;
    recent.forEach(x => {
      h += `<button class="fixed" style="width:100%;text-align:left" data-action="edit-gasto" data-id="${x.id}">${dot(catColor(x.cat), '', hash(x.id))}
        <div class="txt"><b>${esc(x.concepto)}</b><div class="by-line">${byPill(x, true)}</div></div>
        <div class="amt" style="font-weight:800">${money(x.monto)}</div></button>`;
    });
    h += `</section>`;
  }
  h += `<button class="btn soft" data-action="month-menu" style="margin-bottom:16px">Elegir otro mes o planificar</button>`;
  return h;
}

function emptyArt(title, text) {
  return `<div class="empty"><svg viewBox="0 0 150 110" aria-hidden="true">
    <path d="${blob(62, 58, 46, 36, 21)}" fill="#A9BEDD" fill-opacity=".55" filter="url(#wash)"/>
    <path d="${blob(95, 50, 34, 30, 22)}" fill="#E9D29A" fill-opacity=".55" filter="url(#wash)"/>
    <path d="${blob(80, 74, 26, 20, 23)}" fill="#E3B9C9" fill-opacity=".5" filter="url(#wash)"/></svg>
    <b>${title}</b>${text}</div>`;
}

function viewGastos() {
  const c = C();
  let L = movsOf(UI.y, UI.m);
  const F = UI.filter;
  if (F === 'P') L = L.filter(x => x.plan);
  else if (F.startsWith('by')) L = L.filter(x => x.por === F.slice(2));
  else if (F !== 'all') L = L.filter(x => x.tipo === F);
  L.sort((a, b) => b.fecha.localeCompare(a.fecha) || (b.updatedAt - a.updatedAt));
  const tot = L.reduce((a, x) => a + (+x.monto || 0), 0), totPlan = L.filter(x => x.plan).reduce((a, x) => a + (+x.monto || 0), 0);
  const chip = (k, lbl) => `<button class="chip ${F === k ? 'on' : ''}" data-action="filter" data-f="${k}">${lbl}</button>`;
  let h = `<div class="filters">${chip('all', 'Todos')}${chip('C', 'Compartidos')}${people().map(p => chip(p.id, 'De ' + esc(p.name))).join('')}${chip('P', 'Previstos')}${people().map(p => chip('by' + p.id, 'Cargó ' + esc(p.name))).join('')}</div>`;
  if (!L.length) return h + emptyArt('Sin gastos', 'Tocá el botón + para cargar el primero.');
  h += `<div class="card" style="padding:16px 20px"><div class="cat-head"><span class="name" style="color:var(--ink-2)">Total ${F === 'all' ? 'del mes' : 'filtrado'}</span><span class="amt" style="font-family:Fraunces,serif;font-size:22px">${money(tot)}</span></div>${totPlan && F !== 'P' ? `<div class="cat-note" style="margin-top:6px">${money(tot - totPlan)} pagado · ${money(totPlan)} previsto</div>` : ''}</div>`;
  let day = '';
  for (const x of L) {
    if (x.fecha !== day) {
      day = x.fecha; const d = new Date(day + 'T12:00:00');
      h += `<div class="day">${d.toLocaleDateString('es-AR', { weekday: 'long', day: 'numeric', month: 'long' })}</div>`;
    }
    const sp = split(x);
    h += `<button class="item ${x.plan ? 'planned' : ''}" data-action="edit-gasto" data-id="${x.id}">${dot(catColor(x.cat), 'lg', hash(x.id))}
      <div class="txt"><b>${esc(x.concepto || x.cat)}</b><span>${x.plan ? '<span class="tag prev">Previsto</span> ' : ''}<span class="tag" style="background:${colorOfTipo(x.tipo)}">${esc(tipoLabel(x.tipo))}</span> ${esc(x.cat)}</span>
        <div class="by-line">${byPill(x, true)}</div></div>
      <div class="amt">${money(x.monto)}${x.tipo === 'C' ? `<small>${Object.values(sp).map(v => money(v)).join(' · ')}</small>` : ''}</div></button>`;
  }
  return h;
}

function viewAnio() {
  const Y = UI.year, months = [];
  for (let m = 1; m <= 12; m++) { const s = summary(Y, m); months.push(s.any ? s : null); }
  const act = months.filter(Boolean);
  if (!act.length) return emptyArt(`Sin datos en ${Y}`, 'Cuando carguen o planifiquen gastos, acá van a ver todo el año.') +
    `<button class="btn soft" data-action="month-menu">Elegir o planificar un mes</button>`;
  const max = Math.max(...act.map(s => Math.max(s.inc.tot, s.pj.eg)));
  const W = 340, H = 190, bw = 9.5, base = 165;
  let bars = '';
  months.forEach((s, i) => {
    const x = 14 + i * 27;
    if (s) {
      const hi = s.inc.tot / max * 145, he = s.eg / max * 145, hp = s.pl.eg / max * 145;
      const col = s.pj.eg > s.inc.tot ? '#D9785F' : '#4F6D9A';
      bars += `<rect x="${x}" y="${base - hi}" width="${bw}" height="${hi}" rx="4" fill="#A9BEDD" fill-opacity=".85" filter="url(#wash-sm)"/>`;
      if (hp > .5) bars += `<rect x="${x + bw + 1.5}" y="${base - he - hp}" width="${bw}" height="${he + hp}" rx="4" fill="${col}" fill-opacity=".3" filter="url(#wash-sm)"/>`;
      if (he > .5) bars += `<rect x="${x + bw + 1.5}" y="${base - he}" width="${bw}" height="${he}" rx="4" fill="${col}" fill-opacity=".85" filter="url(#wash-sm)"/>`;
    }
    bars += `<text x="${x + bw}" y="${base + 17}" text-anchor="middle" font-size="10.5" font-weight="700" fill="#8C8F98" font-family="Nunito">${MESES[i].slice(0, 3)}</text>`;
  });
  const T = act.reduce((a, s) => ({ inc: a.inc + s.inc.tot, eg: a.eg + s.pj.eg, li: a.li + s.pj.li, pl: a.pl + s.pl.eg }), { inc: 0, eg: 0, li: 0, pl: 0 });
  let h = `<section class="card"><h3>Ingresos y egresos</h3>
    <svg class="chart" viewBox="0 0 ${W} ${H}"><line x1="8" x2="${W - 6}" y1="${base}" y2="${base}" stroke="#E8DFD0" stroke-width="1.5"/>${bars}</svg>
    <div class="legend"><span><i style="background:#A9BEDD"></i>Ingresos</span><span><i style="background:#4F6D9A"></i>Pagado</span><span><i style="background:#4F6D9A;opacity:.3"></i>Previsto</span><span><i style="background:#D9785F"></i>Déficit</span></div></section>
    <section class="card"><h3>Total ${Y} <span class="aside">${act.length} mes${act.length > 1 ? 'es' : ''}${T.pl ? ' · con previstos' : ''}</span></h3>
    <div class="kpis">
      <div class="kpi"><span>Ingresos</span><b>${money(T.inc)}</b></div>
      <div class="kpi"><span>Egresos</span><b>${money(T.eg)}</b></div>
      <div class="kpi"><span>Libre</span><b class="${T.li < 0 ? 'neg' : ''}">${money(T.li)}</b></div>
      <div class="kpi"><span>Ahorro</span><b class="${T.li < 0 ? 'neg' : ''}">${pctTxt(T.inc ? T.li / T.inc : 0)}</b></div>
      <div class="kpi"><span>Promedio libre</span><b class="${T.li < 0 ? 'neg' : ''}">${money(T.li / act.length)}</b></div>
      <div class="kpi"><span>Promedio gasto</span><b>${money(T.eg / act.length)}</b></div>
    </div>${T.pl ? `<p class="note" style="margin:12px 0 0">Incluye ${money(T.pl)} en gastos previstos todavía no pagados.</p>` : ''}</section>
    <section class="card"><h3>Mes a mes</h3>`;
  months.forEach((s, i) => {
    if (!s) return;
    const pr = s.pl.n > 0;
    h += `<button class="fixed" style="width:100%;text-align:left" data-action="goto-month" data-m="${i + 1}">${dot(s.pj.li < 0 ? '#D9785F' : '#7FA88B', '', i + 7)}
      <div class="txt"><b>${MESES[i]}${pr ? ' <span class="tag prev">Proyectado</span>' : ''}</b><span>${pr ? 'Previsto' : 'Gastaron'} ${money(s.pj.eg)} de ${money(s.inc.tot)}</span></div>
      <div class="amt" style="font-weight:800;${s.pj.li < 0 ? 'color:#B04A33' : ''}">${money(s.pj.li)}</div></button>`;
  });
  return h + `</section>`;
}

/* ---------------- menú de meses ---------------- */
function nextToPlan() {
  // el mes siguiente al último mes con datos o creado (nunca antes del mes que viene)
  let best = ym(now.getFullYear(), now.getMonth() + 1);
  for (const k of Object.keys(S.ingresos)) if (S.ingresos[k].creado && k > best) best = k;
  for (const x of live('movimientos')) if (x.fecha && x.fecha.slice(0, 7) > best) best = x.fecha.slice(0, 7);
  let [y, m] = best.split('-').map(Number);
  m++; if (m > 12) { m = 1; y++; }
  return [y, m];
}

function monthMenu(year) {
  const Y = year || UI.y, cur = curYM();
  const [ny, nm] = nextToPlan();
  let tiles = '';
  for (let m = 1; m <= 12; m++) {
    const s = summary(Y, m), k = ym(Y, m), sel = Y === UI.y && m === UI.m;
    let st = '', color = '#E8DFD0', cls = '';
    if (s.n) { st = money(s.pj.li); color = s.pj.li < 0 ? '#D9785F' : '#7FA88B'; cls = s.pj.li < 0 ? 'neg' : ''; }
    else if (s.pl.n) { st = 'Planificado'; color = '#E3B55B'; }
    else if (s.created) { st = 'Creado'; color = '#A9BEDD'; }
    else st = k > cur ? 'Sin planificar' : '—';
    tiles += `<button class="mtile ${sel ? 'on' : ''} ${k === cur ? 'now' : ''}" data-action="pick-month" data-y="${Y}" data-m="${m}">
      ${dot(color, '', m * 7 + Y)}<b>${MESES[m - 1]}</b><span class="${cls}">${k === cur ? 'Este mes · ' : ''}${st}</span></button>`;
  }
  openSheet(`<div class="menu-head"><button class="round-btn" data-action="menu-year" data-y="${Y - 1}" aria-label="Año anterior">${ICON.prev}</button>
      <h2>${Y}</h2><button class="round-btn" data-action="menu-year" data-y="${Y + 1}" aria-label="Año siguiente">${ICON.next}</button></div>
    <div class="mgrid">${tiles}</div>
    <button class="btn" data-action="plan-month" data-y="${ny}" data-m="${nm}" style="margin-top:16px">Planificar ${MESES[nm - 1]} ${ny}</button>
    <p class="note" style="text-align:center;margin:12px 4px 0">Planificar un mes crea sus ingresos y suma los gastos fijos como <b>previstos</b>, para anticipar cuánto les va a quedar.</p>`);
}

function planMonth(y, m) {
  const k = ym(y, m), r = S.ingresos[k];
  // ingresos sugeridos: los del último mes cargado anterior a éste
  let prev = null;
  for (const key of Object.keys(S.ingresos).sort()) if (key < k && Object.keys(S.ingresos[key]).some(f => /^s\d+$/.test(f) && isNum(S.ingresos[key][f]))) prev = S.ingresos[key];
  const hasPlan = movsOf(y, m).some(x => x.plan);
  const fixed = live('presupuesto').filter(p => +p.freq <= 1);
  incomeForm(y, m, {
    title: `Planificar ${MESES[m - 1]} ${y}`,
    seed: r || (prev ? Object.fromEntries(Object.entries(prev).filter(([f]) => /^s\d+$/.test(f))) : null),
    addFixed: hasPlan ? null : { n: fixed.length, total: fixed.reduce((a, p) => a + (+p.monto || 0), 0) },
    saveLabel: hasPlan || (r && r.creado) ? 'Guardar' : 'Crear mes',
    onSave: (addFixed) => {
      if (addFixed) {
        fixed.forEach(p => {
          const id = `plan-${k}-${p.id}`;
          if (S.movimientos[id] && !S.movimientos[id].deleted) return;
          put('movimientos', { id, fecha: `${k}-01`, concepto: p.concepto, cat: p.cat, tipo: p.tipo, monto: p.monto, nota: '', plan: true });
        });
      }
      UI.y = y; UI.m = m; UI.tab = 'mes'; render(); window.scrollTo(0, 0);
      toast(addFixed ? `${MESES[m - 1]} planificado con ${fixed.length} gastos previstos` : 'Mes guardado');
    },
  });
}

/* ---------------- ahorro: proyección ---------------- */
// Ahorro de cada mes = lo que le queda libre a cada uno.
//  - meses con gastos cargados o planificados: dinero libre proyectado (pagado + previsto)
//  - meses sin datos: estimado con el presupuesto (o con el promedio real de gastos)
function avgRealSpend() {
  const out = { n: 0, eg: {} };
  for (const k of new Set(live('movimientos').filter(x => !x.plan && x.fecha && x.fecha.slice(0, 7) <= curYM()).map(x => x.fecha.slice(0, 7)))) {
    const [y, m] = k.split('-').map(Number), s = summary(y, m);
    out.n++; for (const id in s.egP) out.eg[id] = (out.eg[id] || 0) + s.egP[id];
  }
  if (out.n) for (const id in out.eg) out.eg[id] /= out.n;
  return out;
}
// lo que cada uno ya tenía ahorrado al empezar
const ahorroIni = id => { const c = C(), o = c.ahorroIni || {}; return +(id in o ? o[id] : id === '1' ? c.ahorro1 : id === '2' ? c.ahorro2 : 0) || 0; };
const ahorroIniAll = () => allPeople().reduce((a, p) => a + ahorroIni(p.id), 0);

function savingsProjection(months, basis) {
  const c = C(), rows = [], avg = basis === 'avg' ? avgRealSpend() : null;
  let y = now.getFullYear(), m = now.getMonth() + 1;
  const cum = {}; for (const p of allPeople()) cum[p.id] = ahorroIni(p.id);
  const P = live('presupuesto');
  for (let i = 0; i < months; i++) {
    const s = summary(y, m), inc = s.inc;
    let a, kind;
    const est = () => { const e = estSpend(inc, P, avg); return Object.fromEntries(inc.ids.map(id => [id, (inc.t[id] || 0) - (e[id] || 0)])); };
    if (s.any || s.created) {
      kind = s.pl.n ? 'plan' : s.n ? 'real' : 'plan';
      a = { ...s.pj.liP };
      if (!s.any) { a = est(); kind = 'est'; }   // mes creado sin gastos: estimar los gastos
    } else { kind = 'est'; a = est(); }
    for (const id in a) cum[id] = (cum[id] || 0) + a[id];
    rows.push({ y, m, kind, a, at: sumv(a), cum: { ...cum }, ct: sumv(cum), inc });
    m++; if (m > 12) { m = 1; y++; }
  }
  return rows;
}
// gasto estimado de cada uno en un mes: { id: monto }
function estSpend(inc, P, avg) {
  if (avg && avg.n) return Object.fromEntries(inc.ids.map(id => [id, avg.eg[id] || 0]));
  let sh = 0; const pe = {};
  for (const p of P) { const v = monthlyBudget(p); if (p.tipo === 'C') sh += v; else pe[p.tipo] = (pe[p.tipo] || 0) + v; }
  return Object.fromEntries(inc.ids.map(id => [id, sh * inc.p[id] + (pe[id] || 0)]));
}

function savingsChart(rows) {
  const W = 340, H = 200, top = 16, bot = 168, left = 10, right = 330;
  const ids = [...new Set(rows.flatMap(r => Object.keys(r.cum)))].filter(id => rows.some(r => r.cum[id]));
  const vals = rows.flatMap(r => ids.map(id => r.cum[id] || 0).concat([r.ct])).concat([0, ahorroIniAll()]);
  const meta = +C().meta || 0; if (meta) vals.push(meta);
  const mx = Math.max(...vals), mn = Math.min(...vals), span = (mx - mn) || 1;
  const Y = v => bot - (v - mn) / span * (bot - top);
  const X = i => left + (rows.length === 1 ? (right - left) / 2 : i * (right - left) / (rows.length - 1));
  const line = k => rows.map((r, i) => `${i ? 'L' : 'M'}${X(i).toFixed(1)},${Y(k(r)).toFixed(1)}`).join('');
  const tot = r => r.ct;
  const area = `${line(tot)}L${X(rows.length - 1).toFixed(1)},${Y(Math.max(mn, 0)).toFixed(1)}L${X(0).toFixed(1)},${Y(Math.max(mn, 0)).toFixed(1)}Z`;
  const firstEst = rows.findIndex(r => r.kind === 'est');
  let labels = '';
  const step = rows.length > 12 ? 3 : rows.length > 6 ? 2 : 1;
  rows.forEach((r, i) => {
    if (i % step === 0 || i === rows.length - 1)
      labels += `<text x="${X(i).toFixed(1)}" y="${bot + 18}" text-anchor="${i === 0 ? 'start' : i === rows.length - 1 ? 'end' : 'middle'}" font-size="10" font-weight="700" fill="#8C8F98" font-family="Nunito">${MESES[r.m - 1].slice(0, 3)}${r.m === 1 || i === 0 ? ` ${String(r.y).slice(2)}` : ''}</text>`;
  });
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" aria-hidden="true">
    ${mn < 0 ? `<line x1="${left}" x2="${right}" y1="${Y(0).toFixed(1)}" y2="${Y(0).toFixed(1)}" stroke="#D9785F" stroke-width="1" stroke-dasharray="3 4"/>` : ''}
    <line x1="${left}" x2="${right}" y1="${bot}" y2="${bot}" stroke="#E8DFD0" stroke-width="1.5"/>
    ${firstEst > 0 ? `<rect x="${X(firstEst).toFixed(1)}" y="${top - 8}" width="${(right - X(firstEst) + 6).toFixed(1)}" height="${bot - top + 8}" fill="#F3ECE0" opacity=".55" rx="10"/>
      <text x="${(X(firstEst) + 6).toFixed(1)}" y="${top + 4}" font-size="10" font-weight="800" fill="#8C8F98" font-family="Nunito" letter-spacing=".05em">ESTIMADO</text>` : ''}
    ${meta ? `<line x1="${left}" x2="${right}" y1="${Y(meta).toFixed(1)}" y2="${Y(meta).toFixed(1)}" stroke="#7FA88B" stroke-width="1.5" stroke-dasharray="6 5"/>
      <text x="${right}" y="${(Y(meta) - 5).toFixed(1)}" text-anchor="end" font-size="10" font-weight="800" fill="#5E8A6B" font-family="Nunito">META</text>` : ''}
    <path d="${area}" fill="#7FA88B" fill-opacity=".38" filter="url(#wash)"/>
    <path d="${line(tot)}" fill="none" stroke="#5E8A6B" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>
    ${ids.map(id => `<path d="${line(r => r.cum[id] || 0)}" fill="none" stroke="${pcol(id).c}" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>`).join('')}
    ${labels}
  </svg>`;
}

/* ---------------- meta de ahorro ----------------
   config: meta (monto), metaMeses (plazo), metaDesde (mes de inicio 'AAAA-MM'), ahorro1/ahorro2 (lo que ya tenían).
   tabla "ahorros": un registro por mes y persona: { id: 'AAAA-MM-1', ym, who, ok (sí/no), monto }. */
const ymAdd = (k, n) => { let [y, m] = k.split('-').map(Number); m += n; while (m > 12) { m -= 12; y++; } while (m < 1) { m += 12; y--; } return ym(y, m); };
const ymLabel = k => { const [y, m] = k.split('-').map(Number); return `${MESES[m - 1]} ${y}`; };
const ymShort = k => { const [y, m] = k.split('-').map(Number); return `${MESES[m - 1].slice(0, 3)} ${String(y).slice(2)}`; };
const depOf = (k, w) => { const d = (S.ahorros || {})[`${k}-${w}`]; return d && !d.deleted ? d : null; };

function goal() {
  const c = C(), meta = +c.meta || 0;
  if (!(meta > 0)) return null;
  const desde = c.metaDesde || curYM(), meses = Math.max(1, Math.round(+c.metaMeses || 12));
  const months = Array.from({ length: meses }, (_, i) => ymAdd(desde, i));
  const cur = curYM();
  const sv = {}, ini = {}, t = {};
  for (const p of allPeople()) sv[p.id] = 0;
  for (const d of live('ahorros')) if (d.ok && d.ym >= desde) sv[d.who] = (sv[d.who] || 0) + (+d.monto || 0);
  for (const id in sv) { ini[id] = ahorroIni(id); t[id] = ini[id] + sv[id]; }
  const iniT = sumv(ini), saved = sumv(t), falta = Math.max(0, meta - saved);
  // un mes está "tildado" cuando marcaron todos los que estaban en el hogar ese mes
  const allDone = k => peopleIn(k).every(p => depOf(k, p.id));
  const anyDone = k => peopleIn(k).some(p => depOf(k, p.id));
  // meses que quedan para ahorrar dentro del plazo (el actual cuenta si todavía no tildaron todos)
  const left = months.filter(k => k > cur || (k === cur && !allDone(k))).length;
  const restantes = Math.max(1, left);
  const [y, m] = cur.split('-').map(Number), inc = income(y, m), ids = inc.ids, p = inc.p;
  const plan = Math.max(0, meta - iniT) / meses;                   // cuota original del plan
  const cuota = falta / restantes;                                  // lo que hace falta desde ahora
  // ritmo real: promedio de lo ahorrado en los meses ya marcados
  const marked = months.filter(k => k <= cur && anyDone(k));
  const realSum = marked.reduce((a, k) => a + allPeople().reduce((b, q) => { const d = depOf(k, q.id); return b + (d && d.ok ? +d.monto || 0 : 0); }, 0), 0);
  const ritmo = marked.length ? realSum / marked.length : 0;
  const eta = falta <= 0 ? 0 : ritmo > 0 ? Math.ceil(falta / ritmo) : null;
  const fin = months[months.length - 1];
  // ¿van al día? lo que deberían llevar según el plan hasta el último mes ya cerrado
  const doneMonths = months.filter(k => k < cur || (k === cur && allDone(k))).length;
  const esperado = iniT + plan * doneMonths, dif = saved - esperado;
  const q = Object.fromEntries(ids.map(id => [id, cuota * p[id]]));
  return { esperado, dif, doneMonths, meta, desde, meses, months, ini, iniT, sv, t, saved, falta, restantes, vencido: left === 0 && falta > 0,
    ids, p, plan, cuota, q, ritmo, eta, fin, cur, marked: marked.length, allDone };
}
// la parte de la cuota de alguien (0 si no está en el reparto de este mes)
const quotaOf = (g, id) => (g.q && g.q[id]) || 0;

// cuánto le sobra a cada uno por mes según el presupuesto (para ver si la cuota es posible): { id: monto }
function freeByBudget() {
  const [y, m] = curYM().split('-').map(Number), inc = income(y, m), e = estSpend(inc, live('presupuesto'), null);
  return Object.fromEntries(inc.ids.map(id => [id, inc.t[id] - (e[id] || 0)]));
}

function goalSection() {
  const g = goal();
  if (!g) {
    return `<section class="card goal-empty">${dot('#7FA88B', 'lg', 71)}<div><h3 style="margin-bottom:4px">Meta de ahorro</h3>
      <p class="note" style="margin:0 0 12px">Pongan una meta (por ejemplo $ 3.000.000) y la app les dice cuánto pone cada uno por mes y cuándo llegan.</p>
      <button class="btn sm" data-action="goal-edit">Crear una meta</button></div></section>`;
  }
  const frac = Math.min(1, g.saved / g.meta), done = g.falta <= 0;
  const free = freeByBudget();
  const warn = done ? [] : g.ids.filter(id => g.q[id] > (free[id] || 0) + 1).map(id => `${esc(pName(id))} (le sobran ${money(Math.max(0, free[id] || 0))})`);
  let h = `<section class="hero goal-hero">${heroWash(true, 77)}
    <p class="label">Meta de ahorro</p>
    <p class="big">${money(g.meta)}</p>
    <p class="sub">${done ? '¡Llegaron a la meta! 🎉' : `Llevan ${money(g.saved)} · faltan ${money(g.falta)}`}</p>
    ${bar(frac, '#6E9B7B', 5)}
    <div class="goal-pct"><span>${pctTxt(frac)}</span><span>${done ? '' : `Plazo: ${ymLabel(g.desde)} → ${ymLabel(g.fin)}`}</span></div>
  </section>`;
  if (!done) {
    h += `<section class="card"><h3>${g.vencido ? 'El plazo terminó' : 'Cuánto pone cada uno por mes'} <span class="aside">según los sueldos</span></h3>
      ${g.vencido ? `<p class="note warn" style="margin:0 0 12px">Faltan ${money(g.falta)}. Ampliá el plazo para recalcular la cuota.</p>` : ''}
      <div class="quota">
        ${g.ids.map(id => `<div class="q-row">${pdot(id)}<div class="txt"><b>${esc(pName(id))}</b><span>${pct1(g.p[id])} del ingreso</span></div><div class="q-amt">${money(g.q[id])}</div></div>`).join('')}
        <div class="inc-total"><span>${g.ids.length > 2 ? 'Entre todos' : 'Entre los dos'}, por mes</span><b>${money(g.cuota)}</b></div>
      </div>
      <p class="note" style="margin:12px 0 0">${g.restantes === 1 ? 'Queda 1 mes' : `Quedan ${g.restantes} meses`} de plazo (hasta ${ymLabel(g.fin)}).
        ${g.doneMonths && Math.abs(g.dif) > 1 ? (g.dif < 0 ? ` Van <b>${money(-g.dif)} atrasados</b> respecto del plan (${money(g.plan)} por mes), por eso la cuota ${g.cuota > g.plan + 1 ? 'subió' : 'se ajustó'}.` : ` Van <b>${money(g.dif)} adelantados</b> respecto del plan (${money(g.plan)} por mes).`) : ''}</p>
      ${warn.length ? `<p class="note warn" style="margin:10px 0 0">Ojo: la cuota supera lo que le sobra según el presupuesto a ${listY(warn)}.</p>` : ''}
      ${g.eta !== null && g.marked ? `<p class="note" style="margin:10px 0 0">A su ritmo real (${money(g.ritmo)} por mes) llegan en <b>${g.eta} mes${g.eta === 1 ? '' : 'es'}</b> (${ymLabel(ymAdd(g.cur, g.eta - (g.allDone(g.cur) ? 0 : 1)))}).</p>` : ''}
    </section>`;
  }
  // registro mes a mes
  const mark = (k, w) => {
    const d = depOf(k, w), fut = k > g.cur;
    const cls = d ? (d.ok ? 'yes' : 'no') : fut ? 'fut' : 'none';
    const txt = d ? (d.ok ? `✓ ${money(d.monto)}` : '✗ No') : fut ? '—' : '¿Ahorró?';
    return `<button class="dep ${cls} p${w}" ${fut ? 'disabled' : `data-action="dep" data-k="${k}" data-w="${w}"`}><span class="dn">${esc(pName(w))}</span><span class="dv">${txt}</span></button>`;
  };
  const showAll = UI.goalAll || g.months.length <= 6;
  const visible = showAll ? g.months : g.months.filter(k => k <= ymAdd(g.cur, 1)).slice(-5);
  const curMarked = g.allDone(g.cur), inPlan = g.months.includes(g.cur);
  const canN = !(window.AndroidBridge && AndroidBridge.canNotify) || AndroidBridge.canNotify();
  const nCols = Math.max(2, ...visible.map(k => peopleIn(k).length));
  h += `<section class="card"><h3>¿Ahorraron este mes? <span class="aside">${g.marked} de ${g.months.length} meses marcados</span></h3>
    ${inPlan && !curMarked ? `<button class="btn sage" data-action="chk-now" style="margin:4px 0 12px">✓ Tildar ${MESES[+g.cur.slice(5) - 1].toLowerCase()}</button>` : ''}
    <p class="note" style="margin:0 0 10px">🔔 ${WEB ? 'El día 1 de cada mes, al abrir la app, les recuerda tildar si cada uno ahorró.' : 'El día 1 de cada mes la app les avisa para tildar si cada uno ahorró.'}${canN || WEB ? '' : ' <b>Los avisos están apagados en este celular</b>: activalos en Ajustes de Android › Apps › Hogar › Notificaciones.'}</p>
    ${visible.map(k => `<div class="dep-row ${k === g.cur ? 'now' : ''} ${nCols > 2 ? 'many' : ''}"><div class="dm"><b>${ymShort(k)}</b>${k === g.cur ? '<span>este mes</span>' : ''}</div><div class="dep-cells">${peopleIn(k).map(p => mark(k, p.id)).join('')}</div></div>`).join('')}
    ${showAll ? '' : `<button class="lock-link" data-action="goal-all" style="display:block;margin:8px auto 0">Ver los ${g.months.length} meses</button>`}
    <div class="goal-who">${allPeople().filter(p => g.t[p.id] || g.ids.includes(p.id)).map(p => `<span>${esc(p.name)}: ${money(g.t[p.id] || 0)}</span>`).join('')}</div>
    <button class="btn soft" data-action="goal-edit" style="margin-top:14px">Cambiar la meta o el plazo</button>
  </section>`;
  return h;
}

function goalForm() {
  const c = C(), g = goal(), v = x => +x ? nf.format(x) : '';
  const st = { mode: c.metaModo === 'cuota' ? 'cuota' : 'meses', meses: Math.max(1, Math.round(+c.metaMeses || 12)) };
  const free = freeByBudget(), freeT = Object.values(free).reduce((a, x) => a + Math.max(0, x), 0);
  const P = people();
  openSheet(`<h2>${g ? 'Meta de ahorro' : 'Nueva meta de ahorro'}</h2>
    <div class="field"><label>¿Cuánto quieren juntar?</label><div class="amount-wrap"><span>$</span><input class="amount" id="mMeta" inputmode="decimal" placeholder="3.000.000" value="${v(c.meta)}"></div></div>
    <div class="two wrap">${P.map(p => `<div class="field"><label>Ya tiene ${esc(p.name)}</label><input class="input mIni" data-id="${p.id}" inputmode="decimal" placeholder="0" value="${v(ahorroIni(p.id))}"></div>`).join('')}</div>
    <div class="field"><div class="lbl">¿Cómo lo calculamos?</div><div class="seg two-seg" id="mMode" style="margin-bottom:12px">
      <button data-m="meses">En cuántos meses</button><button data-m="cuota">Cuánto por mes</button></div>
      <div id="mMesesBox"><div class="chips" id="mChips">${[3, 6, 12, 18, 24, 36].map(n => `<button class="chip" data-n="${n}">${n} meses</button>`).join('')}</div>
        <input class="input" id="mMeses" inputmode="numeric" style="margin-top:10px" placeholder="Otro: cantidad de meses"></div>
      <div id="mCuotaBox" style="display:none"><input class="input" id="mCuota" inputmode="decimal" placeholder="${P.length > 2 ? 'Entre todos' : 'Entre los dos'}, por mes">
        <button class="lock-link" id="mUseFree" style="margin:8px 0 0">Usar lo que les sobra (${money(freeT)} por mes)</button></div>
    </div>
    <div class="goal-live" id="mLive"></div>
    <div class="stack" style="margin-top:14px"><button class="btn" id="mSave">Guardar meta</button>
      ${g ? '<button class="btn danger" id="mDel">Borrar la meta</button>' : '<button class="btn soft" data-action="close-sheet">Cancelar</button>'}</div>`, sh => {
    const num = id => { const t = $(id, sh).value.trim(); return t === '' ? 0 : parseMonto(t); };
    const inis = () => Object.fromEntries($$('.mIni', sh).map(i => [i.dataset.id, i.value.trim() === '' ? 0 : parseMonto(i.value)]));
    const calc = () => {
      const meta = num('#mMeta'), ini = sumv(inis()), falta = Math.max(0, meta - ini);
      let meses, cuota;
      if (st.mode === 'meses') { meses = Math.max(1, Math.round(num('#mMeses') || st.meses)); cuota = falta / meses; }
      else { cuota = num('#mCuota'); meses = cuota > 0 ? Math.max(1, Math.ceil(falta / cuota)) : 0; }
      return { meta, falta, meses, cuota };
    };
    const upd = () => {
      $$('#mMode button', sh).forEach(b => { const on = b.dataset.m === st.mode; b.classList.toggle('on', on); b.style.background = on ? 'var(--indigo)' : ''; });
      $('#mMesesBox', sh).style.display = st.mode === 'meses' ? '' : 'none';
      $('#mCuotaBox', sh).style.display = st.mode === 'cuota' ? '' : 'none';
      $$('#mChips .chip', sh).forEach(b => b.classList.toggle('on', +b.dataset.n === st.meses && !$('#mMeses', sh).value.trim()));
      const r = calc(), [y, m] = curYM().split('-').map(Number), inc = income(y, m), el = $('#mLive', sh);
      if (!(r.meta > 0)) { el.innerHTML = '<p class="note" style="margin:0">Escribí el monto de la meta.</p>'; return; }
      if (r.falta <= 0) { el.innerHTML = '<p class="note" style="margin:0">¡Con lo que ya tienen llegan a la meta!</p>'; return; }
      if (!(r.cuota > 0) || !r.meses) { el.innerHTML = '<p class="note" style="margin:0">Escribí cuánto pueden poner por mes.</p>'; return; }
      const hasta = ymAdd(curYM(), r.meses - 1);
      el.innerHTML = inc.ids.map(id => { const q = r.cuota * inc.p[id], over = q > (free[id] || 0) + 1;
        return `<div class="q-row">${pdot(id)}<div class="txt"><b>${esc(pName(id))}</b><span>${pct1(inc.p[id])}${over ? ` · le sobran ${money(Math.max(0, free[id] || 0))}` : ''}</span></div><div class="q-amt ${over ? 'neg' : ''}">${money(q)}</div></div>`; }).join('')
        + `<div class="inc-total"><span>${money(r.cuota)} por mes, ${r.meses} mes${r.meses === 1 ? '' : 'es'}</span><b>${ymLabel(hasta)}</b></div>`;
    };
    $('#mMode', sh).onclick = e => { const b = e.target.closest('button'); if (b) { st.mode = b.dataset.m; upd(); } };
    $('#mChips', sh).onclick = e => { const b = e.target.closest('button'); if (b) { st.meses = +b.dataset.n; $('#mMeses', sh).value = ''; upd(); } };
    $('#mUseFree', sh).onclick = () => { $('#mCuota', sh).value = nf.format(Math.max(0, Math.round(freeT))); upd(); };
    ['#mMeta', '#mMeses', '#mCuota'].forEach(id => $(id, sh).oninput = upd);
    $$('.mIni', sh).forEach(i => i.oninput = upd);
    if (st.mode === 'cuota' && g) $('#mCuota', sh).value = nf.format(Math.round(g.plan));
    upd();
    $('#mSave', sh).onclick = () => {
      const r = calc();
      if (!(r.meta > 0)) return toast('Escribí el monto de la meta');
      if (r.falta > 0 && !(r.meses > 0)) return toast(st.mode === 'cuota' ? 'Escribí cuánto ponen por mes' : 'Elegí el plazo');
      const nuevo = !g || +c.meta !== r.meta, ini = { ...(c.ahorroIni || {}), ...inis() };
      put('config', { ...c, meta: r.meta, ahorroIni: ini, ahorro1: ini['1'] || 0, ahorro2: ini['2'] || 0, metaMeses: Math.max(1, r.meses || 1), metaModo: st.mode,
        metaDesde: g && !nuevo ? g.desde : curYM() });
      closeSheet(); render(); toast(r.falta > 0 ? `Meta guardada: ${money(r.cuota)} por mes ${entre()}` : 'Meta guardada');
    };
    const del = $('#mDel', sh);
    if (del) del.onclick = () => confirmDlg('¿Borrar la meta?', 'Las marcas de cada mes quedan guardadas por si vuelven a crearla.', 'Sí, borrar', () => {
      put('config', { ...c, meta: 0 }); render(); toast('Meta borrada');
    });
  });
}

// Tildar el ahorro de un mes: todos en la misma pantalla, un toque por persona
function checkSheet(k) {
  const g = goal(); if (!g) return;
  const W = peopleIn(k).map(p => p.id);
  const st = {}, amt = {};
  for (const w of W) { const d = depOf(k, w); st[w] = d ? (d.ok ? 'yes' : 'no') : null; amt[w] = d && d.ok ? +d.monto : Math.round(quotaOf(g, w)); }
  const day1 = k === curYM() && new Date().getDate() === 1;
  const mes = MESES[+k.slice(5) - 1].toLowerCase();
  const row = w => `<div class="chk-row p${w}" data-w="${w}">
      <div class="chk-name">${pdot(w)}<div><b>${esc(pName(w))}</b><span>su parte: ${money(quotaOf(g, w))}</span></div></div>
      <div class="chk-btns"><button class="chk yes" data-v="yes"><i>✓</i>Ahorró</button><button class="chk no" data-v="no"><i>✗</i>No ahorró</button></div>
      <div class="chk-amt"><div class="amount-wrap"><span>$</span><input class="amount" inputmode="decimal" value="${amt[w] ? nf.format(amt[w]) : ''}"></div></div>
    </div>`;
  openSheet(`<h2>${day1 ? `¡Hoy es 1 de ${mes}!` : `Ahorro de ${mes}`}</h2>
    <p class="note" style="margin-top:-6px">Tilden si cada uno apartó su parte para la meta de ${money(g.meta)}.</p>
    <div class="chk-list">${W.map(row).join('')}</div>
    <div class="stack" style="margin-top:16px"><button class="btn" id="cSave">Guardar</button>
      <button class="btn soft" id="cLater">${k === curYM() ? 'Más tarde' : 'Cancelar'}</button></div>`, sh => {
    const paint = () => $$('.chk-row', sh).forEach(r => { const w = r.dataset.w;
      $$('.chk', r).forEach(b => b.classList.toggle('on', st[w] === b.dataset.v));
      r.querySelector('.chk-amt').style.display = st[w] === 'yes' ? '' : 'none'; });
    $$('.chk-row', sh).forEach(r => r.onclick = e => { const b = e.target.closest('.chk'); if (!b) return;
      const w = r.dataset.w; st[w] = st[w] === b.dataset.v ? null : b.dataset.v; paint();
      if (st[w] === 'yes') { const i = r.querySelector('input'); if (!i.value) i.focus(); } });
    paint();
    $('#cLater', sh).onclick = () => { if (k === curYM()) snoozeCheck(); closeSheet(); };
    $('#cSave', sh).onclick = () => {
      const vals = {};
      for (const w of W) if (st[w] === 'yes') {
        const v = parseMonto($(`.chk-row[data-w="${w}"] input`, sh).value);
        if (!(v > 0)) return toast(`Escribí cuánto ahorró ${pName(w)}`);
        vals[w] = v;
      }
      let n = 0;
      for (const w of W) {
        const d = depOf(k, w);
        if (st[w]) { put('ahorros', { ...(d || {}), id: `${k}-${w}`, ym: k, who: w, ok: st[w] === 'yes', monto: vals[w] || 0, deleted: false }); n++; }
        else if (d) put('ahorros', { ...d, deleted: true });
      }
      if (k === curYM() && !g.allDone(k)) snoozeCheck();
      closeSheet(); render();
      const ok = W.filter(w => st[w] === 'yes').map(pName);
      toast(!n ? 'Sin cambios' : ok.length === W.length && W.length > 1 ? `¡${W.length > 2 ? 'Todos' : 'Los dos'} ahorraron en ${mes}! 🎉` : ok.length ? `Anotado: ahorró ${listY(ok)}` : 'Anotado');
    };
  });
}

// se abre sola desde el día 1 mientras falte tildar el mes (si tocan "Más tarde", vuelve a preguntar al otro día)
const todayKey = () => { const d = new Date(); return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`; };
function snoozeCheck() { try { localStorage.setItem('hogar.chk', todayKey()); } catch (e) { /* */ } }
function needsCheck() {
  const g = goal(), k = curYM();
  return !!(g && g.falta > 0 && g.months.includes(k) && !g.allDone(k));
}
function maybeMonthlyCheck(force) {
  if (!S.me || LK.on || $('#sheet').classList.contains('on') || ($('#splash') || {}).classList?.contains('play')) return;
  if (!needsCheck()) return;
  if (!force && localStorage.getItem('hogar.chk') === todayKey()) return;
  if (force) { UI.tab = 'ahorro'; render(); }
  checkSheet(curYM());
}
window.onLaunchAction = a => { if (a === 'ahorro') { skipSplash(); setTimeout(() => maybeMonthlyCheck(true), 350); } };

// recordatorio nativo del día 1 (solo si hay una meta en curso)
let reminderSent = '';
function syncReminder() {
  if (!window.AndroidBridge || !AndroidBridge.setReminder) return;
  const g = goal(), on = !!(g && g.falta > 0 && g.fin >= curYM());
  const title = 'Hogar · Empezó el mes';
  const text = on ? `Tilden si cada uno ahorró su parte para la meta de ${money(g.meta)}.` : '';
  const key = on + text;
  if (key === reminderSent) return;
  reminderSent = key;
  try { AndroidBridge.setReminder(on, title, text); } catch (e) { /* */ }
}

function depositForm(k, w) {
  const g = goal(), d = depOf(k, w), nm = pName(w);
  const sug = d && d.ok ? d.monto : Math.round(quotaOf(g, w));
  openSheet(`<h2>¿${esc(nm)} ahorró en ${ymLabel(k)}?</h2>
    <p class="note" style="margin-top:-6px">Su parte de la cuota es ${money(quotaOf(g, w))}. Si ahorró otro monto, cambialo.</p>
    <div class="field" style="margin-top:14px"><div class="amount-wrap"><span>$</span><input class="amount" id="dM" inputmode="decimal" value="${sug ? nf.format(sug) : ''}"></div></div>
    <div class="btn-row"><button class="btn sage" id="dYes">Sí, ahorró</button><button class="btn danger" id="dNo">No ahorró</button></div>
    ${d ? '<button class="btn soft" id="dClr" style="margin-top:10px">Quitar la marca</button>' : ''}`, sh => {
    const save = ok => {
      const monto = ok ? parseMonto($('#dM', sh).value) : 0;
      if (ok && !(monto > 0)) return toast('Escribí cuánto ahorró');
      put('ahorros', { ...(d || {}), id: `${k}-${w}`, ym: k, who: w, ok, monto, deleted: false });
      closeSheet(); render(); toast(ok ? `Anotado: ${nm} ahorró ${money(monto)}` : `Anotado: ${nm} no ahorró en ${MESES[+k.slice(5) - 1]}`);
    };
    $('#dYes', sh).onclick = () => save(true);
    $('#dNo', sh).onclick = () => save(false);
    const clr = $('#dClr', sh); if (clr) clr.onclick = () => { put('ahorros', { ...d, deleted: true }); closeSheet(); render(); };
  });
}

function viewAhorro() {
  const c = C(), H = UI.horizon || 12, basis = UI.basis || 'budget';
  const rows = savingsProjection(H, basis), last = rows[rows.length - 1];
  const T = last.ct, start = ahorroIniAll();
  const ids = allPeople().map(p => p.id).filter(id => people().some(p => p.id === id) || rows.some(r => r.a[id]));
  const avg = basis === 'avg' ? avgRealSpend() : null;
  const chip = (k, v, lbl) => `<button class="chip ${(k === 'h' ? H : basis) === v ? 'on' : ''}" data-action="sav-${k}" data-v="${v}">${lbl}</button>`;
  let h = goalSection();
  h += `<h2 class="sec-title">Proyección del dinero libre</h2><div class="filters">${chip('h', 6, '6 meses')}${chip('h', 12, '12 meses')}${chip('h', 24, '24 meses')}</div>`;

  h += `<section class="hero">${heroWash(T >= 0, 99)}
    <p class="label">Libre acumulado a ${MESES[last.m - 1]} ${last.y}</p>
    <p class="big ${T < 0 ? 'neg' : ''}">${money(T)}</p>
    <p class="sub">${start ? `Partiendo de ${money(start)} ahorrados · ` : ''}${money((T - start) / H)} por mes en promedio</p>
    <div class="people ${ids.length > 2 ? 'many' : ''}">
      ${ids.map(id => `<div class="person"><div class="who">${pdot(id)}${esc(pName(id))}</div><div class="val ${(last.cum[id] || 0) < 0 ? 'neg' : ''}">${money(last.cum[id] || 0)}</div></div>`).join('')}
    </div></section>`;

  h += `<section class="card"><h3>Cómo crece <span class="aside">acumulado</span></h3>${savingsChart(rows)}
    <div class="legend"><span><i style="background:#5E8A6B"></i>Total</span>${ids.map(id => `<span><i style="background:${pcol(id).c}"></i>${esc(pName(id))}</span>`).join('')}</div></section>`;

  // por persona
  const per = id => {
    const sum = rows.reduce((a, r) => a + (r.a[id] || 0), 0), monthly = sum / H;
    const inc = rows.reduce((a, r) => a + (r.inc.t[id] || 0), 0);
    const rate = inc ? sum / inc : 0, cum = last.cum[id] || 0;
    return `<div class="kpi">${pdot(id)}<span style="display:block;margin-top:6px">${esc(pName(id))}</span><b class="${cum < 0 ? 'neg' : ''}">${money(cum)}</b>
      <div class="mini">${money(monthly)}/mes · ahorra ${pct1(rate)} del ingreso</div></div>`;
  };
  h += `<section class="card"><h3>Cada uno</h3><div class="kpis">${ids.map(per).join('')}</div></section>`;

  // estimación
  h += `<section class="card"><h3>Meses sin planificar</h3>
    <div class="seg two-seg" style="margin-bottom:10px">
      <button class="${basis === 'budget' ? 'on' : ''}" style="${basis === 'budget' ? 'background:var(--indigo)' : ''}" data-action="sav-b" data-v="budget">Según presupuesto</button>
      <button class="${basis === 'avg' ? 'on' : ''}" style="${basis === 'avg' ? 'background:var(--indigo)' : ''}" data-action="sav-b" data-v="avg">Según lo gastado</button></div>
    <p class="note" style="margin:0">${basis === 'avg'
      ? (avg && avg.n ? `Usa el promedio real de ${avg.n} mes${avg.n > 1 ? 'es' : ''} con gastos: ${listY(ids.filter(id => id in avg.eg).map(id => `${esc(pName(id))} ${money(avg.eg[id])}`))} por mes.` : 'Todavía no hay meses con gastos pagados: se usa el presupuesto.')
      : 'Usa los gastos fijos del presupuesto, repartidos según el % de ingreso de cada uno.'}
      Los meses planificados usan sus gastos previstos.</p></section>`;

  // mes a mes
  const tagOf = k => k === 'real' ? '<span class="tag" style="background:#7FA88B">Real</span>' : k === 'plan' ? '<span class="tag prev">Planificado</span>' : '<span class="tag" style="background:#B7B9C0">Estimado</span>';
  h += `<section class="card"><h3>Mes a mes</h3>`;
  rows.forEach(r => {
    const a = r.at;
    h += `<button class="srow" data-action="goto-ym" data-y="${r.y}" data-m="${r.m}">
      <div class="txt"><b>${MESES[r.m - 1]} ${r.y}</b><span>${tagOf(r.kind)} ${Object.keys(r.a).map(id => `${esc(pName(id))} ${money(r.a[id])}`).join(' · ')}</span></div>
      <div class="amt"><span class="${a < 0 ? 'neg' : ''}">${a >= 0 ? '+' : ''}${money(a)}</span><small>${money(r.ct)}</small></div></button>`;
  });
  h += `</section>`;
  return h;
}

function savingsForm() {
  const c = C(), v = x => +x ? nf.format(x) : '';
  openSheet(`<h2>Ahorro actual y meta</h2>
    <p class="note" style="margin-top:-6px">Lo que cada uno ya tiene ahorrado hoy. La proyección suma, a partir de este mes, lo que le queda libre a cada uno.</p>
    <div class="two wrap" style="margin-top:14px">${people().map(p => `<div class="field"><label>Ahorro de ${esc(p.name)}</label><input class="input sIni" data-id="${p.id}" inputmode="decimal" placeholder="0" value="${v(ahorroIni(p.id))}"></div>`).join('')}</div>
    <div class="field"><label>Meta de ahorro del hogar (opcional)</label><input class="input" id="mt" inputmode="decimal" placeholder="Ej.: 5.000.000" value="${v(c.meta)}"></div>
    <div class="stack"><button class="btn" id="save">Guardar</button><button class="btn soft" data-action="close-sheet">Cancelar</button></div>`, sh => {
    $('#save', sh).onclick = () => {
      const g = t => { t = t.trim(); return t === '' ? 0 : parseMonto(t); };
      const ini = { ...(c.ahorroIni || {}) }; $$('.sIni', sh).forEach(i => ini[i.dataset.id] = g(i.value));
      const mt = g($('#mt', sh).value);
      if (![...Object.values(ini), mt].every(x => isFinite(x))) return toast('Revisá los montos');
      put('config', { ...c, ahorroIni: ini, ahorro1: ini['1'] || 0, ahorro2: ini['2'] || 0, meta: mt }); closeSheet(); render(); toast('Guardado');
    };
  });
}

function viewAjustes() {
  const c = C(), sy = S.sync, P = people(), inc = income(UI.y, UI.m);
  const item = (act, title, sub, color, seed) => `<button class="menu-btn" data-action="${act}">${dot(color, 'lg', seed)}
    <div class="txt"><b>${title}</b><span>${sub}</span></div><span class="chev">›</span></button>`;
  const syncSub = !syncOn() ? 'Desactivado: los datos quedan solo en este teléfono'
    : sy.status === 'error' ? 'Error: ' + esc(sy.msg || 'no se pudo conectar')
    : (syncMode() === 'google' ? 'Conectados con Google' + (S.google && S.google.email ? ' · ' + esc(S.google.email) : '') : 'Conectados con hoja de Google (script)') + (sy.last ? ' · ' + ago(sy.last) : '');
  return `<div class="menu">
    ${item('sub', 'Suscripción', esc(subLabel()), '#E07A5F', 38)}
    ${S.me ? item('account', `Tu cuenta: ${esc(pName(S.me))}`, syncOn() ? 'Conectados · PIN y cambio de persona' : 'PIN y cambio de persona', pcol(S.me).c, pcol(S.me).seed) : ''}
    ${item('set-people', 'Personas y sueldos', P.length > 2 ? `${P.length} personas · ${esc(listY(P.map(p => p.name)))}` : P.map(p => `${esc(p.name)} ${money(p.base)}`).join(' · '), '#4F6D9A', 31)}
    ${item('set-income', `Ingresos de ${MESES[UI.m - 1]}`, inc.ids.map(id => `${pct1(inc.p[id])} ${esc(pName(id))}`).join(' · '), '#7FA88B', 32)}
    ${item('set-budget', 'Presupuesto y pagos fijos', `${live('presupuesto').length} gastos planificados`, '#E3B55B', 33)}
    ${item('set-cats', 'Categorías', `${c.cats.length} categorías`, '#D98BA6', 34)}
    ${item('set-sync', P.length > 2 ? 'Compartir entre todos' : 'Compartir entre los dos', syncSub, '#5FA8A6', 35)}
    ${item('export', 'Exportar a planilla', 'Todos los gastos en un archivo CSV para Excel', '#9C8FC7', 36)}
    ${item('privacy', 'Privacidad y datos', 'Qué datos usa la app y cómo borrarlos', '#6D8A96', 37)}
  </div><p class="note" style="text-align:center;margin-top:14px">Hogar ${APP_VERSION}</p><p class="note" style="text-align:center;margin-top:22px">Gastos compartidos: se reparten según el % de ingreso de cada uno en ese mes.</p>`;
}

/* ---------------- hoja inferior ---------------- */
let sheetClose = null;
function openSheet(html, onMount, onClose) {
  const sh = $('#sheet');
  sh.innerHTML = `<div class="grab"></div>` + html;
  sh.scrollTop = 0;
  requestAnimationFrame(() => { sh.classList.add('on'); $('#scrim').classList.add('on'); document.body.classList.add('sheet-open'); });
  sheetClose = onClose || null;
  onMount && onMount(sh);
}
function closeSheet() {
  $('#sheet').classList.remove('on'); $('#scrim').classList.remove('on'); document.body.classList.remove('sheet-open');
  const f = sheetClose; sheetClose = null; f && f();
  if (document.activeElement) document.activeElement.blur();
}
const sheetOpen = () => $('#sheet').classList.contains('on');
window.onAndroidBack = () => { if (LK.on) { if (LK.cancel) { hideLock(); return true; } return false; } if (sheetOpen()) { closeSheet(); return true; } if (UI.tab !== 'mes') { UI.tab = 'mes'; render(); return true; } return false; };

function confirmDlg(title, text, okLabel, cb) {
  openSheet(`<h2>${title}</h2><p class="note" style="font-size:16px">${text}</p>
    <div class="stack" style="margin-top:20px"><button class="btn danger" id="cOk">${okLabel}</button><button class="btn soft" data-action="close-sheet">Cancelar</button></div>`,
    sh => $('#cOk', sh).onclick = () => { closeSheet(); cb(); });
}

/* ---------------- formulario de gasto ---------------- */
function gastoForm(rec, opts = {}) {
  const c = C(), isNew = !rec.id;
  const f = { ...rec };
  if (opts.pay) { f.plan = false; f.fecha = payFecha(rec.fecha); }
  const sugg = [...new Map(live('presupuesto').map(p => [p.concepto + '|' + p.tipo, p])).values()];
  const recent = [...new Set(live('movimientos').sort((a, b) => b.updatedAt - a.updatedAt).map(x => x.concepto))].filter(n => n && !sugg.some(p => p.concepto === n)).slice(0, 6);

  const tipoBtn = (t, lbl, col) => `<button data-t="${t}" style="${f.tipo === t ? `background:${col}` : ''}" class="${f.tipo === t ? 'on' : ''}">${esc(lbl)}</button>`;
  if (f.plan === undefined) f.plan = isNew && f.fecha ? isFuture(...f.fecha.split('-').map(Number)) : false;
  const payingPlan = !!opts.pay;
  const whoLine = isNew
    ? (S.me ? `<div class="by-line" style="margin:-8px 0 14px">${byPill({ por: S.me })}<span class="by-note">lo estás cargando vos</span></div>` : '')
    : `<div class="by-line" style="margin:-8px 0 14px">${byPill(rec)}${rec.creado_en ? `<span class="by-note">${new Date(rec.creado_en).toLocaleString('es-AR', { dateStyle: 'short', timeStyle: 'short' })}</span>` : ''}${rec.editadoPor && rec.editadoPor !== rec.por ? `<span class="by-note">· editó ${esc(byName(rec.editadoPor))}</span>` : ''}</div>`;
  const html = `<h2>${payingPlan ? 'Registrar pago' : isNew ? 'Nuevo gasto' : rec.plan ? 'Gasto previsto' : 'Editar gasto'}</h2>${whoLine}
    <div class="seg two-seg" id="gEst"><button data-p="0">Pagado</button><button data-p="1">Previsto</button></div>
    <div class="field"><div class="amount-wrap"><span>$</span><input class="amount" id="gMonto" inputmode="decimal" placeholder="0" value="${f.monto ? (+f.monto).toLocaleString('es-AR', { maximumFractionDigits: 2 }) : ''}"></div></div>
    <div class="field"><div class="lbl">¿De quién es el gasto?</div><div class="seg tipo-seg" id="gTipo">
      ${tipoBtn('C', 'Compartido', 'var(--shared)')}${tipoChoices(f.tipo).map(p => tipoBtn(p.id, p.name, pcol(p.id).c)).join('')}</div>
      <div class="split" id="gSplit"></div></div>
    <div class="field"><label for="gConc">Concepto</label><input class="input" id="gConc" placeholder="Ej.: Supermercado" value="${esc(f.concepto)}" autocomplete="off">
      <div class="sugg" id="gSugg">${sugg.map(p => `<button class="chip" data-c="${esc(p.concepto)}" data-cat="${esc(p.cat)}" data-t="${p.tipo}" data-m="${p.monto}">${esc(p.concepto)}${p.tipo !== 'C' ? ` · ${esc(nameOf(p.tipo))}` : ''}</button>`).join('')}
      ${recent.map(n => { const x = live('movimientos').find(m => m.concepto === n); return `<button class="chip" data-c="${esc(n)}" data-cat="${esc(x.cat)}" data-t="${x.tipo}">${esc(n)}</button>`; }).join('')}</div></div>
    <div class="field"><div class="lbl">Categoría</div><div class="chips" id="gCat">${c.cats.map((k, i) => `<button class="chip ${f.cat === k.name ? 'on' : ''}" data-cat="${esc(k.name)}">${dot(k.color, '', hash(k.name))}${esc(k.name)}</button>`).join('')}</div></div>
    <div class="two"><div class="field"><label for="gFecha">Fecha</label><input class="input" type="date" id="gFecha" value="${f.fecha}"></div>
      <div class="field"><label for="gNota">Nota</label><input class="input" id="gNota" placeholder="Opcional" value="${esc(f.nota)}"></div></div>
    <div class="stack"><button class="btn" id="gSave"></button>
      ${isNew ? '' : '<button class="btn danger" id="gDel">Eliminar</button>'}</div>
`;

  openSheet(html, sh => {
    const mEl = $('#gMonto', sh);
    const upSplit = () => {
      const v = parseMonto(mEl.value);
      const el = $('#gSplit', sh);
      if (f.tipo === 'C' && v > 0 && f.fecha) {
        const [y, m] = f.fecha.split('-').map(Number), inc = income(y, m);
        el.style.display = ''; el.textContent = inc.ids.map(id => `${pName(id)} pone ${money(v * inc.p[id])} (${pct1(inc.p[id])})`).join(' · ');
      } else el.style.display = 'none';
    };
    const setTipo = t => {
      f.tipo = t;
      $$('#gTipo button', sh).forEach(b => { const on = b.dataset.t === t; b.classList.toggle('on', on); b.style.background = on ? colorOfTipo(t) : ''; });
      upSplit();
    };
    const setCat = name => { f.cat = name; $$('#gCat .chip', sh).forEach(b => b.classList.toggle('on', b.dataset.cat === name)); };
    const setEst = p => {
      f.plan = p;
      $$('#gEst button', sh).forEach(b => { const on = (b.dataset.p === '1') === p; b.classList.toggle('on', on); b.style.background = on ? (p ? 'var(--ochre)' : 'var(--sage)') : ''; });
      $('#gSave', sh).textContent = rec.plan && !p ? 'Marcar como pagado' : p ? 'Guardar como previsto' : isNew ? 'Guardar gasto' : 'Guardar cambios';
    };
    $('#gEst', sh).onclick = e => { const b = e.target.closest('button'); b && setEst(b.dataset.p === '1'); };
    mEl.oninput = upSplit;
    $('#gFecha', sh).onchange = e => { f.fecha = e.target.value; upSplit(); };
    $('#gTipo', sh).onclick = e => { const b = e.target.closest('button'); b && setTipo(b.dataset.t); };
    $('#gCat', sh).onclick = e => { const b = e.target.closest('button'); b && setCat(b.dataset.cat); };
    $('#gSugg', sh).onclick = e => {
      const b = e.target.closest('button'); if (!b) return;
      $('#gConc', sh).value = b.dataset.c; setCat(b.dataset.cat); setTipo(b.dataset.t);
      if (b.dataset.m && !(parseMonto(mEl.value) > 0)) mEl.value = (+b.dataset.m).toLocaleString('es-AR', { maximumFractionDigits: 2 });
      upSplit();
    };
    $('#gSave', sh).onclick = () => {
      const v = parseMonto(mEl.value);
      if (!(v > 0)) { toast('Ingresá el monto'); mEl.focus(); return; }
      if (!f.cat) { toast('Elegí una categoría'); return; }
      if (!f.fecha) { toast('Elegí la fecha'); return; }
      const out = { ...rec, id: rec.id || uid(), monto: Math.round(v * 100) / 100, tipo: f.tipo, cat: f.cat, fecha: f.fecha,
        concepto: $('#gConc', sh).value.trim() || f.cat, nota: $('#gNota', sh).value.trim(), plan: !!f.plan };
      if (rec.plan && !f.plan) out.fromPlan = true;
      put('movimientos', out);
      const [y, m] = out.fecha.split('-').map(Number); UI.y = y; UI.m = m;
      closeSheet(); render(); toast(rec.plan && !f.plan ? 'Pago registrado' : f.plan ? 'Gasto previsto guardado' : isNew ? 'Gasto guardado' : 'Cambios guardados');
    };
    const del = $('#gDel', sh);
    if (del) del.onclick = () => confirmDlg('¿Eliminar este gasto?', `${esc(rec.concepto)} · ${money(rec.monto)}`, 'Sí, eliminar', () => {
      put('movimientos', { ...rec, deleted: true }); render(); toast('Gasto eliminado');
    });
    setTipo(f.tipo); setEst(!!f.plan); if (isNew && !f.monto) setTimeout(() => mEl.focus(), 280);
  });
}

// al pagar un previsto: hoy si es este mes, si no la fecha prevista
function payFecha(f) { const t = todayISO(); return f && f.slice(0, 7) === t.slice(0, 7) ? t : f; }

function defaultFecha() {
  const t = new Date();
  return (UI.y === t.getFullYear() && UI.m === t.getMonth() + 1) ? todayISO() : `${UI.y}-${pad(UI.m)}-01`;
}

/* ---------------- ajustes: formularios ---------------- */
// un sueldo menor a $10.000 casi seguro es un error de tipeo (ej. "1,588" en vez de "1.588.000")
function salaryLooksWrong(v) { return v !== '' && v !== null && isFinite(v) && v > 0 && v < 10000; }
function confirmSalary(vals, go) {
  const bad = vals.filter(([, v]) => salaryLooksWrong(v));
  if (!bad.length) return go();
  confirmDlg('¿Revisamos ese sueldo?', bad.map(([n, v]) => `${esc(n)}: <b>${money(v)}</b>`).join('<br>') + '<br><br>Parece incompleto. Para escribir un millón quinientos ochenta y ocho mil poné <b>1588000</b> o <b>1.588.000</b>.', 'Guardar igual', go);
}

function peopleForm() {
  const c = C(), cur = curYM();
  // filas editables: las personas actuales + las que se agreguen
  const rows = people().map(p => ({ ...p, isNew: false }));
  const mOpts = sel => Array.from({ length: 9 }, (_, i) => ymAdd(cur, i - 6)).map(k => `<option value="${k}" ${k === sel ? 'selected' : ''}>${ymLabel(k)}${k === cur ? ' (este mes)' : ''}</option>`).join('');
  const rowHTML = (p, i) => `<div class="pp-row" data-i="${i}">
      <div class="pp-head">${pdot(p.id)}<input class="input pp-name" value="${esc(p.name)}" placeholder="Nombre">
        ${+p.id > 2 ? `<button class="pp-del" data-i="${i}" aria-label="Quitar a ${esc(p.name)}">×</button>` : ''}</div>
      <div class="field"><label>Sueldo base</label><input class="input pp-base" inputmode="decimal" placeholder="0" value="${esc(p.baseTxt !== undefined ? p.baseTxt : p.base ? nf.format(p.base) : '')}"></div>
      ${p.ask ? `<div class="pp-ask"><span>${p.isNew ? '¿Quitar esta fila?' : `${esc(p.name)} deja de entrar en el reparto desde este mes. Lo que ya cargó queda guardado.`}</span>
        <div class="btn-row"><button class="btn danger sm pp-yes" data-i="${i}">Sí, quitar</button><button class="btn soft sm pp-no" data-i="${i}">No</button></div></div>` : ''}
      ${+p.id > 2 ? `<div class="field"><label>Entra en el reparto desde</label><select class="input pp-desde">${mOpts(p.desde || cur)}</select></div>
        <div class="field"><label>Correo de Google (para compartirle el documento)</label><input class="input pp-mail" type="email" inputmode="email" autocapitalize="off" placeholder="opcional" value="${esc(p.email || '')}"></div>` : ''}
    </div>`;
  const draw = sh => {
    $('#ppList', sh).innerHTML = rows.map((p, i) => p.drop ? '' : rowHTML(p, i)).join('');
    $$('.pp-del', sh).forEach(b => b.onclick = () => { read(sh); rows[+b.dataset.i].ask = true; draw(sh); });
    $$('.pp-yes', sh).forEach(b => b.onclick = () => { read(sh); rows[+b.dataset.i].drop = true; draw(sh); });
    $$('.pp-no', sh).forEach(b => b.onclick = () => { read(sh); rows[+b.dataset.i].ask = false; draw(sh); });
  };
  const read = sh => $$('.pp-row', sh).forEach(r => {
    const p = rows[+r.dataset.i];
    p.name = $('.pp-name', r).value.trim(); p.baseTxt = $('.pp-base', r).value;
    const d = $('.pp-desde', r); if (d) p.desde = d.value;
    const m = $('.pp-mail', r); if (m) p.email = m.value.trim();
  });
  openSheet(`<h2>Personas y sueldos</h2>
    <p class="note" style="margin-top:-6px">Los gastos compartidos se reparten según el sueldo de cada uno. El sueldo base se usa todos los meses, salvo que cargues otro monto en "Ingresos del mes".</p>
    <div id="ppList"></div>
    <button class="btn soft" id="ppAdd" style="margin:4px 0 14px">+ Agregar persona</button>
    <button class="btn" id="save">Guardar</button>`, sh => {
    draw(sh);
    $('#ppAdd', sh).onclick = () => {
      read(sh);
      const max = Math.max(2, ...allPeople().map(p => +p.id), ...rows.map(p => +p.id));
      rows.push({ id: String(max + 1), name: '', base: 0, desde: cur, isNew: true });
      draw(sh);
      const last = $$('.pp-name', sh).pop(); if (last) last.focus();
    };
    $('#save', sh).onclick = () => {
      read(sh);
      const act = rows.filter(p => !p.drop);
      for (const p of act) {
        p.base = p.baseTxt.trim() === '' ? 0 : parseMonto(p.baseTxt);
        if (!(p.base >= 0)) return toast(`Revisá el sueldo de ${p.name || 'la persona nueva'}`);
        if (+p.id > 2 && !p.name) return toast('Escribí el nombre de la persona nueva');
        if (p.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(p.email)) return toast(`Revisá el correo de ${p.name}`);
      }
      const names = act.map(p => (p.name || '').toLowerCase()).filter(Boolean);
      if (new Set(names).size !== names.length) return toast('Hay dos personas con el mismo nombre');
      confirmSalary(act.map(p => [p.name || `Persona ${p.id}`, p.base]), () => {
        const p1 = act.find(p => p.id === '1'), p2 = act.find(p => p.id === '2');
        // las que ya estaban y no están en la lista de hoy (quitadas antes) se conservan tal cual
        const extra = (Array.isArray(c.extra) ? c.extra : []).map(e => ({ ...e }));
        for (const p of rows.filter(p => +p.id > 2)) {
          const i = extra.findIndex(e => String(e.id) === p.id);
          if (p.drop) {
            if (i < 0) continue;
            // si todavía no había empezado, se borra; si ya estaba en el reparto, sale desde este mes
            if ((extra[i].desde || cur) >= cur) extra[i] = { ...extra[i], deleted: true };
            else extra[i] = { ...extra[i], hasta: ymAdd(cur, -1) };
            continue;
          }
          const rec = { id: p.id, name: p.name, base: p.base, desde: p.desde || cur, email: p.email || '' };
          if (i < 0) extra.push(rec); else { extra[i] = { ...extra[i], ...rec }; delete extra[i].hasta; delete extra[i].deleted; }
        }
        put('config', { ...c, n1: (p1 && p1.name) || c.n1, n2: (p2 && p2.name) || c.n2, base1: p1 ? p1.base : c.base1, base2: p2 ? p2.base : c.base2, extra });
        const nuevos = rows.filter(p => p.isNew && !p.drop);
        closeSheet(); render(); toast(nuevos.length ? `Listo: ${listY(nuevos.map(p => p.name))} ya entra${nuevos.length > 1 ? 'n' : ''} en el reparto` : 'Guardado');
        // compartir el documento con los correos nuevos
        shareWithNew(rows.filter(p => !p.drop && p.email).map(p => p.email));
      });
    };
  });
}

// comparte el documento de Google con los correos de las personas nuevas (solo puede hacerlo quien lo creó)
async function shareWithNew(mails) {
  if (!mails.length || syncMode() !== 'google' || !S.sync.sheet) return;
  const done = S.sync.sharedWith || [];
  const todo = [...new Set(mails.map(m => m.toLowerCase()))].filter(m => !done.includes(m) && m !== String((S.google || {}).email || '').toLowerCase() && m !== String(S.sync.partner || '').toLowerCase());
  if (!todo.length) return;
  const ok = [];
  for (const m of todo) { try { await shareSheet(S.sync.sheet, m); ok.push(m); } catch (e) { /* lo hace quien creó el documento */ } }
  if (ok.length) { S.sync.sharedWith = done.concat(ok); persist(); toast(`Documento compartido con ${listY(ok)}: les llega un mail de Google`); }
  if (ok.length < todo.length) setTimeout(() => toast(`No pude compartir el documento con ${listY(todo.filter(m => !ok.includes(m)))}. Pedile a quien lo creó que lo comparta desde Ajustes › Compartir.`), ok.length ? 2600 : 0);
}

function incomeForm(y = UI.y, m = UI.m, opts = {}) {
  const id = ym(y, m), r = S.ingresos[id] || { id, year: y, month: m };
  const seed = opts.seed || r, P = peopleIn(id);
  const v = x => isNum(x) ? nf.format(x) : '';
  let addFixed = !!opts.addFixed;
  openSheet(`<h2>${opts.title || `Ingresos de ${MESES[m - 1]} ${y}`}</h2>
    <p class="note" style="margin-top:-6px">Sueldo vacío = se usa el sueldo base (${listY(P.map(p => money(p.base)))}).</p>
    <div class="inc-live" id="iLive"></div>
    ${P.map(p => `<div class="two" style="margin-top:14px"><div class="field"><label>Sueldo ${esc(p.name)}</label><input class="input" id="s${p.id}" inputmode="decimal" placeholder="${nf.format(p.base)}" value="${v(seed['s' + p.id])}"></div>
    <div class="field"><label>Extra ${esc(p.name)}</label><input class="input" id="x${p.id}" inputmode="decimal" placeholder="0" value="${v(seed['x' + p.id])}"></div></div>`).join('')}
    ${opts.addFixed ? `<button class="toggle on" id="iFixed"><span class="sw"></span><span><b>Sumar los gastos fijos como previstos</b>
      ${opts.addFixed.n} gastos mensuales del presupuesto · ${money(opts.addFixed.total)}</span></button>` : ''}
    <div class="stack" style="margin-top:6px"><button class="btn" id="save">${opts.saveLabel || 'Guardar ingresos'}</button>
    <button class="btn soft" data-action="close-sheet">Cancelar</button></div>`, sh => {
    const g = k => { const t = $('#' + k, sh).value.trim(); return t === '' ? '' : parseMonto(t); };
    const upd = () => {
      const t = {}; let tot = 0;
      for (const p of P) { t[p.id] = (isNum(g('s' + p.id)) ? g('s' + p.id) : p.base) + (+g('x' + p.id) || 0); tot += t[p.id]; }
      const inc = { ids: P.map(p => p.id), t, tot, p: Object.fromEntries(P.map(p => [p.id, tot ? t[p.id] / tot : 1 / P.length])) };
      $('#iLive', sh).innerHTML = `${splitBar(inc)}
        ${P.map(p => `<div class="inc-row">${pdot(p.id)}<div class="txt"><b>${esc(p.name)}</b><span>${money(t[p.id])}</span></div><div class="inc-pct p${p.id}">${pct1(inc.p[p.id])}</div></div>`).join('')}
        <div class="inc-total"><span>Total del hogar</span><b>${money(tot)}</b></div>
        <p class="inc-sum">${P.map(p => money(t[p.id])).join(' + ')} = ${money(tot)}</p>`;
    };
    P.forEach(p => { $('#s' + p.id, sh).oninput = upd; $('#x' + p.id, sh).oninput = upd; });
    upd();
    const tg = $('#iFixed', sh);
    if (tg) tg.onclick = () => { addFixed = !addFixed; tg.classList.toggle('on', addFixed); };
    $('#save', sh).onclick = () => {
      const out = { ...r, year: y, month: m, creado: true };
      for (const p of P) { out['s' + p.id] = g('s' + p.id); out['x' + p.id] = g('x' + p.id) || 0; }
      if (P.some(p => [out['s' + p.id], out['x' + p.id]].some(x => x !== '' && !(x >= 0)))) return toast('Revisá los montos');
      confirmSalary(P.map(p => [p.name, out['s' + p.id]]), () => {
        put('ingresos', out); closeSheet();
        if (opts.onSave) opts.onSave(addFixed);
        else { render(); toast('Ingresos guardados'); }
      });
    };
  });
}

function budgetList() {
  const P = live('presupuesto').sort((a, b) => a.cat.localeCompare(b.cat) || a.concepto.localeCompare(b.concepto));
  const tot = P.reduce((a, p) => a + monthlyBudget(p), 0);
  openSheet(`<h2>Presupuesto</h2><p class="note" style="margin-top:-6px">Total mensual planificado: <b>${money(tot)}</b></p>
    <button class="btn" data-action="budget-new" style="margin:12px 0 16px">Agregar gasto fijo</button>
    ${P.map(p => `<button class="item" data-action="budget-edit" data-id="${p.id}">${dot(catColor(p.cat), 'lg', hash(p.id))}
      <div class="txt"><b>${esc(p.concepto)}</b><span><span class="tag" style="background:${colorOfTipo(p.tipo)}">${esc(nameOf(p.tipo))}</span> ${esc(p.cat)}</span></div>
      <div class="amt">${money(p.monto)}${+p.freq > 1 ? `<small>cada ${p.freq} meses</small>` : ''}</div></button>`).join('')}`);
}

function budgetForm(rec) {
  const c = C(), isNew = !rec.id, f = { tipo: 'C', freq: 1, ...rec };
  openSheet(`<h2>${isNew ? 'Nuevo gasto fijo' : 'Editar gasto fijo'}</h2>
    <div class="field"><label>Concepto</label><input class="input" id="bC" value="${esc(f.concepto)}" placeholder="Ej.: Alquiler"></div>
    <div class="two"><div class="field"><label>Monto</label><input class="input" id="bM" inputmode="decimal" value="${f.monto ? nf.format(f.monto) : ''}"></div>
    <div class="field"><label>Cada cuántos meses</label><input class="input" id="bF" inputmode="numeric" value="${f.freq}"></div></div>
    <div class="field"><div class="lbl">¿De quién es?</div><div class="seg tipo-seg" id="bT">
      ${[['C', 'Compartido'], ...tipoChoices(f.tipo).map(p => [p.id, p.name])].map(([t, l]) => `<button data-t="${t}">${esc(l)}</button>`).join('')}</div></div>
    <div class="field"><div class="lbl">Categoría</div><div class="chips" id="bK">${c.cats.map(k => `<button class="chip" data-cat="${esc(k.name)}">${dot(k.color, '', hash(k.name))}${esc(k.name)}</button>`).join('')}</div></div>
    <div class="stack"><button class="btn" id="bS">Guardar</button>${isNew ? '' : '<button class="btn danger" id="bD">Quitar del presupuesto</button>'}
    <button class="btn soft" id="bB">Volver</button></div>`, sh => {
    const setT = t => { f.tipo = t; $$('#bT button', sh).forEach(b => { const on = b.dataset.t === t; b.classList.toggle('on', on); b.style.background = on ? colorOfTipo(t) : ''; }); };
    const setK = k => { f.cat = k; $$('#bK .chip', sh).forEach(b => b.classList.toggle('on', b.dataset.cat === k)); };
    $('#bT', sh).onclick = e => { const b = e.target.closest('button'); b && setT(b.dataset.t); };
    $('#bK', sh).onclick = e => { const b = e.target.closest('button'); b && setK(b.dataset.cat); };
    setT(f.tipo); f.cat && setK(f.cat);
    $('#bB', sh).onclick = () => budgetList();
    $('#bS', sh).onclick = () => {
      const m = parseMonto($('#bM', sh).value), fr = Math.max(1, parseInt($('#bF', sh).value, 10) || 1), cpt = $('#bC', sh).value.trim();
      if (!cpt) return toast('Escribí el concepto');
      if (!(m > 0)) return toast('Ingresá el monto');
      if (!f.cat) return toast('Elegí una categoría');
      put('presupuesto', { ...rec, id: rec.id || uid(), concepto: cpt, monto: m, freq: fr, tipo: f.tipo, cat: f.cat });
      render(); budgetList(); toast('Presupuesto actualizado');
    };
    const d = $('#bD', sh);
    if (d) d.onclick = () => { put('presupuesto', { ...rec, deleted: true }); render(); budgetList(); toast('Quitado del presupuesto'); };
  });
}

function catsForm() {
  const c = C();
  openSheet(`<h2>Categorías</h2>
    ${c.cats.map((k, i) => `<button class="item" data-action="cat-edit" data-i="${i}">${dot(k.color, 'lg', hash(k.name))}<div class="txt"><b>${esc(k.name)}</b></div><span class="chev" style="color:var(--muted);font-size:24px">›</span></button>`).join('')}
    <button class="btn" data-action="cat-edit" data-i="-1" style="margin-top:8px">Nueva categoría</button>`);
}
function catEdit(i) {
  const c = C(), k = i >= 0 ? c.cats[i] : { name: '', color: PALETTE[c.cats.length % PALETTE.length] };
  let color = k.color;
  openSheet(`<h2>${i >= 0 ? 'Editar categoría' : 'Nueva categoría'}</h2>
    <div class="field"><label>Nombre</label><input class="input" id="kN" value="${esc(k.name)}"></div>
    <div class="field"><div class="lbl">Color</div><div class="colors" id="kC">${PALETTE.map(p => `<button data-c="${p}" style="background:${p}" class="${p === color ? 'on' : ''}"></button>`).join('')}</div></div>
    <div class="stack"><button class="btn" id="kS">Guardar</button><button class="btn soft" id="kB">Volver</button></div>`, sh => {
    $('#kC', sh).onclick = e => { const b = e.target.closest('button'); if (!b) return; color = b.dataset.c; $$('#kC button', sh).forEach(x => x.classList.toggle('on', x === b)); };
    $('#kB', sh).onclick = catsForm;
    $('#kS', sh).onclick = () => {
      const name = $('#kN', sh).value.trim();
      if (!name) return toast('Escribí un nombre');
      if (c.cats.some((x, j) => x.name === name && j !== i)) return toast('Ya existe esa categoría');
      const cats = c.cats.map(x => ({ ...x }));
      if (i >= 0) {
        const old = cats[i].name; cats[i] = { name, color };
        if (old !== name) {
          live('movimientos').filter(x => x.cat === old).forEach(x => put('movimientos', { ...x, cat: name }));
          live('presupuesto').filter(x => x.cat === old).forEach(x => put('presupuesto', { ...x, cat: name }));
        }
      } else cats.push({ name, color });
      put('config', { ...c, cats }); render(); catsForm(); toast('Categoría guardada');
    };
  });
}

// aviso de Google mientras la app no esté verificada
const GNOTE = `<div class="gnote">⚠️ <span>La primera vez, Google puede mostrar <b>"Google no verificó esta app"</b>. Es normal: tocá <b>Avanzado</b> y después <b>Ir a Hogar (no seguro)</b>. La app solo usa el documento del hogar.</span></div>`;
function syncForm(view) {
  const sy = S.sync, oW = (othersOf(S.me || '1')[0] || {}).id, oName = othersTxt();
  const g = S.google || {}, logged = gLogged();
  const busy = (btn, on, txt) => { btn.disabled = on; if (txt) btn.textContent = txt; };
  const gBadge = () => logged
    ? `<div class="gacct">${GICON}<div><b>${esc(g.email || 'Cuenta de Google')}</b><span>Entraste con Google</span></div><button class="lock-link" id="gSwitch">Cambiar</button></div>`
    : `<button class="btn gbtn" id="gLogin">${GICON}<span>Entrar con Google</span></button>${GNOTE}`;
  const wireLogin = (sh, again) => {
    const b = $('#gLogin', sh) || $('#gSwitch', sh);
    if (b) b.onclick = async () => {
      busy(b, true);
      try { await googleLogin(); toast('Entraste como ' + (S.google.email || 'tu cuenta')); again(); }
      catch (e) { busy(b, false); toast(e.message); }
    };
  };
  const noClient = !GCFG.clientId ? `<p class="note warn">La app todavía no está registrada en Google: falta el "ID de cliente". Mientras tanto podés usar la opción avanzada.</p>` : '';

  if (syncOn() && !view) {
    const google = syncMode() === 'google';
    const link = google ? `https://docs.google.com/spreadsheets/d/${sy.sheet}/edit` : '';
    openSheet(`<h2>${many() ? "Compartir entre todos" : "Compartir entre los dos"}</h2>
      <div class="invite">${dot('#5FA8A6', 'lg', 35)}<div><b>Conectados${sy.last ? ' · ' + ago(sy.last) : ''}</b>
        <span>${google ? `Los datos están en un documento de Google${sy.partner ? ' compartido con ' + esc(sy.partner) : ''}. Lo que carga cada uno aparece en el celular del otro.` : 'Usando la hoja de Google con script.'}</span></div></div>
      ${google ? `${gBadge()}
        <button class="btn sage" id="cShare" style="margin-top:14px">Mandarle el link a ${esc(oName)}</button>
        ${many() ? `<button class="btn soft" id="cInvite" style="margin-top:10px">Compartir el documento con alguien más</button>` : ''}
        <button class="btn soft" id="cOpen" style="margin-top:10px">Abrir el documento</button>` :
        `<button class="btn sage" data-action="invite">Invitar a ${esc(oName)}</button>`}
      <div class="stack" style="margin-top:10px"><button class="btn soft" id="cNow">Sincronizar ahora</button><button class="btn danger" id="cOff">Desconectar este teléfono</button></div>
      ${sy.status === 'error' ? `<p class="note warn" style="margin-top:12px">Último error: ${esc(sy.msg)}</p>` : ''}`, sh => {
      wireLogin(sh, () => syncForm());
      const share = $('#cShare', sh); if (share) share.onclick = shareSheetLink;
      const inv = $('#cInvite', sh); if (inv) inv.onclick = inviteMore;
      const open = $('#cOpen', sh); if (open) open.onclick = () => { if (window.AndroidBridge && AndroidBridge.openUrl) AndroidBridge.openUrl(link); else window.open(link, '_blank'); };
      $('#cNow', sh).onclick = async () => { const ok = await syncNow(true); toast(ok ? 'Sincronizado' : 'No se pudo: ' + S.sync.msg); if (sheetOpen()) syncForm(); };
      $('#cOff', sh).onclick = () => confirmDlg('¿Desconectar este teléfono?', `Los datos quedan en este celular y en el documento, pero deja de recibir lo que carga ${esc(oName)}.`, 'Desconectar', () => {
        S.sync = { url: '', token: '', sheet: '', last: 0, status: 'off', msg: '' }; persist(); render(); toast('Desconectado');
      });
    });
    return;
  }

  if (view === 'gcreate') {
    const known = [...new Set(othersOf(S.me || '1').map(p => (userRec(p.id) || {}).email || p.email || (p.id === oW ? sy.partner : '')).filter(Boolean))].join(', ');
    openSheet(`<h2>Crear el documento</h2>
      <p class="note" style="margin-top:-6px">Se crea una planilla en tu Google Drive con los datos de la app y se comparte con ${esc(oName)}.</p>
      ${noClient}
      <div class="field" style="margin-top:14px"><div class="lbl">1 · Tu cuenta</div>${gBadge()}</div>
      <div class="field"><label>2 · Correo de Google de ${esc(oName)}</label><input class="input" id="pMail" type="email" inputmode="email" placeholder="nombre@gmail.com" value="${esc(known)}" autocomplete="off" autocapitalize="off">
        ${many() ? '<p class="note" style="margin:6px 0 0">Si son varios, separalos con una coma.</p>' : ''}</div>
      <div class="stack"><button class="btn" id="pGo" ${logged && GCFG.clientId ? '' : 'disabled'}>Crear y compartir</button><button class="btn soft" id="pBack">Volver</button></div>
      <p class="note" style="margin-top:14px">La app solo puede ver y modificar este documento, nada más de tu Drive.</p>`, sh => {
      wireLogin(sh, () => syncForm('gcreate'));
      $('#pBack', sh).onclick = () => syncForm('start');
      $('#pGo', sh).onclick = async e => {
        const mails = $('#pMail', sh).value.split(/[,;\s]+/).map(x => x.trim()).filter(Boolean);
        if (!mails.length || mails.some(m => !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(m))) return toast('Escribí el correo de ' + oName);
        if (mails.some(m => m.toLowerCase() === (g.email || '').toLowerCase())) return toast('Ese es tu correo: poné el de ' + oName);
        const btn = e.currentTarget; busy(btn, true, 'Creando el documento…');
        try {
          await connectGoogle('create', mails[0]);
          if (mails.length > 1) await shareWithNew(mails.slice(1));
          closeSheet(); render(); toast(`Listo: ${oName} recibió un mail de Google con el documento`);
          setTimeout(() => syncForm(), 500);
        } catch (err) { busy(btn, false, 'Crear y compartir'); toast(err.message); }
      };
    });
    return;
  }

  if (view === 'gjoin') {
    openSheet(`<h2>Unirme con Google</h2>
      <p class="note" style="margin-top:-6px">${esc(oName)} ya creó el documento y te lo compartió. Entrá con <b>el mismo correo</b> al que te llegó.</p>
      ${noClient}
      <div class="field" style="margin-top:14px"><div class="lbl">1 · Tu cuenta</div>${gBadge()}</div>
      <div class="field"><label>2 · Link del documento</label><input class="input" id="jLink" placeholder="Pegá el link que te llegó por mail o WhatsApp" autocomplete="off" autocapitalize="off" spellcheck="false"></div>
      <div class="stack"><button class="btn" id="jGo" ${logged && GCFG.clientId ? '' : 'disabled'}>Unirme</button><button class="btn soft" id="jBack">Volver</button></div>`, sh => {
      wireLogin(sh, () => syncForm('gjoin'));
      $('#jBack', sh).onclick = () => syncForm('start');
      $('#jGo', sh).onclick = async e => {
        const btn = e.currentTarget; busy(btn, true, 'Buscando el documento…');
        try { await connectGoogle('join', $('#jLink', sh).value); closeSheet(); render(); toast('¡Conectados! Ya ven los mismos datos'); }
        catch (err) { busy(btn, false, 'Unirme'); toast(err.message); }
      };
    });
    return;
  }

  if (view === 'sheet') {
    openSheet(`<h2>Hoja con script (avanzado)</h2>
      <p class="note" style="margin-top:-6px">Usa una hoja de Google con el script <code>Codigo.gs</code> publicado como aplicación web. Pasos en <code>LEEME</code>.</p>
      <div class="field" style="margin-top:14px"><label>¿Te pasaron un código HOGAR-…?</label><input class="input" id="sCode" placeholder="Pegá el código" autocomplete="off" autocapitalize="off"></div>
      <div class="field"><label>Dirección (URL de la aplicación web)</label><input class="input" id="sU" placeholder="https://script.google.com/macros/s/…/exec" autocomplete="off" autocapitalize="off"></div>
      <div class="field"><label>Clave del script</label><input class="input" id="sT" autocomplete="off" autocapitalize="off"></div>
      <div class="stack"><button class="btn" id="sS">Conectar</button><button class="btn soft" id="sBack">Volver</button></div>`, sh => {
      $('#sCode', sh).oninput = () => { const o = parseInvite($('#sCode', sh).value); if (o) { $('#sU', sh).value = o.u; $('#sT', sh).value = o.k; toast('Código leído: tocá Conectar'); } };
      $('#sBack', sh).onclick = () => syncForm('start');
      $('#sS', sh).onclick = async () => {
        const url = $('#sU', sh).value.trim(), token = $('#sT', sh).value.trim();
        if (!/^https:\/\/script\.google(usercontent)?\.com\//.test(url)) return toast('La dirección tiene que ser de script.google.com');
        if (!token) return toast('Escribí la clave del script');
        S.sync = { ...S.sync, sheet: '', url, token, status: 'pending', msg: '' };
        markAllDirty(); persist(); closeSheet(); render();
        const ok = await syncNow(true);
        toast(ok ? 'Conectado y sincronizado' : 'No se pudo conectar: ' + (S.sync.msg || 'revisá la dirección'));
      };
    });
    return;
  }

  openSheet(`<h2>${many() ? "Compartir entre todos" : "Compartir entre los dos"}</h2>
    <p class="note" style="margin-top:-6px">Cada uno entra con su cuenta de Google y los dos usan el mismo documento en Drive.</p>
    <div class="menu" style="margin-top:16px">
      <button class="menu-btn" id="oCreate">${dot('#4F6D9A', 'lg', 61)}<div class="txt"><b>Crear el documento</b><span>Si sos el primero: se crea en tu Drive y se comparte con ${esc(oName)}</span></div><span class="chev">›</span></button>
      <button class="menu-btn" id="oJoin">${dot('#D98BA6', 'lg', 62)}<div class="txt"><b>Unirme con Google</b><span>Si ${esc(oName)} ya lo creó y te lo compartió</span></div><span class="chev">›</span></button>
    </div>
    <button class="lock-link" id="oSheet" style="display:block;margin:18px auto 0">Usar una hoja con script (avanzado)</button>`, sh => {
    $('#oCreate', sh).onclick = () => syncForm('gcreate');
    $('#oJoin', sh).onclick = () => syncForm('gjoin');
    $('#oSheet', sh).onclick = () => syncForm('sheet');
  });
}
const GICON = '<svg class="gicon" viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.6 5.4 2.6 13.2l7.9 6.2C12.4 13.6 17.7 9.5 24 9.5z"/><path fill="#4285F4" d="M46.1 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.4c-.5 2.9-2.2 5.3-4.6 6.9l7.4 5.7c4.3-4 6.9-9.9 6.9-17.1z"/><path fill="#FBBC05" d="M10.5 28.6c-.5-1.4-.8-3-.8-4.6s.3-3.2.8-4.6l-7.9-6.2C.9 16.6 0 20.2 0 24s.9 7.4 2.6 10.8l7.9-6.2z"/><path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.4-5.7c-2.1 1.4-4.8 2.3-8.5 2.3-6.3 0-11.6-4.1-13.5-9.9l-7.9 6.2C6.6 42.6 14.6 48 24 48z"/></svg>';

/* ---------------- cuentas: quién sos + PIN ---------------- */
// El PIN se guarda como hash SHA-256 en la tabla "usuarios" (se sincroniza, así cada uno
// puede entrar con su PIN en cualquiera de los dos celulares). La persona activa (S.me) es de este teléfono.
// los demás (todos menos yo), y cómo nombrarlos: "Ella" o "Ella, Graciela y Martín"
const othersOf = w => people().filter(p => p.id !== w);
const othersTxt = () => listY(othersOf(S.me || '1').map(p => p.name)) || 'tu pareja';
const userRec = w => (S.usuarios || {})[w] || null;
const hasPin = w => !!(userRec(w) && userRec(w).pin && !userRec(w).deleted);

async function hashPin(who, pin) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`hogar|${who}|${pin}`));
  return [...new Uint8Array(d)].map(b => b.toString(16).padStart(2, '0')).join('');
}

const LK = { on: false, step: 'pick', who: null, pin: '', first: '', cancel: false, msg: '' };

function showLock(step, who, cancel = false) {
  Object.assign(LK, { on: true, step, who: who || null, pin: '', first: '', cancel, msg: '' });
  if (sheetOpen()) closeSheet();
  $('#lock').classList.add('on'); document.body.classList.add('locked');
  renderLock();
}
function hideLock() { LK.on = false; $('#lock').classList.remove('on'); document.body.classList.remove('locked'); setTimeout(() => maybeMonthlyCheck(), 600); }

function renderLock() {
  const c = C(), el = $('#lock');
  const wash = `<svg class="lock-wash" viewBox="0 0 400 800" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
    <path d="${blob(330, 90, 170, 120, 41)}" fill="#A9BEDD" fill-opacity=".5" filter="url(#wash)"/>
    <path d="${blob(60, 160, 120, 90, 42)}" fill="#E3B9C9" fill-opacity=".5" filter="url(#wash)"/>
    <path d="${blob(380, 260, 90, 70, 43)}" fill="#E9D29A" fill-opacity=".5" filter="url(#wash)"/>
    <path d="${blob(40, 760, 160, 110, 44)}" fill="#9FC3A8" fill-opacity=".45" filter="url(#wash)"/></svg>`;
  if (LK.step === 'pick') {
    el.innerHTML = `${wash}<div class="lock-in">
      <div class="lock-brand"><img src="icon.png" alt=""><h1>Hogar</h1><p>Presupuesto compartido</p></div>
      <h2>¿Quién sos?</h2>
      <div class="who-pick ${people().length > 2 ? 'many' : ''}">
        ${people().map(p => `<button data-lk="pick" data-w="${p.id}">${pdot(p.id, 'xl')}<b>${esc(p.name)}</b><span>${hasPin(p.id) ? 'Entrar con PIN' : 'Crear PIN'}</span></button>`).join('')}
      </div>
      <p class="lock-note">Cada uno entra con su PIN. Lo que cargue uno lo ven los demás${syncOn() ? '' : ' una vez que conecten los celulares en Ajustes'}.</p>
      ${LK.cancel ? '<button class="btn soft" data-lk="cancel" style="margin-top:14px">Cancelar</button>' : ''}</div>`;
    return;
  }
  const name = pName(LK.who);
  const title = LK.step === 'enter' ? `Hola, ${esc(name)}` : LK.step === 'create' ? 'Creá tu PIN' : 'Repetí tu PIN';
  const sub = LK.step === 'enter' ? 'Ingresá tu PIN' : LK.step === 'create' ? `${esc(name)}, elegí 4 números para entrar` : 'Para confirmar';
  const dots = [0, 1, 2, 3].map(i => `<i class="${i < LK.pin.length ? 'on' : ''}"></i>`).join('');
  const key = k => `<button class="key" data-lk="key" data-k="${k}">${k}</button>`;
  el.innerHTML = `${wash}<div class="lock-in">
    <div class="lock-who">${pdot(LK.who, 'xl')}</div>
    <h2>${title}</h2><p class="lock-sub ${LK.msg ? 'err' : ''}">${LK.msg || sub}</p>
    <div class="pin-dots" id="pinDots">${dots}</div>
    <div class="keypad">${[1, 2, 3, 4, 5, 6, 7, 8, 9].map(key).join('')}
      <button class="key soft" data-lk="back" aria-label="Volver">${LK.cancel || LK.step !== 'enter' || !S.me ? 'Volver' : 'Otra<br>persona'}</button>
      ${key(0)}<button class="key soft" data-lk="del" aria-label="Borrar"><svg viewBox="0 0 24 24"><path d="M9 6h11v12H9l-6-6z M13 10l4 4M17 10l-4 4"/></svg></button></div>
    ${LK.step === 'enter' ? `<button class="lock-link" data-lk="forgot">Olvidé mi PIN</button>` : ''}</div>`;
}

async function lockKey(k) {
  if (LK.pin.length >= 4) return;
  LK.pin += k; LK.msg = ''; renderLock();
  if (LK.pin.length < 4) return;
  await new Promise(r => setTimeout(r, 120));
  if (LK.step === 'enter') {
    const ok = (await hashPin(LK.who, LK.pin)) === userRec(LK.who).pin;
    if (ok) return unlock(LK.who);
    LK.pin = ''; LK.msg = 'PIN incorrecto, probá de nuevo'; renderLock(); shake();
  } else if (LK.step === 'create') {
    LK.first = LK.pin; LK.pin = ''; LK.step = 'confirm'; renderLock();
  } else if (LK.step === 'confirm') {
    if (LK.pin !== LK.first) { LK.pin = ''; LK.first = ''; LK.step = 'create'; LK.msg = 'No coinciden, empezá de nuevo'; renderLock(); shake(); return; }
    put('usuarios', { ...(userRec(LK.who) || {}), id: LK.who, nombre: pName(LK.who), pin: await hashPin(LK.who, LK.pin), deleted: false });
    const changing = LK.cancel;
    unlock(LK.who);
    toast(changing ? 'PIN actualizado' : 'PIN creado');
  }
}
function shake() { const d = $('#pinDots'); if (d) { d.classList.remove('shake'); void d.offsetWidth; d.classList.add('shake'); } }

function unlock(who) {
  const changed = S.me !== who;
  S.me = who; persist(); hideLock();
  if (typeof oauthPending === 'function' && oauthPending()) setTimeout(oauthHelp, 700);
  if (changed) { UI.tab = 'mes'; toast(`Hola, ${pName(who)}`); }
  render();
}

document.addEventListener('click', e => {
  const b = e.target.closest('[data-lk]'); if (!b || !LK.on) return;
  const a = b.dataset.lk;
  if (a === 'pick') { const w = b.dataset.w; LK.who = w; LK.step = hasPin(w) ? 'enter' : 'create'; LK.pin = ''; LK.msg = ''; renderLock(); }
  else if (a === 'key') lockKey(b.dataset.k);
  else if (a === 'del') { LK.pin = LK.pin.slice(0, -1); renderLock(); }
  else if (a === 'back') {
    if (LK.cancel && LK.step !== 'confirm') { hideLock(); return; }
    LK.step = 'pick'; LK.pin = ''; LK.first = ''; LK.msg = ''; renderLock();
  }
  else if (a === 'cancel') hideLock();
  else if (a === 'forgot') {
    LK.msg = `Pedile a ${esc(listY(othersOf(LK.who).map(p => p.name)).replace(/ y /, ' o '))} que borre tu PIN desde Ajustes › Tu cuenta. Después creás uno nuevo.`;
    renderLock();
  }
});

function accountForm() {
  const me = S.me, O = othersOf(me), oName = othersTxt(), withPin = O.filter(p => hasPin(p.id));
  openSheet(`<h2>Tu cuenta</h2>
    <div class="acct">${pdot(me, 'xl')}<div><b>${esc(pName(me))}</b>
      <span>${syncOn() ? `Conectados: ve lo que carga ${esc(oName)} y viceversa` : 'Todavía sin conectar con ' + esc(oName)}</span></div></div>
    ${gLogged() ? `<div class="gacct" style="margin-bottom:14px">${GICON}<div><b>${esc(S.google.email || 'Cuenta de Google')}</b><span>Entraste con Google</span></div><button class="lock-link" id="aGout">Salir</button></div>` : ''}
    <button class="toggle ${S.lockOnOpen !== false ? 'on' : ''}" id="aLock"><span class="sw"></span><span><b>Pedir PIN al abrir la app</b>
      También al volver después de un minuto</span></button>
    ${WEB ? `<p class="note">Avisos: mientras tenés Hogar abierta, te mostramos lo que carga ${esc(oName)}. Con la app cerrada no llegan notificaciones.</p>` : `<button class="toggle ${S.avisos !== false ? 'on' : ''}" id="aNotif"><span class="sw"></span><span><b>Avisarme lo que carga ${esc(oName)}</b>
      Con una notificación, aunque la app esté cerrada</span></button>`}
    <div class="stack">
      <button class="btn" id="aPin">Cambiar mi PIN</button>
      <button class="btn soft" id="aSwitch">Cambiar de persona</button>
      ${withPin.map(p => `<button class="btn danger aReset" data-w="${p.id}">Borrar el PIN de ${esc(p.name)}</button>`).join('')}
    </div>
    ${withPin.length ? `<p class="note" style="margin-top:10px">Si alguien se olvidó su PIN, borralo y va a poder crear uno nuevo.</p>` : ''}`, sh => {
    const go = $('#aGout', sh);
    if (go) go.onclick = () => confirmDlg('¿Salir de Google en este celular?', 'Deja de sincronizar hasta que vuelvas a entrar.', 'Salir', () => { S.google = null; persist(); syncBackground(); render(); toast('Saliste de Google'); });
    $('#aLock', sh).onclick = e => { S.lockOnOpen = S.lockOnOpen === false; e.currentTarget.classList.toggle('on', S.lockOnOpen); persist(); };
    if ($('#aNotif', sh)) $('#aNotif', sh).onclick = e => { S.avisos = S.avisos === false; e.currentTarget.classList.toggle('on', S.avisos); persist(); syncBackground();
      toast(S.avisos ? `Te vamos a avisar lo que cargue ${oName}` : 'Avisos apagados en este celular'); };
    $('#aPin', sh).onclick = () => showLock('create', me, true);
    $('#aSwitch', sh).onclick = () => showLock('pick', null, true);
    $$('.aReset', sh).forEach(b => b.onclick = () => { const w = b.dataset.w, n = pName(w);
      confirmDlg(`¿Borrar el PIN de ${esc(n)}?`, `La próxima vez que entre va a tener que crear uno nuevo.`, 'Sí, borrar', () => {
        put('usuarios', { ...userRec(w), pin: '' }); toast(`PIN de ${n} borrado`); render();
      }); });
  });
}

// bloqueo al volver a la app
let hiddenAt = 0;
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { hiddenAt = Date.now(); return; }
  if (hiddenAt && Date.now() - hiddenAt > 60000 && !oauthPending()) { playSplash(); setTimeout(() => maybeMonthlyCheck(), SPT.end * 1000 + 400); }
  else setTimeout(() => maybeMonthlyCheck(), 500);
  if (!LK.on && S.me && S.lockOnOpen !== false && hasPin(S.me) && hiddenAt && Date.now() - hiddenAt > 60000) showLock('enter', S.me);
});

/* ---------------- invitación ---------------- */
function inviteCode() { return 'HOGAR-' + btoa(unescape(encodeURIComponent(JSON.stringify({ u: S.sync.url, k: S.sync.token })))); }
function parseInvite(txt) {
  const m = String(txt || '').match(/HOGAR-([A-Za-z0-9+/=]+)/);
  if (!m) return null;
  try { const o = JSON.parse(decodeURIComponent(escape(atob(m[1])))); return o.u && o.k ? o : null; } catch (e) { return null; }
}
function shareInvite() {
  const oName = othersTxt();
  const text = `${oName}: para ver y cargar los gastos del hogar, abrí la app Hogar › Ajustes › Compartir entre los dos y pegá este código:\n\n${inviteCode()}`;
  if (window.AndroidBridge && AndroidBridge.shareText) AndroidBridge.shareText(text);
  else if (navigator.share) navigator.share({ text }).catch(() => {});
  else if (navigator.clipboard) navigator.clipboard.writeText(text).then(() => toast('Código copiado'), () => toast('No se pudo copiar'));
}

/* ---------------- exportar ---------------- */
function exportCSV() {
  const P = allPeople().filter(p => !p.deleted), rows = [['Fecha', 'Concepto', 'Categoría', 'Tipo', 'Estado', 'Monto', ...P.map(p => `Paga ${p.name}`), 'Nota', 'Cargó']];
  live('movimientos').sort((a, b) => a.fecha.localeCompare(b.fecha)).forEach(x => {
    const sp = split(x);
    rows.push([x.fecha, x.concepto, x.cat, nameOf(x.tipo), x.plan ? 'Previsto' : 'Pagado', x.monto, ...P.map(p => Math.round(sp[p.id] || 0)), x.nota || '', byName(x.por) || (String(x.id).startsWith('seed-') ? 'Excel' : '')]);
  });
  const csv = '﻿' + rows.map(r => r.map(v => typeof v === 'number' ? String(v).replace('.', ',') : `"${String(v).replace(/"/g, '""')}"`).join(';')).join('\r\n');
  if (window.AndroidBridge && AndroidBridge.shareFile) { AndroidBridge.shareFile('gastos-hogar.csv', csv); return; }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' })); a.download = 'gastos-hogar.csv'; a.click();
}

/* ---------------- sincronización ---------------- */
const pending = {}; let reqSeq = 0;
window.__httpCallback = (id, status, text) => { const p = pending[id]; if (p) { delete pending[id]; p({ status, text }); } };
function http(method, url, body, ctype) {
  ctype = ctype || 'text/plain;charset=utf-8';
  if (window.AndroidBridge && AndroidBridge.requestCT) {
    return new Promise(res => { const id = 'r' + (++reqSeq); pending[id] = res; AndroidBridge.requestCT(id, method, url, body || '', ctype); });
  }
  if (window.AndroidBridge && AndroidBridge.request) {
    return new Promise(res => { const id = 'r' + (++reqSeq); pending[id] = res; AndroidBridge.request(id, method, url, body || ''); });
  }
  return fetch(url, { method, body, headers: body ? { 'Content-Type': ctype } : undefined, redirect: 'follow', cache: 'no-store' })
    .then(async r => ({ status: r.status, text: await r.text() }), e => ({ status: 0, text: String(e) }));
}

function markAllDirty() {
  for (const t of ['movimientos', 'presupuesto', 'ingresos', 'usuarios', 'ahorros']) for (const id of Object.keys(S[t] || {})) (S.dirty[t] ||= {})[id] = 1;
  (S.dirty.config ||= {}).config = 1;
}

const syncOn = () => !!(S.sync.sheet || S.sync.url);
const syncMode = () => S.sync.sheet ? 'google' : 'sheet';

let syncTimer = null, syncing = false, syncAgain = false;
function scheduleSync() {
  if (!syncOn()) return;
  S.sync.status = 'pending'; renderTopSafe();
  clearTimeout(syncTimer); syncTimer = setTimeout(() => syncNow(false), 1500);
}
const renderTopSafe = () => { try { renderTop(); } catch (e) {} };
let renderPending = false;
const typingInView = () => { const a = document.activeElement; return !!(a && /INPUT|SELECT|TEXTAREA/.test(a.tagName) && $('#view').contains(a)); };
function renderSoon() { if (typingInView()) { renderPending = true; renderTopSafe(); } else render(); }
document.addEventListener('focusout', () => { if (renderPending) setTimeout(() => { if (renderPending && !typingInView() && !sheetOpen()) { renderPending = false; render(); } }, 80); });

// Fusiona registros que vienen de afuera (gana el más reciente; lo cambiado acá y no enviado se respeta)
const autorOf = (t, r) => r.editadoPor || r.por || (t === 'ahorros' ? r.who : '') || '';
function novedad(t, r, cur) {
  const mes = m => (MESES[(+m || 1) - 1] || '').toLowerCase();
  if (t === 'movimientos') return r.deleted ? `borró ${r.concepto}` : `${cur ? 'editó' : r.plan ? 'previó' : 'cargó'} ${r.concepto} · ${money(r.monto)}`;
  if (t === 'presupuesto') return r.deleted ? `sacó del presupuesto ${r.concepto}` : `${cur ? 'cambió en el presupuesto' : 'sumó al presupuesto'} ${r.concepto} · ${money(r.monto)}`;
  if (t === 'ingresos') return `cargó los ingresos de ${mes(r.month)}`;
  if (t === 'ahorros' && !r.deleted) return r.ok ? `tildó que ahorró ${money(r.monto)} en ${mes(String(r.ym).slice(5))}` : `tildó que no ahorró en ${mes(String(r.ym).slice(5))}`;
  return '';
}
let novedades = [];
function mergeIncoming(data) {
  let fromOther = 0;
  for (const t of TABLES) {
    for (const r of (data[t] || [])) {
      if (!r || !r.id) continue;
      delete r.quien; delete r.estado; delete r.cargo;
      // gana el dato más reciente; si el de afuera es más nuevo, el cambio pendiente de acá ya quedó viejo
      if (t === 'config') { if ((r.updatedAt || 0) > (S.config.updatedAt || 0)) { S.config = r; if (S.dirty.config) delete S.dirty.config.config; } continue; }
      S[t] ||= {};
      const cur = S[t][r.id];
      if (!cur || (r.updatedAt || 0) > (cur.updatedAt || 0)) {
        if (S.dirty[t]) delete S.dirty[t][r.id];
        if (S.me && S.sync.last && autorOf(t, r) && autorOf(t, r) !== S.me && !(cur && cur.deleted && r.deleted)) {
          const n = novedad(t, r, cur && !cur.deleted); if (n) { novedades.push({ who: autorOf(t, r), txt: n }); fromOther++; }
        }
        S[t][r.id] = r;
      }
    }
  }
  return fromOther;
}

async function syncNow(manual) {
  if (!syncOn()) { if (manual) toast('Conectá con tu pareja en Ajustes › Compartir entre los dos'); return false; }
  if (syncMode() === 'google' && !gLogged()) { S.sync.status = 'error'; S.sync.msg = WEB && S.google && S.google.needs ? 'Volvé a entrar con Google en Ajustes › Compartir' : 'Entrá con Google en Ajustes › Compartir'; renderTopSafe(); return false; }
  if (syncing) { syncAgain = true; return false; }
  syncing = true;
  let ok = false, fromOther = 0;
  try {
    fromOther = syncMode() === 'google' ? await syncGoogle() : await syncSheet();
    S.sync.status = Object.values(S.dirty).some(o => Object.keys(o).length) ? 'pending' : 'ok';
    S.sync.last = Date.now(); S.sync.msg = ''; ok = true;
    if (LK.on && !LK.pin && (LK.step === 'pick' || (LK.step === 'create' && !LK.cancel && hasPin(LK.who)))) { if (LK.step === 'create') LK.step = 'enter'; renderLock(); }
    if (novedades.length) {
      const nv = novedades; novedades = [];
      const quien = listY([...new Set(nv.map(n => n.who))].map(pName));
      setTimeout(() => toast(nv.length === 1 ? `${quien} ${nv[0].txt}` : `${nv.length} novedades de ${quien}: ${nv.slice(0, 2).map(n => n.txt).join(' · ')}${nv.length > 2 ? '…' : ''}`), 300);
    }
    syncBackground();
  } catch (e) {
    S.sync.status = 'error'; S.sync.msg = e.message || String(e);
  }
  persist(); syncing = false;
  if (!sheetOpen()) renderSoon(); else renderTopSafe();
  if (syncAgain) { syncAgain = false; scheduleSync(); }
  return ok;
}

// le pasa a Android lo necesario para buscar novedades con la app cerrada y avisar con notificaciones
function syncBackground() {
  if (!window.AndroidBridge || !AndroidBridge.setBackground) return;
  const on = syncMode() === 'google' && !!(S.google && S.google.refresh && S.sync.sheet && S.me) && S.avisos !== false;
  let seen = Date.now() - 5 * 60000;   // si todavía no hay nada de la otra persona, avisar desde ahora
  if (on) for (const t of ['movimientos', 'presupuesto', 'ingresos', 'ahorros']) for (const r of Object.values(S[t] || {})) {
    const a = autorOf(t, r); if (a && a !== S.me && (r.updatedAt || 0) > seen) seen = r.updatedAt;
  }
  const cfg = on ? { on, token: GCFG.token, sheets: GCFG.sheets, clientId: GCFG.clientId, secret: GCFG.clientSecret, refresh: S.google.refresh, sheet: S.sync.sheet, me: S.me, n1: pName('1'), n2: pName('2'), names: Object.fromEntries(allPeople().map(p => [p.id, p.name])), seen } : { on: false };
  try { AndroidBridge.setBackground(JSON.stringify(cfg)); } catch (e) { /* */ }
}

/* ---- modo hoja de Google (avanzado) ---- */
async function syncSheet() {
  const sent = {}, changes = {};
  for (const t of TABLES) {
    const ids = Object.keys(S.dirty[t] || {});
    if (!ids.length) continue;
    sent[t] = {};
    changes[t] = ids.map(id => {
      const r = t === 'config' ? S.config : S[t][id];
      sent[t][id] = r && r.updatedAt;
      return r && { ...r, quien: r.tipo ? nameOf(r.tipo) : undefined, estado: t === 'movimientos' ? (r.plan ? 'previsto' : 'pagado') : undefined,
        cargo: r.por ? pName(r.por) : undefined };
    }).filter(Boolean);
  }
  const res = await http('POST', S.sync.url, JSON.stringify({ token: S.sync.token, changes }));
  let data; try { data = JSON.parse(res.text); } catch (e) { throw new Error(res.status === 200 ? 'respuesta inválida (¿la implementación es "Cualquier usuario"?)' : 'error ' + res.status); }
  if (!data.ok) throw new Error(data.error === 'clave' ? 'clave incorrecta' : (data.error || 'error del servidor'));
  for (const t in sent) for (const id in sent[t]) {
    const cur = t === 'config' ? S.config : S[t][id];
    if (!cur || cur.updatedAt === sent[t][id]) delete S.dirty[t][id];
  }
  return mergeIncoming(data.data);
}

const b64u = u8 => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
const unb64u = s => { s = s.replace(/-/g, '+').replace(/_/g, '/'); while (s.length % 4) s += '='; const b = atob(s), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; };

/* ---- modo Google: login con la cuenta de Google + documento en Drive ----
   OAuth 2.0 con PKCE (cliente Android, sin secreto). Se abre el navegador del sistema y Google
   vuelve a la app por ar.hogar.presupuesto:/oauth2redirect. Permisos: solo los archivos que crea la app
   (drive.file) y las planillas a las que la cuenta tenga acceso (spreadsheets). */
const GCFG = Object.assign({
  clientId: (window.HOGAR_CONFIG || {}).googleClientId || '',
  clientSecret: (window.HOGAR_CONFIG || {}).googleClientSecret || '',
  auth: 'https://accounts.google.com/o/oauth2/v2/auth',
  token: 'https://oauth2.googleapis.com/token',
  sheets: 'https://sheets.googleapis.com/v4/spreadsheets',
  drive: 'https://www.googleapis.com/drive/v3/files',
  webRedirect: (window.HOGAR_CONFIG || {}).webRedirect || '',
}, window.__G || {});
// Versión web (iPhone/Safari): sin refresh token; Google devuelve el acceso a la misma página
const WEB = !!(window.HOGAR_CONFIG || {}).web;
const gLogged = () => { const g = S.google || {}; return WEB ? !!(g.email && !g.needs) : !!g.refresh; };
const G_SCOPES = 'openid email profile https://www.googleapis.com/auth/drive.file https://www.googleapis.com/auth/spreadsheets';
const SHEET_TABS = {
  movimientos: { fields: ['fecha', 'concepto', 'cat', 'quien', 'estado', 'monto', 'nota', 'cargo'], titles: ['Fecha', 'Concepto', 'Categoría', 'De quién', 'Estado', 'Monto', 'Nota', 'Cargó'] },
  presupuesto: { fields: ['concepto', 'cat', 'quien', 'monto', 'freq'], titles: ['Concepto', 'Categoría', 'De quién', 'Monto', 'Cada cuántos meses'] },
  ingresos: { fields: ['year', 'month', 's1', 's2', 'x1', 'x2'], titles: ['Año', 'Mes', 'Sueldo 1', 'Sueldo 2', 'Extra 1', 'Extra 2'] },
  config: { fields: ['n1', 'n2', 'base1', 'base2'], titles: ['Persona 1', 'Persona 2', 'Sueldo base 1', 'Sueldo base 2'] },
  usuarios: { fields: ['nombre', 'email'], titles: ['Persona', 'Correo'] },
  ahorros: { fields: ['ym', 'quien', 'estado', 'monto'], titles: ['Mes', 'Quién', '¿Ahorró?', 'Monto'] },
  compras: { fields: ['lista', 'nombre', 'cant', 'precio', 'estado'], titles: ['Lista', 'Producto', 'Cantidad', 'Precio', 'En el carrito'] },
};
const colL = n => { let s = ''; n++; while (n) { const r = (n - 1) % 26; s = String.fromCharCode(65 + r) + s; n = Math.floor((n - 1) / 26); } return s; };

function b64urlBytes(n) { const u = crypto.getRandomValues(new Uint8Array(n)); return b64u(u); }
async function pkceChallenge(v) { return b64u(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(v)))); }
const form = o => Object.entries(o).map(([k, v]) => encodeURIComponent(k) + '=' + encodeURIComponent(v)).join('&');
function jwtEmail(idt) { try { return JSON.parse(new TextDecoder().decode(unb64u(idt.split('.')[1]))).email || ''; } catch (e) { return ''; } }

let oauthWait = null;
async function googleLogin(hint) {
  if (!GCFG.clientId) throw new Error('Falta registrar la app en Google (ID de cliente). Ver LEEME.');
  if (WEB) return webLogin('select_account', hint);
  const verifier = b64urlBytes(48), state = b64urlBytes(16);
  // Google vuelve a una dirección local del teléfono que la app escucha un momento
  const port = window.AndroidBridge && AndroidBridge.startLoopback ? AndroidBridge.startLoopback() : 9;
  if (port < 0) throw new Error('No se pudo preparar el ingreso con Google, probá de nuevo');
  const redirect = 'http://127.0.0.1:' + port;
  const url = GCFG.auth + '?' + form({ client_id: GCFG.clientId, redirect_uri: redirect, response_type: 'code', scope: G_SCOPES,
    code_challenge: await pkceChallenge(verifier), code_challenge_method: 'S256', state, access_type: 'offline', prompt: 'consent select_account',
    ...(hint ? { login_hint: hint } : {}) });
  localStorage.setItem('hogar.oauth', JSON.stringify({ verifier, state, redirect, t: Date.now() }));
  if (oauthWait) { try { oauthWait.rej(new Error('Se empezó otro ingreso')); } catch (e) { /* */ } }
  const p = new Promise((res, rej) => { oauthWait = { res, rej }; });
  if (window.AndroidBridge && AndroidBridge.openUrl) AndroidBridge.openUrl(url); else window.open(url, '_blank');
  return completeLogin(await p);
}
async function completeLogin(back) {
  try { if (window.AndroidBridge && AndroidBridge.stopLogin) AndroidBridge.stopLogin(); } catch (e) { /* */ }
  let st = {}; try { st = JSON.parse(localStorage.getItem('hogar.oauth') || '{}'); } catch (e) { /* */ }
  localStorage.removeItem('hogar.oauth');
  const q = new URL(String(back).replace(/^ar\.hogar\.presupuesto:\/*/, 'https://x/')).searchParams;
  if (q.get('error')) throw new Error(q.get('error') === 'access_denied' ? 'Cancelaste el ingreso con Google' : 'Google: ' + q.get('error'));
  if (!st.state || q.get('state') !== st.state) throw new Error('Respuesta de Google inválida, probá de nuevo');
  const r = await http('POST', GCFG.token, form({ code: q.get('code'), client_id: GCFG.clientId, client_secret: GCFG.clientSecret, redirect_uri: st.redirect, grant_type: 'authorization_code', code_verifier: st.verifier }), 'application/x-www-form-urlencoded');
  let j; try { j = JSON.parse(r.text); } catch (e) { throw new Error('No se pudo completar el ingreso (' + r.status + ')'); }
  if (!j.access_token) throw new Error('Google no dio acceso: ' + (j.error_description || j.error || r.status));
  const email = jwtEmail(j.id_token || '');
  S.google = { email, access: j.access_token, exp: Date.now() + (j.expires_in - 60) * 1000, refresh: j.refresh_token || (S.google || {}).refresh || '' };
  persist();
  if (S.me && email) put('usuarios', { ...(userRec(S.me) || { id: S.me }), id: S.me, nombre: pName(S.me), email });
  return email;
}
// Google vuelve a la app con el código
window.__oauthRedirect = uri => {
  clearTimeout(oauthHelpT);
  if (sheetOpen() && $('#oaAgain')) closeSheet();
  const w = oauthWait; oauthWait = null;
  if (w) w.res(uri);
  else completeLogin(uri).then(e => { toast('Entraste con Google' + (e ? ': ' + e : '')); if (sheetOpen()) syncForm(); else render(); }, err => toast(err.message));
};
// Si Android cerró la app mientras se entraba con Google, al volver se retoma la escucha en la misma dirección
function oauthPending() { try { const st = JSON.parse(localStorage.getItem('hogar.oauth') || 'null'); return st && Date.now() - st.t < 20 * 60000 ? st : null; } catch (e) { return null; } }
function resumeOAuth() {
  const st = oauthPending();
  if (!st || !window.AndroidBridge || !AndroidBridge.listenPort) return false;
  const port = +new URL(st.redirect).port;
  return port > 0 && AndroidBridge.listenPort(port) === port;
}
let oauthHelpT = null;
function oauthHelp() {
  if (!oauthPending() || LK.on) return;
  openSheet(`<h2>Terminá de entrar con Google</h2>
    <p class="note" style="font-size:16px">Si en la página de Google ves <b>"No se puede acceder a este sitio"</b>, volvé a esa página y tocá <b>Volver a cargar</b>: la app ya está lista para recibir la respuesta.</p>
    <p class="note" style="font-size:16px">Si ves <b>"Google no verificó esta app"</b>, tocá <b>Avanzado</b> y después <b>Ir a Hogar (no seguro)</b>.</p>
    <div class="stack" style="margin-top:18px"><button class="btn" id="oaAgain">Empezar de nuevo</button><button class="btn soft" id="oaCancel">Cancelar</button></div>`, sh => {
    $('#oaAgain', sh).onclick = async () => { closeSheet(); try { await googleLogin(); toast('Entraste como ' + (S.google.email || 'tu cuenta')); syncForm(); } catch (e) { toast(e.message); } };
    $('#oaCancel', sh).onclick = () => { localStorage.removeItem('hogar.oauth'); try { AndroidBridge.stopLogin(); } catch (e) { /* */ } window.__oauthCancel(); closeSheet(); };
  });
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden) return;
  resumeOAuth();
  clearTimeout(oauthHelpT);
  if (oauthPending()) oauthHelpT = setTimeout(() => { if (oauthPending() && !document.hidden) oauthHelp(); }, 4000);
});
window.__oauthCancel = () => { const w = oauthWait; oauthWait = null; if (w) w.rej(new Error('Ingreso con Google cancelado')); };

/* --- ingreso con Google en la versión web: Google vuelve a esta misma página con el acceso en el #fragmento --- */
function webLogin(prompt, hint) {
  const state = b64urlBytes(16);
  localStorage.setItem('hogar.oauthweb', JSON.stringify({ state, t: Date.now(), reopen: sheetOpen(), unlocked: !LK.on, silent: prompt === 'none' }));
  location.assign(GCFG.auth + '?' + form({ client_id: GCFG.clientId, redirect_uri: GCFG.webRedirect, response_type: 'token', scope: G_SCOPES,
    state, include_granted_scopes: 'true', prompt, ...(hint ? { login_hint: hint } : {}) }));
  return new Promise(() => {});
}
function webSilentRenew() {
  const g = S.google || {};
  if (!WEB || !g.email || g.needs || document.hidden || sheetOpen() || LK.on || typingInView()) return false;
  const last = +localStorage.getItem('hogar.silentT') || 0;
  if (Date.now() - last < 10 * 60000) return false;
  localStorage.setItem('hogar.silentT', String(Date.now()));
  webLogin('none', g.email);
  return true;
}
function webOAuthReturn() {
  if (!WEB || !/[#&](access_token|error)=/.test(location.hash)) return null;
  const q = new URLSearchParams(location.hash.slice(1));
  history.replaceState(null, '', location.pathname + location.search);
  let st = {}; try { st = JSON.parse(localStorage.getItem('hogar.oauthweb') || '{}'); } catch (e) { /* */ }
  localStorage.removeItem('hogar.oauthweb');
  const fresh = st.t && Date.now() - st.t < 5 * 60000;
  if (!st.state || q.get('state') !== st.state) return { st, fresh, err: 'Respuesta de Google inválida, probá de nuevo' };
  const err = q.get('error');
  if (err) {
    if (st.silent) { S.google = { ...(S.google || {}), needs: true, access: '' }; persist(); return { st, fresh, err: 'Volvé a entrar con Google para seguir sincronizando' }; }
    return { st, fresh, err: err === 'access_denied' ? 'Cancelaste el ingreso con Google' : 'Google: ' + err };
  }
  S.google = { ...(S.google || {}), access: q.get('access_token'), exp: Date.now() + ((+q.get('expires_in') || 3600) - 60) * 1000, needs: false };
  persist();
  return { st, fresh, ok: true };
}
async function webAfterLogin(r) {
  if (!r) return;
  if (r.err) { if (!r.st.silent || sheetOpen() === false) toast(r.err); return; }
  try {
    const res = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', { headers: { Authorization: 'Bearer ' + S.google.access } });
    const u = await res.json();
    if (u.email) {
      S.google.email = u.email; persist();
      if (S.me) put('usuarios', { ...(userRec(S.me) || { id: S.me }), id: S.me, nombre: pName(S.me), email: u.email });
    }
  } catch (e) { /* sin conexión: queda el correo anterior */ }
  if (!r.st.silent) toast('Entraste como ' + (S.google.email || 'tu cuenta'));
  if (r.st.reopen && !LK.on) syncForm(); else render();
  if (syncOn()) syncNow(false);
}

async function gToken() {
  const g = S.google || {};
  if (WEB) {
    if (g.access && Date.now() < g.exp) return g.access;
    if (webSilentRenew()) throw new Error('Reconectando con Google…');
    throw new Error(g.needs ? 'Volvé a entrar con Google' : 'La sesión de Google venció: tocá Sincronizar');
  }
  if (g.access && Date.now() < g.exp) return g.access;
  if (!g.refresh) throw new Error('Volvé a entrar con Google');
  const r = await http('POST', GCFG.token, form({ client_id: GCFG.clientId, client_secret: GCFG.clientSecret, grant_type: 'refresh_token', refresh_token: g.refresh }), 'application/x-www-form-urlencoded');
  let j; try { j = JSON.parse(r.text); } catch (e) { throw new Error(r.status ? 'error ' + r.status + ' con Google' : 'sin conexión'); }
  if (!j.access_token) { if (j.error === 'invalid_grant') { S.google = { ...g, refresh: '', access: '' }; persist(); } throw new Error('Volvé a entrar con Google'); }
  S.google = { ...g, access: j.access_token, exp: Date.now() + (j.expires_in - 60) * 1000 };
  persist();
  return j.access_token;
}
async function gapi(method, url, body) {
  const tok = await gToken();
  const r = await httpAuth(method, url, body ? JSON.stringify(body) : '', tok);
  let j = null; try { j = r.text ? JSON.parse(r.text) : {}; } catch (e) { /* */ }
  if (r.status === 401) { S.google.exp = 0; persist(); throw new Error('La sesión de Google venció, volvé a sincronizar'); }
  if (r.status === 403 || r.status === 404) throw new Error(r.status === 404 ? 'No se encontró el documento (¿lo borraron?)' : 'Tu cuenta de Google no tiene acceso al documento');
  if (r.status < 200 || r.status >= 300) throw new Error('Google respondió ' + r.status + (j && j.error && j.error.message ? ': ' + j.error.message : ''));
  return j || {};
}
function httpAuth(method, url, body, tok) {
  if (window.AndroidBridge && AndroidBridge.requestAuth) {
    return new Promise(res => { const id = 'r' + (++reqSeq); pending[id] = res; AndroidBridge.requestAuth(id, method, url, body || '', 'application/json', 'Bearer ' + tok); });
  }
  return fetch(url, { method, body: body || undefined, headers: { 'Authorization': 'Bearer ' + tok, ...(body ? { 'Content-Type': 'application/json' } : {}) }, cache: 'no-store' })
    .then(async r => ({ status: r.status, text: await r.text() }), e => ({ status: 0, text: String(e) }));
}

const rowOf = (t, r) => {
  const f = SHEET_TABS[t].fields, ext = t === 'ahorros' ? { quien: byName(r.who), estado: r.ok ? 'sí' : 'no' }
    : t === 'compras' ? { lista: LISTAS[r.lista] || r.lista, estado: r.carrito ? 'sí' : '' }
    : { quien: r.tipo ? nameOf(r.tipo) : '', estado: t === 'movimientos' ? (r.plan ? 'previsto' : 'pagado') : '', cargo: byName(r.por) };
  const clean = { ...r }; delete clean.quien; delete clean.estado; delete clean.cargo;
  return [r.id, (r.updatedAt || 0) > 1000 ? new Date(r.updatedAt).toLocaleString('es-AR', { dateStyle: 'short', timeStyle: 'short' }) : 'del Excel', r.deleted ? 'sí' : '']
    .concat(f.map(k => { const v = k in ext ? ext[k] : r[k]; return v === undefined || v === null ? '' : v; }))
    .concat([JSON.stringify(clean)]);
};

async function createHogarSheet(partnerEmail) {
  const c = C();
  const sheets = Object.keys(SHEET_TABS).map((t, i) => ({
    properties: { sheetId: i + 1, title: t, gridProperties: { frozenRowCount: 1 } },
    data: [{ startRow: 0, startColumn: 0, rowData: [{ values: ['id', 'Actualizado', 'Eliminado', ...SHEET_TABS[t].titles, '_json (no tocar)'].map(v => ({ userEnteredValue: { stringValue: v }, userEnteredFormat: { textFormat: { bold: true, foregroundColor: { red: 1, green: 1, blue: 1 } }, backgroundColor: { red: .10, green: .23, blue: .42 } } })) }] }],
  }));
  const ss = await gapi('POST', GCFG.sheets, { properties: { title: `Hogar – ${listY(people().map(p => p.name))} (datos de la app)`, locale: 'es_AR', timeZone: 'America/Argentina/Buenos_Aires' }, sheets });
  // ocultar columnas técnicas (id y _json)
  try {
    await gapi('POST', `${GCFG.sheets}/${ss.spreadsheetId}:batchUpdate`, { requests: Object.keys(SHEET_TABS).flatMap((t, i) => {
      const last = 3 + SHEET_TABS[t].fields.length;
      return [{ updateDimensionProperties: { range: { sheetId: i + 1, dimension: 'COLUMNS', startIndex: 0, endIndex: 1 }, properties: { hiddenByUser: true }, fields: 'hiddenByUser' } },
              { updateDimensionProperties: { range: { sheetId: i + 1, dimension: 'COLUMNS', startIndex: last, endIndex: last + 1 }, properties: { hiddenByUser: true }, fields: 'hiddenByUser' } }];
    }) });
  } catch (e) { /* no es grave */ }
  if (partnerEmail) await shareSheet(ss.spreadsheetId, partnerEmail);
  return ss.spreadsheetId;
}
async function shareSheet(id, email) {
  await gapi('POST', `${GCFG.drive}/${id}/permissions?sendNotificationEmail=true&emailMessage=${encodeURIComponent('Para compartir los gastos del hogar en la app Hogar.')}`, { role: 'writer', type: 'user', emailAddress: email });
}
const sheetIdFrom = txt => { const s = String(txt || '').trim(); const m = s.match(/\/spreadsheets\/d\/([A-Za-z0-9_-]{20,})/) || s.match(/HOGAR-G:([A-Za-z0-9_-]{20,})/) || s.match(/^([A-Za-z0-9_-]{30,})$/); return m ? m[1] : ''; };

// agrega al documento las pestañas nuevas que hayan aparecido en versiones posteriores de la app
async function ensureTabs(id) {
  const want = Object.keys(SHEET_TABS).join(',');
  if (S.sync.tabs === want + '@' + id) return;
  const info = await gapi('GET', `${GCFG.sheets}/${id}?fields=sheets.properties.title`);
  const have = new Set((info.sheets || []).map(x => x.properties.title));
  const missing = Object.keys(SHEET_TABS).filter(t => !have.has(t));
  if (missing.length) {
    await gapi('POST', `${GCFG.sheets}/${id}:batchUpdate`, { requests: missing.map(t => ({ addSheet: { properties: { title: t, gridProperties: { frozenRowCount: 1 } } } })) });
    await gapi('POST', `${GCFG.sheets}/${id}/values:batchUpdate`, { valueInputOption: 'RAW', data: missing.map(t => ({ range: `${t}!A1`, values: [['id', 'Actualizado', 'Eliminado', ...SHEET_TABS[t].titles, '_json (no tocar)']] })) });
  }
  S.sync.tabs = want + '@' + id;
}

async function syncGoogle() {
  const id = S.sync.sheet, tabs = Object.keys(SHEET_TABS);
  await ensureTabs(id);
  const got = await gapi('GET', `${GCFG.sheets}/${id}/values:batchGet?` + tabs.map(t => 'ranges=' + encodeURIComponent(t + '!A1:' + colL(3 + SHEET_TABS[t].fields.length))).join('&') + '&valueRenderOption=UNFORMATTED_VALUE');
  const pos = {}, data = {}, nrows = {}, dups = [];
  (got.valueRanges || []).forEach((vr, i) => {
    const t = tabs[i], rows = vr.values || [], last = 3 + SHEET_TABS[t].fields.length;
    pos[t] = {}; data[t] = []; nrows[t] = Math.max(rows.length, 1);
    rows.forEach((row, k) => {
      if (k === 0 || !row[0]) return;
      let r; try { r = JSON.parse(row[last]); } catch (e) { return; }
      if (!r || !r.id) return;
      const prev = pos[t][r.id];
      if (!prev || (r.updatedAt || 0) >= prev.ts) { if (prev) dups.push(`${t}!A${prev.row}:${colL(3 + SHEET_TABS[t].fields.length)}${prev.row}`); pos[t][r.id] = { row: k + 1, ts: r.updatedAt || 0 }; }
      else dups.push(`${t}!A${k + 1}:${colL(3 + SHEET_TABS[t].fields.length)}${k + 1}`);
      data[t].push(r);
    });
  });
  const snap = {};
  for (const t in S.dirty) { snap[t] = {}; for (const k in S.dirty[t]) { const r = t === 'config' ? S.config : S[t][k]; snap[t][k] = r && r.updatedAt; } }
  const fromOther = mergeIncoming(data);
  // escribir: lo que está acá y falta o es más nuevo que en el documento
  const updates = [], appends = {};
  for (const t of tabs) {
    const recs = t === 'config' ? [S.config] : Object.values(S[t]);
    for (const r of recs) {
      if (!r || !r.id) continue;
      const p = (pos[t] || {})[r.id];
      if (p && (r.updatedAt || 0) <= p.ts) continue;
      const row = rowOf(t, r);
      if (p) updates.push({ range: `${t}!A${p.row}`, values: [row] });
      else (appends[t] ||= []).push(row);
    }
  }
  if (updates.length) await gapi('POST', `${GCFG.sheets}/${id}/values:batchUpdate`, { valueInputOption: 'RAW', data: updates });
  for (const t in appends) await gapi('POST', `${GCFG.sheets}/${id}/values/${encodeURIComponent(t + '!A1')}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`, { values: appends[t] });
  // filas repetidas del mismo dato (quedan si los dos celulares lo subieron a la vez): se vacían
  if (dups.length) { try { await gapi('POST', `${GCFG.sheets}/${id}/values:batchClear`, { ranges: dups.slice(0, 200) }); } catch (e) { /* no es grave */ } }
  for (const t in snap) for (const k in snap[t]) { const r = t === 'config' ? S.config : S[t][k]; if (!r || r.updatedAt === snap[t][k]) delete S.dirty[t][k]; }
  return fromOther;
}

async function connectGoogle(mode, arg) {
  if (!gLogged()) await googleLogin();
  let sheet;
  if (mode === 'create') sheet = await createHogarSheet(arg);
  else {
    sheet = sheetIdFrom(arg);
    if (!sheet) throw new Error('Pegá el link del documento o el código que te mandaron');
    await gapi('GET', `${GCFG.sheets}/${sheet}?fields=spreadsheetId`);
  }
  S.sync = { ...S.sync, mode: 'google', sheet, clave: '', url: '', token: '', status: 'pending', msg: '', last: 0, partner: mode === 'create' ? arg : '' };
  markAllDirty(); persist();
  const ok = await syncNow(true);
  if (!ok) throw new Error(S.sync.msg || 'no se pudo sincronizar');
  return sheet;
}

function shareSheetLink() {
  const oName = othersTxt();
  const link = `https://docs.google.com/spreadsheets/d/${S.sync.sheet}/edit`;
  const text = `${oName}: para compartir los gastos del hogar, abrí la app Hogar › Ajustes › Compartir › "Unirme con Google" y pegá este link:\n\n${link}`;
  if (window.AndroidBridge && AndroidBridge.shareText) AndroidBridge.shareText(text);
  else if (navigator.share) navigator.share({ text }).catch(() => {});
  else if (navigator.clipboard) navigator.clipboard.writeText(text).then(() => toast('Mensaje copiado'), () => toast('No se pudo copiar'));
}

// compartir el documento con una persona más (por correo)
function inviteMore() {
  const pend = people().filter(p => p.id !== S.me && p.email && !(S.sync.sharedWith || []).includes(p.email.toLowerCase()));
  openSheet(`<h2>Compartir el documento</h2>
    <p class="note" style="margin-top:-6px">Le llega un mail de Google con el documento. Después, en su celular, entra a la app con ese correo y elige "Unirme con Google".</p>
    <div class="field" style="margin-top:14px"><label>Correo de Google</label><input class="input" id="iMail" type="email" inputmode="email" autocapitalize="off" placeholder="nombre@gmail.com" value="${esc((pend[0] || {}).email || '')}"></div>
    <div class="stack"><button class="btn" id="iGo">Compartir</button><button class="btn soft" data-action="close-sheet">Cancelar</button></div>
    <p class="note" style="margin-top:12px">Solo puede compartirlo quien creó el documento. Si no sos vos, pedíselo a esa persona.</p>`, sh => {
    $('#iGo', sh).onclick = async e => {
      const m = $('#iMail', sh).value.trim();
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(m)) return toast('Escribí un correo válido');
      const b = e.currentTarget; b.disabled = true; b.textContent = 'Compartiendo…';
      try {
        await shareSheet(S.sync.sheet, m);
        S.sync.sharedWith = (S.sync.sharedWith || []).concat([m.toLowerCase()]); persist();
        closeSheet(); toast(`Listo: a ${m} le llega un mail de Google`);
      } catch (err) { b.disabled = false; b.textContent = 'Compartir'; toast('No se pudo: ' + (err.message || 'solo puede compartirlo quien creó el documento')); }
    };
  });
}


/* ---------------- suscripción ----------------
   Un mes de prueba gratis por hogar y después 5 USD por mes (se cobra en pesos con Mercado Pago).
   Una suscripción alcanza para todo el hogar. Lo decide el servidor (Supabase) y acá se guarda la última
   respuesta para poder abrir la app sin internet. Instalada desde Google Play, por ahora no se cobra. */
const SUB_API = (window.HOGAR_CONFIG || {}).subApi || 'https://vhyjrzfczygtgqdavdok.supabase.co/functions/v1/hogar/';
const TRIAL_DAYS = 30, PRICE_USD = 5;
const playInstall = () => { try { return !!(window.AndroidBridge && AndroidBridge.installer && AndroidBridge.installer() === 'com.android.vending'); } catch (e) { return false; } };
// identificador del hogar: se crea una sola vez y viaja con el documento compartido.
// Si el teléfono está por unirse a un hogar y todavía no bajó sus datos, se espera para no inventar otro.
function hogarId() {
  const c = C();
  if (c.hid) { if (!(S.subHids ||= []).includes(c.hid)) { S.subHids.push(c.hid); persist(); } return c.hid; }
  if (syncOn() && !S.sync.last) return null;
  const hid = b64urlBytes(16);
  put('config', { ...c, hid, hidDesde: new Date().toISOString() });
  (S.subHids ||= []).push(hid); persist();
  return hid;
}
function subState() {
  if (playInstall()) return 'play';
  const s = S.sub || {}, t = Date.now() + (s.skew || 0);
  if (s.state === 'exempt') return 'exempt';
  if (s.paidUntil && t < Date.parse(s.paidUntil)) return 'active';
  const end = s.trialEnds ? Date.parse(s.trialEnds) : (Date.parse(C().hidDesde || '') || Date.now()) + TRIAL_DAYS * 864e5;
  return t < end ? 'trial' : 'expired';
}
function trialLeft() {
  const s = S.sub || {}, end = s.trialEnds ? Date.parse(s.trialEnds) : (Date.parse(C().hidDesde || '') || Date.now()) + TRIAL_DAYS * 864e5;
  return Math.max(0, Math.ceil((end - Date.now() - (s.skew || 0)) / 864e5));
}
function subEmails() {
  const e = [S.google && S.google.email, ...allPeople().map(p => p.email), ...live('usuarios').map(u => u.email)];
  return [...new Set(e.filter(x => x && /@/.test(x)).map(x => String(x).toLowerCase()))];
}
async function subCall(route, extra) {
  const hid = hogarId();
  if (!hid) throw new Error('Esperando los datos del hogar');
  let gtoken = '';
  if (S.google && S.google.email) { try { gtoken = await gToken(); } catch (e) { /* sin Google: sigue igual */ } }
  const body = JSON.stringify({ hid, emails: subEmails(), gtoken, trialStart: C().hidDesde, alt: (S.subHids || []).filter(h => h !== hid), ...extra });
  const r = await http('POST', SUB_API + route, body, 'application/json');
  let j = {}; try { j = JSON.parse(r.text); } catch (e) { /* */ }
  if (r.status < 200 || r.status >= 300) throw new Error(j.error || (r.status ? 'Error ' + r.status : 'Sin conexión'));
  return j;
}
let subBusy = false;
async function subCheck(force) {
  if (playInstall() || subBusy) return;
  const s = S.sub || {};
  if (!force && s.checked && Date.now() - s.checked < 6 * 3600e3 && subState() !== 'expired') return;
  subBusy = true;
  try {
    const j = await subCall('status', { force: !!force });
    S.sub = { state: j.state, trialEnds: j.trialEnds, paidUntil: j.paidUntil, payer: j.payer, payReady: j.payReady, checked: Date.now(), skew: (Date.parse(j.now) || Date.now()) - Date.now() };
    persist();
    return true;
  } catch (e) { if (force) toast(e.message); return false; }
  finally { subBusy = false; subGate(); if (UI.tab === 'ajustes' && !sheetOpen()) renderSoon(); }
}
async function subCheckout(email) {
  const b = $('#payGo'); if (b) { b.disabled = true; b.textContent = 'Abriendo Mercado Pago…'; }
  try {
    const j = await subCall('checkout', { payerEmail: email });
    S.subPending = Date.now(); persist();
    openLink(j.url);
    toast('Cuando termines de pagar, volvé a Hogar');
  } catch (e) { toast(e.message); }
  finally { if (b) { b.disabled = false; b.textContent = 'Suscribirme con Mercado Pago'; } }
}
// pantalla que bloquea la app cuando terminó la prueba y no hay suscripción
function subGate() {
  const el = $('#pay'); if (!el) return;
  const st = subState();
  if (st !== 'expired') { if (el.classList.contains('on')) { el.classList.remove('on'); document.body.classList.remove('paywall'); toast(st === 'active' ? '¡Gracias! La suscripción está activa' : 'Listo'); render(); } return; }
  if (el.classList.contains('on')) return;
  if (sheetOpen()) closeSheet();
  const mail = (S.sub && S.sub.payer) || (S.google && S.google.email) || (allPeople().find(p => p.id === S.me) || {}).email || '';
  el.innerHTML = `<div class="lock-in">
    <div class="lock-brand"><img src="icon.png" alt=""><h1>Hogar</h1><p>Presupuesto compartido</p></div>
    <h2>Terminó el mes de prueba</h2>
    <p class="pay-txt">Para seguir usando Hogar, suscribite por <b>USD ${PRICE_USD} por mes</b>. Se cobra en pesos con Mercado Pago, al dólar oficial del día.</p>
    <p class="pay-txt"><b>Una sola suscripción alcanza para todo el hogar.</b> Tus datos siguen guardados.</p>
    <div class="field pay-mail"><label for="payMail">Correo de quien paga</label><input class="input" id="payMail" type="email" inputmode="email" autocomplete="email" placeholder="tu@correo.com" value="${esc(mail)}"></div>
    <button class="btn" id="payGo">Suscribirme con Mercado Pago</button>
    <button class="btn soft" id="payChk" style="margin-top:10px">Ya pagué: verificar</button>
    <p class="lock-note">Se renueva sola cada mes. Podés cancelarla cuando quieras desde Mercado Pago › Suscripciones.</p>
    <button class="lock-link" id="payCsv" style="margin-top:14px">Descargar mis datos (planilla)</button>
  </div>`;
  el.classList.add('on'); document.body.classList.add('paywall');
  $('#payGo', el).onclick = () => { const m = $('#payMail', el).value.trim(); if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(m)) { toast('Escribí un correo válido'); return; } subCheckout(m); };
  $('#payChk', el).onclick = async () => { const b = $('#payChk', el); b.disabled = true; b.textContent = 'Verificando…'; const ok = await subCheck(true); if (el.classList.contains('on')) { b.disabled = false; b.textContent = 'Ya pagué: verificar'; if (ok) toast('Todavía no figura el pago. Si recién pagaste, esperá un minuto.'); } };
  $('#payCsv', el).onclick = () => exportCSV();
}
function subLabel() {
  const st = subState();
  if (st === 'play') return 'Incluida en la versión de Google Play';
  if (st === 'exempt') return 'Gratis para este hogar';
  if (st === 'active') return 'Activa · USD ' + PRICE_USD + ' por mes';
  if (st === 'trial') { const d = trialLeft(); return 'Prueba gratis · ' + (d === 1 ? 'queda 1 día' : `quedan ${d} días`); }
  return 'Vencida';
}
function trialBanner() {
  if (subState() !== 'trial') return '';
  const d = trialLeft(); if (d > 7) return '';
  return `<button class="trial-banner" data-action="sub">⏳ ${d <= 1 ? 'Hoy termina' : `Quedan ${d} días de`} tu prueba gratis · <b>Suscribirme</b></button>`;
}
function subForm() {
  const st = subState(), s = S.sub || {};
  const mail = s.payer || (S.google && S.google.email) || (allPeople().find(p => p.id === S.me) || {}).email || '';
  const until = s.paidUntil ? new Date(s.paidUntil).toLocaleDateString('es-AR') : '';
  openSheet(`<h2>Suscripción</h2>
    <div class="sub-state ${st}"><b>${esc(subLabel())}</b>
      <span>${st === 'trial' ? `Hogar es gratis el primer mes. Después cuesta USD ${PRICE_USD} por mes para todo el hogar.`
        : st === 'active' ? `Pagada hasta el ${until}. Se renueva sola cada mes.`
        : st === 'exempt' ? 'Este hogar no paga suscripción.'
        : st === 'play' ? 'Por ahora, Hogar instalada desde Google Play no tiene costo.'
        : 'Suscribite para seguir usando Hogar.'}</span></div>
    ${st === 'trial' || st === 'expired' ? `
      <p class="note">Si te suscribís ahora, el primer cobro es cuando termina la prueba. Se cobra en pesos con Mercado Pago, al dólar oficial del día.</p>
      <div class="field"><label for="sMail">Correo de quien paga</label><input class="input" id="sMail" type="email" inputmode="email" autocomplete="email" value="${esc(mail)}" placeholder="tu@correo.com"></div>
      <button class="btn" id="payGo">Suscribirme con Mercado Pago</button>` : ''}
    ${st === 'active' ? `<p class="note">Para cancelar: entrá a Mercado Pago › Tu perfil › Suscripciones. La app sigue funcionando hasta el final del mes pagado.</p>` : ''}
    ${st !== 'play' && st !== 'exempt' ? `<button class="btn soft" id="sChk" style="margin-top:10px">Actualizar estado</button>` : ''}`, sh => {
    const go = $('#payGo', sh);
    if (go) go.onclick = () => { const m = $('#sMail', sh).value.trim(); if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(m)) { toast('Escribí un correo válido'); return; } subCheckout(m); };
    const ck = $('#sChk', sh);
    if (ck) ck.onclick = async () => { ck.disabled = true; ck.textContent = 'Verificando…'; await subCheck(true); if (sheetOpen()) subForm(); };
  });
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden) return;
  // al volver de pagar, se verifica enseguida
  if (S.subPending && Date.now() - S.subPending < 3600e3) subCheck(true); else subCheck(false);
});

const APP_VERSION = '1.0.20';
const PRIVACY_URL = 'https://paolacabral8292-star.github.io/hogar-app/privacidad.html';
function openLink(u) { try { if (window.AndroidBridge && AndroidBridge.openUrl) return AndroidBridge.openUrl(u); } catch (e) { /* */ } window.open(u, '_blank'); }

/* ---------------- toast ---------------- */
let toastT;
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('on'), 2400); }

/* ---------------- eventos ---------------- */
document.addEventListener('click', e => {
  const b = e.target.closest('[data-action]'); if (!b) return;
  const a = b.dataset.action;
  switch (a) {
    case 'tab': if (b.dataset.tab === 'mes' && UI.tab === 'mes') { monthMenu(); break; } UI.tab = b.dataset.tab; render(); window.scrollTo(0, 0); break;
    case 'month-menu': monthMenu(); break;
    case 'sav-h': UI.horizon = +b.dataset.v; render(); break;
    case 'sav-b': UI.basis = b.dataset.v; render(); break;
    case 'sav-settings': goalForm(); break;
    case 'goal-edit': goalForm(); break;
    case 'goal-all': UI.goalAll = true; render(); break;
    case 'dep': checkSheet(b.dataset.k); break;
    case 'chk-now': checkSheet(curYM()); break;
    case 'sh-all': UI.shAll = true; render(); break;
    case 'shop-list': UI.lista = b.dataset.l; render(); break;
    case 'shop-sugg': shopAdd(b.dataset.n); render(); break;
    case 'shop-toggle': { const r = S.compras[b.dataset.id]; if (r) { put('compras', { ...r, carrito: !r.carrito }); render(); } break; }
    case 'shop-qty': { const r = S.compras[b.dataset.id]; if (r) { const n = Math.max(1, (+r.cant || 1) + +b.dataset.d); put('compras', { ...r, cant: n }); render(); } break; }
    case 'shop-del': { const r = S.compras[b.dataset.id]; if (r) { put('compras', { ...r, deleted: true }); render(); toast(`${r.nombre} borrado`); } break; }
    case 'shop-finish': shopFinish(); break;
    case 'shop-menu': shopMenu(); break;
    case 'goto-ym': UI.y = +b.dataset.y; UI.m = +b.dataset.m; UI.tab = 'mes'; render(); window.scrollTo(0, 0); break;
    case 'menu-year': monthMenu(+b.dataset.y); break;
    case 'pick-month': UI.y = +b.dataset.y; UI.m = +b.dataset.m; if (UI.tab !== 'gastos') UI.tab = 'mes'; closeSheet(); render(); window.scrollTo(0, 0); break;
    case 'plan-month': planMonth(+b.dataset.y, +b.dataset.m); break;
    case 'pay-plan': gastoForm({ ...S.movimientos[b.dataset.id] }, { pay: true }); break;
    case 'month': { let m = UI.m + +b.dataset.d, y = UI.y; if (m < 1) { m = 12; y--; } if (m > 12) { m = 1; y++; } UI.m = m; UI.y = y; render(); break; }
    case 'year': UI.year += +b.dataset.d; render(); break;
    case 'goto-month': UI.y = UI.year; UI.m = +b.dataset.m; UI.tab = 'mes'; render(); window.scrollTo(0, 0); break;
    case 'filter': UI.filter = b.dataset.f; render(); break;
    case 'new-gasto': gastoForm({ tipo: 'C', fecha: defaultFecha(), concepto: '', nota: '', cat: '' }); break;
    case 'edit-gasto': gastoForm({ ...S.movimientos[b.dataset.id] }); break;
    case 'pay': { const p = S.presupuesto[b.dataset.id]; gastoForm({ tipo: p.tipo, fecha: defaultFecha(), concepto: p.concepto, cat: p.cat, monto: p.monto, nota: '', plan: false }); break; }
    case 'close-sheet': closeSheet(); break;
    case 'set-people': peopleForm(); break;
    case 'account': accountForm(); break;
    case 'invite': shareInvite(); break;
    case 'set-income': incomeForm(UI.y, UI.m); break;
    case 'set-budget': budgetList(); break;
    case 'budget-new': budgetForm({}); break;
    case 'budget-edit': budgetForm({ ...S.presupuesto[b.dataset.id] }); break;
    case 'set-cats': catsForm(); break;
    case 'cat-edit': catEdit(+b.dataset.i); break;
    case 'set-sync': syncForm(); break;
    case 'sync-now': syncNow(true).then(ok => ok && toast('Sincronizado')); break;
    case 'privacy': openLink(PRIVACY_URL); break;
    case 'sub': subForm(); break;
    case 'export': exportCSV(); break;
  }
});
// el botón + se esconde al bajar y vuelve al subir, para no tapar contenido
let lastY = 0;
window.addEventListener('scroll', () => {
  const y = window.scrollY, f = $('.fab');
  if (y > lastY + 6 && y > 80) f.classList.add('away');
  else if (y < lastY - 6 || y < 80) f.classList.remove('away');
  lastY = y;
}, { passive: true });
document.addEventListener('visibilitychange', () => { if (!document.hidden && syncOn()) syncNow(false); });
// mientras la app está abierta, buscar novedades del otro cada minuto
setInterval(() => { if (!document.hidden && syncOn() && !syncing) syncNow(false); }, 15000);

const webBack = webOAuthReturn();
render();
if (oauthPending() || (webBack && webBack.fresh)) skipSplash(); else playSplash();
syncReminder();
syncBackground();
setTimeout(() => maybeMonthlyCheck(), SPT.end * 1000 + 400);
if (!S.me) showLock('pick');
else if (webBack && webBack.fresh && webBack.st.unlocked) { /* volvió de Google enseguida: no pedir el PIN de nuevo */ }
else if (S.lockOnOpen !== false && hasPin(S.me)) showLock('enter', S.me);
else if (!hasPin(S.me)) showLock('create', S.me);
if (webBack) webAfterLogin(webBack); else if (syncOn()) syncNow(false);
subGate();
setTimeout(() => subCheck(false), 2500);
setInterval(() => { if (!document.hidden && !(S.sub && S.sub.checked)) subCheck(false); }, 10 * 60000);
try {
  if (resumeOAuth()) oauthHelpT = setTimeout(oauthHelp, 1500);
  const pendingUri = window.AndroidBridge && AndroidBridge.takeRedirect ? AndroidBridge.takeRedirect() : '';
  if ((window.AndroidBridge && AndroidBridge.takeLaunch ? AndroidBridge.takeLaunch() : '') === 'ahorro') window.onLaunchAction('ahorro');
  if (pendingUri) completeLogin(pendingUri).then(e => { toast('Entraste con Google' + (e ? ': ' + e : '')); render(); }, err => toast(err.message));
} catch (e) { /* */ }
