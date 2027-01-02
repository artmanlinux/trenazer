/* ================= PREHRANA: dnevni načrt, energija glede na vadbo, hujšanje, beleženje, nakup ================= */
const FK = (pid) => 'food.' + pid;
const dkey = (t) => { const d = new Date(t); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
const dayNum = (t) => Math.floor((dayKey(t) + 12 * 3600000) / DAY);
function fstore(pid) { const s = LS.get(FK(pid), null) || {}; s.days = s.days || {}; return s; }
function saveF(pid, s) {
  const lim = dkey(Date.now() - 120 * DAY); for (const k of Object.keys(s.days)) if (k < lim) delete s.days[k];
  LS.set(FK(pid), s); rPut('kv/' + FK(pid), s, { ls: FK(pid) });
}
const fday = (s, t) => (s.days[dkey(t)] = s.days[dkey(t)] || {});
const nutReady = (p) => !!(p.sex && p.cm);
const isMinor = (p) => p.age < 18;
const bmrOf = (p, kg) => 10 * kg + 6.25 * p.cm - 5 * p.age + (p.sex === 'f' ? -161 : 5); // Mifflin-St Jeor
const PAL = [[1.4, 'Pretežno sedeče (pisarna, šola)'], [1.55, 'Zmerno aktivno (veliko hoje, stoje)'], [1.7, 'Fizično delo']];
const DIETS = [['veg', 'Vegetarijanska (brez mesa in rib)', 'mpf'], ['pork', 'Brez svinjine', 'p'], ['fish', 'Brez rib', 'f'], ['lact', 'Brez mleka in mlečnih izdelkov', 'd'], ['glut', 'Brez glutena', 'g'], ['egg', 'Brez jajc', 'e'], ['nuts', 'Brez oreščkov', 'n']];

/* ---------- energija ---------- */
function ridesOn(p, t) { const k = dayKey(t); return myRides(p.id).filter((x) => dayKey(x.date) === k); }
function planKcal(p, plan) {
  if (plan === 'reco') { const all = myRides(p.id), F = formNow(all, p), R_ = recommend(p, all, F); if (R_.rest) return { k: 0, lab: 'počitek' }; const w = woById(R_.main.id); return { k: woStats(woExpand(w.b).segs, p.ftp).kj, lab: w.name }; }
  if (plan === 'h1') return { k: Math.round(p.ftp * 0.6 * 3600 / 1000), lab: '1 h lahke vožnje' };
  if (plan === 'h2') return { k: Math.round(p.ftp * 0.62 * 7200 / 1000), lab: '2 h vzdržljivosti' };
  return { k: 0, lab: '' };
}
function energy(p, t, st) {
  const kg = p.kg, bmr = bmrOf(p, kg), pal = p.pal || 1.4, base = bmr * pal;
  const rides = ridesOn(p, t), rideK = rides.reduce((u, x) => u + (x.kj || 0), 0);
  const d = st.days[dkey(t)] || {}, pl = dayKey(t) >= dayKey(Date.now()) ? planKcal(p, d.plan) : { k: 0, lab: '' };
  const ex = Math.max(rideK, pl.k);
  const minor = isMinor(p), n = p.nut || {};
  const lose = !minor && !loseBlocked(p) && n.goal === 'lose' && n.target && n.target < kg;
  let def = 0;
  if (lose) { def = Math.min((n.pace || 0.5) * 7700 / 7, 0.2 * base); if (ex > 700) def *= 0.7; } // na dneve trdih treningov manjši primanjkljaj
  const adj = lose ? (st.adj || 0) : 0;
  const floor = Math.max(bmr * 1.05, p.sex === 'f' ? 1200 : 1500);
  const preg = !!hlt(p).cond.preg;
  let target = base + ex - def + adj + (preg ? 300 : 0); const floored = target < floor; target = Math.max(target, floor);
  target = Math.round(target / 10) * 10;
  const prot = kg * (lose ? 1.6 : 1.4), fat = target * 0.28 / 9, carb = Math.max(0, (target - prot * 4 - fat * 9) / 4);
  return { bmr, base, ex, rideK, pl, rides, def, adj, target, floor, floored, lose, minor, prot, fat, carb, preg };
}
// samodejni popravek enkrat na teden glede na to, kako se spreminja teža
function nutAdapt(p, st) {
  const n = p.nut || {}; if (isMinor(p) || n.goal !== 'lose') return;
  const now = Date.now(); if (st.adjT && now - st.adjT < 7 * DAY) return;
  if (n.start && now - n.start < 14 * DAY) return;
  const ws = weightSeries(p, myRides(p.id)).filter((q) => q[0] > now - 21 * DAY);
  if (ws.length < 3 || ws[ws.length - 1][0] - ws[0][0] < 10 * DAY) return;
  const xs = ws.map((q) => (q[0] - ws[0][0]) / (7 * DAY)), ys = ws.map((q) => q[1]), mx = xs.reduce((u, v) => u + v, 0) / xs.length, my = ys.reduce((u, v) => u + v, 0) / ys.length;
  const slope = xs.reduce((u, x, i) => u + (x - mx) * (ys[i] - my), 0) / (xs.reduce((u, x) => u + (x - mx) ** 2, 0) || 1); // kg na teden
  const pace = n.pace || 0.5; let d = 0, msg = null;
  if (slope < -Math.max(pace * 1.6, p.kg * 0.01)) { d = 150; msg = 'Zadnje 3 tedne hujšaš hitreje od načrta (' + fmt(-slope, 1) + ' kg na teden), zato je cilj povečan za 150 kcal na dan.'; }
  else if (slope > -pace * 0.4) { d = -100; msg = 'Zadnje 3 tedne se teža skoraj ne spreminja (' + sgn(slope, 1) + ' kg na teden), zato je cilj zmanjšan za 100 kcal na dan.'; }
  st.adjT = now;
  if (d) { st.adj = clamp((st.adj || 0) + d, -300, 400); st.msg = msg + ' Skupni popravek: ' + sgn(st.adj) + ' kcal.'; st.msgT = now; }
  saveF(p.id, st);
}

/* ---------- jedilnik ---------- */
function allowedTags(p) { const d = p.diet || {}; let x = ''; for (const [k, , t] of DIETS) if (d[k]) x += t; return x; }
function dislikes(p) { return String((p.diet || {}).dislike || '').toLowerCase().split(/[,;]+/).map((s) => s.trim()).filter((s) => s.length > 2); }
const inSeason = (k, m) => { const f = FOODS[k]; return !f[7] || f[7].includes(m); };
function foodOk(k, bad, dis) { const f = FOODS[k]; if (!f) return false; for (const c of f[6]) if (bad.includes(c)) return false; return !dis.some((w) => f[0].toLowerCase().includes(w) || k.includes(w)); }
function resolveIng(k, m, seed, bad, dis, hx) {
  if (!k.startsWith('@')) return k;
  const opts = FGROUP[k].filter((q) => inSeason(q, m) && foodOk(q, bad, dis) && !(hx || []).includes(q));
  return opts.length ? opts[seed % opts.length] : null;
}
function mealCands(p, type, m, t) {
  const bad = allowedTags(p), dis = dislikes(p), hx = healthFoodEx(p, t);
  return MEALS.map((x, i) => ({ x, i })).filter(({ x }) => x[1] === type && ownDayOk(x, t) && Object.keys(x[2]).every((k) => k.startsWith('@') ? FGROUP[k].some((q) => inSeason(q, m) && foodOk(q, bad, dis) && !hx.includes(q)) : foodOk(k, bad, dis) && !hx.includes(k))
    && !dis.some((w) => x[0].toLowerCase().includes(w)));
}
const macro = (k, g) => { const f = FOODS[k]; return [f[1] * g / 100, f[2] * g / 100, f[3] * g / 100, f[4] * g / 100]; };
function roundG(k, g) { if (k === 'jajce') return Math.max(55, Math.round(g / 55) * 55); if (FOODS[k][5] === 'ostalo' && g < 30) return Math.max(5, Math.round(g / 5) * 5); return g < 60 ? Math.max(5, Math.round(g / 5) * 5) : Math.round(g / 10) * 10; }
function mealSlots(p) { const s = ((p.nut || {}).slots || SLOT_PRESET[5]).filter((i) => SLOTS[i]); return SLOT_ORDER.filter((i) => s.includes(i)); }
function slotShare(p, slot) { const s = mealSlots(p); return SLOTS[slot][2] / s.reduce((u, i) => u + SLOTS[i][2], 0); }
function buildMeal(p, slot, t, target, swap, fx) {
  const [name, type] = SLOTS[slot], share = slotShare(p, slot), m = new Date(t).getMonth() + 1, dn = dayNum(t), bad = fx ? fx.bad : allowedTags(p), dis = fx ? fx.dis : dislikes(p);
  const hx = fx ? fx.hx : healthFoodEx(p, t), c = fx ? fx.c : mealCands(p, type, m, t); if (!c.length) return { slot, name, none: true };
  const stepK = [5, 3, 7, 3][type], off = [0, 1, 0, 4][type] + ({ 3: 3, 5: 2, 6: 5, 7: 7 }[slot] || 0);
  const pick = c[((dn * stepK + off + (swap || 0)) % c.length + c.length) % c.length];
  const ing = [];
  for (const [k0, g] of Object.entries(pick.x[2])) { const k = resolveIng(k0, m, dn + slot, bad, dis, hx); if (k) ing.push({ k, g, veg: FOODS[k][5] === 'zel' || FOODS[k][5] === 'sadje' }); }
  const tk = target * share, vegK = ing.filter((q) => q.veg).reduce((u, q) => u + macro(q.k, q.g)[0], 0), othK = ing.filter((q) => !q.veg).reduce((u, q) => u + macro(q.k, q.g)[0], 0);
  const f = tk / Math.max(1, vegK + othK), fv = clamp(f, 0.8, 1.35), fo = clamp((tk - vegK * fv) / Math.max(1, othK), 0.4, 2.6);
  let kc = 0, pr = 0, cb = 0, ft = 0;
  for (const q of ing) { q.g = roundG(q.k, q.g * (q.veg ? fv : fo)); const mm = macro(q.k, q.g); kc += mm[0]; pr += mm[1]; cb += mm[2]; ft += mm[3]; }
  return { slot, name, time: SLOTS[slot][3], dish: pick.x[0], prep: pick.x[3], ing, kcal: kc, prot: pr, carb: cb, fat: ft, nc: c.length, idx: pick.i };
}
/* ---------- družinski obroki: isto jed za več oseb, vsak svoj delež ---------- */
const FAMK = 'food.family';
function famStore() { const s = LS.get(FAMK, null) || {}; s.sw = s.sw || {}; return s; }
function saveFam(s) { const lim = dkey(Date.now() - 60 * DAY); for (const k of Object.keys(s.sw)) if (k < lim) delete s.sw[k]; for (const k of Object.keys(s.own || {})) if (k < lim) delete s.own[k]; LS.set(FAMK, s); rPut('kv/' + FAMK, s, { ls: FAMK }); }
const famPeople = () => S.profiles.filter(nutReady);
// privzeto: kosilo in večerja skupaj, zajtrk in malici vsak zase
function famMembers(slot, fs) {
  fs = fs || famStore(); const ok = famPeople().map((q) => q.id);
  const l = (fs.slots && fs.slots[slot]) || (slot === 2 || slot === 4 ? ok : []);
  return S.profiles.filter((q) => l.includes(q.id) && ok.includes(q.id) && mealSlots(q).includes(slot));
}
function famCtx(mem, slot, t) { // jed mora ustrezati omejitvam in zdravju vseh izbranih
  const type = SLOTS[slot][1], m = new Date(t).getMonth() + 1;
  let bad = '', dis = [], hx = []; for (const q of mem) { bad += allowedTags(q); dis = dis.concat(dislikes(q)); hx = hx.concat(healthFoodEx(q, t)); }
  let c = null; for (const q of mem) { const ids = new Set(mealCands(q, type, m, t).map((z) => z.i)); c = c ? c.filter((z) => ids.has(z.i)) : mealCands(q, type, m, t); }
  c = (c || []).filter(({ x }) => Object.keys(x[2]).every((k) => !k.startsWith('@') || FGROUP[k].some((q) => inSeason(q, m) && foodOk(q, bad, dis) && !hx.includes(q))));
  return { bad, dis, hx, c };
}
function famMeal(slot, t, mem, fs) {
  const fo = famOwn(fs, t, slot);
  if (fo) { // skupni lastni obrok: količine sorazmerno z energijo vsakega
    const parts = mem.map((q) => { const E = energy(q, t, fstore(q.id)), f = q.id === fo.by ? 1 : clamp(E.target * slotShare(q, slot) / Math.max(50, fo.kc), 0.3, 3); return { q, m: ownMeal(q, slot, t, fo, f, 'fam') }; });
    const tot = {}; for (const x of parts) for (const g of x.m.ing) tot[g.k] = (tot[g.k] || 0) + g.g;
    return { parts, tot, nc: 0, own: true };
  }
  const fx = famCtx(mem, slot, t), sw = (fs.sw[dkey(t)] || {})[slot] || 0;
  if (!fx.c.length) return null;
  const parts = mem.map((q) => { const E = energy(q, t, fstore(q.id)); return { q, m: buildMeal(q, slot, t, E.target, sw, fx) }; });
  const tot = {}; for (const x of parts) for (const g of x.m.ing) tot[g.k] = (tot[g.k] || 0) + g.g;
  return { parts, tot, nc: fx.c.length };
}
function dayPlan(p, t, st, noFam) {
  const E = energy(p, t, st), d = st.days[dkey(t)] || {}, sw = d.sw || {}, fs = famStore();
  const meals = mealSlots(p).map((i) => {
    const own = (d.own || {})[i]; if (own) return ownMeal(p, i, t, own, 1, 'me');
    const mem = noFam ? [] : famMembers(i, fs).filter((q) => q.id === p.id || !hasMyOwn(q, t, i));
    if (mem.length > 1 && mem.some((q) => q.id === p.id)) {
      const F = famMeal(i, t, mem, fs);
      if (F) { const mine = F.parts.find((x) => x.q.id === p.id).m; mine.fam = F; mine.nc = F.nc; return mine; }
      const m = buildMeal(p, i, t, E.target, sw[i]); m.famFail = true; return m;
    }
    return buildMeal(p, i, t, E.target, sw[i]);
  });
  return { E, meals, d };
}

/* ---------- zaslon ---------- */
S.fT = Date.now(); S.fShop = 3; S.fShopFam = true;
function goFoodSet() { showView('settings'); setTimeout(() => { const e = $('setFood'); if (e) e.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, 50); }
function renderFood() {
  const p = prof(), st = fstore(p.id);
  $('fdTitle').textContent = 'Prehrana · ' + p.name;
  if (!nutReady(p)) { $('foodBody').innerHTML = `<section class="card" style="max-width:760px"><h2>Najprej vpiši svoje podatke</h2><div class="sub">Za izračun energije potrebujem spol in višino kolesarja ${esc(p.name)}. Vpišeš ju v Nastavitvah, kjer so zdaj vsi podatki o kolesarju: osnovni podatki, prehrana in zdravje.</div><button class="btn primary big" id="fdGoSet">Odpri nastavitve</button></section>`; $('fdGoSet').addEventListener('click', goFoodSet); return; }
  nutAdapt(p, st);
  const t = S.fT, P = dayPlan(p, t, st), E = P.E, today = dayKey(Date.now()), isT = dayKey(t) === today, fut = dayKey(t) >= today, logOn = !!(p.nut || {}).log;
  const wk = ['ned', 'pon', 'tor', 'sre', 'čet', 'pet', 'sob'], dl = isT ? 'Danes' : dayKey(t) === dayKey(Date.now() + DAY) ? 'Jutri' : dayKey(t) === dayKey(Date.now() - DAY) ? 'Včeraj' : '';
  // teden
  const w0 = weekStart(t), days = []; for (let i = 0; i < 7; i++) days.push(addDays(w0, i));
  const strip = days.map((dt) => { const e = energy(p, dt, st), r = ridesOn(p, dt).length, on = dayKey(dt) === dayKey(t); return `<button class="fdday${on ? ' on' : ''}${dayKey(dt) === today ? ' today' : ''}" data-t="${dt}"><small>${wk[new Date(dt).getDay()]} ${dShort(dt)}</small><b>${thou(e.target)}</b><em>${r ? '🚴 ' + thou(e.rideK) : e.pl.k ? 'načrt ' + thou(e.pl.k) : 'kcal'}</em></button>`; }).join('');
  const eaten = logOn ? P.meals.reduce((u, m) => u + (m.none ? 0 : m.kcal * ((P.d.e || {})[m.slot] || 0)), 0) + (P.d.x || []).reduce((u, x) => u + x.k, 0) : 0;
  const n = p.nut || {};
  const loseInfo = E.lose ? (() => { const left = p.kg - n.target, wks = left / (n.pace || 0.5); return `<div class="note" style="flex-direction:column;gap:4px;align-items:stretch"><span>Hujšanje: <b>${fmt(p.kg, 1)} kg → ${fmt(n.target, 1)} kg</b>, še ${fmt(left, 1)} kg. Pri ${fmt(n.pace || 0.5, 2)} kg na teden približno ${Math.ceil(wks)} ${Math.ceil(wks) === 1 ? 'teden' : Math.ceil(wks) === 2 ? 'tedna' : Math.ceil(wks) < 5 ? 'tedne' : 'tednov'} (okoli ${dLong(Date.now() + wks * 7 * DAY)}).</span>${st.msg && Date.now() - (st.msgT || 0) < 10 * DAY ? `<span style="color:#ffd77a">${esc(st.msg)}</span>` : '<span class="sub" style="font-size:12px">Teža, ki jo vpišeš v Statistiki (Napredek), sproti preverja, ali hujšaš po načrtu; program enkrat na teden sam popravi količine.</span>'}</div>`; })() : n.goal === 'lose' && !E.minor && n.target && n.target >= p.kg ? `<div class="note" style="color:#3ddc84">Ciljna teža ${fmt(n.target, 1)} kg je dosežena! V nastavitvah prehrane lahko zdaj izbereš »Ohranjam težo«.</div>` : '';
  const bar = (() => { const tot = E.base + E.ex; const seg = (v, c, l) => v > 0 ? `<div style="width:${(v / tot * 100).toFixed(1)}%;background:${c}" title="${l}"></div>` : ''; return `<div class="hbar" style="height:14px">${seg(E.base, '#59636e', 'osnovna poraba')}${seg(E.ex, '#3ddc84', 'vadba')}</div>`; })();
  $('foodBody').innerHTML = `
  <div class="row between" style="flex-wrap:wrap;gap:10px">
    <div class="row" style="gap:8px"><button class="calnav" id="fdP" aria-label="Prejšnji dan">‹</button><h2 style="font:700 26px var(--num);min-width:230px;text-align:center">${dl ? dl + ', ' : ''}${wk[new Date(t).getDay()]} ${dShort(t)}</h2><button class="calnav" id="fdN" aria-label="Naslednji dan">›</button>${isT ? '' : '<button class="btn" id="fdToday" style="height:36px">Danes</button>'}</div>
    <button class="btn" id="fdSetB">Nastavitve prehrane</button>
  </div>
  <div class="fdweek">${strip}</div>
  <div class="sgrid">
    <section class="card s2">
      <div class="row between" style="flex-wrap:wrap;align-items:flex-start;gap:12px">
        <div><small class="sub" style="font-size:12px;letter-spacing:.03em">ENERGIJA ZA TA DAN</small><div class="row" style="align-items:baseline;gap:10px"><span style="font:700 54px/1 var(--num);color:var(--acc)">${thou(E.target)}</span><span class="sub">kcal</span></div></div>
        <div class="kv3"><div><small>Beljakovine</small><b style="font-size:26px">${Math.round(E.prot)} g</b><em>${fmt(E.prot / p.kg, 1)} g/kg</em></div><div><small>Ogljikovi hidrati</small><b style="font-size:26px">${Math.round(E.carb)} g</b><em>${fmt(E.carb / p.kg, 1)} g/kg</em></div><div><small>Maščobe</small><b style="font-size:26px">${Math.round(E.fat)} g</b><em>28 % energije</em></div></div>
      </div>
      ${bar}
      <div class="sub" style="font-size:13px">Osnovna poraba ${thou(E.base)}${E.ex ? ' + vadba ' + thou(E.ex) : ''}${E.def ? ' − hujšanje ' + thou(E.def) : ''}${E.adj ? ' ' + (E.adj > 0 ? '+' : '−') + ' popravek ' + thou(Math.abs(E.adj)) : ''} = <b style="color:var(--ink)">${thou(E.target)} kcal</b>${E.floored ? ' (ne manj kot varna spodnja meja ' + thou(E.floor) + ' kcal)' : ''}.</div>
      ${E.rides.length ? `<div class="note">🚴 Odpeljano: ${E.rides.map((x) => esc(x.routeName || 'vožnja') + ' · ' + thou(x.kj || 0) + ' kcal').join(', ')}</div>` : ''}
      ${fut ? `<div class="row" style="flex-wrap:wrap;gap:8px"><span class="sub" style="font-size:13px">${E.rides.length ? 'Bom še vozil:' : 'Vadba ta dan:'}</span><div class="seg" id="fdPlan">${[['', 'Brez'], ['reco', 'Priporočena vadba'], ['h1', '1 h lahko'], ['h2', '2 h']].map(([v, l]) => `<button data-v="${v}" class="${(P.d.plan || '') === v ? 'on' : ''}">${l}</button>`).join('')}</div>${E.pl.k ? `<span class="sub" style="font-size:13px">${esc(E.pl.lab)} · ~${thou(E.pl.k)} kcal</span>` : ''}</div>` : ''}
      ${logOn ? `<div><div class="row between sub" style="font-size:13px"><span>Pojedeno <b style="color:var(--ink)">${thou(eaten)}</b> od ${thou(E.target)} kcal</span><span>${eaten <= E.target ? 'ostane ' + thou(E.target - eaten) : 'čez za ' + thou(eaten - E.target)} kcal</span></div><div class="wobar fdbar"><i style="width:${Math.min(100, eaten / E.target * 100).toFixed(1)}%;${eaten > E.target * 1.05 ? 'background:#ff9d3d!important' : ''}"></i></div></div>` : ''}
      ${loseInfo}
      ${E.preg ? '<div class="note">Nosečnost ali dojenje: +300 kcal, brez hujšanja.</div>' : ''}${needPlan(p) ? '<div class="note" style="color:#ffb27a">Za tvoje zdravstveno stanje je potreben osebni načrt zdravnika ali dietetika. Jedilnik je splošen predlog, hujšanje je izklopljeno.</div>' : ''}
      ${E.minor ? '<div class="note">Za otroke in mladostnike program ne predlaga hujšanja, samo uravnoteženo prehrano za rast in šport. Količine so ocena; lačen otrok naj poje več.</div>' : ''}
    </section>
    <section class="card"><h2>Nasveti za ta dan</h2>${foodTips(p, E)}</section>
  </div>
  <div class="fdmeals">${P.meals.map((m) => mealCard(m, P.d, logOn)).join('')}</div>
  ${logOn ? `<section class="card"><h2>Druga hrana ta dan</h2><div id="fdX">${(P.d.x || []).map((x, i) => `<div class="note" style="justify-content:space-between"><span>${esc(x.n)}</span><span class="row" style="gap:10px"><b>${thou(x.k)} kcal</b><button class="btn" data-xdel="${i}" style="height:30px">Odstrani</button></span></div>`).join('') || '<div class="sub" style="font-size:13px">Če poješ kaj, česar ni v načrtu, to vpiši tukaj.</div>'}</div>
    <div class="row" style="flex-wrap:wrap;gap:8px"><span class="inp" style="flex:1;min-width:200px"><input id="fxN" placeholder="npr. kos potice"></span><span class="inp" style="width:130px"><input id="fxK" inputmode="numeric" placeholder="300"><span>kcal</span></span><button class="btn" id="fxAdd">Dodaj</button><button class="btn" id="fxDb">Iz baze živil …</button></div></section>` : ''}
  <section class="card"><div class="row between" style="flex-wrap:wrap"><h2>Seznam za nakup</h2><div class="row" style="gap:8px;flex-wrap:wrap">${famPeople().length > 1 ? `<div class="seg" id="fdShopF"><button data-v="0" class="${S.fShopFam ? '' : 'on'}">Zame</button><button data-v="1" class="${S.fShopFam ? 'on' : ''}">Za družino</button></div>` : ''}<div class="seg" id="fdShopN">${[1, 3, 7].map((v) => `<button data-v="${v}" class="${S.fShop === v ? 'on' : ''}">${v === 1 ? 'Ta dan' : v + ' dni'}</button>`).join('')}</div><button class="btn" id="fdCopy">Kopiraj</button></div></div><div id="fdShop">${shopList(p, st)}</div></section>
  ${ownDbCard()}
  <div class="sub" style="font-size:12px;line-height:1.5">Jedilnik sledi Slovenskim smernicam za prehrano 2025 (Krožnik ravnovesja) in priporočilom NIJZ: 3–5 obrokov na dan, polovica krožnika zelenjava, četrtina beljakovinsko živilo, četrtina škrobno živilo, domača in sezonska živila. Energijske vrednosti so ocena iz preglednic sestave živil. To ni zdravniški nasvet: pri boleznih, nosečnosti ali večjem hujšanju se posvetuj z zdravnikom ali dietetikom.</div>`;
  // dogodki
  $('fdP').addEventListener('click', () => { S.fT = addDays(S.fT, -1); renderFood(); });
  $('fdN').addEventListener('click', () => { S.fT = addDays(S.fT, 1); renderFood(); });
  if ($('fdToday')) $('fdToday').addEventListener('click', () => { S.fT = Date.now(); renderFood(); });
  $('fdSetB').addEventListener('click', goFoodSet);
  $('foodBody').querySelectorAll('.fdday').forEach((b) => b.addEventListener('click', () => { S.fT = +b.dataset.t; renderFood(); }));
  if ($('fdPlan')) $('fdPlan').addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; const d = fday(st, t); d.plan = b.dataset.v || undefined; saveF(p.id, st); renderFood(); });
  $('foodBody').querySelectorAll('[data-swap]').forEach((b) => b.addEventListener('click', () => {
    const sl = b.dataset.swap, m = P.meals.find((x) => x.slot === +sl);
    if (m.fam) { const fs = famStore(), k = dkey(t); fs.sw[k] = fs.sw[k] || {}; fs.sw[k][sl] = (fs.sw[k][sl] || 0) + 1; saveFam(fs); }
    else { const d = fday(st, t); d.sw = d.sw || {}; d.sw[sl] = (d.sw[sl] || 0) + 1; saveF(p.id, st); }
    renderFood(); }));
  $('foodBody').querySelectorAll('[data-fm]').forEach((b) => b.addEventListener('click', () => {
    const sl = +b.dataset.fm, id = b.dataset.pid, fs = famStore(); fs.slots = fs.slots || {};
    let cur = famMembers(sl, fs).map((q) => q.id); if (!cur.includes(p.id)) cur = [p.id]; const nx = cur.includes(id) ? cur.filter((x) => x !== id) : cur.concat(id);
    fs.slots[sl] = nx; saveFam(fs); renderFood(); }));
  $('foodBody').querySelectorAll('[data-fmall]').forEach((b) => b.addEventListener('click', () => {
    const sl = +b.dataset.fmall, fs = famStore(); fs.slots = fs.slots || {}; fs.slots[sl] = b.dataset.v === '1' ? famPeople().map((q) => q.id) : [p.id]; saveFam(fs); renderFood(); }));
  $('foodBody').querySelectorAll('[data-eatall]').forEach((b) => b.addEventListener('click', () => {
    const sl = +b.dataset.eatall, m = P.meals.find((x) => x.slot === sl); if (!m.fam) return;
    for (const x of m.fam.parts) { const s2 = x.q.id === p.id ? st : fstore(x.q.id), d2 = fday(s2, t); d2.e = d2.e || {}; d2.e[sl] = 1; saveF(x.q.id, s2); }
    toast('Vpisano za ' + m.fam.parts.map((x) => x.q.name).join(', ') + '.'); renderFood(); }));
  $('foodBody').querySelectorAll('[data-eat]').forEach((el) => el.addEventListener('change', () => { const d = fday(st, t); d.e = d.e || {}; const v = +el.value; if (v) d.e[el.dataset.eat] = v; else delete d.e[el.dataset.eat]; saveF(p.id, st); renderFood(); }));
  $('foodBody').querySelectorAll('[data-xdel]').forEach((b) => b.addEventListener('click', () => { const d = fday(st, t); d.x.splice(+b.dataset.xdel, 1); saveF(p.id, st); renderFood(); }));
  if ($('fxAdd')) $('fxAdd').addEventListener('click', () => { const nm = $('fxN').value.trim(), k = Math.round(num($('fxK').value, 1, 5000, NaN)); if (!nm || !isFinite(k)) { toast('Vpiši, kaj si pojedel, in približno koliko kcal.'); return; } const d = fday(st, t); d.x = d.x || []; d.x.push({ n: nm, k }); saveF(p.id, st); renderFood(); });
  if ($('fdShopF')) $('fdShopF').addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; S.fShopFam = b.dataset.v === '1'; renderFood(); });
  $('foodBody').querySelectorAll('[data-own]').forEach((b) => b.addEventListener('click', () => {
    const sl = +b.dataset.own, m = P.meals.find((x) => x.slot === sl), F = m.fam, fo = famOwn(famStore(), t, sl), mine = ((P.d.own || {})[sl]);
    const src = mine || (m.own === 'fam' ? fo : null);
    openOwn({ mode: 'slot', slot: sl, t, tgt: Math.round(E.target * slotShare(p, sl)), isFam: !!F || (!!fo && !mine), fam: !mine && !!fo, famNames: F ? F.parts.map((x) => x.q.name).join(', ') : '',
      rows: src ? src.ing.map((r) => r.slice()) : m.ing.map((q) => [q.k, q.g]), name: src ? src.n : m.dish, prep: src ? src.prep || '' : m.prep || '' }); }));
  $('foodBody').querySelectorAll('[data-ownrm]').forEach((b) => b.addEventListener('click', () => {
    const sl = +b.dataset.ownrm, d = fday(st, t);
    if (d.own && d.own[sl]) { delete d.own[sl]; saveF(p.id, st); } else { const fs = famStore(), k = dkey(t); if (fs.own && fs.own[k]) { delete fs.own[k][sl]; saveFam(fs); } }
    renderFood(); }));
  if ($('fxDb')) $('fxDb').addEventListener('click', () => openOwn({ mode: 'extra', t }));
  ownDbBind();
  $('fdShopN').addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; S.fShop = +b.dataset.v; renderFood(); });
  $('fdCopy').addEventListener('click', async () => { const txt = [...$('fdShop').querySelectorAll('[data-line]')].map((el) => el.dataset.line).join('\n'); try { await navigator.clipboard.writeText(txt); toast('Seznam je kopiran. Prilepi ga npr. v sporočilo ali beležko.'); } catch (e) { toast('Kopiranje ni uspelo.'); } });
}
const zlice = (g) => { const z = Math.max(0.5, Math.round(g / 10 * 2) / 2); return (z === 0.5 ? '½' : fmt(z, z % 1 ? 1 : 0)) + ' ' + (z <= 1 ? 'žlica' : z === 2 ? 'žlici' : z < 5 ? 'žlice' : 'žlic'); };
function mealCard(m, d, logOn) {
  if (m.none) return `<section class="card fdmeal"><small class="sub">${m.name}</small>${empty('Za izbrane omejitve ni primerne jedi. Spremeni nastavitve prehrane.')}</section>`;
  const e = (d.e || {})[m.slot] || 0, ppl = famPeople(), me = prof(), F = m.fam;
  const qty = (k, g) => k === 'jajce' ? Math.round(g / 55) + ' ' + (Math.round(g / 55) === 1 ? 'jajce' : Math.round(g / 55) === 2 ? 'jajci' : 'jajca') : k === 'olje' ? zlice(g) : g >= 1000 ? fmt(g / 1000, 2) + ' kg' : g + ' g';
  const memIds = F ? F.parts.map((x) => x.q.id) : famMembers(m.slot).map((q) => q.id);
  const famRow = ppl.length > 1 ? `<div class="fdfam"><span class="sub" style="font-size:12px">Jemo skupaj:</span>${ppl.map((q) => `<button class="chip${(F ? memIds.includes(q.id) : q.id === me.id) ? ' on' : ''}" data-fm="${m.slot}" data-pid="${q.id}">${esc(q.name)}</button>`).join('')}${F ? `<button class="chip" data-fmall="${m.slot}" data-v="0" title="Samo zame">Samo jaz</button>` : `<button class="chip" data-fmall="${m.slot}" data-v="1">Vsi</button>`}</div>` : '';
  const famBox = F ? `<div class="fdfambox"><b style="font-size:14px">Za kuhanje skupaj · ${F.parts.length} ${F.parts.length === 2 ? 'osebi' : F.parts.length < 5 ? 'osebe' : 'oseb'}</b>
      <ul class="fding">${Object.entries(F.tot).map(([k, g]) => `<li><span>${esc(FOODS[k][0])}</span><b>${qty(k, g)}</b></li>`).join('')}</ul>
      <div class="sub" style="font-size:12px;line-height:1.5">Razdeli: ${F.parts.map((x) => `${esc(x.q.name)} ${Math.round(x.m.kcal / F.parts.reduce((u, y) => u + y.m.kcal, 0) * 100)} % (${thou(x.m.kcal)} kcal)`).join(' · ')}</div></div>` : '';
  return `<section class="card fdmeal${e ? ' eaten' : ''}${F ? ' fam' : ''}">
    <div class="row between"><small class="sub" style="font-size:12px;letter-spacing:.03em">${m.name.toUpperCase()} · ${m.slot === 7 ? 'kadarkoli čez dan' : m.time}</small><b style="color:var(--acc)">${thou(m.kcal)} kcal</b></div>
    <div style="font:700 21px/1.15 var(--num)">${esc(m.dish)}${m.own ? ` <span class="owbadge">${m.own === 'fam' ? 'naš obrok' : 'moj obrok'}</span>` : ''}</div>
    ${(() => { const w = F && F.own ? F.parts.filter((x) => x.m.warn && x.m.warn.length).map((x) => esc(x.q.name) + ': ' + x.m.warn.map(esc).join(', ')) : m.warn && m.warn.length ? ['zate: ' + m.warn.map(esc).join(', ')] : []; return w.length ? `<div class="note" style="font-size:12px;color:#ffb27a">Pozor, ne ustreza omejitvam ali zdravju (${w.join('; ')}).</div>` : ''; })()}
    ${famRow}${m.famFail ? '<div class="note" style="font-size:12px">Skupne jedi, ki bi ustrezala omejitvam vseh izbranih, ta dan ni. Prikazan je tvoj obrok.</div>' : ''}
    ${F ? `<small class="sub" style="font-size:12px">Tvoj delež</small>` : ''}<ul class="fding">${m.ing.map((q) => `<li><span>${esc(FOODS[q.k][0])}</span><b>${qty(q.k, q.g)}</b></li>`).join('')}</ul>
    <div class="sub" style="font-size:12px">B ${Math.round(m.prot)} g · OH ${Math.round(m.carb)} g · M ${Math.round(m.fat)} g</div>
    ${famBox}
    ${m.prep ? `<details><summary style="cursor:pointer;font-size:13px;color:var(--mute)">Priprava</summary><div style="font-size:14px;margin-top:6px;line-height:1.45">${esc(m.prep)}</div></details>` : ''}
    <div class="row" style="gap:8px;margin-top:auto;flex-wrap:wrap">${m.nc > 1 ? `<button class="btn" data-swap="${m.slot}" style="height:36px">${F ? 'Zamenjaj jed za vse' : 'Zamenjaj jed'}</button>` : ''}<button class="btn" data-own="${m.slot}" style="height:36px">${m.own ? 'Uredi svoj obrok' : 'Vnesi svoj obrok'}</button>${m.own ? `<button class="btn" data-ownrm="${m.slot}" style="height:36px">Nazaj na predlog</button>` : ''}${F && logOn ? `<button class="btn" data-eatall="${m.slot}" style="height:36px">Pojedli smo vsi</button>` : ''}${logOn ? `<select class="inp" data-eat="${m.slot}" style="height:36px;color:var(--ink);flex:1;min-width:140px" aria-label="Koliko si pojedel"><option value="0"${!e ? ' selected' : ''}>Še ne</option>${[[0.5, 'Pojedel ½'], [0.75, 'Pojedel ¾'], [1, 'Pojedel ✓'], [1.25, 'Pojedel več (1¼)'], [1.5, 'Pojedel 1½']].map(([v, l]) => `<option value="${v}"${e === v ? ' selected' : ''}>${l}</option>`).join('')}</select>` : ''}</div>
  </section>`;
}
function foodTips(p, E) {
  const tips = [];
  const longRide = E.rides.some((x) => x.time > 5400) || E.pl.k > 1000;
  if (E.ex > 0) {
    tips.push('Pred vožnjo lažji obrok 1–2 uri prej (npr. kosmiči, kruh, banana), da vadiš spočit in sit, a ne prenapolnjen.');
    tips.push('Po vožnji v 1–2 urah obrok z ogljikovimi hidrati in beljakovinami (npr. kosilo ali jogurt s kosmiči) za hitrejšo regeneracijo.');
    if (longRide) tips.push('Pri vožnji, daljši od 90 minut, med vožnjo poješ 30–60 g ogljikovih hidratov na uro: banana, suho sadje, kos kruha z medom.');
    tips.push('Na trenažerju se močno potiš: pij med vožnjo, približno 0,5–0,75 l na uro.');
  } else tips.push('Dan brez vadbe: obroki so manjši, več zelenjave. To je del regeneracije.');
  if (E.lose) tips.push('Pri hujšanju ne izpuščaj obrokov in beljakovin: ohranjajo mišice in sitost. Na dneve trdih treningov je primanjkljaj manjši, da imaš dovolj moči.');
  for (const x of healthTips(p)) tips.push(x);
  tips.push('Polovico krožnika naj bo zelenjava, četrtina beljakovinsko in četrtina škrobno živilo. Za žejo voda ali nesladkan čaj.');
  return '<ul class="fdtips">' + tips.map((x) => '<li>' + esc(x) + '</li>').join('') + '</ul>';
}
function shopList(p, st) {
  const agg = {}, who = S.fShopFam && famPeople().length > 1 ? famPeople() : [p];
  for (const q of who) { const s2 = q.id === p.id ? st : fstore(q.id); for (let i = 0; i < S.fShop; i++) { const dt = addDays(S.fT, i); for (const m of dayPlan(q, dt, s2).meals) if (!m.none) for (const g of m.ing) agg[g.k] = (agg[g.k] || 0) + g.g; } }
  const by = {}; for (const [k, g] of Object.entries(agg)) { const c = FOODS[k][5]; (by[c] = by[c] || []).push([k, g]); }
  const fmtQ = (k, g) => k === 'jajce' ? Math.ceil(g / 55) + ' kos' : k === 'olje' ? zlice(Math.ceil(g / 10) * 10) : g >= 1000 ? fmt(Math.ceil(g / 100) / 10, 1) + ' kg' : Math.ceil(g / 10) * 10 + ' g';
  return `<div class="fdshop">${Object.keys(FCAT).filter((c) => by[c]).map((c) => `<div><b style="font-size:14px">${FCAT[c]}</b>${by[c].sort((a, b) => FOODS[a[0]][0].localeCompare(FOODS[b[0]][0], 'sl')).map(([k, g]) => `<label class="row" style="gap:8px;font-size:14px" data-line="${esc(FOODS[k][0] + ' – ' + fmtQ(k, g))}"><input type="checkbox" style="width:18px;height:18px;accent-color:var(--acc)"> <span style="flex:1">${esc(FOODS[k][0])}</span><span class="sub">${fmtQ(k, g)}</span></label>`).join('')}</div>`).join('')}</div>
    <div class="sub" style="font-size:12px">Količine so seštete za ${who.length > 1 ? 'vso družino (' + who.map((q) => esc(q.name)).join(', ') + '), ' : ''}${S.fShop === 1 ? 'izbrani dan' : S.fShop + ' dni od izbranega dne'}, surovo oz. suho. Začimbe, sol, kis in limona niso všteti.</div>`;
}
function renderFoodSetCard() {
  const p = prof(), st = fstore(p.id), el = $('setFood'); if (!el) return;
  const n = p.nut || {}, d = p.diet || {}, minor = isMinor(p), blocked = loseBlocked(p);
  el.innerHTML = `<div class="row between" style="flex-wrap:wrap"><h2>Prehrana</h2><span class="sub" style="font-size:13px">${nutReady(p) ? 'za zavihek Prehrana' : '<span style="color:#ffd77a">zgoraj vpiši spol in višino</span>'}</span></div>
    <div class="fields" style="grid-template-columns:2fr 1fr 1fr 1.4fr">
      <label class="field">Dnevna aktivnost brez kolesarjenja<select id="nsPal" class="inp" style="height:44px;color:var(--ink)">${PAL.map(([v, l]) => `<option value="${v}"${(p.pal || 1.4) === v ? ' selected' : ''}>${l}</option>`).join('')}</select></label>
      <label class="field">Cilj<select id="nsGoal" class="inp" style="height:44px;color:var(--ink)"><option value="keep">Ohranjam težo</option>${minor || blocked ? '' : `<option value="lose"${n.goal === 'lose' ? ' selected' : ''}>Hujšam</option>`}</select></label>
      <label class="field nsL">Ciljna teža<span class="inp"><input id="nsTarget" inputmode="decimal" value="${n.target ? fmt(n.target, 1) : ''}" placeholder="${fmt(Math.max(40, p.kg - 5), 0)}"><span>kg</span></span></label>
      <label class="field nsL">Tempo<select id="nsPace" class="inp" style="height:44px;color:var(--ink)">${[[0.25, '0,25 kg na teden'], [0.5, '0,5 kg na teden (priporočeno)'], [0.75, '0,75 kg na teden']].map(([v, l]) => `<option value="${v}"${(n.pace || 0.5) === v ? ' selected' : ''}>${l}</option>`).join('')}</select></label>
    </div>
    ${minor ? '<div class="note">Kolesar je mlajši od 18 let, zato program hujšanja ne ponuja.</div>' : blocked ? '<div class="note" style="color:#ffb27a">Hujšanje je izklopljeno zaradi zdravstvenega stanja (glej Zdravje spodaj).</div>' : ''}
    <div><div style="font-weight:600;margin-bottom:6px">Prehranske omejitve</div><div class="fdchk">${DIETS.map(([k, l]) => `<label class="hchk"><input type="checkbox" data-diet="${k}" ${d[k] ? 'checked' : ''}><span style="font-size:14px">${l}</span></label>`).join('')}</div></div>
    <label class="field">Česa ne maraš (ločeno z vejico)<span class="inp"><input id="nsDis" value="${esc(d.dislike || '')}" placeholder="npr. jota, gobe, skuša"></span></label>
    <div><div class="row between" style="flex-wrap:wrap;gap:8px;margin-bottom:6px"><span style="font-weight:600">Obroki v dnevu</span><div class="seg" id="nsSlotP">${[3, 5, 6].map((k) => `<button data-v="${k}">${k} obroki</button>`).join('').replace('5 obroki', '5 obrokov').replace('6 obroki', '6 obrokov')}</div></div>
      <div class="fdchk" id="nsSlots">${SLOT_ORDER.map((i) => `<label class="hchk"><input type="checkbox" data-slot="${i}" ${mealSlots(p).includes(i) ? 'checked' : ''}><span style="font-size:14px">${SLOTS[i][0]} <span class="sub">${SLOTS[i][3]}</span></span></label>`).join('')}</div>
      <div class="sub" id="nsSlotN" style="font-size:12px;margin-top:4px"></div></div>
    <label class="htog"><span><span style="font-size:15px">Beleži, kaj pojem</span><small>pri vsakem obroku označiš, koliko si pojedel, in lahko dodaš drugo hrano</small></span><input type="checkbox" id="nsLog" ${n.log ? 'checked' : ''}></label>
    <div class="row" style="justify-content:flex-end"><button class="btn primary" id="nsSave">Shrani prehrano</button></div>`;
  const upd = () => { const lose = $('nsGoal').value === 'lose'; el.querySelectorAll('.nsL').forEach((x) => { x.style.opacity = lose ? 1 : 0.4; x.querySelector('input,select').disabled = !lose; }); };
  $('nsGoal').addEventListener('change', upd); upd();
  const slotSel = () => [...el.querySelectorAll('[data-slot]')].filter((x) => x.checked).map((x) => +x.dataset.slot);
  const slotUpd = () => { const s = slotSel(), tot = s.reduce((u, i) => u + SLOTS[i][2], 0);
    el.querySelectorAll('#nsSlotP button').forEach((b) => b.classList.toggle('on', SLOT_PRESET[b.dataset.v].length === s.length && SLOT_PRESET[b.dataset.v].every((i) => s.includes(i))));
    $('nsSlotN').innerHTML = s.length < 2 ? '<span style="color:#ffb27a">Izberi vsaj 2 obroka.</span>' : 'Razdelitev energije: ' + SLOT_ORDER.filter((i) => s.includes(i)).map((i) => SLOTS[i][0].toLowerCase() + ' ' + Math.round(SLOTS[i][2] / tot * 100) + ' %').join(', ') + (s.some((i) => SLOTS[i][1] !== 1) ? '' : '. <span style="color:#ffb27a">Dodaj vsaj en glavni obrok.</span>'); };
  el.querySelectorAll('[data-slot]').forEach((x) => x.addEventListener('change', slotUpd));
  $('nsSlotP').addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; const s = SLOT_PRESET[b.dataset.v]; el.querySelectorAll('[data-slot]').forEach((x) => { x.checked = s.includes(+x.dataset.slot); }); slotUpd(); });
  slotUpd();
  $('nsSave').addEventListener('click', () => {
    const goal = $('nsGoal').value, target = num($('nsTarget').value, 35, 200, NaN);
    if (goal === 'lose' && (!isFinite(target) || target >= p.kg)) { toast('Ciljna teža mora biti nižja od sedanje (' + fmt(p.kg, 1) + ' kg).'); return; }
    if (goal === 'lose' && p.cm && target / ((p.cm / 100) ** 2) < 18.5) { toast('Ta ciljna teža bi bila pod zdravo mejo (ITM 18,5). Izberi višjo.', 6000); return; }
    const sl = slotSel(); if (sl.length < 2 || !sl.some((i) => SLOTS[i][1] !== 1)) { toast('Izberi vsaj 2 obroka, od tega vsaj en glavni (zajtrk, malica, kosilo ali večerja).', 6000); return; }
    const old = p.nut || {};
    p.pal = +$('nsPal').value;
    p.diet = { dislike: $('nsDis').value.trim() }; el.querySelectorAll('[data-diet]').forEach((x) => { if (x.checked) p.diet[x.dataset.diet] = true; });
    p.nut = { goal, target: goal === 'lose' ? Math.round(target * 10) / 10 : null, pace: +$('nsPace').value, log: $('nsLog').checked, slots: sl.length === 5 && SLOT_PRESET[5].every((i) => sl.includes(i)) ? undefined : SLOT_ORDER.filter((i) => sl.includes(i)), start: goal === 'lose' && (old.goal !== 'lose' || old.target !== target) ? Date.now() : old.start };
    if (goal === 'lose' && old.goal !== 'lose') { st.adj = 0; st.adjT = Date.now(); st.msg = null; saveF(p.id, st); }
    saveProfiles(); renderFoodSetCard(); if (typeof renderHealthSet === 'function') renderHealthSet(); toast('Prehrana shranjena.');
  });
}
