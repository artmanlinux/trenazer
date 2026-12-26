// Trenažer – majhen strežnik za NAS: streže program in shranjuje podatke družine.
// Brez dodatnih knjižnic, samo Node.js.
//   /                      -> trenazer.html
//   /api/ping              -> { ok, version }
//   /api/kv/<ključ>        -> GET / PUT  (profiles, workouts …)
//   /api/col/<zbirka>      -> GET seznam (pri rides brez podrobnih podatkov »s«)
//   /api/col/<zbirka>/<id> -> GET / PUT / DELETE  (zbirki: routes, rides)
//   /api/videos            -> seznam videov v mapi VIDEO (ime, velikost, trajanje, čas snemanja, kodek)
//   /video/<ime>           -> video (s podporo za skakanje po posnetku)
//   /api/sys               -> stanje NAS-a (verziji, ffmpeg, prostor, ali se da pisati v mape)
//   /api/upload/video?name -> PUT: nalaganje videa
//   /api/video/<ime>       -> DELETE: izbris videa / POST ?to=<novo ime>: preimenovanje
//   /api/convert           -> POST { inputs, out, fps, crf, del }: pretvorba videa (ffmpeg, v ozadju)
//   /api/jobs[/<id>]       -> GET seznam pretvorb / DELETE prekliči
//   /api/upload/app?file   -> PUT: nova verzija trenazer.html ali server.js (preveri, shrani prejšnjo)
//   /api/rollback?file     -> POST: povrni prejšnjo verzijo
'use strict';
const http = require('http');
const { spawn, spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const WWW = process.env.WWW || '/srv';
const DATA = process.env.DATA || '/data';
const PORT = +(process.env.PORT || 8080);
const VIDEO = process.env.VIDEO || '/video';
const VERSION = '5';
const FFMPEG = process.env.FFMPEG || 'ffmpeg';
const COLS = ['routes', 'rides'];
const okId = (s) => /^[A-Za-z0-9_.-]{1,80}$/.test(s) && !s.startsWith('.');

for (const c of COLS) fs.mkdirSync(path.join(DATA, c), { recursive: true });
fs.mkdirSync(path.join(DATA, 'kv'), { recursive: true });

function send(res, code, body, type) {
  const isBuf = Buffer.isBuffer(body);
  const data = isBuf ? body : typeof body === 'string' ? body : JSON.stringify(body);
  res.writeHead(code, { 'Content-Type': type || 'application/json; charset=utf-8', 'Cache-Control': 'no-cache' });
  res.end(data);
}
function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const parts = []; let n = 0;
    req.on('data', (c) => { n += c.length; if (n > limit) { reject(new Error('too large')); req.destroy(); } else parts.push(c); });
    req.on('end', () => resolve(Buffer.concat(parts)));
    req.on('error', reject);
  });
}
function writeAtomic(file, buf) {
  const tmp = file + '.tmp' + process.pid;
  fs.writeFileSync(tmp, buf);
  fs.renameSync(tmp, file);
}
// Iz MP4/MOV prebere čas snemanja, trajanje in kodek (atom moov → mvhd, stsd), brez branja celega videa.
const vinfoCache = new Map();
function videoInfo(file) {
  const st = fs.statSync(file), key = file + '|' + st.size + '|' + st.mtimeMs;
  if (vinfoCache.has(key)) return vinfoCache.get(key);
  const out = { name: path.basename(file), size: st.size, mtime: st.mtimeMs, ct: null, dur: null, codec: null };
  const fd = fs.openSync(file, 'r');
  try {
    let off = 0; const h = Buffer.alloc(16);
    while (off < st.size) {
      if (fs.readSync(fd, h, 0, 16, off) < 8) break;
      let size = h.readUInt32BE(0); const type = h.toString('latin1', 4, 8); let hdr = 8;
      if (size === 1) { size = Number(h.readBigUInt64BE(8)); hdr = 16; } else if (size === 0) size = st.size - off;
      if (size < 8) break;
      if (type === 'moov' && size < 200e6) {
        const m = Buffer.alloc(size); fs.readSync(fd, m, 0, size, off);
        const i = m.indexOf('mvhd', 0, 'latin1');
        if (i > 0) {
          const v = m[i + 4], b = i + 8;
          const ct = v === 1 ? Number(m.readBigUInt64BE(b)) : m.readUInt32BE(b);
          const ts = v === 1 ? m.readUInt32BE(b + 16) : m.readUInt32BE(b + 8);
          const du = v === 1 ? Number(m.readBigUInt64BE(b + 20)) : m.readUInt32BE(b + 12);
          if (ct > 2082844800) out.ct = ct - 2082844800; // sekunde od 1904 → Unix
          if (ts) out.dur = du / ts;
        }
        const j = m.indexOf('stsd', 0, 'latin1');
        if (j > 0) out.codec = m.toString('latin1', j + 16, j + 20);
        break;
      }
      off += size;
    }
  } catch (e) { /* ni MP4 */ } finally { fs.closeSync(fd); }
  vinfoCache.set(key, out);
  return out;
}
const MIME = { '.mov': 'video/quicktime', '.m4v': 'video/mp4', '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.mp4': 'video/mp4', '.png': 'image/png', '.svg': 'image/svg+xml' };


/* ---------- upravljanje: posodobitve, nalaganje in pretvorba videov ---------- */
const hasFfmpeg = () => { try { return spawnSync(FFMPEG, ['-version'], { timeout: 5000 }).status === 0; } catch (e) { return false; } };
let FF = null; // preveri enkrat ob prvi zahtevi
const canWrite = (dir) => { try { fs.accessSync(dir, fs.constants.W_OK); const t = path.join(dir, '.test' + process.pid); fs.writeFileSync(t, ''); fs.unlinkSync(t); return true; } catch (e) { return false; } };
const freeBytes = (dir) => { try { const st = fs.statfsSync(dir); return st.bavail * st.bsize; } catch (e) { return null; } };
const appVersion = (f) => { try { const m = fs.readFileSync(f, 'utf8').match(/const APP_VERSION = '([^']*)'/); return m ? m[1] : null; } catch (e) { return null; } };
const cleanName = (n) => String(n || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9_.-]+/g, '-').replace(/^[-.]+/, '').slice(0, 120);
function streamTo(req, file) {
  return new Promise((resolve, reject) => {
    const out = fs.createWriteStream(file); let n = 0;
    req.on('data', (c) => { n += c.length; });
    req.pipe(out);
    out.on('finish', () => resolve(n)); out.on('error', reject);
    req.on('aborted', () => { out.destroy(); reject(new Error('prekinjeno')); });
    req.on('error', reject);
  });
}
const JOBS = []; let jobSeq = 0;
function runNext() {
  if (JOBS.some((j) => j.st === 'run')) return;
  const j = JOBS.find((x) => x.st === 'wait'); if (!j) return;
  j.st = 'run'; j.t0 = Date.now();
  const tmp = path.join(VIDEO, '.pretvorba-' + j.id + '.mp4');
  const args = ['-y', '-hide_banner', '-nostats', '-progress', 'pipe:1'];
  if (j.inputs.length > 1) {
    j.list = path.join(VIDEO, '.seznam-' + j.id + '.txt');
    fs.writeFileSync(j.list, j.inputs.map((n) => "file '" + path.join(VIDEO, n).replace(/'/g, "'\\''") + "'").join('\n') + '\n');
    args.push('-f', 'concat', '-safe', '0', '-i', j.list);
  } else args.push('-i', path.join(VIDEO, j.inputs[0]));
  const vf = []; if (j.fps) vf.push('fps=' + j.fps); vf.push("scale=-2:'min(1080,ih)'");
  const ct0 = videoInfo(path.join(VIDEO, j.inputs[0])).ct; // čas snemanja prvega dela (pri združevanju se sicer izgubi)
  args.push('-map', '0:v:0', '-map_metadata', '0', ...(ct0 ? ['-metadata', 'creation_time=' + new Date(ct0 * 1000).toISOString()] : []), '-an', '-vf', vf.join(','), '-c:v', 'libx264', '-preset', 'veryfast', '-crf', String(j.crf || 24),
    '-profile:v', 'high', '-pix_fmt', 'yuv420p', '-g', String((j.fps || 60)), '-movflags', '+faststart', tmp);
  // nižja prednost: pretvorba porabi prosto moč, druge aplikacije na NAS-u imajo prednost
  const useNice = spawnSync('nice', ['-n', '0', 'true']).status === 0;
  const p = useNice ? spawn('nice', ['-n', '15', FFMPEG, ...args]) : spawn(FFMPEG, args); j.pid = p.pid; j.proc = p; let buf = '', err = '';
  p.stdout.on('data', (d) => {
    buf += d; let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
      const m = line.match(/^out_time_(?:us|ms)=(\d+)/); if (m && j.dur) j.done = Math.min(j.dur, +m[1] / 1e6);
      const sp = line.match(/^speed=\s*([\d.]+)x/); if (sp) j.speed = +sp[1];
    }
  });
  p.stderr.on('data', (d) => { err = (err + d).slice(-4000); });
  p.on('close', (code) => {
    j.proc = null; if (j.list) try { fs.unlinkSync(j.list); } catch (e) { }
    if (j.st === 'cancel') { try { fs.unlinkSync(tmp); } catch (e) { } }
    else if (code === 0) {
      fs.renameSync(tmp, path.join(VIDEO, j.out)); j.st = 'ok'; j.done = j.dur; j.size = fs.statSync(path.join(VIDEO, j.out)).size;
      if (j.del) for (const n of j.inputs) if (n !== j.out) try { fs.unlinkSync(path.join(VIDEO, n)); } catch (e) { }
    } else { j.st = 'err'; j.err = err.split('\n').filter(Boolean).slice(-4).join('\n'); try { fs.unlinkSync(tmp); } catch (e) { } }
    j.t1 = Date.now(); runNext();
  });
  p.on('error', (e) => { j.st = 'err'; j.err = 'ffmpeg ni na voljo: ' + e.message; j.proc = null; runNext(); });
}
const jobOut = (j) => ({ id: j.id, inputs: j.inputs, out: j.out, st: j.st, dur: j.dur, done: j.done || 0, speed: j.speed || null, t0: j.t0 || null, t1: j.t1 || null, err: j.err || null, size: j.size || null, fps: j.fps, del: j.del });
async function manage(req, res, kind, name, url) {
  if (kind === 'sys' && req.method === 'GET') {
    if (FF === null) FF = hasFfmpeg();
    return send(res, 200, { version: VERSION, app: appVersion(path.join(WWW, 'trenazer.html')), prev: { html: fs.existsSync(path.join(WWW, '.trenazer.html.prev')) ? appVersion(path.join(WWW, '.trenazer.html.prev')) || '?' : null, js: fs.existsSync(path.join(WWW, '.server.js.prev')) },
      ffmpeg: FF, www: canWrite(WWW), video: fs.existsSync(VIDEO) && canWrite(VIDEO), videoDir: fs.existsSync(VIDEO), free: { video: fs.existsSync(VIDEO) ? freeBytes(VIDEO) : null, data: freeBytes(DATA) }, uptime: process.uptime() });
  }
  if (kind === 'upload' && name === 'video' && req.method === 'PUT') {
    const n = cleanName(url.searchParams.get('name'));
    if (!/\.(mp4|mov|m4v)$/i.test(n)) return send(res, 400, { error: 'samo .mp4, .mov ali .m4v' });
    if (!canWrite(VIDEO)) return send(res, 403, { error: 'mapa za videe je samo za branje (posodobi docker-compose)' });
    const tmp = path.join(VIDEO, '.nalaganje-' + n);
    try { await streamTo(req, tmp); } catch (e) { try { fs.unlinkSync(tmp); } catch (e2) { } return send(res, 400, { error: 'nalaganje ni uspelo: ' + e.message }); }
    fs.renameSync(tmp, path.join(VIDEO, n));
    return send(res, 200, { ok: true, name: n, info: videoInfo(path.join(VIDEO, n)) });
  }
  if (kind === 'video' && name && req.method === 'POST') {
    if (!/^[^/\\]{1,200}$/.test(name) || name.startsWith('.')) return send(res, 400, { error: 'ime' });
    let to = cleanName(url.searchParams.get('to')); if (!to) return send(res, 400, { error: 'novo ime' });
    const ext = (name.match(/\.(mp4|mov|m4v)$/i) || ['.mp4'])[0]; if (!/\.(mp4|mov|m4v)$/i.test(to)) to += ext.toLowerCase();
    const f = path.join(VIDEO, name), t = path.join(VIDEO, to);
    if (!fs.existsSync(f)) return send(res, 404, { error: 'ni' });
    if (to === name) return send(res, 200, { ok: true, name: to });
    if (fs.existsSync(t)) return send(res, 409, { error: 'video z imenom ' + to + ' že obstaja' });
    if (JOBS.some((j) => (j.st === 'run' || j.st === 'wait') && (j.inputs.includes(name) || j.out === name))) return send(res, 409, { error: 'video se pretvarja' });
    if (!canWrite(VIDEO)) return send(res, 403, { error: 'mapa za videe je samo za branje' });
    fs.renameSync(f, t); return send(res, 200, { ok: true, name: to });
  }
  if (kind === 'video' && name && req.method === 'DELETE') {
    if (!/^[^/\\]{1,200}$/.test(name) || name.startsWith('.') || !/\.(mp4|mov|m4v)$/i.test(name)) return send(res, 400, { error: 'ime' });
    const f = path.join(VIDEO, name); if (!fs.existsSync(f)) return send(res, 404, { error: 'ni' });
    if (JOBS.some((j) => (j.st === 'run' || j.st === 'wait') && (j.inputs.includes(name) || j.out === name))) return send(res, 409, { error: 'video se pretvarja' });
    fs.unlinkSync(f); return send(res, 200, { ok: true });
  }
  if (kind === 'convert' && req.method === 'POST') {
    const b = JSON.parse(await readBody(req, 1e5));
    const inputs = (b.inputs || []).filter((n) => typeof n === 'string' && !n.startsWith('.') && !/[/\\]/.test(n) && fs.existsSync(path.join(VIDEO, n)));
    if (!inputs.length) return send(res, 400, { error: 'ni vhodnih videov' });
    let out = cleanName(b.out || inputs[0].replace(/\.[^.]+$/, '') + '-trenazer'); if (!/\.mp4$/i.test(out)) out += '.mp4';
    if (inputs.includes(out)) out = out.replace(/\.mp4$/i, '-1.mp4');
    if (FF === null) FF = hasFfmpeg(); if (!FF) return send(res, 503, { error: 'na NAS-u ni programa ffmpeg (posodobi docker-compose)' });
    const dur = inputs.reduce((u, n) => u + (videoInfo(path.join(VIDEO, n)).dur || 0), 0);
    const j = { id: String(++jobSeq), inputs, out, st: 'wait', dur, fps: [0, 30, 60].includes(+b.fps) ? +b.fps : 60, crf: clampN(+b.crf || 24, 18, 32), del: !!b.del, t: Date.now() };
    JOBS.push(j); runNext(); return send(res, 200, jobOut(j));
  }
  if (kind === 'jobs') {
    if (req.method === 'GET') return send(res, 200, JOBS.slice(-20).map(jobOut));
    if (req.method === 'DELETE' && name) { const j = JOBS.find((x) => x.id === name); if (!j) return send(res, 404, { error: 'ni' }); if (j.st === 'run' && j.proc) { j.st = 'cancel'; j.proc.kill('SIGTERM'); } else if (j.st === 'wait') j.st = 'cancel'; return send(res, 200, jobOut(j)); }
  }
  if (kind === 'upload' && name === 'app' && req.method === 'PUT') {
    const f = url.searchParams.get('file'); if (f !== 'trenazer.html' && f !== 'server.js') return send(res, 400, { error: 'samo trenazer.html ali server.js' });
    if (!canWrite(WWW)) return send(res, 403, { error: 'mapa programa je samo za branje (posodobi docker-compose)' });
    const b = await readBody(req, 50e6), tmp = path.join(WWW, '.novo-' + f);
    if (f === 'trenazer.html') { const t = b.toString('utf8'); if (!/const APP_VERSION = '/.test(t) || !/<script>/.test(t)) return send(res, 400, { error: 'to ni datoteka programa Trenažer' }); }
    fs.writeFileSync(tmp, b);
    if (f === 'server.js') { const chk = spawnSync(process.execPath, ['--check', tmp]); const t = b.toString('utf8'); if (chk.status !== 0 || !/Trenažer/.test(t)) { fs.unlinkSync(tmp); return send(res, 400, { error: 'server.js ni pravilen: ' + String(chk.stderr || '').split('\n').slice(0, 3).join(' ') }); } }
    const cur = path.join(WWW, f); if (fs.existsSync(cur)) fs.copyFileSync(cur, path.join(WWW, '.' + f + '.prev'));
    fs.renameSync(tmp, cur);
    send(res, 200, { ok: true, restart: f === 'server.js', app: f === 'trenazer.html' ? appVersion(cur) : null });
    if (f === 'server.js') setTimeout(() => process.exit(0), 600); // Docker (restart: unless-stopped) zažene novega
    return;
  }
  if (kind === 'rollback' && req.method === 'POST') {
    const f = url.searchParams.get('file'); if (f !== 'trenazer.html' && f !== 'server.js') return send(res, 400, { error: 'datoteka' });
    const prev = path.join(WWW, '.' + f + '.prev'); if (!fs.existsSync(prev)) return send(res, 404, { error: 'prejšnje verzije ni' });
    if (!canWrite(WWW)) return send(res, 403, { error: 'mapa programa je samo za branje' });
    const cur = path.join(WWW, f), tmp = path.join(WWW, '.zamenjava-' + f); fs.copyFileSync(cur, tmp); fs.renameSync(prev, cur); fs.renameSync(tmp, prev);
    send(res, 200, { ok: true, restart: f === 'server.js', app: f === 'trenazer.html' ? appVersion(cur) : null });
    if (f === 'server.js') setTimeout(() => process.exit(0), 600);
    return;
  }
  return false;
}
const clampN = (x, a, b) => Math.max(a, Math.min(b, x));

async function api(req, res, parts, url) {
  const [kind, name, id] = parts;
  if (kind === 'ping') return send(res, 200, { ok: true, version: VERSION });
  if (['sys', 'upload', 'video', 'convert', 'jobs', 'rollback'].includes(kind)) { const r = await manage(req, res, kind, name, url); if (r !== false) return; }
  if (kind === 'kv' && name && okId(name) && !id) {
    const f = path.join(DATA, 'kv', name + '.json');
    if (req.method === 'GET') return fs.existsSync(f) ? send(res, 200, fs.readFileSync(f)) : send(res, 404, { error: 'ni' });
    if (req.method === 'PUT') { const b = await readBody(req, 20e6); JSON.parse(b); writeAtomic(f, b); return send(res, 200, { ok: true }); }
  }
  if (kind === 'col' && COLS.includes(name)) {
    const dir = path.join(DATA, name);
    if (!id && req.method === 'GET') {
      const out = [];
      for (const fn of fs.readdirSync(dir)) {
        if (!fn.endsWith('.json')) continue;
        try {
          const o = JSON.parse(fs.readFileSync(path.join(dir, fn)));
          if (name === 'rides' && o.s) { delete o.s; o._partial = true; }
          out.push(o);
        } catch (e) { /* pokvarjena datoteka: preskoči */ }
      }
      return send(res, 200, out);
    }
    if (id && okId(id)) {
      const f = path.join(dir, id + '.json');
      if (req.method === 'GET') return fs.existsSync(f) ? send(res, 200, fs.readFileSync(f)) : send(res, 404, { error: 'ni' });
      if (req.method === 'PUT') { const b = await readBody(req, 80e6); const o = JSON.parse(b); if (o.id !== id) return send(res, 400, { error: 'id' }); writeAtomic(f, b); return send(res, 200, { ok: true }); }
      if (req.method === 'DELETE') { if (fs.existsSync(f)) fs.unlinkSync(f); return send(res, 200, { ok: true }); }
    }
  }
  if (kind === 'videos' && req.method === 'GET') {
    if (!fs.existsSync(VIDEO)) return send(res, 200, { dir: false, list: [] });
    const list = fs.readdirSync(VIDEO).filter((f) => /\.(mp4|mov|m4v)$/i.test(f) && !f.startsWith('.')).map((f) => videoInfo(path.join(VIDEO, f))).sort((a, b) => a.name.localeCompare(b.name));
    return send(res, 200, { dir: true, list });
  }
  send(res, 404, { error: 'ni takšnega naslova' });
}

http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://x');
    const p = decodeURIComponent(url.pathname);
    if (p.startsWith('/api/')) return await api(req, res, p.slice(5).split('/').filter(Boolean), url);
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, { error: 'metoda' });
    let file;
    if (p.startsWith('/video/')) { // videi iz posebne mape, samo imena brez podmap
      const n = p.slice(7);
      if (!/^[^/\\]{1,200}$/.test(n) || n.startsWith('.') || !/\.(mp4|mov|m4v)$/i.test(n)) return send(res, 404, 'ni', 'text/plain');
      file = path.join(VIDEO, n);
    } else {
      const rel = p === '/' ? '/trenazer.html' : p;
      file = path.normalize(path.join(WWW, rel));
      if (!file.startsWith(path.normalize(WWW + path.sep)) || path.basename(file) === 'server.js') return send(res, 404, 'ni', 'text/plain');
    }
    if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) return send(res, 404, 'ni', 'text/plain');
    const stat = fs.statSync(file), type = MIME[path.extname(file).toLowerCase()] || 'application/octet-stream';
    const range = req.headers.range;
    if (range && /^bytes=\d*-\d*$/.test(range)) { // za predvajanje videa
      let [a, b] = range.slice(6).split('-'); a = a ? +a : 0; b = b ? Math.min(+b, stat.size - 1) : stat.size - 1;
      if (a > b || a >= stat.size) { res.writeHead(416, { 'Content-Range': `bytes */${stat.size}` }); return res.end(); }
      res.writeHead(206, { 'Content-Type': type, 'Content-Range': `bytes ${a}-${b}/${stat.size}`, 'Accept-Ranges': 'bytes', 'Content-Length': b - a + 1 });
      if (req.method === 'HEAD') return res.end();
      return fs.createReadStream(file, { start: a, end: b }).pipe(res);
    }
    res.writeHead(200, { 'Content-Type': type, 'Content-Length': stat.size, 'Cache-Control': 'no-cache', 'Accept-Ranges': 'bytes' });
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(file).pipe(res);
  } catch (e) {
    console.error(e);
    if (!res.headersSent) send(res, 500, { error: String(e.message || e) });
  }
}).listen(PORT, () => console.log('Trenažer strežnik na vratih ' + PORT + ', podatki v ' + DATA));
