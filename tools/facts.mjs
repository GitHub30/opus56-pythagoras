// 解説に載せる「理論値」と「この装置で測った値」を、実際に走らせて求める
//   node tools/facts.mjs            … src/app/facts.json に書き出す
import fs from 'node:fs';
import { makeSim } from '../src/machine/world.js';
import { MELODY, freq, barLength, BAR } from '../src/machine/stage8.js';

const at = (p) => new URL(p, import.meta.url), w = JSON.parse(fs.readFileSync(at('../public/assets/world.json')));
const s = await makeSim(w), g = w.gravity, N = 27500, W = 13;
const ids = ['ballA', 'red', ...[0, 1, 2, 3, 4, 5].map((i) => `marble${i}`), 'bucket', 'stopper', ...[0, 1, 2, 3, 4].map((i) => `cradle${i}`), 'ballB', 'seesaw'], col = new Map(ids.map((id, k) => [id, k]));
const A = new Float64Array((N + 1) * ids.length * W), T = new Float64Array(N + 1), RF = new Float64Array(N + 1), RED = new Float64Array(N + 1), SC = new Float64Array(N + 1), bodies = ids.map((id) => s.byId.get(id));
const cap = (i) => { bodies.forEach((r, k) => { const b = r.body, p = b.translation(), v = b.linvel(), o = b.angvel(), q = b.rotation(); A.set([p.x, p.y, p.z, v.x, v.y, v.z, o.x, o.y, o.z, q.x, q.y, q.z, q.w], (i * ids.length + k) * W); }); T[i] = s.lamp.T; SC[i] = s.scroll.s; RF[i] = s.byId.get('ballA').ball.railForce ?? 0; RED[i] = s.byId.get('red').ball.force ?? 0; };
cap(0); const ev = []; let steps = 0, kinds = 0; for (let i = 1; i <= N; i++) { s.step(); steps++; cap(i); for (const e of s.events.splice(0)) ev.push({ ...e, t: e.t * 1000 }); } void kinds;
const st = (id, ms) => { const k = (Math.round(ms) * ids.length + col.get(id)) * W, a = A.subarray(k, k + W); return { p: a.slice(0, 3), v: a.slice(3, 6), w: a.slice(6, 9), q: a.slice(9, 13) }; };
const len = (a) => Math.hypot(...a), sub = (a, b) => a.map((x, i) => x - b[i]), dot = (a, b) => a.reduce((t, x, i) => t + x * b[i], 0), deg = Math.PI / 180, r = (x, n = 2) => +x.toFixed(n), mass = (id) => s.byId.get(id).body.mass(), at0 = (t) => ev.find(t).t;
const F = {}, speed = (id, t) => len(st(id, t).v);

// 1. レールを転がる鋼球
{ const R = 0.8, cosA = Math.sqrt(1 - (0.55 / 0.9) ** 2), roll = 1 + 0.4 / cosA ** 2, m = mass('ballA'), t1 = 1000, t2 = Math.floor(at0((e) => e.sb === 'gong' || e.sa === 'gong')) - 3, a = st('ballA', t1), b = st('ballA', t2), h = a.p[1] - b.p[1], v = len(b.v), I = 0.4 * m * R * R;
  const pot = m * g * h, tr = 0.5 * m * v * v, ro = 0.5 * I * dot(b.w, b.w); F.rail = { h: r(h, 1), v: r(v, 1), ideal: r(Math.sqrt((2 * g * h) / roll), 1), slide: r(Math.sqrt(2 * g * h), 1), m: r(m, 1), pot: r(pot / 1e4), trans: r(tr / 1e4), spin: r(ro / 1e4), loss: r((pot - tr - ro) / 1e4), roll: r(roll, 3), spinShare: r(ro / (tr + ro), 3), spinTheory: r((roll - 1) / roll, 3), rps: r(len(b.w) / 2 / Math.PI, 1) }; }

// 2. 宙返り。球が感じる重さ = |加速度 − 重力|
{ const feel = (t) => { const a = st('ballA', t - 4).v, b = st('ballA', t + 4).v; return Math.hypot((b[0] - a[0]) / 0.008, (b[1] - a[1]) / 0.008 + g, (b[2] - a[2]) / 0.008) / g; };
  let top = 0, bot = 0, bot2 = 0, y = -1, lo = 99, lo2 = 99; for (let t = 4600; t < 5250; t++) { const p = st('ballA', t); if (p.v[0] < 0 && p.p[1] > y) { y = p.p[1]; top = t; } } for (let t = top - 200; t < top; t++) if (st('ballA', t).p[1] < lo) { lo = st('ballA', t).p[1]; bot = t; } for (let t = top; t < top + 200; t++) if (st('ballA', t).p[1] < lo2) { lo2 = st('ballA', t).p[1]; bot2 = t; }
  const R = (y - lo) / 2, vt = speed('ballA', top), vb = speed('ballA', bot); let peak = 0; for (let t = bot - 60; t < bot2 + 60; t++) peak = Math.max(peak, feel(t));
  F.loop = { top, bot, R: r(R, 2), vTop: r(vt, 1), vBot: r(vb, 1), vMin: r(Math.sqrt(g * R), 1), gTop: r(feel(top)), gTopT: r(vt * vt / g / R - 1), gBot: r(feel(bot)), gBotT: r(vb * vb / g / R + 1), gPeak: r(peak), y: r(y, 1) }; }

// 3. ドミノの波
{ const { Tape } = await import('../src/tape/tape.js'), zlib = await import('node:zlib'), { wavefront } = await import('../src/app/director.js'), gz = zlib.gunzipSync(fs.readFileSync(at('../public/assets/motion.bin'))), tape = new Tape(gz.buffer.slice(gz.byteOffset, gz.byteOffset + gz.length)), Wv = wavefront(tape, w).filter((x) => x[2] < 3 && x[2] > 2), n = w.bodies.filter((b) => /^dom\d/.test(b.id)).length;
  const a = Wv[12], b = Wv.at(-3); let L = 0; for (let i = 13; i < Wv.length - 2; i++) L += Math.hypot(Wv[i][1] - Wv[i - 1][1], Wv[i][3] - Wv[i - 1][3]);
  F.domino = { n, total: n + 6, length: r(L, 0), time: r(b[0] - a[0]), v: r(L / (b[0] - a[0]), 1), unit: r(Math.sqrt(g * 4.8), 1), ratio: r(L / (b[0] - a[0]) / Math.sqrt(g * 4.8)) }; }

// 4. 大きくなるドミノとシーソー
{ const need = (id) => { const c = w.bodies.find((b) => b.id === id).colliders[0], m = mass(id), [x, h] = c.size; return { h, m: r(m, 2), push: (m * g * (Math.hypot(h, x) - h)) / 2e4, gain: (m * g * (h - x)) / 2e4 }; };
  const steps_ = ['dom60', 'grow0', 'grow1', 'grow2', 'grow3', 'grow4', 'grow5'].map(need).map((x) => ({ ...x, push: r(x.push, 4), gain: r(x.gain, 2) }));
  let t0 = 10322; while (RED[t0] > 0 || RED[t0 + 1] > 0 || RED[t0 + 2] > 0) t0++; const land = Math.floor(at0((e) => e.t > t0 + 60 && (e.a === 'red' || e.b === 'red'))) - 1, a = st('red', t0 + 1), z = st('red', land); let y = 0, ty = 0; for (let t = t0; t < land; t++) if (st('red', t).p[1] > y) { y = st('red', t).p[1]; ty = t; }
  const dt = (land - t0 - 1) / 1000; F.seesaw = { steps: steps_, amp: r(steps_[6].gain / ((mass('dom60') * g * (Math.hypot(4.8, 0.75) - 4.8)) / 2e4), 0), v0: r(len(a.v), 1), angle: r(Math.atan2(a.v[1], Math.hypot(a.v[0], a.v[2])) / deg, 1), apex: r(y, 1), apexT: r(a.p[1] + a.v[1] ** 2 / 2 / g, 1), flight: r(dt, 3), launch: t0 + 1, land, top: ty, dist: r(Math.hypot(z.p[0] - a.p[0], z.p[2] - a.p[2]), 1), distT: r(Math.hypot(a.v[0], a.v[2]) * dt, 1), m: r(mass('red'), 2) }; }

// 5. V 溝を転がるガラス玉(2 段目)
{ const cos2 = 1 / (1 + (0.68 / 0.95) ** 2), roll = 1 + 0.4 / cos2, ok = []; for (let t = 11600; t < 12700; t++) { const p = st('marble0', t); if (p.v[0] > 8 && p.p[0] > 76 && p.p[0] < 94) ok.push(t); }
  const a = ok[0], b = ok.at(-1), acc = (speed('marble0', b) - speed('marble0', a)) / ((b - a) / 1000), th = 5 * deg; F.groove = { from: a, to: b, a: r(acc, 1), theory: r((g * Math.sin(th)) / roll, 1), withRoll: r((g * Math.sin(th) - (0.003 * g * Math.cos(th)) / cos2) / roll, 1), slide: r(g * Math.sin(th), 1), roll: r(roll, 3), v: r(speed('marble0', b), 1) }; }

// 6. 漏斗: 1 周ごとに、平均の半径と周期を測る。面の高さが −k/ρ なので、円軌道なら 7/5·v²/ρ = g·k/ρ² → T² = (7/5)(4π²/gk)·ρ³(ケプラーの第 3 法則)
{ const [fx, , fz] = w.marks.funnel, k = 10, laps = [];
  for (let m = 0; m < 6; m++) { let turn = 0, prev = null, last = 0, sum = 0, n = 0, dir = 0, lo = 99, hi = 0; for (let t = 13000; t < 19300; t++) { const q = st(`marble${m}`, t).p, x = q[0] - fx, z = q[2] - fz, R = Math.hypot(x, z); if (R > 9.4 || R < 2.1 || q[1] < w.marks.funnel[1] - 6 || q[1] > w.marks.funnel[1] + 5) { prev = null; turn = 0; last = 0; sum = n = 0; lo = 99; hi = 0; continue; } const a = Math.atan2(z, x); if (prev !== null) { let d = a - prev; if (d > Math.PI) d -= 2 * Math.PI; if (d < -Math.PI) d += 2 * Math.PI; turn += d; dir ||= Math.sign(turn); } else last = t; prev = a; sum += R; n++; lo = Math.min(lo, R); hi = Math.max(hi, R); if (Math.abs(turn) >= 2 * Math.PI) { laps.push({ m, at: t, R: r(sum / n, 2), T: r((t - last) / 1000, 3), ecc: r((hi - lo) / (hi + lo), 2) }); turn = 0; last = t; sum = n = 0; lo = 99; hi = 0; } } }
  const round = laps.filter((x) => x.R < 6.4 && x.ecc < 0.45), T0 = (R) => Math.sqrt((7 / 5) * ((4 * Math.PI ** 2) / (g * k)) * R ** 3); F.funnel = { k, laps, round: round.length, ratio: r(round.reduce((a, x) => a + x.T / T0(x.R), 0) / (round.length || 1), 3), circular: [2.5, 3.5, 4.5].map((R) => [R, r(T0(R), 3)]) }; }

// 7. 滑車
{ const mb = mass('marble0'), M = mass('bucket'), P = mass('stopper'), t = s.flags.release * 1000, i = Math.round(t), down = (a, b) => -(st('bucket', b).v[1] - st('bucket', a).v[1]) / ((b - a) / 1000); let start = i; while (st('stopper', start).v[1] > 0.6) start--;
  F.pulley = { bucket: r(M, 1), marble: r(mb), stopper: r(P, 1), five: r(M + 5 * mb, 1), six: r(M + 6 * mb, 1), theory: r((g * (M + 6 * mb - P)) / (M + 6 * mb + P), 1), a: r(down(start + 40, i + 120), 1), release: i, start, v: r(-st('bucket', i + 150).v[1], 1) }; }

// 8. ゆりかご
{ const hit = ev.find((e) => e.cradle).t, i = Math.round(hit), m = mass('cradle0'), L = w.cradles[0].L, th = 2 * Math.asin(Math.abs(st('cradle0', 0).q[2])), vin = speed('cradle0', i - 1); let out = 0; for (let t = i; t < i + 24; t++) out = Math.max(out, speed('cradle4', t));
  const B = Math.round(ev.find((e) => (e.a === 'ballB' || e.b === 'ballB') && e.t > hit).t); let vb = 0, mid = 0; for (let t = B; t < B + 12; t++) vb = Math.max(vb, speed('ballB', t)); for (let t = i; t < B; t++) for (const k of [1, 2, 3]) mid = Math.max(mid, speed(`cradle${k}`, t));
  F.cradle = { m: r(m, 1), L, angle: r(th / deg, 1), vin: r(vin, 1), theory: r(Math.sqrt(2 * g * L * (1 - Math.cos(th))), 1), vout: r(out, 1), mid: r(mid, 1), pin: r(m * vin, 0), pout: r(m * out, 0), hits: s.cradles[0].hits, hit: i, ball: B, vb: r(vb, 1), mb: r(mass('ballB'), 1), period: r(2 * Math.PI * Math.sqrt(L / g), 3) }; }

// 9. 磁石のブレーキと鉄琴
{ const f = w.fields[0], cos2 = 1 / (1 + (0.68 / 0.95) ** 2), roll = 1 + 0.4 / cos2; let peak = 0, exit = 0; for (let t = 19950; t < 21200; t++) { const p = st('ballB', t); if (t < 20150) peak = Math.max(peak, len(p.v)); if (p.p[2] > f.lo[2] && p.p[2] < f.hi[2] && p.p[1] < f.hi[1]) exit = t; }
  const bars = ev.filter((e) => e.type === 'hit' && (e.na !== undefined || e.nb !== undefined)).map((e) => e.t), gap = bars.slice(1).map((t, i) => t - bars[i]), hs = []; for (let i = 0; i < 12; i++) { let y = -1; for (let t = Math.ceil(bars[i]); t < bars[i + 1]; t++) y = Math.max(y, st('ballB', t).p[1]); hs.push(y - st('ballB', bars[i]).p[1]); }
  F.brake = { vIn: r(peak, 1), exit, v: r(speed('ballB', exit - 60), 2), theory: r((g * Math.sin(9 * deg)) / (f.rate * roll), 2), rate: f.rate };
  F.bars = { n: bars.length, first: r(bars[0], 0), gap: r(gap.reduce((a, b) => a + b) / gap.length, 2), jitter: r(Math.max(...gap.map((x) => Math.abs(x - 210))), 2), hop: r(hs.reduce((a, b) => a + b) / 12, 2), hopT: r(((g * 0.21 * 0.9) / 1.9) ** 2 / 2 / g, 2), notes: [...new Set(MELODY)].sort((a, b) => freq(a) - freq(b)).map((n) => ({ n, f: r(freq(n), 0), L: r(barLength(freq(n)), 2) })), melody: MELODY, t: BAR.t }; }

// 10. 電球と巻物
{ const on = ev.filter((e) => e.type === 'circuit'), lit = s.flags.lit * 1000, first = on.find((e) => e.on).t; let hot = 0; for (let t = Math.round(first); t < N; t++) if (T[t] > 2565) { hot = t; break; } const stable = on.at(-1).t; let go = 0; for (let t = 0; t < N; t++) if (SC[t] > 0) { go = t; break; } let end = 0; for (let t = go; t < N; t++) if (SC[t] >= s.scroll.len - 1e-6) { end = t; break; }
  F.lamp = { first: r(first, 0), stable: r(stable, 0), flicker: on.length, lit: r(lit, 0), hot, T: r(T[N], 0), scrollGo: go, scrollEnd: end, scrollTime: r((end - go) / 1000, 3), len: s.scroll.len, fall: r(Math.sqrt((2 * s.scroll.len) / g), 3) }; }

F.all = { bodies: w.bodies.length - 1, colliders: w.bodies.reduce((a, b) => a + b.colliders.length, 0), steps, dt: w.dt, events: ev.filter((e) => e.type === 'hit' && e.t > 100).length };
if (!process.argv.includes('--print')) fs.writeFileSync(at('../src/app/facts.json'), JSON.stringify(F, null, 1));
console.log(JSON.stringify(F, null, 1).replace(/\n\s{3,}/g, ' '));
