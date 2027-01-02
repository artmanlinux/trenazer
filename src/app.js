'use strict';
{
const APP_VERSION = '__VERSION__';
const $ = (id) => document.getElementById(id);
const fmt = (x, d = 1) => { if (x == null || !isFinite(x)) return '–'; let t = x.toFixed(d); if (/^-0(\.0+)?$/.test(t)) t = t.slice(1); return t.replace('.', ','); };
const thou = (x) => Math.round(x).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const hms = (s) => { s = Math.max(0, Math.floor(s)); const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, x = s % 60; return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(x).padStart(2, '0'); };
const hms3 = (s) => { s = Math.max(0, Math.floor(s)); return Math.floor(s / 3600) + ':' + String(Math.floor(s / 60) % 60).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0'); };
const COLORS = ['#ffc93c', '#4cc2ff', '#3ddc84', '#ff8a8d', '#b58cff', '#ff9d3d'];
const PZ = [[0.55, 'Z1 · Regeneracija', '#6b7480'], [0.75, 'Z2 · Vzdržljivost', '#4cc2ff'], [0.90, 'Z3 · Tempo', '#3ddc84'], [1.05, 'Z4 · Prag', '#ffd23d'], [1.20, 'Z5 · VO2max', '#ffb23d'], [1.50, 'Z6 · Anaerobna', '#ff5b4d'], [99, 'Z7 · Nevromišična', '#b58cff']];
const HZ = [[0.60, 'Z1 · Zelo lahko', '#6b7480'], [0.70, 'Z2 · Lahko', '#4cc2ff'], [0.80, 'Z3 · Zmerno', '#3ddc84'], [0.90, 'Z4 · Težko', '#ff8a3d'], [99, 'Z5 · Maksimalno', '#ff5b4d']];
const gradeColor = (g) => g < -0.02 ? '#4cc2ff' : g < 0.02 ? '#9adf7a' : g < 0.04 ? '#ffe46b' : g < 0.06 ? '#ffd23d' : g < 0.08 ? '#ffb23d' : g < 0.10 ? '#ff8a3d' : g < 0.13 ? '#ff5b4d' : '#d94b8f';
function toast(t, ms = 3500) { const el = $('toast'); el.textContent = t; el.classList.remove('hidden'); clearTimeout(toast.h); toast.h = setTimeout(() => el.classList.add('hidden'), ms); }

/* ---------------- storage ---------------- */
const LS = {
  get(k, d) { try { const v = localStorage.getItem('trz.' + k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem('trz.' + k, JSON.stringify(v)); } catch (e) { } }
};
let idb = null; const mem = { routes: new Map(), rides: new Map() };
function openDB() {
  return new Promise((res) => {
    try {
      const r = indexedDB.open('trenazer', 1);
      r.onupgradeneeded = () => { r.result.createObjectStore('routes', { keyPath: 'id' }); r.result.createObjectStore('rides', { keyPath: 'id' }); };
      r.onsuccess = () => { idb = r.result; res(); };
      r.onerror = () => res();
    } catch (e) { res(); }
  });
}
/* ---------------- NAS (skupni podatki) ---------------- */
const REMOTE = { on: false, fail: 0 };
async function remoteInit() {
  if (location.protocol === 'file:') return;
  try { const r = await fetch('api/ping', { cache: 'no-store' }); if (r.ok) { const j = await r.json(); REMOTE.on = !!j.ok; } } catch (e) { }
}
async function rGet(p) { const r = await fetch('api/' + p, { cache: 'no-store' }); if (r.status === 404) return null; if (!r.ok) throw new Error('NAS ' + r.status); return r.json(); }
function remoteFail(e) { REMOTE.fail++; console.warn('NAS', e); if (REMOTE.fail === 1 || REMOTE.fail % 10 === 0) toast('Shranjevanje na NAS ni uspelo. Podatki so za zdaj shranjeni v tem brskalniku.', 6000); syncStatus(); }
// čakalna vrsta sprememb, ki jih NAS ni sprejel (shranjena v brskalniku, telo se prebere ob ponovnem pošiljanju)
const outbox = () => LS.get('outbox', []);
function queue(op) { const q = outbox().filter((o) => o.path !== op.path); q.push(op); LS.set('outbox', q); syncStatus(); }
function unqueue(path) { const q = outbox(); const n = q.filter((o) => o.path !== path); if (n.length !== q.length) { LS.set('outbox', n); syncStatus(); } }
async function sendPut(p, obj) { const r = await fetch('api/' + p, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(obj) }); if (!r.ok) throw new Error('NAS ' + r.status); }
async function sendDel(p) { const r = await fetch('api/' + p, { method: 'DELETE' }); if (!r.ok) throw new Error('NAS ' + r.status); }
function rPut(p, obj, src) {
  if (!REMOTE.on) return Promise.resolve();
  return sendPut(p, obj).then(() => { REMOTE.fail = 0; unqueue(p); syncStatus(); }).catch((e) => { queue({ path: p, m: 'PUT', src: src || null }); remoteFail(e); });
}
function rDel(p) {
  if (!REMOTE.on) return Promise.resolve();
  return sendDel(p).then(() => { REMOTE.fail = 0; unqueue(p); syncStatus(); }).catch((e) => { queue({ path: p, m: 'DEL' }); remoteFail(e); });
}
// ponovno pošlji vse, kar čaka; telo vzemi iz lokalne kopije
async function flushOutbox() {
  if (!REMOTE.on || REMOTE.flushing) return;
  const q = outbox(); if (!q.length) return;
  REMOTE.flushing = true; let done = 0;
  try {
    for (const o of q) {
      if (o.m === 'DEL') await sendDel(o.path);
      else {
        let body;
        if (o.src && o.src.ls) body = LS.get(o.src.ls, null);
        else if (o.src && o.src.store) body = (await dbAllLocal(o.src.store)).find((x) => x.id === o.src.id);
        if (body === undefined) { unqueue(o.path); continue; }
        await sendPut(o.path, body);
      }
      unqueue(o.path); done++;
    }
    REMOTE.fail = 0;
    if (done) toast('NAS je spet dosegljiv: vse čakajoče spremembe (' + done + ') so shranjene na NAS.', 5000);
  } catch (e) { REMOTE.fail = Math.max(1, REMOTE.fail); }
  REMOTE.flushing = false; syncStatus();
}
setInterval(() => { if (outbox().length) flushOutbox(); }, 20000);
window.addEventListener('online', () => flushOutbox());
function syncStatus() { const el = document.getElementById('syncSt'); if (!el) return; const n = outbox().length; el.innerHTML = REMOTE.on ? (REMOTE.fail || n ? '<span style="color:#ffb23d">● NAS trenutno ni dosegljiv – ' + n + ' ' + (n === 1 ? 'sprememba čaka' : n === 2 ? 'spremembi čakata' : n < 5 ? 'spremembe čakajo' : 'sprememb čaka') + ' v tem brskalniku in ' + (n === 1 ? 'bo poslana' : n === 2 ? 'bosta poslani' : n < 5 ? 'bodo poslane' : 'bo poslanih') + ' samodejno</span>' : '<span style="color:#7ee2a0">● Podatki se shranjujejo na NAS in so skupni vsem računalnikom</span>') : '● Podatki so shranjeni samo v tem brskalniku (program ni odprt z NAS-a)'; }
// ob zagonu: NAS je glavni vir; lokalne podatke naložimo nanj samo prvič (preselitev)
async function dbAll(store) {
  const local = await dbAllLocal(store);
  if (!REMOTE.on) return local;
  let srv;
  try { srv = await rGet('col/' + store); } catch (e) { remoteFail(e); return local; }
  srv = srv || [];
  const mk = 'migrated.' + store, ids = new Set(srv.map((x) => x.id));
  if (!LS.get(mk, false)) { const up = local.filter((x) => !ids.has(x.id)); for (const x of up) await rPut('col/' + store + '/' + encodeURIComponent(x.id), x); srv = srv.concat(up); LS.set(mk, true); if (up.length) toast('Na NAS preneseno: ' + up.length + (store === 'routes' ? ' poti' : ' voženj') + ' iz tega brskalnika.', 5000); }
  if (store === 'routes') for (const x of srv) dbPutLocal(store, x);
  return srv;
}
async function ensureFull(x) {
  if (!x._partial || !REMOTE.on) return x;
  try { const f = await rGet('col/rides/' + encodeURIComponent(x.id)); if (f && f.s) { x.s = f.s; delete x._partial; } } catch (e) { remoteFail(e); }
  return x;
}
function dbAllLocal(store) {
  if (!idb) return Promise.resolve([...mem[store].values()]);
  return new Promise((res) => { const q = idb.transaction(store).objectStore(store).getAll(); q.onsuccess = () => res(q.result); q.onerror = () => res([]); });
}
function dbPut(store, v) { const pr = dbPutLocal(store, v); rPut('col/' + store + '/' + encodeURIComponent(v.id), v, { store, id: v.id }); return pr; }
function dbPutLocal(store, v) {
  mem[store].set(v.id, v);
  if (!idb) return Promise.resolve();
  return new Promise((res) => { const t = idb.transaction(store, 'readwrite'); t.objectStore(store).put(v); t.oncomplete = res; t.onerror = res; });
}
function dbDel(store, id) { rDel('col/' + store + '/' + encodeURIComponent(id)); return dbDelLocal(store, id); }
function dbDelLocal(store, id) {
  mem[store].delete(id);
  if (!idb) return Promise.resolve();
  return new Promise((res) => { const t = idb.transaction(store, 'readwrite'); t.objectStore(store).delete(id); t.oncomplete = res; t.onerror = res; });
}

/* ---------------- state ---------------- */
const S = {
  profiles: LS.get('profiles', [{ id: 'p1', name: 'Jaz', age: 40, kg: 75, ftp: 220, hr: null, bike: 8.5, color: COLORS[0] }]),
  who: LS.get('who', 'p1'),
  set: Object.assign({ srcP: 'pm', srcC: 'pm', strength: 50, routeId: null, demo: false, smooth: 0, pwin: 1, rev: false, startKm: 0 }, LS.get('settings', {})),
  routes: [], rides: [], rfilter: 0, rsel: null
};
const prof = () => S.profiles.find((p) => p.id === S.who) || S.profiles[0];
const hrMaxAge = (age) => Math.round(208 - 0.7 * age); // Tanaka (2001), natančnejša od 220 − starost
const hrMax = (p) => p.hr || hrMaxAge(p.age);
const spdOf = (p) => (p.spd != null ? p.spd : 100);
// popravek: prvi preizkus je pokazal, da je hitrost ~15 % previsoka
for (const p of S.profiles) if (p.spd == null) p.spd = 85;
const saveProfiles = () => { LS.set('profiles', S.profiles); LS.set('who', S.who); rPut('kv/profiles', S.profiles, { ls: 'profiles' }); };
function setMyWorkouts(list) { LS.set('workouts', list); rPut('kv/workouts', list, { ls: 'workouts' }); }
const saveSet = () => { LS.set('settings', S.set); clearTimeout(saveSet.h); saveSet.h = setTimeout(() => rPut('kv/settings', S.set, { ls: 'settings' }), 800); };
const routeById = (id) => S.routes.find((r) => r.id === id);
const built = new Map();
function ascFrom(b, xm) { // vzpon od razdalje xm do cilja
  if (!b._suf) { const a = new Float64Array(b.n); for (let i = b.n - 2; i >= 0; i--) a[i] = a[i + 1] + Math.max(0, b.ele[i + 1] - b.ele[i]); b._suf = a; }
  const i = Math.max(0, Math.min(b.n - 1, Math.floor(xm / b.step)));
  return b._suf[i];
}
function mapPath(b, W, H, pad) {
  let a = Infinity, z = -Infinity, lo = Infinity, hi = -Infinity;
  for (let i = 0; i < b.n; i++) { a = Math.min(a, b.lat[i]); z = Math.max(z, b.lat[i]); lo = Math.min(lo, b.lon[i]); hi = Math.max(hi, b.lon[i]); }
  const k = Math.cos((a + z) / 2 * Math.PI / 180), sx = (hi - lo) * k || 1e-6, sy = (z - a) || 1e-6, sc = Math.min((W - 2 * pad) / sx, (H - 2 * pad) / sy);
  const ox = (W - sx * sc) / 2, oy = (H - sy * sc) / 2, f = (la, ln) => [ox + (ln - lo) * k * sc, H - oy - (la - a) * sc];
  const st = Math.max(1, Math.floor(b.n / 300)); let d = '';
  for (let i = 0; i < b.n; i += st) { const p = f(b.lat[i], b.lon[i]); d += (i ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1); }
  return { d, f };
}
function getBuilt(r, rev) { const k = r.id + '|' + (rev ? 1 : 0) + '|' + S.set.smooth; if (!built.has(k)) built.set(k, finishRoute(rev ? reverseSamples(r.s) : r.s, S.set.smooth)); return built.get(k); }
function bestFor(routeId, pid) {
  const xs = S.rides.filter((x) => x.routeId === routeId && x.pid === pid && x.complete);
  return xs.length ? xs.reduce((a, b) => (b.time < a.time ? b : a)) : null;
}
function lastRide(routeId) { const xs = S.rides.filter((x) => x.routeId === routeId); return xs.length ? Math.max(...xs.map((x) => x.date)) : null; }
function ago(t) {
  if (!t) return 'še ne';
  const d = Math.floor((Date.now() - t) / 86400000);
  if (d < 1) return 'danes'; if (d < 2) return 'včeraj'; if (d < 7) return 'pred ' + d + ' dnevi';
  if (d < 30) { const w = Math.round(d / 7); return w === 1 ? 'pred 1 tednom' : 'pred ' + w + ' tedni'; }
  const m = Math.round(d / 30); return m === 1 ? 'pred 1 mesecem' : 'pred ' + m + ' meseci';
}

/* ---------------- speed for note ---------------- */
function steadySpeed(P, g, mass) { let v = 3; for (let i = 0; i < 3000; i++) v = stepSpeed(v, P, g, mass, 0.1); return v * 3.6; }

/* ---------------- setup view ---------------- */
function myRides(pid) { return S.rides.filter((x) => x.pid === (pid || prof().id)); }
function renderProfiles() {
  const w = prof();
  $('navAv').style.background = w.color; $('navAv').textContent = (w.name || '?')[0].toUpperCase(); $('navName').textContent = w.name;
  $('pTitle').textContent = 'Podatki: ' + w.name;
  $('fName').value = w.name; $('fAge').value = w.age; $('fKg').value = w.kg; $('fFtp').value = w.ftp; $('fHr').value = w.hr || ''; $('fHzB').value = w.hzBase || 'max'; $('fSex').value = w.sex || ''; $('fCm').value = w.cm || ''; $('fLthr').value = w.lthr || ''; $('fLthr').placeholder = 'ocena: ' + Math.round(0.89 * hrMax(w)); $('fBike').value = w.bike; $('fSpd').value = spdOf(w);
  $('fHr').placeholder = 'iz starosti: ' + hrMaxAge(w.age);
  const tot = w.kg + w.bike;
  $('pNote').innerHTML = `Skupna teža <b>${fmt(tot)} kg</b> (kolesar + kolo) določa hitrost v klanec in navzdol. Pri 250 W na 8 % klancu: <b>${fmt(steadySpeed(250, 0.08, tot) * spdOf(w) / 100)} km/h</b>${spdOf(w) !== 100 ? ' (hitrost ' + spdOf(w) + ' %)' : ''}. Cone moči iz FTP ${w.ftp} W, cone utripa iz: ${hzBaseLab(w)}${hzLthr(w) || w.hr ? '' : ' (208 − 0,7 × starost)'}. Cona 2: ${hzRange(w, 2).join('–')} utr/min.`;
  const wk = myRides().filter((x) => x.date > Date.now() - 7 * 86400000);
  const sum = (k) => wk.reduce((a, x) => a + (x[k] || 0), 0);
  $('pMini').innerHTML = `<div><small>Ta teden</small><b>${wk.length}</b> <span class="sub">${wk.length === 1 ? 'vožnja' : wk.length === 2 ? 'vožnji' : wk.length < 5 && wk.length ? 'vožnje' : 'voženj'}</span></div><div><small>Čas</small><b>${hms(sum('time')).replace(/:\d\d$/, '')}</b> <span class="sub">h:min</span></div><div><small>Razdalja</small><b>${fmt(sum('dist') / 1000, 0)}</b> <span class="sub">km</span></div><div><small>Vzpon</small><b>${thou(sum('climbed'))}</b> <span class="sub">m</span></div>`;
  $('pDel').disabled = S.profiles.length < 2;
  if (typeof renderFoodSetCard === 'function') renderFoodSetCard();
  if (typeof renderHealthSet === 'function') renderHealthSet();
}
function renderWho() {
  $('whoList').innerHTML = S.profiles.map((p) => {
    const rs = myRides(p.id), last = rs.length ? Math.max(...rs.map((x) => x.date)) : null;
    return `<button class="whoc" data-id="${esc(p.id)}"><span class="av" style="background:${p.color}">${esc((p.name || '?')[0].toUpperCase())}</span><b>${esc(p.name)}${p.pin ? ' 🔒' : ''}</b><small>${rs.length} ${rs.length === 1 ? 'vožnja' : rs.length === 2 ? 'vožnji' : rs.length > 2 && rs.length < 5 ? 'vožnje' : 'voženj'} · zadnjič ${ago(last)}</small><small>FTP ${p.ftp} W · ${fmt(p.kg, p.kg % 1 ? 1 : 0)} kg</small></button>`;
  }).join('') + '<button class="whoc add" id="pAdd"><span class="av" style="background:#232a33;color:#9aa4ae">+</span>Dodaj kolesarja</button>';
}
$('whoList').addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.id === 'pAdd') {
    const id = 'p' + Date.now();
    S.profiles.push({ id, name: 'Kolesar ' + (S.profiles.length + 1), age: 35, kg: 70, ftp: 200, hr: null, bike: 8.5, spd: 85, color: COLORS[S.profiles.length % COLORS.length] });
    S.who = id; saveProfiles(); renderAll(); showView('settings'); $('fName').focus(); $('fName').select(); toast('Nov kolesar: vpiši ime, starost, težo in FTP.'); return;
  }
  const q = S.profiles.find((x) => x.id === b.dataset.id), go = () => { S.who = q.id; saveProfiles(); renderAll(); showView('train'); };
  if (q && q.pin && !S.pinOk[q.id]) askPin(q, go); else go();
});
$('navWho').addEventListener('click', () => { renderWho(); showView('who'); });
const num = (v, lo, hi, d) => { const x = parseFloat(String(v).replace(',', '.')); return isFinite(x) ? Math.min(hi, Math.max(lo, x)) : d; };
for (const id of ['fName', 'fAge', 'fKg', 'fFtp', 'fHr', 'fBike', 'fSpd', 'fSex', 'fCm', 'fLthr', 'fHzB']) {
  $(id).addEventListener('change', () => {
    const p = prof();
    p.name = $('fName').value.trim() || p.name;
    p.age = Math.round(num($('fAge').value, 5, 99, p.age));
    const kg0 = p.kg; p.kg = num($('fKg').value, 20, 200, p.kg); if (p.kg !== kg0) addBody(p.id, 'w', p.kg);
    p.ftp = Math.round(num($('fFtp').value, 50, 600, p.ftp));
    p.hr = $('fHr').value.trim() ? Math.round(num($('fHr').value, 100, 230, 180)) : null;
    p.bike = num($('fBike').value, 3, 40, p.bike);
    p.spd = Math.round(num($('fSpd').value, 60, 120, spdOf(p)));
    p.hzBase = $('fHzB').value === 'lthr' ? 'lthr' : undefined;
    p.sex = $('fSex').value || undefined; p.cm = $('fCm').value.trim() ? Math.round(num($('fCm').value, 100, 230, 175)) : undefined; p.lthr = $('fLthr').value.trim() ? Math.round(num($('fLthr').value, 90, 220, 160)) : undefined;
    saveProfiles(); renderProfiles();
  });
}
$('pDel').addEventListener('click', () => {
  if (S.profiles.length < 2) return;
  const p = prof();
  if (!$('pDel').dataset.armed) { $('pDel').dataset.armed = 1; $('pDel').textContent = 'Res izbriši ' + p.name + ' in vse njegove vožnje?'; setTimeout(() => { delete $('pDel').dataset.armed; $('pDel').textContent = 'Izbriši kolesarja'; }, 3000); return; }
  delete $('pDel').dataset.armed; $('pDel').textContent = 'Izbriši kolesarja';
  S.profiles = S.profiles.filter((x) => x.id !== p.id); S.who = S.profiles[0].id; saveProfiles();
  for (const r of myRides(p.id)) dbDel('rides', r.id);
  S.rides = S.rides.filter((x) => x.pid !== p.id);
  renderWho(); showView('who');
});
function segInit(id, key) {
  const el = $(id);
  const paint = () => el.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.v === S.set[key]));
  el.addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; S.set[key] = b.dataset.v; saveSet(); paint(); });
  paint();
}
segInit('srcP', 'srcP'); segInit('srcC', 'srcC');
function segNum(id, key, after) {
  const el = $(id), paint = () => el.querySelectorAll('button').forEach((b) => b.classList.toggle('on', +b.dataset.v === S.set[key]));
  el.addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; S.set[key] = +b.dataset.v; saveSet(); paint(); if (after) after(); });
  paint();
}
segNum('pwinSeg', 'pwin');
segNum('smSeg', 'smooth', () => { built.clear(); renderRouteSel(); renderRoutes(); });
$('str').value = S.set.strength; $('strV').textContent = S.set.strength + ' %';
$('str').addEventListener('input', () => { S.set.strength = +$('str').value; $('strV').textContent = S.set.strength + ' %'; saveSet(); });
$('demo').checked = S.set.demo;
$('demo').addEventListener('change', () => { S.set.demo = $('demo').checked; saveSet(); updateStart(); renderTrDev(); renderWorkouts(); });

function profilePath(r, W, H) {
  const n = r.n, k = Math.max(1, Math.floor(n / 300));
  const lo = r.minEle - (r.maxEle - r.minEle) * 0.15 - 5, hi = r.maxEle + 5;
  let d = '';
  for (let i = 0; i < n; i += k) d += (i ? 'L' : 'M') + (W * i / (n - 1)).toFixed(1) + ' ' + (H - (r.ele[i] - lo) / (hi - lo) * H).toFixed(1);
  return d + ` L${W} ${H} L0 ${H} Z`;
}
function renderRouteSel() {
  const r = routeById(S.set.routeId);
  if (!r) { $('rSel').innerHTML = '<div class="sub">Še ni izbrane poti. Naloži FIT ali GPX datoteko s Karooja.</div>'; updateStart(); return; }
  const b = getBuilt(r, S.set.rev), best = bestFor(r.id, prof().id), maxKm = Math.max(0, Math.floor((b.length - 200) / 100) / 10);
  if (S.set.startKm > maxKm) S.set.startKm = 0;
  const sx = S.set.startKm * 1000;
  const mp = mapPath(b, 400, 200, 14), fin = mp.f(b.lat[b.n - 1], b.lon[b.n - 1]);
  $('rSel').innerHTML = `<div class="nm">${esc(r.name)}${S.set.rev ? ' <span style="font-size:.6em;color:var(--acc)">obratno</span>' : ''}</div><div class="sub" style="font-size:13px">${esc(r.file)}</div>
    <svg viewBox="0 0 400 200" style="width:100%;height:200px;display:block;background:var(--bg);border-radius:10px" aria-label="Obris poti z začetno točko"><path d="${mp.d}" fill="none" stroke="#ffc93c" stroke-width="4" stroke-linejoin="round"/><path id="spDone" d="" fill="none" stroke="#3a4450" stroke-width="4" stroke-linejoin="round"/><circle cx="${fin[0].toFixed(1)}" cy="${fin[1].toFixed(1)}" r="6" fill="#e5484d" stroke="#fff" stroke-width="2"/><circle id="spDot" r="7" fill="#fff" stroke="#15110a" stroke-width="3"/></svg>
    <div style="position:relative"><svg viewBox="0 0 400 110" preserveAspectRatio="none" aria-hidden="true" style="width:100%;height:110px;display:block;background:var(--bg);border-radius:10px"><path d="${profilePath(b, 400, 110)}" fill="#ffc93c" opacity=".85"/></svg><div id="spShade" style="position:absolute;top:0;bottom:0;left:0;background:rgba(13,16,20,.72);border-right:2px solid #fff;border-radius:10px 0 0 10px"></div><span id="spLab" style="position:absolute;top:6px;font-size:13px;color:#fff;white-space:nowrap"></span><span style="position:absolute;right:8px;top:4px;font-size:12px;color:#c9d1d9">${thou(b.maxEle)} m</span><span style="position:absolute;left:8px;bottom:4px;font-size:12px;color:#eef1f4;text-shadow:0 1px 2px #000">${thou(b.minEle)} m</span></div>
    <div class="stats3"><div><small>Do cilja</small><b id="spKm"></b></div><div><small>Vzpon do cilja</small><b id="spUp"></b></div><div><small>Najbolj strmo</small><b>${fmt(b.maxGrade * 100, 0)} %</b></div></div>
    <div class="row between"><span>Smer</span><div class="seg" id="dirSeg"><button data-v="0" class="${S.set.rev ? '' : 'on'}">Naprej</button><button data-v="1" class="${S.set.rev ? 'on' : ''}">Obratno</button></div></div>
    <label class="field" style="font-size:14px;color:#c9d1d9"><span class="row between"><span>Začni pri</span><b id="skV" style="color:var(--acc)"></b></span><input id="sk" class="range" type="range" min="0" max="${maxKm}" step="0.1" value="${S.set.startKm}" aria-label="Začni pri kilometru"></label>
    <div class="sub" style="font-size:13px">${S.set.rev || sx ? 'Najboljši čas se šteje samo za celo pot v smeri naprej.' : best ? 'Tvoj najboljši čas: <b style="color:var(--ink)">' + hms3(best.time) + '</b>' : 'To pot boš vozil prvič.'}</div>`
    + hrmSelHtml()
    + (r.video ? `<div class="row between" style="flex-wrap:wrap;gap:8px;background:var(--card2);border-radius:12px;padding:8px 12px"><span style="font-size:14px">🎬 Zaslon med vožnjo</span>${S.set.rev ? '<span class="sub" style="font-size:13px">video se pri obratni smeri ne predvaja</span>' : `<div class="seg" id="vsSeg"><button data-v="video" class="${S.set.vscreen !== 'classic' ? 'on' : ''}">Z videom</button><button data-v="classic" class="${S.set.vscreen === 'classic' ? 'on' : ''}">Brez videa</button></div>`}</div>` : '');
  const preview = () => {
    const km = S.set.startKm, xm = km * 1000, pos = routeAt(b, xm), pt = mp.f(pos.lat, pos.lon), frac = xm / b.length;
    $('spDot').setAttribute('cx', pt[0].toFixed(1)); $('spDot').setAttribute('cy', pt[1].toFixed(1));
    let d = ''; const st = Math.max(1, Math.floor(b.n / 300)); for (let i = 0; i * b.step <= xm; i += st) { const q = mp.f(b.lat[i], b.lon[i]); d += (i ? 'L' : 'M') + q[0].toFixed(1) + ' ' + q[1].toFixed(1); }
    $('spDone').setAttribute('d', xm > 0 ? d : ''); $('spDone').setAttribute('stroke', '#3a4450');
    $('spShade').style.width = (frac * 100).toFixed(2) + '%'; $('spShade').style.display = xm > 0 ? 'block' : 'none';
    const lab = $('spLab'); lab.textContent = xm > 0 ? fmt(km) + ' km · ' + thou(pos.ele) + ' m' : ''; lab.style.left = frac > 0.6 ? '' : 'calc(' + (frac * 100).toFixed(1) + '% + 6px)'; lab.style.right = frac > 0.6 ? 'calc(' + ((1 - frac) * 100).toFixed(1) + '% + 6px)' : '';
    $('spKm').textContent = fmt((b.length - xm) / 1000) + ' km'; $('spUp').textContent = '↑ ' + thou(ascFrom(b, xm)) + ' m';
    $('skV').textContent = km ? fmt(km) + ' km' : 'začetku';
  };
  preview();
  hrmSelBind();
  if ($('vsSeg')) $('vsSeg').addEventListener('click', (e) => { const bt = e.target.closest('button'); if (!bt) return; S.set.vscreen = bt.dataset.v; saveSet(); renderRouteSel(); });
  $('dirSeg').addEventListener('click', (e) => { const bt = e.target.closest('button'); if (!bt) return; S.set.rev = bt.dataset.v === '1'; S.set.startKm = 0; saveSet(); renderRouteSel(); });
  $('sk').addEventListener('input', () => { S.set.startKm = +$('sk').value; preview(); });
  $('sk').addEventListener('change', () => { saveSet(); renderRouteSel(); });
  updateStart();
}
function updateStart() {
  const r = routeById(S.set.routeId);
  const hasPower = BT.tr.connected || BT.pm.connected || S.set.demo;
  $('start').disabled = !r || !hasPower;
  $('start').textContent = 'Začni vožnjo · ' + prof().name;
  $('startNote').textContent = !r ? 'Najprej izberi ali naloži pot.' : !hasPower ? 'Poveži trenažer ali merilec moči, ali vklopi testni način.' : !BT.tr.connected && !S.set.demo ? 'Trenažer ni povezan: naklona ne bo čutiti, vožnja pa bo delovala.' : '';
}

/* ---------------- loading routes ---------------- */
function niceName(file) {
  const base = file.replace(/\.(fit|gpx|xml)$/i, '');
  const m = base.match(/(Morning|Afternoon|Evening|Night|Lunch)_Ride-(\d{4})-(\d{2})-(\d{2})/i);
  if (m) { const w = { morning: 'Jutranja', afternoon: 'Popoldanska', evening: 'Večerna', night: 'Nočna', lunch: 'Opoldanska' }[m[1].toLowerCase()]; return w + ' vožnja ' + (+m[4]) + '. ' + (+m[3]) + '. ' + m[2]; }
  return base.replace(/^Karoo-/, '').replace(/[_-]+/g, ' ').trim() || 'Pot';
}
// GPX brez višin: višine dobimo iz javnega modela terena (Open-Meteo, 90 m), vsakih 100 m
async function fillElevation(s) {
  const n = s.lat.length, every = 10, idx = [];
  for (let i = 0; i < n; i += every) idx.push(i);
  if (idx[idx.length - 1] !== n - 1) idx.push(n - 1);
  const val = new Array(idx.length);
  for (let k = 0; k < idx.length; k += 100) {
    const part = idx.slice(k, k + 100);
    const url = 'https://api.open-meteo.com/v1/elevation?latitude=' + part.map((i) => s.lat[i].toFixed(5)).join(',') + '&longitude=' + part.map((i) => s.lon[i].toFixed(5)).join(',');
    const res = await fetch(url);
    if (!res.ok) throw new Error('strežnik višin ni odgovoril (' + res.status + ')');
    const j = await res.json();
    if (!j.elevation || j.elevation.length !== part.length) throw new Error('nepričakovan odgovor strežnika višin');
    j.elevation.forEach((e, q) => { val[k + q] = e; });
  }
  for (let q = 0; q < idx.length - 1; q++) {
    const a = idx[q], b = idx[q + 1];
    for (let i = a; i <= b; i++) s.ele[i] = +(val[q] + (val[q + 1] - val[q]) * (i - a) / Math.max(1, b - a)).toFixed(1);
  }
}
function showLoadErr(msg) { $('loadErr').textContent = msg; toast(msg, 8000); }
async function loadFiles(files) {
  $('loadErr').textContent = '';
  let last = null; const added = [];
  for (const f of files) {
    try {
      let pts, note = '';
      if (/\.(gpx|xml)$/i.test(f.name)) pts = parseGPX(await f.text());
      else if (/\.fit$/i.test(f.name)) pts = parseFIT(await f.arrayBuffer()).records;
      else throw new Error('podprti sta samo FIT in GPX datoteki.');
      const fp = /\.fit$/i.test(f.name) ? pts.find((p) => p.t != null) : null, fit0 = fp ? fp.t : null;
      const good = pts.filter((p) => p.lat != null && isFinite(p.lat) && p.lon != null && isFinite(p.lon));
      if (good.length < 2) throw new Error('v datoteki ni GPS točk.');
      const withEle = good.filter((p) => p.alt != null).length;
      let s;
      if (withEle < good.length * 0.5) {
        s = resamplePoints(good.map((p) => Object.assign({}, p, { alt: 0 })), 10);
        toast(f.name + ': v datoteki ni višin, prenašam jih iz modela terena …', 6000);
        try { await fillElevation(s); note = 'višine iz modela terena (Open-Meteo)'; }
        catch (e) { note = 'brez višin (ravna pot)'; showLoadErr(f.name + ': višin ni bilo mogoče prenesti (' + e.message + '). Pot je naložena kot ravna.'); }
      } else s = resamplePoints(good, 10);
      const r = { id: 'r' + Date.now() + Math.floor(Math.random() * 1000), name: niceName(f.name), file: f.name + (note ? ' · ' + note : ''), created: Date.now(), fav: false, s };
      if (fit0 != null) r.fit0 = fit0;
      const b = finishRoute(s, S.set.smooth);
      r.length = b.length; r.ascent = b.ascent; r.maxGrade = b.maxGrade;
      await dbPut('routes', r); S.routes.push(r); built.set(r.id + '|0|' + S.set.smooth, b); last = r; added.push(r);
    } catch (e) { showLoadErr(f.name + ': ' + e.message); }
  }
  if (last) { S.set.routeId = last.id; S.set.startKm = 0; S.rsel = last.id; saveSet(); toast('Pot naložena: ' + last.name + (/brez višin/.test(last.file) ? ' · višin ni bilo mogoče prenesti, zato je pot ravna' : /modela terena/.test(last.file) ? ' · višine iz modela terena' : ''), 8000); }
  renderRouteSel(); renderRoutes(); renderTrainList();
  if (added.length) askRouteNames(added);
}
$('file').addEventListener('change', (e) => { loadFiles([...e.target.files]); e.target.value = ''; });
$('file2').addEventListener('change', (e) => { loadFiles([...e.target.files]); e.target.value = ''; });
const drop = $('drop');
drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
drop.addEventListener('dragleave', () => drop.classList.remove('over'));
drop.addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('over'); loadFiles([...e.dataTransfer.files]); });

// ob uvozu vpraša za ime poti (npr. Sava – Bogenšperk – Sava)
function askRouteNames(rs) {
  $('nmList').innerHTML = rs.map((r, i) => `<label class="field">${rs.length > 1 ? esc(r.file.split(' · ')[0]) : 'Ime poti'}<span class="inp"><input data-i="${i}" value="${esc(r.name)}" maxlength="60" placeholder="npr. Sava – Bogenšperk – Sava"></span><span class="sub" style="font-size:12px">${fmt(r.length / 1000)} km · ↑ ${thou(r.ascent)} m</span></label>`).join('');
  $('nmDlg').showModal();
  const inp = $('nmList').querySelector('input'); if (inp) { inp.focus(); inp.select(); }
  $('nmCancel').onclick = async () => {
    for (const r of rs) { await dbDel('routes', r.id); for (const k of [...built.keys()]) if (k.startsWith(r.id + '|')) built.delete(k); }
    S.routes = S.routes.filter((x) => !rs.includes(x));
    if (rs.some((r) => r.id === S.set.routeId)) { S.set.routeId = S.routes.length ? S.routes[S.routes.length - 1].id : null; saveSet(); }
    if (rs.some((r) => r.id === S.rsel)) S.rsel = S.set.routeId;
    $('nmDlg').close(); renderRouteSel(); renderRoutes(); renderTrainList(); toast(rs.length === 1 ? 'Pot ni shranjena.' : 'Poti niso shranjene.');
  };
  $('nmGo').onclick = async () => {
    for (const el of $('nmList').querySelectorAll('input')) { const r = rs[+el.dataset.i], v = el.value.trim(); if (v && v !== r.name) { r.name = v; await dbPut('routes', r); } }
    $('nmDlg').close(); renderRouteSel(); renderRoutes(); renderTrainList();
  };
}
$('nmNo').addEventListener('click', () => $('nmDlg').close());
$('nmList').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); $('nmGo').click(); } });

/* ---------------- routes view ---------------- */
const FILT = ['Vse', 'Klanci', 'Ravninske', 'Priljubljene'];
function showView(v) {
  if (v !== 'who' && S.profiles && prof().pin && !(S.pinOk || {})[S.who]) { renderWho(); v = 'who'; }
  if (v !== 'ride' && typeof vidStop === 'function') vidStop();
  for (const id of ['who', 'train', 'library', 'settings', 'weditor', 'archive', 'ride', 'nas', 'food']) $(id).classList.toggle('hidden', id !== v);
  if (v === 'food' && typeof renderFood === 'function') renderFood();
  if (v === 'nas' && typeof renderNas === 'function') renderNas();
  $('nav').classList.toggle('hidden', v === 'who' || v === 'ride');
  document.querySelectorAll('.tabs button').forEach((b) => b.classList.toggle('on', b.dataset.v === v));
  window.scrollTo(0, 0);
}
function renderAll() { renderProfiles(); renderResume(); renderRouteSel(); renderTrainList(); renderTrDev(); renderRoutes(); renderArchive(); renderWorkouts(); renderLibWorkouts(); setTrMode(S.trMode); setLibTab(S.libTab); }
document.querySelector('.tabs').addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.v === 'library') { S.rsel = S.rsel || S.set.routeId || (S.routes[0] && S.routes[0].id); renderRoutes(); renderLibWorkouts(); }
  if (b.dataset.v === 'archive') renderArchive();
  if (b.dataset.v === 'train') { renderProfiles(); renderResume(); renderRouteSel(); renderTrainList(); renderTrDev(); renderWorkouts(); }
  if (b.dataset.v === 'settings') renderProfiles();
  showView(b.dataset.v);
});
/* vadba: izbira poti ali vadbe */
S.trMode = LS.get('trMode', 'route'); S.libTab = 'routes';
function setTrMode(m) { S.trMode = m; LS.set('trMode', m); $('trRoute').classList.toggle('hidden', m !== 'route'); $('trWo').classList.toggle('hidden', m !== 'wo'); $('trMode').querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.v === m)); }
$('trMode').addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; setTrMode(b.dataset.v); if (b.dataset.v === 'wo') renderWorkouts(); });
function setLibTab(t) { S.libTab = t; $('libRoutes').classList.toggle('hidden', t !== 'routes'); $('libWos').classList.toggle('hidden', t !== 'workouts'); $('libTab').querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.v === t)); }
$('libTab').addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; setLibTab(b.dataset.v); if (b.dataset.v === 'workouts') renderLibWorkouts(); else renderRoutes(); });
$('tq').addEventListener('input', () => renderTrainList());
function renderTrainList() {
  const q = $('tq').value.trim().toLowerCase(), p = prof();
  const list = S.routes.filter((r) => !q || r.name.toLowerCase().includes(q)).sort((a, b) => (b.fav - a.fav) || ((lastRide(b.id) || b.created) - (lastRide(a.id) || a.created)));
  $('trList').innerHTML = list.length ? list.map((r) => { const b = getBuilt(r), best = bestFor(r.id, p.id); return `<button class="woc${r.id === S.set.routeId ? ' on' : ''}" data-id="${esc(r.id)}"><span class="top"><b>${r.fav ? '<span style="color:var(--acc)">★</span> ' : ''}${esc(r.name)}</b><span>${ago(lastRide(r.id))}</span></span><svg viewBox="0 0 400 38" preserveAspectRatio="none" style="width:100%;height:38px;display:block;border-radius:6px;background:var(--bg)" aria-hidden="true"><path d="${profilePath(b, 400, 38)}" fill="#ffc93c" opacity=".85"/></svg><span class="meta">${fmt(b.length / 1000)} km · ↑ ${thou(b.ascent)} m · do ${fmt(b.maxGrade * 100, 0)} %${best ? ' · najboljši ' + hms3(best.time) : ''}</span></button>`; }).join('') : '<div class="empty">Ni poti. Naloži FIT ali GPX datoteko s Karooja spodaj ali v Knjižnici.</div>';
}
$('trList').addEventListener('click', (e) => { const b = e.target.closest('.woc'); if (!b) return; S.set.routeId = b.dataset.id; S.set.startKm = 0; saveSet(); renderTrainList(); renderRouteSel(); });
function renderTrDev() {
  const items = [['Trenažer', BT.tr.connected], ['Merilec moči', BT.pm.connected], ['Kadenca', BT.cd.connected], ['Utrip', BT.hr.connected]];
  $('trDev').innerHTML = (S.set.demo ? '<span class="pill">Testni način</span>' : '') + items.map(([n, on]) => `<span class="row" style="gap:6px;font-size:13px;color:${on ? '#7ee2a0' : '#9aa4ae'}"><span class="dot${on ? ' on' : ''}"></span>${n}</span>`).join('') + '<a href="#" id="toSet" style="font-size:13px;margin-left:auto">Naprave →</a>';
  $('toSet').addEventListener('click', (e) => { e.preventDefault(); renderProfiles(); showView('settings'); });
}
$('pAdd2').addEventListener('click', () => { const id = 'p' + Date.now(); S.profiles.push({ id, name: 'Kolesar ' + (S.profiles.length + 1), age: 35, kg: 70, ftp: 200, hr: null, bike: 8.5, spd: 85, color: COLORS[S.profiles.length % COLORS.length] }); S.who = id; saveProfiles(); renderAll(); $('fName').focus(); $('fName').select(); toast('Nov kolesar: vpiši ime, starost, težo in FTP.'); });
$('q').addEventListener('input', () => renderRoutes());
function renderRoutes() {
  $('filt').innerHTML = FILT.map((f, i) => `<button class="chip${i === S.rfilter ? ' on' : ''}" data-i="${i}">${f}</button>`).join('');
  const q = $('q').value.trim().toLowerCase();
  const keep = [() => true, (r) => r.maxGrade >= 0.06, (r) => r.maxGrade < 0.06, (r) => r.fav][S.rfilter];
  const list = S.routes.filter((r) => keep(r) && (!q || r.name.toLowerCase().includes(q))).sort((a, b) => (lastRide(b.id) || b.created) - (lastRide(a.id) || a.created));
  $('rCount').textContent = list.length + (list.length === 1 ? ' pot' : ' poti') + ' · najboljši časi za: ' + prof().name;
  $('rList').innerHTML = list.length ? list.map((r) => {
    const best = bestFor(r.id, prof().id);
    return `<div class="rrow${r.id === S.rsel ? ' on' : ''}" data-id="${esc(r.id)}" role="button" tabindex="0"><button class="star${r.fav ? ' on' : ''}" data-star="${esc(r.id)}" aria-label="${r.fav ? 'Odstrani iz priljubljenih' : 'Dodaj med priljubljene'}">★</button><span class="nm">${esc(r.name)}</span><span class="r">${fmt(r.length / 1000)} km</span><span class="r">↑ ${thou(r.ascent)} m</span><span class="r" style="color:${r.maxGrade >= 0.1 ? '#ff8a3d' : 'inherit'}">${fmt(r.maxGrade * 100, 0)} %</span><span class="r">${best ? hms3(best.time) : '–'}</span><span class="r sub">${ago(lastRide(r.id))}</span></div>`;
  }).join('') : '<div class="sub" style="padding:20px">Ni poti. Naloži FIT ali GPX datoteko s Karooja.</div>';
  renderDetail();
}
$('filt').addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; S.rfilter = +b.dataset.i; renderRoutes(); });
$('rList').addEventListener('click', async (e) => {
  const st = e.target.closest('[data-star]');
  if (st) { const r = routeById(st.dataset.star); r.fav = !r.fav; await dbPut('routes', r); renderRoutes(); return; }
  const row = e.target.closest('.rrow'); if (!row) return; S.rsel = row.dataset.id; renderRoutes();
});
$('rList').addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.classList.contains('rrow')) { S.rsel = e.target.dataset.id; renderRoutes(); } });
function renderDetail() {
  const r = routeById(S.rsel);
  if (!r) { $('rDet').innerHTML = '<div class="sub">Izberi pot na seznamu.</div>'; return; }
  const b = getBuilt(r);
  const times = S.profiles.map((p) => { const x = bestFor(r.id, p.id); return `<div class="row"><span class="av s" style="background:${p.color}">${esc(p.name[0].toUpperCase())}</span><span style="flex:1">${esc(p.name)}</span><b>${x ? hms3(x.time) : '–'}</b><span class="sub" style="width:100px;text-align:right;font-size:13px">${x ? 'povp. ' + Math.round(x.avgP) + ' W' : 'še ni vozil'}</span></div>`; }).join('');
  $('rDet').innerHTML = `<label class="field">Ime poti<span class="inp"><input id="rnm" value="${esc(r.name)}" maxlength="60"></span></label>
    <div class="sub" style="font-size:13px">${esc(r.file)} · naloženo ${new Date(r.created).toLocaleDateString('sl-SI')}</div>
    <svg viewBox="0 0 400 110" preserveAspectRatio="none" style="width:100%;height:110px" aria-hidden="true"><path d="${profilePath(b, 400, 110)}" fill="#ffc93c" opacity=".85"/></svg>
    <div class="stats3"><div class="rsel" style="padding:10px"><small style="color:var(--mute);font-size:12px">Dolžina</small><b>${fmt(b.length / 1000)} km</b></div><div class="rsel" style="padding:10px"><small style="color:var(--mute);font-size:12px">Vzpon</small><b>↑ ${thou(b.ascent)} m</b></div><div class="rsel" style="padding:10px"><small style="color:var(--mute);font-size:12px">Najbolj strmo</small><b>${fmt(b.maxGrade * 100, 0)} %</b></div></div>
    <div style="font-size:14px;color:var(--mute);font-weight:500">Najboljši časi</div><div class="times">${times}</div>
    <div class="row between" style="background:var(--card2);border-radius:12px;padding:10px 12px;gap:10px"><span style="font-size:14px">${r.video ? '🎬 Video: <b>' + esc(r.video.file) + '</b>' : 'Video poti: ni dodan'}</span><button id="rVidB" class="btn">${r.video ? 'Uredi video' : 'Dodaj video'}</button></div>
    <div class="row" style="margin-top:auto"><button id="rDelB" class="btn danger">Izbriši pot</button></div>
    <button id="rUse" class="btn primary big">Izberi to pot</button>`;
  $('rnm').addEventListener('change', async () => { r.name = $('rnm').value.trim() || r.name; await dbPut('routes', r); renderRoutes(); renderRouteSel(); });
  $('rVidB').addEventListener('click', () => openVideoDlg(r));
  $('rUse').addEventListener('click', () => { S.set.routeId = r.id; S.set.startKm = 0; saveSet(); renderRouteSel(); renderTrainList(); setTrMode('route'); showView('train'); });
  $('rDelB').addEventListener('click', async () => {
    const btn = $('rDelB');
    if (!btn.dataset.armed) { btn.dataset.armed = 1; btn.textContent = 'Res izbriši? Klikni še enkrat'; setTimeout(() => { if (btn.isConnected) { delete btn.dataset.armed; btn.textContent = 'Izbriši pot'; } }, 3000); return; }
    await dbDel('routes', r.id); S.routes = S.routes.filter((x) => x.id !== r.id); built.clear();
    if (S.set.routeId === r.id) { S.set.routeId = null; saveSet(); }
    S.rsel = S.routes[0] && S.routes[0].id; renderRoutes(); renderRouteSel();
  });
}

/* ---------------- Bluetooth ---------------- */
const BT = {
  tr: { connected: false, power: null, cad: null, speed: null, hr: null, tP: 0, tC: 0, cp: null, ctrl: false },
  pm: { connected: false, power: null, cad: null, bal: null, tP: 0, tC: 0, lastRev: null, lastT: null, tRev: 0 },
  hr: { connected: false, bpm: null, t: 0 },
  cd: { connected: false, cad: null, tC: 0, lastRev: null, lastT: null, tRev: 0 }
};
const hasBT = !!(navigator.bluetooth && navigator.bluetooth.requestDevice);
if (!hasBT) { const w = $('btWarn'); w.classList.remove('hidden'); w.textContent = 'Ta brskalnik ne podpira Bluetootha. Odpri program v Chromu ali Edgu na računalniku (glej navodila).'; }
function devUI(key, state, text) {
  const map = { tr: ['dTr', 'sTr', 'bTr'], pm: ['dPm', 'sPm', 'bPm'], hr: ['dHr', 'sHr', 'bHr'], cd: ['dCd', 'sCd', 'bCd'] }[key];
  $(map[0]).className = 'dot' + (state === 'on' ? ' on' : state === 'wait' ? ' wait' : '');
  if (text) $(map[1]).textContent = text;
  const b = $(map[2]); b.textContent = state === 'on' ? 'Povezan' : state === 'wait' ? 'Povezujem …' : 'Poveži'; b.className = 'btn' + (state === 'on' ? ' ok' : '');
  updateStart(); rideTrPill(); if (typeof renderTrDev === 'function') renderTrDev();
}
let writeQ = Promise.resolve();
function cpWrite(bytes) {
  const c = BT.tr.cp; if (!c) return Promise.resolve();
  writeQ = writeQ.then(() => (c.writeValueWithResponse ? c.writeValueWithResponse(new Uint8Array(bytes)) : c.writeValue(new Uint8Array(bytes)))).catch((e) => console.warn('FTMS zapis', e));
  return writeQ;
}
async function connect(key) {
  if (!hasBT) { toast('Bluetooth v tem brskalniku ni na voljo. Uporabi Chrome ali Edge.'); return; }
  const cfg = {
    tr: { filters: [{ services: [0x1826] }], optionalServices: [0x1826, 0x1818, 0x180d] },
    pm: { filters: [{ services: [0x1818] }], optionalServices: [0x1818] },
    hr: { filters: [{ services: [0x180d] }], optionalServices: [0x180d] },
    cd: { filters: [{ services: [0x1816] }], optionalServices: [0x1816] }
  }[key];
  let dev;
  try { dev = await navigator.bluetooth.requestDevice(cfg); } catch (e) { if (e.name !== 'NotFoundError') toast('Povezava ni uspela: ' + e.message); return; }
  devUI(key, 'wait', dev.name || 'Naprava');
  dev.addEventListener('gattserverdisconnected', () => onDisc(key, dev));
  try { await setup(key, dev); } catch (e) { console.error(e); devUI(key, 'off', 'Napaka: ' + e.message); toast('Povezava ni uspela: ' + e.message); }
}
async function setup(key, dev) {
  const g = await dev.gatt.connect();
  if (key === 'tr') {
    const s = await g.getPrimaryService(0x1826);
    const ibd = await s.getCharacteristic(0x2ad2);
    ibd.addEventListener('characteristicvaluechanged', (e) => parseIBD(e.target.value));
    await ibd.startNotifications();
    const cp = await s.getCharacteristic(0x2ad9);
    cp.addEventListener('characteristicvaluechanged', (e) => { const v = e.target.value; if (v.getUint8(0) === 0x80 && v.getUint8(2) !== 1) console.warn('FTMS odgovor', v.getUint8(1), v.getUint8(2)); });
    await cp.startNotifications();
    BT.tr.cp = cp;
    await cpWrite([0x00]); await cpWrite([0x07]);
    BT.tr.ctrl = true; BT.tr.connected = true; lastSent = null;
    devUI('tr', 'on', (dev.name || 'Trenažer') + ' · naklon, moč, kadenca');
  } else if (key === 'pm') {
    const s = await g.getPrimaryService(0x1818);
    const c = await s.getCharacteristic(0x2a63);
    c.addEventListener('characteristicvaluechanged', (e) => parseCPM(e.target.value));
    await c.startNotifications();
    BT.pm.connected = true;
    devUI('pm', 'on', (dev.name || 'Merilec moči') + ' · moč, kadenca, L/D');
  } else if (key === 'cd') {
    const s = await g.getPrimaryService(0x1816);
    const c = await s.getCharacteristic(0x2a5b);
    c.addEventListener('characteristicvaluechanged', (e) => parseCSC(e.target.value));
    await c.startNotifications();
    BT.cd.connected = true;
    devUI('cd', 'on', (dev.name || 'Merilec kadence') + ' · kadenca');
  } else {
    const s = await g.getPrimaryService(0x180d);
    const c = await s.getCharacteristic(0x2a37);
    c.addEventListener('characteristicvaluechanged', (e) => { const v = e.target.value; const f = v.getUint8(0); BT.hr.bpm = f & 1 ? v.getUint16(1, true) : v.getUint8(1); BT.hr.t = performance.now(); });
    await c.startNotifications();
    BT.hr.connected = true;
    devUI('hr', 'on', (dev.name || 'Srčni utrip') + ' · povezan');
  }
}
async function onDisc(key, dev) {
  BT[key].connected = false; if (key === 'tr') { BT.tr.cp = null; BT.tr.ctrl = false; }
  devUI(key, 'wait', (dev.name || '') + ' · povezava prekinjena, ponovno povezujem …');
  for (let i = 0; i < 5; i++) {
    await new Promise((r) => setTimeout(r, 1500 * (i + 1)));
    try { await setup(key, dev); return; } catch (e) { }
  }
  devUI(key, 'off', (dev.name || '') + ' · ni povezave');
}
function parseIBD(v) {
  const f = v.getUint16(0, true); let o = 2; const now = performance.now();
  if (!(f & 1)) { BT.tr.speed = v.getUint16(o, true) / 100; o += 2; }
  if (f & 2) o += 2;
  if (f & 4) { BT.tr.cad = v.getUint16(o, true) / 2; BT.tr.tC = now; o += 2; }
  if (f & 8) o += 2;
  if (f & 16) o += 3;
  if (f & 32) o += 2;
  if (f & 64) { BT.tr.power = v.getInt16(o, true); BT.tr.tP = now; o += 2; }
  if (f & 128) o += 2;
  if (f & 256) o += 5;
  if (f & 512) { BT.tr.hr = v.getUint8(o); o += 1; }
}
function parseCPM(v) {
  const f = v.getUint16(0, true); let o = 4; const now = performance.now();
  BT.pm.power = v.getInt16(2, true); BT.pm.tP = now;
  if (f & 1) { const b = v.getUint8(o) / 2; BT.pm.bal = (f & 2) ? b : null; o += 1; }
  if (f & 4) o += 2;
  if (f & 16) o += 6;
  if (f & 32) {
    const rev = v.getUint16(o, true), t = v.getUint16(o + 2, true); o += 4;
    if (BT.pm.lastRev != null) {
      const dr = (rev - BT.pm.lastRev + 65536) % 65536, dt = ((t - BT.pm.lastT + 65536) % 65536) / 1024;
      if (dr > 0 && dt > 0) { BT.pm.cad = Math.min(220, 60 * dr / dt); BT.pm.tC = now; BT.pm.tRev = now; }
      else if (now - BT.pm.tRev > 2500) { BT.pm.cad = 0; BT.pm.tC = now; }
    }
    BT.pm.lastRev = rev; BT.pm.lastT = t;
  }
}
$('bTr').addEventListener('click', () => { if (!BT.tr.connected) connect('tr'); });
$('bPm').addEventListener('click', () => { if (!BT.pm.connected) connect('pm'); });
$('bHr').addEventListener('click', () => { if (!BT.hr.connected) connect('hr'); });
$('bCd').addEventListener('click', () => { if (!BT.cd.connected) connect('cd'); });
function parseCSC(v) {
  const f = v.getUint8(0); let o = 1; const now = performance.now();
  if (f & 1) o += 6;
  if (f & 2) {
    const rev = v.getUint16(o, true), t = v.getUint16(o + 2, true);
    if (BT.cd.lastRev != null) {
      const dr = (rev - BT.cd.lastRev + 65536) % 65536, dt = ((t - BT.cd.lastT + 65536) % 65536) / 1024;
      if (dr > 0 && dt > 0) { BT.cd.cad = Math.min(220, 60 * dr / dt); BT.cd.tC = now; BT.cd.tRev = now; }
      else if (now - BT.cd.tRev > 2500) { BT.cd.cad = 0; BT.cd.tC = now; }
    }
    BT.cd.lastRev = rev; BT.cd.lastT = t;
  }
}

let lastSent = null, lastSentT = 0;
function sendGrade(g) {
  if (!BT.tr.ctrl) return;
  const now = performance.now();
  const val = Math.round(g * 10000); // 0.01 % units
  if (lastSent != null && Math.abs(val - lastSent) < 10 && now - lastSentT < 5000) return;
  if (now - lastSentT < 900) return;
  lastSent = val; lastSentT = now;
  const gi = Math.max(-32768, Math.min(32767, val));
  cpWrite([0x11, 0, 0, gi & 0xff, (gi >> 8) & 0xff, 40, 51]); // veter 0, Crr 0,0040, Cw 0,51 kg/m
}

/* ---------------- ride ---------------- */
const R = { on: false, paused: false };
function fresh(t, ms = 3000) { return performance.now() - t < ms; }
function curPower() {
  if (S.set.demo && !BT.pm.connected && !BT.tr.connected) return +$('demoP').value;
  const pm = BT.pm.connected && fresh(BT.pm.tP), tr = BT.tr.connected && fresh(BT.tr.tP);
  if (S.set.srcP === 'pm') return pm ? BT.pm.power : tr ? BT.tr.power : (S.set.demo ? +$('demoP').value : 0);
  return tr ? BT.tr.power : pm ? BT.pm.power : (S.set.demo ? +$('demoP').value : 0);
}
function cadSource() {
  const ok = { cd: BT.cd.connected && fresh(BT.cd.tC, 4000), pm: BT.pm.connected && fresh(BT.pm.tC, 4000), tr: BT.tr.connected && fresh(BT.tr.tC, 4000) };
  for (const k of [S.set.srcC, 'cd', 'pm', 'tr']) if (ok[k]) return k;
  return null;
}
function curCad() {
  const k = cadSource();
  if (k) return BT[k].cad;
  if (S.set.demo && !BT.pm.connected && !BT.tr.connected) return R.pAvg > 5 ? 85 : 0;
  return null;
}
function curHr() {
  if (BT.hr.connected && fresh(BT.hr.t, 5000)) return BT.hr.bpm;
  if (BT.tr.connected && BT.tr.hr) return BT.tr.hr;
  return null;
}
function rideTrPill() {
  const el = $('pTr'); if (!el) return;
  if (S.set.demo && !BT.tr.connected) { el.className = 'pill'; el.textContent = 'Testni način'; return; }
  el.className = 'pill ' + (BT.tr.connected ? 'ok' : 'bad');
  el.textContent = BT.tr.connected ? '● Trenažer povezan' : '● Trenažer ni povezan';
}
$('demoP').addEventListener('input', () => { $('demoV').textContent = $('demoP').value + ' W'; });

$('start').addEventListener('click', () => { const r = routeById(S.set.routeId); if (!r) return; const b = getBuilt(r, S.set.rev); startRide(r, b, null, { startX: Math.min(b.length - 200, Math.max(0, S.set.startKm * 1000)), rev: S.set.rev }); });
function startRide(r, built, wo, opt = {}) {
  const p = prof();
  Object.assign(R, { on: true, paused: false, route: r, b: built, p, mass: p.kg + p.bike, x: 0, v: 0, time: 0, kj: 0, rec: [], pHist: [], pAvg: 0, hrSum: 0, hrN: 0, pSum: 0, pN: 0, crank: 0, startDate: Date.now(), lastRec: -1, maxEle: 0, climbed: 0, lastEle: null,
    startX: opt.startX || 0, rev: !!opt.rev, ph: [], pDisp: 0, cadS: 0, cmpH: [], cmpPm: 0, cmpTr: 0, cmpT: 0, wo, wt: 0, woInt: 1, woSim: false, dist: 0, corr: 0, ergLast: null, ergT: 0, segIdx: -1, lastCorrT: 0 });
  R.x = R.startX;
  $('rName').textContent = wo ? wo.name : r.name + (R.rev ? ' (obratno)' : '');
  $('rMeta').textContent = wo ? (r.id ? 'Po poti: ' + r.name : 'Ravna cesta') + ' · ' + hms(wo.total) + ' · TSS ' + woStats(wo.segs, p.ftp).tss : fmt(R.b.length / 1000) + ' km · ↑ ' + thou(R.b.ascent) + ' m · ' + r.file;
  $('pRider').textContent = p.name + ' · ' + fmt(p.kg, p.kg % 1 ? 1 : 0) + ' kg · FTP ' + p.ftp + ' W';
  $('pStr').textContent = S.set.strength + ' %';
  $('svAhead').textContent = 'Naslednjih 500 m';
  $('demoBox').classList.toggle('hidden', !(S.set.demo && !BT.pm.connected && !BT.tr.connected) || !!wo);
  $('pause').textContent = 'Pavza';
  for (const id of ['woCtl', 'woT', 'woCard']) $(id).classList.toggle('hidden', !wo);
  for (const id of ['gT', 'profCard']) $(id).classList.toggle('hidden', !!wo);
  document.querySelector('.rgrid').classList.toggle('wo', !!wo);
  vidStart(true); hReset();
  R.hrm = (wo && wo.hrz) ? hrmStart(p, wo.hrz) : (!wo && S.set.hrm && S.set.hrm.on) ? hrmStart(p, S.set.hrm.z || 2) : null; hrmUi();
  $('woInt').textContent = '100 %'; $('woMode').textContent = 'Način naklona';
  rideTrPill();
  $('pzB').innerHTML = PZ.map((z) => `<i style="background:${z[2]}"></i>`).join('');
  $('hzB').innerHTML = HZ.map((z) => `<i style="background:${z[2]}"></i>`).join('');
  showView('ride');
  lastSent = null;
  if (BT.tr.ctrl) cpWrite([0x07]);
  try { document.documentElement.requestFullscreen && document.documentElement.requestFullscreen().catch(() => { }); } catch (e) { }
  R.last = performance.now(); R.camLo = null; R.ang = null; R.lastF = null;
  clearInterval(R.iv); R.iv = setInterval(tick, 100);
  resizeCanvases(); requestAnimationFrame(draw);
}
function setStrength(v) { S.set.strength = Math.max(0, Math.min(150, v)); saveSet(); $('pStr').textContent = S.set.strength + ' %'; $('str').value = Math.min(100, S.set.strength); $('strV').textContent = S.set.strength + ' %'; lastSent = null; lastSentT = 0; }
$('strMinus').addEventListener('click', () => setStrength(S.set.strength - 5));
$('strPlus').addEventListener('click', () => setStrength(S.set.strength + 5));
document.addEventListener('keydown', (e) => {
  if (!R.on || e.target.closest('input,select,textarea')) return;
  const up = e.key === 'ArrowUp' || e.key === '+', dn = e.key === 'ArrowDown' || e.key === '-';
  if (!up && !dn) return;
  e.preventDefault();
  if (R.wo && !R.woSim && !(R.woSeg && R.woSeg.free)) (up ? $('woPlus') : $('woMinus')).click(); else setStrength(S.set.strength + (up ? 5 : -5));
});
$('pause').addEventListener('click', () => { R.paused = !R.paused; $('pause').textContent = R.paused ? 'Nadaljuj' : 'Pavza'; });

function tick() {
  if (!R.on) return;
  const now = performance.now(); let dt = (now - R.last) / 1000; R.last = now;
  vidTick();
  if (dt > 1) dt = 1;
  if (R.time > 5 && performance.now() - (R.savedT || 0) > 5000) saveResume();
  if (R.wo && !R.paused) woStep(dt);
  let P = Math.max(0, curPower() || 0);
  if (R.hrm && !R.wo && S.set.demo && !BT.pm.connected && !BT.tr.connected) P = R.paused ? 0 : R.hrm.w;
  if (R.wo && S.set.demo && !BT.pm.connected && !BT.tr.connected) P = R.paused ? 0 : R.hrm ? R.hrm.w : Math.max(0, Math.round((R.woTarget || 0) + Math.sin(R.wt * 0.9) * 4));
  if (BT.pm.connected && BT.tr.connected && fresh(BT.pm.tP) && fresh(BT.tr.tP) && !R.paused) {
    R.cmpH.push([BT.pm.power, BT.tr.power]); if (R.cmpH.length > 300) R.cmpH.shift();
    if (BT.pm.power > 30 || BT.tr.power > 30) { R.cmpPm += BT.pm.power * dt; R.cmpTr += BT.tr.power * dt; R.cmpT += dt; }
  } else if (R.cmpH.length) R.cmpH = [];
  { const now = performance.now(); R.ph.push([now, P]); while (R.ph.length && now - R.ph[0][0] > 3200) R.ph.shift(); const w = S.set.pwin; if (!w) R.pDisp = P; else { const xs = R.ph.filter((q) => now - q[0] <= w * 1000); R.pDisp = xs.reduce((u, q) => u + q[1], 0) / xs.length; } }
  R.pHist.push(P); if (R.pHist.length > 30) R.pHist.shift();
  R.pAvg = R.pHist.reduce((a, b) => a + b, 0) / R.pHist.length;
  const here = routeAt(R.b, R.x);
  R.grade = here.grade; R.ele = here.ele;
  // grade for trainer: look slightly ahead (≈ 2 s) to compensate for trainer lag
  const g2 = routeAt(R.b, Math.min(R.b.length, R.x + Math.max(5, R.v * 2))).grade;
  const gs = hGrade(g2 * S.set.strength / 100);
  R.sent = gs;
  const ergNow = (R.wo && !R.woSim && !(R.woSeg && R.woSeg.free)) || !!R.hrm;
  hrmTick(dt);
  if (R.paused) { if (!ergNow) sendGrade(0); return; }
  hTick();
  if (ergNow) sendErg(hErg(R.hrm ? R.hrm.w : R.woTarget + R.corr)); else { if (R.ctl === 'erg') { lastSent = null; lastSentT = 0; } R.ctl = 'sim'; sendGrade(gs); }
  const rho = 1.225 * Math.exp(-here.ele / 8500);
  R.v = stepSpeed(R.v, P, here.grade, R.mass, dt, rho);
  R.k = spdOf(R.p) / 100;
  R.dist += R.v * R.k * dt;
  R.x = R.x + R.v * R.k * dt;
  if (R.wo && R.x >= R.b.length) R.x -= R.b.length; else R.x = Math.min(R.b.length, R.x);
  const moving = R.v > 0.3 || P > 0;
  if (moving) {
    R.time += dt; R.kj += P * dt / 1000;
    R.pSum += P * dt; R.pN += dt;
    const h = curHr(); if (h) { R.hrSum += h * dt; R.hrN += dt; }
  }
  if (R.lastEle != null && here.ele > R.lastEle) R.climbed += here.ele - R.lastEle;
  R.lastEle = here.ele;
  const c = curCad();
  const sec = Math.floor(R.time);
  if (moving && sec !== R.lastRec) {
    R.lastRec = sec;
    R.rec.push({ t: R.startDate + R.time * 1000, ele: here.ele, d: R.wo ? R.dist : R.x, tg: R.wo ? Math.round(R.woTarget || 0) : null, wt: R.wo ? R.wt : null, p: Math.round(P), hr: curHr(), cad: c != null ? Math.round(c) : null, v: R.v * (R.k || 1), bal: (S.set.srcP === 'pm' && BT.pm.connected && BT.pm.bal != null) ? BT.pm.bal : null });
  }
  if (R.wo) { if (R.wt >= R.wo.total) finish(true); }
  else if (R.x >= R.b.length - 0.5) finish(true);
}

/* ---------------- drawing ---------------- */
const cv = { map: $('map'), side: $('side'), prof: $('prof'), wog: $('wog') };
function resizeCanvases() {
  const dpr = window.devicePixelRatio || 1;
  for (const k in cv) { const c = cv[k], r = c.getBoundingClientRect(); c.width = Math.max(10, r.width * dpr); c.height = Math.max(10, r.height * dpr); c._dpr = dpr; c._w = r.width; c._h = r.height; }
  R.mapCache = null; R.profCache = null;
}
window.addEventListener('resize', () => { if (R.on) resizeCanvases(); });
const ctxOf = (c) => { const x = c.getContext('2d'); x.setTransform(c._dpr, 0, 0, c._dpr, 0, 0); x.clearRect(0, 0, c._w, c._h); return x; };
function setText(id, t) { const e = $(id); if (e.textContent !== t) e.textContent = t; }
function zoneOf(Z, frac) { for (let i = 0; i < Z.length; i++) if (frac < Z[i][0]) return i; return Z.length - 1; }

function draw() {
  if (!R.on) return;
  { const now = performance.now(), dtf = Math.min(0.1, (now - (R.lastF || now)) / 1000); R.lastF = now; const c = R.paused ? 0 : (curCad() || 0); R.cadS += (c - R.cadS) * Math.min(1, dtf * 4); R.crank += R.cadS / 60 * 2 * Math.PI * dtf; }
  const b = R.b, p = R.p;
  // numbers
  const g = R.grade || 0;
  setText('gNow', ''); $('gNow').innerHTML = fmt(g * 100) + '<small>%</small>';
  $('gT').style.background = gradeColor(g);
  setText('gSent', fmt((R.sent || 0) * 100) + ' %' + (R.paused ? ' (pavza)' : ''));
  const ahead = routeAt(b, Math.min(b.length, R.x + 500)).ele - (R.ele || 0);
  const dist = Math.min(500, b.length - R.x);
  setText('gNext', dist > 10 ? fmt(ahead / dist * 100) + ' % · ' + (ahead >= 0 ? '↑ ' : '↓ ') + Math.abs(Math.round(ahead)) + ' m' : 'cilj');
  const P = Math.round(R.pDisp);
  setText('mP', String(P));
  const pf = P / p.ftp, pz = zoneOf(PZ, pf);
  setText('pzN', P > 0 ? PZ[pz][1] : ''); $('pzN').style.color = PZ[pz][2];
  $('pzB').querySelectorAll('i').forEach((el, i) => el.classList.toggle('on', P > 0 && i === pz));
  setText('mPs', Math.round(pf * 100) + ' % FTP · ' + fmt(P / p.kg) + ' W/kg' + (BT.pm.connected && BT.pm.bal != null && S.set.srcP === 'pm' ? ' · L/D ' + Math.round(BT.pm.bal) + '/' + Math.round(100 - BT.pm.bal) : ''));
  const ce = $('mPc');
  if (R.cmpH.length > 20) {
    const a = R.cmpH.reduce((u, q) => u + q[0], 0) / R.cmpH.length, t = R.cmpH.reduce((u, q) => u + q[1], 0) / R.cmpH.length;
    const d = a > 20 ? (t - a) / a * 100 : 0, tot = R.cmpT > 30 ? (R.cmpTr - R.cmpPm) / R.cmpPm * 100 : null;
    ce.classList.remove('hidden');
    ce.innerHTML = `Merilec ${Math.round(a)} W · trenažer ${Math.round(t)} W · <b style="color:${Math.abs(d) <= 3 ? '#3ddc84' : '#ffb23d'}">${d > 0 ? '+' : ''}${fmt(d, 0)} %</b>${tot != null ? ' <span style="color:#7d8792">(vožnja ' + (tot > 0 ? '+' : '') + fmt(tot, 1) + ' %)</span>' : ''}`;
  } else ce.classList.add('hidden');
  const h = curHr(), hm = hrMax(p);
  setText('mH', h ? String(h) : '–');
  const hz = h ? hzIdx(p, h) : -1;
  setText('hzN', h ? HZ[hz][1] : ''); if (h) $('hzN').style.color = HZ[hz][2];
  $('hzB').querySelectorAll('i').forEach((el, i) => el.classList.toggle('on', i === hz));
  setText('mHs', h ? (hzLthr(p) ? Math.round(h / lthrOf(p) * 100) + ' % praga (' + lthrOf(p) + ')' : Math.round(h / hm * 100) + ' % maks. (' + hm + ')') : BT.hr.connected ? 'Čakam na podatke …' : 'Merilec utripa ni povezan');
  setText('mS', fmt(R.v * (R.k || 1) * 3.6));
  const c = curCad();
  setText('mC', c != null ? String(Math.round(c)) : '–');
  setText('mCs', c == null ? 'Ni podatka' : 'Iz: ' + ({ cd: 'merilca kadence', pm: 'merilca moči', tr: 'trenažerja' }[cadSource()] || 'testnega načina'));
  setText('sT', hms3(R.time));
  setText('sD', fmt((R.wo ? R.dist : R.x) / 1000)); setText('sDt', R.wo ? 'km' : '/ ' + fmt(b.length / 1000) + ' km');
  if (R.wo) { setText('sEl', 'Vzpon'); setText('sE', thou(R.climbed)); setText('sEu', 'm · višina ' + thou(R.ele || 0) + ' m'); }
  else { const rem = ascFrom(b, R.x), tot = R.climbed + rem; setText('sEl', 'Vzpon · še ' + thou(rem) + ' m'); setText('sE', thou(R.climbed)); setText('sEu', '/ ' + thou(tot) + ' m'); }
  setText('sK', thou(R.kj));
  const vAvg = R.time > 30 ? R.x / R.time : R.v * (R.k || 1);
  setText('pPct', R.wo ? Math.round(R.wt / R.wo.total * 100) + ' % vadbe · še ' + hms(R.wo.total - R.wt) : Math.round(R.x / b.length * 100) + ' %' + (vAvg > 0.5 ? ' · še ≈ ' + hms(Math.round((b.length - R.x) / vAvg)) : ''));
  // next km strip
  const strip = [];
  for (let i = 0; i < 5; i++) {
    const a = R.x + i * 100, z = Math.min(b.length, a + 100);
    if (z - a < 5) { strip.push('<div style="background:#2c343e;color:#9aa4ae">–</div>'); continue; }
    const gg = (routeAt(b, z).ele - routeAt(b, a).ele) / (z - a);
    strip.push(`<div style="background:${gradeColor(gg)}">${fmt(gg * 100, 0)} %</div>`);
  }
  const sh = strip.join(''); if ($('ahead')._h !== sh) { $('ahead').innerHTML = sh; $('ahead')._h = sh; }
  drawMap(); drawSide(); if (R.wo) drawWorkout(); else drawProf();
  requestAnimationFrame(draw);
}

function drawMap() {
  const c = cv.map, b = R.b; if (!c._w) return;
  const x = ctxOf(c), W = c._w, H = c._h, pad = 10;
  if (!R.mapCache) {
    let a = Infinity, z = -Infinity, lo = Infinity, hi = -Infinity;
    for (let i = 0; i < b.n; i++) { a = Math.min(a, b.lat[i]); z = Math.max(z, b.lat[i]); lo = Math.min(lo, b.lon[i]); hi = Math.max(hi, b.lon[i]); }
    const k = Math.cos((a + z) / 2 * Math.PI / 180);
    const sx = (hi - lo) * k || 1e-6, sy = (z - a) || 1e-6, s = Math.min((W - 2 * pad) / sx, (H - 2 * pad) / sy);
    const ox = (W - sx * s) / 2, oy = (H - sy * s) / 2;
    R.mapCache = { f: (la, ln) => [ox + (ln - lo) * k * s, H - oy - (la - a) * s] };
  }
  const f = R.mapCache.f, step = Math.max(1, Math.floor(b.n / 800));
  const path = (to) => { x.beginPath(); for (let i = 0; i <= to; i += step) { const [px, py] = f(b.lat[i], b.lon[i]); i ? x.lineTo(px, py) : x.moveTo(px, py); } };
  x.lineJoin = x.lineCap = 'round';
  path(b.n - 1); x.strokeStyle = '#3a4450'; x.lineWidth = 5; x.stroke();
  const cur = Math.floor(R.x / b.step);
  path(cur); x.strokeStyle = '#ffc93c'; x.stroke();
  const [sx0, sy0] = f(b.lat[0], b.lon[0]); x.fillStyle = '#0d1014'; x.strokeStyle = '#9aa4ae'; x.lineWidth = 3; x.beginPath(); x.arc(sx0, sy0, 5, 0, 7); x.fill(); x.stroke();
  const [ex, ey] = f(b.lat[b.n - 1], b.lon[b.n - 1]); x.fillStyle = '#e5484d'; x.beginPath(); x.arc(ex, ey, 5, 0, 7); x.fill();
  const here = routeAt(b, R.x), [hx, hy] = f(here.lat, here.lon);
  x.fillStyle = 'rgba(255,201,60,.3)'; x.beginPath(); x.arc(hx, hy, 12, 0, 7); x.fill();
  x.fillStyle = '#fff'; x.strokeStyle = '#15110a'; x.lineWidth = 3; x.beginPath(); x.arc(hx, hy, 7, 0, 7); x.fill(); x.stroke();
}

const hsh = (i) => { const v = Math.sin(i * 127.1 + 311.7) * 43758.5453; return v - Math.floor(v); };
const noise1 = (x) => { const i = Math.floor(x), f = x - i, u = f * f * (3 - 2 * f); return hsh(i) * (1 - u) + hsh(i + 1) * u; };
function drawSide() {
  const c = cv.side, b = R.b; if (!c._w) return;
  const x = ctxOf(c), W = c._w, H = c._h;
  // smooth position between physics ticks
  const lag = R.paused ? 0 : Math.min(0.12, (performance.now() - R.last) / 1000);
  const xd = Math.min(b.length, R.x + R.v * (R.k || 1) * lag);
  const back = 25, fwd = 200, span = back + fwd;
  const sxm = W / span, x0 = xd - back;
  const pts = [];
  let lo = Infinity, hi = -Infinity;
  for (let m = 0; m <= span + 2; m += 2) { const d = Math.max(0, Math.min(b.length, x0 + m)); const e = routeAt(b, d).ele; pts.push([m, e]); lo = Math.min(lo, e); hi = Math.max(hi, e); }
  const band = 40, A = H - band, sc0 = Math.min(1.3, Math.max(0.8, H / 190)), riderH = 98 * sc0;
  const eHere = routeAt(b, xd).ele;
  let sy = Math.min(sxm, (A - 20) / Math.max(0.1, hi - lo));
  if (eHere - lo > 0.1) sy = Math.min(sy, (A - riderH) / (eHere - lo));
  sy = Math.max(sy, 0.05);
  // smooth camera (snap on big jumps)
  if (R.camLo == null || Math.abs(lo - R.camLo) * sy > H * 0.25) { R.camLo = lo; R.camSy = sy; }
  else { R.camLo += (lo - R.camLo) * 0.08; R.camSy += (sy - R.camSy) * 0.08; }
  const exag = R.camSy / sxm;
  setText('svNote', exag < 0.95 ? 'Višina stisnjena ×' + fmt(1 / exag, 1) + ' da je vse vidno' : 'Naklon v pravem razmerju');
  const Y = (e) => A - (e - R.camLo) * R.camSy;
  const GX = (m) => m * sxm;
  // sky
  const sk = x.createLinearGradient(0, 0, 0, H);
  sk.addColorStop(0, '#132131'); sk.addColorStop(1, '#161b21');
  x.fillStyle = sk; x.fillRect(0, 0, W, H);
  // far mountains + mid hills (parallax)
  const layer = (par, scale, amp, base, col) => {
    x.beginPath(); x.moveTo(0, H);
    for (let px = 0; px <= W + 8; px += 8) {
      const wx = (xd * par + px / sxm) / scale;
      const h = noise1(wx) * 0.65 + noise1(wx * 2.3 + 7) * 0.35;
      x.lineTo(px, base - h * amp);
    }
    x.lineTo(W, H); x.closePath(); x.fillStyle = col; x.fill();
  };
  layer(0.06, 70, H * 0.42, H * 0.62, '#1a2635');
  layer(0.25, 35, H * 0.22, H * 0.72, '#1c2a33');
  // ground under road
  x.beginPath(); x.moveTo(0, H);
  for (const [m, e] of pts) x.lineTo(GX(m), Y(e) + 4);
  x.lineTo(W, H); x.closePath();
  const gg = x.createLinearGradient(0, A - 80, 0, H); gg.addColorStop(0, '#22302a'); gg.addColorStop(1, '#171d1b');
  x.fillStyle = gg; x.fill();
  // roadside trees and poles (world-anchored)
  const ix0 = Math.floor(x0 / 9), ix1 = Math.ceil((x0 + span) / 9);
  for (let i = ix0; i <= ix1; i++) {
    const r = hsh(i);
    if (r < 0.45) continue;
    const wm = i * 9 + hsh(i + 99) * 6, m = wm - x0;
    if (m < -10 || m > span + 10 || wm < 0 || wm > b.length) continue;
    const gy = Y(routeAt(b, wm).ele) - 2, tx = GX(m), sc = 0.7 + hsh(i + 5) * 0.7;
    if (r > 0.9) { // pole
      x.strokeStyle = '#3a4450'; x.lineWidth = 2; x.beginPath(); x.moveTo(tx, gy); x.lineTo(tx, gy - 34 * sc); x.stroke();
      x.fillStyle = '#e5484d'; x.fillRect(tx - 1, gy - 34 * sc, 3, 7);
    } else if (r > 0.72) { // conifer
      x.fillStyle = '#3b2f25'; x.fillRect(tx - 1.5, gy - 8 * sc, 3, 8 * sc);
      x.fillStyle = r > 0.8 ? '#1f4a35' : '#245a3f';
      x.beginPath(); x.moveTo(tx, gy - 44 * sc); x.lineTo(tx + 11 * sc, gy - 8 * sc); x.lineTo(tx - 11 * sc, gy - 8 * sc); x.closePath(); x.fill();
    } else { // round tree
      x.fillStyle = '#3b2f25'; x.fillRect(tx - 1.5, gy - 14 * sc, 3, 14 * sc);
      x.fillStyle = '#2d5e3e'; x.beginPath(); x.ellipse(tx, gy - 22 * sc, 10 * sc, 12 * sc, 0, 0, 7); x.fill();
      x.fillStyle = 'rgba(255,255,255,.06)'; x.beginPath(); x.ellipse(tx - 3 * sc, gy - 26 * sc, 5 * sc, 6 * sc, 0, 0, 7); x.fill();
    }
  }
  // asphalt band
  x.lineCap = 'butt'; x.lineJoin = 'round';
  x.beginPath(); pts.forEach(([m, e], i) => i ? x.lineTo(GX(m), Y(e) + 5) : x.moveTo(GX(m), Y(e) + 5));
  x.strokeStyle = '#2b3139'; x.lineWidth = 10; x.stroke();
  // grade-coloured edge
  x.lineWidth = 4; x.lineCap = 'round';
  for (let i = 1; i < pts.length; i++) {
    const g = (pts[i][1] - pts[i - 1][1]) / 2;
    x.strokeStyle = gradeColor(g); x.beginPath(); x.moveTo(GX(pts[i - 1][0]), Y(pts[i - 1][1])); x.lineTo(GX(pts[i][0]), Y(pts[i][1])); x.stroke();
  }
  // moving centre dashes every 8 m
  x.strokeStyle = 'rgba(238,241,244,.55)'; x.lineWidth = 2; x.lineCap = 'butt';
  for (let wm = Math.floor(x0 / 8) * 8; wm < x0 + span; wm += 8) {
    if (wm < 0 || wm + 4 > b.length) continue;
    const a = wm - x0, z = a + 4;
    x.beginPath(); x.moveTo(GX(a), Y(routeAt(b, wm).ele) + 6); x.lineTo(GX(z), Y(routeAt(b, wm + 4).ele) + 6); x.stroke();
  }
  // 50 m marks + grade labels
  for (let k = 0; k < 4; k++) {
    const a = xd + k * 50, z = xd + (k + 1) * 50;
    if (a >= b.length) break;
    const zz = Math.min(z, b.length), ea = routeAt(b, a).ele, ez = routeAt(b, zz).ele;
    const gx = GX(back + k * 50 + 25), g2 = (ez - ea) / Math.max(1, zz - a);
    // grade label below road level, in the ground band
    x.font = '700 24px "Barlow Condensed", "Arial Narrow", sans-serif'; x.textAlign = 'center'; x.textBaseline = 'alphabetic';
    const ly = H - 9, txt = fmt(g2 * 100, 0) + ' %', tw = x.measureText(txt).width + 16;
    x.fillStyle = 'rgba(13,16,20,.7)'; x.beginPath(); x.roundRect ? x.roundRect(gx - tw / 2, ly - 23, tw, 29, 7) : x.rect(gx - tw / 2, ly - 23, tw, 29); x.fill();
    x.fillStyle = gradeColor(g2); x.fillText(txt, gx, ly);
    const mx = GX(back + (k + 1) * 50);
    x.strokeStyle = 'rgba(125,135,146,.35)'; x.lineWidth = 1; x.setLineDash([3, 4]); x.beginPath(); x.moveTo(mx, Y(ez) + 10); x.lineTo(mx, H - 22); x.stroke(); x.setLineDash([]);
    x.fillStyle = '#9aa4ae'; x.font = '12px Inter, sans-serif'; x.textAlign = mx > W - 28 ? 'right' : 'center'; x.fillText((k + 1) * 50 + ' m', mx > W - 28 ? W - 2 : mx, H - 6);
  }
  // wind streaks: more and longer the faster you ride
  const kmh = R.paused ? 0 : R.v * (R.k || 1) * 3.6, nW = Math.max(0, Math.min(46, Math.round((kmh - 6) * 1.4)));
  if (nW) {
    const tt = performance.now() / 1000, len = 18 + kmh * 2.2;
    x.lineCap = 'round';
    for (let i = 0; i < nW; i++) {
      const sp = (0.6 + hsh(i + 3) * 0.8) * (kmh * 9 + 40), y0 = 14 + hsh(i + 17) * (H - 70);
      const px = W + 60 - ((tt * sp + hsh(i) * W * 3) % (W + 160));
      x.strokeStyle = `rgba(220,232,245,${(0.06 + hsh(i + 7) * 0.16) * Math.min(1, kmh / 30)})`; x.lineWidth = 1 + hsh(i + 11) * 1.2;
      x.beginPath(); x.moveTo(px, y0); x.lineTo(px + len * (0.6 + hsh(i + 5) * 0.8), y0); x.stroke();
    }
  }
  // finish banner
  const fm = b.length - x0;
  if (fm <= span) {
    const fx = GX(fm), fy = Y(b.ele[b.n - 1]);
    x.strokeStyle = '#eef1f4'; x.lineWidth = 3; x.beginPath(); x.moveTo(fx, fy); x.lineTo(fx, fy - 60); x.stroke();
    for (let r = 0; r < 3; r++) for (let q = 0; q < 5; q++) { x.fillStyle = (r + q) % 2 ? '#eef1f4' : '#15110a'; x.fillRect(fx + q * 6, fy - 60 + r * 6, 6, 6); }
  }
  // rider
  const gNow = routeAt(b, xd).grade;
  const tAng = Math.atan(gNow * exag);
  R.ang = R.ang == null ? tAng : R.ang + (tAng - R.ang) * 0.12;
  drawRider(x, GX(back), Y(eHere), R.ang, R.crank, sc0, xd, gNow);
}
function drawRider(x, px, py, ang, crank, s, dist, grade) {
  const col = (R.p && R.p.color) || '#ffc93c';
  const stand = grade > 0.09 && R.pAvg > 120;
  const sway = stand ? Math.sin(crank) * 0.06 : 0;
  // shadow
  x.save(); x.translate(px, py); x.rotate(-ang);
  x.fillStyle = 'rgba(0,0,0,.35)'; x.beginPath(); x.ellipse(2 * s, 1, 46 * s, 4 * s, 0, 0, 7); x.fill();
  x.scale(s, s); x.rotate(sway * 0.3);
  x.lineCap = x.lineJoin = 'round';
  // veter za kolesarjem: črte, ki šibajo nazaj od čelade, hrbta, nog in koles
  const kmh = R.paused ? 0 : R.v * (R.k || 1) * 3.6;
  if (kmh > 8) {
    const tt = performance.now() / 1000, str = Math.min(1, (kmh - 8) / 30), L = 20 + kmh * 2.6;
    const src = [[22, -97], [10, -86], [-2, -76], [-14, -62], [-20, -45], [-50, -30], [-30, -8], [14, -50]];
    for (let i = 0; i < src.length; i++) {
      const [ox, oy] = src[i], ph = tt * (6 + i) + i * 1.7, len = L * (0.55 + 0.45 * (0.5 + 0.5 * Math.sin(ph * 0.7)));
      const wob = Math.sin(ph) * (2 + kmh / 12), cut = ((tt * (1.5 + kmh / 15) + i * 0.37) % 1);
      x.strokeStyle = `rgba(225,236,248,${(0.18 + 0.3 * str) * (1 - cut * 0.6)})`; x.lineWidth = 1.4 + (i % 3 === 0 ? 0.8 : 0);
      x.beginPath(); x.moveTo(ox - 4 - cut * 10, oy);
      x.quadraticCurveTo(ox - len * 0.5, oy + wob, ox - len, oy - wob * 0.6); x.stroke();
    }
  }
  const BB = [0, -20], hip = stand ? [6, -66] : [-8, -58], sh = stand ? [24, -86] : [20, -80], hands = [37, -60];
  const bob = stand ? Math.sin(crank * 2) * 1.5 : Math.sin(crank * 2) * 0.6;
  hip[1] += bob; sh[1] += bob;
  const leg = (a, front) => {
    const F = [BB[0] + 9 * Math.cos(a), BB[1] + 9 * Math.sin(a)];
    const dx = F[0] - hip[0], dy = F[1] - hip[1], d = Math.min(51.5, Math.hypot(dx, dy)), L = 26;
    const base = Math.atan2(dy, dx), off = Math.acos(Math.min(1, d / (2 * L)));
    const K = [hip[0] + L * Math.cos(base - off), hip[1] + L * Math.sin(base - off)];
    x.strokeStyle = front ? '#2c343e' : '#20262d'; x.lineWidth = front ? 8.5 : 7.5;
    x.beginPath(); x.moveTo(hip[0], hip[1]); x.lineTo((hip[0] + K[0]) / 2 + 0.5, (hip[1] + K[1]) / 2); x.stroke(); // shorts
    x.strokeStyle = front ? '#e6e9ec' : '#9aa4ae'; x.lineWidth = front ? 6.5 : 5.5;
    x.beginPath(); x.moveTo((hip[0] + K[0]) / 2, (hip[1] + K[1]) / 2); x.lineTo(K[0], K[1]); x.lineTo(F[0], F[1]); x.stroke();
    x.strokeStyle = front ? '#fff' : '#c9d1d9'; x.lineWidth = 5; x.beginPath(); x.moveTo(F[0] - 4, F[1]); x.lineTo(F[0] + 5, F[1] + 0.5); x.stroke(); // shoe
    // crank arm
    x.strokeStyle = front ? '#c9d1d9' : '#6b7480'; x.lineWidth = 2.5; x.beginPath(); x.moveTo(BB[0], BB[1]); x.lineTo(F[0], F[1]); x.stroke();
  };
  leg(crank + Math.PI, false);
  // wheels with rotating spokes
  const wa = dist / 0.34;
  for (const wx of [-32, 36]) {
    x.strokeStyle = '#11151a'; x.lineWidth = 4.5; x.beginPath(); x.arc(wx, -22, 20.5, 0, 7); x.stroke();
    x.strokeStyle = '#d8dde2'; x.lineWidth = 1.5; x.beginPath(); x.arc(wx, -22, 18.3, 0, 7); x.stroke();
    x.strokeStyle = 'rgba(216,221,226,.45)'; x.lineWidth = 0.8; x.beginPath();
    for (let k = 0; k < 12; k++) { const t = wa + k * Math.PI / 6; x.moveTo(wx, -22); x.lineTo(wx + 18 * Math.cos(t), -22 + 18 * Math.sin(t)); }
    x.stroke();
    x.fillStyle = '#d8dde2'; x.beginPath(); x.arc(wx, -22, 2.2, 0, 7); x.fill();
  }
  // frame
  x.strokeStyle = '#d0d6dc'; x.lineWidth = 3.5;
  x.beginPath(); x.moveTo(-32, -22); x.lineTo(0, -20); x.lineTo(-8, -50); x.closePath(); x.moveTo(-8, -50); x.lineTo(25, -48); x.lineTo(0, -20); x.moveTo(25, -48); x.lineTo(36, -22); x.stroke();
  x.lineWidth = 3; x.beginPath(); x.moveTo(25, -48); x.lineTo(27, -56); x.lineTo(35, -57); x.quadraticCurveTo(40, -57, 38, -52); x.stroke();
  x.strokeStyle = '#0d1014'; x.lineWidth = 5; x.beginPath(); x.moveTo(-14, -54); x.lineTo(-2, -54); x.stroke(); // saddle
  x.strokeStyle = '#d0d6dc'; x.lineWidth = 2.5; x.beginPath(); x.moveTo(-8, -50); x.lineTo(-8, -54); x.stroke();
  x.strokeStyle = '#9aa4ae'; x.lineWidth = 2; x.beginPath(); x.arc(BB[0], BB[1], 6, 0, 7); x.stroke(); // chainring
  // torso + arms
  x.strokeStyle = col; x.lineWidth = 11; x.beginPath(); x.moveTo(hip[0], hip[1]); x.quadraticCurveTo((hip[0] + sh[0]) / 2, Math.min(hip[1], sh[1]) - 6, sh[0], sh[1]); x.stroke();
  const el = [(sh[0] + hands[0]) / 2 + 2, (sh[1] + hands[1]) / 2 + 6];
  x.strokeStyle = col; x.lineWidth = 5.5; x.beginPath(); x.moveTo(sh[0], sh[1]); x.lineTo(el[0], el[1]); x.stroke();
  x.strokeStyle = '#e6e9ec'; x.lineWidth = 4.5; x.beginPath(); x.moveTo(el[0], el[1]); x.lineTo(hands[0], hands[1]); x.stroke();
  leg(crank, true);
  // head + helmet
  const hd = [sh[0] + 9, sh[1] - 8];
  x.fillStyle = '#e6e9ec'; x.beginPath(); x.arc(hd[0], hd[1], 7.5, 0, 7); x.fill();
  x.fillStyle = col; x.beginPath(); x.ellipse(hd[0] - 1.5, hd[1] - 3.5, 10, 6.5, -0.25, Math.PI, 2 * Math.PI); x.fill();
  x.fillStyle = '#0d1014'; x.fillRect(hd[0] + 2, hd[1] - 2, 6, 2.5); // glasses
  x.restore();
}
function drawProf() {
  const c = cv.prof, b = R.b; if (!c._w) return;
  const x = ctxOf(c), W = c._w, H = c._h - 16;
  const lo = b.minEle - (b.maxEle - b.minEle) * 0.1 - 5, hi = b.maxEle + 5;
  const X = (d) => d / b.length * W, Y = (e) => H - (e - lo) / (hi - lo) * H;
  const step = Math.max(1, Math.floor(b.n / W));
  const area = (to) => { x.beginPath(); x.moveTo(0, H); for (let i = 0; i <= to; i += step) x.lineTo(X(i * b.step), Y(b.ele[i])); x.lineTo(X(Math.min(to, b.n - 1) * b.step), H); x.closePath(); };
  area(b.n - 1); x.fillStyle = '#232a33'; x.fill();
  const cur = Math.floor(R.x / b.step); area(cur); x.fillStyle = 'rgba(255,201,60,.85)'; x.fill();
  const cx = X(R.x);
  x.fillStyle = 'rgba(255,255,255,.07)'; x.fillRect(cx, 0, X(1000), H);
  x.strokeStyle = '#fff'; x.lineWidth = 2; x.beginPath(); x.moveTo(cx, 0); x.lineTo(cx, H); x.stroke();
  x.fillStyle = '#7d8792'; x.font = '13px Inter, sans-serif'; x.textBaseline = 'alphabetic';
  const km = b.length / 1000, every = km > 60 ? 10 : km > 25 ? 5 : km > 8 ? 2 : 1;
  for (let k = 0; k <= km; k += every) { const tx = X(k * 1000); x.textAlign = k === 0 ? 'left' : tx > W - 30 ? 'right' : 'center'; x.fillText(k + (k === 0 ? ' km' : ''), tx, c._h - 2); }
  setText('prNote', fmt(R.x / 1000) + ' km od ' + fmt(km) + ' · najvišje ' + thou(b.maxEle) + ' m');
}

/* ---------------- finish, history, TCX ---------------- */
/* ---------------- workouts (ERG) ---------------- */
// blok: { k: 'steady'|'ramp'|'reps'|'free', d (min), p (% FTP), to, d2, p2, r, cad, lab, lab2 }
const st_ = (d, p, lab, cad) => ({ k: 'steady', d, p, lab, cad });
const rp_ = (d, p, to, lab) => ({ k: 'ramp', d, p, to, lab });
const re_ = (r, d, p, lab, d2, p2, lab2, cad) => ({ k: 'reps', r, d, p, lab, d2, p2, lab2: lab2 || 'Počitek', cad });
const fr_ = (d, p, lab) => ({ k: 'free', d, p, lab });
const WARM = rp_(10, 45, 70, 'Ogrevanje'), COOL = rp_(8, 55, 40, 'Ohlajanje');
const WL = [
  { id: 'b-ftp20', cat: 'Test', test: '20', name: 'FTP test 20 min', desc: 'Klasični test po Cogganu. Po ogrevanju 20 minut voziš na polno v prosti vožnji (brez ERG), sam določaš moč. FTP = 95 % povprečne moči testa.', b: [WARM, re_(3, 1, 110, 'Odpiranje', 1, 55), st_(5, 55, 'Lahko'), st_(5, 105, 'Odpiranje'), st_(5, 55, 'Lahko'), fr_(20, 100, 'Test: 20 min na polno'), rp_(10, 55, 40, 'Ohlajanje')] },
  { id: 'b-ramp', cat: 'Test', test: 'ramp', name: 'Ramp test', desc: 'Vsako minuto +6 % FTP, dokler zmoreš. Ko ne gre več, klikni Končaj. FTP = 75 % najboljše minute. Krajši in lažji za glavo kot 20-minutni test.', b: [st_(5, 45, 'Ogrevanje')].concat(Array.from({ length: 18 }, (_, i) => st_(1, 50 + i * 6, 'Stopnja ' + (i + 1)))) },

  { id: 'b-fat60', cat: 'Hujšanje', name: 'Kurjenje maščob 60 min', desc: 'Enakomerna vožnja v coni 2 (65–70 % FTP). Telo večino energije črpa iz maščob, napor pa je dovolj nizek, da ga lahko ponoviš 3–5-krat na teden. Za hujšanje šteje predvsem skupna poraba čez teden.', b: [rp_(10, 45, 65, 'Ogrevanje'), st_(45, 68, 'Cona 2', '85–95'), rp_(5, 60, 45, 'Ohlajanje')] },
  { id: 'b-fat90', cat: 'Hujšanje', name: 'Kurjenje maščob 90 min', desc: 'Daljša različica za vikend. Več porabljenih kalorij pri nizkem naporu, dobra osnova za vzdržljivost.', b: [rp_(10, 45, 65, 'Ogrevanje'), st_(75, 68, 'Cona 2', '85–95'), rp_(5, 60, 45, 'Ohlajanje')] },
  { id: 'b-tempo60', cat: 'Hujšanje', name: 'Tempo za kalorije 60 min', desc: 'Trije bloki v tempu (80 % FTP). Na uro porabiš okoli 20 % več kot v coni 2, a si še vedno lahko naslednji dan spet na kolesu.', b: [WARM, re_(3, 12, 80, 'Tempo', 3, 60, 'Lahko'), COOL] },
  { id: 'b-hiit30', cat: 'Hujšanje', name: 'HIIT 30 min', desc: 'Za dneve z malo časa: 10 × 1 min trdo, 1 min lahko. Kratke trde ponovitve povečajo porabo tudi po vadbi. Ne več kot 2-krat na teden.', b: [rp_(6, 45, 70, 'Ogrevanje'), re_(10, 1, 120, 'Trdo', 1, 50, 'Lahko'), rp_(4, 55, 40, 'Ohlajanje')] },
  { id: 'b-pyr45', cat: 'Hujšanje', name: 'Piramida 45 min', desc: 'Moč raste do praga in nazaj. Pestra vadba, ki hitro mine, z dobro porabo kalorij.', b: [rp_(8, 45, 65, 'Ogrevanje'), st_(3, 75, 'Stopnja 1'), st_(3, 85, 'Stopnja 2'), st_(3, 95, 'Stopnja 3'), st_(3, 105, 'Vrh'), st_(3, 95, 'Stopnja 3'), st_(3, 85, 'Stopnja 2'), st_(3, 75, 'Stopnja 1'), st_(8, 65, 'Cona 2'), rp_(8, 60, 40, 'Ohlajanje')] },
  { id: 'b-dual75', cat: 'Hujšanje', name: 'Cona 2 + sweet spot 75 min', desc: 'Najprej dolgo enakomerno, nato dva sweet spot bloka. Veliko kalorij in hkrati napredek v moči.', b: [rp_(10, 45, 65, 'Ogrevanje'), st_(25, 68, 'Cona 2'), re_(2, 10, 88, 'Sweet spot', 5, 60, 'Lahko'), rp_(10, 60, 40, 'Ohlajanje')] },

  { id: 'b-end2h', cat: 'Vzdržljivost', name: 'Vzdržljivost 2 h', desc: 'Dolga osnovna vožnja v coni 2. Temelj za vse ostalo.', b: [rp_(10, 45, 65, 'Ogrevanje'), st_(100, 68, 'Cona 2'), rp_(10, 60, 40, 'Ohlajanje')] },
  { id: 'b-hr60', cat: 'Vzdržljivost', hrz: 2, name: 'Cona 2 po utripu · 60 min', desc: 'Trenažer sam prilagaja moč, da ostaneš v coni 2 srčnega utripa. Po 3 minutah ogrevanja program vsakih 10 s popravi moč za nekaj vatov. Gradi osnovno vzdržljivost; potreben je merilec utripa.', b: [st_(60, 65, 'Cona 2 po utripu')] },
  { id: 'b-hr90', cat: 'Vzdržljivost', hrz: 2, name: 'Cona 2 po utripu · 90 min', desc: 'Kot 60-minutna, a daljša. Na koncu v Statistiki vidiš aerobni razkorak: koliko je padla moč pri istem utripu.', b: [st_(90, 65, 'Cona 2 po utripu')] },
  { id: 'b-hr120', cat: 'Vzdržljivost', hrz: 2, name: 'Cona 2 po utripu · 2 h', desc: 'Dolga vožnja v coni 2, trenažer drži utrip. Pij in jej med vožnjo (30–60 g ogljikovih hidratov na uro).', b: [st_(120, 65, 'Cona 2 po utripu')] },
  { id: 'b-cad60', cat: 'Vzdržljivost', name: 'Cona 2 s kadenčnimi vajami', desc: 'Enakomerno v coni 2, vsakih 10 minut 2 minuti z visoko kadenco (105–115). Izboljša tehniko pedaliranja.', b: [rp_(10, 45, 65, 'Ogrevanje'), re_(4, 8, 68, 'Cona 2', 2, 68, 'Visoka kadenca', '105–115'), rp_(8, 60, 40, 'Ohlajanje')] },

  { id: 'b-ss3x12', cat: 'Sweet spot', name: 'Sweet spot 3 × 12', desc: '88–93 % FTP: veliko koristi za FTP ob zmerni utrujenosti.', b: [WARM, re_(3, 12, 90, 'Sweet spot', 4, 50), COOL] },
  { id: 'b-ss2x20', cat: 'Sweet spot', name: 'Sweet spot 2 × 20', desc: 'Daljša sweet spot intervala. Odlična priprava na 2 × 20 na pragu.', b: [WARM, re_(2, 20, 88, 'Sweet spot', 5, 50), COOL] },
  { id: 'b-ss4x10', cat: 'Sweet spot', name: 'Sweet spot 4 × 10', desc: 'Krajši bloki, primerni za začetek strukturiranega treninga.', b: [WARM, re_(4, 10, 90, 'Sweet spot', 3, 50), COOL] },

  { id: 'b-2x20', cat: 'Prag', name: '2 × 20 min na pragu', desc: 'Klasika za dvig FTP. Enakomerno, kadenca 85–95.', b: [WARM, re_(2, 20, 95, 'Prag', 5, 50, 'Počitek', '85–95'), COOL] },
  { id: 'b-3x10', cat: 'Prag', name: '3 × 10 min na FTP', desc: 'Točno na FTP. Krajši bloki, a bolj intenzivni.', b: [WARM, re_(3, 10, 100, 'FTP', 5, 50), COOL] },
  { id: 'b-ou', cat: 'Prag', name: 'Over-under 3 × 9', desc: 'Izmenjava tik pod in tik nad pragom. Nauči telo predelovati laktat.', b: [WARM, re_(3, 2, 95, 'Pod', 1, 105, 'Nad'), st_(5, 50, 'Počitek'), re_(3, 2, 95, 'Pod', 1, 105, 'Nad'), st_(5, 50, 'Počitek'), re_(3, 2, 95, 'Pod', 1, 105, 'Nad'), COOL] },

  { id: 'b-vo5x4', cat: 'VO2max', name: 'VO2max 5 × 4 min', desc: 'Trdo. Dvigne zgornjo mejo zmogljivosti (VO2max).', b: [rp_(12, 45, 75, 'Ogrevanje'), re_(5, 4, 115, 'VO2max', 4, 50), COOL] },
  { id: 'b-3015', cat: 'VO2max', name: '30/15 (Rønnestad) 3 × 13', desc: '13 × (30 s trdo, 15 s lahko), trikrat. Raziskave kažejo večji napredek kot pri klasičnih 4-minutnih intervalih.', b: [rp_(12, 45, 75, 'Ogrevanje'), re_(13, 0.5, 125, '30 s trdo', 0.25, 50, '15 s lahko'), st_(3, 50, 'Počitek'), re_(13, 0.5, 125, '30 s trdo', 0.25, 50, '15 s lahko'), st_(3, 50, 'Počitek'), re_(13, 0.5, 125, '30 s trdo', 0.25, 50, '15 s lahko'), COOL] },
  { id: 'b-3030', cat: 'VO2max', name: '30/30 2 × 10', desc: '30 s trdo, 30 s lahko. Lažji uvod v VO2max trening.', b: [rp_(12, 45, 75, 'Ogrevanje'), re_(10, 0.5, 120, '30 s trdo', 0.5, 50, '30 s lahko'), st_(5, 50, 'Počitek'), re_(10, 0.5, 120, '30 s trdo', 0.5, 50, '30 s lahko'), COOL] },

  { id: 'b-spr', cat: 'Šprint', name: 'Šprinti 8 × 30 s', desc: 'Kratki šprinti z dolgim počitkom. Šprinti so v prosti vožnji, da daš vse od sebe.', b: [rp_(12, 45, 75, 'Ogrevanje'), { k: 'reps', r: 8, d: 0.5, p: 160, lab: 'Šprint', d2: 4.5, p2: 50, lab2: 'Počitek', free1: true }, COOL] },

  { id: 'b-rec45', cat: 'Regeneracija', name: 'Regeneracija 45 min', desc: 'Lahko vrtenje pod 55 % FTP za hitrejše okrevanje.', b: [st_(45, 50, 'Lahko', '90+')] },
  { id: 'b-rec30', cat: 'Regeneracija', name: 'Lahko vrtenje 30 min', desc: 'Kratko razgibavanje dan po trdem treningu.', b: [st_(30, 50, 'Lahko')] }
];
const WCATS = ['Vse', 'Test', 'Hujšanje', 'Vzdržljivost', 'Sweet spot', 'Prag', 'VO2max', 'Šprint', 'Regeneracija', 'Moje'];
const myWorkouts = () => LS.get('workouts', []);
const allWorkouts = () => WL.concat(myWorkouts().map((w) => Object.assign({ cat: 'Moje' }, w, { mine: true })));
const woById = (id) => allWorkouts().find((w) => w.id === id);
function woExpand(blocks) {
  const segs = []; let t = 0;
  const push = (d, p0, p1, lab, free, cad) => { const sec = Math.round(d * 60); if (sec <= 0) return; segs.push({ t0: t, d: sec, p0, p1, lab, free: !!free, cad: cad || '' }); t += sec; };
  for (const b of blocks) {
    if (b.k === 'reps') for (let i = 0; i < b.r; i++) { push(b.d, b.p, b.p, (b.lab || 'Interval') + ' ' + (i + 1) + '/' + b.r, b.free1, b.cad); push(b.d2, b.p2, b.p2, b.lab2 || 'Počitek', false, ''); }
    else if (b.k === 'ramp') push(b.d, b.p, b.to, b.lab || 'Rampa', false, b.cad);
    else push(b.d, b.p, b.p, b.lab || (b.k === 'free' ? 'Prosta vožnja' : 'Enakomerno'), b.k === 'free', b.cad);
  }
  return { segs, total: t };
}
function woStats(segs, ftp) {
  let tss = 0, kj = 0, sec = 0;
  for (const g of segs) { const pm = (g.p0 + g.p1) / 2 / 100, pq = (g.p0 * g.p0 + g.p0 * g.p1 + g.p1 * g.p1) / 3 / 10000; tss += g.d / 3600 * pq * 100; kj += ftp * pm * g.d / 1000; sec += g.d; }
  return { sec, tss: Math.round(tss), ifac: sec ? Math.sqrt(tss / (sec / 3600) / 100) : 0, kj: Math.round(kj) };
}
const zcol = (pct) => PZ[zoneOf(PZ, pct / 100)][2];
function woBars(segs, total, opts = {}) {
  const mx = 165, sel = opts.sel;
  let h = `<div class="ftp" style="bottom:${(100 / mx * 100).toFixed(1)}%"></div>`;
  for (const g of segs) {
    const n = g.p0 !== g.p1 ? Math.max(2, Math.min(12, Math.round(g.d / 30))) : 1;
    for (let k = 0; k < n; k++) {
      const p = g.p0 + (g.p1 - g.p0) * (k + 0.5) / n, l = (g.t0 + g.d * k / n) / total * 100, w = g.d / n / total * 100 + 0.06;
      const st = `left:${l.toFixed(2)}%;width:${w.toFixed(2)}%;height:${Math.min(100, p / mx * 100).toFixed(1)}%;background:${g.free ? 'repeating-linear-gradient(45deg,' + zcol(p) + ' 0 6px,#2c343e 6px 10px)' : zcol(p)}`;
      if (opts.pick) h += `<button data-bi="${g.bi}" aria-label="${esc(g.lab)}" style="${st};opacity:${sel == null || g.bi === sel ? 1 : 0.55};${g.bi === sel ? 'box-shadow:inset 0 3px 0 #fff' : ''}"></button>`;
      else h += `<i style="${st}"></i>`;
    }
  }
  return h;
}
function axisHTML(total) {
  const m = total / 60, step = m > 120 ? 30 : m > 60 ? 15 : m > 30 ? 10 : 5;
  let h = '';
  for (let x = 0; x <= m - step * 0.75; x += step) h += `<span style="left:${(x / m * 100).toFixed(1)}%">${x}</span>`;
  return h + `<span style="right:0">${hms(total)}</span>`;
}

/* library */
S.wcat = 0; S.wsel = 'b-2x20'; S.woRoute = LS.get('woRoute', false);
function renderWorkouts() {
  const p = prof(), cat = WCATS[S.wcat], list = allWorkouts().filter((w) => cat === 'Vse' || w.cat === cat);
  $('woCats').innerHTML = WCATS.map((c, i) => `<button class="chip${i === S.wcat ? ' on' : ''}" data-i="${i}">${c}</button>`).join('');
  $('woList').innerHTML = list.length ? list.map((w) => { const e = woExpand(w.b), st = woStats(e.segs, p.ftp); return `<button class="woc${w.id === S.wsel ? ' on' : ''}" data-id="${esc(w.id)}"><span class="top"><b>${esc(w.name)}</b><span>${esc(w.cat)}</span></span><span class="wograph" style="height:38px;display:block">${woBars(e.segs, e.total)}</span><span class="meta">${hms(e.total)} · TSS ${st.tss} · IF ${fmt(st.ifac, 2)} · ${thou(st.kj)} kcal</span></button>`; }).join('') : '<div class="empty">Ni vadb v tej skupini. Ustvari svojo z gumbom »+ Nova vadba« ali jo uvozi.</div>';
  const w = woById(S.wsel) || list[0];
  if (!w) { $('woDet').innerHTML = '<div class="empty">Izberi vadbo.</div>'; return; }
  S.wsel = w.id;
  const e = woExpand(w.b), st = woStats(e.segs, p.ftp);
  const rows = w.b.map((b) => {
    const W_ = (q) => Math.round(p.ftp * q / 100);
    if (b.k === 'reps') return `<div class="worow"><span class="sw" style="background:${zcol(b.p)}"></span><span>${b.r} × (${fmtMin(b.d)} ${esc(b.lab || 'delo').toLowerCase()} + ${fmtMin(b.d2)} ${esc(b.lab2 || 'počitek').toLowerCase()})</span><span class="r sub">${hms(Math.round(b.r * (b.d + b.d2) * 60))}</span><span class="r"><b>${b.free1 ? 'na polno' : W_(b.p) + ' W'}</b> / ${W_(b.p2)} W</span></div>`;
    if (b.k === 'ramp') return `<div class="worow"><span class="sw" style="background:${zcol((b.p + b.to) / 2)}"></span><span>${esc(b.lab || 'Rampa')}</span><span class="r sub">${hms(Math.round(b.d * 60))}</span><span class="r">${W_(b.p)} → ${W_(b.to)} W</span></div>`;
    return `<div class="worow"><span class="sw" style="background:${zcol(b.p)}"></span><span>${esc(b.lab || '')}${b.cad ? ' <span class="sub">· kadenca ' + esc(b.cad) + '</span>' : ''}</span><span class="r sub">${hms(Math.round(b.d * 60))}</span><span class="r"><b>${b.k === 'free' ? 'prosto' : W_(b.p) + ' W'}</b> <span class="sub">${b.p} %</span></span></div>`;
  }).join('');
  const routes = S.routes.map((r) => `<option value="${esc(r.id)}"${r.id === S.set.routeId ? ' selected' : ''}>${esc(r.name)}</option>`).join('');
  const ready = BT.tr.connected || S.set.demo;
  $('woDet').innerHTML = `<div><div style="font:700 30px/1.05 var(--num)">${esc(w.name)}</div><div class="sub" style="margin-top:4px">${esc(w.desc || '')}</div></div>
    <div class="wograph" style="height:150px">${woBars(e.segs, e.total)}</div><div class="woaxis">${axisHTML(e.total)}</div>
    <div class="stats3" style="grid-template-columns:repeat(4,minmax(0,1fr))"><div class="rsel" style="padding:8px 10px"><small style="color:var(--mute);font-size:12px">Trajanje</small><b>${hms(e.total)}</b></div><div class="rsel" style="padding:8px 10px"><small style="color:var(--mute);font-size:12px">TSS</small><b>${st.tss}</b></div><div class="rsel" style="padding:8px 10px"><small style="color:var(--mute);font-size:12px">IF</small><b>${fmt(st.ifac, 2)}</b></div><div class="rsel" style="padding:8px 10px"><small style="color:var(--mute);font-size:12px">Kalorije</small><b>${thou(st.kj)}</b></div></div>
    <div class="sub" style="font-weight:500">Intervali za ${esc(p.name)} · FTP ${p.ftp} W</div>
    <div style="max-height:260px;overflow:auto">${rows}</div>
    <div class="dev" style="flex-wrap:wrap"><span class="grow"><b>Vozi po poti</b><small>Pot je za pogled, trenažer drži moč</small></span>${S.routes.length ? `<select id="woRt" class="inp" style="max-width:200px;color:var(--ink)">${routes}</select>` : '<span class="sub">ni poti</span>'}<button id="woRtT" class="toggle${S.woRoute && S.routes.length ? ' on' : ''}" aria-label="Vozi po poti" aria-pressed="${S.woRoute}"></button></div>
    <a href="#" id="woToLib" style="font-size:14px">Uredi ali podvoji v Knjižnici →</a>
    <button id="woGo" class="btn primary big"${ready ? '' : ' disabled'}>Začni vadbo · ERG</button>${ready ? '' : '<span class="sub" style="font-size:13px;text-align:center">Najprej poveži trenažer (Nova vožnja → Naprave) ali vklopi testni način.</span>'}`;
  if ($('woRt')) $('woRt').addEventListener('change', () => { S.set.routeId = $('woRt').value; saveSet(); });
  $('woRtT').addEventListener('click', () => { if (!S.routes.length) return; S.woRoute = !S.woRoute; LS.set('woRoute', S.woRoute); renderWorkouts(); });
  $('woToLib').addEventListener('click', (e) => { e.preventDefault(); S.lwsel = w.id; renderLibWorkouts(); setLibTab('workouts'); showView('library'); });
  $('woGo').addEventListener('click', () => {
    const r = S.woRoute ? routeById(S.set.routeId) : null;
    const wo = Object.assign({ id: w.id, name: w.name, test: w.test, hrz: w.hrz }, woExpand(w.b));
    if (r) startRide(r, getBuilt(r), wo); else startRide(FLAT.r, FLAT.b, wo);
  });
}
const fmtMin = (m) => m < 1 ? Math.round(m * 60) + ' s' : (m % 1 ? fmt(m, 1) : m) + ' min';
/* knjižnica: upravljanje vadb */
S.lwcat = 0; S.lwsel = 'b-2x20';
function renderLibWorkouts() {
  const p = prof(), cat = WCATS[S.lwcat], list = allWorkouts().filter((w) => cat === 'Vse' || w.cat === cat);
  $('lwCats').innerHTML = WCATS.map((c, i) => `<button class="chip${i === S.lwcat ? ' on' : ''}" data-i="${i}">${c}</button>`).join('');
  $('lwList').innerHTML = list.length ? list.map((w) => { const e = woExpand(w.b), st = woStats(e.segs, p.ftp); return `<button class="woc${w.id === S.lwsel ? ' on' : ''}" data-id="${esc(w.id)}"><span class="top"><b>${esc(w.name)}</b><span>${w.mine ? 'moja · ' : ''}${esc(w.cat)}</span></span><span class="wograph" style="height:38px;display:block">${woBars(e.segs, e.total)}</span><span class="meta">${hms(e.total)} · TSS ${st.tss} · IF ${fmt(st.ifac, 2)}</span></button>`; }).join('') : '<div class="empty">Ni vadb v tej skupini.</div>';
  const w = woById(S.lwsel) || list[0];
  if (!w) { $('lwDet').innerHTML = '<div class="empty">Izberi vadbo.</div>'; return; }
  S.lwsel = w.id;
  const e = woExpand(w.b), st = woStats(e.segs, p.ftp);
  $('lwDet').innerHTML = `<div><div style="font:700 28px/1.05 var(--num)">${esc(w.name)}</div><div class="sub" style="margin-top:4px">${w.mine ? 'Moja vadba' : 'Vgrajena vadba'} · ${esc(w.cat)}</div><div class="sub" style="margin-top:6px">${esc(w.desc || '')}</div></div>
    <div class="wograph" style="height:140px">${woBars(e.segs, e.total)}</div><div class="woaxis">${axisHTML(e.total)}</div>
    <div class="sub">${hms(e.total)} · TSS ${st.tss} · IF ${fmt(st.ifac, 2)} · ${w.b.length} ${w.b.length === 1 ? 'blok' : w.b.length === 2 ? 'bloka' : w.b.length < 5 ? 'bloki' : 'blokov'}</div>
    <div class="row" style="flex-wrap:wrap;margin-top:auto">${w.mine ? '<button id="lwEdit" class="btn primary">Uredi</button>' : '<button id="lwEdit" class="btn primary">Uredi kopijo</button>'}<button id="lwDup" class="btn">Podvoji</button>${w.mine ? '<button id="lwDel" class="btn danger">Izbriši</button>' : ''}</div>
    <button id="lwUse" class="btn big">Izberi za vadbo →</button>
    ${w.mine ? '' : '<div class="sub" style="font-size:13px">Vgrajenih vadb ni mogoče spremeniti, lahko pa narediš svojo kopijo.</div>'}`;
  $('lwEdit').addEventListener('click', () => openEditor(w, !w.mine));
  $('lwDup').addEventListener('click', () => { const c = JSON.parse(JSON.stringify(w)); c.id = 'c' + Date.now(); c.name = w.name + ' (kopija)'; c.cat = w.mine ? w.cat : 'Moje'; delete c.mine; setMyWorkouts(myWorkouts().concat([c])); S.lwsel = c.id; S.lwcat = 0; renderLibWorkouts(); renderWorkouts(); toast('Vadba podvojena.'); });
  if ($('lwDel')) $('lwDel').addEventListener('click', () => { const bt = $('lwDel'); if (!bt.dataset.armed) { bt.dataset.armed = 1; bt.textContent = 'Res izbriši?'; return; } setMyWorkouts(myWorkouts().filter((x) => x.id !== w.id)); S.lwsel = 'b-2x20'; if (S.wsel === w.id) S.wsel = 'b-2x20'; renderLibWorkouts(); renderWorkouts(); toast('Vadba izbrisana.'); });
  $('lwUse').addEventListener('click', () => { S.wsel = w.id; S.wcat = 0; renderWorkouts(); setTrMode('wo'); showView('train'); });
}
$('lwCats').addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; S.lwcat = +b.dataset.i; renderLibWorkouts(); });
$('lwList').addEventListener('click', (e) => { const b = e.target.closest('.woc'); if (!b) return; S.lwsel = b.dataset.id; renderLibWorkouts(); });
$('woCats').addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; S.wcat = +b.dataset.i; renderWorkouts(); });
$('woList').addEventListener('click', (e) => { const b = e.target.closest('.woc'); if (!b) return; S.wsel = b.dataset.id; renderWorkouts(); });
$('woNew').addEventListener('click', () => openEditor({ id: null, name: 'Nova vadba', cat: 'Moje', b: [rp_(10, 45, 70, 'Ogrevanje'), st_(20, 90, 'Glavni del'), rp_(10, 55, 40, 'Ohlajanje')] }, true));
// virtual flat road for workouts without a route
const FLAT = (() => {
  const n = 1001, lat = [], lon = [], ele = [], R0 = 10000 / (2 * Math.PI);
  for (let i = 0; i < n; i++) { const a = i / (n - 1) * 2 * Math.PI; lat.push(46 + R0 * Math.sin(a) / 111320); lon.push(14.5 + R0 * (1 - Math.cos(a)) / (111320 * Math.cos(46 * Math.PI / 180))); ele.push(300 + Math.sin(a * 6) * 1.5); }
  const s = { step: 10, lat, lon, ele, time: [] };
  return { r: { id: null, name: 'Ravna cesta', file: '', s }, b: finishRoute(s, 2) };
})();

/* editor */
S.we = null;
const WE_TYPES = [['steady', 'Enakomerno', 90], ['ramp', 'Rampa', 60], ['reps', 'Ponovitve', 110], ['free', 'Prosto (brez ERG)', 100]];
function openEditor(w, asCopy) {
  S.we = { id: asCopy ? null : w.id, name: asCopy && w.id ? w.name + (w.mine ? '' : ' (moja)') : w.name, cat: w.mine || !w.id ? (w.cat || 'Moje') : 'Moje', desc: w.desc || '', b: JSON.parse(JSON.stringify(w.b)), sel: 0 };
  $('weName').value = S.we.name;
  renderEditor(); showView('weditor');
}
function renderEditor() {
  const we = S.we, p = prof();
  const e = woExpand(we.b); e.segs.forEach((g) => { g.bi = null; });
  // map segments to blocks
  let si = 0; we.b.forEach((b, bi) => { const n = b.k === 'reps' ? b.r * 2 : 1; for (let k = 0; k < n; k++) if (e.segs[si]) e.segs[si++].bi = bi; });
  $('weGraph').innerHTML = e.total ? woBars(e.segs, e.total, { pick: true, sel: we.sel }) : '';
  $('weAxis').innerHTML = e.total ? axisHTML(e.total) : '';
  $('weCat').innerHTML = WCATS.slice(1).map((c) => `<button data-v="${c}" class="${c === we.cat ? 'on' : ''}">${c}</button>`).join('');
  const inp = (f, v, lab, ph) => `<label class="inp"><input data-f="${f}" value="${esc(v == null ? '' : v)}" aria-label="${lab}" placeholder="${ph || ''}"></label>`;
  $('weRows').innerHTML = we.b.map((b, i) => {
    const name = { steady: 'Enakomerno', ramp: 'Rampa', reps: 'Ponovitve', free: 'Prosto' }[b.k];
    const col = zcol(b.k === 'ramp' ? (b.p + b.to) / 2 : b.p);
    return `<div class="werow${i === we.sel ? ' on' : ''}" data-i="${i}"><span class="mv"><button data-mv="-1" aria-label="Premakni gor">↑</button><button data-mv="1" aria-label="Premakni dol">↓</button></span>
      <span class="nm"><span class="sw" style="width:12px;height:12px;border-radius:3px;background:${col};flex:none"></span><label class="inp" style="flex:1"><input data-f="lab" value="${esc(b.lab || '')}" aria-label="Ime bloka" placeholder="${name}"></label></span>
      ${b.k === 'reps' ? inp('d', fmtN(b.d) + ' / ' + fmtN(b.d2), 'Trajanje dela in počitka', 'delo / počitek') : inp('d', fmtN(b.d), 'Trajanje')}
      ${b.k === 'reps' ? inp('p', b.p + ' / ' + b.p2, 'Moč dela in počitka') : inp('p', b.p, 'Moč')}
      ${b.k === 'ramp' ? inp('to', b.to, 'Končna moč') : '<span class="sub" style="text-align:center">–</span>'}
      ${inp('cad', b.cad, 'Kadenca', 'poljubna')}
      ${b.k === 'reps' ? inp('r', b.r, 'Ponovitve') : '<span class="sub" style="text-align:center">1</span>'}
      <button class="btn danger" data-del="1" aria-label="Izbriši blok" style="width:40px;padding:0">✕</button></div>`;
  }).join('') || '<div class="empty">Dodaj prvi blok.</div>';
  $('wePal').innerHTML = WE_TYPES.map((t) => `<button class="palb" data-add="${t[0]}"><span style="width:10px;height:10px;border-radius:3px;background:${t[0] === 'free' ? '#9aa4ae' : zcol(t[2])}"></span>${t[1]}</button>`).join('');
  const st = woStats(e.segs, p.ftp);
  const zs = new Array(PZ.length).fill(0);
  for (const g of e.segs) { const n = 10; for (let k = 0; k < n; k++) zs[zoneOf(PZ, (g.p0 + (g.p1 - g.p0) * (k + 0.5) / n) / 100)] += g.d / n; }
  const keyB = we.b.filter((b) => b.k !== 'free').reduce((a, b) => (!a || b.p > a.p ? b : a), null);
  $('weSum').innerHTML = `<div class="sub" style="font-weight:500">Povzetek</div>
    <div class="stats3" style="grid-template-columns:repeat(2,minmax(0,1fr))"><div class="rsel" style="padding:8px 10px"><small style="color:var(--mute);font-size:12px">Trajanje</small><b>${hms(e.total)}</b></div><div class="rsel" style="padding:8px 10px"><small style="color:var(--mute);font-size:12px">TSS</small><b>${st.tss}</b></div><div class="rsel" style="padding:8px 10px"><small style="color:var(--mute);font-size:12px">IF</small><b>${fmt(st.ifac, 2)}</b></div><div class="rsel" style="padding:8px 10px"><small style="color:var(--mute);font-size:12px">Kalorije (${esc(p.name)})</small><b>${thou(st.kj)}</b></div></div>
    <div class="sub" style="font-weight:500">Čas v conah</div>${zoneBars(PZ, zs)}
    ${keyB ? `<div class="sub" style="font-weight:500;margin-top:4px">Najtežji blok (${keyB.p} %) za</div>` + S.profiles.map((q) => `<div class="row"><span class="av s" style="background:${q.color}">${esc(q.name[0].toUpperCase())}</span><span style="flex:1">${esc(q.name)}</span><b>${Math.round(q.ftp * keyB.p / 100)} W</b><span class="sub" style="width:80px;text-align:right;font-size:13px">FTP ${q.ftp}</span></div>`).join('') : ''}`;
}
const fmtN = (x) => String(+(+x).toFixed(2)).replace('.', ',');
const pnum = (v, d) => { const x = parseFloat(String(v).replace(',', '.')); return isFinite(x) ? x : d; };
$('weGraph').addEventListener('click', (e) => { const b = e.target.closest('button[data-bi]'); if (!b) return; S.we.sel = +b.dataset.bi; renderEditor(); });
$('weCat').addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; S.we.cat = b.dataset.v; renderEditor(); });
$('wePal').addEventListener('click', (e) => {
  const b = e.target.closest('[data-add]'); if (!b) return;
  const k = b.dataset.add, nb = k === 'reps' ? re_(5, 3, 110, 'Interval', 3, 50) : k === 'ramp' ? rp_(5, 50, 75, 'Rampa') : k === 'free' ? fr_(10, 100, 'Prosta vožnja') : st_(10, 75, 'Enakomerno');
  S.we.b.splice(S.we.sel + 1, 0, nb); S.we.sel = Math.min(S.we.b.length - 1, S.we.sel + 1); renderEditor();
});
$('weRows').addEventListener('click', (e) => {
  const row = e.target.closest('.werow'); if (!row) return;
  const i = +row.dataset.i, mv = e.target.closest('[data-mv]'), del = e.target.closest('[data-del]');
  if (mv) { const j = i + +mv.dataset.mv; if (j >= 0 && j < S.we.b.length) { const t = S.we.b[i]; S.we.b[i] = S.we.b[j]; S.we.b[j] = t; S.we.sel = j; renderEditor(); } return; }
  if (del) { S.we.b.splice(i, 1); S.we.sel = Math.max(0, Math.min(S.we.sel, S.we.b.length - 1)); renderEditor(); return; }
  if (S.we.sel !== i && !e.target.closest('input')) { S.we.sel = i; renderEditor(); }
  else S.we.sel = i;
});
$('weRows').addEventListener('change', (e) => {
  const inp = e.target.closest('input[data-f]'), row = e.target.closest('.werow'); if (!inp || !row) return;
  const b = S.we.b[+row.dataset.i], f = inp.dataset.f, v = inp.value.trim();
  const two = (str, a, c) => { const q = str.split('/'); return [pnum(q[0], a), pnum(q[1] != null ? q[1] : q[0], c)]; };
  if (f === 'lab') b.lab = v;
  else if (f === 'cad') b.cad = v;
  else if (f === 'd') { if (b.k === 'reps') { const [x, y] = two(v, b.d, b.d2); b.d = Math.max(0.1, Math.min(240, x)); b.d2 = Math.max(0, Math.min(240, y)); } else b.d = Math.max(0.1, Math.min(600, pnum(v, b.d))); }
  else if (f === 'p') { if (b.k === 'reps') { const [x, y] = two(v, b.p, b.p2); b.p = Math.max(20, Math.min(250, Math.round(x))); b.p2 = Math.max(20, Math.min(250, Math.round(y))); } else b.p = Math.max(20, Math.min(250, Math.round(pnum(v, b.p)))); }
  else if (f === 'to') b.to = Math.max(20, Math.min(250, Math.round(pnum(v, b.to))));
  else if (f === 'r') b.r = Math.max(1, Math.min(50, Math.round(pnum(v, b.r))));
  renderEditor();
});
$('weName').addEventListener('change', () => { S.we.name = $('weName').value.trim() || S.we.name; });
const closeEditor = () => { renderWorkouts(); renderLibWorkouts(); setLibTab('workouts'); showView('library'); };
$('weBack').addEventListener('click', (e) => { e.preventDefault(); closeEditor(); });
$('weCancel').addEventListener('click', closeEditor);
$('weSave').addEventListener('click', () => {
  const we = S.we; if (!we.b.length) { toast('Vadba nima nobenega bloka.'); return; }
  we.name = $('weName').value.trim() || we.name;
  const list = myWorkouts(), w = { id: we.id || 'c' + Date.now(), name: we.name, cat: we.cat, desc: we.desc, b: we.b };
  const i = list.findIndex((x) => x.id === w.id); if (i >= 0) list[i] = w; else list.push(w);
  setMyWorkouts(list); S.wsel = S.lwsel = w.id; S.wcat = S.lwcat = WCATS.indexOf(w.cat) > 0 ? WCATS.indexOf(w.cat) : 0; toast('Vadba shranjena.'); closeEditor();
});

/* import .zwo / .erg / .mrc */
function parseZWO(text) {
  const d = new DOMParser().parseFromString(text, 'application/xml');
  const wk = d.getElementsByTagName('workout')[0]; if (!wk) throw new Error('Ni Zwift vadbe.');
  const A = (el, k, def) => { const v = el.getAttribute(k) || el.getAttribute(k.toLowerCase()); return v != null ? parseFloat(v) : def; };
  const b = [];
  for (const el of wk.children) {
    const n = el.tagName.toLowerCase(), dur = A(el, 'Duration', 0) / 60, cad = el.getAttribute('Cadence') || '';
    if (n === 'warmup' || n === 'cooldown' || n === 'ramp') b.push(Object.assign(rp_(dur, Math.round(A(el, 'PowerLow', 0.5) * 100), Math.round(A(el, 'PowerHigh', 0.5) * 100), n === 'warmup' ? 'Ogrevanje' : n === 'cooldown' ? 'Ohlajanje' : 'Rampa'), { cad }));
    else if (n === 'steadystate') b.push(st_(dur, Math.round(A(el, 'Power', 0.6) * 100), 'Enakomerno', cad));
    else if (n === 'intervalst') b.push(re_(A(el, 'Repeat', 1), A(el, 'OnDuration', 60) / 60, Math.round(A(el, 'OnPower', 1) * 100), 'Interval', A(el, 'OffDuration', 60) / 60, Math.round(A(el, 'OffPower', 0.5) * 100), 'Počitek', el.getAttribute('Cadence') || ''));
    else if (n === 'freeride' || n === 'maxeffort') b.push(fr_(dur, 100, n === 'maxeffort' ? 'Na polno' : 'Prosta vožnja'));
  }
  const nm = d.getElementsByTagName('name')[0], ds = d.getElementsByTagName('description')[0];
  return { name: nm ? nm.textContent.trim() : '', desc: ds ? ds.textContent.trim() : '', b };
}
function parseERG(text, isMrc) {
  const lines = text.split(/\r?\n/); let ftp = prof().ftp, inData = false; const pts = []; let name = '', desc = '';
  for (const l of lines) {
    const t = l.trim();
    if (/^FTP\s*=/i.test(t)) ftp = parseFloat(t.split('=')[1]) || ftp;
    if (/^FILE NAME\s*=/i.test(t)) name = t.split('=').slice(1).join('=').trim();
    if (/^DESCRIPTION\s*=/i.test(t)) desc = t.split('=').slice(1).join('=').trim();
    if (/^\[COURSE DATA\]/i.test(t)) { inData = true; continue; }
    if (/^\[END COURSE DATA\]/i.test(t)) { inData = false; continue; }
    if (inData) { const q = t.split(/\s+/).map(parseFloat); if (q.length >= 2 && isFinite(q[0]) && isFinite(q[1])) pts.push(q); }
  }
  if (pts.length < 2) throw new Error('V datoteki ni podatkov o vadbi.');
  const pc = (v) => Math.round(isMrc ? v : v / ftp * 100), b = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const d = pts[i + 1][0] - pts[i][0]; if (d <= 0) continue;
    const a = pc(pts[i][1]), z = pc(pts[i + 1][1]);
    b.push(a === z ? st_(d, a, 'Enakomerno') : rp_(d, a, z, 'Rampa'));
  }
  return { name, desc, b };
}
$('woImp').addEventListener('change', async (e) => {
  let n = 0;
  for (const f of e.target.files) {
    try {
      const t = await f.text(), ext = f.name.split('.').pop().toLowerCase();
      const w = ext === 'zwo' ? parseZWO(t) : parseERG(t, ext === 'mrc');
      if (!w.b.length) throw new Error('Vadba je prazna.');
      const list = myWorkouts(); const id = 'c' + Date.now() + n;
      list.push({ id, name: w.name || f.name.replace(/\.\w+$/, ''), cat: 'Moje', desc: w.desc || 'Uvoženo iz ' + f.name, b: w.b });
      setMyWorkouts(list); S.wsel = id; n++;
    } catch (err) { toast(f.name + ': ' + err.message, 6000); }
  }
  e.target.value = '';
  if (n) { S.lwcat = WCATS.indexOf('Moje'); S.lwsel = S.wsel; renderLibWorkouts(); renderWorkouts(); toast('Uvoženih vadb: ' + n); }
});

/* ERG control during ride */
function sendErg(w) {
  if (!BT.tr.ctrl) return;
  const now = performance.now(), v = Math.max(0, Math.min(2000, Math.round(w)));
  if (R.ctl === 'erg' && R.ergLast != null && Math.abs(v - R.ergLast) < 1 && now - R.ergT < 3000) return;
  if (now - R.ergT < 700) return;
  R.ctl = 'erg'; R.ergLast = v; R.ergT = now;
  cpWrite([0x05, v & 0xff, (v >> 8) & 0xff]);
}
function woStep(dt) {
  const wo = R.wo;
  R.wt = Math.min(wo.total, R.wt + dt);
  let i = R.segIdx < 0 ? 0 : R.segIdx;
  while (i < wo.segs.length - 1 && R.wt >= wo.segs[i].t0 + wo.segs[i].d) i++;
  if (i !== R.segIdx) { R.segIdx = i; R.segStart = performance.now(); }
  const g = wo.segs[i], f = Math.min(1, (R.wt - g.t0) / g.d);
  R.woSeg = g;
  R.woPct = (g.p0 + (g.p1 - g.p0) * f) * R.woInt;
  R.woTarget = R.p.ftp * R.woPct / 100;
  // power match: correct trainer target with the power meter
  const now = performance.now();
  if (S.set.srcP === 'pm' && BT.pm.connected && fresh(BT.pm.tP) && BT.tr.connected && !g.free && !R.woSim && now - R.segStart > 8000 && now - R.lastCorrT > 1000) {
    R.lastCorrT = now;
    const c = curCad();
    if (c == null || c > 40) { const err = R.woTarget - R.pAvg; R.corr = Math.max(-R.woTarget * 0.15, Math.min(R.woTarget * 0.15, R.corr + 0.12 * err)); }
  }
}
$('woMinus').addEventListener('click', () => { R.woInt = Math.max(0.5, Math.round((R.woInt - 0.05) * 100) / 100); $('woInt').textContent = Math.round(R.woInt * 100) + ' %'; });
$('woPlus').addEventListener('click', () => { R.woInt = Math.min(1.5, Math.round((R.woInt + 0.05) * 100) / 100); $('woInt').textContent = Math.round(R.woInt * 100) + ' %'; });
$('woSkip').addEventListener('click', () => { if (!R.wo) return; const g = R.wo.segs[Math.max(0, R.segIdx)]; R.wt = Math.min(R.wo.total - 0.5, g.t0 + g.d + 0.01); });
$('woMode').addEventListener('click', () => { R.woSim = !R.woSim; $('woMode').textContent = R.woSim ? 'Nazaj na ERG' : 'Način naklona'; lastSent = null; lastSentT = 0; R.ergLast = null; });
function drawWorkout() {
  const wo = R.wo, g = R.woSeg; if (!wo || !g) return;
  const i = R.segIdx, left = g.t0 + g.d - R.wt, nx = wo.segs[i + 1];
  const pct = R.woPct || 0, free = g.free || R.woSim;
  $('woT').style.background = free ? '#9aa4ae' : zcol(pct);
  setText('woLab', g.lab + (free ? ' · prosto' : ' · ' + PZ[zoneOf(PZ, pct / 100)][1].split(' · ')[0]));
  setText('woPct', free ? (R.woSim ? 'način naklona' : 'brez ERG') : Math.round(pct) + ' % FTP');
  $('woTgt').innerHTML = free ? (g.p0 >= 100 ? 'na polno' : '~' + Math.round(R.woTarget) + '<span style="font-size:.4em"> W</span>') : Math.round(R.woTarget) + '<span style="font-size:.4em"> W</span>';
  setText('woLeft', hms(Math.ceil(left)));
  $('woProg').style.width = ((R.wt - g.t0) / g.d * 100).toFixed(1) + '%';
  const P = Math.round(R.pAvg), dd = P - Math.round(R.woTarget);
  setText('woAct', 'Tvoja moč: ' + P + ' W' + (free ? '' : ' (' + (dd > 0 ? '+' : '') + dd + ' W)'));
  setText('woNext', nx ? 'Naprej: ' + nx.lab + ' · ' + hms(nx.d) + (nx.free ? '' : ' · ' + Math.round(R.p.ftp * nx.p0 * R.woInt / 100) + ' W') : 'Zadnji interval');
  const st = R.time > 0 ? Math.round(R.time * npOf(R.rec.map((q) => q.p)) ** 2 / (R.p.ftp ** 2 * 3600) * 100) : 0;
  setText('woNote', hms(R.wt) + ' od ' + hms(wo.total) + ' · TSS ' + st + (R.corr && Math.abs(R.corr) >= 1 ? ' · popravek merilca ' + (R.corr > 0 ? '+' : '') + Math.round(R.corr) + ' W' : ''));
  $('ergPill').className = 'pill ' + (free ? '' : 'ok'); $('ergPill').textContent = free ? (R.woSim ? 'Naklon' : 'Prosto') : 'ERG · ' + Math.round(R.woTarget) + ' W';
  // graph
  const c = cv.wog; if (!c._w) return;
  const x = ctxOf(c), W = c._w, H = c._h - 2, mx = 165, T = wo.total;
  const X = (t) => t / T * W, Y = (p) => H - Math.min(1, p / mx) * H;
  for (const s of wo.segs) {
    const n = s.p0 !== s.p1 ? Math.max(2, Math.round(s.d / 20)) : 1;
    for (let k = 0; k < n; k++) {
      const p = (s.p0 + (s.p1 - s.p0) * (k + 0.5) / n) * R.woInt, t0 = s.t0 + s.d * k / n, t1 = t0 + s.d / n;
      x.globalAlpha = t1 <= R.wt ? 0.95 : t0 < R.wt ? 0.8 : 0.35;
      x.fillStyle = s.free ? '#6b7480' : zcol(p); x.fillRect(X(t0), Y(p), Math.max(1, X(t1) - X(t0) + 0.5), H - Y(p));
    }
  }
  x.globalAlpha = 1;
  x.strokeStyle = '#3ddc84'; x.setLineDash([5, 5]); x.globalAlpha = 0.6; x.beginPath(); x.moveTo(0, Y(100)); x.lineTo(W, Y(100)); x.stroke(); x.setLineDash([]); x.globalAlpha = 1;
  // actual power (5 s average) along workout time
  const rec = R.rec; if (rec.length > 2) {
    x.strokeStyle = '#ffffff'; x.lineWidth = 1.5; x.beginPath();
    const step = Math.max(1, Math.floor(rec.length / W));
    let acc = 0; const q = [];
    for (let k = 0; k < rec.length; k++) { acc += rec[k].p; if (k >= 5) acc -= rec[k - 5].p; q.push(acc / Math.min(k + 1, 5)); }
    for (let k = 0; k < rec.length; k += step) { const px = X(rec[k].wt || 0), py = Y(q[k] / R.p.ftp * 100); k ? x.lineTo(px, py) : x.moveTo(px, py); }
    x.stroke();
  }
  x.fillStyle = '#fff'; x.fillRect(X(R.wt) - 1, 0, 2, H);
}

/* ---------------- resume (prekinjena vožnja) ---------------- */
const RK = (pid) => 'resume.' + pid;
const REC_K = ['t', 'ele', 'd', 'p', 'hr', 'cad', 'v', 'bal', 'tg', 'wt'];
function saveResume(force) {
  if (!R.on || R.time < (force ? 1 : 5)) return;
  const d = { routeId: R.route.id, rev: R.rev, startX: R.startX, woId: R.wo ? R.wo.id : null, woInt: R.woInt, x: R.x, dist: R.dist, time: R.time, kj: R.kj, climbed: R.climbed, wt: R.wt,
    startDate: R.startDate, hrSum: R.hrSum, hrN: R.hrN, pSum: R.pSum, pN: R.pN, cmpPm: R.cmpPm, cmpTr: R.cmpTr, cmpT: R.cmpT, savedAt: Date.now(),
    name: R.wo ? R.wo.name : R.route.name + (R.rev ? ' (obratno)' : ''), len: R.wo ? R.wo.total : R.b.length,
    rec: R.rec.map((q) => REC_K.map((k) => (q[k] == null ? null : typeof q[k] === 'number' ? +q[k].toFixed(k === 'v' || k === 'wt' ? 2 : k === 't' ? 0 : 1) : q[k]))) };
  try { localStorage.setItem('trz.' + RK(R.p.id), JSON.stringify(d)); R.savedT = performance.now(); } catch (e) { console.warn('shranjevanje prekinjene vožnje', e); }
  if (force || performance.now() - (R.savedRT || 0) > 15000) { R.savedRT = performance.now(); rPut('kv/' + RK(R.p.id), d, { ls: RK(R.p.id) }); }
}
function clearResume(pid) { try { localStorage.removeItem('trz.' + RK(pid)); } catch (e) { } rPut('kv/' + RK(pid), null, { ls: RK(pid) }); }
function renderResume() {
  const p = prof(), d = LS.get(RK(p.id), null), box = $('resumeBox');
  if (!d) { box.classList.add('hidden'); return; }
  box.classList.remove('hidden');
  const prog = d.woId ? Math.round(d.wt / d.len * 100) + ' % vadbe' : fmt(d.x / 1000) + ' od ' + fmt(d.len / 1000) + ' km';
  box.innerHTML = `<span><b>Nedokončana vožnja:</b> ${esc(d.name)} · ${prog} · ${hms3(d.time)} · prekinjeno ${ago(d.savedAt)}</span><span class="row"><button id="resGo" class="btn primary">Nadaljuj vožnjo</button><button id="resSave" class="btn">Shrani v arhiv</button><button id="resDel" class="btn danger">Zavrzi</button></span>`;
  $('resGo').addEventListener('click', () => resumeRide(d, false));
  $('resSave').addEventListener('click', () => resumeRide(d, true));
  $('resDel').addEventListener('click', () => { const b = $('resDel'); if (!b.dataset.armed) { b.dataset.armed = 1; b.textContent = 'Res zavrzi?'; return; } clearResume(p.id); renderResume(); });
}
function resumeRide(d, saveOnly) {
  const r = d.routeId ? routeById(d.routeId) : FLAT.r;
  if (!r) { toast('Pot te vožnje je bila izbrisana.'); return; }
  const b = d.routeId ? getBuilt(r, d.rev) : FLAT.b;
  let wo = null;
  if (d.woId) { const w = woById(d.woId); if (!w) { toast('Vadba te vožnje je bila izbrisana.'); return; } wo = Object.assign({ id: w.id, name: w.name, test: w.test }, woExpand(w.b)); }
  startRide(r, b, wo, { startX: d.startX, rev: d.rev });
  Object.assign(R, { x: d.x, dist: d.dist || 0, time: d.time, kj: d.kj, climbed: d.climbed, wt: d.wt || 0, woInt: d.woInt || 1, startDate: d.startDate, hrSum: d.hrSum, hrN: d.hrN, pSum: d.pSum, pN: d.pN, cmpPm: d.cmpPm || 0, cmpTr: d.cmpTr || 0, cmpT: d.cmpT || 0, segIdx: -1,
    rec: d.rec.map((a) => { const q = {}; REC_K.forEach((k, i) => { q[k] = a[i]; }); return q; }), lastRec: Math.floor(d.time) });
  $('woInt').textContent = Math.round(R.woInt * 100) + ' %';
  if (saveOnly) { finish(false); return; }
  R.paused = true; $('pause').textContent = 'Nadaljuj';
  toast('Vožnja je na pavzi. Ko si pripravljen, klikni »Nadaljuj«.', 5000);
}
$('end').addEventListener('click', () => { if (R.on) $('endDlg').showModal(); });
$('endBack').addEventListener('click', () => $('endDlg').close());
$('endSave').addEventListener('click', () => { $('endDlg').close(); finish(false); });
$('endDiscard').addEventListener('click', () => {
  const btn = $('endDiscard');
  if (!btn.dataset.armed) { btn.dataset.armed = 1; btn.textContent = 'Vožnja se ne bo shranila. Klikni še enkrat'; setTimeout(() => { if (btn.isConnected) { delete btn.dataset.armed; btn.textContent = 'Končaj brez shranjevanja'; } }, 4000); return; }
  delete btn.dataset.armed; btn.textContent = 'Končaj brez shranjevanja';
  $('endDlg').close();
  R.on = false; clearInterval(R.iv); clearResume(R.p.id);
  if (BT.tr.ctrl) { lastSent = null; lastSentT = 0; R.ctl = 'sim'; sendGrade(0); }
  try { document.fullscreenElement && document.exitFullscreen(); } catch (e) { }
  renderAll(); showView('train'); toast('Vožnja ni shranjena.', 4000);
});
$('endLater').addEventListener('click', () => {
  $('endDlg').close(); saveResume(true);
  R.on = false; clearInterval(R.iv);
  if (BT.tr.ctrl) { lastSent = null; lastSentT = 0; R.ctl = 'sim'; sendGrade(0); }
  try { document.fullscreenElement && document.exitFullscreen(); } catch (e) { }
  renderAll(); showView('train'); toast('Vožnja je shranjena. Nadaljuješ jo na zaslonu Vadba.', 5000);
});

/* ---------------- ride analysis ---------------- */
const DUR = [[5, '5 s'], [60, '1 min'], [300, '5 min'], [1200, '20 min'], [3600, '60 min']];
function bestAvg(p, w) {
  if (p.length < w) return null;
  let s = 0; for (let i = 0; i < w; i++) s += p[i];
  let m = s;
  for (let i = w; i < p.length; i++) { s += p[i] - p[i - w]; if (s > m) m = s; }
  return m / w;
}
function npOf(p) {
  if (p.length < 30) return p.length ? p.reduce((a, b) => a + b, 0) / p.length : 0;
  let s = 0, q = 0, n = 0; for (let i = 0; i < 30; i++) s += p[i];
  for (let i = 30; i <= p.length; i++) { const m = s / 30; q += m ** 4; n++; if (i < p.length) s += p[i] - p[i - 30]; }
  return (q / n) ** 0.25;
}
function analyze(rec, p, time, dist, climbed, kj) {
  const P = rec.map((q) => q.p || 0), H = rec.map((q) => q.hr || 0);
  const hrs = H.filter((x) => x > 0), cads = rec.map((q) => q.cad).filter((x) => x > 0), bals = rec.map((q) => q.bal).filter((x) => x != null);
  const np = npOf(P), ftp = p.ftp, hm = hrMax(p), ifac = np / ftp;
  const pz = new Array(PZ.length).fill(0), hz = new Array(HZ.length).fill(0);
  for (const x of P) pz[zoneOf(PZ, x / ftp)]++;
  for (const x of hrs) hz[hzIdx(p, x)]++;
  const best = {}; for (const [w] of DUR) { const v = bestAvg(P, w); if (v != null) best[w] = Math.round(v); }
  const out = {
    time, dist, climbed, kj,
    avgP: P.length ? P.reduce((a, b) => a + b, 0) / P.length : 0, np, ifac, tss: time * np * ifac / (ftp * 3600) * 100,
    maxP: P.length ? Math.max(...P) : 0, avgHr: hrs.length ? hrs.reduce((a, b) => a + b, 0) / hrs.length : null, maxHr: hrs.length ? Math.max(...hrs) : null,
    avgCad: cads.length ? cads.reduce((a, b) => a + b, 0) / cads.length : null, avgSpd: time ? dist / time : 0,
    bal: bals.length ? bals.reduce((a, b) => a + b, 0) / bals.length : null,
    best, pz, hz, ftp, hrmax: hm, kg: p.kg, age: p.age, curve: (() => { const c = {}; for (const t of CDUR) { const v = bestAvg(P, t); if (v != null) c[t] = Math.round(v); } return c; })(),
    s: Object.assign({ p: P, hr: H, cad: rec.map((q) => q.cad || 0), v: rec.map((q) => Math.round(q.v * 100)), d: rec.map((q) => Math.round(q.d)), ele: rec.map((q) => Math.round(q.ele * 10)) }, bals.length ? { bal: rec.map((q) => q.bal == null ? -1 : Math.round(q.bal)) } : {})
  };
  return rideExtras(out, p);
}

async function finish(complete) {
  if (!R.on) return;
  R.on = false; clearInterval(R.iv); clearResume(R.p.id);
  if (BT.tr.ctrl) { lastSent = null; lastSentT = 0; R.ctl = 'sim'; sendGrade(0); }
  try { document.fullscreenElement && document.exitFullscreen(); } catch (e) { }
  const p = R.p, r = R.route;
  const prev = bestFor(r.id, p.id);
  const wo = R.wo;
  const cmp = R.cmpT > 60 ? { pm: R.cmpPm / R.cmpT, tr: R.cmpTr / R.cmpT, t: R.cmpT } : null;
  const ride = Object.assign({ id: 'x' + Date.now(), cmp, routeId: r.id, routeName: wo ? wo.name + (r.id ? ' · ' + r.name : '') : r.name, pid: p.id, date: R.startDate, complete: wo || R.rev || R.startX > 0 ? false : complete, rev: R.rev, startX: R.startX, wo: wo ? { id: wo.id, name: wo.name, done: complete } : null }, analyze(R.rec, p, R.time, R.wo ? R.dist : R.x, R.climbed, R.kj));
  R.lastRide = ride;
  if (R.time > 30) { await dbPut('rides', ride); S.rides.push(ride); }
  $('sumT').textContent = complete ? 'Bravo, ' + p.name + '!' : (wo ? 'Vadba končana' : 'Vožnja končana');
  $('sumS').textContent = (wo ? wo.name + (complete ? ' · cela vadba' : ' · opravljeno ' + Math.round(R.wt / wo.total * 100) + ' %') : r.name + (complete ? ' · cela pot' : ' · prevoženo ' + Math.round(R.x / R.b.length * 100) + ' % poti')) + (R.time > 30 ? ' · shranjeno v arhiv' : ' · prekratko za arhiv');
  $('sumG').innerHTML = [['Čas', hms3(ride.time)], ['Razdalja', fmt(ride.dist / 1000) + ' km'], ['Vzpon', '↑ ' + thou(ride.climbed) + ' m'], ['Povp. moč', Math.round(ride.avgP) + ' W'], ['Norm. moč', Math.round(ride.np) + ' W'], ['TSS', Math.round(ride.tss)], ['Povp. utrip', ride.avgHr ? Math.round(ride.avgHr) : '–'], ['Povp. hitrost', fmt(ride.avgSpd * 3.6) + ' km/h'], ['Kalorije', thou(ride.kj) + ' kcal']].map((a) => `<div><small>${a[0]}</small><b>${a[1]}</b></div>`).join('');
  $('sumBest').innerHTML = !complete ? 'Najboljši čas se šteje samo za prevoženo celo pot.' : !prev ? 'Prvi čas na tej poti je zapisan.' : ride.time < prev.time ? 'Nov osebni rekord! Hitreje za <b>' + hms(prev.time - ride.time) + '</b>.' : 'Do osebnega rekorda (' + hms3(prev.time) + ') je manjkalo <b>' + hms(ride.time - prev.time) + '</b>.';
  if (R.time > 30) { const ms = milestones(p, myRides(p.id)).filter((m) => m.rid === ride.id); if (ms.length) $('sumBest').innerHTML += '<div style="margin-top:8px;display:flex;flex-direction:column;gap:4px">' + ms.map((m) => '<span>' + m.ic + ' <b>' + esc(m.title) + '</b></span>').join('') + '</div>'; }
  const eAfter = eftpAt(myRides(p.id), Date.now());
  if (R.time > 30 && eAfter && eAfter.v - p.ftp >= Math.max(3, p.ftp * 0.02)) {
    $('sumBest').innerHTML += `<div style="margin-top:8px">Ocena tvojega FTP je zrasla na <b>${eAfter.v} W</b> (zdaj ${p.ftp} W). <button class="btn primary" id="sumFtp" style="margin-left:8px">Posodobi FTP</button></div>`;
    $('sumFtp').addEventListener('click', () => { setFtp(p, eAfter.v); $('sumFtp').replaceWith('✓ posodobljeno'); });
  }
  if (wo) {
    $('sumBest').innerHTML = complete ? 'Vadba opravljena do konca.' : 'Vadba ni bila opravljena do konca.';
    const pw = R.rec.map((q) => q.p);
    let ftpRes = null;
    if (wo.test === '20') { const tseg = wo.segs.find((g) => g.free && g.d >= 1100); if (tseg && R.wt >= tseg.t0 + tseg.d - 5) { const sc = R.rec.length / Math.max(1, R.wt); const a0 = Math.floor(tseg.t0 * sc), a1 = Math.floor((tseg.t0 + tseg.d) * sc); const xs = pw.slice(a0, a1); if (xs.length > 600) ftpRes = Math.round(0.95 * xs.reduce((u, v) => u + v, 0) / xs.length); } }
    if (wo.test === 'ramp') { const b1 = bestAvg(pw, 60); if (b1) ftpRes = Math.round(0.75 * b1); }
    if (ftpRes) { $('sumBest').innerHTML = `Rezultat testa: <b>FTP ${ftpRes} W</b> (${fmt(ftpRes / p.kg, 2)} W/kg). Prej nastavljen: ${p.ftp} W. <button class="btn primary" id="sumFtp2" style="margin-left:8px">Nastavi FTP na ${ftpRes} W</button>`; $('sumFtp2').addEventListener('click', () => { setFtp(p, ftpRes); $('sumFtp2').replaceWith('✓ posodobljeno'); }); }
    else if (wo.test) $('sumBest').innerHTML += ' Test ni bil opravljen dovolj dolgo za izračun FTP.';
  }
  if (cmp) {
    const d = (cmp.tr - cmp.pm) / cmp.pm * 100;
    $('sumBest').innerHTML += `<div style="margin-top:8px">Primerjava moči (${hmin(cmp.t)}): merilec povprečno <b>${Math.round(cmp.pm)} W</b>, trenažer <b>${Math.round(cmp.tr)} W</b>. Trenažer kaže <b>${fmt(Math.abs(d), 1)} % ${d < 0 ? 'manj' : 'več'}</b>${Math.abs(d) <= 3 ? ', kar je v mejah natančnosti obeh naprav.' : '. Za realne vate izberi merilec moči kot vir ali umeri trenažer.'}</div>`;
  }
  $('sumTcx').disabled = R.rec.length < 2;
  $('sumDlg').showModal();
}
$('sumClose').addEventListener('click', () => { $('sumDlg').close(); renderAll(); showView('archive'); });
$('sumTcx').addEventListener('click', () => exportTCX(R.lastRide));
async function exportTCX(ride) {
  await ensureFull(ride);
  const s = ride.s; if (!s || s.p.length < 2) { toast('Ta vožnja nima zapisanih podatkov za izvoz.'); return; }
  const route = routeById(ride.routeId), b = route ? getBuilt(route) : null, iso = (t) => new Date(t).toISOString();
  const step = ride.time / s.p.length;
  const tp = s.p.map((pw, i) => {
    const pos = b ? routeAt(b, s.d[i] % b.length) : null;
    return `<Trackpoint><Time>${iso(ride.date + i * step * 1000)}</Time>${pos ? `<Position><LatitudeDegrees>${pos.lat.toFixed(7)}</LatitudeDegrees><LongitudeDegrees>${pos.lon.toFixed(7)}</LongitudeDegrees></Position>` : ''}<AltitudeMeters>${(s.ele[i] / 10).toFixed(1)}</AltitudeMeters><DistanceMeters>${s.d[i]}</DistanceMeters>${s.hr[i] ? `<HeartRateBpm><Value>${s.hr[i]}</Value></HeartRateBpm>` : ''}${s.cad[i] ? `<Cadence>${Math.min(254, s.cad[i])}</Cadence>` : ''}<Extensions><ns3:TPX><ns3:Speed>${(s.v[i] / 100).toFixed(2)}</ns3:Speed><ns3:Watts>${pw}</ns3:Watts></ns3:TPX></Extensions></Trackpoint>`;
  }).join('\n');
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<TrainingCenterDatabase xmlns="http://www.garmin.com/xmlschemas/TrainingCenterDatabase/v2" xmlns:ns3="http://www.garmin.com/xmlschemas/ActivityExtension/v2">
<Activities><Activity Sport="Biking"><Id>${iso(ride.date)}</Id><Lap StartTime="${iso(ride.date)}"><TotalTimeSeconds>${ride.time.toFixed(0)}</TotalTimeSeconds><DistanceMeters>${ride.dist.toFixed(1)}</DistanceMeters><Calories>${Math.round(ride.kj)}</Calories><Intensity>Active</Intensity><TriggerMethod>Manual</TriggerMethod><Track>
${tp}
</Track></Lap><Notes>${esc('Trenažer: ' + (ride.routeName || ''))}</Notes></Activity></Activities></TrainingCenterDatabase>`;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([xml], { type: 'application/vnd.garmin.tcx+xml' }));
  a.download = 'trenazer_' + (ride.routeName || 'voznja').replace(/[^\wčšžČŠŽ-]+/g, '_') + '_' + new Date(ride.date).toISOString().slice(0, 10) + '.tcx';
  document.body.appendChild(a); a.click(); a.remove();
  toast('TCX shranjen v Prenose. Na Stravi ga naloži in označi kot »Virtual Ride«.', 6000);
}
window.addEventListener('beforeunload', (e) => { if (R.on) { saveResume(true); e.preventDefault(); e.returnValue = ''; } });

/* ---------------- power curve & FTP estimate ---------------- */
const CDUR = [5, 15, 30, 60, 120, 180, 300, 480, 600, 900, 1200, 1800, 2700, 3600];
const durLab = (t) => t < 60 ? t + ' s' : t < 3600 ? (t / 60) + ' min' : (t / 3600) + ' h';
function curveOf(x) {
  if (x._c) return x._c;
  if (x.curve && !(x.s && x.s.p)) { Object.defineProperty(x, '_c', { value: x.curve, enumerable: false, writable: true }); return x.curve; }
  const c = {};
  if (x.s && x.s.p && x.s.p.length) { for (const t of CDUR) { const v = bestAvg(x.s.p, t); if (v != null) c[t] = v; } }
  else if (x.best) for (const k in x.best) c[k] = x.best[k];
  Object.defineProperty(x, '_c', { value: c, enumerable: false, writable: true });
  return c;
}
function bestCurve(rides) {
  const c = {};
  for (const x of rides) { const k = curveOf(x); for (const t in k) if (!c[t] || k[t] > c[t].v) c[t] = { v: k[t], x }; }
  return c;
}
// eFTP: največja od treh ocen; vse so spodnje meje, ker vožnje niso nujno na polno
function estimateFtp(rides) {
  if (!rides.length) return null;
  const c = bestCurve(rides), cand = [];
  if (c[1200]) cand.push({ v: 0.95 * c[1200].v, how: '95 % najboljših 20 min', x: c[1200].x });
  if (c[3600]) cand.push({ v: c[3600].v, how: 'najboljših 60 min', x: c[3600].x });
  // model kritične moči (2 parametra): delo = CP · t + W'
  const pts = [180, 300, 480, 600, 900, 1200].filter((t) => c[t]).map((t) => [t, c[t].v * t]);
  if (pts.length >= 3) {
    const n = pts.length, mx = pts.reduce((a, q) => a + q[0], 0) / n, my = pts.reduce((a, q) => a + q[1], 0) / n;
    let sxy = 0, sxx = 0; for (const [t, w] of pts) { sxy += (t - mx) * (w - my); sxx += (t - mx) ** 2; }
    const cp = sxy / sxx, wp = my - cp * mx;
    if (cp > 50 && wp > 5000 && wp < 40000) cand.push({ v: 0.95 * cp, how: 'model kritične moči (CP ' + Math.round(cp) + ' W, W′ ' + fmt(wp / 1000) + ' kJ)', cp, wp });
  }
  if (!cand.length) return null;
  const best = cand.reduce((a, q) => (q.v > a.v ? q : a));
  return { v: Math.round(best.v), how: best.how, cand };
}
const W42 = 42 * 86400000;
function eftpAt(all, t) { return estimateFtp(all.filter((x) => x.date <= t && x.date > t - W42)); }
function renderFtp(p, all) {
  const now = Date.now(), e = eftpAt(all, now), e6 = eftpAt(all, now - W42);
  const box = $('aFtpBox');
  if (!e) { box.innerHTML = '<div class="empty">Za oceno potrebujem vsaj eno vožnjo z 20 minutami ali več v zadnjih 6 tednih.</div>'; }
  else {
    const d = e.v - p.ftp, d6 = e6 ? e.v - e6.v : null;
    // trend: ocena vsak teden za zadnjih 26 tednov
    const pts = [];
    for (let k = 25; k >= 0; k--) { const t = now - k * 7 * 86400000; const q = eftpAt(all, t); if (q) pts.push([t, q.v]); }
    const setPts = all.slice().sort((a, b) => a.date - b.date).filter((x) => x.ftp && x.date > now - 26 * 7 * 86400000).map((x) => [x.date, x.ftp]);
    setPts.push([now, p.ftp]);
    const vals = pts.map((q) => q[1]).concat(setPts.map((q) => q[1]));
    const lo = Math.min(...vals) - 10, hi = Math.max(...vals) + 10, t0 = now - 25 * 7 * 86400000;
    const X = (t) => ((t - t0) / (now - t0) * 1000).toFixed(1), Y = (v) => (150 - (v - lo) / (hi - lo) * 140).toFixed(1);
    let stepLine = ''; let prev = null;
    for (const [t, v] of setPts) { if (t < t0) { prev = v; continue; } if (prev == null) prev = v; stepLine += `${stepLine ? '' : X(t0) + ',' + Y(prev) + ' '}${X(t)},${Y(prev)} ${X(t)},${Y(v)} `; prev = v; }
    if (!stepLine) stepLine = `${X(t0)},${Y(p.ftp)} ${X(now)},${Y(p.ftp)}`;
    const est = pts.map((q) => X(q[0]) + ',' + Y(q[1])).join(' ');
    box.innerHTML = `<div class="formv"><div><small>Ocena FTP zdaj</small><b style="color:#3ddc84">${e.v} W</b></div><div><small>Nastavljen FTP</small><b>${p.ftp} W</b></div><div><small>V zadnjih 6 tednih</small><b style="color:${d6 == null ? 'inherit' : d6 >= 0 ? '#3ddc84' : '#ff8a8d'}">${d6 == null ? '–' : (d6 > 0 ? '+' : '') + d6 + ' W'}</b></div></div>
      <div style="height:150px"><svg viewBox="0 0 1000 150" preserveAspectRatio="none" aria-label="Ocena FTP in nastavljen FTP v zadnjih 6 mesecih"><polyline fill="none" stroke="#9aa4ae" stroke-width="2" stroke-dasharray="6 5" vector-effect="non-scaling-stroke" points="${stepLine}"/>${pts.length > 1 ? `<polyline fill="none" stroke="#3ddc84" stroke-width="2.5" vector-effect="non-scaling-stroke" points="${est}"/>` : ''}</svg></div>
      <div class="row between sub" style="font-size:12px;margin-top:4px"><span>pred 6 meseci</span><span><span style="color:#3ddc84">—</span> ocena · <span>- -</span> nastavljen</span><span>danes</span></div>
      <div class="note" style="flex-direction:column;gap:8px;margin-top:8px"><span>Ocena po metodi: <b>${esc(e.how)}</b>, ${fmt(e.v / p.kg, 2)} W/kg. ${d >= Math.max(3, p.ftp * 0.02) ? 'Tvoja zmogljivost je zrasla za <b>' + d + ' W</b>.' : d <= -Math.max(3, p.ftp * 0.02) ? 'Ocena je nižja od nastavljenega FTP. To je lahko zato, ker v zadnjem času nisi vozil na polno, zato FTP ne zmanjšuj samo na podlagi tega.' : 'Nastavljen FTP se ujema z oceno.'}</span>${d >= Math.max(3, p.ftp * 0.02) ? `<button class="btn primary" id="aFtpSet" style="align-self:flex-start">Nastavi FTP na ${e.v} W</button>` : ''}</div>`;
    if ($('aFtpSet')) $('aFtpSet').addEventListener('click', () => setFtp(p, e.v));
  }
  // power curve: izbrano obdobje proti prejšnjemu enako dolgemu
  const per = APER[S.aper][1] * 86400000, cur = all.filter((x) => x.date > now - per), prv = S.aper < 3 ? all.filter((x) => x.date <= now - per && x.date > now - 2 * per) : [];
  const cc = bestCurve(cur), cp = bestCurve(prv);
  const ds = CDUR.filter((t) => cc[t] || cp[t]);
  if (!ds.length) { $('aPc').innerHTML = '<div class="empty">Ni voženj v tem obdobju.</div>'; $('aPcLeg').innerHTML = ''; return; }
  const vmax = Math.max(...ds.map((t) => Math.max(cc[t] ? cc[t].v : 0, cp[t] ? cp[t].v : 0))) * 1.08;
  const vmin = Math.min(p.ftp, ...ds.map((t) => Math.min(cc[t] ? cc[t].v : 1e9, cp[t] ? cp[t].v : 1e9))) * 0.8;
  const lx = (t) => ((Math.log(t) - Math.log(5)) / (Math.log(3600) - Math.log(5)) * 1000).toFixed(1), ly = (v) => (170 - (v - vmin) / (vmax - vmin) * 162).toFixed(1);
  const line = (c, col, dash) => { const q = CDUR.filter((t) => c[t]).map((t) => lx(t) + ',' + ly(c[t].v)).join(' '); return q ? `<polyline fill="none" stroke="${col}" stroke-width="2.5" ${dash ? 'stroke-dasharray="6 5"' : ''} vector-effect="non-scaling-stroke" points="${q}"/>` : ''; };
  const ftpY = ly(p.ftp);
  $('aPcLeg').innerHTML = `<i style="background:#ffc93c"></i>${APER[S.aper][0]}${prv.length ? ' <i style="background:#9aa4ae"></i>prejšnjih ' + APER[S.aper][0] : ''}`;
  const tick = [5, 60, 300, 1200, 3600];
  $('aPc').innerHTML = `<div style="height:170px"><svg viewBox="0 0 1000 170" preserveAspectRatio="none" aria-label="Krivulja moči"><line x1="0" x2="1000" y1="${ftpY}" y2="${ftpY}" stroke="#3ddc84" stroke-dasharray="3 5" opacity=".6" vector-effect="non-scaling-stroke"/>${line(cp, '#9aa4ae', true)}${line(cc, '#ffc93c')}</svg></div>
    <div style="position:relative;height:16px;font-size:12px;color:#7d8792">${tick.map((t) => `<span style="position:absolute;white-space:nowrap;left:${lx(t) / 10}%;transform:translateX(${t === 5 ? '0' : t === 3600 ? '-100%' : '-50%'})">${durLab(t)}</span>`).join('')}</div>
    <div class="ctab">${[60, 300, 1200, 3600].map((t) => { const a = cc[t] && Math.round(cc[t].v), b = cp[t] && Math.round(cp[t].v); return `<div><small>${durLab(t)}</small><b>${a || '–'}</b>${a && b ? ` <em style="color:${a >= b ? '#3ddc84' : '#ff8a8d'}">${a >= b ? '+' : ''}${a - b}</em>` : ''}</div>`; }).join('')}</div>
    <div class="sub" style="font-size:12px">Zelena črtkana črta: tvoj FTP. Višja krivulja pomeni več moči skozi daljši čas.</div>`;
}
function setFtp(p, v) { p.ftp = v; saveProfiles(); renderProfiles(); renderArchive(); toast('FTP posodobljen na ' + v + ' W. Cone in TSS se odslej računajo s tem.'); }

/* ---------------- archive ---------------- */
const APER = [['7 dni', 7], ['30 dni', 30], ['1 leto', 365], ['Vse', 1e5]];
S.aper = 1; S.awk = 'h'; S.azt = 'p';
const dShort = (t) => { const d = new Date(t); return d.getDate() + '. ' + (d.getMonth() + 1) + '.'; };
const dLong = (t) => { const d = new Date(t); return d.getDate() + '. ' + (d.getMonth() + 1) + '. ' + d.getFullYear(); };
const hmin = (s) => { const h = Math.floor(s / 3600), m = Math.round(s / 60) % 60; return h ? h + ' h ' + m + ' min' : m + ' min'; };
const voz = (n) => n === 1 ? 'vožnja' : n === 2 ? 'vožnji' : n === 3 || n === 4 ? 'vožnje' : 'voženj';
function zoneBars(Z, secs) {
  const tot = secs.reduce((a, b) => a + b, 0) || 1;
  return Z.map((z, i) => `<div class="zrow"><span>${z[1]}</span><span class="bar"><i style="width:${(secs[i] / tot * 100).toFixed(1)}%;background:${z[2]}"></i></span><span class="r">${Math.round(secs[i] / tot * 100)} % · ${hmin(secs[i])}</span></div>`).join('');
}
function weekStart(t) { const d = new Date(t); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return d.getTime(); }
function renderPwTab(p, all, rs) {
  $('aPer').innerHTML = APER.map((x, i) => `<button class="chip${i === S.aper ? ' on' : ''}" data-i="${i}">${x[0]}</button>`).join('');
  // PRs
  const prs = DUR.map(([w, l]) => { let bst = null; for (const x of rs) if (x.best && x.best[w] && (!bst || x.best[w] > bst.v)) bst = { v: x.best[w], x }; return { w, l, bst }; });
  $('aPR').innerHTML = (rs.length ? prs.map((q) => `<div class="pr"><span class="sub">${q.l}</span><span>${q.bst ? '<b>' + q.bst.v + '</b> W' : '<span class="sub">–</span>'}</span><span class="r sub">${q.bst ? fmt(q.bst.v / (q.bst.x.kg || p.kg)) + ' W/kg' : ''}</span><span class="r sub">${q.bst ? dShort(q.bst.x.date) : ''}</span></div>`).join('') : '<div class="empty">Ni voženj v tem obdobju.</div>');
  renderFtp(p, all);
  // zones
  const Z = S.azt === 'p' ? PZ : HZ, zk = S.azt === 'p' ? 'pz' : 'hz', zs = new Array(Z.length).fill(0);
  for (const x of rs) if (x[zk]) x[zk].forEach((v, i) => zs[i] += v);
  $('aZones').innerHTML = zs.some((v) => v) ? zoneBars(Z, zs) : '<div class="empty">' + (S.azt === 'h' ? 'Ni podatkov o utripu v tem obdobju.' : 'Ni voženj v tem obdobju.') + '</div>';
  document.querySelectorAll('#aZt button').forEach((b) => b.classList.toggle('on', b.dataset.v === S.azt));
  // routes ridden (by this rider, all time)
  const byR = new Map(); for (const x of all) { if (!x.routeId || x.wo) continue; if (!byR.has(x.routeId)) byR.set(x.routeId, []); byR.get(x.routeId).push(x); }
  $('aRoutes').innerHTML = byR.size ? [...byR.entries()].map(([id, xs]) => { const r = routeById(id), bst = bestFor(id, p.id); return `<div class="pr" style="grid-template-columns:minmax(0,1fr) 60px 80px;cursor:${r ? 'pointer' : 'default'}" data-route="${esc(id)}"><span style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-weight:600">${esc(r ? r.name : (xs[0].routeName || 'Izbrisana pot'))}</span><span class="r sub">${xs.length}×</span><span class="r">${bst ? hms3(bst.time) : '–'}</span></div>`; }).join('') + '<div class="sub" style="font-size:12px;margin-top:6px">Število voženj · najboljši čas za celo pot</div>' : '<div class="empty">Še nisi prevozil nobene poti.</div>';
  // table
  $('aCount').textContent = rs.length + ' ' + voz(rs.length) + ' v izbranem obdobju';
  $('aTable').innerHTML = `<thead><tr><th>Datum</th><th>Pot</th><th class="r">Čas</th><th class="r">Razdalja</th><th class="r">Vzpon</th><th class="r">Povp. moč</th><th class="r">NP</th><th class="r">Utrip</th><th class="r">TSS</th><th class="r">kcal</th></tr></thead><tbody>` +
    (rs.length ? rs.map((x) => `<tr data-id="${esc(x.id)}" tabindex="0"><td>${dLong(x.date)}</td><td class="nm">${esc(x.wo ? x.routeName : (routeById(x.routeId) || {}).name || x.routeName || 'Pot')}${x.complete ? ' <span title="Cela pot" style="color:#3ddc84">✓</span>' : ''}${x.src === 'karoo' ? ' <span style="color:#4cc2ff;font-size:12px">zunaj</span>' : ''}</td><td class="r">${hms3(x.time)}</td><td class="r">${fmt(x.dist / 1000)} km</td><td class="r">${thou(x.climbed || 0)} m</td><td class="r">${Math.round(x.avgP || 0)} W</td><td class="r">${x.np ? Math.round(x.np) + ' W' : '–'}</td><td class="r">${x.avgHr ? Math.round(x.avgHr) : '–'}</td><td class="r">${x.tss != null ? (x.tssSrc === 'hr' ? '~' : '') + Math.round(x.tss) : '–'}</td><td class="r">${thou(x.kj || 0)}</td></tr>`).join('') : '<tr><td colspan="10" class="empty">Ni voženj v tem obdobju.</td></tr>') + '</tbody>';
}
$('aPer').addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; S.aper = +b.dataset.i; renderArchive(); });
$('aZt').addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; S.azt = b.dataset.v; renderArchive(); });
$('aRoutes').addEventListener('click', (e) => { const r = e.target.closest('[data-route]'); if (!r || !routeById(r.dataset.route)) return; S.rsel = r.dataset.route; renderRoutes(); setLibTab('routes'); showView('library'); });
$('aTable').addEventListener('click', (e) => { const tr = e.target.closest('tr[data-id]'); if (tr) openRide(tr.dataset.id); });
$('aTable').addEventListener('keydown', (e) => { const tr = e.target.closest('tr[data-id]'); if (tr && e.key === 'Enter') openRide(tr.dataset.id); });

async function openRide(id) {
  const x = S.rides.find((q) => q.id === id); if (!x) return;
  await ensureFull(x);
  S.openRide = x;
  const r = routeById(x.routeId);
  $('rdT').textContent = (x.wo ? x.routeName : r ? r.name : x.routeName) || 'Vožnja';
  $('rdS').textContent = (x.src === 'karoo' ? 'Zunaj (Karoo) · ' : '') + dLong(x.date) + ' ob ' + new Date(x.date).toLocaleTimeString('sl-SI', { hour: '2-digit', minute: '2-digit' }) + ' · ' + prof().name + (x.complete ? ' · cela pot' : '') + (x.ftp ? ' · FTP takrat ' + x.ftp + ' W' : '');
  const st = [['Čas', hms3(x.time)], ['Razdalja', fmt(x.dist / 1000) + ' km'], ['Vzpon', thou(x.climbed || 0) + ' m'], ['Povp. hitrost', fmt((x.avgSpd || x.dist / x.time) * 3.6) + ' km/h'], ['Povp. moč', Math.round(x.avgP || 0) + ' W'], ['Norm. moč', x.np ? Math.round(x.np) + ' W' : '–'], ['Maks. moč', x.maxP ? x.maxP + ' W' : '–'],
    ['IF', x.ifac ? fmt(x.ifac, 2) : '–'], ['TSS' + (x.tssSrc === 'hr' ? ' (iz utripa)' : ''), x.tss != null ? Math.round(x.tss) : '–'], ['Povp. utrip', x.avgHr ? Math.round(x.avgHr) : '–'], ['Maks. utrip', x.maxHr || '–'], ['Povp. kadenca', x.avgCad ? Math.round(x.avgCad) : '–'], ['L/D', x.bal != null ? Math.round(x.bal) + '/' + Math.round(100 - x.bal) : '–'], ['Trenažer / merilec', x.cmp ? (x.cmp.tr >= x.cmp.pm ? '+' : '') + fmt((x.cmp.tr - x.cmp.pm) / x.cmp.pm * 100, 1) + ' %' : '–'], ['Kalorije', thou(x.kj || 0)]];
  $('rdStats').innerHTML = st.map((a) => `<div><small>${a[0]}</small><b>${a[1]}</b></div>`).join('');
  const s = x.s;
  if (s && s.p.length > 2) {
    const n = s.p.length, k = Math.max(1, Math.floor(n / 600));
    const sm = (arr, w) => { const o = []; let acc = 0; for (let i = 0; i < arr.length; i++) { acc += arr[i]; if (i >= w) acc -= arr[i - w]; o.push(acc / Math.min(i + 1, w)); } return o; };
    const P10 = sm(s.p, 10), pmx = Math.max(100, ...P10) * 1.05;
    const E = s.ele.map((e) => e / 10), emn = Math.min(...E), emx = Math.max(...E) + 1;
    const hv = s.hr.filter((h) => h > 0), hmn = hv.length ? Math.min(...hv) - 10 : 0, hmx = hv.length ? Math.max(...hv) + 5 : 1;
    const X = (i) => (i / (n - 1) * 1000).toFixed(1);
    let area = 'M0 220'; for (let i = 0; i < n; i += k) area += ` L${X(i)} ${(220 - (E[i] - emn) / (emx - emn) * 120).toFixed(1)}`; area += ' L1000 220 Z';
    let pl = ''; for (let i = 0; i < n; i += k) pl += X(i) + ',' + (220 - P10[i] / pmx * 210).toFixed(1) + ' ';
    let hl = ''; if (hv.length) for (let i = 0; i < n; i += k) if (s.hr[i] > 0) hl += X(i) + ',' + (220 - (s.hr[i] - hmn) / (hmx - hmn) * 200).toFixed(1) + ' ';
    const ftpY = (220 - (x.ftp || prof().ftp) / pmx * 210).toFixed(1);
    $('rdChart').innerHTML = `<svg viewBox="0 0 1000 220" preserveAspectRatio="none" role="img" aria-label="Moč, utrip in višina med vožnjo"><path d="${area}" fill="#3a4450" opacity=".6"/><line x1="0" x2="1000" y1="${ftpY}" y2="${ftpY}" stroke="#ffc93c" stroke-dasharray="6 6" opacity=".5" vector-effect="non-scaling-stroke"/><polyline fill="none" stroke="#ffc93c" stroke-width="1.8" vector-effect="non-scaling-stroke" points="${pl}"/>${hl ? `<polyline fill="none" stroke="#ff5b4d" stroke-width="1.8" vector-effect="non-scaling-stroke" points="${hl}"/>` : ''}</svg><div class="row between sub" style="font-size:12px"><span>0:00</span><span>črtkano: FTP</span><span>${hms(x.time)}</span></div>`;
  } else $('rdChart').innerHTML = '<div class="empty">Za to vožnjo ni zapisanih podrobnih podatkov.</div>';
  $('rdPz').innerHTML = x.pz ? zoneBars(PZ, x.pz) : '<div class="empty">–</div>';
  $('rdHz').innerHTML = x.hz && x.hz.some((v) => v) ? zoneBars(HZ, x.hz) : '<div class="empty">Utrip ni bil merjen.</div>';
  $('rdBest').innerHTML = x.best ? DUR.map(([w, l]) => `<div class="pr" style="grid-template-columns:70px minmax(0,1fr) 80px"><span class="sub">${l}</span><span>${x.best[w] ? '<b>' + x.best[w] + '</b> W' : '–'}</span><span class="r sub">${x.best[w] ? fmt(x.best[w] / (x.kg || prof().kg)) + ' W/kg' : ''}</span></div>`).join('') : '<div class="empty">–</div>';
  $('rdDel').textContent = 'Izbriši vožnjo'; delete $('rdDel').dataset.armed;
  $('rideDlg').showModal();
}
$('rdX').addEventListener('click', () => $('rideDlg').close());
$('rdClose').addEventListener('click', () => $('rideDlg').close());
$('rdTcx').addEventListener('click', () => S.openRide && exportTCX(S.openRide));
$('rdDel').addEventListener('click', async () => {
  const b = $('rdDel');
  if (!b.dataset.armed) { b.dataset.armed = 1; b.textContent = 'Res izbriši? Klikni še enkrat'; return; }
  await dbDel('rides', S.openRide.id); S.rides = S.rides.filter((q) => q.id !== S.openRide.id);
  $('rideDlg').close(); renderAll(); toast('Vožnja izbrisana.');
});

/* ---------------- init ---------------- */
$('appVer').textContent = APP_VERSION;
{ const prev = LS.get('version', null); if (prev && prev !== APP_VERSION) setTimeout(() => toast('Program je posodobljen: ' + prev + ' → ' + APP_VERSION + '. Podatki so ostali.', 8000), 600); LS.set('version', APP_VERSION); }
document.title = 'Trenažer ' + APP_VERSION;
(async () => {
  await openDB();
  await remoteInit();
  if (REMOTE.on) await flushOutbox();
  if (REMOTE.on) {
    try {
      const st = await rGet('kv/settings');
      if (st) { Object.assign(S.set, st); LS.set('settings', S.set); } else rPut('kv/settings', S.set, { ls: 'settings' });
      const pr = await rGet('kv/profiles');
      if (pr && pr.length) { const ids = new Set(pr.map((p) => p.id)); if (!LS.get('migrated.profiles', false)) { const add = S.profiles.filter((p) => !ids.has(p.id) && !(p.id === 'p1' && p.name === 'Jaz')); if (add.length) { pr.push(...add); rPut('kv/profiles', pr); } } S.profiles = pr; LS.set('profiles', pr); }
      else rPut('kv/profiles', S.profiles);
      LS.set('migrated.profiles', true);
      const wk = await rGet('kv/workouts');
      if (wk) { if (!LS.get('migrated.workouts', false)) { const ids = new Set(wk.map((w) => w.id)); const add = myWorkouts().filter((w) => !ids.has(w.id)); if (add.length) { wk.push(...add); rPut('kv/workouts', wk); } } LS.set('workouts', wk); }
      else if (myWorkouts().length) rPut('kv/workouts', myWorkouts());
      LS.set('migrated.workouts', true);
      for (const p of S.profiles) { const bd = await rGet('kv/' + BK(p.id)); if (bd) LS.set(BK(p.id), bd); }
      for (const p of S.profiles) { const fd = await rGet('kv/food.' + p.id); if (fd) LS.set('food.' + p.id, fd); }
      { const ff = await rGet('kv/food.family'); if (ff) LS.set('food.family', ff); }
      { const fd = await rGet('kv/food.db'); if (fd) { LS.set('food.db', fd); applyDb(); } }
      for (const p of S.profiles) { const d = await rGet('kv/' + RK(p.id)); if (d) LS.set(RK(p.id), d); else { try { localStorage.removeItem('trz.' + RK(p.id)); } catch (e) { } } }
    } catch (e) { remoteFail(e); }
  }
  syncStatus();
  S.routes = await dbAll('routes'); S.rides = await dbAll('rides');
  if (!routeById(S.set.routeId)) S.set.routeId = S.routes[0] ? S.routes[0].id : null;
  if (!S.profiles.find((p) => p.id === S.who)) S.who = S.profiles[0].id;
  renderAll(); renderWho(); showView('who');
  setTimeout(upgradeRides, 1500);
  if (!idb) toast('Shranjevanje v tem brskalniku ne deluje: poti in vožnje bodo pozabljene ob zaprtju.', 6000);
})();
window.__T = { hErg: (...x) => hErg(...x), hGrade: (...x) => hGrade(...x), HG: () => HG, energy: (...x) => energy(...x), fstore: (...x) => fstore(...x), dayPlan: (...x) => dayPlan(...x), mealCands: (...x) => mealCands(...x), S, R, BT, loadFiles, dbPut, analyze, renderAll, renderWho, showView, flushOutbox, REMOTE, renderArchive, formNow, recommend, milestones, upgradeRides, addBody, rideExtras, findClimbs };
}
