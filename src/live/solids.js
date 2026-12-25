// 見た目だけの部品(支柱・小物・部屋)に当たり判定を付ける。
//
// 本編の装置は、触れ合う所だけに当たり判定を持っている。好きな所へ球を落とせるようにするには、
// 棚もマグカップも針金も、見えているものすべてが固くなければならない。
// 形の記述(world.visuals)から、描いている形と同じ寸法の立体を起こし、素材と場所ごとに三角形の網へまとめる。
// 1700 個の部品を別々に持つと、だれも触れていなくても 1 歩ごとの計算が 4 倍に延びる。
// かといって 1 枚にすると、机の上の球が部屋じゅうの部品と比べられてしまうので、場所でも区切る。
import { Q, V } from '../machine/vec.js';
import { ROOM } from '../machine/dress.js';

/** 素材 → [音の種類, 摩擦, 反発] */
const WOOD = ['wood', 0.4, 0.3], METAL = ['metal', 0.3, 0.45], CLAY = ['ceramic', 0.25, 0.5], PAGE = ['book', 0.45, 0.12], SOFT = ['felt', 0.6, 0.08], PANE = ['pane', 0.25, 0.4], HOUSE = ['floor', 0.4, 0.35], WALL = ['wall', 0.6, 0.25];
const FEEL = {
  wood: WOOD, lacquer: WOOD, bark: WOOD, brass: METAL, nickel: METAL, steel: METAL, copper: METAL, cell: METAL, ceramic: CLAY, terracotta: CLAY, glass: ['glass', 0.25, 0.5], glassPlate: PANE, bulb: PANE,
  paper: PAGE, plan: PAGE, blueprint: PAGE, print: PAGE, book: PAGE, cloth: PAGE, felt: SOFT, thread: SOFT, cord: SOFT, rubber: SOFT, rug: ['rug', 0.8, 0.05], floor: HOUSE, enamel: HOUSE, plaster: WALL,
};
const SKIP = /^(sky|linen|leaf|coffee)$/; // 空、カーテン、葉。コーヒーは液体なので、球は沈む
export const BULB = [0, 0.12, 1.2, 0.12, 1.22, 0.7, 1.45, 1.4, 2.05, 2.3, 2.55, 3.3, 2.68, 4.1, 2.5, 5.0, 1.95, 5.85, 1.1, 6.42, 0.4, 6.6, 0, 6.86];

/** 折れ線を、ずれが tol 以下になるまで間引く(Douglas–Peucker) */
export function thin(pts, tol) {
  const n = pts.length / 3, keep = new Uint8Array(n), P = (i) => [pts[i * 3], pts[i * 3 + 1], pts[i * 3 + 2]], stack = [[0, n - 1]]; keep[0] = keep[n - 1] = 1;
  while (stack.length) {
    const [a, b] = stack.pop(); if (b - a < 2) continue; const A = P(a), d = V.sub(P(b), A), L = V.dot(d, d); let far = tol * tol, at = -1;
    for (let i = a + 1; i < b; i++) { const e = V.sub(P(i), A), u = L > 1e-9 ? Math.min(1, Math.max(0, V.dot(e, d) / L)) : 0, q = V.sub(e, V.mul(d, u)), k = V.dot(q, q); if (k > far) { far = k; at = i; } }
    if (at > 0) { keep[at] = 1; stack.push([a, at], [at, b]); }
  }
  const out = []; for (let i = 0; i < n; i++) if (keep[i]) out.push(P(i)); return out;
}

// ------------------------------------------------------------------ 形 → 閉じた三角形の網
/** 断面 [半径, 高さ, …] を y 軸のまわりに回す */
export function spin(profile, segs) {
  const n = profile.length / 2, P = [], T = [];
  for (let j = 0; j < segs; j++) { const a = (j / segs) * 2 * Math.PI, c = Math.cos(a), s = Math.sin(a); for (let i = 0; i < n; i++) P.push([profile[i * 2] * s, profile[i * 2 + 1], profile[i * 2] * c]); }
  for (let j = 0; j < segs; j++) { const k = ((j + 1) % segs) * n, a = j * n; for (let i = 0; i + 1 < n; i++) { if (profile[i * 2] > 1e-6) T.push([a + i, k + i, k + i + 1]); if (profile[i * 2 + 2] > 1e-6) T.push([a + i, k + i + 1, a + i + 1]); } }
  return { P, T };
}
const box = ([w, h, d]) => { const P = []; for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1]) P.push([(x * w) / 2, (y * h) / 2, (z * d) / 2]); return { P, T: [[0, 1, 3], [0, 3, 2], [4, 6, 7], [4, 7, 5], [0, 4, 5], [0, 5, 1], [2, 3, 7], [2, 7, 6], [0, 2, 6], [0, 6, 4], [1, 5, 7], [1, 7, 3]] }; };
const cyl = (r, h, segs) => spin([0, -h / 2, r, -h / 2, r, h / 2, 0, h / 2], segs);
const ball = (r) => { const p = [], n = r > 1 ? 14 : 8; for (let i = 0; i <= n; i++) { const a = (i / n) * Math.PI; p.push(i % n ? r * Math.sin(a) : 0, -r * Math.cos(a)); } return spin(p, n * 2); };
const prism = (pts, depth) => { const n = pts.length / 2, P = [], T = []; for (const s of [-1, 1]) for (let i = 0; i < n; i++) P.push([pts[i * 2], pts[i * 2 + 1], (s * depth) / 2]); for (let i = 1; i + 1 < n; i++) T.push([0, i + 1, i], [n, n + i, n + i + 1]); for (let i = 0; i < n; i++) { const j = (i + 1) % n; T.push([i, j, n + j], [i, n + j, n + i]); } return { P, T }; };

/** visual 1 つ → 局所座標の網(複数もありうる) */
function pieces(v) {
  const max = (p) => Math.max(...p.filter((_, i) => i % 2 === 0));
  switch (v.kind) {
    case 'box': return [box(v.size)];
    case 'ball': return [ball(v.r)];
    case 'cyl': return [cyl(v.r, v.h, v.r > 1.2 ? 28 : v.r > 0.4 ? 14 : 8)];
    case 'bulb': return [spin(BULB, 24)];
    case 'prism': case 'extrude': return [prism(v.pts, v.depth)];
    case 'lathe': return [spin(v.profile, max(v.profile) > 3 ? 40 : max(v.profile) > 1 ? 22 : 12)];
    case 'tube': {
      const P = thin(v.closed ? [...v.pts, ...v.pts.slice(0, 3)] : v.pts, Math.max(0.03, v.r * 0.25)), out = [];
      for (let i = 0; i + 1 < P.length; i++) { const d = V.sub(P[i + 1], P[i]), h = V.len(d); if (h < 1e-4) continue; const q = Q.yTo(d), c = V.lerp(P[i], P[i + 1], 0.5), m = cyl(v.r, h + v.r * 0.6, v.r > 0.3 ? 10 : 6); m.P = m.P.map((p) => V.add(c, Q.rot(q, p))); out.push(m); }
      return out;
    }
    default: return [];
  }
}
/** 三角形と、箱(中心が原点、半分の寸法 h)が重なるか。三角形を箱の 6 面で切り取り、何か残れば重なっている */
function cuts(tri, h) {
  let P = tri; for (let c = 0; c < 3; c++) for (const s of [1, -1]) { const out = [], d = (p) => s * p[c] - h[c]; for (let i = 0; i < P.length; i++) { const a = P[i], b = P[(i + 1) % P.length], da = d(a), db = d(b); if (da <= 0) out.push(a); if ((da < 0 && db > 0) || (da > 0 && db < 0)) out.push(V.lerp(a, b, da / (da - db))); } P = out; if (!P.length) return false; } return true;
}
/** 点と三角形の距離 */
function away(p, [a, b, c]) {
  const n = V.norm(V.cross(V.sub(b, a), V.sub(c, a))), d = V.dot(V.sub(p, a), n), q = V.sub(p, V.mul(n, d)); let inside = true, best = Infinity;
  for (const [u, v] of [[a, b], [b, c], [c, a]]) { const e = V.sub(v, u), f = V.sub(q, u); if (V.dot(V.cross(e, f), n) < 0) inside = false; const t = Math.min(1, Math.max(0, V.dot(f, e) / (V.dot(e, e) || 1))); best = Math.min(best, V.len(V.sub(p, V.mad(u, e, t)))); } return inside ? Math.abs(d) : best;
}
/** 並べた時点で、装置の動く物に触れている部品か */
function clash(m, pos, rot, loose) {
  let lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; const W = m.P.map((p) => { const q = V.add(pos ?? [0, 0, 0], rot ? Q.rot(rot, p) : p); for (let c = 0; c < 3; c++) { lo[c] = Math.min(lo[c], q[c]); hi[c] = Math.max(hi[c], q[c]); } return q; });
  for (const b of loose) {
    if ([0, 1, 2].some((c) => lo[c] > b.p[c] + b.far || hi[c] < b.p[c] - b.far)) continue; const L = b.half ? W.map((p) => Q.rot([-b.q[0], -b.q[1], -b.q[2], b.q[3]], V.sub(p, b.p))) : W;
    for (const [i, j, k] of m.T) { const t = [L[i], L[j], L[k]]; if (b.half ? cuts(t, b.half) : away(b.p, t) < b.r) return true; }
  } return false;
}
/** 囲む体積の符号。負なら面が裏返っている */
const volume = ({ P, T }) => T.reduce((s, [a, b, c]) => s + V.dot(P[a], V.cross(P[b], P[c])), 0);

class Sheet {
  constructor([sound, mu, e]) { Object.assign(this, { shape: 'mesh', sound, mu, e, verts: [], tris: [], pos: [0, 0, 0] }); }
  add(m, pos, rot) {
    const base = this.verts.length / 3, flip = volume(m) < 0; for (const p of m.P) { const q = V.add(pos ?? [0, 0, 0], rot ? Q.rot(rot, p) : p); this.verts.push(q[0], q[1], q[2]); }
    for (const [a, b, c] of m.T) flip ? this.tris.push(base + a, base + c, base + b) : this.tris.push(base + a, base + b, base + c);
  }
}

/** 素材と場所(CELL cm 角)ごとの網の束 */
const CELL = 34;
class Atlas {
  constructor() { this.m = new Map(); }
  add(feel, m, pos = [0, 0, 0], rot, room = 0) {
    let lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; for (const p of m.P) { const q = rot ? Q.rot(rot, p) : p; for (let c = 0; c < 3; c++) { lo[c] = Math.min(lo[c], q[c] + pos[c]); hi[c] = Math.max(hi[c], q[c] + pos[c]); } }
    const big = Math.max(hi[0] - lo[0], hi[2] - lo[2]) > CELL * 1.6, cell = big ? `大${this.m.size}` : [0, 2].map((c) => Math.floor((lo[c] + hi[c]) / 2 / CELL)).join(), k = `${feel}|${room}|${cell}`; // 長い物は 1 つずつ
    if (!this.m.has(k)) this.m.set(k, new Sheet(feel)); this.m.get(k).add(m, pos, rot);
  }
  list() { return [...this.m.values()]; }
}

const at = (c) => `${(c.pos ?? [0, 0, 0]).map((x) => x.toFixed(3))}|${(c.rot ?? [0, 0, 0, 1]).map((x) => (x || 0).toFixed(4))}`;

/**
 * 装置の当たり判定がまだ無い、動かない部品すべての立体。
 *   look … 足した球と、留まっていない物に当てる
 *   kiss … そのうち、並べた時点で装置の動く物に触れているもの(最初の札が寄りかかる、レールの端など)。
 *          描く形は当たり判定より少しだけ太いので、固くすると札が押されて動きだす。だから、足した球にだけ当てる
 *   rail … 針金のレール・漏斗・皿。球どうしの計算では曲面のまま解いているので、球には見えないようにして、箱と指さしの光線にだけ当てる
 *   tip  … レールのうち、並べた時点で札に触れている端。指さしの光線にだけ当てる
 * movable は、どこにも留まっていない装置の部品
 */
export function buildSolids(world, movable = []) {
  const loose = movable.map((b) => { const c = b.colliders[0], half = c.shape === 'box' ? c.size.map((x) => x / 2 + 0.012) : null, r = (c.r ?? 0) + 0.012; return { p: b.pos, q: b.rot ?? Q.id, half, r, far: half ? V.len(half) : r }; });
  const have = new Set(world.bodies[0].colliders.map(at)), rails = new Set(world.wires.map((w) => w.id)), look = new Atlas(), kiss = new Atlas(), rail = new Atlas(), tip = new Atlas(), walls = [];
  for (const v of world.visuals) {
    if (v.body !== undefined || v.kind === 'bowl' || v.kind === 'revolve' || v.kind === 'bell' || SKIP.test(v.mat)) continue; // ベルは球として、もう入っている
    if (rails.has(v.id)) { for (const m of pieces(v)) (clash(m, v.pos, v.rot, loose.filter((b) => b.half)) ? tip : rail).add(METAL, m, v.pos, v.rot); continue; }
    if (have.has(at(v))) continue; const feel = FEEL[v.mat]; if (!feel) continue;
    if (v.room && /^(floor|plaster)$/.test(v.mat)) { walls.push({ shape: 'box', size: v.size, pos: v.pos, rot: v.rot, sound: feel[0], mu: feel[1], e: feel[2] }); continue; } // 床と壁は大きいので箱のまま
    for (const m of pieces(v)) (clash(m, v.pos, v.rot, loose) ? kiss : look).add(feel, m, v.pos, v.rot, v.room);
  }
  const n = ROOM.win; walls.push({ shape: 'box', size: [4, n.y1 - n.y0, n.z1 - n.z0], pos: [ROOM.x0 - 6, (n.y0 + n.y1) / 2, (n.z0 + n.z1) / 2], sound: PANE[0], mu: PANE[1], e: PANE[2] }); // 窓のガラス(よく磨かれていて、目には見えない)
  const w = world.ropes[0].wheel; look.add(WOOD, cyl(w.r + 0.16, 0.8, 28), [w.x, w.y, w.z], Q.axis([1, 0, 0], Math.PI / 2)); // 滑車
  const shells = world.revolves.map((f) => { const n = f.profile.length / 2, step = Math.max(1, Math.floor(n / 24)), p = []; for (let i = 0; i < n; i += step) p.push(f.profile[i * 2], f.profile[i * 2 + 1]); p.push(f.profile[n * 2 - 2], f.profile[n * 2 - 1]); const s = new Sheet([f.id === 'bowl' ? 'copper' : 'funnel', 0.25, 0.25]); s.add(spin(p, 40), [f.x, 0, f.z]); return s; });
  return { look: [...walls, ...look.list()], kiss: kiss.list(), rail: [...rail.list(), ...shells], tip: tip.list() };
}
