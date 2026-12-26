// Trenažer – majhen strežnik za NAS: streže program in shranjuje podatke družine.
// Brez dodatnih knjižnic, samo Node.js.
//   /                      -> trenazer.html
//   /api/ping              -> { ok, version }
//   /api/kv/<ključ>        -> GET / PUT  (profiles, workouts …)
//   /api/col/<zbirka>      -> GET seznam (pri rides brez podrobnih podatkov »s«)
//   /api/col/<zbirka>/<id> -> GET / PUT / DELETE  (zbirki: routes, rides)
//   /api/videos            -> seznam videov v mapi VIDEO (ime, velikost, trajanje, čas snemanja, kodek)
//   /video/<ime>           -> video (s podporo za skakanje po posnetku)
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');

const WWW = process.env.WWW || '/srv';
const DATA = process.env.DATA || '/data';
const PORT = +(process.env.PORT || 8080);
const VIDEO = process.env.VIDEO || '/video';
const VERSION = '2';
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

async function api(req, res, parts) {
  const [kind, name, id] = parts;
  if (kind === 'ping') return send(res, 200, { ok: true, version: VERSION });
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
    if (p.startsWith('/api/')) return await api(req, res, p.slice(5).split('/').filter(Boolean));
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
