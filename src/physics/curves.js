// 滑らかな曲線・回転面と球の最近点計算。
//
// 三角形メッシュや折れ線で近似したレールは、継ぎ目を越えるたびに球の速度を
// 少しずつ奪う(1 周 2π を N 分割すると約 4π²/N のエネルギー損失)。
// ここでは 3 次エルミート曲線のまま最近点を解くので、その人工的な損失がない。
//
// どのブラウザでもビット単位で同じ結果になるよう、使う演算は + - * / sqrt のみ。

/** 針金(半径 r の円断面を曲線に沿って掃引したもの) */
export class Wire {
  constructor(def) {
    this.id = def.id;
    this.r = def.r;
    this.mu = def.mu ?? 0.3;
    this.e = def.e ?? 0.25;
    this.crr = def.crr ?? 0.0012; // 転がり抵抗係数
    this.spin = def.spin ?? 0.003; // 接点まわりのスピン摩擦(接触半径/球半径 × μ)
    this.sound = def.sound ?? 'rail';
    const n = (this.n = def.pts.length / 3);
    this.P = Float64Array.from(def.pts);
    const T = (this.T = new Float64Array(n * 3));
    const P = this.P;
    // 弦長パラメータの中心差分で接線を求める(C1 連続)
    for (let i = 0; i < n; i++) {
      const a = Math.max(0, i - 1) * 3, b = Math.min(n - 1, i + 1) * 3;
      let dx = P[b] - P[a], dy = P[b + 1] - P[a + 1], dz = P[b + 2] - P[a + 2];
      const l = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1;
      T[i * 3] = dx / l; T[i * 3 + 1] = dy / l; T[i * 3 + 2] = dz / l;
    }
    this.H = new Float64Array(n - 1);
    const lo = (this.lo = [Infinity, Infinity, Infinity]);
    const hi = (this.hi = [-Infinity, -Infinity, -Infinity]);
    for (let i = 0; i < n; i++) {
      for (let k = 0; k < 3; k++) {
        lo[k] = Math.min(lo[k], P[i * 3 + k]);
        hi[k] = Math.max(hi[k], P[i * 3 + k]);
      }
      if (i < n - 1) {
        const dx = P[i * 3 + 3] - P[i * 3], dy = P[i * 3 + 4] - P[i * 3 + 1], dz = P[i * 3 + 5] - P[i * 3 + 2];
        this.H[i] = Math.sqrt(dx * dx + dy * dy + dz * dz);
      }
    }
    // 最近点の出力
    this.nx = 0; this.ny = 0; this.nz = 0; this.gap = Infinity;
    this.tx = 0; this.ty = 0; this.tz = 0;
  }

  near(x, y, z, m) {
    const { lo, hi } = this;
    return x > lo[0] - m && x < hi[0] + m && y > lo[1] - m && y < hi[1] + m && z > lo[2] - m && z < hi[2] + m;
  }

  /** 全体探索。最も近い区間の番号を返す */
  locate(x, y, z) {
    const { P, n } = this;
    const stride = 4;
    let best = Infinity, bi = 0;
    for (let i = 0; i < n; i += stride) {
      const dx = P[i * 3] - x, dy = P[i * 3 + 1] - y, dz = P[i * 3 + 2] - z;
      const d = dx * dx + dy * dy + dz * dz;
      if (d < best) { best = d; bi = i; }
    }
    const a = Math.max(0, bi - stride), b = Math.min(n - 1, bi + stride);
    for (let i = a; i <= b; i++) {
      const dx = P[i * 3] - x, dy = P[i * 3 + 1] - y, dz = P[i * 3 + 2] - z;
      const d = dx * dx + dy * dy + dz * dz;
      if (d < best) { best = d; bi = i; }
    }
    return Math.min(bi, n - 2);
  }

  /** 球心 (x,y,z)・半径 R に対する法線と隙間。seg は探索の出発区間 */
  eval(x, y, z, R, seg) {
    const { P, T, H, n } = this;
    let i = seg, u = 0.5;
    for (let hop = 0; hop < 6; hop++) {
      const a = i * 3, b = a + 3, h = H[i];
      const cx = P[b] - P[a], cy = P[b + 1] - P[a + 1], cz = P[b + 2] - P[a + 2];
      u = ((x - P[a]) * cx + (y - P[a + 1]) * cy + (z - P[a + 2]) * cz) / (h * h);
      if (u < -0.02 && i > 0) { i--; continue; }
      if (u > 1.02 && i < n - 2) { i++; continue; }
      break;
    }
    const a = i * 3, b = a + 3, h = H[i];
    if (u < 0) u = 0; else if (u > 1) u = 1;
    let qx = 0, qy = 0, qz = 0, d1x = 0, d1y = 0, d1z = 0;
    for (let it = 0; it < 3; it++) {
      const u2 = u * u, u3 = u2 * u;
      const h00 = 2 * u3 - 3 * u2 + 1, h10 = (u3 - 2 * u2 + u) * h, h01 = 3 * u2 - 2 * u3, h11 = (u3 - u2) * h;
      const g00 = 6 * u2 - 6 * u, g10 = (3 * u2 - 4 * u + 1) * h, g01 = -g00, g11 = (3 * u2 - 2 * u) * h;
      const k00 = 12 * u - 6, k10 = (6 * u - 4) * h, k01 = -k00, k11 = (6 * u - 2) * h;
      qx = h00 * P[a] + h10 * T[a] + h01 * P[b] + h11 * T[b];
      qy = h00 * P[a + 1] + h10 * T[a + 1] + h01 * P[b + 1] + h11 * T[b + 1];
      qz = h00 * P[a + 2] + h10 * T[a + 2] + h01 * P[b + 2] + h11 * T[b + 2];
      d1x = g00 * P[a] + g10 * T[a] + g01 * P[b] + g11 * T[b];
      d1y = g00 * P[a + 1] + g10 * T[a + 1] + g01 * P[b + 1] + g11 * T[b + 1];
      d1z = g00 * P[a + 2] + g10 * T[a + 2] + g01 * P[b + 2] + g11 * T[b + 2];
      if (it === 2) break;
      const d2x = k00 * P[a] + k10 * T[a] + k01 * P[b] + k11 * T[b];
      const d2y = k00 * P[a + 1] + k10 * T[a + 1] + k01 * P[b + 1] + k11 * T[b + 1];
      const d2z = k00 * P[a + 2] + k10 * T[a + 2] + k01 * P[b + 2] + k11 * T[b + 2];
      const ex = qx - x, ey = qy - y, ez = qz - z;
      const f = ex * d1x + ey * d1y + ez * d1z;
      const fp = d1x * d1x + d1y * d1y + d1z * d1z + ex * d2x + ey * d2y + ez * d2z;
      if (fp > 1e-12) u -= f / fp;
      if (u < 0) u = 0; else if (u > 1) u = 1;
    }
    let nx = x - qx, ny = y - qy, nz = z - qz;
    const d = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1e-9;
    this.nx = nx / d; this.ny = ny / d; this.nz = nz / d;
    this.gap = d - R - this.r;
    const tl = Math.sqrt(d1x * d1x + d1y * d1y + d1z * d1z) || 1;
    this.tx = d1x / tl; this.ty = d1y / tl; this.tz = d1z / tl;
    this.seg = i;
    return this.gap;
  }
}

/** 回転面(漏斗など)。profile は [半径, 高さ] の並び、厚み 2r の板として扱う */
export class Revolve {
  constructor(def) {
    this.id = def.id;
    this.cx = def.x; this.cz = def.z;
    this.r = def.r;
    this.mu = def.mu ?? 0.25;
    this.e = def.e ?? 0.3;
    this.crr = def.crr ?? 0.0015;
    this.spin = def.spin ?? 0.003;
    this.sound = def.sound ?? 'funnel';
    // 2 次元の断面曲線を z=0 の針金として再利用する
    const n = def.profile.length / 2, pts = new Array(n * 3);
    let rmax = 0, y0 = Infinity, y1 = -Infinity;
    for (let i = 0; i < n; i++) {
      pts[i * 3] = def.profile[i * 2]; pts[i * 3 + 1] = def.profile[i * 2 + 1]; pts[i * 3 + 2] = 0;
      rmax = Math.max(rmax, def.profile[i * 2]);
      y0 = Math.min(y0, def.profile[i * 2 + 1]); y1 = Math.max(y1, def.profile[i * 2 + 1]);
    }
    this.w = new Wire({ id: def.id, r: def.r, pts });
    this.rmax = rmax; this.y0 = y0; this.y1 = y1;
    this.nx = 0; this.ny = 0; this.nz = 0; this.gap = Infinity;
  }

  near(x, y, z, m) {
    const dx = x - this.cx, dz = z - this.cz, r = this.rmax + m;
    return y > this.y0 - m && y < this.y1 + m && dx * dx + dz * dz < r * r;
  }

  locate(x, y, z) {
    const dx = x - this.cx, dz = z - this.cz;
    return this.w.locate(Math.sqrt(dx * dx + dz * dz), y, 0);
  }

  eval(x, y, z, R, seg) {
    const dx = x - this.cx, dz = z - this.cz;
    const rho = Math.sqrt(dx * dx + dz * dz) || 1e-9;
    this.w.eval(rho, y, 0, R, seg);
    this.nx = (this.w.nx * dx) / rho;
    this.ny = this.w.ny;
    this.nz = (this.w.nx * dz) / rho;
    this.gap = this.w.gap;
    return this.gap;
  }
}
