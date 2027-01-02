/* ================= PREHRANA: lastni obroki, moje jedi, moja živila (skupno za družino, na NAS-u) ================= */
const DBK = 'food.db';
const TAGL = [['m', 'meso'], ['p', 'svinjina'], ['f', 'ribe'], ['d', 'mleko, laktoza'], ['g', 'gluten'], ['e', 'jajca'], ['n', 'oreščki']];
const RTYPE = [['0', 'Zajtrk ali malica'], ['1', 'Prigrizek'], ['2', 'Kosilo'], ['3', 'Večerja'], ['23', 'Kosilo ali večerja']];
function foodDb() { const s = LS.get(DBK, null) || {}; s.foods = s.foods || {}; s.recipes = s.recipes || []; return s; }
function saveDb(s) { LS.set(DBK, s); rPut('kv/' + DBK, s, { ls: DBK }); applyDb(); }
function applyDb() {
  const db = foodDb();
  for (const [k, v] of Object.entries(db.foods)) FOODS[k] = v;
  for (let i = MEALS.length - 1; i >= 0; i--) if (MEALS[i][4] && MEALS[i][4].own) MEALS.splice(i, 1);
  for (const r of db.recipes) if (r.auto && !r.del) for (const ty of String(r.type).split('')) MEALS.push([r.name, +ty, r.ing, r.prep || '', { own: r.id, from: r.from || 0 }]);
}
applyDb();
const ownDayOk = (x, t) => !(x[4] && x[4].from && dayKey(t) < x[4].from); // nova jed pride v jedilnik šele od jutri, da se današnji ne premeša
const foodName = (k) => FOODS[k] ? FOODS[k][0] + (k.startsWith('u_') ? ' (moje)' : '') : k;
function ingSum(rows) { let kc = 0, pr = 0, cb = 0, ft = 0; for (const [k, g] of rows) { if (!FOODS[k]) continue; const m = macro(k, g); kc += m[0]; pr += m[1]; cb += m[2]; ft += m[3]; } return { kc, pr, cb, ft }; }
function ownMeal(p, slot, t, o, f, kind) {
  const ing = []; for (const [k, g] of o.ing) if (FOODS[k]) ing.push({ k, g: f === 1 ? g : roundG(k, g * f), veg: FOODS[k][5] === 'zel' || FOODS[k][5] === 'sadje' });
  const s = ingSum(ing.map((q) => [q.k, q.g]));
  const bad = allowedTags(p), dis = dislikes(p), hx = healthFoodEx(p, t), warn = ing.filter((q) => !foodOk(q.k, bad, dis) || hx.includes(q.k)).map((q) => FOODS[q.k][0]);
  return { slot, name: SLOTS[slot][0], time: SLOTS[slot][3], dish: o.n, prep: o.prep || '', ing, kcal: s.kc, prot: s.pr, carb: s.cb, fat: s.ft, nc: 0, own: kind, warn };
}
const famOwn = (fs, t, slot) => ((fs.own || {})[dkey(t)] || {})[slot];
const hasMyOwn = (q, t, slot) => !!(((fstore(q.id).days[dkey(t)] || {}).own || {})[slot]);

/* ---------- okno za vnos ---------- */
S.own = null;
function openOwn(o) { S.own = Object.assign({ rows: [], name: '', prep: '', type: '2', save: false, auto: false, fam: false }, o); renderOwn(); if (!$('ownDlg').open) $('ownDlg').showModal(); }
function ownSync() { const O = S.own, b = $('ownBody'); if (!O || !b) return; const v = (id) => b.querySelector('#' + id);
  if (v('owName')) O.name = v('owName').value; if (v('owPrep')) O.prep = v('owPrep').value; if (v('owType')) O.type = v('owType').value;
  if (v('owSave')) O.save = v('owSave').checked; if (v('owAuto')) O.auto = v('owAuto').checked; if (v('owFam')) O.fam = v('owFam').checked;
  b.querySelectorAll('[data-owg]').forEach((x) => { const i = +x.dataset.owg, g = num(x.value, 1, 5000, NaN); if (isFinite(g) && O.rows[i]) O.rows[i][1] = Math.round(g); }); }
function foodOpts() { return Object.keys(FOODS).filter((k) => !(foodDb().foods[k] || [])[8]).sort((a, b) => foodName(a).localeCompare(foodName(b), 'sl')).map((k) => `<option value="${esc(foodName(k))}">`).join(''); }
function keyByName(n) { n = n.trim().toLowerCase(); return Object.keys(FOODS).find((k) => foodName(k).toLowerCase() === n) || Object.keys(FOODS).find((k) => FOODS[k][0].toLowerCase() === n) || null; }
function renderOwn() {
  const O = S.own, p = prof(), db = foodDb(), b = $('ownBody');
  if (O.mode === 'food') return renderFoodForm();
  const sum = ingSum(O.rows), tgt = O.mode === 'slot' ? O.tgt : null;
  const title = O.mode === 'slot' ? 'Svoj obrok · ' + SLOTS[O.slot][0].toLowerCase() : O.mode === 'extra' ? 'Druga hrana' : O.edit ? 'Uredi jed' : 'Nova jed';
  const recOpts = O.mode === 'recipe' ? '' : `<label class="field">Začni iz jedi (neobvezno)<select id="owFrom" class="inp" style="height:44px;color:var(--ink)"><option value="">– izberi –</option>
      ${db.recipes.filter((r) => !r.del).length ? `<optgroup label="Moje jedi">${db.recipes.filter((r) => !r.del).map((r) => `<option value="o:${r.id}">${esc(r.name)}</option>`).join('')}</optgroup>` : ''}
      <optgroup label="Jedi iz programa">${MEALS.map((x, i) => [x, i]).filter(([x]) => !x[4]).sort((a, c) => a[0][0].localeCompare(c[0][0], 'sl')).map(([x, i]) => `<option value="m:${i}">${esc(x[0])}</option>`).join('')}</optgroup></select></label>`;
  b.innerHTML = `<h1 style="font-size:28px">${title}</h1>
    ${O.mode === 'slot' ? `<div class="sub">Vpiši, kaj boš jedel namesto predloga. Količine so za tvoj obrok. Predlog za ta obrok je približno <b style="color:var(--ink)">${thou(tgt)} kcal</b>.</div>` : O.mode === 'extra' ? '<div class="sub">Sestavi, kaj si pojedel, iz baze živil ali izberi jed. Energija se prišteje dnevu.</div>' : '<div class="sub">Količine vpiši za eno porcijo. Ko je jed v jedilniku, program količine prilagodi vsakemu kolesarju.</div>'}
    ${recOpts}
    <label class="field">Ime${O.mode === 'recipe' ? ' jedi' : ''}<span class="inp"><input id="owName" value="${esc(O.name)}" placeholder="${O.mode === 'recipe' ? 'npr. mamina jota' : 'npr. sendvič v službi'}"></span></label>
    <div style="display:flex;flex-direction:column;gap:4px">
      ${O.rows.map(([k, g], i) => { const m = macro(k, g); return `<div class="row owrow"><span style="flex:1">${esc(foodName(k))}</span><span class="inp" style="width:110px;height:36px"><input data-owg="${i}" inputmode="numeric" value="${g}"><span>g</span></span><span class="sub" style="width:76px;text-align:right">${thou(m[0])} kcal</span><button class="btn" data-owdel="${i}" style="height:32px;padding:0 10px" aria-label="Odstrani">✕</button></div>`; }).join('') || '<div class="sub" style="font-size:13px">Še ni sestavin. Dodaj jih spodaj.</div>'}
    </div>
    <div class="row" style="gap:8px;flex-wrap:wrap"><span class="inp" style="flex:1;min-width:200px"><input id="owFood" list="owList" placeholder="Išči živilo (npr. kruh, jogurt, gel)"></span><span class="inp" style="width:110px"><input id="owG" inputmode="numeric" placeholder="100"><span>g</span></span><button class="btn" id="owAdd">Dodaj</button>
      <datalist id="owList">${foodOpts()}</datalist></div>
    <div class="row between" style="flex-wrap:wrap;gap:6px"><button class="linkbtn" id="owNewFood">Živila ni na seznamu? Dodaj svoje živilo</button><span id="owSum" style="font-size:15px"><b>${thou(sum.kc)} kcal</b> <span class="sub">· B ${Math.round(sum.pr)} g · OH ${Math.round(sum.cb)} g · M ${Math.round(sum.ft)} g</span></span></div>
    ${O.mode === 'slot' && O.isFam ? `<label class="row" style="gap:10px;font-size:14px"><input type="checkbox" id="owFam" ${O.fam ? 'checked' : ''} style="width:20px;height:20px;accent-color:var(--acc)"> Velja za vse pri mizi (${esc(O.famNames)}); količine se prilagodijo vsakemu</label>` : ''}
    ${O.mode !== 'recipe' ? `<label class="row" style="gap:10px;font-size:14px"><input type="checkbox" id="owSave" ${O.save ? 'checked' : ''} style="width:20px;height:20px;accent-color:var(--acc)"> Shrani tudi med moje jedi</label>` : ''}
    <div id="owRec" class="${O.mode === 'recipe' || O.save ? '' : 'hidden'}" style="display:flex;flex-direction:column;gap:10px">
      <label class="field">Vrsta obroka<select id="owType" class="inp" style="height:44px;color:var(--ink)">${RTYPE.map(([v, l]) => `<option value="${v}"${String(O.type) === v ? ' selected' : ''}>${l}</option>`).join('')}</select></label>
      <label class="field">Priprava (neobvezno)<textarea id="owPrep" class="inp" rows="3" style="padding:8px 12px;color:var(--ink);font:inherit;resize:vertical">${esc(O.prep)}</textarea></label>
      <label class="row" style="gap:10px;font-size:14px"><input type="checkbox" id="owAuto" ${O.auto ? 'checked' : ''} style="width:20px;height:20px;accent-color:var(--acc)"> Predlagaj jo tudi v samodejnem jedilniku (od jutri naprej, upoštevajo se omejitve vsakega)</label>
    </div>
    <div class="row" style="justify-content:flex-end;gap:8px"><button class="btn" id="owNo">Prekliči</button><button class="btn primary" id="owGo">Shrani</button></div>`;
  const add = () => { ownSync(); const k = keyByName($('owFood').value), g = num($('owG').value || '100', 1, 5000, NaN); if (!k) { toast('Tega živila ni v bazi. Izberi s seznama ali ga dodaj kot svoje živilo.', 5000); return; } if (!isFinite(g)) { toast('Vpiši količino v gramih.'); return; } O.rows.push([k, Math.round(g)]); renderOwn(); setTimeout(() => $('owFood') && $('owFood').focus(), 0); };
  $('owAdd').addEventListener('click', add);
  $('owG').addEventListener('keydown', (e) => { if (e.key === 'Enter') add(); });
  $('owFood').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); $('owG').focus(); } });
  b.querySelectorAll('[data-owdel]').forEach((x) => x.addEventListener('click', () => { ownSync(); O.rows.splice(+x.dataset.owdel, 1); renderOwn(); }));
  b.querySelectorAll('[data-owg]').forEach((x) => x.addEventListener('input', () => { ownSync(); const s = ingSum(O.rows); $('owSum').innerHTML = `<b>${thou(s.kc)} kcal</b> <span class="sub">· B ${Math.round(s.pr)} g · OH ${Math.round(s.cb)} g · M ${Math.round(s.ft)} g</span>`; }));
  if ($('owSave')) $('owSave').addEventListener('change', () => $('owRec').classList.toggle('hidden', !$('owSave').checked));
  if ($('owFrom')) $('owFrom').addEventListener('change', () => { ownSync(); const v = $('owFrom').value; if (!v) return; ownLoad(v); renderOwn(); });
  $('owNewFood').addEventListener('click', () => { ownSync(); S.own.back = Object.assign({}, S.own); S.own.mode = 'food'; S.own.food = { name: $('owFood').value.trim() }; renderOwn(); });
  $('owNo').addEventListener('click', () => $('ownDlg').close());
  $('owGo').addEventListener('click', () => { ownSync(); ownSave(); });
}
function ownLoad(v) {
  const O = S.own, p = prof(), t = O.t || S.fT, m = new Date(t).getMonth() + 1; let name, ing, prep, type;
  if (v.startsWith('o:')) { const r = foodDb().recipes.find((x) => x.id === v.slice(2)); if (!r) return; name = r.name; ing = Object.entries(r.ing); prep = r.prep; type = r.type; }
  else { const x = MEALS[+v.slice(2)]; name = x[0]; prep = x[3]; type = String(x[1]); ing = [];
    for (const [k0, g] of Object.entries(x[2])) { const k = resolveIng(k0, m, dayNum(t), allowedTags(p), dislikes(p), healthFoodEx(p, t)); if (k) ing.push([k, g]); } }
  let f = 1; if (O.mode === 'slot' && O.tgt) { const kc = ingSum(ing).kc; if (kc > 0) f = clamp(O.tgt / kc, 0.3, 3); }
  O.rows = ing.map(([k, g]) => [k, f === 1 ? g : roundG(k, g * f)]); O.name = name; O.prep = prep || ''; O.type = type;
}
function ownSave() {
  const O = S.own, p = prof(), t = O.t || S.fT;
  if (!O.rows.length) { toast('Dodaj vsaj eno sestavino.'); return; }
  const name = O.name.trim() || (O.mode === 'extra' ? 'Druga hrana' : O.mode === 'slot' ? 'Moj obrok' : ''), sum = ingSum(O.rows);
  if (!name) { toast('Vpiši ime jedi.'); return; }
  if (O.mode === 'recipe' || O.save) {
    const db = foodDb(), ing = {}; for (const [k, g] of O.rows) ing[k] = (ing[k] || 0) + g;
    if (O.edit) { const r = db.recipes.find((x) => x.id === O.edit); Object.assign(r, { name, ing, prep: O.prep.trim(), type: O.type, auto: O.auto, from: O.auto && !r.auto ? dayKey(Date.now()) + DAY : r.from }); }
    else db.recipes.push({ id: 'r' + Date.now().toString(36), name, ing, prep: O.prep.trim(), type: O.type, auto: O.auto, from: dayKey(Date.now()) + DAY, by: p.id });
    saveDb(db);
  }
  if (O.mode === 'slot') {
    const o = { n: name, ing: O.rows.map((r) => r.slice()), prep: O.prep.trim() };
    if (O.isFam && O.fam) { const fs = famStore(), k = dkey(t); fs.own = fs.own || {}; fs.own[k] = fs.own[k] || {}; fs.own[k][O.slot] = Object.assign(o, { by: p.id, kc: Math.round(sum.kc) }); saveFam(fs); }
    else { const st = fstore(p.id), d = fday(st, t); d.own = d.own || {}; d.own[O.slot] = o; saveF(p.id, st); }
  } else if (O.mode === 'extra') { const st = fstore(p.id), d = fday(st, t); d.x = d.x || []; d.x.push({ n: name, k: Math.round(sum.kc) }); saveF(p.id, st); }
  $('ownDlg').close(); toast(O.mode === 'recipe' ? 'Jed shranjena med moje jedi.' : O.mode === 'extra' ? 'Dodano: ' + name + ', ' + thou(sum.kc) + ' kcal.' : 'Obrok shranjen.');
  if (!$('food').classList.contains('hidden')) renderFood();
}
/* ---------- svoje živilo ---------- */
function renderFoodForm() {
  const O = S.own, F = O.food || {}, e = F.key ? FOODS[F.key] : null, b = $('ownBody');
  b.innerHTML = `<h1 style="font-size:28px">${e ? 'Uredi živilo' : 'Svoje živilo'}</h1>
    <div class="sub">Vrednosti prepiši z embalaže (stolpec na 100 g ali 100 ml). Živilo vidi vsa družina.</div>
    <label class="field">Ime<span class="inp"><input id="ffName" value="${esc(e ? e[0] : F.name || '')}" placeholder="npr. ajdov kruh iz pekarne"></span></label>
    <div class="fields" style="grid-template-columns:repeat(4,1fr)">${[['ffK', 'Energija', 'kcal', 1], ['ffP', 'Beljakovine', 'g', 2], ['ffC', 'Ogljikovi hidrati', 'g', 3], ['ffF', 'Maščobe', 'g', 4]].map(([id, l, u, i]) => `<label class="field">${l}<span class="inp"><input id="${id}" inputmode="decimal" value="${e ? fmt(e[i], i === 1 ? 0 : 1) : ''}"><span>${u}</span></span></label>`).join('')}</div>
    <label class="field">Skupina (za seznam nakupa)<select id="ffCat" class="inp" style="height:44px;color:var(--ink)">${Object.entries(FCAT).map(([k, l]) => `<option value="${k}"${(e ? e[5] : 'ostalo') === k ? ' selected' : ''}>${l}</option>`).join('')}</select></label>
    <div><div style="font-weight:600;margin-bottom:6px">Vsebuje</div><div class="fdchk">${TAGL.map(([t, l]) => `<label class="hchk"><input type="checkbox" data-fft="${t}" ${e && e[6].includes(t) ? 'checked' : ''}><span style="font-size:14px">${l}</span></label>`).join('')}</div>
      <div class="sub" style="font-size:12px;margin-top:4px">Da program upošteva prehranske omejitve (npr. brez glutena ali vegetarijansko).</div></div>
    <div class="row" style="justify-content:flex-end;gap:8px"><button class="btn" id="ffNo">${O.back ? 'Nazaj' : 'Prekliči'}</button><button class="btn primary" id="ffGo">Shrani živilo</button></div>`;
  const back = () => { if (O.back) { S.own = O.back; renderOwn(); } else $('ownDlg').close(); };
  $('ffNo').addEventListener('click', back);
  $('ffGo').addEventListener('click', () => {
    const nm = $('ffName').value.trim(), v = ['ffK', 'ffP', 'ffC', 'ffF'].map((id) => num($(id).value || '0', 0, 1000, NaN));
    if (!nm) { toast('Vpiši ime živila.'); return; }
    if (!v.every(isFinite) || v[0] <= 0 && v[1] + v[2] + v[3] > 0) { toast('Preveri številke: vpiši vrednosti na 100 g.'); return; }
    if (v[1] + v[2] + v[3] > 100.5) { toast('Beljakovine, ogljikovi hidrati in maščobe skupaj ne morejo biti več kot 100 g na 100 g.', 6000); return; }
    const est = v[1] * 4 + v[2] * 4 + v[3] * 9; if (v[0] > 0 && est > 0 && Math.abs(est - v[0]) / v[0] > 0.35) toast('Opozorilo: energija se ne ujema dobro s hranili (izračun ' + thou(est) + ' kcal). Preveri embalažo; shranjeno vseeno.', 7000);
    let tags = ''; document.querySelectorAll('[data-fft]').forEach((x) => { if (x.checked) tags += x.dataset.fft; }); if (tags.includes('p') && !tags.includes('m')) tags = 'm' + tags;
    const db = foodDb(), key = F.key || 'u_' + Date.now().toString(36);
    db.foods[key] = [nm, v[0], v[1], v[2], v[3], $('ffCat').value, tags]; saveDb(db);
    toast('Živilo shranjeno.');
    if (O.back) { S.own = O.back; S.own.rows.push([key, 100]); renderOwn(); } else { $('ownDlg').close(); if (!$('food').classList.contains('hidden')) renderFood(); }
  });
}
function foodUsed(k) {
  const db = foodDb(), out = db.recipes.filter((r) => !r.del && r.ing[k]).map((r) => r.name);
  for (const q of S.profiles) for (const d of Object.values(fstore(q.id).days)) for (const o of Object.values(d.own || {})) if (o.ing.some((r) => r[0] === k)) { out.push('obrok ' + q.name); break; }
  return out;
}
/* ---------- kartica v zavihku Prehrana ---------- */
S.ownQ = '';
function ownDbCard() {
  const db = foodDb(), rs = db.recipes.filter((r) => !r.del), q = S.ownQ.trim().toLowerCase();
  const fl = q.length > 1 ? Object.keys(FOODS).filter((k) => !(db.foods[k] || [])[8] && foodName(k).toLowerCase().includes(q)).slice(0, 30) : Object.keys(db.foods).filter((k) => !db.foods[k][8]);
  return `<section class="card" id="ownCard"><div class="row between" style="flex-wrap:wrap;gap:8px"><h2>Moje jedi in baza živil</h2><div class="row" style="gap:8px"><button class="btn" id="ownNewR">Nova jed</button><button class="btn" id="ownNewF">Novo živilo</button></div></div>
    <div class="sub" style="font-size:13px">Jedi in živila, ki jih dodaš, vidi vsa družina. Pri vsakem obroku lahko z gumbom »Vnesi svoj obrok« zamenjaš predlog s tem, kar res ješ.</div>
    ${rs.length ? `<div class="ownlist">${rs.map((r) => { const s = ingSum(Object.entries(r.ing)); return `<div class="owitem"><span style="flex:1"><b>${esc(r.name)}</b><br><span class="sub" style="font-size:12px">${RTYPE.find((x) => x[0] === String(r.type))[1]} · ${thou(s.kc)} kcal na porcijo${r.auto ? ' · v jedilniku' : ''}</span></span><button class="btn" data-redit="${r.id}" style="height:32px">Uredi</button><button class="btn" data-rdel="${r.id}" style="height:32px">Izbriši</button></div>`; }).join('')}</div>` : '<div class="sub" style="font-size:13px">Še nimaš svojih jedi.</div>'}
    <div class="row" style="gap:8px"><span class="inp" style="flex:1"><input id="ownQ" value="${esc(S.ownQ)}" placeholder="Poišči živilo v bazi (${Object.keys(FOODS).length} živil)"></span></div>
    <div class="ownfoods">${fl.map((k) => { const f = FOODS[k]; return `<div class="owitem"><span style="flex:1">${esc(foodName(k))}</span><span class="sub" style="font-size:12px;text-align:right">${thou(f[1])} kcal · B ${fmt(f[2], 1)} · OH ${fmt(f[3], 1)} · M ${fmt(f[4], 1)} <small>/100 g</small></span>${k.startsWith('u_') ? `<button class="btn" data-fedit="${k}" style="height:30px">Uredi</button><button class="btn" data-fdel="${k}" style="height:30px">Izbriši</button>` : ''}</div>`; }).join('') || (q.length > 1 ? '<div class="sub" style="font-size:13px">Ni zadetkov. Dodaj ga kot novo živilo.</div>' : '')}</div></section>`;
}
function ownDbBind() {
  const c = $('ownCard'); if (!c) return;
  $('ownNewR').addEventListener('click', () => openOwn({ mode: 'recipe', auto: true }));
  $('ownNewF').addEventListener('click', () => openOwn({ mode: 'food', food: {} }));
  $('ownQ').addEventListener('input', () => { S.ownQ = $('ownQ').value; const pos = $('ownQ').selectionStart; c.outerHTML = ownDbCard(); ownDbBind(); $('ownQ').focus(); $('ownQ').setSelectionRange(pos, pos); });
  c.querySelectorAll('[data-redit]').forEach((b) => b.addEventListener('click', () => { const r = foodDb().recipes.find((x) => x.id === b.dataset.redit); openOwn({ mode: 'recipe', edit: r.id, name: r.name, rows: Object.entries(r.ing), prep: r.prep || '', type: String(r.type), auto: !!r.auto }); }));
  c.querySelectorAll('[data-rdel]').forEach((b) => b.addEventListener('click', () => { const db = foodDb(), r = db.recipes.find((x) => x.id === b.dataset.rdel); if (!confirmSoft(b, 'Res izbrišem?')) return; r.del = true; r.auto = false; saveDb(db); toast('Jed »' + r.name + '« izbrisana.'); renderFood(); }));
  c.querySelectorAll('[data-fedit]').forEach((b) => b.addEventListener('click', () => openOwn({ mode: 'food', food: { key: b.dataset.fedit } })));
  c.querySelectorAll('[data-fdel]').forEach((b) => b.addEventListener('click', () => { const k = b.dataset.fdel, u = foodUsed(k); if (u.length) { toast('Živilo je uporabljeno (' + u.slice(0, 3).join(', ') + (u.length > 3 ? ' …' : '') + '), zato ga ne morem izbrisati. Lahko ga urediš.', 7000); return; } if (!confirmSoft(b, 'Res izbrišem?')) return; const db = foodDb(); db.foods[k][8] = 1; saveDb(db); toast('Živilo izbrisano.'); renderFood(); }));
}
// dvoklik za brisanje brez okna »confirm«: prvi klik spremeni napis, drugi izbriše
function confirmSoft(b, txt) { if (b.dataset.sure) return true; b.dataset.sure = 1; b.textContent = txt; b.classList.add('danger'); setTimeout(() => { if (b.isConnected) { delete b.dataset.sure; b.textContent = 'Izbriši'; b.classList.remove('danger'); } }, 3000); return false; }
