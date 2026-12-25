// 部品 1 つ 1 つを立体にして、静止物・動くもの・部屋・ガラスに仕分ける
import { Writer, TAU, norm, cross } from './geometry.js';
import { materialOf, TABLE, NAMES } from './materials.js';
import { MAX } from '../live/kinds.js';

const DENSITY = { desk: 9, machine: 11, prop: 9, room: 1.6, wall: 0.8 };
const longest = (s) => (s[0] >= s[1] && s[0] >= s[2] ? 'x' : s[1] >= s[2] ? 'y' : 'z');

export function bodyIndex(world) {
  const map = new Map([[undefined, 0]]);
  let n = 1;
  for (const b of world.bodies) if (b.type !== 'fixed') map.set(b.id, n++);
  map.set('~wheel', n++); map.set('~roll', n++); map.set('~world', n++); // 滑車、巻物の軸、動かない目印
  for (let i = 0; i < MAX; i++) map.set(`~ball${i}`, n++); // 触って遊ぶときに足す球の枠
  map.count = n;
  return map;
}

export function buildParts(world) {
  const stat = new Writer(1 << 18), dyn = new Writer(1 << 17), idx = bodyIndex(world);
  for (const v of world.visuals) {
    const [mat, tint] = materialOf(v), cls = TABLE[NAMES[mat]].cls, moving = v.body !== undefined, w = moving ? dyn : stat;
    if (v.kind === 'bulb') continue; // 電球は別に作る
    const kindOf = cls === 0 ? 'wood' : cls === 1 ? 'metal' : cls === 4 ? (v.kind === 'ball' ? 'glass' : 'pane') : cls === 3 ? 'sky' : 'plain';
    const grain = v.grain ?? (v.kind === 'box' ? longest(v.size) : v.kind === 'extrude' || v.kind === 'prism' ? 'z' : 'y');
    const density = v.room ? (/plaster|floor|sky/.test(v.mat) ? DENSITY.wall : DENSITY.room) : v.mat === 'desk' ? DENSITY.desk : DENSITY.machine;
    w.begin({ pos: v.pos, rot: v.rot, mat, tint, group: `${v.room ? 'room' : 'main'}:${kindOf}`, body: idx.get(v.body), grain, density });
    const from = w.n; shape(w, v);
    if (/^(plan|blueprint|print)$/.test(v.mat)) unit(w, from, v); // 絵は面いっぱいに貼る
  }
  return { stat, dyn, idx };
}

/** 素材座標を、箱の端から端までで 0〜1 に置き換える */
function unit(w, from, v) {
  const [x, y, z, q] = v.rot ?? [0, 0, 0, 1], ax = [[1 - 2 * (y * y + z * z), 2 * (x * y + z * q), 2 * (x * z - y * q)], [2 * (x * y - z * q), 1 - 2 * (x * x + z * z), 2 * (y * z + x * q)], [2 * (x * z + y * q), 2 * (y * z - x * q), 1 - 2 * (x * x + y * y)]];
  for (let i = from; i < w.n; i++) for (let c = 0; c < 3; c++) { let d = 0; for (let k = 0; k < 3; k++) d += (w.P[i * 3 + k] - v.pos[k]) * ax[c][k]; w.O[i * 3 + c] = d / v.size[c] + 0.5; }
}

function shape(w, v) {
  switch (v.kind) {
    case 'box': return w.box(v.size, v.round ?? 0.05, v.room ? 1 : v.tone === 'paint' || v.tone === 'grow' ? 3 : 2);
    case 'cyl': return w.cyl(v.r, v.h, { bevel: v.bevel ?? Math.min(0.08, v.r * 0.3), segs: Math.max(14, Math.min(96, Math.ceil(16 + v.r * 14))) });
    case 'lathe': return w.lathe(v.profile, v.room ? 112 : Math.max(20, Math.min(96, Math.ceil(20 + Math.max(...v.profile.filter((_, i) => i % 2 === 0)) * 16))));
    case 'tube': return w.tube(v.pts, v.r, { closed: v.closed, segs: v.r > 0.09 ? 12 : v.r > 0.05 ? 9 : 6 });
    case 'ball': { const big = !v.room && (v.mat === 'glass' || v.r > 0.7); return w.ball(v.r, big ? 80 : 32, big ? 48 : 18); }
    case 'extrude': case 'prism': return w.extrude(v.pts, v.depth, v.bevel ?? 0.06);
    case 'revolve': return w.shell(v.profile, v.r, 176);
    case 'bowl': return bowl(w, v);
    // 球が当たる所(半径 2.1cm の球面)に縁が重なる、小ぶりの鐘
    case 'bell': return w.shell([1.8, -1.1, 1.69, -0.9, 1.6, -0.62, 1.545, -0.3, 1.5, 0.05, 1.43, 0.45, 1.29, 0.85, 1.06, 1.2, 0.74, 1.47, 0.38, 1.62, 0, 1.66].map((x, i) => (i % 2 ? x : Math.max(0, x - 0.05))), 0.06, 96);
    case 'bucket': { const R = v.r + 0.07, H = v.h / 2, b = []; for (let i = 0; i <= 8; i++) { const a = -Math.PI / 2 + (i / 8) * Math.PI * 1.5; b.push(R + 0.04 + 0.13 * Math.cos(a), H - 0.05 + 0.13 * Math.sin(a)); } return w.lathe([0, -H + 0.42, R - 0.17, -H + 0.42, R - 0.15, -H, R - 0.05, -H, R, -H + 0.05, R, -H + 1.0, R + 0.07, -H + 1.1, R, -H + 1.2, R, H - 1.3, R + 0.07, H - 1.2, R, H - 1.1, R, H - 0.2, ...b, R - 0.14, H - 0.1, R - 0.14, -H + 0.5, 0, -H + 0.5], 96, { sharp: 0.9 }); }
    case 'curtain': { const [W, H] = v.size, f = (u, t) => { const d = 1 - t * 0.25, x = (u - 0.5) * W; return [Math.sin(u * 24 + v.phase) * 2.6 * d + Math.sin(u * 9 + v.phase * 2) * 1.6, H * t, x]; }; return w.sheet(60, 6, f, W, H); }
    case 'leaf': return leaf(w, v);
    default: throw new Error(`形がない: ${v.kind}`);
  }
}

/** 2 つに割れた銅の皿。割れ目の面もふさぐ */
function bowl(w, v) {
  const { profile, r, gap } = v, g = gap / 2, n = profile.length / 2;
  for (const s of [-1, 1]) {
    // y 軸まわりの半周を、割れ目の幅だけ外へずらす。形は中心ほどずれが残るので、x を縮めて端を合わせる
    const before = w.n, R = profile[(n - 1) * 2];
    w.shell(profile, r, 96, { a0: s > 0 ? 0 : Math.PI, a1: s > 0 ? Math.PI : TAU });
    for (let i = before; i < w.n; i++) { const dx = w.P[i * 3] - v.pos[0]; w.P[i * 3] = v.pos[0] + s * (g + Math.abs(dx) * (1 - g / R)); }
    // 割れ目に沿った切り口
    w.openChart(2 * R, 0.4);
    const rows = [];
    for (let i = -(n - 1); i <= n - 1; i++) { const k = Math.abs(i), z = Math.sign(i) * profile[k * 2], y = profile[k * 2 + 1]; rows.push([w.vert(s * g, y - r, z, -s, 0, 0, z + R, 0), w.vert(s * g, y + r, z, -s, 0, 0, z + R, 0.12)]); }
    for (let i = 0; i + 1 < rows.length; i++) { const [a, b] = rows[i], [c, d] = rows[i + 1]; if (s > 0) w.quad(a, c, d, b); else w.quad(a, b, d, c); }
  }
}

function leaf(w, v) {
  const d = norm(v.dir), side = norm(cross(d, Math.abs(d[1]) > 0.95 ? [1, 0, 0] : [0, 1, 0])), up = cross(side, d), L = v.size, W = v.blade ? L * 0.055 : L * 0.24, sag = v.blade ? 0.42 : 0.18;
  w.sheet(4, v.blade ? 10 : 7, (u, t) => {
    const k = (u - 0.5) * 2, wide = W * (v.blade ? Math.pow(1 - t, 0.6) * Math.min(1, 0.45 + t * 3) : Math.pow(Math.sin(Math.PI * Math.pow(t, 0.8)), 0.9)), q = L * t, h = Math.abs(k) * wide * 0.35;
    return [0, 1, 2].map((c) => d[c] * q + side[c] * k * wide + up[c] * h - (c === 1 ? sag * L * t * t : 0));
  }, W * 2, L);
}
