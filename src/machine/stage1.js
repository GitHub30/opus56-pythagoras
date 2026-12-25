// 第 1 場面: 鋼球と真鍮レール(螺旋 → 銅鑼 → 宙返り → 登り坂)
import { V, Q, rad } from './vec.js';
import { Track } from './track.js';

export function railPair(B, name, track, { mu = 0.35, e = 0.2, crr = 0.0016, ties = 5.2, skip = [], trim = 0 } = {}) {
  B.wire(`${name}L`, track.left, track.r, { mu, e, crr, trim });
  B.wire(`${name}R`, track.right, track.r, { mu, e, crr, trim });
  // 枕木: 2 本の針金を下で結ぶ U 字の細い棒
  const out = [];
  for (let s = 1.2; s < track.length - 0.6; s += ties) {
    if (skip.some(([a, b]) => s > a && s < b)) continue;
    const f = track.at(s), w = track.gauge / 2, d = 0.55, pts = [];
    for (let k = 0; k <= 12; k++) {
      const a = Math.PI * (k / 12);
      pts.push(V.add(V.mad(track.pts[f.i], f.b, -w * Math.cos(a)), V.mul(f.n, -d * Math.sin(a) - 0.02)));
    }
    B.look({ kind: 'tube', r: 0.065, pts: pts.flat(), mat: 'brass', id: `${name}-tie` });
    out.push({ s, p: V.mad(track.pts[f.i], f.n, -d - 0.02), n: f.n, t: f.t });
  }
  return out;
}

/** 床から立てた真鍮の支柱。top の高さまで。foot は台座の半径 */
export function post(B, x, z, top, { r = 0.16, mat = 'brass', base = 0, foot = 1.1 } = {}) {
  B.look({ kind: 'cyl', r, h: top - base, pos: [x, (top + base) / 2, z], mat });
  B.look({ kind: 'lathe', profile: [0, 0, foot, 0, foot, 0.22, foot - 0.12, 0.34, r + 0.35, 0.42, r + 0.12, 0.8, r, 0.85], pos: [x, base, z], mat });
}

export function stage1(B) {
  const g = 979.76;
  const start = [-108, 44, -20], helixR = 7.6, turns = 3, loopR = 6.6;

  // --- 上段: ゆるい直線から 3 周の螺旋 ---
  const A = new Track({ p: start, yaw: 0, pitch: rad(-2.6), g });
  A.line(15).mark('helixIn');
  A.pitchTo(rad(-4.0), 40, 3);
  A.turn(turns * 2 * Math.PI, helixR, 5).mark('helixOut');
  A.line(7);
  A.build();
  const tiesA = railPair(B, 'railA', A);
  const endA = A.at(A.length);

  // 出発点: 真鍮のピンが球を支えていて、引っ込むと転がり出す
  const s0 = A.at(3.2);
  B.ball('ballA', { pos: V.add(s0.c, [0, 0.002, 0]), r: 0.8, mat: 'steel', canSleep: false });
  const pin = V.add(A.at(4.35).c, [0, 0.1, 0]);
  B.body('pin', { type: 'kinematic', pos: pin, sound: 'brass', parts: [{ kind: 'cyl', r: 0.16, h: 2.6, pos: [0, -0.7, 0], mat: 'brass', mu: 0.2, e: 0 }] });
  B.movers.push({ body: 'pin', t0: 1.0, dur: 0.12, from: pin, to: V.add(pin, [0, -2.2, 0]) });
  B.mark('start', s0.c);

  // --- 銅鑼: 糸で吊った真鍮の円盤。球がぶつかって勢いを失い、真下のレールに落ちる ---
  const gz = endA.c[2], gx = endA.c[0] + 2.3, gy = endA.c[1] + 0.1, hang = 5.2;
  B.body('gong', {
    pos: [gx, gy, gz], canSleep: true, asleep: true, angDamp: 0.35, sound: 'gong',
    parts: [{ kind: 'cyl', r: 3.3, h: 0.24, rot: Q.axis([0, 0, 1], Math.PI / 2), mat: 'brass', look: 'gong', sound: 'gong', e: 0.45, mu: 0.3 }],
  });
  B.joint({ type: 'revolute', a: 'world', b: 'gong', anchorA: [gx, gy + hang, gz], anchorB: [0, hang, 0], axis: [0, 0, 1] });
  B.mark('gong', [gx, gy, gz]);

  // --- 下段: 受け皿 → 急降下 → 宙返り → 登り坂 ---
  const t2 = new Track({ p: [gx - 7.2, gy - 6.6, gz], yaw: 0, pitch: rad(-6), g, v0: 5 });
  t2.line(12);
  t2.pitchTo(rad(-52), 9, 3);
  const loopY = 2.0;
  const probe = new Track({ p: [0, 0, 0], pitch: rad(-52), g });
  probe.pitchTo(0, 12, 4);
  t2.line((t2.p[1] - loopY + probe.p[1]) / Math.sin(rad(52)));
  t2.pitchTo(0, 12, 4).mark('loopIn');
  t2.loop(loopR, -3.4, 3).mark('loopOut');
  t2.line(1.5);
  const deckY = 17.6; // 階段のいちばん上の高さ
  const p2 = new Track({ p: [0, 0, 0], pitch: rad(48), g });
  t2.pitchTo(rad(48), 9, 3);
  p2.pitchTo(rad(0), 13, 5);
  t2.line((deckY + 3.0 - t2.p[1] - p2.p[1]) / Math.sin(rad(48)));
  t2.pitchTo(0, 13, 5).mark('top');
  // 頂上の先を浅い谷にしておくと、ドミノに当たって跳ね返った球が坂を逆走しない
  t2.pitchTo(rad(-5), 16, 2).line(1.5);
  t2.pitchTo(0, 9, 1).mark('hit');
  t2.pitchTo(rad(42), 1.9, 0.6);
  t2.build();
  const tiesB = railPair(B, 'railB', t2, { ties: 5.2 });

  // 受け皿の側板(木)。落ちてきた球が横にこぼれないように
  const w0 = t2.at(5.4), wq = Q.axis([0, 0, 1], rad(-6));
  for (const s of [-1, 1]) B.fixed({ kind: 'box', size: [9.5, 2.6, 0.5], round: 0.08, pos: [w0.p[0], w0.p[1] + 0.95, gz + s * 1.32], rot: wq, mat: 'wood', tone: 'walnut', e: 0.1, mu: 0.25 });
  B.fixed({ kind: 'box', size: [0.5, 2.6, 3.14], round: 0.08, pos: [w0.p[0] - 4.95, w0.p[1] + 1.48, gz], rot: wq, mat: 'wood', tone: 'walnut', e: 0.1 });

  const hit = t2.at(t2.S[t2.marks.hit]);
  B.mark('loop', [t2.pts[t2.marks.loopIn][0], loopY + loopR, gz - 1.7]);
  return { A, t2, tiesA, tiesB, hit, deckY, gong: [gx, gy, gz] };
}
