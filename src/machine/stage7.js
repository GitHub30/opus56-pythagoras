// 第 7 場面: ニュートンのゆりかご。滑車が栓を持ち上げると、端の球が振り下ろされる
import { V, Q, rad } from './vec.js';
import { Track } from './track.js';
import { railPair } from './stage1.js';

export function stage7(B, s5, { h = 4.85 } = {}) {
  const { wx, wy, wheelR, bx, by, fz: z, hgt } = s5;
  const deck = 23.6, r = 1.1, L = 11.5, gap = 0.003, theta = rad(44);
  const yc = deck + r + 0.75; // 球が静止しているときの中心
  const sx = wx - wheelR; // 栓の位置
  const x1 = sx + 0.6 + r + 0.004 - L * Math.sin(theta); // 栓は振り下ろす側(左)で球を受け止める
  const pivots = [], balls = [];
  for (let i = 0; i < 5; i++) {
    const px = x1 - i * (2 * r + gap), a = i === 0 ? theta : 0, id = `cradle${i}`;
    pivots.push([px, yc + L, z]); balls.push(id);
    B.body(id, {
      pos: [px + L * Math.sin(a), yc + L * (1 - Math.cos(a)), z], rot: Q.axis([0, 0, 1], a), canSleep: i === 0 ? false : true, asleep: i > 0, sound: 'steel',
      parts: [{ kind: 'ball', r, mat: 'steel', look: 'chrome', mu: 0.12, e: 0.6, groups: (0x0002 << 16) | 0x0001 }],
    });
    B.joint({ type: 'revolute', a: 'world', b: id, anchorA: pivots[i], anchorB: [0, L, 0], axis: [0, 0, 1] });
  }
  B.cradles.push({ balls, pivots: pivots.map((p) => [p[0], p[1]]), L, r, e: 0.985 });

  // --- 栓(糸の反対側の重り)。上下にだけ動く ---
  // 真鍮の無垢棒で 44g。球を押さえる摩擦(約 5g 重)と合わせて、ガラス玉 5 個では動かず、6 個目で持ち上がる
  const yHold = yc + L * (1 - Math.cos(theta));
  const sy = yHold - 1.1 + h / 2;
  B.body('stopper', {
    pos: [sx, sy, z], canSleep: false, sound: 'brass',
    parts: [{ kind: 'cyl', r: 0.6, h, mat: 'brass', mu: 0.1, e: 0.05 }],
  });
  B.rules.push({ type: 'above', body: 'stopper', value: sy + 1.1, flag: 'release' }); // 栓の下の端が、球の中心の高さを越えた瞬間
  B.joint({ type: 'prismatic', a: 'world', b: 'stopper', anchorA: [sx, sy, z], anchorB: [0, 0, 0], axis: [0, 1, 0], limits: [-0.02, 8] });
  B.rope({ id: 'thread', a: { body: 'bucket', at: [0, hgt / 2 + 2.2, 0] }, b: { body: 'stopper', at: [0, h / 2 + 0.3, 0] }, via: [[bx, wy, z], [sx, wy, z]], wheel: { x: wx, y: wy, z, r: wheelR }, slack: 0 });

  // --- 打ち出されるベリリウム銅の球と、ベルへ向かうレール ---
  const hitA = rad(9), x5 = pivots[4][0];
  const bxB = x5 - L * Math.sin(hitA) - r - 0.8, byB = yc + L * (1 - Math.cos(hitA));
  const t = new Track({ p: [bxB + 1.4, byB - 0.712, z], yaw: Math.PI, pitch: 0, v0: 95 });
  t.line(3.2).turn(-Math.PI / 2, 5.0, 2.5).line(1.6).build();
  railPair(B, 'railC', t, { ties: 3.2, trim: 0.95 }); // 端の球が大きく振れても当たらない長さ
  B.ball('ballB', { pos: [bxB, t.at(1.4).c[1] + 0.003, z], r: 0.8, mat: 'bronze', eddy: 1, canSleep: true, asleep: true });
  B.mark('cradle', [(pivots[0][0] + pivots[4][0]) / 2, yc + 2, z]);
  return { deck, yc, z, r, L, stopH: h, pivots, x5, t, sx, end: t.at(t.length), x1 };
}
