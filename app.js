// GREG Gym — dziennik siłowy (PWA). Czysty JavaScript, bez bibliotek; dane w localStorage tego urządzenia.
// Po każdej zmianie plików aplikacji podbij VERSION (tu i w sw.js).
'use strict';

const VERSION = '1.11.0';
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
function blank() { return { format: 1, workouts: [], custom: [], body: [], meas: [], rest: {}, active: null, lastBackup: null }; }
function load() {
  try {
    const s = JSON.parse(localStorage.getItem(STORE_KEY));
    if (s && s.format === 1) { const o = Object.assign(blank(), s); o.custom = migrateGroups(o.custom); o.rest = cleanRest(o.rest); o.meas = cleanMeas(o.meas); return o; }
  } catch (e) { /* uszkodzone dane — start od zera, kopia ratuje */ }
  return blank();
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
  wr: { label: 'Ciężar × powtórzenia', cols: ['kg', 'Powt.'], f2: 'r' },
  bw: { label: 'Masa ciała', cols: ['+kg', 'Powt.'], f2: 'r' },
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
    const ok = reps.every((r) => r >= reps[0]);
    const at = top > 0 ? ` przy ${e.type === 'bw' ? '+' : ''}${kg(top)}` : '';
    if (!ok) return `Ostatnio${at}: ${reps.join(', ')} powt. — dziś ${top > 0 ? 'zostań przy tym ciężarze i dobij' : 'spróbuj wyrównać'} powtórzenia.`;
    const r = reps[0], all1 = reps.length > 1 ? 'we wszystkich seriach' : 'w serii';
    if (e.type === 'wr' && top > 0) {
      const inc = top >= 20 ? 2.5 : 2;
      return `Ostatnio ${kg(top)} × ${r} ${all1} — dziś spróbuj ${kg(top + inc)} × ${r} albo ${kg(top)} × ${r + 1}.`;
    }
    return `Ostatnio ${r} powt.${at} ${all1} — dziś spróbuj ${r + 1} powt.`;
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

function wTitle(w) {
  if (w.items.length === 1 && itemType(w.items[0]) === 'run') return exById(w.items[0].exId).name; // v1.10: sam bieg → „Bieg”, „Bieżnia”
  const g = [];
  for (const it of w.items) { const x = exById(it.exId).group; if (!g.includes(x)) g.push(x); }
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
function chart(pts, unit, hiLabel = 'Najlepiej', lowBetter = false) {
  if (pts.length < 2) return '<p class="muted center small" style="padding:18px 0">Za mało danych</p>';
  const W = 340, H = 170, L = 6, R = 6, T = 26, B = 22;
  const ys = pts.map((p) => p.v);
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
    <path d="${line}" fill="none" stroke="#0A84FF" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>
    ${dots}
    <text x="${L}" y="14" class="big">${hiLabel}: ${esc(fmtVal(max.v, unit))}</text>
    <text x="${W - R}" y="14" text-anchor="end">Ostatnio: ${esc(fmtVal(last.v, unit))}</text>
    <text x="${L}" y="${H - 5}">${DF.short.format(t0)}</text>
    <text x="${W - R}" y="${H - 5}" text-anchor="end">${DF.short.format(t1)}</text>
  </svg>`;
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
  for (let i = 0; i < lead; i++) cells += '<span class="cal-pad"></span>';
  for (let d = 1; d <= days; d++) {
    const iso = `${y}-${pad(mo + 1)}-${pad(d)}`, ws = byDay[iso] || [];
    if (ws.length) n += ws.length;
    const cls = ['cal-day', ws.length ? 'has' : '', iso === today ? 'today' : '', iso === ui.calD ? 'sel' : ''].filter(Boolean).join(' ');
    const label = `${DF_CAL.format(new Date(y, mo, d))}${ws.length ? `, ${ws.length} ${plural(ws.length, 'trening', 'treningi', 'treningów')}` : ''}${iso === today ? ', dziś' : ''}`;
    cells += `<button class="${cls}" data-a="calDay" data-d="${iso}" aria-label="${esc(label)}" aria-pressed="${iso === ui.calD}"><span class="n">${d}</span><span class="dot" aria-hidden="true"></span></button>`;
  }
  const now = new Date(), atNow = y === now.getFullYear() && mo === now.getMonth();
  const wd = ['pn', 'wt', 'śr', 'cz', 'pt', 'so', 'nd'].map((x) => `<span>${x}</span>`).join('');
  return `<div class="card cal">
    <div class="cal-head">
      <button class="cal-arrow" data-a="calNav" data-v="-1" aria-label="Poprzedni miesiąc"><svg viewBox="0 0 12 20" aria-hidden="true"><path d="M10 2 2 10l8 8"/></svg></button>
      <div class="cal-title"><div class="m">${esc(DF.month.format(first))}</div><div class="c">${n ? `${n} ${plural(n, 'trening', 'treningi', 'treningów')}` : 'bez treningów'}</div></div>
      <button class="cal-arrow" data-a="calNav" data-v="1" aria-label="Następny miesiąc"${atNow ? ' disabled' : ''}><svg viewBox="0 0 12 20" aria-hidden="true"><path d="M2 2l8 8-8 8"/></svg></button>
    </div>
    <div class="cal-wd" aria-hidden="true">${wd}</div>
    <div class="cal-grid">${cells}</div>
    ${atNow ? '' : '<button class="cal-today" data-a="calToday">Dziś</button>'}
  </div>`;
}
function calendarDay(byDay) {
  const ws = byDay[ui.calD] || [];
  const [y, m, d] = ui.calD.split('-').map(Number);
  let b = `<div class="section-h">${esc(DF.full.format(new Date(y, m - 1, d)))}</div>`;
  if (!ws.length) return b + '<div class="card muted cal-none">Bez treningu</div>';
  for (const w of ws) {
    const st = wStats(w), prs = (w.prs || []).length;
    b += `<div class="list cal-w"><button class="list-row" data-a="openW" data-id="${w.id}"><div class="grow"><div class="t">${esc(wTitle(w))}</div><div class="s">${DF.time.format(w.start)}–${DF.time.format(w.end)} · ${dur(w.end - w.start)} · ${st.sets} ${plural(st.sets, 'seria', 'serie', 'serii')}${prs ? ` · 🏆 ${prs}` : ''}</div></div>${CHEV}</button>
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
      const st = wStats(w), prs = (w.prs || []).length;
      b += `<button class="list-row" data-a="openW" data-id="${w.id}"><div class="grow"><div class="t">${esc(wTitle(w))}</div><div class="s">${esc(DF.day.format(w.start))} · ${dur(w.end - w.start)} · ${st.sets} ${plural(st.sets, 'seria', 'serie', 'serii')}${prs ? ` · 🏆 ${prs}` : ''}</div></div>${CHEV}</button>`;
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
    if (w.note) b += `<div class="card">${esc(w.note)}</div>`;
    b += `<div class="list">${w.items.map((it, i) => exBlock(w, it, i)).join('')}</div>`;
    const gv = groupVolume([w]);
    if (gv.length > 1) b += `<div class="section-h">Partie</div>${groupVolList(gv)}`;
    b += `<button class="btn btn-primary" data-a="repeat" data-id="${w.id}">Powtórz ten trening</button>`;
    b += `<button class="btn btn-gray" data-a="editW" data-id="${w.id}">Edytuj</button>`;
    b += `<button class="btn btn-danger" data-a="delW" data-id="${w.id}">Usuń trening</button>`;
    return { title: wTitle(w), large: true, body: b };
  },

  exercises() {
    const b = `<input class="search" type="search" data-f="exq" placeholder="Szukaj ćwiczenia" value="${esc(ui.exq)}" autocomplete="off" enterkeyhint="search"><div id="ex-list">${exList()}</div>`;
    return { title: 'Ćwiczenia', large: true, body: b, right: '<button class="nav-btn" data-a="newEx" aria-label="Nowe ćwiczenie"><svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg></button>' };
  },

  exercise(v) {
    const e = exById(v.id), type = e.type, rec = records(e.id, type), hist = exHistory(e.id);
    let b = `<p class="subtitle">${esc(e.group)} · ${esc(TYPES[type].label)}${e.custom ? ' · własne' : ''}</p>`;
    if (!hist.length) {
      b += '<div class="empty"><h3>Brak wyników</h3></div>';
    } else {
      b += `<div class="section-h">Rekordy</div><div class="kv">${REC[type].filter((d) => !(d[4] && d[4].includes('opt')) || rec[d[0]]).map(([k, label, , unit]) => `<div class="tile"><div class="k">${label}</div><div class="v">${rec[k] ? esc(fmtVal(rec[k].v, unit, rec[k].s, type)) : '—'}</div><div class="d">${rec[k] ? esc(DF.dayY.format(rec[k].t)) : '&nbsp;'}</div></div>`).join('')}</div>`;
      const defs = CHART[type], m = defs.find((d) => d[0] === ui.metric[e.id]) || defs[0];
      const seg = defs.length > 1 ? `<div class="seg" role="tablist">${defs.map((d) => `<button class="${d === m ? 'on' : ''}" role="tab" aria-selected="${d === m}" data-a="metric" data-id="${e.id}" data-k="${d[0]}">${d[1]}</button>`).join('')}</div>` : '';
      b += `<div class="section-h">Postęp</div><div class="card">${seg}${chart(series(e.id, m), m[4], 'Najlepiej', m[3] === 'min')}</div>`;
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
  b += '<button class="btn btn-tinted" data-a="hrun">Bieg ze Stravy</button>';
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

function editorView(w, mode) {
  let b = mode === 'active'
    ? `<div class="timer" id="elapsed" data-start="${w.start}"></div>${typeof voiceFieldHtml === 'function' ? voiceFieldHtml() : ''}` // v1.7: pole dyktowania nad listą ćwiczeń
    : `<p class="subtitle" style="margin-top:6px">${esc(DF.full.format(w.start))}</p>`;
  b += `<div class="card"><textarea class="note" data-f="wnote" rows="1" placeholder="Notatka">${esc(w.note || '')}</textarea></div>`;
  w.items.forEach((it, i) => { b += itemCard(w, it, i, mode); });
  if (mode === 'active') {
    b += '<button class="btn btn-tinted" data-a="addEx">＋ Dodaj ćwiczenie</button>';
    b += '<button class="btn btn-primary" data-a="finish">Zakończ trening</button><button class="btn btn-danger" data-a="cancelW">Anuluj trening</button>';
    return { title: 'Trening', large: true, body: b, right: '<button class="nav-btn bold" data-a="finish">Zakończ</button>' };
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
  const e = exById(it.exId), T = TYPES[e.type], run = e.type === 'run';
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
  return `<section class="excard${it.sup ? ' sup' : ''}">
    ${firstSup ? `<div class="sup-label">Superseria ${it.sup}</div>` : ''}
    <header><button class="ex-name" data-a="openEx" data-id="${e.id}">${esc(e.name)}</button>${restBtn}<button class="icon-btn" data-a="itemMenu" data-i="${i}" aria-label="Opcje ćwiczenia">⋯</button></header>
    ${hints}
    ${it.note != null ? `<input class="ex-note" data-f="inote" data-i="${i}" value="${esc(it.note)}" placeholder="Notatka" autocomplete="off">` : ''}
    <div class="sets${run ? ' run' : ''}"><div class="srow head"><span>Seria</span><span>Poprzednio</span><span>${T.cols[0]}</span><span>${T.cols[1]}</span><span>✓</span></div>${rows}</div>
    <button class="add-set" data-a="addSet" data-i="${i}">＋ Dodaj ${e.id === 'run-intervals' ? 'odcinek' : 'serię'}</button>
  </section>`;
}

const paceText = (s) => { const p = paceOf(s); return p ? `Tempo ${fmtPace(p)}` : ''; };
function setsText(sets, type) {
  let n = 0;
  const note = (s) => (s.n ? ` <span class="sn">(${esc(s.n)})</span>` : '');
  const txt = (s) => esc(type === 'run' ? setLong(s, type) : setShort(s, type));
  return sets.map((s) => (s.warm ? `<span class="w">R</span> ${txt(s)}` : `${++n}. ${txt(s)}`) + note(s)).join(' · ');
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
  const all = [...exMap().values()].filter((e) => !q || norm(e.name).includes(q) || norm(e.group).includes(q));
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
  const all = [...exMap().values()].filter((e) => !q || norm(e.name).includes(q) || norm(e.group).includes(q));
  if (!all.length) return `<div class="empty"><p>Nic nie znaleziono.</p></div>`;
  const row = (e) => `<button class="list-row" data-a="pickToggle" data-id="${e.id}" aria-pressed="${sel.has(e.id)}"><span class="check-mark">${sel.has(e.id) ? '✓' : ''}</span><div class="grow"><div class="t">${esc(e.name)}</div><div class="s">${esc(e.group)} · ${esc(TYPES[e.type].label)}</div></div></button>`;
  let b = '';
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

  picker: () => `<div class="sheet tall" role="dialog" aria-modal="true" aria-label="Dodaj ćwiczenia"><div class="grabber"></div>
    <div class="sheet-head"><button class="nav-btn" data-a="closeSheet" style="justify-self:start">Anuluj</button><h2>Dodaj ćwiczenia</h2><button class="nav-btn bold" id="pick-add" data-a="pickAdd" style="justify-self:end">${pickLabel()}</button></div>
    <input class="search" type="search" data-f="pickq" placeholder="Szukaj ćwiczenia" value="${esc(sheet.q)}" autocomplete="off" enterkeyhint="search">
    <div class="sheet-body"><div id="pick-list">${pickerList()}</div><button class="btn btn-tinted" data-a="newEx" data-from="picker">＋ Nowe ćwiczenie</button></div></div>`,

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

  summary: () => {
    const w = S.workouts.find((x) => x.id === sheet.id);
    if (!w) return '';
    const st = wStats(w), prs = (w.prs || []).map(prLabel);
    return `<div class="sheet" role="dialog" aria-modal="true" aria-label="Podsumowanie treningu"><div class="grabber"></div>
    <div class="summary-big" aria-hidden="true">${prs.length ? '🏆' : '💪'}</div>
    <h2 class="center" style="font-size:22px;margin-bottom:4px">Trening zapisany</h2>
    <p class="center muted" style="margin-bottom:14px">${esc(wTitle(w))} · ${dur(w.end - w.start)}</p>
    <div class="kv"><div class="tile"><div class="k">Serie robocze</div><div class="v">${st.sets}</div></div><div class="tile"><div class="k">${st.vol ? 'Objętość' : st.km ? 'Bieganie' : 'Ćwiczenia'}</div><div class="v">${st.vol ? fmt(st.vol, 0) + ' kg' : st.km ? fmt(st.km, 2) + ' km' : w.items.length}</div></div></div>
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
      return s;
    });
    dropped += it.sets.length - sets.length;
    if (!sets.length) continue;
    const out = { exId: it.exId, sets };
    if (it.sup) out.sup = it.sup;
    if (it.note && it.note.trim()) out.note = it.note.trim();
    items.push(out);
  }
  const res = { id: w.id, start: w.start, end: w.end, note: (w.note || '').trim(), items };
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
const backupJSON = () => JSON.stringify({ app: 'greg-gym', format: 1, version: VERSION, exportedAt: new Date().toISOString(), data: { workouts: S.workouts, custom: S.custom, body: S.body, meas: S.meas, rest: S.rest } }, null, 1);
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
  const runs = parseHealthRuns(txt);
  if (!runs) { toast('Brak danych w schowku'); return; }
  sheet.runs = runs; sheet.manual = false; renderSheet();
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
    save(); render(true);
    openSheet({ type: 'picker', sel: [], q: '' });
  },
  repeat(d) {
    if (S.active) { toast('Najpierw zakończ bieżący trening'); return; }
    const src = S.workouts.find((w) => w.id === d.id);
    if (!src) return;
    const w = { id: uid(), start: Date.now(), note: '', items: [] };
    w.items = src.items.map((it) => ({ exId: it.exId, sup: it.sup, note: null, sets: it.sets.map((s) => ({ w: null, warm: !!s.warm })) }));
    normSup(w);
    S.active = w; save();
    nav.tab = 'workout'; nav.stacks.workout = [];
    render(true);
  },
  addEx() { openSheet({ type: 'picker', sel: [], q: '' }); },
  pickToggle(d) {
    const k = sheet.sel.indexOf(d.id);
    if (k >= 0) sheet.sel.splice(k, 1); else sheet.sel.push(d.id);
    $('#pick-list').innerHTML = pickerList();
    $('#pick-add').textContent = pickLabel();
  },
  pickAdd() {
    if (!sheet.sel.length) { toast('Zaznacz ćwiczenia'); return; }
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
    actionSheet(exById(it.exId).name, [
      { label: s.warm ? 'Zmień na serię roboczą' : 'Zmień na rozgrzewkową', run: () => { s.warm = !s.warm; persist(); render(); } },
      note,
      { label: 'Usuń serię', destructive: true, run: () => { it.sets.splice(+d.j, 1); persist(); render(); } },
    ]);
  },
  itemMenu(d) {
    const w = curW(), i = +d.i, it = w.items[i], acts = [];
    const redraw = () => { persist(); render(); };
    acts.push(it.note != null
      ? { label: 'Usuń notatkę', run: () => { it.note = null; redraw(); } }
      : { label: 'Dodaj notatkę', run: () => { it.note = ''; redraw(); const el = document.querySelector(`.ex-note[data-i="${i}"]`); if (el) el.focus(); } });
    if (cur().view !== 'edit') acts.push({ label: `Przerwa po serii: ${restLabel(restSec(it.exId))}`, run: () => ACTIONS.restMenu({ i }) });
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
    if (!done.items.length) { alert('Trening musi mieć co najmniej jedną serię.'); return; }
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
    EXMAP = null; save(); back();
  },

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
  if (f === 'voice') return; // obsługa w voice.js
  if (f === 'exq') { ui.exq = el.value; $('#ex-list').innerHTML = exList(); return; }
  if (f === 'pickq') { sheet.q = el.value; $('#pick-list').innerHTML = pickerList(); return; }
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
