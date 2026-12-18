// Route building: FIT/GPX points -> evenly spaced profile with smoothed grade.
function haversine(a, b) {
  const R = 6371008.8, r = Math.PI / 180;
  const dLat = (b.lat - a.lat) * r, dLon = (b.lon - a.lon) * r;
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
}

// Resample raw points to fixed STEP metres. Returns plain arrays (storable).
function resamplePoints(pts, STEP) {
  const p = pts.filter((x) => x.lat != null && x.lon != null && x.alt != null && isFinite(x.lat) && isFinite(x.alt));
  if (p.length < 2) throw new Error('Datoteka nima dovolj točk z GPS in višino.');
  const useDev = p.every((x) => x.dist != null);
  const d = new Array(p.length);
  d[0] = 0;
  for (let i = 1; i < p.length; i++) {
    const st = useDev ? p[i].dist - p[i - 1].dist : haversine(p[i - 1], p[i]);
    d[i] = d[i - 1] + Math.max(0, st);
  }
  const k = [0];
  for (let i = 1; i < p.length; i++) if (d[i] - d[k[k.length - 1]] >= 0.5) k.push(i);
  const D = k.map((i) => d[i]), P = k.map((i) => p[i]);
  const total = D[D.length - 1];
  if (total < 200) throw new Error('Pot je krajša od 200 m.');
  const n = Math.floor(total / STEP) + 1;
  const lat = [], lon = [], ele = [], time = [];
  let j = 0;
  for (let s = 0; s < n; s++) {
    const x = s * STEP;
    while (j < D.length - 2 && D[j + 1] < x) j++;
    const span = D[j + 1] - D[j] || 1, f = Math.min(1, Math.max(0, (x - D[j]) / span));
    const a = P[j], b = P[j + 1];
    lat.push(+(a.lat + (b.lat - a.lat) * f).toFixed(6));
    lon.push(+(a.lon + (b.lon - a.lon) * f).toFixed(6));
    ele.push(+(a.alt + (b.alt - a.alt) * f).toFixed(1));
    time.push(a.t != null && b.t != null ? Math.round(a.t + (b.t - a.t) * f) : null);
  }
  return { step: STEP, lat, lon, ele, time };
}

// Smooth elevation and compute grades. s = output of resamplePoints.
// lvl: 0 = malo (mediana 50 m + povprečje 30 m), 1 = srednje (70 m + 60 m), 2 = močno (2 × 80 m)
function finishRoute(s, lvl) {
  const STEP = s.step, n = s.ele.length;
  if (lvl == null || lvl > 2) lvl = 0;
  // 1) odstrani nemogoče skoke višine (več kot 25 % na 10 m)
  const raw = new Float64Array(n); raw[0] = s.ele[0];
  for (let i = 1; i < n; i++) { const dz = s.ele[i] - s.ele[i - 1], lim = 0.25 * STEP; raw[i] = raw[i - 1] + Math.max(-lim, Math.min(lim, dz)); }
  const med = (src, k) => { const o = new Float64Array(n), h = k >> 1, w = []; for (let i = 0; i < n; i++) { w.length = 0; for (let j = Math.max(0, i - h); j <= Math.min(n - 1, i + h); j++) w.push(src[j]); w.sort((x, y) => x - y); o[i] = w[w.length >> 1]; } return o; };
  const ma = (src, WIN) => {
    const half = Math.max(1, Math.round(WIN / STEP / 2)), out = new Float64Array(n);
    let sum = 0, lo = 0, hi = -1;
    for (let i = 0; i < n; i++) {
      const L = Math.max(0, i - half), H = Math.min(n - 1, i + half);
      while (hi < H) sum += src[++hi];
      while (lo < L) sum -= src[lo++];
      out[i] = sum / (hi - lo + 1);
    }
    return out;
  };
  const ele = lvl === 2 ? ma(ma(raw, 80), 80) : lvl === 1 ? ma(med(raw, 7), 60) : ma(med(raw, 5), 30);
  const grade = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1);
    grade[i] = b > a ? Math.max(-0.25, Math.min(0.25, (ele[b] - ele[a]) / ((b - a) * STEP))) : 0;
  }
  let up = 0, down = 0, maxG = 0, minE = Infinity, maxE = -Infinity;
  for (let i = 0; i < n; i++) {
    if (i) { const dz = ele[i] - ele[i - 1]; if (dz > 0) up += dz; else down -= dz; }
    minE = Math.min(minE, ele[i]); maxE = Math.max(maxE, ele[i]);
  }
  const w = Math.max(1, Math.round(100 / STEP));
  for (let i = w; i < n; i++) maxG = Math.max(maxG, (ele[i] - ele[i - w]) / (w * STEP));
  return { step: STEP, n, length: (n - 1) * STEP, lat: s.lat, lon: s.lon, ele, grade, time: s.time, ascent: up, descent: down, maxGrade: maxG, minEle: minE, maxEle: maxE };
}

function buildRoute(pts, opts = {}) { return finishRoute(resamplePoints(pts, opts.step || 10), opts.lvl != null ? opts.lvl : 2); }
function reverseSamples(s) { return { step: s.step, lat: s.lat.slice().reverse(), lon: s.lon.slice().reverse(), ele: s.ele.slice().reverse(), time: [] }; }

function routeAt(r, x) {
  const f = Math.max(0, Math.min(r.n - 1.000001, x / r.step));
  const i = Math.floor(f), t = f - i;
  return {
    ele: r.ele[i] + (r.ele[i + 1] - r.ele[i]) * t,
    grade: r.grade[i] + (r.grade[i + 1] - r.grade[i]) * t,
    lat: r.lat[i] + (r.lat[i + 1] - r.lat[i]) * t,
    lon: r.lon[i] + (r.lon[i + 1] - r.lon[i]) * t
  };
}

function parseGPX(text) {
  const doc = new DOMParser().parseFromString(text.replace(/^\uFEFF/, ''), 'application/xml');
  if (doc.getElementsByTagName('parsererror').length) throw new Error('GPX datoteka je poškodovana ali ni v obliki XML.');
  const tags = (el, name) => [...el.getElementsByTagNameNS('*', name)];
  let list = tags(doc, 'trkpt');
  if (!list.length) list = tags(doc, 'rtept');
  if (!list.length) throw new Error('V GPX datoteki ni točk poti (trkpt ali rtept).');
  return list.map((n) => {
    const e = tags(n, 'ele')[0], t = tags(n, 'time')[0];
    const alt = e && e.textContent.trim() !== '' ? parseFloat(e.textContent) : null;
    return { lat: parseFloat(n.getAttribute('lat')), lon: parseFloat(n.getAttribute('lon')), alt: isFinite(alt) ? alt : null, t: t ? Date.parse(t.textContent) / 1000 : null };
  });
}

// Cycling physics: returns new speed after dt seconds.
function stepSpeed(v, P, grade, mass, dt, rho) {
  const CdA = 0.32, Crr = 0.004, eta = 0.97, g = 9.81;
  const th = Math.atan(grade);
  const Fres = mass * g * (Crr * Math.cos(th) + Math.sin(th)) + 0.5 * (rho || 1.2) * CdA * v * Math.abs(v);
  const Fprop = (P * eta) / Math.max(v, 1.0);
  const a = (Fprop - Fres) / (mass + 1.2);
  let nv = v + a * dt;
  if (nv < 0) nv = 0;
  return nv;
}

if (typeof module !== 'undefined') module.exports = { buildRoute, resamplePoints, finishRoute, reverseSamples, routeAt, haversine, stepSpeed };
