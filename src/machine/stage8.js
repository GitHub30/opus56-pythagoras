// 第 8 場面: 鉄琴の階段。跳ねる鋼球が旋律を奏でる
import { V, Q, rad } from './vec.js';
import { groove } from './stage4.js';

/** 旋律(オリジナル)。I - ii - V7 - I の分散和音。最後の 1 音で解決する */
export const MELODY = ['E6', 'G6', 'C7', 'G6', 'F6', 'A6', 'D7', 'A6', 'G6', 'B6', 'D7', 'F7', 'E7'];
const SEMI = { C: -9, D: -7, E: -5, F: -4, G: -2, A: 0, B: 2 };
export const freq = (n) => 440 * 2 ** ((SEMI[n[0]] + (+n[1] - 4) * 12) / 12);

/** 両端自由の一様梁の基本振動 f = 1.0279 (t/L²) √(E/ρ) を長さ L について解く */
export const BAR = { t: 0.3, w: 1.62, E: 2.0e12, rho: 7.85 }; // 鋼(dyn/cm², g/cm³)
export const barLength = (f) => Math.sqrt((1.0279 * BAR.t * Math.sqrt(BAR.E / BAR.rho)) / f);

/** ベルと、球の速さを揃える渦電流ブレーキ */
export function stage8(B, s7) {
  const e = s7.end.c, x = e[0], z0 = e[2];
  const bellR = 2.1, bell = [x, e[1] + 0.75, z0 + 0.8 + bellR + 0.9];
  B.fixed({ kind: 'ball', r: bellR, pos: bell, mat: 'brass', visible: false, sound: 'bell', e: 0.3, mu: 0.2 });
  B.look({ kind: 'bell', r: bellR, pos: bell, mat: 'brass', id: 'bell' });
  B.mark('bell', bell);
  // 渦電流ブレーキ付きの溝。上流でどんな勢いがついていても、出口では同じ終端速度になる
  const yg = e[1] - 3.7, slope = rad(9), a = [x, yg, z0 - 2.4], b = [x, yg - 9.6 * Math.tan(slope), z0 + 7.2];
  groove(B, a, b, { w: 3.0, h: 1.1, tone: 'maple', id: 'tray', e: 0.05, mu: 0.35 });
  B.fixed({ kind: 'box', size: [3.0, 2.4, 0.4], round: 0.08, pos: [x, yg + 0.5, a[2] - 0.15], mat: 'wood', tone: 'walnut', e: 0.05 });
  for (const s of [-1, 1]) B.fixed({ kind: 'box', size: [0.3, 1.5, 7.8], round: 0.06, pos: [x + s * 1.3, yg + 0.75 - 1.1 * Math.tan(slope), z0 + 1.4], rot: Q.axis([1, 0, 0], slope), mat: 'wood', tone: 'walnut', e: 0.05, mu: 0.2 });
  // 外へ開いた受け板。ベルで跳ねた球が横へずれても、溝の底へ導く
  const fl = 2.9, fa = rad(42);
  for (const s of [-1, 1]) {
    const cx = s * (1.2 + (fl / 2) * Math.sin(fa) + 0.1), cy = yg + 1.42 + (fl / 2) * Math.cos(fa);
    const q = Q.mul(Q.axis([1, 0, 0], slope), Q.axis([0, 0, 1], -s * fa));
    B.fixed({ kind: 'box', size: [0.24, fl, 5.6], round: 0.06, pos: [x + cx, cy, z0 + 0.3], rot: q, mat: 'wood', tone: 'maple', grain: 'z', e: 0.05, mu: 0.12 });
  }
  B.fixed({ kind: 'box', size: [4.4, 1.0, 0.3], round: 0.08, pos: [x, yg + 1.72, a[2] - 0.12], mat: 'wood', tone: 'maple', grain: 'x', e: 0.05, mu: 0.15 });
  B.fields.push({ id: 'eddy', rate: 19, lo: [x - 1.6, b[1] - 0.5, a[2]], hi: [x + 1.6, yg + 1.9, b[2] + 0.2] });
  for (let i = 0; i < 8; i++) { // 溝の両脇に埋めたネオジム磁石
    const zz = a[2] + 1.5 + i * 1.05, yy = yg - (zz - a[2]) * Math.tan(slope);
    for (const s of [-1, 1]) B.look({ kind: 'cyl', r: 0.4, h: 0.3, pos: [x + s * 1.42, yy - 0.42, zz], rot: Q.axis([0, 0, 1], Math.PI / 2), mat: 'nickel' });
  }
  B.mark('eddy', [x, yg + 0.5, z0 + 1]);
  return { x, tray: b, exitZ: b[2], exitY: b[1] };
}

export function placeBars(B, x, bars, { visible = true } = {}) {
  bars.forEach((k, i) => {
    B.fixed({
      kind: 'box', size: [k.L, BAR.t, BAR.w], round: 0.05, pos: [x, k.y, k.z], rot: Q.axis([1, 0, 0], k.tilt),
      mat: 'steel', look: 'temper', step: i, tilt: k.tilt, note: i, sound: 'bar', e: k.e, eMax: true, mu: 0.25, id: `bar${i}`, visible,
    });
  });
}

/**
 * 音板の配置を弾道から逆算する。
 *   1. 直前までの音板だけで球を飛ばし、狙った時刻 t に球がいる場所へ次の音板を置く
 *   2. その音板の傾きを、次の 1 拍で pitch だけ前へ進む値になるまで詰める
 */
export async function solveBars(makeSim, Builder, ball0, x, { beat = 0.21, pitch = 2.25, e = 0.9, vHit = 108 } = {}) {
  const bars = [];
  const simulate = async (n) => {
    const B = new Builder();
    placeBars(B, x, bars.slice(0, n));
    B.ball('ballB', { pos: ball0.p, r: 0.8, mat: 'bronze', canSleep: false });
    const w = B.finish();
    const s = await makeSim(w), b = s.byId.get('ballB').body;
    b.setLinvel({ x: ball0.v[0], y: ball0.v[1], z: ball0.v[2] }, true);
    b.setAngvel({ x: ball0.w[0], y: ball0.w[1], z: ball0.w[2] }, true);
    return { s, b };
  };
  const state = (b) => { const p = b.translation(), v = b.linvel(); return { p: [p.x, p.y, p.z], v: [v.x, v.y, v.z] }; };
  // 最初の音板: 落下速度が vHit に達した所
  let { s, b } = await simulate(0);
  while (b.linvel().y > -vHit) s.step();
  let t = s.time;
  for (let k = 0; k < MELODY.length; k++) {
    const r = await simulate(k);
    while (r.s.time < t - 1e-9) r.s.step();
    const st = state(r.b); r.s.free();
    // 支えの硬さ(反発係数)を音板ごとに合わせ、跳ね上がる速さを一定に保つ
    const up = (979.76 * beat * e) / (1 + e);
    const bar = { L: barLength(freq(MELODY[k])), note: MELODY[k], e: Math.min(0.97, up / -st.v[1]), tilt: 0, t };
    const put = (tilt) => {
      bar.tilt = tilt;
      const n = [0, Math.cos(tilt), Math.sin(tilt)];
      const c = V.mad(st.p, n, -(0.8 + BAR.t / 2)); // 上面が球の真下でちょうど触れる
      bar.y = c[1]; bar.z = c[2];
    };
    bars.push(bar);
    const want = k === MELODY.length - 1 ? 15 : pitch / beat;
    const vz = async (tilt) => { put(tilt); const q = await simulate(k + 1); while (q.s.time < t + beat * 0.5) q.s.step(); const v = q.b.linvel().z; q.s.free(); return v; };
    let a0 = 0, f0 = (await vz(a0)) - want, a1 = f0 > 0 ? -0.02 : 0.02, f1 = (await vz(a1)) - want;
    for (let it = 0; it < 8 && Math.abs(f1) > 0.02; it++) { const a2 = a1 - (f1 * (a1 - a0)) / (f1 - f0 || 1e-9); a0 = a1; f0 = f1; a1 = Math.max(-0.12, Math.min(0.12, a2)); f1 = (await vz(a1)) - want; }
    t += beat;
  }
  // 最後の音板のあと、机の皿へ落ちるまで
  const f = await simulate(bars.length);
  let guard = 0;
  while ((f.b.translation().y > 3.2 || f.s.time < t) && guard++ < 6000) f.s.step();
  const last = state(f.b); last.t = f.s.time;
  return { bars, last };
}
