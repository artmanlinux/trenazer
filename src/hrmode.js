/* ================= CONE UTRIPA (iz maks. ali pražnega utripa) in VOŽNJA PO SRČNEM UTRIPU ================= */
const lthrOf = (p) => p.lthr || Math.round(0.89 * hrMax(p));
const hzLthr = (p) => p.hzBase === 'lthr';
// meje con v utripih: Z1 | Z2 | Z3 | Z4 | Z5
function hzTh(p) {
  if (hzLthr(p)) { const l = lthrOf(p); return [0.81, 0.89, 0.94, 1.0].map((f) => Math.round(f * l)); } // po Frielu, iz pražnega utripa
  const m = hrMax(p); return [0.6, 0.7, 0.8, 0.9].map((f) => Math.round(f * m));
}
function hzIdx(p, h) { const th = hzTh(p); let z = 0; while (z < 4 && h >= th[z]) z++; return z; }
function hzRange(p, z) { // z = 1..5
  const th = hzTh(p), lo = z === 1 ? Math.round((hzLthr(p) ? 0.7 * lthrOf(p) : 0.5 * hrMax(p))) : th[z - 2], hi = z === 5 ? hrMax(p) : th[z - 1] - 1;
  return [lo, hi];
}
const hzBaseLab = (p) => hzLthr(p) ? 'pražni utrip ' + lthrOf(p) + (p.lthr ? '' : ' (ocena)') : 'maks. utrip ' + hrMax(p);

/* ---------- vožnja po srčnem utripu ---------- */
const HRM_INIT = [0, 0.5, 0.65, 0.8, 0.92]; // začetna moč v deležu FTP po coni
const HRM_MAX = [0, 0.62, 0.85, 0.97, 1.05];
function hrmStart(p, z) {
  if (hlt(p).beta) { toast('Vožnja po utripu ni na voljo, ker jemlješ beta blokatorje (utrip je umetno znižan). Vozi po moči.', 8000); return null; }
  let [lo, hi] = hzRange(p, z); const mx = hlt(p).maxHr; if (mx) hi = Math.min(hi, mx - 3);
  if (lo >= hi) lo = hi - 5;
  return { z, lo, hi, w: Math.round(p.ftp * 0.5), wTarget: Math.round(p.ftp * HRM_INIT[z]), t: 0, lastAdj: 0, noHr: 0, trend: 0 };
}
function hrmTick(dt) {
  const M = R.hrm; if (!M || R.paused) return;
  const p = R.p, ftp = p.ftp; M.t += dt;
  const lo = ftp * 0.4, hi = Math.min(ftp * HRM_MAX[M.z], powerCap(p) || 1e9);
  // ogrevanje: prve 3 minute moč postopoma naraste do začetne vrednosti, brez popravkov po utripu
  if (M.t < 180) { M.w = Math.round(ftp * 0.5 + (M.wTarget - ftp * 0.5) * (M.t / 180)); M.trend = 0; hrmUi(); return; }
  if (M.t - M.lastAdj < 10) { hrmUi(); return; }
  M.lastAdj = M.t;
  const hr = curHr();
  if (!hr) { M.noHr += 10; hrmUi(); return; } // brez signala: moč ostane
  M.noHr = 0;
  const mid = (M.lo + M.hi) / 2; let d = 0;
  if (hr > M.hi) d = -Math.min(15, 4 + (hr - M.hi) * 1.5);
  else if (hr < M.lo) d = Math.min(8, 3 + (M.lo - hr) * 0.5);
  else if (hr > mid + 2) d = -2; else if (hr < mid - 2) d = 2;
  M.w = Math.round(clamp(M.w + d, lo, hi)); M.trend = Math.sign(d);
  hrmUi();
}
function hrmUi() {
  const M = R.hrm; for (const id of ['hrmBar', 'hrmBar2']) { const el = $(id); if (el) el.classList.toggle('hidden', !M); }
  if (!M) return;
  const hr = curHr(), span = (M.hi - M.lo) || 1, pos = hr ? clamp((hr - (M.lo - span)) / (span * 3) * 100, 0, 100) : null;
  const st = M.t < 180 ? 'ogrevanje, ' + mmss(180 - M.t) : M.noHr > 0 ? '<span style="color:#ffb27a">ni signala utripa, moč ostaja</span>' : hr > M.hi ? '<span style="color:#ff8a8d">nad cono, moč se zmanjšuje</span>' : hr < M.lo ? '<span style="color:#4cc2ff">pod cono, moč se povečuje</span>' : '<span style="color:#3ddc84">v coni</span>';
  const html = `<span style="font-size:20px">♥</span><span style="flex:1;display:flex;flex-direction:column;gap:4px"><span><b>Vožnja po utripu · cona ${M.z}</b> ${M.lo}–${M.hi} · utrip <b>${hr || '–'}</b> · moč <b>${M.w} W</b> ${M.trend > 0 ? '▲' : M.trend < 0 ? '▼' : ''} · ${st}</span>
    <span class="hrmband"><i style="left:33.3%;width:33.4%"></i>${pos != null ? `<b style="left:${pos.toFixed(1)}%"></b>` : ''}</span></span>`;
  for (const id of ['hrmBar', 'hrmBar2']) { const el = $(id); if (el && el.innerHTML !== html) el.innerHTML = html; }
}
// izbira na zaslonu Vadba (pot)
function hrmSelHtml() {
  const p = prof(), on = !!(S.set.hrm && S.set.hrm.on), z = (S.set.hrm && S.set.hrm.z) || 2;
  return `<div style="background:var(--card2);border-radius:12px;padding:8px 12px;display:flex;flex-direction:column;gap:8px">
    <div class="row between" style="flex-wrap:wrap;gap:8px"><span style="font-size:14px">Trenažer vodi</span><div class="seg" id="hrmSeg"><button data-v="0" class="${on ? '' : 'on'}">Po naklonu poti</button><button data-v="1" class="${on ? 'on' : ''}">Po srčnem utripu</button></div></div>
    ${on ? `<div class="row" style="flex-wrap:wrap;gap:6px">${[1, 2, 3, 4].map((k) => { const [a, b] = hzRange(p, k); return `<button class="chip${k === z ? ' on' : ''}" data-hz="${k}">Cona ${k} · ${a}–${b}</button>`; }).join('')}</div>
      <span class="sub" style="font-size:12px">Trenažer v ERG drži moč, ki te obdrži v izbrani coni (${hzBaseLab(p)}). Prve 3 minute so ogrevanje. Potreben je merilec utripa, najbolje prsni pas.</span>` : ''}</div>`;
}
function hrmSelBind() {
  if ($('hrmSeg')) $('hrmSeg').addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; S.set.hrm = Object.assign({ z: 2 }, S.set.hrm, { on: b.dataset.v === '1' }); saveSet(); renderRouteSel(); });
  document.querySelectorAll('[data-hz]').forEach((b) => b.addEventListener('click', () => { S.set.hrm = Object.assign({}, S.set.hrm, { z: +b.dataset.hz }); saveSet(); renderRouteSel(); }));
}
