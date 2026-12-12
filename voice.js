// Siłka — dyktowanie: zdanie po polsku → serie w treningu.
// v1.7 (wybór Grega): bez osobnego okna i przycisków mikrofonu — jedno pole na górze ekranu treningu.
// Mowę zamienia na tekst iPhone (🎤 na klawiaturze); tu rozumiemy tekst, np.
// „wyciskanie na ławce płaskiej 70 kg 8 razy”, „3 serie po 10 przysiad 100 kilo”, „deska minuta”,
// v1.8 bieg: „bieg 5 km 27 minut”, „bieżnia 3 km w 18:30”, „interwały 6 razy 400 metrów po 1:30”.
'use strict';

const NUMW = {
  zero: 0, jeden: 1, jedna: 1, jedno: 1, dwa: 2, dwie: 2, trzy: 3, cztery: 4, piec: 5, szesc: 6, siedem: 7, osiem: 8,
  dziewiec: 9, dziesiec: 10, jedenascie: 11, dwanascie: 12, trzynascie: 13, czternascie: 14, pietnascie: 15,
  szesnascie: 16, siedemnascie: 17, osiemnascie: 18, dziewietnascie: 19, dwadziescia: 20, trzydziesci: 30,
  czterdziesci: 40, piecdziesiat: 50, szescdziesiat: 60, siedemdziesiat: 70, osiemdziesiat: 80,
  dziewiecdziesiat: 90, sto: 100, dwiescie: 200, trzysta: 300, czterysta: 400, piecset: 500,
  // v1.12.4: dopełniacz — „od ośmiu do dwunastu”
  dwoch: 2, trzech: 3, czterech: 4, pieciu: 5, szesciu: 6, siedmiu: 7, osmiu: 8, dziewieciu: 9, dziesieciu: 10,
  jedenastu: 11, dwunastu: 12, pietnastu: 15, dwudziestu: 20,
};
const UNITS = [
  [/^(kg|kilo|kilogram\w*|kilos\w*)$/, 'w'],
  [/^(razy|raz|powt\w*|x)$/, 'r'],
  [/^(seri\w*|odcink\w*)$/, 'sets'],
  [/^(s|sek|sekund\w*)$/, 's'],
  [/^(min|minut\w*)$/, 'min'],
  [/^(h|godz|godzin\w*)$/, 'h'],
  [/^(m|metr\w*)$/, 'm'],
  [/^(km|kilometr\w*)$/, 'km'],
  [/^(rir|zapas\w*|upadk\w*)$/, 'rir'], // v1.12: „RIR 2”, „2 w zapasie”, „dwa do upadku”, „do upadku” (= 0)
];
const FILLER = new Set(('zrobilem zrobilam zrobil zrobila wykonalem wykonalam mam dodaj zapisz teraz jeszcze potem nastepnie dalej no to ' +
  'na po z ze w i a do oraz plus minus asysta asysty obciazeniem obciazenie dociazeniem dociazenie guma gumy gumie gumą rozgrzewka rozgrzewki ' +
  'rozgrzewkowa rozgrzewkowe rozgrzewkowo sztuk kolejna kolejne kolejny nastepna nastepne ostatnia ponownie tez jako ' +
  'cwiczenie robilem robie').split(' '));
const STOPW = new Set(['na', 'z', 'ze', 'w', 'i', 'do', 'po', 'od', 'nad', 'pod']);

const isNum = (t) => /^\d+(\.\d+)?$/.test(t || '');
const unitOf = (t) => { for (const [re, u] of UNITS) if (re.test(t || '')) return u; return null; };

function prep(text) {
  return norm(text)
    .replace(/\b(sztangielk|hantelk)[a-z]*/g, 'hantlami')
    .replace(/\bjedn[a-z]* (rek|rak)[a-z]*/g, 'jednoracz').replace(/\bjedn[a-z]* no(g|dz)[a-z]*/g, 'jednonoz') // v1.12.5
    .replace(/(\d),(\d)/g, '$1.$2')
    .replace(/(\d):(\d)/g, '$1.$2') // „27:30” → „27.30” (czas jak „1,30”)
    .replace(/×/g, ' x ')
    .replace(/(\d)([a-z])/g, '$1 $2')
    .replace(/([a-z])(\d)/g, '$1 $2')
    .replace(/[^a-z0-9.,;\s]/g, ' ')
    .replace(/\.(?!\d)/g, ' ');
}
// „siedemdziesiąt pięć i pół” → „75.5”
function wordsToNumbers(toks) {
  const out = [];
  for (let i = 0; i < toks.length; i++) {
    if (isNum(toks[i]) && toks[i + 1] === 'i' && toks[i + 2] === 'pol') { out.push(String(parseFloat(toks[i]) + 0.5)); i += 2; continue; }
    if (toks[i] in NUMW || toks[i] === 'pol' || toks[i] === 'poltorej') {
      let acc = 0, any = false;
      while (i < toks.length && toks[i] in NUMW) { acc += NUMW[toks[i]]; any = true; i++; }
      if (toks[i] === 'i' && toks[i + 1] === 'pol' && any) { acc += 0.5; i += 2; }
      else if (!any && toks[i] === 'pol') { acc = 0.5; any = true; i++; }
      else if (!any && toks[i] === 'poltorej') { acc = 1.5; any = true; i++; }
      out.push(String(acc));
      i--;
    } else out.push(toks[i]);
  }
  return out;
}

function parseSegment(seg) {
  const toks = wordsToNumbers(seg.split(/\s+/).filter(Boolean));
  const p = { w: null, r: null, t: null, d: null, rir: null, sets: null, warm: /rozgrzew/.test(seg), neg: /asyst|gum|minus/.test(seg), loose: [], looseRaw: [], words: [] };
  for (let i = 0; i < toks.length; i++) {
    const tk = toks[i];
    if (isNum(tk)) {
      const n = parseFloat(tk), nx = toks[i + 1], pv = toks[i - 1];
      if (nx === 'x' && isNum(toks[i + 2])) { if (p.w == null) p.w = n; if (p.r == null) p.r = Math.round(parseFloat(toks[i + 2])); i += 2; continue; }
      if (nx === 'na' && isNum(toks[i + 2]) && !unitOf(toks[i + 3]) && !unitOf(nx)) { if (p.w == null) p.w = n; if (p.r == null) p.r = Math.round(parseFloat(toks[i + 2])); i += 2; continue; }
      if ((nx === 'w' || nx === 'do') && unitOf(toks[i + 2]) === 'rir') { p.rir = Math.round(n); i += 2; continue; } // „2 w zapasie”, „2 do upadku”
      const u = unitOf(nx);
      if (u) {
        if (u === 'w') p.w = n;
        else if (u === 'r') p.r = Math.round(n);
        else if (u === 'sets') p.sets = Math.round(n);
        else if (u === 's') p.t = (p.t || 0) + n;
        else if (u === 'min') p.t = (p.t || 0) + n * 60;
        else if (u === 'h') p.t = (p.t || 0) + n * 3600;
        else if (u === 'm') p.d = n;
        else if (u === 'km') p.d = n * 1000;
        else if (u === 'rir') p.rir = Math.round(n);
        i++; continue;
      }
      if (pv === 'po' && p.r == null && !tk.includes('.')) { p.r = Math.round(n); continue; } // „po 1.30” to czas, nie powtórzenia
      p.loose.push(n); p.looseRaw.push(tk);
    } else if (unitOf(tk) === 'rir' && isNum(toks[i + 1]) && !unitOf(toks[i + 2])) {
      p.rir = Math.round(parseFloat(toks[i + 1])); i++; // „RIR 2”
    } else if (/^upadk/.test(tk) && p.rir == null) {
      p.rir = 0; // „do upadku” bez liczby
    } else if (unitOf(tk) === 'min' && tk.startsWith('minut') && !isNum(toks[i - 1])) {
      p.t = (p.t || 0) + 60; // „deska minuta”
    } else if (unitOf(tk) === 'h' && tk.startsWith('godzin') && !isNum(toks[i - 1])) {
      p.t = (p.t || 0) + 3600; // „bieg godzina”
    } else if (!FILLER.has(tk) && !unitOf(tk) && tk.length >= 2) {
      p.words.push(tk);
    }
  }
  return p;
}

// ---------- Dopasowanie ćwiczenia ----------
function nameTokens(s) { return prep(s).split(/[\s.,;]+/).filter((t) => t.length >= 2 && !STOPW.has(t)); }
// Polska odmiana: „ławce” ≈ „ławka”, „płaskiej” ≈ „płaska” — wspólny początek słowa.
function tokMatch(a, b) {
  if (a === b) return true;
  const m = Math.min(a.length, b.length);
  if (m < 3) return false;
  let k = 0;
  while (k < m && a[k] === b[k]) k++;
  return k >= Math.max(3, m - 2);
}
function rankExercises(words) {
  const activeIds = new Set(S.active ? S.active.items.map((i) => i.exId) : []);
  const counts = usageCounts(), out = [];
  const uniW = words.find((w) => w === 'jednoracz' || w === 'jednonoz'); // v1.12.5: „jednorącz” → wersja jednostronna
  [...exMap().values()].forEach((e, idx) => {
    // Najlepsze pokrycie jednej nazwy (nazwa albo alias) + ile wypowiedzianych słów pasuje do którejkolwiek z nazw.
    let bestN = 0, uni = false;
    const matched = new Set(), exact = new Set();
    for (const name of [e.name, ...(e.alias || [])]) {
      const nt = nameTokens(name);
      if (!nt.length) continue;
      if (uniW && nt.includes(uniW)) uni = true;
      const mN = nt.filter((t) => words.some((w) => tokMatch(w, t))).length;
      if (!mN) continue;
      bestN = Math.max(bestN, mN / nt.length);
      words.forEach((w) => { if (nt.some((t) => tokMatch(w, t))) matched.add(w); if (nt.includes(w)) exact.add(w); });
    }
    if (!bestN) return;
    // v1.8: dokładne słowo wygrywa z podobnym początkiem („bieżnia” → Bieżnia, nie Bieg).
    let best = 0.6 * bestN + 0.4 * matched.size / words.length + 0.1 * exact.size / words.length;
    if (uniW) best += uni ? 0.1 : -0.1;
    best += (activeIds.has(e.id) ? 0.08 : 0) + Math.min(counts[e.id] || 0, 10) * 0.004 - idx * 0.0001;
    out.push({ e, sc: best });
  });
  return out.sort((a, b) => b.sc - a.sc);
}

// ---------- Całe zdanie ----------
function missingOf(p, type) {
  const m = [];
  if (type === 'wr') { if (p.w == null) m.push('ciężaru (kg)'); if (p.r == null) m.push('powtórzeń'); }
  if (type === 'bw' && p.r == null) m.push('powtórzeń');
  if (type === 'time' && p.t == null) m.push('czasu');
  if (type === 'dist' && p.d == null) m.push('dystansu');
  if (RUNLIKE[type]) { if (p.d == null) m.push(type === 'swim' ? 'dystansu' : 'dystansu (km)'); if (p.t == null) m.push('czasu'); }
  return m;
}
function fillLoose(p, type) {
  const L = p.loose;
  if (type === 'wr') {
    if (p.w == null && p.r == null && L.length >= 2) { p.w = L.shift(); p.r = Math.round(L.shift()); }
    else if (p.w == null && p.r == null && L.length === 1) { const n = L.shift(); if (n >= 25) p.w = n; else p.r = Math.round(n); }
    else if (p.r == null && L.length) p.r = Math.round(L.shift());
    else if (p.w == null && L.length) p.w = L.shift();
  } else if (type === 'bw') { if (p.r == null && L.length) p.r = Math.round(L.shift()); }
  else if (type === 'time') { if (p.t == null && L.length) { const raw = p.looseRaw[p.looseRaw.length - L.length]; L.shift(); p.t = parseTime(raw); } }
  else if (type === 'dist') { if (p.d == null && L.length) p.d = L.shift(); }
  else if (RUNLIKE[type]) {
    // „6 x 400” → 6 odcinków po 400 m; „6 razy …” → liczba odcinków; kg nie ma sensu.
    const toM = (n) => (n >= (type === 'swim' ? 10 : 100) ? n : n * 1000); // pływanie: „50” = 50 m, „1,5” = 1,5 km
    if (p.w != null && p.r != null && p.d == null) { p.sets = p.sets || p.w; p.d = toM(p.r); p.r = null; }
    if (p.r != null && !p.sets) p.sets = p.r;
    p.r = null; p.w = null;
    if (p.d == null && L.length) p.d = toM(L.shift()); // „bieg 5 27” → 5 km
    if (p.t == null && L.length) { const raw = p.looseRaw[p.looseRaw.length - L.length]; L.shift(); p.t = parseRunTime(raw); } // „27” = 27 min
    if (p.d != null) p.d = Math.round(p.d);
  }
  if (type === 'bw' && p.neg && p.w > 0) p.w = -p.w;
}
function buildItem(ex, p) {
  fillLoose(p, ex.type);
  const missing = missingOf(p, ex.type);
  const s = {};
  for (const f of fieldsOf(ex.type)) s[f] = p[f] ?? null; // np. wr: w + r, bieg: d + t
  if (p.warm) s.warm = true;
  if (p.rir != null && (ex.type === 'wr' || ex.type === 'bw')) s.rir = Math.min(10, Math.max(0, p.rir));
  const n = Math.min(Math.max(p.sets || 1, 1), 10);
  return { ex, p, missing, sets: Array.from({ length: n }, () => ({ ...s })) };
}
function parseVoice(text) {
  const segs = prep(text).split(/\s*[;,]\s+|\s*[;,]$|\s+(?:potem|nastepnie|oraz|a potem)\s+/).map((s) => s.trim()).filter(Boolean);
  const out = [];
  for (const seg of segs) {
    const p = parseSegment(seg);
    const hasNums = p.w != null || p.r != null || p.t != null || p.d != null || p.loose.length > 0;
    const top = p.words.length ? rankExercises(p.words)[0] : null;
    const prev = out.length ? out[out.length - 1] : null;
    if (top && top.sc >= 0.45) { out.push(buildItem(top.e, p)); continue; }
    if (p.words.length && !hasNums) { out.push({ unknown: p.words.join(' ') }); continue; }
    if (!hasNums && !p.sets && p.rir != null && prev && prev.ex) { prev.p.rir = p.rir; out[out.length - 1] = buildItem(prev.ex, prev.p); continue; } // „…5 razy, dwa w zapasie”
    if (!hasNums && !p.sets) continue;
    if (prev && prev.ex && prev.missing.length) {
      // dopowiedzenie do poprzedniego: „…70 kg, 8 razy”
      const q = prev.p;
      for (const k of ['w', 'r', 't', 'd', 'rir', 'sets']) if (q[k] == null && p[k] != null) q[k] = p[k];
      q.loose.push(...p.loose);
      out[out.length - 1] = buildItem(prev.ex, q);
      continue;
    }
    const ex = (prev && prev.ex) || (S.active && S.active.items.length ? exById(S.active.items[S.active.items.length - 1].exId) : null);
    if (ex) out.push(buildItem(ex, p));
    else out.push({ unknown: p.words.join(' ') || seg });
  }
  return out;
}
const voiceComplete = (res) => res.length > 0 && res.every((it) => it.ex && !it.missing.length);

// ---------- Pole „Powiedz albo wpisz” na ekranie treningu ----------
let voiceTimer = null, voiceUndo = null, voiceBusy = false;
const VOICE_HINT = '';

// v2.2.0 (Greg): mikrofon (ikona, bez emoji) + fala, gdy przybywa tekst z dyktowania; po zapisie zielony ✓
// 2.2.3: ten sam początek pola w treningu i w planie (w planie był 🎤 w podpowiedzi)
const VC_HEAD = '<span class="vc-ic" aria-hidden="true"><svg class="vc-mic" viewBox="0 0 16 16"><rect x="5.5" y="1.5" width="5" height="8.5" rx="2.5"/><path d="M3 7.5a5 5 0 0 0 10 0M8 12.5V15"/></svg><svg class="vc-ok" viewBox="0 0 16 16"><path d="M3 8.5l3.2 3.2L13 4.8"/></svg></span><span class="vc-wave" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></span>';
function voiceFieldHtml() {
  const txt = ui.vtext || '';
  return `<div class="card voice-card"><div class="vc-row">${VC_HEAD}<textarea id="voice-text" class="note voice-field" data-f="voice" rows="1"
    placeholder="Np. przysiad 100 kg 5 razy" enterkeyhint="done"
    autocomplete="off" autocorrect="off" spellcheck="false" aria-label="Powiedz albo wpisz, co zrobiłeś">${esc(txt)}</textarea></div>
    <div id="voice-out"${txt ? '' : ' class="hidden"'}><div id="voice-preview">${txt ? voicePreviewHtml(parseVoice(txt)) : ''}</div>
    <p class="small muted" id="voice-hint">${VOICE_HINT}</p></div></div>`;
}

function voicePreviewHtml(res) {
  if (!res.length) return '';
  return `<div class="list voice-list">${res.map((it) => {
    if (!it.ex) return `<div class="list-row">${IC.ask}<div class="grow"><div class="t">Nieznane ćwiczenie</div><div class="s">„${esc(it.unknown)}”</div></div></div>`;
    const n = it.sets.length;
    const what = it.missing.length
      ? `Brakuje: ${it.missing.join(', ')}`
      : `${n > 1 ? `${n} ${RUNLIKE[it.ex.type] ? plural(n, 'odcinek', 'odcinki', 'odcinków') : plural(n, 'seria', 'serie', 'serii')}: ` : ''}${esc(setLong(it.sets[0], it.ex.type))}${it.sets[0].warm ? ' · rozgrzewka' : ''}`;
    return `<div class="list-row">${it.missing.length ? IC.warn : IC.done}<div class="grow"><div class="t">${esc(it.ex.name)}</div><div class="s">${what}</div></div></div>`;
  }).join('')}</div>`;
}
function voiceUpdate(auto = true) {
  const res = parseVoice(ui.vtext || '');
  ui.vres = res;
  const ok = voiceComplete(res);
  const out = $('#voice-out'); if (out) out.classList.toggle('hidden', !(ui.vtext || '').trim());
  const prev = $('#voice-preview'); if (prev) prev.innerHTML = voicePreviewHtml(res);
  const hint = $('#voice-hint');
  clearTimeout(voiceTimer);
  if (ok && auto) {
    if (hint) hint.textContent = 'Zapisuję…';
    voiceTimer = setTimeout(voiceApply, 2200);
  } else if (hint) {
    hint.textContent = ok ? 'Gotowe — zapisz' : VOICE_HINT;
  }
}
// Najpierw kończymy dyktowanie (chowamy klawiaturę), dopiero po chwili zapisujemy i odświeżamy ekran.
function voiceApply() {
  clearTimeout(voiceTimer);
  if (voiceBusy) return;
  const res = ui.vres;
  if (!res || !voiceComplete(res)) { if ((ui.vtext || '').trim()) toast('Niepełne polecenie'); return; }
  voiceBusy = true;
  const ta = $('#voice-text'); if (ta) { ta.readOnly = true; ta.blur(); }
  const hint = $('#voice-hint'); if (hint) hint.textContent = 'Zapisuję…';
  setTimeout(() => { try { voiceCommit(res); } finally { voiceBusy = false; } }, 350);
}
function voiceCommit(res) {
  voiceUndo = S.active ? clone(S.active) : null;
  if (!S.active) S.active = { id: uid(), start: Date.now(), note: '', items: [] };
  const w = S.active, names = [];
  let lastItem = null, lastSet = null, capped = false;
  for (const it of res) {
    let item = null;
    for (let k = w.items.length - 1; k >= 0; k--) if (w.items[k].exId === it.ex.id) { item = w.items[k]; break; }
    if (!item) { item = { exId: it.ex.id, note: null, sets: [] }; w.items.push(item); }
    for (const s of it.sets) {
      if (s.w > dbCap(it.ex.id)) { s.w = DB_MAX; capped = true; } // 2.4.0
      const slot = item.sets.find((x) => !x.done && !setValid(x, it.ex.type) && !!x.warm === !!s.warm);
      if (slot) Object.assign(slot, s, { done: true }); else item.sets.push({ ...s, done: true });
      lastItem = item; lastSet = s;
    }
    const n = it.sets.length;
    names.push(`${it.ex.name} ${n > 1 ? n + '× ' : ''}${setLong(it.sets[0], it.ex.type)}`);
  }
  ui.vtext = ''; ui.vres = null;
  save(); render();
  cheerGoals(w, 500); // 2.4.0
  // Przerwa rusza też po zapisie głosem — chwilę później i bez włączania dźwięku w trakcie dyktowania.
  if (lastItem) setTimeout(() => { if (S.active && S.active.items.includes(lastItem) && !S.active.rest) startRest(lastItem, lastSet, false); }, 600);
  toast(`${capped ? `Hantle do ${DB_MAX} kg. ` : ''}Zapisano: ${names.join('; ')}`, { a: 'voiceUndo', label: 'Cofnij' });
  const vc = document.querySelector('.voice-card'); // v2.2.0: zielony ✓ po zapisie
  if (vc) { vc.classList.add('saved'); setTimeout(() => vc.isConnected && vc.classList.remove('saved'), 1400); }
}
// v2.2.0: strona nie słyszy mikrofonu (dyktuje klawiatura iPhone'a) — fala gra, gdy w polu przybywa tekst, i gaśnie 0,9 s po ostatniej zmianie.
let hearT = null;
function voiceHear(ta) {
  const vc = ta.closest('.voice-card');
  if (!vc) return;
  vc.classList.add('hearing');
  clearTimeout(hearT); hearT = setTimeout(() => vc.classList.remove('hearing'), 900);
}

Object.assign(ACTIONS, {
  voiceUndo() {
    S.active = voiceUndo; voiceUndo = null; save(); render(); toast('Cofnięto');
  },
});

document.addEventListener('input', (ev) => {
  if (ev.target.id !== 'voice-text') return;
  ui.vtext = ev.target.value;
  autosize(ev.target);
  voiceHear(ev.target);
  voiceUpdate(true);
});
document.addEventListener('keydown', (ev) => {
  if (ev.target.id === 'voice-text' && ev.key === 'Enter') { ev.preventDefault(); voiceUpdate(false); voiceApply(); }
});


// ---------- v1.12.4: dyktowanie ćwiczeń do planu (prośba Grega) ----------
// „przysiad 4 serie 8–12, wyciskanie na ławce, podciąganie 3x10” → ćwiczenia dnia planu z liczbą serii i zakresem.
// Liczby należą do ćwiczenia przed nimi; nazwa po liczbach zaczyna nowe ćwiczenie (działa też bez przecinków).
const PLAN_SKIP = new Set([...FILLER, 'seria', 'serie', 'serii', 'seriach', 'powtorzen', 'powtorzenia', 'powtorzenie', 'razy', 'raz',
  'x', 'od', 'az', 'zakres', 'zakresie', 'dzien', 'plan', 'planie', 'cwiczenia', 'cwiczen', 'chce', 'chcialbym', 'mial', 'miec']);
function planGroups(toks) {
  const groups = [], isSet = (t) => /^seri/.test(t || ''), isRep = (t) => /^(powt|raz)/.test(t || '');
  let g = null;
  const cur = () => g || (groups.push(g = { words: [], n: null, lo: null, hi: null, num: false }), g);
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i];
    if (isNum(t)) {
      const n = parseFloat(t), nx = toks[i + 1], q = cur();
      q.num = true;
      if ((nx === 'do' || nx === 'az') && isNum(toks[i + 2])) { const b = parseFloat(toks[i + 2]); q.lo = Math.min(n, b); q.hi = Math.max(n, b); i += 2; continue; }
      if (nx === 'x' && isNum(toks[i + 2])) { q.n = n; q.lo = q.hi = parseFloat(toks[i + 2]); i += 2; continue; }
      if (isSet(nx)) { q.n = n; i++; continue; }
      if (['w', 's', 'min', 'h', 'm', 'km', 'rir'].includes(unitOf(nx))) { i++; continue; } // „5 km”, „20 kg” — nie dotyczy planu
      if (isRep(nx) || toks[i - 1] === 'po') { q.lo = q.hi = n; if (isRep(nx)) i++; continue; }
      if (q.n == null && n <= 10) q.n = n; else q.lo = q.hi = n;
      continue;
    }
    if (PLAN_SKIP.has(t) || t.length < 2) continue;
    if (!g || g.num) groups.push(g = { words: [], n: null, lo: null, hi: null, num: false });
    g.words.push(t);
  }
  return groups;
}
// Kilka nazw bez przecinka („przysiad wykroki martwy ciąg”): podział słów, który najlepiej pasuje do ćwiczeń.
function splitNames(words) {
  const N = words.length, best = Array(N + 1).fill(null);
  best[0] = { sc: 0, parts: [] };
  for (let j = 1; j <= N; j++) for (let i = Math.max(0, j - 6); i < j; i++) {
    if (!best[i]) continue;
    const span = words.slice(i, j), top = rankExercises(span)[0];
    let c = null;
    if (top && top.sc >= 0.6) c = { sc: best[i].sc + top.sc * span.length - 0.15, parts: [...best[i].parts, { ex: top.e }] };
    else if (span.length === 1) c = { sc: best[i].sc - 0.3, parts: [...best[i].parts, { unknown: span[0] }] };
    if (c && (!best[j] || c.sc > best[j].sc)) best[j] = c;
  }
  const out = [];
  for (const x of best[N].parts) { const l = out[out.length - 1]; if (x.unknown && l && l.unknown) l.unknown += ' ' + x.unknown; else out.push(x); }
  return out;
}
function planVoiceParse(text) {
  const raw = (text || '').replace(/(\d)\s*[-–—]\s*(\d)/g, '$1 do $2').replace(/\.(?!\d)|\n/g, ',');
  const segs = prep(raw).split(/\s*[;,]\s*|\s+(?:potem|nastepnie|oraz|a potem|dalej|i)\s+/).map((x) => x.trim()).filter(Boolean);
  const out = [];
  for (const seg of segs) for (const g of planGroups(wordsToNumbers(seg.split(/\s+/).filter(Boolean)))) {
    const nums = { n: g.n, lo: g.lo, hi: g.hi };
    if (!g.words.length) { const l = out[out.length - 1]; if (l && l.ex) for (const k of ['n', 'lo', 'hi']) if (l[k] == null && nums[k] != null) l[k] = nums[k]; continue; }
    const parts = splitNames(g.words);
    parts.forEach((x, k) => out.push(k === parts.length - 1 ? Object.assign(x, nums) : x));
  }
  return out;
}
function planItemFrom(x) {
  const e = x.ex, it = { exId: e.id, n: Math.min(10, Math.max(1, Math.round(x.n || (RUNLIKE[e.type] ? 1 : 3)))) };
  if ((e.type === 'wr' || e.type === 'bw') && x.lo && x.hi) { it.lo = Math.min(50, Math.max(1, Math.round(x.lo))); it.hi = Math.min(50, Math.max(it.lo, Math.round(x.hi))); }
  return it;
}
const pvText = (x) => {
  const it = planItemFrom(x);
  return `${it.n} ${plural(it.n, 'seria', 'serie', 'serii')}${it.lo ? ` · ${it.lo === it.hi ? it.lo : `${it.lo}–${it.hi}`} powt.` : ''}`;
};
function planVoicePreview(res) {
  if (!res.length) return '';
  return `<div class="list voice-list">${res.map((x) => x.ex
    ? `<div class="list-row">${IC.done}<div class="grow"><div class="t">${esc(x.ex.name)}</div><div class="s">${esc(pvText(x))}</div></div></div>`
    : `<div class="list-row">${IC.ask}<div class="grow"><div class="t">Nieznane ćwiczenie</div><div class="s">„${esc(x.unknown)}”</div></div></div>`).join('')}</div>`;
}
function planVoiceHtml(pid, k) {
  const txt = (ui.pv && ui.pv[`${pid}:${k}`]) || '';
  return `<div class="card voice-card"><div class="vc-row">${VC_HEAD}<textarea class="note voice-field" data-f="pvoice" data-id="${pid}" data-k="${k}" rows="1"
    placeholder="Np. przysiad 4 serie, wykroki" enterkeyhint="done" autocomplete="off" autocorrect="off" spellcheck="false"
    aria-label="Powiedz albo wpisz ćwiczenia do planu">${esc(txt)}</textarea></div>
    <div id="pv-${k}"${txt ? '' : ' class="hidden"'}>${txt ? planVoicePreview(planVoiceParse(txt)) : ''}</div></div>`;
}
function planVoiceAdd(p, k, res) {
  const d = p && p.days[k];
  if (!d) return 0;
  for (const x of res) if (x.ex) d.items.push(planItemFrom(x));
  return res.filter((x) => x.ex).length;
}
let pvTimer = null, pvBusy = false;
function pvUpdate(el, auto) {
  const res = planVoiceParse(el.value), out = document.getElementById('pv-' + el.dataset.k);
  if (out) { out.classList.toggle('hidden', !el.value.trim()); out.innerHTML = planVoicePreview(res); }
  clearTimeout(pvTimer);
  if (auto && res.length && res.every((x) => x.ex)) pvTimer = setTimeout(() => pvApply(el), 2200);
}
// Jak w treningu: najpierw chowamy klawiaturę, zapis po chwili (bezpieczniej na iPhonie).
function pvApply(el) {
  clearTimeout(pvTimer);
  if (pvBusy) return;
  const pid = el.dataset.id, k = +el.dataset.k, key = `${pid}:${k}`, res = planVoiceParse((ui.pv && ui.pv[key]) || '');
  if (!res.length) return;
  const bad = res.find((x) => !x.ex);
  if (bad) { toast(`Nie znam: „${bad.unknown}”`); return; }
  pvBusy = true; el.readOnly = true; el.blur();
  setTimeout(() => {
    try { const n = planVoiceAdd(planById(pid), k, res); delete ui.pv[key]; save(); render(); toast(`Dodano: ${n} ${plural(n, 'ćwiczenie', 'ćwiczenia', 'ćwiczeń')}`); }
    finally { pvBusy = false; }
  }, 350);
}
document.addEventListener('input', (ev) => {
  const el = ev.target;
  if (!el.dataset || el.dataset.f !== 'pvoice') return;
  ui.pv = ui.pv || {};
  ui.pv[`${el.dataset.id}:${el.dataset.k}`] = el.value;
  autosize(el);
  voiceHear(el); // 2.2.3
  pvUpdate(el, true);
});
document.addEventListener('keydown', (ev) => {
  const el = ev.target;
  if (el.dataset && el.dataset.f === 'pvoice' && ev.key === 'Enter') { ev.preventDefault(); pvUpdate(el, false); pvApply(el); }
});
