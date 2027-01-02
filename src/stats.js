/* ================= STATISTIKA v2: forma, starost, priporočila, napredek, kakovost, poti ================= */
const DAY = 86400000;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const dayKey = (t) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };
const nextDay = (t) => dayKey(t + DAY + 7200000); // pravilno tudi ob prehodu na poletni/zimski čas
const addDays = (t, n) => dayKey(t + n * DAY + 7200000 * Math.sign(n || 1));
const sgn = (v, d = 0) => (v > 0 ? '+' : v < 0 ? '−' : '') + fmt(Math.abs(v), d);
const MES = ['januar', 'februar', 'marec', 'april', 'maj', 'junij', 'julij', 'avgust', 'september', 'oktober', 'november', 'december'];
const MES3 = ['jan', 'feb', 'mar', 'apr', 'maj', 'jun', 'jul', 'avg', 'sep', 'okt', 'nov', 'dec'];
const profOf = (pid) => S.profiles.find((q) => q.id === pid) || prof();

/* ---------- starost ---------- */
// Utrujenost (ATL) se pri starejših kolesarjih računa iz daljšega obdobja, ker regeneracija traja dlje.
const ageTc = (age) => 7 + clamp(Math.round((age - 30) / 8), 0, 3);
// Meja, pod katero je kolesar preobremenjen: pri starejših prej.
const ageThr = (age) => -30 + clamp(Math.floor((age - 35) / 2), 0, 10);
// Zgornja meja priporočene tedenske obremenitve glede na kondicijo
const ageUp = (age) => 1.35 - clamp(age - 30, 0, 30) * 0.005;

/* ---------- telo: teža in jutranji utrip ---------- */
const BK = (pid) => 'body.' + pid;
function body(pid) { const b = LS.get(BK(pid), null) || {}; b.w = b.w || []; b.r = b.r || []; return b; }
function saveBody(pid, b) { LS.set(BK(pid), b); rPut('kv/' + BK(pid), b, { ls: BK(pid) }); }
function addBody(pid, k, v, t = Date.now()) {
  const b = body(pid), d = dayKey(t);
  b[k] = b[k].filter((q) => dayKey(q[0]) !== d); b[k].push([t, v]); b[k].sort((x, y) => x[0] - y[0]);
  saveBody(pid, b);
}
function median(a) { if (!a.length) return null; const s = a.slice().sort((x, y) => x - y); return s[s.length >> 1]; }
// običajni jutranji utrip: mediana zadnjih 30 dni brez zadnjih 3 vpisov
function rhrState(pid) {
  const r = body(pid).r, now = Date.now();
  if (!r.length) return { n: 0 };
  const last = r[r.length - 1], base = median(r.filter((q) => q[0] > now - 33 * DAY).slice(0, -3).map((q) => q[1]));
  let up = 0;
  if (base != null && r.length >= 8) for (let i = r.length - 1; i >= 0 && now - r[i][0] < 6 * DAY; i--) { if (r[i][1] > base + 3) up++; else break; }
  return { n: r.length, last, base, up, warn: up >= 2 && now - last[0] < 2 * DAY };
}
const restHr = (pid) => { const st = rhrState(pid); return st.base || (st.last ? st.last[1] : 60); };

/* ---------- dodatni podatki vožnje (izračunani iz posnetka) ---------- */
// hrTSS: obremenitev iz srčnega utripa, kadar ni merilca moči. Ura na pražnem utripu = 100.
function hrTss(H, step, p, x) {
  if (hlt(p).beta) return null; // zdravila znižajo utrip: obremenitev iz utripa bi bila prenizka
  const hs = H.filter((h) => h > 0); if (hs.length * step < 300) return null;
  const lthr = p.lthr || Math.round(0.89 * (x.hrmax || hrMax(p))), rest = restHr(p.id);
  let s = 0; for (const h of H) if (h > 0) { const f = clamp((h - rest) / (lthr - rest), 0, 1.25); s += f * f; }
  return s * step / 3600 * 100;
}
function gradeArr(s, n) {
  const g = new Float32Array(n); let j = 0;
  for (let i = 0; i < n; i++) {
    if (j < i) j = i;
    while (j < n - 1 && s.d[j] - s.d[i] < 60) j++;
    const dd = s.d[j] - s.d[i]; g[i] = dd > 20 ? (s.ele[j] - s.ele[i]) / 10 / dd : 0;
  }
  return g;
}
function rideExtras(x, p) {
  const s = x.s; x.v2 = 1;
  if (!s || !s.p || s.p.length < 30) return x;
  const n = s.p.length, step = x.time / n;
  const hasP = (x.avgP || 0) >= 5;
  if (!hasP) {
    const t = hrTss(s.hr, step, p, x);
    Object.assign(x, { tss: t, tssSrc: t != null ? 'hr' : null, np: null, ifac: null, pz: null, best: {}, curve: {} });
  } else x.tssSrc = 'p';
  // kadenca
  const g = gradeArr(s, n), cadH = new Array(18).fill(0); let cu = 0, nu = 0, cf = 0, nf = 0;
  for (let i = 0; i < n; i++) { const c = s.cad[i]; if (!(c > 20)) continue; cadH[clamp(Math.floor((c - 40) / 5), 0, 17)] += step; if (g[i] > 0.03) { cu += c; nu++; } else if (Math.abs(g[i]) < 0.01) { cf += c; nf++; } }
  if (cadH.some((v) => v)) { x.cadH = cadH.map(Math.round); x.cadUp = nu * step > 60 ? cu / nu : null; x.cadFlat = nf * step > 60 ? cf / nf : null; }
  // aerobni razkorak: enakomerna vožnja vsaj 40 min z močjo in utripom, brez prvih 10 min
  x.dec = null;
  const hrOk = s.hr.filter((h) => h > 0).length > n * 0.9;
  let steady = false;
  if (hasP && hrOk && x.time >= 2400 && (x.np || 0) / (x.avgP || 1) <= 1.06) {
    // enakomernost: 1-minutna povprečja moči se ne smejo preveč razlikovati (brez intervalov)
    const k = Math.max(1, Math.round(60 / step)), mm = []; for (let i = Math.floor(600 / step); i + k <= n; i += k) { let u = 0; for (let j = i; j < i + k; j++) u += s.p[j]; mm.push(u / k); }
    const mu = mm.reduce((u, v) => u + v, 0) / mm.length, sd = Math.sqrt(mm.reduce((u, v) => u + (v - mu) ** 2, 0) / mm.length);
    steady = mu > 0 && sd / mu < 0.12;
  }
  if (steady) {
    const a = Math.floor(600 / step), m = a + Math.floor((n - a) / 2);
    const rat = (i0, i1) => { let sp = 0, sh = 0; for (let i = i0; i < i1; i++) if (s.hr[i] > 0) { sp += s.p[i]; sh += s.hr[i]; } return sh ? sp / sh : 0; };
    const r1 = rat(a, m), r2 = rat(m, n);
    if (r1 > 0 && r2 > 0) { x.dec = Math.round((r1 - r2) / r1 * 1000) / 10; x.decR = [Math.round(r1 * 100) / 100, Math.round(r2 * 100) / 100]; }
  }
  // ravnovesje v zadnji četrtini (utrujenost)
  if (s.bal) { const q = s.bal.slice(Math.floor(n * 0.75)).filter((v) => v >= 0); if (q.length > 60) x.balL4 = q.reduce((u, v) => u + v, 0) / q.length; }
  return x;
}
// starejše vožnje enkrat dopolni (v ozadju)
async function upgradeRides() {
  if (upgradeRides.on) return; upgradeRides.on = true;
  let n = 0;
  for (const x of S.rides.slice()) {
    if (x.v2) continue;
    await ensureFull(x);
    if (x.s && x.s.p) { rideExtras(x, profOf(x.pid)); delete x._c; await dbPut('rides', x); n++; } else x.v2 = 1;
    await new Promise((r) => setTimeout(r, 30));
  }
  upgradeRides.on = false;
  if (n && !$('archive').classList.contains('hidden')) renderArchive();
}

/* ---------- forma ---------- */
function formSeries(all, p, days) {
  const tc = ageTc(p.age), daily = new Map(), today = dayKey(Date.now());
  for (const x of all) if (x.tss) { const k = dayKey(x.date); daily.set(k, (daily.get(k) || 0) + x.tss); }
  const first = all.length ? dayKey(Math.min(...all.map((x) => x.date))) : today;
  let ctl = 0, atl = 0; const out = [];
  for (let t = Math.min(first, addDays(today, -days)); t <= today; t = nextDay(t)) {
    const v = daily.get(t) || 0; ctl += (v - ctl) / 42; atl += (v - atl) / tc;
    if (t > addDays(today, -days)) out.push({ t, tss: v, ctl, atl, tsb: ctl - atl });
  }
  return out;
}
function formNow(all, p) {
  const ser = formSeries(all, p, 30), cur = ser[ser.length - 1], tc = ageTc(p.age), thr = ageThr(p.age);
  const old = ser[0];
  let c = cur.ctl, a = cur.atl, rest = 0;
  while (c - a < -10 && rest < 21) { c += (0 - c) / 42; a += (0 - a) / tc; rest++; }
  const next = (tss) => { const c2 = cur.ctl + (tss - cur.ctl) / 42, a2 = cur.atl + (tss - cur.atl) / tc; return c2 - a2; };
  const tsb = cur.tsb;
  const st = tsb < thr ? { k: 'over', name: 'Preobremenjen', col: '#ff5b4d', txt: 'Utrujenost je prevelika. Počivaj ali vozi zelo lahko, da se telo obnovi.' }
    : tsb < -10 ? { k: 'work', name: 'Trening deluje', col: '#3ddc84', txt: 'Utrujen si, a v dobrem območju za napredek. Pazi, da ne zdrsneš pod ' + thr + '.' }
    : tsb <= 5 ? { k: 'bal', name: 'Ravnovesje', col: '#c9d1d9', txt: 'Obremenitev in regeneracija sta uravnoteženi. Dober dan za kakovosten trening.' }
    : { k: 'fresh', name: 'Svež', col: '#4cc2ff', txt: cur.ctl < 15 ? 'Spočit si, kondicija pa je še nizka. Vozi redno, 3–4-krat na teden.' : 'Spočit si. Idealno za tekmo, test ali najtežjo vadbo.' };
  return { ctl: cur.ctl, atl: cur.atl, tsb, thr, tc, st, rest, dCtl: cur.ctl - old.ctl, next };
}

/* ---------- priporočilo za danes ---------- */
function woTss(id, p) { const w = woById(id); if (!w) return 0; return woStats(woExpand(w.b).segs, p.ftp).tss; }
function routeTss(r, p) {
  const xs = myRides(p.id).filter((x) => x.routeId === r.id && x.complete && x.tss);
  if (xs.length) return Math.round(xs.reduce((u, x) => u + x.tss, 0) / xs.length);
  const h = r.length / 1000 / 25 + (r.ascent || 0) / 700; return Math.round(h * 0.72 * 0.72 * 100);
}
function recommend(p, all, F) {
  const now = Date.now(), today = dayKey(now);
  const todayTss = all.filter((x) => dayKey(x.date) === today).reduce((u, x) => u + (x.tss || 0), 0);
  const hard = all.filter((x) => (x.ifac || 0) >= 0.85 || (x.tssSrc === 'hr' && x.tss / Math.max(0.25, x.time / 3600) >= 75)).map((x) => x.date);
  const lastHard = hard.length ? Math.floor((today - dayKey(Math.max(...hard))) / DAY) : 99;
  const rh = rhrState(p.id), low = F.ctl < 25;
  const lastCat = (cats) => { const xs = all.filter((x) => x.wo && cats.includes((woById(x.wo.id) || {}).cat)); return xs.length ? Math.max(...xs.map((x) => x.date)) : 0; };
  let id, why, rest = false;
  if (todayTss >= 40) { rest = true; why = 'Danes si že vozil (TSS ' + Math.round(todayTss) + '). Za napredek je zdaj najpomembnejša regeneracija.'; id = 'b-rec30'; }
  else if (rh.warn) { id = 'b-rec45'; why = 'Jutranji utrip je že ' + rh.up + ' dni višji od običajnega. To je lahko utrujenost ali začetek bolezni, zato danes samo lahko.'; }
  else if (F.tsb < F.thr) { rest = F.tsb < F.thr - 5; id = 'b-rec45'; why = 'Forma ' + Math.round(F.tsb) + ' je pod tvojo mejo ' + F.thr + '. Telo potrebuje počitek, da bo trening deloval.'; }
  else if (F.ctl < 8) { id = 'b-fat60'; why = 'Kondicija je še nizka' + (all.length ? '' : ' (ni še zapisanih voženj)') + '. Začni z enakomernimi vožnjami v coni 2, 3–4-krat na teden. Intervale dodaj čez 2–3 tedne.'; }
  else if (F.tsb < -10) { if (lastHard <= 1) { id = 'b-cad60'; why = 'Utrujen si, trdi trening je bil ' + (lastHard ? 'včeraj' : 'danes') + '. Lahka vzdržljivost gradi kondicijo brez dodatne utrujenosti.'; } else { id = low ? 'b-ss4x10' : 'b-ss3x12'; why = 'Kondicija raste, utrujenost je še obvladljiva. Sweet spot da veliko koristi za FTP ob zmerni utrujenosti.'; } }
  else if (F.tsb <= 5) {
    if (lastHard <= 1) { id = 'b-fat60'; why = 'Forma je v ravnovesju, trdi trening pa je bil ' + (lastHard ? 'včeraj' : 'danes') + '. Danes enakomerno v coni 2.'; }
    else { const vo = lastCat(['VO2max']) < lastCat(['Prag']); id = vo ? (low ? 'b-3030' : 'b-vo5x4') : (low ? 'b-ss2x20' : 'b-2x20'); why = 'Forma je v ravnovesju in zadnji trdi trening je bil pred ' + (lastHard > 30 ? 'več kot mesecem' : lastHard + ' dnevi') + '. Čas za ' + (vo ? 'VO2max intervale' : 'vadbo na pragu') + '.'; }
  } else {
    const tests = all.filter((x) => x.wo && (woById(x.wo.id) || {}).test).map((x) => x.date);
    const stale = !tests.length || now - Math.max(...tests) > 56 * DAY;
    if (lastHard <= 1) { id = 'b-ss2x20'; why = 'Spočit si. Sweet spot 2 × 20 je dober trening brez prevelike utrujenosti za jutri.'; }
    else if (stale && F.ctl >= 20) { id = 'b-ramp'; why = 'Spočit si, FTP pa nisi preveril že več kot 8 tednov. Ramp test pokaže, ali so cone še prave.'; }
    else { id = low ? 'b-3030' : 'b-vo5x4'; why = 'Spočit si: najboljši dan za najtežjo vadbo.'; }
  }
  const id0 = id; id = healthWorkout(p, id); if (id !== id0) why += ' Vadba je prilagojena tvojim zdravstvenim omejitvam.';
  const main = { id, tss: woTss(id, p) };
  const alts = [];
  const lighter = { 'b-vo5x4': 'b-ss3x12', 'b-3030': 'b-ss4x10', 'b-2x20': 'b-ss3x12', 'b-ss2x20': 'b-fat60', 'b-ss3x12': 'b-fat60', 'b-ss4x10': 'b-fat60', 'b-ramp': 'b-ss3x12', 'b-fat60': 'b-rec45', 'b-cad60': 'b-rec45', 'b-rec45': 'b-rec30', 'b-rec30': null }[id];
  if (lighter && healthWorkout(p, lighter) !== id) alts.push({ kind: 'wo', id: healthWorkout(p, lighter), label: 'Lažje: ' + woById(healthWorkout(p, lighter)).name, tss: woTss(healthWorkout(p, lighter), p) });
  if (!rest && F.tsb >= F.thr && !rh.warn) {
    const rs = S.routes.slice().sort((a, b) => (b.fav - a.fav) || (myRides(p.id).filter((x) => x.routeId === b.id).length - myRides(p.id).filter((x) => x.routeId === a.id).length));
    const target = Math.max(main.tss, 50), r = rs.sort((a, b) => Math.abs(routeTss(a, p) - target) - Math.abs(routeTss(b, p) - target))[0];
    if (r) alts.push({ kind: 'route', id: r.id, label: 'Pot: ' + r.name, tss: routeTss(r, p), approx: true });
  }
  alts.push({ kind: 'rest', label: 'Počitek', tss: 0 });
  return { main, why, rest, alts, todayTss };
}
function goWorkout(id) { S.wsel = id; S.wcat = 0; renderWorkouts(); setTrMode('wo'); showView('train'); }
function goRoute(id) { S.set.routeId = id; S.set.startKm = 0; saveSet(); renderRouteSel(); renderTrainList(); setTrMode('route'); showView('train'); }

/* ---------- mejniki ---------- */
function milestones(p, all) {
  const xs = all.slice().sort((a, b) => a.date - b.date), out = [];
  const best = {}, yr = {}; let maxWk = 0, maxDist = 0, wkMax = 0;
  const weeks = new Map();
  for (const x of xs) {
    const c = curveOf(x);
    for (const [t, lab] of [[5, '5 s'], [60, '1 min'], [300, '5 min'], [1200, '20 min'], [3600, '60 min']]) {
      const v = c[t]; if (!v) continue;
      if (best[t] && v > best[t] + 0.5) out.push({ t: x.date, ic: '🏆', col: '#ffc93c', title: 'Nov rekord ' + lab + ': ' + Math.round(v) + ' W', sub: (x.src === 'karoo' ? 'zunaj · ' : 'trenažer · ') + 'prej ' + Math.round(best[t]) + ' W', rid: x.id });
      if (!best[t] || v > best[t]) best[t] = v;
    }
    const y = new Date(x.date).getFullYear(); yr[y] = yr[y] || { km: 0, m: 0 };
    const k0 = Math.floor(yr[y].km / 1000), m0 = Math.floor(yr[y].m / 10000);
    yr[y].km += (x.dist || 0) / 1000; yr[y].m += x.climbed || 0;
    if (Math.floor(yr[y].km / 1000) > k0) out.push({ t: x.date, ic: '📏', col: '#4cc2ff', title: thou(Math.floor(yr[y].km / 1000) * 1000) + ' km v letu ' + y, sub: x.routeName || '', rid: x.id });
    if (Math.floor(yr[y].m / 10000) > m0) out.push({ t: x.date, ic: '⛰️', col: '#3ddc84', title: thou(Math.floor(yr[y].m / 10000) * 10000) + ' m vzpona v letu ' + y, sub: x.routeName || '', rid: x.id });
    if (x.ftp && x.kg) { const wk = Math.floor(x.ftp / x.kg * 10) / 10; if (wk > maxWk) { if (maxWk) out.push({ t: x.date, ic: '⚡', col: '#ffc93c', title: 'Prvič ' + fmt(wk, 1) + ' W/kg', sub: 'FTP ' + x.ftp + ' W pri ' + fmt(x.kg, 1) + ' kg', rid: x.id }); maxWk = wk; } }
    if ((x.dist || 0) > maxDist + 500) { if (maxDist > 10000) out.push({ t: x.date, ic: '🚴', col: '#b58cff', title: 'Najdaljša vožnja: ' + fmt(x.dist / 1000, 1) + ' km', sub: x.routeName || '', rid: x.id }); maxDist = x.dist; }
    const w = weekStart(x.date); const wv = (weeks.get(w) || { km: 0, n: 0 }); wv.km += (x.dist || 0) / 1000; wv.n++; weeks.set(w, wv);
    if (wv.km >= 100 && wv.km - (x.dist || 0) / 1000 < 100 && wkMax < 100) { out.push({ t: x.date, ic: '📅', col: '#4cc2ff', title: 'Prvič 100 km v enem tednu', sub: 'teden od ' + dShort(w), rid: x.id }); }
    wkMax = Math.max(wkMax, wv.km);
    // zaporedni tedni z vsaj 3 vožnjami
    if (wv.n === 3) { let k = 0; for (let t = w; (weeks.get(t) || {}).n >= 3; t -= 7 * DAY) k++; if (k >= 4 && k % 4 === 0) out.push({ t: x.date, ic: '🔥', col: '#ff9d3d', title: k + ' tednov zapored vsaj 3 vožnje', sub: 'odlična rednost', rid: x.id }); }
  }
  return out.sort((a, b) => b.t - a.t);
}

/* ---------- risanje ---------- */
// graf: SVG se razteza, oznake so HTML, da se besedilo ne popači
function chart({ h, lo, hi, yt = [], xt = [], body, right = null, pl = 40, pr = 8 }) {
  const Y = (v) => (h - (v - lo) / (hi - lo) * h);
  const yl = yt.map((v) => `<span style="position:absolute;left:0;width:${pl - 6}px;text-align:right;top:${(Y(v) / h * 100).toFixed(1)}%;transform:translateY(-50%);font-size:11px;color:#7d8792">${typeof v === 'number' ? fmt(v, v % 1 ? 1 : 0) : v}</span>`).join('');
  const rl = right ? right.t.map((v) => `<span style="position:absolute;right:0;width:${pr - 6}px;text-align:left;padding-left:6px;top:${((h - (v - right.lo) / (right.hi - right.lo) * h) / h * 100).toFixed(1)}%;transform:translateY(-50%);font-size:11px;color:${right.col}">${fmt(v, v % 1 ? 1 : 0)}</span>`).join('') : '';
  const grid = yt.map((v) => `<line x1="0" x2="1000" y1="${Y(v).toFixed(1)}" y2="${Y(v).toFixed(1)}" stroke="#232a33" vector-effect="non-scaling-stroke"/>`).join('');
  const xl = xt.map(([f, l]) => `<span style="position:absolute;top:0;left:${(f * 100).toFixed(1)}%;transform:translateX(${f < 0.02 ? '0' : f > 0.98 ? '-100%' : '-50%'});white-space:nowrap">${l}</span>`).join('');
  return `<div style="position:relative;padding-left:${pl}px;padding-right:${pr}px">${yl}${rl}<svg class="svgc" viewBox="0 0 1000 ${h}" preserveAspectRatio="none" style="height:${h}px">${grid}${body(Y)}</svg></div>
    <div style="position:relative;height:16px;margin:4px ${pr}px 0 ${pl}px;font-size:11px;color:#7d8792">${xl}</div>`;
}
const pline = (pts, col, w = 2.5, dash = '') => pts.length ? `<polyline fill="none" stroke="${col}" stroke-width="${w}" ${dash ? `stroke-dasharray="${dash}"` : ''} stroke-linejoin="round" vector-effect="non-scaling-stroke" points="${pts.map((q) => q[0].toFixed(1) + ',' + q[1].toFixed(1)).join(' ')}"/>` : '';
const empty = (t) => `<div class="empty">${t}</div>`;

/* ---------- glavni izris ---------- */
S.atab = LS.get('atab', 'ov'); S.sumP = 'm'; S.fRange = 90; S.calM = 0; S.goalEdit = false;
function renderArchive() {
  const p = prof(), all = myRides().sort((a, b) => b.date - a.date);
  $('aTitle').textContent = 'Statistika · ' + p.name;
  $('aSub').textContent = all.length ? 'Skupaj ' + all.length + ' ' + voz(all.length) + ' od ' + dLong(all[all.length - 1].date) + ' · ' + p.age + ' let · ' + fmt(p.kg, p.kg % 1 ? 1 : 0) + ' kg · FTP ' + p.ftp + ' W' : 'Še ni zapisanih voženj. Po vsaki vožnji se tukaj shranijo vsi podatki. Zunanje vožnje lahko uvoziš s Karooja.';
  document.querySelectorAll('#aTab button').forEach((b) => b.classList.toggle('on', b.dataset.v === S.atab));
  for (const [k, id] of [['ov', 'tabOv'], ['pr', 'tabPr'], ['q', 'tabQ'], ['rt', 'tabRt'], ['pw', 'tabPw']]) $(id).classList.toggle('hidden', k !== S.atab);
  if (S.atab === 'ov') renderOv(p, all);
  else if (S.atab === 'pr') renderPr(p, all);
  else if (S.atab === 'q') renderQ(p, all);
  else if (S.atab === 'rt') renderRt(p, all);
  else { const since = Date.now() - APER[S.aper][1] * DAY; renderPwTab(p, all, all.filter((x) => x.date >= since)); }
}
$('aTab').addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; S.atab = b.dataset.v; LS.set('atab', S.atab); renderArchive(); });

/* ---------- PREGLED ---------- */
function periodRange(k) {
  const now = new Date(), t = now.getTime();
  if (k === 'w') { const a = weekStart(t); return { a, pa: weekStart(a - 6 * DAY), lab: 'prejšnjega tedna' }; }
  if (k === 'm') { const a = new Date(now.getFullYear(), now.getMonth(), 1).getTime(), pa = new Date(now.getFullYear(), now.getMonth() - 1, 1).getTime(); return { a, pa, lab: 'prejšnjega meseca' }; }
  if (k === 'y') { const a = new Date(now.getFullYear(), 0, 1).getTime(), pa = new Date(now.getFullYear() - 1, 0, 1).getTime(); return { a, pa, lab: 'lani' }; }
  return { a: 0, pa: null };
}
function renderOv(p, all) {
  const now = Date.now(), pr = periodRange(S.sumP), cur = all.filter((x) => x.date >= pr.a);
  const prev = pr.pa != null ? all.filter((x) => x.date >= pr.pa && x.date < pr.pa + (now - pr.a)) : null; // enak del prejšnjega obdobja
  document.querySelectorAll('#aSumP button').forEach((b) => b.classList.toggle('on', b.dataset.v === S.sumP));
  const sum = (xs, k) => xs.reduce((a, x) => a + (x[k] || 0), 0);
  const T = [['Vožnje', (xs) => xs.length, (v) => v, '', (d) => sgn(d)], ['Čas', (xs) => sum(xs, 'time'), (v) => hms(v).replace(/:\d\d$/, ''), 'h:min', (d) => (d < 0 ? '−' : '+') + hms(Math.abs(d)).replace(/:\d\d$/, '')], ['Razdalja', (xs) => sum(xs, 'dist') / 1000, (v) => fmt(v, 0), 'km', (d) => sgn(d) + ' km'], ['Vzpon', (xs) => sum(xs, 'climbed'), (v) => thou(v), 'm', (d) => (d < 0 ? '−' : '+') + thou(Math.abs(d)) + ' m'], ['Kalorije', (xs) => sum(xs, 'kj'), (v) => thou(v), 'kcal', (d) => (d < 0 ? '−' : '+') + thou(Math.abs(d))], ['Obremenitev', (xs) => sum(xs, 'tss'), (v) => Math.round(v), 'TSS', (d) => sgn(d)]];
  $('aTiles').innerHTML = T.map(([n, f, show, u, dfmt], i) => {
    const v = f(cur), pv = prev ? f(prev) : null, d = pv == null ? null : v - pv;
    const chg = d == null || (v === 0 && pv === 0) ? '' : Math.abs(d) < 0.5 ? `<span class="chg sub">enako kot ${pr.lab}</span>` : `<span class="chg ${d > 0 ? 'up' : 'dn'}">${d > 0 ? '▲' : '▼'} ${dfmt(d)}${i === 0 ? ' od ' + pr.lab : ''}</span>`;
    return `<div class="tile"><small>${n}</small><b>${show(v)}</b><em>${u}</em>${chg}</div>`;
  }).join('');
  // forma danes
  const F = formNow(all, p), g0 = -40, g1 = 30, gx = (v) => (clamp(v, g0, g1) - g0) / (g1 - g0) * 100;
  const segs = [[g0, F.thr, '#ff5b4d', 'Preobremenjen'], [F.thr, -10, '#3ddc84', 'Trening deluje'], [-10, 5, '#59636e', 'Ravnovesje'], [5, g1, '#4cc2ff', 'Svež']];
  const hm = hrMaxAge(p.age);
  $('aFormNow').innerHTML = `<div class="row between" style="align-items:flex-start;flex-wrap:wrap;gap:14px">
      <div style="flex:1;min-width:260px"><small class="sub" style="font-size:12px;letter-spacing:.03em">FORMA DANES · ${dShort(now)}</small>
        <div class="row" style="align-items:baseline;gap:12px;margin-top:2px"><span style="font:700 58px/1 var(--num);color:${F.st.col}">${F.tsb > 0 ? '+' : F.tsb < 0 ? '−' : ''}${Math.abs(Math.round(F.tsb))}</span><span style="font:700 28px var(--num)">${F.st.name}</span></div>
        <div class="sub" style="margin-top:4px">${F.st.txt}</div></div>
      <div class="kv3"><div><small>Kondicija</small><b style="color:#4cc2ff">${Math.round(F.ctl)}</b><em class="${F.dCtl >= 0 ? 'up' : 'dn'}">${F.dCtl >= 0 ? '▲' : '▼'} ${sgn(F.dCtl)} v 30 dneh</em></div><div><small>Utrujenost</small><b style="color:#ff7ab6">${Math.round(F.atl)}</b><em>zadnjih ${F.tc} dni</em></div><div><small>Spočit čez</small><b>${F.rest === 0 ? 'zdaj' : '~' + F.rest + ' ' + (F.rest === 1 ? 'dan' : F.rest === 2 ? 'dni' : 'dni')}</b><em>${F.rest === 0 ? 'forma nad −10' : 'brez treninga'}</em></div></div>
    </div>
    <div style="margin-top:6px"><div class="gauge">${segs.map((q) => `<div style="width:${gx(q[1]) - gx(q[0])}%;background:${q[2]}"></div>`).join('')}</div>
      <div style="position:relative;height:0"><div class="gmark" style="left:${gx(F.tsb)}%;top:-24px"></div></div>
      <div class="glab" style="margin-top:6px">${segs.map((q) => `<span style="left:${(gx(q[0]) + gx(q[1])) / 2}%;color:${q[2] === '#59636e' ? '#9aa4ae' : q[2]}">${q[3]}</span>`).join('')}</div></div>
    <div class="agebox"><b class="a">${p.age} let</b><span>Regeneracija je prilagojena starosti: utrujenost se računa iz zadnjih <b>${F.tc} dni</b>${F.tc > 7 ? ' namesto 7' : ''}, meja preobremenitve je <b>${F.thr}</b>${F.thr > -30 ? ' namesto −30' : ''}, maks. utrip ${p.hr ? 'je vpisan: <b>' + p.hr + '</b>' : 'po formuli Tanaka: <b>' + hm + '</b>'}.${p.age < 35 ? ' Pri tvoji starosti ni popravkov.' : ''}</span></div>`;
  // priporočilo
  const R_ = recommend(p, all, F), w = woById(R_.main.id), e = woExpand(w.b);
  const tom = (tss) => { const v = F.next(R_.todayTss + tss) ; return (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(Math.round(v)); };
  $('aReco').innerHTML = `<small style="font-size:12px;color:var(--acc);letter-spacing:.03em">PRIPOROČILO ZA DANES</small>
    ${R_.rest ? `<div style="font:700 30px/1.05 var(--num)">Počitek</div><div class="sub">${esc(R_.why)}</div><div class="sub" style="font-size:13px">Če vseeno želiš na kolo:</div>` : ''}
    <div><div style="font:700 ${R_.rest ? 22 : 30}px/1.05 var(--num)">${esc(w.name)}</div>${R_.rest ? '' : `<div class="sub" style="margin-top:4px">${esc(R_.why)}</div>`}</div>
    <div class="wograph" style="height:70px">${woBars(e.segs, e.total)}</div>
    <div class="sub" style="font-size:13px">${hms(e.total)} · TSS ${R_.main.tss} · forma jutri ${tom(R_.main.tss)}</div>
    <button class="btn ${R_.rest ? '' : 'primary'} big" id="recGo">Začni vadbo</button>
    <small class="sub" style="font-size:12px">ALI</small>
    <div style="display:flex;flex-direction:column;gap:6px">${R_.alts.map((a, i) => `<button class="alt" data-i="${i}"><span>${esc(a.label)}</span><span class="sub" style="white-space:nowrap">${a.kind === 'rest' ? 'forma jutri ' + tom(0) : 'TSS ' + (a.approx ? '~' : '') + a.tss}</span></button>`).join('')}</div>`;
  $('recGo').addEventListener('click', () => goWorkout(R_.main.id));
  $('aReco').querySelectorAll('.alt').forEach((b) => b.addEventListener('click', () => { const a = R_.alts[+b.dataset.i]; if (a.kind === 'wo') goWorkout(a.id); else if (a.kind === 'route') goRoute(a.id); else toast('Počitek je del treninga. Jutri bo forma ' + tom(0) + '.'); }));
  // graf forme
  document.querySelectorAll('#aFr button').forEach((b) => b.classList.toggle('on', +b.dataset.v === S.fRange));
  const ser = formSeries(all, p, S.fRange), n = ser.length;
  const hi = Math.max(60, ...ser.map((q) => Math.max(q.ctl, q.atl)), ...ser.map((q) => Math.min(q.tss, 150))) * 1.08;
  const X = (i) => i / (n - 1) * 1000;
  const tLo = -40, tHi = 30, H = 230, YT = (v) => H - (clamp(v, tLo, tHi) - tLo) / (tHi - tLo) * H;
  const bands = [[tHi, 5, '#4cc2ff'], [5, -10, '#59636e'], [-10, F.thr, '#3ddc84'], [F.thr, tLo, '#ff5b4d']].map(([a, b, c]) => `<rect x="0" width="1000" y="${YT(a).toFixed(1)}" height="${(YT(b) - YT(a)).toFixed(1)}" fill="${c}" opacity=".08"/>`).join('');
  const bw = Math.max(1.5, 1000 / n * 0.55);
  const xt = []; for (let i = 0; i < n; i += Math.ceil(n / 6)) xt.push([i / (n - 1), dShort(ser[i].t)]); xt.push([1, 'danes']);
  $('aFormChart').innerHTML = all.length ? chart({ h: H, lo: 0, hi, yt: [0, 25, 50, 75, 100, 125, 150].filter((v) => v < hi), xt, right: { t: [-30, -10, 0, 20], lo: tLo, hi: tHi, col: '#ffc93c' }, pr: 34, body: (Y) => bands
    + ser.map((q, i) => q.tss ? `<rect x="${(X(i) - bw / 2).toFixed(1)}" width="${bw.toFixed(1)}" y="${Y(Math.min(q.tss, hi)).toFixed(1)}" height="${(H - Y(Math.min(q.tss, hi))).toFixed(1)}" fill="#3a4552"/>` : '').join('')
    + `<line x1="0" x2="1000" y1="${YT(0)}" y2="${YT(0)}" stroke="#ffc93c" stroke-opacity=".25" vector-effect="non-scaling-stroke"/>`
    + pline(ser.map((q, i) => [X(i), YT(q.tsb)]), '#ffc93c', 2, '5 4') + pline(ser.map((q, i) => [X(i), Y(q.atl)]), '#ff7ab6', 2.5) + pline(ser.map((q, i) => [X(i), Y(q.ctl)]), '#4cc2ff', 3) })
    + '<div class="sub" style="font-size:12px">Leva lestvica: kondicija, utrujenost in TSS. Desna (rumena): forma. Barvni pasovi so ista območja kot na lestvici zgoraj.</div>' : empty('Graf se pokaže po prvih vožnjah.');
  // koledar
  const base = new Date(); base.setDate(1); base.setHours(0, 0, 0, 0); base.setMonth(base.getMonth() + S.calM);
  const y = base.getFullYear(), m = base.getMonth(), days = new Date(y, m + 1, 0).getDate(), off = (base.getDay() + 6) % 7, today = dayKey(now);
  const byDay = new Map(); for (const x of all) { const k = dayKey(x.date); if (!byDay.has(k)) byDay.set(k, []); byDay.get(k).push(x); }
  let cells = ''; for (let i = 0; i < off; i++) cells += '<span></span>';
  let mT = 0, mN = 0;
  for (let d = 1; d <= days; d++) {
    const k = new Date(y, m, d).getTime(), xs = byDay.get(k) || [], tss = xs.reduce((u, x) => u + (x.tss || 0), 0);
    mT += tss; mN += xs.length;
    const out = xs.some((x) => x.src === 'karoo'), hr = xs.length && xs.every((x) => x.tssSrc === 'hr');
    cells += `<button class="cald${k === today ? ' today' : ''}${k > today ? ' fut' : ''}" ${xs.length ? `data-id="${esc(xs[0].id)}" title="${esc(xs.map((x) => x.routeName || 'Vožnja').join(', '))}"` : 'tabindex="-1"'}><small>${d}</small>${xs.length ? `<i style="background:${out ? '#4cc2ff' : '#3ddc84'}">${hr ? '~' : ''}${Math.round(tss) || '✓'}</i>` : ''}</button>`;
  }
  $('aCal').innerHTML = `<div class="row between"><h2 style="font:700 24px var(--num)">${MES[m][0].toUpperCase() + MES[m].slice(1)} ${y}</h2><div class="row" style="gap:6px"><button class="calnav" id="calP" aria-label="Prejšnji mesec">‹</button><button class="calnav" id="calN" aria-label="Naslednji mesec"${S.calM >= 0 ? ' disabled style="opacity:.4"' : ''}>›</button></div></div>
    <div class="calg">${['pon', 'tor', 'sre', 'čet', 'pet', 'sob', 'ned'].map((d) => `<span class="calh">${d}</span>`).join('')}${cells}</div>
    <div class="sub" style="font-size:13px">${mN} ${voz(mN)} · TSS ${Math.round(mT)}</div>
    <div class="legend" style="flex-wrap:wrap;gap:4px 12px"><span><i style="background:#3ddc84;height:10px;width:10px;margin:0 4px 0 0"></i>trenažer</span><span><i style="background:#4cc2ff;height:10px;width:10px;margin:0 4px 0 0"></i>zunaj (Karoo)</span><span>številka = obremenitev (TSS)</span><span><b style="color:var(--ink)">~</b> = brez merilca moči, ocena iz utripa</span></div>`;
  $('calP').addEventListener('click', () => { S.calM--; renderArchive(); });
  $('calN').addEventListener('click', () => { if (S.calM < 0) { S.calM++; renderArchive(); } });
  $('aCal').querySelector('.calg').addEventListener('click', (ev) => { const b = ev.target.closest('[data-id]'); if (b) openRide(b.dataset.id); });
  // tedni po conah
  const MID = [0.45, 0.65, 0.83, 0.98, 1.13, 1.35, 1.7];
  const w0 = weekStart(now), weeks = [];
  for (let k = 11; k >= 0; k--) {
    const a = weekStart(w0 - k * 7 * DAY + 12 * 3600000), xs = all.filter((x) => x.date >= a && x.date < weekStart(a + 8 * DAY)), z = new Array(8).fill(0);
    for (const x of xs) { if (!x.tss) continue; if (x.pz && x.tssSrc !== 'hr') { const wts = x.pz.map((s_, i) => s_ * MID[i] * MID[i]), tot = wts.reduce((u, v) => u + v, 0) || 1; wts.forEach((v, i) => { z[i] += x.tss * v / tot; }); } else z[7] += x.tss; }
    weeks.push({ a, z, tss: z.reduce((u, v) => u + v, 0), n: xs.length, out: xs.filter((x) => x.src === 'karoo').length, hr: xs.filter((x) => x.tssSrc === 'hr').length, time: xs.reduce((u, x) => u + x.time, 0) });
  }
  const lo_ = Math.round(F.ctl * 7 * 0.9 / 10) * 10, hi_ = Math.round(F.ctl * 7 * ageUp(p.age) / 10) * 10;
  const wmx = Math.max(1, hi_, ...weeks.map((q) => q.tss)) * 1.1;
  const zc = PZ.map((z) => z[2]).concat(['repeating-linear-gradient(45deg,#7d8792 0 4px,#3a4552 4px 8px)']);
  $('aWkLeg').innerHTML = PZ.map((z, i) => `<i style="background:${z[2]};height:10px;width:10px"></i>Z${i + 1}`).join(' ') + ' <i style="background:repeating-linear-gradient(45deg,#7d8792 0 3px,#3a4552 3px 6px);height:10px;width:10px"></i>iz utripa';
  $('aWeeks').innerHTML = `<div style="position:relative;height:200px;display:grid;grid-template-columns:repeat(12,minmax(0,1fr));gap:8px;align-items:end;padding-bottom:18px">
    ${F.ctl >= 10 ? `<div style="position:absolute;left:0;right:0;bottom:${18 + lo_ / wmx * 182}px;height:${(hi_ - lo_) / wmx * 182}px;background:#3ddc84;opacity:.07;border-top:1px dashed #3ddc8466;border-bottom:1px dashed #3ddc8466;pointer-events:none"></div>` : ''}
    ${weeks.map((q, i) => `<div style="display:flex;flex-direction:column;align-items:center;gap:3px;height:100%;justify-content:flex-end;position:relative" title="${q.n} ${voz(q.n)} · ${hmin(q.time)}"><span style="font-size:11px;color:${q.tss ? '#c9d1d9' : '#7d8792'}">${q.tss ? Math.round(q.tss) : ''}</span><div style="width:100%;max-width:46px;display:flex;flex-direction:column-reverse;border-radius:5px 5px 0 0;overflow:hidden;${i === 11 ? 'outline:2px solid var(--acc);outline-offset:1px' : ''}">${q.z.map((v, j) => v ? `<div style="height:${(v / wmx * 182).toFixed(1)}px;background:${zc[j]}"></div>` : '').join('')}</div><span style="position:absolute;bottom:-18px;font-size:11px;color:#7d8792;white-space:nowrap">${i === 11 ? 'ta teden' : dShort(q.a)}</span></div>`).join('')}</div>`;
  const tw = weeks[11];
  $('aWkNote').innerHTML = `Ta teden <b style="color:var(--ink)">${hmin(tw.time)} · ${tw.n} ${voz(tw.n)} · TSS ${Math.round(tw.tss)}</b>${tw.out ? ' · ' + tw.out + ' zunaj s Karooja' : ''}${tw.hr ? ' (' + tw.hr + ' brez moči, obremenitev ocenjena iz utripa)' : ''}.${F.ctl >= 10 ? ` Zeleni pas je priporočena tedenska obremenitev za tvojo kondicijo in starost: <b style="color:var(--ink)">${lo_}–${hi_} TSS</b>.${tw.tss > hi_ ? ' Ta teden si nad njo, zato naj bo naslednji lažji.' : ''}` : ' Ko boš vozil redno, se tu pokaže priporočena tedenska obremenitev.'}`;
  // mini moč
  const e90 = eftpAt(all, now), c90 = bestCurve(all.filter((x) => x.date > now - 90 * DAY)), cp90 = bestCurve(all.filter((x) => x.date <= now - 90 * DAY && x.date > now - 180 * DAY));
  const ds = CDUR.filter((t) => c90[t] || cp90[t]);
  let mini = empty('Krivulja moči se pokaže po vožnjah z merilcem moči.');
  if (ds.length > 2) {
    const vmax = Math.max(...ds.map((t) => Math.max((c90[t] || {}).v || 0, (cp90[t] || {}).v || 0))) * 1.08, vmin = Math.min(p.ftp, ...ds.map((t) => Math.min((c90[t] || { v: 1e9 }).v, (cp90[t] || { v: 1e9 }).v))) * 0.8;
    const lx = (t) => (Math.log(t) - Math.log(5)) / (Math.log(3600) - Math.log(5)) * 1000;
    const pts = (c) => CDUR.filter((t) => c[t]).map((t) => [lx(t), 0, c[t].v]);
    mini = chart({ h: 150, lo: vmin, hi: vmax, yt: [200, 400, 600, 800, 1000, 1200].filter((v) => v > vmin && v < vmax), xt: [[0, '5 s'], [lx(60) / 1000, '1 min'], [lx(300) / 1000, '5 min'], [lx(1200) / 1000, '20 min'], [1, '60 min']], body: (Y) => pline(pts(cp90).map((q) => [q[0], Y(q[2])]), '#7d8792', 2, '5 4') + pline(pts(c90).map((q) => [q[0], Y(q[2])]), '#ffc93c', 3) });
  }
  const r20 = c90[1200];
  $('aMiniPw').innerHTML = `<div class="row between"><h2 style="font:700 24px var(--num)">Krivulja moči</h2><a href="#" id="toPw" style="font-size:13px">Več →</a></div>
    <span class="legend"><i style="background:#ffc93c"></i>zadnjih 90 dni <i style="background:#7d8792"></i>prejšnjih 90 dni</span>${mini}
    <div class="kv3"><div style="flex:1"><small>Ocena FTP</small><b>${e90 ? e90.v + ' W' : '–'}</b>${e90 ? `<em class="${e90.v >= p.ftp ? 'up' : 'dn'}">${sgn(e90.v - p.ftp)} od nastavljenega · ${fmt(e90.v / p.kg, 2)} W/kg</em>` : '<em>potrebna vožnja ≥ 20 min</em>'}</div><div style="flex:1"><small>Rekord 20 min (90 dni)</small><b>${r20 ? Math.round(r20.v) + ' W' : '–'}</b><em>${r20 ? (r20.x.src === 'karoo' ? 'zunaj' : 'trenažer') + ' · ' + dShort(r20.x.date) : ''}</em></div></div>
    ${e90 && e90.v - p.ftp >= Math.max(3, p.ftp * 0.02) ? `<div class="note" style="background:#2a2414;color:#ffd77a;align-items:center;justify-content:space-between;flex-wrap:wrap">Ocena FTP je ${e90.v - p.ftp} W nad nastavljenim. <button class="btn primary" id="miniFtp" style="height:36px">Posodobi cone</button></div>` : ''}`;
  $('toPw').addEventListener('click', (ev) => { ev.preventDefault(); S.atab = 'pw'; LS.set('atab', 'pw'); renderArchive(); });
  if ($('miniFtp')) $('miniFtp').addEventListener('click', () => setFtp(p, e90.v));
}
$('aSumP').addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; S.sumP = b.dataset.v; renderArchive(); });
$('aFr').addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; S.fRange = +b.dataset.v; renderArchive(); });

/* ---------- NAPREDEK ---------- */
function ringSvg(pct, exp, col) {
  const R = 58, C = 2 * Math.PI * R;
  return `<svg width="140" height="140" viewBox="0 0 140 140" style="flex:none" aria-hidden="true"><circle cx="70" cy="70" r="${R}" fill="none" stroke="#232a33" stroke-width="13"/>
    <circle cx="70" cy="70" r="${R}" fill="none" stroke="${col}" stroke-opacity=".22" stroke-width="13" stroke-dasharray="${(clamp(exp, 0, 1) * C).toFixed(1)} ${C.toFixed(1)}" transform="rotate(-90 70 70)"/>
    <circle cx="70" cy="70" r="${R}" fill="none" stroke="${col}" stroke-width="13" stroke-linecap="round" stroke-dasharray="${(clamp(pct, 0, 1) * C).toFixed(1)} ${C.toFixed(1)}" transform="rotate(-90 70 70)"/>
    <text x="70" y="78" text-anchor="middle" font-family="Barlow Condensed,Arial Narrow,sans-serif" font-weight="700" font-size="30" fill="#eef1f4">${Math.round(pct * 100)} %</text></svg>`;
}
function ftpAtTime(p, all, t) { const xs = all.filter((x) => x.ftp && x.date <= t).sort((a, b) => b.date - a.date); return xs.length ? xs[0].ftp : (all.filter((x) => x.ftp).sort((a, b) => a.date - b.date)[0] || p).ftp; }
function weightSeries(p, all) {
  const m = new Map(), bw = body(p.id).w;
  // vpisana teža ima prednost; teža ob vožnjah samo, če je ni vpisane (uvožene vožnje imajo današnjo težo, zato jih izpustimo)
  if (bw.length < 2) for (const x of all) if (x.kg && x.src !== 'karoo') m.set(dayKey(x.date), [x.date, x.kg]);
  for (const q of bw) m.set(dayKey(q[0]), q);
  return [...m.values()].sort((a, b) => a[0] - b[0]);
}
function renderPr(p, all) {
  const now = Date.now(), yr = new Date().getFullYear(), y0 = new Date(yr, 0, 1).getTime(), y1 = new Date(yr + 1, 0, 1).getTime(), frac = (now - y0) / (y1 - y0);
  const G = (p.goals && p.goals.year === yr) ? p.goals : null;
  const ys = all.filter((x) => x.date >= y0), km = ys.reduce((u, x) => u + (x.dist || 0), 0) / 1000, cm = ys.reduce((u, x) => u + (x.climbed || 0), 0);
  if (!G || S.goalEdit) {
    const g = G || { km: Math.max(1000, Math.round(km / Math.max(frac, 0.08) / 500) * 500), climb: Math.max(10000, Math.round(cm / Math.max(frac, 0.08) / 5000) * 5000), ftp: p.ftp + 15 };
    $('aGoals').innerHTML = `<h2 style="font:700 24px var(--num)">Cilji ${yr}</h2><div class="sub">Določi, koliko želiš letos prevoziti in kakšen FTP želiš doseči. Program bo sproti kazal, ali si pred načrtom ali zaostajaš.</div>
      <div class="fields"><label class="field">Razdalja<span class="inp"><input id="gKm" inputmode="numeric" value="${g.km}"><span>km</span></span></label><label class="field">Vzpon<span class="inp"><input id="gCl" inputmode="numeric" value="${g.climb}"><span>m</span></span></label><label class="field">FTP<span class="inp"><input id="gFtp" inputmode="numeric" value="${g.ftp}"><span>W</span></span></label></div>
      <div class="row">${G ? '<button class="btn" id="gNo">Prekliči</button>' : ''}<button class="btn primary" id="gSave">Shrani cilje</button></div>`;
    $('gSave').addEventListener('click', () => {
      const old = p.goals && p.goals.year === yr ? p.goals : {};
      p.goals = { year: yr, km: Math.round(num($('gKm').value, 10, 100000, g.km)), climb: Math.round(num($('gCl').value, 100, 2000000, g.climb)), ftp: Math.round(num($('gFtp').value, 50, 700, g.ftp)), ftp0: old.ftp0 || ftpAtTime(p, all, y0) };
      S.goalEdit = false; saveProfiles(); renderArchive(); toast('Cilji shranjeni.');
    });
    if ($('gNo')) $('gNo').addEventListener('click', () => { S.goalEdit = false; renderArchive(); });
  } else {
    const f0 = G.ftp0 || ftpAtTime(p, all, y0);
    const fp = G.ftp > f0 ? (p.ftp - f0) / (G.ftp - f0) : p.ftp >= G.ftp ? 1 : p.ftp / G.ftp;
    const proj = (v) => v / Math.max(frac, 0.02);
    const kmTxt = (() => { const d = km - G.km * frac; return km >= G.km ? 'Cilj je dosežen!' : (d >= 0 ? 'Si ' + thou(d) + ' km pred načrtom.' : 'Zaostajaš za ' + thou(-d) + ' km.') + ' Pri tem tempu boš letos prevozil ' + thou(proj(km)) + ' km.'; })();
    const clTxt = (() => { const d = cm - G.climb * frac; return cm >= G.climb ? 'Cilj je dosežen!' : d >= 0 ? 'Si ' + thou(d) + ' m pred načrtom.' : 'Zaostajaš za ' + thou(-d) + ' m. Predlagam več hribovitih poti.'; })();
    const ftpTxt = (() => { if (p.ftp >= G.ftp) return 'Cilj je dosežen!'; const gain = p.ftp - f0, mo = (now - y0) / (30 * DAY); if (gain <= 0 || mo < 0.5) return 'Od začetka leta ' + sgn(gain) + ' W.'; const need = (G.ftp - p.ftp) / (gain / mo); return 'Od začetka leta ' + sgn(gain) + ' W. Pri tem tempu cilj dosežeš ' + (need < 1 ? 'v manj kot mesecu' : need > 24 ? 'v več kot dveh letih' : 'v ' + Math.ceil(need) + ' ' + (Math.ceil(need) === 1 ? 'mesecu' : Math.ceil(need) === 2 ? 'mesecih' : 'mesecih')) + '.'; })();
    const ring = (pct, exp, col, lab, val, txt) => `<div class="ring">${ringSvg(pct, exp, col)}<div><small class="sub" style="font-size:12px;letter-spacing:.03em">${lab}</small><div><b>${val}</b></div><div class="sub" style="font-size:13px;margin-top:4px">${txt}</div></div></div>`;
    $('aGoals').innerHTML = `<div class="row between"><h2 style="font:700 24px var(--num)">Cilji ${yr}</h2><button class="btn" id="gEdit" style="height:36px">Uredi cilje</button></div>
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:14px">
      ${ring(km / G.km, frac, '#3ddc84', 'RAZDALJA', thou(km) + ' / ' + thou(G.km) + ' km', kmTxt)}
      ${ring(cm / G.climb, frac, '#ffc93c', 'VZPON', thou(cm) + ' / ' + thou(G.climb) + ' m', clTxt)}
      ${ring(fp, frac, '#4cc2ff', 'FTP', p.ftp + ' / ' + G.ftp + ' W', ftpTxt)}</div>
      <div class="sub" style="font-size:12px">Svetlejši del kroga kaže, kje bi moral biti danes, če bi vozil enakomerno skozi vse leto.</div>`;
    $('gEdit').addEventListener('click', () => { S.goalEdit = true; renderArchive(); });
  }
  // mejniki
  const ms = milestones(p, all);
  $('aMiles').innerHTML = `<h2 style="font:700 24px var(--num)">Mejniki</h2>` + (ms.length ? ms.slice(0, 7).map((q) => `<button class="mile" data-id="${esc(q.rid)}" style="border:0;color:var(--ink);text-align:left"><span class="ic" style="border-color:${q.col};background:${q.col}22">${q.ic}</span><span style="flex:1"><b style="font-size:14px">${esc(q.title)}</b><br><span class="sub" style="font-size:12px">${esc(q.sub)}</span></span><span class="sub" style="font-size:12px;white-space:nowrap">${ago(q.t)}</span></button>`).join('') + `<div class="sub" style="font-size:12px">Skupaj ${ms.length} mejnikov. Nov mejnik se pokaže tudi na koncu vožnje.</div>` : empty('Tu se bodo zbirali rekordi moči, prevoženi kilometri, vzponi in rednost treninga.'));
  $('aMiles').querySelectorAll('[data-id]').forEach((b) => b.addEventListener('click', () => openRide(b.dataset.id)));
  // teža in W/kg
  const ws = weightSeries(p, all).filter((q) => q[0] > now - 183 * DAY);
  let wHtml;
  if (ws.length < 2) wHtml = empty('Za graf potrebujem vsaj dva vpisa teže. Težo vpiši spodaj vsakih nekaj dni, najbolje zjutraj. Teža se shrani tudi ob vsaki vožnji.');
  else {
    const t0 = ws[0][0], t1 = now, X = (t) => (t - t0) / Math.max(1, t1 - t0) * 1000;
    const wk = ws.map((q) => [q[0], ftpAtTime(p, all, q[0]) / q[1]]);
    const wlo = Math.floor(Math.min(...ws.map((q) => q[1])) - 1), whi = Math.ceil(Math.max(...ws.map((q) => q[1])) + 1);
    const klo = Math.floor((Math.min(...wk.map((q) => q[1])) - 0.1) * 10) / 10, khi = Math.ceil((Math.max(...wk.map((q) => q[1])) + 0.1) * 10) / 10;
    const step = whi - wlo > 8 ? 2 : 1, yt = []; for (let v = wlo; v <= whi; v += step) yt.push(v);
    const kt = []; for (let v = klo; v <= khi + 1e-9; v += (khi - klo > 0.8 ? 0.2 : 0.1)) kt.push(Math.round(v * 10) / 10);
    const xt = []; const d0 = new Date(t0); for (let mm = new Date(d0.getFullYear(), d0.getMonth() + 1, 1); mm.getTime() < t1; mm.setMonth(mm.getMonth() + 1)) xt.push([X(mm.getTime()) / 1000, MES3[mm.getMonth()]]);
    wHtml = chart({ h: 220, lo: wlo, hi: whi, yt, xt, right: { t: kt, lo: klo, hi: khi, col: '#ffc93c' }, pr: 40, body: (Y) => {
      const KY = (v) => 220 - (v - klo) / (khi - klo) * 220;
      const wp = ws.map((q) => [X(q[0]), Y(q[1])]);
      return `<path d="M${wp.map((q) => q[0].toFixed(1) + ',' + q[1].toFixed(1)).join(' L')} L${wp[wp.length - 1][0].toFixed(1)},220 L${wp[0][0].toFixed(1)},220 Z" fill="#ff7ab6" opacity=".08"/>` + pline(wp, '#ff7ab6', 3) + pline(wk.map((q) => [X(q[0]), KY(q[1])]), '#ffc93c', 3);
    } });
    const dW = ws[ws.length - 1][1] - ws[0][1], k0 = wk[0][1], k1 = ftpAtTime(p, all, now) / p.kg, dK = k1 - k0, faster = (k1 / k0 - 1) * 100;
    wHtml = `<div class="kv3" style="justify-content:flex-end;margin-top:-6px"><div><small>Teža</small><b style="color:#ff7ab6">${fmt(p.kg, 1)} kg</b><em class="${dW <= 0 ? 'up' : 'dn'}">${dW <= 0 ? '▼' : '▲'} ${fmt(Math.abs(dW), 1)} kg</em></div><div><small>W/kg pri FTP</small><b style="color:#ffc93c">${fmt(k1, 2)}</b><em class="${dK >= 0 ? 'up' : 'dn'}">${dK >= 0 ? '▲' : '▼'} ${sgn(dK, 2)}</em></div></div>
      <span class="legend"><i style="background:#ff7ab6"></i>teža (kg, leva lestvica) <i style="background:#ffc93c"></i>W/kg (desna lestvica)</span>${wHtml}
      <div class="note">${dK > 0.02 ? (dW < -0.3 ? 'Odlično: teža pada, moč na kilogram raste.' : 'Moč na kilogram raste.') + ` Zaradi tega si na vzponih za približno <b>${fmt(faster, 0)} % hitrejši</b> kot ${dLong(ws[0][0])}.` : dK < -0.02 ? 'Moč na kilogram je nižja kot ' + dLong(ws[0][0]) + '. Če hujšaš, pazi, da ne izgubljaš moči: jej dovolj ogljikovih hidratov ob trdih treningih.' : 'Moč na kilogram ostaja enaka.'}</div>`;
  }
  $('aWeight').innerHTML = `<div class="row between" style="flex-wrap:wrap"><div><h2 style="font:700 24px var(--num)">Teža in moč na kilogram</h2><div class="sub" style="font-size:13px">Zadnjih 6 mesecev</div></div>
    <div class="row"><span class="inp" style="width:120px"><input id="wIn" inputmode="decimal" placeholder="${fmt(p.kg, 1)}" aria-label="Današnja teža"><span>kg</span></span><button class="btn" id="wSave">Vpiši težo</button></div></div>${wHtml}`;
  $('wSave').addEventListener('click', () => { const v = num($('wIn').value, 20, 200, NaN); if (!isFinite(v)) { toast('Vpiši težo v kilogramih, npr. 78,5.'); return; } addBody(p.id, 'w', Math.round(v * 10) / 10); p.kg = Math.round(v * 10) / 10; saveProfiles(); renderProfiles(); renderArchive(); toast('Teža ' + fmt(v, 1) + ' kg shranjena. Hitrost v klanec se odslej računa s to težo.'); });
  // jutranji utrip
  const st = rhrState(p.id), rr = body(p.id).r.slice(-30);
  let rh = '';
  if (rr.length >= 2) {
    const vals = rr.map((q) => q[1]), lo = Math.min(...vals, st.base || 99) - 4, hi = Math.max(...vals, st.base || 0) + 4;
    const X = (i) => i / (rr.length - 1) * 1000;
    rh = chart({ h: 170, lo, hi, yt: [Math.ceil(lo / 4) * 4, Math.ceil(lo / 4) * 4 + 4, Math.ceil(lo / 4) * 4 + 8, Math.ceil(lo / 4) * 4 + 12].filter((v) => v < hi), xt: [[0, dShort(rr[0][0])], [1, dShort(rr[rr.length - 1][0])]], body: (Y) =>
      (st.base ? `<rect x="0" width="1000" y="${Y(st.base + 3).toFixed(1)}" height="${(Y(st.base - 3) - Y(st.base + 3)).toFixed(1)}" fill="#3ddc84" opacity=".1"/>` : '') + pline(rr.map((q, i) => [X(i), Y(q[1])]), '#c9d1d9', 2)
      + rr.map((q, i) => `<circle cx="${X(i).toFixed(1)}" cy="${Y(q[1]).toFixed(1)}" r="4" fill="${st.base && q[1] > st.base + 3 ? '#ff5b4d' : '#9aa4ae'}" vector-effect="non-scaling-stroke"/>`).join('') });
  }
  const todayDone = st.last && dayKey(st.last[0]) === dayKey(now);
  $('aRhr').innerHTML = `<div class="row between"><h2 style="font:700 24px var(--num)">Jutranji utrip v mirovanju</h2></div>
    <div class="row" style="flex-wrap:wrap"><span class="inp" style="width:120px"><input id="rIn" inputmode="numeric" placeholder="${st.last ? st.last[1] : 55}" aria-label="Jutranji utrip"><span>/min</span></span><button class="btn ${todayDone ? '' : 'primary'}" id="rSave">${todayDone ? 'Popravi današnjega' : 'Vpiši danes'}</button></div>
    ${st.last ? `<div class="row" style="align-items:baseline;gap:10px"><span style="font:700 46px/1 var(--num);color:${st.warn ? '#ff5b4d' : '#eef1f4'}">${st.last[1]}</span><span class="sub">utripov/min · ${dShort(st.last[0])}${st.base ? ' · običajno ' + st.base : ''}</span></div>` : ''}
    ${rh || empty('Zjutraj, takoj ko se zbudiš in še ležiš, izmeri utrip (npr. z uro Huawei) in ga vpiši. Po 8 vpisih program pozna tvojo običajno vrednost in opozori, ko si utrujen ali zbolevaš.')}
    ${st.warn ? `<div class="warnbox"><b style="color:#ff5b4d;font-size:18px;line-height:1">!</b><span>Že ${st.up} dni je utrip višji od običajnega za več kot 3 utripe. To je lahko utrujenost ali začetek bolezni. Priporočilo za danes je zato <b>lažje</b>.</span></div>` : ''}
    ${rr.length >= 2 ? '<div class="sub" style="font-size:12px">Zeleni pas je tvoje običajno območje (±3 utripe).</div>' : ''}`;
  $('rSave').addEventListener('click', () => { const v = Math.round(num($('rIn').value, 25, 120, NaN)); if (!isFinite(v)) { toast('Vpiši jutranji utrip, npr. 52.'); return; } addBody(p.id, 'r', v); renderArchive(); toast('Jutranji utrip ' + v + ' shranjen.'); });
}

/* ---------- KAKOVOST VOŽNJE ---------- */
function renderQ(p, all) {
  const now = Date.now();
  // aerobni razkorak
  const dq = all.filter((x) => x.dec != null && x.date > now - 365 * DAY);
  if (!dq.length) $('aDec').innerHTML = `<h2 style="font:700 24px var(--num)">Aerobna vzdržljivost (razkorak utripa in moči)</h2>${empty('Za izračun potrebujem enakomerno vožnjo, dolgo vsaj 40 minut, z merilcem moči in merilcem utripa, na primer vadbo »Vzdržljivost 2 h« ali »Kurjenje maščob 60 min«. Pokaže, kako dobra je tvoja osnovna vzdržljivost.')}`;
  else {
    const x = dq[0], older = dq.find((q) => q.date < x.date - 28 * DAY), d = x.dec;
    const col = d < 5 ? '#3ddc84' : d < 8 ? '#ffc93c' : '#ff5b4d';
    const head = `<div class="row between" style="flex-wrap:wrap;align-items:flex-start"><div><h2 style="font:700 24px var(--num)">Aerobna vzdržljivost (razkorak utripa in moči)</h2><div class="sub" style="font-size:13px">Zadnja enakomerna vožnja · ${esc(x.routeName || '')} · ${dShort(x.date)}</div></div><span class="legend"><i style="background:#ffc93c"></i>moč (W) <i style="background:#ff5b4d"></i>utrip</span></div>`;
    const foot = `<div style="display:grid;grid-template-columns:220px minmax(0,1fr);gap:20px;align-items:center">
      <div><small class="sub" style="font-size:12px;letter-spacing:.03em">RAZKORAK</small><div style="font:700 46px/1 var(--num);color:${col}">${fmt(d, 1)} %</div>${older ? `<div class="${older.dec > d ? 'up' : 'dn'}" style="font-size:12px">${older.dec > d ? '▼' : '▲'} ${dShort(older.date)} je bil ${fmt(older.dec, 1)} %</div>` : ''}</div>
      <div><div class="gauge" style="height:14px"><div style="width:50%;background:#3ddc84"></div><div style="width:30%;background:#ffc93c"></div><div style="width:20%;background:#ff5b4d"></div></div><div style="position:relative;height:0"><div class="gmark" style="left:${clamp(d, 0, 10) * 10}%;top:-20px;height:24px"></div></div>
      <div class="glab" style="margin-top:6px;color:#7d8792"><span style="left:2%">0 %</span><span style="left:50%">5 %</span><span style="left:80%">8 %</span><span style="left:96%">10 %+</span></div>
      <div class="sub" style="font-size:13px;margin-top:8px;color:#c9d1d9">${d < 5 ? 'Pri enaki moči je utrip v drugi polovici zrasel samo za ' + fmt(Math.max(d, 0), 1) + ' %. Pod 5 % pomeni, da je osnovna vzdržljivost dobra in lahko dodaš več intervalov.' : d < 8 ? 'Utrip je v drugi polovici zrasel za ' + fmt(d, 1) + ' %. Osnovna vzdržljivost je solidna, več dolgih voženj v coni 2 jo bo še izboljšalo.' : 'Utrip je v drugi polovici zrasel za ' + fmt(d, 1) + ' %. Osnovna vzdržljivost še ni dovolj dobra: več dolgih enakomernih voženj v coni 2. Razkorak poveča tudi vročina ali premalo pitja.'}</div></div></div>`;
    $('aDec').innerHTML = head + '<div id="decCh" style="min-height:240px">' + empty('Nalagam podatke vožnje …') + '</div>' + foot;
    ensureFull(x).then(() => {
      const s = x.s, el = $('decCh'); if (!el) return;
      if (!s || !s.p) { el.innerHTML = empty('Podrobni podatki te vožnje niso na voljo.'); return; }
      const n = s.p.length, step = x.time / n, k = Math.max(1, Math.round(60 / step)), pts = [];
      for (let i = 0; i + k <= n; i += k) { let sp = 0, sh = 0, nh = 0; for (let j = i; j < i + k; j++) { sp += s.p[j]; if (s.hr[j] > 0) { sh += s.hr[j]; nh++; } } pts.push([sp / k, nh ? sh / nh : null]); }
      const N = pts.length, X = (i) => i / Math.max(1, N - 1) * 1000, a = Math.floor(600 / step / k), m = a + Math.floor((N - a) / 2);
      const pv = pts.map((q) => q[0]), hv = pts.map((q) => q[1]).filter((v) => v);
      const plo = Math.max(0, Math.floor(Math.min(...pv) / 25) * 25 - 25), phi = Math.ceil(Math.max(...pv) / 25) * 25 + 25;
      const hlo = Math.floor(Math.min(...hv) / 10) * 10 - 10, hhi = Math.ceil(Math.max(...hv) / 10) * 10 + 10;
      const yt = []; for (let v = plo; v <= phi; v += Math.max(25, Math.round((phi - plo) / 4 / 25) * 25)) yt.push(v);
      const ht = []; for (let v = hlo; v <= hhi; v += 20) ht.push(v);
      el.innerHTML = chart({ h: 220, lo: plo, hi: phi, yt, right: { t: ht, lo: hlo, hi: hhi, col: '#ff5b4d' }, pr: 36, xt: [[0, '0 min'], [0.5, Math.round(N / 2) + ' min'], [1, N + ' min']], body: (Y) => {
        const HY = (v) => 220 - (v - hlo) / (hhi - hlo) * 220;
        return `<rect x="0" width="${X(a).toFixed(1)}" y="0" height="220" fill="#ffffff" opacity=".03"/><line x1="${X(m).toFixed(1)}" x2="${X(m).toFixed(1)}" y1="0" y2="220" stroke="#7d8792" stroke-dasharray="4 4" vector-effect="non-scaling-stroke"/>` + pline(pts.map((q, i) => [X(i), Y(q[0])]), '#ffc93c', 2) + pline(pts.map((q, i) => q[1] ? [X(i), HY(q[1])] : null).filter(Boolean), '#ff5b4d', 2.5);
      } }) + `<div class="row between sub" style="font-size:12px"><span>prvih 10 min (ogrevanje) se ne šteje</span><span>1. polovica: ${fmt(x.decR[0], 2)} W na utrip · 2. polovica: ${fmt(x.decR[1], 2)} W na utrip</span></div>`;
    });
  }
  // ravnovesje
  const bq = all.filter((x) => x.bal != null).slice(0, 20).reverse();
  if (!bq.length) $('aBal').innerHTML = `<h2 style="font:700 24px var(--num)">Ravnovesje leva / desna noga</h2>${empty('Ravnovesje meri merilec moči, ki zazna obe nogi, na primer Magene P505. V Nastavitvah izberi merilec moči kot vir moči, pa se bo ravnovesje beležilo pri vsaki vožnji.')}`;
  else {
    const last5 = bq.slice(-5), L = last5.reduce((u, x) => u + x.bal, 0) / last5.length, lo = Math.min(45, ...bq.map((x) => x.bal) ) - 1, hi = Math.max(55, ...bq.map((x) => x.bal)) + 1;
    const lt = bq.filter((x) => x.balL4 != null).slice(-1)[0];
    $('aBal').innerHTML = `<h2 style="font:700 24px var(--num)">Ravnovesje leva / desna noga</h2>
      <div class="row" style="gap:10px"><span style="font:700 34px/1 var(--num)">${Math.round(L)}</span><div style="flex:1;height:24px;border-radius:12px;overflow:hidden;display:flex"><div style="width:${L}%;background:#4cc2ff"></div><div style="width:2px;background:var(--bg)"></div><div style="flex:1;background:#ff7ab6"></div></div><span style="font:700 34px/1 var(--num)">${Math.round(100 - L)}</span></div>
      <div class="row between sub" style="font-size:12px;margin-top:-6px"><span>leva %</span><span>desna %</span></div>
      ${bq.length >= 2 ? chart({ h: 150, lo, hi, yt: [46, 48, 50, 52, 54].filter((v) => v > lo && v < hi), xt: [[0, dShort(bq[0].date)], [1, dShort(bq[bq.length - 1].date)]], body: (Y) => `<line x1="0" x2="1000" y1="${Y(50).toFixed(1)}" y2="${Y(50).toFixed(1)}" stroke="#eef1f4" stroke-opacity=".45" stroke-dasharray="4 4" vector-effect="non-scaling-stroke"/>` + pline(bq.map((x, i) => [i / (bq.length - 1) * 1000, Y(x.bal)]), '#4cc2ff', 2.5) }) : ''}
      <div class="sub" style="font-size:13px">Zadnjih ${bq.length} ${voz(bq.length)}, prikazan delež leve noge. ${Math.abs(L - 50) <= 2 ? 'Razlika do 2 % je običajna.' : 'Razlika ' + fmt(Math.abs(100 - 2 * L), 0) + ' % je večja od običajne. Če traja, preveri nastavitev kolesa (višina sedeža, čevlji).'}${lt ? ' V zadnji četrtini vožnje ' + dShort(lt.date) + ' je bilo ' + Math.round(lt.balL4) + '/' + Math.round(100 - lt.balL4) + (Math.abs(lt.balL4 - 50) > Math.abs(L - 50) + 1 ? ', ko si utrujen, se razlika poveča.' : '.') : ''}</div>`;
  }
  // kadenca
  const cq = all.filter((x) => x.cadH && x.date > now - 30 * DAY);
  if (!cq.length) $('aCad').innerHTML = `<h2 style="font:700 24px var(--num)">Kadenca</h2>${empty('V zadnjih 30 dneh ni voženj z merjeno kadenco.')}`;
  else {
    const H = new Array(18).fill(0); for (const x of cq) x.cadH.forEach((v, i) => H[i] += v);
    let i0 = H.findIndex((v) => v > 0), i1 = 17 - H.slice().reverse().findIndex((v) => v > 0); i0 = Math.max(0, Math.min(i0, 6)); i1 = Math.max(i1, 13);
    const tot = H.reduce((u, v) => u + v, 0), mx = Math.max(...H.slice(i0, i1 + 1));
    const wavg = (k) => { let s_ = 0, w = 0; for (const x of cq) if (x[k] != null) { s_ += x[k] * x.time; w += x.time; } return w ? s_ / w : null; };
    const avg = cq.reduce((u, x) => u + (x.avgCad || 0) * x.time, 0) / cq.reduce((u, x) => u + (x.avgCad ? x.time : 0), 0), up = wavg('cadUp'), flat = wavg('cadFlat');
    $('aCad').innerHTML = `<h2 style="font:700 24px var(--num)">Kadenca</h2>
      <div class="kv3"><div style="flex:1"><small>Povprečje</small><b>${Math.round(avg)}</b></div><div style="flex:1"><small>V hrib</small><b style="color:#ffc93c">${up ? Math.round(up) : '–'}</b></div><div style="flex:1"><small>Na ravnem</small><b style="color:#4cc2ff">${flat ? Math.round(flat) : '–'}</b></div></div>
      <div style="display:flex;gap:4px;align-items:flex-end;height:170px">${H.slice(i0, i1 + 1).map((v, j) => { const b = 40 + (i0 + j) * 5; return `<div style="flex:1;display:flex;flex-direction:column;align-items:center;gap:3px"><span style="font-size:10px;color:#9aa4ae">${v / tot >= 0.01 ? Math.round(v / tot * 100) + '%' : ''}</span><div style="width:100%;height:${(v / mx * 130).toFixed(0)}px;border-radius:5px 5px 0 0;background:${b >= 80 && b < 95 ? '#3ddc84' : '#2c6b4e'}"></div><span style="font-size:10px;color:#7d8792">${b}</span></div>`; }).join('')}</div>
      <div class="sub" style="font-size:13px">Čas po kadenci (obr./min), zadnjih 30 dni. Svetlo zeleno je priporočeno območje 80–95.${up && up < 72 ? ' V hrib je kadenca nizka: lažja prestava bi razbremenila kolena.' : ''}</div>`;
  }
  // cone
  const zq = all.filter((x) => x.date > now - 30 * DAY), pz = new Array(7).fill(0), hz = new Array(5).fill(0);
  for (const x of zq) { if (x.pz && x.tssSrc !== 'hr') x.pz.forEach((v, i) => pz[i] += v); if (x.hz) x.hz.forEach((v, i) => hz[i] += v); }
  const pt = pz.reduce((u, v) => u + v, 0), ht = hz.reduce((u, v) => u + v, 0);
  const bar = (Z, a, t) => `<div class="hbar">${Z.map((z, i) => { const f = a[i] / t * 100; return f > 0 ? `<div style="width:${f}%;background:${z[2]}" title="${esc(z[1])}: ${Math.round(f)} %">${f >= 7 ? Math.round(f) + ' %' : ''}</div>` : ''; }).join('')}</div>`;
  if (!pt && !ht) $('aZq').innerHTML = `<h2 style="font:700 24px var(--num)">Čas v conah · zadnjih 30 dni</h2>${empty('V zadnjih 30 dneh ni voženj.')}`;
  else {
    const easy = pt ? (pz[0] + pz[1]) / pt * 100 : (hz[0] + hz[1]) / ht * 100, mid = pt ? pz[2] / pt * 100 : hz[2] / ht * 100, hard = 100 - easy - mid;
    $('aZq').innerHTML = `<h2 style="font:700 24px var(--num)">Čas v conah moči in utripa · zadnjih 30 dni</h2>
      ${pt ? `<div style="display:grid;grid-template-columns:100px minmax(0,1fr);gap:12px;align-items:center"><span class="sub">Moč</span>${bar(PZ, pz, pt)}</div>` : ''}
      ${ht ? `<div style="display:grid;grid-template-columns:100px minmax(0,1fr);gap:12px;align-items:center"><span class="sub">Srčni utrip</span>${bar(HZ, hz, ht)}</div>` : ''}
      <div class="legend" style="flex-wrap:wrap;gap:4px 12px">${PZ.map((z) => `<span><i style="background:${z[2]};height:10px;width:10px;margin:0 4px 0 0"></i>${esc(z[1])}</span>`).join('')}</div>
      <div class="note" style="flex-direction:column;gap:4px"><span>Razmerje: <b>${Math.round(easy)} % lahko</b> (Z1–Z2) · ${Math.round(mid)} % srednje (Z3) · <b>${Math.round(hard)} % trdo</b> (Z4+).</span><span class="sub" style="color:#c9d1d9">${easy >= 75 ? 'Dobro razmerje. Raziskave kažejo, da je najbolj učinkovito približno 80 % lahko in 20 % trdo.' : mid > 30 ? 'Veliko časa v srednji coni (tempo): utruja, a da manj napredka. Lahke vožnje naj bodo res lahke, trde pa res trde.' : 'Trdih vožnj je razmeroma veliko. Za napredek in regeneracijo je priporočeno približno 80 % lahko in 20 % trdo.'}</span></div>`;
  }
}

/* ---------- POTI ---------- */
function findClimbs(b) {
  const e = b.ele, st = b.step, n = b.n, out = [];
  let i = 0;
  while (i < n - 1) {
    let peak = i, j = i;
    while (j < n - 1) { j++; if (e[j] > e[peak]) peak = j; else if (e[peak] - e[j] > 12 || (j - peak) * st > 400) break; }
    const len = (peak - i) * st, gain = e[peak] - e[i];
    if (len >= 500 && gain / len >= 0.04 && (len >= 1000 || gain / len >= 0.06)) { out.push({ a: i * st, b: peak * st, i0: i, i1: peak, len, gain, g: gain / len }); i = peak + 1; }
    else i++;
  }
  return out.map((c, k) => Object.assign(c, { k: k + 1, name: 'Vzpon ' + (k + 1) }));
}
function climbTime(x, c, scale = 1) {
  const s = x.s; if (!s || !s.d || x.rev) return null;
  const n = s.d.length, step = x.time / n; let ia = -1;
  for (let i = 0; i < n; i++) { const d = s.d[i] * scale; if (ia < 0) { if (d >= c.a && d < c.a + 200) ia = i; } else if (d >= c.b) return (i - ia) * step; }
  return null;
}
S.rtSel = null;
function renderRt(p, all) {
  const cnt = new Map(); for (const x of all) if (x.routeId && !x.wo) cnt.set(x.routeId, (cnt.get(x.routeId) || 0) + 1);
  const rs = S.routes.slice().sort((a, b) => (cnt.get(b.id) || 0) - (cnt.get(a.id) || 0) || b.created - a.created);
  if (!rs.length) { $('aRtHead').innerHTML = empty('Ni shranjenih poti. Naloži pot v Knjižnici ali uvozi vožnjo s Karooja.'); $('aRtAtt').innerHTML = ''; $('aRtCl').innerHTML = ''; return; }
  if (!routeById(S.rtSel)) S.rtSel = rs[0].id;
  const r = routeById(S.rtSel), b = getBuilt(r), cl = findClimbs(b);
  const xs = all.filter((x) => x.routeId === r.id && !x.wo), att = xs.filter((x) => x.complete);
  const best = att.length ? att.reduce((u, x) => (x.time < u.time ? x : u)) : null, first = att.length ? att.reduce((u, x) => (x.date < u.date ? x : u)) : null;
  // profil
  const n = b.n, emn = b.minEle, emx = b.maxEle, lo = Math.floor((emn - 20) / 50) * 50, hi = Math.ceil((emx + 30) / 50) * 50, X = (i) => i / (n - 1) * 1000;
  const k = Math.max(1, Math.floor(n / 800)), yt = []; for (let v = Math.ceil(lo / 100) * 100; v < hi; v += Math.max(50, Math.round((hi - lo) / 4 / 50) * 50)) yt.push(v);
  const CC = ['#ffc93c', '#ff9d3d', '#ff7ab6', '#b58cff', '#4cc2ff', '#3ddc84'];
  const xt = []; const L = b.length / 1000, ks = L > 60 ? 10 : L > 25 ? 5 : L > 10 ? 2 : 1; for (let km = 0; km <= L; km += ks) xt.push([km / L, km + ' km']);
  const prof_ = chart({ h: 170, lo, hi, yt: yt.map((v) => v), xt, pl: 52, body: (Y) => {
    let d = 'M0,170'; for (let i = 0; i < n; i += k) d += ` L${X(i).toFixed(1)},${Y(b.ele[i]).toFixed(1)}`; d += ` L1000,${Y(b.ele[n - 1]).toFixed(1)} L1000,170 Z`;
    return `<path d="${d}" fill="#9aa4ae" opacity=".18"/>` + cl.map((c, q) => { let dd = `M${X(c.i0).toFixed(1)},170`; for (let i = c.i0; i <= c.i1; i += Math.max(1, Math.floor(k / 2))) dd += ` L${X(i).toFixed(1)},${Y(b.ele[i]).toFixed(1)}`; dd += ` L${X(c.i1).toFixed(1)},${Y(b.ele[c.i1]).toFixed(1)} L${X(c.i1).toFixed(1)},170 Z`; return `<path d="${dd}" fill="${CC[q % CC.length]}" opacity=".5"/>`; }).join('') + pline(Array.from({ length: Math.ceil(n / k) }, (_, q) => [X(q * k), Y(b.ele[q * k])]), '#c9d1d9', 1.5);
  } });
  const labels = cl.map((c, q) => `<span style="position:absolute;left:${((c.i0 + c.i1) / 2 / (n - 1) * 100).toFixed(1)}%;top:0;transform:translateX(-50%);font:600 12px Inter,sans-serif;color:${CC[q % CC.length]};white-space:nowrap">${c.k}</span>`).join('');
  $('aRtHead').innerHTML = `<div class="row between" style="flex-wrap:wrap;align-items:flex-end;gap:12px">
      <div style="flex:1;min-width:280px"><small class="sub" style="font-size:12px;letter-spacing:.03em">POT</small>
        <select id="rtSel" class="inp" style="height:48px;font:700 26px var(--num);color:var(--ink);max-width:520px;width:100%">${rs.map((q) => `<option value="${esc(q.id)}"${q.id === r.id ? ' selected' : ''}>${esc(q.name)}${cnt.get(q.id) ? ' (' + cnt.get(q.id) + '×)' : ''}</option>`).join('')}</select>
        <div class="sub" style="font-size:13px;margin-top:6px">${fmt(b.length / 1000)} km · ${thou(b.ascent)} m vzpona · prevoženo ${xs.length}-krat${xs.length > att.length ? ' (' + att.length + '-krat cela pot)' : ''} · ${cl.length ? cl.length + ' ' + (cl.length === 1 ? 'vzpon najden' : cl.length === 2 ? 'vzpona najdena' : cl.length < 5 ? 'vzponi najdeni' : 'vzponov najdenih') + ' samodejno' : 'brez izrazitih vzponov'}</div></div>
      <div class="kv3"><div><small>Najboljši čas</small><b style="color:#3ddc84">${best ? hms3(best.time) : '–'}</b></div><div><small>Napredek${first && first !== best ? ' od ' + dShort(first.date) : ''}</small><b>${best && first && first.time - best.time >= 30 ? '−' + (first.time - best.time >= 3600 ? hmin(first.time - best.time) : hms(first.time - best.time)) : '–'}</b></div></div></div>
    <div style="position:relative;height:16px;margin-left:52px;margin-right:8px">${labels}</div>${prof_}`;
  $('rtSel').addEventListener('change', () => { S.rtSel = $('rtSel').value; renderArchive(); });
  // poskusi
  if (!att.length) $('aRtAtt').innerHTML = `<h2 style="font:700 24px var(--num)">Vsi poskusi na tej poti</h2>${empty('Še ni prevožene cele poti. Čas se šteje, ko prevoziš celo pot v smeri naprej.')}`;
  else {
    const sorted = att.slice().sort((a, c) => c.date - a.date);
    const firstA = sorted[sorted.length - 1], lastA = sorted[0];
    const dp = Math.round((lastA.avgP || 0) - (firstA.avgP || 0)), dh = lastA.avgHr && firstA.avgHr ? Math.round(firstA.avgHr - lastA.avgHr) : null;
    $('aRtAtt').innerHTML = `<h2 style="font:700 24px var(--num)">Vsi poskusi na tej poti</h2>
      <div class="att" style="background:none;padding:0 10px;font-size:11px;color:#7d8792"><span>DATUM</span><span>ČAS (daljši trak = hitreje)</span><span>MOČ</span><span>UTRIP</span><span>VIR</span></div>
      <div style="display:flex;flex-direction:column;gap:6px;max-height:360px;overflow:auto">${sorted.map((x) => { const pr_ = x === best; return `<button class="att" data-id="${esc(x.id)}" style="${pr_ ? 'background:#1f2a1f' : ''}"><span>${dLong(x.date)}</span><span class="tb"><div style="width:${(best.time / x.time * 100).toFixed(0)}%;background:${pr_ ? '#3ddc84' : '#3a4552'};color:${pr_ ? '#0d1014' : '#eef1f4'}">${hms3(x.time)}${pr_ ? ' · rekord' : ''}</div></span><span style="color:#ffc93c">${x.avgP ? Math.round(x.avgP) + ' W' : '–'}</span><span style="color:#ff8a8d">${x.avgHr ? '♥ ' + Math.round(x.avgHr) : '–'}</span><span style="color:${x.src === 'karoo' ? '#4cc2ff' : '#3ddc84'}">${x.src === 'karoo' ? 'Karoo' : 'trenažer'}</span></button>`; }).join('')}</div>
      ${sorted.length >= 2 ? `<div class="note">Od ${dShort(firstA.date)}: ${dp ? '<b>' + sgn(dp) + ' W</b> povprečne moči' : 'enaka moč'}${dh != null ? ' pri <b>' + Math.abs(dh) + ' utripov ' + (dh >= 0 ? 'nižjem' : 'višjem') + '</b> srčnem utripu' : ''}.${dp > 0 && dh != null && dh >= 0 ? ' To je jasen napredek kondicije.' : ''}</div>` : ''}`;
    $('aRtAtt').querySelectorAll('[data-id]').forEach((q) => q.addEventListener('click', () => openRide(q.dataset.id)));
  }
  // vzponi
  if (!cl.length) { $('aRtCl').innerHTML = `<h2 style="font:700 24px var(--num)">Vzponi na tej poti</h2>${empty('Na tej poti ni vzponov, daljših od 1 km s povprečnim naklonom vsaj 4 %.')}`; return; }
  const fx = xs.filter((x) => !x.rev);
  const need = fx.filter((x) => x._partial);
  const draw = () => {
    if (S.rtSel !== r.id || S.atab !== 'rt') return;
    $('aRtCl').innerHTML = `<h2 style="font:700 24px var(--num)">Vzponi na tej poti</h2>` + cl.map((c, q) => {
      const ts = fx.map((x) => ({ x, t: climbTime(x, c) })).filter((o) => o.t).sort((u, v) => u.x.date - v.x.date);
      const bt = ts.length ? ts.reduce((u, o) => (o.t < u.t ? o : u)) : null, av = ts.length ? ts.reduce((u, o) => u + o.t, 0) / ts.length : null;
      const sp = ts.length >= 2 ? (() => { const mn = Math.min(...ts.map((o) => o.t)), mx = Math.max(...ts.map((o) => o.t)); return `<svg width="150" height="44" viewBox="0 0 150 44" aria-hidden="true">${`<polyline fill="none" stroke="${CC[q % CC.length]}" stroke-width="2.5" points="${ts.map((o, i) => (4 + i / (ts.length - 1) * 142).toFixed(1) + ',' + (6 + (o.t - mn) / Math.max(1, mx - mn) * 32).toFixed(1)).join(' ')}"/>`}</svg>`; })() : '<span class="sub" style="font-size:12px">premalo poskusov za graf</span>';
      return `<div class="clr"><div><b style="color:${CC[q % CC.length]}">${c.k} · ${esc(c.name)}</b><div class="sub" style="font-size:12px">km ${fmt(c.a / 1000, 1)}–${fmt(c.b / 1000, 1)} · ${fmt(c.len / 1000, 1)} km · ${fmt(c.g * 100, 1)} % · ↑ ${Math.round(c.gain)} m</div></div>
        <div class="row" style="gap:18px"><div><small class="sub" style="font-size:11px">REKORD</small><div style="font:700 26px/1 var(--num)">${bt ? hms(bt.t) : '–'}</div><div class="up" style="font-size:11px">${bt ? (bt.x.src === 'karoo' ? 'zunaj · ' : '') + dShort(bt.x.date) : ''}</div></div><div><small class="sub" style="font-size:11px">POVPREČJE</small><div style="font:700 26px/1 var(--num);color:#9aa4ae">${av ? hms(av) : '–'}</div></div></div>
        ${sp}<div class="sub" style="font-size:12px">${ts.length} ${ts.length === 1 ? 'vzpon' : ts.length === 2 ? 'vzpona' : ts.length < 5 ? 'vzponi' : 'vzponov'}${ts.length >= 2 && ts[0].t > ts[ts.length - 1].t ? '<br>hitrejši za ' + fmt((ts[0].t - ts[ts.length - 1].t) / ts[0].t * 100, 0) + ' %' : ''}</div></div>`;
    }).join('') + '<div class="sub" style="font-size:12px">Vzpon se zazna samodejno: vsaj 1 km s povprečnim naklonom vsaj 4 % (ali krajši in strmejši od 6 %). Šteje se vsak prevoz vzpona, tudi če nisi prevozil cele poti.</div>';
  };
  if (need.length) { $('aRtCl').innerHTML = `<h2 style="font:700 24px var(--num)">Vzponi na tej poti</h2>${empty('Nalagam podatke voženj …')}`; Promise.all(need.map(ensureFull)).then(draw); } else draw();
}

/* ---------- UVOZ S KAROOJA ---------- */
const FIT_EPOCH = 631065600;
function rideFromFit(recs, sess, p) {
  const rs = recs.filter((r) => r.t != null).sort((a, b) => a.t - b.t);
  if (rs.length < 60) throw new Error('vožnja je prekratka ali brez podatkov.');
  const out = []; let last = null, dAcc = 0, eLast = null;
  for (const r of rs) {
    if (last && r.t <= last.t) continue;
    const ele = r.alt != null ? r.alt : eLast; eLast = ele;
    const d = r.dist != null ? r.dist : dAcc + (r.speed || 0); dAcc = d;
    const cur = { t: r.t, ele: ele || 0, d, p: r.power || 0, hr: r.hr || null, cad: r.cad || null, v: r.speed || 0, bal: r.bal };
    if (last) { const gap = r.t - last.t; if (gap > 1 && gap <= 5) for (let k = 1; k < gap; k++) out.push(Object.assign({}, last, { t: last.t + k, d: last.d + (cur.d - last.d) * k / gap })); }
    out.push(cur); last = cur;
  }
  // samo gibanje: brez postankov
  const mv = out.filter((q) => q.v > 0.8 || q.p > 0);
  if (mv.length < 60) throw new Error('v datoteki ni dovolj gibanja.');
  const rec = mv.map((q) => ({ t: (q.t + FIT_EPOCH) * 1000, ele: q.ele, d: q.d, p: q.p, hr: q.hr, cad: q.cad, v: q.v, bal: q.bal }));
  const time = rec.length, dist = rec[rec.length - 1].d - rec[0].d;
  rec.forEach((q) => { q.d -= mv[0].d; });
  let climbed = sess && sess.ascent != null ? sess.ascent : null;
  if (climbed == null) { climbed = 0; let sm = rec[0].ele; for (const q of rec) { const ns = sm + (q.ele - sm) * 0.1; if (ns > sm) climbed += ns - sm; sm = ns; } }
  const hasP = rec.some((q) => q.p > 0);
  let kj = hasP ? rec.reduce((u, q) => u + q.p, 0) / 1000 : 0;
  if (!hasP) { const hs = rec.filter((q) => q.hr > 0); if (hs.length) kj = hs.reduce((u, q) => u + Math.max(0, (-55.0969 + 0.6309 * q.hr + 0.1988 * p.kg + 0.2017 * p.age) / 4.184 / 60), 0) * time / hs.length; }
  return { rec, time, dist, climbed, kj, date: rec[0].t, hasP, hasHr: rec.some((q) => q.hr > 0) };
}
function routeFromPoints(name, file, good, fit0) {
  const s = resamplePoints(good, 10);
  const r = { id: 'r' + Date.now() + Math.floor(Math.random() * 1000), name, file, created: Date.now(), fav: false, s };
  if (fit0 != null) r.fit0 = fit0;
  const b = finishRoute(s, S.set.smooth); r.length = b.length; r.ascent = b.ascent; r.maxGrade = b.maxGrade;
  built.set(r.id + '|0|' + S.set.smooth, b);
  return r;
}
let IMP = [];
$('impFit').addEventListener('change', async (e) => {
  const files = [...e.target.files]; e.target.value = ''; if (!files.length) return;
  const p = prof(); IMP = [];
  for (const f of files) {
    try {
      const { records, sessions } = parseFIT(await f.arrayBuffer());
      const R0 = rideFromFit(records, sessions[0], p);
      const dup = myRides(p.id).find((x) => Math.abs(x.date - R0.date) < 120000);
      IMP.push({ f, records, sess: sessions[0], R0, dup, name: niceName(f.name) });
    } catch (err) { IMP.push({ f, err: err.message }); }
  }
  $('impInfo').textContent = 'Vožnje bodo shranjene kolesarju ' + p.name + ' in štete v formo, rekorde in oceno FTP.';
  $('impList').innerHTML = IMP.map((q) => q.err ? `<div class="note" style="color:#ff8a8d">${esc(q.f.name)}: ${esc(q.err)}</div>` : `<div class="note" style="flex-direction:column;gap:6px;align-items:stretch"><span class="inp"><input class="impNm" data-k="${IMP.indexOf(q)}" value="${esc(q.name)}" maxlength="60" placeholder="npr. Sava – Bogenšperk – Sava" aria-label="Ime vožnje in poti"></span><span class="sub">${dLong(q.R0.date)} · ${hms3(q.R0.time)} · ${fmt(q.R0.dist / 1000)} km · ↑ ${thou(q.R0.climbed)} m · ${q.R0.hasP ? 'z močjo' : q.R0.hasHr ? 'brez moči, obremenitev iz utripa' : 'brez moči in utripa'}${q.dup ? ' · <span style="color:#ffb23d">že uvožena, bo preskočena</span>' : ''}</span></div>`).join('');
  $('impGo').disabled = !IMP.some((q) => !q.err && !q.dup);
  $('impDlg').showModal();
});
$('impNo').addEventListener('click', () => $('impDlg').close());
$('impGo').addEventListener('click', async () => {
  document.querySelectorAll('#impList .impNm').forEach((el) => { const q = IMP[+el.dataset.k]; if (q && el.value.trim()) q.name = el.value.trim(); });
  $('impDlg').close();
  const p = prof(), asRoute = $('impRoute').checked; let n = 0, nr = 0; const newIds = [];
  for (const q of IMP) {
    if (q.err || q.dup) continue;
    let route = null;
    if (asRoute) route = S.routes.find((r) => r.file && r.file.split(' · ')[0] === q.f.name) || null;
    if (asRoute && !route) {
      const good = q.records.filter((r) => r.lat != null && isFinite(r.lat) && r.lon != null && isFinite(r.lon) && r.alt != null);
      if (good.length > 50) { route = routeFromPoints(q.name, q.f.name, good, (q.records.find((x) => x.t != null) || {}).t); await dbPut('routes', route); S.routes.push(route); nr++; }
    }
    const R0 = q.R0;
    if (route && R0.dist > 0) { const sc = route.length / R0.dist; R0.rec.forEach((r) => { r.d *= sc; }); }
    const a = analyze(R0.rec, p, R0.time, R0.dist, R0.climbed, R0.kj);
    const ride = Object.assign({ id: 'k' + R0.date, routeId: route ? route.id : null, routeName: q.name, pid: p.id, date: R0.date, complete: !!route, rev: false, startX: 0, wo: null, src: 'karoo', file: q.f.name }, a);
    await dbPut('rides', ride); S.rides.push(ride); newIds.push(ride.id); n++;
  }
  const ms = milestones(p, myRides(p.id)).filter((m) => newIds.includes(m.rid));
  renderAll(); S.atab = 'ov'; renderArchive();
  toast('Uvoženo: ' + n + ' ' + voz(n) + (nr ? ' in ' + nr + ' ' + (nr === 1 ? 'pot' : nr === 2 ? 'poti' : 'poti') : '') + '.' + (ms.length ? ' Nov mejnik: ' + ms[0].title + '.' : ''), 7000);
});
