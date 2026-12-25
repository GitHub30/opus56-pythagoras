// 第 9 場面: 鋼球が銅の皿の切れ目を橋渡しして回路が閉じ、電球が灯り、巻物がほどける
import { V, Q, rad } from './vec.js';

export function bowlProfile(R = 5.2, rim = 3.5, y0 = 0.55) {
  const pts = [];
  for (let i = 0; i <= 40; i++) { const p = (rim * i) / 40; pts.push(p, y0 + R - Math.sqrt(R * R - p * p)); }
  return pts;
}

export function stage9(B, at, s7) {
  const [x, , z] = at;
  const profile = bowlProfile();
  B.revolves.push({ id: 'bowl', x, z, r: 0.06, profile, mu: 0.3, e: 0.22, crr: 0.03, spin: 0.01, sound: 'copper' });
  B.look({ kind: 'bowl', profile, r: 0.06, gap: 0.3, pos: [x, 0, z], mat: 'copper', id: 'bowl' });
  B.mark('bowl', [x, 1, z]);
  const lamp = { ball: 'ballB', x, z, y: 2.6, half: 0.13 };
  const scroll = { x: s7.scrollX, y: s7.scrollY, z: s7.scrollZ, w: 10.5, len: 18.5, core: 0.55, paper: 0.022, mCore: 14, mPaper: 2.2 };
  B.mark('scroll', [scroll.x, scroll.y - scroll.len / 2, scroll.z]);
  return { lamp, scroll };
}
