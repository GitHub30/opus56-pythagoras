// 第 2 場面: 階段を駆け降りて机を一周するドミノ
import { V, Q, rad, rng } from './vec.js';

/** 平面上の道筋。直線と円弧をつないで等間隔に点を取り出す */
export class PlanPath {
  constructor(x, z, yaw) { this.x = x; this.z = z; this.yaw = yaw; this.s = 0; this.pts = [[x, z, yaw, 0]]; }
  #adv(h, dyaw) {
    this.yaw += dyaw / 2; this.x += Math.cos(this.yaw) * h; this.z += Math.sin(this.yaw) * h; this.yaw += dyaw / 2;
    this.s += h; this.pts.push([this.x, this.z, this.yaw, this.s]);
  }
  line(len) { const n = Math.ceil(len / 0.05); for (let i = 0; i < n; i++) this.#adv(len / n, 0); return this; }
  turn(angle, radius) { const L = Math.abs(angle) * radius, n = Math.ceil(L / 0.05); for (let i = 0; i < n; i++) this.#adv(L / n, angle / n); return this; }
  at(s) {
    const n = this.pts.length; let lo = 0, hi = n - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (this.pts[m][3] <= s) lo = m; else hi = m; }
    const a = this.pts[lo], b = this.pts[hi], t = Math.min(1, Math.max(0, (s - a[3]) / (b[3] - a[3] || 1)));
    return { x: a[0] + (b[0] - a[0]) * t, z: a[1] + (b[1] - a[1]) * t, yaw: a[2] + (b[2] - a[2]) * t };
  }
}

export const DOMINO = [0.78, 4.8, 2.4]; // 厚み・高さ・幅

export function domino(B, id, { x, y, z, yaw, size = DOMINO, look, density = 0.68, ...rest }) {
  return B.body(id, {
    pos: [x, y + size[1] / 2 + 0.0005, z], rot: Q.axis([0, 1, 0], -yaw), asleep: true, freeze: true,
    parts: [{ kind: 'box', size, round: Math.min(0.09, size[0] * 0.12), mat: 'wood', density, mu: 0.32, e: 0.12, sound: size[1] > 5 ? 'block' : 'domino', ...look }], ...rest,
  });
}

export function stage2(B, s1) {
  const rand = rng(2718);
  const [hx, , hz] = s1.hit.c;
  const top = s1.deckY;
  const list = [];

  // --- 最初の 1 枚は重め。鋼球の勢いをほとんど受け取って倒れる ---
  const big = [1.15, 7.0, 3.4];
  const x0 = hx + 0.8 + big[0] / 2 + 0.05;
  domino(B, 'dom0', { x: x0, y: top, z: hz, yaw: 0, size: big, look: { tone: 'paint', hue: 0 } });
  list.push('dom0');
  B.mark('firstDomino', [x0, top + 4, hz]);

  // --- 台の上で 90 度曲がり、手前へ向かって階段を降りる ---
  const P = new PlanPath(x0 + 3.1, hz, 0).line(0.6).turn(Math.PI / 2, 5.4).line(1.6);
  const deck = [];
  for (let s = 0; s <= P.s + 0.01; s += 2.15) deck.push(P.at(s));
  const last = deck[deck.length - 1];
  const steps = 8, rise = top / steps, tread = 2.7;
  const stairX = last.x, stairZ0 = last.z + 1.35; // 台の手前の縁
  const N = [];
  deck.forEach((d) => N.push({ ...d, y: top }));
  for (let i = 1; i < steps; i++) N.push({ x: stairX, y: top - rise * i, z: stairZ0 + tread * (i - 0.5), yaw: Math.PI / 2 });

  // --- 机の上: 左へ波を描いて進み、折り返して手前を右へ横切る ---
  const zb = stairZ0 + tread * (steps - 1);
  const G = new PlanPath(stairX, zb + 1.2, Math.PI / 2).line(0.8).turn(Math.PI / 2, 6.0);
  G.line(6);
  for (const [a, r] of [[rad(38), 11], [rad(-76), 11], [rad(76), 11], [rad(-76), 11], [rad(38), 11]]) G.turn(a, r);
  const zl = G.z, back = 31;
  G.line(3).turn(-Math.PI, (back - zl) / 2);
  // 手前を右へ走り、机の中ほどへ寄ってから「成長するドミノ」へつなぐ
  G.line(19 - G.x).turn(rad(-42), 15);
  const zEnd = 6.5, drop = 15 * (1 - Math.cos(rad(42)));
  G.line((G.z - zEnd - drop) / Math.sin(rad(42))).turn(rad(42), 15).line(1);
  const sp = 2.2, n = Math.round(G.s / sp);
  for (let i = 0; i <= n; i++) { const p = G.at((i * G.s) / n); N.push({ ...p, y: 0 }); }

  N.forEach((d, i) => {
    const j = (k) => (rand() - 0.5) * k; // 手で並べたようなわずかなずれ
    const id = `dom${i + 1}`;
    domino(B, id, { x: d.x + j(0.05), y: d.y, z: d.z + j(0.05), yaw: d.yaw + j(0.03), look: { tone: 'paint', hue: (i + 1) / N.length } });
    list.push(id);
  });

  // --- 台と階段(樹種の違う角材を高さ順に並べる) ---
  const x1 = x0 - 1.2, dz0 = hz - 3.2, dz1 = stairZ0;
  B.fixed({ kind: 'box', size: [stairX + 3.2 - x1, top, dz1 - dz0], round: 0.16, pos: [(x1 + stairX + 3.2) / 2, top / 2, (dz0 + dz1) / 2], mat: 'wood', tone: 'oak', grain: 'y', id: 'deck' });
  for (let i = 1; i < steps; i++) {
    const h = top - rise * i;
    B.fixed({ kind: 'box', size: [6.4, h, tread - 0.03], round: 0.12, pos: [stairX, h / 2, stairZ0 + tread * (i - 0.5)], mat: 'wood', tone: ['walnut', 'cherry', 'oak', 'beech', 'maple', 'ash', 'birch'][i - 1], grain: 'y' });
  }
  B.mark('stairs', [stairX, top / 2, (stairZ0 + zb) / 2]);
  B.mark('uturn', [G.at(0).x - 60, 2, (zl + back) / 2]);
  const e = G.at(G.s);
  return { list, end: { x: e.x, z: e.z }, stairX, zb, count: list.length };
}
