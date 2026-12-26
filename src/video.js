/* ================= VIDEO POTI: predvajanje po hitrosti, usklajevanje s Karoojem, obrezovanje ================= */
// r.video = { file, t0 }  t0 = čas Karooja (sekunde FIT) v trenutku, ko se video začne
// r.s.time = čas Karooja za vsako točko poti (na 10 m); r.fit0 = čas prvega zapisa v FIT datoteki
S.vidLocal = {}; // video z računalnika (samo za preizkus, ne shrani se)
const hasTime = (r) => !!(r && r.s && r.s.time && r.s.time.filter((t) => t != null).length > r.s.time.length * 0.9);
function timeAtX(s, x) {
  const n = s.time.length, f = clamp(x / s.step, 0, n - 1), i = Math.floor(f), j = Math.min(n - 1, i + 1);
  const a = s.time[i], b = s.time[j]; if (a == null || b == null) return a != null ? a : b;
  return a + (b - a) * (f - i);
}
function xAtTime(s, t) {
  const T = s.time, n = T.length; if (t <= T[0]) return 0; if (t >= T[n - 1]) return (n - 1) * s.step;
  let lo = 0, hi = n - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if ((T[m] ?? -1e12) <= t) lo = m; else hi = m; }
  const a = T[lo], b = T[hi]; return (lo + (b > a ? (t - a) / (b - a) : 0)) * s.step;
}
const mmss = (s) => { s = Math.round(s); const neg = s < 0; s = Math.abs(s); return (neg ? '−' : '') + Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
const parseMmss = (v) => { const m = String(v).trim().match(/^(\d+)(?::(\d{1,2}))?$/); return m ? +m[1] * (m[2] != null ? 60 : 1) + (m[2] != null ? +m[2] : 0) : NaN; };
function vidUrl(r) { if (!r || !r.video) return null; return S.vidLocal[r.id] || (REMOTE.on ? 'video/' + encodeURIComponent(r.video.file) : null); }
const canHevc = () => { const v = document.createElement('video'); return !!(v.canPlayType('video/mp4; codecs="hvc1.1.6.L120.90"') || v.canPlayType('video/mp4; codecs="hev1.1.6.L120.90"')); };


/* ---------- predpomnilnik: med vožnjo se video naloži v delovni pomnilnik (RAM), na disk računalnika se ne shranjuje ---------- */
const VC = { urls: {}, dl: null };
const vcMax = () => Math.min(3e9, (navigator.deviceMemory || 8) * 1e9 * 0.35); // največ ~35 % pomnilnika
async function vcSize(file) { try { const r = await fetch('video/' + encodeURIComponent(file), { method: 'HEAD', cache: 'no-store' }); return r.ok ? +r.headers.get('Content-Length') : null; } catch (e) { return null; } }
async function vcLoad(file, onp) {
  if (VC.dl) { VC.dl.ctl.abort(); VC.dl = null; }
  const ctl = new AbortController(); VC.dl = { file, ctl };
  try {
    const res = await fetch('video/' + encodeURIComponent(file), { signal: ctl.signal, cache: 'no-store' });
    if (!res.ok) throw new Error('NAS ' + res.status);
    const total = +res.headers.get('Content-Length') || 0, rd = res.body.getReader(), parts = []; let n = 0;
    for (;;) { const { done, value } = await rd.read(); if (done) break; parts.push(value); n += value.length; if (onp) onp(n, total); }
    VC.urls[file] = URL.createObjectURL(new Blob(parts, { type: 'video/mp4' }));
    return VC.urls[file];
  } finally { if (VC.dl && VC.dl.ctl === ctl) VC.dl = null; }
}
// sprosti pomnilnik (ob koncu vožnje)
function vcFree() { if (VC.dl) { VC.dl.ctl.abort(); VC.dl = null; } for (const k in VC.urls) URL.revokeObjectURL(VC.urls[k]); VC.urls = {}; vcStatus(''); }
function vcStatus(t) { for (const id of ['vcSt', 'vcSt2']) { const e = $(id); if (e) { e.textContent = t || ''; e.classList.toggle('hidden', !t); } } }
// med vožnjo: zamenjaj vir na video v pomnilniku, na istem mestu
function vidSwap(u) {
  const v = $('rVid'); if (!VID.on || !u || v.src === u) return;
  const wasPaused = v.paused; v.src = u;
  v.onloadedmetadata = () => { const T = vidT(R.x); v.currentTime = clamp(T, 0, v.duration - 0.1); if (!wasPaused && !R.paused) v.play().catch(() => { }); };
}
async function vidPreload(r) {
  const file = r.video.file;
  if (VC.urls[file]) { vidSwap(VC.urls[file]); return; }
  if (!REMOTE.on || (VC.dl && VC.dl.file === file)) return;
  const size = await vcSize(file);
  if (!size || size > vcMax()) { if (size) vcStatus(''); return; } // prevelik za pomnilnik: predvaja se neposredno z NAS-a
  vcStatus('Predpomnilnik: 0 %');
  try {
    const u = await vcLoad(file, (n, t) => { if (R.on && R.route === r) vcStatus('Predpomnilnik: ' + Math.round(n / (t || size) * 100) + ' %'); });
    if (R.on && R.route === r) { vidSwap(u); vcStatus(''); toast('Video je v celoti naložen. Do konca vožnje se ne bo več nalagal prek omrežja.', 5000); }
  } catch (e) { vcStatus(''); if (e.name !== 'AbortError') console.warn('predpomnilnik', e); }
}

/* ---------- med vožnjo ---------- */
const VID = { on: false, show: true, lastRate: 1, lastSet: 0 };
function vidStart(first) {
  const r = R.route, v = $('rVid'), url = vidUrl(r);
  if (first) VID.show = S.set.vscreen !== 'classic';
  VID.on = !!(url && !R.rev && hasTime(r) && r.id && VID.show);
  const avail = !!(url && !R.rev && hasTime(r) && r.id);
  $('vidBtn').classList.toggle('hidden', !avail); $('vidBtn').textContent = VID.show ? 'Pogled od strani' : 'Video';
  if (!VID.on && VID.full) vidFull(false);
  document.querySelector('.rgrid').classList.toggle('vid', VID.on && VID.show);
  $('vidWrap').classList.toggle('hidden', !(VID.on && VID.show)); $('side').classList.toggle('hidden', VID.on && VID.show); $('vidFullB').classList.toggle('hidden', !VID.on);
  $('sideLab').textContent = VID.on && VID.show ? 'Video poti' : 'Pogled od strani · naslednjih 200 m';
  if (!VID.on) { if (r && r.video && R.rev) toast('Video se pri obratni smeri ne predvaja.', 5000); else if (r && r.video && !url) toast('Video je na NAS-u: odpri program z NAS-a, da se predvaja.', 6000); v.removeAttribute('src'); v.load(); return; }
  v.muted = true; v.playbackRate = 1; v.src = VC.urls[r.video.file] || url;
  if (!VC.urls[r.video.file] && !S.vidLocal[r.id]) vidPreload(r);
  v.onerror = () => { if (!VID.on) return; VID.on = false; toast('Videa ni bilo mogoče predvajati. Morda ga brskalnik ne podpira (H.265): pretvori ga po navodilih.', 9000); document.querySelector('.rgrid').classList.remove('vid'); $('vidWrap').classList.add('hidden'); $('side').classList.remove('hidden'); $('vidBtn').classList.add('hidden'); $('vidFullB').classList.add('hidden'); if (VID.full) vidFull(false); };
  v.onloadedmetadata = () => { const T = vidT(R.x); if (T != null) v.currentTime = clamp(T, 0, v.duration - 0.1); };
  if (first && S.set.vscreen !== 'classic') vidFull(true);
  setTimeout(resizeCanvases, 50);
}
function vidT(x) { const r = R.route; return timeAtX(r.s, x) - r.video.t0; }
function vidTick() {
  if (VID.full) vfHud();
  if (!VID.on || (!VID.show && !VID.full)) return;
  const v = $('rVid'); if (v.readyState < 2 || !isFinite(v.duration)) return;
  const T = vidT(R.x), sp = R.v * R.k, now = performance.now();
  if (T < 0 || T > v.duration - 0.05) { if (!v.paused) v.pause(); return; }
  if (v.seeking) return; // počakaj, da se skok konča (sicer se skoki nalagajo drug na drugega)
  if (R.paused || sp < 0.4) { if (!v.paused) v.pause(); if (Math.abs(v.currentTime - T) > 1 && now - (VID.lastSeek || 0) > 1500) { v.currentTime = T; VID.lastSeek = now; } return; }
  const s = R.route.s, dt = timeAtX(s, R.x + 20) - timeAtX(s, R.x - 20), rec = dt > 0 ? 40 / dt : 10;
  const drift = v.currentTime - T;
  // skoči samo ob velikem odstopanju (npr. postanek pri snemanju) in največ vsake 4 s; manjše odstopanje popravlja hitrost predvajanja
  if (Math.abs(drift) > 6 && now - (VID.lastSeek || 0) > 4000) { v.currentTime = T + Math.min(1, sp / Math.max(0.5, rec)) * 0.3; VID.lastSeek = now; return; }
  let rate = clamp(sp / Math.max(0.5, rec) * clamp(1 - drift * 0.35, 0.6, 1.8), 0.1, 4);
  if (Math.abs(rate - VID.lastRate) / VID.lastRate > 0.03 && now - VID.lastSet > 250) { v.playbackRate = rate; VID.lastRate = rate; VID.lastSet = now; }
  if (v.paused) v.play().catch(() => { });
}
function vidStop() { const v = $('rVid'); if (!v) return; v.pause(); if (VID.full) vidFull(false); VID.on = false; if (!R.on) { v.removeAttribute('src'); v.load(); vcFree(); } }
$('vidBtn').addEventListener('click', () => { VID.show = !VID.show; vidStart(); });

/* ---------- čez cel zaslon ---------- */
VID.full = false;
function vidFull(on) {
  const v = $('rVid');
  VID.full = !!on;
  if (on) {
    $('vfBox').appendChild(v); $('vfull').classList.remove('hidden');
    $('vfName').textContent = R.route ? R.route.name : '';
    const d = profilePath(R.b, 1000, 60); $('vfPa').setAttribute('d', d); $('vfPb').setAttribute('d', d);
    try { if (!document.fullscreenElement && document.documentElement.requestFullscreen) document.documentElement.requestFullscreen().catch(() => { }); } catch (e) { }
    vfHud();
  } else {
    $('vidWrap').prepend(v); $('vfull').classList.add('hidden');
  }
  if (v.paused && VID.on && !R.paused) v.play().catch(() => { });
  setTimeout(resizeCanvases, 50);
}
function vfHud() {
  const cp = (a, b) => { const e = $(a); if (e && $(b).textContent !== e.textContent) $(b).textContent = e.textContent; };
  cp('mP', 'vfP'); cp('mH', 'vfH'); cp('mS', 'vfS'); cp('mC', 'vfC'); cp('sT', 'vfT'); cp('sD', 'vfD'); cp('sDt', 'vfDt'); cp('pStr', 'vfStrL'); cp('pause', 'vfPause');
  $('vfPz').textContent = $('pzN').textContent; $('vfPz').style.color = $('pzN').style.color;
  $('vfHz').textContent = $('hzN').textContent; $('vfHz').style.color = $('hzN').style.color;
  $('vfStrL').textContent = 'Jakost ' + $('pStr').textContent;
  $('vfGv').textContent = fmt((R.grade || 0) * 100) + ' %'; $('vfG').style.background = $('gT').style.background || '#9be07a';
  $('vfGn').textContent = 'naslednjih 500 m: ' + $('gNext').textContent;
  const f = R.b && R.b.length ? clamp(R.x / R.b.length, 0, 1) : 0;
  $('vfClipR').setAttribute('width', (f * 1000).toFixed(1)); $('vfMk').setAttribute('x1', (f * 1000).toFixed(1)); $('vfMk').setAttribute('x2', (f * 1000).toFixed(1));
  $('vfKm').textContent = 'km ' + fmt(R.x / 1000) + ' od ' + fmt(R.b.length / 1000) + ' · še ' + fmt(Math.max(0, R.b.length - R.x) / 1000) + ' km';
}
$('vidFullB').addEventListener('click', () => vidFull(true));
$('vfExit').addEventListener('click', () => vidFull(false));
$('vfPause').addEventListener('click', () => $('pause').click());
$('vfEnd').addEventListener('click', () => $('end').click());
$('vfMinus').addEventListener('click', () => $('strMinus').click());
$('vfPlus').addEventListener('click', () => $('strPlus').click());
document.addEventListener('keydown', (e) => { if (VID.full && e.key === 'Escape') vidFull(false); });
// nalaganje: napis namesto črnega zaslona
let vLoadT = null;
for (const ev of ['waiting', 'seeking', 'loadstart']) $('rVid').addEventListener(ev, () => { if (!VID.on || vLoadT) return; vLoadT = setTimeout(() => { vLoadT = null; const el = $('rVid'); if (VID.on && (el.seeking || el.readyState < 3)) { $('vLoad').classList.remove('hidden'); $('vLoad2').classList.remove('hidden'); } }, ev === 'loadstart' ? 0 : 700); });
for (const ev of ['playing', 'seeked', 'canplay', 'canplaythrough', 'pause', 'emptied']) $('rVid').addEventListener(ev, () => { if ($('rVid').readyState >= 3 || ev === 'emptied' || ev === 'pause') { clearTimeout(vLoadT); vLoadT = null; $('vLoad').classList.add('hidden'); $('vLoad2').classList.add('hidden'); } });

const vidSlug = (n) => String(n || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9_.-]+/g, '-').replace(/^[-.]+|-+$/g, '').slice(0, 110);
function vdRenUi() {
  if (!VS) return;
  const ext = ((VS.file || '').match(/\.(mp4|mov|m4v)$/i) || ['.mp4'])[0].toLowerCase(), want = vidSlug(VS.r.name) + ext;
  const show = !!(VS.file && !VS.local && REMOTE.on && VS.file !== want && vidSlug(VS.r.name));
  $('vdRenL').classList.toggle('hidden', !show); $('vdRenN').textContent = want; VS.renTo = show ? want : null;
}

/* ---------- usklajevanje in obrezovanje ---------- */
let VS = null; // stanje okna za video
async function openVideoDlg(r) {
  if (!hasTime(r)) { toast('Ta pot nima časov točk (npr. GPX brez časa). Video lahko dodaš samo poti iz FIT datoteke s Karooja.', 8000); return; }
  VS = { r, t0: r.video ? r.video.t0 : null, file: r.video ? r.video.file : null, list: [], local: S.vidLocal[r.id] || null, cut0: null, cut1: null, fixed: !!r.video };
  $('vdName').textContent = r.name;
  $('vdList').innerHTML = '<div class="sub">Iščem videe na NAS-u …</div>';
  $('vidDlg').showModal();
  if (REMOTE.on) {
    try { const j = await rGet('videos'); VS.list = j.list || []; VS.dirOk = j.dir; } catch (e) { VS.list = []; VS.err = e.message; }
  }
  renderVdList(); vdLoad(); vdTrimUi();
}
function renderVdList() {
  setTimeout(vdRenUi, 0);
  const hv = canHevc();
  const items = VS.list.map((q) => { const hevc = /hvc1|hev1/.test(q.codec || ''); return `<button class="vdi${q.name === VS.file && !VS.local ? ' on' : ''}" data-n="${esc(q.name)}"><b>${esc(q.name)}</b><span class="sub">${q.dur ? mmss(q.dur) + ' · ' : ''}${fmt(q.size / 1e9, 1)} GB${q.ct ? ' · posneto ' + new Date(q.ct * 1000).toLocaleString('sl-SI', { timeZone: 'UTC' }) : ''}${hevc ? ' · <span style="color:' + (hv ? '#9aa4ae' : '#ffb23d') + '">H.265' + (hv ? '' : ', ta brskalnik ga ne predvaja – pretvori') + '</span>' : q.codec ? ' · ' + esc(q.codec === 'avc1' ? 'H.264' : q.codec) : ''}</span></button>`; }).join('');
  $('vdList').innerHTML = (REMOTE.on ? (VS.dirOk === false ? '<div class="note" style="color:#ffb23d">Mapa za videe ni povezana s programom. Posodobi docker-compose po navodilih (mapa /video).</div>' : items || '<div class="sub">V mapi za videe ni nobenega videa (.mp4, .mov).</div>') : '<div class="sub">Program ni odprt z NAS-a, zato videov z NAS-a ne vidim.</div>')
    + (REMOTE.on ? '<div class="sub" style="font-size:12px">Nov video naložiš in pretvoriš v zavihku <b>NAS</b>.</div>' : '') + `<label class="btn" style="display:flex;align-items:center;justify-content:center;cursor:pointer">Izberi video z računalnika (samo za preizkus)<input type="file" id="vdLocal" accept="video/*" hidden></label>`;
  $('vdList').querySelectorAll('.vdi').forEach((b) => b.addEventListener('click', () => { VS.file = b.dataset.n; VS.local = null; VS.info = VS.list.find((q) => q.name === VS.file); if (VS.t0 == null || !VS.fixed) vdAuto(true); else toast('Zamik ostane ' + $('vdOffIn').value + ' (kot pri prejšnjem videu). Za novega izračunaj s »Samodejno iz časa«.', 6000); renderVdList(); vdLoad(); }));
  $('vdLocal').addEventListener('change', (e) => { const f = e.target.files[0]; if (!f) return; VS.local = URL.createObjectURL(f); VS.file = f.name; VS.info = null; if (VS.t0 == null) VS.t0 = VS.r.fit0 != null ? VS.r.fit0 : VS.r.s.time[0]; renderVdList(); vdLoad(); toast('Video z računalnika se uporabi samo do zaprtja programa. Za stalno ga kopiraj v mapo za videe na NAS-u.', 7000); });
}
// samodejni zamik iz časa snemanja videa (kamera pogosto zapiše lokalni čas kot UTC, zato preizkusi več pasov)
function vdAuto(quiet) {
  const q = VS.info || VS.list.find((x) => x.name === VS.file), s = VS.r.s, f0 = VS.r.fit0 != null ? VS.r.fit0 : s.time[0];
  if (!q || !q.ct) { if (VS.t0 == null) VS.t0 = f0; if (!quiet) toast('Video nima zapisanega časa snemanja. Zamik nastavi ročno.', 6000); return false; }
  const ctFit = q.ct - 631065600; let best = null;
  for (let h = -14; h <= 14; h++) { const c = ctFit - h * 3600, d = Math.abs(c - f0); if (!best || d < best.d) best = { c, d, h }; }
  VS.t0 = best.c; vdShow();
  const fEnd = s.time[s.time.length - 1], vEnd = q.dur ? best.c + q.dur : null;
  if (!quiet && vEnd && Math.abs(vEnd - fEnd) > 20 && Math.abs(best.c - f0) > 20 && Math.abs(vEnd - fEnd - (best.c - f0)) > 15) toast('Pozor: video se konča ' + Math.round(Math.abs(vEnd - fEnd)) + ' s ' + (vEnd > fEnd ? 'za' : 'pred') + ' Karoojem. Če sta kamera in Karoo začela hkrati, je ura na kameri napačna: klikni »Začela sta hkrati«.', 9000);
  if (!quiet) toast(best.d < 600 ? 'Zamik nastavljen iz časa snemanja' + (best.h ? ' (popravek časovnega pasu ' + (best.h > 0 ? '+' : '') + best.h + ' h)' : '') + '. Preveri ga na prepoznavnem mestu.' : 'Čas snemanja videa se ne ujema s Karoojem (razlika ' + Math.round(best.d / 60) + ' min). Zamik nastavi ročno.', 7000);
  return true;
}
function vdLoad() {
  const v = $('vdVid'), url = VS.local || (VS.file && REMOTE.on ? 'video/' + encodeURIComponent(VS.file) : null);
  $('vdEmpty').classList.toggle('hidden', !!url); v.classList.toggle('hidden', !url);
  if (!url) { v.removeAttribute('src'); v.load(); vdShow(); return; }
  if (v.dataset.url !== url) { v.dataset.url = url; v.src = url; v.muted = true; }
  v.onerror = () => toast('Brskalnik tega videa ne more predvajati. Najverjetneje je v obliki H.265: pretvori ga po navodilih.', 9000);
  vdShow();
}
function vdShow() {
  if (!VS) return;
  const r = VS.r, s = r.s, v = $('vdVid'), n = s.time.length, f0 = r.fit0 != null ? r.fit0 : s.time[0];
  const vt = v && isFinite(v.currentTime) ? v.currentTime : 0, kt = VS.t0 != null ? vt + VS.t0 : null;
  $('vdOff').textContent = VS.t0 == null ? '' : 'Video zaostaja za potjo? Klikni »Video +1 s«. Prehiteva? »Video −1 s«.';
  if (document.activeElement !== $('vdOffIn')) $('vdOffIn').value = VS.t0 == null ? '' : (VS.t0 - f0 < 0 ? '−' : '') + mmss(Math.abs(VS.t0 - f0)) + ((VS.t0 - f0) % 1 ? ',' + Math.round(Math.abs(VS.t0 - f0) % 1 * 10) : '');
  let info = 'Izberi video.';
  const W = 1000, H = 120, emn = Math.min(...s.ele), emx = Math.max(...s.ele) + 1;
  const X = (i) => i / (n - 1) * W, Y = (e) => H - 6 - (e - emn) / (emx - emn) * (H - 20);
  let mk = '';
  if (kt != null) {
    const inside = kt >= s.time[0] && kt <= s.time[n - 1], x = xAtTime(s, kt);
    info = inside ? `Ta trenutek videa je na <b>km ${fmt(x / 1000, 2)}</b> poti · čas Karoo ${mmss(kt - f0)}` : kt < s.time[0] ? `Ta trenutek videa je <b>pred začetkom poti</b> (čas Karoo ${mmss(kt - f0)}). Video se bo začel predvajati pri km 0.` : 'Ta trenutek videa je <b>za koncem poti</b>.';
    if (inside) mk = `<line x1="${X(x / s.step)}" x2="${X(x / s.step)}" y1="0" y2="${H}" stroke="#fff" stroke-width="2" vector-effect="non-scaling-stroke"/>`;
    // obris z oznako
    const la = s.lat, lo = s.lon, mnla = Math.min(...la), mxla = Math.max(...la), mnlo = Math.min(...lo), mxlo = Math.max(...lo), cl = Math.cos(mnla * Math.PI / 180);
    const sc = Math.min(200 / ((mxlo - mnlo) * cl || 1e-6), 150 / ((mxla - mnla) || 1e-6)), PX = (i) => 10 + (lo[i] - mnlo) * cl * sc, PY = (i) => 160 - (la[i] - mnla) * sc;
    let d = ''; for (let i = 0; i < n; i += Math.max(1, Math.floor(n / 400))) d += (d ? ' L' : 'M') + PX(i).toFixed(1) + ',' + PY(i).toFixed(1);
    const ii = Math.round(clamp(x / s.step, 0, n - 1));
    $('vdMap').innerHTML = `<path d="${d}" fill="none" stroke="#ffc93c" stroke-width="3" stroke-linejoin="round"/><circle cx="${PX(0)}" cy="${PY(0)}" r="5" fill="#3ddc84"/>${inside ? `<circle cx="${PX(ii)}" cy="${PY(ii)}" r="8" fill="#fff" stroke="#0d1014" stroke-width="3"/>` : ''}`;
  }
  let pd = 'M0,' + H; for (let i = 0; i < n; i += Math.max(1, Math.floor(n / 600))) pd += ` L${X(i).toFixed(1)},${Y(s.ele[i]).toFixed(1)}`; pd += ` L${W},${Y(s.ele[n - 1]).toFixed(1)} L${W},${H} Z`;
  const cut = (a, b) => `<rect x="${X(a)}" width="${Math.max(0, X(b) - X(a))}" y="0" height="${H}" fill="#ff5b4d" opacity=".25"/>`;
  const c0 = VS.cut0 != null ? xAtTime(s, VS.cut0) / s.step : null, c1 = VS.cut1 != null ? xAtTime(s, VS.cut1) / s.step : null;
  $('vdProf').innerHTML = `<path d="${pd}" fill="#9aa4ae" opacity=".35"/>${c0 ? cut(0, c0) : ''}${c1 != null && c1 < n - 1 ? cut(c1, n - 1) : ''}${mk}`;
  $('vdInfo').innerHTML = info;
}
function vdTrimUi() {
  const r = VS.r, s = r.s, f0 = r.fit0 != null ? r.fit0 : s.time[0];
  $('vdTrimInfo').innerHTML = `Pot je zdaj dolga <b>${fmt(getBuilt(r).length / 1000, 2)} km</b> in se začne pri ${mmss(s.time[0] - f0)} posnetka Karoo${r.sFull ? ' (že obrezana)' : ''}.` + (s.time[0] - f0 > 5 ? ' Prej Karoo ni imel signala GPS.' : '');
  $('vdUndo').classList.toggle('hidden', !r.sFull);
}
$('vdVid').addEventListener('timeupdate', vdShow);
$('vdVid').addEventListener('seeked', vdShow);
document.querySelectorAll('#vidDlg [data-off]').forEach((b) => b.addEventListener('click', () => { if (VS.t0 == null) VS.t0 = VS.r.fit0 != null ? VS.r.fit0 : VS.r.s.time[0]; VS.t0 -= +b.dataset.off; VS.fixed = true; vdShow(); }));
document.querySelectorAll('#vidDlg [data-seek]').forEach((b) => b.addEventListener('click', () => { const v = $('vdVid'); if (v.readyState) v.currentTime = clamp(v.currentTime + +b.dataset.seek, 0, v.duration || 0); }));
$('vdOffIn').addEventListener('change', () => {
  const raw = $('vdOffIn').value.trim().replace(',', '.'), neg = /^[−-]/.test(raw), m = raw.replace(/^[−-]/, '').match(/^(\d+)(?::(\d{1,2}(?:\.\d)?))?$/);
  if (!m) { toast('Vpiši minute:sekunde, npr. 0:39 ali 0:02.'); vdShow(); return; }
  const sec = m[2] != null ? +m[1] * 60 + +m[2] : +m[1];
  VS.t0 = (VS.r.fit0 != null ? VS.r.fit0 : VS.r.s.time[0]) + (neg ? -sec : sec); VS.fixed = true; vdShow();
});
$('vdSame').addEventListener('click', () => { VS.t0 = VS.r.fit0 != null ? VS.r.fit0 : VS.r.s.time[0]; VS.fixed = true; vdShow(); toast('Zamik 0:00: video in Karoo se začneta hkrati. Preveri na prepoznavnem mestu.', 5000); });
$('vdAutoB').addEventListener('click', () => { if (!VS.file) { toast('Najprej izberi video.'); return; } vdAuto(false); VS.fixed = false; });
// klik na profil: video skoči na to mesto poti
$('vdProf').addEventListener('click', (e) => {
  if (VS.t0 == null) return; const v = $('vdVid'); if (!v.readyState) return;
  const rc = e.currentTarget.getBoundingClientRect(), s = VS.r.s, x = (e.clientX - rc.left) / rc.width * (s.time.length - 1) * s.step;
  v.currentTime = clamp(timeAtX(s, x) - VS.t0, 0, v.duration || 0);
});
$('vdCutNow0').addEventListener('click', () => { const v = $('vdVid'); if (VS.t0 == null || !v.readyState) { toast('Najprej izberi in uskladi video.'); return; } $('vdCut0').value = mmss(v.currentTime + VS.t0 - (VS.r.fit0 != null ? VS.r.fit0 : VS.r.s.time[0])); vdCutPrev(); });
$('vdCutNow1').addEventListener('click', () => { const v = $('vdVid'); if (VS.t0 == null || !v.readyState) { toast('Najprej izberi in uskladi video.'); return; } $('vdCut1').value = mmss(v.currentTime + VS.t0 - (VS.r.fit0 != null ? VS.r.fit0 : VS.r.s.time[0])); vdCutPrev(); });
function vdCutPrev() {
  const f0 = VS.r.fit0 != null ? VS.r.fit0 : VS.r.s.time[0], a = parseMmss($('vdCut0').value), b = parseMmss($('vdCut1').value);
  VS.cut0 = isFinite(a) ? f0 + a : null; VS.cut1 = isFinite(b) ? f0 + b : null; vdShow();
}
$('vdCut0').addEventListener('input', vdCutPrev); $('vdCut1').addEventListener('input', vdCutPrev);
$('vdCutGo').addEventListener('click', async () => {
  const r = VS.r, s = r.s; vdCutPrev();
  if (VS.cut0 == null && VS.cut1 == null) { toast('Vpiši, kje naj se pot začne ali konča (minute:sekunde posnetka Karoo).'); return; }
  const i0 = VS.cut0 != null ? Math.ceil(xAtTime(s, VS.cut0) / s.step) : 0, i1 = VS.cut1 != null ? Math.floor(xAtTime(s, VS.cut1) / s.step) : s.time.length - 1;
  if ((i1 - i0) * s.step < 300) { toast('Po obrezovanju bi bila pot krajša od 300 m.'); return; }
  if (!r.sFull) r.sFull = s;
  const sl = (a) => a.slice(i0, i1 + 1);
  r.s = { step: s.step, lat: sl(s.lat), lon: sl(s.lon), ele: sl(s.ele), time: sl(s.time) };
  await vdSaveRoute(r, 'Pot je obrezana: dolga je ' + fmt(r.length / 1000, 2) + ' km.');
  VS.cut0 = VS.cut1 = null; $('vdCut0').value = ''; $('vdCut1').value = ''; vdTrimUi(); vdShow();
});
$('vdUndo').addEventListener('click', async () => { const r = VS.r; if (!r.sFull) return; r.s = r.sFull; delete r.sFull; await vdSaveRoute(r, 'Obrezovanje preklicano: pot je spet cela.'); vdTrimUi(); vdShow(); });
async function vdSaveRoute(r, msg) {
  for (const k of [...built.keys()]) if (k.startsWith(r.id + '|')) built.delete(k);
  const b = getBuilt(r); r.length = b.length; r.ascent = b.ascent; r.maxGrade = b.maxGrade;
  await dbPut('routes', r); renderRoutes(); renderRouteSel(); renderTrainList(); if (msg) toast(msg, 5000);
}
$('vdSave').addEventListener('click', async () => {
  const r = VS.r;
  if (!VS.file || VS.t0 == null) { toast('Najprej izberi video.'); return; }
  if (VS.renTo && $('vdRen').checked) {
    try {
      const res = await fetch('api/video/' + encodeURIComponent(VS.file) + '?to=' + encodeURIComponent(VS.renTo), { method: 'POST' }); const j = await res.json();
      if (!res.ok) throw new Error(j.error || res.status);
      for (const q of S.routes) if (q !== r && q.video && q.video.file === VS.file) { q.video.file = j.name; await dbPut('routes', q); }
      VS.file = j.name;
    } catch (e) { toast('Preimenovanje videa ni uspelo (' + e.message + '). Video ostane z dosedanjim imenom.', 7000); }
  }
  r.video = { file: VS.file, t0: Math.round(VS.t0 * 10) / 10 };
  if (VS.local) S.vidLocal[r.id] = VS.local;
  await vdSaveRoute(r); $('vidDlg').close(); $('vdVid').pause();
  toast('Video je dodan poti »' + r.name + '«. Predvajal se bo med vožnjo po tej poti v smeri naprej.', 6000);
});
$('vdDel').addEventListener('click', async () => { const r = VS.r; if (!r.video) { $('vidDlg').close(); return; } delete r.video; delete S.vidLocal[r.id]; await vdSaveRoute(r, 'Video je odstranjen s poti.'); $('vidDlg').close(); $('vdVid').pause(); });
$('vdClose').addEventListener('click', () => { $('vidDlg').close(); $('vdVid').pause(); });
$('vidDlg').addEventListener('close', () => $('vdVid').pause());
