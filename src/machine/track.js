// 針金レールの設計。向き(方位角・俯角)を曲率で積分していくタートル方式で中心線を描き、
// 予想速度から「遠心力＋重力がちょうど底に向く」バンク角を求めて 2 本の針金を配置する。
import { V } from './vec.js';

const STEP = 0.25;

export class Track {
  /** p: 始点, yaw: +x から +z へ測る方位角, pitch: 仰角(下りは負) */
  constructor({ p, yaw = 0, pitch = 0, R = 0.8, r = 0.1, gauge = 1.1, v0 = 0, g = 979.76, resist = 6 }) {
    Object.assign(this, { R, r, gauge, g, resist });
    this.p = [...p]; this.yaw = yaw; this.pitch = pitch; this.v0 = v0;
    this.pts = [[...p]]; this.dirs = [this.#dir()];
    this.marks = {};
    const sinA = gauge / 2 / (R + r);
    this.cosA = Math.sqrt(1 - sinA * sinA);
    this.lift = (R + r) * this.cosA; // 針金の中央面から球心までの高さ
    this.k = 1 / (1 + 0.4 / (this.cosA * (R + r) / (R + r)) ** 2); // 並進に回るエネルギーの割合
  }

  #dir() {
    const c = Math.cos(this.pitch);
    return [c * Math.cos(this.yaw), Math.sin(this.pitch), c * Math.sin(this.yaw)];
  }

  #go(len, yawRate, pitchRate, side = 0) {
    const n = Math.max(1, Math.round(len / STEP)), h = len / n;
    const lat = side ? V.norm([-Math.sin(this.yaw), 0, Math.cos(this.yaw)]) : null;
    for (let i = 0; i < n; i++) {
      const s = (i + 0.5) * h;
      this.yaw += (yawRate(s) * h) / 2; this.pitch += (pitchRate(s) * h) / 2;
      const d = this.#dir();
      this.p = V.mad(this.p, d, h);
      if (side) this.p = V.mad(this.p, lat, (side * h * (1 - Math.cos((2 * Math.PI * s) / len))) / len);
      this.yaw += (yawRate(s) * h) / 2; this.pitch += (pitchRate(s) * h) / 2;
      this.pts.push([...this.p]); this.dirs.push(this.#dir());
    }
    return this;
  }

  line(len) { return this.#go(len, () => 0, () => 0); }

  /** 曲率がなめらかに立ち上がり、合計で angle だけ回る重み */
  #bump(angle, radius, ramp) {
    const L = Math.abs(angle) * radius + ramp, k = Math.sign(angle) / radius;
    const f = (s) => { let e = 1; if (s < ramp) e = s / ramp; else if (s > L - ramp) e = (L - s) / ramp; e = Math.max(0, Math.min(1, e)); return k * e * e * (3 - 2 * e); };
    return [L, f];
  }

  turn(angle, radius, ramp = 3) { const [L, f] = this.#bump(angle, radius, ramp); return this.#go(L, f, () => 0); }
  climb(angle, radius, ramp = 3) { const [L, f] = this.#bump(angle, radius, ramp); return this.#go(L, () => 0, f); }
  /** 指定した仰角になるまで縦に曲げる */
  pitchTo(target, radius, ramp = 3) { return this.climb(target - this.pitch, radius, ramp); }
  loop(radius, side, ramp = 3) { const [L, f] = this.#bump(2 * Math.PI, radius, ramp); this.#go(L, () => 0, f, side); this.pitch -= 2 * Math.PI; return this; }
  mark(name) { this.marks[name] = this.pts.length - 1; return this; }

  build() {
    const n = this.pts.length, P = this.pts;
    const T = [], S = [0];
    for (let i = 0; i < n; i++) {
      T.push(V.norm(V.sub(P[Math.min(n - 1, i + 1)], P[Math.max(0, i - 1)])));
      if (i) S.push(S[i - 1] + V.len(V.sub(P[i], P[i - 1])));
    }
    // 予想速度
    const v2 = [this.v0 * this.v0];
    for (let i = 1; i < n; i++) {
      const dy = P[i][1] - P[i - 1][1];
      v2.push(Math.max(1, v2[i - 1] - 2 * this.k * (this.g * dy + this.resist * (S[i] - S[i - 1]))));
    }
    const N = [];
    for (let i = 0; i < n; i++) {
      const a = Math.max(1, Math.min(n - 2, i));
      const h1 = S[a] - S[a - 1], h2 = S[a + 1] - S[a];
      const k = V.mul(V.sub(V.mul(V.sub(P[a + 1], P[a]), 1 / h2), V.mul(V.sub(P[a], P[a - 1]), 1 / h1)), 2 / (h1 + h2));
      let f = V.add(V.mul(k, v2[i]), [0, this.g, 0]);
      f = V.sub(f, V.mul(T[i], V.dot(f, T[i])));
      N.push(V.norm(f));
    }
    // 向きを少しならす
    for (let pass = 0; pass < 6; pass++) {
      const M = N.map((v) => v);
      for (let i = 1; i < n - 1; i++) N[i] = V.norm(V.add(V.add(M[i - 1], V.mul(M[i], 2)), M[i + 1]));
    }
    for (let i = 0; i < n; i++) N[i] = V.norm(V.sub(N[i], V.mul(T[i], V.dot(N[i], T[i]))));
    const B = T.map((t, i) => V.cross(t, N[i]));
    const h = this.gauge / 2;
    this.left = P.map((p, i) => V.mad(p, B[i], -h));
    this.right = P.map((p, i) => V.mad(p, B[i], h));
    this.center = P.map((p, i) => V.mad(p, N[i], this.lift));
    Object.assign(this, { T, N, B, S, v: v2.map(Math.sqrt), n });
    return this;
  }

  /** 弧長 s における情報 */
  at(s) {
    let i = 0; while (i < this.n - 2 && this.S[i + 1] < s) i++;
    return { i, p: this.pts[i], t: this.T[i], n: this.N[i], b: this.B[i], c: this.center[i], v: this.v[i] };
  }
  get length() { return this.S[this.n - 1]; }
}
