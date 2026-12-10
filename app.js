// GREG Gym — dziennik siłowy (PWA). Czysty JavaScript, bez bibliotek; dane w localStorage tego urządzenia.
// Po każdej zmianie plików aplikacji podbij VERSION (tu i w sw.js).
'use strict';

const VERSION = '1.16.0';
const STORE_KEY = 'greggym.v1';
const BACKUP_DAYS = 7;

// ---------- Pomocnicze ----------
const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const pad = (n) => String(n).padStart(2, '0');
const clone = (o) => JSON.parse(JSON.stringify(o));
const norm = (s) => String(s || '').toLowerCase().replace(/ł/g, 'l').normalize('NFD').replace(/[̀-ͯ]/g, '');

function num(v) {
  if (v === '' || v == null) return null;
  const n = parseFloat(String(v).trim().replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}
const fmt = (n, d = 1) => (n == null ? '' : n.toLocaleString('pl-PL', { maximumFractionDigits: d }));
const fmtIn = (n) => (n == null ? '' : String(Math.round(n * 1000) / 1000).replace('.', ','));

function fmtTime(s) {
  if (s == null) return '';
  s = Math.round(s);
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60;
  return h ? `${h}:${pad(m)}:${pad(x)}` : `${m}:${pad(x)}`;
}
// „90” = 90 s; „1:30”, „1,30” albo „1.30” = 1 min 30 s.
function parseTime(v) {
  if (v === '' || v == null) return null;
  const str = String(v).trim().replace(/[.,]/g, ':');
  if (str.includes(':')) {
    const p = str.split(':').map((x) => (x === '' ? 0 : Number(x)));
    if (p.some((x) => !Number.isFinite(x))) return null;
    return p.reduce((a, b) => a * 60 + b, 0);
  }
  const n = Number(str);
  return Number.isFinite(n) ? n : null;
}
// v1.8 bieganie: czas biegu — „27” = 27 min (nie sekundy); „27:30”, „27,30” = 27 min 30 s; „1:05:00” = 1 h 5 min.
function parseRunTime(v) {
  if (v === '' || v == null) return null;
  const str = String(v).trim();
  return /^\d+$/.test(str) ? Number(str) * 60 : parseTime(str);
}
// Dystans biegu w danych = metry (`d`). W polu wpisuje się km („5”, „0,4”); liczba od 100 w górę = metry („400”).
function parseKm(v) {
  const n = num(v);
  if (n == null) return null;
  return Math.round(n >= 100 ? n : n * 1000);
}
const kmIn = (d) => (d == null ? '' : fmtIn(Math.round(d) / 1000));
const fmtDist = (d) => (d < 1000 ? `${fmt(d, 0)} m` : `${fmt(d / 1000, 2)} km`);
const paceOf = (s) => (s.d > 0 && s.t > 0 ? s.t / (s.d / 1000) : null); // sekundy na km
const fmtPace = (v) => `${fmtTime(v)}/km`;

const DF = {
  day: new Intl.DateTimeFormat('pl-PL', { weekday: 'short', day: 'numeric', month: 'short' }),
  dayY: new Intl.DateTimeFormat('pl-PL', { day: 'numeric', month: 'short', year: 'numeric' }),
  full: new Intl.DateTimeFormat('pl-PL', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }),
  month: new Intl.DateTimeFormat('pl-PL', { month: 'long', year: 'numeric' }),
  time: new Intl.DateTimeFormat('pl-PL', { hour: '2-digit', minute: '2-digit' }),
  short: new Intl.DateTimeFormat('pl-PL', { day: 'numeric', month: 'numeric' }),
};
const todayISO = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const dayT = (iso) => { const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d).getTime(); };
const startOfDay = (t) => { const d = new Date(t); return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(); };

function plural(n, one, few, many) {
  const n10 = n % 10, n100 = n % 100;
  if (n === 1) return one;
  if (n10 >= 2 && n10 <= 4 && (n100 < 12 || n100 > 14)) return few;
  return many;
}
function daysAgoText(t) {
  const d = Math.round((startOfDay(Date.now()) - startOfDay(t)) / 864e5);
  if (d <= 0) return 'dziś';
  if (d === 1) return 'wczoraj';
  return `${d} ${plural(d, 'dzień', 'dni', 'dni')} temu`;
}
function dur(ms) {
  const m = Math.max(1, Math.round(ms / 60000));
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`;
}

// v1.6: mikrofon w treści i w pasku nawigacji zamiast pływającego przycisku (nie zasłania ✓ ani timera przerwy).
// v1.9: pomiary ciała w cm. Ramię, przedramię, udo, łydka — lewa (L) i prawa (R) strona osobno (wybór Grega).
const MEAS = [['waist', 'Talia'], ['chest', 'Klatka'], ['shoulders', 'Barki'], ['hips', 'Biodra'], ['arm', 'Ramię', 1], ['fore', 'Przedramię', 1], ['thigh', 'Udo', 1], ['calf', 'Łydka', 1]];
const MEAS_KEYS = MEAS.flatMap(([k, , lr]) => (lr ? [k + 'L', k + 'R'] : [k]));
const measDef = (k) => MEAS.find((m) => m[0] === k);
const SHORTCUT = 'GREG Gym kopia'; // v1.9: Skrót Apple, który zapisuje kopię w folderze data (ściąga: docs/backup-shortcut.md)
const CHEV = '<svg class="chev" viewBox="0 0 8 13" aria-hidden="true"><path d="M1.5 1.5 6.5 6.5l-5 5"/></svg>';

// ---------- Dane ----------
function blank() { return { format: 1, workouts: [], custom: [], body: [], meas: [], food: [], rest: {}, plans: [], setup: {}, bars: {}, dbn: {}, goals: {}, active: null, lastBackup: null }; }
function load() {
  try {
    const s = JSON.parse(localStorage.getItem(STORE_KEY));
    if (s && s.format === 1) {
      const o = Object.assign(blank(), s);
      o.custom = migrateGroups(o.custom); o.rest = cleanRest(o.rest); o.meas = cleanMeas(o.meas); o.food = cleanFood(o.food);
      o.plans = cleanPlans(o.plans); o.setup = cleanSetup(o.setup); o.bars = cleanBars(o.bars); o.dbn = cleanDbn(o.dbn); o.goals = cleanGoals(o.goals);
      return o;
    }
  } catch (e) { /* uszkodzone dane — start od zera, kopia ratuje */ }
  return blank();
}
// v1.12: plany — dni (A, B, C…), w dniu ćwiczenia: liczba serii `n` i opcjonalny zakres powtórzeń `lo`–`hi`.
const DAY_LETTERS = 'ABCDEFGHIJ';
function cleanPlans(list) {
  const out = [];
  for (const p of Array.isArray(list) ? list : []) {
    if (!p || !p.id) continue;
    const days = (Array.isArray(p.days) ? p.days : []).filter((d) => d && d.id).map((d) => ({
      id: String(d.id),
      name: String(d.name || '').slice(0, 40),
      items: (Array.isArray(d.items) ? d.items : []).filter((x) => x && x.exId).map((x) => {
        const it = { exId: String(x.exId), n: Math.min(Math.max(Math.round(+x.n) || 3, 1), 10) };
        if (x.lo > 0 && x.hi >= x.lo && x.hi <= 50) { it.lo = Math.round(x.lo); it.hi = Math.round(x.hi); }
        if (x.sup) it.sup = String(x.sup).slice(0, 1);
        return it;
      }),
    }));
    out.push({ id: String(p.id), name: String(p.name || '').slice(0, 40), days });
  }
  return out;
}
// v1.12: ustawienia maszyny { exId: tekst } i waga gryfu do kalkulatora talerzy { exId: kg }.
function cleanSetup(o) {
  const out = {};
  if (o && typeof o === 'object') for (const [k, v] of Object.entries(o)) { const t = String(v || '').trim().slice(0, 80); if (t) out[k] = t; }
  return out;
}
function cleanDbn(o) { // v1.12.2: sprzęt w kalkulatorze: 0 sztanga, 1 hantel, 2 hantle
  const out = {};
  if (o && typeof o === 'object') for (const [k, v] of Object.entries(o)) if (v === 0 || v === 1 || v === 2) out[k] = v;
  return out;
}
// v1.16: cele — { exId: { w, r } kg × powt. | { r, w? } masa ciała | { t } s | { d } m | { k: 'b5k', t } bieg; at: dzień ustawienia }.
const GOAL_RUN = [['b1k', '1 km', 1000], ['b5k', '5 km', 5000], ['b10k', '10 km', 10000]];
function cleanGoals(o) {
  const out = {}, ok = (v, lo, hi) => Number.isFinite(v) && v >= lo && v <= hi;
  if (o && typeof o === 'object') for (const [id, g] of Object.entries(o)) {
    if (!g || typeof g !== 'object') continue;
    const x = {};
    if (ok(g.w, 0, 1000)) x.w = g.w;
    if (ok(g.r, 1, 1000)) x.r = Math.round(g.r);
    if (ok(g.t, 1, 864e2)) x.t = Math.round(g.t);
    if (ok(g.d, 1, 1e6)) x.d = Math.round(g.d);
    if (GOAL_RUN.some((z) => z[0] === g.k)) x.k = g.k;
    if (!(x.r || x.t || x.d || x.w > 0)) continue;
    if (/^\d{4}-\d{2}-\d{2}$/.test(g.at)) x.at = g.at;
    out[String(id)] = x;
  }
  return out;
}
function cleanBars(o) {
  const out = {};
  if (o && typeof o === 'object') for (const [k, v] of Object.entries(o)) if (Number.isFinite(v) && v >= 0 && v <= 50) out[k] = v;
  return out;
}
// Czasy przerw zapamiętane dla ćwiczeń: { exId: sekundy } (0 = bez timera).
function cleanRest(o) {
  const out = {};
  if (o && typeof o === 'object') for (const [k, v] of Object.entries(o)) if (Number.isFinite(v) && v >= 0 && v <= 900) out[k] = Math.round(v);
  return out;
}
function cleanMeas(list) {
  const out = [];
  for (const x of Array.isArray(list) ? list : []) {
    if (!x || !/^\d{4}-\d{2}-\d{2}$/.test(x.d)) continue;
    const r = { d: x.d };
    for (const k of MEAS_KEYS) if (Number.isFinite(x[k]) && x[k] >= 10 && x[k] <= 300) r[k] = x[k];
    if (Object.keys(r).length > 1) out.push(r);
  }
  return out.sort((a, c) => a.d.localeCompare(c.d));
}
// v1.13: jedzenie z Fitatu (przez Zdrowie): dzień → kcal, białko p, tłuszcze f, węglowodany c (g).
function cleanFood(list) {
  const out = [], ok = (v, max) => Number.isFinite(v) && v >= 0 && v <= max;
  for (const x of Array.isArray(list) ? list : []) {
    if (!x || !/^\d{4}-\d{2}-\d{2}$/.test(x.d)) continue;
    const r = { d: x.d };
    if (ok(x.kcal, 15000)) r.kcal = Math.round(x.kcal);
    for (const k of ['p', 'f', 'c']) if (ok(x[k], 3000)) r[k] = Math.round(x[k]);
    if (Object.keys(r).length > 1 && !out.some((y) => y.d === r.d)) out.push(r);
  }
  return out.sort((a, c) => a.d.localeCompare(c.d));
}
// Wartości jednego pomiaru w czasie: [{ d, v }] od najstarszego.
const measSeries = (k) => S.meas.filter((x) => x[k] != null).map((x) => ({ d: x.d, v: x[k] }));
function measDiff(arr) {
  if (arr.length < 2) return '';
  const df = arr[arr.length - 1].v - arr[arr.length - 2].v;
  return Math.abs(df) < 0.05 ? '' : `${df > 0 ? '+' : '−'}${fmt(Math.abs(df), 1)}`;
}
// v1.3: 8 partii → 15. Własne ćwiczenia ze starą partią (Plecy, Barki, Nogi) dostają najbliższą nową — można ją zmienić w edycji.
function migrateGroups(list) {
  const old = window.GG_OLD_GROUPS || {};
  return (Array.isArray(list) ? list : []).map((e) => (e && old[e.group] ? { ...e, group: old[e.group] } : e));
}
let S = load();
function save() {
  try { localStorage.setItem(STORE_KEY, JSON.stringify(S)); }
  catch (e) { toast('Błąd zapisu danych — zrób kopię'); }
}
const sortW = () => S.workouts.sort((a, b) => b.start - a.start);

let persisted = null;
if (navigator.storage && navigator.storage.persist) {
  navigator.storage.persisted().then((p) => (p ? p : navigator.storage.persist())).then((v) => { persisted = v; }).catch(() => {});
}

// ---------- Ćwiczenia i obliczenia ----------
const GROUPS = window.GG_GROUPS;
const TYPES = {
  wr: { label: 'Ciężar × powtórzenia', cols: ['kg', 'Powt.'], f2: 'r', rir: true }, // v1.12: kolumna RIR (powtórzenia w zapasie)
  bw: { label: 'Masa ciała', cols: ['+kg', 'Powt.'], f2: 'r', rir: true },
  time: { label: 'Czas', cols: ['kg', 'Czas'], f2: 't' },
  dist: { label: 'Dystans', cols: ['kg', 'Metry'], f2: 'd' },
  // v1.8: bieg — dystans + czas, tempo liczy aplikacja; bez kolumny kg. Pola wpisu: km → `d` (metry), czas → `t` (s).
  run: { label: 'Bieg', cols: ['km', 'Czas'], f2: 't', in1: 'km', in2: 'rt', fs: ['d', 't'] },
};
const fieldsOf = (type) => TYPES[type].fs || ['w', TYPES[type].f2];

let EXMAP = null;
function exMap() {
  if (!EXMAP) {
    EXMAP = new Map();
    for (const e of [...window.GG_EXERCISES, ...S.custom]) EXMAP.set(e.id, e);
  }
  return EXMAP;
}
const exById = (id) => exMap().get(id) || { id, name: 'Usunięte ćwiczenie', group: 'Inne', type: 'wr' };
const itemType = (it) => exById(it.exId).type;
const isUsed = (id) => S.workouts.some((w) => w.items.some((it) => it.exId === id)) || !!(S.active && S.active.items.some((it) => it.exId === id));

function setValid(s, type) {
  if (type === 'run') return s.d > 0 || s.t > 0; // sam dystans (np. bieżnia) albo sam czas też się liczy
  const v = s[TYPES[type].f2]; return v != null && v > 0;
}

function setShort(s, type) {
  const w = s.w ? fmt(s.w, 2) : '';
  switch (type) {
    case 'wr': return `${w || 0} × ${s.r}`;
    case 'bw': return s.w ? `${s.w > 0 ? '+' : ''}${w} × ${s.r}` : `${s.r} powt.`;
    case 'time': return fmtTime(s.t) + (s.w ? ` · ${w} kg` : '');
    case 'dist': return `${fmt(s.d, 0)} m` + (s.w ? ` · ${w} kg` : '');
    case 'run': return [s.d > 0 ? fmtDist(s.d) : '', s.t > 0 ? fmtTime(s.t) : ''].filter(Boolean).join(' · ');
    default: return '';
  }
}
function setLong(s, type) {
  if (type === 'wr') return `${fmt(s.w || 0, 2)} kg × ${s.r}`;
  if (type === 'bw' && s.w) return `${s.w > 0 ? '+' : ''}${fmt(s.w, 2)} kg × ${s.r}`;
  if (type === 'run') { const p = paceOf(s); return setShort(s, type) + (p ? ` · ${fmtPace(p)}` : '') + (s.hr ? ` · ♥ ${s.hr}${s.hrx ? `/${s.hrx}` : ''}` : ''); }
  return setShort(s, type);
}

// Szacowany 1RM — wzór Epleya, dla serii do 12 powtórzeń.
const e1rm = (w, r) => (w > 0 && r > 0 && r <= 12 ? (r === 1 ? w : w * (1 + r / 30)) : null);
const wPos = (s) => (s.w > 0 ? s.w : null);
const REC = {
  wr: [['e1rm', 'Szac. 1RM', (s) => e1rm(s.w, s.r), 'kg'], ['maxw', 'Max ciężar', wPos, 'kg'], ['setvol', 'Najlepsza seria', (s) => (s.w > 0 ? s.w * s.r : null), 'set'], ['maxr', 'Najwięcej powt.', (s) => s.r, 'set']],
  bw: [['maxr', 'Najwięcej powt.', (s) => s.r, 'reps'], ['maxw', 'Max dociążenie', wPos, 'kg']],
  time: [['maxt', 'Najdłużej', (s) => s.t, 'time'], ['maxw', 'Max ciężar', wPos, 'kg']],
  dist: [['maxd', 'Najdalej', (s) => s.d, 'm'], ['maxw', 'Max ciężar', wPos, 'kg']],
  // Bieg: 5. pole — 'lo' = mniej znaczy lepiej (czas, tempo), 'opt' = kafelek tylko, gdy jest wynik.
  // Najlepsze 1/5/10 km — z biegów co najmniej tej długości, czas przeliczony z tempa całego biegu.
  run: [['maxd', 'Najdalej', (s) => s.d || null, 'dist'], ['maxt', 'Najdłużej', (s) => s.t || null, 'time'],
    ['pace', 'Najszybsze tempo', (s) => (s.d >= 400 ? paceOf(s) : null), 'pace', 'lo'],
    ['b1k', 'Najlepszy 1 km', (s) => bestKm(s, 1000), 'time', 'lo opt'], ['b5k', 'Najlepsze 5 km', (s) => bestKm(s, 5000), 'time', 'lo opt'],
    ['b10k', 'Najlepsze 10 km', (s) => bestKm(s, 10000), 'time', 'lo opt']],
};
function bestKm(s, m) { return s.d >= m && s.t > 0 ? s.t * (m / s.d) : null; }
const isLo = (def) => !!(def && def[4] && def[4].includes('lo'));
const better = (def, v, old) => (isLo(def) ? v < old - 1e-9 : v > old + 1e-9);
const PRK = { wr: ['e1rm', 'maxw'], bw: ['maxr', 'maxw'], time: ['maxt'], dist: ['maxd'], run: ['maxd', 'pace', 'b5k', 'b10k'] };
const CHART = {
  wr: [['e1rm', 'Szac. 1RM', (s) => e1rm(s.w, s.r), 'max', 'kg'], ['maxw', 'Max ciężar', wPos, 'max', 'kg'], ['vol', 'Objętość', (s) => (s.w || 0) * s.r, 'sum', 'kg']],
  bw: [['maxr', 'Najwięcej powt.', (s) => s.r, 'max', 'reps'], ['reps', 'Suma powt.', (s) => s.r, 'sum', 'reps']],
  time: [['maxt', 'Najdłużej', (s) => s.t, 'max', 'time']],
  dist: [['maxd', 'Najdalej', (s) => s.d, 'max', 'm']],
  run: [['pace', 'Tempo', (s) => (s.d >= 400 ? paceOf(s) : null), 'min', 'pace'], ['maxd', 'Najdalej', (s) => s.d || null, 'max', 'dist'],
    ['km', 'Suma km', (s) => s.d || null, 'sum', 'dist']],
};
function fmtVal(v, unit, s, type) {
  if (v == null) return '—';
  switch (unit) {
    case 'kg': return `${fmt(v, 1)} kg`;
    case 'cm': return `${fmt(v, 1)} cm`;
    case 'reps': return fmt(v, 0);
    case 'time': return fmtTime(v);
    case 'm': return `${fmt(v, 0)} m`;
    case 'dist': return fmtDist(v);
    case 'pace': return fmtPace(v);
    case 'set': return s ? setLong(s, type) : fmt(v, 0);
    default: return String(v);
  }
}

function accRec(out, sets, type, t) {
  for (const s of sets) {
    if (s.warm || !setValid(s, type)) continue;
    for (const def of REC[type]) {
      const k = def[0], v = def[2](s);
      if (v != null && (!out[k] || better(def, v, out[k].v))) out[k] = { v, s, t };
    }
  }
  return out;
}
// Rekordy ćwiczenia z treningów zaczętych przed `before` (bez treningu `excludeId`).
function records(exId, type, before = Infinity, excludeId = null) {
  const out = {};
  for (const w of S.workouts) {
    if (w.id === excludeId || w.start >= before) continue;
    for (const it of w.items) if (it.exId === exId) accRec(out, it.sets, type, w.start);
  }
  return out;
}
function isSetPR(s, type, prior) {
  if (s.warm || !setValid(s, type)) return false;
  return PRK[type].some((k) => {
    const def = REC[type].find((x) => x[0] === k), v = def[2](s);
    return prior[k] && v != null && better(def, v, prior[k].v);
  });
}
function computePRs(w) {
  const out = [], seen = new Set();
  for (const it of w.items) {
    if (seen.has(it.exId)) continue;
    seen.add(it.exId);
    const type = itemType(it);
    const prior = records(it.exId, type, w.start, w.id);
    if (!Object.keys(prior).length) continue; // pierwszy raz — to jeszcze nie rekord
    const cur = {};
    for (const it2 of w.items) if (it2.exId === it.exId) accRec(cur, it2.sets, type, w.start);
    for (const k of PRK[type]) if (cur[k] && prior[k] && better(REC[type].find((x) => x[0] === k), cur[k].v, prior[k].v)) out.push({ exId: it.exId, k, v: cur[k].v, old: prior[k].v });
  }
  return out;
}
const recomputeAllPRs = () => { for (const w of S.workouts) w.prs = computePRs(w); };
function prLabel(p) {
  const e = exById(p.exId), d = REC[e.type].find((x) => x[0] === p.k);
  const unit = d ? (d[3] === 'set' ? 'reps' : d[3]) : 'kg';
  return { name: e.name, what: d ? d[1] : p.k, v: fmtVal(p.v, unit), old: fmtVal(p.old, unit) };
}

// Ostatni wcześniejszy trening z tym ćwiczeniem.
function lastSession(exId, w) {
  let best = null;
  for (const x of S.workouts) {
    if (x.id === w.id || x.start >= w.start) continue;
    if ((!best || x.start > best.start) && x.items.some((it) => it.exId === exId)) best = x;
  }
  return best;
}
// Serie z ostatniego wcześniejszego treningu z tym ćwiczeniem (do kolumny „Poprzednio”).
function prevSets(exId, w) {
  const best = lastSession(exId, w);
  return best ? best.items.find((it) => it.exId === exId).sets : [];
}

// Podpowiedź progresji (v1.6) — tylko wskazówka z ostatniego razu, bez narzucania planu.
// Wszystkie serie robocze przy najwyższym ciężarze z co najmniej tyloma powtórzeniami co pierwsza → „dołóż”.
// Przerwa ponad 2 tygodnie → „zacznij jak ostatnio albo 5–10% lżej” (nieregularny grafik).
const BREAK_DAYS = 14;
const roundKg = (v, top) => (top >= 20 ? Math.round(v / 2.5) * 2.5 : Math.round(v));
function progressHint(it, w) {
  const e = exById(it.exId), last = lastSession(it.exId, w);
  if (!last) return '';
  const all = last.items.filter((x) => x.exId === it.exId).flatMap((x) => x.sets);
  const sets = all.filter((s) => !s.warm && setValid(s, e.type));
  if (!sets.length) return '';
  const days = Math.round((startOfDay(w.start) - startOfDay(last.start)) / 864e5);
  if (e.type === 'run') return runHint(sets, days);
  const top = Math.max(...sets.map((s) => s.w || 0));
  const kg = (v) => `${fmt(v, 2)} kg`;
  if (days > BREAK_DAYS) {
    const head = `Przerwa ${days} dni`;
    if (top > 0) {
      const lo = roundKg(top * 0.9, top);
      let hi = roundKg(top * 0.95, top);
      if (hi >= top) hi = lo;
      const range = lo === hi ? `ok. ${kg(lo)}` : `${fmt(lo, 2)}–${kg(hi)}`;
      return `${head} — zacznij od ${kg(top)} jak ostatnio albo o 5–10% lżej (${range}).`;
    }
    return `${head} — zacznij od wyniku z ostatniego razu albo trochę lżej.`;
  }
  if (e.type === 'wr' || e.type === 'bw') {
    const ts = sets.filter((s) => (s.w || 0) === top);
    const reps = ts.map((s) => s.r);
    // v1.12: RIR najtrudniejszej serii przy tym ciężarze (mało w zapasie → ostrożniej, dużo → śmielej) i zakres z planu.
    const rirs = ts.map((s) => s.rir).filter((v) => v != null);
    const rir = rirs.length ? Math.min(...rirs) : null, rirT = rir != null ? ` (RIR ${rir})` : '';
    const ok = reps.every((r) => r >= reps[0]);
    const at = top > 0 ? ` przy ${e.type === 'bw' ? '+' : ''}${kg(top)}` : '';
    const inc = top >= 20 ? 2.5 : 2, addKg = e.type === 'wr' && top > 0;
    if (it.lo && it.hi) {
      if (Math.min(...reps) >= it.hi) {
        return addKg ? `Ostatnio ${kg(top)} × ${reps.join(', ')}${rirT} — góra zakresu ${it.lo}–${it.hi}: dziś ${kg(top + inc)}.`
          : `Ostatnio ${reps.join(', ')} powt.${at}${rirT} — góra zakresu ${it.lo}–${it.hi}: dziś trudniej (dociążenie).`;
      }
      return `Ostatnio${at}: ${reps.join(', ')} powt.${rirT} — dziś ${top > 0 ? 'ten sam ciężar, ' : ''}celuj w ${it.hi} powt.`;
    }
    if (!ok) return `Ostatnio${at}: ${reps.join(', ')} powt.${rirT} — dziś ${top > 0 ? 'zostań przy tym ciężarze i dobij' : 'spróbuj wyrównać'} powtórzenia.`;
    const r = reps[0], all1 = reps.length > 1 ? 'we wszystkich seriach' : 'w serii';
    if (addKg) {
      if (rir != null && rir <= 1) return `Ostatnio ${kg(top)} × ${r}${rirT} — blisko granicy: dziś ${kg(top)} × ${r + 1} albo tyle samo.`;
      if (rir != null && rir >= 4) return `Ostatnio ${kg(top)} × ${r}${rirT} — duży zapas: dziś spróbuj ${kg(top + 2 * inc)} × ${r}.`;
      return `Ostatnio ${kg(top)} × ${r} ${all1}${rirT} — dziś spróbuj ${kg(top + inc)} × ${r} albo ${kg(top)} × ${r + 1}.`;
    }
    if (rir != null && rir <= 1) return `Ostatnio ${r} powt.${at}${rirT} — blisko granicy: dziś tyle samo albo +1.`;
    return `Ostatnio ${r} powt.${at} ${all1}${rirT} — dziś spróbuj ${r + (rir != null && rir >= 3 ? 2 : 1)} powt.`;
  }
  if (e.type === 'time') {
    const best = Math.max(...sets.map((s) => s.t));
    return `Ostatnio najdłużej ${fmtTime(best)} — dziś spróbuj o 5–10 s dłużej.`;
  }
  return '';
}
// Bieg (v1.8): jeden bieg → „ten sam dystans szybciej albo ok. 10% dalej”; kilka odcinków (interwały) → średnia odcinka.
function runHint(sets, days) {
  let last;
  if (sets.length > 1) {
    const n = sets.length, dd = sets.filter((s) => s.d > 0), tt = sets.filter((s) => s.t > 0);
    const avgD = dd.length ? dd.reduce((a, s) => a + s.d, 0) / dd.length : 0;
    const avgT = tt.length ? tt.reduce((a, s) => a + s.t, 0) / tt.length : 0;
    last = `${n} × ${avgD ? fmtDist(Math.round(avgD / 10) * 10) : fmtTime(avgT)}${avgD && avgT ? `, średnio ${fmtTime(avgT)} (${fmtPace(avgT / (avgD / 1000))})` : ''}`;
    if (days > BREAK_DAYS) return `Przerwa ${days} dni — ostatnio ${last}. Dziś zacznij spokojniej: mniej odcinków albo wolniej.`;
    return `Ostatnio ${last} — dziś spróbuj tyle samo odcinków o 1–2 s szybciej albo jeden odcinek więcej.`;
  }
  last = setLong(sets[0], 'run');
  if (days > BREAK_DAYS) return `Przerwa ${days} dni — ostatnio ${last}. Dziś zacznij spokojniej: krócej albo wolniej niż ostatnio.`;
  return `Ostatnio ${last} — dziś ten sam dystans trochę szybciej albo ok. 10% dalej spokojnym tempem.`;
}
// Notatki przy seriach z ostatniego razu (np. „ból barku”) — żeby nie zapomnieć.
function lastNotes(it, w) {
  const last = lastSession(it.exId, w);
  if (!last) return [];
  return last.items.filter((x) => x.exId === it.exId).flatMap((x) => x.sets).map((s) => s.n).filter(Boolean);
}
// Dopasowanie serii do poprzedniego razu: k-ta robocza ↔ k-ta robocza, k-ta rozgrzewkowa ↔ k-ta rozgrzewkowa.
function prevMatch(prev, sets, j) {
  const warm = !!sets[j].warm;
  let k = 0;
  for (let x = 0; x < j; x++) if (!!sets[x].warm === warm) k++;
  return prev.filter((s) => !!s.warm === warm)[k] || null;
}
function exHistory(exId) {
  const out = [];
  for (const w of S.workouts) {
    const sets = w.items.filter((it) => it.exId === exId).flatMap((it) => it.sets);
    if (sets.length) out.push({ w, sets });
  }
  return out;
}
function series(exId, def) {
  const [, , fn, agg] = def, type = exById(exId).type, pts = [];
  for (const w of S.workouts) {
    let val = null;
    for (const it of w.items) {
      if (it.exId !== exId) continue;
      for (const s of it.sets) {
        if (s.warm || !setValid(s, type)) continue;
        const v = fn(s);
        if (v == null) continue;
        val = val == null ? v : agg === 'sum' ? val + v : agg === 'min' ? Math.min(val, v) : Math.max(val, v);
      }
    }
    if (val != null) pts.push({ t: w.start, v: val });
  }
  return pts.sort((a, b) => a.t - b.t);
}

// ---------- Cele (v1.16) ----------
// Miara postępu: ciężar — szac. 1RM (Epley; cel 80 × 8 = 101 kg), masa ciała — powtórzenia (z dociążeniem ≥ celu),
// czas, dystans; bieg — czas na 1/5/10 km (mniej = lepiej).
function goalMetric(e, g) {
  switch (e.type) {
    case 'wr': return { k: 'e1rm', fn: (s) => e1rm(s.w, s.r), target: (g.r || 1) > 1 ? g.w * (1 + g.r / 30) : g.w };
    case 'bw': return { k: 'maxr', fn: (s) => ((s.w || 0) >= (g.w || 0) ? s.r : null), target: g.r };
    case 'time': return { k: 'maxt', fn: (s) => s.t, target: g.t };
    case 'dist': return { k: 'maxd', fn: (s) => s.d, target: g.d };
    case 'run': { const z = GOAL_RUN.find((x) => x[0] === g.k) || GOAL_RUN[1]; return { k: z[0], fn: (s) => bestKm(s, z[2]), target: g.t, lo: true }; }
  }
  return null;
}
function goalLabel(e, g) {
  switch (e.type) {
    case 'wr': return `${fmt(g.w, 2)} kg × ${g.r || 1}`;
    case 'bw': return `${g.r} powt.${g.w > 0 ? ` +${fmt(g.w, 2)} kg` : ''}`;
    case 'time': return fmtTime(g.t);
    case 'dist': return fmtDist(g.d);
    case 'run': { const z = GOAL_RUN.find((x) => x[0] === g.k) || GOAL_RUN[1]; return `${z[1]} w ${fmtTime(g.t)}`; }
  }
  return '';
}
// Cel osiągnięty = prawdziwa seria robocza z wynikiem co najmniej takim jak cel (szac. 1RM nie wystarczy).
function goalMet(e, g, s) {
  if (s.warm || !setValid(s, e.type)) return false;
  switch (e.type) {
    case 'wr': return s.w >= g.w && s.r >= (g.r || 1);
    case 'bw': return s.r >= g.r && (s.w || 0) >= (g.w || 0);
    case 'time': return s.t >= g.t;
    case 'dist': return s.d >= g.d;
    case 'run': { const v = goalMetric(e, g).fn(s); return v != null && v <= g.t + 1e-9; }
  }
  return false;
}
function goalDoneW(e, g) { // pierwszy trening z osiągniętym celem (S.workouts: najnowsze pierwsze)
  let hit = null;
  for (const w of S.workouts) if (w.items.some((it) => it.exId === e.id && it.sets.some((s) => goalMet(e, g, s)))) hit = w;
  return hit;
}
const DF_GEN = new Intl.DateTimeFormat('pl-PL', { day: 'numeric', month: 'long', year: 'numeric' });
const monthGen = (t) => DF_GEN.format(t).replace(/^\d+\s+/, ''); // „kwietnia 2027” (po „ok.”)
// Postęp = najlepszy wynik / cel. Prognoza: trend najlepszego wyniku z 90 dni (min. 3 treningi w ≥ 14 dniach), do 2 lat.
function goalInfo(e, g) {
  const m = goalMetric(e, g), pts = series(e.id, [m.k, '', m.fn, m.lo ? 'min' : 'max']);
  let best = null;
  const env = [];
  for (const p of pts) { if (best == null || (m.lo ? p.v < best : p.v > best)) best = p.v; env.push({ t: p.t, v: best }); }
  const done = goalDoneW(e, g);
  const pct = best == null || !(m.target > 0) ? 0 : Math.min(1, m.lo ? m.target / best : best / m.target);
  let eta = null;
  const now = Date.now(), rec = env.filter((p) => p.t >= now - 90 * 864e5);
  if (!done && best != null && pct < 1 && rec.length >= 3 && rec[rec.length - 1].t - rec[0].t >= 14 * 864e5) {
    const n = rec.length, mt = rec.reduce((a, p) => a + p.t, 0) / n, mv = rec.reduce((a, p) => a + p.v, 0) / n;
    const sl = rec.reduce((a, p) => a + (p.t - mt) * (p.v - mv), 0) / rec.reduce((a, p) => a + (p.t - mt) ** 2, 0);
    const dt = (m.target - best) / sl;
    if (dt > 0 && dt < 730 * 864e5) eta = now + dt;
  }
  return { m, best, pct, eta, done };
}
function goalStatus(gi) {
  if (gi.done) return `✓ Osiągnięty ${DF.dayY.format(gi.done.start)}`;
  if (gi.best == null) return 'Bez wyników';
  if (gi.pct >= 1) return 'W zasięgu';
  return `${Math.round(gi.pct * 100)}%${gi.eta ? ` · ok. ${monthGen(gi.eta)}` : ''}`;
}
function goalRow(e, g, attrs, title, sub = '') {
  const gi = goalInfo(e, g), w = gi.done ? 100 : Math.round(gi.pct * 100);
  return `<button class="list-row vrow" ${attrs}><div class="grow"><div class="t">${title}</div><div class="s">${esc((sub ? sub + ' · ' : '') + goalStatus(gi))}</div><div class="vbar${gi.done ? ' ok' : ''}" aria-hidden="true"><i style="width:${Math.max(4, w)}%"></i></div></div>${CHEV}</button>`;
}
// Karta Trening: cele (nieosiągnięte najpierw, potem wg postępu) + „Nowy cel”.
function goalsSection() {
  const rows = Object.entries(S.goals).filter(([id]) => exMap().has(id)).map(([id, g]) => { const e = exById(id); return { e, g, gi: goalInfo(e, g) }; })
    .sort((a, b) => (!!a.gi.done - !!b.gi.done) || b.gi.pct - a.gi.pct);
  const list = rows.length ? `<div class="list">${rows.map(({ e, g }) => goalRow(e, g, `data-a="openEx" data-id="${e.id}"`, esc(e.name), goalLabel(e, g))).join('')}</div>` : '';
  return `<div class="section-h">Cele</div>${list}<button class="btn btn-gray" data-a="goalNew">＋ Nowy cel</button>`;
}

function wTitle(w) {
  if (!w.items.length && w.strava) return w.strava.title || 'Trening'; // v1.15: sam trening ze Stravy
  if (w.items.length === 1 && itemType(w.items[0]) === 'run') return exById(w.items[0].exId).name; // v1.10: sam bieg → „Bieg”, „Bieżnia”
  const g = [];
  for (const it of w.items) { const x = exById(it.exId).group; if (!g.includes(x)) g.push(x); }
  if (w.plan && w.plan.name) return [w.plan.name, g.slice(0, 2).join(', ')].filter(Boolean).join(' · '); // v1.12: dzień planu
  return g.slice(0, 3).join(', ') || 'Trening';
}
function wStats(w) {
  let sets = 0, vol = 0, km = 0;
  for (const it of w.items) {
    const t = itemType(it);
    for (const s of it.sets) {
      if (s.warm || !setValid(s, t)) continue;
      sets++;
      if (t === 'wr') vol += (s.w || 0) * s.r;
      if (t === 'run' && s.d > 0) km += s.d / 1000;
    }
  }
  return { sets, vol, km };
}
// Poniedziałek bieżącego tygodnia (offset: -1 = poprzedni tydzień).
function weekStart(offset = 0) {
  const d = new Date(), day = (d.getDay() + 6) % 7;
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() - day + offset * 7).getTime();
}
function weekStats(offset = 0) {
  const a = weekStart(offset), b = weekStart(offset + 1);
  const ws = S.workouts.filter((w) => w.start >= a && w.start < b);
  let sets = 0, vol = 0, km = 0;
  for (const w of ws) { const s = wStats(w); sets += s.sets; vol += s.vol; km += s.km; }
  return { n: ws.length, sets, vol, km, ws };
}
// Objętość wg partii (v1.6): serie robocze i kg × powt., liczone dla głównej partii ćwiczenia, bez rozgrzewek.
function groupVolume(ws) {
  const G = {};
  for (const w of ws) {
    for (const it of w.items) {
      const e = exById(it.exId);
      for (const s of it.sets) {
        if (s.warm || !setValid(s, e.type)) continue;
        const g = G[e.group] || (G[e.group] = { sets: 0, vol: 0 });
        g.sets++;
        if (e.type === 'wr') g.vol += (s.w || 0) * s.r;
      }
    }
  }
  return Object.entries(G).map(([g, v]) => ({ g, ...v })).sort((a, b) => b.sets - a.sets || b.vol - a.vol);
}
function groupVolList(rows) {
  const max = Math.max(...rows.map((r) => r.sets), 1);
  return `<div class="list">${rows.map((r) => `<button class="list-row vrow" data-a="group" data-g="${esc(r.g)}"><div class="grow"><div class="t">${esc(r.g)}</div><div class="s">${r.sets} ${plural(r.sets, 'seria', 'serie', 'serii')}${r.vol ? ` · ${fmt(r.vol, 0)} kg` : ''}</div><div class="vbar" aria-hidden="true"><i style="width:${Math.max(4, Math.round((r.sets / max) * 100))}%"></i></div></div>${CHEV}</button>`).join('')}</div>`;
}
function backupDue() {
  if (!S.workouts.length) return false;
  if (!S.lastBackup) return true;
  const lb = Date.parse(S.lastBackup);
  return Date.now() - lb > BACKUP_DAYS * 864e5 && S.workouts.some((w) => (w.end || w.start) > lb);
}

// Wykres liniowy (SVG, bez bibliotek). Oś X = czas, więc widać też przerwy w treningach.
function chart(pts, unit, hiLabel = 'Najlepiej', lowBetter = false, goal = null) {
  if (pts.length < 2) return '<p class="muted center small" style="padding:18px 0">Za mało danych</p>';
  const W = 340, H = 170, L = 6, R = 6, T = goal != null ? 36 : 26, B = 22; // v1.16: z celem więcej miejsca pod napisami
  const ys = pts.map((p) => p.v).concat(goal != null ? [goal] : []); // v1.16: linia celu mieści się na wykresie
  let lo = Math.min(...ys), hi = Math.max(...ys);
  if (hi - lo < 1e-9) { lo -= 1; hi += 1; }
  const pd = (hi - lo) * 0.12; lo -= pd; hi += pd;
  const t0 = pts[0].t, t1 = pts[pts.length - 1].t, span = t1 - t0 || 1;
  const X = (t) => (L + ((t - t0) / span) * (W - L - R)).toFixed(1);
  // Tempo: mniej = lepiej, więc oś odwrócona — linia w górę zawsze oznacza postęp.
  const Y = (v) => (T + (lowBetter ? (v - lo) / (hi - lo) : 1 - (v - lo) / (hi - lo)) * (H - T - B)).toFixed(1);
  const line = pts.map((p, i) => `${i ? 'L' : 'M'}${X(p.t)},${Y(p.v)}`).join('');
  const area = `${line}L${X(t1)},${H - B}L${X(t0)},${H - B}Z`;
  const max = pts.reduce((a, b) => (lowBetter ? b.v < a.v : b.v > a.v) ? b : a);
  const last = pts[pts.length - 1];
  const dots = pts.length <= 40 ? pts.map((p) => `<circle cx="${X(p.t)}" cy="${Y(p.v)}" r="3" fill="#0A84FF"/>`).join('') : '';
  const gid = 'g' + uid();
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Wykres: ${hiLabel.toLowerCase()} ${esc(fmtVal(max.v, unit))}, ostatnio ${esc(fmtVal(last.v, unit))}">
    <defs><linearGradient id="${gid}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0A84FF" stop-opacity=".35"/><stop offset="1" stop-color="#0A84FF" stop-opacity="0"/></linearGradient></defs>
    <line x1="${L}" x2="${W - R}" y1="${H - B}" y2="${H - B}" stroke="rgba(84,84,88,.6)"/>
    <path d="${area}" fill="url(#${gid})"/>
    ${goal != null ? `<line x1="${L}" x2="${W - R}" y1="${Y(goal)}" y2="${Y(goal)}" stroke="#FF9F0A" stroke-width="1.5" stroke-dasharray="5 4"/><text x="${L + 2}" y="${(Y(goal) - 5).toFixed(1)}" class="goal">Cel</text>` : ''}
    <path d="${line}" fill="none" stroke="#0A84FF" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>
    ${dots}
    <text x="${L}" y="14" class="big">${hiLabel}: ${esc(fmtVal(max.v, unit))}</text>
    <text x="${W - R}" y="14" text-anchor="end">Ostatnio: ${esc(fmtVal(last.v, unit))}</text>
    <text x="${L}" y="${H - 5}">${DF.short.format(t0)}</text>
    <text x="${W - R}" y="${H - 5}" text-anchor="end">${DF.short.format(t1)}</text>
  </svg>`;
}

// ---------- Plany (v1.12) ----------
const planById = (id) => S.plans.find((p) => p.id === id);
const dayName = (d) => d.name || 'Dzień';
// Następny dzień = po dniu z ostatniego treningu z tego planu (po kolei, w kółko); bez historii — pierwszy.
function planNext(p) {
  if (!p.days.length) return null;
  const last = S.workouts.find((w) => w.plan && w.plan.p === p.id); // S.workouts: najnowsze pierwsze
  const k = last ? p.days.findIndex((d) => d.id === last.plan.d) : -1;
  return p.days[(k + 1) % p.days.length];
}
function dayText(d) {
  const sets = d.items.reduce((a, x) => a + x.n, 0);
  return d.items.length ? `${d.items.length} ${plural(d.items.length, 'ćwiczenie', 'ćwiczenia', 'ćwiczeń')} · ${sets} ${plural(sets, 'seria', 'serie', 'serii')}` : 'Bez ćwiczeń';
}
const planItemText = (x) => (x.lo ? `${x.n} × ${x.lo}–${x.hi}` : `${x.n} ${plural(x.n, 'seria', 'serie', 'serii')}`);
function newPlanDay(p) { const k = p.days.length; return { id: uid(), name: `Dzień ${DAY_LETTERS[k] || k + 1}`, items: [] }; }
function planDayItems(w) {
  return w.items.map((it) => {
    const x = { exId: it.exId, n: Math.max(1, it.sets.filter((s) => !s.warm).length) };
    if (it.sup) x.sup = it.sup;
    if (it.lo) { x.lo = it.lo; x.hi = it.hi; }
    return x;
  });
}

// v1.12.6: szukanie po słowach, z odmianą i innymi nazwami („ławka rzymska” → „…na ławce rzymskiej”, „narciarz”).
function exMatches(e, q) {
  if (!q) return true;
  const hay = [e.name, e.group, ...(e.alias || [])].map(norm).join(' ');
  if (hay.includes(q)) return true;
  const toks = hay.split(/[^a-z0-9]+/).filter(Boolean);
  return q.split(/\s+/).filter(Boolean).every((w) => toks.some((t) => t.startsWith(w) || (w.length >= 4 && tokMatch(w, t))));
}
// ---------- Talerze i rozgrzewka (v1.12) ----------
const sheetWrap = (title, b) => `<div class="sheet" role="dialog" aria-modal="true" aria-label="${title}"><div class="grabber"></div>
    <div class="sheet-head"><span></span><h2>${title}</h2><button class="nav-btn bold" data-a="closeSheet" style="justify-self:end">Gotowe</button></div>${b}</div>`;
const PLATES = [25, 20, 15, 10, 5, 2.5, 1.25, 0.5, 0.25]; // v1.12.2: + mikrotalerze 0,5 i 0,25 (prośba Grega)
const dbOf = (exId) => (exId in S.dbn ? S.dbn[exId] : (window.GG_DUMBBELL && window.GG_DUMBBELL[exId]) || 0);
const barOf = (exId) => (exId in S.bars ? S.bars[exId] : (window.GG_BARBELL && window.GG_BARBELL[exId]) || 0);
// Talerze na jedną stronę gryfu; rest = ile kg nie da się ułożyć z dostępnych talerzy.
function platesFor(total, bar) {
  let side = (total - bar) / 2;
  if (side < -1e-9) return null;
  const out = [];
  for (const p of PLATES) while (side >= p - 1e-9) { out.push(p); side -= p; }
  return { out, rest: Math.round(side * 2 * 100) / 100 };
}
// v1.12.2: talerze z przodu, ułożone jak w zestawie (wzór Grega: zdjęcie bumperów) — realne kolory i „25 KG” na talerzu.
// [promień, kolor, kolor napisu]; 0 = stal (gradient) dla małych talerzy. Kolejność: od zakładanego pierwszego; ostatni cały.
const PLATE_FACE = { 25: [60, '#E5352B', '#fff'], 20: [60, '#1F6FE0', '#fff'], 15: [60, '#F2C200', '#1c1c1e'], 10: [60, '#1E9E4A', '#fff'], 5: [60, '#636366', '#fff'],
  2.5: [38, 0, '#1c1c1e'], 1.25: [32, 0, '#1c1c1e'], 0.5: [27, 0, '#1c1c1e'], 0.25: [23, 0, '#1c1c1e'] };
const FAN_S = 38; // widoczny pasek każdego talerza (pt) — mieści „25 / KG” bez nachodzenia
const n1 = (v) => Math.round(v * 10) / 10;
function plateFan(plates) {
  const total = plates.length ? Math.max(...plates.map((p, i) => i * FAN_S + 2 * PLATE_FACE[p][0])) : 0;
  const W = Math.max(343, total + 16), off = (W - total) / 2;
  return { W, items: plates.map((p, i) => {
    const r = PLATE_FACE[p][0], x0 = off + i * FAN_S, last = i === plates.length - 1, hub = last && r >= 50;
    return { p, r, x0, hub, tx: last ? x0 + (hub ? r * 0.5 : r) : x0 + FAN_S / 2 };
  }) };
}
const plateFs = (p) => n1(6 + PLATE_FACE[p][0] * 0.2); // v1.12.4 (Greg): napis rośnie z talerzem — 0,5 mniejsze niż 1,25
const plateKgFs = (p) => n1(Math.max(5.5, 3 + PLATE_FACE[p][0] * 0.1));
function plateFanSvg(plates) {
  const { W, items } = plateFan(plates), cy = 64;
  let g = '';
  for (const it of items) {
    const [r, c, t] = PLATE_FACE[it.p], cx = n1(it.x0 + r), s = fmt(it.p, 2), tx = n1(it.tx);
    g += c ? `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${c}" stroke="rgba(0,0,0,.4)" stroke-width="2"/>`
      : `<circle cx="${cx}" cy="${cy}" r="${r}" fill="url(#gg-steel)" stroke="#636366" stroke-width="1.5"/><circle cx="${cx}" cy="${cy}" r="${r - 4.5}" fill="none" stroke="rgba(0,0,0,.2)" stroke-width="1.2"/>`;
    if (it.hub) g += `<circle cx="${cx}" cy="${cy}" r="9" fill="#2c2c2e" stroke="#d1d1d6" stroke-width="2.5"/>`;
    const fs = plateFs(it.p), kf = plateKgFs(it.p), gap = 2 + 0.25 * fs; // odstęp z miejscem na przecinek („2,5”)
    const y1 = n1(cy - (0.72 * fs + gap + 0.72 * kf) / 2 + 0.72 * fs); // blok „liczba + KG” wyśrodkowany
    g += `<text x="${tx}" y="${y1}" font-size="${fs}" font-weight="800" fill="${t}" text-anchor="middle">${s}</text><text x="${tx}" y="${n1(y1 + gap + 0.72 * kf)}" font-size="${kf}" font-weight="700" fill="${t}" text-anchor="middle">KG</text>`;
  }
  return `<svg class="plate-fan" viewBox="0 0 ${n1(W)} 128" role="img" aria-label="Na każdą stronę: ${plates.map((p) => fmt(p, 2)).join(', ')} kg"><defs><radialGradient id="gg-steel" cx="40%" cy="35%" r="75%"><stop offset="0" stop-color="#f2f2f7"/><stop offset=".55" stop-color="#c7c7cc"/><stop offset="1" stop-color="#8e8e93"/></radialGradient></defs>${g}</svg>`;
}
// Hantle (v1.12.2): głowice z ciężarem na obu końcach, 1 albo 2 obok siebie; wysokość głowicy rośnie z ciężarem.
function dumbbellSvg(kg, n) {
  const hw = 40, hh = n1(34 + Math.min(kg, 50) * 1.4), hl = 52, L = 2 * hw + hl + 8, gap = 24;
  const tot = n * L + (n - 1) * gap, W = Math.max(343, tot + 16), x0 = (W - tot) / 2, cy = 58;
  const s = fmt(kg, 2), fs = s.length <= 3 ? 14 : s.length === 4 ? 13 : 11;
  let g = '';
  for (let k = 0; k < n; k++) {
    const x = n1(x0 + k * (L + gap));
    g += `<rect x="${n1(x + hw + 2)}" y="${cy - 6}" width="${hl + 4}" height="12" rx="3" fill="#c7c7cc"/>`;
    for (let i = 0; i < 7; i++) { const lx = n1(x + hw + 16 + i * 4.5); g += `<line x1="${lx}" y1="${cy - 6}" x2="${lx}" y2="${cy + 6}" stroke="#8e8e93" stroke-width="1"/>`; }
    for (const hx of [x, n1(x + hw + hl + 8)]) {
      g += `<rect x="${hx}" y="${n1(cy - hh / 2)}" width="${hw}" height="${hh}" rx="7" fill="#3a3a3c" stroke="#636366" stroke-width="1.5"/>`;
      g += `<text x="${hx + hw / 2}" y="${cy + 2}" font-size="${fs}" font-weight="800" fill="#fff" text-anchor="middle">${s}</text><text x="${hx + hw / 2}" y="${cy + 13}" font-size="8" font-weight="700" fill="#d1d1d6" text-anchor="middle">KG</text>`;
    }
  }
  return `<svg class="plate-fan" viewBox="0 0 ${n1(W)} 116" role="img" aria-label="${n === 2 ? `2 hantle po ${s} kg` : `Hantel ${s} kg`}">${g}</svg>`;
}
// Serie rozgrzewkowe do ciężaru roboczego: z gryfem — pusty gryf, 50%, 70%, 85%; bez gryfu — 50% i 75%.
function warmupSets(exId, top) {
  const bar = barOf(exId), out = [];
  const steps = bar > 0 ? [[0, 10], [0.5, 5], [0.7, 3], [0.85, 2]] : [[0.5, 10], [0.75, 5]];
  for (const [f, r] of steps) {
    let w = f ? roundKg(top * f, top) : bar;
    if (bar > 0 && w < bar) w = bar;
    if (w <= 0 || w >= top * 0.9 || (out.length && w <= out[out.length - 1].w)) continue; // seria prawie robocza to już nie rozgrzewka
    out.push({ w, r, warm: true });
  }
  return out;
}

// ---------- Nawigacja ----------
const TABNAMES = { body: 'Ciało', workout: 'Trening', history: 'Historia', exercises: 'Ćwiczenia', me: 'Profil' };
const nav = { tab: 'body', stacks: { body: [], workout: [], history: [], exercises: [], me: [] } };
const ui = { exq: '', metric: {}, calM: null, calD: null }; // calM: pierwszy dzień miesiąca w kalendarzu, calD: wybrany dzień (RRRR-MM-DD)
let sheet = null;

const cur = () => { const st = nav.stacks[nav.tab]; return st[st.length - 1] || { view: nav.tab }; };
const curW = () => { const v = cur(); return v.view === 'edit' ? v.draft : S.active; };
const persist = () => { if (cur().view !== 'edit') save(); };
function push(v) { nav.stacks[nav.tab].push(v); render(true); }
function back() { nav.stacks[nav.tab].pop(); render(true); }

function render(scrollTop = false) {
  const v = cur();
  const out = VIEWS[v.view](v);
  const depth = nav.stacks[nav.tab].length;
  const backLabel = out.backLabel || (depth === 1 ? TABNAMES[nav.tab] : 'Wstecz');
  const left = out.left ?? (depth ? `<button class="nav-btn" data-a="back"><svg viewBox="0 0 12 20" aria-hidden="true"><path d="M10 2 2 10l8 8"/></svg>${esc(backLabel)}</button>` : '');
  $('#nav').innerHTML = `<div class="nav-inner"><div class="nav-left">${left}</div><div class="nav-title${out.large ? ' lt' : ''}">${esc(out.title || '')}</div><div class="nav-right">${out.right || ''}</div></div>`;
  $('#main').innerHTML = (out.large ? `<h1 class="large-title">${esc(out.title)}</h1>` : '') + out.body;
  if (out.after) out.after(); // np. wstawienie sylwetki 3D
  document.querySelectorAll('.tabbar button').forEach((b) => {
    const on = b.dataset.tab === nav.tab;
    b.classList.toggle('on', on);
    if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
  });
  document.title = out.title && out.title !== 'GREG Gym' ? `${out.title} · GREG Gym` : 'GREG Gym';
  autosize();
  fixDock();
  if (scrollTop) window.scrollTo(0, 0);
  onScroll();
  tick();
}
// Obejście błędu iOS (aplikacja z ikony, v1.7): na krótkich stronach wysokość okna bywa mniejsza od ekranu o pasek stanu
// i pasek kart „wisi” za wysoko. Wtedy dok dostaje pełną wysokość ekranu — tylko gdy treść sięga pod pasek stanu
// (odstęp na górze > 0), bo w innym wariancie tego błędu brakujący pas jest u góry i dół jest w porządku.
function fixDock() {
  const dock = $('#dock'), probe = $('#sa-probe');
  if (!dock) return;
  let h = '', mh = '';
  if (standalone && isIOS) {
    const portrait = window.innerHeight >= window.innerWidth;
    const sh = portrait ? Math.max(screen.width, screen.height) : Math.min(screen.width, screen.height);
    // v1.7.2: każda strona co najmniej o 1 px wyższa niż ekran. Nagranie Grega: na krótkich stronach (Historia, Trening
    // bez treningu) iPhone rysował tylko do wysokości widoku bez paska stanu — dół paska kart (podpisy) był ucięty.
    mh = (sh + 1) + 'px';
    const gap = sh - window.innerHeight, safeTop = probe ? probe.offsetHeight : 0;
    if (gap > 8 && gap < 120 && safeTop > 0) h = sh + 'px';
  }
  if (document.body.style.minHeight !== mh) document.body.style.minHeight = mh;
  if (dock.style.height !== h) dock.style.height = h;
}
window.addEventListener('resize', fixDock);
window.addEventListener('orientationchange', () => setTimeout(fixDock, 300));
if (window.visualViewport) window.visualViewport.addEventListener('resize', fixDock);
function onScroll() { $('#nav').classList.toggle('scrolled', window.scrollY > 30); }
function autosize(el) {
  (el ? [el] : document.querySelectorAll('textarea.note')).forEach((t) => { t.style.height = 'auto'; t.style.height = t.scrollHeight + 'px'; });
}

// ---------- Widoki ----------
const isIOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const standalone = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;

function installHint() {
  if (!isIOS || standalone) return '';
  return `<div class="banner info"><div class="grow"><b>Dodaj do ekranu głównego</b>Udostępnij → „Do ekranu początkowego”</div></div>`;
}
function backupBanner() {
  if (!backupDue()) return '';
  const when = S.lastBackup ? `Ostatnia: ${daysAgoText(Date.parse(S.lastBackup))}` : 'Brak kopii';
  return `<div class="banner"><div class="grow"><b>Kopia zapasowa</b>${when}</div><button class="row-btn" data-a="quickBackup">Zrób kopię</button></div>`;
}

// ---------- Kalendarz treningów (karta Historia) ----------
const isoOf = (t) => { const d = new Date(t); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const DF_CAL = new Intl.DateTimeFormat('pl-PL', { day: 'numeric', month: 'long' });
function workoutsByDay() {
  const m = {};
  for (const w of S.workouts) (m[isoOf(w.start)] = m[isoOf(w.start)] || []).push(w);
  for (const k in m) m[k].sort((a, b) => a.start - b.start);
  return m;
}
function calendarCard(byDay) {
  if (ui.calM == null) { const d = new Date(); ui.calM = new Date(d.getFullYear(), d.getMonth(), 1).getTime(); }
  if (!ui.calD) ui.calD = todayISO();
  const first = new Date(ui.calM), y = first.getFullYear(), mo = first.getMonth();
  const days = new Date(y, mo + 1, 0).getDate(), lead = (first.getDay() + 6) % 7; // tydzień od poniedziałku
  const today = todayISO();
  let cells = '', n = 0;
  const kc = []; // v1.13.1: jedzenie z Fitatu — żółta kropka przy dniu, średnia kcal miesiąca (pełne dni, bez dziś)
  for (let i = 0; i < lead; i++) cells += '<span class="cal-pad"></span>';
  for (let d = 1; d <= days; d++) {
    const iso = `${y}-${pad(mo + 1)}-${pad(d)}`, ws = byDay[iso] || [];
    if (ws.length) n += ws.length;
    const fd = foodDay(iso), food = fd && fd.kcal > 0;
    if (food && iso < today) kc.push(fd);
    const cls = ['cal-day', ws.length ? 'has' : '', iso === today ? 'today' : '', iso === ui.calD ? 'sel' : ''].filter(Boolean).join(' ');
    const label = `${DF_CAL.format(new Date(y, mo, d))}${ws.length ? `, ${ws.length} ${plural(ws.length, 'trening', 'treningi', 'treningów')}` : ''}${food ? `, ${fd.kcal} kcal` : ''}${iso === today ? ', dziś' : ''}`;
    cells += `<button class="${cls}" data-a="calDay" data-d="${iso}" aria-label="${esc(label)}" aria-pressed="${iso === ui.calD}"><span class="n">${d}</span><span class="dots" aria-hidden="true">${ws.length ? '<span class="dot"></span>' : ''}${food ? '<span class="dot f"></span>' : ''}</span></button>`;
  }
  const now = new Date(), atNow = y === now.getFullYear() && mo === now.getMonth();
  const wd = ['pn', 'wt', 'śr', 'cz', 'pt', 'so', 'nd'].map((x) => `<span>${x}</span>`).join('');
  return `<div class="card cal">
    <div class="cal-head">
      <button class="cal-arrow" data-a="calNav" data-v="-1" aria-label="Poprzedni miesiąc"><svg viewBox="0 0 12 20" aria-hidden="true"><path d="M10 2 2 10l8 8"/></svg></button>
      <div class="cal-title"><div class="m">${esc(DF.month.format(first))}</div><div class="c">${n ? `${n} ${plural(n, 'trening', 'treningi', 'treningów')}` : 'bez treningów'}${kc.length ? ` · śr. ${fmt(avg(kc.map((x) => x.kcal)), 0)} kcal` : ''}</div>${kc.length && macroText(macroAvg(kc)) ? `<div class="c">śr. ${esc(macroText(macroAvg(kc)))} g</div>` : ''}</div>
      <button class="cal-arrow" data-a="calNav" data-v="1" aria-label="Następny miesiąc"${atNow ? ' disabled' : ''}><svg viewBox="0 0 12 20" aria-hidden="true"><path d="M2 2l8 8-8 8"/></svg></button>
    </div>
    <div class="cal-wd" aria-hidden="true">${wd}</div>
    <div class="cal-grid">${cells}</div>
    ${S.food.length ? '<div class="legend"><span><i style="background:var(--green)"></i>Trening</span><span><i style="background:var(--yellow)"></i>Jedzenie</span></div>' : ''}
    ${atNow ? '' : '<button class="cal-today" data-a="calToday">Dziś</button>'}
  </div>`;
}
function calendarDay(byDay) {
  const ws = byDay[ui.calD] || [];
  const [y, m, d] = ui.calD.split('-').map(Number);
  let b = `<div class="section-h">${esc(DF.full.format(new Date(y, m - 1, d)))}</div>` + foodLine(ui.calD);
  if (!ws.length) return b + '<div class="card muted cal-none">Bez treningu</div>';
  for (const w of ws) {
    const st = wStats(w), prs = (w.prs || []).length;
    b += `<div class="list cal-w"><button class="list-row" data-a="openW" data-id="${w.id}"><div class="grow"><div class="t">${esc(wTitle(w))}</div><div class="s">${DF.time.format(w.start)}–${DF.time.format(w.end)} · ${dur(w.end - w.start)} · ${st.sets} ${plural(st.sets, 'seria', 'serie', 'serii')}${prs ? ` · 🏆 ${prs}` : ''}${w.strava && w.strava.hr ? ` · ♥ ${w.strava.hr}` : ''}</div></div>${CHEV}</button>
      ${w.note ? `<div class="ex-block small muted">📝 ${esc(w.note)}</div>` : ''}${w.items.map((it, i) => exBlock(w, it, i)).join('')}</div>`;
  }
  return b;
}

const VIEWS = {
  workout: () => (S.active ? editorView(S.active, 'active') : workoutHome()),
  edit: (v) => editorView(v.draft, 'edit'),

  history() {
    const byDay = workoutsByDay();
    const top = calendarCard(byDay);
    if (!S.workouts.length) return { title: 'Historia', large: true, body: top + '<div class="empty"><h3>Brak treningów</h3></div>' };
    let b = top + calendarDay(byDay), month = '';
    for (const w of S.workouts) {
      const m = DF.month.format(w.start);
      if (m !== month) { b += `${month ? '</div>' : '<h2 class="cal-all">Wszystkie treningi</h2>'}<div class="section-h">${esc(m)}</div><div class="list">`; month = m; }
      const st = wStats(w), prs = (w.prs || []).length, fd = foodDay(isoOf(w.start)); // v1.13.2: kcal z dnia treningu
      b += `<button class="list-row" data-a="openW" data-id="${w.id}"><div class="grow"><div class="t">${esc(wTitle(w))}</div><div class="s">${esc(DF.day.format(w.start))} · ${dur(w.end - w.start)} · ${st.sets} ${plural(st.sets, 'seria', 'serie', 'serii')}${prs ? ` · 🏆 ${prs}` : ''}${w.strava && w.strava.hr ? ` · ♥ ${w.strava.hr}` : ''}</div>${fd && fd.kcal > 0 ? `<div class="s">🍽 ${fmt(fd.kcal, 0)} kcal${macroText(fd) ? ` · ${esc(macroText(fd))} g` : ''}</div>` : ''}</div>${CHEV}</button>`;
    }
    return { title: 'Historia', large: true, body: b + '</div>' };
  },

  wdetail(v) {
    const w = S.workouts.find((x) => x.id === v.id);
    if (!w) return { title: 'Trening', body: '<div class="empty">Nie ma takiego treningu.</div>' };
    const st = wStats(w), prs = (w.prs || []).length;
    let b = `<p class="subtitle">${esc(DF.full.format(w.start))}, ${DF.time.format(w.start)}–${DF.time.format(w.end)}${w.src ? ` · ${esc(w.src)}` : ''}</p>`;
    b += `<div class="kv">
      <div class="tile"><div class="k">Czas</div><div class="v">${dur(w.end - w.start)}</div></div>
      <div class="tile"><div class="k">Serie robocze</div><div class="v">${st.sets}</div></div>
      <div class="tile"><div class="k">${st.vol ? 'Objętość' : st.km ? 'Bieganie' : 'Ćwiczenia'}</div><div class="v">${st.vol ? fmt(st.vol, 0) + ' kg' : st.km ? fmt(st.km, 2) + ' km' : w.items.length}</div></div>
      <div class="tile"><div class="k">Rekordy</div><div class="v">${prs ? '🏆 ' + prs : '—'}</div></div></div>`;
    b += foodLine(isoOf(w.start));
    b += stravaCard(w);
    if (w.note) b += `<div class="card">${esc(w.note)}</div>`;
    b += `<div class="list">${w.items.map((it, i) => exBlock(w, it, i)).join('')}</div>`;
    const gv = groupVolume([w]);
    if (gv.length > 1) b += `<div class="section-h">Partie</div>${groupVolList(gv)}`;
    b += `<button class="btn btn-primary" data-a="repeat" data-id="${w.id}">Powtórz ten trening</button>`;
    if (w.items.length) b += `<button class="btn btn-gray" data-a="saveAsPlan" data-id="${w.id}">Zapisz jako plan</button>`;
    b += `<button class="btn btn-gray" data-a="stravaPaste" data-id="${w.id}">Wklej ze Stravy</button>`;
    b += `<button class="btn btn-gray" data-a="editW" data-id="${w.id}">Edytuj</button>`;
    b += `<button class="btn btn-danger" data-a="delW" data-id="${w.id}">Usuń trening</button>`;
    return { title: wTitle(w), large: true, body: b };
  },

  // v1.12: edycja planu — nazwa, dni (nazwa do zmiany), ćwiczenia z liczbą serii i zakresem powtórzeń.
  plan(v) {
    const p = planById(v.id);
    if (!p) return { title: 'Plan', body: '<div class="empty">Nie ma takiego planu.</div>', backLabel: 'Trening' };
    const td = planToday(p); // v1.16
    let b = `<div class="card"><input class="plan-name" data-f="pname" data-id="${p.id}" value="${esc(p.name)}" placeholder="Nazwa planu" aria-label="Nazwa planu" autocomplete="off" enterkeyhint="done"></div>`;
    p.days.forEach((d, k) => {
      b += `<div class="day-h"><input class="day-name" data-f="dname" data-id="${p.id}" data-k="${k}" value="${esc(d.name)}" placeholder="Dzień" aria-label="Nazwa dnia" autocomplete="off" enterkeyhint="done">${td.d === d && p.days.length > 1 ? `<span class="badge">${td.ok ? 'Na dziś' : 'Następny'}</span>` : ''}<button class="icon-btn" data-a="planDayMenu" data-id="${p.id}" data-k="${k}" aria-label="Opcje dnia">⋯</button></div>`;
      if (d.items.length) {
        b += `<div class="list">${d.items.map((x, j) => `<button class="list-row" data-a="planItemMenu" data-id="${p.id}" data-k="${k}" data-j="${j}"><div class="grow"><div class="t">${esc(exById(x.exId).name)}</div>${x.sup ? `<div class="s">Superseria ${x.sup}</div>` : ''}</div><div class="v">${esc(planItemText(x))}</div></button>`).join('')}</div>`;
      }
      b += planVoiceHtml(p.id, k); // v1.12.4: dyktowanie ćwiczeń (voice.js)
      b += `<button class="btn btn-tinted" data-a="planAddEx" data-id="${p.id}" data-k="${k}">＋ Dodaj ćwiczenia</button>`;
    });
    b += `<button class="btn btn-gray" data-a="planDayAdd" data-id="${p.id}">＋ Dodaj dzień</button>`;
    b += `<button class="btn btn-danger" data-a="planDel" data-id="${p.id}">Usuń plan</button>`;
    return { title: p.name || 'Plan', body: b, backLabel: 'Trening' };
  },

  exercises() {
    const b = `<input class="search" type="search" data-f="exq" placeholder="Szukaj ćwiczenia" value="${esc(ui.exq)}" autocomplete="off" enterkeyhint="search"><div id="ex-list">${exList()}</div>`;
    return { title: 'Ćwiczenia', large: true, body: b, right: '<button class="nav-btn" data-a="newEx" aria-label="Nowe ćwiczenie"><svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg></button>' };
  },

  exercise(v) {
    const e = exById(v.id), type = e.type, rec = records(e.id, type), hist = exHistory(e.id);
    let b = `<p class="subtitle">${esc(e.group)} · ${esc(TYPES[type].label)}${e.custom ? ' · własne' : ''}</p>`;
    const goal = S.goals[e.id], ga = `data-a="goalEdit" data-id="${e.id}"`; // v1.16: cel
    b += `<div class="list">${type !== 'run' ? `<button class="list-row" data-a="setupEdit" data-id="${e.id}"><div class="grow"><div class="t">Ustawienia maszyny</div>${S.setup[e.id] ? `<div class="s">${esc(S.setup[e.id])}</div>` : ''}</div>${CHEV}</button>` : ''}${goal ? goalRow(e, goal, ga, `Cel: ${esc(goalLabel(e, goal))}`) : `<button class="list-row" ${ga}><div class="grow"><div class="t">Cel</div></div><div class="v muted">Ustaw</div>${CHEV}</button>`}</div>`; // v1.12
    if (!hist.length) {
      b += '<div class="empty"><h3>Brak wyników</h3></div>';
    } else {
      b += `<div class="section-h">Rekordy</div><div class="kv">${REC[type].filter((d) => !(d[4] && d[4].includes('opt')) || rec[d[0]]).map(([k, label, , unit]) => `<div class="tile"><div class="k">${label}</div><div class="v">${rec[k] ? esc(fmtVal(rec[k].v, unit, rec[k].s, type)) : '—'}</div><div class="d">${rec[k] ? esc(DF.dayY.format(rec[k].t)) : '&nbsp;'}</div></div>`).join('')}</div>`;
      const defs = CHART[type], m = defs.find((d) => d[0] === ui.metric[e.id]) || defs[0];
      const seg = defs.length > 1 ? `<div class="seg" role="tablist">${defs.map((d) => `<button class="${d === m ? 'on' : ''}" role="tab" aria-selected="${d === m}" data-a="metric" data-id="${e.id}" data-k="${d[0]}">${d[1]}</button>`).join('')}</div>` : '';
      const gm = goal && goalMetric(e, goal), gLine = gm && gm.k === m[0] && !goalDoneW(e, goal) ? gm.target : null;
      b += `<div class="section-h">Postęp</div><div class="card">${seg}${chart(series(e.id, m), m[4], 'Najlepiej', m[3] === 'min', gLine)}</div>`;
      b += `<div class="section-h">Historia</div><div class="list">${hist.slice(0, 30).map(({ w, sets }) => `<button class="list-row" data-a="openW" data-id="${w.id}"><div class="grow"><div class="t">${esc(DF.day.format(w.start))}</div><div class="sets-ro">${setsText(sets, type)}</div></div>${CHEV}</button>`).join('')}</div>`;
    }
    if (e.custom) b += `<button class="btn btn-gray" data-a="editEx" data-id="${e.id}">Edytuj ćwiczenie</button><button class="btn btn-danger" data-a="delEx" data-id="${e.id}">Usuń ćwiczenie</button>`;
    return { title: e.name, large: true, body: b };
  },

  meas(v) {
    const def = measDef(v.k) || MEAS[0], [k, label, lr] = def;
    const side = lr ? (ui.metric['meas-' + k] || 'L') : '';
    const key = k + side, arr = measSeries(key);
    let b = '';
    if (lr) b += `<div class="seg" role="tablist">${[['L', 'Lewa'], ['R', 'Prawa']].map(([s, t]) => `<button class="${s === side ? 'on' : ''}" role="tab" aria-selected="${s === side}" data-a="measSide" data-k="${k}" data-s="${s}">${t}</button>`).join('')}</div>`;
    if (!arr.length) b += '<div class="empty"><h3>Brak pomiarów</h3></div>';
    else {
      b += `<div class="card">${chart(arr.map((x) => ({ t: dayT(x.d), v: x.v })), 'cm', 'Najwięcej')}</div>`;
      b += `<div class="section-h">Historia</div><div class="list">${arr.slice().reverse().map((x, i, a) => {
        const p = a[i + 1], df = p ? x.v - p.v : 0;
        return `<button class="list-row" data-a="measMenu" data-d="${x.d}"><div class="grow">${esc(DF.dayY.format(dayT(x.d)))}</div>${p && Math.abs(df) >= 0.05 ? `<div class="muted small">${df > 0 ? '+' : '−'}${fmt(Math.abs(df), 1)}</div>` : ''}<div class="v">${fmt(x.v, 1)} cm</div></button>`;
      }).join('')}</div>`;
    }
    b += '<button class="btn btn-tinted" data-a="addMeas">＋ Dodaj pomiary</button>';
    return { title: label, large: true, body: b, backLabel: 'Profil' };
  },

  me() {
    let b = backupBanner();
    const bw = [...S.body].sort((a, c) => a.d.localeCompare(c.d));
    const last = bw[bw.length - 1], prev = bw[bw.length - 2];
    b += '<div class="section-h">Waga ciała</div><div class="card">';
    if (last) {
      const diff = prev ? last.kg - prev.kg : null;
      b += `<div style="display:flex;align-items:baseline;gap:10px"><div style="font-size:34px;font-weight:700">${fmt(last.kg, 1)} kg</div>${diff != null && Math.abs(diff) >= 0.05 ? `<div class="muted">${diff > 0 ? '+' : '−'}${fmt(Math.abs(diff), 1)} kg</div>` : ''}</div>`;
      b += `<div class="small muted" style="margin-bottom:8px">${esc(DF.dayY.format(dayT(last.d)))}</div>`;
      if (bw.length > 1) b += chart(bw.map((x) => ({ t: dayT(x.d), v: x.kg })), 'kg', 'Najwięcej');
    } else {
      b += '<p class="muted">Brak pomiarów</p>';
    }
    b += '<button class="btn btn-tinted" data-a="addBody">＋ Dodaj pomiar</button></div>';
    if (bw.length) b += `<div class="list">${bw.slice(-5).reverse().map((x) => `<button class="list-row" data-a="bodyMenu" data-d="${x.d}"><div class="grow">${esc(DF.dayY.format(dayT(x.d)))}</div><div class="v">${fmt(x.kg, 1)} kg</div></button>`).join('')}</div>`;

    b += foodSection();
    b += measSection();

    b += `<div class="section-h">Kopia zapasowa</div><div class="card"><p>${S.lastBackup ? `Ostatnia: <b>${esc(DF.dayY.format(Date.parse(S.lastBackup)))}</b> (${daysAgoText(Date.parse(S.lastBackup))})` : 'Brak kopii'}</p>
      <button class="btn btn-primary" data-a="quickBackup">Zrób kopię</button>
      <button class="btn btn-gray" data-a="backup">Zapisz plik</button>
      <button class="btn btn-gray" data-a="restore">Przywróć</button></div>`;

    const totalSets = S.workouts.reduce((a, w) => a + wStats(w).sets, 0);
    b += `<div class="section-h">Statystyki</div><div class="list">
      <div class="list-row"><div class="grow">Treningi</div><div class="v">${S.workouts.length}</div></div>
      <div class="list-row"><div class="grow">Serie robocze</div><div class="v">${totalSets}</div></div>
      <div class="list-row"><div class="grow">Własne ćwiczenia</div><div class="v">${S.custom.length}</div></div>
      ${S.workouts.length ? `<div class="list-row"><div class="grow">Pierwszy trening</div><div class="v">${esc(DF.dayY.format(S.workouts[S.workouts.length - 1].start))}</div></div>` : ''}</div>`;
    b += `<div class="section-h">O aplikacji</div><div class="list">
      <div class="list-row"><div class="grow">Wersja</div><div class="v">${VERSION}</div></div>
      <div class="list-row"><div class="grow">Trwałe przechowywanie</div><div class="v">${persisted == null ? '—' : persisted ? 'włączone' : 'niepotwierdzone'}</div></div></div>
      <p class="section-f credit">Model ciała: BodyParts3D, © The Database Center for Life Science, CC BY 4.0 (<a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener">licencja</a>), zmodyfikowany.</p>`;
    return { title: 'Profil', large: true, body: b };
  },
};

// ---------- Pomiary ciała (v1.9) ----------
function measValText(k, lr) {
  // Pod nazwą: zmiana od poprzedniego pomiaru (dla par też, która strona). Po prawej krótko, żeby wiersz się mieścił.
  if (!lr) { const a = measSeries(k); return a.length ? { v: `${fmt(a[a.length - 1].v, 1)} cm`, df: measDiff(a) && `${measDiff(a)} cm` } : null; }
  const L = measSeries(k + 'L'), R = measSeries(k + 'R');
  if (!L.length && !R.length) return null;
  const val = (a) => (a.length ? fmt(a[a.length - 1].v, 1) : '—');
  const dfs = [measDiff(L) && `L ${measDiff(L)}`, measDiff(R) && `P ${measDiff(R)}`].filter(Boolean).join(' · ');
  return { v: `${val(L)} / ${val(R)} cm`, df: `lewa / prawa${dfs ? ` · ${dfs} cm` : ''}` };
}
function measSection() {
  let b = '<div class="section-h">Pomiary ciała</div>';
  if (!S.meas.length) {
    return b + '<button class="btn btn-tinted" data-a="addMeas">＋ Dodaj pomiary</button>';
  }
  const last = S.meas[S.meas.length - 1];
  b += `<div class="list">${MEAS.map(([k, label, lr]) => {
    const t = measValText(k, lr);
    if (!t) return '';
    return `<button class="list-row" data-a="openMeas" data-k="${k}"><div class="grow"><div class="t">${esc(label)}</div>${t.df ? `<div class="s">${esc(t.df)}</div>` : ''}</div><div class="v">${esc(t.v)}</div>${CHEV}</button>`;
  }).join('')}</div>`;
  b += `<p class="section-f">Ostatni pomiar: ${esc(DF.dayY.format(dayT(last.d)))}</p>`;
  b += '<button class="btn btn-tinted" data-a="addMeas">＋ Dodaj pomiary</button>';
  return b;
}

function workoutHome() {
  let b = installHint() + backupBanner();
  b += '<button class="btn btn-primary" data-a="start">Rozpocznij trening</button>';
  b += '<button class="btn btn-tinted" data-a="stravaPaste">Wklej ze Stravy</button>';
  b += plansSection();
  b += goalsSection(); // v1.16
  if (S.workouts.length) {
    const wk = weekStats(), pw = weekStats(-1);
    const prevTxt = pw.n ? `Poprzedni tydzień: ${pw.vol ? fmt(pw.vol, 0) + ' kg · ' : ''}${pw.sets} ${plural(pw.sets, 'seria', 'serie', 'serii')}` : 'Poprzedni tydzień: bez treningu';
    b += `<div class="section-h">Ten tydzień</div><div class="kv"><div class="tile"><div class="k">Treningi</div><div class="v">${wk.n}</div></div><div class="tile"><div class="k">Serie robocze</div><div class="v">${wk.sets}</div></div>
      ${wk.vol || pw.vol || !(wk.km || pw.km) ? `<div class="tile wide"><div class="k">Objętość</div><div class="v">${fmt(wk.vol, 0)} kg</div><div class="d">${esc(prevTxt)}</div></div>` : ''}${wk.km || pw.km ? `
      <div class="tile wide"><div class="k">Bieganie</div><div class="v">${fmt(wk.km, 1)} km</div><div class="d">Poprzedni tydzień: ${pw.km ? fmt(pw.km, 1) + ' km' : 'bez biegania'}</div></div>` : ''}</div>`;
    const gv = groupVolume(wk.ws);
    if (gv.length) b += `<div class="section-h">Partie w tym tygodniu</div>${groupVolList(gv)}`;
    b += `<div class="section-h">Powtórz trening</div><div class="list">${S.workouts.slice(0, 5).map((w) => `<div class="list-row"><button class="grow" style="text-align:left;min-width:0" data-a="openW" data-id="${w.id}"><div class="t">${esc(wTitle(w))}</div><div class="s">${esc(DF.day.format(w.start))} · ${w.items.length} ${plural(w.items.length, 'ćwiczenie', 'ćwiczenia', 'ćwiczeń')}</div></button><button class="row-btn" data-a="repeat" data-id="${w.id}">Powtórz</button></div>`).join('')}</div>`;
    b += `<p class="section-f">Ostatni trening: ${daysAgoText(S.workouts[0].start)}.</p>`;
  }
  return { title: 'Trening', large: true, body: b };
}

// v1.12: plany na karcie Trening — nazwa planu otwiera edycję, „Start” uruchamia dzień (od razu tabele serii).
function plansSection() {
  let b = '<div class="section-h">Plany</div>';
  const rs = S.plans.length ? recoveryStatus() : null;
  for (const p of S.plans) {
    const td = planToday(p, rs); // v1.16: „Na dziś” wg regeneracji; dzień po kolei pokazuje, co jeszcze zmęczone
    const badge = (d) => (td.d === d && p.days.length > 1 ? ` <span class="badge">${td.ok ? 'Na dziś' : 'Następny'}</span>` : '');
    const tired = (d) => (td.d === d ? tiredLine(td.tired) : td.seq === d ? tiredLine(td.seqTired) : '');
    b += `<div class="list"><button class="list-row" data-a="openPlan" data-id="${p.id}"><div class="grow"><div class="t">${esc(p.name || 'Plan')}</div></div><div class="v muted">Edytuj</div>${CHEV}</button>`;
    b += p.days.map((d) => `<div class="list-row"><div class="grow"><div class="t">${esc(dayName(d))}${badge(d)}</div><div class="s">${esc(dayText(d))}</div>${tired(d)}</div>${d.items.length ? `<button class="row-btn" data-a="planStart" data-p="${p.id}" data-d="${d.id}">Start</button>` : ''}</div>`).join('');
    b += '</div>';
  }
  return b + '<button class="btn btn-gray" data-a="newPlan">＋ Nowy plan</button>';
}

function editorView(w, mode) {
  let b = mode === 'active'
    ? `<div class="timer" id="elapsed" data-start="${w.start}"></div>${typeof voiceFieldHtml === 'function' ? voiceFieldHtml() : ''}` // v1.7: pole dyktowania nad listą ćwiczeń
    : `<p class="subtitle" style="margin-top:6px">${esc(DF.full.format(w.start))}</p>`;
  b += `<div class="card"><textarea class="note" data-f="wnote" rows="1" placeholder="Notatka">${esc(w.note || '')}</textarea></div>`;
  w.items.forEach((it, i) => { b += itemCard(w, it, i, mode); });
  if (mode === 'active') {
    b += '<button class="btn btn-tinted" data-a="addEx">＋ Dodaj ćwiczenie</button>';
    b += '<button class="btn btn-primary" data-a="finish">Zakończ trening</button><button class="btn btn-danger" data-a="cancelW">Anuluj trening</button>';
    return { title: (w.plan && w.plan.name) || 'Trening', large: true, body: b, right: '<button class="nav-btn bold" data-a="finish">Zakończ</button>' };
  }
  b += '<button class="btn btn-tinted" data-a="addEx">＋ Dodaj ćwiczenie</button>';
  b += '<button class="btn btn-primary" data-a="saveEdit">Zapisz zmiany</button>';
  return { title: 'Edycja treningu', body: b, backLabel: 'Anuluj', right: '<button class="nav-btn bold" data-a="saveEdit">Zapisz</button>' };
}

function f2In(s, type) {
  const f = TYPES[type].f2, v = s[f];
  if (v == null) return '';
  return f === 't' ? fmtTime(v) : fmtIn(v);
}

const CLOCK = '<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="9" r="5.6"/><path d="M8 6.2V9l1.8 1.2M6.4 1.6h3.2"/></svg>';
function itemCard(w, it, i, mode = 'active') {
  const e = exById(it.exId), T = TYPES[e.type], run = e.type === 'run', rir = !!T.rir;
  const prev = prevSets(it.exId, w);
  const prior = records(it.exId, e.type, w.start, w.id);
  const firstSup = it.sup && !(w.items[i - 1] && w.items[i - 1].sup === it.sup);
  let n = 0;
  const rows = it.sets.map((s, j) => {
    const lab = s.warm ? 'R' : String(++n);
    const p = prevMatch(prev, it.sets, j);
    const ph = p || (j > 0 ? it.sets[j - 1] : null);
    const cls = ['srow', s.done ? 'done' : '', s.warm ? 'warm' : '', isSetPR(s, e.type, prior) ? 'is-pr' : ''].join(' ');
    const d = `data-i="${i}" data-j="${j}"`;
    return `<div class="${cls}" ${d}>
      <button class="setno" data-a="setMenu" ${d} aria-label="Seria ${lab}${s.warm ? ', rozgrzewkowa' : ''} — opcje">${lab}</button>
      <span class="prev">${!p ? '—' : run ? [p.d > 0 ? fmtDist(p.d) : '', p.t > 0 ? fmtTime(p.t) : ''].filter(Boolean).map(esc).join('<br>') : esc(setShort(p, e.type))}</span>
      ${run ? `<input class="sin" data-f="km" ${d} inputmode="decimal" autocomplete="off" value="${kmIn(s.d)}" placeholder="${ph && ph.d != null ? esc(kmIn(ph.d)) : ''}" aria-label="Dystans w km, seria ${lab}">`
    : `<input class="sin" data-f="w" ${d} inputmode="decimal" autocomplete="off" value="${fmtIn(s.w)}" placeholder="${ph && ph.w != null ? esc(fmtIn(ph.w)) : ''}" aria-label="${T.cols[0]}, seria ${lab}">`}
      <input class="sin" data-f="${T.in2 || T.f2}" ${d} inputmode="${T.f2 === 'r' ? 'numeric' : 'decimal'}" autocomplete="off" value="${esc(f2In(s, e.type))}" placeholder="${ph ? esc(f2In(ph, e.type)) : ''}" aria-label="${run ? 'Czas biegu (minuty albo min:s)' : T.cols[1]}, seria ${lab}">
      ${rir ? `<input class="sin" data-f="rir" ${d} inputmode="numeric" autocomplete="off" value="${s.rir != null ? s.rir : ''}" placeholder="${p && p.rir != null ? p.rir : ''}" aria-label="RIR — powtórzenia w zapasie, seria ${lab}">` : ''}
      <button class="check" data-a="check" ${d} aria-label="Seria ${lab} zrobiona" aria-pressed="${!!s.done}">✓</button>
    </div>${run ? `<div class="pace-line" ${d}>${paceText(s)}</div>` : ''}${s.n != null ? `<input class="set-note" data-f="snote" ${d} value="${esc(s.n)}" placeholder="Notatka" autocomplete="off" aria-label="Notatka do serii ${lab}">` : ''}`;
  }).join('');
  const active = mode === 'active';
  const rs = restSec(it.exId);
  const restBtn = active ? `<button class="rest-chip${rs ? '' : ' off'}" data-a="restMenu" data-i="${i}" aria-label="Przerwa po serii: ${esc(restLabel(rs))} — zmień">${CLOCK}${rs ? fmtTime(rs) : 'wył.'}</button>` : '';
  let hints = '';
  if (active) {
    const h = progressHint(it, w), notes = lastNotes(it, w);
    if (h) hints += `<div class="ex-hint"><span aria-hidden="true">💡</span><span>${esc(h)}</span></div>`;
    if (notes.length) hints += `<div class="ex-hint"><span aria-hidden="true">📝</span><span>Ostatnio: ${notes.map((x) => `„${esc(x)}”`).join(', ')}</span></div>`;
  }
  // v1.12: zakres powtórzeń z planu (np. 8–12) obok nazwy i stałe ustawienia maszyny nad podpowiedziami.
  const goal = it.lo ? `<span class="goal-chip" aria-label="Cel: ${it.lo}–${it.hi} powtórzeń">${it.lo}–${it.hi}</span>` : '';
  const setup = S.setup[e.id] ? `<button class="ex-hint setup" data-a="setupEdit" data-id="${e.id}" aria-label="Ustawienia maszyny: ${esc(S.setup[e.id])} — zmień"><span aria-hidden="true">⚙️</span><span>${esc(S.setup[e.id])}</span></button>` : '';
  return `<section class="excard${it.sup ? ' sup' : ''}">
    ${firstSup ? `<div class="sup-label">Superseria ${it.sup}</div>` : ''}
    <header><button class="ex-name" data-a="openEx" data-id="${e.id}">${esc(e.name)}</button>${goal}${restBtn}<button class="icon-btn" data-a="itemMenu" data-i="${i}" aria-label="Opcje ćwiczenia">⋯</button></header>
    ${setup}${hints}
    ${it.note != null ? `<input class="ex-note" data-f="inote" data-i="${i}" value="${esc(it.note)}" placeholder="Notatka" autocomplete="off">` : ''}
    <div class="sets${run ? ' run' : ''}${rir ? ' rir' : ''}"><div class="srow head"><span>Seria</span><span>Poprzednio</span><span>${T.cols[0]}</span><span>${T.cols[1]}</span>${rir ? '<span>RIR</span>' : ''}<span>✓</span></div>${rows}</div>
    <button class="add-set" data-a="addSet" data-i="${i}">＋ Dodaj ${e.id === 'run-intervals' ? 'odcinek' : 'serię'}</button>
  </section>`;
}

const paceText = (s) => { const p = paceOf(s); return p ? `Tempo ${fmtPace(p)}` : ''; };
function setsText(sets, type) {
  let n = 0;
  const note = (s) => (s.n ? ` <span class="sn">(${esc(s.n)})</span>` : '');
  const rir = (s) => (s.rir != null ? ` <span class="rir">RIR ${s.rir}</span>` : ''); // v1.12
  const txt = (s) => esc(type === 'run' ? setLong(s, type) : setShort(s, type));
  // v1.15.1: seria nie łamie się w środku („57,5 × ⏎ 2”, „RIR ⏎ 1”) — cała w jednym kawałku (bieg może się łamać: długi tekst).
  const one = (s) => (s.warm ? `<span class="w">R</span> ${txt(s)}` : `${++n}. ${txt(s)}`) + rir(s);
  return sets.map((s) => (type === 'run' ? one(s) : `<span class="st">${one(s)}</span>`) + note(s)).join(' · ');
}
function exBlock(w, it, i) {
  const e = exById(it.exId);
  const firstSup = it.sup && !(w.items[i - 1] && w.items[i - 1].sup === it.sup);
  const prs = (w.prs || []).filter((p) => p.exId === it.exId).map((p) => { const l = prLabel(p); return `🏆 ${esc(l.what)}: ${esc(l.v)}`; }).join('<br>');
  return `<div class="ex-block">${firstSup ? `<div class="sup-label">Superseria ${it.sup}</div>` : ''}
    <button class="name" data-a="openEx" data-id="${e.id}">${esc(e.name)}</button>
    <div class="sets-ro">${setsText(it.sets, e.type)}</div>
    ${it.note ? `<div class="small muted" style="margin-top:2px">📝 ${esc(it.note)}</div>` : ''}
    ${prs ? `<div class="pr-badge">${prs}</div>` : ''}</div>`;
}

function usageCounts() {
  const c = {};
  for (const w of S.workouts) for (const id of new Set(w.items.map((it) => it.exId))) c[id] = (c[id] || 0) + 1;
  return c;
}
function exList() {
  const q = norm(ui.exq), counts = usageCounts();
  const all = [...exMap().values()].filter((e) => exMatches(e, q));
  if (!all.length) return `<div class="empty"><p>Nic nie znaleziono.</p><button class="btn btn-tinted" data-a="newEx" data-name="${esc(ui.exq)}">＋ Dodaj „${esc(ui.exq)}”</button></div>`;
  let b = '';
  for (const g of GROUPS) {
    const list = all.filter((e) => e.group === g).sort((a, c) => (counts[c.id] || 0) - (counts[a.id] || 0) || a.name.localeCompare(c.name, 'pl'));
    if (!list.length) continue;
    b += `<div class="section-h">${esc(g)}</div><div class="list">${list.map((e) => `<button class="list-row" data-a="openEx" data-id="${e.id}"><div class="grow"><div class="t">${esc(e.name)}</div><div class="s">${counts[e.id] ? `${counts[e.id]} ${plural(counts[e.id], 'trening', 'treningi', 'treningów')} · ` : ''}${esc(TYPES[e.type].label)}${e.custom ? ' · własne' : ''}</div></div>${CHEV}</button>`).join('')}</div>`;
  }
  return b;
}

// ---------- Arkusze (okna od dołu) ----------
function openSheet(s) { sheet = s; renderSheet(); }
function closeSheet() {
  // v1.7: najpierw zdejmij klawiaturę/dyktowanie z pola w arkuszu, potem usuń arkusz i wyrównaj widok (iPhone potrafi zostawić przesunięty ekran).
  const a = document.activeElement;
  if (a && a.blur && $('#sheet-root').contains(a)) a.blur();
  sheet = null; renderSheet();
  if (window.visualViewport && visualViewport.offsetTop > 0) setTimeout(() => window.scrollTo(window.scrollX, window.scrollY), 60);
}
function renderSheet() {
  const root = $('#sheet-root');
  if (!sheet) { root.innerHTML = ''; document.body.style.overflow = ''; return; }
  document.body.style.overflow = 'hidden';
  root.innerHTML = `<div class="overlay">${SHEETS[sheet.type]()}</div>`;
}
function actionSheet(title, acts) { openSheet({ type: 'actions', title, acts }); }

function pickerList() {
  const q = norm(sheet.q), sel = new Set(sheet.sel), counts = usageCounts();
  const all = [...exMap().values()].filter((e) => exMatches(e, q));
  if (!all.length) return `<div class="empty"><p>Nic nie znaleziono.</p></div>`;
  const row = (e) => `<button class="list-row" data-a="pickToggle" data-id="${e.id}" aria-pressed="${sel.has(e.id)}"><span class="check-mark">${sel.has(e.id) ? '✓' : ''}</span><div class="grow"><div class="t">${esc(e.name)}</div><div class="s">${esc(e.group)} · ${esc(TYPES[e.type].label)}</div></div></button>`;
  let b = '';
  // v1.12: na starcie treningu — następny dzień z każdego planu (stuknięcie = od razu tabele serii).
  if (sheet.fresh && !q) {
    const rows = S.plans.map((p) => [p, planToday(p).d]).filter(([, d]) => d && d.items.length) // v1.16: dzień na dziś
      .map(([p, d]) => `<button class="list-row" data-a="planStart" data-p="${p.id}" data-d="${d.id}"><span class="check-mark" aria-hidden="true">▶︎</span><div class="grow"><div class="t">${esc(dayName(d))}</div><div class="s">${esc(p.name || 'Plan')} · ${esc(dayText(d))}</div></div></button>`);
    if (rows.length) b += `<div class="section-h">Plan</div><div class="list">${rows.join('')}</div>`;
  }
  const recent = q ? [] : all.filter((e) => counts[e.id]).sort((a, c) => counts[c.id] - counts[a.id]).slice(0, 8);
  if (recent.length) b += `<div class="section-h">Najczęściej robione</div><div class="list">${recent.map(row).join('')}</div>`;
  for (const g of GROUPS) {
    const list = all.filter((e) => e.group === g).sort((a, c) => a.name.localeCompare(c.name, 'pl'));
    if (list.length) b += `<div class="section-h">${esc(g)}</div><div class="list">${list.map(row).join('')}</div>`;
  }
  return b;
}
const pickLabel = () => (sheet.sel.length ? `Dodaj (${sheet.sel.length})` : 'Dodaj');

const SHEETS = {
  actions: () => `<div class="sheet actions" role="dialog" aria-modal="true"><div class="grp">${sheet.title ? `<div class="ttl">${esc(sheet.title)}</div>` : ''}${sheet.acts.map((a, k) => `<button class="${a.destructive ? 'destructive' : ''}" data-a="act" data-k="${k}">${esc(a.label)}</button>`).join('')}</div><div class="grp"><button class="cancel" data-a="closeSheet">Anuluj</button></div></div>`,

  picker: () => `<div class="sheet tall" role="dialog" aria-modal="true" aria-label="${sheet.goal ? 'Cel' : 'Dodaj ćwiczenia'}"><div class="grabber"></div>
    <div class="sheet-head"><button class="nav-btn" data-a="closeSheet" style="justify-self:start">Anuluj</button><h2>${sheet.goal ? 'Cel' : 'Dodaj ćwiczenia'}</h2>${sheet.goal ? '<span></span>' : `<button class="nav-btn bold" id="pick-add" data-a="pickAdd" style="justify-self:end">${pickLabel()}</button>`}</div>
    <input class="search" type="search" data-f="pickq" placeholder="Szukaj ćwiczenia" value="${esc(sheet.q)}" autocomplete="off" enterkeyhint="search">
    <div class="sheet-body"><div id="pick-list">${pickerList()}</div>${sheet.goal ? '' : '<button class="btn btn-tinted" data-a="newEx" data-from="picker">＋ Nowe ćwiczenie</button>'}</div></div>`,

  // v1.16: cel na ćwiczenie — pola zależne od rodzaju; pod spodem obecny najlepszy wynik.
  goal: () => {
    const e = exById(sheet.exId), g = sheet.g || {}, t = e.type;
    const f = (id, label, v, ph, mode = 'decimal') => `<label class="field"><span>${label}</span><input id="gl-${id}" inputmode="${mode}" value="${v != null ? esc(v) : ''}" placeholder="${ph}" autocomplete="off"></label>`;
    let body = '';
    if (t === 'wr') body = `<div class="meas-grid">${f('w', 'Ciężar (kg)', g.w != null ? fmtIn(g.w) : null, 'np. 100')}${f('r', 'Powtórzenia', g.r || null, '1', 'numeric')}</div>`;
    else if (t === 'bw') body = `<div class="meas-grid">${f('r', 'Powtórzenia', g.r || null, 'np. 15', 'numeric')}${f('w', 'Dociążenie (kg)', g.w ? fmtIn(g.w) : null, '—')}</div>`;
    else if (t === 'time') body = f('t', 'Czas (m:ss)', g.t ? fmtTime(g.t) : null, 'np. 3:00');
    else if (t === 'dist') body = f('d', 'Dystans (m)', g.d || null, 'np. 1000', 'numeric');
    else body = `<div class="seg" role="tablist">${GOAL_RUN.map(([k, l]) => `<button class="${sheet.k === k ? 'on' : ''}" role="tab" aria-selected="${sheet.k === k}" data-a="goalRun" data-k="${k}">${l}</button>`).join('')}</div>${f('t', 'Czas (m:ss)', g.t ? fmtTime(g.t) : null, 'np. 25:00')}`;
    const gm = goalMetric(e, { ...g, k: sheet.k, w: g.w || 0, r: g.r || 1, t: g.t || 1, d: g.d || 1 });
    const pts = series(e.id, [gm.k, '', gm.fn, gm.lo ? 'min' : 'max']);
    const best = pts.length ? pts.reduce((a, p) => (gm.lo ? Math.min(a, p.v) : Math.max(a, p.v)), gm.lo ? Infinity : -Infinity) : null;
    const now = best == null ? '' : t === 'wr' ? `Teraz: szac. 1RM ${fmt(best, 1)} kg` : t === 'bw' ? `Teraz: ${fmt(best, 0)} powt.` : t === 'dist' ? `Teraz: ${fmtDist(best)}` : `Teraz: ${fmtTime(best)}`;
    return `<div class="sheet" role="dialog" aria-modal="true" aria-label="Cel"><div class="grabber"></div>
    <div class="sheet-head"><button class="nav-btn" data-a="closeSheet" style="justify-self:start">Anuluj</button><h2>Cel</h2><button class="nav-btn bold" data-a="goalSave" style="justify-self:end">Zapisz</button></div>
    <p class="subtitle" style="margin:0 4px 10px">${esc(e.name)}</p>${body}
    ${now ? `<p class="small muted" style="margin:0 4px 12px">${esc(now)}</p>` : ''}
    ${S.goals[e.id] ? '<button class="btn btn-danger" data-a="goalDel">Usuń cel</button>' : ''}</div>`;
  },

  exform: () => {
    const s = sheet, used = s.id && isUsed(s.id);
    return `<div class="sheet" role="dialog" aria-modal="true" aria-label="${s.id ? 'Edytuj ćwiczenie' : 'Nowe ćwiczenie'}"><div class="grabber"></div>
    <div class="sheet-head"><button class="nav-btn" data-a="exformCancel" style="justify-self:start">Anuluj</button><h2>${s.id ? 'Edytuj ćwiczenie' : 'Nowe ćwiczenie'}</h2><button class="nav-btn bold" data-a="exformSave" style="justify-self:end">Zapisz</button></div>
    <label class="field"><span>Nazwa</span><input id="exf-name" value="${esc(s.name)}" placeholder="np. Wyciskanie na suwnicy Smitha" autocomplete="off" enterkeyhint="done"></label>
    <label class="field"><span>Partia mięśni</span><select id="exf-group">${GROUPS.map((g) => `<option${g === s.group ? ' selected' : ''}>${esc(g)}</option>`).join('')}</select></label>
    <label class="field"><span>Rodzaj wyniku</span><select id="exf-type"${used ? ' disabled' : ''}>${Object.entries(TYPES).map(([k, t]) => `<option value="${k}"${k === s.etype ? ' selected' : ''}>${esc(t.label)}</option>`).join('')}</select></label>
    ${used ? '<p class="small muted" style="margin:0 4px">Rodzaj zablokowany — są zapisane serie.</p>' : ''}</div>`;
  },

  body: () => {
    const last = [...S.body].sort((a, c) => a.d.localeCompare(c.d)).pop();
    return `<div class="sheet" role="dialog" aria-modal="true" aria-label="Waga ciała"><div class="grabber"></div>
    <div class="sheet-head"><button class="nav-btn" data-a="closeSheet" style="justify-self:start">Anuluj</button><h2>Waga ciała</h2><button class="nav-btn bold" data-a="bodySave" style="justify-self:end">Zapisz</button></div>
    <label class="field"><span>Waga (kg)</span><input id="bw-kg" inputmode="decimal" placeholder="${last ? esc(fmtIn(last.kg)) : 'np. 82,5'}" autocomplete="off"></label>
    <label class="field"><span>Data</span><input id="bw-date" type="date" value="${todayISO()}" max="${todayISO()}"></label></div>`;
  },

  meas: () => {
    const cur = sheet.d ? S.meas.find((x) => x.d === sheet.d) || {} : {};
    const last = (k) => { const a = measSeries(k); return a.length ? fmtIn(a[a.length - 1].v) : ''; };
    const inp = (k, aria) => `<input id="ms-${k}" inputmode="decimal" autocomplete="off" value="${cur[k] != null ? esc(fmtIn(cur[k])) : ''}" placeholder="${esc(last(k))}" aria-label="${esc(aria)} (cm)">`;
    const single = MEAS.filter((m) => !m[2]).map(([k, l]) => `<label class="field"><span>${l}</span>${inp(k, l)}</label>`).join('');
    const pairs = MEAS.filter((m) => m[2]).map(([k, l]) => `<div class="field"><span>${l}</span><div class="lr"><label><i>L</i>${inp(k + 'L', l + ' lewa')}</label><label><i>P</i>${inp(k + 'R', l + ' prawa')}</label></div></div>`).join('');
    return `<div class="sheet" role="dialog" aria-modal="true" aria-label="Pomiary ciała"><div class="grabber"></div>
    <div class="sheet-head"><button class="nav-btn" data-a="closeSheet" style="justify-self:start">Anuluj</button><h2>Pomiary ciała</h2><button class="nav-btn bold" data-a="measSave" style="justify-self:end">Zapisz</button></div>
    <label class="field"><span>Data</span><input id="ms-date" type="date" value="${sheet.d || todayISO()}" max="${todayISO()}"></label>
    <p class="small muted" style="margin:0 4px 12px">Obwody w cm</p>
    <div class="meas-grid">${single}</div>${pairs}</div>`;
  },

  // v1.10: bieg ze Stravy — Pobierz (Skrót czyta Zdrowie) → Wklej → wybór biegu.
  hrun: () => {
    const s = sheet;
    let b = '';
    if (!s.runs) {
      b += `<button class="btn ${s.fetched ? 'btn-gray' : 'btn-primary'}" data-a="hrunFetch">Pobierz ze Zdrowia</button>`;
      b += `<button class="btn ${s.fetched ? 'btn-primary' : 'btn-tinted'}" data-a="hrunPaste">Wklej</button>`;
      if (s.manual) b += `<div class="card"><textarea id="hrun-txt" class="note" rows="3" placeholder="Wklej tutaj" autocomplete="off" autocorrect="off" spellcheck="false"></textarea></div><button class="btn btn-tinted" data-a="hrunManual">Gotowe</button>`;
    } else if (!s.runs.length) {
      b += '<div class="empty"><p>Brak biegów z ostatnich 14 dni.</p></div>';
    } else {
      b += `<div class="list">${s.runs.map((r, k) => {
        const done = runImported(r), p = paceOf(r);
        const top = [r.d ? fmtDist(r.d) : '', r.t ? fmtTime(r.t) : '', p ? fmtPace(p) : ''].filter(Boolean).join(' · ');
        const sub = [`${DF.day.format(r.start)}, ${DF.time.format(r.start)}`, r.src, r.hrAvg ? `♥ ${r.hrAvg}` : ''].filter(Boolean).join(' · ');
        return `<button class="list-row" data-a="hrunPick" data-k="${k}"${done ? ' disabled aria-disabled="true"' : ''}><div class="grow"><div class="t">${esc(top)}</div><div class="s">${esc(sub)}</div></div>${done ? '<div class="v muted">Zapisany</div>' : CHEV}</button>`;
      }).join('')}</div>`;
    }
    return `<div class="sheet" role="dialog" aria-modal="true" aria-label="Bieg ze Stravy"><div class="grabber"></div>
    <div class="sheet-head"><button class="nav-btn" data-a="closeSheet" style="justify-self:start">Anuluj</button><h2>Bieg ze Stravy</h2><span></span></div>${b}</div>`;
  },

  // v1.13: gdy iPhone nie da odczytać schowka — pole do ręcznego wklejenia.
  // v1.15: Strava — dane do sprawdzenia, wykres tętna, wybór treningu.
  strava: () => {
    const s = sheet, p = s.p, ws = s.ws.map((id) => S.workouts.find((w) => w.id === id)).filter(Boolean);
    const opt = (w) => `<option value="${w.id}"${w.id === s.def ? ' selected' : ''}>${esc(`${DF.day.format(w.start)}, ${DF.time.format(w.start)} · ${wTitle(w)}`)}</option>`;
    const f = (id, label, v, mode = 'numeric') => `<label class="field"><span>${label}</span><input id="${id}" inputmode="${mode}" value="${esc(v)}" autocomplete="off"></label>`;
    const ok = ws.length || p.start;
    let b = '';
    if (s.pts) b += `<div class="card">${hrChart(s.pts, p.t, p.hr)}</div>`;
    if (!ok) b += '<div class="empty"><p>Najpierw wklej ekran z datą</p></div>';
    else {
      if (p.start) b += `<label class="field"><span>Start</span><input id="sv-dt" type="datetime-local" value="${localDT(p.start)}" max="${localDT(Date.now())}"></label>`;
      b += `<div class="meas-grid">${f('sv-hr', 'Śr. tętno', p.hr || '')}${f('sv-hrx', 'Maks. tętno', p.hrx || '')}${p.start || p.t ? f('sv-t', 'Czas', p.t ? fmtTime(p.t) : '') : ''}${p.kind === 'run' || p.km ? f('sv-km', 'Dystans (km)', p.km ? fmtIn(p.km) : '', 'decimal') : ''}</div>`;
      b += `<label class="field"><span>Trening</span><select id="sv-w">${ws.map(opt).join('')}${p.start ? `<option value="new"${s.def === 'new' ? ' selected' : ''}>Nowy trening</option>` : ''}</select></label>`;
    }
    return `<div class="sheet" role="dialog" aria-modal="true" aria-label="Strava"><div class="grabber"></div>
    <div class="sheet-head"><button class="nav-btn" data-a="closeSheet" style="justify-self:start">Anuluj</button><h2>Strava</h2>${ok ? '<button class="nav-btn bold" data-a="stravaSave" style="justify-self:end">Zapisz</button>' : '<span></span>'}</div>${b}</div>`;
  },
  stravapaste: () => `<div class="sheet" role="dialog" aria-modal="true" aria-label="Strava"><div class="grabber"></div>
    <div class="sheet-head"><button class="nav-btn" data-a="closeSheet" style="justify-self:start">Anuluj</button><h2>Strava</h2><button class="nav-btn bold" data-a="stravaManual" style="justify-self:end">Gotowe</button></div>
    <div class="card"><textarea id="strava-txt" class="note" rows="4" placeholder="Wklej tutaj" autocomplete="off" autocorrect="off" spellcheck="false"></textarea></div></div>`,

  foodpaste: () => `<div class="sheet" role="dialog" aria-modal="true" aria-label="Jedzenie z Fitatu"><div class="grabber"></div>
    <div class="sheet-head"><button class="nav-btn" data-a="closeSheet" style="justify-self:start">Anuluj</button><h2>Jedzenie</h2><button class="nav-btn bold" data-a="foodManual" style="justify-self:end">Gotowe</button></div>
    <div class="card"><textarea id="food-txt" class="note" rows="4" placeholder="Wklej tutaj" autocomplete="off" autocorrect="off" spellcheck="false"></textarea></div></div>`,

  // v1.14: liczby z Fitatu do sprawdzenia przed zapisem.
  foodform: () => {
    const s = sheet, f = (k, label, ph) => `<label class="field"><span>${label}</span><input id="ff-${k}" inputmode="decimal" value="${s[k] != null ? esc(fmtIn(s[k])) : ''}" placeholder="${ph}" autocomplete="off"></label>`;
    return `<div class="sheet" role="dialog" aria-modal="true" aria-label="Jedzenie"><div class="grabber"></div>
    <div class="sheet-head"><button class="nav-btn" data-a="closeSheet" style="justify-self:start">Anuluj</button><h2>Jedzenie</h2><button class="nav-btn bold" data-a="foodFormSave" style="justify-self:end">Zapisz</button></div>
    <label class="field"><span>Dzień</span><input id="ff-d" type="date" value="${esc(s.d)}" max="${todayISO()}"></label>
    ${f('kcal', s.kt ? `Kcal <span class="muted">/ ${fmt(s.kt, 0)}</span>` : 'Kcal', 'np. 2400')}
    <div class="meas-grid">${f('p', 'Białko (g)', '—')}${f('f', 'Tłuszcze (g)', '—')}${f('c', 'Węglowodany (g)', '—')}</div>
    ${s.had ? '<p class="small muted" style="margin:0 4px">Ten dzień jest już zapisany — zostanie zastąpiony.</p>' : ''}</div>`;
  },

  // v1.12: kalkulator talerzy — ile talerzy na każdą stronę gryfu.
  plates: () => {
    const s = sheet, mode = dbOf(s.exId), title = mode ? (mode === 2 ? 'Hantle' : 'Hantel') : 'Talerze';
    let b = `<p class="plates-kg">${fmt(s.kg, 2)} kg</p>`;
    b += `<div class="seg" role="tablist" aria-label="Sprzęt">${[[0, 'Sztanga'], [1, 'Hantel'], [2, '2 hantle']].map(([v, l]) => `<button class="${v === mode ? 'on' : ''}" role="tab" aria-selected="${v === mode}" data-a="eqSet" data-v="${v}">${l}</button>`).join('')}</div>`;
    if (mode) {
      b += dumbbellSvg(s.kg, mode);
      if (mode === 2) b += `<p class="center small muted">2 × ${fmt(s.kg, 2)} kg · razem ${fmt(s.kg * 2, 2)} kg</p>`;
      return sheetWrap(title, b);
    }
    const bar = barOf(s.exId), r = platesFor(s.kg, bar);
    b += `<div class="seg" role="tablist" aria-label="Gryf">${[0, 10, 15, 20].map((v) => `<button class="${v === bar ? 'on' : ''}" role="tab" aria-selected="${v === bar}" data-a="barSet" data-v="${v}">${v ? `Gryf ${v}` : 'Bez gryfu'}</button>`).join('')}</div>`;
    if (!r) b += '<p class="center muted">Mniej niż sam gryf</p>';
    else {
      if (r.out.length) b += plateFanSvg(r.out);
      if (!r.out.length) b += `<p class="center muted">${r.rest ? `Za mało na talerze (brakuje ${fmt(r.rest, 2)} kg)` : 'Sam gryf'}</p>`;
      else {
        const side = r.out.reduce((a, p) => a + p, 0);
        b += `<p class="center small muted">${bar ? `Gryf ${bar} kg + ` : ''}2 × ${fmt(side, 2)} kg</p>`; // v1.12.3 (Greg): bez listy pod rysunkiem — kg są na talerzach
        if (r.rest) b += `<p class="center small muted">Brakuje ${fmt(r.rest, 2)} kg</p>`;
      }
    }
    return sheetWrap(title, b);
  },

  summary: () => {
    const w = S.workouts.find((x) => x.id === sheet.id);
    if (!w) return '';
    const st = wStats(w), prs = (w.prs || []).map(prLabel);
    const goals = Object.entries(S.goals).map(([id, g]) => [exById(id), g]).filter(([e, g]) => w.items.some((it) => it.exId === e.id) && goalDoneW(e, g) === w); // v1.16
    return `<div class="sheet" role="dialog" aria-modal="true" aria-label="Podsumowanie treningu"><div class="grabber"></div>
    <div class="summary-big" aria-hidden="true">${goals.length ? '🎯' : prs.length ? '🏆' : '💪'}</div>
    <h2 class="center" style="font-size:22px;margin-bottom:4px">Trening zapisany</h2>
    <p class="center muted" style="margin-bottom:14px">${esc(wTitle(w))} · ${dur(w.end - w.start)}</p>
    <div class="kv"><div class="tile"><div class="k">Serie robocze</div><div class="v">${st.sets}</div></div><div class="tile"><div class="k">${st.vol ? 'Objętość' : st.km ? 'Bieganie' : 'Ćwiczenia'}</div><div class="v">${st.vol ? fmt(st.vol, 0) + ' kg' : st.km ? fmt(st.km, 2) + ' km' : w.items.length}</div></div></div>
    ${foodLine(isoOf(w.start))}
    ${goals.length ? `<div class="section-h" style="margin-left:4px">Cel osiągnięty</div><div class="list">${goals.map(([e, g]) => `<div class="list-row"><div class="grow"><div class="t">${esc(e.name)}</div><div class="s">${esc(goalLabel(e, g))}</div></div></div>`).join('')}</div>` : ''}
    ${prs.length ? `<div class="section-h" style="margin-left:4px">Nowe rekordy</div><div class="list">${prs.map((p) => `<div class="list-row"><div class="grow"><div class="t">${esc(p.name)}</div><div class="s">${esc(p.what)}: ${esc(p.v)} (było ${esc(p.old)})</div></div></div>`).join('')}</div>` : ''}
    <button class="btn btn-primary" data-a="closeSheet">Gotowe</button></div>`;
  },
};

// ---------- Trening: operacje ----------
function newItem(exId, w) {
  const prev = prevSets(exId, w);
  const n0 = exById(exId).type === 'run' ? 1 : 3; // bieg zwykle jeden; interwały — dodaj odcinki
  const sets = prev.length ? prev.map((s) => ({ w: null, warm: !!s.warm })) : Array.from({ length: n0 }, () => ({ w: null }));
  return { exId, note: null, sets };
}
// Czyści trening przed zapisem: bez pustych serii i pustych ćwiczeń. Zwraca liczbę pominiętych serii.
function cleanWorkout(w) {
  let dropped = 0;
  const items = [];
  for (const it of w.items) {
    const t = itemType(it);
    const sets = it.sets.filter((s) => setValid(s, t)).map(({ done, ...s }) => {
      const n = s.n == null ? '' : String(s.n).trim();
      if (n) s.n = n; else delete s.n;
      if (s.rir == null || !TYPES[t].rir) delete s.rir; // v1.12
      return s;
    });
    dropped += it.sets.length - sets.length;
    if (!sets.length) continue;
    const out = { exId: it.exId, sets };
    if (it.sup) out.sup = it.sup;
    if (it.lo) { out.lo = it.lo; out.hi = it.hi; } // v1.12: zakres z planu — do podpowiedzi przy kolejnym razie
    if (it.note && it.note.trim()) out.note = it.note.trim();
    items.push(out);
  }
  const res = { id: w.id, start: w.start, end: w.end, note: (w.note || '').trim(), items };
  if (w.plan) res.plan = w.plan; // v1.12: { p: plan, d: dzień, name: nazwa dnia }
  if (w.src) res.src = w.src;
  if (w.strava) res.strava = w.strava; // v1.15
  normSup(res);
  return { w: res, dropped };
}
function nextLetter(w) {
  const used = new Set(w.items.map((x) => x.sup).filter(Boolean));
  for (const c of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ') if (!used.has(c)) return c;
  return 'Z';
}
function normSup(w) {
  w.items.forEach((it, i) => {
    if (!it.sup) return;
    const p = w.items[i - 1], n = w.items[i + 1];
    if (!((p && p.sup === it.sup) || (n && n.sup === it.sup))) delete it.sup;
  });
  const map = {};
  let k = 0;
  for (const it of w.items) if (it.sup) { if (!(it.sup in map)) map[it.sup] = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'[k++] || 'Z'; it.sup = map[it.sup]; }
}
function linkSup(w, i) {
  const a = w.items[i], b = w.items[i + 1];
  const letter = a.sup || b.sup || nextLetter(w), old = b.sup;
  a.sup = letter; b.sup = letter;
  if (old && old !== letter) w.items.forEach((x) => { if (x.sup === old) x.sup = letter; });
  normSup(w);
}
function moveItem(w, i, dir) {
  const j = i + dir;
  if (j < 0 || j >= w.items.length) return;
  [w.items[i], w.items[j]] = [w.items[j], w.items[i]];
  normSup(w);
}

// ---------- Kopia zapasowa ----------
const backupJSON = () => JSON.stringify({ app: 'greg-gym', format: 1, version: VERSION, exportedAt: new Date().toISOString(), data: { workouts: S.workouts, custom: S.custom, body: S.body, meas: S.meas, food: S.food, rest: S.rest, plans: S.plans, setup: S.setup, bars: S.bars, dbn: S.dbn, goals: S.goals } }, null, 1);
// v1.9: kopia jednym stuknięciem — dane do schowka, potem Skrót „GREG Gym kopia” zapisuje plik w folderze data.
// Schowek musi być zapisany od razu w obsłudze dotknięcia (wymóg iPhone'a), dlatego bez await przed writeText.
function quickBackup() {
  if (!navigator.clipboard || !navigator.clipboard.writeText) { doBackup(); return; }
  navigator.clipboard.writeText(backupJSON()).then(() => {
    S.lastBackup = new Date().toISOString();
    save(); render();
    setTimeout(() => { location.href = 'shortcuts://run-shortcut?name=' + encodeURIComponent(SHORTCUT); }, 150);
  }, () => toast('Nie udało się skopiować — użyj „Zapisz plik”'));
}
async function doBackup() {
  const name = `greg-gym-backup-${todayISO()}.json`;
  const json = backupJSON();
  const file = new File([json], name, { type: 'application/json' });
  try {
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({ files: [file] });
    } else {
      const url = URL.createObjectURL(file);
      const a = document.createElement('a');
      a.href = url; a.download = name;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
    }
    S.lastBackup = new Date().toISOString();
    save(); render(); toast('Kopia zapasowa gotowa');
  } catch (e) {
    toast(e && e.name === 'AbortError' ? 'Kopia anulowana' : 'Nie udało się zrobić kopii');
  }
}
async function restoreFile(f) {
  let o;
  try {
    o = JSON.parse(await f.text());
    if (o.app !== 'greg-gym' || !o.data || !Array.isArray(o.data.workouts)) throw new Error('format');
  } catch (e) { alert('Nieprawidłowy plik kopii.'); return; }
  const ws = o.data.workouts.filter((w) => w && w.id && Number.isFinite(w.start) && Array.isArray(w.items));
  const when = o.exportedAt ? DF.dayY.format(Date.parse(o.exportedAt)) : 'nieznanej daty';
  if (!confirm(`Przywrócić kopię z ${when} (${ws.length} ${plural(ws.length, 'trening', 'treningi', 'treningów')})?\n\nObecne dane zostaną zastąpione.`)) return;
  S.workouts = ws;
  S.custom = migrateGroups(o.data.custom);
  S.body = Array.isArray(o.data.body) ? o.data.body.filter((x) => x && x.d && Number.isFinite(x.kg)) : [];
  if (o.data.rest && typeof o.data.rest === 'object') S.rest = cleanRest(o.data.rest);
  if (Array.isArray(o.data.meas)) S.meas = cleanMeas(o.data.meas); // kopie sprzed v1.9 nie mają pomiarów — zostają obecne
  if (Array.isArray(o.data.food)) S.food = cleanFood(o.data.food); // v1.13 — starsze kopie: jedzenie zostaje obecne
  if (Array.isArray(o.data.plans)) S.plans = cleanPlans(o.data.plans); // v1.12 — starsze kopie: plany zostają obecne
  if (o.data.setup) S.setup = cleanSetup(o.data.setup);
  if (o.data.bars) S.bars = cleanBars(o.data.bars);
  if (o.data.dbn) S.dbn = cleanDbn(o.data.dbn);
  if (o.data.goals) S.goals = cleanGoals(o.data.goals); // v1.16 — starsze kopie: cele zostają obecne
  S.lastBackup = o.exportedAt || null;
  EXMAP = null; sortW(); recomputeAllPRs(); save();
  nav.stacks[nav.tab] = []; render(true);
  toast('Przywrócono dane z kopii');
}

// ---------- Bieg ze Stravy (v1.10) ----------
// Strava i Garmin Connect zapisują treningi w Zdrowiu. Skrót „Bieg do GREG Gym” czyta treningi z 14 dni i kopiuje tekst:
// „GGRUNS1”, potem na każdy trening linia „W;start;koniec;czas;dystans;jednostka;rodzaj;źródło;opis” i linie z tętnem (bpm).
// Opis = tekst treningu ze Zdrowia (np. „Bieganie, 5,02 km”) — zapas, gdy pole dystansu albo rodzaju przyjdzie puste.
const RUN_SHORTCUT = 'Bieg do GREG Gym';
const RUN_RE = /run|bieg|jog|trucht/i;
const OTHER_RE = /walk|spacer|marsz|cycl|rower|bike|swim|pływ|plyw|hik|wędr|wedr|yoga|joga|strength|siło|silo|trening|training|rowing|wiosł|wiosl|ellipti|orbitr|stair|schod|danc|taniec|tenis|tennis|ball|piłk|pilk/i;
const cleanNum = (v) => num(String(v ?? '').replace(/[\s  ]/g, ''));
function toMeters(v, unit) {
  const n = cleanNum(v);
  if (!(n > 0)) return null;
  const u = String(unit || '').trim().toLowerCase();
  const k = u === 'km' ? 1000 : u === 'm' ? 1 : /^mi/.test(u) ? 1609.344 : u === 'ft' ? 0.3048 : u === 'yd' ? 0.9144 : n < 100 ? 1000 : 1;
  return Math.round(n * k);
}
// Czas ze Zdrowia bywa liczbą (sekundy), „27:30” albo „27 min 30 s” — wybieramy odczyt najbliższy czasowi start–koniec.
function parseHealthDur(v, elapsed) {
  const s = String(v ?? '').trim();
  if (!s) return null;
  const near = (opts) => (elapsed > 0 ? opts.sort((a, b) => Math.abs(a - elapsed) - Math.abs(b - elapsed))[0] : opts[0]);
  if (/^\d+(?:[.,]\d+)?$/.test(s)) { const n = cleanNum(s); return near([n, n * 60]); }
  if (/^\d+(?::\d{1,2}){1,2}$/.test(s)) { const p = s.split(':').map(Number); return p.length === 3 ? p[0] * 3600 + p[1] * 60 + p[2] : near([p[0] * 60 + p[1], p[0] * 3600 + p[1] * 60]); }
  const g = (re) => { const m = s.match(re); return m ? cleanNum(m[1]) : 0; };
  const t = g(/(\d+(?:[.,]\d+)?)\s*(?:godz|h|hr)/i) * 3600 + g(/(\d+(?:[.,]\d+)?)\s*min/i) * 60 + g(/(\d+(?:[.,]\d+)?)\s*(?:s|sek)\b/i);
  return t > 0 ? t : null;
}
function parseHealthRuns(txt) {
  const lines = String(txt || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const k = lines.findIndex((l) => /^GGRUNS/.test(l));
  if (k < 0) return null;
  const all = [];
  let cur = null;
  for (const l of lines.slice(k + 1)) {
    if (/^W;/.test(l)) {
      const [, a, b, du, di, un, ty, src, ...rest] = l.split(';');
      const start = Date.parse(a), end = Date.parse(b), desc = rest.join(';').trim();
      cur = null;
      if (!Number.isFinite(start)) continue;
      const elapsed = end > start ? (end - start) / 1000 : 0;
      let t = parseHealthDur(du, elapsed);
      if (!(t > 0) || (elapsed && t > elapsed * 1.1 + 60)) t = elapsed || null;
      let d = toMeters(di, un);
      if (!d) { const m = desc.match(/(\d+(?:[.,]\d+)?)\s*(km|mi|m)\b/i); if (m) d = toMeters(m[1], m[2]); }
      cur = { start, end: end > start ? end : start + (t || 0) * 1000, d, t: t ? Math.round(t) : null, type: (ty || '').trim() || desc, src: (src || '').trim(), hr: [] };
      all.push(cur);
    } else if (cur) {
      const n = cleanNum((l.match(/\d+(?:[.,]\d+)?/) || [])[0]);
      if (n >= 30 && n <= 240) cur.hr.push(n);
    }
  }
  // Tylko biegi (nieznany rodzaj też), bez pustych; ten sam bieg ze Stravy i z Garmina (start ±2 min) = jeden — z tętnem i dłuższy.
  const runs = all.filter((r) => (r.d > 0 || r.t > 0) && (RUN_RE.test(r.type) || !OTHER_RE.test(r.type))).sort((a, b) => b.start - a.start);
  const out = [];
  for (const r of runs) {
    const dup = out.find((x) => Math.abs(x.start - r.start) <= 120000);
    if (!dup) { out.push(r); continue; }
    if ((r.hr.length > 0) > (dup.hr.length > 0) || ((r.hr.length > 0) === (dup.hr.length > 0) && (r.d || 0) > (dup.d || 0))) out[out.indexOf(dup)] = r;
  }
  for (const r of out) if (r.hr.length) { r.hrAvg = Math.round(r.hr.reduce((a, c) => a + c, 0) / r.hr.length); r.hrMax = Math.round(Math.max(...r.hr)); }
  return out;
}
const runImported = (r) => S.workouts.some((w) => Math.abs(w.start - r.start) <= 120000 && w.items.some((it) => itemType(it) === 'run'));
function importRun(r, exId) {
  const set = { w: null, d: r.d || null, t: r.t || null };
  if (r.hrAvg) { set.hr = r.hrAvg; set.hrx = r.hrMax; }
  const w = { id: uid(), start: r.start, end: Math.max(r.end, r.start + 60000), note: '', items: [{ exId, sets: [set] }] };
  if (r.src) w.src = r.src;
  S.workouts.push(w); sortW(); recomputeAllPRs(); save();
  nav.tab = 'workout'; nav.stacks.workout = [];
  render(true);
  openSheet({ type: 'summary', id: w.id });
}
function hrunLoad(txt) {
  const k = screenKind(txt);
  if (k === 'strava' || k === 'fitatu' || k === 'food') { closeSheet(); if (k === 'strava') stravaLoad(txt); else foodLoad(txt); return; } // v1.15
  const runs = parseHealthRuns(txt);
  if (!runs) { toast('Brak danych w schowku'); return; }
  sheet.runs = runs; sheet.manual = false; renderSheet();
}

// ---------- Strava ze zrzutu ekranu (v1.15) ----------
// Strava → Zdrowie nie przenosi tętna, więc: w Stravie na ekranie aktywności 2× stuknięcie w tył iPhone'a → Skrót
// „Zrzut do GREG Gym” robi zrzut, wyciąga z niego tekst (na telefonie) i dokłada pomniejszony obraz (JPEG w base64):
// „GGSHOT1”, tekst, „GGIMG:” + obraz. Ten sam Skrót działa w Fitatu — aplikacja sama rozpoznaje ekran (screenKind),
// a zrzut wklejony w złe miejsce (Fitatu w Treningu, Strava w Profilu) przenosi tam, gdzie pasuje (prośba Grega).
// Ekran 1 (góra aktywności): data, czas, tętno śr./maks. (dystans przy biegu). Ekran 2 (wykres „Tętno”): krzywa odrysowana
// z obrazka (kolor wypełnienia), skala z napisów osi (odczyt liczb + ich położenie na obrazku), sprawdzona średnim tętnem.
// Zapis przy treningu: w.strava = { t: s, hr, hrx, km, kcal, title, pts: [bpm…] } (pts — równe odstępy czasu).
const PL_MONTHS = ['stycznia', 'lutego', 'marca', 'kwietnia', 'maja', 'czerwca', 'lipca', 'sierpnia', 'wrzesnia', 'pazdziernika', 'listopada', 'grudnia'];
const deacc = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ł/g, 'l').replace(/Ł/g, 'L').replace(/[  ]/g, ' ');
function splitShot(txt) {
  const s = String(txt || ''), k = s.indexOf('GGIMG:');
  if (k < 0) return { text: s, img: null };
  const img = s.slice(k + 6).replace(/[^A-Za-z0-9+/=]/g, '');
  return { text: s.slice(0, k), img: img.length > 100 ? img : null };
}
function screenKind(txt) {
  const t = deacc(splitShot(txt).text);
  if (/GGRUNS/.test(t)) return 'runs';
  if (/GGFOOD/.test(t)) return 'food';
  if (/Bia[lt1i|]k/i.test(t) && /Weg[l1i|]/i.test(t)) return 'fitatu';
  if (/\bBPM\b|tetno|Czas calkowity|Czas ruchu/i.test(t)) return 'strava';
  if (/kcal/i.test(t) && /Bia[lt1i|]k|Weg[l1i|]\./i.test(t)) return 'fitatu';
  return null;
}
function parseStravaText(txt) {
  const raw = splitShot(txt).text;
  const lines = raw.split(/\r?\n/).map((l) => l.trim()).filter(Boolean), dl = lines.map(deacc);
  const t = dl.join('\n'), r = {};
  const dateRe = new RegExp(`(\\d{1,2})\\s+(${PL_MONTHS.join('|')})(?:\\s+(\\d{4}))?\\s*(?:o|,)?\\s*(\\d{1,2})[:.](\\d{2})`, 'i');
  let m = t.match(dateRe), di = -1;
  if (m) {
    const now = new Date(), mo = PL_MONTHS.indexOf(m[2].toLowerCase()), y = m[3] ? +m[3] : now.getFullYear();
    let d = new Date(y, mo, +m[1], +m[4], +m[5]);
    if (!m[3] && d > now) d = new Date(y - 1, mo, +m[1], +m[4], +m[5]);
    r.start = d.getTime(); di = dl.findIndex((l) => dateRe.test(l));
  } else if ((m = t.match(/\b(Dzisiaj|Dzis|Wczoraj)\b\s*(?:o|,)?\s*(\d{1,2})[:.](\d{2})/i))) {
    const d = new Date(); if (/^wczoraj/i.test(m[1])) d.setDate(d.getDate() - 1);
    d.setHours(+m[2], +m[3], 0, 0); r.start = d.getTime(); di = dl.findIndex((l) => /Dzisiaj|Dzis|Wczoraj/i.test(l));
  }
  if ((m = t.match(/Czas(?:\s+(?:calkowity|ruchu|trwania))?\s*:?\s*(\d{1,2}:\d{2}(?::\d{2})?)/i))) r.t = m[1].split(':').reduce((a, c) => a * 60 + +c, 0);
  if ((m = t.match(/Srednie\s+tetno\s*:?\s*(\d{2,3})\s*BPM/i))) r.hr = +m[1];
  if ((m = t.match(/Maks(?:ymalne|\.)?\s+tetno\s*:?\s*(\d{2,3})\s*BPM/i))) r.hrx = +m[1];
  if (r.hr == null || r.hrx == null) { // napisy w innej kolejności — mniejsza wartość to średnia
    const all = [...new Set([...t.matchAll(/(\d{2,3})\s*BPM/gi)].map((x) => +x[1]))];
    if (all.length === 2) { r.hr = Math.min(...all); r.hrx = Math.max(...all); }
  }
  if (!(r.hr >= 30 && r.hr <= 240)) delete r.hr;
  if (!(r.hrx >= 30 && r.hrx <= 240)) delete r.hrx;
  if ((m = t.match(/Dystans\s*:?\s*(\d{1,3}(?:[.,]\d{1,2})?)\s*km/i))) r.km = cleanNum(m[1]);
  if ((m = t.match(/Kalorie\s*:?\s*(\d{1,2} \d{3}|\d{2,5})(?![\d,.])/i))) r.kcal = cleanNum(m[1]);
  if (di >= 0) { // tytuł: linie pod datą do pierwszej statystyki
    const tl = [];
    for (let i = di + 1; i < lines.length && tl.length < 3; i++) { if (/^(Czas|Dystans|Tempo|Srednie|Maks|Kalorie|Przewyzszenie)/i.test(dl[i])) break; tl.push(lines[i]); }
    if (tl.length) r.title = tl.join(' ').slice(0, 80);
  }
  const head = dl.slice(0, 6).join(' ');
  r.kind = /trening silowy/i.test(head) ? 'strength' : /\bbieg|biezni|bieganie|Dystans/i.test(t) ? 'run' : 'other';
  r.tread = /biezni/i.test(t);
  const k = dl.findIndex((l) => /^tetno$/i.test(l));
  r.axis = [];
  if (k >= 0) for (const l of dl.slice(k + 1)) { if (/Srednie|Maks/i.test(l)) break; if (/^\d{2,3}$/.test(l) && +l >= 30 && +l <= 250) r.axis.push(+l); }
  r.chart = r.axis.length >= 2;
  return r.hr || r.t || r.start || r.chart ? r : null;
}

// Krzywa tętna z obrazka: wypełnienie wykresu (łososiowe) → wysokość w każdej kolumnie; skala z napisów osi Y.
function loadImg(b64) {
  return new Promise((res, rej) => {
    const im = new Image(); im.onload = () => res(im); im.onerror = rej;
    im.src = `data:image/${b64.startsWith('iVBOR') ? 'png' : 'jpeg'};base64,${b64}`;
  });
}
const median = (a) => { const s = a.slice().sort((x, y) => x - y); return s.length ? s[s.length >> 1] : null; };
async function hrCurve(b64, axis, avg) {
  let im; try { im = await loadImg(b64); } catch (e) { return null; }
  const W = Math.min(im.naturalWidth, 600), H = Math.round(im.naturalHeight * W / im.naturalWidth);
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const cx = cv.getContext('2d', { willReadFrequently: true }); cx.drawImage(im, 0, 0, W, H);
  const px = cx.getImageData(0, 0, W, H).data;
  const fill = (x, y) => { const i = (y * W + x) * 4, r = px[i], g = px[i + 1], b = px[i + 2]; return r > 170 && r - g > 50 && r - b > 50 && g > 60 && b > 60 && Math.abs(g - b) < 45; };
  const bright = (x, y) => { const i = (y * W + x) * 4; return px[i] > 140 && px[i + 1] > 140 && px[i + 2] > 140; };
  // dół wykresu = najniższy wiersz z najdłuższym ciągiem wypełnienia (pełna szerokość wykresu)
  let best = 0, yb = -1, x0 = 0, x1 = 0;
  for (let y = 0; y < H; y++) {
    let run = 0, s = 0;
    for (let x = 0; x < W; x++) { if (fill(x, y)) { if (!run) s = x; run++; if (run >= best) { best = run; yb = y; x0 = s; x1 = x; } } else run = 0; }
  }
  if (best < W * 0.4) return null;
  const tops = [];
  for (let x = x0; x <= x1; x++) {
    let y = yb, gap = 0, top = yb;
    while (y > 0 && gap <= 2) { y--; if (fill(x, y)) { top = y; gap = 0; } else gap++; }
    tops.push(top);
  }
  // napisy osi Y: jasne plamy tekstu na lewo od wykresu (bez „BPM” przy samym dole)
  const lx0 = Math.max(0, Math.round(x0 - W * 0.09)), lx1 = Math.max(0, x0 - Math.round(W * 0.008));
  const yTop = Math.max(0, Math.round(Math.min(...tops) - H * 0.07)), yEnd = Math.min(H - 1, yb + Math.round(H * 0.012));
  const blobs = []; let cur = null;
  for (let y = yTop; y <= yEnd; y++) {
    let on = false; for (let x = lx0; x <= lx1 && !on; x++) on = bright(x, y);
    if (on) { if (!cur) cur = { a: y, b: y }; else cur.b = y; } else if (cur && y - cur.b > 1) { blobs.push(cur); cur = null; }
  }
  if (cur) blobs.push(cur);
  const cs = blobs.filter((o) => o.b - o.a >= H * 0.003 && o.b - o.a <= H * 0.02).map((o) => (o.a + o.b) / 2).filter((c) => yb - c > H * 0.01);
  if (cs.length < 2 || axis.length < 2) return null;
  const stepV = median(axis.slice(1).map((v, i) => axis[i] - v)), stepPx = median(cs.slice(1).map((c, i) => c - cs[i]));
  if (!(stepV > 0 && stepPx > 0)) return null;
  const valAt = (vTop) => (y) => vTop - (y - cs[0]) * stepV / stepPx;
  // wartość górnego napisu: zwykle pierwsza liczba z odczytu; gdy odczyt zgubił napis — wybór wg średniego tętna
  const cands = [-2, -1, 0, 1, 2].map((j) => axis[0] + j * stepV).map((vTop) => {
    const f = valAt(vTop), vals = tops.map(f), mean = vals.reduce((a, c) => a + c, 0) / vals.length;
    return { vTop, vals, err: avg ? Math.abs(mean - avg) : vTop === axis[0] && cs.length === axis.length ? 0 : 99 };
  }).sort((a, b) => a.err - b.err);
  if (cands[0].err > 10) return null;
  const vals = cands[0].vals, n = Math.min(200, vals.length), pts = [];
  for (let i = 0; i < n; i++) {
    const a = Math.floor(i * vals.length / n), b = Math.max(a + 1, Math.floor((i + 1) * vals.length / n));
    const sl = vals.slice(a, b); pts.push(Math.round(Math.min(240, Math.max(30, sl.reduce((p, c) => p + c, 0) / sl.length))));
  }
  return pts;
}

async function stravaLoad(txt, wid) {
  const kind = screenKind(txt);
  if (kind === 'fitatu' || kind === 'food') { toast('To Fitatu — przenoszę do jedzenia'); foodLoad(txt); return; }
  if (kind === 'runs') { openSheet({ type: 'hrun' }); hrunLoad(txt); return; }
  const p = kind === 'strava' ? parseStravaText(txt) : null;
  if (!p) { toast('To nie jest ekran ze Stravy'); return; }
  const img = splitShot(txt).img;
  let pts = null;
  if (img && p.chart) { pts = await hrCurve(img, p.axis, p.hr); if (!pts) toast('Nie odczytano wykresu'); }
  const same = (w) => !!(w.strava && w.strava.hr === p.hr && w.strava.hrx === p.hrx);
  let ws, def = 'new';
  if (p.start) {
    ws = S.workouts.filter((w) => Math.abs(w.start - p.start) < 36 * 3600e3).sort((a, b) => Math.abs(a.start - p.start) - Math.abs(b.start - p.start));
    if (ws.length && isoOf(ws[0].start) === isoOf(p.start)) def = ws[0].id;
  } else {
    ws = S.workouts.slice().sort((a, b) => (same(b) - same(a)) || b.start - a.start).slice(0, 12);
    def = ws.length ? ws[0].id : '';
  }
  const pre = wid && S.workouts.find((x) => x.id === wid);
  if (pre) { ws = [pre, ...ws.filter((x) => x !== pre)]; def = pre.id; }
  openSheet({ type: 'strava', p, pts, ws: ws.map((w) => w.id), def });
}
const localDT = (ms) => { const d = new Date(ms); return `${isoOf(ms)}T${pad(d.getHours())}:${pad(d.getMinutes())}`; };
function stravaSave() {
  const s = sheet, p = s.p, val = (id) => { const el = $('#' + id); return el ? el.value : ''; };
  const t = parseTime(val('sv-t')), hr = num(val('sv-hr')), hrx = num(val('sv-hrx')), km = num(val('sv-km'));
  if ((hr != null && !(hr >= 30 && hr <= 240)) || (hrx != null && !(hrx >= 30 && hrx <= 240))) { toast('Sprawdź tętno'); return; }
  const blk = {};
  if (t > 0) blk.t = Math.round(t);
  if (hr) blk.hr = Math.round(hr);
  if (hrx) blk.hrx = Math.round(hrx);
  if (km > 0) blk.km = Math.round(km * 100) / 100;
  if (p.kcal) blk.kcal = p.kcal;
  if (p.title) blk.title = p.title;
  if (s.pts) blk.pts = s.pts;
  const tgt = val('sv-w');
  let w;
  if (tgt === 'new') {
    const start = val('sv-dt') ? new Date(val('sv-dt')).getTime() : p.start;
    if (!Number.isFinite(start) || start > Date.now()) { toast('Sprawdź start'); return; }
    w = { id: uid(), start, end: start + (blk.t || 3600) * 1000, note: '', items: [], src: 'Strava' };
    if (p.kind === 'run' && (blk.km || blk.t)) w.items.push({ exId: p.tread ? 'treadmill' : 'outdoor-run', sets: [{ w: null, d: blk.km || null, t: blk.t || null }] });
    S.workouts.push(w);
  } else if (!(w = S.workouts.find((x) => x.id === tgt))) { toast('Wybierz trening'); return; }
  w.strava = Object.assign({}, w.strava, blk);
  if (w.items.length === 1 && itemType(w.items[0]) === 'run' && blk.hr) { // sam bieg: tętno też przy serii (jak v1.10)
    for (const x of w.items[0].sets) if (!x.hr) { x.hr = blk.hr; if (blk.hrx) x.hrx = blk.hrx; }
  }
  sortW(); recomputeAllPRs(); save(); closeSheet(); toast('Zapisano');
  const v = cur();
  if (v && v.view === 'wdetail' && v.id === w.id) render(); else push({ view: 'wdetail', id: w.id });
}
// Wykres tętna jak w Stravie: pole pod krzywą, siatka co 20 BPM, przerywana linia = średnie tętno.
function hrChart(pts, t, avg) {
  const W = 343, H = 172, L = 30, R = 6, T = 8, B = 22, PW = W - L - R, PH = H - T - B;
  const lo = Math.floor((Math.min(...pts) - 5) / 20) * 20, hi = Math.ceil((Math.max(...pts) + 5) / 20) * 20;
  const X = (i) => n1(L + (i / (pts.length - 1)) * PW), Y = (v) => n1(T + PH - ((v - lo) / (hi - lo)) * PH);
  let g = '';
  for (let v = lo; v <= hi; v += 20) g += `<line x1="${L}" x2="${W - R}" y1="${Y(v)}" y2="${Y(v)}" stroke="rgba(235,235,245,.14)"/><text x="${L - 5}" y="${n1(Y(v) + 4)}" text-anchor="end">${v}</text>`;
  if (t > 0) {
    const step = t > 5400 ? 1800 : t > 2700 ? 900 : t > 1200 ? 600 : 300;
    for (let s = step; s < t * 0.95; s += step) {
      const x = n1(L + (s / t) * PW), lab = t >= 3600 ? `${Math.floor(s / 3600)}:${pad(Math.floor((s % 3600) / 60))}` : `${s / 60}:00`;
      g += `<line x1="${x}" x2="${x}" y1="${T}" y2="${T + PH}" stroke="rgba(235,235,245,.08)"/><text x="${x}" y="${H - 6}" text-anchor="middle">${lab}</text>`;
    }
  }
  const line = pts.map((v, i) => `${X(i)},${Y(v)}`).join(' ');
  const area = `M${X(0)},${Y(lo)} L${line} L${X(pts.length - 1)},${Y(lo)} Z`;
  const al = avg >= lo && avg <= hi ? `<line x1="${L}" x2="${W - R}" y1="${Y(avg)}" y2="${Y(avg)}" stroke="rgba(255,255,255,.7)" stroke-width="1.2" stroke-dasharray="4 4"/>` : '';
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Wykres tętna: od ${Math.min(...pts)} do ${Math.max(...pts)} BPM${avg ? `, średnio ${avg}` : ''}">
    ${g}<path d="${area}" fill="rgba(255,69,58,.38)"/><polyline points="${line}" fill="none" stroke="#FF453A" stroke-width="1.6" stroke-linejoin="round"/>${al}</svg>${al ? '<div class="legend"><span><i style="background:rgba(255,255,255,.7);height:2px;border-radius:0;vertical-align:3px"></i>Średnie tętno</span></div>' : ''}`;
}
function stravaCard(w) {
  const s = w.strava;
  if (!s) return '';
  const top = [s.hr ? `<b>${s.hr}</b> śr.` : '', s.hrx ? `${s.hrx} maks.` : ''].filter(Boolean).join(' · ');
  const sub = ['Strava', s.t ? fmtTime(s.t) : '', s.km ? `${fmt(s.km, 2)} km` : '', s.kcal ? `${fmt(s.kcal, 0)} kcal` : ''].filter(Boolean).join(' · ');
  return `<div class="card">${top ? `<div class="hr-h"><span class="hr-ic">♥</span> ${top} BPM</div>` : ''}<div class="small muted hr-sub">${esc(sub)}</div>${s.pts && s.pts.length > 2 ? hrChart(s.pts, s.t || (w.end - w.start) / 1000, s.hr) : ''}</div>`;
}

// ---------- Jedzenie z Fitatu (v1.13, v1.14) ----------
// v1.14 (główna droga — synchronizacja Fitatu → Zdrowie jest w płatnym Premium): w Fitatu na ekranie dnia 2× stuknięcie
// w tył iPhone'a → Skrót „Fitatu do GREG Gym” robi zrzut ekranu, wyciąga z niego tekst (na telefonie, bez internetu)
// i kopiuje „GGFIT1” + tekst. Wklej → parseFitatuText bierze liczby z dolnego paska „Kcal 1035 / 2547 kcal · Białka 81 ·
// Tł. 54 · Węgl. 54” → arkusz do sprawdzenia (data, kcal, B, T, W) → Zapisz. Działa też tekst skopiowany ręcznie ze zrzutu.
// v1.13 (zapas na Premium): Skrót przez Zdrowie czyta sumy dzienne z 28 dni i kopiuje tekst:
// „GGFOOD1”, potem linie „X;RRRR-MM-DD;wartość;opis” — X: E energia (kcal, kJ przelicza), P białko, F tłuszcze, C węglowodany (g),
// M waga (kg). Opis = próbka ze Zdrowia jako tekst (np. „2 410 kcal”) — stąd jednostka. Skrót kopiuje po każdym typie,
// więc gdy jakiegoś typu brak (np. wagi), reszta i tak trafia do schowka.
const FOOD_KEYS = { E: 'kcal', P: 'p', F: 'f', C: 'c' };
const PROT_LO = 1.6, PROT_HI = 2.2; // g białka na kg masy ciała przy treningu siłowym (Morton i in. 2018)
function parseHealthFood(txt) {
  const lines = String(txt || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const k = lines.findIndex((l) => /^GGFOOD/.test(l));
  if (k < 0) return null;
  const days = {}, kg = {};
  for (const l of lines.slice(k + 1)) {
    const [t, d, v, ...rest] = l.split(';');
    if (!/^\d{4}-\d{2}-\d{2}$/.test((d || '').trim())) continue;
    const desc = rest.join(';');
    let n = cleanNum((String(v || desc).match(/\d[\d\s  ]*(?:[.,]\d+)?/) || [])[0]);
    if (!(n > 0)) continue;
    const day = d.trim();
    if (t === 'M') {
      if (/\blb|funt/i.test(desc)) n *= 0.45359237;
      if (n > 20 && n < 400) kg[day] = Math.round(n * 10) / 10;
      continue;
    }
    const key = FOOD_KEYS[t];
    if (!key) continue;
    if (key === 'kcal' && /kj|kilodż/i.test(desc)) n /= 4.184;
    (days[day] = days[day] || { d: day })[key] = n;
  }
  return { food: cleanFood(Object.values(days)), body: Object.entries(kg).map(([d, v]) => ({ d, kg: v })) };
}
// Tekst ze zrzutu ekranu Fitatu → { kcal, p, f, c, kt } albo null. Odczyt tekstu myli polskie litery
// („Tł.” → „Tt.”, „Węgl.” → „Wẹgl.”), więc etykiety porównujemy luźno; bierzemy ostatnie trafienie (pasek jest na dole).
function parseFitatuText(txt) {
  const t = String(txt || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[\u00a0\u202f]/g, ' ');
  const last = (re) => { let m, r = null; re.lastIndex = 0; while ((m = re.exec(t))) r = m; return r; };
  const n = (m, k = 1) => (m ? cleanNum(m[k]) : null);
  // kcal: etykieta „Kcal 1035” (wielka litera — w posiłkach jest „348 kcal”), zapas: liczba przed „/ 2547 kcal”.
  const ke = last(/Kcal\s*[:.]?\s*(\d{1,2} \d{3}|\d{1,5})(?![\d,.])/g) || last(/(\d{1,2} \d{3}|\d{1,5})\s*\/\s*\d[\d ]{2,6}\s*kcal/gi)
    || last(/kcal\s*[:.]?\s*(\d{3,5})(?![\d,.])/gi);
  const kt = last(/\/\s*(\d{1,2} \d{3}|\d{3,5})\s*kcal/gi);
  const r = {
    kcal: n(ke),
    p: n(last(/Bia[łlt1i|]k[aio]?\s*[:.]?\s*(\d{1,4}(?:[.,]\d)?)/gi)),
    f: n(last(/(?:^|\s)T[łlt1i|]\.?\s*[:.]?\s*(\d{1,4}(?:[.,]\d)?)(?![\d])/g)),
    c: n(last(/W[eę]g[l1i|]\.?\s*[:.]?\s*(\d{1,4}(?:[.,]\d)?)/gi)),
  };
  if (kt) r.kt = cleanNum(kt[1]);
  return r.kcal != null || r.p != null ? r : null;
}
// Dni z Fitatu nadpisują te same dni (dziś rośnie w ciągu dnia). Waga: nowe dni dopisuje, wpisów ręcznych nie zmienia.
function importFood(r) {
  for (const x of r.food) {
    const old = S.food.find((y) => y.d === x.d);
    if (old) Object.assign(old, x); else S.food.push(x);
  }
  S.food.sort((a, c) => a.d.localeCompare(c.d));
  let nw = 0;
  for (const x of r.body) {
    const old = S.body.find((y) => y.d === x.d);
    if (!old) { S.body.push({ d: x.d, kg: x.kg, h: 1 }); nw++; } else if (old.h && old.kg !== x.kg) { old.kg = x.kg; nw++; }
  }
  S.body.sort((a, c) => a.d.localeCompare(c.d));
  save();
  return nw;
}
function foodLoad(txt) {
  const kind = screenKind(txt);
  if (kind === 'strava' || kind === 'runs') { toast('To Strava — przenoszę do treningu'); stravaLoad(txt); return; } // v1.15
  txt = splitShot(txt).text;
  const r = parseHealthFood(txt);
  if (!r) { // v1.14: zrzut ekranu Fitatu (albo tekst skopiowany ze zrzutu)
    const x = parseFitatuText(txt);
    openFoodForm(x ? { d: todayISO(), ...x } : { d: todayISO() });
    if (!x) toast('Nie odczytano liczb — wpisz');
    return;
  }
  if (!r.food.length && !r.body.length) { toast('Brak danych z Fitatu'); return; }
  const nw = importFood(r);
  closeSheet(); render();
  toast([r.food.length ? `${r.food.length} ${plural(r.food.length, 'dzień', 'dni', 'dni')}` : '', nw ? `waga: ${nw}` : ''].filter(Boolean).join(' · '));
}
// Arkusz dnia: odczytane liczby do sprawdzenia albo poprawka zapisanego dnia.
function openFoodForm(v) {
  const old = foodDay(v.d);
  openSheet({ type: 'foodform', d: v.d, kcal: v.kcal ?? null, p: v.p ?? null, f: v.f ?? null, c: v.c ?? null, kt: v.kt ?? null, had: !!old && !v.edit, edit: !!v.edit });
}
// v1.16: pola arkusza celu → sheet.g (zostają po przełączeniu 1/5/10 km).
function goalRead() {
  const v = (id) => { const el = $('#gl-' + id); return el ? el.value.trim() : ''; };
  const t = exById(sheet.exId).type, g = {};
  if (v('w') !== '') g.w = num(v('w'));
  if (v('r') !== '') g.r = num(v('r'));
  if (v('d') !== '') g.d = num(v('d'));
  if (v('t') !== '') g.t = t === 'run' ? parseRunTime(v('t')) : parseTime(v('t'));
  sheet.g = g;
  return g;
}
function foodFormSave() {
  const d = ($('#ff-d').value || '').trim(), val = (k) => num($('#ff-' + k).value);
  const kcal = val('kcal');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || d > todayISO()) { toast('Wybierz dzień'); return; }
  if (!(kcal > 0 && kcal <= 15000)) { toast('Wpisz kcal'); $('#ff-kcal').focus(); return; }
  const x = { d, kcal: Math.round(kcal) };
  for (const k of ['p', 'f', 'c']) { const v = val(k); if (v != null && v >= 0 && v <= 3000) x[k] = Math.round(v); }
  S.food = S.food.filter((y) => y.d !== d);
  S.food.push(x); S.food.sort((a, c) => a.d.localeCompare(c.d));
  save(); closeSheet(); render(); toast('Zapisano');
}
const foodDay = (d) => S.food.find((x) => x.d === d);
const macroText = (x) => [x.p != null && `B ${fmt(x.p, 0)}`, x.f != null && `T ${fmt(x.f, 0)}`, x.c != null && `W ${fmt(x.c, 0)}`].filter(Boolean).join(' · ');
// Jedzenie danego dnia — w Historii i w szczegółach treningu.
function foodLine(d) {
  const x = foodDay(d);
  if (!x || !(x.kcal > 0)) return '';
  const m = macroText(x);
  return `<div class="card food-line">🍽 <b>${fmt(x.kcal, 0)} kcal</b>${m ? ` <span class="muted">· ${m} g</span>` : ''}</div>`;
}
const trainDays = () => new Set(S.workouts.map((w) => isoOf(w.start)));
// v1.14.1: średnie B/T/W z listy dni (tylko dni z wartością) → „B 140 · T 70 · W 280”.
function macroAvg(list) {
  const o = {};
  for (const k of ['p', 'f', 'c']) { const v = list.filter((x) => x[k] != null).map((x) => x[k]); if (v.length) o[k] = v.reduce((a, c) => a + c, 0) / v.length; }
  return o;
}
const avg = (a) => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : null);
function lastKg(d) { // ostatnia waga do dnia d włącznie (albo pierwsza znana)
  let r = null;
  for (const x of S.body) if (x.d <= d && (!r || x.d > r.d)) r = x;
  return r ? r.kg : S.body.length ? [...S.body].sort((a, c) => a.d.localeCompare(c.d))[0].kg : null;
}
const isoAdd = (iso, n) => { const [y, m, d] = iso.split('-').map(Number); return isoOf(new Date(y, m - 1, d + n).getTime()); };
// Średnie z ostatnich 7 pełnych dni z danymi (bez dziś), białko na kg, trening vs wolne (28 dni), zmiana wagi (28 dni).
function foodStats() {
  const today = todayISO(), from = isoAdd(today, -27);
  const full = S.food.filter((x) => x.d < today && x.kcal > 0);
  const last7 = full.slice(-7);
  if (!last7.length) return null;
  const st = { n: last7.length, kcal: avg(last7.map((x) => x.kcal)) };
  const ps = last7.filter((x) => x.p != null).map((x) => x.p);
  if (ps.length) { st.p = avg(ps); const kg = lastKg(last7[last7.length - 1].d); if (kg) st.pkg = st.p / kg; }
  const ma = macroAvg(last7); st.f = ma.f; st.c = ma.c;
  const td = trainDays(), win = full.filter((x) => x.d >= from);
  const tr = win.filter((x) => td.has(x.d)).map((x) => x.kcal), rs = win.filter((x) => !td.has(x.d)).map((x) => x.kcal);
  if (tr.length && rs.length) { st.tr = avg(tr); st.rs = avg(rs); }
  const bw = S.body.filter((x) => x.d >= from).sort((a, c) => a.d.localeCompare(c.d));
  if (bw.length > 1) { st.dkg = bw[bw.length - 1].kg - bw[0].kg; st.wk = Math.max(1, Math.round((dayT(bw[bw.length - 1].d) - dayT(bw[0].d)) / (7 * 864e5))); }
  return st;
}
// Wykres 28 dni: słupki kcal albo B/T/W w g (zielone = dzień treningu, dziś jaśniej), linia wagi na własnej skali;
// przy białku przerywana linia = minimum 1,6 g/kg (z ostatniej wagi).
const FOOD_METRICS = [['kcal', 'Kcal'], ['p', 'B'], ['f', 'T'], ['c', 'W']];
function foodChart(mk = 'kcal') {
  const n = 28, today = todayISO(), td = trainDays(), unit = mk === 'kcal' ? 'kcal' : 'g';
  const days = Array.from({ length: n }, (_, i) => isoAdd(today, i - n + 1));
  const kc = days.map((d) => { const x = foodDay(d); return x && x[mk] > 0 ? x[mk] : 0; });
  if (kc.filter((v) => v > 0).length < 2) return '<p class="muted center small" style="padding:18px 0">Za mało danych</p>';
  const W = 340, H = 170, L = 6, R = 6, T = 22, B = 22, PH = H - T - B, step = (W - L - R) / n;
  const kgNow = lastKg(today), pmin = mk === 'p' && kgNow ? PROT_LO * kgNow : 0;
  const hiK = Math.max(...kc, pmin) * 1.08;
  const bars = kc.map((v, i) => {
    if (!v) return '';
    const h = (v / hiK) * PH, col = td.has(days[i]) ? '#30D158' : '#0A84FF';
    return `<rect x="${(L + i * step + step * 0.15).toFixed(1)}" y="${(T + PH - h).toFixed(1)}" width="${(step * 0.7).toFixed(1)}" height="${h.toFixed(1)}" rx="1.5" fill="${col}" opacity="${days[i] === today ? 0.4 : 0.85}"/>`;
  }).join('');
  const bw = S.body.filter((x) => x.d >= days[0]).sort((a, c) => a.d.localeCompare(c.d));
  let wl = '', wtxt = '';
  if (bw.length) {
    let lo = Math.min(...bw.map((x) => x.kg)), hi = Math.max(...bw.map((x) => x.kg));
    if (hi - lo < 1) { const m = (hi + lo) / 2; lo = m - 0.5; hi = m + 0.5; }
    const X = (d) => (L + (days.indexOf(d) + 0.5) * step).toFixed(1), Y = (v) => (T + 6 + (1 - (v - lo) / (hi - lo)) * (PH - 12)).toFixed(1);
    if (bw.length > 1) wl += `<path d="${bw.map((x, i) => `${i ? 'L' : 'M'}${X(x.d)},${Y(x.kg)}`).join('')}" fill="none" stroke="#FF9F0A" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>`;
    wl += bw.map((x) => `<circle cx="${X(x.d)}" cy="${Y(x.kg)}" r="3" fill="#FF9F0A"/>`).join('');
    wtxt = `<text x="${W - R}" y="13" text-anchor="end">Waga ${esc(fmt(bw[bw.length - 1].kg, 1))} kg</text>`;
  }
  const py = pmin ? (T + PH - (pmin / hiK) * PH).toFixed(1) : 0;
  const pline = pmin ? `<line x1="${L}" x2="${W - R}" y1="${py}" y2="${py}" stroke="rgba(235,235,245,.6)" stroke-width="1.5" stroke-dasharray="4 4"/>` : '';
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Wykres: kalorie i waga z 28 dni">
    <line x1="${L}" x2="${W - R}" y1="${H - B}" y2="${H - B}" stroke="rgba(84,84,88,.6)"/>
    ${bars}${pline}${wl}
    <text x="${L}" y="13">Maks. ${esc(fmt(Math.max(...kc), 0))} ${unit}</text>${wtxt}
    <text x="${L}" y="${H - 5}">${DF.short.format(dayT(days[0]))}</text>
    <text x="${W - R}" y="${H - 5}" text-anchor="end">Dziś</text>
  </svg>
  <div class="legend"><span><i style="background:#30D158"></i>Trening</span><span><i style="background:#0A84FF"></i>Wolne</span>${bw.length ? '<span><i style="background:#FF9F0A"></i>Waga</span>' : ''}${pmin ? `<span><i style="background:rgba(235,235,245,.6);height:2px;border-radius:0;vertical-align:3px"></i>${fmt(PROT_LO, 1)} g/kg</span>` : ''}</div>`;
}
function foodSection() {
  const st = foodStats();
  let b = '<div class="section-h">Jedzenie · Fitatu</div><div class="card">';
  if (st) {
    b += `<div style="display:flex;align-items:baseline;gap:10px;flex-wrap:wrap"><div style="font-size:34px;font-weight:700">${fmt(st.kcal, 0)} kcal</div><div class="muted">śr. ${st.n} ${plural(st.n, 'dzień', 'dni', 'dni')}</div></div>`;
    const rows = [];
    if (st.p != null) {
      const low = st.pkg != null && st.pkg < PROT_LO;
      rows.push(`Białko ${fmt(st.p, 0)} g${st.pkg != null ? ` · <span${low ? ' style="color:var(--orange)"' : ''}>${fmt(st.pkg, 1)} g/kg</span> (cel ${fmt(PROT_LO, 1)}–${fmt(PROT_HI, 1)})` : ''}`);
    }
    if (st.f != null || st.c != null) rows.push([st.f != null && `Tłuszcze ${fmt(st.f, 0)} g`, st.c != null && `Węglowodany ${fmt(st.c, 0)} g`].filter(Boolean).join(' · '));
    if (st.tr != null) rows.push(`Trening ${fmt(st.tr, 0)} · wolne ${fmt(st.rs, 0)} kcal`);
    if (st.dkg != null) rows.push(`Waga ${Math.abs(st.dkg) < 0.05 ? '±0' : (st.dkg > 0 ? '+' : '−') + fmt(Math.abs(st.dkg), 1)} kg · ${st.wk} ${plural(st.wk, 'tydz.', 'tyg.', 'tyg.')}`);
    b += rows.map((r) => `<div class="small muted">${r}</div>`).join('');
    const mk = ui.metric.food || 'kcal';
    b += `<div class="seg" role="tablist" style="margin:12px 0 4px">${FOOD_METRICS.map(([k, t]) => `<button class="${k === mk ? 'on' : ''}" role="tab" aria-selected="${k === mk}" data-a="metric" data-id="food" data-k="${k}">${t}</button>`).join('')}</div>`;
    b += foodChart(mk);
  } else {
    b += '<p class="muted">Brak danych</p>';
  }
  b += '<button class="btn btn-primary" data-a="foodPaste">Wklej z Fitatu</button></div>';
  const recent = S.food.filter((x) => x.kcal > 0).slice(-7).reverse();
  const today = todayISO();
  if (recent.length) b += `<div class="list">${recent.map((x) => `<button class="list-row" data-a="foodMenu" data-d="${x.d}"><div class="grow"><div class="t">${x.d === today ? 'Dziś' : esc(DF.day.format(dayT(x.d)))}</div>${macroText(x) ? `<div class="s">${esc(macroText(x))} g</div>` : ''}</div><div class="v">${fmt(x.kcal, 0)} kcal</div></button>`).join('')}</div>`;
  return b;
}

// ---------- Timer przerwy (v1.6) ----------
// Rusza sam po ✓ serii. Czas zapamiętany dla ćwiczenia (S.rest), po rozgrzewce max 1 min, w superserii dopiero po
// ostatnim ćwiczeniu. Stan w S.active.rest = { end, total, exId } — przetrwa zamknięcie aplikacji.
// Ograniczenia aplikacji webowej na iPhonie: dźwięk tylko przy otwartej aplikacji i bez trybu cichego, bez wibracji.
const REST_DEFAULT = 90;
const REST_OPTS = [45, 60, 90, 120, 150, 180, 240, 300];
// Bieg i bieżnia: domyślnie bez timera (po biegu nie ma „następnej serii”); interwały — przerwa między odcinkami.
const restDefault = (exId) => (exById(exId).type === 'run' && exId !== 'run-intervals' ? 0 : REST_DEFAULT);
const restSec = (exId) => (S.rest && exId in S.rest ? S.rest[exId] : restDefault(exId));
function restLabel(s) {
  if (!s) return 'bez timera';
  if (s < 60) return `${s} s`;
  return s % 60 ? `${Math.floor(s / 60)} min ${s % 60} s` : `${s / 60} min`;
}
let restInt = null, restDoneT = null, actx = null, wakeLock = null;

// iOS gra dźwięk z Web Audio dopiero po geście użytkownika — odblokowujemy przy dotknięciu ✓.
function audioUnlock() {
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    if (!actx) actx = new AC();
    if (actx.state === 'suspended') actx.resume();
    const o = actx.createOscillator(), g = actx.createGain();
    g.gain.value = 0; o.connect(g); g.connect(actx.destination);
    o.start(); o.stop(actx.currentTime + 0.02);
  } catch (e) { /* bez dźwięku — zostaje licznik na ekranie */ }
}
function beep() {
  try {
    if (!actx) audioUnlock();
    if (actx) {
      if (actx.state === 'suspended') actx.resume();
      const t0 = actx.currentTime + 0.05;
      [0, 0.28, 0.56].forEach((dt, k) => {
        const o = actx.createOscillator(), g = actx.createGain(), len = k === 2 ? 0.5 : 0.18;
        o.type = 'sine'; o.frequency.value = k === 2 ? 1320 : 880;
        g.gain.setValueAtTime(0.0001, t0 + dt);
        g.gain.exponentialRampToValueAtTime(0.6, t0 + dt + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + dt + len);
        o.connect(g); g.connect(actx.destination);
        o.start(t0 + dt); o.stop(t0 + dt + len + 0.05);
      });
    }
  } catch (e) { /* — */ }
  if (navigator.vibrate) navigator.vibrate([200, 100, 200]); // Android; iPhone nie obsługuje
}
// Ekran nie gaśnie w trakcie przerwy (tam, gdzie telefon na to pozwala).
async function wake(on) {
  try {
    if (on && !wakeLock && navigator.wakeLock && document.visibilityState === 'visible') {
      wakeLock = await navigator.wakeLock.request('screen');
      wakeLock.addEventListener('release', () => { wakeLock = null; });
    } else if (!on && wakeLock) { const l = wakeLock; wakeLock = null; await l.release(); }
  } catch (e) { wakeLock = null; }
}
function startRest(it, s, gesture = true) {
  if (!S.active) return;
  let sec = restSec(it.exId);
  if (s && s.warm) sec = Math.min(sec, 60);
  if (!sec) return;
  if (gesture) audioUnlock(); // dźwięk odblokowujemy tylko przy dotknięciu (nie w trakcie dyktowania)
  S.active.rest = { end: Date.now() + sec * 1000, total: sec, exId: it.exId };
  clearTimeout(restDoneT); restDoneT = null;
  restRun();
}
function stopRest() {
  if (S.active) delete S.active.rest;
  clearInterval(restInt); restInt = null;
  clearTimeout(restDoneT); restDoneT = null;
  wake(false);
  restRender();
}
function restRun() {
  if (!restInt) restInt = setInterval(restTick, 250);
  wake(true);
  restTick();
}
function restTick() {
  const r = S.active && S.active.rest;
  if (!r) { if (restInt) stopRest(); return; }
  const now = Date.now(), left = Math.ceil((r.end - now) / 1000);
  if (left > 0) { restRender(false, left, r); return; }
  const late = now - r.end;
  delete S.active.rest; save();
  clearInterval(restInt); restInt = null; wake(false);
  if (late > 60000) { restRender(); return; } // dawno po czasie (aplikacja była zamknięta) — bez komunikatu
  if (late < 5000) beep(); // gdy koniec minął w tle, nie piszczymy po powrocie
  restRender(true);
  restDoneT = setTimeout(() => { restDoneT = null; restRender(); }, 6000);
}
function restEl() {
  const el = $('#rest');
  if (!el.firstChild) {
    el.innerHTML = `<div class="rest-bar" aria-hidden="true"><i></i></div>
      <div class="rest-main"><div class="rest-time"></div><div class="rest-lab" aria-live="polite"></div></div>
      <button class="rest-btn" data-a="restAdj" data-v="-15" aria-label="Skróć przerwę o 15 sekund">−15</button>
      <button class="rest-btn" data-a="restAdj" data-v="15" aria-label="Wydłuż przerwę o 15 sekund">+15</button>
      <button class="rest-btn x" data-a="restSkip" aria-label="Zakończ przerwę">✕</button>`;
  }
  return el;
}
function restRender(done = false, left = 0, r = null) {
  const el = restEl(), show = !!r || done;
  el.classList.toggle('hidden', !show);
  document.body.classList.toggle('has-rest', show);
  if (!show) return;
  el.classList.toggle('done', done);
  const time = done ? 'Koniec przerwy' : `${Math.floor(left / 60)}:${pad(left % 60)}`;
  const lab = done ? 'Czas na następną serię' : `Przerwa · ${exById(r.exId).name}`;
  const t = $('.rest-time', el), l = $('.rest-lab', el);
  if (t.textContent !== time) t.textContent = time;
  if (l.textContent !== lab) l.textContent = lab;
  t.setAttribute('aria-label', done ? 'Koniec przerwy' : `Przerwa: zostało ${left} s`);
  $('.rest-bar i', el).style.width = done ? '100%' : `${Math.max(0, Math.min(100, ((r.end - Date.now()) / (r.total * 1000)) * 100))}%`;
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') return;
  if (S.active && S.active.rest) restRun();
});

// ---------- Akcje (dotknięcia) ----------
const ACTIONS = {
  tab(d) {
    if (nav.tab === d.tab) nav.stacks[d.tab] = [];
    nav.tab = d.tab;
    render(true);
  },
  back,
  closeSheet,
  calDay(d) { ui.calD = d.d; render(); },
  calNav(d) { const m = new Date(ui.calM); ui.calM = new Date(m.getFullYear(), m.getMonth() + Number(d.v), 1).getTime(); render(); },
  calToday() { ui.calM = null; ui.calD = null; render(); },
  act(d) { const a = sheet.acts[+d.k]; closeSheet(); a.run(); },

  start() {
    if (S.active) return;
    S.active = { id: uid(), start: Date.now(), note: '', items: [] };
    save(); render(true); // v1.12.1 (Greg): od razu ekran treningu — listę otwiera „Dodaj ćwiczenie”
  },
  repeat(d) {
    if (S.active) { toast('Najpierw zakończ bieżący trening'); return; }
    const src = S.workouts.find((w) => w.id === d.id);
    if (!src) return;
    const w = { id: uid(), start: Date.now(), note: '', items: [] };
    w.items = src.items.map((it) => ({ exId: it.exId, sup: it.sup, lo: it.lo, hi: it.hi, note: null, sets: it.sets.map((s) => ({ w: null, warm: !!s.warm })) }));
    normSup(w);
    S.active = w; save();
    nav.tab = 'workout'; nav.stacks.workout = [];
    render(true);
  },
  addEx() { const w = curW(); openSheet({ type: 'picker', sel: [], q: '', fresh: w === S.active && !w.items.length }); }, // pusty trening → na górze ▶︎ dzień planu
  pickToggle(d) {
    if (sheet.goal) { ACTIONS.goalEdit(d); return; } // v1.16: wybór ćwiczenia do celu
    const k = sheet.sel.indexOf(d.id);
    if (k >= 0) sheet.sel.splice(k, 1); else sheet.sel.push(d.id);
    $('#pick-list').innerHTML = pickerList();
    $('#pick-add').textContent = pickLabel();
  },
  pickAdd() {
    if (!sheet.sel.length) { toast('Zaznacz ćwiczenia'); return; }
    if (sheet.target) { // v1.12: dodawanie do dnia planu
      const p = planById(sheet.target.p), day = p && p.days[sheet.target.k];
      if (day) for (const id of sheet.sel) day.items.push({ exId: id, n: exById(id).type === 'run' ? 1 : 3 });
      closeSheet(); save(); render();
      return;
    }
    const w = curW(), added = sheet.sel.length;
    for (const id of sheet.sel) w.items.push(newItem(id, w));
    closeSheet(); persist(); render();
    // Przewiń do pierwszego nowo dodanego ćwiczenia.
    const cards = document.querySelectorAll('.excard');
    const c = cards[cards.length - added];
    if (c) c.scrollIntoView({ block: 'start' });
  },
  check(d) {
    const w = curW(), it = w.items[+d.i], s = it.sets[+d.j], type = itemType(it);
    if (!s.done && !setValid(s, type)) {
      const src = prevMatch(prevSets(it.exId, w), it.sets, +d.j) || (+d.j > 0 ? it.sets[+d.j - 1] : null);
      if (src && setValid(src, type)) { for (const f of fieldsOf(type)) if (s[f] == null || (f !== 'w' && !(s[f] > 0))) s[f] = src[f] ?? null; }
      else { toast('Wpisz wynik serii'); return; }
    }
    s.done = !s.done;
    persist(); render();
    // Timer przerwy tylko w trwającym treningu; w superserii dopiero po ostatnim ćwiczeniu.
    const nx = w.items[+d.i + 1];
    if (s.done && w === S.active && cur().view !== 'edit' && !(it.sup && nx && nx.sup === it.sup)) startRest(it, s);
  },
  addSet(d) {
    const w = curW(), it = w.items[+d.i];
    it.sets.push({ w: null, warm: false });
    persist(); render();
  },
  setMenu(d) {
    const w = curW(), it = w.items[+d.i], s = it.sets[+d.j];
    const note = s.n != null
      ? { label: 'Usuń notatkę serii', run: () => { delete s.n; persist(); render(); } }
      : { label: 'Dodaj notatkę do serii', run: () => { s.n = ''; persist(); render(); const el = document.querySelector(`.set-note[data-i="${d.i}"][data-j="${d.j}"]`); if (el) el.focus(); } };
    const acts = [];
    if (itemType(it) === 'wr') { // v1.12: talerze dla ciężaru tej serii (albo z poprzedniego razu)
      const p = prevMatch(prevSets(it.exId, w), it.sets, +d.j) || (+d.j > 0 ? it.sets[+d.j - 1] : null);
      const kg = s.w > 0 ? s.w : p && p.w > 0 ? p.w : null;
      const md = dbOf(it.exId);
      if (kg) acts.push({ label: `${md ? (md === 2 ? 'Hantle' : 'Hantel') : 'Talerze'} (${fmt(kg, 2)} kg)`, run: () => openSheet({ type: 'plates', exId: it.exId, kg }) });
    }
    acts.push(
      { label: s.warm ? 'Zmień na serię roboczą' : 'Zmień na rozgrzewkową', run: () => { s.warm = !s.warm; persist(); render(); } },
      note,
      { label: 'Usuń serię', destructive: true, run: () => { it.sets.splice(+d.j, 1); persist(); render(); } },
    );
    actionSheet(exById(it.exId).name, acts);
  },
  itemMenu(d) {
    const w = curW(), i = +d.i, it = w.items[i], acts = [];
    const redraw = () => { persist(); render(); };
    acts.push(it.note != null
      ? { label: 'Usuń notatkę', run: () => { it.note = null; redraw(); } }
      : { label: 'Dodaj notatkę', run: () => { it.note = ''; redraw(); const el = document.querySelector(`.ex-note[data-i="${i}"]`); if (el) el.focus(); } });
    if (cur().view !== 'edit') acts.push({ label: `Przerwa po serii: ${restLabel(restSec(it.exId))}`, run: () => ACTIONS.restMenu({ i }) });
    // v1.12: rozgrzewka do ciężaru roboczego (wpisanego albo z poprzedniego razu) i stałe ustawienia maszyny.
    if (itemType(it) === 'wr' && cur().view !== 'edit') {
      acts.push({
        label: 'Dodaj rozgrzewkę',
        run: () => {
          const top = (arr) => Math.max(0, ...arr.filter((s) => !s.warm).map((s) => s.w || 0));
          const kg = top(it.sets) || top(prevSets(it.exId, w));
          if (!kg) { toast('Wpisz ciężar roboczy'); return; }
          const add = warmupSets(it.exId, kg);
          if (!add.length) { toast('Ciężar za mały na rozgrzewkę'); return; }
          it.sets = [...add, ...it.sets.filter((s) => !(s.warm && !setValid(s, 'wr')))];
          redraw(); toast(`Rozgrzewka: ${add.map((s) => fmt(s.w, 2)).join(' · ')} kg`);
        },
      });
    }
    if (itemType(it) !== 'run') acts.push({ label: S.setup[it.exId] ? 'Zmień ustawienia maszyny' : 'Ustawienia maszyny', run: () => ACTIONS.setupEdit({ id: it.exId }) });
    if (i < w.items.length - 1 && !(it.sup && w.items[i + 1].sup === it.sup)) acts.push({ label: 'Superseria z następnym', run: () => { linkSup(w, i); redraw(); } });
    if (it.sup) acts.push({ label: 'Rozłącz superserię', run: () => { delete it.sup; normSup(w); redraw(); } });
    if (i > 0) acts.push({ label: 'Przesuń wyżej', run: () => { moveItem(w, i, -1); redraw(); } });
    if (i < w.items.length - 1) acts.push({ label: 'Przesuń niżej', run: () => { moveItem(w, i, 1); redraw(); } });
    acts.push({
      label: 'Usuń ćwiczenie', destructive: true,
      run: () => {
        if (it.sets.some((s) => setValid(s, itemType(it))) && !confirm('Usunąć ćwiczenie z seriami?')) return;
        w.items.splice(i, 1); normSup(w); redraw();
      },
    });
    actionSheet(exById(it.exId).name, acts);
  },
  finish() {
    const w = S.active;
    if (!w) return;
    const { w: done, dropped } = cleanWorkout({ ...w, end: Date.now() });
    if (!done.items.length) {
      if (confirm('Brak wpisanych serii. Odrzucić trening?')) { S.active = null; save(); stopRest(); render(true); }
      return;
    }
    const msg = dropped ? `Zakończyć trening?\n\n${dropped} ${plural(dropped, 'pusta seria zostanie pominięta', 'puste serie zostaną pominięte', 'pustych serii zostanie pominiętych')}.` : 'Zakończyć trening?';
    if (!confirm(msg)) return;
    done.prs = computePRs(done);
    S.workouts.push(done); sortW();
    S.active = null; save(); stopRest();
    nav.stacks.workout = [];
    render(true);
    openSheet({ type: 'summary', id: done.id });
  },
  cancelW() {
    if (!confirm('Anulować trening? Serie zostaną usunięte.')) return;
    S.active = null; save(); stopRest(); render(true);
  },

  restMenu(d) {
    const w = curW(), it = w && w.items[+d.i];
    if (!it) return;
    const now = restSec(it.exId);
    const set = (sec) => { S.rest[it.exId] = sec; save(); render(); };
    actionSheet(`Przerwa po serii — ${exById(it.exId).name}`, [
      ...REST_OPTS.map((sec) => ({ label: `${sec === now ? '✓ ' : ''}${restLabel(sec)}`, run: () => set(sec) })),
      { label: `${now === 0 ? '✓ ' : ''}Bez timera`, run: () => set(0) },
    ]);
  },
  restAdj(d) {
    const r = S.active && S.active.rest;
    if (!r) return;
    const v = Number(d.v);
    r.end += v * 1000; r.total = Math.max(1, r.total + v);
    if (r.end - Date.now() < 1000) { stopRest(); save(); return; }
    save(); restTick();
  },
  restSkip() {
    if (S.active && S.active.rest) { stopRest(); save(); return; }
    clearTimeout(restDoneT); restDoneT = null; restRender();
  },

  openW(d) { push({ view: 'wdetail', id: d.id }); },
  editW(d) { const w = S.workouts.find((x) => x.id === d.id); if (w) push({ view: 'edit', id: w.id, draft: clone(w) }); },
  saveEdit() {
    const v = cur();
    const { w: done } = cleanWorkout(v.draft);
    if (!done.items.length && !done.strava) { alert('Trening musi mieć co najmniej jedną serię.'); return; }
    const k = S.workouts.findIndex((x) => x.id === done.id);
    if (k >= 0) S.workouts[k] = done;
    sortW(); recomputeAllPRs(); save();
    back(); toast('Zapisano zmiany');
  },
  delW(d) {
    if (!confirm('Usunąć trening? Tego nie można cofnąć.')) return;
    S.workouts = S.workouts.filter((w) => w.id !== d.id);
    recomputeAllPRs(); save(); back();
    toast('Trening usunięty');
  },

  openEx(d) { push({ view: 'exercise', id: d.id }); },
  metric(d) { ui.metric[d.id] = d.k; render(); },
  newEx(d) {
    openSheet({ type: 'exform', name: d.name || '', group: 'Inne', etype: 'wr', back: d.from === 'picker' ? sheet : null });
    const el = $('#exf-name'); if (el) el.focus();
  },
  editEx(d) { const e = exById(d.id); openSheet({ type: 'exform', id: e.id, name: e.name, group: e.group, etype: e.type }); },
  exformCancel() { if (sheet.back) openSheet(sheet.back); else closeSheet(); },
  exformSave() {
    const name = $('#exf-name').value.trim().replace(/\s+/g, ' ');
    const group = $('#exf-group').value, etype = $('#exf-type').value;
    if (!name) { toast('Wpisz nazwę ćwiczenia'); return; }
    const clash = [...exMap().values()].find((e) => e.id !== sheet.id && norm(e.name) === norm(name));
    if (clash) { toast('Takie ćwiczenie już jest na liście'); return; }
    let id = sheet.id;
    if (id) {
      const e = S.custom.find((x) => x.id === id);
      if (e) { e.name = name; e.group = group; if (!isUsed(id)) e.type = etype; }
    } else {
      id = 'c-' + uid();
      S.custom.push({ id, name, group, type: etype, custom: true });
    }
    EXMAP = null; save();
    if (sheet.back) { const b = sheet.back; b.q = ''; if (!b.sel.includes(id)) b.sel.push(id); openSheet(b); }
    else { closeSheet(); render(); toast('Zapisano ćwiczenie'); }
  },
  delEx(d) {
    if (isUsed(d.id)) { alert('Ćwiczenie ma zapisane serie — nie można go usunąć.'); return; }
    if (!confirm('Usunąć ćwiczenie?')) return;
    S.custom = S.custom.filter((e) => e.id !== d.id);
    for (const p of S.plans) for (const day of p.days) day.items = day.items.filter((x) => x.exId !== d.id); // v1.12
    delete S.setup[d.id]; delete S.bars[d.id]; delete S.dbn[d.id];
    EXMAP = null; save(); back();
  },

  // ---------- v1.12: plany, ustawienia maszyny, talerze ----------
  newPlan() {
    const p = { id: uid(), name: `Plan ${S.plans.length + 1}`, days: [] };
    p.days.push(newPlanDay(p));
    S.plans.push(p); save();
    push({ view: 'plan', id: p.id });
  },
  openPlan(d) { push({ view: 'plan', id: d.id }); },
  planDayAdd(d) {
    const p = planById(d.id);
    if (!p) return;
    p.days.push(newPlanDay(p)); save(); render();
  },
  planAddEx(d) { openSheet({ type: 'picker', sel: [], q: '', target: { p: d.id, k: +d.k } }); },
  planStart(d) {
    const p = planById(d.p), day = p && p.days.find((x) => x.id === d.d);
    if (!day || !day.items.length) return;
    // Pusty trening otwarty przed chwilą „Rozpocznij trening” można zastąpić dniem planu.
    if (S.active && S.active.items.length) { toast('Najpierw zakończ bieżący trening'); return; }
    const w = { id: S.active ? S.active.id : uid(), start: S.active ? S.active.start : Date.now(), note: '', plan: { p: p.id, d: day.id, name: dayName(day) }, items: [] };
    w.items = day.items.map((x) => {
      const it = { exId: x.exId, note: null, sets: Array.from({ length: x.n }, () => ({ w: null, warm: false })) };
      if (x.sup) it.sup = x.sup;
      if (x.lo) { it.lo = x.lo; it.hi = x.hi; }
      return it;
    });
    normSup(w);
    S.active = w; save();
    if (sheet) closeSheet();
    nav.tab = 'workout'; nav.stacks.workout = [];
    render(true);
  },
  planDayMenu(d) {
    const p = planById(d.id), k = +d.k, day = p && p.days[k];
    if (!day) return;
    const redraw = () => { save(); render(); };
    const acts = [];
    if (day.items.length) acts.push({ label: `Start: ${dayName(day)}`, run: () => ACTIONS.planStart({ p: p.id, d: day.id }) });
    if (k > 0) acts.push({ label: 'Przesuń wyżej', run: () => { [p.days[k - 1], p.days[k]] = [p.days[k], p.days[k - 1]]; redraw(); } });
    if (k < p.days.length - 1) acts.push({ label: 'Przesuń niżej', run: () => { [p.days[k + 1], p.days[k]] = [p.days[k], p.days[k + 1]]; redraw(); } });
    acts.push({ label: 'Usuń dzień', destructive: true, run: () => { if (day.items.length && !confirm(`Usunąć „${dayName(day)}”?`)) return; p.days.splice(k, 1); redraw(); } });
    actionSheet(dayName(day), acts);
  },
  planItemMenu(d) {
    const p = planById(d.id), day = p && p.days[+d.k], j = +d.j, x = day && day.items[j];
    if (!x) return;
    const redraw = () => { normSup(day); save(); render(); };
    const type = exById(x.exId).type, acts = [];
    acts.push({
      label: `Serie: ${x.n}`,
      run: () => actionSheet('Liczba serii', [1, 2, 3, 4, 5, 6].map((n) => ({ label: `${n === x.n ? '✓ ' : ''}${n}`, run: () => { x.n = n; redraw(); } }))),
    });
    if (type === 'wr' || type === 'bw') {
      acts.push({
        label: `Zakres powtórzeń: ${x.lo ? `${x.lo}–${x.hi}` : 'brak'}`,
        run: () => actionSheet('Zakres powtórzeń', [[3, 5], [4, 6], [6, 8], [8, 10], [8, 12], [10, 12], [12, 15], [15, 20], [0, 0]].map(([lo, hi]) => ({
          label: `${x.lo === lo && x.hi === hi || (!lo && !x.lo) ? '✓ ' : ''}${lo ? `${lo}–${hi}` : 'Bez zakresu'}`,
          run: () => { if (lo) { x.lo = lo; x.hi = hi; } else { delete x.lo; delete x.hi; } redraw(); },
        }))),
      });
    }
    const nx = day.items[j + 1];
    if (nx && !(x.sup && nx.sup === x.sup)) acts.push({ label: 'Superseria z następnym', run: () => { linkSup(day, j); redraw(); } });
    if (x.sup) acts.push({ label: 'Rozłącz superserię', run: () => { delete x.sup; redraw(); } });
    if (j > 0) acts.push({ label: 'Przesuń wyżej', run: () => { moveItem(day, j, -1); redraw(); } });
    if (nx) acts.push({ label: 'Przesuń niżej', run: () => { moveItem(day, j, 1); redraw(); } });
    acts.push({ label: 'Usuń z planu', destructive: true, run: () => { day.items.splice(j, 1); redraw(); } });
    actionSheet(exById(x.exId).name, acts);
  },
  planDel(d) {
    const p = planById(d.id);
    if (!p || !confirm(`Usunąć plan „${p.name || 'Plan'}”? Historia treningów zostaje.`)) return;
    S.plans = S.plans.filter((x) => x.id !== d.id); save(); back();
  },
  saveAsPlan(d) {
    const w = S.workouts.find((x) => x.id === d.id);
    if (!w) return;
    const add = (p) => {
      const day = newPlanDay(p);
      day.items = planDayItems(w);
      p.days.push(day); save();
      nav.tab = 'workout'; nav.stacks.workout = [{ view: 'plan', id: p.id }];
      render(true); toast(`Zapisano jako ${day.name}`);
    };
    const acts = [{ label: 'Nowy plan', run: () => { const p = { id: uid(), name: `Plan ${S.plans.length + 1}`, days: [] }; S.plans.push(p); add(p); } }];
    for (const p of S.plans) acts.push({ label: `Nowy dzień w „${p.name || 'Plan'}”`, run: () => add(p) });
    actionSheet('Zapisz jako plan', acts);
  },
  setupEdit(d) {
    const v = prompt(`Ustawienia maszyny — ${exById(d.id).name}\n(np. siedzisko 4, oparcie 2)`, S.setup[d.id] || '');
    if (v == null) return;
    const t = v.trim().replace(/\s+/g, ' ').slice(0, 80);
    if (t) S.setup[d.id] = t; else delete S.setup[d.id];
    save(); render();
  },
  barSet(d) { S.bars[sheet.exId] = +d.v; save(); renderSheet(); },
  // v1.16: cele
  goalNew() { openSheet({ type: 'picker', sel: [], q: '', goal: true }); },
  goalEdit(d) { const g = S.goals[d.id]; openSheet({ type: 'goal', exId: d.id, g: g ? { ...g } : null, k: (g && g.k) || 'b5k' }); },
  goalRun(d) { goalRead(); sheet.k = d.k; renderSheet(); },
  goalSave() {
    const e = exById(sheet.exId), g = goalRead();
    const bad = (m) => { toast(m); return null; };
    let x = null;
    if (e.type === 'wr') x = g.w > 0 && g.w <= 1000 ? { w: g.w, r: Math.min(Math.max(Math.round(g.r || 1), 1), 100) } : bad('Wpisz ciężar');
    else if (e.type === 'bw') x = g.r >= 1 && g.r <= 1000 ? { r: Math.round(g.r), ...(g.w > 0 ? { w: g.w } : {}) } : bad('Wpisz powtórzenia');
    else if (e.type === 'time') x = g.t > 0 ? { t: Math.round(g.t) } : bad('Wpisz czas');
    else if (e.type === 'dist') x = g.d > 0 ? { d: Math.round(g.d) } : bad('Wpisz dystans');
    else x = g.t > 0 ? { k: sheet.k, t: Math.round(g.t) } : bad('Wpisz czas');
    if (!x) return;
    x.at = (S.goals[e.id] && S.goals[e.id].at) || todayISO();
    S.goals[e.id] = x; save(); closeSheet(); render(); toast('Cel zapisany');
  },
  goalDel() {
    if (!confirm('Usunąć cel?')) return;
    delete S.goals[sheet.exId]; save(); closeSheet(); render();
  },
  eqSet(d) { S.dbn[sheet.exId] = +d.v; save(); renderSheet(); }, // v1.12.2: sztanga / hantel / 2 hantle

  // v1.10: bieg ze Stravy (przez Zdrowie i Skrót).
  hrun() { openSheet({ type: 'hrun' }); },
  hrunFetch() {
    sheet.fetched = true; renderSheet();
    location.href = 'shortcuts://run-shortcut?name=' + encodeURIComponent(RUN_SHORTCUT);
  },
  hrunPaste() {
    // readText od razu w obsłudze dotknięcia (wymóg iPhone'a); bez dostępu → pole do ręcznego wklejenia.
    if (!navigator.clipboard || !navigator.clipboard.readText) { sheet.manual = true; renderSheet(); return; }
    navigator.clipboard.readText().then(hrunLoad, () => { sheet.manual = true; renderSheet(); });
  },
  hrunManual() { const el = $('#hrun-txt'); hrunLoad(el ? el.value : ''); },
  hrunPick(d) {
    const r = sheet.runs && sheet.runs[+d.k];
    if (!r || runImported(r)) return;
    actionSheet(`${r.d ? fmtDist(r.d) : fmtTime(r.t)} · ${DF.day.format(r.start)}`, [
      { label: 'Bieg', run: () => importRun(r, 'outdoor-run') },
      { label: 'Bieżnia', run: () => importRun(r, 'treadmill') },
    ]);
  },

  // v1.15: Strava ze zrzutu ekranu (z karty Trening albo z treningu — wtedy do tego treningu).
  stravaPaste(d) {
    const wid = d && d.id;
    if (!navigator.clipboard || !navigator.clipboard.readText) { openSheet({ type: 'stravapaste', wid }); return; }
    navigator.clipboard.readText().then((t) => stravaLoad(t, wid), () => openSheet({ type: 'stravapaste', wid }));
  },
  stravaManual() { const el = $('#strava-txt'); stravaLoad(el ? el.value : '', sheet.wid); },
  stravaSave() { stravaSave(); },

  // v1.13: jedzenie z Fitatu (przez Zdrowie i Skrót).
  foodPaste() {
    if (!navigator.clipboard || !navigator.clipboard.readText) { openSheet({ type: 'foodpaste' }); return; }
    navigator.clipboard.readText().then(foodLoad, () => openSheet({ type: 'foodpaste' }));
  },
  foodManual() { const el = $('#food-txt'); foodLoad(el ? el.value : ''); },
  foodFormSave() { foodFormSave(); },
  foodMenu(d) {
    actionSheet(DF.dayY.format(dayT(d.d)), [
      { label: 'Popraw', run: () => openFoodForm({ ...foodDay(d.d), edit: true }) },
      { label: 'Usuń dzień', destructive: true, run: () => { S.food = S.food.filter((x) => x.d !== d.d); save(); render(); } },
    ]);
  },

  addBody() { openSheet({ type: 'body' }); const el = $('#bw-kg'); if (el) el.focus(); },
  bodySave() {
    const kg = num($('#bw-kg').value), d = $('#bw-date').value || todayISO();
    if (!(kg > 20 && kg < 400)) { toast('Wpisz wagę w kg'); return; }
    S.body = S.body.filter((x) => x.d !== d);
    S.body.push({ d, kg: Math.round(kg * 10) / 10 });
    S.body.sort((a, c) => a.d.localeCompare(c.d));
    save(); closeSheet(); render(); toast('Zapisano pomiar');
  },
  bodyMenu(d) {
    actionSheet(DF.dayY.format(dayT(d.d)), [{ label: 'Usuń pomiar', destructive: true, run: () => { S.body = S.body.filter((x) => x.d !== d.d); save(); render(); } }]);
  },

  addMeas() { openSheet({ type: 'meas' }); },
  openMeas(d) { push({ view: 'meas', k: d.k }); },
  measSide(d) { ui.metric['meas-' + d.k] = d.s; render(); },
  measSave() {
    const d = $('#ms-date').value || todayISO(), r = { d };
    for (const k of MEAS_KEYS) {
      const raw = $('#ms-' + k).value.trim();
      if (!raw) continue;
      const v = num(raw);
      if (!(v >= 10 && v <= 300)) { toast('Wpisz obwód w cm'); $('#ms-' + k).focus(); return; }
      r[k] = Math.round(v * 10) / 10;
    }
    const editing = sheet.d;
    if (Object.keys(r).length < 2 && !editing) { toast('Wpisz pomiar'); return; }
    // Edycja zastępuje wpis z tego dnia; nowy wpis dopisuje pola do wpisu z tej samej daty.
    const old = S.meas.find((x) => x.d === d);
    S.meas = S.meas.filter((x) => x.d !== d && x.d !== editing);
    const rec = editing ? r : Object.assign({}, old || {}, r);
    if (Object.keys(rec).length > 1) S.meas.push(rec);
    S.meas.sort((a, c) => a.d.localeCompare(c.d));
    save(); closeSheet(); render(); toast('Zapisano pomiary');
  },
  measMenu(d) {
    actionSheet(DF.dayY.format(dayT(d.d)), [
      { label: 'Edytuj pomiary z tego dnia', run: () => openSheet({ type: 'meas', d: d.d }) },
      { label: 'Usuń pomiary z tego dnia', destructive: true, run: () => { if (!confirm('Usunąć pomiary z tego dnia?')) return; S.meas = S.meas.filter((x) => x.d !== d.d); save(); render(); } },
    ]);
  },

  quickBackup,
  backup: doBackup,
  restore() { $('#file-input').click(); },
  reload() { location.reload(); },
};
// ---------- Zdarzenia ----------
document.addEventListener('click', (ev) => {
  const el = ev.target.closest('[data-a]');
  if (!el) { if (ev.target.classList && ev.target.classList.contains('overlay')) closeSheet(); return; }
  const fn = ACTIONS[el.dataset.a];
  if (fn) { ev.preventDefault(); fn(el.dataset, el); }
});

document.addEventListener('input', (ev) => {
  const el = ev.target, f = el.dataset && el.dataset.f;
  if (!f) return;
  if (f === 'voice' || f === 'pvoice') return; // obsługa w voice.js
  if (f === 'exq') { ui.exq = el.value; $('#ex-list').innerHTML = exList(); return; }
  if (f === 'pickq') { sheet.q = el.value; $('#pick-list').innerHTML = pickerList(); return; }
  if (f === 'pname' || f === 'dname') { // v1.12: nazwy planu i dni — zapis od razu, bez przerysowania (klawiatura zostaje)
    const p = planById(el.dataset.id);
    if (!p) return;
    if (f === 'pname') p.name = el.value.slice(0, 40);
    else if (p.days[+el.dataset.k]) p.days[+el.dataset.k].name = el.value.slice(0, 40);
    save(); return;
  }
  const w = curW();
  if (!w) return;
  if (f === 'wnote') { w.note = el.value; autosize(el); persist(); return; }
  const it = w.items[+el.dataset.i];
  if (!it) return;
  if (f === 'inote') { it.note = el.value; persist(); return; }
  const s = it.sets[+el.dataset.j];
  if (!s) return;
  if (f === 'snote') { s.n = el.value; persist(); return; }
  if (f === 't') s.t = parseTime(el.value);
  else if (f === 'rt') s.t = parseRunTime(el.value);
  else if (f === 'km') s.d = parseKm(el.value);
  else if (f === 'rir') { const v = num(el.value); s.rir = v == null ? null : Math.min(10, Math.max(0, Math.round(v))); persist(); return; } // v1.12
  else s[f] = num(el.value);
  if (f === 'r' && s.r != null) s.r = Math.round(s.r);
  persist();
  const type = itemType(it), row = el.closest('.srow');
  if (row) row.classList.toggle('is-pr', isSetPR(s, type, records(it.exId, type, w.start, w.id)));
  if (row && type === 'run' && row.nextElementSibling && row.nextElementSibling.classList.contains('pace-line')) row.nextElementSibling.textContent = paceText(s);
});

document.addEventListener('change', (ev) => {
  const el = ev.target;
  if (el.id === 'file-input') { const f = el.files[0]; el.value = ''; if (f) restoreFile(f); return; }
  const f = el.dataset && el.dataset.f;
  if (f === 't' || f === 'rt' || f === 'km') {
    const w = curW(), it = w && w.items[+el.dataset.i], s = it && it.sets[+el.dataset.j];
    if (s) el.value = f === 'km' ? kmIn(s.d) : fmtTime(s.t);
  }
});

document.addEventListener('keydown', (ev) => { if (ev.key === 'Escape' && sheet) closeSheet(); });
window.addEventListener('scroll', onScroll, { passive: true });

// Stoper aktywnego treningu.
function tick() {
  const el = $('#elapsed');
  if (!el) return;
  const st = +el.dataset.start;
  let t = `Start ${DF.time.format(st)} · ${fmtTime((Date.now() - st) / 1000)}`;
  if (S.active) {
    const x = wStats(S.active);
    if (x.sets) t += ` · ${x.sets} ${plural(x.sets, 'seria', 'serie', 'serii')}`;
    if (x.vol) t += ` · objętość ${fmt(x.vol, 0)} kg`; // v1.7.2: „20 kg” przy 10 kg × 2 myliło — to suma kg × powt.
  }
  if (el.textContent !== t) el.textContent = t;
}
setInterval(tick, 1000);

let toastT;
function toast(msg, btn) {
  const t = $('#toast');
  t.innerHTML = `<span>${esc(msg)}</span>` + (btn ? `<button data-a="${btn.a}">${esc(btn.label)}</button>` : '');
  t.classList.add('show');
  clearTimeout(toastT);
  toastT = setTimeout(() => t.classList.remove('show'), btn ? 10000 : 2600);
}

// ---------- Start ----------
if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  const hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.register('./sw.js').catch(() => {});
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (hadController) toast('Jest nowa wersja GREG Gym', { a: 'reload', label: 'Odśwież' });
  });
}
// Start po wczytaniu wszystkich skryptów (body.js i voice.js dokładają widoki i akcje).
document.addEventListener('DOMContentLoaded', () => { sortW(); render(); if (S.active && S.active.rest) restRun(); });
