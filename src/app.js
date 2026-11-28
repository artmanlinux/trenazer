'use strict';
{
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
function dbAll(store) {
  if (!idb) return Promise.resolve([...mem[store].values()]);
  return new Promise((res) => { const q = idb.transaction(store).objectStore(store).getAll(); q.onsuccess = () => res(q.result); q.onerror = () => res([]); });
}
function dbPut(store, v) {
  mem[store].set(v.id, v);
  if (!idb) return Promise.resolve();
  return new Promise((res) => { const t = idb.transaction(store, 'readwrite'); t.objectStore(store).put(v); t.oncomplete = res; t.onerror = res; });
}
function dbDel(store, id) {
  mem[store].delete(id);
  if (!idb) return Promise.resolve();
  return new Promise((res) => { const t = idb.transaction(store, 'readwrite'); t.objectStore(store).delete(id); t.oncomplete = res; t.onerror = res; });
}

/* ---------------- state ---------------- */
const S = {
  profiles: LS.get('profiles', [{ id: 'p1', name: 'Jaz', age: 40, kg: 75, ftp: 220, hr: null, bike: 8.5, color: COLORS[0] }]),
  who: LS.get('who', 'p1'),
  set: Object.assign({ srcP: 'pm', srcC: 'pm', strength: 50, routeId: null, demo: false }, LS.get('settings', {})),
  routes: [], rides: [], rfilter: 0, rsel: null
};
const prof = () => S.profiles.find((p) => p.id === S.who) || S.profiles[0];
const hrMax = (p) => p.hr || (220 - p.age);
const spdOf = (p) => (p.spd != null ? p.spd : 100);
// popravek: prvi preizkus je pokazal, da je hitrost ~15 % previsoka
for (const p of S.profiles) if (p.spd == null) p.spd = 85;
const saveProfiles = () => { LS.set('profiles', S.profiles); LS.set('who', S.who); };
const saveSet = () => LS.set('settings', S.set);
const routeById = (id) => S.routes.find((r) => r.id === id);
const built = new Map();
function getBuilt(r) { if (!built.has(r.id)) built.set(r.id, finishRoute(r.s, 80)); return built.get(r.id); }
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
  $('fName').value = w.name; $('fAge').value = w.age; $('fKg').value = w.kg; $('fFtp').value = w.ftp; $('fHr').value = w.hr || ''; $('fBike').value = w.bike; $('fSpd').value = spdOf(w);
  $('fHr').placeholder = 'iz starosti: ' + (220 - w.age);
  const tot = w.kg + w.bike;
  $('pNote').innerHTML = `Skupna teža <b>${fmt(tot)} kg</b> (kolesar + kolo) določa hitrost v klanec in navzdol. Pri 250 W na 8 % klancu: <b>${fmt(steadySpeed(250, 0.08, tot) * spdOf(w) / 100)} km/h</b>${spdOf(w) !== 100 ? ' (hitrost ' + spdOf(w) + ' %)' : ''}. Cone moči iz FTP ${w.ftp} W, cone utripa iz maks. ${hrMax(w)} utr/min${w.hr ? '' : ' (220 − starost)'}.`;
  const wk = myRides().filter((x) => x.date > Date.now() - 7 * 86400000);
  const sum = (k) => wk.reduce((a, x) => a + (x[k] || 0), 0);
  $('pMini').innerHTML = `<div><small>Ta teden</small><b>${wk.length}</b> <span class="sub">${wk.length === 1 ? 'vožnja' : wk.length === 2 ? 'vožnji' : wk.length < 5 && wk.length ? 'vožnje' : 'voženj'}</span></div><div><small>Čas</small><b>${hms(sum('time')).replace(/:\d\d$/, '')}</b> <span class="sub">h:min</span></div><div><small>Razdalja</small><b>${fmt(sum('dist') / 1000, 0)}</b> <span class="sub">km</span></div><div><small>Vzpon</small><b>${thou(sum('climbed'))}</b> <span class="sub">m</span></div>`;
  $('pDel').disabled = S.profiles.length < 2;
}
function renderWho() {
  $('whoList').innerHTML = S.profiles.map((p) => {
    const rs = myRides(p.id), last = rs.length ? Math.max(...rs.map((x) => x.date)) : null;
    return `<button class="whoc" data-id="${esc(p.id)}"><span class="av" style="background:${p.color}">${esc((p.name || '?')[0].toUpperCase())}</span><b>${esc(p.name)}</b><small>${rs.length} ${rs.length === 1 ? 'vožnja' : rs.length === 2 ? 'vožnji' : rs.length > 2 && rs.length < 5 ? 'vožnje' : 'voženj'} · zadnjič ${ago(last)}</small><small>FTP ${p.ftp} W · ${fmt(p.kg, p.kg % 1 ? 1 : 0)} kg</small></button>`;
  }).join('') + '<button class="whoc add" id="pAdd"><span class="av" style="background:#232a33;color:#9aa4ae">+</span>Dodaj kolesarja</button>';
}
$('whoList').addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.id === 'pAdd') {
    const id = 'p' + Date.now();
    S.profiles.push({ id, name: 'Kolesar ' + (S.profiles.length + 1), age: 35, kg: 70, ftp: 200, hr: null, bike: 8.5, spd: 85, color: COLORS[S.profiles.length % COLORS.length] });
    S.who = id; saveProfiles(); renderAll(); showView('setup'); $('fName').focus(); $('fName').select(); toast('Nov kolesar: vpiši ime, starost, težo in FTP.'); return;
  }
  S.who = b.dataset.id; saveProfiles(); renderAll(); showView('setup');
});
$('navWho').addEventListener('click', () => { renderWho(); showView('who'); });
const num = (v, lo, hi, d) => { const x = parseFloat(String(v).replace(',', '.')); return isFinite(x) ? Math.min(hi, Math.max(lo, x)) : d; };
for (const id of ['fName', 'fAge', 'fKg', 'fFtp', 'fHr', 'fBike', 'fSpd']) {
  $(id).addEventListener('change', () => {
    const p = prof();
    p.name = $('fName').value.trim() || p.name;
    p.age = Math.round(num($('fAge').value, 5, 99, p.age));
    p.kg = num($('fKg').value, 20, 200, p.kg);
    p.ftp = Math.round(num($('fFtp').value, 50, 600, p.ftp));
    p.hr = $('fHr').value.trim() ? Math.round(num($('fHr').value, 100, 230, 180)) : null;
    p.bike = num($('fBike').value, 3, 40, p.bike);
    p.spd = Math.round(num($('fSpd').value, 60, 120, spdOf(p)));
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
$('str').value = S.set.strength; $('strV').textContent = S.set.strength + ' %';
$('str').addEventListener('input', () => { S.set.strength = +$('str').value; $('strV').textContent = S.set.strength + ' %'; saveSet(); });
$('demo').checked = S.set.demo;
$('demo').addEventListener('change', () => { S.set.demo = $('demo').checked; saveSet(); updateStart(); });

function profilePath(r, W, H) {
  const n = r.n, k = Math.max(1, Math.floor(n / 300));
  const lo = r.minEle - (r.maxEle - r.minEle) * 0.15 - 5, hi = r.maxEle + 5;
  let d = '';
  for (let i = 0; i < n; i += k) d += (i ? 'L' : 'M') + (W * i / (n - 1)).toFixed(1) + ' ' + (H - (r.ele[i] - lo) / (hi - lo) * H).toFixed(1);
  return d + ` L${W} ${H} L0 ${H} Z`;
}
function renderRouteSel() {
  const r = routeById(S.set.routeId);
  $('nRoutes').textContent = S.routes.length;
  if (!r) { $('rSel').innerHTML = '<div class="sub">Še ni izbrane poti. Naloži FIT ali GPX datoteko s Karooja.</div>'; updateStart(); return; }
  const b = getBuilt(r), best = bestFor(r.id, prof().id);
  $('rSel').innerHTML = `<div class="nm">${esc(r.name)}</div><div class="sub" style="font-size:13px">${esc(r.file)}</div>
    <svg class="mini" viewBox="0 0 400 80" preserveAspectRatio="none" aria-hidden="true"><path d="${profilePath(b, 400, 80)}" fill="#ffc93c" opacity=".85"/></svg>
    <div class="stats3"><div><small>Dolžina</small><b>${fmt(b.length / 1000)} km</b></div><div><small>Vzpon</small><b>↑ ${thou(b.ascent)} m</b></div><div><small>Najbolj strmo</small><b>${fmt(b.maxGrade * 100, 0)} %</b></div></div>
    <div class="sub" style="font-size:13px">${best ? 'Tvoj najboljši čas: <b style="color:var(--ink)">' + hms3(best.time) + '</b>' : 'To pot boš vozil prvič.'}</div>`;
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
  const base = file.replace(/\.(fit|gpx)$/i, '');
  const m = base.match(/(Morning|Afternoon|Evening|Night|Lunch)_Ride-(\d{4})-(\d{2})-(\d{2})/i);
  if (m) { const w = { morning: 'Jutranja', afternoon: 'Popoldanska', evening: 'Večerna', night: 'Nočna', lunch: 'Opoldanska' }[m[1].toLowerCase()]; return w + ' vožnja ' + (+m[4]) + '. ' + (+m[3]) + '. ' + m[2]; }
  return base.replace(/^Karoo-/, '').replace(/[_-]+/g, ' ').trim() || 'Pot';
}
async function loadFiles(files) {
  $('loadErr').textContent = '';
  let last = null;
  for (const f of files) {
    try {
      let pts;
      if (/\.gpx$/i.test(f.name)) pts = parseGPX(await f.text());
      else pts = parseFIT(await f.arrayBuffer()).records;
      const s = resamplePoints(pts, 10);
      const r = { id: 'r' + Date.now() + Math.floor(Math.random() * 1000), name: niceName(f.name), file: f.name, created: Date.now(), fav: false, s };
      const b = finishRoute(s, 80);
      r.length = b.length; r.ascent = b.ascent; r.maxGrade = b.maxGrade;
      await dbPut('routes', r); S.routes.push(r); built.set(r.id, b); last = r;
    } catch (e) { $('loadErr').textContent = f.name + ': ' + e.message; }
  }
  if (last) { S.set.routeId = last.id; S.rsel = last.id; saveSet(); toast('Pot naložena: ' + last.name); }
  renderRouteSel(); renderRoutes();
}
$('file').addEventListener('change', (e) => { loadFiles([...e.target.files]); e.target.value = ''; });
$('file2').addEventListener('change', (e) => { loadFiles([...e.target.files]); e.target.value = ''; });
const drop = $('drop');
drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
drop.addEventListener('dragleave', () => drop.classList.remove('over'));
drop.addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('over'); loadFiles([...e.dataTransfer.files]); });

/* ---------------- routes view ---------------- */
const FILT = ['Vse', 'Klanci', 'Ravninske', 'Priljubljene'];
function showView(v) {
  for (const id of ['who', 'setup', 'routes', 'archive', 'ride']) $(id).classList.toggle('hidden', id !== v);
  $('nav').classList.toggle('hidden', v === 'who' || v === 'ride');
  document.querySelectorAll('.tabs button').forEach((b) => b.classList.toggle('on', b.dataset.v === v));
  window.scrollTo(0, 0);
}
function renderAll() { renderProfiles(); renderRouteSel(); renderRoutes(); renderArchive(); }
document.querySelector('.tabs').addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.v === 'routes') { S.rsel = S.rsel || S.set.routeId || (S.routes[0] && S.routes[0].id); renderRoutes(); }
  if (b.dataset.v === 'archive') renderArchive();
  if (b.dataset.v === 'setup') { renderProfiles(); renderRouteSel(); }
  showView(b.dataset.v);
});
$('toRoutes').addEventListener('click', () => { S.rsel = S.set.routeId || (S.routes[0] && S.routes[0].id); renderRoutes(); showView('routes'); });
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
    <div class="row" style="margin-top:auto"><button id="rDelB" class="btn danger">Izbriši pot</button></div>
    <button id="rUse" class="btn primary big">Izberi to pot</button>`;
  $('rnm').addEventListener('change', async () => { r.name = $('rnm').value.trim() || r.name; await dbPut('routes', r); renderRoutes(); renderRouteSel(); });
  $('rUse').addEventListener('click', () => { S.set.routeId = r.id; saveSet(); renderRouteSel(); showView('setup'); });
  $('rDelB').addEventListener('click', async () => {
    const btn = $('rDelB');
    if (!btn.dataset.armed) { btn.dataset.armed = 1; btn.textContent = 'Res izbriši? Klikni še enkrat'; setTimeout(() => { if (btn.isConnected) { delete btn.dataset.armed; btn.textContent = 'Izbriši pot'; } }, 3000); return; }
    await dbDel('routes', r.id); S.routes = S.routes.filter((x) => x.id !== r.id); built.delete(r.id);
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
  updateStart(); rideTrPill();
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

$('start').addEventListener('click', () => {
  const r = routeById(S.set.routeId); if (!r) return;
  const p = prof();
  Object.assign(R, { on: true, paused: false, route: r, b: getBuilt(r), p, mass: p.kg + p.bike, x: 0, v: 0, time: 0, kj: 0, rec: [], pHist: [], pAvg: 0, hrSum: 0, hrN: 0, pSum: 0, pN: 0, crank: 0, startDate: Date.now(), lastRec: -1, maxEle: 0, climbed: 0, lastEle: null });
  $('rName').textContent = r.name;
  $('rMeta').textContent = fmt(R.b.length / 1000) + ' km · ↑ ' + thou(R.b.ascent) + ' m · ' + r.file;
  $('pRider').textContent = p.name + ' · ' + fmt(p.kg, p.kg % 1 ? 1 : 0) + ' kg · FTP ' + p.ftp + ' W';
  $('pStr').textContent = S.set.strength + ' %';
  $('demoBox').classList.toggle('hidden', !(S.set.demo && !BT.pm.connected && !BT.tr.connected));
  $('pause').textContent = 'Pavza';
  rideTrPill();
  $('pzB').innerHTML = PZ.map((z) => `<i style="background:${z[2]}"></i>`).join('');
  $('hzB').innerHTML = HZ.map((z) => `<i style="background:${z[2]}"></i>`).join('');
  showView('ride');
  lastSent = null;
  if (BT.tr.ctrl) cpWrite([0x07]);
  try { document.documentElement.requestFullscreen && document.documentElement.requestFullscreen().catch(() => { }); } catch (e) { }
  R.last = performance.now(); R.camLo = null; R.ang = null;
  clearInterval(R.iv); R.iv = setInterval(tick, 100);
  resizeCanvases(); requestAnimationFrame(draw);
});
$('pause').addEventListener('click', () => { R.paused = !R.paused; $('pause').textContent = R.paused ? 'Nadaljuj' : 'Pavza'; });
$('end').addEventListener('click', () => finish(false));

function tick() {
  if (!R.on) return;
  const now = performance.now(); let dt = (now - R.last) / 1000; R.last = now;
  if (dt > 1) dt = 1;
  const P = Math.max(0, curPower() || 0);
  R.pHist.push(P); if (R.pHist.length > 30) R.pHist.shift();
  R.pAvg = R.pHist.reduce((a, b) => a + b, 0) / R.pHist.length;
  const here = routeAt(R.b, R.x);
  R.grade = here.grade; R.ele = here.ele;
  // grade for trainer: look slightly ahead (≈ 2 s) to compensate for trainer lag
  const g2 = routeAt(R.b, Math.min(R.b.length, R.x + Math.max(5, R.v * 2))).grade;
  const gs = g2 * S.set.strength / 100;
  R.sent = gs;
  if (R.paused) { sendGrade(0); return; }
  sendGrade(gs);
  const rho = 1.225 * Math.exp(-here.ele / 8500);
  R.v = stepSpeed(R.v, P, here.grade, R.mass, dt, rho);
  R.k = spdOf(R.p) / 100;
  R.x = Math.min(R.b.length, R.x + R.v * R.k * dt);
  const moving = R.v > 0.3 || P > 0;
  if (moving) {
    R.time += dt; R.kj += P * dt / 1000;
    R.pSum += P * dt; R.pN += dt;
    const h = curHr(); if (h) { R.hrSum += h * dt; R.hrN += dt; }
  }
  if (R.lastEle != null && here.ele > R.lastEle) R.climbed += here.ele - R.lastEle;
  R.lastEle = here.ele;
  const c = curCad(); R.crank += ((c || 0) / 60) * 2 * Math.PI * dt;
  const sec = Math.floor(R.time);
  if (moving && sec !== R.lastRec) {
    R.lastRec = sec;
    R.rec.push({ t: R.startDate + R.time * 1000, ele: here.ele, d: R.x, p: Math.round(P), hr: curHr(), cad: c != null ? Math.round(c) : null, v: R.v * (R.k || 1), bal: (S.set.srcP === 'pm' && BT.pm.connected && BT.pm.bal != null) ? BT.pm.bal : null });
  }
  if (R.x >= R.b.length - 0.5) finish(true);
}

/* ---------------- drawing ---------------- */
const cv = { map: $('map'), side: $('side'), prof: $('prof') };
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
  const b = R.b, p = R.p;
  // numbers
  const g = R.grade || 0;
  setText('gNow', ''); $('gNow').innerHTML = fmt(g * 100) + '<small>%</small>';
  $('gT').style.background = gradeColor(g);
  setText('gSent', fmt((R.sent || 0) * 100) + ' %' + (R.paused ? ' (pavza)' : ''));
  const ahead = routeAt(b, Math.min(b.length, R.x + 500)).ele - (R.ele || 0);
  const dist = Math.min(500, b.length - R.x);
  setText('gNext', dist > 10 ? fmt(ahead / dist * 100) + ' % · ' + (ahead >= 0 ? '↑ ' : '↓ ') + Math.abs(Math.round(ahead)) + ' m' : 'cilj');
  const P = Math.round(R.pAvg);
  setText('mP', String(P));
  const pf = P / p.ftp, pz = zoneOf(PZ, pf);
  setText('pzN', P > 0 ? PZ[pz][1] : ''); $('pzN').style.color = PZ[pz][2];
  $('pzB').querySelectorAll('i').forEach((el, i) => el.classList.toggle('on', P > 0 && i === pz));
  setText('mPs', Math.round(pf * 100) + ' % FTP · ' + fmt(P / p.kg) + ' W/kg' + (BT.pm.connected && BT.pm.bal != null && S.set.srcP === 'pm' ? ' · L/D ' + Math.round(BT.pm.bal) + '/' + Math.round(100 - BT.pm.bal) : ''));
  const h = curHr(), hm = hrMax(p);
  setText('mH', h ? String(h) : '–');
  const hz = h ? zoneOf(HZ, h / hm) : -1;
  setText('hzN', h ? HZ[hz][1] : ''); if (h) $('hzN').style.color = HZ[hz][2];
  $('hzB').querySelectorAll('i').forEach((el, i) => el.classList.toggle('on', i === hz));
  setText('mHs', h ? Math.round(h / hm * 100) + ' % maks. (' + hm + ')' : BT.hr.connected ? 'Čakam na podatke …' : 'Merilec utripa ni povezan');
  setText('mS', fmt(R.v * (R.k || 1) * 3.6));
  const c = curCad();
  setText('mC', c != null ? String(Math.round(c)) : '–');
  setText('mCs', c == null ? 'Ni podatka' : 'Iz: ' + ({ cd: 'merilca kadence', pm: 'merilca moči', tr: 'trenažerja' }[cadSource()] || 'testnega načina'));
  setText('sT', hms3(R.time));
  setText('sD', fmt(R.x / 1000)); setText('sDt', '/ ' + fmt(b.length / 1000) + ' km');
  setText('sE', thou(R.ele || 0)); setText('sEu', 'm · ↑ ' + thou(R.climbed) + ' m');
  setText('sK', thou(R.kj));
  const vAvg = R.time > 30 ? R.x / R.time : R.v * (R.k || 1);
  setText('pPct', Math.round(R.x / b.length * 100) + ' %' + (vAvg > 0.5 ? ' · še ≈ ' + hms(Math.round((b.length - R.x) / vAvg)) : ''));
  // next km strip
  const strip = [];
  for (let i = 0; i < 5; i++) {
    const a = R.x + i * 200, z = Math.min(b.length, a + 200);
    if (z - a < 5) { strip.push('<div style="background:#2c343e;color:#9aa4ae">–</div>'); continue; }
    const gg = (routeAt(b, z).ele - routeAt(b, a).ele) / (z - a);
    strip.push(`<div style="background:${gradeColor(gg)}">${fmt(gg * 100, 0)} %</div>`);
  }
  const sh = strip.join(''); if ($('ahead')._h !== sh) { $('ahead').innerHTML = sh; $('ahead')._h = sh; }
  drawMap(); drawSide(); drawProf();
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
  for (const x of hrs) hz[zoneOf(HZ, x / hm)]++;
  const best = {}; for (const [w] of DUR) { const v = bestAvg(P, w); if (v != null) best[w] = Math.round(v); }
  return {
    time, dist, climbed, kj,
    avgP: P.length ? P.reduce((a, b) => a + b, 0) / P.length : 0, np, ifac, tss: time * np * ifac / (ftp * 3600) * 100,
    maxP: P.length ? Math.max(...P) : 0, avgHr: hrs.length ? hrs.reduce((a, b) => a + b, 0) / hrs.length : null, maxHr: hrs.length ? Math.max(...hrs) : null,
    avgCad: cads.length ? cads.reduce((a, b) => a + b, 0) / cads.length : null, avgSpd: time ? dist / time : 0,
    bal: bals.length ? bals.reduce((a, b) => a + b, 0) / bals.length : null,
    best, pz, hz, ftp, hrmax: hm, kg: p.kg,
    s: { p: P, hr: H, cad: rec.map((q) => q.cad || 0), v: rec.map((q) => Math.round(q.v * 100)), d: rec.map((q) => Math.round(q.d)), ele: rec.map((q) => Math.round(q.ele * 10)) }
  };
}

async function finish(complete) {
  if (!R.on) return;
  R.on = false; clearInterval(R.iv);
  if (BT.tr.ctrl) { lastSent = null; lastSentT = 0; sendGrade(0); }
  try { document.fullscreenElement && document.exitFullscreen(); } catch (e) { }
  const p = R.p, r = R.route;
  const prev = bestFor(r.id, p.id);
  const ride = Object.assign({ id: 'x' + Date.now(), routeId: r.id, routeName: r.name, pid: p.id, date: R.startDate, complete }, analyze(R.rec, p, R.time, R.x, R.climbed, R.kj));
  R.lastRide = ride;
  if (R.time > 30) { await dbPut('rides', ride); S.rides.push(ride); }
  $('sumT').textContent = complete ? 'Bravo, ' + p.name + '!' : 'Vožnja končana';
  $('sumS').textContent = r.name + (complete ? ' · cela pot' : ' · prevoženo ' + Math.round(R.x / R.b.length * 100) + ' % poti') + (R.time > 30 ? ' · shranjeno v arhiv' : ' · prekratko za arhiv');
  $('sumG').innerHTML = [['Čas', hms3(ride.time)], ['Razdalja', fmt(ride.dist / 1000) + ' km'], ['Vzpon', '↑ ' + thou(ride.climbed) + ' m'], ['Povp. moč', Math.round(ride.avgP) + ' W'], ['Norm. moč', Math.round(ride.np) + ' W'], ['TSS', Math.round(ride.tss)], ['Povp. utrip', ride.avgHr ? Math.round(ride.avgHr) : '–'], ['Povp. hitrost', fmt(ride.avgSpd * 3.6) + ' km/h'], ['Kalorije', thou(ride.kj) + ' kcal']].map((a) => `<div><small>${a[0]}</small><b>${a[1]}</b></div>`).join('');
  $('sumBest').innerHTML = !complete ? 'Najboljši čas se šteje samo za prevoženo celo pot.' : !prev ? 'Prvi čas na tej poti je zapisan.' : ride.time < prev.time ? 'Nov osebni rekord! Hitreje za <b>' + hms(prev.time - ride.time) + '</b>.' : 'Do osebnega rekorda (' + hms3(prev.time) + ') je manjkalo <b>' + hms(ride.time - prev.time) + '</b>.';
  const eAfter = eftpAt(myRides(p.id), Date.now());
  if (R.time > 30 && eAfter && eAfter.v - p.ftp >= Math.max(3, p.ftp * 0.02)) {
    $('sumBest').innerHTML += `<div style="margin-top:8px">Ocena tvojega FTP je zrasla na <b>${eAfter.v} W</b> (zdaj ${p.ftp} W). <button class="btn primary" id="sumFtp" style="margin-left:8px">Posodobi FTP</button></div>`;
    $('sumFtp').addEventListener('click', () => { setFtp(p, eAfter.v); $('sumFtp').replaceWith('✓ posodobljeno'); });
  }
  $('sumTcx').disabled = R.rec.length < 2;
  $('sumDlg').showModal();
}
$('sumClose').addEventListener('click', () => { $('sumDlg').close(); renderAll(); showView('archive'); });
$('sumTcx').addEventListener('click', () => exportTCX(R.lastRide));
function exportTCX(ride) {
  const s = ride.s; if (!s || s.p.length < 2) { toast('Ta vožnja nima zapisanih podatkov za izvoz.'); return; }
  const route = routeById(ride.routeId), b = route ? getBuilt(route) : null, iso = (t) => new Date(t).toISOString();
  const step = ride.time / s.p.length;
  const tp = s.p.map((pw, i) => {
    const pos = b ? routeAt(b, s.d[i]) : null;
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
window.addEventListener('beforeunload', (e) => { if (R.on) { e.preventDefault(); e.returnValue = ''; } });

/* ---------------- power curve & FTP estimate ---------------- */
const CDUR = [5, 15, 30, 60, 120, 180, 300, 480, 600, 900, 1200, 1800, 2700, 3600];
const durLab = (t) => t < 60 ? t + ' s' : t < 3600 ? (t / 60) + ' min' : (t / 3600) + ' h';
function curveOf(x) {
  if (x._c) return x._c;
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
function renderArchive() {
  const p = prof(), all = myRides().sort((a, b) => b.date - a.date);
  const since = Date.now() - APER[S.aper][1] * 86400000, rs = all.filter((x) => x.date >= since);
  $('aTitle').textContent = 'Arhiv vadbe · ' + p.name;
  $('aSub').textContent = all.length ? 'Skupaj ' + all.length + ' ' + voz(all.length) + ' od ' + dLong(all[all.length - 1].date) : 'Še ni zapisanih voženj. Po vsaki vožnji se tukaj shranijo vsi podatki.';
  $('aPer').innerHTML = APER.map((x, i) => `<button class="chip${i === S.aper ? ' on' : ''}" data-i="${i}">${x[0]}</button>`).join('');
  const sum = (k) => rs.reduce((a, x) => a + (x[k] || 0), 0);
  $('aTiles').innerHTML = [['Vožnje', rs.length, ''], ['Čas', hms(sum('time')).replace(/:\d\d$/, ''), 'h:min'], ['Razdalja', fmt(sum('dist') / 1000, 0), 'km'], ['Vzpon', thou(sum('climbed')), 'm'], ['Kalorije', thou(sum('kj')), 'kcal'], ['Obremenitev', Math.round(sum('tss')), 'TSS']].map((t) => `<div class="tile"><small>${t[0]}</small><b>${t[1]}</b><em>${t[2]}</em></div>`).join('');
  // weeks
  const w0 = weekStart(Date.now()), weeks = [];
  for (let k = 11; k >= 0; k--) { const a = w0 - k * 7 * 86400000, z = a + 7 * 86400000; const xs = all.filter((x) => x.date >= a && x.date < z); weeks.push({ a, h: xs.reduce((s, x) => s + x.time, 0) / 3600, km: xs.reduce((s, x) => s + x.dist, 0) / 1000, tss: xs.reduce((s, x) => s + (x.tss || 0), 0) }); }
  const key = S.awk, mx = Math.max(1e-9, ...weeks.map((w) => w[key]));
  const lab = (w) => key === 'h' ? fmt(w.h, 1) : key === 'km' ? fmt(w.km, 0) : Math.round(w.tss);
  $('aWeeks').innerHTML = `<div style="display:grid;grid-template-columns:repeat(12,minmax(0,1fr));gap:6px;height:100%;align-items:end">${weeks.map((w, i) => `<div style="display:flex;flex-direction:column;align-items:center;gap:4px;height:100%;justify-content:flex-end"><span style="font-size:12px;color:${w[key] ? '#eef1f4' : '#7d8792'}">${w[key] ? lab(w) : ''}</span><span style="width:100%;max-width:44px;height:${(w[key] / mx * 150).toFixed(0)}px;min-height:2px;border-radius:6px 6px 2px 2px;background:${i === 11 ? '#ffc93c' : '#4cc2ff'}"></span><span style="font-size:11px;color:#7d8792;white-space:nowrap">${dShort(w.a)}</span></div>`).join('')}</div>`;
  document.querySelectorAll('#aWk button').forEach((b) => b.classList.toggle('on', b.dataset.v === key));
  // form (CTL/ATL/TSB)
  const day = 86400000, today = new Date(); today.setHours(0, 0, 0, 0);
  const t0 = today.getTime() - 150 * day, daily = new Map();
  for (const x of all) { const d = new Date(x.date); d.setHours(0, 0, 0, 0); daily.set(d.getTime(), (daily.get(d.getTime()) || 0) + (x.tss || 0)); }
  let ctl = 0, atl = 0; const pts = [];
  for (let t = t0; t <= today.getTime(); t += day) { const v = daily.get(t) || 0; ctl += (v - ctl) / 42; atl += (v - atl) / 7; if (t > today.getTime() - 90 * day) pts.push([ctl, atl]); }
  const tsb = ctl - atl, fmx = Math.max(10, ...pts.map((q) => Math.max(q[0], q[1]))) * 1.1;
  const line = (k, col) => `<polyline fill="none" stroke="${col}" stroke-width="2.5" vector-effect="non-scaling-stroke" points="${pts.map((q, i) => (i / (pts.length - 1) * 1000).toFixed(1) + ',' + (160 - q[k] / fmx * 160).toFixed(1)).join(' ')}"/>`;
  const formTxt = tsb > 5 ? 'spočit' : tsb > -10 ? 'v ravnovesju' : tsb > -30 ? 'utrujen, trening deluje' : 'zelo utrujen, počivaj';
  $('aForm').innerHTML = `<div class="formv"><div><small>Kondicija (CTL)</small><b style="color:#4cc2ff">${Math.round(ctl)}</b></div><div><small>Utrujenost (ATL)</small><b style="color:#ff8a8d">${Math.round(atl)}</b></div><div><small>Forma (TSB)</small><b>${tsb > 0 ? '+' : ''}${Math.round(tsb)}</b></div></div>
    <div style="height:160px"><svg viewBox="0 0 1000 160" preserveAspectRatio="none" aria-label="Kondicija in utrujenost zadnjih 90 dni"><line x1="0" y1="159" x2="1000" y2="159" stroke="#2c343e" vector-effect="non-scaling-stroke"/>${line(1, '#ff8a8d')}${line(0, '#4cc2ff')}</svg></div>
    <div class="row between sub" style="font-size:12px;margin-top:4px"><span>pred 90 dnevi</span><span>Trenutno: ${formTxt}</span><span>danes</span></div>`;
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
  const byR = new Map(); for (const x of all) { if (!byR.has(x.routeId)) byR.set(x.routeId, []); byR.get(x.routeId).push(x); }
  $('aRoutes').innerHTML = byR.size ? [...byR.entries()].map(([id, xs]) => { const r = routeById(id), bst = bestFor(id, p.id); return `<div class="pr" style="grid-template-columns:minmax(0,1fr) 60px 80px;cursor:${r ? 'pointer' : 'default'}" data-route="${esc(id)}"><span style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-weight:600">${esc(r ? r.name : (xs[0].routeName || 'Izbrisana pot'))}</span><span class="r sub">${xs.length}×</span><span class="r">${bst ? hms3(bst.time) : '–'}</span></div>`; }).join('') + '<div class="sub" style="font-size:12px;margin-top:6px">Število voženj · najboljši čas za celo pot</div>' : '<div class="empty">Še nisi prevozil nobene poti.</div>';
  // table
  $('aCount').textContent = rs.length + ' ' + voz(rs.length) + ' v izbranem obdobju';
  $('aTable').innerHTML = `<thead><tr><th>Datum</th><th>Pot</th><th class="r">Čas</th><th class="r">Razdalja</th><th class="r">Vzpon</th><th class="r">Povp. moč</th><th class="r">NP</th><th class="r">Utrip</th><th class="r">TSS</th><th class="r">kcal</th></tr></thead><tbody>` +
    (rs.length ? rs.map((x) => `<tr data-id="${esc(x.id)}" tabindex="0"><td>${dLong(x.date)}</td><td class="nm">${esc((routeById(x.routeId) || {}).name || x.routeName || 'Pot')}${x.complete ? ' <span title="Cela pot" style="color:#3ddc84">✓</span>' : ''}</td><td class="r">${hms3(x.time)}</td><td class="r">${fmt(x.dist / 1000)} km</td><td class="r">${thou(x.climbed || 0)} m</td><td class="r">${Math.round(x.avgP || 0)} W</td><td class="r">${x.np ? Math.round(x.np) + ' W' : '–'}</td><td class="r">${x.avgHr ? Math.round(x.avgHr) : '–'}</td><td class="r">${x.tss != null ? Math.round(x.tss) : '–'}</td><td class="r">${thou(x.kj || 0)}</td></tr>`).join('') : '<tr><td colspan="10" class="empty">Ni voženj v tem obdobju.</td></tr>') + '</tbody>';
}
$('aPer').addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; S.aper = +b.dataset.i; renderArchive(); });
$('aWk').addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; S.awk = b.dataset.v; renderArchive(); });
$('aZt').addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; S.azt = b.dataset.v; renderArchive(); });
$('aRoutes').addEventListener('click', (e) => { const r = e.target.closest('[data-route]'); if (!r || !routeById(r.dataset.route)) return; S.rsel = r.dataset.route; renderRoutes(); showView('routes'); });
$('aTable').addEventListener('click', (e) => { const tr = e.target.closest('tr[data-id]'); if (tr) openRide(tr.dataset.id); });
$('aTable').addEventListener('keydown', (e) => { const tr = e.target.closest('tr[data-id]'); if (tr && e.key === 'Enter') openRide(tr.dataset.id); });

function openRide(id) {
  const x = S.rides.find((q) => q.id === id); if (!x) return;
  S.openRide = x;
  const r = routeById(x.routeId);
  $('rdT').textContent = (r ? r.name : x.routeName) || 'Vožnja';
  $('rdS').textContent = dLong(x.date) + ' ob ' + new Date(x.date).toLocaleTimeString('sl-SI', { hour: '2-digit', minute: '2-digit' }) + ' · ' + prof().name + (x.complete ? ' · cela pot' : '') + (x.ftp ? ' · FTP takrat ' + x.ftp + ' W' : '');
  const st = [['Čas', hms3(x.time)], ['Razdalja', fmt(x.dist / 1000) + ' km'], ['Vzpon', thou(x.climbed || 0) + ' m'], ['Povp. hitrost', fmt((x.avgSpd || x.dist / x.time) * 3.6) + ' km/h'], ['Povp. moč', Math.round(x.avgP || 0) + ' W'], ['Norm. moč', x.np ? Math.round(x.np) + ' W' : '–'], ['Maks. moč', x.maxP ? x.maxP + ' W' : '–'],
    ['IF', x.ifac ? fmt(x.ifac, 2) : '–'], ['TSS', x.tss != null ? Math.round(x.tss) : '–'], ['Povp. utrip', x.avgHr ? Math.round(x.avgHr) : '–'], ['Maks. utrip', x.maxHr || '–'], ['Povp. kadenca', x.avgCad ? Math.round(x.avgCad) : '–'], ['L/D', x.bal != null ? Math.round(x.bal) + '/' + Math.round(100 - x.bal) : '–'], ['Kalorije', thou(x.kj || 0)]];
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
(async () => {
  await openDB();
  S.routes = await dbAll('routes'); S.rides = await dbAll('rides');
  if (!routeById(S.set.routeId)) S.set.routeId = S.routes[0] ? S.routes[0].id : null;
  if (!S.profiles.find((p) => p.id === S.who)) S.who = S.profiles[0].id;
  renderAll(); renderWho(); showView('who');
  if (!idb) toast('Shranjevanje v tem brskalniku ne deluje: poti in vožnje bodo pozabljene ob zaprtju.', 6000);
})();
window.__T = { S, R, BT, loadFiles, dbPut, analyze, renderAll, renderWho, showView };
}
