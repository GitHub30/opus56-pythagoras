// 部品表(world.json の visuals)から、描画用の立体を組み立てる。
// 同じコードを Blender への書き出しでも使うので、焼き込んだ光と形がぴったり重なる。
//
// 頂点が持つもの
//   P 位置  N 法線  O 素材座標(木目や傷を立体的に刻むための座標。x が繊維の向き)
//   U 展開図の上の位置  M 素材番号  T 色番号  S 部品ごとの乱数  B 動く剛体の番号(0 は静止)

const TAU = Math.PI * 2;
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const hash = (n) => { let t = (n + 0x6d2b79f5) | 0; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

export class Writer {
  constructor(cap = 1 << 16) {
    this.n = 0; this.cap = cap;
    this.P = new Float32Array(cap * 3); this.N = new Float32Array(cap * 3); this.O = new Float32Array(cap * 3); this.U = new Float32Array(cap * 2);
    this.C = new Uint32Array(cap); this.M = new Uint8Array(cap); this.T = new Uint8Array(cap); this.S = new Uint8Array(cap); this.B = new Uint16Array(cap);
    this.charts = []; // [幅, 高さ, 密度]
    this.groups = new Map(); // 描画単位 → 三角形の番号
    this.part = null; this.chart = 0; this.count = 0;
  }
  #grow(need) {
    if (this.n + need <= this.cap) return;
    while (this.n + need > this.cap) this.cap *= 2;
    const old = this.M.length;
    for (const k of ['P', 'N', 'O', 'U', 'C', 'M', 'T', 'S', 'B']) { const a = this[k], b = new a.constructor((a.length / old) * this.cap); b.set(a); this[k] = b; }
  }
  /** これから書く部品の置き場所と素材 */
  begin({ pos = [0, 0, 0], rot = [0, 0, 0, 1], mat = 0, tint = 0, group = 'static', body = 0, grain = 'x', density = 8, seed }) {
    const id = seed ?? this.count; this.count++;
    const [x, y, z, w] = rot;
    this.part = {
      px: pos[0], py: pos[1], pz: pos[2], mat, tint, body, density, s: Math.floor(hash(id * 7919 + 13) * 255.99),
      m: [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w), 2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w), 2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)],
      g: grain === 'y' ? 1 : grain === 'z' ? 2 : 0,
      ox: hash(id * 31 + 1) * 40, oy: 2 + hash(id * 31 + 2) * 7, oz: (hash(id * 31 + 3) - 0.5) * 12,
    };
    let g = this.groups.get(group);
    if (!g) this.groups.set(group, (g = []));
    this.idx = g;
  }
  openChart(w, h, k = 1) { this.charts.push([Math.max(w, 0.02), Math.max(h, 0.02), this.part.density * k]); this.chart = this.charts.length - 1; }
  vert(x, y, z, nx, ny, nz, u, v) {
    if (this.n >= this.cap) this.#grow(1024);
    const i = this.n++, p = this.part, m = p.m, a = i * 3;
    this.P[a] = p.px + m[0] * x + m[1] * y + m[2] * z; this.P[a + 1] = p.py + m[3] * x + m[4] * y + m[5] * z; this.P[a + 2] = p.pz + m[6] * x + m[7] * y + m[8] * z;
    this.N[a] = m[0] * nx + m[1] * ny + m[2] * nz; this.N[a + 1] = m[3] * nx + m[4] * ny + m[5] * nz; this.N[a + 2] = m[6] * nx + m[7] * ny + m[8] * nz;
    if (p.g === 1) { this.O[a] = y + p.ox; this.O[a + 1] = x + p.oy; this.O[a + 2] = z + p.oz; }
    else if (p.g === 2) { this.O[a] = z + p.ox; this.O[a + 1] = y + p.oy; this.O[a + 2] = x + p.oz; }
    else { this.O[a] = x + p.ox; this.O[a + 1] = y + p.oy; this.O[a + 2] = z + p.oz; }
    this.U[i * 2] = u; this.U[i * 2 + 1] = v; this.C[i] = this.chart; this.M[i] = p.mat; this.T[i] = p.tint; this.S[i] = p.s; this.B[i] = p.body;
    return i;
  }
  tri(a, b, c) { this.idx.push(a, b, c); }
  quad(a, b, c, d) { this.idx.push(a, b, c, a, c, d); }

  // ---------------------------------------------------------------- 基本の形
  box([sx, sy, sz], r = 0.05, seg = 2) {
    const H = [sx / 2, sy / 2, sz / 2];
    r = Math.min(r, H[0] * 0.98, H[1] * 0.98, H[2] * 0.98);
    const ks = []; // 45° ごとの折り返しまでを 1 面が受け持つ
    for (let i = 0; i <= seg; i++) ks.push([-1, -Math.tan((Math.PI / 4) * (1 - i / seg))]);
    for (let i = 0; i <= seg; i++) ks.push([1, Math.tan((Math.PI / 4) * (i / seg))]);
    const F = [[0, 1, 2, 1], [0, 2, 1, -1], [1, 2, 0, 1], [1, 0, 2, -1], [2, 0, 1, 1], [2, 1, 0, -1]]; // 法線軸, u 軸, v 軸, 向き(u×v=±n)
    for (const [an, au, av, sg] of F) {
      const w = 2 * H[au], h = 2 * H[av], base = this.n, L = ks.length;
      this.openChart(w, h);
      for (const [sv, tv] of ks) for (const [su, tu] of ks) {
        const n = [0, 0, 0]; n[an] = sg; n[au] = tu; n[av] = tv;
        const l = 1 / Math.hypot(n[0], n[1], n[2]);
        const p = [0, 0, 0]; p[an] = sg * (H[an] - r) + r * n[an] * l; p[au] = su * (H[au] - r) + r * tu * l; p[av] = sv * (H[av] - r) + r * tv * l;
        this.vert(p[0], p[1], p[2], n[0] * l, n[1] * l, n[2] * l, p[au] + H[au], p[av] + H[av]);
      }
      const flip = sg < 0 ? !(this.#cyc(an, au, av)) : this.#cyc(an, au, av);
      for (let j = 0; j < L - 1; j++) for (let i = 0; i < L - 1; i++) {
        const a = base + j * L + i, b = a + 1, c = a + L + 1, d = a + L;
        if (flip) this.quad(a, b, c, d); else this.quad(a, d, c, b);
      }
    }
  }
  #cyc(n, u, v) { return (u + 1) % 3 === v && (v + 1) % 3 === n; }

  /** 断面 [半径, 高さ, …] を y 軸まわりに回す。下から上へ外側をたどる向きで書く */
  lathe(profile, segs = 48, { a0 = 0, a1 = TAU, sharp = 0.6 } = {}) {
    const n = profile.length / 2, R = [], Y = [], S = [0];
    let rmax = 0;
    for (let i = 0; i < n; i++) { R.push(profile[i * 2]); Y.push(profile[i * 2 + 1]); rmax = Math.max(rmax, R[i]); if (i) S.push(S[i - 1] + Math.hypot(R[i] - R[i - 1], Y[i] - Y[i - 1])); }
    const sn = []; for (let i = 0; i < n - 1; i++) { const dr = R[i + 1] - R[i], dy = Y[i + 1] - Y[i], l = Math.hypot(dr, dy) || 1; sn.push([dy / l, -dr / l]); }
    const W = (a1 - a0) * rmax, cuts = Math.max(1, Math.ceil(W / 60));
    for (let c = 0; c < cuts; c++) {
      const b0 = a0 + ((a1 - a0) * c) / cuts, b1 = a0 + ((a1 - a0) * (c + 1)) / cuts, sg = Math.max(2, Math.ceil(segs / cuts));
      this.openChart(W / cuts, S[n - 1]);
      for (let i = 0; i < n - 1; i++) {
        if (S[i + 1] - S[i] < 1e-6) continue;
        const smooth = (j, k) => { if (j < 0 || j >= n - 1) return sn[k]; const d = sn[j][0] * sn[k][0] + sn[j][1] * sn[k][1]; if (d < Math.cos(sharp)) return sn[k]; const x = sn[j][0] + sn[k][0], y = sn[j][1] + sn[k][1], l = Math.hypot(x, y); return [x / l, y / l]; };
        const n0 = smooth(i - 1, i), n1 = smooth(i + 1, i), base = this.n;
        for (let j = 0; j <= sg; j++) {
          const a = b0 + ((b1 - b0) * j) / sg, ca = Math.cos(a), sa = Math.sin(a), u = ((a - b0) * rmax);
          this.vert(R[i] * sa, Y[i], R[i] * ca, n0[0] * sa, n0[1], n0[0] * ca, u, S[i]);
          this.vert(R[i + 1] * sa, Y[i + 1], R[i + 1] * ca, n1[0] * sa, n1[1], n1[0] * ca, u, S[i + 1]);
        }
        for (let j = 0; j < sg; j++) { const a = base + j * 2; if (R[i] > 1e-6) this.tri(a, a + 2, a + 3); if (R[i + 1] > 1e-6) this.tri(a, a + 3, a + 1); }
      }
    }
  }

  cyl(r, h, { bevel, segs } = {}) {
    const b = Math.min(bevel ?? 0.06, r * 0.4, h * 0.3), H = h / 2, q = 0.293 * b;
    this.lathe([0, -H, r - b, -H, r - q, -H + q, r, -H + b, r, H - b, r - q, H - q, r - b, H, 0, H], segs ?? Math.max(16, Math.min(96, Math.ceil(18 + r * 12))), { sharp: 0.85 });
  }

  /** 針金。pts は [x,y,z, …] */
  tube(pts, r, { segs = 10, caps = true, closed = false } = {}) {
    const n = pts.length / 3, at = (i) => [pts[i * 3], pts[i * 3 + 1], pts[i * 3 + 2]];
    const T = []; for (let i = 0; i < n; i++) T.push(norm(sub(at(closed ? (i + 1) % n : Math.min(n - 1, i + 1)), at(closed ? (i - 1 + n) % n : Math.max(0, i - 1)))));
    let u = Math.abs(T[0][1]) < 0.9 ? norm(cross([0, 1, 0], T[0])) : norm(cross([1, 0, 0], T[0]));
    let prev = -1;
    const per = TAU * r, MAX = 70, ring = [];
    const total = (() => { let s = 0; for (let i = 1; i < n; i++) s += Math.hypot(pts[i * 3] - pts[i * 3 - 3], pts[i * 3 + 1] - pts[i * 3 - 2], pts[i * 3 + 2] - pts[i * 3 - 1]); return s; })();
    const parts = Math.max(1, Math.ceil(total / MAX)), cut = total / parts;
    let k = 0, acc = 0;
    this.openChart(cut, per);
    const emit = (i, uu) => {
      const t = T[i], v = cross(t, u), p = at(i), b = this.n;
      for (let j = 0; j <= segs; j++) { const a = (j / segs) * TAU, c = Math.cos(a), s = Math.sin(a), nx = u[0] * c + v[0] * s, ny = u[1] * c + v[1] * s, nz = u[2] * c + v[2] * s; this.vert(p[0] + nx * r, p[1] + ny * r, p[2] + nz * r, nx, ny, nz, uu, (j / segs) * per); }
      return b;
    };
    for (let i = 0; i < n; i++) {
      if (i) { acc += Math.hypot(pts[i * 3] - pts[i * 3 - 3], pts[i * 3 + 1] - pts[i * 3 - 2], pts[i * 3 + 2] - pts[i * 3 - 1]); const t = T[i], d = u[0] * t[0] + u[1] * t[1] + u[2] * t[2]; u = norm([u[0] - d * t[0], u[1] - d * t[1], u[2] - d * t[2]]); }
      const b = emit(i, acc - k * cut);
      if (prev >= 0) for (let j = 0; j < segs; j++) this.quad(prev + j, prev + j + 1, b + j + 1, b + j);
      prev = b;
      if (acc >= (k + 1) * cut - 1e-6 && i < n - 1) { k++; this.openChart(cut + 0.5, per); prev = emit(i, 0); acc = k * cut; }
      ring[i ? 1 : 0] = { p: at(i), t: T[i], u: [...u] };
    }
    if (caps) for (const e of [0, 1]) {
      const { p, t, u: q } = ring[e] ?? ring[0], s = e ? 1 : -1, v = cross(t, q);
      this.openChart(2 * r, 2 * r);
      const c = this.vert(p[0] + t[0] * r * 0.35 * s, p[1] + t[1] * r * 0.35 * s, p[2] + t[2] * r * 0.35 * s, t[0] * s, t[1] * s, t[2] * s, r, r), b = this.n;
      for (let j = 0; j <= segs; j++) { const a = (j / segs) * TAU, x = Math.cos(a), y = Math.sin(a), nn = norm([q[0] * x + v[0] * y + t[0] * s, q[1] * x + v[1] * y + t[1] * s, q[2] * x + v[2] * y + t[2] * s]); this.vert(p[0] + (q[0] * x + v[0] * y) * r, p[1] + (q[1] * x + v[1] * y) * r, p[2] + (q[2] * x + v[2] * y) * r, nn[0], nn[1], nn[2], r + r * x, r + r * y); }
      for (let j = 0; j < segs; j++) if (e) this.tri(c, b + j, b + j + 1); else this.tri(c, b + j + 1, b + j);
    }
  }

  /** XY 平面の多角形(反時計回り)を Z 方向へ押し出す。凸の角は bevel で丸める */
  extrude(poly, depth, bevel = 0.06) {
    const n = poly.length / 2, pts = [];
    for (let i = 0; i < n; i++) {
      const a = [poly[((i + n - 1) % n) * 2], poly[((i + n - 1) % n) * 2 + 1]], b = [poly[i * 2], poly[i * 2 + 1]], c = [poly[((i + 1) % n) * 2], poly[((i + 1) % n) * 2 + 1]];
      const l1 = Math.hypot(b[0] - a[0], b[1] - a[1]), l2 = Math.hypot(c[0] - b[0], c[1] - b[1]);
      const e1 = [(b[0] - a[0]) / l1, (b[1] - a[1]) / l1], e2 = [(c[0] - b[0]) / l2, (c[1] - b[1]) / l2], cr = e1[0] * e2[1] - e1[1] * e2[0];
      const half = Math.atan2(cr, e1[0] * e2[0] + e1[1] * e2[1]) / 2;
      const n1 = [e1[1], -e1[0]], n2 = [e2[1], -e2[0]];
      if (cr <= 0.02) { pts.push([b[0], b[1], n1, n2, half]); continue; }
      const t = Math.min(bevel * Math.tan(half), l1 * 0.45, l2 * 0.45), r = t / Math.tan(half), o = [b[0] - e1[0] * t - n1[0] * r, b[1] - e1[1] * t - n1[1] * r];
      const K = Math.max(2, Math.ceil(half / 0.35)), a0 = Math.atan2(n1[1], n1[0]);
      for (let k = 0; k <= K; k++) { const q = a0 + (2 * half * k) / K, m = [Math.cos(q), Math.sin(q)]; pts.push([o[0] + m[0] * r, o[1] + m[1] * r, m, m, 0]); }
    }
    const N = pts.length, H = depth / 2, e = Math.min(bevel, H * 0.4), D = H - e;
    let per = 0; const S = [0];
    for (let i = 0; i < N; i++) { const p = pts[i], q = pts[(i + 1) % N]; per += Math.hypot(q[0] - p[0], q[1] - p[1]); S.push(per); }
    // 側面。鋭い角では展開図も分ける
    const side = (i0, i1) => {
      this.openChart(S[i1] - S[i0], depth);
      for (let i = i0; i < i1; i++) {
        const p = pts[i % N], q = pts[(i + 1) % N], n0 = p[3], n1 = q[2], b = this.n;
        for (const [w, m, u] of [[p, n0, S[i] - S[i0]], [q, n1, S[i + 1] - S[i0]]]) for (const z of [-D, D]) this.vert(w[0], w[1], z, m[0], m[1], 0, u, z + H);
        this.quad(b, b + 2, b + 3, b + 1);
        // 端の面取り
        for (const s of [-1, 1]) {
          const c = this.n, f = Math.SQRT1_2;
          for (const [w, m, u] of [[p, n0, S[i] - S[i0]], [q, n1, S[i + 1] - S[i0]]]) {
            this.vert(w[0], w[1], s * D, m[0], m[1], 0, u, s * D + H);
            this.vert(w[0] - m[0] * e * 0.293, w[1] - m[1] * e * 0.293, s * (D + e * 0.707), m[0] * f, m[1] * f, s * f, u, s * (D + e * 0.5) + H);
            this.vert(w[0] - m[0] * e, w[1] - m[1] * e, s * H, 0, 0, s, u, s * H + H);
          }
          if (s > 0) { this.quad(c, c + 3, c + 4, c + 1); this.quad(c + 1, c + 4, c + 5, c + 2); } else { this.quad(c, c + 1, c + 4, c + 3); this.quad(c + 1, c + 2, c + 5, c + 4); }
        }
      }
    };
    let i0 = pts.findIndex((p) => p[2] !== p[3]); if (i0 < 0) i0 = 0;
    // i0 から一周(配列を回す)
    const rot = pts.slice(i0).concat(pts.slice(0, i0)); pts.splice(0, N, ...rot);
    per = 0; for (let i = 0; i < N; i++) { const p = pts[i], q = pts[(i + 1) % N]; per += Math.hypot(q[0] - p[0], q[1] - p[1]); S[i + 1] = per; }
    let a = 0; for (let i = 1; i <= N; i++) if (i === N || pts[i][2] !== pts[i][3] || S[i] - S[a] > 40) { side(a, i); a = i; }
    // ふた
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; for (const p of pts) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); }
    const flat = pts.map((p) => { const mx = p[2][0] + p[3][0], my = p[2][1] + p[3][1], l = Math.hypot(mx, my) || 1, c = Math.max(0.35, (p[2][0] * mx + p[2][1] * my) / l); return [p[0] - (mx / l) * (e / c), p[1] - (my / l) * (e / c)]; });
    const tris = earclip(flat);
    for (const s of [-1, 1]) {
      this.openChart(x1 - x0, y1 - y0);
      const b = this.n; for (const p of flat) this.vert(p[0], p[1], s * H, 0, 0, s, p[0] - x0, p[1] - y0);
      for (const [i, j, k] of tris) if (s > 0) this.tri(b + i, b + j, b + k); else this.tri(b + i, b + k, b + j);
    }
  }

  ball(r, su = 64, sv = 40) {
    this.openChart(TAU * r, Math.PI * r, 0.25);
    const b = this.n;
    for (let j = 0; j <= sv; j++) for (let i = 0; i <= su; i++) { const a = (i / su) * TAU, t = (j / sv) * Math.PI, s = Math.sin(t), n = [s * Math.cos(a), Math.cos(t), s * Math.sin(a)]; this.vert(n[0] * r, n[1] * r, n[2] * r, n[0], n[1], n[2], a * r, t * r); }
    for (let j = 0; j < sv; j++) for (let i = 0; i < su; i++) { const a = b + j * (su + 1) + i, c = a + su + 1; if (j) this.tri(a, a + 1, c + 1); if (j < sv - 1) this.tri(a, c + 1, c); }
  }

  /** 厚みのある回転面(漏斗・皿・ベル)。profile の両側に t ずつ厚みをつけ、縁を丸くつなぐ */
  shell(profile, t, segs, opt) {
    const n = profile.length / 2, A = [], B = [];
    for (let i = 0; i < n; i++) {
      const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1), dr = profile[b * 2] - profile[a * 2], dy = profile[b * 2 + 1] - profile[a * 2 + 1], l = Math.hypot(dr, dy) || 1, nr = dy / l, ny = -dr / l;
      A.push(Math.max(0, profile[i * 2] + nr * t), profile[i * 2 + 1] + ny * t); // 外(下)側
      B.unshift(Math.max(0, profile[i * 2] - nr * t), profile[i * 2 + 1] - ny * t); // 内(上)側
    }
    const e = [n - 1].map((i) => { const dr = profile[i * 2] - profile[i * 2 - 2], dy = profile[i * 2 + 1] - profile[i * 2 - 1], l = Math.hypot(dr, dy) || 1; return [profile[i * 2] + (dr / l) * t, profile[i * 2 + 1] + (dy / l) * t]; })[0];
    const loop = [...A, ...e, ...B];
    if (profile[0] > 1e-3) { const dr = profile[2] - profile[0], dy = profile[3] - profile[1], l = Math.hypot(dr, dy) || 1; loop.push(profile[0] - (dr / l) * t, profile[1] - (dy / l) * t, A[0], A[1]); }
    this.lathe(loop, segs, { sharp: 1.0, ...opt });
  }

  /** 平たい四辺形(紙・葉など)。両面 */
  sheet(cols, rows, f, W = 1, H = 1) {
    for (const s of [1, -1]) {
      this.openChart(W, H);
      const b = this.n;
      for (let j = 0; j <= rows; j++) for (let i = 0; i <= cols; i++) {
        const u = i / cols, v = j / rows, p = f(u, v), e = 1e-3, px = f(Math.min(1, u + e), v), pm = f(Math.max(0, u - e), v), qx = f(u, Math.min(1, v + e)), qm = f(u, Math.max(0, v - e));
        const n = norm(cross(sub(px, pm), sub(qx, qm)));
        this.vert(p[0] + n[0] * 0.012 * s, p[1] + n[1] * 0.012 * s, p[2] + n[2] * 0.012 * s, n[0] * s, n[1] * s, n[2] * s, u * W, v * H);
      }
      for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) { const a = b + j * (cols + 1) + i, c = a + cols + 1; if (s > 0) this.quad(a, a + 1, c + 1, c); else this.quad(a, c, c + 1, a + 1); }
    }
  }

  // ---------------------------------------------------------------- 展開図を 1 枚の画像に詰める
  pack(width, pad = 2, fit = 1) {
    const list = this.charts.map(([w, h, d], i) => { let a = Math.max(2, Math.ceil(w * d * fit)), b = Math.max(2, Math.ceil(h * d * fit)), t = b > a; if (t) [a, b] = [b, a]; return { i, w: a, h: b, t }; });
    list.sort((p, q) => q.h - p.h || q.w - p.w || p.i - q.i);
    const rects = new Array(list.length), sky = [[0, 0, width]]; // [x, y, 幅]
    let top = 0;
    for (const c of list) {
      const w = c.w + pad * 2, h = c.h + pad * 2;
      if (w > width) throw new Error(`展開図が幅に入らない ${w}`);
      let best = Infinity, bx = 0, bi = 0;
      for (let i = 0; i < sky.length; i++) {
        const x = sky[i][0]; if (x + w > width) break;
        let y = 0, r = w; for (let j = i; r > 0; j++) { y = Math.max(y, sky[j][1]); r -= sky[j][2] - (j === i ? 0 : 0); }
        if (y + h < best) { best = y + h; bx = x; bi = i; }
      }
      const y = best - h; rects[c.i] = { x: bx + pad, y: y + pad, w: c.w, h: c.h, t: c.t };
      let r = w, i = bi; const add = [bx, best, w];
      while (r > 0) { const s = sky[i]; if (s[2] <= r) { r -= s[2]; sky.splice(i, 1); } else { s[0] += r; s[2] -= r; r = 0; } }
      sky.splice(bi, 0, add);
      for (let j = 0; j < sky.length - 1;) if (sky[j][1] === sky[j + 1][1]) { sky[j][2] += sky[j + 1][2]; sky.splice(j + 1, 1); } else j++;
      top = Math.max(top, best);
    }
    this.rects = rects; this.atlas = { width, height: top };
    const uv = (this.LM = new Float32Array(this.n * 2));
    for (let i = 0; i < this.n; i++) {
      const c = this.C[i], r = rects[c], [w, h] = this.charts[c]; let u = Math.min(1, Math.max(0, this.U[i * 2] / w)), v = Math.min(1, Math.max(0, this.U[i * 2 + 1] / h));
      if (r.t) [u, v] = [v, u];
      uv[i * 2] = r.x + 0.5 + u * (r.w - 1); uv[i * 2 + 1] = r.y + 0.5 + v * (r.h - 1); // 画素単位。端の画素の中心を使う
    }
    return this.atlas;
  }
}

/** 多角形を三角形に切り分ける。重なった点は先に 1 つにまとめる */
function earclip(p) {
  const idx = [];
  for (let i = 0; i < p.length; i++) { const q = p[(i + p.length - 1) % p.length]; if (Math.hypot(p[i][0] - q[0], p[i][1] - q[1]) > 1e-5) idx.push(i); }
  const area = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]), out = [];
  while (idx.length > 3) {
    const L = idx.length;
    let pick = -1, most = -1, flat = -1;
    for (let i = 0; i < L; i++) {
      const a = p[idx[(i + L - 1) % L]], b = p[idx[i]], c = p[idx[(i + 1) % L]], A = area(a, b, c);
      if (Math.abs(A) < 1e-9) { flat = i; continue; }
      if (A < 0 || A <= most) continue;
      if (idx.some((k) => { const q = p[k]; return area(a, b, q) > 1e-9 && area(b, c, q) > 1e-9 && area(c, a, q) > 1e-9; })) continue;
      most = A; pick = i;
    }
    if (pick < 0) { if (flat < 0) throw new Error('多角形を切り分けられない'); idx.splice(flat, 1); continue; }
    out.push([idx[(pick + L - 1) % L], idx[pick], idx[(pick + 1) % L]]); idx.splice(pick, 1);
  }
  out.push(idx);
  return out;
}
export { TAU, norm, cross, sub, hash };
