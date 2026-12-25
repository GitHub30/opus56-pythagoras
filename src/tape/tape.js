// 軌道テープ: 装置の動き一式を詰めたファイル。どの時刻の姿勢も、前後どちらへでも取り出せる。
//
// 並び: "KOTO" | ヘッダー長(u32) | ヘッダー JSON | 4 バイト境界から各配列
import { fitHermite, fitLinear } from './fit.js';

export const POS_V = 0.02 / 1000; // 位置の傾きの刻み(cm / ms)
export const ROT_T = 1 / 12000; // 回転の傾きの刻み(区間長を掛けた値)

export function encodeTape(rec) {
  const parts = [], head = { ms: rec.ms, bodies: [], scalars: [], rolls: [], events: rec.events, meta: rec.meta ?? {} };
  let off = 0;
  const put = (arr) => { const at = off, u8 = new Uint8Array(arr.buffer, arr.byteOffset, arr.byteLength), pad = (4 - (u8.length % 4)) % 4; parts.push(u8, new Uint8Array(pad)); off += u8.length + pad; return at; };
  const i16 = (list, unit) => Int16Array.from(list, (x) => Math.max(-32767, Math.min(32767, Math.round(x / unit))));
  for (const b of rec.bodies) {
    const p = fitHermite(b.pos, 3, b.tolP ?? 0.003), r = fitHermite(b.rot, 4, b.tolR ?? 0.0012);
    const span = (f, dim) => f.a.map((x, i) => x * (f.t[Math.floor(i / dim) + 1] - f.t[Math.floor(i / dim)]));
    const spanB = (f, dim) => f.b.map((x, i) => x * (f.t[Math.floor(i / dim) + 1] - f.t[Math.floor(i / dim)]));
    head.bodies.push({
      id: b.id, np: p.t.length, nr: r.t.length,
      pt: put(Uint16Array.from(p.t)), pv: put(Float32Array.from(p.v, (x) => Math.round(x * 8192) / 8192)), pa: put(i16(p.a, POS_V)), pb: put(i16(p.b, POS_V)),
      rt: put(Uint16Array.from(r.t)), rv: put(i16(r.v, 1 / 32767)), ra: put(i16(span(r, 4), ROT_T)), rb: put(i16(spanB(r, 4), ROT_T)),
    });
  }
  for (const s of rec.scalars) { const f = fitLinear(s.data, s.tol); head.scalars.push({ id: s.id, n: f.t.length, t: put(Uint16Array.from(f.t)), v: put(Float32Array.from(f.v)) }); }
  for (const r of rec.rolls) head.rolls.push({ id: r.id, every: r.every, n: r.level.length, level: put(Uint8Array.from(r.level)), surf: put(Uint8Array.from(r.surf)) });
  let json = JSON.stringify(head);
  let text = new TextEncoder().encode(json);
  while ((8 + text.length) % 4) { json += ' '; text = new TextEncoder().encode(json); }
  const out = new Uint8Array(8 + text.length + off);
  out.set([75, 79, 84, 79]);
  new DataView(out.buffer).setUint32(4, text.length, true);
  out.set(text, 8);
  let at = 8 + text.length;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}

function seek(T, n, t, hint) {
  let i = hint;
  if (i < n - 1 && T[i] <= t && (i + 1 >= n || t < T[i + 1])) return i;
  if (i + 2 < n && T[i + 1] <= t && t < T[i + 2]) return i + 1;
  let lo = 0, hi = n - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (T[m] <= t) lo = m; else hi = m; }
  return lo;
}

export class Tape {
  constructor(buffer) {
    const dv = new DataView(buffer), len = dv.getUint32(4, true);
    const h = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 8, len))), o = 8 + len;
    this.buffer = buffer; this.ms = h.ms; this.events = h.events; this.meta = h.meta;
    this.bodies = h.bodies.map((b) => ({
      id: b.id, np: b.np, nr: b.nr, ip: 0, ir: 0,
      pt: new Uint16Array(buffer, o + b.pt, b.np), pv: new Float32Array(buffer, o + b.pv, b.np * 3), pa: new Int16Array(buffer, o + b.pa, (b.np - 1) * 3), pb: new Int16Array(buffer, o + b.pb, (b.np - 1) * 3),
      rt: new Uint16Array(buffer, o + b.rt, b.nr), rv: new Int16Array(buffer, o + b.rv, b.nr * 4), ra: new Int16Array(buffer, o + b.ra, (b.nr - 1) * 4), rb: new Int16Array(buffer, o + b.rb, (b.nr - 1) * 4),
    }));
    this.byId = new Map(this.bodies.map((b) => [b.id, b]));
    this.scalars = new Map(h.scalars.map((s) => [s.id, { n: s.n, i: 0, t: new Uint16Array(buffer, o + s.t, s.n), v: new Float32Array(buffer, o + s.v, s.n) }]));
    this.rolls = h.rolls.map((r) => ({ id: r.id, every: r.every, n: r.n, level: new Uint8Array(buffer, o + r.level, r.n), surf: new Uint8Array(buffer, o + r.surf, r.n) }));
  }

  /** 時刻 t(ミリ秒)の位置を out[0..2] に、速度(cm/s)を vel に書く */
  position(b, t, out, vel) {
    const T = b.pt, n = b.np;
    if (n < 2 || t >= T[n - 1]) { const k = (n - 1) * 3; out[0] = b.pv[k]; out[1] = b.pv[k + 1]; out[2] = b.pv[k + 2]; if (vel) vel[0] = vel[1] = vel[2] = 0; return out; }
    if (t < 0) t = 0;
    const i = (b.ip = seek(T, n, t, b.ip)), L = T[i + 1] - T[i], u = (t - T[i]) / L, u2 = u * u, u3 = u2 * u, k = i * 3, s = POS_V * L;
    const h00 = 2 * u3 - 3 * u2 + 1, h10 = (u3 - 2 * u2 + u) * s, h01 = 3 * u2 - 2 * u3, h11 = (u3 - u2) * s;
    for (let c = 0; c < 3; c++) out[c] = h00 * b.pv[k + c] + h10 * b.pa[k + c] + h01 * b.pv[k + 3 + c] + h11 * b.pb[k + c];
    if (vel) {
      const g00 = 6 * u2 - 6 * u, g10 = (3 * u2 - 4 * u + 1) * s, g11 = (3 * u2 - 2 * u) * s, q = 1000 / L;
      for (let c = 0; c < 3; c++) vel[c] = q * (g00 * (b.pv[k + c] - b.pv[k + 3 + c]) + g10 * b.pa[k + c] + g11 * b.pb[k + c]);
    }
    return out;
  }

  rotation(b, t, out) {
    const T = b.rt, n = b.nr, Q = 1 / 32767;
    if (n < 2 || t >= T[n - 1]) { const k = (n - 1) * 4; for (let c = 0; c < 4; c++) out[c] = b.rv[k + c] * Q; return norm(out); }
    if (t < 0) t = 0;
    const i = (b.ir = seek(T, n, t, b.ir)), L = T[i + 1] - T[i], u = (t - T[i]) / L, u2 = u * u, u3 = u2 * u, k = i * 4;
    const h00 = (2 * u3 - 3 * u2 + 1) * Q, h10 = (u3 - 2 * u2 + u) * ROT_T, h01 = (3 * u2 - 2 * u3) * Q, h11 = (u3 - u2) * ROT_T;
    for (let c = 0; c < 4; c++) out[c] = h00 * b.rv[k + c] + h10 * b.ra[k + c] + h01 * b.rv[k + 4 + c] + h11 * b.rb[k + c];
    return norm(out);
  }

  scalar(id, t) {
    const s = this.scalars.get(id);
    if (t >= s.t[s.n - 1]) return s.v[s.n - 1];
    if (t < 0) t = 0;
    const i = (s.i = seek(s.t, s.n, t, s.i));
    return s.v[i] + ((s.v[i + 1] - s.v[i]) * (t - s.t[i])) / (s.t[i + 1] - s.t[i]);
  }
}
const norm = (q) => { const l = 1 / Math.hypot(q[0], q[1], q[2], q[3]); q[0] *= l; q[1] *= l; q[2] *= l; q[3] *= l; return q; };
