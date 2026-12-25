// 第 5・6 場面: 銅の漏斗(重力井戸)と、玉の重みで動く滑車
import { V, Q, rad } from './vec.js';
import { groove, hopper } from './stage4.js';

/** 漏斗の断面。y = -k/ρ にしておくと、転がる球の軌道は太陽のまわりの惑星と同じ形になる */
export function funnelProfile({ rim = 9.6, hole = 2.05, k = 10, top = 0 }) {
  const f = (p) => -k / p + (p > 7 ? 2.6 * ((p - 7) / 2.6) ** 3 : 0), y0 = f(rim), pts = [];
  const N = 90;
  for (let i = 0; i <= N; i++) {
    const t = i / N, p = hole + (rim - hole) * t ** 1.7;
    pts.push(p, top + f(p) - y0);
  }
  const yb = pts[1];
  // 下は短い首、上は外側へ巻いた縁
  const neck = []; for (let i = 3; i >= 1; i--) neck.push(hole - 0.02 * i, yb - i * 0.2);
  const lip = []; for (let i = 1; i <= 7; i++) { const a = (i / 7) * Math.PI * 0.9; lip.push(rim + 0.35 * Math.sin(a), top + 0.35 * (1 - Math.cos(a)) * -0.35 + 0.12 * Math.sin(a)); }
  return { profile: [...neck, ...pts, ...lip], bottom: yb - 0.6 };
}

export function stage5(B, s4, land, { crr = 0.01 } = {}) {
  const fx = land.funnelX, rho = 7.9, fz = s4.z - rho, top = s4.c1[1] - 0.15;
  const { profile, bottom } = funnelProfile({ top });
  B.revolves.push({ id: 'funnel', x: fx, z: fz, r: 0.06, profile, mu: 0.22, e: 0.25, crr });
  B.look({ kind: 'revolve', profile, r: 0.06, pos: [fx, 0, fz], mat: 'copper', id: 'funnel' });
  B.mark('funnel', [fx, top - 3, fz]);

  // --- 首の下の樋。玉を左のバケツへ流す ---
  // 天井のない大きな V 溝なので、何個いっぺんに落ちてきても玉がアーチを組まない。
  // 傾きは 3.5° とゆるくする。玉の横向きの勢いは、そのままバケツを揺らしてしまうため
  const bx = fx - 13.4, sl = Math.tan(rad(3.5)), yl = bottom - 5.15, line = (x) => yl + (x - fx + 1.75) * sl;
  hopper(B, fx, bottom - 1.75, fz, 1.75, 2.5, 1.6, 0.3); // 穴から飛び出した玉の、横向きの勢いを殺す受け箱
  const c0 = [fx + 2.0, line(fx + 2.0), fz], c1 = [bx + 1.9, line(bx + 1.9), fz];
  groove(B, c0, c1, { w: 4.5, h: 0.7, g: 1.9, d: 1.9, tone: 'maple', id: 'chute' });
  B.fixed({ kind: 'box', size: [0.35, 2.9, 4.5], round: 0.06, pos: [c0[0] + 0.02, c0[1] + 0.75, fz], mat: 'wood', tone: 'maple', e: 0.05 });

  // --- 滑車とバケツ ---
  // 厚さ 0.3mm のブリキ(密度 7.3)で約 19g。当たり判定は、速い玉がすり抜けないよう外側へ厚くとる
  const R = 2.6, hgt = 4.4, wallN = 14, bucketTop = c1[1] - 1.05, skin = 0.03 * 7.3;
  const by = bucketTop - hgt / 2, wt = 0.4, floor = 0.5, parts = [];
  for (let i = 0; i < wallN; i++) {
    const a = (i / wallN) * 2 * Math.PI, m = R - 0.07 + wt / 2, w = 2 * m * Math.tan(Math.PI / wallN) + 0.02;
    parts.push({ kind: 'box', size: [w, hgt, wt], pos: [m * Math.sin(a), 0, m * Math.cos(a)], rot: Q.axis([0, 1, 0], a), mat: 'brass', density: (skin * R) / (m * wt), visible: false, mu: 0.2, e: 0.1, sound: 'tin' });
  }
  parts.push({ kind: 'cyl', r: R, h: floor, pos: [0, (floor - hgt) / 2, 0], mat: 'brass', density: skin / floor, visible: false, mu: 0.3, e: 0.05, sound: 'tin' });
  parts.push({ kind: 'bucket', r: R, h: hgt, mat: 'tin', phys: false });
  B.body('bucket', { pos: [bx, by, fz], canSleep: false, parts, sound: 'tin', angDamp: 1.2, linDamp: 0.15 });

  const wheelR = 2.7, wx = bx - wheelR, wy = 41;
  B.mark('pulley', [wx, wy, fz]); B.mark('bucket', [bx, by, fz]);
  return { fx, fz, bx, by, wx, wy, wheelR, bucketTop, hgt, R, bottom, top };
}
