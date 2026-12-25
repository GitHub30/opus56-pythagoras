// 9 つの場面を 1 台の装置に組み上げる(設計時に Node で実行し、結果を world.json に書き出す)
import RAPIER from '@dimforge/rapier3d-deterministic-compat';
import { Sim } from '../physics/sim.js';
import { Builder } from './builder.js';
import { stage1 } from './stage1.js';
import { stage2 } from './stage2.js';
import { stage3 } from './stage3.js';
import { stage4, LAND_Y } from './stage4.js';
import { stage5 } from './stage5.js';
import { stage7 } from './stage7.js';
import { stage8, placeBars, solveBars } from './stage8.js';
import { stage9 } from './stage9.js';

export const DESK = { w: 232, d: 82, h: 3.6 };

/** land: 赤い球の着地点, bars: 音板の配置, bowl: 皿の位置(いずれも走らせて求めた値) */
export function assemble({ land, bars, bowl, dress, tune } = {}) {
  const B = new Builder();
  B.fixed({ kind: 'box', size: [DESK.w, DESK.h, DESK.d], round: 0.35, pos: [0, -DESK.h / 2, 0], mat: 'desk', id: 'desk' });
  const o = { B };
  o.s1 = stage1(B);
  o.s2 = stage2(B, o.s1);
  o.s3 = stage3(B, o.s2);
  let extra = {};
  if (land) {
    o.s4 = stage4(B, o.s3, land);
    o.s5 = stage5(B, o.s4, land, tune);
    o.s7 = stage7(B, o.s5, tune);
    o.s8 = stage8(B, o.s7);
    o.s7.scrollX = o.s8.x + 17.5; o.s7.scrollY = o.s7.deck - 1.4; o.s7.scrollZ = o.s7.z + 7.4;
    if (bars) placeBars(B, o.s8.x, bars);
    if (bowl) { extra = stage9(B, bowl, o.s7); o.scroll = extra.scroll; o.s9ready = !!bars; }
  }
  if (dress) dress(B, o);
  o.world = B.finish(extra);
  return o;
}

export async function makeSim(world, opts) { await RAPIER.init(); return new Sim(RAPIER, world, opts); }

/** 全体を走らせながら、下流の部品の位置を決めていく */
export async function design({ log = () => {}, dress } = {}) {
  // 1. 打ち上げた赤い球の着地点
  let o = assemble();
  let s = await makeSim(o.world), prev = null, land = null;
  const red = s.byId.get('red').body;
  while (s.time < 16 && !land) {
    s.step(); const p = red.translation();
    if (prev && prev.y > LAND_Y && p.y <= LAND_Y) land = { x: p.x, z: p.z, funnelX: 66 };
    prev = { y: p.y };
  }
  if (!land) throw new Error('赤い球が塔に届かない');
  log(`着地点 x=${land.x.toFixed(2)} z=${land.z.toFixed(2)} t=${s.time.toFixed(2)}`);
  s.free();

  // 2. 鉄琴: 球が溝を出た瞬間の状態から音板を並べる。
  //    部品を足すと計算順がわずかに変わるので、状態が変わらなくなるまで繰り返す
  const capture = async (cfg) => {
    const o = assemble({ land, dress, ...cfg }), s = await makeSim(o.world), b = s.byId.get('ballB').body;
    let st = null;
    while (s.time < 40 && !st) {
      s.step(); const p = b.translation();
      if (p.y < 5) throw new Error('球が溝に入らない');
      // 縁から完全に離れて自由落下に入った所
      if (p.z > o.s8.exitZ && p.y < o.s8.exitY) { const v = b.linvel(), w = b.angvel(); st = { p: [p.x, p.y, p.z], v: [v.x, v.y, v.z], w: [w.x, w.y, w.z], t: s.time }; }
    }
    if (!st) throw new Error('球 B が溝を出ない');
    s.free();
    return { o, st };
  };
  let cfg = {}, before = null;
  for (let pass = 0; pass < 5; pass++) {
    const { o, st } = await capture(cfg);
    const d = before ? Math.hypot(...st.p.map((v, i) => v - before.p[i]), ...st.v.map((v, i) => v - before.v[i])) : Infinity;
    log(`音板の設計 ${pass + 1} 回目: 溝を出る時刻 ${st.t.toFixed(3)}s 速さ ${st.v[2].toFixed(2)}cm/s 差 ${d.toExponential(1)}`);
    if (d < 0.05) return { o, land, ...cfg };
    before = st;
    const r = await solveBars(makeSim, Builder, st, o.s8.x);
    cfg = { bars: r.bars, bowl: [r.last.p[0], 0, r.last.p[2] + 0.35] };
  }
  return { o: assemble({ land, dress, ...cfg }), land, ...cfg };
}
