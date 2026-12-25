// 第 4 場面: 赤い球が受け皿に落ちて天秤の門を上げ、ガラス玉がジグザグの溝を下る
import { V, Q, rad } from './vec.js';

/** V 溝を彫った角材。a → b は溝の底の線 */
export function groove(B, a, b, { w = 3.0, h = 1.5, g = 0.95, d = 0.68, tone = 'cherry', mu = 0.3, e = 0.15, id } = {}) {
  const t = V.norm(V.sub(b, a)), side = V.norm(V.cross(t, [0, 1, 0])), up = V.cross(side, t);
  const L = V.len(V.sub(b, a)), c = V.lerp(a, b, 0.5), rot = Q.basis(side, up, V.mul(t, -1));
  const half = (s) => [0, -h, (s * w) / 2, -h, (s * w) / 2, d, s * g, d, 0, 0];
  for (const s of [-1, 1]) B.fixed({ kind: 'prism', pts: half(s), depth: L, pos: c, rot, mat: 'wood', mu, e, visible: false });
  B.look({ kind: 'extrude', pts: [-w / 2, -h, w / 2, -h, w / 2, d, g, d, 0, 0, -g, d, -w / 2, d], depth: L, pos: c, rot, mat: 'wood', tone, grain: 'z', bevel: 0.07, id });
  return { t, up, side };
}

/** 四方の斜め板でできた受け口 */
export function hopper(B, cx, y, cz, bottom, top, height, th = 0.35) {
  const slope = Math.atan2(top - bottom, height), len = Math.hypot(top - bottom, height);
  for (let k = 0; k < 4; k++) {
    const q = Q.mul(Q.axis([0, 1, 0], (k * Math.PI) / 2), Q.axis([1, 0, 0], slope));
    const mid = (bottom + top) / 2 + (th / 2) * Math.cos(slope);
    const p = V.add([cx, y + height / 2 - (th / 2) * Math.sin(slope), cz], Q.rot(Q.axis([0, 1, 0], (k * Math.PI) / 2), [0, 0, mid]));
    const plate = (w) => [-bottom - w, -len / 2, bottom + w, -len / 2, top + w, len / 2, -top - w, len / 2];
    B.fixed({ kind: 'prism', pts: plate(0), depth: th, pos: p, rot: q, mat: 'wood', e: 0.15, mu: 0.3, visible: false });
    B.look({ kind: 'prism', pts: plate(0.22), depth: th, pos: p, rot: q, mat: 'wood', tone: 'maple', bevel: 0.06 }); // 見た目は隣の板に食い込ませ、角のすき間をふさぐ
  }
}

/** 赤い球を受ける高さ(受け口の少し上) */
export const LAND_Y = 43.8;

export const MARBLES = ['cobalt', 'amber', 'emerald', 'ruby', 'ice', 'violet'];

export function stage4(B, s3, land) {
  const z = land.z, cx = land.x;
  // --- 受け口と天秤 ---
  const cupY = LAND_Y - 4.4;
  hopper(B, cx, cupY + 2.6, z, 2.1, 4.6, 4.2);
  const pivot = [cx - 6.4, cupY - 0.2, z], gateX = cx - 15.2, armL = pivot[0] - gateX, armR = cx - pivot[0];
  const floorAt = (x) => cupY - 3 + (x - gateX) * Math.tan(rad(4.5)); // 待機溝の底
  const gateLen = pivot[1] - floorAt(gateX) - 0.55;
  B.body('latch', {
    pos: pivot, canSleep: false, sound: 'wood', angDamp: 0.6,
    parts: [
      { kind: 'box', size: [armL + armR - 1.8, 0.45, 0.9], round: 0.08, pos: [(armR - armL - 1.8) / 2, 0, 0], mat: 'wood', tone: 'walnut', grain: 'x', density: 0.6 },
      { kind: 'box', size: [0.28, gateLen, 1.7], round: 0.06, pos: [-armL, -gateLen / 2, 0], mat: 'brass', density: 3.4, mu: 0.12, e: 0.05 },
      { kind: 'box', size: [3.7, 0.3, 3.7], round: 0.06, pos: [armR, 0, 0], mat: 'wood', tone: 'walnut', density: 0.5, e: 0.05, sound: 'cup' },
      ...[0, 1, 2, 3].map((k) => {
        const s = k < 2 ? 1 : -1, xw = k % 2 === 0;
        return { kind: 'box', size: xw ? [0.25, 2.1, 3.7] : [3.2, 2.1, 0.25], round: 0.05, pos: [armR + (xw ? s * 1.72 : 0), 1.1, xw ? 0 : s * 1.72], mat: 'wood', tone: 'walnut', density: 0.4, e: 0.05, sound: 'cup' };
      }),
    ],
  });
  B.joint({ type: 'revolute', a: 'world', b: 'latch', anchorA: pivot, anchorB: [0, 0, 0], axis: [0, 0, 1] });
  B.look({ kind: 'cyl', r: 0.16, h: 4.6, pos: pivot, rot: Q.axis([1, 0, 0], Math.PI / 2), mat: 'brass' });
  // 門側の受け(初期姿勢で止まる位置)と、受け皿側の下限
  B.fixed({ kind: 'box', size: [1.0, 0.5, 2.6], round: 0.08, pos: [gateX + 2.4, pivot[1] - 0.225 - 0.25, z], mat: 'wood', tone: 'oak', e: 0.05, visible: true });
  B.fixed({ kind: 'box', size: [2.4, 0.6, 2.4], round: 0.1, pos: [cx, pivot[1] - 2.35, z], mat: 'felt', look: 'feltGreen', e: 0.02 });

  // --- 待機溝〜1 段目(左下がり) ---
  const xL = 71, xR = cx - 4.6;
  const a0 = [pivot[0] + 1.15, floorAt(pivot[0] + 1.15), z], a1 = [xL + 1.6, floorAt(xL + 1.6), z];
  groove(B, a0, a1, { id: 'ramp1' });
  B.fixed({ kind: 'box', size: [0.4, 2.2, 3.0], round: 0.08, pos: [a0[0] + 0.2, a0[1] - 0.25, z], mat: 'wood', tone: 'cherry' });
  const n = 6, r = 0.8, lift = r / Math.cos(Math.atan2(0.68, 0.95));
  for (let i = 0; i < n; i++) {
    const x = gateX + 0.14 + r + 0.012 + i * (2 * r * Math.cos(rad(4.5)) + 0.004);
    B.ball(`marble${i}`, { pos: [x, floorAt(x) + lift + 0.004, z], r, mat: 'glass', look: MARBLES[i], mu: 0.22, e: 0.5, canSleep: false });
  }
  B.mark('gate', [gateX, floorAt(gateX) + 1, z]);
  B.mark('cup', [cx, cupY + 1, z]);

  // --- 2 段目(右下がり)、3 段目(左下がり) ---
  // 落ちてきた玉は 40° の急斜面で受ける。底が緩いと次の玉が上に乗って詰まってしまう
  // 縦穴の幅(壁から上段の端まで)は玉 1 個半。2 個並ぶ幅があると、玉どうしがアーチを組んで詰まる
  const drop = 3.0, sl = Math.tan(rad(5)), steep = rad(40), shaft = 2.3, kx = shaft - 0.11;
  const knee = (x, y, dir) => [[x - dir * kx, y + kx * Math.tan(steep), z], [x, y, z]];
  const k1x = xL + 1.4, y2 = a1[1] - drop - 1.1, [b0, b1] = knee(k1x, y2, 1), b2 = [xR, y2 - (xR - k1x) * sl, z];
  groove(B, b0, b1, { id: 'ramp2' }); groove(B, b1, b2, { id: 'ramp2' });
  const k2x = xR + 0.2, y3 = b2[1] - drop - 1.1, [c0, cm] = knee(k2x, y3, -1), c1 = [land.funnelX + 1.0, y3 - (k2x - land.funnelX - 1) * sl, z];
  groove(B, c0, cm, { id: 'ramp3' }); groove(B, cm, c1, { id: 'ramp3' });
  // 折り返しの囲い
  const box = (x, y, dir, top) => {
    const hh = top - y;
    B.fixed({ kind: 'box', size: [0.45, hh, 2.7], round: 0.08, pos: [x + dir * 0.22, y + hh / 2, z], mat: 'wood', tone: 'walnut', e: 0.05 });
    B.fixed({ kind: 'box', size: [0.14, 2.2, 1.9], round: 0.04, pos: [x - dir * 0.07, top - 1.5, z], mat: 'felt', look: 'feltRed', e: 0.02, mu: 0.3 });
    for (const s of [-1, 1]) B.fixed({ kind: 'box', size: [5.2, hh - 1.2, 0.3], round: 0.06, pos: [x - dir * 2.6, y + (hh - 1.2) / 2, z + s * 1.17], mat: s > 0 ? 'glassPlate' : 'wood', tone: 'walnut', e: 0.1, mu: 0.12 });
  };
  box(b0[0] - 0.05, b1[1] - 0.2, -1, a1[1] + 1.9);
  box(c0[0] + 0.05, cm[1] - 0.2, 1, b2[1] + 1.9);
  B.mark('zigzag', [(xL + xR) / 2, (a0[1] + c1[1]) / 2, z]);
  return { c1, gateX, pivot, z, xL, xR };
}
