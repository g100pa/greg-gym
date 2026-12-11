// Siłka — mapa ciała i szacowanie regeneracji partii mięśni.
// Model (szacunek, nie diagnoza): każda seria robocza daje „obciążenie” partii — więcej, gdy ciężar jest bliżej
// Twojego rekordu (szac. 1RM); ćwiczenia wielostawowe liczą się mocniej niż izolowane; mięśnie pomocnicze dostają
// część obciążenia. Czas regeneracji = czas bazowy partii × mnożnik zależny od obciążenia (z niedoregenerowaniem
// z poprzednich treningów). Kolor: czerwony < 33% czasu regeneracji, pomarańczowy < 100%, zielony = gotowe.
// Progi: obciążenie < 2 (ok. 1–2 serie albo tylko praca pomocnicza) → zielony; czerwony dopiero od 3.
'use strict';

// Czas bazowy w godzinach (wytyczne: dolne partie i duże mięśnie dłużej, małe i górne krócej).
// Kolejność = 15 partii sylwetki 3D (body3d.js). Od v1.3 (wcześniej 8 partii: Plecy 72, Nogi 72, Barki 48).
const RECOVERY_H = {
  Klatka: 60, 'Przód barków': 48, 'Bok i tył barków': 48, Biceps: 42, Triceps: 42, Przedramiona: 36, Brzuch: 36,
  Najszersze: 60, 'Kaptury i środek pleców': 60, 'Dolne plecy': 72, 'Pośladki': 60, 'Przód uda': 72, 'Tył uda': 72,
  'Łydki': 42, Przywodziciele: 60,
};
const ST = {
  red: { label: 'Regeneracja', color: '#FF453A' },
  orange: { label: 'Częściowa regeneracja', color: '#FF9F0A' },
  green: { label: 'Gotowe do treningu', color: '#B8BBBF' }, // v2.0.1 (Greg): gotowe = srebro wszędzie, jak sylwetka; zielony = zrobione
};

function setIntensity(s, e, best) {
  if (e.type !== 'wr') return 0.9;
  const v = e1rm(s.w, s.r);
  const rel = v && best ? v / best : 0.6;
  return rel >= 0.9 ? 1.25 : rel >= 0.8 ? 1.1 : rel >= 0.65 ? 1 : rel >= 0.5 ? 0.7 : 0.45;
}
// Bieg (v1.8, wybór Grega: „lekko”): obciążenie z kilometrów, nie z serii — 4 km ≈ 1 ciężka seria łydek;
// interwały ×1,5 (szybciej = mocniej). Limit 2,9 na trening: sam bieg daje najwyżej pomarańczowy (od ok. 8 km), nie czerwony.
// Sam czas bez dystansu → ok. 6 min/km.
const RUN_SEC = { 'Łydki': 1, 'Przód uda': 0.8, 'Tył uda': 0.6, 'Pośladki': 0.6 };
const RUN_F = { 'run-intervals': 1.5, swim: 4 }; // v2.0.18: 1 km pływania ≈ 4 km biegu
// v2.0.19: kardio na czas / dystans (rower, orbitrek, skakanka, wioślarz) — obciążenie z minut, nie z liczby serii:
// ok. 25 min ≈ 1 ciężka seria głównej partii, limit jak przy biegu. Wioślarz: ok. 250 m/min.
const CARDIO_F = { 'jump-rope': 1.5, 'elliptical': 0.8 };
function cardioLoad(it, e) {
  let min = 0;
  for (const s of it.sets) if (!s.warm && setValid(s, e.type)) min += e.type === 'time' ? s.t / 60 : (s.d || 0) / 250;
  return Math.min(2.9, (min / 25) * (CARDIO_F[e.id] || 1));
}
// v2.0.19: własne ćwiczenia z grupą bez sylwetki — rozkład zastępczy (wcześniej nie liczyły się wcale).
const GROUP_SEC = {
  'Kardio': { 'Przód uda': 0.7, 'Łydki': 0.5, 'Pośladki': 0.3 },
  'Całe ciało': { 'Przód uda': 0.6, 'Pośladki': 0.5, Najszersze: 0.4, Klatka: 0.3, Brzuch: 0.3 },
};
function runLoad(it, e) {
  let km = 0;
  for (const s of it.sets) if (!s.warm && setValid(s, e.type)) km += s.d > 0 ? s.d / 1000 : s.t / (e.type === 'swim' ? 1500 : 360); // sam czas: bieg ok. 6 min/km, pływanie ok. 2:30/100 m
  return Math.min(2.9, (km / 4) * (RUN_F[e.id] || 1));
}
// Obciążenie partii w jednym treningu: { Klatka: 6.2, Triceps: 3.1, … } (jednostka ≈ ciężka seria robocza).
function workoutLoads(w, cache) {
  const L = {};
  for (const it of w.items) {
    const e = exById(it.exId), joint = e.sec ? 1 : 0.8;
    if (RUNLIKE[e.type]) {
      const load = runLoad(it, e);
      if (load) for (const [g, f] of Object.entries(e.sec || RUN_SEC)) if (RECOVERY_H[g]) L[g] = (L[g] || 0) + load * f;
      continue;
    }
    const sec = e.sec || GROUP_SEC[e.group] || {};
    if (e.group === 'Kardio' && (e.type === 'time' || e.type === 'dist')) {
      const load = cardioLoad(it, e);
      if (load) for (const [g, f] of Object.entries(sec)) if (RECOVERY_H[g]) L[g] = (L[g] || 0) + load * f;
      continue;
    }
    let best = null;
    if (e.type === 'wr') {
      if (!(e.id in cache)) cache[e.id] = (records(e.id, 'wr').e1rm || {}).v || null;
      best = cache[e.id];
    }
    let sum = 0;
    for (const s of it.sets) if (!s.warm && setValid(s, e.type)) sum += setIntensity(s, e, best) * joint;
    if (!sum) continue;
    if (RECOVERY_H[e.group]) L[e.group] = (L[e.group] || 0) + sum;
    for (const [g, f] of Object.entries(sec)) if (RECOVERY_H[g]) L[g] = (L[g] || 0) + sum * f;
  }
  return L;
}
function recoveryStatus(now = Date.now()) {
  const cache = {}, track = {}, out = {};
  const ws = S.workouts.filter((w) => (w.end || w.start) >= now - 12 * 864e5).sort((a, b) => a.start - b.start);
  if (S.active) ws.push({ ...S.active, end: now }); // bieżący trening liczy się od razu
  for (const w of ws) {
    const t = w.end || w.start;
    for (const [g, load] of Object.entries(workoutLoads(w, cache))) {
      if (load < 0.3) continue;
      const prev = track[g];
      const residual = prev ? prev.L * Math.max(0, 1 - (t - prev.t) / prev.R) : 0;
      const L = load + residual;
      const R = RECOVERY_H[g] * Math.min(1.6, Math.max(0.45, 0.35 + 0.1 * L)) * 3.6e6;
      track[g] = { t, L, R, load };
    }
  }
  for (const g of Object.keys(RECOVERY_H)) {
    const tr = track[g];
    if (!tr) { out[g] = { st: 'green' }; continue; }
    const p = (now - tr.t) / tr.R;
    let st = p < 0.33 ? 'red' : p < 1 ? 'orange' : 'green';
    const light = st !== 'green' && tr.L < 2; // ok. 1–2 serii albo tylko praca pomocnicza — partia gotowa
    if (light) st = 'green';
    else if (st === 'red' && tr.L < 3) st = 'orange'; // kilka serii to jeszcze nie „przetrenowanie”
    out[g] = { st, p, light, readyAt: tr.t + tr.R, last: tr.t, L: tr.L };
  }
  return out;
}
// v1.16: „Co dziś trenować” — dzień planu dopasowany do regeneracji (nieregularny grafik).
// Gotowość dnia = średnia gotowości głównych partii jego ćwiczeń (waga = liczba serii): zielona 1, inaczej ułamek czasu regeneracji.
function dayReadiness(d, rs) {
  let sum = 0, wsum = 0;
  const tired = [];
  for (const x of d.items) {
    const e = exById(x.exId), r = e && rs[e.group];
    if (!r) continue; // Kardio, Całe ciało, Inne — bez partii na sylwetce
    sum += (r.st === 'green' ? 1 : Math.min(1, Math.max(0, r.p || 0))) * x.n; wsum += x.n;
    if (r.st !== 'green' && !tired.includes(e.group)) tired.push(e.group);
  }
  return { v: wsum ? sum / wsum : 1, tired };
}
// Domyślnie dzień po kolei (planNext); inny tylko, gdy partie dnia po kolei nie są gotowe, a inny dzień jest wyraźnie
// bardziej wypoczęty (o 0,15). Przy remisie wygrywa bliższy w kolejności. `ok` = dzień nadaje się na dziś (gotowość ≥ 0,6).
function planToday(p, rs) {
  const seq = planNext(p), days = p.days.filter((d) => d.items.length);
  if (!seq || !days.length) return { d: null, seq };
  rs = rs || recoveryStatus();
  const k0 = Math.max(0, p.days.indexOf(seq));
  const order = p.days.slice(k0).concat(p.days.slice(0, k0)).filter((d) => d.items.length);
  const sr = seq.items.length ? dayReadiness(seq, rs) : { v: -1, tired: [] };
  let best = seq.items.length ? seq : order[0], br = seq.items.length ? sr : dayReadiness(order[0], rs);
  if (sr.v < 0.95) {
    for (const d of order) {
      const r = dayReadiness(d, rs);
      if (r.v > br.v + (best === seq ? 0.15 : 1e-9)) { best = d; br = r; }
    }
  }
  return { d: best, seq, r: br.v, tired: br.tired, seqTired: best === seq ? [] : sr.tired, ok: br.v >= 0.6 };
}
const tiredLine = (gs) => (gs && gs.length ? `<div class="s warn">Zmęczone: ${esc(gs.join(', ').toLowerCase())}</div>` : '');
// Ekran Ciało: dzień na dziś z każdego planu — Start od razu.
function todayPlanList(rs) {
  const rows = S.plans.map((p) => [p, planToday(p, rs)]).filter(([, t]) => t.d);
  if (!rows.length) return '';
  return `<div class="section-h">Na dziś</div><div class="list">${rows.map(([p, t]) => `<div class="list-row"><div class="grow"><div class="t">${esc(dayName(t.d))}</div><div class="s">${esc(p.name || 'Plan')} · ${esc(dayText(t.d))}</div>${tiredLine(t.tired)}</div><button class="row-btn" data-a="planStart" data-p="${p.id}" data-d="${t.d.id}">Start</button></div>`).join('')}</div>`;
}
function lastTrained(g) {
  for (const w of S.workouts) {
    if (w.items.some((it) => { const e = exById(it.exId); return e.group === g || (e.sec && e.sec[g] >= 0.5); })) return w.start;
  }
  return null;
}
function hoursText(ms) {
  const h = Math.max(1, Math.ceil(ms / 3.6e6));
  return h < 24 ? `${h} h` : `${Math.floor(h / 24)} d ${h % 24} h`;
}
const DF_DAYTIME = new Intl.DateTimeFormat('pl-PL', { weekday: 'short', hour: '2-digit', minute: '2-digit' });

// ---------- Sylwetka (SVG, własny rysunek) ----------
// Współrzędne lokalne jednej postaci: szerokość 160, środek x = 80.
const BODY_BASE = `
  <ellipse cx="80" cy="24" rx="14" ry="17"/>
  <rect x="73" y="38" width="14" height="13" rx="4"/>
  <path d="M52,52 Q80,46 108,52 L118,60 Q122,64 120,74 L112,118 Q108,150 106,176 L54,176 Q52,150 48,118 L40,74 Q38,64 42,60 Z"/>
  <path d="M54,170 L106,170 L110,197 Q80,207 50,197 Z"/>
  <rect x="30" y="62" width="16" height="62" rx="8"/><rect x="114" y="62" width="16" height="62" rx="8"/>
  <rect x="26" y="122" width="14" height="62" rx="7"/><rect x="120" y="122" width="14" height="62" rx="7"/>
  <ellipse cx="33" cy="192" rx="7" ry="10"/><ellipse cx="127" cy="192" rx="7" ry="10"/>
  <rect x="52" y="192" width="26" height="86" rx="12"/><rect x="82" y="192" width="26" height="86" rx="12"/>
  <rect x="55" y="278" width="20" height="66" rx="9"/><rect x="85" y="278" width="20" height="66" rx="9"/>
  <ellipse cx="65" cy="349" rx="11" ry="5"/><ellipse cx="95" cy="349" rx="11" ry="5"/>`;

const ARMS_LO = '<rect x="26" y="122" width="14" height="62" rx="7"/><rect x="120" y="122" width="14" height="62" rx="7"/>';
const FRONT = {
  'Przód barków': '<ellipse cx="43" cy="68" rx="11" ry="12"/><ellipse cx="117" cy="68" rx="11" ry="12"/>',
  Klatka: '<path d="M79,60 L60,60 Q49,64 51,80 Q55,96 79,96 Z"/><path d="M81,60 L100,60 Q111,64 109,80 Q105,96 81,96 Z"/>',
  Biceps: '<ellipse cx="38" cy="99" rx="7" ry="17"/><ellipse cx="122" cy="99" rx="7" ry="17"/>',
  Przedramiona: ARMS_LO,
  Brzuch: '<rect x="67" y="100" width="26" height="66" rx="8"/><path d="M56,104 L64,102 L64,160 L58,162 Q54,130 56,104 Z"/><path d="M104,104 L96,102 L96,160 L102,162 Q106,130 104,104 Z"/>',
  'Przód uda': '<path d="M54,199 Q52,240 60,270 L70,270 Q72,236 68,199 Z"/><path d="M106,199 Q108,240 100,270 L90,270 Q88,236 92,199 Z"/>',
  Przywodziciele: '<path d="M70,201 L78,201 Q79,226 72,250 Z"/><path d="M90,201 L82,201 Q81,226 88,250 Z"/>',
  'Łydki': '<ellipse cx="65" cy="306" rx="7" ry="24"/><ellipse cx="95" cy="306" rx="7" ry="24"/>',
};
const BACK = {
  'Bok i tył barków': FRONT['Przód barków'],
  'Kaptury i środek pleców': '<path d="M68,46 L92,46 L106,60 L80,96 L54,60 Z"/>',
  Najszersze: '<path d="M54,66 Q48,92 60,130 L76,122 L76,86 Z"/><path d="M106,66 Q112,92 100,130 L84,122 L84,86 Z"/>',
  'Dolne plecy': '<rect x="70" y="128" width="20" height="40" rx="6"/>',
  Triceps: '<ellipse cx="38" cy="97" rx="7" ry="18"/><ellipse cx="122" cy="97" rx="7" ry="18"/>',
  Przedramiona: ARMS_LO,
  'Pośladki': '<ellipse cx="67" cy="190" rx="14" ry="15"/><ellipse cx="93" cy="190" rx="14" ry="15"/>',
  'Tył uda': '<path d="M55,208 Q53,245 61,272 L74,272 Q79,245 77,208 Z"/><path d="M105,208 Q107,245 99,272 L86,272 Q81,245 83,208 Z"/>',
  'Łydki': '<ellipse cx="65" cy="301" rx="9" ry="22"/><ellipse cx="95" cy="301" rx="9" ry="22"/>',
};
const ABS_LINES = '<path d="M80,102 V164 M68,122 H92 M68,144 H92" fill="none" stroke="rgba(0,0,0,.35)" stroke-width="1.2" pointer-events="none"/>';

function figure(parts, rs, x, label, extra = '') {
  const zones = Object.entries(parts).map(([g, shapes]) => {
    const st = (rs[g] || { st: 'green' }).st;
    return `<g class="mz" data-a="group" data-g="${esc(g)}" role="button" tabindex="0" aria-label="${esc(g)}: ${ST[st].label}" fill="${ST[st].color}">${shapes}</g>`;
  }).join('');
  return `<g transform="translate(${x},6)"><g class="body-base">${BODY_BASE}</g>${zones}${extra}<text x="80" y="374" text-anchor="middle" class="fig-label">${label}</text></g>`;
}
function legend() {
  return `<div class="legend"><span><i style="background:${ST.red.color}"></i>Regeneracja</span><span><i style="background:${ST.orange.color}"></i>Częściowo</span><span><i style="background:linear-gradient(#DCDEE1,#9EA1A6)"></i>Gotowe</span></div>`;
}
// Płaska mapa — zapas, gdy telefon nie obsłuży 3D (WebGL).
function bodyMap(rs) {
  return `<svg class="bodymap" viewBox="0 0 340 384" role="group" aria-label="Mapa partii mięśni — dotknij partii">
    ${figure(FRONT, rs, 5, 'Przód', ABS_LINES)}${figure(BACK, rs, 175, 'Tył')}</svg>${legend()}`;
}
// Sylwetka 3D (body3d.js) + przyciski dla VoiceOver (płótna czytnik ekranu nie widzi).
// v2.2.2 (Greg: „karta Ciało stała, nie przewijalna, dostosowana do ekranu”): sylwetka dostaje całe miejsce, które
// zostaje — ostatni element ekranu kończy się 12 px nad paskiem kart, a strona się nie przewija (klasa `no-scroll`).
// Gdy nawet przy najmniejszej sylwetce się nie mieści (bardzo mały ekran) — zwykłe przewijanie. Wymiary z offsetTop
// (bez przesunięć animacji wejścia) i drugi pomiar po 700 ms (pasek kart na iPhonie dochodzi po chwili). Bez vh.
const BODY_SLOT_BASE = 380, BODY_SLOT_MIN = 230, BODY_SLOT_MAX = 640;
function fitBodySlot(again) {
  const slot = $('#b3-slot'), main = $('#main'), bar = $('#tabbar'), last = main && main.lastElementChild;
  if (!slot || !last || !bar) return;
  const was = slot.offsetHeight;
  slot.style.height = BODY_SLOT_BASE + 'px';
  let top = 0; for (let e = last; e; e = e.offsetParent) top += e.offsetTop;
  const bottom = top + last.offsetHeight, limit = bar.getBoundingClientRect().top + window.scrollY - 12;
  const want = Math.floor(BODY_SLOT_BASE + limit - bottom), fits = want >= BODY_SLOT_MIN;
  const h = Math.max(BODY_SLOT_MIN, Math.min(BODY_SLOT_MAX, want));
  slot.style.height = h + 'px';
  document.documentElement.classList.toggle('no-scroll', fits);
  if (fits) window.scrollTo(0, 0);
  if (!again) setTimeout(() => { if (slot.isConnected) fitBodySlot(true); }, 700);
  else if (h !== was) window.dispatchEvent(new Event('resize'));
}
function body3dCard(rs) {
  const turn = [['Przód', 0], ['Bok', 90], ['Tył', 180]].map(([l, y]) => `<button data-a="b3turn" data-y="${y}">${l}</button>`).join('');
  const sr = Object.keys(RECOVERY_H).map((g) => `<button data-a="group" data-g="${esc(g)}">${esc(g)}: ${ST[rs[g].st].label}</button>`).join('');
  // Wiersz pod sylwetką na nazwę partii (v1.5): stała wysokość — nic nie zasłania modelu i nic nie skacze.
  return `<div class="card b3-card"><div id="b3-slot" class="b3-slot" aria-hidden="true"></div>
    <div id="b3-info" class="b3-info" aria-live="polite"><span class="b3-hint">Dotknij mięśnia</span></div>
    <div class="seg b3-seg">${turn}</div>${legend()}<div class="sr-only">${sr}</div></div>`;
}

// „Najdłużej nietrenowane” (v1.6): przy nieregularnym grafiku łatwo pominąć partię.
function neglectedList() {
  if (!S.workouts.length) return '';
  const rows = Object.keys(RECOVERY_H).map((g) => ({ g, t: lastTrained(g) }));
  const done = rows.filter((r) => r.t).sort((a, c) => a.t - c.t).slice(0, 4);
  const never = rows.filter((r) => !r.t).map((r) => r.g);
  let b = '<div class="section-h">Najdłużej nietrenowane</div>';
  if (done.length) b += `<div class="list">${done.map((r) => `<button class="list-row" data-a="group" data-g="${esc(r.g)}"><div class="grow"><div class="t">${esc(r.g)}</div></div><div class="v">${esc(daysAgoText(r.t))}</div>${CHEV}</button>`).join('')}</div>`;
  if (never.length) b += `<p class="section-f">Bez treningu: ${never.map(esc).join(', ')}</p>`;
  return b;
}

// ---------- Widoki ----------
VIEWS.body = () => {
  const rs = recoveryStatus();
  let b = '';
  if (S.active) {
    const n = S.active.items.reduce((a, it) => a + it.sets.filter((s) => setValid(s, itemType(it))).length, 0);
    b += `<button class="banner info" style="width:100%;text-align:left;align-items:center" data-a="goWorkout"><div class="grow"><b>Trwa trening</b>${n} ${plural(n, 'seria', 'serie', 'serii')}</div>${CHEV}</button>`;
  }
  b += bodyHead() + installHint() + backupBanner(); // v2.0.14: logo i tydzień na górze
  const use3d = typeof Body3D !== 'undefined' && Body3D.ok();
  b += use3d ? body3dCard(rs) : `<div class="card">${bodyMap(rs)}</div>`;
  // v1.7: bez przycisku mikrofonu — dyktuje się w polu na górze ekranu treningu.
  // v2.0.8: główny przycisk zaraz pod sylwetką (był pod linią ekranu), skróty partii niżej
  b += S.active ? '<button class="btn btn-tinted" data-a="tab" data-tab="workout">Wróć do treningu</button>' : '<button class="btn btn-primary" data-a="startFromBody">Rozpocznij trening</button>';
  if (!S.active) b += todayPlanList(rs); // v1.16: dzień planu na dziś — Start od razu z ekranu Ciało
  // v2.2.2 (Greg): bez skrótów Całe ciało / Kardio — ćwiczenia z tych grup są w karcie Ćwiczenia
  // v2.2.2 (Greg): Ciało bez przewijania — „Najdłużej nietrenowane” na karcie Trening
  // v2.0.13 (Greg): bez napisu „Ciało” i bez pustego paska u góry — sylwetka i „Rozpocznij trening” wyżej
  return { title: '', bare: true, body: b, after: use3d ? () => { fitBodySlot(); Body3D.mount($('#b3-slot'), rs, regenFrom()); } : null };
};
// v2.2.0: przejście kolorów „wczoraj → dziś” raz na uruchomienie aplikacji (nie przy każdym wejściu na Ciało).
function regenFrom() {
  if (sessionStorage.getItem('gg.regen') || (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches)) return null;
  sessionStorage.setItem('gg.regen', '1');
  return recoveryStatus(Date.now() - 864e5);
};

function bestText(e) {
  const rec = records(e.id, e.type);
  if (e.type === 'wr' && rec.e1rm) return `Szac. 1RM ${fmtVal(rec.e1rm.v, 'kg')}`;
  if (e.type === 'wr' && rec.maxr) return `Najwięcej ${setLong(rec.maxr.s, 'wr')}`;
  if (e.type === 'bw' && rec.maxr) return `Najwięcej ${fmt(rec.maxr.v, 0)} powt.${rec.maxw ? ` · max +${fmt(rec.maxw.v, 1)} kg` : ''}`;
  if (e.type === 'time' && rec.maxt) return `Najdłużej ${fmtTime(rec.maxt.v)}`;
  if (e.type === 'dist' && rec.maxd) return `Najdalej ${fmt(rec.maxd.v, 0)} m`;
  if (RUNLIKE[e.type] && rec.maxd) return `Najdalej ${fmtDist(rec.maxd.v)}${rec.pace ? ` · tempo ${fmtPace(rec.pace.v, e.type)}` : ''}`;
  return '';
}

// v1.11: wykres partii (prośba Grega) — tygodniowo: serie robocze, objętość (kg × powt.), km; partia = główna partia ćwiczenia
// (jak „Partie w tym tygodniu”). Tygodnie bez treningu = 0, od pierwszego treningu partii, najwyżej rok wstecz.
const GCHART = [['sets', 'Serie', 'reps'], ['vol', 'Objętość', 'kg'], ['km', 'Kilometry', 'dist']];
const mondayOf = (t) => { const d = new Date(t); return new Date(d.getFullYear(), d.getMonth(), d.getDate() - ((d.getDay() + 6) % 7)).getTime(); };
function groupWeekly(g) {
  const W = {};
  for (const w of S.workouts) {
    for (const it of w.items) {
      const e = exById(it.exId);
      if (e.group !== g) continue;
      for (const s of it.sets) {
        if (s.warm || !setValid(s, e.type)) continue;
        const x = W[mondayOf(w.start)] || (W[mondayOf(w.start)] = { sets: 0, vol: 0, km: 0 });
        x.sets++;
        if (e.type === 'wr') x.vol += (s.w || 0) * s.r;
        if (RUNLIKE[e.type] && s.d > 0) x.km += s.d; // metry
      }
    }
  }
  const keys = Object.keys(W).map(Number);
  if (!keys.length) return [];
  const now = mondayOf(Date.now()), d = new Date(Math.min(...keys)), yearAgo = new Date(now);
  yearAgo.setDate(yearAgo.getDate() - 51 * 7);
  if (d < yearAgo) d.setTime(yearAgo.getTime());
  const out = [];
  for (; d.getTime() <= now; d.setDate(d.getDate() + 7)) out.push({ t: d.getTime(), ...(W[d.getTime()] || { sets: 0, vol: 0, km: 0 }) });
  return out;
}
function groupChartCard(g) {
  const wk = groupWeekly(g);
  if (!wk.length) return '';
  const defs = GCHART.filter(([k]) => k === 'sets' || wk.some((x) => x[k] > 0));
  if (defs.length > 1 && defs[defs.length - 1][0] === 'km' && !defs.some((x) => x[0] === 'vol')) defs.unshift(defs.pop()); // bieg: najpierw km
  const m = defs.find((x) => x[0] === ui.metric['g-' + g]) || defs[0];
  const seg = defs.length > 1 ? `<div class="seg" role="tablist">${defs.map((x) => `<button class="${x === m ? 'on' : ''}" role="tab" aria-selected="${x === m}" data-a="metric" data-id="g-${esc(g)}" data-k="${x[0]}">${x[1]}</button>`).join('')}</div>` : '';
  return `<div class="section-h">Tygodniowo</div><div class="card">${seg}${chart(wk.map((x) => ({ t: x.t, v: x[m[0]] })), m[2], 'Najwięcej', false, null, { week: true, tip: m[0] === 'sets' ? (v) => `${v} ${plural(v, 'seria', 'serie', 'serii')}` : null })}</div>`;
}

VIEWS.group = (v) => {
  const g = v.g;
  let b = '';
  if (RECOVERY_H[g]) {
    const r = recoveryStatus()[g];
    const last = lastTrained(g);
    const detail = r.st === 'green'
      ? (r.light ? 'Ostatnio lekko obciążone' // 2.2.3: krótkie podpisy bez kropki (jak w całej aplikacji)
        : last ? `Ostatnio trenowane ${daysAgoText(last)}` : 'Brak treningów')
      : `Gotowe za ok. ${hoursText(r.readyAt - Date.now())} (${DF_DAYTIME.format(r.readyAt)})`;
    const wk = groupVolume(weekStats().ws).find((x) => x.g === g);
    const week = wk ? `<div class="small muted">Ten tydzień: ${wk.sets} ${plural(wk.sets, 'seria', 'serie', 'serii')}${wk.vol ? ` · ${fmt(wk.vol, 0)} kg` : ''}</div>` : '';
    b += `<div class="card status-card"><span class="st-dot" style="background:${ST[r.st].color}"></span><div><b>${ST[r.st].label}</b><div class="small muted">${detail}</div>${week}</div></div>`;
  }
  b += groupChartCard(g);
  if (typeof groupMeasCard === 'function') b += groupMeasCard(g); // v2.0.23 (wybór Grega)
  const counts = usageCounts();
  const all = [...exMap().values()].filter((e) => e.group === g);
  const used = all.filter((e) => counts[e.id]).sort((a, c) => counts[c.id] - counts[a.id]);
  const rest = all.filter((e) => !counts[e.id]).sort((a, c) => a.name.localeCompare(c.name, 'pl'));
  const row = (e) => `<button class="list-row" data-a="openEx" data-id="${e.id}"><div class="grow"><div class="t">${esc(e.name)}</div><div class="s">${esc(bestText(e) || TYPES[e.type].label)}</div></div>${CHEV}</button>`;
  if (used.length) b += `<div class="section-h">Twoje ćwiczenia</div><div class="list">${used.map(row).join('')}</div>`;
  if (rest.length) b += `<div class="section-h">${used.length ? 'Pozostałe ćwiczenia' : 'Ćwiczenia'}</div><div class="list">${rest.map(row).join('')}</div>`;
  return { title: g, large: true, body: b };
};

Object.assign(ACTIONS, {
  group(d) { push({ view: 'group', g: d.g }); },
  goWorkout() { nav.tab = 'workout'; nav.stacks.workout = []; render(true); },
  startFromBody(d, el) { nav.tab = 'workout'; nav.stacks.workout = []; ACTIONS.start({}, el); },
});
