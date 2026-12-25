// 起動時に計算で作る小さな表: ノイズの塊、染料と焼き戻し色、ドミノの接地影
import { DYES, BOOKS, VARIANTS, VARIANT_LIST } from './materials.js';

export function noiseVolume(n = 64) {
  const a = new Uint8Array(n * n * n * 4); let s = 0x9e3779b9;
  for (let i = 0; i < a.length; i++) { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; a[i] = s >>> 24; }
  return a;
}

/** 鋼の焼き戻し色。表面の酸化膜(厚さ d)で反射した光の干渉を、波長ごとに計算して色にする */
export function temperColor(d) {
  // CIE 1931 等色関数の近似(Wyman ほか 2013)
  const g = (x, m, a, b) => Math.exp(-0.5 * ((x - m) * (x < m ? a : b)) ** 2);
  let X = 0, Y = 0, Z = 0, W = 0;
  for (let l = 400; l <= 700; l += 5) {
    const x = 1.056 * g(l, 599.8, 0.0264, 0.0323) + 0.362 * g(l, 442, 0.0624, 0.0374) - 0.065 * g(l, 501.1, 0.049, 0.0382);
    const y = 0.821 * g(l, 568.8, 0.0213, 0.0247) + 0.286 * g(l, 530.9, 0.0613, 0.0322);
    const z = 1.217 * g(l, 437, 0.0845, 0.0278) + 0.681 * g(l, 459, 0.0385, 0.0725);
    // 空気 / 酸化鉄 n=2.35+0.1i / 鋼 n=2.9+3.3i の薄膜(エアリーの式)
    const n1 = [2.35, 0.1], n2 = [2.9, 3.3];
    const div = (a, b) => { const q = b[0] * b[0] + b[1] * b[1]; return [(a[0] * b[0] + a[1] * b[1]) / q, (a[1] * b[0] - a[0] * b[1]) / q]; }, mul = (a, b) => [a[0] * b[0] - a[1] * b[1], a[0] * b[1] + a[1] * b[0]];
    const r1 = div([1 - n1[0], -n1[1]], [1 + n1[0], n1[1]]), r2 = div([n1[0] - n2[0], n1[1] - n2[1]], [n1[0] + n2[0], n1[1] + n2[1]]);
    const k = (4 * Math.PI * d) / l, e = Math.exp(-k * n1[1]), ph = [e * Math.cos(k * n1[0]), e * Math.sin(k * n1[0])], r2p = mul(r2, ph), t = mul(r1, r2p);
    const r = div([r1[0] + r2p[0], r1[1] + r2p[1]], [1 + t[0], t[1]]), R = r[0] * r[0] + r[1] * r[1];
    X += R * x; Y += R * y; Z += R * z; W += y;
  }
  X /= W; Y /= W; Z /= W; // 等エネルギー光源のもとで
  const wb = [1 / 1.2048, 1 / 0.9484, 1 / 0.9087]; // 白が白に見えるように
  return [(3.2406 * X - 1.5372 * Y - 0.4986 * Z) * wb[0], (-0.9689 * X + 1.8758 * Y + 0.0415 * Z) * wb[1], (0.0557 * X - 0.204 * Y + 1.057 * Z) * wb[2]].map((v) => Math.max(0.03, v));
}

export const GLASS_TINT = [[0.03, 0.12, 0.72], [0.86, 0.36, 0.03], [0.03, 0.46, 0.14], [0.7, 0.03, 0.05], [0.3, 0.72, 0.82], [0.36, 0.08, 0.6]];

export function colorTable() {
  const a = new Float32Array(256 * 4 * 4), put = (r, i, c) => a.set([c[0], c[1], c[2], 1], (r * 256 + i) * 4);
  const lerp = (L, t) => { const x = t * (L.length - 1), i = Math.min(L.length - 2, Math.floor(x)), f = x - i; return L[i].map((v, c) => v + (L[i + 1][c] - v) * f); };
  for (let i = 0; i < 256; i++) {
    const t = i / 255;
    put(0, i, lerp(DYES, t));
    put(1, i, lerp([[0.66, 0.42, 0.21], [0.6, 0.33, 0.13], [0.52, 0.23, 0.07], [0.43, 0.145, 0.045], [0.32, 0.075, 0.03], [0.2, 0.034, 0.02], [0.2, 0.034, 0.02]], t * 6.4 / 6 > 1 ? 1 : t * 6.4 / 6));
    put(2, i, temperColor(22 + 54 * t)); // 22nm(麦わら色)→ 紫 → 76nm(淡い青)
  }
  BOOKS.forEach((c, i) => put(3, i, c)); VARIANT_LIST.forEach((k, i) => put(3, 128 + i, VARIANTS[k])); GLASS_TINT.forEach((c, i) => put(3, 200 + i, c));
  return a;
}

/** 傾き φ のドミノが、床の点から見た空をどれだけ隠すか(ランベルトの形態係数の厳密解) */
export const FOOT = { u0: -5, u1: 9, v1: 5, nu: 56, nv: 20, np: 13 };
export function footprintTable([T, H, W]) {
  const { u0, u1, v1, nu, nv, np } = FOOT, out = new Uint8Array(nu * nv * np);
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const F = [[0, 1, 3, 2], [4, 6, 7, 5], [0, 4, 5, 1], [2, 3, 7, 6], [0, 2, 6, 4], [1, 5, 7, 3]];
  for (let k = 0; k < np; k++) {
    const p = ((k / (np - 1)) * Math.PI) / 2, c = Math.cos(p), s = Math.sin(p), V = [];
    for (const x of [-T, 0]) for (const y of [0, H]) for (const z of [-W / 2, W / 2]) V.push([x * c + y * s, 0.002 - x * s + y * c, z]);
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
      const P = [u0 + ((u1 - u0) * (i + 0.5)) / nu, 0, (v1 * (j + 0.5)) / nv]; let f = 0;
      for (const q of F) {
        const a = V[q[0]], b = V[q[1]], d = V[q[2]], n = cross(sub(b, a), sub(d, a));
        if (dot(n, sub(P, a)) <= 0) continue; // この面は見えない
        let g = 0;
        for (let e = 0; e < 4; e++) { const r1 = sub(V[q[e]], P), r2 = sub(V[q[(e + 1) % 4]], P), l1 = Math.hypot(...r1), l2 = Math.hypot(...r2), x = cross(r1, r2), l = Math.hypot(...x) || 1; g += (Math.acos(Math.max(-1, Math.min(1, dot(r1, r2) / (l1 * l2)))) * x[1]) / l; }
        f += Math.abs(g) / (2 * Math.PI);
      }
      out[(k * nv + j) * nu + i] = Math.round(255 * (1 - Math.min(1, f)));
    }
  }
  return out;
}
