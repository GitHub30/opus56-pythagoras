// 第 3 場面: 1.25 倍ずつ大きくなるドミノ → シーソーで赤い球を打ち上げる
import { V, Q, rad } from './vec.js';
import { domino } from './stage2.js';

export function stage3(B, s2, opt = {}) {
  // --- 成長するドミノ。高さ 1.25 倍ごとに、蓄えた位置エネルギーは約 2.4 倍になる ---
  let x = s2.end.x, prevH = 4.8, prevT = 0.78;
  const z = s2.end.z, list = [];
  const sizes = [6.0, 7.5, 9.4, 11.7, 14.6, 18.3];
  sizes.forEach((H, i) => {
    const T = H * 0.152, W = i === 5 ? 8.6 : H * 0.5;
    x += prevT / 2 + prevH * 0.36 + T / 2;
    const id = `grow${i}`;
    domino(B, id, { x, y: 0, z, yaw: 0, size: [T, H, W], look: { tone: 'grow', step: i }, density: 0.68 });
    list.push(id);
    prevH = H; prevT = T;
  });
  const bigX = x + prevT / 2;
  if (opt.hinge !== false) {
    // 最後の板は足元を蝶番で留める。衝突の反動で足が滑ると、打ち上げの強さが毎回ばらつくため
    const T = sizes[5] * 0.152, b = B.bodies[B.bodies.length - 1], H = sizes[5];
    b.freeze = false;
    B.joint({ type: 'revolute', a: 'world', b: 'grow5', anchorA: [bigX, 0.02, z], anchorB: [T / 2, -H / 2 + 0.02, 0], axis: [0, 0, 1], contacts: true });
    for (const s of [-1, 1]) {
      B.look({ kind: 'box', size: [2.2, 0.08, 1.6], round: 0.02, pos: [bigX + 1.25, 0.04, z + s * 2.4], mat: 'brass' });
      B.look({ kind: 'cyl', r: 0.17, h: 1.6, pos: [bigX + 0.1, 0.17, z + s * 2.4], rot: Q.axis([1, 0, 0], Math.PI / 2), mat: 'brass' });
    }
  }
  B.mark('grow', [x - 12, 6, z]);

  // --- シーソー(奥行き方向に置く)。短い腕に大きな板が倒れ込む ---
  const o = { reach: 13.5, pivotH: 5.4, short: 8.2, long: 18, th: 0.6, w: 3.0, stop: 3.2, beamRho: 0.45, R: 1.05, rho: 0.62, ...opt };
  const { pivotH, short, long, th, w } = o;
  const px = bigX + o.reach;
  const zp = z - 1.0 + short, tilt = Math.asin((pivotH - th / 2 - 0.02) / long);
  const beamL = short + long, off = (long - short) / 2;
  const q = Q.axis([1, 0, 0], tilt); // 奥(短い腕)が上がり、手前(長い腕)が机に着く
  const at = (zz, yy = 0, xx = 0) => [xx, yy, zz];
  B.body('seesaw', {
    pos: [px, pivotH, zp], rot: q, canSleep: true, asleep: true, sound: 'plank',
    parts: [
      { kind: 'box', size: [w, th, beamL], round: 0.1, pos: at(off), mat: 'wood', tone: 'maple', grain: 'z', density: o.beamRho, mu: 0.4, e: 0.15 },
      // 球を受ける縁
      { kind: 'box', size: [w, 1.1, 0.35], round: 0.06, pos: at(long - 0.18, 0.75), mat: 'wood', tone: 'walnut', density: o.beamRho, mu: 0.2, e: 0.05 },
      { kind: 'box', size: [0.3, 0.8, 2.8], round: 0.06, pos: at(long - 1.7, 0.65, -1.35), mat: 'wood', tone: 'walnut', density: o.beamRho, mu: 0.2, e: 0.05 },
      { kind: 'box', size: [0.3, 0.8, 2.8], round: 0.06, pos: at(long - 1.7, 0.65, 1.35), mat: 'wood', tone: 'walnut', density: o.beamRho, mu: 0.2, e: 0.05 },
      // 短い腕の先の当て板
      { kind: 'box', size: [w + 0.6, 0.25, 3.0], round: 0.08, pos: at(-short + 1.6, th / 2 + 0.12), mat: 'felt', look: 'feltRed', density: 0.3, mu: 0.5, e: 0.05 },
    ],
  });
  B.joint({ type: 'revolute', a: 'world', b: 'seesaw', anchorA: [px, pivotH, zp], anchorB: [0, 0, 0], axis: [1, 0, 0] });
  // 腕の下がりすぎを止める木片(打ち出す角度を決める)
  if (o.stop > 0) B.fixed({ kind: 'box', size: [w + 1.2, o.stop, 2.2], round: 0.12, pos: [px, o.stop / 2, zp - short + 1.6], mat: 'wood', tone: 'walnut', e: 0.1 });
  // 支点の三角台
  for (const s of [-1, 1]) B.look({ kind: 'prism', pts: [-2.2, 0, 2.2, 0, 0.45, pivotH + 0.35, -0.45, pivotH + 0.35], depth: 0.7, pos: [px + s * 2.1, 0, zp], rot: Q.axis([0, 1, 0], Math.PI / 2), mat: 'wood', tone: 'walnut' });
  B.look({ kind: 'cyl', r: 0.22, h: 5.4, pos: [px, pivotH, zp], rot: Q.axis([0, 0, 1], Math.PI / 2), mat: 'brass' });

  const R = o.R;
  const c = V.add([px, pivotH, zp], Q.rot(q, [0, th / 2 + R, long - 0.36 - R]));
  B.ball('red', { pos: V.add(c, [0, 0.01, 0]), r: R, mat: 'wood', density: o.rho, look: 'lacquerRed', mu: 0.3, e: 0.2 });
  B.mark('launch', c);
  return { px, zp, launch: c, list, long, pivotH };
}
