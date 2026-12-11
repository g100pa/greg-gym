// Siłka — sylwetka 3D (WebGL, bez bibliotek).
// Model: prawdziwe mięśnie i kości z BodyParts3D (© The Database Center for Life Science, CC BY 4.0),
// przerobione skryptem `tools/convert_bodyparts3d.py` na lekki plik `body.bin` (15 partii + szare tło).
// Palec: obrót tylko w poziomie (od v1.7; pionowy ruch przewija stronę, po przybliżeniu przesuwa sylwetkę) · dwa palce:
// przybliżanie i przesuwanie · dotknięcie: podświetlenie + wiersz pod sylwetką → ćwiczenia i rekordy partii.
// Bez głowy (v1.7, wzór od Grega): wszystko powyżej połowy szyi jest ucinane w shaderze (CUT).
// Brak WebGL albo pliku → płaska mapa (bodyMap w body.js).
'use strict';

const Body3D = (() => {
  // Kolejność = numery partii w body.bin (1..15). 0 = mięsień bez partii i warstwa pod mięśniami, 16 = jasne ścięgno/powięź
  // (od v1.4; wcześniej kość), 17 = skóra (głowa, dłonie, stopy) — w kolorze mięśni, żeby nie wyglądała jak manekin.
  const GROUPS = ['Klatka', 'Przód barków', 'Bok i tył barków', 'Biceps', 'Triceps', 'Przedramiona', 'Brzuch',
    'Najszersze', 'Kaptury i środek pleców', 'Dolne plecy', 'Pośladki', 'Przód uda', 'Tył uda', 'Łydki', 'Przywodziciele'];
  const NG = 18, BONE = 16, SKIN = 17;
  // Szaro-zielony = „gotowe” i mięśnie bez partii (jeden kolor — mięśnie zlewają się jak w atlasie, v1.4).
  // v2.1: motywy kolorów sylwetki (base = mięśnie i skóra, bone = ścięgna, tint = jak mocno kolor regeneracji barwi mięsień,
  // ready = kolor „gotowe” (null = z body.js), rim = poświata na krawędziach, sel = podświetlenie dotkniętej partii).
  const THEMES = {
    classic: { base: [0.55, 0.62, 0.585], bone: [0.66, 0.7, 0.67], tint: { green: 0, orange: 0.55, red: 0.68 }, ready: null, rim: [0, 0, 0], sel: [0.62, 0.8, 1.0] },
    graphite: { base: [0.4, 0.41, 0.43], bone: [0.5, 0.51, 0.52], tint: { green: 0, orange: 0.66, red: 0.78 }, ready: null, rim: [0.3, 0.42, 0.08], sel: [0.83, 1.0, 0.36] },
    titan: { base: [0.72, 0.73, 0.75], bone: [0.82, 0.82, 0.82], tint: { green: 0, orange: 0.62, red: 0.74 }, ready: null, rim: [0.06, 0.06, 0.06], sel: [0.71, 0.95, 0.24] },
    neon: { base: [0.25, 0.27, 0.28], bone: [0.33, 0.35, 0.35], tint: { green: 0.55, orange: 0.78, red: 0.86 }, ready: '#B5F23D', rim: [0.4, 0.55, 0.12], sel: [0.9, 1.0, 0.5] },
  };
  let TH = THEMES.titan; // v2.1: wybór Grega (2026-12-10) — jasne srebro, kolor tylko na zmęczonych mięśniach
  // v2.0.1 (Greg): przybliżenie max 1,75× (było 6×) — od ok. 2× widać poszarpane brzegi kolorów partii (test 1,5–6×).
  const FOV = 22 * Math.PI / 180, ZOOM_MAX = 1.75, TURN = Math.PI / 300;
  let CUT = 1392; // mm (oś z modelu: stopy ok. −78, czubek głowy 1641) — cięcie w połowie szyi
  const URL_BIN = 'body.bin';

  // ---------- Macierze 4×4 (kolumnowo, jak w WebGL) ----------
  const mul = (a, b) => {
    const o = new Float32Array(16);
    for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
      o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
    }
    return o;
  };
  const rotX = (t) => { const c = Math.cos(t), s = Math.sin(t); return new Float32Array([1, 0, 0, 0, 0, c, s, 0, 0, -s, c, 0, 0, 0, 0, 1]); };
  const rotY = (t) => { const c = Math.cos(t), s = Math.sin(t); return new Float32Array([c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0, 0, 0, 1]); };
  const persp = (fov, asp, n, f) => {
    const t = 1 / Math.tan(fov / 2);
    return new Float32Array([t / asp, 0, 0, 0, 0, t, 0, 0, 0, 0, (f + n) / (n - f), -1, 0, 0, 2 * f * n / (n - f), 0]);
  };

  // ---------- Shadery ----------
  const VS = `attribute vec3 aP; attribute vec3 aN; attribute float aG;
uniform mat4 uMVP; uniform mat3 uNR; uniform vec3 uLo; uniform float uSc;
uniform vec3 uCol[${NG}]; uniform float uSel;
varying vec3 vN; varying vec3 vC; varying float vS; varying float vZ;
void main() {
  vec3 p = uLo + aP * uSc;
  vZ = p.z;
  vC = uCol[int(aG + 0.5)];
  vS = (aG > 0.5 && abs(aG - uSel) < 0.5) ? 1.0 : 0.0;
  vN = uNR * aN;
  gl_Position = uMVP * vec4(p, 1.0);
}`;
  const FS = `precision mediump float;
varying vec3 vN; varying vec3 vC; varying float vS; varying float vZ;
uniform float uPulse; uniform float uCut; uniform vec3 uRim; uniform vec3 uSelC;
void main() {
  if (vZ > uCut) discard; // bez głowy
  float ln = length(vN);
  vec3 n = ln > 1e-4 ? vN / ln : vec3(0.0, 0.0, 1.0);
  if (n.z < 0.0) n = -n; // strona od widza (wnętrze, zawinięty trójkąt) — oświetlona jak przód
  vec3 L = normalize(vec3(-0.45, 0.6, 0.66));
  // v1.7: miękkie światło (półlambert, jaśniejszy cień) — mniej ostrych bruzd i bez ciemnych kropek
  float h = dot(n, L) * 0.5 + 0.5;
  float key = h * h;
  float fill = max(dot(n, normalize(vec3(0.75, 0.05, 0.5))), 0.0) * 0.2;
  float amb = mix(0.34, 0.42, n.y * 0.5 + 0.5);
  float edge = pow(1.0 - max(n.z, 0.0), 2.0);
  float sp = pow(max(dot(n, normalize(L + vec3(0.0, 0.0, 1.0))), 0.0), 16.0) * 0.05;
  vec3 c = vC;
  if (vS > 0.5) c = mix(c, uSelC, 0.35 + 0.15 * uPulse);
  vec3 col = c * (amb + 0.62 * key + fill) * (1.0 - 0.12 * edge) + vec3(sp) + uRim * edge;
  gl_FragColor = vec4(col, 1.0);
}`;
  // Dotyk: numer partii nie może się „rozmywać” między wierzchołkami (np. ścięgno 16 i mięsień 0 dawały w środku
  // trójkąta 8 = najszersze). v1.7: każdy wierzchołek niesie „głos” na swoją partię (0 = brak), piksel bierze
  // partię najbliższego wierzchołka — bez wartości pośrednich.
  const PVS = `attribute vec3 aP; attribute float aG; uniform mat4 uMVP; uniform vec3 uLo; uniform float uSc;
varying vec4 vA; varying vec4 vB; varying vec4 vC; varying vec4 vD; varying float vZ;
void main() {
  float g = (aG > 0.5 && aG < 15.5) ? aG : 0.0;
  vA = vec4(equal(vec4(g), vec4(0.0, 1.0, 2.0, 3.0))); vB = vec4(equal(vec4(g), vec4(4.0, 5.0, 6.0, 7.0)));
  vC = vec4(equal(vec4(g), vec4(8.0, 9.0, 10.0, 11.0))); vD = vec4(equal(vec4(g), vec4(12.0, 13.0, 14.0, 15.0)));
  vec3 p = uLo + aP * uSc; vZ = p.z; gl_Position = uMVP * vec4(p, 1.0);
}`;
  const PFS = `precision mediump float; varying vec4 vA; varying vec4 vB; varying vec4 vC; varying vec4 vD; varying float vZ; uniform float uCut;
#define T(v, i) if (v > best) { best = v; id = i; }
void main() {
  if (vZ > uCut) discard;
  float best = vA.x, id = 0.0;
  T(vA.y, 1.0) T(vA.z, 2.0) T(vA.w, 3.0) T(vB.x, 4.0) T(vB.y, 5.0) T(vB.z, 6.0) T(vB.w, 7.0)
  T(vC.x, 8.0) T(vC.y, 9.0) T(vC.z, 10.0) T(vC.w, 11.0) T(vD.x, 12.0) T(vD.y, 13.0) T(vD.z, 14.0) T(vD.w, 15.0)
  gl_FragColor = vec4(id / 15.0, 0.0, 0.0, 1.0);
}`;

  // ---------- Stan ----------
  let canvas = null, gl = null, prog = null, pprog = null, U = {}, PU = {}, state = null;
  let model = null, loading = null, failed = false, slotEl = null, infoEl = null, tipEl = null, msgEl = null, lastRs = {};
  let yaw = 0, pitch = 0, zoom = 1, panX = 0, panY = 0, sel = -1, pulse = 0, introDone = false;
  const cols = new Float32Array(NG * 3);

  function shader(type, src) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    return s;
  }
  function program(vs, fs, uniforms, store) {
    const p = gl.createProgram();
    gl.attachShader(p, shader(gl.VERTEX_SHADER, vs));
    gl.attachShader(p, shader(gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    for (const u of uniforms) store[u] = gl.getUniformLocation(p, u);
    return p;
  }
  function init() {
    if (state !== null) return state;
    state = false;
    try {
      canvas = document.createElement('canvas');
      canvas.className = 'b3-canvas';
      const opt = { antialias: true, alpha: true };
      gl = canvas.getContext('webgl2', opt) || canvas.getContext('webgl', opt);
      if (!gl) return false;
      const gl2 = typeof WebGL2RenderingContext !== 'undefined' && gl instanceof WebGL2RenderingContext;
      if (!gl2 && !gl.getExtension('OES_element_index_uint')) return false;
      prog = program(VS, FS, ['uMVP', 'uNR', 'uLo', 'uSc', 'uCol', 'uSel', 'uPulse', 'uCut', 'uRim', 'uSelC'], U);
      pprog = program(PVS, PFS, ['uMVP', 'uLo', 'uSc', 'uCut'], PU);
      gl.enable(gl.DEPTH_TEST);
      bindEvents();
      canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); state = false; });
      state = true;
    } catch (err) {
      console.warn('Siłka 3D:', err);
      state = false;
    }
    return state;
  }

  // ---------- Model z pliku body.bin ----------
  // Układ GGB2: 'GGB2', nV, nT, liczba siatek (uint32), lo[3], skala (float32); tabela siatek (początek, wierzchołki,
  // trójkąty — uint32 ×3); pozycje uint16×3; partie uint8; (wyrównanie do 2); indeksy uint16 liczone od początku siatki.
  function parse(buf) {
    const dv = new DataView(buf);
    if (String.fromCharCode(dv.getUint8(0), dv.getUint8(1), dv.getUint8(2), dv.getUint8(3)) !== 'GGB2') throw new Error('zły plik');
    const nV = dv.getUint32(4, true), nT = dv.getUint32(8, true), nM = dv.getUint32(12, true);
    const lo = [dv.getFloat32(16, true), dv.getFloat32(20, true), dv.getFloat32(24, true)], sc = dv.getFloat32(28, true);
    let off = 32;
    const meshes = [];
    for (let i = 0; i < nM; i++, off += 12) meshes.push([dv.getUint32(off, true), dv.getUint32(off + 8, true)]);
    const P = new Uint16Array(buf.slice(off, off + nV * 6)); off += nV * 6;
    const G = new Uint8Array(buf, off, nV); off += nV; off += off & 1;
    const L = new Uint16Array(buf.slice(off, off + nT * 6));
    const I = new Uint32Array(nT * 3);
    let k = 0;
    for (const [base, tris] of meshes) for (let e = k + tris * 3; k < e; k++) I[k] = L[k] + base;
    // Normalne z trójkątów (gładkie w obrębie każdego mięśnia/kości — w pliku wierzchołki się nie współdzielą).
    const acc = new Float32Array(nV * 3);
    for (let t = 0; t < I.length; t += 3) {
      const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3;
      const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2];
      const vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2];
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      acc[a] += nx; acc[a + 1] += ny; acc[a + 2] += nz;
      acc[b] += nx; acc[b + 1] += ny; acc[b + 2] += nz;
      acc[c] += nx; acc[c + 1] += ny; acc[c + 2] += nz;
    }
    const N = new Int8Array(nV * 4);
    for (let v = 0; v < nV; v++) {
      const x = acc[v * 3], y = acc[v * 3 + 1], z = acc[v * 3 + 2], l = Math.hypot(x, y, z) || 1;
      N[v * 4] = Math.round(x / l * 127); N[v * 4 + 1] = Math.round(y / l * 127); N[v * 4 + 2] = Math.round(z / l * 127);
    }
    // Środek ciała i wysokość — do kadrowania (bez głowy: góra = cięcie CUT).
    let zMin = 65535, zMax = 0;
    for (let v = 2; v < P.length; v += 3) { if (P[v] < zMin) zMin = P[v]; if (P[v] > zMax) zMax = P[v]; }
    const z0 = lo[2] + zMin * sc, z1 = Math.min(lo[2] + zMax * sc, CUT);
    return { nT, P, G, N, I, lo, sc, center: [0, -105, (z0 + z1) / 2], height: z1 - z0 };
  }
  function upload(m) {
    const buf = (data, target = gl.ARRAY_BUFFER) => { const b = gl.createBuffer(); gl.bindBuffer(target, b); gl.bufferData(target, data, gl.STATIC_DRAW); return b; };
    m.bP = buf(m.P); m.bN = buf(m.N); m.bG = buf(m.G); m.bI = buf(m.I, gl.ELEMENT_ARRAY_BUFFER);
    m.P = m.N = m.G = m.I = null; // dane siedzą już w karcie graficznej
  }
  function attrib(p, name, b, size, type, norm, stride) {
    const l = gl.getAttribLocation(p, name);
    if (l < 0) return;
    gl.bindBuffer(gl.ARRAY_BUFFER, b);
    gl.enableVertexAttribArray(l);
    gl.vertexAttribPointer(l, size, type, norm, stride, 0);
  }
  function load() {
    if (loading) return loading;
    showMsg('Wczytuję sylwetkę…');
    loading = fetch(URL_BIN)
      .then((r) => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.arrayBuffer(); })
      .then((buf) => { model = parse(buf); upload(model); showMsg(''); draw(); })
      .catch((err) => {
        console.warn('Siłka 3D — model:', err);
        failed = true;
        if (slotEl && typeof bodyMap === 'function') slotEl.outerHTML = `<div class="b3-flat">${bodyMap(lastRs)}</div>`;
      });
    return loading;
  }
  function showMsg(t) {
    if (!slotEl) return;
    if (!msgEl) { msgEl = document.createElement('div'); msgEl.className = 'b3-msg'; }
    msgEl.textContent = t;
    if (t) slotEl.appendChild(msgEl); else msgEl.remove();
  }

  // ---------- Rysowanie ----------
  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.round(canvas.clientWidth * dpr), h = Math.round(canvas.clientHeight * dpr);
    if (w && h && (canvas.width !== w || canvas.height !== h)) { canvas.width = w; canvas.height = h; }
  }
  // Model (mm; x = prawo-lewo, y = tył(+)/przód(−), z = góra) → widok: obrót, kadr, przybliżenie, przesunięcie.
  function matrices() {
    const m = model, half = m.height / 2 * 1.07, dist = half / Math.tan(FOV / 2);
    const c = m.center;
    const toWorld = new Float32Array([1, 0, 0, 0, 0, 0, -1, 0, 0, 1, 0, 0, -c[0], -c[2], c[1], 1]); // x→X, z→Y, −y→Z
    const R = mul(rotX(pitch), rotY(yaw));
    const view = mul(R, toWorld);
    view[14] -= dist;
    const asp = canvas.width / canvas.height;
    const P = persp(FOV, asp, Math.max(50, dist - 1100), dist + 1100);
    const Z = new Float32Array([zoom, 0, 0, 0, 0, zoom, 0, 0, 0, 0, 1, 0, panX, panY, 0, 1]);
    // Z działa na współrzędnych po rzutowaniu: x' = zoom·x + pan·w
    const ZP = mul(Z, P);
    const rw = mul(R, toWorld);
    const NR = new Float32Array([rw[0], rw[1], rw[2], rw[4], rw[5], rw[6], rw[8], rw[9], rw[10]]);
    return { mvp: mul(ZP, view), NR };
  }
  function draw() {
    if (!state || !model || !canvas.isConnected) return;
    // Bez przybliżenia pionowy ruch palca przewija stronę; po przybliżeniu cały dotyk należy do sylwetki.
    const ta = zoom > 1.01 ? 'none' : 'pan-y';
    if (canvas.style.touchAction !== ta) canvas.style.touchAction = ta;
    resize();
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    const { mvp, NR } = matrices();
    gl.useProgram(prog);
    attrib(prog, 'aP', model.bP, 3, gl.UNSIGNED_SHORT, false, 6);
    attrib(prog, 'aN', model.bN, 3, gl.BYTE, true, 4);
    attrib(prog, 'aG', model.bG, 1, gl.UNSIGNED_BYTE, false, 1);
    gl.uniformMatrix4fv(U.uMVP, false, mvp);
    gl.uniformMatrix3fv(U.uNR, false, NR);
    gl.uniform3fv(U.uLo, model.lo);
    gl.uniform1f(U.uSc, model.sc);
    gl.uniform3fv(U.uCol, cols);
    gl.uniform1f(U.uSel, sel);
    gl.uniform1f(U.uPulse, pulse);
    gl.uniform1f(U.uCut, CUT);
    gl.uniform3fv(U.uRim, TH.rim);
    gl.uniform3fv(U.uSelC, TH.sel);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, model.bI);
    gl.drawElements(gl.TRIANGLES, model.nT * 3, gl.UNSIGNED_INT, 0);
  }
  function setColors(rs) {
    lastRs = rs || {};
    const mix = (a, b, k) => a.map((v, i) => v + (b[i] - v) * k);
    cols.set(TH.base, 0);
    GROUPS.forEach((g, i) => {
      const st = (lastRs[g] || { st: 'green' }).st;
      const hex = (st === 'green' && TH.ready) || ST[st].color, rgb = [1, 3, 5].map((j) => parseInt(hex.slice(j, j + 2), 16) / 255);
      cols.set(mix(TH.base, rgb, TH.tint[st] || 0), (i + 1) * 3);
    });
    cols.set(TH.bone, BONE * 3);
    cols.set(TH.base, SKIN * 3);
  }

  // v2.2.0 (Greg): kolory regeneracji przechodzą płynnie od stanu sprzed doby do dziś (1,2 s);
  // partia, która dziś się zmęczyła (gorszy stan niż wczoraj), raz jaśnieje.
  const RANK = { green: 0, orange: 1, red: 2 };
  let colT = null;
  function fadeFrom(from, rs) {
    const to = Float32Array.from(cols);
    setColors(from);
    const a = Float32Array.from(cols);
    setColors(rs);
    const hot = GROUPS.map((g) => RANK[(rs[g] || { st: 'green' }).st] > RANK[(from[g] || { st: 'green' }).st]);
    if (GROUPS.every((g, i) => !hot[i] && a.slice((i + 1) * 3, (i + 2) * 3).every((v, k) => Math.abs(v - to[(i + 1) * 3 + k]) < 1e-3))) return;
    const t0 = performance.now() + 350, D = 1200;
    if (colT) cancelAnimationFrame(colT);
    const step = (now) => {
      const k = Math.min(1, Math.max(0, (now - t0) / D)), e = k < .5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2;
      for (let i = 0; i < cols.length; i++) cols[i] = a[i] + (to[i] - a[i]) * e;
      const glow = Math.sin(Math.PI * Math.min(1, Math.max(0, (now - t0 - D * .7) / 700))) * .22; // jedno pulsowanie po przejściu
      if (glow > 0) GROUPS.forEach((g, i) => { if (hot[i]) for (let c = 0; c < 3; c++) { const j = (i + 1) * 3 + c; cols[j] += (1 - cols[j]) * glow; } });
      draw();
      if (now < t0 + D + 700 && canvas.isConnected) colT = requestAnimationFrame(step); else { colT = null; cols.set(to); draw(); }
    };
    colT = requestAnimationFrame(step);
  }

  // ---------- Wybór partii (osobny obraz z numerami partii, odczyt piksela) ----------
  let fbo = null, fboW = 0, fboH = 0, rbC = null, rbD = null;
  function pick(clientX, clientY) {
    if (!model) return -1;
    resize();
    const w = canvas.width, h = canvas.height;
    if (!fbo || fboW !== w || fboH !== h) {
      if (fbo) { gl.deleteFramebuffer(fbo); gl.deleteRenderbuffer(rbC); gl.deleteRenderbuffer(rbD); }
      fbo = gl.createFramebuffer(); rbC = gl.createRenderbuffer(); rbD = gl.createRenderbuffer();
      gl.bindRenderbuffer(gl.RENDERBUFFER, rbC); gl.renderbufferStorage(gl.RENDERBUFFER, gl.RGBA4, w, h);
      gl.bindRenderbuffer(gl.RENDERBUFFER, rbD); gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16, w, h);
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, rbC);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, rbD);
      fboW = w; fboH = h;
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.viewport(0, 0, w, h);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.useProgram(pprog);
    attrib(pprog, 'aP', model.bP, 3, gl.UNSIGNED_SHORT, false, 6);
    attrib(pprog, 'aG', model.bG, 1, gl.UNSIGNED_BYTE, false, 1);
    gl.uniformMatrix4fv(PU.uMVP, false, matrices().mvp);
    gl.uniform3fv(PU.uLo, model.lo);
    gl.uniform1f(PU.uSc, model.sc);
    gl.uniform1f(PU.uCut, CUT);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, model.bI);
    gl.drawElements(gl.TRIANGLES, model.nT * 3, gl.UNSIGNED_INT, 0);
    // Okienko wokół palca — trafienie w kość albo szczelinę bierze najbliższą partię (do ok. 14 pt).
    const rect = canvas.getBoundingClientRect(), k = w / rect.width;
    const px = Math.round((clientX - rect.left) * k), py = Math.round(h - (clientY - rect.top) * k);
    const r = Math.round(14 * k), x0 = Math.max(0, px - r), y0 = Math.max(0, py - r);
    const ww = Math.min(w, px + r + 1) - x0, hh = Math.min(h, py + r + 1) - y0;
    let g = -1;
    if (ww > 0 && hh > 0) {
      const buf = new Uint8Array(ww * hh * 4);
      gl.readPixels(x0, y0, ww, hh, gl.RGBA, gl.UNSIGNED_BYTE, buf);
      let best = Infinity;
      for (let y = 0; y < hh; y++) for (let x = 0; x < ww; x++) {
        const v = Math.round(buf[(y * ww + x) * 4] / 17); // numer partii zapisany jako n/15 (działa też przy 4 bitach na kanał)
        if (v < 1 || v > 15) continue;
        const d = (x0 + x - px) ** 2 + (y0 + y - py) ** 2;
        if (d < best) { best = d; g = v; }
      }
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    draw();
    return g;
  }

  // ---------- Partia pod sylwetką (v1.5: stały wiersz zamiast dymku na modelu — nic nie zasłania ciała) ----------
  const HINT = '<span class="b3-hint">Dotknij mięśnia, żeby zobaczyć jego stan</span>';
  function showTip(g) {
    if (!infoEl) return;
    if (!tipEl) {
      tipEl = document.createElement('button');
      tipEl.className = 'b3-tip';
      tipEl.addEventListener('click', () => { const name = tipEl.dataset.g; if (typeof setFly === 'function') setFly(tipEl); hideTip(); ACTIONS.group({ g: name }); });
    }
    const name = GROUPS[g - 1], st = (lastRs[name] || { st: 'green' }).st;
    tipEl.dataset.g = name;
    const ms = typeof groupMeasHtml === 'function' ? groupMeasHtml(name) : ''; // v2.0.19: obwód partii
    tipEl.classList.toggle('has-ms', !!ms);
    tipEl.innerHTML = `<span class="b3-dot" style="background:${ST[st].color}"></span><span class="b3-tx"><b>${esc(name)}</b><span>${ST[st].label}</span></span>${ms}${CHEV}`;
    tipEl.setAttribute('aria-label', `${name}: ${ST[st].label}. Pokaż ćwiczenia i rekordy`);
    infoEl.replaceChildren(tipEl);
  }
  function hideTip() {
    if (infoEl && tipEl && tipEl.parentNode === infoEl) infoEl.innerHTML = HINT;
    if (sel !== -1) { sel = -1; draw(); }
  }
  function select(g, x, y) {
    if (g < 1) { hideTip(); return; }
    sel = g;
    showTip(g);
    const t0 = performance.now();
    const blink = (t) => { const k = (t - t0) / 450; pulse = k < 1 ? Math.sin(k * Math.PI) : 0; draw(); if (k < 1) requestAnimationFrame(blink); };
    requestAnimationFrame(blink);
  }

  // ---------- Dotyk: obrót, przybliżanie, przesuwanie ----------
  const ptrs = new Map();
  let gest = null, vel = 0, raf = 0, tween = null, lastT = 0, lastTap = 0;
  function kick() { if (!raf) raf = requestAnimationFrame(step); }
  function step(t) {
    raf = 0;
    const dt = lastT ? Math.min(50, t - lastT) : 16;
    lastT = t;
    let more = false;
    if (tween) {
      const k = Math.min(1, (t - tween.t0) / tween.dur), e = 1 - (1 - k) ** 3;
      for (const key of Object.keys(tween.to)) set(key, tween.from[key] + (tween.to[key] - tween.from[key]) * e);
      if (k < 1) more = true; else tween = null;
    } else if (!ptrs.size && Math.abs(vel) > 0.00004) {
      yaw += vel * dt; vel *= Math.pow(0.93, dt / 16); more = true;
    }
    draw();
    if (more) raf = requestAnimationFrame(step); else lastT = 0;
  }
  function set(key, v) { if (key === 'yaw') yaw = v; else if (key === 'pitch') pitch = v; else if (key === 'zoom') zoom = v; else if (key === 'panX') panX = v; else panY = v; }
  function animate(to, dur = 550, raw = false) {
    if (to.yaw !== undefined && !raw) {
      let d = (to.yaw - yaw) % (2 * Math.PI);
      if (d > Math.PI) d -= 2 * Math.PI;
      if (d < -Math.PI) d += 2 * Math.PI;
      to.yaw = yaw + d;
    }
    vel = 0;
    tween = { from: { yaw, pitch, zoom, panX, panY }, to, t0: performance.now(), dur };
    kick();
  }
  function clampPan() {
    const lim = Math.max(0, zoom - 0.6) + 0.15;
    panX = Math.max(-lim, Math.min(lim, panX));
    panY = Math.max(-lim, Math.min(lim, panY));
  }
  // Przybliżenie wokół punktu ekranu (sx, sy w układzie −1…1): punkt pod palcami zostaje na miejscu.
  function zoomAt(f, sx, sy) {
    const z2 = Math.max(1, Math.min(ZOOM_MAX, zoom * f));
    const qx = (sx - panX) / zoom, qy = (sy - panY) / zoom;
    zoom = z2; panX = sx - z2 * qx; panY = sy - z2 * qy;
    if (zoom === 1) { panX *= 0.5; panY *= 0.5; }
    clampPan();
  }
  function ndc(x, y) {
    const r = canvas.getBoundingClientRect();
    return [(x - r.left) / r.width * 2 - 1, 1 - (y - r.top) / r.height * 2];
  }
  function two() {
    const [a, b] = [...ptrs.values()];
    return { cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2, d: Math.hypot(a.x - b.x, a.y - b.y) || 1 };
  }
  function bindEvents() {
    canvas.addEventListener('pointerdown', (e) => {
      ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
      try { canvas.setPointerCapture(e.pointerId); } catch (_) { /* działa też bez */ }
      vel = 0; tween = null;
      if (ptrs.size === 1) gest = { kind: 'one', x0: e.clientX, y0: e.clientY, t0: performance.now(), moved: false, yaw0: yaw, pitch0: pitch, lx: e.clientX, lt: performance.now() };
      else if (ptrs.size === 2) { gest = { kind: 'two', ...two(), moved: true }; hideTip(); }
    });
    canvas.addEventListener('pointermove', (e) => {
      const p = ptrs.get(e.pointerId);
      if (!p || !gest) return;
      p.x = e.clientX; p.y = e.clientY;
      if (gest.kind === 'one' && ptrs.size === 1) {
        const dx = e.clientX - gest.x0, dy = e.clientY - gest.y0;
        if (!gest.moved && Math.hypot(dx, dy) > 7) { gest.moved = true; hideTip(); }
        if (!gest.moved) return;
        const now = performance.now(), slow = 1 / Math.sqrt(zoom);
        yaw = gest.yaw0 + dx * TURN * slow; // v1.7: tylko w poziomie
        if (zoom > 1.01) { // po przybliżeniu ruch w pionie przesuwa sylwetkę (np. z klatki na nogi)
          const r = canvas.getBoundingClientRect();
          panY -= (e.clientY - (gest.ly ?? gest.y0)) / r.height * 2;
          clampPan();
        }
        gest.ly = e.clientY;
        vel = (e.clientX - gest.lx) * TURN * slow / Math.max(8, now - gest.lt);
        gest.lx = e.clientX; gest.lt = now;
        kick();
      } else if (gest.kind === 'two' && ptrs.size === 2) {
        const t = two(), r = canvas.getBoundingClientRect();
        panX += (t.cx - gest.cx) / r.width * 2;
        panY -= (t.cy - gest.cy) / r.height * 2;
        const [sx, sy] = ndc(t.cx, t.cy);
        zoomAt(t.d / gest.d, sx, sy);
        Object.assign(gest, t);
        kick();
      }
    });
    const end = (e) => {
      if (!ptrs.has(e.pointerId)) return;
      ptrs.delete(e.pointerId);
      const g = gest;
      if (ptrs.size === 1) { // z dwóch palców na jeden: zacznij obrót od nowa, bez skoku
        const [q] = [...ptrs.values()];
        gest = { kind: 'one', x0: q.x, y0: q.y, t0: 0, moved: true, yaw0: yaw, pitch0: pitch, lx: q.x, lt: performance.now() };
        vel = 0;
        return;
      }
      if (ptrs.size) return;
      gest = null;
      if (!g || e.type === 'pointercancel') { vel = 0; return; }
      if (g.kind === 'one' && !g.moved && performance.now() - g.t0 < 600) {
        const now = performance.now();
        if (now - lastTap < 320 && zoom > 1.02) { lastTap = 0; hideTip(); animate({ zoom: 1, panX: 0, panY: 0 }, 400); return; }
        lastTap = now;
        select(pick(e.clientX, e.clientY), e.clientX, e.clientY);
      } else kick();
    };
    canvas.addEventListener('pointerup', end);
    canvas.addEventListener('pointercancel', end);
    // Mac: szczypanie gładzikiem = kółko z ctrlKey.
    canvas.addEventListener('wheel', (e) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      const [sx, sy] = ndc(e.clientX, e.clientY);
      zoomAt(Math.exp(-e.deltaY * 0.01), sx, sy);
      hideTip(); kick();
    }, { passive: false });
    window.addEventListener('resize', () => { hideTip(); draw(); });
  }

  return {
    ok: init,
    el: () => canvas, // v2.3.0: płótno pokazywane pod spodem przy przesuwaniu wstecz
    redraw: draw,
    // Wkłada (zawsze to samo) płótno w miejsce z widoku, wczytuje model przy pierwszym razie i rysuje z kolorami regeneracji.
    mount(slot, rs, from) {
      if (!slot || !init()) return false;
      slotEl = slot; infoEl = slot.parentNode ? slot.parentNode.querySelector('.b3-info') : null;
      if (colT && !from) { cancelAnimationFrame(colT); colT = null; }
      setColors(rs);
      if (from) fadeFrom(from, rs);
      if (failed) { slot.outerHTML = `<div class="b3-flat">${bodyMap(lastRs)}</div>`; return false; }
      slot.appendChild(canvas);
      sel = -1;
      const start = () => {
        if (!introDone) { introDone = true; yaw = -0.9; animate({ yaw: 0 }, 1100); } // krótki obrót na start = „to jest 3D”
        else draw();
      };
      if (model) start(); else load().then(() => { if (model) start(); });
      return true;
    },
    turn(target) {
      // v2.2.2 (Greg): przyciski zawsze obracają ciało w prawo (+90° na krok; v2.1.0–2.2.1 było w lewo):
      // Przód → Bok → Tył → Bok (drugi profil) → Przód. „Bok” bierze profil, do którego dojdzie obrót w prawo.
      const Q = Math.PI / 2, TAU = 2 * Math.PI;
      if (Math.abs(target - Q) < 1e-6) { const c = Math.cos(yaw); target = c > 0.05 ? Q : c < -0.05 ? -Q : Math.sin(yaw) > 0 ? Q : -Q; }
      let d = (target - yaw) % TAU;
      if (d < -1e-6) d += TAU;
      // Greg: z boku na Przód albo Tył — do najbliższego (−90° zamiast +270°); z przodu i z tyłu dalej w prawo.
      if (Math.abs(Math.cos(yaw)) <= 0.05 && Math.abs(Math.sin(target)) < 1e-6 && d > Math.PI + 1e-6) d -= TAU;
      if (Math.abs(d) < 1e-6) d = 0;
      hideTip(); animate({ yaw: yaw + d, pitch: 0 }, 450 + 200 * Math.abs(d) / Q, true);
    },
    groups: GROUPS,
    _debug: { theme: (k) => { TH = THEMES[k] || TH; setColors(lastRs); draw(); }, pick, select, state: () => ({ yaw, pitch, zoom, panX, panY }), cut: (z) => { CUT = z; draw(); }, view: (v) => { if ('yaw' in v) yaw = v.yaw; if ('pitch' in v) pitch = v.pitch; if ('zoom' in v) zoom = v.zoom; if ('panX' in v) panX = v.panX; if ('panY' in v) panY = v.panY; vel = 0; tween = null; draw(); } },
  };
})();
ACTIONS.b3turn = (d) => Body3D.turn(Number(d.y) * Math.PI / 180);
