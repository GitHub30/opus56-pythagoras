// 仕掛けを支える骨組みと、部屋・小物。物理には関わらない「見た目だけ」の部品。
// 本物の工作として成り立つように、レールは支柱に、糸は横木に、必ずどこかへつながっている。
import { V, Q, rad, rng } from './vec.js';
import { post } from './stage1.js';
import { BAR } from './stage8.js';

const X = [1, 0, 0], Y = [0, 1, 0], Z = [0, 0, 1];

export function dress(B, o) {
  if (!o.s9ready) return;
  const { s1, s4, s5, s7, s8 } = o;
  const look = (p) => B.look(p);
  const beam = (size, pos, tone, extra = {}) => look({ kind: 'box', size, pos, round: 0.09, mat: 'wood', tone, ...extra });
  /** 2 点を結ぶ丸棒 */
  const rod = (a, b, r = 0.13, mat = 'brass', extra = {}) => { const d = V.sub(b, a); look({ kind: 'cyl', r, h: V.len(d), pos: V.lerp(a, b, 0.5), rot: Q.yTo(d), mat, ...extra }); };
  const nut = (p, axis, r = 0.3, h = 0.24, mat = 'brass') => look({ kind: 'cyl', r, h, pos: p, rot: Q.yTo(axis), mat });
  const wire = (pts, r, mat, id) => look({ kind: 'tube', r, pts: smooth(pts).flat(), mat, id });

  // ================================================================ 第 1 場面
  // 螺旋: 中心に胡桃の丸柱を立て、レールの枕木へ真鍮の腕を伸ばす
  const hc = [-86.85, 0, -12.4];
  look({ kind: 'lathe', profile: [0, 0, 5.2, 0, 5.2, 0.9, 4.9, 1.2, 2.0, 1.5, 1.3, 2.1, 0.95, 3.2, 0.95, 46.2, 1.25, 46.6, 1.25, 47.1, 0.9, 47.6, 0, 47.8], pos: hc, mat: 'wood', tone: 'walnut', grain: 'y' });
  s1.tiesA.forEach((t, i) => {
    const d = Math.hypot(t.p[0] - hc[0], t.p[2] - hc[2]);
    if (d > 10 || i % 2) return;
    const a = [hc[0] + ((t.p[0] - hc[0]) / d) * 0.9, t.p[1] - 2.1, hc[2] + ((t.p[2] - hc[2]) / d) * 0.9], e = V.mad(t.p, t.n, -0.12);
    rod(a, e, 0.11); nut(a, V.sub(e, a), 0.26, 0.3);
  });
  const under = (t, x = t.p[0], z = t.p[2]) => post(B, x, z, t.p[1], { r: 0.17 });
  under(s1.tiesA[0]); under(s1.tiesA[2]);
  under(s1.tiesA[s1.tiesA.length - 1]);
  // 出発点のピンが沈む筒
  const pin = B.movers[0].from;
  look({ kind: 'cyl', r: 0.34, h: 3.2, pos: [pin[0], pin[1] - 3.3, pin[2]], mat: 'brass' });
  rod([pin[0], pin[1] - 3.6, pin[2]], [s1.tiesA[0].p[0] + 0.1, pin[1] - 3.6, pin[2]], 0.13);

  // 銅鑼の門
  const [gx, gy, gz] = s1.gong, hang = 5.2;
  for (const s of [-1, 1]) {
    beam([1.3, gy + hang + 1.4, 1.3], [gx, (gy + hang + 1.4) / 2, gz + s * 5.6], 'walnut', { grain: 'y' });
    beam([7.5, 1.0, 2.2], [gx, 0.5, gz + s * 5.6], 'walnut', { grain: 'x' });
    look({ kind: 'tube', body: 'gong', r: 0.045, pts: [0, 2.95, s * 1.5, 0, hang, s * 1.5], mat: 'thread' });
    nut([gx, gy + hang, gz + s * 1.5], Z, 0.16, 0.5);
  }
  beam([1.5, 1.5, 14.4], [gx, gy + hang + 0.72, gz], 'walnut', { grain: 'z' });

  // 下段のレール
  const T = s1.tiesB;
  for (const i of [0, 2, 3, 4, 5, 6]) under(T[i]);
  // 宙返りの両脇: 外側から腕で支える
  const side = (t, dx, dz) => { const p = [t.p[0] + dx, t.p[1], t.p[2] + dz]; post(B, p[0], p[2], p[1] + 0.4, { r: 0.2 }); rod(t.p, p, 0.12); nut(p, X, 0.3, 0.5); };
  side(T[12], 1.9, 0.2); side(T[16], -1.9, -0.2);
  const crown = T[14], arch = 17.6;
  look({ kind: 'tube', r: 0.2, pts: smooth([[-50.6, 0, -21.9], [-50.6, 9, -21.9], [-47, arch - 1.4, -21.9], [-41.3, arch, -21.9], [-35.6, arch - 1.4, -21.9], [-32, 9, -21.9], [-32, 0, -21.9]], 10).flat(), mat: 'brass' });
  for (const x of [-50.6, -32]) look({ kind: 'lathe', profile: [0, 0, 1.3, 0, 1.3, 0.25, 1.15, 0.38, 0.45, 0.5, 0.25, 1.0], pos: [x, 0, -21.9], mat: 'brass' });
  rod(crown.p, [crown.p[0], arch, -21.9], 0.12);
  for (const i of [20, 21, 22, 24]) if (T[i]) under(T[i]);

  // ================================================================ 第 4 場面の櫓
  const { pivot, xL } = s4, zB = s4.z - 3.35, px = [pivot[0], 80.6];
  const top = pivot[1] + 5.2;
  for (const x of px) { beam([1.6, top, 1.6], [x, top / 2, zB], 'oak', { grain: 'y' }); beam([1.6, 1.4, 11], [x, 0.7, zB + 1.5], 'oak', { grain: 'z' }); }
  beam([px[0] - px[1] + 6, 1.4, 1.2], [(px[0] + px[1]) / 2, 4.6, zB], 'oak', { grain: 'x' });
  beam([px[0] - px[1] + 9, 1.4, 1.2], [(px[0] + px[1]) / 2 + 0.5, top - 1.2, zB], 'oak', { grain: 'x' });
  // 溝を背面から受ける腕木
  for (const g of B.visuals.filter((v) => v.kind === 'extrude' && /^ramp/.test(v.id ?? '') && v.depth > 12)) {
    const ax = Q.rot(g.rot, Z), up = Q.rot(g.rot, Y);
    for (const x of px) {
      const k = (x - g.pos[0]) / ax[0]; if (Math.abs(k) > g.depth / 2 - 0.4) continue;
      const c = V.mad(g.pos, ax, k);
      beam([1.3, 1.0, 1.3], [c[0], c[1] - up[1] * 0.7, s4.z - 1.5 - 0.6], 'oak', { grain: 'z', round: 0.07 });
      nut([c[0], c[1] - 0.7, zB - 0.9], Z, 0.28, 0.25);
    }
  }
  // 天秤の軸受け、受け口、下の受け台
  look({ kind: 'cyl', r: 0.16, h: 2.4, pos: [pivot[0], pivot[1], s4.z - 1.6], rot: Q.axis(X, Math.PI / 2), mat: 'brass' });
  const cx = B.marks.cup[0], cy = B.marks.cup[1] - 1;
  beam([cx - pivot[0] + 3.4, 1.1, 1.1], [(cx + pivot[0]) / 2 + 1.7, cy + 3.3, zB], 'oak', { grain: 'x' });
  beam([1.1, 1.1, 0.9], [cx, cy + 3.3, zB + 0.62], 'oak', { grain: 'x' });
  beam([cx - pivot[0] + 1.8, 0.9, 1.0], [(cx + pivot[0]) / 2 + 0.4, pivot[1] - 3.1, zB], 'oak', { grain: 'x' });
  beam([1.8, 0.8, 4.2], [cx, pivot[1] - 3.05, s4.z - 1.7], 'oak', { grain: 'z' });
  // 天秤の受けを後ろで支える横木
  beam([1.0, 0.5, 2.0], [s4.gateX + 2.4, pivot[1] - 0.475, s4.z - 2.26], 'oak', { grain: 'x', round: 0.06 });
  beam([px[0] - px[1] + 2.6, 0.9, 0.9], [(px[0] + px[1]) / 2, pivot[1] - 0.475, zB], 'oak', { grain: 'x' });

  // ================================================================ 第 5 場面: 漏斗の台
  const F = B.visuals.find((v) => v.id === 'funnel'), P = F.profile, rim = P[P.length - 16] ?? 9.6;
  const rimY = Math.max(...P.filter((_, i) => i % 2)) - 0.5, { fx, fz } = s5;
  const ring = (r, y, rr, mat = 'brass') => { const pts = []; for (let i = 0; i <= 72; i++) { const a = (i / 72) * 2 * Math.PI; pts.push(fx + r * Math.sin(a), y, fz + r * Math.cos(a)); } look({ kind: 'tube', r: rr, pts, mat, closed: true }); };
  const rr = 10.15; ring(rr, rimY - 0.4, 0.17);
  for (const a of [70, 205, 325]) {
    const s = Math.sin(rad(a)), c = Math.cos(rad(a)), p = [fx + rr * s, 0, fz + rr * c];
    post(B, p[0], p[2], rimY - 0.4, { r: 0.2, foot: 1.2 });
    const y = s5.bottom - 1.1; rod([p[0], y, p[2]], [fx + 2.75 * s, y, fz + 2.75 * c], 0.12);
  }
  void rim; ring(2.75, s5.bottom - 1.1, 0.13);
  // 樋を支える短い柱
  const ch = B.visuals.find((v) => v.id === 'chute'), chx = ch.pos[0] - 1.5;
  beam([1.3, ch.pos[1] - 0.7, 1.3], [chx, (ch.pos[1] - 0.7) / 2, fz], 'maple', { grain: 'y' });
  look({ kind: 'lathe', profile: [0, 0, 2.2, 0, 2.2, 0.5, 2.0, 0.7, 0, 0.7], pos: [chx, 0, fz], mat: 'wood', tone: 'walnut' });

  // ================================================================ 第 6 場面: 滑車の塔とバケツの糸
  const { wx, wy, bx, hgt, R, wheelR } = s5, zt = fz - 5.6;
  beam([1.8, wy + 4.4, 1.8], [wx, (wy + 4.4) / 2, zt], 'walnut', { grain: 'y' });
  beam([9, 1.1, 5], [wx, 0.55, zt], 'walnut', { grain: 'x' });
  beam([1.5, 1.4, 8.4], [wx, wy + 4.0, zt + 3.6], 'walnut', { grain: 'z' });
  for (const s of [-1, 1]) look({ kind: 'box', size: [0.9, 5.0, 0.16], round: 0.05, pos: [wx, wy + 1.4, fz + s * 0.72], mat: 'brass' });
  look({ kind: 'cyl', r: 0.2, h: 2.2, pos: [wx, wy, fz], rot: Q.axis(X, Math.PI / 2), mat: 'steel' });
  // 滑車(回転は糸の長さから決まる)
  const spokes = 6, W = (p) => look({ ...p, body: '~wheel' });
  B.marks.wheel = [wx, wy, fz, wheelR];
  W({ kind: 'lathe', profile: [wheelR - 0.62, -0.34, wheelR + 0.1, -0.4, wheelR + 0.16, -0.3, wheelR - 0.05, 0, wheelR + 0.16, 0.3, wheelR + 0.1, 0.4, wheelR - 0.62, 0.34, wheelR - 0.62, -0.34], rot: Q.axis(X, Math.PI / 2), mat: 'wood', tone: 'cherry', grain: 'y' });
  W({ kind: 'cyl', r: 0.55, h: 0.85, rot: Q.axis(X, Math.PI / 2), mat: 'brass' });
  for (let i = 0; i < spokes; i++) { const a = (i / spokes) * 2 * Math.PI, d = [Math.cos(a), Math.sin(a), 0]; W({ kind: 'cyl', r: 0.13, h: wheelR - 1.0, pos: V.mul(d, wheelR / 2 - 0.05), rot: Q.yTo(d), mat: 'brass' }); }
  // バケツの持ち手と、栓の先の環
  const arc = []; for (let i = 0; i <= 20; i++) { const a = (i / 20) * Math.PI; arc.push(0, hgt / 2 - 0.3 + Math.sin(a) * 2.35, -Math.cos(a) * R); }
  look({ kind: 'tube', body: 'bucket', r: 0.075, pts: arc, mat: 'steel' });
  for (const s of [-1, 1]) look({ kind: 'cyl', body: 'bucket', r: 0.2, h: 0.4, pos: [0, hgt / 2 - 0.3, s * R], rot: Q.axis(X, Math.PI / 2), mat: 'steel' });
  const eye = []; for (let i = 0; i <= 20; i++) { const a = (i / 20) * 2 * Math.PI; eye.push(0.22 * Math.sin(a), s7.stopH / 2 + 0.24 - 0.24 * Math.cos(a), 0); }
  look({ kind: 'tube', body: 'stopper', r: 0.05, pts: eye, mat: 'brass', closed: true });
  // 栓の通り道
  const st = B.bodies.find((b) => b.id === 'stopper');
  { const y = st.pos[1] + 1.95; look({ kind: 'lathe', profile: [0.66, -0.35, 0.95, -0.35, 0.95, 0.35, 0.66, 0.35, 0.66, -0.35], pos: [st.pos[0], y, st.pos[2]], mat: 'brass' }); rod([st.pos[0] + 0.55, y, fz - 0.75], [wx - 0.2, y, zt + 0.8], 0.16); }

  // ================================================================ 第 7 場面: 橋とゆりかごの枠
  const { deck, z, yc, L, pivots, r } = s7, x0 = 23.4, x1 = 50.7;
  beam([x1 - x0, 1.1, 8.6], [(x0 + x1) / 2, deck - 0.55, z], 'cherry', { grain: 'x', round: 0.14 });
  for (const x of [x0 + 2.2, x1 - 7.4]) {
    for (const s of [-1, 1]) beam([1.5, deck - 1.1, 1.5], [x, (deck - 1.1) / 2, z + s * 2.9], 'cherry', { grain: 'y' });
    beam([1.2, 1.1, 5.8], [x, 5.4, z], 'cherry', { grain: 'z' }); beam([2.4, 0.9, 9.6], [x, 0.45, z], 'walnut', { grain: 'z' });
  }
  beam([x1 - x0 - 9.6, 1.0, 1.0], [(x0 + x1) / 2 - 2.6, 5.4, z], 'cherry', { grain: 'x' });
  const hy = yc + L, fw = 3.6, fxa = pivots[4][0] - 6.6, fxb = x1 - 0.9;
  for (const s of [-1, 1]) {
    rod([fxa - 0.8, hy, z + s * fw], [fxb + 0.6, hy, z + s * fw], 0.24);
    for (const x of [fxa, fxb]) { rod([x, deck, z + s * fw], [x, hy + 0.7, z + s * fw], 0.28); look({ kind: 'ball', r: 0.42, pos: [x, hy + 0.95, z + s * fw], mat: 'brass' }); nut([x, deck + 0.12, z + s * fw], Y, 0.7, 0.26); }
    for (let i = 0; i < 5; i++) {
      look({ kind: 'tube', body: `cradle${i}`, r: 0.03, pts: [0, r + 0.08, 0, 0, L, s * fw], mat: 'thread' });
      nut([pivots[i][0], hy, z + s * fw], X, 0.33, 0.22);
    }
  }
  for (const x of [fxa, fxb]) rod([x, hy + 0.35, z - fw], [x, hy + 0.35, z + fw], 0.2);
  for (let i = 0; i < 5; i++) look({ kind: 'cyl', body: `cradle${i}`, r: 0.16, h: 0.3, pos: [0, r + 0.04, 0], mat: 'steel' });
  // レール C の脚
  for (const s of [1.4, 6.4, 13.2]) { const f = s7.t.at(Math.min(s, s7.t.length - 0.6)), p = V.mad(f.p, f.n, -0.6); const on = p[0] > x0 && Math.abs(p[2] - z) < 4.2; if (on) rod([p[0], deck, p[2]], p, 0.13); else post(B, p[0], p[2], p[1], { r: 0.18 }); }

  // ================================================================ 第 8 場面: ベル、溝、鉄琴の台
  const bell = B.marks.bell, bp = [bell[0] + 4.6, 0, bell[2] + 0.2];
  post(B, bp[0], bp[2], bell[1] + 5.2, { r: 0.22, foot: 1.4 });
  wire([[bp[0], bell[1] + 5.0, bp[2]], [bp[0] - 0.4, bell[1] + 6.2, bp[2]], [bell[0] + 1.6, bell[1] + 6.4, bell[2]], [bell[0], bell[1] + 5.2, bell[2]], [bell[0], bell[1] + 1.62, bell[2]]], 0.17, 'brass');
  nut([bell[0], bell[1] + 1.86, bell[2]], Y, 0.36, 0.3);
  const tray = B.visuals.find((v) => v.id === 'tray');
  for (const s of [-1, 1]) { const zz = tray.pos[2] + s * 3.2, yy = tray.pos[1] - 0.95 - s * 3.2 * Math.tan(rad(9)); beam([1.4, yy, 1.4], [tray.pos[0], yy / 2, zz], 'maple', { grain: 'y' }); }
  beam([3.4, 0.9, 10], [tray.pos[0], 0.45, tray.pos[2]], 'walnut', { grain: 'z' });
  // 鉄琴: 節(両端から 0.224L)を 2 本の桁の上のフェルトで支える
  const bars = B.visuals.filter((v) => /^bar\d/.test(v.id ?? ''));
  const a0 = bars[0], a1 = bars[bars.length - 1], half = 0.276 * 8.9;
  const slope = Math.atan2(a1.pos[1] - a0.pos[1], a1.pos[2] - a0.pos[2]), len = Math.hypot(a1.pos[1] - a0.pos[1], a1.pos[2] - a0.pos[2]) + 3.6;
  for (const s of [-1, 1]) {
    const xx = s8.x + s * half, mid = [xx, (a0.pos[1] + a1.pos[1]) / 2 - 1.55, (a0.pos[2] + a1.pos[2]) / 2];
    beam([0.9, 1.5, len], mid, 'walnut', { rot: Q.axis(X, -slope), grain: 'z', round: 0.1 });
    for (const b of bars) { look({ kind: 'cyl', r: 0.3, h: 0.62, pos: [xx, b.pos[1] - BAR.t / 2 - 0.3, b.pos[2]], mat: 'felt', look: 'feltRed' }); look({ kind: 'cyl', r: 0.15, h: 0.1, pos: [xx, b.pos[1] + BAR.t / 2 + 0.03, b.pos[2]], rot: Q.axis(X, b.tilt ?? 0), mat: 'brass' }); }
    for (const t of [0.12, 0.52, 0.86]) { const zz = a0.pos[2] + (a1.pos[2] - a0.pos[2]) * t, yy = a0.pos[1] + (a1.pos[1] - a0.pos[1]) * t - 2.3; if (yy > 1.2) beam([0.9, yy, 1.1], [xx, yy / 2, zz], 'walnut', { grain: 'y' }); }
  }
  for (const t of [0.12, 0.52]) { const zz = a0.pos[2] + (a1.pos[2] - a0.pos[2]) * t; beam([half * 2, 0.8, 0.8], [s8.x, 1.6, zz], 'walnut', { grain: 'x' }); }

  // ================================================================ 第 9 場面: 皿の足、電球、電池、配線、巻物の軸
  const bw = B.marks.bowl;
  for (const [dx, dz] of [[1.7, 1.2], [1.7, -1.2], [-1.7, 1.2], [-1.7, -1.2]]) look({ kind: 'lathe', profile: [0, 0, 0.42, 0, 0.42, 0.14, 0.3, 0.3, 0.42, 0.48, 0.42, 0.62, 0, 0.62], pos: [bw[0] + dx, 0, bw[2] + dz], mat: 'ceramic', tone: 'white' });
  const lp = [32.4, 0, 3.4]; B.marks.bulb = [lp[0], 11.6, lp[2]];
  look({ kind: 'lathe', profile: [0, 0, 3.7, 0, 3.7, 1.0, 3.45, 1.35, 2.2, 1.6, 1.0, 2.0, 0.62, 2.8, 0.55, 5.6, 0.62, 5.8, 0, 5.8], pos: lp, mat: 'wood', tone: 'walnut', grain: 'y' });
  look({ kind: 'lathe', profile: [0, 5.6, 1.15, 5.6, 1.35, 5.8, 1.35, 7.3, 1.5, 7.4, 1.5, 7.7, 1.2, 7.85, 0, 7.85], pos: lp, mat: 'brass' });
  look({ kind: 'cyl', r: 0.16, h: 0.9, pos: [lp[0] + 1.6, 6.5, lp[2]], rot: Q.axis(Z, Math.PI / 2), mat: 'brass' });
  look({ kind: 'bulb', pos: [lp[0], 7.7, lp[2]], mat: 'bulb', id: 'bulb' });
  const cell = [40.6, 0, 6.2];
  beam([4.4, 0.8, 9.0], [cell[0], 0.4, cell[2]], 'beech', { grain: 'z' });
  for (const s of [-1, 1]) beam([4.4, 2.4, 0.6], [cell[0], 1.7, cell[2] + s * 4.1], 'beech', { grain: 'x' });
  look({ kind: 'cyl', r: 1.55, h: 6.4, bevel: 0.12, pos: [cell[0], 2.45, cell[2]], rot: Q.axis(X, Math.PI / 2), mat: 'cell' });
  look({ kind: 'cyl', r: 1.57, h: 1.5, bevel: 0.1, pos: [cell[0], 2.45, cell[2] + 2.5], rot: Q.axis(X, Math.PI / 2), mat: 'copper' });
  look({ kind: 'cyl', r: 0.55, h: 0.6, pos: [cell[0], 2.45, cell[2] + 3.5], rot: Q.axis(X, Math.PI / 2), mat: 'brass' });
  const cr = 0.11;
  wire([[bw[0] + 2.9, 1.9, bw[2] - 2.2], [bw[0] + 4.6, 0.7, bw[2] - 3.6], [bw[0] + 6.0, cr, bw[2] - 6.5], [bw[0] + 6.8, cr, bw[2] - 12], [bw[0] + 9.0, cr, bw[2] - 16.5], [lp[0] - 1.6, 0.5, lp[2] + 3.6], [lp[0] - 0.5, 1.5, lp[2] + 2.5]], cr, 'cord');
  wire([[lp[0] + 2.6, 1.2, lp[2] + 1.4], [lp[0] + 4.2, 0.3, lp[2] + 2.2], [lp[0] + 5.6, cr, lp[2] + 1.4], [cell[0] - 1.6, cr, cell[2] - 5.2], [cell[0], 1.0, cell[2] - 4.9], [cell[0], 2.3, cell[2] - 4.3]], cr, 'cord');
  wire([[cell[0], 2.3, cell[2] + 4.3], [cell[0], 1.0, cell[2] + 5.0], [cell[0] - 1.8, cr, cell[2] + 6.2], [cell[0] - 7, cr, cell[2] + 7.6], [bw[0] + 9.8, cr, bw[2] - 9.0], [bw[0] + 2.4, cr, bw[2] - 6.6], [bw[0] - 2.6, 0.5, bw[2] - 4.6], [bw[0] - 2.9, 1.9, bw[2] - 2.2]], cr, 'cord');
  const S = o.scroll, sw = S.w;
  look({ kind: 'cyl', r: 0.42, h: sw + 2.2, pos: [S.x, S.y, S.z], rot: Q.axis(Z, Math.PI / 2), mat: 'wood', tone: 'walnut', grain: 'y' });
  // 落ちていく側の軸(両端に軸先)。姿勢は、ほどけた長さから決まる
  look({ kind: 'cyl', body: '~roll', r: S.core - 0.06, h: sw + 1.0, rot: Q.axis(Z, Math.PI / 2), mat: 'wood', tone: 'walnut', grain: 'y' });
  for (const s of [-1, 1]) look({ kind: 'lathe', body: '~roll', profile: [0, 0, 0.5, 0, 0.62, 0.12, 0.62, 0.62, 0.7, 0.72, 0.7, 0.86, 0.55, 0.98, 0, 1.02], pos: [s * (sw / 2 + 0.12), 0, 0], rot: Q.axis(Z, (-s * Math.PI) / 2), mat: 'wood', look: 'lacquerRed' });
  for (const s of [-1, 1]) {
    look({ kind: 'ball', r: 0.62, pos: [S.x + s * (sw / 2 + 1.25), S.y, S.z], mat: 'brass' });
    look({ kind: 'box', size: [0.55, 0.9, S.z - (z + 4.3) + 0.9], round: 0.08, pos: [S.x + s * (sw / 2 + 0.55), S.y + 0.75, (S.z + z + 4.3) / 2 + 0.1], mat: 'wood', tone: 'walnut', grain: 'z' });
  }

  props(B, o, { look, beam, rod, wire });
  room(B, o, { look, beam, rod, wire });
}

/** 通過点をなめらかにつなぐ(Catmull-Rom) */
export function smooth(p, k = 8) {
  const out = [], n = p.length;
  for (let i = 0; i < n - 1; i++) {
    const a = p[Math.max(0, i - 1)], b = p[i], c = p[i + 1], d = p[Math.min(n - 1, i + 2)];
    for (let j = 0; j < k; j++) { const t = j / k, t2 = t * t, t3 = t2 * t; out.push([0, 1, 2].map((q) => 0.5 * (2 * b[q] + (c[q] - a[q]) * t + (2 * a[q] - 5 * b[q] + 4 * c[q] - d[q]) * t2 + (3 * b[q] - a[q] - 3 * c[q] + d[q]) * t3))); }
  }
  out.push(p[n - 1]);
  return out;
}

// ------------------------------------------------------------------ 机の上の小物
function props(B, o, { look, beam }) {
  // マグカップ
  const mug = [-101, 0, 22];
  look({ kind: 'lathe', profile: [0, 0, 3.0, 0, 3.4, 0.25, 3.75, 1.2, 3.9, 4, 3.85, 8.4, 3.75, 8.6, 3.6, 8.5, 3.5, 4, 3.3, 1.2, 0, 0.8], pos: mug, mat: 'ceramic', tone: 'celadon' });
  const h = []; for (let i = 0; i <= 20; i++) { const a = -1.35 + (i / 20) * 2.7; h.push(3.6 + 2.5 * Math.cos(a), 4.4 + 2.6 * Math.sin(a), 0); }
  look({ kind: 'tube', r: 0.48, pts: h, pos: mug, rot: Q.axis(Y, -0.7), mat: 'ceramic', tone: 'celadon' });
  look({ kind: 'cyl', r: 3.52, h: 0.1, pos: [mug[0], 6.2, mug[2]], mat: 'coffee' });
  // スケッチ帳、定規、鉛筆
  const bk = [-82, 0, 26], bq = Q.axis(Y, 0.24);
  look({ kind: 'box', size: [21, 0.3, 14.8], round: 0.08, pos: [bk[0], 0.15, bk[2]], rot: bq, mat: 'cloth', tone: 'indigo' });
  look({ kind: 'box', size: [20.4, 0.9, 14.4], round: 0.05, pos: V.add([bk[0], 0.75, bk[2]], Q.rot(bq, [0.1, 0, 0])), rot: bq, mat: 'paper' });
  look({ kind: 'box', size: [19.9, 0.03, 13.9], round: 0.01, pos: V.add([bk[0], 1.215, bk[2]], Q.rot(bq, [0.2, 0, 0.1])), rot: bq, mat: 'plan', id: 'sketch' });
  pencil(look, [-79, 1.62, 28.5], Q.mul(Q.axis(Y, 0.62), Q.axis(X, 0)), 15.5, 'ochre');
  pencil(look, [-66.5, 0.37, 34.6], Q.axis(Y, -0.12), 13.5, 'teal');
  look({ kind: 'box', size: [22, 0.22, 2.6], round: 0.03, pos: [-86, 0.11, 37.2], rot: Q.axis(Y, 0.03), mat: 'wood', tone: 'maple', grain: 'x', id: 'ruler' });
  // 余ったドミノの箱
  const bx = [-104.5, 0, 34], q = Q.axis(Y, 0.1), box = (size, p, extra) => look({ kind: 'box', size, round: 0.08, pos: V.add(bx, Q.rot(q, p)), rot: q, mat: 'wood', tone: 'beech', ...extra });
  box([12, 0.6, 8.4], [0, 0.3, 0]); for (const s of [-1, 1]) { box([12, 3.4, 0.5], [0, 1.9, s * 3.95], { grain: 'x' }); box([0.5, 3.4, 7.4], [s * 5.75, 1.9, 0], { grain: 'z' }); }
  const rand = rng(77);
  for (let i = 0; i < 9; i++) look({ kind: 'box', size: [0.78, 4.8, 2.4], round: 0.09, pos: V.add(bx, Q.rot(q, [-4.4 + i * 1.02, 2.95 + rand() * 0.1, (rand() - 0.5) * 0.5])), rot: Q.mul(q, Q.axis(Z, (i === 8 ? -0.5 : -0.06) + rand() * 0.04)), mat: 'wood', tone: 'paint', hue: rand(), grain: 'y' });
  // 予備のガラス玉を入れた小皿
  const dish = [62, 0, 27];
  look({ kind: 'lathe', profile: [0, 0, 2.4, 0, 2.6, 0.3, 4.6, 1.7, 4.9, 2.0, 4.75, 2.1, 4.4, 1.95, 2.4, 0.6, 0, 0.45], pos: dish, mat: 'ceramic', tone: 'white' });
  [[-1.5, 0.3, 1], [0.9, 1.3, 3], [1.2, -1.1, 0], [-0.7, -1.4, 5]].forEach(([dx, dz, c]) => { const d = Math.hypot(dx, dz); look({ kind: 'ball', r: 0.8, pos: [dish[0] + dx, 0.62 + 0.8 + d * d * 0.045, dish[2] + dz], mat: 'glass', look: ['cobalt', 'amber', 'emerald', 'ruby', 'ice', 'violet'][c], id: 'spare' }); });
  // 右手前に、使い終えた木片と真鍮のねじ
  look({ kind: 'box', size: [5.4, 1.6, 3.0], round: 0.1, pos: [84, 0.8, 30], rot: Q.axis(Y, 0.5), mat: 'wood', tone: 'cherry', grain: 'x' });
  look({ kind: 'box', size: [4.2, 1.6, 2.2], round: 0.1, pos: [84.4, 2.4, 29.8], rot: Q.axis(Y, -0.3), mat: 'wood', tone: 'ash', grain: 'x' });
  for (const [x, z, a] of [[74, 33.5, 0.4], [76.2, 34.6, 2.0], [73.2, 35.6, 1.1]]) { look({ kind: 'cyl', r: 0.17, h: 1.9, pos: [x, 0.33, z], rot: Q.mul(Q.axis(Y, a), Q.axis(Z, Math.PI / 2 + 0.08)), mat: 'brass' }); look({ kind: 'cyl', r: 0.36, h: 0.2, pos: V.add([x, 0.4, z], Q.rot(Q.axis(Y, a), [-1.0, 0, 0])), rot: Q.mul(Q.axis(Y, a), Q.axis(Z, Math.PI / 2 + 0.08)), mat: 'brass' }); }
  void beam;
}

function pencil(look, pos, rot, L, tone) {
  const hex = []; for (let i = 0; i < 6; i++) { const a = (i / 6) * 2 * Math.PI + Math.PI / 6; hex.push(0.37 * Math.cos(a), 0.37 * Math.sin(a)); }
  const q = Q.mul(rot, Q.axis(Y, Math.PI / 2)), at = (d) => V.add(pos, Q.rot(q, [0, 0, d]));
  look({ kind: 'extrude', pts: hex, depth: L, pos, rot: q, bevel: 0.03, mat: 'lacquer', tone });
  look({ kind: 'lathe', profile: [0.36, 0, 0.11, 1.7], pos: at(L / 2), rot: Q.mul(q, Q.axis(X, Math.PI / 2)), mat: 'wood', tone: 'maple', grain: 'y' });
  look({ kind: 'lathe', profile: [0.11, 0, 0, 0.45], pos: at(L / 2 + 1.7), rot: Q.mul(q, Q.axis(X, Math.PI / 2)), mat: 'rubber' });
}

// ------------------------------------------------------------------ 部屋
export const ROOM = { x0: -190, x1: 230, y0: -74, y1: 176, z0: -150, z1: 230, win: { z0: -112, z1: 48, y0: 14, y1: 158 } };

function room(B, o, { look, wire }) {
  const { x0, x1, y0, y1, z0, z1, win } = ROOM, R = { room: 1, round: 0.3 }, rand = rng(4242);
  const box = (size, pos, mat, extra) => look({ kind: 'box', size, pos, mat, ...R, ...extra });
  const wood = (size, pos, tone, extra) => box(size, pos, 'wood', { tone, ...extra });
  const W = x1 - x0, H = y1 - y0, D = z1 - z0, cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, cz = (z0 + z1) / 2, t = 12;
  // 床・天井・壁
  box([W + 2 * t, t, D + 2 * t], [cx, y0 - t / 2, cz], 'floor', { grain: 'x' });
  box([W + 2 * t, t, D + 2 * t], [cx, y1 + t / 2, cz], 'plaster', { tone: 'ceiling' });
  box([W + 2 * t, H, t], [cx, cy, z0 - t / 2], 'plaster');
  box([W + 2 * t, H, t], [cx, cy, z1 + t / 2], 'plaster');
  box([t, H, D], [x1 + t / 2, cy, cz], 'plaster');
  // 窓のある左の壁
  const wx = x0 - t / 2;
  box([t, win.y0 - y0, D], [wx, (win.y0 + y0) / 2, cz], 'plaster'); box([t, y1 - win.y1, D], [wx, (y1 + win.y1) / 2, cz], 'plaster');
  box([t, win.y1 - win.y0, win.z0 - z0], [wx, (win.y0 + win.y1) / 2, (z0 + win.z0) / 2], 'plaster'); box([t, win.y1 - win.y0, z1 - win.z1], [wx, (win.y0 + win.y1) / 2, (z1 + win.z1) / 2], 'plaster');
  const wh = win.y1 - win.y0, ww = win.z1 - win.z0, my = (win.y0 + win.y1) / 2, mz = (win.z0 + win.z1) / 2, F = { tone: 'white', round: 0.4 };
  for (const s of [-1, 1]) { box([7, wh, 5], [wx + 2, my, mz + s * (ww / 2 - 2.5)], 'enamel', F); box([7, 5, ww], [wx + 2, my + s * (wh / 2 - 2.5), mz], 'enamel', F); }
  for (const k of [1 / 3, 2 / 3]) box([5, wh, 3.6], [wx + 2, my, win.z0 + ww * k], 'enamel', F);
  box([5, 3.2, ww], [wx + 2, win.y0 + wh * 0.62, mz], 'enamel', F);
  wood([20, 3, ww + 14], [x0 + 5, win.y0 - 1.5, mz], 'oak', { grain: 'z', round: 0.6 });
  look({ kind: 'box', size: [1, wh + 60, ww + 80], pos: [x0 - 34, my + 10, mz], mat: 'sky', room: 1, id: 'sky', round: 0.1 });
  // 薄い麻のカーテン
  for (const [zc, w, ph] of [[win.z0 - 8, 30, 0], [win.z1 + 6, 34, 2]]) look({ kind: 'curtain', room: 1, pos: [x0 + 7, win.y0 - 34, zc], size: [w, wh + 52], phase: ph, mat: 'linen' });
  look({ kind: 'cyl', r: 0.9, h: ww + 84, pos: [x0 + 7, win.y1 + 18.5, mz], rot: Q.axis(X, Math.PI / 2), mat: 'brass', room: 1 });
  // 幅木
  wood([W, 9, 1.6], [cx, y0 + 4.5, z0 + 0.8], 'white', { mat: 'enamel' }); wood([1.6, 9, D], [x1 - 0.8, y0 + 4.5, cz], 'white', { mat: 'enamel' });

  // 机の脚と幕板
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) wood([6.4, 70.4, 6.4], [sx * 109, y0 + 35.2, sz * 34], 'walnut', { grain: 'y' });
  for (const s of [-1, 1]) { wood([212, 8, 2.4], [0, -7.6, s * 35], 'walnut', { grain: 'x' }); wood([2.4, 8, 62], [s * 110, -7.6, 0], 'walnut', { grain: 'z' }); }

  // 奥の壁ぎわの飾り棚
  const sb = { x: -6, w: 236, z: z0 + 21, d: 38, top: -6 };
  wood([sb.w, 3.2, sb.d], [sb.x, sb.top - 1.6, sb.z], 'oak', { grain: 'x', round: 0.5 });
  wood([sb.w - 6, 58, sb.d - 4], [sb.x, sb.top - 32.4, sb.z - 1], 'oak', { grain: 'x' });
  for (let i = 0; i < 5; i++) { const w = (sb.w - 10) / 5; wood([w - 1.2, 54, 1.8], [sb.x - sb.w / 2 + 5 + w * (i + 0.5), sb.top - 32.4, sb.z + sb.d / 2 - 2.4], 'oak', { grain: 'x' }); look({ kind: 'ball', r: 1.5, pos: [sb.x - sb.w / 2 + 5 + w * (i + 0.5) + (i % 2 ? -1 : 1) * (w / 2 - 6), sb.top - 26, sb.z + sb.d / 2 + 0.4], mat: 'brass', room: 1 }); }
  // 本
  const books = (x, z, n, lean) => {
    let p = x;
    for (let i = 0; i < n; i++) {
      const w = 2 + rand() * 3.4, h = 19 + rand() * 9, d = 14 + rand() * 5, a = lean && i === n - 1 ? 0.24 : 0, tone = Math.floor(rand() * 6), y = sb.top;
      const q = Q.axis(Z, a), c = [p + w / 2 + (a ? h * 0.12 : 0), y + h / 2 + (a ? 0.3 : 0), z];
      look({ kind: 'box', size: [w, h, d], round: 0.35, pos: c, rot: q, mat: 'book', step: tone, room: 1 });
      look({ kind: 'box', size: [w - 0.7, h - 0.5, d - 0.4], round: 0.1, pos: V.add(c, Q.rot(q, [0, 0.35, -0.45])), rot: q, mat: 'paper', room: 1 });
      p += w + 0.15 + (a ? 6 : 0);
    }
    return p;
  };
  books(-96, sb.z, 9, true); books(44, sb.z - 2, 11, false);
  for (let i = 0, y = sb.top; i < 4; i++) { const h = 2.4 + rand() * 2; look({ kind: 'box', size: [27 - i * 2, h, 19 - i], round: 0.35, pos: [92 + rand() * 2, y + h / 2, sb.z], rot: Q.axis(Y, (rand() - 0.5) * 0.25), mat: 'book', step: (i * 2 + 1) % 6, room: 1 }); y += h; }
  // 花瓶と枝、鉢植え
  look({ kind: 'lathe', room: 1, profile: [0, 0, 5.5, 0, 6.4, 0.8, 9.4, 8, 9.8, 13, 7.8, 19, 4.2, 23, 3.6, 26, 4.4, 28.6, 4.0, 28.8, 3.2, 26, 3.2, 20, 0, 18], pos: [-36, sb.top, sb.z + 1], mat: 'ceramic', tone: 'celadon' });
  const twig = (p0, d, n, len, seed) => { const r = rng(seed), pts = [p0]; let v = V.norm(d); for (let i = 0; i < n; i++) { v = V.norm(V.add(v, [(r() - 0.5) * 0.5, (r() - 0.3) * 0.35, (r() - 0.5) * 0.4])); pts.push(V.mad(pts[pts.length - 1], v, len)); } look({ kind: 'tube', r: 0.42, pts: smooth(pts, 4).flat(), mat: 'bark', room: 1 }); return pts; };
  const leafs = (pts, seed, size, k) => { const r = rng(seed); for (let i = 2; i < pts.length; i++) for (let j = 0; j < k; j++) { const a = r() * 6.28, up = 0.2 + r() * 0.9, d = V.norm([Math.cos(a), up, Math.sin(a) * 0.8 + 0.35]); look({ kind: 'leaf', room: 1, pos: V.lerp(pts[i - 1], pts[i], r()), dir: d, size: size * (0.7 + r() * 0.6), mat: 'leaf' }); } };
  for (const [d, s] of [[[-0.45, 1, 0.1], 5], [[0.35, 1, 0.2], 8], [[0.05, 1, -0.1], 13]]) leafs(twig([-36, sb.top + 20, sb.z + 1], d, 7, 6.2, s), s * 3, 6.4, 3);
  const pot = [18, sb.top, sb.z + 3];
  look({ kind: 'lathe', room: 1, profile: [0, 0, 6.4, 0, 6.8, 0.6, 8.8, 12.4, 9.8, 12.6, 9.8, 15.4, 9.2, 15.6, 8.6, 15, 8.4, 13.6, 0, 13.4], pos: pot, mat: 'terracotta' });
  { const r = rng(9); for (let i = 0; i < 26; i++) { const a = r() * 6.28, tilt = 0.25 + r() * 1.0, len = 16 + r() * 18, p0 = [pot[0] + Math.cos(a) * 2, pot[1] + 13, pot[2] + Math.sin(a) * 2], d = V.norm([Math.cos(a) * Math.sin(tilt), Math.cos(tilt), Math.sin(a) * Math.sin(tilt)]); look({ kind: 'leaf', room: 1, pos: p0, dir: d, size: len, blade: 1, mat: 'leaf' }); } }

  // 壁の額。中央はこの装置の設計図
  const frame = (x, y, w, h, mat, step, tone = 'walnut') => {
    const f = 2.4, z = z0 + 1.6;
    for (const s of [-1, 1]) { wood([w + 2 * f, f, 2.8], [x, y + s * (h / 2 + f / 2), z], tone, { grain: 'x' }); wood([f, h, 2.8], [x + s * (w / 2 + f / 2), y, z], tone, { grain: 'y' }); }
    look({ kind: 'box', size: [w, h, 1.2], round: 0.05, pos: [x, y, z - 0.6], mat, step, room: 1, id: `frame${step}` });
  };
  frame(6, 62, 104, 52, 'blueprint', 0); frame(-104, 60, 44, 58, 'print', 1, 'oak'); frame(104, 64, 40, 40, 'print', 2, 'oak');
  // 右奥の本棚と、背後の扉(磨いた金属への映り込み用)
  for (let i = 0; i < 5; i++) wood([30, 3, 120], [x1 - 15, y0 + 30 + i * 44, 70], 'oak', { grain: 'z' });
  for (const s of [-1, 1]) wood([30, 200, 3], [x1 - 15, y0 + 100, 70 + s * 60], 'oak', { grain: 'y' });
  for (let i = 0; i < 4; i++) { let p = 14; while (p < 118) { const w = 6 + rand() * 12, h = 22 + rand() * 12; look({ kind: 'box', size: [20, h, w], round: 0.4, pos: [x1 - 16, y0 + 31.5 + i * 44 + h / 2, p + w / 2], mat: 'book', step: Math.floor(rand() * 6), room: 1 }); p += w + 0.4 + (rand() < 0.15 ? 9 : 0); } }
  box([92, 208, 4], [-70, y0 + 104, z1 - 1], 'enamel', { tone: 'sage', round: 0.6 }); box([72, 82, 2], [-70, y0 + 154, z1 - 3.4], 'enamel', { tone: 'sage', round: 1 }); box([72, 84, 2], [-70, y0 + 60, z1 - 3.4], 'enamel', { tone: 'sage', round: 1 });
  look({ kind: 'cyl', r: 95, h: 1.2, pos: [30, y0 + 0.6, 110], mat: 'rug', room: 1, bevel: 0.5 });
  void o; void wire;
}
