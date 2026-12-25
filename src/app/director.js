// カメラの演出。記録済みの軌道を先読みして、途切れない一本の道筋を作る。
//
// 要所ごとに「何を・どちらから・どれくらいの大きさで見るか」だけを決めておき、
// その間は、時間の前後両方向に平滑化してつなぐ。先が分かっているので、球が動き出す少し前からカメラも動ける。

import { ROOM } from '../machine/dress.js';

const HZ = 60, PRE = 3.2, POST = 3; // 本編の前後に足す時間(秒)
const DEG = Math.PI / 180;

/** t: 秒  on: 追いかけるもの(省略時は at に固定)  at: 固定点、または追うものからのずれ
 *  az/el: 見る側の方位と高さ(度。0 = 正面)  w/h: 画面に収めたい幅と高さ(cm)  f: 絞り(レンズの口径 cm)  v: 画角
 *  T: 縦画面のときだけ差し替える値(縦画面は横に狭く縦に長いので、見下ろして奥行きで画面を埋める) */
const KEYS = [
  { t: -3.2, at: [-6, 15, -6], az: -14, el: 21, w: 176, h: 90, f: 0.5, T: { at: [-13, 13, -7], az: -46, el: 23, w: 70, h: 70, v: 50 } },
  { t: -2.7, at: [-10, 16, -6], az: -13, el: 20, w: 170, h: 88, f: 0.5, T: { at: [-16, 14, -7], az: -45, el: 23, w: 69, h: 70, v: 50 } },
  { t: 0.1, on: 'ballA', at: [1.5, -0.6, 0], az: 24, el: 13, w: 18, h: 12, f: 0.28, T: { w: 12 } },
  { t: 1.1, on: 'ballA', at: [1.5, -0.6, 0], az: 21, el: 14, w: 18, h: 12, f: 0.28, T: { w: 12 } },
  { t: 2.1, on: 'ballA', at: [3, -2, 2], az: 16, el: 20, w: 28, h: 21, f: 0.32, T: { w: 20, el: 24 } },
  { t: 3.0, at: [-86, 37, -12], az: 4, el: 24, w: 32, h: 26, f: 0.3, T: { w: 24, el: 30 } },
  { t: 3.65, at: [-82, 33, -15], az: -17, el: 19, w: 32, h: 25, f: 0.3, T: { w: 24, el: 23 } },
  { t: 4.05, at: [-76.5, 30, -20], az: -26, el: 15, w: 25, h: 19, f: 0.3, T: { w: 18, el: 17 } }, // 銅鑼: 柱にもらせんにも隠れず、面に当たる瞬間が見える向き
  { t: 4.3, at: [-74.5, 28, -20], az: -25, el: 15, w: 27, h: 20, f: 0.32, T: { w: 19, el: 17 } },
  { t: 4.6, on: 'ballA', at: [6, -2, 0], az: -14, el: 14, w: 40, h: 27, f: 0.4, T: { w: 27, el: 20 } },
  { t: 4.95, at: [-41, 10.5, -21.7], az: -14, el: 11, w: 40, h: 25, f: 0.4, T: { w: 25, el: 17 } },
  { t: 5.55, on: 'ballA', at: [5, 0, 0], az: -26, el: 15, w: 36, h: 23, f: 0.4, T: { w: 24, el: 20 } },
  { t: 6.02, at: [4, 21, -20], az: -32, el: 19, w: 27, h: 21, f: 0.35, T: { at: [5, 19, -19], w: 20, el: 26 } },
  { t: 6.45, on: 'front', at: [0, 3, 0], az: -30, el: 25, w: 36, h: 25, f: 0.4, T: { w: 25, el: 34 } },
  { t: 7.05, on: 'front', at: [-6, 0, 0], az: -14, el: 28, w: 62, h: 33, f: 0.6, T: { at: [-7, 0, 1], w: 45, el: 43 } },
  { t: 7.7, on: 'front', at: [8, 0, -2], az: -6, el: 26, w: 64, h: 34, f: 0.6, T: { at: [5, 0, -5], w: 46, el: 45 } },
  { t: 8.4, on: 'front', at: [5, 1, -2], az: 10, el: 18, w: 48, h: 25, f: 0.55, T: { at: [3, 1, -6], w: 37, el: 38 } },
  { t: 9.1, on: 'front', at: [5, 3, 0], az: 24, el: 16, w: 50, h: 27, f: 0.55, T: { at: [4, 3, -1], w: 36, el: 30 } },
  { t: 9.75, on: 'front', at: [6, 4, 7], az: 34, el: 15, w: 54, h: 34, f: 0.5, T: { at: [4, 5, 4], w: 37, el: 24 } },
  { t: 10.25, at: [95, 8, 19], az: 38, el: 15, w: 56, h: 37, f: 0.5, T: { at: [95, 11, 14], w: 40, el: 20 } },
  { t: 10.62, at: [99, 36, 4], az: 34, el: 9, w: 56, h: 52, f: 0.5, T: { at: [99, 34, 2], w: 44, el: 12 } },
  { t: 10.98, at: [98, 39, -13], az: 24, el: 18, w: 34, h: 24, f: 0.32, T: { w: 23, el: 22 } },
  { t: 11.4, on: 'marbles', at: [2, -0.5, 0], az: 12, el: 20, w: 32, h: 20, f: 0.3, T: { at: [2, -1.5, 0], w: 22, el: 24 } },
  { t: 12.2, on: 'marbles', at: [0, -2, 0], az: -4, el: 17, w: 38, h: 24, f: 0.32, T: { at: [0, -3, 0], w: 27, el: 21 } },
  { t: 12.95, on: 'marbles', at: [-3, -1, -2], az: -14, el: 27, w: 40, h: 26, f: 0.35, T: { w: 28, el: 32 } },
  { t: 13.7, at: [66, 20, -21], az: -28, el: 43, w: 37, h: 26, f: 0.35, T: { w: 27, el: 48 } },
  { t: 14.6, at: [65.5, 18, -21], az: -34, el: 48, w: 33, h: 23, f: 0.32, T: { w: 25, el: 53 } },
  { t: 15.3, at: [61, 13, -21], az: -28, el: 34, w: 34, h: 26, f: 0.35, T: { at: [61, 12.5, -21], w: 26, el: 40 } },
  { t: 16.3, at: [60, 12.5, -21], az: -22, el: 27, w: 34, h: 26, f: 0.35, T: { at: [60.5, 12.5, -21], w: 27, el: 35 } },
  { t: 17.5, at: [61.5, 14, -21], az: -26, el: 38, w: 35, h: 26, f: 0.35, T: { at: [62, 13.5, -21], w: 27, el: 45 } },
  { t: 18.5, at: [56, 11, -21], az: -18, el: 24, w: 30, h: 22, f: 0.3, T: { at: [56, 11, -21], w: 22, el: 28 } },
  { t: 19.2, at: [51, 15, -21], az: -13, el: 14, w: 32, h: 34, f: 0.35, T: { at: [50, 17, -21], w: 25, el: 15 } },
  { t: 19.55, at: [46, 24, -21], az: -6, el: 10, w: 34, h: 30, f: 0.35, T: { at: [46, 23, -21], w: 27, el: 12 } },
  { t: 19.8, at: [32, 26.5, -20], az: -10, el: 12, w: 32, h: 22, f: 0.35, T: { at: [32, 25, -20], w: 23, el: 15 } },
  { t: 20.1, at: [22.5, 25, -13], az: -24, el: 16, w: 23, h: 18, f: 0.3, T: { at: [22.5, 24, -13], w: 16, el: 20 } },
  { t: 20.65, on: 'ballB', at: [0.6, 0, 1], az: -36, el: 22, w: 17, h: 13, f: 0.25, T: { w: 12, el: 26 } },
  { t: 21.1, on: 'ballB', at: [1, -1.5, 3], az: -28, el: 24, w: 24, h: 18, f: 0.3, T: { w: 17, el: 30 } },
  { t: 22.2, on: 'ballB', at: [2, -1, 2], az: -10, el: 23, w: 30, h: 22, f: 0.35, T: { at: [1, -1, 2], w: 20, el: 32 } },
  { t: 23.2, on: 'ballB', at: [3, -1, 1], az: 8, el: 21, w: 30, h: 21, f: 0.35, T: { at: [2, -1, 0], w: 21, el: 29 } },
  { t: 23.95, at: [23.5, 5, 18], az: 24, el: 18, w: 30, h: 21, f: 0.35, T: { at: [24.5, 5, 16], w: 23, el: 25 } },
  { t: 24.45, at: [33, 11, -2], az: 32, el: 11, w: 34, h: 26, f: 0.35, T: { at: [34, 10.5, -3], w: 26, el: 14 } },
  { t: 25.3, at: [34.5, 11.8, -6], az: 31, el: 8, w: 32, h: 26, f: 0.35, T: { at: [34.6, 11.3, -6.6], w: 24, el: 10 } },
  { t: 27.5, at: [34.5, 12, -6], az: 29, el: 7, w: 31, h: 25.5, f: 0.35, T: { at: [34.6, 11.4, -6.6], w: 23.4, el: 9 } },
  { t: 30.5, at: [34.5, 12, -6], az: 26, el: 7, w: 31, h: 25.5, f: 0.35, T: { at: [34.6, 11.4, -6.6], w: 23.4, el: 9 } },
];
const FOV = 32, FOV_TALL = 38, FAR = 205; // FAR: 手前の壁に入らない奥行き

const smooth = (a, n, dim, sigma) => { // 前後対称のガウス平滑化
  const R = Math.ceil(sigma * 3 * HZ), K = Array.from({ length: R + 1 }, (_, i) => Math.exp(-0.5 * (i / (sigma * HZ)) ** 2)), out = new Float64Array(a.length);
  for (let i = 0; i < n; i++) for (let c = 0; c < dim; c++) { let s = 0, w = 0; for (let k = -R; k <= R; k++) { const j = Math.min(n - 1, Math.max(0, i + k)), g = K[Math.abs(k)]; s += a[j * dim + c] * g; w += g; } out[i * dim + c] = s / w; }
  return out;
};
const ease = (x) => x * x * (3 - 2 * x);

/** 倒れはじめた時刻と場所(ドミノの波の先頭)を、軌道から拾う */
export function wavefront(tape, world) {
  const out = [], q0 = [0, 0, 0, 1], q = [0, 0, 0, 1];
  for (const b of world.bodies) {
    if (!/^(dom|grow)\d/.test(b.id)) continue;
    const tr = tape.byId.get(b.id); tape.rotation(tr, 0, q0); let lo = 5000, hi = 11000;
    const moved = (t) => { tape.rotation(tr, t, q); return Math.abs(q[0] * q0[0] + q[1] * q0[1] + q[2] * q0[2] + q[3] * q0[3]) < 0.9964; }; // 約 10°
    if (!moved(hi)) continue; while (hi - lo > 2) { const m = (lo + hi) / 2; if (moved(m)) hi = m; else lo = m; }
    out.push([hi / 1000, ...b.pos]);
  }
  return out.sort((a, b) => a[0] - b[0]);
}

export class Director {
  constructor(tape, world) {
    this.n = Math.round((PRE + tape.ms / 1000 + POST) * HZ) + 1; this.end = tape.ms / 1000;
    const n = this.n, T = (i) => i / HZ - PRE, ms = (i) => Math.max(0, T(i)) * 1000;
    // --- 追いかけるものの道筋 ---
    const subj = {}, p = [0, 0, 0];
    const body = (id, s) => { const a = new Float64Array(n * 3), tr = tape.byId.get(id); for (let i = 0; i < n; i++) { tape.position(tr, ms(i), p); a.set(p, i * 3); } return smooth(a, n, 3, s); };
    subj.ballA = body('ballA', 0.12); subj.ballB = body('ballB', 0.16);
    const mb = [0, 1, 2, 3, 4, 5].map((i) => body(`marble${i}`, 0.1)); subj.marbles = new Float64Array(n * 3); for (let i = 0; i < n * 3; i++) subj.marbles[i] = (mb[0][i] * 1.6 + mb[1][i] * 1.3 + mb[2][i] + mb[3][i] * 0.8 + mb[4][i] * 0.7 + mb[5][i] * 0.6) / 6;
    const W = wavefront(tape, world), F = new Float64Array(n * 3); this.front = W;
    for (let i = 0, k = 0; i < n; i++) { const t = T(i); while (k < W.length - 2 && W[k + 1][0] < t) k++; const a = W[k], b = W[k + 1], u = Math.min(1, Math.max(0, (t - a[0]) / Math.max(1e-3, b[0] - a[0]))); for (let c = 0; c < 3; c++) F[i * 3 + c] = a[c + 1] + (b[c + 1] - a[c + 1]) * u; }
    subj.front = smooth(F, n, 3, 0.16);
    // --- 要所のあいだをつなぐ ---
    const val = (k, i) => (k.on ? [0, 1, 2].map((c) => subj[k.on][i * 3 + c] + k.at[c]) : k.at);
    this.paths = [KEYS.map((k) => ({ v: FOV, ...k })), KEYS.map((k) => ({ v: FOV_TALL, ...k, ...k.T }))].map((keys) => {
      const A = new Float64Array(n * 9);
      for (let i = 0, k = 0; i < n; i++) {
        const t = T(i); while (k < keys.length - 2 && keys[k + 1].t < t) k++;
        const a = keys[k], b = keys[k + 1], u = ease(Math.min(1, Math.max(0, (t - a.t) / (b.t - a.t)))), pa = val(a, i), pb = val(b, i), m = (x, y) => x + (y - x) * u;
        A.set([m(pa[0], pb[0]), m(pa[1], pb[1]), m(pa[2], pb[2]), m(a.az, b.az), m(a.el, b.el), m(Math.log(a.w), Math.log(b.w)), m(Math.log(a.h), Math.log(b.h)), m(a.v, b.v), m(a.f, b.f)], i * 9);
      }
      return smooth(A, n, 9, 0.24);
    });
  }
  /** t(ミリ秒。負の値は始まる前)でのカメラ。aspect = 横 / 縦 */
  at(t, aspect, out = {}) {
    const x = Math.min(this.n - 1.001, Math.max(0, (t / 1000 + PRE) * HZ)), i = Math.floor(x), u = x - i, tall = ease(Math.min(1, Math.max(0, (1.2 - aspect) / 0.6)));
    const g = (c) => { const [P, Q] = this.paths, j = i * 9 + c, a = P[j] + (P[j + 9] - P[j]) * u, b = Q[j] + (Q[j + 9] - Q[j]) * u; return a + (b - a) * tall; };
    const fov = g(7), k = Math.tan((fov * DEG) / 2), w = Math.exp(g(5)), h = Math.exp(g(6));
    out.at = [g(0), g(1), g(2)]; out.az = g(3) * DEG; out.el = g(4) * DEG; out.dist = Math.max(h / (2 * k), w / (2 * k * aspect)); out.fov = fov; out.aperture = g(8);
    // 手前の壁より後ろへは下がれない。足りないぶんは画角を広げて補う
    const far = (FAR - out.at[2]) / Math.max(0.2, Math.cos(out.az) * Math.cos(out.el)); if (out.dist > far) { out.fov = (2 / DEG) * Math.atan((k * out.dist) / far); out.dist = far; }
    return out;
  }
  static eye(c, out = [0, 0, 0]) { const e = Math.cos(c.el); out[0] = c.at[0] + c.dist * Math.sin(c.az) * e; out[1] = c.at[1] + c.dist * Math.sin(c.el); out[2] = c.at[2] + c.dist * Math.cos(c.az) * e; return out; }
}

/** 触って遊ぶときの、はじめの眺め。机の全体が、指でねらえる大きさで入る(縦画面では、机の左の端から長い向きに見下ろす) */
const OVER = { wide: { at: [0, 7, 1], az: -7, el: 33, w: 236, h: 94, v: 32, f: 0.5 }, tall: { at: [0, 6, -2], az: -90, el: 50, w: 90, h: 160, v: 46, f: 0.5 } };
export function overview(aspect) {
  const u = ease(Math.min(1, Math.max(0, (1 - aspect) / 0.35))), { wide: p, tall: q } = OVER, g = (k) => p[k] + (q[k] - p[k]) * u, az = g('az') * DEG, el = g('el') * DEG, at = p.at.map((x, i) => x + (q.at[i] - x) * u), k = Math.tan((g('v') * DEG) / 2);
  let dist = Math.max(g('h') / (2 * k), g('w') / (2 * k * aspect)), fov = g('v'), far = 1e9; const d = [Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el)], lo = [ROOM.x0, ROOM.y0, ROOM.z0], hi = [ROOM.x1, ROOM.y1, ROOM.z1];
  for (let i = 0; i < 3; i++) if (Math.abs(d[i]) > 1e-3) far = Math.min(far, ((d[i] > 0 ? hi[i] - 14 : lo[i] + 14) - at[i]) / d[i]);
  if (dist > far) { fov = (2 / DEG) * Math.atan((k * dist) / far); dist = far; } // 壁や天井より後ろへは下がれない。足りないぶんは画角を広げて補う
  return { at, az, el, dist, fov, aperture: g('f') };
}

/** 場面の明かり。電球がともる直前から部屋の光をしぼり、フィラメントの光を主役にする */
export function mood(t, lit = true) {
  const ramp = (a, b) => ease(Math.min(1, Math.max(0, (t - a) / (b - a)))), s = lit ? ramp(23750, 25250) : 0;
  const shade = 0.4 * ramp(10500, 11300) * (1 - ramp(12700, 13600)); // ガラス玉の坂は日陰にあるので、露出を少し開ける
  return { day: 1 + (0.105 - 1) * s, sunK: 1 + (0.16 - 1) * s, ev: 0.85 * s + shade };
}
