// Minimal FIT parser: records (msg 20) + session (msg 18). Works in browser and Node.
function parseFIT(buf) {
  const dv = new DataView(buf instanceof ArrayBuffer ? buf : buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
  const hs = dv.getUint8(0);
  const sig = String.fromCharCode(dv.getUint8(8), dv.getUint8(9), dv.getUint8(10), dv.getUint8(11));
  if (sig !== '.FIT') throw new Error('Ni FIT datoteka');
  const end = Math.min(hs + dv.getUint32(4, true), dv.byteLength);
  const SZ = { 0: 1, 1: 1, 2: 1, 0x83: 2, 0x84: 2, 0x85: 4, 0x86: 4, 0x07: 1, 0x88: 4, 0x89: 8, 0x0a: 1, 0x8b: 2, 0x8c: 4, 0x0d: 1, 0x8e: 8, 0x8f: 8, 0x90: 8 };
  const defs = {};
  const records = [], sessions = [];
  let p = hs, lastTs = 0;
  const rd = (o, bt, le) => {
    switch (bt) {
      case 0: case 2: case 0x0d: { const v = dv.getUint8(o); return v === 0xff ? null : v; }
      case 0x0a: { const v = dv.getUint8(o); return v === 0 ? null : v; }
      case 1: { const v = dv.getInt8(o); return v === 0x7f ? null : v; }
      case 0x83: { const v = dv.getInt16(o, le); return v === 0x7fff ? null : v; }
      case 0x84: { const v = dv.getUint16(o, le); return v === 0xffff ? null : v; }
      case 0x8b: { const v = dv.getUint16(o, le); return v === 0 ? null : v; }
      case 0x85: { const v = dv.getInt32(o, le); return v === 0x7fffffff ? null : v; }
      case 0x86: { const v = dv.getUint32(o, le); return v === 0xffffffff ? null : v; }
      case 0x8c: { const v = dv.getUint32(o, le); return v === 0 ? null : v; }
      case 0x88: { const v = dv.getFloat32(o, le); return isFinite(v) ? v : null; }
      case 0x89: { const v = dv.getFloat64(o, le); return isFinite(v) ? v : null; }
      default: return null;
    }
  };
  while (p < end) {
    const h = dv.getUint8(p++);
    let local, ts = null;
    if (h & 0x80) {
      local = (h >> 5) & 3;
      const off = h & 0x1f;
      ts = (lastTs & ~0x1f) + off;
      if (off < (lastTs & 0x1f)) ts += 0x20;
      lastTs = ts;
    } else if (h & 0x40) {
      local = h & 0x0f;
      const le = dv.getUint8(p + 1) === 0;
      const gnum = dv.getUint16(p + 2, le);
      const n = dv.getUint8(p + 4);
      p += 5;
      const fields = [];
      for (let i = 0; i < n; i++) { fields.push({ num: dv.getUint8(p), size: dv.getUint8(p + 1), bt: dv.getUint8(p + 2) }); p += 3; }
      let devSize = 0;
      if (h & 0x20) { const nd = dv.getUint8(p++); for (let i = 0; i < nd; i++) { devSize += dv.getUint8(p + 1); p += 3; } }
      defs[local] = { gnum, le, fields, devSize };
      continue;
    } else {
      local = h & 0x0f;
    }
    const d = defs[local];
    if (!d) throw new Error('Manjka definicija sporočila pri bajtu ' + p);
    const m = {};
    for (const f of d.fields) {
      if (SZ[f.bt] === f.size) m[f.num] = rd(p, f.bt, d.le);
      p += f.size;
    }
    p += d.devSize;
    if (m[253] != null) lastTs = m[253];
    if (ts != null && m[253] == null) m[253] = ts;
    if (d.gnum === 20) {
      const SC = 180 / 2147483648;
      const alt = m[78] != null ? m[78] / 5 - 500 : m[2] != null ? m[2] / 5 - 500 : null;
      const spd = m[73] != null ? m[73] / 1000 : m[6] != null ? m[6] / 1000 : null;
      records.push({
        t: m[253], lat: m[0] != null ? m[0] * SC : null, lon: m[1] != null ? m[1] * SC : null,
        alt, dist: m[5] != null ? m[5] / 100 : null, speed: spd, hr: m[3], cad: m[4], power: m[7], bal: m[30] != null && m[30] !== 0xff ? ((m[30] & 0x80) ? 100 - (m[30] & 0x7f) : m[30] & 0x7f) : null
      });
    } else if (d.gnum === 18) {
      sessions.push({ start: m[2], elapsed: m[7] != null ? m[7] / 1000 : null, timer: m[8] != null ? m[8] / 1000 : null, dist: m[9] != null ? m[9] / 100 : null, ascent: m[22], descent: m[23], sport: m[5], avgPower: m[20], avgHr: m[16] });
    }
  }
  return { records, sessions };
}
if (typeof module !== 'undefined') module.exports = { parseFIT };
