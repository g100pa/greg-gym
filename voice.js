// GREG Gym — dyktowanie: zdanie po polsku → serie w treningu.
// Mowę zamienia na tekst iPhone (mikrofon na klawiaturze); tu rozumiemy tekst, np.
// „wyciskanie na ławce płaskiej 70 kg 8 razy”, „3 serie po 10 przysiad 100 kilo”, „deska minuta”.
'use strict';

const NUMW = {
  zero: 0, jeden: 1, jedna: 1, jedno: 1, dwa: 2, dwie: 2, trzy: 3, cztery: 4, piec: 5, szesc: 6, siedem: 7, osiem: 8,
  dziewiec: 9, dziesiec: 10, jedenascie: 11, dwanascie: 12, trzynascie: 13, czternascie: 14, pietnascie: 15,
  szesnascie: 16, siedemnascie: 17, osiemnascie: 18, dziewietnascie: 19, dwadziescia: 20, trzydziesci: 30,
  czterdziesci: 40, piecdziesiat: 50, szescdziesiat: 60, siedemdziesiat: 70, osiemdziesiat: 80,
  dziewiecdziesiat: 90, sto: 100, dwiescie: 200, trzysta: 300, czterysta: 400, piecset: 500,
};
const UNITS = [
  [/^(kg|kilo|kilogram\w*|kilos\w*)$/, 'w'],
  [/^(razy|raz|powt\w*|x)$/, 'r'],
  [/^seri\w*$/, 'sets'],
  [/^(s|sek|sekund\w*)$/, 's'],
  [/^(min|minut\w*)$/, 'min'],
  [/^(m|metr\w*)$/, 'm'],
  [/^(km|kilometr\w*)$/, 'km'],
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
    .replace(/(\d),(\d)/g, '$1.$2')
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
  const p = { w: null, r: null, t: null, d: null, sets: null, warm: /rozgrzew/.test(seg), neg: /asyst|gum|minus/.test(seg), loose: [], looseRaw: [], words: [] };
  for (let i = 0; i < toks.length; i++) {
    const tk = toks[i];
    if (isNum(tk)) {
      const n = parseFloat(tk), nx = toks[i + 1], pv = toks[i - 1];
      if (nx === 'x' && isNum(toks[i + 2])) { if (p.w == null) p.w = n; if (p.r == null) p.r = Math.round(parseFloat(toks[i + 2])); i += 2; continue; }
      if (nx === 'na' && isNum(toks[i + 2]) && !unitOf(toks[i + 3]) && !unitOf(nx)) { if (p.w == null) p.w = n; if (p.r == null) p.r = Math.round(parseFloat(toks[i + 2])); i += 2; continue; }
      const u = unitOf(nx);
      if (u) {
        if (u === 'w') p.w = n;
        else if (u === 'r') p.r = Math.round(n);
        else if (u === 'sets') p.sets = Math.round(n);
        else if (u === 's') p.t = (p.t || 0) + n;
        else if (u === 'min') p.t = (p.t || 0) + n * 60;
        else if (u === 'm') p.d = n;
        else if (u === 'km') p.d = n * 1000;
        i++; continue;
      }
      if (pv === 'po' && p.r == null) { p.r = Math.round(n); continue; }
      p.loose.push(n); p.looseRaw.push(tk);
    } else if (unitOf(tk) === 'min' && tk.startsWith('minut') && !isNum(toks[i - 1])) {
      p.t = (p.t || 0) + 60; // „deska minuta”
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
  [...exMap().values()].forEach((e, idx) => {
    // Najlepsze pokrycie jednej nazwy (nazwa albo alias) + ile wypowiedzianych słów pasuje do którejkolwiek z nazw.
    let bestN = 0;
    const matched = new Set();
    for (const name of [e.name, ...(e.alias || [])]) {
      const nt = nameTokens(name);
      if (!nt.length) continue;
      const mN = nt.filter((t) => words.some((w) => tokMatch(w, t))).length;
      if (!mN) continue;
      bestN = Math.max(bestN, mN / nt.length);
      words.forEach((w) => { if (nt.some((t) => tokMatch(w, t))) matched.add(w); });
    }
    if (!bestN) return;
    let best = 0.6 * bestN + 0.4 * matched.size / words.length;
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
  if (type === 'bw' && p.neg && p.w > 0) p.w = -p.w;
}
function buildItem(ex, p) {
  fillLoose(p, ex.type);
  const missing = missingOf(p, ex.type);
  const f2 = TYPES[ex.type].f2, val = { r: p.r, t: p.t, d: p.d }[f2];
  const s = { w: p.w ?? null };
  s[f2] = val;
  if (p.warm) s.warm = true;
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
    if (!hasNums && !p.sets) continue;
    if (prev && prev.ex && prev.missing.length) {
      // dopowiedzenie do poprzedniego: „…70 kg, 8 razy”
      const q = prev.p;
      for (const k of ['w', 'r', 't', 'd', 'sets']) if (q[k] == null && p[k] != null) q[k] = p[k];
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

// ---------- Okno dyktowania ----------
const SRec = window.SpeechRecognition || window.webkitSpeechRecognition;
let voiceTimer = null, voiceUndo = null, recog = null;

SHEETS.voice = () => `<div class="sheet" role="dialog" aria-modal="true" aria-label="Dyktowanie serii"><div class="grabber"></div>
  <div class="sheet-head"><button class="nav-btn" data-a="voiceCancel" style="justify-self:start">Anuluj</button><h2>Powiedz, co zrobiłeś</h2><button class="nav-btn bold" id="voice-save" data-a="voiceSave" style="justify-self:end">Zapisz</button></div>
  <textarea id="voice-text" class="voice-in" data-f="voice" rows="3" placeholder="np. wyciskanie na ławce płaskiej 70 kg 8 razy" enterkeyhint="done" autocomplete="off" autocorrect="off" spellcheck="false">${esc(sheet.text || '')}</textarea>
  ${SRec ? '<button class="btn btn-tinted" data-a="listen" id="listen-btn">🎙 Słuchaj</button>' : ''}
  <p class="small muted" id="voice-hint">🎤 Dotknij mikrofonu na klawiaturze i mów. Zapiszę sam, gdy zrozumiem całe polecenie.</p>
  <div id="voice-preview"></div>
  <details class="voice-ex"><summary>Przykłady</summary><ul>
    <li>wyciskanie na ławce płaskiej 70 kg 8 razy</li><li>3 serie po 10, przysiad 100 kilo</li><li>martwy ciąg 120 na 5, potem 130 na 3</li>
    <li>podciąganie 10 razy · podciąganie z obciążeniem 10 kg 6 razy</li><li>deska minuta 30 sekund · spacer farmera 40 metrów 32 kg</li>
    <li>rozgrzewka wyciskanie 40 kg 10 razy</li><li>jeszcze 75 kg 6 razy (to samo ćwiczenie)</li></ul></details></div>`;

function voicePreviewHtml(res) {
  if (!res.length) return '';
  return `<div class="list" style="margin-top:10px">${res.map((it) => {
    if (!it.ex) return `<div class="list-row"><span aria-hidden="true">❓</span><div class="grow"><div class="t">Nie rozpoznałem ćwiczenia</div><div class="s">„${esc(it.unknown)}” — powiedz pełniej albo dodaj je w Ćwiczeniach</div></div></div>`;
    const n = it.sets.length;
    const what = it.missing.length
      ? `Brakuje ${it.missing.join(' i ')} — dopowiedz`
      : `${n > 1 ? `${n} ${plural(n, 'seria', 'serie', 'serii')}: ` : ''}${esc(setLong(it.sets[0], it.ex.type))}${it.sets[0].warm ? ' · rozgrzewka' : ''}`;
    return `<div class="list-row"><span aria-hidden="true">${it.missing.length ? '⚠️' : '✅'}</span><div class="grow"><div class="t">${esc(it.ex.name)}</div><div class="s">${what}</div></div></div>`;
  }).join('')}</div>`;
}
function voiceUpdate(auto = true) {
  const res = parseVoice(sheet.text || '');
  sheet.res = res;
  const ok = voiceComplete(res);
  const prev = $('#voice-preview'); if (prev) prev.innerHTML = voicePreviewHtml(res);
  const btn = $('#voice-save'); if (btn) btn.style.opacity = ok ? '1' : '.4';
  const hint = $('#voice-hint');
  clearTimeout(voiceTimer);
  if (ok && auto) {
    if (hint) hint.textContent = '✅ Rozumiem — zapisuję za chwilę…';
    voiceTimer = setTimeout(() => { if (sheet && sheet.type === 'voice') voiceApply(); }, 2200);
  } else if (hint) {
    hint.textContent = res.length ? 'Dopowiedz brakujące dane albo popraw tekst.' : '🎤 Dotknij mikrofonu na klawiaturze i mów. Zapiszę sam, gdy zrozumiem całe polecenie.';
  }
}
function voiceApply() {
  clearTimeout(voiceTimer);
  const res = sheet && sheet.res;
  if (!res || !voiceComplete(res)) { toast('Jeszcze nie rozumiem całego polecenia'); return; }
  if (recog) { try { recog.abort(); } catch (e) { /* już zatrzymane */ } recog = null; }
  voiceUndo = S.active ? clone(S.active) : null;
  if (!S.active) S.active = { id: uid(), start: Date.now(), note: '', items: [] };
  const w = S.active, names = [];
  let lastItem = null, lastSet = null;
  for (const it of res) {
    let item = null;
    for (let k = w.items.length - 1; k >= 0; k--) if (w.items[k].exId === it.ex.id) { item = w.items[k]; break; }
    if (!item) { item = { exId: it.ex.id, note: null, sets: [] }; w.items.push(item); }
    for (const s of it.sets) {
      const slot = item.sets.find((x) => !x.done && !setValid(x, it.ex.type) && !!x.warm === !!s.warm);
      if (slot) Object.assign(slot, s, { done: true }); else item.sets.push({ ...s, done: true });
      lastItem = item; lastSet = s;
    }
    const n = it.sets.length;
    names.push(`${it.ex.name} ${n > 1 ? n + '× ' : ''}${setLong(it.sets[0], it.ex.type)}`);
  }
  save(); closeSheet(); render();
  if (lastItem) startRest(lastItem, lastSet); // v1.6: przerwa rusza też po zapisie głosem
  toast(`Zapisano: ${names.join('; ')}`, { a: 'voiceUndo', label: 'Cofnij' });
}

Object.assign(ACTIONS, {
  voice() {
    openSheet({ type: 'voice', text: '' });
    const el = $('#voice-text'); if (el) el.focus();
  },
  voiceCancel() { clearTimeout(voiceTimer); if (recog) { try { recog.abort(); } catch (e) { /* — */ } recog = null; } closeSheet(); },
  voiceSave() { voiceUpdate(false); voiceApply(); },
  voiceUndo() {
    S.active = voiceUndo; voiceUndo = null; save(); render(); toast('Cofnięto zapis z dyktowania');
  },
  listen() {
    if (!SRec) return;
    try {
      recog = new SRec();
      recog.lang = 'pl-PL'; recog.interimResults = true; recog.continuous = false;
      recog.onresult = (ev) => {
        const txt = [...ev.results].map((r) => r[0].transcript).join(' ');
        const el = $('#voice-text'); if (el) el.value = txt;
        sheet.text = txt;
        voiceUpdate(ev.results[ev.results.length - 1].isFinal);
      };
      recog.onerror = () => { const h = $('#voice-hint'); if (h) h.textContent = 'Słuchanie w aplikacji niedostępne — użyj mikrofonu na klawiaturze 🎤.'; };
      recog.onend = () => { recog = null; const b = $('#listen-btn'); if (b) b.textContent = '🎙 Słuchaj'; };
      recog.start();
      const b = $('#listen-btn'); if (b) b.textContent = '👂 Słucham…';
    } catch (e) {
      const h = $('#voice-hint'); if (h) h.textContent = 'Słuchanie w aplikacji niedostępne — użyj mikrofonu na klawiaturze 🎤.';
    }
  },
});

document.addEventListener('input', (ev) => {
  if (ev.target.id !== 'voice-text' || !sheet || sheet.type !== 'voice') return;
  sheet.text = ev.target.value;
  voiceUpdate(true);
});
document.addEventListener('keydown', (ev) => {
  if (ev.target.id === 'voice-text' && ev.key === 'Enter') { ev.preventDefault(); ACTIONS.voiceSave(); }
});
