/* ================= ZDRAVJE: omejitve zdravnika, stanja, prilagoditev vadbe in prehrane, PIN ================= */
// p.health = { maxHr, maxP, maxG, noHigh, beta, cond: {bp, dm, chol, gout, knee, asthma, preg}, plan: {kidney, heart, rhythm, insulin, ed} }
const HCOND = [
  ['bp', 'Povišan krvni tlak', 'manj soli, kislo zelje in repa največ 1× na teden · daljše ogrevanje · brez največje intenzivnosti'],
  ['dm', 'Sladkorna bolezen tip 2 ali preddiabetes', 'brez medu in suhega sadja · ogljikovi hidrati enakomerno čez dan · prigrizek ob vožnji'],
  ['chol', 'Povišan holesterol', 'brez svinjine, manj sira · riba 2× na teden · več vlaknin'],
  ['gout', 'Protin', 'brez rdečega mesa in skuše · več pitja'],
  ['knee', 'Težave s koleni ali hrbtom', 'naklon na trenažerju največ 8 % · opozorilo pri nizki kadenci v klanec'],
  ['asthma', 'Astma', 'daljše ogrevanje · brez VO2max in sprintov'],
  ['preg', 'Nosečnost ali dojenje', 'brez hujšanja · +300 kcal · samo lahka vadba po dogovoru z zdravnikom']
];
const HPLAN = [['kidney', 'Bolezen ledvic'], ['heart', 'Srčna bolezen, po infarktu'], ['rhythm', 'Motnje srčnega ritma'], ['insulin', 'Zdravljenje z inzulinom'], ['ed', 'Motnje hranjenja']];
const hlt = (p) => { const h = (p && p.health) || {}; h.cond = h.cond || {}; h.plan = h.plan || {}; return h; };
const needPlan = (p) => Object.values(hlt(p).plan).some(Boolean);
const easyOnly = (p) => { const h = hlt(p); return !!(h.cond.preg || needPlan(p)); };
const noHigh = (p) => { const h = hlt(p); return !!(h.noHigh || h.cond.bp || h.cond.asthma || easyOnly(p)); };
const gradeCap = (p) => { const h = hlt(p); const c = [h.maxG, h.cond.knee ? 8 : null, easyOnly(p) ? 5 : null].filter((v) => v > 0); return c.length ? Math.min(...c) : null; };
const powerCap = (p) => { const h = hlt(p); const c = [h.maxP, easyOnly(p) ? p.ftp * 0.8 : null, noHigh(p) ? p.ftp * 1.05 : null].filter((v) => v > 0); return c.length ? Math.min(...c) : null; };
const hasHealth = (p) => { const h = hlt(p); return !!(h.maxHr || h.maxP || h.maxG || h.noHigh || h.beta || Object.values(h.cond).some(Boolean) || needPlan(p)); };
const loseBlocked = (p) => !!(hlt(p).cond.preg || needPlan(p));
// vadba, ki jo zdravje dovoli (za priporočila)
const HIGH = ['b-vo5x4', 'b-3030', 'b-ramp', 'b-2x20'];
function healthWorkout(p, id) {
  if (!id) return id;
  if (easyOnly(p)) return ['b-rec30', 'b-rec45', 'b-fat60', 'b-cad60'].includes(id) ? id : 'b-fat60';
  if (noHigh(p) && HIGH.includes(id)) return id === 'b-2x20' && !hlt(p).noHigh ? id : 'b-ss3x12';
  return id;
}
// največja intenzivnost vadbe v % FTP (za opozorilo v knjižnici)
function woPeak(w) { try { return Math.max(...woExpand(w.b).segs.map((g) => Math.max(g.p0, g.p1))); } catch (e) { return 0; } }
function woHealthNote(p, w) {
  if (!hasHealth(p)) return '';
  const pk = woPeak(w) / 100 * p.ftp, cap = powerCap(p);
  if (easyOnly(p) && woPeak(w) > 80) return 'presega omejitve (samo lahka vadba)';
  if (cap && pk > cap + 1) return 'moč se omeji na ' + Math.round(cap) + ' W';
  return '';
}

/* ---------- med vožnjo ---------- */
const HG = { cut: 0, over: false, lastT: 0, cadT: 0, cadMsg: 0, msg: '' };
function hGrade(g) { // naklon, ki ga čuti trenažer
  const p = R.p || prof(), cap = gradeCap(p); let v = g;
  if (cap != null) v = Math.min(v, cap / 100);
  if (HG.over && !R.wo) v = v > 0 ? v * 0.5 : v; // utrip nad mejo: polovičen naklon
  R.gCapped = v < g - 0.0005;
  return v;
}
function hErg(w) { // moč v ERG
  const p = R.p || prof(), cap = powerCap(p); let v = w - HG.cut;
  if (cap != null) v = Math.min(v, cap);
  R.pCapped = v < w - 0.5;
  return Math.max(0, v);
}
function hTick() {
  const p = R.p || prof(), h = hlt(p), now = performance.now();
  if (now - HG.lastT < 1000) return; HG.lastT = now;
  const hr = curHr(), lim = h.maxHr;
  if (lim && hr) {
    if (hr >= lim - 2) { HG.over = true; if (R.wo) HG.cut = Math.min(p.ftp * 0.5, HG.cut + 5); }
    else if (hr < lim - 5) { HG.over = false; HG.cut = Math.max(0, HG.cut - 2); }
  } else { HG.over = false; HG.cut = Math.max(0, HG.cut - 2); }
  // opozorilo
  let msg = '';
  if (lim && hr && hr >= lim - 2) msg = `<b>Utrip ${hr} se približuje meji ${lim}.</b> ` + (R.wo ? 'Moč je zmanjšana za ' + Math.round(HG.cut) + ' W, dokler utrip ne pade pod ' + (lim - 5) + '.' : 'Naklon je prepolovljen; prestavi na lažjo prestavo in zmanjšaj moč.') + ' Če se slabo počutiš, takoj ustavi.';
  else if (HG.cut > 0 && R.wo) msg = 'Moč je še zmanjšana za ' + Math.round(HG.cut) + ' W zaradi utripa in se postopoma vrača.';
  if (h.cond.knee && !R.wo) {
    const c = curCad();
    if (c && c < 75 && R.grade > 0.03) { HG.cadT += 1; if (HG.cadT > 10 && now - HG.cadMsg > 60000) { HG.cadMsg = now; toast('Kadenca ' + Math.round(c) + ' v klanec je nizka. Prestavi na lažjo prestavo (nad 80), da razbremeniš kolena.', 6000); } } else HG.cadT = 0;
  }
  if (msg !== HG.msg) { HG.msg = msg; for (const id of ['hAlert', 'hAlert2']) { const el = $(id); if (el) { el.innerHTML = msg ? '<span style="font-size:22px">♥</span><span>' + msg + '</span>' : ''; el.classList.toggle('hidden', !msg); } } }
  const card = $('mH') && $('mH').closest('.met'); if (card) card.classList.toggle('hwarn', !!(lim && hr && hr >= lim - 2));
  const cap = gradeCap(p); if ($('svNote') && cap != null && R.gCapped && !R.wo) $('svNote').textContent = 'naklon omejen na ' + fmt(cap, 0) + ' %';
}
function hReset() { HG.cut = 0; HG.over = false; HG.msg = ''; for (const id of ['hAlert', 'hAlert2']) { const el = $(id); if (el) { el.innerHTML = ''; el.classList.add('hidden'); } } }

/* ---------- prehrana ---------- */
function healthFoodEx(p, t) { // živila, ki jih ta dan izločimo
  const h = hlt(p), x = [];
  if (h.cond.gout) x.push('govedina', 'svinjina', 'skusa');
  if (h.cond.chol) x.push('svinjina');
  if (h.cond.dm) x.push('med', 'sslive', 'sjabolka');
  if (h.cond.bp && new Date(t).getDay() !== 3) x.push('kzelje', 'krepa'); // kislo zelje in repa samo ob sredah
  return x;
}
function healthTips(p) {
  const h = hlt(p), t = [];
  if (h.cond.bp) t.push('Povišan tlak: jedi soli zmerno (največ ena čajna žlička na dan skupaj), začini z zelišči, česnom in limono.');
  if (h.cond.dm) t.push('Sladkorna: ogljikove hidrate razporedi čez vse obroke, izberi polnozrnata živila. Pred vožnjo in med dolgo vožnjo imej prigrizek; pri nenavadni utrujenosti ali tresenju ustavi.');
  if (h.cond.chol) t.push('Holesterol: riba vsaj dvakrat na teden, več stročnic in ovsenih kosmičev, manj sira in mastnega mesa.');
  if (h.cond.gout) t.push('Protin: pij veliko vode (tudi med vožnjo), izogibaj se rdečemu mesu, drobovini in alkoholu.');
  if (h.cond.preg) t.push('Nosečnost ali dojenje: brez hujšanja, redni obroki. O vadbi in prehrani se dogovori s svojim ginekologom.');
  if (needPlan(p)) t.push('Za tvoje zdravstveno stanje je potreben osebni načrt prehrane in vadbe zdravnika ali dietetika. Jedilnik je samo splošen predlog; hujšanje je izklopljeno.');
  return t;
}

/* ---------- nastavitve zdravja ---------- */
function renderHealthSet() {
  const p = prof(), h = hlt(p), el = $('setHealth'); if (!el) return;
  const minor = isMinor(p);
  const tog = (id, on, l, s) => `<label class="htog"><span><span style="font-size:15px">${l}</span>${s ? `<small>${s}</small>` : ''}</span><input type="checkbox" id="${id}" ${on ? 'checked' : ''}></label>`;
  const chk = (grp, k, l, s, warn) => `<label class="hchk${warn ? ' warn' : ''}"><input type="checkbox" data-hg="${grp}" data-hk="${k}" ${h[grp][k] ? 'checked' : ''}><span><span style="font-size:15px">${l}</span>${s ? `<small>${s}</small>` : ''}</span></label>`;
  // povzetek
  const food = [], ride = [];
  if (h.maxHr) ride.push('utrip do ' + h.maxHr + ': opozorilo, v ERG se moč samodejno zmanjša, na poti se naklon prepolovi');
  const gc = gradeCap(p); if (gc != null) ride.push('naklon na trenažerju do ' + fmt(gc, 0) + ' %');
  const pc = powerCap(p); if (pc != null) ride.push('moč v ERG do ' + Math.round(pc) + ' W');
  if (easyOnly(p)) ride.push('priporočila samo lahke vadbe (regeneracija, vzdržljivost)'); else if (noHigh(p)) ride.push('priporočila brez VO2max, sprintov in ramp testa');
  if (h.cond.bp || h.cond.asthma) ride.push('ogrevanje vsaj 15 minut');
  if (h.cond.knee) ride.push('opozorilo pri kadenci pod 75 v klanec');
  if (h.beta) ride.push('utrip je zaradi zdravil nižji: obremenitev se ne računa iz utripa');
  const ex = [...new Set(healthFoodEx(p, addDays(Date.now(), (3 - new Date().getDay() + 7) % 7)))].map((k) => FOODS[k][0]);
  if (ex.length) food.push('izločeno: ' + ex.join(', '));
  if (h.cond.bp) food.push('kislo zelje in repa samo ob sredah, manj soli');
  if (h.cond.preg) food.push('+300 kcal, brez hujšanja');
  if (needPlan(p)) food.push('hujšanje izklopljeno, potreben osebni načrt');
  el.innerHTML = `<div class="row between" style="flex-wrap:wrap"><h2>Zdravje</h2><span class="sub" style="font-size:12px">${p.pin ? '🔒 zaščiteno s PIN-om kolesarja' : 'brez PIN-a: vidi vsak, ki odpre program'}</span></div>
    <div class="note" style="line-height:1.5">Program ne postavlja diagnoz in ne zdravi. Upošteva omejitve, ki jih vpišeš ti ali ti jih je dal zdravnik, in se jim prilagodi na varni strani. Pri kakršnikoli bolezni se o vadbi in prehrani posvetuj z zdravnikom.</div>
    <div class="hgrid">
      <div style="display:flex;flex-direction:column;gap:10px"><b>Omejitve zdravnika</b>
        <div class="fields" style="grid-template-columns:repeat(3,minmax(0,1fr))">
          <label class="field">Najvišji utrip<span class="inp"><input id="hMaxHr" inputmode="numeric" value="${h.maxHr || ''}" placeholder="—"><span>/min</span></span></label>
          <label class="field">Najvišja moč<span class="inp"><input id="hMaxP" inputmode="numeric" value="${h.maxP || ''}" placeholder="—"><span>W</span></span></label>
          <label class="field">Največji naklon<span class="inp"><input id="hMaxG" inputmode="decimal" value="${h.maxG || ''}" placeholder="—"><span>%</span></span></label>
        </div>
        ${tog('hNoHigh', h.noHigh, 'Brez visoke intenzivnosti', 'priporočila brez VO2max, sprintov, testov in vadbe na pragu; moč v ERG do 105 % FTP')}
        ${tog('hBeta', h.beta, 'Jemljem beta blokatorje', 'utrip je znižan: obremenitev se ne računa iz utripa, cone utripa so samo okvirne')}
      </div>
      <div style="display:flex;flex-direction:column;gap:6px"><b>Stanja</b>${HCOND.filter(([k]) => !(minor && k === 'preg')).map(([k, l, s]) => chk('cond', k, l, s)).join('')}</div>
    </div>
    ${minor ? '' : `<div style="display:flex;flex-direction:column;gap:6px"><b>Potreben je osebni načrt zdravnika ali dietetika</b><div class="hplan">${HPLAN.map(([k, l]) => chk('plan', k, l, '', true)).join('')}</div>
      <span style="font-size:12px;color:#ffb27a">Če je označeno kaj od tega, program izklopi hujšanje in intenzivne vadbe ter pokaže, naj načrt pripravi zdravnik. Omejitve zdravnika zgoraj še vedno veljajo.</span></div>`}
    ${food.length || ride.length ? `<div><b>Kaj program zdaj prilagodi za ${esc(p.name)}</b><div class="hgrid" style="margin-top:8px"><div class="note" style="flex-direction:column;align-items:flex-start;gap:2px"><b style="color:#3ddc84">Prehrana</b>${food.length ? food.map((x) => '<span>• ' + esc(x) + '</span>').join('') : '<span class="sub">brez sprememb</span>'}</div><div class="note" style="flex-direction:column;align-items:flex-start;gap:2px"><b style="color:var(--acc)">Vadba</b>${ride.length ? ride.map((x) => '<span>• ' + esc(x) + '</span>').join('') : '<span class="sub">brez sprememb</span>'}</div></div></div>` : ''}
    <div style="border-top:1px solid #232a33;padding-top:12px;display:flex;flex-direction:column;gap:8px"><b>Zasebnost: PIN za kolesarja</b>
      <span class="sub" style="font-size:13px">Ob izbiri kolesarja program vpraša za PIN, zato drugi člani družine ne vidijo njegovega zdravja, teže in voženj. To je zaščita pred radovednimi očmi v družini, ne pred vdorom: podatki so na NAS-u v domačem omrežju.</span>
      <div class="row" style="flex-wrap:wrap;gap:8px"><span class="inp" style="width:160px"><input id="hPin" inputmode="numeric" maxlength="6" placeholder="${p.pin ? 'nov PIN' : '4–6 številk'}" type="password" autocomplete="new-password"></span><button class="btn" id="hPinSet">${p.pin ? 'Spremeni PIN' : 'Nastavi PIN'}</button>${p.pin ? '<button class="btn danger" id="hPinDel">Odstrani PIN</button>' : ''}</div></div>`;
  const save = () => {
    const q = hlt(p);
    const n = (id, lo, hi) => { const v = $(id).value.trim(); return v ? num(v, lo, hi, null) : null; };
    q.maxHr = n('hMaxHr', 80, 220); if (q.maxHr) q.maxHr = Math.round(q.maxHr);
    q.maxP = n('hMaxP', 30, 1500); if (q.maxP) q.maxP = Math.round(q.maxP);
    q.maxG = n('hMaxG', 0, 25);
    q.noHigh = $('hNoHigh').checked; q.beta = $('hBeta').checked;
    el.querySelectorAll('[data-hg]').forEach((c) => { q[c.dataset.hg][c.dataset.hk] = c.checked; });
    p.health = q; saveProfiles(); renderHealthSet(); if (typeof renderFoodSetCard === 'function') renderFoodSetCard();
  };
  el.querySelectorAll('input:not(#hPin)').forEach((i) => i.addEventListener('change', save));
  $('hPinSet').addEventListener('click', async () => {
    const v = $('hPin').value.trim(); if (!/^\d{4,6}$/.test(v)) { toast('PIN naj ima 4 do 6 številk.'); return; }
    p.pin = await pinHash(p.id, v); S.pinOk[p.id] = true; saveProfiles(); renderHealthSet(); renderWho(); toast('PIN je nastavljen. Ob naslednji izbiri kolesarja ga bo program vprašal.', 6000);
  });
  if ($('hPinDel')) $('hPinDel').addEventListener('click', () => { delete p.pin; saveProfiles(); renderHealthSet(); renderWho(); toast('PIN je odstranjen.'); });
}

/* ---------- PIN ---------- */
S.pinOk = {};
async function pinHash(pid, pin) {
  const d = new TextEncoder().encode('trenazer:' + pid + ':' + pin);
  if (window.crypto && crypto.subtle) { const h = await crypto.subtle.digest('SHA-256', d); return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, '0')).join(''); }
  let x = 5381; for (const b of d) x = ((x * 33) ^ b) >>> 0; return 'djb' + x.toString(16); // rezerva brez varnega načina
}
function askPin(p, then) {
  $('pinWho').textContent = p.name; $('pinIn').value = ''; $('pinErr').textContent = '';
  $('pinDlg').showModal(); setTimeout(() => $('pinIn').focus(), 50);
  $('pinGo').onclick = async () => {
    if (await pinHash(p.id, $('pinIn').value.trim()) === p.pin) { S.pinOk[p.id] = true; $('pinDlg').close(); then(); }
    else { $('pinErr').textContent = 'PIN ni pravilen.'; $('pinIn').select(); }
  };
}
$('pinIn').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); $('pinGo').click(); } });
$('pinNo').addEventListener('click', () => $('pinDlg').close());
