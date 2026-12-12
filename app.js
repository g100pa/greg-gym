// Siłka (dawniej GREG Gym) — dziennik siłowy (PWA). Czysty JavaScript, bez bibliotek; dane w localStorage tego urządzenia.
// Po każdej zmianie plików aplikacji podbij VERSION (tu i w sw.js).
'use strict';

const VERSION = '2.5.0';
const BUILD = 4; // ukryty numer wgrania — równy BUILD w sw.js (opis tam) // 2.0 zamknięta na 2.0.11 (Greg, 2026-12-11); 2.0.12+ = tylko poprawki błędów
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
// v2.0.18: pływanie — tempo na 100 m (w danych dalej s/km)
const fmtPace = (v, type) => (type === 'swim' ? `${fmtTime(Math.round(v / 10))}/100 m` : `${fmtTime(v)}/km`);
const RUNLIKE = { run: 1, swim: 1 }; // dystans + czas (bieg, pływanie)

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
const SHORTCUT_FILES = [ // v2.0.3: Profil → Skróty iPhone'a (pliki w src/shortcuts/)
  { k: 'shot', name: 'Zrzuty ze Stravy i Fitatu', sub: 'Ze zrzutu ekranu', ic: '<svg viewBox="0 0 24 24"><rect x="6" y="2.5" width="12" height="19" rx="3"/><path d="M9.5 5.5h5"/><path d="M9 12.5l2 2 4-4"/></svg>' },
  { k: 'copy', name: 'Kopia zapasowa', sub: 'Jednym stuknięciem', ic: '<svg viewBox="0 0 24 24"><path d="M12 3v11"/><path d="M8 10l4 4 4-4"/><path d="M5 15v3a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-3"/></svg>' },
];
// v2.0.3 (Greg: „jak ktoś ma już pliki wgrane, daj komunikat”): strona nie widzi Skrótów w telefonie, więc pamięta,
// co wie na pewno: S.sc[k] = { got: kiedy pobrany stąd, ok: kiedy zadziałał (przyszedł zrzut / poszła kopia do Skrótu) }.
// Zrzut liczy się też z danych sprzed 2.0.3: jedzenie albo trening ze Stravy mogły przyjść tylko przez Skrót.
function cleanSc(o) {
  const r = {};
  for (const k of ['shot', 'copy']) {
    const x = o && o[k], v = {};
    for (const f of ['got', 'ok']) if (x && Number.isFinite(x[f]) && x[f] > 0) v[f] = x[f];
    if (v.got || v.ok) r[k] = v;
  }
  return r;
}
function scMark(k, f) { (S.sc[k] = S.sc[k] || {})[f] = Date.now(); save(); }
function scState(k) {
  const x = S.sc[k] || {};
  if (x.ok) return { ok: true, t: x.ok };
  if (k === 'shot' && (S.food.length || S.workouts.some((w) => w.strava))) return { ok: true, t: 0 };
  return x.got ? { ok: false, t: x.got } : null;
}
const scUrl = (f) => `shortcuts/${encodeURIComponent(f.name)}.shortcut`;
const scLabel = (t) => t.replace(/ ([aiouwz]) /gi, ' $1\u00A0'); // „i” nie zostaje samo na końcu linii
const CHEV = '<svg class="chev" viewBox="0 0 8 13" aria-hidden="true"><path d="M1.5 1.5 6.5 6.5l-5 5"/></svg>';

// ---------- Dane ----------
function blank() { return { format: 1, workouts: [], custom: [], body: [], meas: [], food: [], rest: {}, plans: [], setup: {}, bars: {}, dbn: {}, stack: {}, goals: {}, weekGoal: 3, sc: {}, active: null, lastBackup: null }; }
// 2.4.0: nieczytelnego zapisu nie wolno nadpisać pustym — odkładam go pod osobny klucz i proponuję zapis do pliku.
let brokenRaw = null;
function load() {
  let raw = null;
  try {
    raw = localStorage.getItem(STORE_KEY);
    const s = JSON.parse(raw);
    if (s && s.format === 1) {
      const o = Object.assign(blank(), s);
      o.custom = migrateGroups(o.custom); o.rest = cleanRest(o.rest); o.meas = cleanMeas(o.meas); o.food = cleanFood(o.food);
      o.plans = cleanPlans(o.plans); o.setup = cleanSetup(o.setup); o.bars = cleanBars(o.bars); o.dbn = cleanDbn(o.dbn); o.stack = cleanStack(o.stack); o.goals = cleanGoals(o.goals); o.weekGoal = cleanWeekGoal(o.weekGoal); o.sc = cleanSc(o.sc);
      return o;
    }
  } catch (e) { /* uszkodzone dane — obsługa niżej */ }
  if (raw) {
    brokenRaw = raw;
    try { localStorage.setItem(STORE_KEY + '.broken', raw); } catch (e) { /* brak miejsca */ }
  }
  return blank();
}
function offerBroken() {
  if (!brokenRaw) return;
  ask('Nie udało się odczytać danych.\nZapisz je do pliku, potem przywróć ostatnią kopię (Profil)', 'Zapisz do pliku', () => {
    const file = new File([brokenRaw], `greg-gym-uszkodzone-${todayISO()}.json`, { type: 'application/json' });
    if (navigator.canShare && navigator.canShare({ files: [file] })) navigator.share({ files: [file] }).catch(() => {});
    else { const url = URL.createObjectURL(file), a = document.createElement('a'); a.href = url; a.download = file.name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 4000); }
  }, false);
}
const cleanWeekGoal = (v) => Math.min(7, Math.max(1, Math.round(+v) || 3)); // v2.0.1: cel tygodnia 1–7 dni z treningiem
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
function cleanStack(o) { // 2.4.0: skok sztabek w szafie dla ćwiczenia
  const out = {};
  if (o && typeof o === 'object') for (const [k, v] of Object.entries(o)) if (v === 2.5 || v === 5 || v === 10) out[k] = v;
  return out;
}
function cleanDbn(o) { // v1.12.2: sprzęt w kalkulatorze: 0 sztanga / talerze, 1 hantel, 2 hantle, 3 szafa
  const out = {};
  if (o && typeof o === 'object') for (const [k, v] of Object.entries(o)) if (v === 0 || v === 1 || v === 2 || v === 3 || v === 4) out[k] = v;
  return out;
}
// v1.16: cele — { exId: { w, r } kg × powt. | { r, w? } masa ciała | { t } s | { d } m | { k: 'b5k', t } bieg; at: dzień ustawienia }.
const GOAL_RUN = [['b1k', '1 km', 1000], ['b5k', '5 km', 5000], ['b10k', '10 km', 10000]];
const GOAL_SWIM = [['s100', '100 m', 100], ['s400', '400 m', 400], ['s1k', '1 km', 1000]]; // v2.0.18
const goalDists = (t) => (t === 'swim' ? GOAL_SWIM : GOAL_RUN);
// 2.3.0 (BUILD 10, Greg: „kilka celów na ćwiczenie”): S.goals[exId] = LISTA celów (każdy z własnym `i`); stary zapis (jeden obiekt) → lista z jednym celem.
const newGid = () => Math.random().toString(36).slice(2, 8);
function cleanGoals(o) {
  const out = {}, ok = (v, lo, hi) => Number.isFinite(v) && v >= lo && v <= hi;
  if (o && typeof o === 'object') for (const [id, arr] of Object.entries(o)) {
    const list = [], seen = new Set();
    for (const g of (Array.isArray(arr) ? arr : [arr]).slice(0, 12)) {
      const x = cleanGoal(g, ok);
      if (!x) continue;
      if (typeof g.i === 'string' && /^[a-z0-9]{1,10}$/.test(g.i) && !seen.has(g.i)) x.i = g.i; else x.i = newGid();
      seen.add(x.i); list.push(x);
    }
    if (list.length) out[String(id)] = list;
  }
  return out;
}
function cleanGoal(g, ok) {
  {
    if (!g || typeof g !== 'object') return null;
    const x = {};
    if (ok(g.w, 0, 1000)) x.w = g.w;
    if (ok(g.r, 1, 1000)) x.r = Math.round(g.r);
    if (ok(g.t, 1, 864e2)) x.t = Math.round(g.t);
    if (ok(g.d, 1, 1e6)) x.d = Math.round(g.d);
    if ([...GOAL_RUN, ...GOAL_SWIM].some((z) => z[0] === g.k)) x.k = g.k;
    if (!(x.r || x.t || x.d || x.w > 0)) return null;
    if (/^\d{4}-\d{2}-\d{2}$/.test(g.at)) x.at = g.at;
    return x;
  }
}
const goalsOf = (id) => S.goals[id] || [];
const allGoals = () => Object.entries(S.goals).filter(([id]) => exMap().has(id)).flatMap(([id, l]) => l.map((g) => ({ e: exById(id), g })));
// Ten sam „slot” = ten sam cel w innym zapisie: ciężar × te same powtórzenia, te same powtórzenia z masą ciała, ten sam dystans biegu/pływania.
function goalSameSlot(e, a, b) {
  if (e.type === 'wr' || e.type === 'bw') return (a.r || 1) === (b.r || 1) && (e.type === 'wr' || (a.w || 0) === (b.w || 0));
  if (e.type === 'run' || e.type === 'swim') return a.k === b.k;
  return false;
}
function goalSort(e, list) {
  const key = (g) => (e.type === 'wr' || e.type === 'bw' ? (g.r || 1) * 1e4 + (g.w || 0) : e.type === 'run' || e.type === 'swim' ? (goalDists(e.type).find((z) => z[0] === g.k) || [0, 0, 0])[2] : (g.t || g.d || 0));
  return list.sort((a, b) => key(a) - key(b));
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
    if (ok(x.g, 15000) && x.g > 0) r.g = Math.round(x.g); // v2.0.11: cel kcal z Fitatu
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
// 2.4.0: kiedy ostatnio coś się zmieniło w trwającym treningu — trening zostawiony otwarty nie trwa 20 godzin.
const itemsSig = () => (S.active ? JSON.stringify(S.active.items) : null);
let actSig = itemsSig();
const STALE_MS = 2 * 3600e3;
function save() {
  const sig = itemsSig();
  if (sig !== null && actSig !== null && sig !== actSig) S.active.last = Date.now();
  actSig = sig;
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
  // v2.0.18: pływanie — dystans w metrach (liczba < 10 = km), czas, tempo na 100 m
  swim: { label: 'Pływanie', cols: ['m', 'Czas'], f2: 't', in1: 'sm', in2: 'rt', fs: ['d', 't'] },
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
  if (RUNLIKE[type]) return s.d > 0 || s.t > 0; // sam dystans (np. bieżnia) albo sam czas też się liczy
  const v = s[TYPES[type].f2]; return v != null && v > 0;
}

function setShort(s, type) {
  const w = s.w ? fmt(s.w, 2) : '';
  switch (type) {
    case 'wr': return `${w || 0} × ${s.r}`;
    case 'bw': return s.w ? `${s.w > 0 ? '+' : ''}${w} × ${s.r}` : `${s.r} powt.`;
    case 'time': return fmtTime(s.t) + (s.w ? ` · ${w} kg` : '');
    case 'dist': return `${fmt(s.d, 0)} m` + (s.w ? ` · ${w} kg` : '');
    case 'run': case 'swim': return [s.d > 0 ? fmtDist(s.d) : '', s.t > 0 ? fmtTime(s.t) : ''].filter(Boolean).join(' · ');
    default: return '';
  }
}
function setLong(s, type) {
  if (type === 'wr') return `${fmt(s.w || 0, 2)} kg × ${s.r}`;
  if (type === 'bw' && s.w) return `${s.w > 0 ? '+' : ''}${fmt(s.w, 2)} kg × ${s.r}`;
  if (RUNLIKE[type]) { const p = paceOf(s); return setShort(s, type) + (p ? ` · ${fmtPace(p, type)}` : '') + (s.hr ? ` · ♥ ${s.hr}${s.hrx ? `/${s.hrx}` : ''}` : ''); }
  return setShort(s, type);
}

// Szacowany 1RM — wzór Epleya, dla serii do 12 powtórzeń.
const e1rm = (w, r) => (w > 0 && r > 0 && r <= 12 ? (r === 1 ? w : w * (1 + r / 30)) : null);
const wPos = (s) => (s.w > 0 ? s.w : null);
// 2.4.0 (Greg: „szacunkowy 1RM nie może być rekordem”): liczę go tylko na wykres, cele i regenerację — nie ma go w REC ani PRK.
const bestE1rm = (exId) => S.workouts.reduce((a, w) => w.items.reduce((b, x) => (x.exId !== exId ? b : x.sets.reduce((c, s) => (s.warm || !setValid(s, 'wr') ? c : Math.max(c, e1rm(s.w, s.r) || 0)), b)), a), 0) || null;
// v2.0.10: masa ciała z dociążeniem (pas, kamizelka) — szac. 1RM samego dociążenia: Epley z (waga ciała + dociążenie) minus waga ciała.
// Dzięki temu „12 powt. bez obciążenia” i „+10 kg × 8” są na jednej skali. Waga ciała z dnia treningu (Profil → Waga); bez wagi — brak.
function bwE1rm(s, t) {
  if (!(s.r > 0)) return null;
  const bw = lastKg(isoOf(t || Date.now()));
  if (!bw) return null;
  const v = e1rm(bw + (s.w || 0), s.r);
  return v == null ? null : v - bw;
}
const REC = {
  wr: [['maxw', 'Max ciężar', wPos, 'kg'], ['setvol', 'Najlepsza seria', (s) => (s.w > 0 ? s.w * s.r : null), 'set'], ['maxr', 'Najwięcej powt.', (s) => s.r, 'set']],
  bw: [['maxr', 'Najwięcej powt.', (s) => s.r, 'reps'], ['maxw', 'Max dociążenie', wPos, 'kg', 'opt']],
  time: [['maxt', 'Najdłużej', (s) => s.t, 'time'], ['maxw', 'Max ciężar', wPos, 'kg', 'opt']], // v2.0.22: deska bez ciężaru — bez pustego kafelka „—”
  dist: [['maxd', 'Najdalej', (s) => s.d, 'm'], ['maxw', 'Max ciężar', wPos, 'kg', 'opt']],
  // Bieg: 5. pole — 'lo' = mniej znaczy lepiej (czas, tempo), 'opt' = kafelek tylko, gdy jest wynik.
  // Najlepsze 1/5/10 km — z biegów co najmniej tej długości, czas przeliczony z tempa całego biegu.
  run: [['maxd', 'Najdalej', (s) => s.d || null, 'dist'], ['maxt', 'Najdłużej', (s) => s.t || null, 'time'],
    ['pace', 'Najszybsze tempo', (s) => (s.d >= 400 ? paceOf(s) : null), 'pace', 'lo'],
    ['b1k', 'Najlepszy 1 km', (s) => bestKm(s, 1000), 'time', 'lo opt'], ['b5k', 'Najlepsze 5 km', (s) => bestKm(s, 5000), 'time', 'lo opt'],
    ['b10k', 'Najlepsze 10 km', (s) => bestKm(s, 10000), 'time', 'lo opt']],
  swim: [['maxd', 'Najdalej', (s) => s.d || null, 'dist'], ['maxt', 'Najdłużej', (s) => s.t || null, 'time'],
    ['pace', 'Najszybsze tempo', (s) => (s.d >= 100 ? paceOf(s) : null), 'pace100', 'lo'],
    ['s100', 'Najlepsze 100 m', (s) => bestKm(s, 100), 'time', 'lo opt'], ['s400', 'Najlepsze 400 m', (s) => bestKm(s, 400), 'time', 'lo opt'],
    ['s1k', 'Najlepszy 1 km', (s) => bestKm(s, 1000), 'time', 'lo opt']],
};
function bestKm(s, m) { return s.d >= m && s.t > 0 ? s.t * (m / s.d) : null; }
const isLo = (def) => !!(def && def[4] && def[4].includes('lo'));
const better = (def, v, old) => (isLo(def) ? v < old - 1e-9 : v > old + 1e-9);
const PRK = { wr: ['maxw'], bw: ['maxr', 'maxw'], time: ['maxt'], dist: ['maxd'], run: ['maxd', 'pace', 'b5k', 'b10k'], swim: ['maxd', 'pace', 's400', 's1k'] };
const CHART = {
  wr: [['maxw', 'Max ciężar', wPos, 'max', 'kg'], ['vol', 'Objętość', (s) => (s.w || 0) * s.r, 'sum', 'kg'], ['e1rm', 'Szac. 1RM', (s) => e1rm(s.w, s.r), 'max', 'kg']],
  bw: [['maxr', 'Powtórzenia', (s) => s.r, 'max', 'reps'], ['maxw', 'Dociążenie', wPos, 'max', 'kg'], ['e1rm', 'Szac. 1RM', bwE1rm, 'max', 'kgp']], // v2.0.10
  time: [['maxt', 'Najdłużej', (s) => s.t, 'max', 'time']],
  dist: [['maxd', 'Najdalej', (s) => s.d, 'max', 'm']],
  run: [['pace', 'Tempo', (s) => (s.d >= 400 ? paceOf(s) : null), 'min', 'pace'], ['maxd', 'Najdalej', (s) => s.d || null, 'max', 'dist'],
    ['km', 'Suma km', (s) => s.d || null, 'sum', 'dist']],
  swim: [['pace', 'Tempo', (s) => (s.d >= 100 ? paceOf(s) : null), 'min', 'pace100'], ['maxd', 'Najdalej', (s) => s.d || null, 'max', 'dist'],
    ['km', 'Suma', (s) => s.d || null, 'sum', 'dist']],
};
function fmtVal(v, unit, s, type) {
  if (v == null) return '—';
  switch (unit) {
    case 'kg': return `${fmt(v, 1)} kg`;
    case 'kgp': return `${v >= 0 ? '+' : '−'}${fmt(Math.abs(v), 1)} kg`; // v2.0.10: dociążenie
    case 'cm': return `${fmt(v, 1)} cm`;
    case 'reps': return fmt(v, 0);
    case 'time': return fmtTime(v);
    case 'm': return `${fmt(v, 0)} m`;
    case 'dist': return fmtDist(v);
    case 'pace': return fmtPace(v);
    case 'pace100': return fmtPace(v, 'swim');
    case 'set': return s ? setLong(s, type) : fmt(v, 0);
    default: return String(v);
  }
}

function accRec(out, sets, type, t) {
  for (const s of sets) {
    if (s.warm || !setValid(s, type)) continue;
    for (const def of REC[type]) {
      const k = def[0], v = def[2](s, t);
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
// 2.4.0 (Greg: „puchar tylko dla największego wyniku”). Ćwiczenia na powtórzenia: rekord = seria, której żadna inna
// (z historii ani z tego treningu) nie dorównuje JEDNOCZEŚNIE ciężarem i liczbą powtórzeń — 100 × 4 i 200 × 1 to dwa rekordy,
// 120 × 1 i 150 × 1 po drodze już nie. Czas, dystans, bieg, pływanie: tylko najlepsza seria treningu.
const BYREPS = { wr: 1, bw: 1 };
const kgOf = (s) => s.w || 0;
const covers = (a, b) => kgOf(a) >= kgOf(b) && a.r >= b.r;
const working = (s, type) => !s.warm && setValid(s, type) && (type !== 'wr' || s.w > 0);
const exSets = (w, exId) => w.items.filter((x) => x.exId === exId).flatMap((x) => x.sets);
function pastSets(exId, type, before, excludeId) {
  const out = [];
  for (const w of S.workouts) {
    if (w.id === excludeId || w.start >= before) continue;
    for (const s of exSets(w, exId)) if (working(s, type)) out.push(s);
  }
  return out;
}
function prSets(sets, type, past) {
  const out = new Set();
  if (!past.length) return out; // pierwszy raz — to jeszcze nie rekord
  const now = sets.filter((s) => working(s, type));
  if (BYREPS[type]) {
    now.forEach((s, i) => { if (!past.some((p) => covers(p, s)) && !now.some((o, k) => k !== i && covers(o, s) && (k < i || !covers(s, o)))) out.add(s); });
    return out;
  }
  const prior = accRec({}, past, type), cur = accRec({}, now, type);
  for (const k of PRK[type]) if (prior[k] && cur[k] && better(REC[type].find((x) => x[0] === k), cur[k].v, prior[k].v)) out.add(cur[k].s);
  return out;
}
// Puchary w otwartym treningu: liczą się tylko serie z ✓ (w edycji zapisanego treningu — wszystkie).
function workoutPRs(w, exId, type, active) {
  return prSets(exSets(w, exId).filter((s) => !active || s.done), type, pastSets(exId, type, w.start, w.id));
}
function markPRs(w, exId, type, active) {
  const set = workoutPRs(w, exId, type, active);
  w.items.forEach((x, i) => { if (x.exId === exId) x.sets.forEach((s, j) => { const row = document.querySelector(`.srow[data-i="${i}"][data-j="${j}"]`); if (row) row.classList.toggle('is-pr', set.has(s)); }); });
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
    const head = new Set();
    for (const k of PRK[type]) if (cur[k] && prior[k] && better(REC[type].find((x) => x[0] === k), cur[k].v, prior[k].v)) { out.push({ exId: it.exId, k, v: cur[k].v, old: prior[k].v }); head.add(cur[k].s); }
    if (!BYREPS[type]) continue;
    const past = pastSets(it.exId, type, w.start, w.id); // 2.4.0: rekordy „na N powtórzeń” — te same serie, które dostały puchar
    for (const s of prSets(exSets(w, it.exId), type, past)) {
      if (head.has(s)) continue;
      const old = past.reduce((a, p) => (p.r >= s.r && (a == null || kgOf(p) > a) ? kgOf(p) : a), null);
      out.push({ exId: it.exId, k: 'rep:' + s.r, v: kgOf(s), old });
    }
  }
  return out;
}
const recomputeAllPRs = () => { for (const w of S.workouts) w.prs = computePRs(w); };
function prLabel(p) {
  if (String(p.k).startsWith('rep:')) {
    const e2 = exById(p.exId), kg = (x) => (e2.type !== 'bw' ? `${fmt(x, 2)} kg` : x ? `${x > 0 ? '+' : ''}${fmt(x, 2)} kg` : 'bez obciążenia');
    return { name: e2.name, what: `Na ${p.k.slice(4)} powt.`, v: kg(p.v), old: p.old == null ? '' : kg(p.old) };
  }
  const e = exById(p.exId), d = REC[e.type].find((x) => x[0] === p.k) || Object.values(REC).flat().find((x) => x[0] === p.k); // v2.1.2: nigdy surowy klucz („maxw”) na ekranie
  const unit = d ? (d[3] === 'set' ? 'reps' : d[3]) : 'kg';
  return { name: e.name, what: d ? d[1] : 'Rekord', v: fmtVal(p.v, unit), old: fmtVal(p.old, unit) };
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
// v2.0.19 (Greg: „zrównoważony system progresji dla każdego ćwiczenia”) — podwójna progresja:
// najpierw powtórzenia do góry zakresu, potem mały skok ciężaru (ok. 2,5%, w krokach sprzętu) i powrót do dołu zakresu.
// Zakres: z planu, inaczej wielostawowe 6–10, izolowane 10–15 (masa ciała: 6–12 / 12–20); gdy ktoś robi mniej powt. — zakres od jego wyniku.
// RIR: ≤ 1 przy górze zakresu → ciężar zostaje (powtórka); ≥ 4 → skok ciężaru już od środka zakresu.
function gearOf(e) {
  const m = gearMode(e.id);
  if (m === 'plates' || m === 'smith' || m === 'stack') return 'mach';
  if (m === 'kb') return 'kb';
  if (m === 'sleeve') return 'bar';
  if (dbOf(e.id)) return 'db';
  if (m === 'bar') return 'bar';
  const n = e.name.toLowerCase();
  if (/hantl|hantel|kettlebell/.test(n)) return 'db';
  if (/maszyn|wyciąg|lin[ekay]|suwnic|smith|wypych|prasa|modlitewnik/.test(n)) return 'mach';
  if (/sztang|gryf|martwy|przysiad|zarzut|landmine|wiosłowanie t/.test(n)) return 'bar';
  return 'other';
}
const GEAR_STEPS = { kb: [2, 4], db: [1, 2, 2.5, 5], bar: [2.5, 5, 10], mach: [2.5, 5, 10], other: [1, 2.5, 5] };
function balancedInc(e, top) {
  const st = e.type === 'bw' ? [2.5, 5] : GEAR_STEPS[gearOf(e)], want = top * 0.025;
  return st.find((x) => x >= want * 0.8) || st[st.length - 1];
}
function repRange(e, it, r0) {
  if (it.lo && it.hi) return [it.lo, it.hi];
  const comp = !!e.sec, [lo, hi] = e.type === 'bw' ? (comp ? [6, 12] : [12, 20]) : comp ? [6, 10] : [10, 15];
  return r0 < lo ? [Math.max(1, r0), Math.max(1, r0) + 3] : [lo, hi]; // np. siła 5 × 5 → zakres 5–8
}
let hintT = null; // v2.0.23: liczby z ostatniej podpowiedzi — stuknięcie wpisuje je do pustych serii
function balancedHint(e, it, sets) {
  const top = Math.max(...sets.map((s) => s.w || 0)), ts = sets.filter((s) => (s.w || 0) === top);
  const reps = ts.map((s) => s.r), lowR = Math.min(...reps);
  const rirs = ts.map((s) => s.rir).filter((v) => v != null), rir = rirs.length ? Math.min(...rirs) : null, rirT = rir != null ? ` (RIR ${rir})` : '';
  const bw = e.type === 'bw', sg = bw ? '+' : '', kg = (v) => `${sg}${fmt(v, 2)} kg`;
  const [lo, hi] = repRange(e, it, reps[0]);
  const was = top > 0 ? `${kg(top)} × ${reps.join(', ')}` : `${reps.join(', ')} powt.`;
  const head = `Ostatnio ${was}${rirT}`;
  if (lowR < lo) { hintT = { w: top > 0 ? top : null, r: lo }; return `${head} — dziś ${top > 0 ? `${kg(top)} × ${lo}` : `${lo} powt.`} w każdej serii`; }
  const atTop = lowR >= hi, early = rir != null && rir >= 4 && lowR >= Math.round((lo + hi) / 2);
  if (atTop && rir != null && rir <= 1) hintT = { w: top > 0 ? top : null, r: hi };
  if (atTop && rir != null && rir <= 1) return `${head} — bez zapasu: dziś znów ${top > 0 ? kg(top) + ' × ' + hi : hi + ' powt.'}`;
  if ((atTop || early) && top > 0 && gearMode(e.id) === 'kb') { // 2.4.0: kettle mają stałe rozmiary — następna albo więcej powtórzeń
    const nx = KB_SIZES.find((x) => x > top + 1e-9);
    hintT = nx ? { w: nx, r: lo } : { w: top, r: lowR + 1 };
    return nx ? `${head} — ${atTop ? `góra zakresu ${lo}–${hi}` : 'duży zapas'}: dziś ${kg(nx)} × ${lo}` : `${head} — najcięższa kettla: dziś ${kg(top)} × ${lowR + 1}`;
  }
  if ((atTop || early) && top >= dbCap(e.id)) { // 2.4.0: cięższych hantli nie ma — rośnie liczba powtórzeń
    hintT = { w: DB_MAX, r: lowR + 1 };
    return `${head} — najcięższe hantle: dziś ${kg(DB_MAX)} × ${lowR + 1}`;
  }
  if (atTop || early) {
    if (bw && top <= 0) hintT = /podciąg|poręcz|dipy/i.test(e.name) ? { w: 2.5, r: lo } : { w: null, r: lowR + 1 };
    if (bw && top <= 0) return /podciąg|poręcz|dipy/i.test(e.name) ? `${head} — góra zakresu ${lo}–${hi}: dziś +2,5 kg × ${lo}`
      : `${head} — góra zakresu ${lo}–${hi}: dziś ${lowR + 1} powt. albo trudniejsza wersja`; // pompki, brzuch — bez pasa
    const inc = Math.min(balancedInc(e, top), dbCap(e.id) - top);
    hintT = { w: top + inc, r: lo };
    return `${head} — ${atTop ? `góra zakresu ${lo}–${hi}` : 'duży zapas'}: dziś ${kg(top + inc)} × ${lo}`;
  }
  hintT = { w: top > 0 ? top : null, r: Math.min(hi, lowR + 1) };
  return `${head} — dziś ${top > 0 ? `${kg(top)} × ${Math.min(hi, lowR + 1)}` : `${Math.min(hi, lowR + 1)} powt.`}`; // v2.0.22: bez „(do 10, potem więcej kg)” — zakres stoi obok nazwy, tekst łamał się na 2 linie
}
function progressHint(it, w) {
  hintT = null;
  const e = exById(it.exId), last = lastSession(it.exId, w);
  if (!last) return '';
  const all = last.items.filter((x) => x.exId === it.exId).flatMap((x) => x.sets);
  const sets = all.filter((s) => !s.warm && setValid(s, e.type));
  if (!sets.length) return '';
  const days = Math.round((startOfDay(w.start) - startOfDay(last.start)) / 864e5);
  if (RUNLIKE[e.type]) return runHint(sets, days, e.type);
  const top = Math.max(...sets.map((s) => s.w || 0));
  const kg = (v) => `${fmt(v, 2)} kg`;
  if (days > BREAK_DAYS) {
    const head = `Przerwa ${days} dni`;
    if (top > 0) {
      const lo = roundKg(top * 0.9, top);
      let hi = roundKg(top * 0.95, top);
      if (hi >= top) hi = lo;
      hintT = { w: hi, r: Math.min(...sets.filter((s) => (s.w || 0) === top).map((s) => s.r)) || null };
      const range = lo === hi ? `ok. ${kg(lo)}` : `${fmt(lo, 2)}–${kg(hi)}`;
      return `${head} — dziś ${range}, 5–10% lżej`;
    }
    return `${head} — dziś jak ostatnio albo trochę lżej`;
  }
  if (e.type === 'wr' || e.type === 'bw') return balancedHint(e, it, sets);
  if (e.type === 'time') { // v2.0.19: ok. +5% (min. 5 s)
    const best = Math.max(...sets.map((s) => s.t)), add = Math.max(5, Math.round(best * 0.05 / 5) * 5);
    hintT = { t: best + add };
    return `Ostatnio najdłużej ${fmtTime(best)} — dziś ${fmtTime(best + add)}`;
  }
  if (e.type === 'dist') { // v2.0.19: ok. +5% dystansu (wioślarz, spacer farmera)
    const best = Math.max(...sets.map((s) => s.d)), add = Math.max(10, Math.round(best * 0.05 / 10) * 10);
    hintT = { d: best + add };
    return `Ostatnio najdalej ${fmt(best, 0)} m — dziś ${fmt(best + add, 0)} m`;
  }
  return '';
}
// Bieg (v1.8): jeden bieg → „ten sam dystans szybciej albo ok. 10% dalej”; kilka odcinków (interwały) → średnia odcinka.
function runHint(sets, days, type = 'run') {
  let last;
  if (sets.length > 1) {
    const n = sets.length, dd = sets.filter((s) => s.d > 0), tt = sets.filter((s) => s.t > 0);
    const avgD = dd.length ? dd.reduce((a, s) => a + s.d, 0) / dd.length : 0;
    const avgT = tt.length ? tt.reduce((a, s) => a + s.t, 0) / tt.length : 0;
    last = `${n} × ${avgD ? fmtDist(Math.round(avgD / 10) * 10) : fmtTime(avgT)}${avgD && avgT ? `, średnio ${fmtTime(avgT)} (${fmtPace(avgT / (avgD / 1000), type)})` : ''}`;
    if (days > BREAK_DAYS) return `Przerwa ${days} dni — dziś spokojniej: mniej odcinków albo wolniej`;
    return `Ostatnio ${last} — dziś tyle samo odcinków 1–2 s szybciej albo jeden więcej`;
  }
  last = setLong(sets[0], type);
  if (days > BREAK_DAYS) return `Przerwa ${days} dni — dziś spokojniej: krócej albo wolniej`;
  return `Ostatnio ${last} — dziś ten sam dystans szybciej albo ok. 10% dalej`;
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
        const v = fn(s, w.start);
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
    case 'run': case 'swim': { const L = goalDists(e.type), z = L.find((x) => x[0] === g.k) || L[1]; return { k: z[0], fn: (s) => bestKm(s, z[2]), target: g.t, lo: true }; }
  }
  return null;
}
function goalLabel(e, g) {
  switch (e.type) {
    case 'wr': return `${fmt(g.w, 2)} kg × ${g.r || 1}`;
    case 'bw': return `${g.r} powt.${g.w > 0 ? ` +${fmt(g.w, 2)} kg` : ''}`;
    case 'time': return fmtTime(g.t);
    case 'dist': return fmtDist(g.d);
    case 'run': case 'swim': { const L = goalDists(e.type), z = L.find((x) => x[0] === g.k) || L[1]; return `${z[1]} w ${fmtTime(g.t)}`; }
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
    case 'run': case 'swim': { const v = goalMetric(e, g).fn(s); return v != null && v <= g.t + 1e-9; }
  }
  return false;
}
// 2.4.0 (Greg): cel osiągnięty świętuję od razu po ✓ — raz na trening (w.cheered), tylko za pierwszym razem w historii.
function cheerGoals(w, delay) {
  if (!w || w !== S.active) return false;
  const hit = allGoals().filter(({ e, g }) => !(w.cheered || []).includes(e.id + ':' + g.i)
    && w.items.some((it) => it.exId === e.id && it.sets.some((s) => s.done && goalMet(e, g, s))) && !goalDoneW(e, g));
  if (!hit.length) return false;
  w.cheered = [...(w.cheered || []), ...hit.map(({ e, g }) => e.id + ':' + g.i)];
  save();
  setTimeout(() => showCheer(hit), delay);
  return true;
}
function showCheer(hit) {
  const old = document.querySelector('.cheer'); if (old) old.remove();
  const el = document.createElement('button');
  el.type = 'button'; el.className = 'cheer';
  el.innerHTML = `<span class="cheer-card" role="status">
    <svg class="cheer-ring" viewBox="0 0 120 120" aria-hidden="true"><circle class="track" cx="60" cy="60" r="50"/><circle class="run" cx="60" cy="60" r="50" pathLength="1" transform="rotate(-90 60 60)"/><path class="ok" d="M38 61l15 15 30-32" pathLength="1"/></svg>
    <span class="cheer-t">Cel osiągnięty</span>
    ${hit.map(({ e, g }) => `<span class="cheer-s"><b>${esc(goalLabel(e, g))}</b>${esc(e.name)}</span>`).join('')}
  </span>`;
  document.body.appendChild(el);
  const close = () => { if (el.classList.contains('out')) return; el.classList.add('out'); setTimeout(() => el.remove(), 260); };
  el.addEventListener('click', close);
  setTimeout(close, 5000);
  setTimeout(() => burst(() => {
    const ring = el.isConnected && !el.classList.contains('out') && el.querySelector('.cheer-ring');
    if (!ring) return null;
    const r = ring.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }, { n: 72, speed: 9, from: 62, life: 800 }), 700);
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
  return swRow('goal', `data-id="${e.id}" data-gid="${g.i}"`, `<button class="list-row vrow" ${attrs}><div class="grow"><div class="t">${title}</div><div class="s">${esc((sub ? sub + ' · ' : '') + goalStatus(gi))}</div><div class="vbar${gi.done ? ' ok' : ''}" aria-hidden="true"><i style="width:${Math.max(4, w)}%"></i></div></div>${CHEV}</button>`);
}
// Karta Trening: cele (nieosiągnięte najpierw, potem wg postępu) + „Nowy cel”.
function goalsSection() {
  // 2.3.0 (BUILD 11, Greg: „cele dla ćwiczenia grupuj”): jedna grupa na ćwiczenie — nazwa, pod nią jej cele (kolejność jak na ekranie ćwiczenia).
  // Grupy: z nieosiągniętym celem najpierw (najbliższy celu na górze), potem same osiągnięte.
  const groups = [...new Set(allGoals().map(({ e }) => e.id))].map((id) => {
    const e = exById(id), items = goalSort(e, goalsOf(id).slice()).map((g) => ({ g, gi: goalInfo(e, g) })), open = items.filter((x) => !x.gi.done);
    return { e, items, open: open.length, pct: open.length ? Math.max(...open.map((x) => x.gi.pct)) : 0 };
  }).sort((a, b) => (!a.open - !b.open) || b.pct - a.pct);
  const list = groups.map(({ e, items }) => `<div class="goal-group"><button class="gg-h" data-a="openEx" data-id="${e.id}"><span>${esc(e.name)}</span>${CHEV}</button><div class="list">${items.map(({ g }) => goalRow(e, g, `data-a="openEx" data-id="${e.id}"`, esc(goalLabel(e, g)))).join('')}</div></div>`).join('');
  return `<div class="section-h">Cele</div>${list}<button class="btn btn-tinted" data-a="goalNew">＋ Nowy cel</button>`;
}

function wTitle(w) {
  if (!w.items.length && w.strava) return w.strava.title || 'Trening'; // v1.15: sam trening ze Stravy
  if (w.items.length === 1 && RUNLIKE[itemType(w.items[0])]) return exById(w.items[0].exId).name; // v1.10: sam bieg → „Bieg”, „Bieżnia”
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
      if (RUNLIKE[t] && s.d > 0) km += s.d / 1000;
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
// v2.1: gładka krzywa monotoniczna (Fritsch–Carlson) — nie wychodzi ponad ani pod prawdziwe wyniki.
function smoothPath(xy) {
  const P = (p) => `${n1(p[0])},${n1(p[1])}`;
  if (xy.length < 3) return xy.map((p, i) => `${i ? 'L' : 'M'}${P(p)}`).join('');
  const n = xy.length, d = [], m = [];
  for (let i = 0; i < n - 1; i++) d.push((xy[i + 1][1] - xy[i][1]) / Math.max(xy[i + 1][0] - xy[i][0], 0.01));
  m[0] = d[0]; m[n - 1] = d[n - 2];
  for (let i = 1; i < n - 1; i++) m[i] = d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2;
  for (let i = 0; i < n - 1; i++) {
    if (d[i] === 0) { m[i] = 0; m[i + 1] = 0; continue; }
    const a = m[i] / d[i], c = m[i + 1] / d[i], s = a * a + c * c;
    if (s > 9) { const k = 3 / Math.sqrt(s); m[i] = k * a * d[i]; m[i + 1] = k * c * d[i]; }
  }
  let p = `M${P(xy[0])}`;
  for (let i = 0; i < n - 1; i++) {
    const h = (xy[i + 1][0] - xy[i][0]) / 3;
    p += `C${P([xy[i][0] + h, xy[i][1] + m[i] * h])} ${P([xy[i + 1][0] - h, xy[i + 1][1] - m[i + 1] * h])} ${P(xy[i + 1])}`;
  }
  return p;
}
function chart(pts, unit, hiLabel = 'Najlepiej', lowBetter = false, goal = null, o = {}) {
  if (pts.length < 2) return emptyChart();
  const W = 340, H = 170, L = 6, R = 6, T = goal != null ? 36 : 26, B = 22; // v1.16: z celem więcej miejsca pod napisami
  const ys = pts.map((p) => p.v).concat(goal != null ? [goal] : []); // v1.16: linia celu mieści się na wykresie
  let lo = Math.min(...ys), hi = Math.max(...ys);
  if (hi - lo < 1e-9) { lo -= 1; hi += 1; }
  const pd = (hi - lo) * 0.12; lo -= pd; hi += pd;
  const t0 = pts[0].t, t1 = pts[pts.length - 1].t, span = t1 - t0 || 1;
  const X = (t) => (L + ((t - t0) / span) * (W - L - R)).toFixed(1);
  // Tempo: mniej = lepiej, więc oś odwrócona — linia w górę zawsze oznacza postęp.
  const Y = (v) => (T + (lowBetter ? (v - lo) / (hi - lo) : 1 - (v - lo) / (hi - lo)) * (H - T - B)).toFixed(1);
  const line = smoothPath(pts.map((p) => [+X(p.t), +Y(p.v)]));
  const area = `${line}L${X(t1)},${H - B}L${X(t0)},${H - B}Z`;
  const max = pts.reduce((a, b) => (lowBetter ? b.v < a.v : b.v > a.v) ? b : a);
  const last = pts[pts.length - 1];
  // v2.1: kropki puste, rekord złoty, ostatni wynik pełny z poświatą
  const fx = (p) => ((+X(p.t) - L) / (W - L - R)).toFixed(2); // v2.0.2: kropki pojawiają się, gdy dojdzie do nich linia
  const neu = !!o.neutral, mn = pts.reduce((a, b) => (b.v < a.v ? b : a)); // v2.0.8: waga i obwody — najwięcej to nie rekord (bez złota)
  const dots = pts.length <= 40 ? pts.slice(0, -1).filter((p) => neu || p !== max).map((p) => `<circle cx="${X(p.t)}" cy="${Y(p.v)}" r="2.6" fill="#1C1C1E" stroke="#B5F23D" stroke-width="1.6" class="dt" style="--x:${fx(p)}"/>`).join('') : '';
  const best = !neu && max !== last ? `<circle cx="${X(max.t)}" cy="${Y(max.v)}" r="4.2" fill="#FFD60A" stroke="#1C1C1E" stroke-width="2" class="dt" style="--x:${fx(max)}"/>` : '';
  const lc = !neu && max === last ? '#FFD60A' : '#D4FF3B';
  const end = `<circle cx="${X(last.t)}" cy="${Y(last.v)}" r="10" fill="${lc}" opacity=".18" class="halo"/><circle cx="${X(last.t)}" cy="${Y(last.v)}" r="4.6" fill="${lc}" stroke="#1C1C1E" stroke-width="2" class="dt" style="--x:1"/>`;
  let grid = '';
  for (let k = 0; k < 3; k++) { const gy = n1(T + ((H - T - B) * k) / 3); grid += `<line x1="${L}" x2="${W - R}" y1="${gy}" y2="${gy}" stroke="rgba(84,84,88,.32)" stroke-dasharray="2 4"/>`; }
  const gid = 'g' + uid();
  // v2.0.2: palcem po wykresie — punkty do dymka (x, y, wynik, data)
  const sc = scData(pts.map((p) => [+X(p.t), +Y(p.v), o.tip ? o.tip(p.v) : unit === 'reps' ? `${fmt(p.v, 0)} powt.` : fmtVal(p.v, unit), o.week ? `tydz. ${scDate(p.t)}` : scDate(p.t)]), T, H - B);
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" ${sc} role="img" aria-label="Wykres: ${hiLabel.toLowerCase()} ${esc(fmtVal(max.v, unit))}, ostatnio ${esc(fmtVal(last.v, unit))}">
    <defs><linearGradient id="${gid}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#B5F23D" stop-opacity=".34"/><stop offset=".65" stop-color="#30D158" stop-opacity=".08"/><stop offset="1" stop-color="#30D158" stop-opacity="0"/></linearGradient>
    <linearGradient id="${gid}l" gradientUnits="userSpaceOnUse" x1="${L}" y1="0" x2="${W - R}" y2="0"><stop offset="0" stop-color="#30D158"/><stop offset="1" stop-color="#D4FF3B"/></linearGradient></defs>
    ${grid}<line x1="${L}" x2="${W - R}" y1="${H - B}" y2="${H - B}" stroke="rgba(84,84,88,.6)"/>
    <path class="ar" d="${area}" fill="url(#${gid})"/>
    ${goal != null ? `<line x1="${L}" x2="${W - R}" y1="${Y(goal)}" y2="${Y(goal)}" stroke="#FF9F0A" stroke-width="1.5" stroke-dasharray="5 4"/><text x="${L + 2}" y="${(Y(goal) - 5).toFixed(1)}" class="goal">Cel</text>` : ''}
    <path class="ln" pathLength="1" d="${line}" fill="none" stroke="url(#${gid}l)" stroke-width="2.75" stroke-linejoin="round" stroke-linecap="round"/>
    ${dots}${best}${end}
    ${neu ? `<text x="${L}" y="14" class="big hd">Zakres: ${esc(fmt(mn.v, 1))}–${esc(fmtVal(max.v, unit))}</text>` : `<circle cx="${L + 4}" cy="10" r="3.6" fill="#FFD60A" class="hd"/><text x="${L + 12}" y="14" class="big hd">${hiLabel}: ${esc(fmtVal(max.v, unit))}</text>`}
    <text x="${W - R}" y="14" text-anchor="end" class="hd">Ostatnio: ${esc(fmtVal(last.v, unit))}</text>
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
// 2.5.0 (Greg: „usunę A, zostaje B i następny też jest B”): nazwa = pierwsza wolna, nie „liczba dni + 1”.
function freeName(used, make) { let k = 0, n; do n = make(k++); while (used.includes(n)); return n; }
function newPlanDay(p) { return { id: uid(), name: freeName(p.days.map((d) => d.name), (k) => `Dzień ${DAY_LETTERS[k] || k + 1}`), items: [] }; }
const newPlanName = () => freeName(S.plans.map((p) => p.name), (k) => `Plan ${k + 1}`);
// 2.5.0: kopia dnia — w tym samym planie zaraz pod oryginałem, w innym na końcu.
function copyDay(p, day, to) {
  const used = to.days.map((d) => d.name);
  const name = /^Dzień ([A-Z]|\d+)$/.test(day.name) ? newPlanDay(to).name
    : used.includes(day.name) ? freeName(used, (k) => `${day.name.slice(0, 36)} ${k + 2}`) : day.name;
  const c = { id: uid(), name, items: day.items.map((x) => ({ ...x })) };
  if (to === p) to.days.splice(p.days.indexOf(day) + 1, 0, c); else to.days.push(c);
  save(); render(); toast(to === p ? `Skopiowano: ${dayName(c)}` : `Skopiowano do „${to.name || 'Plan'}”`);
}

// 2.5.0 (Greg): wiersz listy przesuwany w lewo → Usuń (jak seria w treningu).
const swRow = (kind, attrs, row) => `<div class="sw sw-row" data-sw="${kind}" ${attrs}><button class="sw-del" data-a="swDel" tabindex="-1" aria-hidden="true"><span>Usuń</span></button>${row}</div>`;
function removed(msg, restore) {
  save(); render();
  undoFn = () => { restore(); save(); render(); };
  toast(msg, { a: 'undo', label: 'Cofnij' });
}
function dropAt(list, k, msg, after) {
  if (k < 0 || !list[k]) return;
  const [gone] = list.splice(k, 1);
  if (after) after();
  removed(msg, () => { list.splice(Math.min(k, list.length), 0, gone); if (after) after(); });
}
function rowDelete(ds) {
  const kind = ds.sw;
  if (kind === 'pitem') {
    const p = planById(ds.id), day = p && p.days[+ds.k];
    if (!day || !day.items[+ds.j]) return;
    const was = day.items.map((x) => ({ ...x }));
    day.items.splice(+ds.j, 1); normSup(day);
    removed('Usunięto z planu', () => { day.items = was; });
  } else if (kind === 'pday') {
    const p = planById(ds.id);
    if (!p || !p.days[+ds.k]) return;
    const [gone] = p.days.splice(+ds.k, 1);
    removed('Usunięto dzień', () => {
      if (p.days.some((d) => d.name === gone.name)) gone.name = newPlanDay(p).name; // w międzyczasie ktoś zajął nazwę
      p.days.splice(Math.min(+ds.k, p.days.length), 0, gone);
    });
  } else if (kind === 'food') dropAt(S.food, S.food.findIndex((x) => x.d === ds.d), 'Usunięto jedzenie');
  else if (kind === 'bw') dropAt(S.body, S.body.findIndex((x) => x.d === ds.d), 'Usunięto pomiar');
  else if (kind === 'meas') dropAt(S.meas, S.meas.findIndex((x) => x.d === ds.d), 'Usunięto pomiary');
  else if (kind === 'goal') {
    const id = ds.id, l = S.goals[id], k = l ? l.findIndex((y) => y.i === ds.gid) : -1;
    if (k < 0) return;
    const [gone] = l.splice(k, 1);
    if (!l.length) delete S.goals[id];
    removed('Usunięto cel', () => { const now = S.goals[id] || (S.goals[id] = []); now.splice(Math.min(k, now.length), 0, gone); });
  }
}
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
const gearWrap = (title, b) => sheetWrap(title, b).replace('data-a="closeSheet"', 'data-a="gearDone"'); // BUILD 12: Gotowe wpisuje pokazany ciężar
const PLATES = [25, 20, 15, 10, 5, 2.5, 1.25, 0.5, 0.25]; // v1.12.2: + mikrotalerze 0,5 i 0,25 (prośba Grega)
// 2.4.0 (Greg): tylko sprzęt pasujący do ćwiczenia (przysiad ze sztangą nie ma hantli); własne ćwiczenia — dowolny.
const gearList = (exId) => { const e = exById(exId); if (e && !e.custom) return (window.GG_GEAR && window.GG_GEAR[exId]) || [];
  if (!e) return [];
  if (/kettl|odważnik/i.test(e.name)) return ['kb', 'db1', 'db2']; // własne: sprzęt domyślny z nazwy
  if (/landmine|t-?bar/i.test(e.name)) return ['sleeve', 'bar'];
  return /maszyn|wyciąg|brama|szaf/i.test(e.name) ? ['stack', 'bar', 'db1', 'db2'] : ['bar', 'db1', 'db2', 'stack'];
};
function gearMode(exId) { // S.dbn: 0 = sztanga / talerze, 1 / 2 = liczba hantli, 3 = szafa, 4 = kettla; wybór spoza listy pomijam
  const list = gearList(exId), v = S.dbn[exId];
  const saved = v === undefined ? null : v === 3 ? 'stack' : v === 4 ? 'kb' : v ? 'db' + v : list.find((g) => g === 'bar' || g === 'plates' || g === 'smith' || g === 'sleeve');
  return list.includes(saved) ? saved : list[0] || '';
}
const dbOf = (exId) => { const m = gearMode(exId); return m === 'db1' ? 1 : m === 'db2' ? 2 : 0; };
function barOf(exId) {
  const m = gearMode(exId), own = exById(exId) && exById(exId).custom;
  if (m === 'smith' || m === 'sleeve' || (m === 'bar' && own)) return S.bars[exId] || 0; // T-bar / landmine: domyślnie liczone same talerze
  return m === 'bar' ? S.bars[exId] || (window.GG_BARBELL && window.GG_BARBELL[exId]) || 20 : 0;
}
const DB_MAX = 50; // 2.4.0 (Greg): hantle kończą się na 50 kg (ciężar jednego)
const dbCap = (exId) => (dbOf(exId) ? DB_MAX : Infinity);
// 2.4.0 (Greg, zdjęcie): szafa — stos sztabek z kołkiem. Ciężar poniżej skoku stosu = dokładka na wierzch (co 2,5 kg i każda inna).
const STACK_SHOW = 9, STACK_MAX = 300;
const stepOf = (exId) => S.stack[exId] || 5;
const stackSign = (exId) => (exId === 'assisted-pull-up' ? -1 : 1); // asysta zapisywana na minusie
function stackHtml(kg, step) {
  const pin = kg > 0 ? Math.floor(kg / step + 1e-9) * step : 0, add = Math.round((kg - pin) * 100) / 100;
  const first = Math.max(1, Math.min(Math.round(pin / step) - 4, Math.floor(STACK_MAX / step) - STACK_SHOW + 1));
  const bricks = Array.from({ length: STACK_SHOW }, (_, k) => {
    const v = (first + k) * step;
    return `<button class="brick${v === pin ? ' pin' : v < pin ? ' up' : ''}" data-a="stackPick" data-v="${v}" aria-pressed="${v === pin}" aria-label="${fmt(v, 2)} kg"><i aria-hidden="true"></i><span><b>${fmt(v, 2)}</b> kg</span></button>`;
  }).join('');
  const txt = pin && add ? `Kołek ${fmt(pin, 2)} kg + dokładka ${fmt(add, 2)} kg` : pin ? `Kołek na ${fmt(pin, 2)} kg` : add ? `Sama dokładka ${fmt(add, 2)} kg` : 'Dotknij sztabkę';
  return `<div class="stack">${add ? `<div class="stack-add">+${fmt(add, 2)} kg</div>` : ''}${bricks}</div>
    <p class="center small muted">${txt}</p>
    <div class="stack-nudge"><button class="btn btn-tinted" data-a="stackNudge" data-v="-2.5">− 2,5 kg</button><button class="btn btn-tinted" data-a="stackNudge" data-v="2.5">+ 2,5 kg</button></div>`;
}
// 2.4.0 BUILD 12 (Greg: „jeden system dla wszystkich”): każdy sprzęt jak szafa — dotyk sprzętu wpisuje ciężar do serii.
const plGeo = (s) => (isBwSheet(s) ? { bar: 0, n: 1 } : { bar: barOf(s.exId), n: sidesOf(s.exId) });
const plOut = (kg, g) => (kg >= g.bar && (platesFor(kg, g.bar, g.n) || {}).out) || [];
// BUILD 12 (Greg: „te, które stuknąłem”): talerze w kolejności stukania (`sheet.pl`, zapisane w serii jako `pl`), dopóki zgadza się ciężar;
// ciężar wpisany ręcznie albo − / + → najmniej talerzy.
const plSum = (a) => a.reduce((x, y) => x + y, 0);
const plMine = (s, g) => (Array.isArray(s.pl) && s.pl.length && s.pl.every((p) => PLATE_FACE[p]) && Math.abs(g.bar + plSum(s.pl) * g.n - (s.kg || 0)) < 1e-6 ? s.pl : null);
const plCur = (s, g) => plMine(s, g) || plOut(s.kg || 0, g);
const plKeep = (a, b) => { let k = 0; while (k < a.length && k < b.length && a[k] === b[k]) k++; return k; };
const isBwSheet = (s) => !!s.bw; // masa ciała: pas (dociążenie +) albo guma (asysta −)
const gearCap = (s) => (isBwSheet(s) ? 200 : gearMode(s.exId) === 'stack' ? STACK_MAX : dbOf(s.exId) ? DB_MAX : 1000);
const gearSign = (s) => (isBwSheet(s) ? (s.bwm === 'band' ? -1 : 1) : stackSign(s.exId));
function stackSet(v) { // ciężar z dotyku sprzętu = ciężar serii (szafa, kettla, talerze, hantle, pas, guma)
  const s = sheet, w = curW(), it = w && w.items[s.i], set = it && it.exId === s.exId ? it.sets[s.j] : null;
  s.kg = Math.min(gearCap(s), Math.max(0, Math.round(v * 100) / 100));
  if (set) {
    set.w = s.kg ? s.kg * gearSign(s) : null;
    if (plMine(s, plGeo(s))) set.pl = s.pl.slice(); else delete set.pl;
    delete set.auto;
    persist(); render(); markPRs(w, s.exId, itemType(it), cur().view !== 'edit');
  }
  renderSheet();
}
// Seria, której dotyczy przycisk „Szafa”: pierwsza robocza bez ✓, inaczej ostatnia.
const stackRow = (it) => { let j = it.sets.findIndex((s) => !s.done && !s.warm); if (j < 0) j = it.sets.findIndex((s) => !s.done); return j < 0 ? it.sets.length - 1 : j; };
// Okno sprzętu dla serii (menu numeru serii i przytrzymanie pola KG); null = ćwiczenie bez sprzętu.
function gearEntry(w, i, j) {
  const it = w && w.items[i], s = it && it.sets[j];
  if (!s) return null;
  const mode = gearMode(it.exId);
  if (mode && (itemType(it) === 'wr' || mode === 'stack')) { // szafa także przy podciąganiu z asystą // v1.12: talerze / hantle / szafa dla ciężaru tej serii
    const kg = calcKg(w, it, j), md = dbOf(it.exId);
    const name = mode === 'stack' ? 'Szafa' : mode === 'kb' ? 'Kettla' : md ? (md === 2 ? 'Hantle' : 'Hantel') : 'Talerze';
    return { label: kg ? `${name} (${fmt(kg, 2)} kg)` : name, run: () => openSheet({ type: 'plates', exId: it.exId, kg: kg || 0, pl: s.pl, i, j }) }; // BUILD 12: także bez ciężaru
  }
  if (itemType(it) === 'bw') { // BUILD 12: masa ciała — pas (+) albo guma (−)
    const p = prevMatch(prevSets(it.exId, w), it.sets, j), sw = s.w || (p && p.w) || 0;
    return { label: sw ? `Dociążenie (${sw > 0 ? '+' : '−'}${fmt(Math.abs(sw), 2)} kg)` : 'Dociążenie', run: () => openSheet({ type: 'plates', bw: 1, bwm: sw < 0 ? 'band' : 'belt', exId: it.exId, kg: Math.abs(sw), pl: s.pl, i, j }) };
  }
  return null;
}
function calcKg(w, it, j) { // ciężar serii albo z poprzedniego razu
  const s = it.sets[j], p = prevMatch(prevSets(it.exId, w), it.sets, j) || (j > 0 ? it.sets[j - 1] : null);
  return s && s.w ? Math.abs(s.w) : p && p.w ? Math.abs(p.w) : null;
}
function openStack(i, j) {
  const w = curW(), it = w && w.items[i];
  if (it) openSheet({ type: 'plates', exId: it.exId, kg: calcKg(w, it, j) || 0, i, j });
}
// Talerze na jedną stronę gryfu; rest = ile kg nie da się ułożyć z dostępnych talerzy.
const sidesOf = (exId) => (gearMode(exId) === 'sleeve' ? 1 : 2); // T-bar, landmine: talerze tylko na jednej końcówce
function platesFor(total, bar, sides = 2) {
  let side = (total - bar) / sides;
  if (side < -1e-9) return null;
  const out = [];
  for (const p of PLATES) while (side >= p - 1e-9) { out.push(p); side -= p; }
  return { out, rest: Math.round(side * sides * 100) / 100 };
}
// v1.12.2: talerze z przodu, ułożone jak w zestawie (wzór Grega: zdjęcie bumperów) — realne kolory i „25 KG” na talerzu.
// [promień, kolor, kolor napisu]; 0 = stal (gradient) dla małych talerzy. Kolejność: od zakładanego pierwszego; ostatni cały.
const PLATE_FACE = { 25: [60, '#E5352B', '#fff'], 20: [60, '#1F6FE0', '#fff'], 15: [60, '#F2C200', '#1c1c1e'], 10: [60, '#1E9E4A', '#fff'], 5: [60, '#636366', '#fff'],
  2.5: [38, 0, '#1c1c1e'], 1.25: [32, 0, '#1c1c1e'], 0.5: [27, 0, '#1c1c1e'], 0.25: [23, 0, '#1c1c1e'] };
const FAN_S = 52; // widoczny pasek każdego talerza (pt); v2.0.5: 38 → 52 — napis mieści się między rowkiem a sąsiednim talerzem
const FAN_BAR = 58, FAN_END = 46; // v2.0.2: z lewej gryf (radełko + kołnierz), z prawej zacisk i koniec tulei
const n1 = (v) => Math.round(v * 10) / 10;
function plateFan(plates) {
  const total = plates.length ? Math.max(...plates.map((p, i) => i * FAN_S + 2 * PLATE_FACE[p][0])) : 0;
  const W = Math.max(343, total + FAN_BAR + FAN_END + 12), off = (W - total - FAN_BAR - FAN_END) / 2 + FAN_BAR;
  const items = plates.map((p, i) => { const r = PLATE_FACE[p][0], x0 = off + i * FAN_S; return { p, r, x0, cx: x0 + r, last: i === plates.length - 1 }; });
  const L = items[items.length - 1], ccx = L ? Math.max(L.cx + 22, Math.min(L.x0 + FAN_S + 15, L.x0 + 2 * L.r + 9)) : 0; // zacisk: z małego talerza widać pasek, ale zacisk zawsze dociśnięty do talerza
  // v2.0.5 (Greg: „najeżdża napis na rant — przesuń w prawo”): napis cały WEWNĄTRZ rowka (guma: 0,8r; stal: warga r−4,5)
  // na całej swojej wysokości, a z prawej do boku i cienia następnego talerza (ostatni: do cienia zacisku); tw = szerokość.
  for (const [i, it] of items.entries()) {
    const big = !!PLATE_FACE[it.p][1], fs0 = plateFs(it.p), kf0 = plateKgFs(it.p);
    const h = (0.7 * fs0 + 1.5 + 0.2 * fs0 + 0.7 * kf0) / 2 + 0.5, ri = big ? 0.8 * it.r - 2.6 : it.r - 6.5;
    const ch = Math.sqrt(Math.max(0, ri * ri - h * h)), lo = it.cx - ch;
    const hi = Math.min(it.cx + ch, it.last ? ccx - 23 : it.x0 + FAN_S - plateTh(items[i + 1].p) - 6);
    it.tx = (lo + hi) / 2; it.tw = Math.max(8, hi - lo - 2);
  }
  return { W, off, ccx, items };
}
const plateTh = (p) => (PLATE_FACE[p][1] ? 6 : 3.5); // grubość boku: guma 6, stal 3,5
let measCtx = null; // szerokość napisu w tym kroju (canvas) — do dopasowania wielkości liter
function textW(str, size, ls) {
  try { measCtx = measCtx || document.createElement('canvas').getContext('2d'); measCtx.font = `700 ${size}px 'DIN Condensed','Avenir Next Condensed','Arial Narrow',sans-serif`; return measCtx.measureText(str).width + ls * size * str.length; } catch (e) { return size * 0.56 * str.length; }
}
const plateFs = (p) => n1((6 + PLATE_FACE[p][0] * 0.2) * 1.12); // v1.12.4 (Greg): napis rośnie z talerzem; v2.0.3: krój wąski → o 12% większy
const plateKgFs = (p) => n1(Math.max(6, (3 + PLATE_FACE[p][0] * 0.1) * 1.1));
// v2.0.3 (Greg: „realistycznie, nie nałożony napis”): krój jak na talerzach (wąski, gruby) — wbudowany w iPhone'a, bez pobierania.
const GEAR_FONT = `font-family="'DIN Condensed','Avenir Next Condensed','Arial Narrow',sans-serif" font-weight="700"`;
const shadeCol = (hex, k) => '#' + [1, 3, 5].map((i) => Math.max(0, Math.min(255, Math.round(parseInt(hex.slice(i, i + 2), 16) * k))).toString(16).padStart(2, '0')).join('');
// Wspólne gradienty i faktury rysunków sprzętu (stal, guma, połysk, radełko, cień).
function gearDefs() {
  return `<defs>
    <radialGradient id="gg-steel" cx="40%" cy="35%" r="75%"><stop offset="0" stop-color="#f2f2f7"/><stop offset=".55" stop-color="#c7c7cc"/><stop offset="1" stop-color="#8e8e93"/></radialGradient>
    <linearGradient id="gg-cyl" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#55555a"/><stop offset=".28" stop-color="#d8d8de"/><stop offset=".45" stop-color="#f7f7fa"/><stop offset=".72" stop-color="#9a9aa0"/><stop offset="1" stop-color="#3e3e42"/></linearGradient>
    <radialGradient id="gg-shade" cx="34%" cy="28%" r="80%"><stop offset="0" stop-color="#fff" stop-opacity=".2"/><stop offset=".45" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".34"/></radialGradient>
    <linearGradient id="gg-rim" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".45"/><stop offset=".5" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".5"/></linearGradient>
    <radialGradient id="gg-gloss"><stop offset="0" stop-color="#fff" stop-opacity=".32"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient>
    <linearGradient id="gg-gloss-v" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset=".28" stop-color="#fff" stop-opacity=".2"/><stop offset=".55" stop-color="#fff" stop-opacity="0"/></linearGradient>
    <pattern id="gg-knurl" width="2.6" height="2.6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><path d="M0 0V2.6M0 0H2.6" stroke="#000" stroke-opacity=".5" stroke-width=".7"/></pattern>
    <filter id="gg-grain" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency=".9" numOctaves="2" seed="4" result="n"/><feColorMatrix in="n" type="matrix" values="0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 1.1 0 0 0 -.52" result="a"/><feComposite in="a" in2="SourceGraphic" operator="in"/></filter>
    <filter id="gg-blur" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="3"/></filter>
    <linearGradient id="gg-fadeg" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#000"/><stop offset=".75" stop-color="#fff"/></linearGradient>
  </defs>`;
}
// v2.0.2: talerze 3D — guma z połyskiem i fakturą, grubość i cień na poprzednim talerzu, z lewej gryf z radełkiem, z prawej zacisk.
// keep = ile pierwszych talerzy zostaje bez ruchu (zmiana gryfu: reszta zjeżdża i wjeżdża nowa).
function plateFanSvg(plates, keep = 0, label = 'Na każdą stronę', o = {}) { // 2.4.0 BUILD 12: o.tap = talerz zdejmowany stuknięciem, o.belt = pas (łańcuch zamiast gryfu), o.clampGo = zacisk wjeżdża
  const { W, off, ccx: clampX, items } = plateFan(plates), cy = 66, H = 132;
  const r0 = items.length ? items[0].r : 30, bx = off - FAN_BAR + 2;
  let g = o.belt ? `<g class="bar-l">${Array.from({ length: Math.ceil((off + r0 - bx) / 9) + 1 }, (_, k) => k % 2
    ? `<rect x="${n1(bx + k * 9 - 4)}" y="${cy - 1.6}" width="8" height="3.2" rx="1.6" fill="#8e8e93"/>`
    : `<ellipse cx="${n1(bx + k * 9)}" cy="${cy}" rx="6" ry="4" fill="none" stroke="url(#gg-cyl)" stroke-width="2.4"${k < 4 ? ' mask="url(#gg-fadem)"' : ''}/>`).join('')}</g>`
    : `<g class="bar-l"><rect x="${n1(bx)}" y="${cy - 5}" width="36" height="10" fill="url(#gg-cyl)" mask="url(#gg-fadem)"/><rect x="${n1(bx)}" y="${cy - 5}" width="36" height="10" fill="url(#gg-knurl)" mask="url(#gg-fadem)"/>`
    + `<rect x="${n1(bx + 41)}" y="${cy - 7}" width="${n1(off + r0 - bx - 41)}" height="14" fill="url(#gg-cyl)"/>`
    + `<rect x="${n1(bx + 33)}" y="${cy - 16}" width="9" height="32" rx="3" fill="url(#gg-cyl)" stroke="#000" stroke-opacity=".35"/></g>`;
  if (!items.length && !o.belt) g += `<rect x="${n1(off + 30)}" y="${cy - 7.5}" width="17" height="15" fill="url(#gg-cyl)"/>`; // pusty gryf: tuleja
  for (const [k, it] of items.entries()) {
    const [r, c, t] = PLATE_FACE[it.p], cx = n1(it.cx), s = fmt(it.p, 2), big = !!c, th = big ? 6 : 3.5;
    const d = k < keep ? 0 : Math.round(300 * (1 - Math.pow(0.78, k - keep)));
    g += `<g class="pl ${k < keep ? 'stay' : 'go'}" style="--d:${d}ms"${o.tap ? ` data-a="plOff" data-k="${k}" role="button" aria-label="Zdejmij ${s} kg"` : ''}>`;
    if (k) g += `<circle cx="${n1(cx - th - 3)}" cy="${cy + 3}" r="${r + 1}" fill="#000" opacity=".55" filter="url(#gg-blur)"/>`;
    const side = big ? shadeCol(c, 0.48) : '#5e5e63';
    g += `<circle cx="${n1(cx - th)}" cy="${cy}" r="${r}" fill="${side}" stroke="#000" stroke-opacity=".45"/><rect x="${n1(cx - th)}" y="${cy - r}" width="${th}" height="${2 * r}" fill="${side}"/>`;
    // Napis jest częścią talerza: rysowany PRZED fakturą gumy i światłem (dostaje ziarno, cień i połysk jak guma),
    // guma — litery wypukłe i malowane (ciemniejszy bok w dół-prawo, jaśniejsza krawędź w górę-lewo), stal — wybite w metalu.
    const fs0 = plateFs(it.p), kf0 = plateKgFs(it.p); // v2.0.4: za szeroki napis → mniejsze litery, nigdy na krawędź
    const fs = n1(Math.min(fs0, (fs0 * it.tw) / textW(s, fs0, 0.02))), kf = n1(Math.min(kf0, (kf0 * it.tw) / textW('KG', kf0, 0.08))), gap = 1.5 + 0.2 * fs; // odstęp z miejscem na przecinek („2,5”)
    const y1 = n1(cy - (0.7 * fs + gap + 0.7 * kf) / 2 + 0.7 * fs), y2 = n1(y1 + gap + 0.7 * kf); // blok „liczba + KG” wyśrodkowany
    const T = (fill, dx, dy, ex = '') => `<text x="${n1(it.tx + dx)}" y="${n1(y1 + dy)}" font-size="${fs}" fill="${fill}"${ex} text-anchor="middle" letter-spacing=".02em">${s}</text>`
      + `<text x="${n1(it.tx + dx)}" y="${n1(y2 + dy)}" font-size="${kf}" fill="${fill}"${ex} text-anchor="middle" letter-spacing=".08em">KG</text>`;
    const lab = big
      ? T(shadeCol(c, 0.5), 0.7, 0.9) + T(shadeCol(c, 1.3), -0.45, -0.55, ' fill-opacity=".8"') + T(t === '#fff' ? '#F2F0E8' : '#202022', 0, 0)
      : T('#fff', 0.45, 0.55, ' fill-opacity=".7"') + T('#000', -0.3, -0.35, ' fill-opacity=".35"') + T('#4a4a4e', 0, 0);
    if (big) {
      g += `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${c}"/>`;
      // v2.0.5: rowek na każdym talerzu (Greg woli ten wygląd) — napis stoi w środku, nie na nim
      g += `<circle cx="${cx}" cy="${cy}" r="${n1(r * 0.8 + 1.4)}" fill="none" stroke="#fff" stroke-opacity=".1"/><circle cx="${cx}" cy="${cy}" r="${n1(r * 0.8)}" fill="none" stroke="#000" stroke-opacity=".3" stroke-width="1.6"/>`;
      g += `<g ${GEAR_FONT}>${lab}</g>`;
      g += `<circle cx="${cx}" cy="${cy}" r="${r}" fill="#000" filter="url(#gg-grain)"/><circle cx="${cx}" cy="${cy}" r="${r}" fill="url(#gg-shade)"/>`;
    } else {
      g += `<circle cx="${cx}" cy="${cy}" r="${r}" fill="url(#gg-steel)"/><circle cx="${cx}" cy="${cy}" r="${r - 4.5}" fill="none" stroke="#000" stroke-opacity=".2" stroke-width="1.2"/>`;
      g += `<g ${GEAR_FONT}>${lab}</g><circle cx="${cx}" cy="${cy}" r="${r}" fill="url(#gg-shade)" opacity=".6"/>`;
    }
    g += `<circle cx="${cx}" cy="${cy}" r="${n1(r - 0.8)}" fill="none" stroke="url(#gg-rim)" stroke-width="1.6"/>`;
    const ex = n1(cx - r * 0.24), ey = n1(cy - r * 0.52);
    g += `<ellipse cx="${ex}" cy="${ey}" rx="${n1(r * 0.44)}" ry="${n1(r * 0.15)}" transform="rotate(-20 ${ex} ${ey})" fill="url(#gg-gloss)"/>`;
    g += '</g>';
  }
  if (items.length && !o.belt) { // zacisk na tulei + koniec tulei
    const L = items[items.length - 1], ccx = n1(clampX), d = Math.round(300 * (1 - Math.pow(0.78, Math.max(0, items.length - keep)))) + 90;
    g += `<g class="pl ${keep >= items.length && !o.clampGo ? 'stay' : 'go'} clamp" style="--d:${d}ms">`
      + `<circle cx="${n1(ccx - 5)}" cy="${cy + 2}" r="15" fill="#000" opacity=".5" filter="url(#gg-blur)"/>`
      + `<circle cx="${n1(ccx - 4)}" cy="${cy}" r="15" fill="#111113"/><rect x="${n1(ccx - 4)}" y="${cy - 15}" width="4" height="30" fill="#111113"/>`
      + `<circle cx="${ccx}" cy="${cy}" r="15" fill="#2c2c2e"/><circle cx="${ccx}" cy="${cy}" r="14.2" fill="none" stroke="url(#gg-rim)" stroke-width="1.6"/>`
      + `<rect x="${n1(ccx + 5)}" y="${cy - 26}" width="6" height="15" rx="3" fill="#48484a" stroke="#000" stroke-opacity=".4" transform="rotate(32 ${n1(ccx + 8)} ${cy - 12})"/>`
      + `<rect x="${ccx}" y="${cy - 7.5}" width="17" height="15" fill="url(#gg-cyl)"/><circle cx="${n1(ccx + 17)}" cy="${cy}" r="7.5" fill="url(#gg-steel)" stroke="#8e8e93"/></g>`;
  }
  const defs = gearDefs().replace('</defs>', `<mask id="gg-fadem" maskUnits="userSpaceOnUse" x="0" y="0" width="${n1(W)}" height="${H}"><rect x="${n1(bx)}" y="0" width="36" height="${H}" fill="url(#gg-fadeg)"/></mask></defs>`);
  return `<svg class="plate-fan" viewBox="0 0 ${n1(W)} ${H}" role="img" aria-label="${label}: ${plates.map((p) => fmt(p, 2)).join(', ')} kg">${defs}${g}</svg>`;
}
// 2.4.0 (Greg, zdjęcie kettli zawodniczych): kettla w kolorze swojej wagi. Kolory 8–48 kg jak w zestawach zawodniczych
// (Rogue Competition Kettlebells, sprawdzone 2026-12-12; 20 kg fioletowa jak w większości zestawów — u Rogue szara);
// rozmiary spoza zestawu (4, 6, 18, 22, 26) — żeliwne czarne. Kettla ma tylko te rozmiary: wybór stuknięciem.
const KB_SIZES = [4, 6, 8, 10, 12, 14, 16, 18, 20, 22, 24, 26, 28, 32, 36, 40, 44, 48];
const KB_COL = { 8: '#EE7FB0', 10: '#EE7FB0', 12: '#5BB8F0', 14: '#5BB8F0', 16: '#F2C200', 20: '#8E4FD0', 24: '#1E9E4A', 28: '#F57C1F',
  32: '#E5352B', 36: '#8E8E93', 40: '#ECEBE6', 44: '#24408F', 48: '#D4AF37' };
const KB_IRON = '#3A3A3C', kbCol = (kg) => KB_COL[kg] || KB_IRON; // żeliwo: grafit z jasnym obrysem (na ciemnym tle czarna by znikała)
const kbInk = (c) => { const v = [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16) / 255); return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2] > 0.5 ? '#1C1C1E' : '#F2F0E8'; };
// Kształt (jednostki 120 × 140): kula ze ściętym dnem, chromowany kabłąk, kolorowe nasady kabłąka.
const KB_BODY = 'M41.4 124A44 44 0 1 1 78.6 124Z', KB_HAN = 'M35 58L32 30Q32 10 52 10L68 10Q88 10 88 30L85 58';
function kettleSvg(kg) {
  const c = kbCol(kg), ink = kbInk(c), s = fmt(kg, 2), fs = s.length > 2 ? 23 : 27;
  return `<svg class="plate-fan kb-fan" viewBox="0 0 120 146" role="img" aria-label="Kettla ${s} kg"><g class="kb">
    <ellipse cx="60" cy="131" rx="30" ry="5" fill="#000" opacity=".6" filter="url(#gg-blur)"/>
    <path d="${KB_HAN}" fill="none" stroke="#2a2a2d" stroke-width="12" stroke-linecap="round"/>
    <path d="${KB_HAN}" fill="none" stroke="url(#kb-chrome)" stroke-width="9" stroke-linecap="round"/>
    <path d="M33.6 46L31 30Q31 9 52 9" fill="none" stroke="#fff" stroke-opacity=".55" stroke-width="1.6" stroke-linecap="round"/>
    <path d="M35.4 62L33.6 44M84.6 62L86.4 44" stroke="${shadeCol(c, 0.8)}" stroke-width="12.5" stroke-linecap="round"/>
    <path d="${KB_BODY}" fill="${c}"/>
    <g ${GEAR_FONT} text-anchor="middle"><text x="60.7" y="${fs > 25 ? 92.8 : 91.8}" font-size="${fs}" fill="#000" fill-opacity=".28">${s}</text><text x="60" y="${fs > 25 ? 92 : 91}" font-size="${fs}" fill="${ink}">${s}</text>
      <text x="60" y="106" font-size="9.5" letter-spacing=".1em" fill="${ink}" fill-opacity=".85">KG</text></g>
    <path d="${KB_BODY}" fill="#000" filter="url(#gg-grain)" opacity=".5"/><path d="${KB_BODY}" fill="url(#gg-shade)"/>
    <ellipse cx="44" cy="58" rx="17" ry="7" transform="rotate(-32 44 58)" fill="url(#gg-gloss)"/>
    <path d="${KB_BODY}" fill="none" stroke="${c === KB_IRON ? '#fff' : '#000'}" stroke-opacity="${c === KB_IRON ? '.28' : '.35'}"/></g></svg>`;
}
const kbMini = (kg) => `<svg viewBox="22 2 76 128" aria-hidden="true"><path d="${KB_HAN}" fill="none" stroke="#c7c7cc" stroke-width="9" stroke-linecap="round"/><path d="${KB_BODY}" fill="${kbCol(kg)}" stroke="${KB_COL[kg] ? '#000' : '#fff'}" stroke-opacity="${KB_COL[kg] ? '.35' : '.45'}" stroke-width="3"/></svg>`;
const kbDefs = () => `<svg width="0" height="0" style="position:absolute" aria-hidden="true">${gearDefs().replace('</defs>', '<linearGradient id="kb-chrome" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#6e6e73"/><stop offset=".22" stop-color="#f2f2f7"/><stop offset=".5" stop-color="#a1a1a6"/><stop offset=".78" stop-color="#f2f2f7"/><stop offset="1" stop-color="#6e6e73"/></linearGradient></defs>')}</svg>`;
function kettleHtml(kg) { // duży rysunek wybranej kettli + siatka rozmiarów (stuknięcie = ciężar serii)
  const exact = KB_SIZES.includes(kg), lo = [...KB_SIZES].reverse().find((x) => x < kg), hi = KB_SIZES.find((x) => x > kg);
  let b = kbDefs();
  if (exact) b += kettleSvg(kg);
  else if (kg > 0) b += `<p class="center muted kb-miss">${!hi ? `Najcięższa kettla: ${KB_SIZES[KB_SIZES.length - 1]} kg` : !lo ? `Najlżejsza kettla: ${KB_SIZES[0]} kg` : `Nie ma kettli ${fmt(kg, 2)} kg — najbliższe ${lo} i ${hi} kg`}</p>`;
  b += `<div class="kb-grid" role="group" aria-label="Rozmiary kettli">${KB_SIZES.map((v) => `<button class="kb-cell${v === kg ? ' on' : ''}${!exact && (v === lo || v === hi) ? ' near' : ''}" data-a="stackPick" data-v="${v}" aria-pressed="${v === kg}" aria-label="${v} kg">${kbMini(v)}<span>${v}</span></button>`).join('')}</div>`;
  return b;
}
// 2.4.0 BUILD 12: stojak z talerzami (stuknięcie = para na gryf; na pasie i jednej końcówce — jeden talerz)
const rackPlate = (p) => { const [r, c] = PLATE_FACE[p], R = n1(8 + r * 0.2);
  return `<svg viewBox="-22 -22 44 44" aria-hidden="true"><circle r="${R}" fill="${c || 'url(#gg-steel)'}" stroke="#000" stroke-opacity=".4"/><circle r="${n1(R * 0.78)}" fill="none" stroke="#000" stroke-opacity=".25" stroke-width="1.2"/><circle r="3" fill="#1c1c1e"/></svg>`; };
const rackHtml = (n) => `<div class="kb-grid rack" role="group" aria-label="Stojak z talerzami">${PLATES.map((p) => `<button class="kb-cell" data-a="plOn" data-v="${p}" aria-label="Dołóż ${n > 1 ? '2 × ' : ''}${fmt(p, 2)} kg">${rackPlate(p)}<span>${fmt(p, 2)}</span></button>`).join('')}</div>`;
const gearNudgeHtml = (lo, hi) => `<div class="stack-nudge"><button class="btn btn-tinted" data-a="gearNudge" data-v="-1">− ${lo}</button><button class="btn btn-tinted" data-a="gearNudge" data-v="1">+ ${hi}</button></div>`;
// Hantle: stojak 1–10 co 1, dalej co 2,5 do 50 kg.
const DB_SIZES = [...Array.from({ length: 10 }, (_, k) => k + 1), ...Array.from({ length: 16 }, (_, k) => 12.5 + k * 2.5)];
const dbMini = (kg) => { const h = n1(9 + Math.min(kg, 50) * 0.26), hw = n1(4 + Math.min(kg, 50) * 0.08);
  return `<svg viewBox="0 0 40 26" aria-hidden="true"><rect x="10" y="11.5" width="20" height="3" rx="1.5" fill="#a1a1a6"/><rect x="${n1(10 - hw)}" y="${n1(13 - h / 2)}" width="${hw}" height="${h}" rx="1.5" fill="#3a3a3d" stroke="#8e8e93" stroke-width=".8"/><rect x="30" y="${n1(13 - h / 2)}" width="${hw}" height="${h}" rx="1.5" fill="#3a3a3d" stroke="#8e8e93" stroke-width=".8"/></svg>`; };
const sizeGrid = (list, kg, mini, lab) => `<div class="kb-grid" role="group" aria-label="${lab}">${list.map((v) => `<button class="kb-cell${v === kg ? ' on' : ''}" data-a="stackPick" data-v="${v}" aria-pressed="${v === kg}" aria-label="${fmt(v, 2)} kg">${mini(v)}<span>${fmt(v, 2)}</span></button>`).join('')}</div>`;
// Gumy do asysty (zapis na minusie). Kolory jak w popularnych zestawach gum oporowych.
const BANDS = [[5, '#F2C200'], [10, '#E5352B'], [15, '#3A3A3C'], [20, '#8E4FD0'], [25, '#1E9E4A'], [35, '#1F6FE0']];
const bandCol = (kg) => (BANDS.find((b) => b[0] === kg) || [0, '#636366'])[1];
const bandMini = (kg) => { const sw = n1(2 + kg / 9), dark = bandCol(kg) === '#3A3A3C'; // czarna guma: jasny obrys, inaczej znika na ciemnym tle
  return `<svg viewBox="0 0 24 36" aria-hidden="true">${dark ? `<rect x="5" y="3" width="14" height="30" rx="7" fill="none" stroke="#8e8e93" stroke-width="${n1(sw + 1.6)}"/>` : ''}<rect x="5" y="3" width="14" height="30" rx="7" fill="none" stroke="${bandCol(kg)}" stroke-width="${sw}"/></svg>`; };
function bandSvg(kg) {
  const c = bandCol(kg), sw = n1(7 + kg / 4);
  return `<svg class="plate-fan kb-fan" viewBox="0 0 120 146" role="img" aria-label="Guma ${kg} kg"><g class="kb">
    <rect x="54" y="2" width="12" height="10" rx="3" fill="url(#gg-cyl)"/>
    <rect x="38" y="10" width="44" height="124" rx="22" fill="none" stroke="${c === '#3A3A3C' ? '#8e8e93' : shadeCol(c, 0.6)}" stroke-width="${sw}"/>
    <rect x="38" y="10" width="44" height="124" rx="22" fill="none" stroke="${c}" stroke-width="${n1(sw - 2.4)}"/>
    <rect x="38" y="10" width="44" height="124" rx="22" fill="none" stroke="#fff" stroke-opacity=".22" stroke-width="1.4" transform="translate(-1.5 -1.5)"/></g></svg>`;
}
// v2.0.2: hantle 3D — sześciokątne głowice z gumy (połysk, faktura), radełkowany uchwyt, cień pod spodem.
// Prosty rzut: obrót 28° wokół pionu (widać czoło prawej głowicy) i 14° z góry; ściany z normalną do widza, cieniowane światłem z lewej góry.
const DB_C = Math.cos(0.4887), DB_S = Math.sin(0.4887), DB_CE = Math.cos(0.2443), DB_SE = Math.sin(0.2443);
const DB_L = (() => { const v = [-0.45, 0.75, 0.62], l = Math.hypot(...v); return v.map((x) => x / l); })();
function dbRot(X, Y, Z) { const x1 = X * DB_C - Z * DB_S, z1 = X * DB_S + Z * DB_C; return [x1, Y * DB_CE - z1 * DB_SE, Y * DB_SE + z1 * DB_CE]; }
function dumbbellSvg(kg, n) {
  const R = n1(19 + Math.min(kg, 50) * 0.55), HL = n1(30 + Math.min(kg, 50) * 0.3), HAN = 58, COL = 5, LT = 2 * HL + HAN + 2 * COL;
  const s = fmt(kg, 2), hasKg = R >= 25, fs = n1(Math.min(R * (hasKg ? 0.72 : 0.9), (1.25 * R) / (0.46 * s.length))), kf = n1(fs * 0.4);
  const hex = []; for (let k = 0; k < 6; k++) { const a = ((30 + 60 * k) * Math.PI) / 180; hex.push([R * Math.sin(a), R * Math.cos(a)]); }
  // zasięg na ekranie (do układu i viewBox)
  const ext = [];
  for (const X of [-LT / 2, LT / 2]) for (const [Y, Z] of hex) { const p = dbRot(X, Y, Z); ext.push([p[0], -p[1]]); }
  const minX = Math.min(...ext.map((p) => p[0])), maxX = Math.max(...ext.map((p) => p[0])), minY = Math.min(...ext.map((p) => p[1])), maxY = Math.max(...ext.map((p) => p[1]));
  const one = maxX - minX, gap = 18, tot = n * one + (n - 1) * gap, W = Math.max(343, tot + 16), H = n1(maxY - minY + 26);
  const shade = (base, nv) => shadeCol(base, 0.42 + 0.78 * Math.max(0, nv[0] * DB_L[0] + nv[1] * DB_L[1] + nv[2] * DB_L[2]));
  let g = '';
  for (let q = 0; q < n; q++) {
    const ox = (W - tot) / 2 + q * (one + gap) - minX, oy = 10 - minY;
    const P = (X, Y, Z) => { const p = dbRot(X, Y, Z); return `${n1(ox + p[0])},${n1(oy - p[1])}`; };
    const poly = (pts, fill, extra = '') => `<polygon points="${pts.join(' ')}" fill="${fill}" ${extra}/>`;
    g += `<g class="db" style="--d:${q * 90}ms"><ellipse cx="${n1(ox)}" cy="${n1(oy + maxY + 6)}" rx="${n1(one * 0.46)}" ry="5" fill="#000" opacity=".6" filter="url(#gg-blur)"/>`;
    const head = (x0, x1, outer) => {
      let h = '';
      for (let k = 0; k < 6; k++) {
        const a = hex[k], b = hex[(k + 1) % 6], nl = Math.hypot(a[0] + b[0], a[1] + b[1]), nv = dbRot(0, (a[0] + b[0]) / nl, (a[1] + b[1]) / nl);
        if (nv[2] <= 0.01) continue;
        const pts = [P(x0, ...a), P(x1, ...a), P(x1, ...b), P(x0, ...b)];
        h += poly(pts, shade('#3a3a3d', nv), 'stroke="#000" stroke-opacity=".35" stroke-width=".8" stroke-linejoin="round"') + poly(pts, '#000', 'filter="url(#gg-grain)"') + poly(pts, 'url(#gg-gloss-v)');
      }
      const nv = dbRot(1, 0, 0); // czoło od strony +X
      h += poly(hex.map(([Y, Z]) => P(x1, Y, Z)), shade('#3a3a3d', nv), 'stroke="#000" stroke-opacity=".4" stroke-width=".8" stroke-linejoin="round"');
      h += poly(hex.map(([Y, Z]) => P(x1, Y * 0.72, Z * 0.72)), 'none', 'stroke="#fff" stroke-opacity=".12" stroke-width="1"');
      if (outer) { // v2.0.3: liczba na czole głowicy, w perspektywie ściany (macierz rzutu płaszczyzny X = x1), wytłoczona w gumie i malowana
        const p0 = dbRot(x1, 0, 0), m = `matrix(${n1(DB_S * 100) / 100} ${n1(-DB_C * DB_SE * 100) / 100} 0 ${n1(DB_CE * 100) / 100} ${n1(ox + p0[0])} ${n1(oy - p0[1])})`;
        const y1 = hasKg ? n1(-(0.7 * fs + 2 + 0.7 * kf) / 2 + 0.7 * fs) : n1(fs * 0.35), y2 = n1(y1 + 2 + 0.7 * kf);
        const T = (fill, dx, dy, ex = '') => `<text x="${dx}" y="${n1(y1 + dy)}" font-size="${fs}" fill="${fill}"${ex} text-anchor="middle">${s}</text>`
          + (hasKg ? `<text x="${dx}" y="${n1(y2 + dy)}" font-size="${kf}" fill="${fill}"${ex} text-anchor="middle" letter-spacing=".08em">KG</text>` : '');
        h += `<g transform="${m}" ${GEAR_FONT}>${T('#000', 0.9, 1.1, ' fill-opacity=".7"')}${T('#fff', -0.5, -0.6, ' fill-opacity=".16"')}${T('#D9D9DE', 0, 0)}${T('#000', 0, 0, ' filter="url(#gg-grain)"')}</g>`;
      }
      return h;
    };
    const cyl = (x0, x1, r, fill, extra = '') => { // walec wzdłuż osi X: pasek z gradientem + czoło (elipsa)
      const a = dbRot(x0, 0, 0), b = dbRot(x1, 0, 0), e = dbRot(x1, 0, 0);
      return `<polygon points="${n1(ox + a[0])},${n1(oy - a[1] - r)} ${n1(ox + b[0])},${n1(oy - b[1] - r)} ${n1(ox + b[0])},${n1(oy - b[1] + r)} ${n1(ox + a[0])},${n1(oy - a[1] + r)}" fill="${fill}" ${extra}/>`
        + `<ellipse cx="${n1(ox + e[0])}" cy="${n1(oy - e[1])}" rx="${n1(r * DB_S)}" ry="${r}" fill="url(#gg-steel)"/>`;
    };
    const xl = -LT / 2, xr = LT / 2;
    g += head(xl, xl + HL, false);
    g += cyl(xl + HL, xl + HL + COL, 9, 'url(#gg-cyl)');
    const hx0 = xl + HL + COL, hx1 = hx0 + HAN;
    g += cyl(hx0, hx1, 5.5, 'url(#gg-cyl)');
    const k0 = dbRot(hx0 + 8, 0, 0), k1 = dbRot(hx1 - 8, 0, 0);
    g += `<polygon points="${n1(ox + k0[0])},${n1(oy - k0[1] - 5.5)} ${n1(ox + k1[0])},${n1(oy - k1[1] - 5.5)} ${n1(ox + k1[0])},${n1(oy - k1[1] + 5.5)} ${n1(ox + k0[0])},${n1(oy - k0[1] + 5.5)}" fill="url(#gg-knurl)"/>`;
    g += cyl(hx1, hx1 + COL, 9, 'url(#gg-cyl)');
    g += head(xr - HL, xr, true) + '</g>';
  }
  return `<svg class="plate-fan db-fan" viewBox="0 0 ${n1(W)} ${H}" role="img" aria-label="${n === 2 ? `2 hantle po ${s} kg` : `Hantel ${s} kg`}">${gearDefs()}${g}</svg>`;
}
// Serie rozgrzewkowe do ciężaru roboczego: z gryfem — pusty gryf, 50%, 70%, 85%; bez gryfu — 50% i 75%.
// v2.0.23: wspólne dla menu ćwiczenia i przycisku „＋ Rozgrzewka”. Ciężar roboczy: wpisany, z podpowiedzi albo z poprzedniego razu.
function addWarmup(w, it) {
  const top = (arr) => Math.max(0, ...arr.filter((s) => !s.warm).map((s) => s.w || 0));
  progressHint(it, w);
  const kg = top(it.sets) || (hintT && hintT.w) || top(prevSets(it.exId, w));
  if (!kg) { toast('Wpisz ciężar roboczy'); return; }
  // v2.2.1 (próba generalna): w trwającym treningu proponowane rozgrzewki jak „Wpisz” — do historii tylko z ✓
  const add = warmupSets(it.exId, kg).map((x) => (w === S.active ? { ...x, auto: 1 } : x));
  if (!add.length) { toast('Ciężar za mały na rozgrzewkę'); return; }
  it.sets = [...add, ...it.sets.filter((s) => !(s.warm && !setValid(s, 'wr')))];
  persist(); render(); toast(`Rozgrzewka: ${add.map((s) => fmt(s.w, 2)).join(' · ')} kg`);
}
function warmupSets(exId, top) {
  const bar = barOf(exId), out = [];
  const steps = bar > 0 ? [[0, 10], [0.5, 5], [0.7, 3], [0.85, 2]] : [[0.5, 10], [0.75, 5]];
  for (const [f, r] of steps) {
    let w = f ? roundKg(top * f, top) : bar;
    if (bar > 0 && w < bar) w = bar;
    if (gearMode(exId) === 'kb') w = [...KB_SIZES].reverse().find((x) => x <= w) || 0; // 2.4.0: kettla tylko w swoich rozmiarach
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
let navAnim = 'tab'; // v2.0: rodzaj przejścia przy najbliższym rysowaniu (pierwsze wejście = jak zmiana karty)
let flyFrom = null; // v2.3.0: stuknięta nazwa, która przeleci w tytuł następnego ekranu
function push(v) {
  const src = reduceMotion() ? null : flyFrom;
  flyFrom = null;
  snapScreen(); // v2.3.0: obraz obecnego ekranu — widać go pod spodem przy przesuwaniu wstecz
  nav.stacks[nav.tab].push(v); navAnim = src ? 'fly' : 'push'; render(true);
  if (src) flyTitle(src);
}
// how === 'swipe': ekran już odjechał za palcem — bez drugiej animacji
function back(how) { nav.stacks[nav.tab].pop(); navAnim = how === 'swipe' ? 'swipe' : 'pop'; render(true); }

function render(scrollTop = false) {
  document.documentElement.classList.remove('no-scroll'); // v2.2.2: tylko Ciało jest bez przewijania (włącza fitBodySlot)
  if (scr) scHide(true); // v2.0.2
  swp = null; swOpenEl = null;
  const v = cur();
  const out = VIEWS[v.view](v);
  const depth = nav.stacks[nav.tab].length;
  const backLabel = out.backLabel || (depth === 1 ? TABNAMES[nav.tab] : 'Wstecz');
  const left = out.left ?? (depth ? `<button class="nav-btn" data-a="back"><svg viewBox="0 0 12 20" aria-hidden="true"><path d="M10 2 2 10l8 8"/></svg>${esc(backLabel)}</button>` : '');
  const prevSeg = navAnim ? null : segState($('#main'));
  // v2.0.17: duży tytuł bez „Wstecz” → bez paska u góry; przycisk z prawej („+”, „Zakończ”) w wierszu tytułu
  const bare = !!out.bare || (!!out.large && !left);
  $('#nav').innerHTML = `<div class="nav-inner"><div class="nav-left">${left}</div><div class="nav-title${out.large ? ' lt' : ''}">${esc(out.title || '')}</div><div class="nav-right">${bare ? '' : out.right || ''}</div></div>`;
  const lt = out.large ? (bare && out.right ? `<div class="lt-row"><h1 class="large-title">${esc(out.title)}</h1><div class="lt-btn">${out.right}</div></div>` : `<h1 class="large-title">${esc(out.title)}</h1>`) : '';
  $('#main').innerHTML = lt + out.body;
  const m = $('#main'), anim = navAnim;
  navAnim = '';
  const moving = !!anim && anim !== 'swipe';
  m.className = 'main' + (moving ? ' enter ' + anim : ''); // v2.0: ruch tylko zaraz po przejściu — zwykłe odświeżenie nic nie powtarza
  $('#nav').classList.toggle('enter', moving);
  $('#nav').classList.toggle('bare', bare); // v2.0.13: Ciało; v2.0.15–17: wszystkie karty z dużym tytułem
  segApply(m, prevSeg);
  drawCharts(m, moving); // v2.0.2: wykres rysuje się, gdy pojawi się na ekranie
  if (moving) motionIn(m, anim === 'fly' ? 'push' : anim);
  if (out.after) out.after(); // np. wstawienie sylwetki 3D
  document.querySelectorAll('.tabbar button').forEach((b) => {
    const on = b.dataset.tab === nav.tab;
    b.classList.toggle('on', on);
    if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
  });
  document.title = out.title && out.title !== 'Siłka' ? `${out.title} · Siłka` : 'Siłka';
  autosize();
  hapTaps();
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
// 2.2.3 (BUILD 4, nagranie Grega): okno od dołu siedzi NAD klawiaturą. iPhone w aplikacji z ikony nie przesuwał ekranu —
// „Waga ciała” (pole z klawiaturą od razu) stała cała pod klawiaturą, widać ją było dopiero po schowaniu klawiatury.
// Wysokość klawiatury = to, co z okna (dok) zostaje pod widocznym obszarem; uwzględnia też przesunięcie widoku przez iPhone'a.
function fitKeyboard() {
  const root = $('#sheet-root'), dock = $('#dock'), vv = window.visualViewport, html = document.documentElement;
  if (!root || !dock || !vv) return;
  const seen = vv.offsetTop + vv.height;
  // klawiatura = widoczny obszar wyraźnie niższy od okna (sam pasek podpowiedzi przy klawiaturze sprzętowej — bez podnoszenia);
  // podniesienie liczone od dołu doku, bo przy obejściu błędu iOS (fixDock) dok bywa wyższy od okna
  const on = window.innerHeight - seen > 120;
  const kb = on ? Math.max(0, Math.round(dock.offsetHeight - seen)) : 0;
  const v = on ? kb + 'px' : '';
  // --kb na <html>: okno od dołu i komunikaty (toast) stają nad klawiaturą; klasa stanu inna niż nazwy klas elementów
  if (html.style.getPropertyValue('--kb') !== v) { if (v) html.style.setProperty('--kb', v); else html.style.removeProperty('--kb'); }
  html.classList.toggle('kb-open', on);
  if (on) showField(document.activeElement, true);
}
// Pole z kursorem widoczne w zmniejszonym oknie — przewijam tylko okno od dołu, nigdy stronę pod nim
// (pola na stronie przewija sam iPhone). afterLift: czekam, aż okno podjedzie nad klawiaturę (przejście, zapas 450 ms).
function showField(a, afterLift) {
  const root = $('#sheet-root');
  const box = a && a !== document.body && root && root.contains(a) && a.closest ? a.closest('.sheet-body') || a.closest('.sheet') : null;
  if (!box) return;
  let done = false;
  const go = () => {
    if (done) return; done = true;
    const r = a.getBoundingClientRect(), b = box.getBoundingClientRect();
    const hd = box.querySelector(':scope > .sheet-head'), top = hd ? hd.getBoundingClientRect().bottom : b.top; // nagłówek przyklejony u góry
    if (r.bottom > b.bottom - 8) box.scrollTop += r.bottom - b.bottom + 16;
    else if (r.top < top + 8) box.scrollTop -= top - r.top + 16;
  };
  const ov = root.firstElementChild;
  if (afterLift && ov) ov.addEventListener('transitionend', function f(e) { if (e.target === ov) { ov.removeEventListener('transitionend', f); go(); } });
  setTimeout(go, afterLift ? 450 : 80);
}
// strzałki ∧ ∨ nad klawiaturą (następne pole) — klawiatura już otwarta, więc bez zmiany rozmiaru; pole też ma być widoczne
document.addEventListener('focusin', (e) => { if (document.documentElement.classList.contains('kb-open')) showField(e.target, false); });
if (window.visualViewport) { visualViewport.addEventListener('resize', fitKeyboard); visualViewport.addEventListener('scroll', fitKeyboard); }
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
const CAL_END_Y = 2050;
// Pucharek z liczbą w czaszy (kalendarz w Historii).
const cupBadge = (n) => `<span class="cal-cup" aria-hidden="true">${IC.trophy}${n > 1 ? `<b>${n > 9 ? '9+' : n}</b>` : ''}</span>`; // BUILD 12 (Greg): ten sam pucharek co przy serii, przyklejony do pierścienia dnia
function calendarCard(byDay, stick) {
  if (ui.calM == null) { const d = new Date(); ui.calM = new Date(d.getFullYear(), d.getMonth(), 1).getTime(); }
  if (!ui.calD) ui.calD = todayISO();
  const first = new Date(ui.calM), y = first.getFullYear(), mo = first.getMonth();
  const days = new Date(y, mo + 1, 0).getDate(), lead = (first.getDay() + 6) % 7; // tydzień od poniedziałku
  const today = todayISO();
  let cells = '', n = 0;
  const kc = []; // v1.13.1: jedzenie z Fitatu — średnia kcal miesiąca (pełne dni, bez dziś)
  // v2.0.2: pierścienie zamiast kropek — zewnętrzny limonkowy = trening, wewnętrzny żółty = kcal względem średniej z 28 dni
  const base = calFoodBase(today);
  let k = 0;
  for (let i = 0; i < lead; i++) cells += '<span class="cal-pad"></span>';
  for (let d = 1; d <= days; d++) {
    const iso = `${y}-${pad(mo + 1)}-${pad(d)}`, ws = byDay[iso] || [];
    if (ws.length) n += ws.length;
    const fd = foodDay(iso), food = fd && fd.kcal > 0;
    if (food && iso < today) kc.push(fd);
    const prn = ws.reduce((a, w) => a + (w.prs || []).length, 0); // 2.4.0 (Greg): pucharek z liczbą rekordów dnia
    const cls = ['cal-day', ws.length ? 'has' : '', iso === today ? 'today' : '', iso === ui.calD ? 'sel' : ''].filter(Boolean).join(' ');
    const label = `${DF_CAL.format(new Date(y, mo, d))}${ws.length ? `, ${ws.length} ${plural(ws.length, 'trening', 'treningi', 'treningów')}` : ''}${prn ? `, ${prn} ${plural(prn, 'rekord', 'rekordy', 'rekordów')}` : ''}${food ? `, ${fd.kcal} kcal` : ''}${iso === today ? ', dziś' : ''}`;
    const goal = food ? kcalGoal(iso) : null, ref = goal || base; // v2.0.11: względem celu z Fitatu (bez celu — średnia z 28 dni)
    const fr = food && ref ? Math.min(1, fd.kcal / ref) : food ? 1 : 0, over = !!goal && fd.kcal > goal * 1.1;
    const rings = ws.length || food ? `<svg class="cr" viewBox="0 0 40 40" aria-hidden="true" style="--k:${k++}">${ws.length ? '<circle class="rg rw" cx="20" cy="20" r="18" pathLength="1" stroke-dasharray="1" stroke="url(#cal-rg)" style="--len:1"/>' : ''}${food ? `<circle class="rft" cx="20" cy="20" r="13.4"/><circle class="rg rf${over ? ' over' : ''}" cx="20" cy="20" r="13.4" pathLength="1" stroke-dasharray="1" stroke-dashoffset="${(1 - fr).toFixed(3)}" style="--len:1"/>` : ''}</svg>` : '';
    cells += `<button class="${cls}" data-a="calDay" data-d="${iso}" aria-label="${esc(label)}" aria-pressed="${iso === ui.calD}">${rings}<span class="n">${d}</span>${prn ? cupBadge(prn) : ''}</button>`;
  }
  const now = new Date(), atNow = y === now.getFullYear() && mo === now.getMonth();
  const atEnd = y > CAL_END_Y || (y === CAL_END_Y && mo >= 11); // v2.0.20 (Greg): przyszłe miesiące do grudnia 2050
  const wd = ['pn', 'wt', 'śr', 'cz', 'pt', 'so', 'nd'].map((x) => `<span>${x}</span>`).join('');
  return `<div class="card cal${stick ? ' cal-stick' : ''}">
    <div class="cal-head">
      <button class="cal-arrow" data-a="calNav" data-v="-1" aria-label="Poprzedni miesiąc"><svg viewBox="0 0 12 20" aria-hidden="true"><path d="M10 2 2 10l8 8"/></svg></button>
      <div class="cal-title"><div class="m">${esc(DF.month.format(first))}</div><div class="c">${n ? `${n} ${plural(n, 'trening', 'treningi', 'treningów')}` : 'bez treningów'}${kc.length ? ` · śr. ${fmt(avg(kc.map((x) => x.kcal)), 0)} kcal` : ''}</div>${kc.length && macroText(macroAvg(kc)) ? `<div class="c">śr. ${esc(macroText(macroAvg(kc)))} g</div>` : ''}</div>
      <button class="cal-arrow" data-a="calNav" data-v="1" aria-label="Następny miesiąc"${atEnd ? ' disabled' : ''}><svg viewBox="0 0 12 20" aria-hidden="true"><path d="M2 2l8 8-8 8"/></svg></button>
    </div>
    <div class="cal-wd" aria-hidden="true">${wd}</div>
    <svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs><linearGradient id="cal-rg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#D4FF3B"/><stop offset="1" stop-color="#30D158"/></linearGradient></defs></svg>
    <div class="cal-grid">${cells}</div>
    ${S.food.length ? `<div class="legend"><span><i class="lr-w"></i>Trening</span><span><i class="lr-f"></i>${S.food.some((x) => x.g > 0) ? 'Kcal do celu' : 'Jedzenie'}</span></div>` : ''}
    ${atNow ? '' : '<button class="cal-today" data-a="calToday">Dziś</button>'}
  </div>`;
}
// Średnia kcal z 28 dni przed dziś (pełne dni z danymi); za mało danych → wszystkie dni z jedzeniem.
// v2.0.11: cel kcal z Fitatu — z tego dnia albo ostatni wcześniejszy (cel rzadko się zmienia), inaczej pierwszy późniejszy.
function kcalGoal(iso) {
  let before = null, after = null;
  for (const x of S.food) if (x.g > 0) { if (x.d <= iso) before = x.g; else if (after == null) after = x.g; }
  return before ?? after;
}
function calFoodBase(today) {
  const from = isoAdd(today, -28), all = S.food.filter((x) => x.kcal > 0);
  const near = all.filter((x) => x.d < today && x.d >= from);
  return avg((near.length >= 3 ? near : all).map((x) => x.kcal));
}
function calendarDay(byDay) {
  const ws = byDay[ui.calD] || [];
  const [y, m, d] = ui.calD.split('-').map(Number);
  let b = `<div class="section-h">${esc(DF.full.format(new Date(y, m - 1, d)))}</div>` + foodLine(ui.calD);
  if (!ws.length) return b + `<div class="card muted cal-none">${IC.moon}Bez treningu</div>`; // v2.0.9: stały księżyc (rysowany animacją był często niewidoczny — zostawało samo „z”, Greg: „jakiś błąd”)
  for (const w of ws) {
    const st = wStats(w), prs = (w.prs || []).length;
    b += `<div class="list cal-w">${swRow('wk', `data-id="${w.id}"`, `<button class="list-row" data-a="openW" data-id="${w.id}"><div class="grow"><div class="t">${esc(wTitle(w))}</div><div class="s">${DF.time.format(w.start)}–${DF.time.format(w.end)} · ${dur(w.end - w.start)} · ${st.sets} ${plural(st.sets, 'seria', 'serie', 'serii')}${prs ? ` · ${IC.trophy} ${prs}` : ''}${w.strava && w.strava.hr ? ` · ♥ ${w.strava.hr}` : ''}</div></div>${CHEV}</button>`)}
      ${w.note ? `<div class="ex-block small muted">${IC.note} ${esc(w.note)}</div>` : ''}${w.items.map((it, i) => exBlock(w, it, i)).join('')}</div>`;
  }
  return b;
}

const VIEWS = {
  workout: () => (S.active ? editorView(S.active, 'active') : workoutHome()),
  edit: (v) => editorView(v.draft, 'edit'),

  history() {
    const byDay = workoutsByDay();
    const top = calendarCard(byDay, true); // v2.0.19 (Greg): kalendarz stoi u góry, przewija się lista pod nim
    // v2.1 (Greg): dni z samym jedzeniem też na liście — razem z treningami, od najnowszego.
    const td = trainDays(), today = todayISO();
    const rows = S.workouts.map((w) => ({ t: w.start, w }));
    for (const x of S.food) if (x.kcal > 0 && !td.has(x.d)) rows.push({ t: dayT(x.d) + 12 * 3600e3, f: x });
    rows.sort((a, c) => c.t - a.t);
    if (!rows.length) return { title: 'Historia', large: true, body: top + emptyState('history', 'Brak treningów') };
    let b = top + calendarDay(byDay), month = '';
    const head = S.food.length ? 'Treningi i jedzenie' : 'Wszystkie treningi';
    for (const r of rows) {
      const m = DF.month.format(r.t);
      if (m !== month) { b += `${month ? '</div>' : `<h2 class="cal-all">${head}</h2>`}<div class="section-h">${esc(m)}</div><div class="list cv days">`; month = m; }
      if (r.f) {
        const x = r.f, mt = macroText(x);
        b += swRow('food', `data-d="${x.d}"`, `<button class="list-row" data-a="foodMenu" data-d="${x.d}"><div class="grow"><div class="t">Jedzenie</div><div class="s">${x.d === today ? 'Dziś' : esc(DF.day.format(dayT(x.d)))} · bez treningu</div><div class="s">${IC.food} ${fmt(x.kcal, 0)} kcal${mt ? ` · ${esc(mt)} g` : ''}</div></div>${CHEV}</button>`);
        continue;
      }
      const w = r.w;
      const st = wStats(w), prs = (w.prs || []).length, fd = foodDay(isoOf(w.start)); // v1.13.2: kcal z dnia treningu
      b += swRow('wk', `data-id="${w.id}"`, `<button class="list-row" data-a="openW" data-id="${w.id}"><div class="grow"><div class="t">${esc(wTitle(w))}</div><div class="s">${esc(DF.day.format(w.start))} · ${dur(w.end - w.start)} · ${st.sets} ${plural(st.sets, 'seria', 'serie', 'serii')}${prs ? ` · ${IC.trophy} ${prs}` : ''}${w.strava && w.strava.hr ? ` · ${IC.heart} ${w.strava.hr}` : ''}</div>${fd && fd.kcal > 0 ? `<div class="s">${IC.food} ${fmt(fd.kcal, 0)} kcal${macroText(fd) ? ` · ${esc(macroText(fd))} g` : ''}</div>` : ''}</div>${CHEV}</button>`);
    }
    return { title: 'Historia', large: true, body: b + '</div>' };
  },

  wdetail(v) {
    const w = S.workouts.find((x) => x.id === v.id);
    if (!w) return { title: 'Trening', body: '<div class="empty">Nie ma takiego treningu</div>' };
    const st = wStats(w), prs = (w.prs || []).length;
    let b = `<p class="subtitle">${esc(DF.full.format(w.start))}, ${DF.time.format(w.start)}–${DF.time.format(w.end)}${w.src ? ` · ${esc(w.src)}` : ''}</p>`;
    b += `<div class="kv">
      <div class="tile"><div class="k">Czas</div><div class="v">${dur(w.end - w.start)}</div></div>
      <div class="tile"><div class="k">Serie robocze</div><div class="v">${st.sets}</div></div>
      <div class="tile"><div class="k">${st.vol ? 'Objętość' : st.km ? 'Dystans' : 'Ćwiczenia'}</div><div class="v">${st.vol ? fmt(st.vol, 0) + ' kg' : st.km ? fmt(st.km, 2) + ' km' : w.items.length}</div></div>
      <div class="tile"><div class="k">Rekordy</div><div class="v">${prs ? IC.trophy + ' ' + prs : '0'}</div></div></div>`;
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
    if (!p) return { title: 'Plan', body: '<div class="empty">Nie ma takiego planu</div>', backLabel: 'Trening' };
    const td = planToday(p); // v1.16
    let b = `<button class="card name-card" data-a="planRename" data-id="${p.id}" aria-label="Zmień nazwę planu"><span class="plan-name">${esc(p.name || 'Plan')}</span>${IC.pen}</button>`;
    p.days.forEach((d, k) => {
      b += `<div class="day-h"><button class="day-name" data-a="planRename" data-id="${p.id}" data-k="${k}">${esc(dayName(d))}</button>${td.d === d && p.days.length > 1 ? `<span class="badge">${td.ok ? 'Na dziś' : 'Następny'}</span>` : ''}<button class="icon-btn" data-a="planRename" data-id="${p.id}" data-k="${k}" aria-label="Zmień nazwę dnia">${IC.pen}</button><button class="icon-btn" data-a="planDayMenu" data-id="${p.id}" data-k="${k}" aria-label="Opcje dnia">⋯</button></div>`;
      if (d.items.length) {
        b += `<div class="list">${d.items.map((x, j) => swRow('pitem', `data-id="${p.id}" data-k="${k}" data-j="${j}"`, `<button class="list-row" data-a="planItemMenu" data-id="${p.id}" data-k="${k}" data-j="${j}"><div class="grow"><div class="t">${esc(exById(x.exId).name)}</div>${x.sup ? `<div class="s">Superseria ${x.sup}</div>` : ''}</div><div class="v">${esc(planItemText(x))}</div></button>`)).join('')}</div>`;
      }
      b += planVoiceHtml(p.id, k); // v1.12.4: dyktowanie ćwiczeń (voice.js)
      b += `<button class="btn btn-tinted" data-a="planAddEx" data-id="${p.id}" data-k="${k}">＋ Dodaj ćwiczenia</button>`;
    });
    b += `<button class="btn btn-tinted" data-a="planDayAdd" data-id="${p.id}">＋ Dodaj dzień</button>`;
    b += `<button class="btn btn-danger" data-a="planDel" data-id="${p.id}">Usuń plan</button>`;
    return { title: p.name || 'Plan', body: b, backLabel: 'Trening' };
  },

  exercises() {
    const b = `<input class="search" type="search" data-f="exq" aria-label="Szukaj ćwiczenia" placeholder="Szukaj ćwiczenia" value="${esc(ui.exq)}" autocomplete="off" enterkeyhint="search"><div id="ex-list">${exList()}</div>`;
    return { title: 'Ćwiczenia', large: true, body: b, right: '<button class="nav-btn" data-a="newEx" aria-label="Nowe ćwiczenie"><svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg></button>' };
  },

  exercise(v) {
    const e = exById(v.id), type = e.type, rec = records(e.id, type), hist = exHistory(e.id);
    let b = `<p class="subtitle">${esc(e.group)} · ${esc(TYPES[type].label)}${e.custom ? ' · własne' : ''}</p>`;
    const goals = goalsOf(e.id); // v1.16: cele (od 2.3.0 kilka na ćwiczenie)
    b += `<div class="list">${!RUNLIKE[type] ? `<button class="list-row" data-a="setupEdit" data-id="${e.id}"><div class="grow"><div class="t">Ustawienia stanowiska</div>${S.setup[e.id] ? `<div class="s">${esc(S.setup[e.id])}</div>` : ''}</div>${CHEV}</button>` : ''}${goals.map((g) => goalRow(e, g, `data-a="goalEdit" data-id="${e.id}" data-gid="${g.i}"`, `Cel: ${esc(goalLabel(e, g))}`)).join('')}${goals.length ? '' : `<button class="list-row" data-a="goalEdit" data-id="${e.id}"><div class="grow"><div class="t">Cel</div></div><div class="v muted">Ustaw</div>${CHEV}</button>`}</div>${goals.length ? `<button class="btn btn-tinted" data-a="goalEdit" data-id="${e.id}">＋ Dodaj cel</button>` : ''}`; // v1.12
    if (!hist.length) {
      b += emptyState('results', 'Brak wyników');
    } else {
      // v2.2.0 (Greg): u góry główny rekord dużą liczbą, zmiana w 30 dni i mini-wykres; pozostałe rekordy niżej w kafelkach
      const hk = PRK[type].find((k) => rec[k]) || REC[type].find((d) => rec[d[0]])?.[0];
      const hd = hk && REC[type].find((d) => d[0] === hk);
      if (hd) {
        const hv = rec[hk], before = records(e.id, type, Date.now() - 30 * 864e5)[hk];
        const imp = before ? improveText(type, hk, hv.v, before.v) : '', cdef = CHART[type].find((d) => d[0] === hk) || CHART[type][0];
        const sp = spark(series(e.id, cdef).slice(-12), cdef[3] === 'min', 'hero-sp');
        b += `<div class="card ex-hero"><div class="eh-k">${IC.trophy}${esc(hd[1])}</div><div class="eh-v">${esc(fmtVal(hv.v, hd[3], hv.s, type))}</div>
          <div class="eh-d">${esc(DF.dayY.format(hv.t))}${imp ? ` · <b>${esc(imp)}</b> w 30 dni` : ''}</div>${sp}</div>`;
      }
      const rest = REC[type].filter((d) => d[0] !== hk);
      if (rest.some((d) => !(d[4] && d[4].includes('opt')) || rec[d[0]])) b += `<div class="section-h">Rekordy</div><div class="kv">${rest.filter((d) => !(d[4] && d[4].includes('opt')) || rec[d[0]]).map(([k, label, , unit]) => `<div class="tile"><div class="k">${label}</div><div class="v">${rec[k] ? esc(fmtVal(rec[k].v, unit, rec[k].s, type)) : '—'}</div><div class="d">${rec[k] ? esc(DF.dayY.format(rec[k].t)) : '&nbsp;'}</div></div>`).join('')}</div>`; // v2.2.0: bez rekordu z góry
      const defs = CHART[type].filter((d) => d[4] !== 'kgp' || S.body.length), m = defs.find((d) => d[0] === ui.metric[e.id]) || defs[0]; // v2.0.10: 1RM z dociążeniem tylko z wagą ciała
      const seg = defs.length > 1 ? `<div class="seg" role="tablist">${defs.map((d) => `<button class="${d === m ? 'on' : ''}" role="tab" aria-selected="${d === m}" data-a="metric" data-id="${e.id}" data-k="${d[0]}">${d[1]}</button>`).join('')}</div>` : '';
      const gts = goals.map((g) => ({ gm: goalMetric(e, g), g })).filter(({ gm, g }) => (gm.k === m[0] || (type === 'wr' && m[0] === 'maxw')) && !goalDoneW(e, g)).map(({ gm, g }) => ({ v: type === 'wr' && m[0] === 'maxw' ? g.w : gm.target, lo: gm.lo })), // 2.3.0: z kilku celów jeden — najbliższy
        gLine = gts.length ? (gts[0].lo ? Math.max(...gts.map((x) => x.v)) : Math.min(...gts.map((x) => x.v))) : null;
      b += `<div class="section-h">Postęp</div><div class="card">${seg}${chart(series(e.id, m), m[4], 'Najlepiej', m[3] === 'min', gLine, { neutral: m[0] === 'e1rm' })}</div>`;
      b += `<div class="section-h">Historia</div><div class="list">${hist.slice(0, 30).map(({ w, sets }) => `<button class="list-row" data-a="openW" data-id="${w.id}"><div class="grow"><div class="t">${esc(DF.day.format(w.start))}</div><div class="sets-ro">${setsText(sets, type)}</div></div>${CHEV}</button>`).join('')}</div>`;
    }
    if (e.custom) b += `<button class="btn btn-gray" data-a="editEx" data-id="${e.id}">Edytuj ćwiczenie</button><button class="btn btn-danger" data-a="delEx" data-id="${e.id}">Usuń ćwiczenie</button>`;
    return { title: e.name, large: true, body: b };
  },

  records() {
    const last = recentPRs(), best = bestResults();
    let b = '';
    if (!best.length) return { title: 'Rekordy', large: true, backLabel: 'Profil', body: `<div class="card"><div class="empty-in">${emptyIcon('results', 'sm')}<p class="muted">Brak wyników</p></div></div>` };
    if (last.length) b += `<div class="section-h">Ostatnio pobite</div><div class="list">${last.slice(0, 20).map(prRow).join('')}</div>`;
    b += `<div class="section-h">Najlepsze wyniki</div><div class="list">${best.map((x) => `<button class="list-row" data-a="openEx" data-id="${x.id}"><div class="grow"><div class="t">${esc(x.name)}</div><div class="s">${esc(x.what)} · ${esc(DF.dayY.format(x.t))}</div></div><div class="v">${esc(x.v)}</div>${CHEV}</button>`).join('')}</div>`;
    return { title: 'Rekordy', large: true, backLabel: 'Profil', body: b };
  },
  meas(v) {
    const def = measDef(v.k) || MEAS[0], [k, label, lr] = def;
    const side = lr ? (ui.metric['meas-' + k] || 'L') : '';
    const key = k + side, arr = measSeries(key);
    let b = '';
    if (lr) b += `<div class="seg" role="tablist">${[['L', 'Lewa'], ['R', 'Prawa']].map(([s, t]) => `<button class="${s === side ? 'on' : ''}" role="tab" aria-selected="${s === side}" data-a="measSide" data-k="${k}" data-s="${s}">${t}</button>`).join('')}</div>`;
    if (!arr.length) b += emptyState('meas', 'Brak pomiarów');
    else {
      b += `<div class="card">${chart(arr.map((x) => ({ t: dayT(x.d), v: x.v })), 'cm', 'Najwięcej', false, null, { neutral: true })}</div>`;
      b += `<div class="section-h">Historia</div><div class="list">${arr.slice().reverse().map((x, i, a) => {
        const p = a[i + 1], df = p ? x.v - p.v : 0;
        return swRow('meas', `data-d="${x.d}"`, `<button class="list-row" data-a="measMenu" data-d="${x.d}"><div class="grow">${esc(DF.dayY.format(dayT(x.d)))}</div>${p && Math.abs(df) >= 0.05 ? `<div class="muted small">${df > 0 ? '+' : '−'}${fmt(Math.abs(df), 1)}</div>` : ''}<div class="v">${fmt(x.v, 1)} cm</div></button>`);
      }).join('')}</div>`;
    }
    b += '<button class="btn btn-tinted" data-a="addMeas">＋ Dodaj pomiary</button>';
    return { title: label, large: true, body: b, backLabel: 'Profil' };
  },

  me() {
    // 2.4.0 (Greg: „przeprojektuj Profil, żeby było optymalniej”): od góry to, co sprawdzane najczęściej —
    // podsumowanie, rekordy, ciało, jedzenie; potem ustawienia, kopia, o aplikacji i dodatki.
    let b = backupBanner();
    const totalSets = S.workouts.reduce((a, w) => a + wStats(w).sets, 0), first = S.workouts[S.workouts.length - 1];
    b += `<div class="kv me-kv">
      <div class="tile"><div class="k">Treningi</div><div class="v">${S.workouts.length}</div></div>
      <div class="tile"><div class="k">Serie robocze</div><div class="v">${totalSets}</div></div>
      <div class="tile"><div class="k">Rekordy</div><div class="v">${prCount()}</div></div>
      <div class="tile"><div class="k">Od</div><div class="v me-since">${first ? esc(DF.dayY.format(first.start)) : '—'}</div></div></div>`;
    b += recordsSection();
    const bw = [...S.body].sort((a, c) => a.d.localeCompare(c.d));
    const last = bw[bw.length - 1], prev = bw[bw.length - 2];
    b += '<div class="section-h">Waga ciała</div><div class="card">';
    if (last) {
      const diff = prev ? last.kg - prev.kg : null;
      b += `<div style="display:flex;align-items:baseline;gap:10px"><div style="font-size:28px;font-weight:700">${fmt(last.kg, 1)} kg</div>${diff != null && Math.abs(diff) >= 0.05 ? `<div class="muted">${diff > 0 ? '+' : '−'}${fmt(Math.abs(diff), 1)} kg</div>` : ''}</div>`;
      b += `<div class="small muted" style="margin-bottom:8px">${esc(DF.dayY.format(dayT(last.d)))}</div>`;
      if (bw.length > 1) b += chart(bw.map((x) => ({ t: dayT(x.d), v: x.kg })), 'kg', 'Najwięcej', false, null, { neutral: true });
    } else {
      b += `<div class="empty-in">${emptyIcon('weight', 'sm')}<p class="muted">Brak pomiarów</p></div>`;
    }
    b += '<button class="btn btn-tinted" data-a="addBody">＋ Dodaj pomiar</button></div>';
    if (bw.length) b += `<div class="list">${bw.slice(-3).reverse().map((x) => swRow('bw', `data-d="${x.d}"`, `<button class="list-row" data-a="bodyMenu" data-d="${x.d}"><div class="grow">${esc(DF.dayY.format(dayT(x.d)))}</div><div class="v">${fmt(x.kg, 1)} kg</div></button>`)).join('')}</div>`;

    b += measSection();
    b += foodSection();

    b += `<div class="section-h">Ustawienia</div><div class="list"><button class="list-row" data-a="weekGoal"><div class="grow"><div class="t">Cel tygodnia</div></div><div class="muted">${S.weekGoal} ${plural(S.weekGoal, 'dzień', 'dni', 'dni')}</div>${CHEV}</button></div>`;

    b += `<div class="section-h">Kopia zapasowa</div><div class="card"><p>${S.lastBackup ? `Ostatnia: <b>${esc(DF.dayY.format(Date.parse(S.lastBackup)))}</b> (${daysAgoText(Date.parse(S.lastBackup))})` : 'Brak kopii'}</p>
      <div class="btn-row"><button class="btn btn-tinted" data-a="quickBackup">Zrób kopię</button><button class="btn btn-gray" data-a="restore">Przywróć</button></div></div>`;

    b += `<div class="section-h">O aplikacji</div><button class="card brand-card" data-a="checkUpdate" aria-label="Siłka, wersja ${VERSION}. Sprawdź aktualizację"><svg viewBox="0 0 1024 1024" aria-hidden="true"><defs><linearGradient id="lg-bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2C2C2E"/><stop offset="1" stop-color="#050505"/></linearGradient><linearGradient id="lg-r" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#D4FF3B"/><stop offset="1" stop-color="#30D158"/></linearGradient></defs><rect width="1024" height="1024" fill="url(#lg-bg)"/><circle cx="512" cy="512" r="330" fill="none" stroke="#1E3B14" stroke-width="118"/><path d="M512 182 A330 330 0 1 1 198.1 410.0" fill="none" stroke="url(#lg-r)" stroke-width="118" stroke-linecap="round"/><g transform="translate(512 512) scale(0.46)" fill="#fff"><rect x="-420" y="-35" width="840" height="70" rx="35"/><rect x="-322" y="-165" width="72" height="330" rx="24"/><rect x="-388" y="-115" width="56" height="230" rx="20"/><rect x="250" y="-165" width="72" height="330" rx="24"/><rect x="332" y="-115" width="56" height="230" rx="20"/></g></svg><div class="grow"><div class="brand-name">Siłka</div><div class="small muted">Wersja ${VERSION}</div></div><span class="upd small muted" aria-live="polite">Sprawdź</span>${CHEV}</button>`;
    if (persisted === false) b += '<div class="list"><div class="list-row"><div class="grow">Trwałe przechowywanie</div><div class="v">niepotwierdzone</div></div></div>'; // pokazuję tylko, gdy coś jest nie tak

    // v2.0.3: Skróty do pobrania (dla każdego, komu Greg wyśle adres). 2.4.0 (Greg): pod „Siłka”, sekcja „Dodatki”;
    // instrukcja Stuknięcia w tył tylko, gdy Skrótu jeszcze nie ma.
    const scs = SHORTCUT_FILES.filter((f) => f.k !== 'copy'), need = scs.some((f) => !(scState(f.k) || {}).ok);
    b += `<div class="section-h">Dodatki</div><div class="list">${scs.map((f) => { const st = scState(f.k); return `<a class="list-row sc-get" href="${scUrl(f)}" download="${esc(f.name)}.shortcut" data-a="scGet" data-k="${f.k}" aria-label="${st ? `${f.name}, ${st.ok ? 'masz już' : 'pobrany'}` : `Pobierz Skrót ${f.name}`}"><span class="sc-ic" aria-hidden="true">${f.ic}</span><div class="grow"><div class="t">${scLabel(f.name)}</div>${st ? `<div class="s sc-have">✓ ${st.ok ? 'Masz już' : 'Pobrany'}${st.t ? ` · ${esc(daysAgoText(st.t))}` : ''}</div>` : `<div class="s">${f.sub}</div>`}</div><span class="row-btn${st ? ' gray' : ''}">${st ? 'Ponownie' : 'Pobierz'}</span></a>`; }).join('')}</div>`;
    if (need) b += '<p class="section-f">Pobierz → Dodaj skrót. Zrzut: Ustawienia → Dostępność → Dotyk → Stuknięcie w tył → Dwukrotne stuknięcie → Zrzuty ze Stravy i Fitatu.</p>';
    b += '<p class="section-f credit">Model ciała: BodyParts3D, © The Database Center for Life Science, CC BY 4.0 (<a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener">licencja</a>), zmodyfikowany.</p>';
    return { title: 'Profil', large: true, body: b };
  },
};

// ---------- Rekordy (2.4.0, Greg: „w Profilu oddzielna sekcja z Rekordami”) ----------
function recentPRs(n = Infinity) { // pobite rekordy, najnowsze pierwsze (S.workouts: od najnowszego)
  const out = [];
  for (const w of S.workouts) {
    const by = new Map(); // jedno ćwiczenie w jednym treningu = jeden wiersz
    for (const p of w.prs || []) { const l = prLabel(p), g = by.get(p.exId); if (g) g.what += ` · ${l.what}: ${l.v}`; else by.set(p.exId, { name: l.name, what: `${l.what}: ${l.v}`, exId: p.exId, t: w.start }); }
    for (const g of by.values()) { if (out.length >= n) return out; out.push(g); }
  }
  return out;
}
const prCount = () => S.workouts.reduce((a, w) => a + (w.prs || []).length, 0);
function bestResults() { // najlepszy wynik każdego ćwiczenia (główna miara rodzaju), od najświeższego
  const ids = [...new Set(S.workouts.flatMap((w) => w.items.map((it) => it.exId)))], out = [];
  for (const id of ids) {
    const e = exById(id), type = e.type;
    if (!REC[type]) continue;
    const rec = records(id, type), d = REC[type].find(([k]) => PRK[type].includes(k) && rec[k]) || REC[type].find(([k]) => rec[k]);
    if (!d) continue;
    const r = rec[d[0]];
    out.push({ id, name: e.name, what: d[1], v: fmtVal(r.v, d[3], r.s, type), t: r.t });
  }
  return out.sort((a, b) => b.t - a.t);
}
const prRow = (x) => `<button class="list-row" data-a="openEx" data-id="${x.exId || x.id}"><span class="pr-ic" aria-hidden="true">${IC.trophy}</span><div class="grow"><div class="t">${esc(x.name)}</div><div class="s">${esc(x.what)}</div></div><div class="v small">${esc(scDate(x.t))}</div>${CHEV}</button>`;
function recordsSection() {
  const n = prCount(), last = recentPRs(3);
  let b = '<div class="section-h">Rekordy</div>';
  if (!last.length) return b + `<div class="card"><div class="empty-in">${emptyIcon('results', 'sm')}<p class="muted">Brak rekordów</p></div></div>`;
  return b + `<div class="list">${last.map(prRow).join('')}<button class="list-row" data-a="openRecords"><div class="grow">Wszystkie rekordy</div><div class="v">${n}</div>${CHEV}</button></div>`;
}

// ---------- Pomiary ciała (v1.9) ----------
function measValText(k, lr) {
  // Pod nazwą: zmiana od poprzedniego pomiaru (dla par też, która strona). Po prawej krótko, żeby wiersz się mieścił.
  if (!lr) { const a = measSeries(k); return a.length ? { v: `${fmt(a[a.length - 1].v, 1)} cm`, df: measDiff(a) && `${measDiff(a)} cm` } : null; }
  const L = measSeries(k + 'L'), R = measSeries(k + 'R');
  if (!L.length && !R.length) return null;
  const val = (a) => (a.length ? fmt(a[a.length - 1].v, 1) : '—');
  const dfs = [measDiff(L) && `L ${measDiff(L)}`, measDiff(R) && `P ${measDiff(R)}`].filter(Boolean).join(' · ');
  return { v: `${val(L)} / ${val(R)} cm`, df: dfs ? `${dfs} cm` : 'lewa / prawa' }; // v2.0.16: „lewa / prawa · L … · P …” ucinało się na iPhonie — litery L/P wystarczą
}
// v2.0.19 (wybór Grega: wariant 3): po dotknięciu mięśnia — obwód tej partii w wierszu pod sylwetką.
const GROUP_MEAS = {
  Klatka: 'chest', 'Przód barków': 'shoulders', 'Bok i tył barków': 'shoulders', Biceps: 'arm', Triceps: 'arm',
  Przedramiona: 'fore', Brzuch: 'waist', 'Pośladki': 'hips', 'Przód uda': 'thigh', 'Tył uda': 'thigh', Przywodziciele: 'thigh', 'Łydki': 'calf',
};
function groupMeasHtml(g) {
  const k = GROUP_MEAS[g], m = k && MEAS.find((x) => x[0] === k);
  if (!m) return '';
  const t = measValText(k, !!m[2]);
  if (!t) return '';
  return `<span class="b3-ms"><b>${esc(t.v)}</b><span>${esc(m[1].toLowerCase())}${m[2] ? ' L / P' : ''}</span></span>`;
}
// v2.0.23 (wybór Grega): ekran partii — wykres obwodu z pomiarów (ramię dla bicepsa i tricepsa itd.); bez pomiarów nic.
function groupMeasCard(g) {
  const k = GROUP_MEAS[g], m = k && MEAS.find((x) => x[0] === k);
  if (!m) return '';
  const lr = !!m[2], side = lr ? (ui.metric['meas-' + k] || 'L') : '';
  if (!(lr ? measSeries(k + 'L').length || measSeries(k + 'R').length : measSeries(k).length)) return '';
  const arr = measSeries(k + side);
  let b = `<div class="section-h">Obwód · ${esc(m[1].toLowerCase())}</div><div class="card">`;
  if (lr) b += `<div class="seg" role="tablist">${[['L', 'Lewa'], ['R', 'Prawa']].map(([s, t]) => `<button class="${s === side ? 'on' : ''}" role="tab" aria-selected="${s === side}" data-a="measSide" data-k="${k}" data-s="${s}">${t}</button>`).join('')}</div>`;
  b += arr.length ? chart(arr.map((x) => ({ t: dayT(x.d), v: x.v })), 'cm', 'Najwięcej', false, null, { neutral: true }) : emptyChart();
  b += `</div><div class="list"><button class="list-row" data-a="openMeas" data-k="${k}"><div class="grow">Wszystkie pomiary</div>${CHEV}</button></div>`;
  return b;
}
function measSection() {
  let b = '<div class="section-h">Pomiary ciała</div>';
  if (!S.meas.length) {
    return b + `<div class="card"><div class="empty-in">${emptyIcon('meas', 'sm')}<p class="muted">Brak pomiarów</p></div><button class="btn btn-tinted" data-a="addMeas">＋ Dodaj pomiary</button></div>`; // 2.2.3: jak „Waga ciała”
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

// v2.0.1: pierścień tygodnia — dni z treningiem od poniedziałku względem celu (S.weekGoal). Dotknięcie = zmiana celu.
function weekDays(a = weekStart()) { return new Set(S.workouts.filter((w) => w.start >= a && w.start < a + 7 * 86400e3 + 3600e3).map((w) => isoOf(w.start))); }
// v2.0.14 (wybór Grega, wariant 5): nagłówek Ciała — logo, nazwa, dni tygodnia z treningiem i „n z cel” (dotknięcie → cel tygodnia)
function logoSvg(id, s) {
  return `<svg width="${s}" height="${s}" viewBox="112 112 800 800" aria-hidden="true"><defs><linearGradient id="${id}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#D4FF3B"/><stop offset="1" stop-color="#30D158"/></linearGradient></defs><circle cx="512" cy="512" r="330" fill="none" stroke="#1E3B14" stroke-width="118"/><path d="M512 182 A330 330 0 1 1 198.1 410.0" fill="none" stroke="url(#${id})" stroke-width="118" stroke-linecap="round"/><g transform="translate(512 512) scale(0.46)" fill="#fff"><rect x="-420" y="-35" width="840" height="70" rx="35"/><rect x="-322" y="-165" width="72" height="330" rx="24"/><rect x="-388" y="-115" width="56" height="230" rx="20"/><rect x="250" y="-165" width="72" height="330" rx="24"/><rect x="332" y="-115" width="56" height="230" rx="20"/></g></svg>`;
}
function bodyHead() {
  const a = weekStart(), goal = S.weekGoal || 3, days = weekDays(a), n = days.size, done = n >= goal, today = todayISO();
  const dots = ['Pn', 'Wt', 'Śr', 'Cz', 'Pt', 'So', 'Nd'].map((l, i) => {
    const d = isoOf(a + i * 86400e3 + 12 * 3600e3);
    return `<span class="${days.has(d) ? 'on' : ''}${d === today ? ' today' : ''}" style="--k:${i}"><i>${l}</i></span>`;
  }).join('');
  const word = goal === 1 ? 'dnia' : 'dni';
  return `<div class="bh"><div class="bh-top">${logoSvg('bh-g', 34)}<h1 class="bh-name">Siłka</h1>
    <button class="bh-week${done ? ' done' : ''}" data-a="weekGoal" aria-label="Ten tydzień: ${n} z ${goal} ${word}${done ? ', cel zrobiony' : ''}. Zmień cel"><span class="bh-days" aria-hidden="true">${dots}</span><span class="bh-pill" aria-hidden="true">${done ? '✓ ' : ''}<b>${n} z ${goal}</b></span></button></div></div>`;
}
function weekRing() {
  const a = weekStart(), goal = S.weekGoal || 3, days = weekDays(a), n = days.size, done = n >= goal, today = todayISO();
  const p = Math.min(1, n / goal);
  // v2.2.3 (Greg): dni tygodnia wyglądają jak na Ciele (kółka ze skrótem dnia)
  const dots = ['Pn', 'Wt', 'Śr', 'Cz', 'Pt', 'So', 'Nd'].map((l, i) => {
    const d = isoOf(a + i * 86400e3 + 12 * 3600e3);
    return `<span class="${days.has(d) ? 'on' : ''}${d === today ? ' today' : ''}" style="--k:${i}"><i>${l}</i></span>`;
  }).join('');
  const word = goal === 1 ? 'dnia' : 'dni'; // v2.0.8: pierścień liczy dni z treningiem, nie treningi (było „2 z 3 treningów” obok kafelka „Treningi 3”)
  return `<button class="card week-card${done ? ' done' : ''}" data-a="weekGoal" aria-label="Ten tydzień: ${n} z ${goal} ${word}${done ? ', cel zrobiony' : ''}. Zmień cel">
    <div class="week-ring" aria-hidden="true"><svg viewBox="0 0 64 64"><defs><linearGradient id="wk-g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#D4FF3B"/><stop offset="1" stop-color="#30D158"/></linearGradient></defs><circle class="ring-track" cx="32" cy="32" r="26" stroke-width="8"/>${n ? `<circle class="ring-fill" cx="32" cy="32" r="26" stroke-width="8" stroke="url(#wk-g)" pathLength="1" stroke-dasharray="1" stroke-dashoffset="${(1 - p).toFixed(3)}" style="--len:1"/>` : ''}</svg><span class="c">${done ? '✓' : n}</span></div>
    <div class="grow"><div class="wk-k">${done ? 'Cel tygodnia zrobiony' : 'Ten tydzień'}</div><div class="wk-v"><b>${n}</b> z ${goal} <span>${word}</span></div><div class="bh-days wk-dd" aria-hidden="true">${dots}</div></div></button>`;
}
// v2.0.8: „Powtórz trening” bez dubli (ten sam dzień planu albo te same ćwiczenia = jeden wiersz)
function uniqueRecent(n) {
  const seen = new Set(), out = [];
  for (const w of S.workouts) {
    const k = w.plan ? `p:${w.plan.p}:${w.plan.d}` : w.items.map((it) => it.exId).join(',');
    if (seen.has(k)) continue;
    seen.add(k); out.push(w);
    if (out.length >= n) break;
  }
  return out;
}
function workoutHome() {
  let b = installHint() + backupBanner();
  b += weekRing();
  b += '<button class="btn btn-primary" data-a="start">Rozpocznij trening</button>';
  b += '<button class="btn btn-gray" data-a="stravaPaste">Wklej ze Stravy</button>'; // v2.0.8: jedna główna akcja na ekranie; 2.2.3: szary jak w szczegółach treningu (był link)
  b += plansSection();
  b += goalsSection(); // v1.16
  if (S.workouts.length) {
    const wk = weekStats(), pw = weekStats(-1);
    const prevTxt = pw.n ? `Poprzedni tydzień: ${pw.vol ? fmt(pw.vol, 0) + ' kg · ' : ''}${pw.sets} ${plural(pw.sets, 'seria', 'serie', 'serii')}` : 'Poprzedni tydzień: bez treningu';
    // v2.2.0 (Greg): pod liczbą linia 8 ostatnich tygodni (ostatni punkt = ten tydzień)
    const h8 = Array.from({ length: 8 }, (_, i) => weekStats(i - 7)).map((x) => ({ ...x, time: x.ws.reduce((a, w) => a + (w.end - w.start), 0) }));
    const sp8 = (f) => spark(h8.map((x) => ({ v: f(x) })), false);
    b += `<div class="section-h">Ten tydzień</div><div class="kv"><div class="tile"><div class="k">Czas</div><div class="v">${wk.ws.length ? dur(wk.ws.reduce((a, w) => a + (w.end - w.start), 0)) : '—'}</div>${sp8((x) => x.time)}</div><div class="tile"><div class="k">Serie robocze</div><div class="v">${wk.sets}</div>${sp8((x) => x.sets)}</div>
      ${wk.vol || pw.vol || !(wk.km || pw.km) ? `<div class="tile wide"><div class="k">Objętość</div><div class="v">${fmt(wk.vol, 0)} kg</div>${sp8((x) => x.vol)}<div class="d">${esc(prevTxt)}</div></div>` : ''}${wk.km || pw.km ? `
      <div class="tile wide"><div class="k">Dystans</div><div class="v">${fmt(wk.km, 1)} km</div>${sp8((x) => x.km)}<div class="d">Poprzedni tydzień: ${pw.km ? fmt(pw.km, 1) + ' km' : '—'}</div></div>` : ''}</div>`;
    b += weekPRSection(wk.ws);
    const gv = groupVolume(wk.ws).filter((r) => !['Kardio', 'Inne', 'Całe ciało'].includes(r.g)); // v2.0.8: tylko mięśnie (kardio ma kafelek Dystans)
    if (gv.length) b += `<div class="section-h">Partie w tym tygodniu</div>${groupVolList(gv)}`;
    b += neglectedList(); // v2.2.2: przeniesione z Ciała — karta Ciało stała, bez przewijania (Greg)
    b += `<div class="section-h">Powtórz trening</div><div class="list">${uniqueRecent(4).map((w) => `<div class="list-row"><button class="grow" style="text-align:left;min-width:0" data-a="openW" data-id="${w.id}"><div class="t">${esc(wTitle(w))}</div><div class="s">${esc(DF.day.format(w.start))} · ${w.items.length} ${plural(w.items.length, 'ćwiczenie', 'ćwiczenia', 'ćwiczeń')}</div></button><button class="row-btn" data-a="repeat" data-id="${w.id}">Powtórz</button></div>`).join('')}</div>`;
    b += `<p class="section-f">Ostatni trening: ${daysAgoText(S.workouts[0].start)}</p>`;
  }
  return { title: 'Trening', large: true, body: b };
}

// v1.12: plany na karcie Trening — nazwa planu otwiera edycję, „Start” uruchamia dzień (od razu tabele serii).
function plansSection() {
  let b = '<div class="section-h">Plany</div>';
  const rs = S.plans.length ? recoveryStatus() : null;
  for (const p of S.plans) {
    const td = planToday(p, rs); // v1.16: „Na dziś” wg regeneracji; dzień po kolei pokazuje, co jeszcze zmęczone
    const badge = (d) => (td.d === d && p.days.length > 1 ? ` <span class="badge${td.ok ? '' : ' gray'}">${td.ok ? 'Na dziś' : 'Następny'}</span>` : '');
    const tired = (d) => (td.d === d ? tiredLine(td.tired) : td.seq === d ? tiredLine(td.seqTired) : '');
    b += `<div class="list"><button class="list-row" data-a="openPlan" data-id="${p.id}"><div class="grow"><div class="t">${esc(p.name || 'Plan')}</div></div><div class="v muted">Edytuj</div>${CHEV}</button>`;
    b += p.days.map((d, k) => swRow('pday', `data-id="${p.id}" data-k="${k}"`, `<div class="list-row"><div class="grow"><div class="t">${esc(dayName(d))}${badge(d)}</div><div class="s">${esc(dayText(d))}</div>${tired(d)}</div>${d.items.length ? `<button class="row-btn" data-a="planStart" data-p="${p.id}" data-d="${d.id}">Start</button>` : ''}</div>`)).join('');
    b += '</div>';
  }
  return b + '<button class="btn btn-tinted" data-a="newPlan">＋ Nowy plan</button>';
}

function editorView(w, mode) {
  let b = mode === 'active'
    ? `<div class="timer" id="elapsed" data-start="${w.start}"></div>${typeof voiceFieldHtml === 'function' ? voiceFieldHtml() : ''}` // v1.7: pole dyktowania nad listą ćwiczeń
    : `<p class="subtitle" style="margin-top:6px">${esc(DF.full.format(w.start))}</p>`;
  const noteCard = `<div class="card note-card"><textarea class="note" data-f="wnote" rows="1" placeholder="Notatka do treningu">${esc(w.note || '')}</textarea></div>`; // v2.0.8: pod ćwiczeniami — na górze odsuwała pierwszą serię
  w.items.forEach((it, i) => { b += itemCard(w, it, i, mode); });
  if (mode === 'active') {
    b += '<button class="btn btn-tinted" data-a="addEx">＋ Dodaj ćwiczenie</button>' + noteCard;
    b += '<button class="btn btn-primary" data-a="finish">Zakończ trening</button><button class="btn btn-danger" data-a="cancelW">Anuluj trening</button>';
    return { title: (w.plan && w.plan.name) || 'Trening', large: true, body: b, right: '<button class="nav-btn bold" data-a="finish">Zakończ</button>' };
  }
  b += '<button class="btn btn-tinted" data-a="addEx">＋ Dodaj ćwiczenie</button>' + noteCard;
  b += '<button class="btn btn-primary" data-a="saveEdit">Zapisz zmiany</button>';
  return { title: 'Edycja treningu', body: b, backLabel: 'Anuluj', right: '<button class="nav-btn bold" data-a="saveEdit">Zapisz</button>' };
}

function f2In(s, type) {
  const f = TYPES[type].f2, v = s[f];
  if (v == null) return '';
  return f === 't' ? fmtTime(v) : fmtIn(v);
}

const CLOCK = '<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="9" r="5.6"/><path d="M8 6.2V9l1.8 1.2M6.4 1.6h3.2"/></svg>';
// v2.0.8: ikony zamiast emoji — jeden kolor, kreska jak w iOS (emoji wyglądały tanio obok reszty interfejsu)
const IC = {
  pen: '<svg class="ic ic-pen" viewBox="0 0 16 16" aria-hidden="true"><path d="M10.6 2.6l2.8 2.8-7.6 7.6-3.4.6.6-3.4zM9.2 4l2.8 2.8"/></svg>',
  food: '<svg class="ic" viewBox="0 0 16 16" aria-hidden="true"><path d="M3.8 1.8v4.3a1.7 1.7 0 0 0 3.4 0V1.8M5.5 1.8v12.4M12 14.2V1.8c-1.7.7-2.6 2.5-2.6 4.8v2.5H12"/></svg>',
  trophy: '<svg class="ic ic-gold" viewBox="0 0 16 16" aria-hidden="true"><path d="M4.7 2h6.6v3.7a3.3 3.3 0 0 1-6.6 0zM4.7 3.3H2.5v.9a2.3 2.3 0 0 0 2.3 2.3M11.3 3.3h2.2v.9a2.3 2.3 0 0 1-2.3 2.3M8 9v2.4M5.5 14h5M6.4 14l.4-2.6h2.4l.4 2.6"/></svg>',
  up: '<svg class="ic ic-acc" viewBox="0 0 16 16" aria-hidden="true"><path d="M1.8 11.6l4.1-4.1 3 3 5.3-5.6M10.2 4.9h4v4"/></svg>',
  note: '<svg class="ic" viewBox="0 0 16 16" aria-hidden="true"><rect x="2.8" y="2.2" width="10.4" height="11.6" rx="2"/><path d="M5.4 5.6h5.2M5.4 8h5.2M5.4 10.4h3"/></svg>',
  gear: '<svg class="ic" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="2.3"/><path d="M8 1.5v2M8 12.5v2M1.5 8h2M12.5 8h2M3.4 3.4l1.4 1.4M11.2 11.2l1.4 1.4M3.4 12.6l1.4-1.4M11.2 4.8l1.4-1.4"/></svg>',
  moon: '<svg class="ic" viewBox="0 0 16 16" aria-hidden="true"><path d="M10.6 2.2a5.9 5.9 0 1 0 3.2 9.4A5.2 5.2 0 0 1 10.6 2.2z"/></svg>',
  target: '<svg class="ic ic-acc" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="6.2"/><circle cx="8" cy="8" r="3.6"/><circle cx="8" cy="8" r="1" fill="currentColor"/></svg>', // v2.0.22
  done: '<svg class="ic ic-acc" viewBox="0 0 16 16" aria-hidden="true"><path d="M3.4 8.4l3 3 6.2-6.6"/></svg>', // v2.0.22
  ask: '<svg class="ic ic-mute" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="6.2"/><path d="M6.2 6.3a1.9 1.9 0 1 1 2.6 1.8c-.5.2-.8.6-.8 1.1v.5"/><circle cx="8" cy="11.4" r=".5" fill="currentColor"/></svg>', // 2.2.3: dyktowanie (było ❓)
  warn: '<svg class="ic ic-warn" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 2.2 14.3 13H1.7z"/><path d="M8 6.4v3.1"/><circle cx="8" cy="11.3" r=".5" fill="currentColor"/></svg>', // 2.2.3: dyktowanie (było ⚠️)
  heart: '<svg class="ic ic-heart" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 13.8S1.8 10.1 1.8 5.8A3.1 3.1 0 0 1 8 4.3a3.1 3.1 0 0 1 6.2 1.5c0 4.3-6.2 8-6.2 8z"/></svg>',
};
// v2.0.22: rekordy w podsumowaniu — jedno ćwiczenie = jeden wiersz (wcześniej nazwa powtarzała się przy każdym rekordzie)
// v2.1.1 (Greg: „dodaj rekordy do podsumowania tygodnia”): rekordy z treningów tygodnia — na ćwiczenie i miarę
// najlepszy wynik tygodnia, „było” = wynik sprzed tygodnia. Wiersz → ekran ćwiczenia.
function weekPRs(ws) {
  const m = new Map();
  for (const w of ws.slice().sort((a, b) => a.start - b.start)) {
    for (const p of computePRs(w)) { // liczone na świeżo — zapisane w.prs bywają sprzed zmiany rodzaju ćwiczenia
      const k = p.exId + '|' + p.k, o = m.get(k);
      if (o) o.v = p.v; else m.set(k, { ...p });
    }
  }
  const beaten = (p) => { // 2.4.0: ta sama zasada co przy seriach — liczy się tylko niepobity wynik
    if (!String(p.k).startsWith('rep:')) return false;
    const r = +p.k.slice(4), type = exById(p.exId).type;
    return ws.some((w) => exSets(w, p.exId).some((s) => working(s, type) && kgOf(s) >= p.v && s.r >= r && (kgOf(s) > p.v || s.r > r)));
  };
  const out = [...m.values()].filter((p) => exById(p.exId) && !beaten(p) && (String(p.k).startsWith('rep:') || REC[exById(p.exId).type].some((x) => x[0] === p.k))).map((p) => ({ ...prLabel(p), exId: p.exId, imp: String(p.k).startsWith('rep:') ? (p.old != null && p.v > p.old ? `+${fmt(p.v - p.old, 2)} kg` : '') : improveText(exById(p.exId).type, p.k, p.v, p.old) }));
  const g = new Map();
  for (const p of out) { if (!g.has(p.exId)) g.set(p.exId, { id: p.exId, name: p.name, items: [] }); g.get(p.exId).items.push(p); }
  return [...g.values()];
}
function weekPRSection(ws) {
  const gs = weekPRs(ws);
  if (!gs.length) return '';
  const n = gs.reduce((a, x) => a + x.items.length, 0);
  return `<div class="section-h">Rekordy w tym tygodniu · ${n}</div><div class="list wpr-list">${gs.map((x, i) => `<button class="list-row wpr" data-a="openEx" data-id="${esc(x.id)}" style="--k:${i}"><span class="wpr-ic" aria-hidden="true">${IC.trophy}</span><div class="grow"><div class="t">${esc(x.name)}</div>${x.items.map((p) => `<div class="s">${esc(p.what)}: ${esc(p.v)}${p.imp ? ` <b class="wpr-up">${esc(p.imp)}</b>` : p.old ? ` (było ${esc(p.old)})` : ''}</div>`).join('')}</div>${CHEV}</button>`).join('')}</div>`;
}
// v2.2.0: mini-wykres (linia + pole) z punktów {v}; lo = mniej lepiej (oś odwrócona).
function spark(pts, lo, cls = '') {
  const vs = pts.map((p) => p.v).filter((v) => v != null);
  if (vs.length < 2) return '';
  const W = 100, H = 28, mn = Math.min(...vs), mx = Math.max(...vs), span = mx - mn || 1;
  const xy = pts.map((p, i) => [i * W / (pts.length - 1), p.v == null ? null : H - 3 - ((lo ? mx - p.v : p.v - mn) / span) * (H - 6)]).filter((p) => p[1] != null);
  const d = xy.map((p, i) => (i ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join(' ');
  const last = xy[xy.length - 1];
  return `<svg class="spark ${cls}" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true"><path class="sp-a" d="${d} L${W} ${H} L0 ${H} Z"/><path class="sp-l" d="${d}" vector-effect="non-scaling-stroke"/></svg>`;
}
// „+15,8 kg” / „0:12 szybciej” — o ile nowy wynik lepszy od starego (miara z REC).
function improveText(type, k, v, old) {
  const def = REC[type] && REC[type].find((x) => x[0] === k);
  if (!def || v == null || old == null || !better(def, v, old)) return '';
  const unit = def[3] === 'set' ? 'reps' : def[3], d = Math.abs(v - old), lo = isLo(def);
  const t = fmtVal(d, unit === 'kgp' ? 'kg' : unit).replace(/^\+/, '');
  return lo ? `${t} szybciej` : `+${t}`;
}
function prGroups(prs) {
  const m = new Map();
  for (const p of prs) { if (!m.has(p.name)) m.set(p.name, { name: p.name, items: [] }); m.get(p.name).items.push(p); }
  return [...m.values()];
}
// v2.0.8: podpowiedź bez powtarzania kolumny „Poprzednio”: „Ostatnio … — dziś X.” → „Dziś X.”
function shortHint(h) {
  if (!h) return '';
  let s = h;
  const k = s.indexOf(' — ');
  if (k > 0) { const head = s.slice(0, k), tail = s.slice(k + 3); s = /^Ostatnio/.test(head) ? tail : `${head}: ${tail}`; }
  return s.charAt(0).toUpperCase() + s.slice(1);
}

// 2.3.0 (BUILD 2) — próba wibracji (Greg: „nie działają”): od iOS 26.5 stuk daje tylko prawdziwe dotknięcie systemowego
// przełącznika, więc pod palcem leży niewidoczna etykieta z przełącznikiem: ✓, Start, Zakończ i zakładki (BUILD 3, Greg: „wprowadź resztę”).
// Usunięcie próby: HAP_TAP, hapTaps(), dwie linie „hap-tap” w obsłudze kliknięć i reguły .hap-tap w app.css.
const HAP_TAP = '<label class="hap-tap" aria-hidden="true"><input type="checkbox" switch tabindex="-1"></label>';
// BUILD 12 (Greg: „zrób systemowo, może zadziała”): wykresy — przezroczysta etykieta z przełącznikiem dokładnie nad wykresem, więc stuknięcie w wykres „tyka”.
// Przesuwanie palcem po punktach NIE może tykać (iPhone pozwala tylko przy dotknięciu przełącznika), stąd tyk tylko przy stuknięciu.
function placeChartHaps() {
  document.querySelectorAll('svg.chart[data-sc]').forEach((svg) => {
    if (svg.parentElement && svg.parentElement.classList.contains('chart-box')) return;
    const box = document.createElement('div');
    box.className = 'chart-box';
    svg.replaceWith(box);
    box.append(svg);
    box.insertAdjacentHTML('beforeend', HAP_TAP.replace('class="hap-tap"', 'class="hap-tap chart-hap"')); // leży nad wykresem (inset 0 w pudełku)
  });
}
function hapTaps() {
  placeChartHaps();
  document.querySelectorAll('.tabbar button, [data-a="start"], [data-a="planStart"], [data-a="startFromBody"], [data-a="finish"]').forEach((b) => {
    if (!b.querySelector(':scope > .hap-tap')) b.insertAdjacentHTML('beforeend', HAP_TAP);
  });
}
function itemCard(w, it, i, mode = 'active') {
  const e = exById(it.exId), T = TYPES[e.type], run = RUNLIKE[e.type], rir = !!T.rir;
  const prev = prevSets(it.exId, w);
  const trophies = workoutPRs(w, it.exId, e.type, mode === 'active');
  const firstSup = it.sup && !(w.items[i - 1] && w.items[i - 1].sup === it.sup);
  let n = 0;
  const rows = it.sets.map((s, j) => {
    const lab = s.warm ? 'R' : String(++n);
    const p = prevMatch(prev, it.sets, j);
    const ph = p || (j > 0 ? it.sets[j - 1] : null);
    const cls = ['srow', s.done ? 'done' : '', s.warm ? 'warm' : '', trophies.has(s) ? 'is-pr' : ''].join(' ');
    const d = `data-i="${i}" data-j="${j}"`;
    return `<div class="sw" ${d}><button class="sw-del" data-a="swDel" ${d} tabindex="-1" aria-hidden="true"><span>Usuń</span></button><div class="${cls}" ${d}>
      <button class="setno" data-a="setMenu" ${d} aria-label="Seria ${lab}${s.warm ? ', rozgrzewkowa' : ''} — opcje">${lab}</button>
      <span class="prev">${!p ? '—' : run ? [p.d > 0 ? fmtDist(p.d) : '', p.t > 0 ? fmtTime(p.t) : ''].filter(Boolean).map(esc).join('<br>') : esc(setShort(p, e.type)).split(' · ').join('<br>')}</span>
      ${run ? (e.type === 'swim' ? `<input class="sin" data-f="sm" ${d} inputmode="decimal" autocomplete="off" value="${s.d != null ? s.d : ''}" placeholder="${ph && ph.d != null ? ph.d : ''}" aria-label="Dystans w metrach, seria ${lab}">`
      : `<input class="sin" data-f="km" ${d} inputmode="decimal" autocomplete="off" value="${kmIn(s.d)}" placeholder="${ph && ph.d != null ? esc(kmIn(ph.d)) : ''}" aria-label="Dystans w km, seria ${lab}">`)
    : `<span class="kgw" data-a="kgTap"><input class="sin" data-f="w" ${d} inputmode="decimal" autocomplete="off" value="${fmtIn(s.w)}" placeholder="${ph && ph.w != null ? esc(fmtIn(ph.w)) : ''}" aria-label="${T.cols[0]}, seria ${lab}"></span>`}
      <input class="sin" data-f="${T.in2 || T.f2}" ${d} inputmode="${T.f2 === 'r' ? 'numeric' : 'decimal'}" autocomplete="off" value="${esc(f2In(s, e.type))}" placeholder="${ph ? esc(f2In(ph, e.type)) : ''}" aria-label="${run ? 'Czas (minuty albo min:s)' : T.cols[1]}, seria ${lab}">
      ${rir ? `<input class="sin" data-f="rir" ${d} inputmode="numeric" autocomplete="off" value="${s.rir != null ? s.rir : ''}" placeholder="${p && p.rir != null ? p.rir : ''}" aria-label="RIR — powtórzenia w zapasie, seria ${lab}">` : ''}
      <button class="check" data-a="check" ${d} aria-label="Seria ${lab} zrobiona" aria-pressed="${!!s.done}">✓${HAP_TAP}</button>
    </div></div>${run ? `<div class="pace-line" ${d}>${paceText(s, e.type)}</div>` : ''}${s.n != null ? `<input class="set-note" data-f="snote" ${d} value="${esc(s.n)}" placeholder="Notatka" autocomplete="off" aria-label="Notatka do serii ${lab}">` : ''}`;
  }).join('');
  const active = mode === 'active';
  const rs = restSec(it.exId);
  const restBtn = active ? `<button class="rest-chip${rs ? '' : ' off'}" data-a="restMenu" data-i="${i}" aria-label="Przerwa po serii: ${esc(restLabel(rs))} — zmień">${CLOCK}${rs ? fmtTime(rs) : 'wył.'}</button>` : '';
  let hints = '';
  if (active) {
    const h = shortHint(progressHint(it, w)), notes = lastNotes(it, w);
    if (h) hints += hintT ? `<button class="ex-hint tip" data-a="hintFill" data-i="${i}" aria-label="${esc(h)} Stuknij, żeby wpisać do pustych serii">${IC.up}<span>${esc(h)}</span><b class="hint-go">Wpisz</b></button>` : `<div class="ex-hint tip">${IC.up}<span>${esc(h)}</span></div>`;
    if (notes.length) hints += `<div class="ex-hint">${IC.note}<span>Ostatnio: ${notes.map((x) => `„${esc(x)}”`).join(', ')}</span></div>`;
  }
  // v1.12: zakres powtórzeń z planu (np. 8–12) obok nazwy i stałe ustawienia maszyny nad podpowiedziami.
  const warm = active && itemType(it) === 'wr' && !it.sets.some((s) => s.warm) ? `<button class="rest-chip warm-chip" data-a="warmAdd" data-i="${i}">＋ Rozgrzewka</button>` : ''; // v2.0.23 (wybór Grega)
  const goal = it.lo ? `<span class="goal-chip" aria-label="Cel: ${it.lo}–${it.hi} powtórzeń">${it.lo}–${it.hi} powt.</span>` : '';
  const setup = S.setup[e.id] ? `<button class="ex-hint setup" data-a="setupEdit" data-id="${e.id}" aria-label="Ustawienia stanowiska: ${esc(S.setup[e.id])} — zmień">${IC.gear}<span>${esc(S.setup[e.id])}</span></button>` : '';
  return `<section class="excard${it.sup ? ' sup' : ''}">
    ${firstSup ? `<div class="sup-label">Superseria ${it.sup}</div>` : ''}
    <header><button class="ex-name" data-a="openEx" data-id="${e.id}">${esc(e.name)}</button><button class="icon-btn" data-a="itemMenu" data-i="${i}" aria-label="Opcje ćwiczenia">⋯</button></header>
    ${goal || restBtn || warm ? `<div class="ex-meta">${goal}${restBtn}${warm}</div>` : ''}
    ${setup}${hints}
    ${it.note != null ? `<input class="ex-note" data-f="inote" data-i="${i}" value="${esc(it.note)}" aria-label="Notatka do ćwiczenia" placeholder="Notatka" autocomplete="off">` : ''}
    <div class="sets${run ? ' run' : ''}${rir ? ' rir' : ''}"><div class="srow head"><span>Seria</span><span>Poprzednio</span><span>${T.cols[0]}</span><span>${T.cols[1]}</span>${rir ? '<span>RIR</span>' : ''}<span>✓</span></div>${rows}</div>
    <button class="add-set" data-a="addSet" data-i="${i}">＋ Dodaj ${e.id === 'run-intervals' ? 'odcinek' : 'serię'}</button>
  </section>`;
}

const paceText = (s, type) => { const p = paceOf(s); return p ? `Tempo ${fmtPace(p, type)}` : ''; };
function setsText(sets, type) {
  let n = 0;
  const note = (s) => (s.n ? ` <span class="sn">(${esc(s.n)})</span>` : '');
  const rir = (s) => (s.rir != null ? ` <span class="rir">RIR ${s.rir}</span>` : ''); // v1.12
  const txt = (s) => esc(RUNLIKE[type] ? setLong(s, type) : setShort(s, type));
  // v1.15.1: seria nie łamie się w środku („57,5 × ⏎ 2”, „RIR ⏎ 1”) — cała w jednym kawałku (bieg może się łamać: długi tekst).
  const one = (s) => (s.warm ? `<span class="w">R</span> ${txt(s)}` : `${++n}. ${txt(s)}`) + rir(s);
  return sets.map((s) => (RUNLIKE[type] ? one(s) : `<span class="st">${one(s)}</span>`) + note(s)).join(' · ');
}
function exBlock(w, it, i) {
  const e = exById(it.exId);
  const firstSup = it.sup && !(w.items[i - 1] && w.items[i - 1].sup === it.sup);
  const prs = (w.prs || []).filter((p) => p.exId === it.exId).map((p) => { const l = prLabel(p); return `${IC.trophy} ${esc(l.what)}: ${esc(l.v)}`; }).join('<br>');
  return `<div class="ex-block">${firstSup ? `<div class="sup-label">Superseria ${it.sup}</div>` : ''}
    <button class="name" data-a="openEx" data-id="${e.id}">${esc(e.name)}</button>
    <div class="sets-ro">${setsText(it.sets, e.type)}</div>
    ${it.note ? `<div class="small muted" style="margin-top:2px">${IC.note} ${esc(it.note)}</div>` : ''}
    ${prs ? `<div class="pr-badge">${prs}</div>` : ''}</div>`;
}

function usageCounts() {
  const c = {};
  for (const w of S.workouts) for (const id of new Set(w.items.map((it) => it.exId))) c[id] = (c[id] || 0) + 1;
  return c;
}
// v2.0.11: lista Ćwiczenia — ostatni wynik i rekord (najlepsza seria) zamiast rodzaju ćwiczenia (Greg)
function topSetCmp(type) {
  if (type === 'wr' || type === 'bw') return (a, b) => (a.w || 0) - (b.w || 0) || a.r - b.r;
  if (type === 'time') return (a, b) => a.t - b.t;
  if (type === 'dist') return (a, b) => a.d - b.d;
  if (RUNLIKE[type]) return (a, b) => (a.d || 0) - (b.d || 0) || (b.t || 0) - (a.t || 0);
  return null;
}
function exSummaries() {
  const out = {};
  for (const w of [...S.workouts].sort((a, b) => b.start - a.start)) {
    for (const it of w.items) {
      const e = exById(it.exId), cmp = e && topSetCmp(e.type);
      if (!cmp) continue;
      const sets = it.sets.filter((s) => !s.warm && setValid(s, e.type));
      if (!sets.length) continue;
      const top = sets.reduce((a, b) => (cmp(b, a) > 0 ? b : a));
      const o = out[it.exId] || (out[it.exId] = { last: null, lw: null, best: null });
      if (!o.lw || o.lw === w.id) { if (!o.last || cmp(top, o.last) > 0) o.last = top; o.lw = w.id; } // najnowszy trening z tym ćwiczeniem
      if (!o.best || cmp(top, o.best) > 0) o.best = top;
    }
  }
  return out;
}
function exSumText(e, x) {
  const f = (s) => (RUNLIKE[e.type] ? (s.d > 0 ? fmtDist(s.d) : fmtTime(s.t)) : setShort(s, e.type));
  const lab = RUNLIKE[e.type] || e.type === 'dist' ? 'Najdalej' : e.type === 'time' ? 'Najdłużej' : 'Rekord';
  const last = f(x.last), best = f(x.best);
  return last === best ? `Ostatnio ${esc(last)} · ${IC.trophy} ${lab.toLowerCase()}` : `Ostatnio ${esc(last)} · ${lab} ${esc(best)}`;
}
function exList() {
  const q = norm(ui.exq), counts = usageCounts(), sums = exSummaries();
  const all = [...exMap().values()].filter((e) => exMatches(e, q));
  if (!all.length) return `<div class="empty">${emptyIcon('search')}<p>Nic nie znaleziono</p><button class="btn btn-tinted" data-a="newEx" data-name="${esc(ui.exq)}">＋ Dodaj „${esc(ui.exq)}”</button></div>`;
  let b = '';
  for (const g of GROUPS) {
    const list = all.filter((e) => e.group === g).sort((a, c) => (counts[c.id] || 0) - (counts[a.id] || 0) || a.name.localeCompare(c.name, 'pl'));
    if (!list.length) continue;
    b += `<div class="section-h">${esc(g)}</div><div class="list">${list.map((e) => `<button class="list-row" data-a="openEx" data-id="${e.id}"><div class="grow"><div class="t">${esc(e.name)}</div>${sums[e.id] ? `<div class="s">${exSumText(e, sums[e.id])}</div>` : e.custom ? '<div class="s">Własne</div>' : ''}</div>${CHEV}</button>`).join('')}</div>`;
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
let shownSheet = null, sheetCloseT = 0;
// 2.4.0: ekran pod oknem cofa się jak karta (k: 1 = cofnięty, 0 = normalny); bez argumentu „płynnie” = pod palcem.
let behindT = 0;
function behind(on) {
  const h = document.documentElement, els = [$('#nav'), $('#main')];
  clearTimeout(behindT);
  if (on && reduceMotion()) return;
  if (on) {
    if (!h.classList.contains('behind')) {
      const st = $('#sa-probe') ? $('#sa-probe').offsetHeight : 0; // wysokość paska stanu
      els.forEach((el) => { const r = el.getBoundingClientRect(); el.style.transformOrigin = `50% ${st - r.top}px`; });
      h.style.setProperty('--st', st + 'px');
      h.classList.add('behind');
    }
    els.forEach((el) => { el.style.transition = 'scale .36s var(--ease-drawer)'; el.style.scale = '0.93'; });
  } else if (h.classList.contains('behind')) {
    els.forEach((el) => { el.style.transition = 'scale .3s var(--ease-drawer)'; el.style.scale = '1'; });
    behindT = setTimeout(() => { h.classList.remove('behind'); els.forEach((el) => { el.style.transition = el.style.scale = el.style.transformOrigin = ''; }); }, 320);
  }
}
function behindSet(k) {
  if (!document.documentElement.classList.contains('behind')) return;
  [$('#nav'), $('#main')].forEach((el) => { el.style.transition = 'none'; el.style.scale = (1 - 0.07 * Math.max(0, Math.min(1, k))).toFixed(4); });
}
// Menu z „⋯” i numeru serii wyrasta z przycisku (pytania i pozostałe menu — z dołu, jak dotąd).
let menuAt = null;
document.addEventListener('click', (e) => {
  if (!e.target.closest) return;
  if (e.target.closest('#sheet-root')) { if (!e.target.closest('.actions')) menuAt = null; return; }
  const b = e.target.closest('[data-a="itemMenu"], [data-a="planDayMenu"], [data-a="setMenu"]');
  menuAt = b ? b.getBoundingClientRect() : null;
}, true);
function popPlace(ov) {
  const box = ov.firstElementChild, o = ov.getBoundingClientRect(), r = menuAt, probe = $('#sa-probe');
  const top = (probe ? probe.offsetHeight : 0) + 8, bottom = o.height - 24, W = Math.min(260, o.width - 24);
  box.style.width = W + 'px';
  const left = Math.max(12, Math.min(o.width - W - 12, r.left + r.width / 2 > o.width / 2 ? r.right - o.left - W : r.left - o.left));
  const h = box.scrollHeight, below = bottom - (r.bottom - o.top) - 6, above = r.top - o.top - top - 6;
  const down = h <= below || below >= above, max = Math.max(120, down ? below : above), hh = Math.min(h, max);
  box.style.maxHeight = max + 'px';
  box.style.left = left + 'px';
  box.style.top = (down ? r.bottom - o.top + 6 : r.top - o.top - 6 - hh) + 'px';
  box.style.transformOrigin = `${r.left + r.width / 2 - o.left - left}px ${down ? 0 : hh}px`;
}
function renderSheet() {
  const root = $('#sheet-root'), ov = root.firstElementChild;
  clearTimeout(sheetCloseT);
  if (!sheet) {
    shownSheet = null; document.body.style.overflow = ''; setInert(false); behind(false);
    if (ov && !ov.classList.contains('closing')) { ov.classList.add('closing'); sheetCloseT = setTimeout(() => { if (!sheet) root.innerHTML = ''; }, 240); }
    else if (!ov) root.innerHTML = '';
    return;
  }
  document.body.style.overflow = 'hidden'; setInert(true);
  // To samo okno rysowane ponownie (przełącznik, zmiana pola) → bez ponownego wjazdu i z zachowanym przewinięciem.
  const again = shownSheet === sheet && ov && !ov.classList.contains('closing');
  const ob = again ? $('.sheet-body', ov) : null, top = ob ? ob.scrollTop : 0, prev = again ? segState(ov) : null;
  const pop = sheet.type === 'actions' && !!menuAt;
  root.innerHTML = `<div class="overlay ${again ? 'still' : 'fresh'}${pop ? ' pop' : ''}">${SHEETS[sheet.type]()}</div>`;
  shownSheet = sheet;
  const nv = root.firstElementChild;
  segApply(nv, prev);
  if (pop) popPlace(nv);
  else if (sheet.type !== 'actions') behind(true); // pytanie nad oknem nie zmienia tego, co pod spodem
  if (top) { const nb = $('.sheet-body', nv); if (nb) nb.scrollTop = top; }
  if (!again) sheetIn(nv);
  fitKeyboard(); // 2.2.3: klawiatura już otwarta (przerysowanie, kolejne okno) → od razu nad nią
}
// v2.0: strona pod oknem niedostępna dla VoiceOvera i dotyku
function setInert(on) { for (const id of ['nav', 'main', 'tabbar', 'rest']) { const e = document.getElementById(id); if (e) e.inert = on; } }
// v2.0: pytanie w stylu aplikacji (menu akcji) zamiast systemowego okienka z adresem strony
function ask(title, label, run, destructive = true, hap = false) { menuAt = null; actionSheet(title, [{ label, destructive, run, hap }]); }

// ---------- v2.0: ruch ----------
const reduceMotion = () => !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
const STAGGER = [0, 40, 75, 105, 130, 152, 170, 185, 197, 207]; // ms — odstępy maleją, całość < 0,25 s
function motionIn(m, kind) {
  if (kind === 'tab') [...m.children].slice(0, STAGGER.length).forEach((el, i) => el.style.setProperty('--d', STAGGER[i] + 'ms'));
  if (!reduceMotion()) m.querySelectorAll('.tile .v').forEach(countUp);
}
// v2.2.0 (Greg): „Rozpocznij trening” / „Start” rozrasta się w ekran treningu; ćwiczenia wchodzą po kolei (przejście 'tab').
function growFrom(el) {
  if (!el || !el.getBoundingClientRect || reduceMotion()) return;
  const r = el.getBoundingClientRect(), fx = document.createElement('div');
  fx.className = 'grow-fx';
  document.body.appendChild(fx);
  const W = innerWidth, H = innerHeight, cs = getComputedStyle(el);
  const a = { left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px', borderRadius: cs.borderRadius || '14px', opacity: 1 };
  const b = { left: '0px', top: '0px', width: W + 'px', height: H + 'px', borderRadius: '0px' };
  fx.animate([{ ...a, offset: 0 }, { ...b, opacity: 0.85, offset: 0.62 }, { ...b, opacity: 0, offset: 1 }], { duration: 520, easing: 'cubic-bezier(.32,.72,0,1)', fill: 'forwards' }).finished.then(() => fx.remove(), () => fx.remove());
  setTimeout(() => fx.remove(), 900); // zapas, gdy animacje stoją (karta w tle)
}
function sheetIn(ov) {
  let t = 260, gap = 80;
  ov.querySelectorAll('.stagger > *, .stagger .rec > *').forEach((el) => {
    if (el.classList.contains('rec')) return;
    el.style.setProperty('--d', Math.round(t) + 'ms'); t += gap; gap = Math.max(34, gap * 0.82);
  });
  if (ov.querySelector('.summary-hero') && !reduceMotion()) ov.querySelectorAll('.tile .v').forEach(countUp);
  if (ov.querySelector('.summary-hero.party')) setTimeout(() => { // v2.0.2: iskry razem z ikoną pucharu/celu
    const h = ov.isConnected && $('.summary-hero', ov);
    if (h) burst(() => { if (!h.isConnected) return null; const r = h.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }, { n: 60, speed: 8, from: 36, life: 650 });
  }, 640);
}
// Liczby w kafelkach odliczają od zera (raz, przy wejściu na ekran).
const NF = {};
function countUp(el) {
  const txt = el.textContent, mt = txt.match(/^(\d{1,3}(?:[\s\u00a0]\d{3})+|\d+)(?:,(\d+))?(\D*)$/);
  if (!mt) return;
  const dec = mt[2] ? mt[2].length : 0, to = parseFloat(mt[1].replace(/[\s\u00a0]/g, '') + (dec ? '.' + mt[2] : ''));
  if (!(to >= 2)) return;
  const f = NF[dec] || (NF[dec] = new Intl.NumberFormat('pl-PL', { minimumFractionDigits: dec, maximumFractionDigits: dec }));
  const t0 = performance.now(), dur = Math.min(900, 450 + to * 4), rest = mt[3];
  const step = (now) => {
    if (!el.isConnected) return;
    const k = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - k, 3);
    el.textContent = k < 1 ? f.format(dec ? to * e : Math.round(to * e)) + rest : txt;
    if (k < 1) requestAnimationFrame(step);
  };
  el.textContent = f.format(0) + rest;
  requestAnimationFrame(step);
}
// Przełącznik segmentowy: podświetlenie przesuwa się z poprzedniej pozycji (jak w iOS).
function segState(root) { return [...root.querySelectorAll('.seg')].map((s) => [...s.children].findIndex((b) => b.classList.contains('on'))); }
function segApply(root, prev) {
  root.querySelectorAll('.seg').forEach((s, k) => {
    const n = s.children.length, i = [...s.children].findIndex((b) => b.classList.contains('on'));
    if (n < 2 || i < 0) return;
    s.style.setProperty('--n', n); s.style.setProperty('--i', i);
    if (prev && prev[k] >= 0 && prev[k] !== i) { s.style.setProperty('--from', prev[k]); s.classList.add('slide'); }
  });
}
// Delikatne stuknięcie Taptic Engine (iPhone z iOS 18+: niewidoczny przełącznik; gdzie indziej nic się nie dzieje).
const hapEl = (() => { const l = document.createElement('label'); l.className = 'hap'; l.setAttribute('aria-hidden', 'true'); l.innerHTML = '<input type="checkbox" switch tabindex="-1">'; document.body.appendChild(l); return l; })();
function haptic() { try { if (navigator.vibrate) navigator.vibrate(8); else hapEl.click(); } catch (e) { /* brak — trudno */ } }
const pulse = (el, cls) => { if (!el) return; el.classList.remove(cls); void el.offsetWidth; el.classList.add(cls); };
let undoFn = null;
function actionSheet(title, acts) { openSheet({ type: 'actions', title, acts }); }

// ---------- v2.0.2 „bajery”: wykresy rysują się przy pojawieniu, palcem po wykresie ----------
const DF_SC = new Intl.DateTimeFormat('pl-PL', { day: 'numeric', month: 'short' });
const scDate = (t) => (new Date(t).getFullYear() === new Date().getFullYear() ? DF_SC : DF.dayY).format(t);
// Punkty do dymka: [[x, y, wynik, data]] w jednostkach viewBox + pas wykresu (góra, dół) na pionową linię.
const scData = (pts, top, bot) => `data-sc="${esc(JSON.stringify(pts))}" data-sy="${n1(top)},${n1(bot)}"`;
// Linia rysuje się, słupki rosną, gdy wykres pierwszy raz pojawi się na ekranie (też po przewinięciu)
// i gdy zmieni się jego treść (przełącznik miary). Zwykłe przerysowanie tego samego wykresu nic nie powtarza.
const drawnCharts = new Set();
let chartIO = null;
function chartKey(svg) {
  let s = svg.getAttribute('aria-label') || '';
  svg.querySelectorAll('.ln').forEach((x) => { s += '|' + x.getAttribute('d'); });
  svg.querySelectorAll('.bar').forEach((x) => { s += '|' + x.getAttribute('y'); });
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return h;
}
function drawCharts(root, nav) {
  if (nav) drawnCharts.clear();
  if (chartIO) chartIO.disconnect();
  const list = root.querySelectorAll('svg.chart');
  if (!list.length || reduceMotion() || !('IntersectionObserver' in window)) return;
  if (!chartIO) chartIO = new IntersectionObserver((es) => {
    for (const e of es) {
      if (!e.isIntersecting) continue;
      const svg = e.target;
      chartIO.unobserve(svg);
      drawnCharts.add(+svg.dataset.ck);
      svg.classList.replace('wait', 'draw');
    }
  }, { threshold: 0.35 });
  for (const svg of list) {
    const k = chartKey(svg);
    if (drawnCharts.has(k)) continue;
    svg.dataset.ck = k;
    svg.classList.add('wait');
    chartIO.observe(svg);
  }
  // Zapas: wykres widoczny, a obserwator milczy (rzadkie w WebKit) — nie zostawiaj pustego wykresu.
  setTimeout(() => root.querySelectorAll('svg.chart.wait').forEach((svg) => {
    const r = svg.getBoundingClientRect();
    if (r.bottom > 0 && r.top < window.innerHeight) { chartIO.unobserve(svg); drawnCharts.add(+svg.dataset.ck); svg.classList.replace('wait', 'draw'); }
  }), 1500);
}
// Palcem po wykresie (jak w Zdrowiu): kropka i pionowa linia za palcem, dymek w pasie nagłówka (napisy nagłówka chowają się).
let scr = null;
function scPick(cx) {
  const r = scr.svg.getBoundingClientRect(), x = ((cx - r.left) / r.width) * scr.svg.viewBox.baseVal.width;
  let best = 0, bd = Infinity;
  scr.pts.forEach((p, i) => { const d = Math.abs(p[0] - x); if (d < bd) { bd = d; best = i; } });
  return best;
}
function scShow(i) {
  const { svg, pts, sy } = scr, p = pts[i], NS = 'http://www.w3.org/2000/svg';
  if (!svg.isConnected) { scr = null; return; }
  if (!scr.g) {
    scr.g = document.createElementNS(NS, 'g'); scr.g.setAttribute('class', 'sc');
    scr.g.innerHTML = '<line class="sc-l"/><circle class="sc-h" r="9"/><circle class="sc-d" r="4.4"/>';
    svg.appendChild(scr.g);
  }
  const [l, h, d] = scr.g.children;
  l.setAttribute('x1', p[0]); l.setAttribute('x2', p[0]); l.setAttribute('y1', sy[0]); l.setAttribute('y2', sy[1]);
  for (const c of [h, d]) { c.setAttribute('cx', p[0]); c.setAttribute('cy', p[1]); }
  svg.classList.add('scrub');
  if (svg.dataset.bars) svg.querySelectorAll('.bar').forEach((b) => b.classList.toggle('dim', Math.abs(+b.getAttribute('x') + +b.getAttribute('width') / 2 - p[0]) > 1));
  const par = svg.parentElement;
  if (!scr.tip) {
    if (getComputedStyle(par).position === 'static') par.style.position = 'relative';
    scr.tip = document.createElement('div'); scr.tip.className = 'sc-tip'; scr.tip.setAttribute('aria-hidden', 'true');
    par.appendChild(scr.tip);
  }
  const tip = scr.tip;
  tip.innerHTML = `<b>${esc(p[2])}</b>${p[3] ? ` <span>${esc(p[3])}</span>` : ''}`;
  const sr = svg.getBoundingClientRect(), pr = par.getBoundingClientRect(), k = sr.width / svg.viewBox.baseVal.width;
  const bw = tip.offsetWidth, left = sr.left - pr.left, x = left + p[0] * k;
  tip.style.left = Math.round(Math.max(left, Math.min(left + sr.width - bw, x - bw / 2))) + 'px';
  tip.style.top = Math.round(sr.top - pr.top + Math.max(0, (sy[0] * k - tip.offsetHeight) / 2 - 1)) + 'px';
  tip.classList.add('on');
}
function scHide(now) {
  if (!scr) return;
  const s = scr; scr = null;
  clearTimeout(s.hideT); clearTimeout(s.t0);
  const done = () => { if (s.g) s.g.remove(); if (s.tip) s.tip.remove(); s.svg.classList.remove('scrub'); s.svg.querySelectorAll('.bar.dim').forEach((b) => b.classList.remove('dim')); };
  if (now || reduceMotion()) { done(); return; }
  s.svg.classList.remove('scrub');
  if (s.tip) s.tip.classList.remove('on');
  if (s.g) s.g.classList.add('off');
  s.svg.querySelectorAll('.bar.dim').forEach((b) => b.classList.remove('dim'));
  setTimeout(done, 220);
}
function scMove(cx) {
  if (!scr) return;
  const i = scPick(cx);
  if (i === scr.i) return;
  if (scr.i >= 0 && scr.pts.length <= 60) haptic(); // delikatne „tyk” przy każdym punkcie (jak w Zdrowiu)
  scr.i = i; scShow(i);
}
document.addEventListener('pointerdown', (e) => {
  let svg = e.target.closest ? e.target.closest('svg.chart[data-sc]') : null;
  if (!svg && e.target.classList && e.target.classList.contains('chart-hap')) svg = e.target.previousElementSibling; // BUILD 12: etykieta z tykiem leży nad wykresem
  if (svg && !(svg.matches && svg.matches('svg.chart[data-sc]'))) svg = null;
  if (scr && scr.svg !== svg) scHide(true);
  if (!svg || (e.pointerType === 'mouse' && e.button !== 0)) return;
  let pts;
  try { pts = JSON.parse(svg.dataset.sc); } catch (x) { return; }
  if (!pts.length) return;
  if (!scr) scr = { svg, pts, sy: svg.dataset.sy.split(',').map(Number), i: -1 };
  clearTimeout(scr.hideT);
  scr.pid = e.pointerId; scr.down = true;
  try { svg.setPointerCapture(e.pointerId); } catch (x) { /* trudno */ }
  const x = e.clientX;
  if (e.pointerType === 'touch' && scr.i < 0) scr.t0 = setTimeout(() => scMove(x), 70); // przewijanie palcem nie mignie dymkiem
  else scMove(x);
});
document.addEventListener('pointermove', (e) => { if (scr && scr.down && e.pointerId === scr.pid) { clearTimeout(scr.t0); scMove(e.clientX); } });
document.addEventListener('pointerup', (e) => { if (scr && scr.down && e.pointerId === scr.pid) { scr.down = false; clearTimeout(scr.hideT); scr.hideT = setTimeout(() => scHide(), 1800); } });
document.addEventListener('pointercancel', (e) => { if (scr && e.pointerId === scr.pid) scHide(true); });

// ---------- v2.0.2: puste stany z rysunkiem ----------
// Rysunki liniowe (styl SF Symbols): limonka = główna linia, szary = tło. Linie rysują się przy wejściu na ekran.
const EMPTY_IC = {
  history: '<path class="b" d="M12 16h32a4 4 0 0 1 4 4v24a4 4 0 0 1-4 4H12a4 4 0 0 1-4-4V20a4 4 0 0 1 4-4zM8 25h40M19 11v9M37 11v9"/><path class="a dr" pathLength="1" d="M20 37h16M20 33v8M23 34.5v5M36 33v8M33 34.5v5"/>',
  results: '<path class="b" d="M10 10v36h38"/><path class="a dash" d="M15 40l8-9 7 4 12-15"/><path class="a dr" pathLength="1" d="M38 18.5l4.5 1.2-1.2 4.5"/>',
  meas: '<path class="b" d="M28 40H48v-8H28"/><path class="b" d="M33 32v3.5M38 32v5M43 32v3.5"/><path class="a dr" pathLength="1" d="M28 14a13 13 0 1 1 0 26a13 13 0 1 1 0-26zM28 23.5a3.5 3.5 0 1 1 0 7a3.5 3.5 0 1 1 0-7z"/>',
  search: '<path class="a dr" pathLength="1" d="M25 11a13 13 0 1 1 0 26a13 13 0 1 1 0-26zM34.5 33.5 45 44"/><path class="b" d="M20 24h10"/>',
  weight: '<path class="b" d="M15 12h26a6 6 0 0 1 6 6v20a6 6 0 0 1-6 6H15a6 6 0 0 1-6-6V18a6 6 0 0 1 6-6z"/><path class="a dr" pathLength="1" d="M19 26a9 9 0 0 1 18 0M28 26l4-5"/>',
  food: '<path class="b" d="M28 13a15 15 0 1 1 0 30a15 15 0 1 1 0-30z"/><path class="a dr" pathLength="1" d="M28 20a8 8 0 1 1 0 16a8 8 0 1 1 0-16zM8 12v9a3 3 0 0 0 3 3v20M11 12v9M48 12c-3 2-4 6-4 12h4v20"/>',
  chart: '<path class="b" d="M8 44h40"/><path class="a dash" d="M11 38l10-8 9 3 15-12"/><circle class="a" cx="11" cy="38" r="2.5"/><circle class="a" cx="21" cy="30" r="2.5"/>',
  rest: '<path class="a dr" pathLength="1" d="M33 12a15 15 0 1 0 11 24A13 13 0 0 1 33 12z"/><path class="b" d="M40 13h5l-5 6h5"/>',
};
const emptyIcon = (k, cls = '') => `<svg class="empty-ic ${cls}" viewBox="0 0 56 56" aria-hidden="true">${EMPTY_IC[k]}</svg>`;
const emptyState = (k, title, extra = '') => `<div class="empty">${emptyIcon(k)}${title ? `<h3>${title}</h3>` : ''}${extra}</div>`;
const emptyChart = () => `<div class="empty-chart">${emptyIcon('chart', 'sm')}<p class="muted small">Za mało danych</p></div>`;

// ---------- v2.0.2: iskry przy rekordzie (bez bibliotek) ----------
// 2.4.0 (Greg: „iskry mają bić z pucharka, a nie wisieć w miejscu”): krótkie smugi tryskają z punktu, który w KAŻDEJ
// klatce biorę z elementu (przewijanie, klawiatura, przerysowanie — iskry idą za pucharem). Płótno mierzę tym samym
// pomiarem co puchar, więc przesunięta warstwa iPhone'a niczego nie rozjeżdża.
const BURST_C = ['#D4FF3B', '#B5F23D', '#30D158', '#FFD60A', '#FFFFFF'];
function burst(anchor, o = {}) {
  if (reduceMotion()) return;
  const { n = 34, speed = 5, from = 8, life = 520, spread = 320 } = o;
  const c = document.createElement('canvas'), dpr = Math.min(2, window.devicePixelRatio || 1);
  c.className = 'burst'; c.setAttribute('aria-hidden', 'true');
  document.body.appendChild(c);
  const box = c.getBoundingClientRect(), W = box.width || window.innerWidth, H = box.height || window.innerHeight;
  c.width = Math.round(W * dpr); c.height = Math.round(H * dpr);
  const g = c.getContext('2d');
  let ox = 0, oy = 0;
  const aim = () => {
    const p = anchor();
    if (!p) return false;
    const r = c.getBoundingClientRect();
    ox = p.x - r.left; oy = p.y - r.top;
    return true;
  };
  if (!g || !aim()) { c.remove(); return; }
  g.scale(dpr, dpr); g.lineCap = 'round';
  const ps = Array.from({ length: n }, (_, i) => {
    const a = Math.random() * Math.PI * 2, v = speed * (0.55 + Math.random() * 0.75);
    return { born: (i / n) * spread, x: Math.cos(a) * from, y: Math.sin(a) * from, vx: Math.cos(a) * v, vy: Math.sin(a) * v, w: 1.5 + Math.random() * 1.6, c: BURST_C[(Math.random() * BURST_C.length) | 0] };
  });
  const t0 = performance.now(), end = spread + life;
  let last = t0;
  const step = (now) => {
    const t = now - t0, dt = Math.min(3, (now - last) / 16.7); // ta sama prędkość przy 60 i 120 Hz
    last = now;
    g.clearRect(0, 0, W, H);
    if (t >= end || !aim()) { c.remove(); return; }
    // błysk w samym pucharze, dopóki lecą z niego iskry
    const glow = Math.max(0, 1 - t / (spread + 160));
    if (glow) {
      const gr = g.createRadialGradient(ox, oy, 0, ox, oy, from * 2.2);
      gr.addColorStop(0, `rgba(255, 244, 170, ${0.85 * glow})`); gr.addColorStop(1, 'rgba(255, 214, 10, 0)');
      g.globalAlpha = 1; g.fillStyle = gr; g.beginPath(); g.arc(ox, oy, from * 2.2, 0, 6.3); g.fill();
    }
    for (const p of ps) {
      const age = t - p.born;
      if (age < 0 || age > life) continue;
      p.vx *= Math.pow(0.9, dt); p.vy = p.vy * Math.pow(0.9, dt) + 0.05 * dt;
      p.x += p.vx * dt; p.y += p.vy * dt;
      const k = age / life;
      g.globalAlpha = 1 - k * k; g.strokeStyle = p.c; g.lineWidth = p.w;
      g.beginPath(); g.moveTo(ox + p.x, oy + p.y); g.lineTo(ox + p.x - p.vx * 2.6, oy + p.y - p.vy * 2.6); g.stroke();
    }
    requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}
// Puchar przy serii to ::after na numerze (prawy górny róg) — celuję w jego środek.
function prBurst(i, j) {
  burst(() => {
    const b = document.querySelector(`.srow[data-i="${i}"][data-j="${j}"] .setno`);
    if (!b) return null;
    const r = b.getBoundingClientRect();
    return { x: r.right, y: r.top + 2 };
  }, { n: 30, speed: 5, from: 8 });
}

// ---------- v2.0.2: przesuń serię w lewo → Usuń (jak w Poczcie; z Cofnij) ----------
// Tylko ruch w poziomie (pion = przewijanie strony); dalej niż 60% szerokości = usuń od razu, krócej = odsłoń przycisk.
const SW_OPEN = 84;
let swp = null, swOpenEl = null;
function swClose(sw) {
  if (!sw) return;
  const row = sw.lastElementChild;
  if (row) { row.style.transition = ''; row.style.transform = ''; }
  sw.classList.remove('open', 'full');
  if (swOpenEl === sw) swOpenEl = null;
  setTimeout(() => { if (!sw.classList.contains('open') && !sw.classList.contains('swiping')) sw.classList.remove('show'); }, 320);
}
function swEatClick() {
  const f = (ev) => { ev.stopPropagation(); ev.preventDefault(); };
  document.addEventListener('click', f, { capture: true, once: true });
  setTimeout(() => document.removeEventListener('click', f, { capture: true }), 400);
}
function swDelete(sw) {
  const ds = { ...sw.dataset }, row = sw.lastElementChild;
  // Zapisany trening to historia — pytamy, zamiast kasować samym ruchem palca.
  if (ds.sw === 'wk') { swClose(sw); ask('Tego nie można cofnąć', 'Usuń trening', () => { S.workouts = S.workouts.filter((w) => w.id !== ds.id); recomputeAllPRs(); save(); render(); toast('Usunięto trening'); }); return; }
  const done = () => (ds.sw ? rowDelete(ds) : delSet(+ds.i, +ds.j));
  if (swOpenEl === sw) swOpenEl = null;
  if (reduceMotion()) { done(); return; }
  sw.style.height = sw.offsetHeight + 'px';
  sw.classList.add('gone', 'show');
  row.style.transition = 'transform .22s cubic-bezier(.4,0,1,1)';
  row.style.transform = 'translateX(-100%)';
  for (let n = sw.nextElementSibling; n && (n.classList.contains('pace-line') || n.classList.contains('set-note')); n = n.nextElementSibling) n.classList.add('gone-x');
  setTimeout(() => { sw.style.height = '0px'; }, 140);
  setTimeout(done, 330);
}
function delSet(i, j) {
  const w = curW(), it = w && w.items[i];
  if (!it || !it.sets[j]) return;
  const [gone] = it.sets.splice(j, 1);
  persist(); render();
  undoFn = () => {
    if (curW() !== w) return;
    const k = Math.min(j, it.sets.length);
    it.sets.splice(k, 0, gone); persist(); render();
    const r = document.querySelector(`.srow[data-i="${i}"][data-j="${k}"]`);
    if (r) r.classList.add('row-in');
  };
  toast('Usunięto serię', { a: 'undo', label: 'Cofnij' });
}
document.addEventListener('pointerdown', (e) => {
  const sw = e.target.closest ? e.target.closest('.sw') : null;
  if (swOpenEl && swOpenEl !== sw) { swClose(swOpenEl); if (!sw) swEatClick(); }
  if (!sw || e.target.closest('.sw-del') || (e.pointerType === 'mouse' && e.button !== 0)) { swp = null; return; }
  swp = { sw, row: sw.lastElementChild, id: e.pointerId, x: e.clientX, y: e.clientY, base: sw.classList.contains('open') ? -SW_OPEN : 0, on: false, dx: 0, full: false };
});
document.addEventListener('pointermove', (e) => {
  if (!swp || e.pointerId !== swp.id) return;
  const dx = e.clientX - swp.x, dy = e.clientY - swp.y;
  if (!swp.on) {
    if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return;
    if (Math.abs(dy) >= Math.abs(dx) * 0.9 || (dx > 0 && !swp.base)) { swp = null; return; } // przewijanie albo w prawo
    swp.on = true;
    swp.sw.classList.add('swiping', 'show');
    swp.row.style.transition = 'none';
    const a = document.activeElement;
    if (a && swp.sw.contains(a) && a.blur) a.blur();
    try { swp.sw.setPointerCapture(e.pointerId); } catch (x) { /* trudno */ }
  }
  const w = swp.sw.offsetWidth;
  let x = swp.base + dx;
  if (x > 0) x *= 0.2; // opór w prawo
  x = Math.max(-w, x);
  swp.dx = x;
  swp.row.style.transform = `translateX(${x}px)`;
  const full = -x > w * 0.6;
  if (full !== swp.full) { swp.full = full; swp.sw.classList.toggle('full', full); haptic(); }
});
function swEnd(e, cancel) {
  if (!swp || e.pointerId !== swp.id) return;
  const s = swp;
  swp = null;
  if (!s.on) { if (s.base) { swClose(s.sw); swEatClick(); } return; }
  s.sw.classList.remove('swiping');
  s.row.style.transition = '';
  swEatClick();
  if (!cancel && s.full) { swDelete(s.sw); return; }
  if (!cancel && -s.dx > SW_OPEN * 0.6) { s.row.style.transform = `translateX(${-SW_OPEN}px)`; s.sw.classList.add('open'); s.sw.classList.remove('full'); swOpenEl = s.sw; }
  else swClose(s.sw);
}
document.addEventListener('pointerup', (e) => swEnd(e, false));
document.addEventListener('pointercancel', (e) => swEnd(e, true));

// ---------- v2.0.2: logo na starcie ----------
// Znak w index.html (tylko przy pierwszym uruchomieniu w tej sesji i bez „Ogranicz ruch” — skrypt w <head>).
function splashEnd() {
  const el = document.getElementById('splash');
  if (!el || !document.documentElement.classList.contains('launch')) { if (el) el.remove(); return; }
  const go = () => {
    if (!el.isConnected || el.classList.contains('out')) return;
    el.classList.add('out');
    setTimeout(() => { el.remove(); document.documentElement.classList.remove('launch'); }, 340);
  };
  el.addEventListener('pointerdown', go);
  setTimeout(go, Math.max(0, 1150 - performance.now()));
}

function pickerList() {
  const q = norm(sheet.q), sel = new Set(sheet.sel), counts = usageCounts();
  const all = [...exMap().values()].filter((e) => exMatches(e, q));
  if (!all.length) return emptyState('search', '', '<p>Nic nie znaleziono</p>');
  // 2.2.3: przy wyborze wielu — kółko jak w iOS (puste / limonka z ✓); przy wyborze celu (jedno ćwiczenie) bez kółek
  const row = (e) => `<button class="list-row" data-a="pickToggle" data-id="${e.id}"${sheet.goal ? '' : ` aria-pressed="${sel.has(e.id)}"><span class="check-mark" aria-hidden="true">${sel.has(e.id) ? '✓' : ''}</span`}><div class="grow"><div class="t">${esc(e.name)}</div><div class="s">${esc(e.group)} · ${esc(TYPES[e.type].label)}</div></div></button>`;
  let b = '';
  // v1.12: na starcie treningu — następny dzień z każdego planu (stuknięcie = od razu tabele serii).
  if (sheet.fresh && !q) {
    const rows = S.plans.map((p) => [p, planToday(p).d]).filter(([, d]) => d && d.items.length) // v1.16: dzień na dziś
      .map(([p, d]) => `<button class="list-row" data-a="planStart" data-p="${p.id}" data-d="${d.id}"><span class="check-mark" aria-hidden="true"><svg class="ic" viewBox="0 0 16 16"><path d="M5 3.2v9.6L12.6 8z" fill="currentColor" stroke="none"/></svg></span><div class="grow"><div class="t">${esc(dayName(d))}</div><div class="s">${esc(p.name || 'Plan')} · ${esc(dayText(d))}</div></div></button>`);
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
  actions: () => `<div class="sheet actions" role="dialog" aria-modal="true" aria-label="${esc(sheet.title || 'Opcje')}"><div class="grp">${sheet.title ? `<div class="ttl">${esc(sheet.title)}</div>` : ''}${sheet.acts.map((a, k) => `<button class="${a.destructive ? 'destructive' : ''}" data-a="act" data-k="${k}">${esc(a.label)}${a.hap ? HAP_TAP : ''}</button>`).join('')}</div><div class="grp"><button class="cancel" data-a="closeSheet">Anuluj</button></div></div>`,

  picker: () => `<div class="sheet tall" role="dialog" aria-modal="true" aria-label="${sheet.goal ? 'Cel' : 'Dodaj ćwiczenia'}"><div class="grabber"></div>
    <div class="sheet-head"><button class="nav-btn" data-a="closeSheet" style="justify-self:start">Anuluj</button><h2>${sheet.goal ? 'Cel' : 'Dodaj ćwiczenia'}</h2>${sheet.goal ? '<span></span>' : `<button class="nav-btn bold" id="pick-add" data-a="pickAdd" style="justify-self:end">${pickLabel()}</button>`}</div>
    <input class="search" type="search" data-f="pickq" aria-label="Szukaj ćwiczenia" placeholder="Szukaj ćwiczenia" value="${esc(sheet.q)}" autocomplete="off" enterkeyhint="search">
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
    else body = `<div class="seg" role="tablist">${goalDists(t).map(([k, l]) => `<button class="${sheet.k === k ? 'on' : ''}" role="tab" aria-selected="${sheet.k === k}" data-a="goalRun" data-k="${k}">${l}</button>`).join('')}</div>${f('t', 'Czas (m:ss)', g.t ? fmtTime(g.t) : null, 'np. 25:00')}`;
    const gm = goalMetric(e, { ...g, k: sheet.k, w: g.w || 0, r: g.r || 1, t: g.t || 1, d: g.d || 1 });
    const pts = series(e.id, [gm.k, '', gm.fn, gm.lo ? 'min' : 'max']);
    const best = pts.length ? pts.reduce((a, p) => (gm.lo ? Math.min(a, p.v) : Math.max(a, p.v)), gm.lo ? Infinity : -Infinity) : null;
    const now = best == null ? '' : t === 'wr' ? `Teraz: szac. 1RM ${fmt(best, 1)} kg` : t === 'bw' ? `Teraz: ${fmt(best, 0)} powt.` : t === 'dist' ? `Teraz: ${fmtDist(best)}` : `Teraz: ${fmtTime(best)}`;
    return `<div class="sheet" role="dialog" aria-modal="true" aria-label="Cel"><div class="grabber"></div>
    <div class="sheet-head"><button class="nav-btn" data-a="closeSheet" style="justify-self:start">Anuluj</button><h2>Cel</h2><button class="nav-btn bold" data-a="goalSave" style="justify-self:end">Zapisz</button></div>
    <p class="subtitle" style="margin:0 4px 10px">${esc(e.name)}</p>${body}
    ${now ? `<p class="small muted" style="margin:0 4px 12px">${esc(now)}</p>` : ''}
    ${sheet.gid ? '<button class="btn btn-danger" data-a="goalDel">Usuń cel</button>' : ''}</div>`;
  },

  exform: () => {
    const s = sheet, used = s.id && isUsed(s.id);
    return `<div class="sheet" role="dialog" aria-modal="true" aria-label="${s.id ? 'Edytuj ćwiczenie' : 'Nowe ćwiczenie'}"><div class="grabber"></div>
    <div class="sheet-head"><button class="nav-btn" data-a="exformCancel" style="justify-self:start">Anuluj</button><h2>${s.id ? 'Edytuj ćwiczenie' : 'Nowe ćwiczenie'}</h2><button class="nav-btn bold" data-a="exformSave" style="justify-self:end">Zapisz</button></div>
    <label class="field"><span>Nazwa</span><input id="exf-name" value="${esc(s.name)}" placeholder="np. Wyciskanie na suwnicy Smitha" autocomplete="off" enterkeyhint="done"></label>
    <label class="field"><span>Partia mięśni</span><select id="exf-group">${GROUPS.map((g) => `<option${g === s.group ? ' selected' : ''}>${esc(g)}</option>`).join('')}</select></label>
    <label class="field"><span>Rodzaj wyniku</span><select id="exf-type"${used ? ' disabled' : ''}>${Object.entries(TYPES).map(([k, t]) => `<option value="${k}"${k === s.etype ? ' selected' : ''}>${esc(t.label)}</option>`).join('')}</select></label>
    ${used ? '<p class="small muted" style="margin:0 4px">Rodzaj zablokowany — są zapisane serie</p>' : ''}</div>`;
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
      b += '<div class="empty"><p>Brak biegów z ostatnich 14 dni</p></div>';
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
    ${s.had ? '<p class="small muted" style="margin:0 4px">Ten dzień jest już zapisany — zostanie zastąpiony</p>' : ''}</div>`;
  },

  // v1.12: kalkulator talerzy; 2.4.0 BUILD 12 (Greg: „jeden system dla wszystkich”): każde okno sprzętu = rysunek, stojak/siatka, − / +;
  // dotyk sprzętu wpisuje ciężar do serii (`stackSet`). Masa ciała: „Dociążenie” — pas z talerzami albo guma do asysty.
  plates: () => {
    const s = sheet, mode = dbOf(s.exId), list = gearList(s.exId), now = gearMode(s.exId), kg = s.kg || 0;
    const LAB = { bar: 'Sztanga', plates: 'Talerze', smith: 'Suwnica', db1: 'Hantel', db2: '2 hantle', stack: 'Szafa', kb: 'Kettla', sleeve: 'Jedna strona' };
    const keep = s.plKeep || 0, cg = !!s.clampGo; s.plKeep = 0; s.clampGo = 0; // v2.0.2: wspólne talerze zostają, reszta zjeżdża i wjeżdża
    if (isBwSheet(s)) {
      const band = s.bwm === 'band';
      let b = kbDefs() + `<p class="plates-kg">${kg ? (band ? '−' : '+') + fmt(kg, 2) : '—'} kg</p>`;
      b += `<div class="seg" role="tablist" aria-label="Dociążenie">${[['belt', 'Pas'], ['band', 'Guma']].map(([k, l]) => `<button class="${(s.bwm || 'belt') === k ? 'on' : ''}" role="tab" aria-selected="${(s.bwm || 'belt') === k}" data-a="bwMode" data-v="${k}">${l}</button>`).join('')}</div>`;
      if (band) {
        const L = BANDS.map((x) => x[0]);
        b += L.includes(kg) ? bandSvg(kg) : `<p class="center muted kb-miss">${kg ? `Nie ma gumy ${fmt(kg, 2)} kg` : 'Dotknij gumę'}</p>`;
        return gearWrap('Dociążenie', b + sizeGrid(L, kg, bandMini, 'Gumy') + gearNudgeHtml('Słabsza', 'Mocniejsza'));
      }
      const r = { out: plCur(s, plGeo(s)), rest: 0 }; r.rest = Math.max(0, Math.round((kg - plSum(r.out)) * 100) / 100);
      b += plateFanSvg(r.out, keep, 'Na pasie', { belt: true, tap: true, clampGo: cg });
      b += `<p class="center small muted">${r.out.length ? `${r.out.length} ${plural(r.out.length, 'talerz', 'talerze', 'talerzy')} na pasie${r.rest ? ` · brakuje ${fmt(r.rest, 2)} kg` : ''}` : 'Dotknij talerz na stojaku'}</p>`;
      return gearWrap('Dociążenie', b + rackHtml(1) + gearNudgeHtml('2,5 kg', '2,5 kg'));
    }
    const title = now === 'stack' ? 'Szafa' : now === 'kb' ? 'Kettla' : mode ? (mode === 2 ? 'Hantle' : 'Hantel') : 'Talerze';
    let b = `<p class="plates-kg">${kg ? fmt(kg, 2) : '—'} kg</p>`;
    if (list.length > 1) b += `<div class="seg" role="tablist" aria-label="Sprzęt">${list.map((g) => `<button class="${g === now ? 'on' : ''}" role="tab" aria-selected="${g === now}" data-a="eqSet" data-v="${g === 'db1' ? 1 : g === 'db2' ? 2 : g === 'stack' ? 3 : g === 'kb' ? 4 : 0}">${LAB[g]}</button>`).join('')}</div>`;
    if (now === 'stack') {
      const step = stepOf(s.exId);
      b += `<div class="seg" role="tablist" aria-label="Skok sztabek">${[2.5, 5, 10].map((v) => `<button class="${v === step ? 'on' : ''}" role="tab" aria-selected="${v === step}" data-a="stackStep" data-v="${v}">Skok ${fmt(v, 1)}</button>`).join('')}</div>`;
      return gearWrap(title, b + stackHtml(kg, step));
    }
    if (now === 'kb') return gearWrap(title, b + kettleHtml(kg) + gearNudgeHtml('Mniejsza', 'Większa'));
    if (mode) {
      if (kg > 0 && kg <= DB_MAX) b += dumbbellSvg(kg, mode);
      else b += `<p class="center muted kb-miss">${kg > DB_MAX ? `Hantle są do ${DB_MAX} kg` : 'Dotknij hantel'}</p>`;
      if (mode === 2 && kg) b += `<p class="center small muted">2 × ${fmt(kg, 2)} kg · razem ${fmt(kg * 2, 2)} kg</p>`;
      return gearWrap(title, b + sizeGrid(DB_SIZES, kg, dbMini, 'Hantle') + gearNudgeHtml(kg <= 10 ? '1 kg' : '2,5 kg', kg < 10 ? '1 kg' : '2,5 kg'));
    }
    const one = now === 'sleeve', n = one ? 1 : 2, bar = barOf(s.exId), own = exById(s.exId).custom;
    const bars = now === 'plates' ? [] : now === 'bar' && !own ? [10, 15, 20] : [0, 10, 15, 20]; // 2.4.0: sztanga zawsze ma gryf, maszyna go nie ma
    // T-bar, landmine: „Same talerze” = w serii zapisujesz tylko talerze (najczęściej); „Gryf …” = gryf wliczony w ciężar
    if (bars.length) b += `<div class="seg" role="tablist" aria-label="Gryf">${bars.map((v) => `<button class="${v === bar ? 'on' : ''}" role="tab" aria-selected="${v === bar}" data-a="barSet" data-v="${v}">${v ? `Gryf ${v}` : one ? 'Same talerze' : 'Bez gryfu'}</button>`).join('')}</div>`;
    const r = { out: plCur(s, { bar, n }), rest: 0 }; r.rest = kg >= bar ? Math.max(0, Math.round((kg - bar - plSum(r.out) * n) * 100) / 100) : 0;
    b += plateFanSvg(r.out, keep, one ? 'Na jedną końcówkę' : 'Na każdą stronę', { tap: true, clampGo: cg });
    if (kg && kg < bar) b += '<p class="center small muted">Mniej niż sam gryf</p>';
    else if (!r.out.length) b += `<p class="center small muted">${kg && r.rest ? `Za mało na talerze (brakuje ${fmt(r.rest, 2)} kg)` : 'Dotknij talerz na stojaku'}</p>`;
    else {
      const side = r.out.reduce((a, p) => a + p, 0);
      b += `<p class="center small muted">${bar ? `Gryf ${bar} kg + ` : ''}${one ? `${fmt(side, 2)} kg na jedną końcówkę` : `2 × ${fmt(side, 2)} kg`}${r.rest ? ` · brakuje ${fmt(r.rest, 2)} kg` : ''}</p>`; // v1.12.3 (Greg): bez listy pod rysunkiem — kg są na talerzach
    }
    return gearWrap(title, b + rackHtml(n) + gearNudgeHtml('2,5 kg', '2,5 kg'));
  },

  summary: () => {
    const w = S.workouts.find((x) => x.id === sheet.id);
    if (!w) return '';
    const st = wStats(w), prs = (w.prs || []).map(prLabel);
    const goals = allGoals().map(({ e, g }) => [e, g]).filter(([e, g]) => w.items.some((it) => it.exId === e.id) && goalDoneW(e, g) === w); // v1.16
    // v2.0.1: ten trening domknął cel tygodnia? (dzień, którego wcześniej nie było, i liczba dni dobiła do celu)
    const wa = weekStart(), wd = w.start >= wa ? weekDays(wa) : null, wn = wd ? wd.size : 0;
    const wkDone = wd && wn >= S.weekGoal && !S.workouts.some((x) => x !== w && isoOf(x.start) === isoOf(w.start)) && wn - 1 < S.weekGoal;
    const backed = S.lastBackup && Date.parse(S.lastBackup) > w.end;
    return `<div class="sheet" role="dialog" aria-modal="true" aria-label="Podsumowanie treningu"><div class="grabber"></div>
    <div class="summary-hero${goals.length || prs.length ? ' party' : ''}" aria-hidden="true"><svg class="sum-logo" viewBox="112 112 800 800"><defs><linearGradient id="sum-g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#D4FF3B"/><stop offset="1" stop-color="#30D158"/></linearGradient></defs><circle cx="512" cy="512" r="330" fill="none" stroke="#1E3B14" stroke-width="118"/><circle class="ring-fill" cx="512" cy="512" r="330" stroke="url(#sum-g)" stroke-width="118" pathLength="1" stroke-dasharray="1" transform="rotate(-90 512 512)" style="--len:1"/><g class="sum-bar"><g transform="translate(512 512) scale(0.46)" fill="#fff"><rect x="-420" y="-35" width="840" height="70" rx="35"/><rect x="-322" y="-165" width="72" height="330" rx="24"/><rect x="-388" y="-115" width="56" height="230" rx="20"/><rect x="250" y="-165" width="72" height="330" rx="24"/><rect x="332" y="-115" width="56" height="230" rx="20"/></g></g></svg></div>
    <div class="stagger">
    <h2 class="center" style="font-size:22px;margin-bottom:4px">Trening zapisany</h2>
    <p class="center muted" style="margin-bottom:14px">${esc(wTitle(w))} · ${dur(w.end - w.start)}</p>
    ${wkDone ? `<div class="wk-done">Cel tygodnia zrobiony · ${wn} z ${S.weekGoal}</div>` : ''}
    <div class="kv"><div class="tile"><div class="k">Serie robocze</div><div class="v">${st.sets}</div></div><div class="tile"><div class="k">${st.vol ? 'Objętość' : st.km ? 'Dystans' : 'Ćwiczenia'}</div><div class="v">${st.vol ? fmt(st.vol, 0) + ' kg' : st.km ? fmt(st.km, 2) + ' km' : w.items.length}</div></div></div>
    ${foodLine(isoOf(w.start))}
    ${goals.length ? `<div class="section-h" style="margin-left:4px">Cel osiągnięty</div><div class="list rec">${goals.map(([e, g]) => `<div class="list-row"><div class="grow"><div class="t">${esc(e.name)}</div><div class="s">${esc(goalLabel(e, g))}</div></div></div>`).join('')}</div>` : ''}
    ${prs.length ? `<div class="section-h" style="margin-left:4px">Nowe rekordy</div><div class="list rec">${prGroups(prs).map((g) => `<div class="list-row"><div class="grow"><div class="t">${esc(g.name)}</div>${g.items.map((p) => `<div class="s">${esc(p.what)}: ${esc(p.v)}${p.old ? ` (było ${esc(p.old)})` : ''}</div>`).join('')}</div></div>`).join('')}</div>` : ''}
    <button class="btn btn-primary" data-a="closeSheet">Gotowe</button>
    ${backed ? '<p class="center small muted backed">✓ Zapisano kopię</p>' : '<button class="btn btn-tinted" data-a="quickBackup">Zrób kopię</button>'}</div></div>`;
  },
  weekgoal: () => sheetWrap('Cel tygodnia', `<p class="small muted" style="margin:0 4px 10px">Dni z treningiem od poniedziałku do niedzieli</p>
    <div class="seg" role="tablist" aria-label="Dni w tygodniu">${[1, 2, 3, 4, 5, 6, 7].map((k) => `<button class="${k === S.weekGoal ? 'on' : ''}" role="tab" aria-selected="${k === S.weekGoal}" data-a="weekGoalSet" data-v="${k}">${k}</button>`).join('')}</div>`), // v2.0.1
  // v2.0: zamiast systemowego okienka; 2.2.3: Anuluj | tytuł | Zapisz jak w innych formularzach (było Gotowe u góry i Zapisz na dole)
  rename: () => {
    const p = planById(sheet.id), t = sheet.k == null ? p : p && p.days[sheet.k], title = sheet.k == null ? 'Nazwa planu' : 'Nazwa dnia';
    return `<div class="sheet" role="dialog" aria-modal="true" aria-label="${title}"><div class="grabber"></div>
    <div class="sheet-head"><button class="nav-btn" data-a="closeSheet" style="justify-self:start">Anuluj</button><h2>${title}</h2><button class="nav-btn bold" data-a="renameSave" style="justify-self:end">Zapisz</button></div>
    <label class="field"><input id="rename-in" value="${esc((t && t.name) || '')}" maxlength="40" autocomplete="off" enterkeyhint="done" aria-label="${title}"></label></div>`;
  },
  setup: () => `<div class="sheet" role="dialog" aria-modal="true" aria-label="Ustawienia stanowiska"><div class="grabber"></div>
    <div class="sheet-head"><button class="nav-btn" data-a="closeSheet" style="justify-self:start">Anuluj</button><h2>Ustawienia stanowiska</h2><button class="nav-btn bold" data-a="setupSave" style="justify-self:end">Zapisz</button></div>
    <p class="small muted" style="margin:0 4px 10px">${esc(exById(sheet.exId).name)}</p>
    <label class="field"><span>Np. siedzisko 4, oparcie 2</span><input id="setup-in" value="${esc(S.setup[sheet.exId] || '')}" maxlength="80" autocomplete="off" enterkeyhint="done"></label></div>`,
};

// ---------- Trening: operacje ----------
function newItem(exId, w) {
  const prev = prevSets(exId, w);
  const n0 = RUNLIKE[exById(exId).type] ? 1 : 3; // bieg zwykle jeden; interwały — dodaj odcinki
  const sets = prev.length ? prev.map((s) => ({ w: null, warm: !!s.warm })) : Array.from({ length: n0 }, () => ({ w: null }));
  return { exId, note: null, sets };
}
// Czyści trening przed zapisem: bez pustych serii i pustych ćwiczeń. Zwraca liczbę pominiętych serii.
function cleanWorkout(w) {
  let dropped = 0;
  const items = [];
  for (const it of w.items) {
    const t = itemType(it);
    const sets = it.sets.filter((s) => setValid(s, t) && !(s.auto && !s.done)).map(({ done, auto, ...s }) => { // v2.0.23: z podpowiedzi bez ✓ — pominięte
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
const backupJSON = () => JSON.stringify({ app: 'greg-gym', format: 1, version: VERSION, exportedAt: new Date().toISOString(), data: { workouts: S.workouts, custom: S.custom, body: S.body, meas: S.meas, food: S.food, rest: S.rest, plans: S.plans, setup: S.setup, bars: S.bars, dbn: S.dbn, stack: S.stack, goals: S.goals, weekGoal: S.weekGoal } }, null, 1);
// v1.9: kopia jednym stuknięciem — dane do schowka, potem Skrót „Kopia zapasowa” (do v2.0.5 „GREG Gym kopia”) zapisuje plik w folderze Skróty w iCloud.
// Schowek musi być zapisany od razu w obsłudze dotknięcia (wymóg iPhone'a), dlatego bez await przed writeText.
// v2.2.3 (Greg, nagranie: „nie kieruj do Skrótów, zostań w apce”): „Zrób kopię” = arkusz udostępniania z plikiem nad Siłką
// → Zapisz w Plikach (iPhone pamięta ostatni folder — data). Skrót „Kopia zapasowa” niepotrzebny: aplikacja z ikony
// nie umie wrócić ze Skrótów. Wywołanie bez await przed share (wymóg iPhone'a: share w obsłudze dotknięcia).
function quickBackup() { doBackup(); }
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
    save(); render(); if (sheet) renderSheet(); toast('Zapisano kopię');
  } catch (e) {
    toast(e && e.name === 'AbortError' ? 'Kopia anulowana' : 'Nie udało się zrobić kopii');
  }
}
async function restoreFile(f) {
  let o;
  try {
    o = JSON.parse(await f.text());
    if (o.app !== 'greg-gym' || !o.data || !Array.isArray(o.data.workouts)) throw new Error('format');
  } catch (e) { toast('To nie plik kopii — wybierz greg-gym-backup-….json z folderu data'); return; }
  const ws = o.data.workouts.filter((w) => w && w.id && Number.isFinite(w.start) && Array.isArray(w.items));
  const when = o.exportedAt ? DF.dayY.format(Date.parse(o.exportedAt)) : 'nieznanej daty';
  ask(`Przywrócić kopię z ${when}?\n${ws.length} ${plural(ws.length, 'trening', 'treningi', 'treningów')} · obecne dane zostaną zastąpione`, 'Przywróć kopię', () => applyRestore(o, ws), false);
}
function applyRestore(o, ws) {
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
  if (o.data.stack) S.stack = cleanStack(o.data.stack);
  if (o.data.goals) S.goals = cleanGoals(o.data.goals); // v1.16 — starsze kopie: cele zostają obecne
  if (o.data.weekGoal) S.weekGoal = cleanWeekGoal(o.data.weekGoal); // v2.0.1
  S.lastBackup = o.exportedAt || null;
  EXMAP = null; sortW(); recomputeAllPRs(); save();
  nav.stacks[nav.tab] = []; render(true);
  toast('Przywrócono kopię');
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
const runImported = (r) => S.workouts.some((w) => Math.abs(w.start - r.start) <= 120000 && w.items.some((it) => RUNLIKE[itemType(it)]));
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
// „Zrzuty ze Stravy i Fitatu” (do v2.0.5 „Zrzut do GREG Gym”) robi zrzut, wyciąga z niego tekst (na telefonie) i dokłada pomniejszony obraz (JPEG w base64):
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
  r.kind = /trening silowy/i.test(head) ? 'strength' : /plywanie|\bbasen|\bswim/i.test(head) ? 'swim' : /\bbieg|biezni|bieganie|Dystans/i.test(t) ? 'run' : 'other';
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

const scSeen = (txt) => { if (/^\s*GG(SHOT|FIT)1/.test(String(txt || ''))) scMark('shot', 'ok'); }; // v2.0.3: Skrót zrzutu działa
async function stravaLoad(txt, wid) {
  scSeen(txt);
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
    if ((p.kind === 'run' || p.kind === 'swim') && (blk.km || blk.t)) w.items.push({ exId: p.kind === 'swim' ? 'swim' : p.tread ? 'treadmill' : 'outdoor-run', sets: [{ w: null, d: blk.km || null, t: blk.t || null }] });
    S.workouts.push(w);
  } else if (!(w = S.workouts.find((x) => x.id === tgt))) { toast('Wybierz trening'); return; }
  w.strava = Object.assign({}, w.strava, blk);
  if (w.items.length === 1 && RUNLIKE[itemType(w.items[0])] && blk.hr) { // sam bieg: tętno też przy serii (jak v1.10)
    for (const x of w.items[0].sets) if (!x.hr) { x.hr = blk.hr; if (blk.hrx) x.hrx = blk.hrx; }
  }
  sortW(); recomputeAllPRs(); save(); closeSheet(); toast('Zapisano');
  const v = cur();
  if (v && v.view === 'wdetail' && v.id === w.id) render(); else push({ view: 'wdetail', id: w.id });
}
// Wykres tętna jak w Stravie: pole pod krzywą, siatka co 20 BPM, przerywana linia = średnie tętno.
function hrChart(pts, t, avg) {
  const W = 343, H = 188, L = 30, R = 6, T = 26, B = 22, PW = W - L - R, PH = H - T - B; // v2.0.2: T 26 — miejsce na dymek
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
  const line = smoothPath(pts.map((v, i) => [X(i), Y(v)])); // v2.1: gładko, pole z gradientem
  const area = `${line}L${X(pts.length - 1)},${Y(lo)}L${X(0)},${Y(lo)}Z`, hid = 'h' + uid();
  const al = avg >= lo && avg <= hi ? `<line x1="${L}" x2="${W - R}" y1="${Y(avg)}" y2="${Y(avg)}" stroke="rgba(255,255,255,.7)" stroke-width="1.2" stroke-dasharray="4 4"/>` : '';
  const sc = scData(pts.map((v, i) => [+X(i), +Y(v), `${v} BPM`, t > 0 ? fmtTime((t * i) / (pts.length - 1)) : '']), T, T + PH);
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" ${sc} role="img" aria-label="Wykres tętna: od ${Math.min(...pts)} do ${Math.max(...pts)} BPM${avg ? `, średnio ${avg}` : ''}">
    <defs><linearGradient id="${hid}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FF453A" stop-opacity=".55"/><stop offset="1" stop-color="#FF453A" stop-opacity=".06"/></linearGradient></defs>
    ${g}<path class="ar" d="${area}" fill="url(#${hid})"/><path class="ln" pathLength="1" d="${line}" fill="none" stroke="#FF6B5E" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"/>${al}</svg>${al ? '<div class="legend"><span><i style="background:rgba(255,255,255,.7);height:2px;border-radius:0;vertical-align:3px"></i>Średnie tętno</span></div>' : ''}`;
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
  scSeen(txt);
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
  openSheet({ type: 'foodform', d: v.d, kcal: v.kcal ?? null, p: v.p ?? null, f: v.f ?? null, c: v.c ?? null, kt: v.kt ?? (old && old.g) ?? null, had: !!old && !v.edit, edit: !!v.edit });
}
// v1.16: pola arkusza celu → sheet.g (zostają po przełączeniu 1/5/10 km).
function goalRead() {
  const v = (id) => { const el = $('#gl-' + id); return el ? el.value.trim() : ''; };
  const t = exById(sheet.exId).type, g = {};
  if (v('w') !== '') g.w = num(v('w'));
  if (v('r') !== '') g.r = num(v('r'));
  if (v('d') !== '') g.d = num(v('d'));
  if (v('t') !== '') g.t = RUNLIKE[t] ? parseRunTime(v('t')) : parseTime(v('t'));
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
  const old = S.food.find((y) => y.d === d), g = (sheet && sheet.kt) || (old && old.g); // v2.0.11: cel kcal z Fitatu („/ 2547 kcal”)
  if (g > 0 && g <= 15000) x.g = Math.round(g);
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
  return `<div class="card food-line">${IC.food} <b>${fmt(x.kcal, 0)} kcal</b>${m ? ` <span class="muted">· ${m} g</span>` : ''}</div>`;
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
  if (kc.filter((v) => v > 0).length < 2) return emptyChart();
  const W = 340, H = 170, L = 6, R = 6, T = 22, B = 22, PH = H - T - B, step = (W - L - R) / n;
  const kgNow = lastKg(today), pmin = mk === 'p' && kgNow ? PROT_LO * kgNow : 0;
  const hiK = Math.max(...kc, pmin) * 1.08, fid = 'f' + uid();
  const bars = kc.map((v, i) => {
    if (!v) return '';
    const h = (v / hiK) * PH, col = td.has(days[i]) ? '#B5F23D' : '#5A5A5E'; // v2.0.8: płaskie kolory (gradient w dwóch barwach wyglądał jak jarmark)
    return `<rect x="${(L + i * step + step * 0.15).toFixed(1)}" y="${(T + PH - h).toFixed(1)}" width="${(step * 0.7).toFixed(1)}" height="${h.toFixed(1)}" rx="2.5" class="bar" style="--i:${i}" fill="${col}" opacity="${days[i] === today ? 0.4 : 0.85}"/>`;
  }).join('');
  const bw = S.body.filter((x) => x.d >= days[0]).sort((a, c) => a.d.localeCompare(c.d));
  let wl = '', wtxt = '', bwY = () => 0;
  if (bw.length) {
    let lo = Math.min(...bw.map((x) => x.kg)), hi = Math.max(...bw.map((x) => x.kg));
    if (hi - lo < 1) { const m = (hi + lo) / 2; lo = m - 0.5; hi = m + 0.5; }
    const X = (d) => (L + (days.indexOf(d) + 0.5) * step).toFixed(1), Y = (v) => (T + 6 + (1 - (v - lo) / (hi - lo)) * (PH - 12)).toFixed(1);
    bwY = Y;
    if (bw.length > 1) wl += `<path class="ln" pathLength="1" d="${smoothPath(bw.map((x) => [+X(x.d), +Y(x.kg)]))}" fill="none" stroke="#F2F2F7" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`;
    wl += bw.map((x) => `<circle cx="${X(x.d)}" cy="${Y(x.kg)}" r="2.6" fill="#F2F2F7" stroke="#1C1C1E" stroke-width="1.4"/>`).join('');
    wtxt = `<text x="${W - R}" y="13" text-anchor="end" class="hd">Waga ${esc(fmt(bw[bw.length - 1].kg, 1))} kg</text>`;
  }
  // v2.0.2: palcem po wykresie — dzień: słupek (albo waga), dymek z wynikiem i wagą
  const wOf = (d) => { const x = bw.find((y) => y.d === d); return x ? x.kg : null; };
  const scp = [];
  days.forEach((d, i) => {
    const v = kc[i], kg = bw.length ? wOf(d) : null;
    if (!v && kg == null) return;
    const lab = [v ? (mk === 'kcal' ? `${fmt(v, 0)} kcal` : `${FOOD_METRICS.find((m) => m[0] === mk)[1]} ${fmt(v, 0)} g`) : '', kg != null ? `${fmt(kg, 1)} kg` : ''].filter(Boolean).join(' · ');
    const y = v ? T + PH - (v / hiK) * PH : +bwY(kg);
    scp.push([n1(L + (i + 0.5) * step), n1(y), lab, (d === today ? 'dziś' : scDate(dayT(d))) + (td.has(d) ? ' · trening' : '')]);
  });
  const sc = scData(scp, T, H - B);
  const py = pmin ? (T + PH - (pmin / hiK) * PH).toFixed(1) : 0;
  const pline = pmin ? `<line x1="${L}" x2="${W - R}" y1="${py}" y2="${py}" stroke="rgba(235,235,245,.6)" stroke-width="1.5" stroke-dasharray="4 4"/>` : '';
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" ${sc} data-bars="1" role="img" aria-label="Wykres: kalorie i waga z 28 dni">
    <defs><linearGradient id="${fid}t" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#D4FF3B"/><stop offset="1" stop-color="#30D158"/></linearGradient><linearGradient id="${fid}r" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#64D2FF"/><stop offset="1" stop-color="#0A84FF"/></linearGradient></defs>
    <line x1="${L}" x2="${W - R}" y1="${H - B}" y2="${H - B}" stroke="rgba(84,84,88,.6)"/>
    ${bars}${pline}${wl}
    <text x="${L}" y="13" class="hd">Maks. ${esc(fmt(Math.max(...kc), 0))} ${unit}</text>${wtxt}
    <text x="${L}" y="${H - 5}">${DF.short.format(dayT(days[0]))}</text>
    <text x="${W - R}" y="${H - 5}" text-anchor="end">Dziś</text>
  </svg>
  <div class="legend"><span><i style="background:#B5F23D"></i>Trening</span><span><i style="background:#5A5A5E"></i>Wolne</span>${bw.length ? '<span><i style="background:#F2F2F7"></i>Waga</span>' : ''}${pmin ? `<span><i style="background:rgba(235,235,245,.6);height:2px;border-radius:0;vertical-align:3px"></i>${fmt(PROT_LO, 1)} g/kg</span>` : ''}</div>`;
}
function foodSection() {
  const st = foodStats();
  let b = '<div class="section-h">Jedzenie · Fitatu</div><div class="card">';
  if (st) {
    b += `<div style="display:flex;align-items:baseline;gap:10px;flex-wrap:wrap"><div style="font-size:28px;font-weight:700">${fmt(st.kcal, 0)} kcal</div><div class="muted">śr. ${st.n} ${plural(st.n, 'dzień', 'dni', 'dni')}</div></div>`;
    // v2.0.8: makro w trzech kafelkach zamiast czterech linijek tekstu
    const low = st.pkg != null && st.pkg < PROT_LO;
    const cell = (v, k, extra = '') => (v != null ? `<div><b>${fmt(v, 0)} g</b><span>${k}</span>${extra}</div>` : '');
    const grid = cell(st.p, 'Białko', st.pkg != null ? `<em${low ? ' class="low"' : ''}>${fmt(st.pkg, 1)} g/kg</em>` : '') + cell(st.f, 'Tłuszcze') + cell(st.c, 'Węglowodany');
    if (grid) b += `<div class="macro-grid">${grid}</div>`;
    const rows = [];
    if (st.tr != null) rows.push(`Trening ${fmt(st.tr, 0)} · wolne ${fmt(st.rs, 0)} kcal`);
    if (st.dkg != null) rows.push(`Waga ${Math.abs(st.dkg) < 0.05 ? '±0' : (st.dkg > 0 ? '+' : '−') + fmt(Math.abs(st.dkg), 1)} kg w ${st.wk} ${plural(st.wk, 'tydz.', 'tyg.', 'tyg.')}`);
    b += rows.map((r) => `<div class="small muted">${r}</div>`).join('');
    const mk = ui.metric.food || 'kcal';
    b += `<div class="seg" role="tablist" style="margin:12px 0 4px">${FOOD_METRICS.map(([k, t]) => `<button class="${k === mk ? 'on' : ''}" role="tab" aria-selected="${k === mk}" data-a="metric" data-id="food" data-k="${k}">${t}</button>`).join('')}</div>`;
    b += foodChart(mk);
  } else {
    b += `<div class="empty-in">${emptyIcon('food', 'sm')}<p class="muted">Brak danych</p></div>`;
  }
  b += '<button class="btn btn-primary" data-a="foodPaste">Wklej z Fitatu</button></div>';
  const recent = S.food.filter((x) => x.kcal > 0).slice(-7).reverse();
  const today = todayISO();
  if (recent.length) b += `<div class="list">${recent.map((x) => swRow('food', `data-d="${x.d}"`, `<button class="list-row" data-a="foodMenu" data-d="${x.d}"><div class="grow"><div class="t">${x.d === today ? 'Dziś' : esc(DF.day.format(dayT(x.d)))}</div>${macroText(x) ? `<div class="s">${esc(macroText(x))} g</div>` : ''}</div><div class="v">${fmt(x.kcal, 0)} kcal</div></button>`)).join('')}</div>`;
  return b;
}

// ---------- Timer przerwy (v1.6) ----------
// Rusza sam po ✓ serii. Czas zapamiętany dla ćwiczenia (S.rest), po rozgrzewce max 1 min, w superserii dopiero po
// ostatnim ćwiczeniu. Stan w S.active.rest = { end, total, exId } — przetrwa zamknięcie aplikacji.
// Ograniczenia aplikacji webowej na iPhonie: dźwięk tylko przy otwartej aplikacji i bez trybu cichego, bez wibracji.
const REST_DEFAULT = 90;
const REST_OPTS = [45, 60, 90, 120, 150, 180, 240, 300];
// Bieg i bieżnia: domyślnie bez timera (po biegu nie ma „następnej serii”); interwały — przerwa między odcinkami.
const restDefault = (exId) => (RUNLIKE[exById(exId).type] && exId !== 'run-intervals' ? 0 : REST_DEFAULT);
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
let restOutT = 0;
function restEl() {
  const el = $('#rest');
  if (!el.firstChild) {
    // v2.0.2: odliczający pierścień zamiast paska (czas w środku), puls w ostatnich 3 s
    el.innerHTML = `<div class="rest-ring"><svg viewBox="0 0 48 48" aria-hidden="true"><defs><linearGradient id="rr-g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#D4FF3B"/><stop offset="1" stop-color="#30D158"/></linearGradient></defs><circle class="rr-t" cx="24" cy="24" r="21"/><circle class="rr-f" cx="24" cy="24" r="21" pathLength="1" stroke-dasharray="1"/></svg><div class="rest-time"></div></div>
      <div class="rest-main"><div class="rest-k"></div><div class="rest-lab" aria-live="polite"></div></div>
      <button class="rest-btn" data-a="restAdj" data-v="-15" aria-label="Skróć przerwę o 15 sekund">−15</button>
      <button class="rest-btn" data-a="restAdj" data-v="15" aria-label="Wydłuż przerwę o 15 sekund">+15</button>
      <button class="rest-btn x" data-a="restSkip" aria-label="Zakończ przerwę">✕</button>`;
  }
  return el;
}
function restRender(done = false, left = 0, r = null) {
  const el = restEl(), show = !!r || done;
  document.body.classList.toggle('has-rest', show);
  clearTimeout(restOutT);
  if (!show) {
    if (!el.classList.contains('hidden') && !el.classList.contains('out') && !reduceMotion()) { el.classList.add('out'); restOutT = setTimeout(() => { el.classList.add('hidden'); el.classList.remove('out'); }, 200); }
    else if (!el.classList.contains('out')) el.classList.add('hidden');
    return;
  }
  if (el.classList.contains('hidden') || el.classList.contains('out')) { el.classList.remove('hidden', 'out'); pulse(el, 'in'); }
  el.classList.toggle('done', done);
  const time = done ? '' : `${Math.floor(left / 60)}:${pad(left % 60)}`;
  const head = done ? 'Koniec przerwy' : 'Przerwa', lab = done ? 'Czas na następną serię' : exById(r.exId).name;
  const t = $('.rest-time', el), h = $('.rest-k', el), l = $('.rest-lab', el), ring = $('.rest-ring', el);
  if (t.textContent !== time) t.textContent = time;
  if (h.textContent !== head) h.textContent = head;
  if (l.textContent !== lab) l.textContent = lab;
  h.setAttribute('aria-label', done ? 'Koniec przerwy' : `Przerwa: zostało ${left} s`);
  const frac = done ? 0 : Math.max(0, Math.min(1, (r.end - Date.now()) / (r.total * 1000)));
  $('.rr-f', el).style.strokeDashoffset = (1 - frac).toFixed(4);
  const last = !done && left <= 3;
  ring.classList.toggle('last', last);
  if (last && ring.dataset.beat !== String(left)) { ring.dataset.beat = left; if (!reduceMotion()) pulse(ring, 'beat'); }
  if (!last) delete ring.dataset.beat;
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') return;
  if (S.active && S.active.rest) restRun();
});

// ---------- Akcje (dotknięcia) ----------
const ACTIONS = {
  tab(d) {
    const same = nav.tab === d.tab;
    if (same && !nav.stacks[d.tab].length) { window.scrollTo({ top: 0, behavior: reduceMotion() ? 'auto' : 'smooth' }); return; } // v2.0: jak w iOS
    if (same) { nav.stacks[d.tab] = []; navAnim = 'pop'; } else navAnim = 'tab';
    nav.tab = d.tab;
    render(true);
    if (!same) pulse($(`.tabbar button[data-tab="${d.tab}"]`), 'bump');
  },
  undo() { const f = undoFn; undoFn = null; $('#toast').classList.remove('show'); if (f) f(); },
  back,
  closeSheet,
  swDel(d, el) { const sw = el.closest('.sw'); if (sw) swDelete(sw); }, // v2.0.2
  calDay(d) { ui.calD = d.d; render(); },
  calNav(d) { const m = new Date(ui.calM), nx = new Date(m.getFullYear(), m.getMonth() + Number(d.v), 1); if (nx.getFullYear() > CAL_END_Y) return; ui.calM = nx.getTime(); render(); pulse($('.cal-grid'), Number(d.v) > 0 ? 'from-r' : 'from-l'); },
  calToday() { ui.calM = null; ui.calD = null; render(); },
  act(d) { const a = sheet.acts[+d.k]; closeSheet(); a.run(); },
  scGet(d) { // v2.0.3: pobranie Skrótu; gdy już jest — najpierw pytanie (drugi raz = drugi Skrót w telefonie)
    const f = SHORTCUT_FILES.find((x) => x.k === d.k); if (!f) return;
    // v2.0.12: GitHub Pages podaje .shortcut jako application/octet-stream, a Safari w iPhonie pokazywało plik jako tekst
    // (zrzut Grega) → pobieramy plik sami i podajemy go jako pobranie z nazwą (atrybut download) — iPhone pyta „Pobrać?”.
    const go = async () => {
      try {
        const r = await fetch(scUrl(f), { cache: 'reload' });
        if (!r.ok) throw new Error(r.status);
        const u = URL.createObjectURL(new Blob([await r.arrayBuffer()], { type: 'application/octet-stream' }));
        const a = document.createElement('a');
        a.href = u; a.download = f.name + '.shortcut'; a.rel = 'noopener';
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(u), 60000);
        scMark(f.k, 'got'); render();
      } catch (e) { toast('Nie udało się pobrać — sprawdź internet'); }
    };
    const st = scState(f.k);
    if (!st) { go(); return; }
    actionSheet(st.ok ? `Masz już Skrót „${f.name}”` : `Skrót „${f.name}” już pobrany`, [{ label: 'Pobierz ponownie', destructive: false, run: go }]);
  },

  start(d, el) {
    if (S.active) return;
    S.active = { id: uid(), start: Date.now(), note: '', items: [] };
    growFrom(el); save(); navAnim = 'tab'; render(true); // v1.12.1 (Greg): od razu ekran treningu — listę otwiera „Dodaj ćwiczenie”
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
      if (day) for (const id of sheet.sel) day.items.push({ exId: id, n: RUNLIKE[exById(id).type] ? 1 : 3 });
      closeSheet(); save(); render();
      return;
    }
    const w = curW(), added = sheet.sel.length;
    for (const id of sheet.sel) w.items.push(newItem(id, w));
    closeSheet(); persist(); render();
    // Przewiń do pierwszego nowo dodanego ćwiczenia.
    const cards = document.querySelectorAll('.excard');
    const c = cards[cards.length - added];
    if (c) c.scrollIntoView({ block: 'start', behavior: reduceMotion() ? 'auto' : 'smooth' });
    [...cards].slice(-added).forEach((x, k) => { x.style.animationDelay = k * 45 + 'ms'; x.classList.add('row-in'); }); // v2.0
  },
  check(d) {
    const w = curW(), it = w.items[+d.i], s = it.sets[+d.j], type = itemType(it);
    if (!s.done && !setValid(s, type)) {
      const src = prevMatch(prevSets(it.exId, w), it.sets, +d.j) || (+d.j > 0 ? it.sets[+d.j - 1] : null);
      if (src && setValid(src, type)) { for (const f of fieldsOf(type)) if (s[f] == null || (f !== 'w' && !(s[f] > 0))) s[f] = src[f] ?? null; }
      else { toast('Wpisz wynik serii'); return; }
    }
    // 2.4.0: klawiatura otwarta → chowam ją i puszczam animację chwilę później, inaczej ginie pod zjeżdżającą klawiaturą
    const field = document.activeElement, typing = !!(field && field.matches && field.matches('input.sin, input.set-note, textarea'));
    if (typing) field.blur();
    const wait = typing ? 300 : 0;
    s.done = !s.done;
    persist(); render();
    if (s.done) {
      const cheered = cur().view !== 'edit' && cheerGoals(w, wait + 350); // 2.4.0
      const chk = document.querySelector(`.check[data-i="${d.i}"][data-j="${d.j}"]`);
      if (chk) chk.style.animationDelay = wait + 'ms';
      pulse(chk, 'pop-once'); haptic(); // v2.0
      // v2.2.0 (Greg): seria zalewa się zielenią od lewej, numer na chwilę zamienia się w ✓; ostatnia seria → karta błyska
      const row = document.querySelector(`.srow[data-i="${d.i}"][data-j="${d.j}"]`);
      if (row && !reduceMotion()) {
        row.style.animationDelay = `${wait}ms, ${wait}ms`;
        row.classList.add('wave');
        if (row.classList.contains('is-pr')) { // rekord: puchar wskakuje i lecą iskry — w chwili ✓
          row.classList.add('pr-new');
          if (!cheered) setTimeout(() => prBurst(d.i, d.j), wait + 180);
        }
        const no = row.querySelector('.setno');
        if (no) { const lab = no.textContent; no.innerHTML = '<span class="sn-ok">✓</span>'; no.firstChild.style.animationDelay = wait + 'ms'; setTimeout(() => { if (no.isConnected) { no.textContent = lab; no.classList.add('sn-back'); } }, 750 + wait); }
        if (it.sets.every((x) => x.done || x.warm)) { const card = row.closest('.excard'); if (card) pulse(card, 'flash'); }
      }
    }
    // Timer przerwy tylko w trwającym treningu; w superserii dopiero po ostatnim ćwiczeniu.
    const nx = w.items[+d.i + 1];
    if (s.done && w === S.active && cur().view !== 'edit' && !(it.sup && nx && nx.sup === it.sup)) startRest(it, s);
  },
  addSet(d) {
    const w = curW(), it = w.items[+d.i];
    it.sets.push({ w: null, warm: false });
    persist(); render();
    const rows = document.querySelectorAll(`.srow[data-i="${d.i}"]`);
    if (rows.length) rows[rows.length - 1].classList.add('row-in'); // v2.0
  },
  setMenu(d) {
    const w = curW(), it = w.items[+d.i], s = it.sets[+d.j];
    const note = s.n != null
      ? { label: 'Usuń notatkę serii', run: () => { delete s.n; persist(); render(); } }
      : { label: 'Dodaj notatkę do serii', run: () => { s.n = ''; persist(); render(); const el = document.querySelector(`.set-note[data-i="${d.i}"][data-j="${d.j}"]`); if (el) el.focus(); } };
    const acts = [], ge = gearEntry(w, +d.i, +d.j);
    if (ge) acts.push(ge);
    acts.push(
      { label: s.warm ? 'Zmień na serię roboczą' : 'Zmień na rozgrzewkową', run: () => { s.warm = !s.warm; persist(); render(); } },
      note,
      { label: 'Usuń serię', destructive: true, run: () => delSet(+d.i, +d.j) }, // v2.0.2: wspólne z przesunięciem w lewo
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
        run: () => addWarmup(w, it),
      });
    }
    if (!RUNLIKE[itemType(it)]) acts.push({ label: S.setup[it.exId] ? 'Zmień ustawienia stanowiska' : 'Ustawienia stanowiska', run: () => ACTIONS.setupEdit({ id: it.exId }) });
    if (i < w.items.length - 1 && !(it.sup && w.items[i + 1].sup === it.sup)) acts.push({ label: 'Superseria z następnym', run: () => { linkSup(w, i); redraw(); } });
    if (it.sup) acts.push({ label: 'Rozłącz superserię', run: () => { delete it.sup; normSup(w); redraw(); } });
    if (i > 0) acts.push({ label: 'Przesuń wyżej', run: () => { moveItem(w, i, -1); redraw(); } });
    if (i < w.items.length - 1) acts.push({ label: 'Przesuń niżej', run: () => { moveItem(w, i, 1); redraw(); } });
    acts.push({
      label: 'Usuń ćwiczenie', destructive: true,
      run: () => {
        const del = () => { w.items.splice(i, 1); normSup(w); redraw(); };
        if (it.sets.some((s) => setValid(s, itemType(it)))) ask('Ćwiczenie ma wpisane serie', 'Usuń ćwiczenie', del); else del();
      },
    });
    actionSheet(exById(it.exId).name, acts);
  },
  finish() {
    const w = S.active;
    if (!w) return;
    const stale = !!w.last && Date.now() - w.last > STALE_MS; // 2.4.0
    const { w: done, dropped } = cleanWorkout({ ...w, end: stale ? Math.max(w.last, w.start + 60e3) : Date.now() });
    if (!done.items.length) {
      ask('Brak wpisanych serii', 'Odrzuć trening', () => { S.active = null; save(); stopRest(); render(true); });
      return;
    }
    const notes = [dropped ? `${dropped} ${plural(dropped, 'seria zostanie pominięta', 'serie zostaną pominięte', 'serii zostanie pominiętych')}` : '', stale ? `Czas do ostatniej zmiany: ${DF.time.format(done.end)}` : ''].filter(Boolean);
    const msg = ['Zakończyć trening?', ...notes].join('\n');
    ask(msg, 'Zakończ trening', () => {
      if (S.active !== w) return;
      done.prs = computePRs(done);
      S.workouts.push(done); sortW();
      S.active = null; save(); stopRest();
      nav.stacks.workout = [];
      render(true);
      openSheet({ type: 'summary', id: done.id });
      haptic();
    }, false, true);
  },
  cancelW() {
    ask('Serie z tego treningu zostaną usunięte', 'Odrzuć trening', () => { S.active = null; save(); stopRest(); render(true); });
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
    if (!done.items.length && !done.strava) { toast('Trening musi mieć co najmniej jedną serię'); return; }
    const k = S.workouts.findIndex((x) => x.id === done.id);
    if (k >= 0) S.workouts[k] = done;
    sortW(); recomputeAllPRs(); save();
    back(); toast('Zapisano zmiany');
  },
  delW(d) {
    ask('Tego nie można cofnąć', 'Usuń trening', () => ACTIONS.delWGo(d));
  },
  delWGo(d) {
    S.workouts = S.workouts.filter((w) => w.id !== d.id);
    recomputeAllPRs(); save(); back();
    toast('Usunięto trening');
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
    if (isUsed(d.id)) { toast('Ćwiczenie ma zapisane serie — nie można go usunąć'); return; }
    ask('Usunąć ćwiczenie?', 'Usuń ćwiczenie', () => ACTIONS.delExGo(d));
  },
  delExGo(d) {
    S.custom = S.custom.filter((e) => e.id !== d.id);
    for (const p of S.plans) for (const day of p.days) day.items = day.items.filter((x) => x.exId !== d.id); // v1.12
    delete S.setup[d.id]; delete S.bars[d.id]; delete S.dbn[d.id]; delete S.stack[d.id];
    EXMAP = null; save(); back();
  },

  // ---------- v1.12: plany, ustawienia maszyny, talerze ----------
  newPlan() {
    const p = { id: uid(), name: newPlanName(), days: [] };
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
  planRename(d) { // 2.5.0 (Greg, nagranie): zmiana nazwy w oknie jak inne formularze; kursor na końcu, bez zaznaczania
    openSheet({ type: 'rename', id: d.id, k: d.k != null ? +d.k : null });
    const el = $('#rename-in');
    if (!el) return;
    el.focus();
    try { el.setSelectionRange(el.value.length, el.value.length); } catch (x) { /* bez kursora na końcu */ }
  },
  renameSave() {
    const p = planById(sheet.id), t = sheet.k == null ? p : p && p.days[sheet.k], el = $('#rename-in');
    const name = el ? el.value.trim().slice(0, 40) : '';
    if (t && name) { t.name = name; save(); } // puste pole = nazwa bez zmian
    closeSheet(); render();
  },
  planAddEx(d) { openSheet({ type: 'picker', sel: [], q: '', target: { p: d.id, k: +d.k } }); },
  planStart(d, el) {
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
    growFrom(el); // v2.2.0
    nav.tab = 'workout'; nav.stacks.workout = []; navAnim = 'tab';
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
    acts.push({ label: 'Kopiuj dzień', run: () => copyDay(p, day, p) });
    const others = S.plans.filter((x) => x !== p);
    if (others.length) acts.push({ label: 'Kopiuj do innego planu', run: () => actionSheet('Kopiuj do planu', others.map((x) => ({ label: x.name || 'Plan', run: () => copyDay(p, day, x) }))) });
    acts.push({ label: 'Usuń dzień', destructive: true, run: () => rowDelete({ sw: 'pday', id: p.id, k }) });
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
    acts.push({ label: 'Usuń z planu', destructive: true, run: () => rowDelete({ sw: 'pitem', id: p.id, k: d.k, j }) });
    actionSheet(exById(x.exId).name, acts);
  },
  planDel(d) {
    const p = planById(d.id);
    if (!p) return;
    ask(`Usunąć plan „${p.name || 'Plan'}”?\nHistoria treningów zostaje`, 'Usuń plan', () => { S.plans = S.plans.filter((x) => x.id !== d.id); save(); back(); });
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
    const acts = [{ label: 'Nowy plan', run: () => { const p = { id: uid(), name: newPlanName(), days: [] }; S.plans.push(p); add(p); } }];
    for (const p of S.plans) acts.push({ label: `Nowy dzień w „${p.name || 'Plan'}”`, run: () => add(p) });
    actionSheet('Zapisz jako plan', acts);
  },
  setupEdit(d) {
    openSheet({ type: 'setup', exId: d.id });
    const el = $('#setup-in');
    if (el) el.focus();
  },
  setupSave() {
    const el = $('#setup-in'), id = sheet && sheet.exId;
    if (!el || !id) return;
    const t = el.value.trim().replace(/\s+/g, ' ').slice(0, 80);
    if (t) S.setup[id] = t; else delete S.setup[id];
    save(); closeSheet(); render();
  },
  barSet(d) {
    const s = sheet, nb = +d.v, ob = barOf(s.exId);
    if (nb === ob) return;
    const n = sidesOf(s.exId), a = (platesFor(s.kg, ob, n) || { out: [] }).out, b = (platesFor(s.kg, nb, n) || { out: [] }).out;
    let k = 0;
    while (k < a.length && k < b.length && a[k] === b[k]) k++;
    S.bars[s.exId] = nb; save();
    s.plKeep = k;
    // v2.0.2: talerze, które się zmieniają, zjeżdżają z tulei (od zewnętrznego), potem wjeżdżają nowe
    const els = [...document.querySelectorAll('#sheet-root .plate-fan .pl')].filter((el, i) => el.classList.contains('clamp') || i >= k);
    if (reduceMotion() || !els.length) { renderSheet(); return; }
    els.reverse().forEach((el, i) => { el.style.setProperty('--d', i * 45 + 'ms'); el.classList.add('pl-out'); });
    setTimeout(() => { if (sheet === s) renderSheet(); }, 200 + els.length * 45);
  },
  // v1.16: cele
  goalNew() { openSheet({ type: 'picker', sel: [], q: '', goal: true }); },
  goalEdit(d) { // d.gid = istniejący cel; bez niego — nowy (dla biegu/pływania domyślnie pierwszy dystans bez celu)
    const e = exById(d.id), g = d.gid ? goalsOf(d.id).find((x) => x.i === d.gid) : null, L = goalDists(e.type);
    const free = L.find(([k]) => !goalsOf(d.id).some((x) => x.k === k)) || L[1];
    openSheet({ type: 'goal', exId: d.id, gid: g ? g.i : null, g: g ? { ...g } : null, k: (g && g.k) || free[0] });
  },
  goalRun(d) { goalRead(); sheet.k = d.k; renderSheet(); },
  goalSave() {
    const e = exById(sheet.exId), g = goalRead();
    const bad = (m) => { toast(m); return null; };
    let x = null;
    if (e.type === 'wr' && g.w > dbCap(e.id)) x = bad(`Hantle do ${DB_MAX} kg`);
    else if (e.type === 'wr') x = g.w > 0 && g.w <= 1000 ? { w: g.w, r: Math.min(Math.max(Math.round(g.r || 1), 1), 100) } : bad('Wpisz ciężar');
    else if (e.type === 'bw') x = g.r >= 1 && g.r <= 1000 ? { r: Math.round(g.r), ...(g.w > 0 ? { w: g.w } : {}) } : bad('Wpisz powtórzenia');
    else if (e.type === 'time') x = g.t > 0 ? { t: Math.round(g.t) } : bad('Wpisz czas');
    else if (e.type === 'dist') x = g.d > 0 ? { d: Math.round(g.d) } : bad('Wpisz dystans');
    else x = g.t > 0 ? { k: sheet.k, t: Math.round(g.t) } : bad('Wpisz czas');
    if (!x) return;
    const list = (S.goals[e.id] || []).slice(), old = sheet.gid && list.find((y) => y.i === sheet.gid);
    x.at = (old && old.at) || todayISO();
    x.i = old ? old.i : newGid();
    // ten sam cel w innym zapisie (np. te same powtórzenia, ten sam dystans) zastępuje poprzedni, zamiast dublować
    const rest = list.filter((y) => y.i !== x.i && !goalSameSlot(e, y, x));
    S.goals[e.id] = goalSort(e, [...rest, x]); save(); closeSheet(); render(); toast('Zapisano cel');
  },
  goalDel() {
    const id = sheet.exId, gid = sheet.gid;
    ask('Usunąć cel?', 'Usuń cel', () => {
      const l = (S.goals[id] || []).filter((y) => y.i !== gid);
      if (l.length) S.goals[id] = l; else delete S.goals[id];
      save(); render();
    });
  },
  eqSet(d) { S.dbn[sheet.exId] = +d.v; save(); renderSheet(); },
  stackOpen(d) { const w = curW(), it = w && w.items[+d.i]; if (it) openStack(+d.i, stackRow(it)); },
  stackPick(d) { stackSet(+d.v); },
  // 2.4.0 BUILD 12: talerze ze stojaka na gryf / pas, zdejmowanie stuknięciem, − / +, Pas | Guma
  plOn(d) {
    const s = sheet, g = plGeo(s), old = plCur(s, g), nk = g.bar + (plSum(old) + +d.v) * g.n;
    if (nk > gearCap(s)) { toast(`Najwięcej ${fmt(gearCap(s), 0)} kg`); return; }
    s.pl = [...old, +d.v]; s.plKeep = old.length; s.clampGo = 1; stackSet(nk);
  },
  plOff(d) {
    const s = sheet, g = plGeo(s), k = +d.k, old = plCur(s, g), nk = g.bar + plSum(old.slice(0, k)) * g.n;
    const go = () => { if (sheet !== s) return; s.pl = old.slice(0, k); s.plKeep = k; s.clampGo = 1; stackSet(nk); };
    const els = [...document.querySelectorAll('#sheet-root .plate-fan .pl')].filter((el, i) => el.classList.contains('clamp') || i >= k);
    if (reduceMotion() || !els.length) { go(); return; }
    els.reverse().forEach((el, i) => { el.style.setProperty('--d', i * 45 + 'ms'); el.classList.add('pl-out'); });
    setTimeout(go, 200 + els.length * 45);
  },
  gearNudge(d) {
    const s = sheet, dir = +d.v, kg = s.kg || 0, now = gearMode(s.exId);
    const pick = (L) => { const nx = dir > 0 ? L.find((x) => x > kg + 1e-9) : [...L].reverse().find((x) => x < kg - 1e-9); if (nx != null) stackSet(nx); else if (dir < 0 && kg) stackSet(0); };
    if (isBwSheet(s) && s.bwm === 'band') return pick(BANDS.map((x) => x[0]));
    if (!isBwSheet(s) && now === 'kb') return pick(KB_SIZES);
    if (!isBwSheet(s) && dbOf(s.exId)) return pick(DB_SIZES);
    const g = plGeo(s), nk = Math.max(g.bar, kg) + dir * 2.5, v = nk < g.bar ? (dir < 0 && kg > g.bar ? g.bar : 0) : nk;
    s.plKeep = plKeep(plCur(s, g), plOut(v, g)); s.clampGo = 1; s.pl = null; stackSet(v);
  },
  gearDone() { // BUILD 12 (Greg): „Gotowe” wpisuje pokazany ciężar (np. z poprzedniego razu), gdy seria jest pusta
    const s = sheet, w = curW(), it = w && w.items[s.i], set = it && it.exId === s.exId ? it.sets[s.j] : null;
    if (set && set.w == null && s.kg) stackSet(s.kg);
    closeSheet();
  },
  bwMode(d) { const s = sheet; if ((s.bwm || 'belt') === d.v) return; s.bwm = d.v; if (s.kg) stackSet(0); else renderSheet(); },
  stackNudge(d) { stackSet((sheet.kg || 0) + +d.v); },
  stackStep(d) { S.stack[sheet.exId] = +d.v; save(); renderSheet(); },
  weekGoal() { openSheet({ type: 'weekgoal' }); }, // v2.0.1
  weekGoalSet(d) { S.weekGoal = cleanWeekGoal(d.v); save(); renderSheet(); render(); }, // v1.12.2: sztanga / hantel / 2 hantle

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
      { label: 'Usuń dzień', destructive: true, run: () => rowDelete({ sw: 'food', d: d.d }) },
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
    actionSheet(DF.dayY.format(dayT(d.d)), [{ label: 'Usuń pomiar', destructive: true, run: () => rowDelete({ sw: 'bw', d: d.d }) }]);
  },

  addMeas() { openSheet({ type: 'meas' }); },
  openMeas(d) { push({ view: 'meas', k: d.k }); },
  openRecords() { push({ view: 'records' }); },
  warmAdd(d) { const w = curW(), it = w && w.items[+d.i]; if (it) addWarmup(w, it); },
  // v2.0.23 (wybór Grega): stuknięcie w podpowiedź wpisuje jej liczby do pustych serii roboczych (nie nadpisuje wpisanych).
  hintFill(d) {
    const w = curW(), it = w && w.items[+d.i];
    if (!it) return;
    progressHint(it, w);
    const t = hintT;
    if (!t) return;
    let n = 0;
    for (const s of it.sets) {
      if (s.warm || s.done) continue;
      let ch = false;
      if (t.w != null && s.w == null) { s.w = t.w; ch = true; }
      if (t.r != null && s.r == null) { s.r = t.r; ch = true; }
      if (t.t != null && s.t == null) { s.t = t.t; ch = true; }
      if (t.d != null && s.d == null) { s.d = t.d; ch = true; }
      if (ch) { n++; s.auto = 1; } // v2.0.23: wpisane z podpowiedzi — bez ✓ nie trafia do zapisu
    }
    if (!n) { toast('Brak pustych serii'); return; }
    persist(); render(); haptic();
    const e = exById(it.exId), txt = t.t != null ? fmtTime(t.t) : t.d != null ? `${fmt(t.d, 0)} m` : `${t.w != null ? `${e.type === 'bw' ? '+' : ''}${fmt(t.w, 2)} kg × ` : ''}${t.r} powt.`;
    toast(`Wpisane: ${txt} · ${n} ${plural(n, 'seria', 'serie', 'serii')}`);
  },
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
      { label: 'Usuń pomiary z tego dnia', destructive: true, run: () => rowDelete({ sw: 'meas', d: d.d }) },
    ]);
  },

  quickBackup,
  backup: doBackup,
  restore() { $('#file-input').click(); },
  reload() { location.reload(); },
  // v2.2.1 (Greg): stuknięcie w kartę „O aplikacji” sprawdza wersję na stronie; nowsza → pobiera i odświeża aplikację.
  async checkUpdate(d, el) {
    if (updBusy) return;
    updBusy = true;
    const st = el && el.querySelector('.upd'), say = (t) => { if (st) { st.textContent = t; st.classList.toggle('ok', t === 'Aktualna'); } };
    say('Sprawdzam…');
    try {
      const txt = await (await fetch('sw.js?v=' + Date.now(), { cache: 'no-store' })).text();
      const m = txt.match(/const VERSION = '([\d.]+)'/), bm = txt.match(/const BUILD = (\d+)/);
      if (!m) throw new Error('brak wersji');
      const c = cmpVer(m[1], VERSION);
      if (c < 0 || (c === 0 && (bm ? +bm[1] : 0) <= BUILD)) { say('Aktualna'); toast(`Masz najnowszą wersję ${VERSION}`); haptic(); return; }
      say(`Pobieram ${m[1]}…`); toast(`Jest nowa wersja ${m[1]} — pobieram`);
      const reg = navigator.serviceWorker && await navigator.serviceWorker.getRegistration();
      if (reg) {
        await new Promise((ok) => { // nowy service worker sam się włącza (skipWaiting + claim) — czekamy na przejęcie strony, max 20 s
          const t = setTimeout(ok, 20000);
          navigator.serviceWorker.addEventListener('controllerchange', () => { clearTimeout(t); ok(); }, { once: true });
          reg.update().catch(() => { clearTimeout(t); ok(); });
        });
      }
      location.reload();
    } catch (e) {
      say('Sprawdź'); toast(navigator.onLine === false ? 'Brak internetu — spróbuj później' : 'Nie udało się sprawdzić wersji');
    } finally { updBusy = false; }
  },
};
// v2.2.0 (Greg): kalendarz w Historii — przesunięcie palcem w bok zmienia miesiąc (miesiąc jedzie za palcem).
// Decyzja po 10 px: poziomo = kalendarz, pionowo = przewijanie strony. Za krótko albo koniec zakresu → wraca na miejsce.
(() => {
  let g = null, x0 = 0, y0 = 0, dx = 0, mode = null, eatClick = false;
  document.addEventListener('pointerdown', (ev) => {
    const grid = ev.target.closest && ev.target.closest('.cal-grid');
    if (!grid || !ev.isPrimary) return;
    g = grid; x0 = ev.clientX; y0 = ev.clientY; dx = 0; mode = null;
  });
  document.addEventListener('pointermove', (ev) => {
    if (!g) return;
    const ddx = ev.clientX - x0, ddy = ev.clientY - y0;
    if (!mode) { if (Math.abs(ddx) < 10 && Math.abs(ddy) < 10) return; mode = Math.abs(ddx) > Math.abs(ddy) ? 'x' : 'y'; }
    if (mode !== 'x') { g = null; return; }
    dx = ddx;
    const atEnd = dx < 0 && g.closest('.cal').querySelector('.cal-arrow[data-v="1"]')?.disabled;
    const v = atEnd ? dx / 4 : dx; // opór na grudniu 2050
    g.style.transition = 'none'; g.style.transform = `translateX(${v}px)`; g.style.opacity = String(1 - Math.min(0.5, Math.abs(v) / 400));
  });
  const end = () => {
    if (!g) return;
    const grid = g; g = null;
    if (mode !== 'x') return;
    eatClick = true; setTimeout(() => { eatClick = false; }, 60);
    const atEnd = grid.closest('.cal').querySelector('.cal-arrow[data-v="1"]')?.disabled;
    if (Math.abs(dx) > 50 && !(dx < 0 && atEnd)) { ACTIONS.calNav({ v: dx < 0 ? '1' : '-1' }); haptic(); return; }
    grid.style.transition = 'transform .3s var(--ease-drawer), opacity .3s'; grid.style.transform = ''; grid.style.opacity = '';
  };
  document.addEventListener('pointerup', end);
  document.addEventListener('pointercancel', end);
  document.addEventListener('click', (ev) => { if (eatClick && ev.target.closest && ev.target.closest('.cal-grid')) { ev.stopPropagation(); ev.preventDefault(); } }, true);
})();

let updBusy = false;
// Porównanie wersji „2.10.0” > „2.9.3” (liczbowo, część po części).
function cmpVer(a, b) { const x = a.split('.').map(Number), y = b.split('.').map(Number); for (let i = 0; i < Math.max(x.length, y.length); i++) { const d = (x[i] || 0) - (y[i] || 0); if (d) return d; } return 0; }

// ---------- v2.3.0: ruch za palcem (ankieta Grega: wszystkie 4) ----------
// 1) Nazwa przelatuje w tytuł nowego ekranu.
function flySource(el) {
  const t = el && (el.querySelector('.t, .b3-tx b') || (el.matches('.ex-name, .name') ? el : null));
  if (!t) return null;
  const rg = document.createRange();
  rg.selectNodeContents(t);
  const r = rg.getClientRects()[0];
  if (!r) return null;
  const cs = getComputedStyle(t);
  return { text: t.textContent.trim(), left: r.left, top: r.top, size: parseFloat(cs.fontSize), color: cs.color };
}
function setFly(el) { flyFrom = flySource(el); }
function flyTitle(src) {
  const t = $('#main .large-title');
  if (!t || !t.animate || t.textContent.trim() !== src.text) return;
  const rg = document.createRange();
  rg.selectNodeContents(t);
  const first = rg.getClientRects()[0];
  if (!first) return;
  const tr = t.getBoundingClientRect(), cs = getComputedStyle(t), fx = document.createElement('div');
  fx.className = 'fly-title';
  fx.setAttribute('aria-hidden', 'true');
  fx.textContent = src.text;
  Object.assign(fx.style, { left: tr.left + 'px', top: tr.top + 'px', width: tr.width + 'px', fontFamily: cs.fontFamily, fontSize: cs.fontSize, fontWeight: cs.fontWeight, lineHeight: cs.lineHeight, letterSpacing: cs.letterSpacing });
  document.body.appendChild(fx);
  t.style.visibility = 'hidden';
  const k = src.size / parseFloat(cs.fontSize);
  // przesunięcie liczone między początkami tekstu, nie ramek
  const dx = src.left - tr.left - (first.left - tr.left) * k, dy = src.top - tr.top - (first.top - tr.top) * k;
  const done = () => { fx.remove(); t.style.visibility = ''; };
  fx.animate([{ transform: `translate(${dx}px, ${dy}px) scale(${k})`, color: src.color }, { transform: 'none', color: cs.color }], { duration: 380, easing: 'cubic-bezier(.32,.72,0,1)' }).finished.then(done, done);
  setTimeout(done, 700); // zapas, gdy animacje stoją (karta w tle)
}

// Słuchacze ruchu palca tylko na czas gestu (stały touchmove bez „passive” spowalniałby przewijanie).
function touchTrack(move, end) {
  const stop = () => {
    document.removeEventListener('touchmove', move, { passive: false });
    document.removeEventListener('touchend', up, { passive: false });
    document.removeEventListener('touchcancel', up, { passive: false });
  };
  const up = (ev) => { stop(); end(ev); };
  document.addEventListener('touchmove', move, { passive: false });
  document.addEventListener('touchend', up, { passive: false });
  document.addEventListener('touchcancel', up, { passive: false });
  return stop;
}

// 2) Okno od dołu ściągane palcem w dół (uchwyt, nagłówek albo treść przewinięta na samą górę).
// Gdy w oknie coś wpisano albo zaznaczono — okno tylko się ugina i wraca (nic nie ginie przez przypadek).
const sheetDirty = () => !!sheet && (!!sheet.dirty || sheet.type === 'strava' || sheet.type === 'foodform' || (sheet.type === 'picker' && !!sheet.sel && sheet.sel.length > 0));
document.addEventListener('input', (e) => { if (sheet && e.target.type !== 'search' && e.target.closest && e.target.closest('#sheet-root')) sheet.dirty = true; });
// 2.4.0: sprężyna (tłumienie i czas reakcji jak w iOS) — startuje z prędkością palca (px/s) i da się ją przerwać.
function springRun(from, to, v0, step, done, o = {}) {
  const z = o.damping || 1, w = (2 * Math.PI) / (o.response || 0.34), x0 = from - to;
  const wd = z < 1 ? w * Math.sqrt(1 - z * z) : 0, B = z < 1 ? (v0 + z * w * x0) / wd : v0 + w * x0;
  const at = (t) => to + Math.exp(-z * w * t) * (z < 1 ? x0 * Math.cos(wd * t) + B * Math.sin(wd * t) : x0 + B * t);
  let raf = 0, timer = 0, t0 = 0, prev = from, live = true;
  const h = { value: from, stop() { live = false; cancelAnimationFrame(raf); clearTimeout(timer); } };
  const end = () => { if (!live) return; h.stop(); h.value = to; step(to); if (done) done(); };
  if (reduceMotion()) { end(); return h; }
  const tick = (now) => {
    if (!t0) t0 = now;
    const t = (now - t0) / 1000, x = at(t);
    if (t > 0.05 && ((Math.abs(x - to) < (o.rest || 0.5) && Math.abs(x - prev) < 1) || t > 0.9)) { end(); return; }
    prev = x; h.value = x; step(x);
    raf = requestAnimationFrame(tick);
  };
  raf = requestAnimationFrame(tick);
  timer = setTimeout(end, 1200); // zapas, gdy klatki stoją (aplikacja w tle)
  return h;
}
// Prędkość palca z ostatnich ~90 ms; palec zatrzymany przed puszczeniem = 0.
function speedMeter() {
  const q = [];
  return {
    add(t, x) { q.push([t, x]); while (q.length > 2 && t - q[0][0] > 90) q.shift(); },
    get(t) { const a = q[0], b = q[q.length - 1]; return !a || b[0] === a[0] || t - b[0] > 90 ? 0 : ((b[1] - a[1]) / (b[0] - a[0])) * 1000; },
  };
}
let sheetFly = null; // { sh, spring } — okno w ruchu po puszczeniu
document.addEventListener('touchstart', (e) => {
  if (!sheet || e.touches.length !== 1 || !e.target.closest) return;
  const sh = e.target.closest('#sheet-root .sheet');
  if (!sh || e.target.closest('textarea') || sh.parentNode.classList.contains('pop')) return;
  const head = e.target.closest('.grabber, .sheet-head');
  const sc = e.target.closest('.sheet-body') || sh;
  const caught = sheetFly && sheetFly.sh === sh ? sheetFly.spring.value : null; // złapane w locie
  if (caught === null && !head && sc.scrollTop > 0) return;
  if (caught !== null) { sheetFly.spring.stop(); sheetFly = null; }
  const ov = sh.parentNode, x0 = e.touches[0].clientX, y0 = e.touches[0].clientY, meter = speedMeter();
  let on = caught !== null, base = caught || 0, y = base, past = false;
  const place = (v) => {
    const k = Math.max(0, 1 - v / sh.offsetHeight);
    sh.style.transform = `translateY(${v}px)`;
    ov.style.background = `rgba(0, 0, 0, ${(0.55 * Math.min(1, k)).toFixed(3)})`;
    behindSet(k);
  };
  const stop = touchTrack((ev) => {
    const p = ev.touches[0], dx = p.clientX - x0, dy = p.clientY - y0;
    // w dół od razu blokuję przewijanie — inaczej iPhone przejmie ruch, zanim go rozpoznam
    if (ev.cancelable && (caught !== null || (dy > 0 && dy >= Math.abs(dx) && (head || sc.scrollTop <= 0)))) ev.preventDefault();
    if (!on) {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
      if (dy <= 0 || dy < Math.abs(dx) * 1.2 || (!head && sc.scrollTop > 0)) { stop(); return; }
      on = true;
      sh.style.animation = 'none';
    }
    meter.add(ev.timeStamp, p.clientY);
    const dirty = sheetDirty();
    y = Math.max(0, base + dy * (dirty ? 0.16 : 1));
    place(y);
    const now = !dirty && y > Math.min(140, sh.offsetHeight * 0.35);
    if (now !== past) { past = now; if (now) haptic(); }
  }, (ev) => {
    if (!on) return;
    if (caught === null || Math.abs(y - base) > 4) swEatClick();
    const v = meter.get(ev.timeStamp), limit = Math.min(140, sh.offsetHeight * 0.35);
    // decyduje miejsce, w którym okno by się zatrzymało z tym pędem; ruch w górę = zostaje
    const close = ev.type !== 'touchcancel' && !sheetDirty() && v > -120 && y + v * 0.15 > limit;
    const back = () => {
      sheetFly = { sh, spring: springRun(y, 0, v, place, () => { sheetFly = null; sh.style.transform = ''; ov.style.background = ''; behindSet(1); }, { damping: Math.abs(v) > 500 ? 0.82 : 1 }) };
    };
    if (!close) { back(); return; }
    if (sh.querySelector('.sheet-head [data-a="exformCancel"]')) { back(); ACTIONS.exformCancel(); return; } // wraca do listy ćwiczeń
    sheetFly = { sh, spring: springRun(y, sh.offsetHeight + 40, Math.max(v, 0), place, () => {
      sheetFly = null;
      if (!sh.isConnected) return;
      ov.classList.add('dragged'); // bez drugiej animacji zjazdu
      closeSheet();
    }, { rest: 8 }) };
  });
}, { passive: true });

// 3) Wstecz przesunięciem od lewej krawędzi — pod spodem widać poprzedni ekran.
const snaps = {};
function snapScreen() {
  const d = nav.stacks[nav.tab].length;
  (snaps[nav.tab] = snaps[nav.tab] || [])[d] = { nav: $('#nav').cloneNode(true), main: $('#main').cloneNode(true) };
}
function backUnder() {
  const s = (snaps[nav.tab] || [])[nav.stacks[nav.tab].length - 1];
  const u = document.createElement('div'), page = document.createElement('div');
  u.className = 'back-under';
  u.setAttribute('aria-hidden', 'true');
  u.inert = true;
  page.className = 'bu-page';
  let canvas = null;
  if (s) {
    const n = s.nav.cloneNode(true), m = s.main.cloneNode(true);
    n.classList.remove('enter', 'scrolled');
    m.className = 'main';
    page.append(n, m);
    // sylwetka 3D: kopia płótna byłaby pusta — na czas gestu wstawiam prawdziwe płótno
    const c = m.querySelector('.b3-canvas');
    if (c && typeof Body3D !== 'undefined' && Body3D.el()) { canvas = Body3D.el(); c.replaceWith(canvas); }
  }
  u.appendChild(page);
  document.body.appendChild(u);
  if (canvas) Body3D.redraw();
  return u;
}
let backFly = null; // ekran w ruchu po puszczeniu — można go złapać z powrotem
document.addEventListener('touchstart', (e) => {
  if (sheet || e.touches.length !== 1) return;
  const caught = backFly;
  if (!caught && (e.touches[0].clientX > 28 || !$('#nav [data-a="back"]') || $('.back-under'))) return;
  if (caught) { caught.spring.stop(); backFly = null; }
  const x0 = e.touches[0].clientX, y0 = e.touches[0].clientY, head = $('#nav'), main = $('#main'), meter = speedMeter();
  const base = caught ? caught.spring.value : 0;
  let on = !!caught, x = base, under = caught ? caught.under : null, past = base > 0.35 * innerWidth;
  const place = (px) => {
    const k = Math.max(0, Math.min(1, px / innerWidth));
    main.style.transform = head.style.transform = `translateX(${k * innerWidth}px)`;
    under.firstElementChild.style.transform = `translateX(${(k - 1) * 0.3 * innerWidth}px)`;
    under.style.setProperty('--dim', (0.5 * (1 - k)).toFixed(3));
  };
  const stop = touchTrack((ev) => {
    const p = ev.touches[0], dx = p.clientX - x0, dy = p.clientY - y0;
    if (ev.cancelable && (caught || (dx > 0 && dx >= Math.abs(dy)))) ev.preventDefault();
    if (!on) {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
      if (dx <= 0 || Math.abs(dy) > dx) { stop(); return; }
      on = true;
      under = backUnder();
      document.documentElement.classList.add('swiping-back');
    }
    meter.add(ev.timeStamp, p.clientX);
    x = Math.max(0, Math.min(innerWidth, base + dx));
    place(x);
    const now = x > 0.35 * innerWidth;
    if (now !== past) { past = now; if (now) haptic(); }
  }, (ev) => {
    if (!on) return;
    swEatClick();
    const v = meter.get(ev.timeStamp);
    const go = ev.type !== 'touchcancel' && v > -120 && x + v * 0.15 > 0.35 * innerWidth;
    const done = () => {
      backFly = null;
      [main, head].forEach((el) => { el.style.transform = ''; });
      document.documentElement.classList.remove('swiping-back');
      if (go) back('swipe');
      under.remove();
      if (!go && typeof Body3D !== 'undefined') Body3D.redraw();
    };
    backFly = { under, spring: springRun(x, go ? innerWidth : 0, v, place, done, { rest: 2 }) };
  });
}, { passive: true });

// 4) Przytrzymaj nazwę ćwiczenia w treningu → karty zwijają się do tytułów, przeciągasz na nowe miejsce.
document.addEventListener('touchstart', (e) => {
  if (sheet || e.touches.length !== 1 || !e.target.closest) return;
  const h = e.target.closest('.excard > header');
  if (!h || e.target.closest('.icon-btn')) return;
  const card = h.parentNode, main = $('#main'), cards = [...main.querySelectorAll('.excard')];
  if (cards.length < 2 || !curW()) return;
  const x0 = e.touches[0].clientX, y0 = e.touches[0].clientY, from = cards.indexOf(card);
  const meter = speedMeter();
  let on = false, y = y0, to = from, startY = y0, s0 = 0, boxes = [], gap = 12, raf = 0;
  const jump = (top) => window.scrollBy({ top, behavior: 'instant' });
  const apply = () => {
    const dy = (y - startY) + (window.scrollY - s0);
    card.style.transform = `translateY(${dy}px) scale(1.03)`;
    // miejsce zwalnia się, gdy krawędź przeciąganej karty minie środek sąsiada (po pół kroku, nie po całym)
    const top = boxes[from].top + dy, bottom = top + boxes[from].h;
    const n = from + boxes.filter((b, k) => k > from && b.top + b.h / 2 < bottom).length - boxes.filter((b, k) => k < from && b.top + b.h / 2 > top).length;
    if (n !== to) { to = n; haptic(); }
    const step = boxes[from].h + gap;
    cards.forEach((c, k) => {
      if (k === from) return;
      const m = k > from && k <= to ? -step : k < from && k >= to ? step : 0;
      c.style.transform = m ? `translateY(${m}px)` : '';
    });
  };
  // przy krawędzi ekranu strona sama się przewija
  const edge = () => {
    raf = requestAnimationFrame(edge);
    const v = y < 130 && y < startY - 12 ? -7 : y > window.innerHeight - 170 && y > startY + 12 ? 7 : 0; // dopiero po ruchu w stronę krawędzi
    if (!v) return;
    const last = boxes[boxes.length - 1], b = window.scrollY;
    // nie przewijam w pustkę: w dół tylko do końca listy, w górę tylko do jej początku
    if (v > 0 ? last.top + last.h - b < window.innerHeight - 170 : boxes[0].top - b > 130) return;
    jump(v);
    if (window.scrollY !== b) apply();
  };
  const engage = () => {
    if (!card.isConnected) return;
    on = true;
    haptic();
    const a = document.activeElement;
    if (a && a.blur) a.blur();
    const top0 = card.getBoundingClientRect().top;
    main.style.minHeight = main.offsetHeight + 'px'; // strona nie skraca się w trakcie
    main.classList.add('reordering');
    jump(card.getBoundingClientRect().top - top0); // karta zostaje pod palcem
    const short = top0 - card.getBoundingClientRect().top; // nie ma czym przewinąć → odsuwam całą listę w dół
    if (short > 0.5) { const sp = document.createElement('div'); sp.style.height = short + 'px'; cards[0].before(sp); } // odstęp jako element: margines zlałby się z sąsiadem
    boxes = cards.map((c) => { const r = c.getBoundingClientRect(); return { top: r.top + window.scrollY, h: r.height }; });
    gap = Math.max(0, boxes[1].top - boxes[0].top - boxes[0].h);
    card.classList.add('lifted');
    startY = y; s0 = window.scrollY;
    apply();
    edge();
  };
  const hold = setTimeout(engage, 380);
  const stop = touchTrack((ev) => {
    const p = ev.touches[0];
    y = p.clientY;
    meter.add(ev.timeStamp, y);
    if (!on) { if (Math.abs(p.clientX - x0) > 8 || Math.abs(p.clientY - y0) > 8) { clearTimeout(hold); stop(); } return; }
    if (ev.cancelable) ev.preventDefault();
    apply();
  }, (ev) => {
    clearTimeout(hold);
    if (!on) return;
    cancelAnimationFrame(raf);
    if (ev.cancelable) ev.preventDefault(); // bez „stuknięcia” po puszczeniu (otwierałoby ćwiczenie)
    swEatClick();
    if (ev.type === 'touchcancel') to = from;
    const dest = to > from ? boxes[to].top + boxes[to].h - boxes[from].h - boxes[from].top : boxes[to].top - boxes[from].top;
    cards.forEach((c, k) => {
      if (k === from) return;
      const step = boxes[from].h + gap, m = k > from && k <= to ? -step : k < from && k >= to ? step : 0;
      c.style.transform = m ? `translateY(${m}px)` : '';
    });
    const cur = new DOMMatrix(getComputedStyle(card).transform).m42;
    card.style.transition = 'none';
    springRun(cur, dest, ev.type === 'touchcancel' ? 0 : meter.get(ev.timeStamp), (py) => { card.style.transform = `translateY(${py}px)`; }, () => {
      if (!card.isConnected) return;
      const at = card.getBoundingClientRect().top, w = curW();
      if (w && to !== from) {
        const [it] = w.items.splice(from, 1);
        w.items.splice(to, 0, it);
        normSup(w);
        persist();
      }
      main.style.minHeight = '';
      render();
      const nc = $('#main').querySelectorAll('.excard')[to];
      if (nc) jump(nc.getBoundingClientRect().top - at);
      $('#main').classList.add('expanding');
      setTimeout(() => $('#main').classList.remove('expanding'), 360);
    }, { damping: 0.85, response: 0.3 });
  });
}, { passive: true });
document.addEventListener('contextmenu', (e) => { if (e.target.closest && e.target.closest('.excard > header')) e.preventDefault(); });

// BUILD 13 (Greg: „układając plan nie mogę przesunąć ćwiczenia w odpowiednie miejsce”): w planie przytrzymaj wiersz ćwiczenia i przeciągnij na miejsce
// (wcześniej tylko menu „Przesuń wyżej/niżej” o jeden krok). Po przeniesieniu wszystko jak w treningu: zapis, odświeżenie, superserie liczone od nowa.
document.addEventListener('touchstart', (e) => {
  if (sheet || e.touches.length !== 1 || !e.target.closest) return;
  const btn = e.target.closest('.list > .sw-row > .list-row[data-a="planItemMenu"]');
  if (!btn) return;
  const row = btn.parentNode, list = row.parentNode, rows = [...list.querySelectorAll(':scope > .sw-row')];
  if (rows.length < 2) return;
  const p = planById(row.dataset.id), day = p && p.days[+row.dataset.k];
  if (!day) return;
  if (swOpenEl) swClose(swOpenEl);
  const from = rows.indexOf(row), x0 = e.touches[0].clientX, y0 = e.touches[0].clientY;
  let on = false, y = y0, startY = y0, s0 = 0, to = from, boxes = [], raf = 0;
  const jump = (top) => window.scrollBy({ top, behavior: 'instant' });
  const apply = () => {
    const dy = (y - startY) + (window.scrollY - s0), top = boxes[from].top + dy, bottom = top + boxes[from].h;
    const n = from + boxes.filter((b, k) => k > from && b.top + b.h / 2 < bottom).length - boxes.filter((b, k) => k < from && b.top + b.h / 2 > top).length;
    if (n !== to) { to = n; haptic(); }
    row.style.transform = `translateY(${dy}px)`;
    rows.forEach((r, k) => { if (k !== from) { const m = k > from && k <= to ? -boxes[from].h : k < from && k >= to ? boxes[from].h : 0; r.style.transform = m ? `translateY(${m}px)` : ''; } });
  };
  const edge = () => {
    raf = requestAnimationFrame(edge);
    const v = y < 130 && y < startY - 12 ? -7 : y > window.innerHeight - 170 && y > startY + 12 ? 7 : 0;
    if (!v) return;
    const b = window.scrollY;
    jump(v);
    if (window.scrollY !== b) apply();
  };
  const engage = () => {
    if (!row.isConnected) return;
    on = true; haptic();
    swp = null; // przytrzymany wiersz przenosimy, już go nie przesuwamy w bok
    const a = document.activeElement; if (a && a.blur) a.blur();
    boxes = rows.map((r) => { const b = r.getBoundingClientRect(); return { top: b.top + window.scrollY, h: b.height }; });
    list.classList.add('reordering-rows'); row.classList.add('lifted-row');
    startY = y; s0 = window.scrollY;
    apply(); edge();
  };
  const hold = setTimeout(engage, 380);
  const stop = touchTrack((ev) => {
    const t = ev.touches[0];
    y = t.clientY;
    if (!on) { if (Math.abs(t.clientX - x0) > 8 || Math.abs(t.clientY - y0) > 8) { clearTimeout(hold); stop(); } return; }
    if (ev.cancelable) ev.preventDefault();
    apply();
  }, (ev) => {
    clearTimeout(hold);
    if (!on) return;
    cancelAnimationFrame(raf);
    if (ev.cancelable) ev.preventDefault();
    swEatClick();
    if (ev.type === 'touchcancel') to = from;
    const dest = to > from ? boxes[to].top + boxes[to].h - boxes[from].h - boxes[from].top : boxes[to].top - boxes[from].top;
    row.style.transition = 'transform .18s var(--ease-drawer)';
    row.style.transform = `translateY(${dest}px)`;
    setTimeout(() => {
      if (to !== from && day.items[from]) {
        const [it] = day.items.splice(from, 1);
        day.items.splice(to, 0, it);
        normSup(day); save();
      }
      render();
    }, reduceMotion() ? 0 : 190);
  });
}, { passive: true });
document.addEventListener('contextmenu', (e) => { if (e.target.closest && e.target.closest('.list > .sw-row > .list-row[data-a="planItemMenu"]')) e.preventDefault(); });

// ---------- Zdarzenia ----------
// 2.4.0 (Greg): belka przewijania tylko OBOK długiej listy (nie obok kalendarza, wykresu, wyszukiwarki). Systemowa jest ukryta (app.css).
const LIST_VIEWS = ['exercises', 'exercise', 'group', 'history', 'records', 'meas'];
const listBar = document.createElement('div');
listBar.className = 'listbar'; listBar.setAttribute('aria-hidden', 'true');
let listBarT = 0;
function listBarDraw() {
  let lists = [], cT = 0, cB = 0;
  if (sheet) {
    const box = sheet.type === 'picker' && $('#sheet-root .sheet-body'), l = box && $('#pick-list');
    if (l) { lists = [l]; const b = box.getBoundingClientRect(); cT = b.top; cB = b.bottom; }
  } else if (LIST_VIEWS.includes(cur().view)) {
    lists = [...document.querySelectorAll('#main .list')];
    cT = ($('#main .cal-stick') || $('#nav')).getBoundingClientRect().bottom;
    cB = $('.tabbar').getBoundingClientRect().top;
  }
  if (!lists.length) return listBar.classList.remove('on');
  const top = lists[0].getBoundingClientRect().top, len = lists[lists.length - 1].getBoundingClientRect().bottom - top;
  const a = Math.max(top, cT), L = Math.min(top + len, cB) - a;
  if (len <= cB - cT || L < 60) return listBar.classList.remove('on'); // krótka lista albo ledwo widoczna
  const h = Math.max(36, L * L / len), p = Math.min(1, Math.max(0, (cT - top) / (len - (cB - cT))));
  if (!listBar.isConnected) document.body.appendChild(listBar);
  listBar.style.height = h + 'px';
  listBar.style.transform = `translateY(${a + Math.max(0, L - h) * p}px)`;
  listBar.classList.add('on');
  clearTimeout(listBarT); listBarT = setTimeout(() => listBar.classList.remove('on'), 900);
}
document.addEventListener('scroll', listBarDraw, { capture: true, passive: true });
// 2.4.0 (Greg): przytrzymanie pola KG / +KG = okno sprzętu tej serii; zwykłe stuknięcie = klawiatura.
// Pole leży w opakowaniu .kgw i póki w nim nie piszesz, nie łapie dotyku (bez lupy i zaznaczania iPhone'a),
// a przewijanie i przesuwanie serii działają jak wszędzie (nic nie jest blokowane przy dotknięciu).
ACTIONS.kgTap = (d, box) => {
  const el = box.firstElementChild;
  if (el === document.activeElement) return;
  el.focus();
  try { const n = el.value.length; el.setSelectionRange(n, n); } catch (x) { /* bez kursora na końcu */ }
};
let kgHold = null;
const kgDrop = () => { if (kgHold) { clearTimeout(kgHold.tm); kgHold = null; } };
document.addEventListener('touchstart', (e) => {
  kgDrop();
  const box = e.target.closest && e.target.closest('.kgw');
  if (!box || e.touches.length > 1) return;
  const el = box.firstElementChild;
  if (el === document.activeElement) return; // już piszesz w tym polu — zwykłe zachowanie iPhone'a
  const t = e.touches[0], i = +el.dataset.i, j = +el.dataset.j;
  const h = kgHold = { x: t.clientX, y: t.clientY, fired: false };
  h.tm = setTimeout(() => {
    const ge = kgHold === h && box.isConnected && gearEntry(curW(), i, j);
    if (!ge) return;
    h.fired = true; swp = null; // po otwarciu okna ruch palca nie przesuwa już wiersza
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    haptic(); ge.run();
  }, 420);
}, { passive: true });
document.addEventListener('touchmove', (e) => {
  if (!kgHold || kgHold.fired) return;
  const t = e.touches[0];
  if (Math.hypot(t.clientX - kgHold.x, t.clientY - kgHold.y) > 8) kgDrop();
}, { passive: true });
document.addEventListener('touchend', (e) => { if (kgHold && kgHold.fired && e.cancelable) e.preventDefault(); kgDrop(); }, { passive: false }); // po przytrzymaniu bez „stuknięcia”
document.addEventListener('touchcancel', kgDrop, { passive: true });

document.addEventListener('click', (ev) => {
  const t = ev.target;
  if (t.matches && t.matches('.hap-tap > input')) return; // drugie, sztuczne kliknięcie z etykiety — akcja już zaplanowana
  const el = t.closest('[data-a]');
  if (!el) { if (ev.target.classList && ev.target.classList.contains('overlay')) closeSheet(); return; }
  const fn = ACTIONS[el.dataset.a];
  if (fn && t.classList.contains('hap-tap')) { setTimeout(() => fn(el.dataset, el), 0); return; } // bez preventDefault: przełącznik musi się przełączyć (stuk), potem akcja
  if (fn) {
    ev.preventDefault();
    if (el.dataset.a === 'openEx' || el.dataset.a === 'group') setFly(el); // v2.3.0
    fn(el.dataset, el);
    flyFrom = null;
  }
});

document.addEventListener('input', (ev) => {
  const el = ev.target, f = el.dataset && el.dataset.f;
  if (!f) return;
  if (f === 'voice' || f === 'pvoice') return; // obsługa w voice.js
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
  delete s.auto; // v2.0.23: seria poprawiona ręcznie = wpisana przez Grega
  if (f === 't') s.t = parseTime(el.value);
  else if (f === 'rt') s.t = parseRunTime(el.value);
  else if (f === 'km') s.d = parseKm(el.value);
  else if (f === 'sm') { const n = num(el.value); s.d = n == null ? null : Math.round(n < 10 ? n * 1000 : n); } // pływanie: metry, „1,5” = 1,5 km
  else if (f === 'rir') { const v = num(el.value); s.rir = v == null ? null : Math.min(10, Math.max(0, Math.round(v))); persist(); return; } // v1.12
  else s[f] = num(el.value);
  if (f === 'w' && s.w > dbCap(it.exId)) { s.w = DB_MAX; el.value = String(DB_MAX); toast(`Hantle do ${DB_MAX} kg`); }
  if (f === 'r' && s.r != null) s.r = Math.round(s.r);
  persist();
  const type = itemType(it), row = el.closest('.srow');
  if (row) markPRs(w, it.exId, type, cur().view !== 'edit');
  const nx = row && (row.parentElement.classList.contains('sw') ? row.parentElement : row).nextElementSibling;
  if (nx && RUNLIKE[type] && nx.classList.contains('pace-line')) nx.textContent = paceText(s, type);
});

document.addEventListener('change', (ev) => {
  const el = ev.target;
  if (el.id === 'file-input') { const f = el.files[0]; el.value = ''; if (f) restoreFile(f); return; }
  const f = el.dataset && el.dataset.f;
  if (f === 't' || f === 'rt' || f === 'km' || f === 'sm') {
    const w = curW(), it = w && w.items[+el.dataset.i], s = it && it.sets[+el.dataset.j];
    if (s) el.value = f === 'km' ? kmIn(s.d) : f === 'sm' ? (s.d != null ? s.d : '') : fmtTime(s.t);
  }
});

document.addEventListener('keydown', (ev) => {
  if (ev.key === 'Escape' && sheet) { closeSheet(); return; }
  const t = ev.target;
  if ((ev.key === 'Enter' || ev.key === ' ') && t instanceof SVGElement && t.getAttribute('role') === 'button' && t.dataset.a) { ev.preventDefault(); t.dispatchEvent(new MouseEvent('click', { bubbles: true })); }
});
document.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' && ev.target.id === 'setup-in') { ev.preventDefault(); ACTIONS.setupSave(); } });
document.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' && ev.target.id === 'rename-in') { ev.preventDefault(); ACTIONS.renameSave(); } });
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
    if (hadController) toast('Jest nowa wersja Siłki', { a: 'reload', label: 'Odśwież' });
  });
}
// Start po wczytaniu wszystkich skryptów (body.js i voice.js dokładają widoki i akcje).
// v2.1.2: rekordy przeliczane przy starcie — zapisane bywały sprzed zmiany rodzaju ćwiczenia (np. „maxw” przy Bieżni).
document.addEventListener('DOMContentLoaded', () => { sortW(); try { recomputeAllPRs(); } catch (e) {} render(); if (S.active && S.active.rest) restRun(); splashEnd(); offerBroken(); });
