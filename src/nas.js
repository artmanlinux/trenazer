/* ================= ZAVIHEK NAS: posodobitev programa, nalaganje in pretvorba videov, stanje ================= */
const NAS = { sys: null, jobs: [], vids: [], up: null, poll: null };
const gb = (b) => b == null ? '–' : b >= 1e9 ? fmt(b / 1e9, 1) + ' GB' : fmt(b / 1e6, 0) + ' MB';
const dur3 = (s) => s == null ? '–' : s >= 3600 ? Math.floor(s / 3600) + ' h ' + Math.round(s % 3600 / 60) + ' min' : s >= 60 ? Math.round(s / 60) + ' min' : Math.round(s) + ' s';
function xhrPut(url, body, onp) {
  return new Promise((resolve, reject) => {
    const x = new XMLHttpRequest(); x.open('PUT', url);
    x.upload.onprogress = (e) => { if (e.lengthComputable && onp) onp(e.loaded, e.total); };
    x.onload = () => { let j = null; try { j = JSON.parse(x.responseText); } catch (e) { } if (x.status >= 200 && x.status < 300) resolve(j || {}); else reject(new Error((j && j.error) || 'NAS ' + x.status)); };
    x.onerror = () => reject(new Error('povezava z NAS-om je prekinjena'));
    x.onabort = () => reject(new Error('preklicano'));
    NAS.xhr = x; x.send(body);
  });
}
async function nasLoad() {
  if (!REMOTE.on) return;
  try { [NAS.sys, NAS.jobs, NAS.vids] = await Promise.all([rGet('sys'), rGet('jobs'), rGet('videos').then((j) => j.list || [])]); }
  catch (e) { NAS.sys = null; }
}
async function renderNas() {
  if (!REMOTE.on) {
    $('nasBody').innerHTML = `<section class="card">${empty('Program ni odprt z NAS-a, zato tega zavihka ne more uporabljati. Odpri ga na naslovu NAS-a, npr. https://192.168.8.198:9443.')}</section>`; return;
  }
  await nasLoad(); nasDraw();
  clearInterval(NAS.poll);
  NAS.poll = setInterval(async () => {
    if ($('nas').classList.contains('hidden')) { clearInterval(NAS.poll); return; }
    if (NAS.jobs.some((j) => j.st === 'run' || j.st === 'wait') || NAS.up) { await nasLoad(); nasDrawJobs(); nasDrawVids(); }
  }, 2000);
}
function nasDraw() {
  const s = NAS.sys;
  if (!s) { $('nasBody').innerHTML = `<section class="card">${empty('NAS ne odgovarja. Preveri, ali kontejner trenazer-app teče.')}</section>`; return; }
  const oldSrv = !s.version || +s.version < 3;
  const warn = [];
  if (!s.www) warn.push('Mapa programa na NAS-u je samo za branje, zato posodobitev iz programa ne deluje.');
  if (!s.videoDir) warn.push('Mapa za videe ni povezana s programom.');
  else if (!s.video) warn.push('Mapa za videe je samo za branje, zato nalaganje in pretvorba ne delujeta.');
  if (!s.ffmpeg) warn.push('Na NAS-u ni programa ffmpeg, zato pretvorba ne deluje (nalaganje deluje).');
  $('nasBody').innerHTML = `
  ${warn.length ? `<div class="note" style="flex-direction:column;gap:4px;color:#ffd77a;background:#2a2414"><b>Za vse funkcije posodobi docker-compose (verzija 8):</b>${warn.map((w) => '<span>• ' + w + '</span>').join('')}</div>` : ''}
  <div class="agrid2">
    <section class="card"><h2>Posodobitev programa</h2>
      <div class="kv3"><div style="flex:1"><small>Program</small><b style="font-size:24px">${esc((s.app || '?').split(' · ')[0])}</b><em>${esc((s.app || '').split(' · ')[1] || '')}</em></div><div style="flex:1"><small>Strežnik (server.js)</small><b style="font-size:24px">${esc(s.version)}</b><em>teče ${dur3(s.uptime)}</em></div></div>
      <div class="sub" style="font-size:13px">Izberi novo <code>trenazer.html</code> (in po potrebi <code>server.js</code>), npr. iz GitHuba ali iz klepeta. Program datoteko preveri, staro verzijo shrani za povrnitev in se po posodobitvi sam znova naloži.</div>
      <label class="btn" style="display:flex;align-items:center;justify-content:center;cursor:pointer;${s.www ? '' : 'opacity:.5;pointer-events:none'}">Izberi datoteke …<input type="file" id="upApp" accept=".html,.js" multiple hidden></label>
      <div id="upAppInfo"></div>
      <div class="row" style="flex-wrap:wrap;gap:8px">${s.prev && s.prev.html ? `<button class="btn" id="rbHtml">Povrni prejšnji program (${esc(String(s.prev.html).split(' · ')[0])})</button>` : ''}${s.prev && s.prev.js ? '<button class="btn" id="rbJs">Povrni prejšnji strežnik</button>' : ''}</div>
    </section>
    <section class="card"><h2>Stanje NAS-a</h2>
      <div class="kv3"><div style="flex:1"><small>Prostor za videe</small><b style="font-size:24px">${gb(s.free && s.free.video)}</b><em>prosto</em></div><div style="flex:1"><small>Pretvorba videov</small><b style="font-size:24px;color:${s.ffmpeg ? '#3ddc84' : '#ff8a8d'}">${s.ffmpeg ? 'deluje' : 'ni na voljo'}</b><em>ffmpeg</em></div></div>
      <div id="syncSt2" style="font-size:14px"></div>
    </section>
  </div>
  <section class="card"><h2>Naloži video</h2>
    <div class="sub" style="font-size:13px">Izberi originalne datoteke s kamere. Če jih je več (kamera je posnetek razdelila), jih program združi v en video. Pretvorba teče na NAS-u v ozadju; program lahko med tem normalno uporabljaš, zapreti pa ne smeš samo med nalaganjem.</div>
    <label class="btn primary" style="display:flex;align-items:center;justify-content:center;cursor:pointer;${s.video ? '' : 'opacity:.5;pointer-events:none'}">Izberi video …<input type="file" id="upVid" accept="video/*,.mp4,.mov" multiple hidden></label>
    <div id="upVidOpt"></div><div id="upVidProg"></div>
  </section>
  <section class="card"><div class="row between"><h2>Pretvorbe</h2><span class="sub" style="font-size:13px">tečejo ena za drugo</span></div><div id="nasJobs"></div></section>
  <section class="card"><h2>Videi na NAS-u</h2><div id="nasVids"></div></section>`;
  if ($('rbHtml')) $('rbHtml').addEventListener('click', () => nasRollback('trenazer.html'));
  if ($('rbJs')) $('rbJs').addEventListener('click', () => nasRollback('server.js'));
  $('upApp').addEventListener('change', (e) => { nasPickApp([...e.target.files]); e.target.value = ''; });
  $('upVid').addEventListener('change', (e) => { nasPickVid([...e.target.files]); e.target.value = ''; });
  syncStatus(); const s2 = $('syncSt'); if (s2) $('syncSt2').innerHTML = s2.innerHTML;
  nasDrawJobs(); nasDrawVids();
}
/* ---------- posodobitev programa ---------- */
let APPF = [];
async function nasPickApp(files) {
  APPF = [];
  for (const f of files) {
    if (f.name === 'trenazer.html' || /\.html?$/i.test(f.name)) { const t = await f.text(); const m = t.match(/const APP_VERSION = '([^']*)'/); APPF.push({ f, kind: 'trenazer.html', ver: m ? m[1] : null, ok: !!m }); }
    else if (/\.js$/i.test(f.name)) { const t = await f.text(); const m = t.match(/const VERSION = '([^']*)'/); APPF.push({ f, kind: 'server.js', ver: m ? m[1] : null, ok: /Trenažer/.test(t) }); }
  }
  APPF.sort((a, b) => (a.kind === 'server.js' ? -1 : 1));
  const cur = NAS.sys || {};
  $('upAppInfo').innerHTML = APPF.length ? `<div style="display:flex;flex-direction:column;gap:6px">${APPF.map((q) => `<div class="note" style="${q.ok ? '' : 'color:#ff8a8d'}">${q.ok ? `<b>${q.kind}</b>&nbsp;· nova verzija <b>${esc((q.ver || '?').split(' · ')[0])}</b>${q.kind === 'trenazer.html' ? ' (zdaj ' + esc((cur.app || '?').split(' · ')[0]) + ')' : ' (zdaj ' + esc(cur.version || '?') + ')'}` : esc(q.f.name) + ': to ni datoteka programa Trenažer'}</div>`).join('')}
    ${APPF.every((q) => q.ok) ? '<button class="btn primary big" id="upAppGo">Posodobi</button>' : ''}<div id="upAppProg" class="sub" style="font-size:13px"></div></div>` : empty('Izberi trenazer.html ali server.js.');
  if ($('upAppGo')) $('upAppGo').addEventListener('click', nasUpdate);
}
async function waitServer(oldUptime, ms = 30000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    await new Promise((r) => setTimeout(r, 1000));
    try { const j = await rGet('sys'); if (j && (j.uptime < 20 || j.uptime < oldUptime)) return j; } catch (e) { }
  }
  return null;
}
async function nasUpdate() {
  if (R.on) { toast('Med vožnjo ne posodabljaj programa. Najprej končaj ali prekini vožnjo.'); return; }
  $('upAppGo').disabled = true; let reload = false;
  try {
    for (const q of APPF) {
      $('upAppProg').textContent = 'Nalagam ' + q.kind + ' …';
      const up0 = (NAS.sys || {}).uptime || 1e9;
      const j = await xhrPut('api/upload/app?file=' + q.kind, q.f);
      if (j.restart) { $('upAppProg').textContent = 'Strežnik se znova zaganja …'; const s = await waitServer(up0 + 5, 90000); if (!s) throw new Error('strežnik se po posodobitvi ni oglasil v 30 s. Preveri kontejner trenazer-app na NAS-u.'); NAS.sys = s; }
      if (q.kind === 'trenazer.html') reload = true;
    }
    if (reload) { $('upAppProg').textContent = 'Posodobljeno. Program se znova nalaga …'; LS.set('justUpdated', APPF.find((q) => q.kind === 'trenazer.html').ver); setTimeout(() => location.reload(), 1200); }
    else { toast('Strežnik je posodobljen.'); renderNas(); }
  } catch (e) { $('upAppProg').innerHTML = '<span style="color:#ff8a8d">Posodobitev ni uspela: ' + esc(e.message) + '</span>'; $('upAppGo').disabled = false; }
}
async function nasRollback(f) {
  if (R.on) { toast('Med vožnjo ne menjaj verzije.'); return; }
  try {
    const up0 = (NAS.sys || {}).uptime || 1e9;
    const r = await fetch('api/rollback?file=' + f, { method: 'POST' }); const j = await r.json(); if (!r.ok) throw new Error(j.error || r.status);
    if (j.restart) { toast('Povrnjen prejšnji strežnik, znova se zaganja …'); await waitServer(up0 + 5, 90000); renderNas(); }
    else { toast('Povrnjen program ' + (j.app || '') + '. Nalagam …'); setTimeout(() => location.reload(), 1000); }
  } catch (e) { toast('Povrnitev ni uspela: ' + e.message, 6000); }
}
/* ---------- nalaganje videa ---------- */
let VIDF = [];
function nasPickVid(files) {
  VIDF = files.filter((f) => /\.(mp4|mov|m4v)$/i.test(f.name)).sort((a, b) => a.name.localeCompare(b.name));
  if (!VIDF.length) { toast('Izberi video (.mp4 ali .mov).'); return; }
  const tot = VIDF.reduce((u, f) => u + f.size, 0), base = VIDF[0].name.replace(/\.[^.]+$/, '');
  const free = NAS.sys && NAS.sys.free ? NAS.sys.free.video : null;
  $('upVidOpt').innerHTML = `<div style="display:flex;flex-direction:column;gap:6px">${VIDF.map((f) => `<div class="note"><b>${esc(f.name)}</b>&nbsp;· ${gb(f.size)}</div>`).join('')}</div>
    ${free != null && tot * 1.3 > free ? `<div class="note" style="color:#ff8a8d">Na NAS-u je prosto samo ${gb(free)}, potrebno pa je približno ${gb(tot * 1.3)}.</div>` : ''}
    <label class="row" style="gap:10px;font-size:15px"><input type="checkbox" id="uvConv" ${NAS.sys.ffmpeg ? 'checked' : 'disabled'} style="width:20px;height:20px;accent-color:var(--acc)"> Po nalaganju pretvori za trenažer${VIDF.length > 1 ? ' in združi v en video' : ''}</label>
    <div class="fields"><label class="field">Kakovost<select id="uvFps" class="inp" style="height:44px;color:var(--ink)"><option value="60" selected>60 sličic · 1080p (priporočeno)</option><option value="30">30 sličic · 1080p (najmanjši)</option><option value="0">Sličice kot kamera (npr. 120)</option></select></label>
      <label class="field">Ime novega videa<span class="inp"><input id="uvName" list="uvRoutes" value="${esc(base)}-trenazer" placeholder="npr. ime poti"><span>.mp4</span></span><datalist id="uvRoutes">${S.routes.map((r) => `<option value="${esc(vidSlug(r.name))}">${esc(r.name)}</option>`).join('')}</datalist><span class="sub" style="font-size:12px">Izbereš lahko ime ene od poti.</span></label></div>
    <label class="row" style="gap:10px;font-size:15px"><input type="checkbox" id="uvDel" checked style="width:20px;height:20px;accent-color:var(--acc)"> Po uspešni pretvorbi izbriši originalne datoteke</label>
    <div class="sub" style="font-size:12px">Ocena: nalaganje po omrežnem kablu približno ${dur3(tot / 80e6)}, po WiFi lahko večkrat dlje. Pretvorba na NAS-u traja približno 2–4-krat dlje od videa.</div>
    <button class="btn primary big" id="uvGo">Naloži${NAS.sys.ffmpeg ? ' in pretvori' : ''}</button>`;
  const upd = () => { $('uvGo').textContent = $('uvConv').checked ? 'Naloži in pretvori' : 'Naloži'; $('uvDel').closest('label').style.opacity = $('uvConv').checked ? 1 : 0.4; };
  $('uvConv').addEventListener('change', upd); upd();
  $('uvGo').addEventListener('click', nasUploadVid);
}
window.addEventListener('beforeunload', (e) => { if (NAS.up) { e.preventDefault(); e.returnValue = ''; } });
async function nasUploadVid() {
  const conv = $('uvConv').checked, fps = +$('uvFps').value, out = $('uvName').value.trim() || 'video-trenazer', del = $('uvDel').checked;
  const tot = VIDF.reduce((u, f) => u + f.size, 0); let doneB = 0; const names = [], t0 = Date.now();
  $('uvGo').disabled = true; NAS.up = true;
  try {
    for (const f of VIDF) {
      const j = await xhrPut('api/upload/video?name=' + encodeURIComponent(f.name), f, (l) => {
        const b = doneB + l, sp = b / Math.max(1, (Date.now() - t0) / 1000), left = (tot - b) / Math.max(1, sp);
        $('upVidProg').innerHTML = `<div class="wobar" style="height:14px"><i style="width:${(b / tot * 100).toFixed(1)}%"></i></div><div class="row between sub" style="font-size:13px"><span>Nalagam ${esc(f.name)} · ${gb(b)} od ${gb(tot)} (${Math.round(b / tot * 100)} %)</span><span>${fmt(sp * 8 / 1e6, 0)} Mbit/s · še ${dur3(left)}</span></div><button class="btn" id="uvStop" style="height:34px;align-self:flex-start">Prekliči nalaganje</button>`;
        const st = $('uvStop'); if (st && !st.dataset.b) { st.dataset.b = 1; st.addEventListener('click', () => NAS.xhr && NAS.xhr.abort()); }
      });
      names.push(j.name); doneB += f.size;
    }
    NAS.up = null;
    if (conv) {
      const r = await fetch('api/convert', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ inputs: names, out, fps, del }) });
      const j = await r.json(); if (!r.ok) throw new Error(j.error || r.status);
      $('upVidProg').innerHTML = `<div class="note">Naloženo. Pretvorba v <b>${esc(j.out)}</b> teče na NAS-u – napredek je spodaj pri Pretvorbah. Program lahko zdaj zapreš.</div>`;
    } else $('upVidProg').innerHTML = `<div class="note">Naloženo: ${names.map(esc).join(', ')}. Video zdaj dodaš poti v Knjižnici.</div>`;
    $('upVidOpt').innerHTML = ''; VIDF = [];
    await nasLoad(); nasDrawJobs(); nasDrawVids();
  } catch (e) {
    NAS.up = null; $('uvGo').disabled = false;
    $('upVidProg').innerHTML = `<div class="note" style="color:#ff8a8d">Nalaganje ni uspelo: ${esc(e.message)}</div>`;
  }
}
/* ---------- pretvorbe in videi ---------- */
function nasDrawJobs() {
  const el = $('nasJobs'); if (!el) return;
  const js = NAS.jobs.slice().reverse();
  el.innerHTML = js.length ? js.map((j) => {
    const pct = j.dur ? clamp(j.done / j.dur, 0, 1) : 0, eta = j.speed ? (j.dur - j.done) / j.speed : null;
    const st = { wait: ['čaka', '#9aa4ae'], run: ['pretvarjam', '#ffc93c'], ok: ['končano', '#3ddc84'], err: ['napaka', '#ff8a8d'], cancel: ['preklicano', '#9aa4ae'] }[j.st] || [j.st, '#9aa4ae'];
    return `<div class="note" style="flex-direction:column;gap:6px;align-items:stretch">
      <div class="row between" style="flex-wrap:wrap"><span><b>${esc(j.out)}</b> <span class="sub" style="font-size:12px">iz ${j.inputs.map(esc).join(' + ')} · ${j.fps ? j.fps + ' sličic' : 'sličice kot kamera'}</span></span><b style="color:${st[1]}">${st[0]}</b></div>
      ${j.st === 'run' || j.st === 'wait' ? `<div class="wobar" style="height:12px"><i style="width:${(pct * 100).toFixed(1)}%"></i></div><div class="row between sub" style="font-size:13px"><span>${Math.round(pct * 100)} % · ${mmss(j.done)} od ${mmss(j.dur)}</span><span>${j.speed ? 'hitrost ' + fmt(j.speed, 2) + '× · še ' + dur3(eta) : j.st === 'wait' ? 'čaka na prejšnjo' : 'začenjam …'}</span><button class="btn" data-cancel="${esc(j.id)}" style="height:30px;font-size:13px">Prekliči</button></div>` : ''}
      ${j.st === 'ok' ? `<span class="sub" style="font-size:13px">${gb(j.size)} · trajalo ${dur3((j.t1 - j.t0) / 1000)}${j.del ? ' · originali izbrisani' : ''}. Video zdaj izbereš pri poti: Knjižnica → Poti → Dodaj video.</span>` : ''}
      ${j.st === 'err' ? `<pre style="white-space:pre-wrap;font-size:12px;color:#ff8a8d;margin:0">${esc(j.err || '')}</pre>` : ''}</div>`;
  }).join('') : '<div class="sub">Ni pretvorb. Pretvorbe se po ponovnem zagonu NAS-a pozabijo, pretvorjeni videi pa ostanejo.</div>';
  el.querySelectorAll('[data-cancel]').forEach((b) => b.addEventListener('click', async () => { await fetch('api/jobs/' + b.dataset.cancel, { method: 'DELETE' }); await nasLoad(); nasDrawJobs(); }));
}
function nasDrawVids() {
  const el = $('nasVids'); if (!el) return;
  const used = (n) => S.routes.filter((r) => r.video && r.video.file === n).map((r) => r.name);
  const busy = (n) => NAS.jobs.some((j) => (j.st === 'run' || j.st === 'wait') && (j.inputs.includes(n) || j.out === n));
  el.innerHTML = NAS.vids.length ? NAS.vids.map((q) => { const u = used(q.name), hevc = /hvc1|hev1/.test(q.codec || ''); return `<div class="note" style="flex-wrap:wrap;justify-content:space-between;gap:8px">
      <span style="flex:1;min-width:240px"><b>${esc(q.name)}</b><br><span class="sub" style="font-size:12px">${q.dur ? mmss(q.dur) + ' · ' : ''}${gb(q.size)} · ${hevc ? 'H.265' : q.codec === 'avc1' ? 'H.264' : esc(q.codec || '?')}${q.ct ? ' · posneto ' + new Date(q.ct * 1000).toLocaleString('sl-SI') : ''}</span><br><span style="font-size:12px;color:${u.length ? '#3ddc84' : '#7d8792'}">${u.length ? '🎬 ' + u.map(esc).join(', ') : 'ni dodan nobeni poti'}</span></span>
      <span class="row" style="gap:6px">${NAS.sys.ffmpeg && !busy(q.name) ? `<button class="btn" data-conv="${esc(q.name)}" style="height:34px">Pretvori</button>` : ''}${busy(q.name) ? '<span class="sub" style="font-size:13px">v pretvorbi</span>' : `<button class="btn danger" data-del="${esc(q.name)}" style="height:34px">Izbriši</button>`}</span></div>`; }).join('') : '<div class="sub">V mapi za videe ni nobenega videa.</div>';
  el.querySelectorAll('[data-del]').forEach((b) => b.addEventListener('click', async () => {
    const n = b.dataset.del, u = used(n);
    if (!b.dataset.armed) { b.dataset.armed = 1; b.textContent = u.length ? 'Uporablja ga pot! Res izbriši?' : 'Res izbriši?'; setTimeout(() => { if (b.isConnected) { delete b.dataset.armed; b.textContent = 'Izbriši'; } }, 3500); return; }
    const r = await fetch('api/video/' + encodeURIComponent(n), { method: 'DELETE' }); const j = await r.json().catch(() => ({}));
    if (!r.ok) toast('Brisanje ni uspelo: ' + (j.error || r.status)); else toast('Izbrisano: ' + n);
    await nasLoad(); nasDrawVids();
  }));
  el.querySelectorAll('[data-conv]').forEach((b) => b.addEventListener('click', async () => {
    const n = b.dataset.conv;
    const r = await fetch('api/convert', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ inputs: [n], out: n.replace(/\.[^.]+$/, '') + '-60', fps: 60, del: false }) });
    const j = await r.json(); if (!r.ok) { toast('Pretvorba ni mogoča: ' + (j.error || r.status)); return; }
    toast('Pretvorba v ' + j.out + ' (60 sličic) se je začela. Original ostane.', 6000); await nasLoad(); nasDrawJobs(); nasDrawVids();
  }));
}
if (LS.get('justUpdated', null)) { const v = LS.get('justUpdated', null); LS.set('justUpdated', null); setTimeout(() => toast('Program je posodobljen na verzijo ' + String(v).split(' · ')[0] + '.', 6000), 1500); }
