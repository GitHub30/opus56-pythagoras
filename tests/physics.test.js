// 物理エンジンが、教科書の答えと合っているかを確かめる
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeSim, ball } from './helpers.js';

const g = 980.665;
const rotZ = (a) => [0, 0, Math.sin(a / 2), Math.cos(a / 2)];
const within = (value, theory, tol, what) =>
  assert.ok(Math.abs(value / theory - 1) <= tol, `${what}: 計算 ${value.toFixed(4)} / 理論 ${theory.toFixed(4)}(ずれ ${((value / theory - 1) * 100).toFixed(2)}%、許容 ${tol * 100}%)`);

const R = 0.8, r = 0.1, G = 1.1; // 球の半径、レールの半径、レールの間隔
const cosA = Math.sqrt(1 - ((G / 2) / (R + r)) ** 2), rho = R * cosA; // 転がりの実効半径
const rollFactor = 1 + 0.4 * (R / rho) ** 2; // 1 + I/(mρ²)

function rails(path, extra = {}) {
  const pts = (o) => path.flatMap((p) => [p[0], p[1], (p[2] ?? 0) + o]);
  const base = { r, mu: 0.8, crr: 0, e: 0, spin: 0, ...extra };
  return [{ id: 'l', pts: pts(-G / 2), ...base }, { id: 'r', pts: pts(G / 2), ...base }];
}
function slope(th, L = 200) {
  const h = (R + r) * cosA, x0 = 2, path = [];
  for (let i = 0; i <= 800; i++) { const s = (i * L) / 800; path.push([s * Math.cos(th), -s * Math.sin(th)]); }
  return { path, start: [x0 * Math.cos(th) + h * Math.sin(th), -x0 * Math.sin(th) + h * Math.cos(th), 0] };
}
const speed = (s, id = 'b') => { const v = s.byId.get(id).body.linvel(); return Math.hypot(v.x, v.y, v.z); };

test('2 本のレールの坂を転がる球の加速度は g·sinθ / (1 + I/mρ²)', async () => {
  const th = 0.2, k = slope(th);
  const s = await makeSim({ bodies: [ball('b', k.start)], wires: rails(k.path) }, { air: false });
  while (s.time < 0.2) s.step();
  const v0 = speed(s), t0 = s.time;
  while (s.time < 0.8) s.step();
  within((speed(s) - v0) / (s.time - t0), (g * Math.sin(th)) / rollFactor, 0.002, '加速度');
});

test('平らな坂を転がる球の加速度は (5/7)·g·sinθ', async () => {
  const th = 0.15;
  const s = await makeSim({ bodies: [
    { id: 'f', type: 'fixed', rot: rotZ(-th), colliders: [{ shape: 'box', size: [300, 2, 20], mu: 0.6, e: 0 }] },
    ball('b', [-50 * Math.cos(th) + 1.8 * Math.sin(th), 50 * Math.sin(th) + 1.8 * Math.cos(th), 0]),
  ] }, { air: false });
  while (s.time < 0.2) s.step();
  const v0 = speed(s), t0 = s.time;
  while (s.time < 0.8) s.step();
  within((speed(s) - v0) / (s.time - t0), (5 / 7) * g * Math.sin(th), 0.006, '加速度');
});

function loopTrack() {
  const rad = 6, path = [];
  for (let i = 0; i < 300; i++) { const t = i / 300; path.push([-50 + t * 50, 40 * (1 - t) ** 2, 0]); }
  for (let i = 0; i <= 600; i++) { const a = (i / 600) * 2 * Math.PI; path.push([rad * Math.sin(a), rad - rad * Math.cos(a), (3 * a) / (2 * Math.PI)]); }
  for (let i = 1; i < 400; i++) path.push([i * 0.25, 0, 3]);
  return path;
}
test('摩擦のない理想のレールなら、宙返りの前後でエネルギーが保たれる', async () => {
  const s = await makeSim({ bodies: [ball('b', [-49, 40.2, 0])], wires: rails(loopTrack()) }, { air: false });
  while (s.time < 0.1) s.step();
  const E0 = s.energy().total;
  let top = 0;
  while (s.time < 1.3) { s.step(); const p = s.byId.get('b').body.translation(); if (Math.abs(p.x) < 6.5) top = Math.max(top, p.y); }
  assert.ok(top > 11, `宙返りの頂点に達していない(${top.toFixed(1)}cm)`);
  assert.ok(s.byId.get('b').body.translation().x > 20, '宙返りを抜けていない');
  within(s.energy().total, E0, 0.02, 'エネルギー');
});

test('重力を変えると、軌道は同じまま時間だけ √(g0/g) 倍になる(相似則)', async () => {
  const at = async (gravity) => {
    const s = await makeSim({ gravity, dt: 0.001 * Math.sqrt(g / gravity), contactHz: 120 * Math.sqrt(gravity / g), bodies: [ball('b', [-49, 40.2, 0])], wires: rails(loopTrack()) });
    for (let i = 0; i < 1200; i++) s.step();
    const p = s.byId.get('b').body.translation(), t = s.time;
    return { p, t };
  };
  const earth = await at(g), moon = await at(g / 6);
  within(moon.t, earth.t * Math.sqrt(6), 1e-9, '時間');
  assert.ok(Math.hypot(moon.p.x - earth.p.x, moon.p.y - earth.p.y, moon.p.z - earth.p.z) < 0.05, '同じ場所に着いていない');
});

for (const e of [0.5, 0.8, 0.9]) {
  test(`反発係数 ${e} の球が跳ね返る高さは e² 倍`, async () => {
    const s = await makeSim({ bodies: [
      { id: 'f', type: 'fixed', colliders: [{ shape: 'box', size: [20, 2, 20], mu: 0.4, e, eMax: true }] },
      ball('b', [0, 21.8, 0]),
    ] }, { air: false });
    const b = s.byId.get('b').body;
    let prev = -1, peak = 0;
    while (s.time < 1.2 && !peak) { s.step(); const v = b.linvel().y; if (prev > 0 && v <= 0) peak = b.translation().y - 1.8; prev = v; }
    within(peak / 20, e * e, 0.025, '高さの比');
  });
}

test('落下する球は空気抵抗つきの厳密解 v = v∞·tanh(gt/v∞) に従う', async () => {
  const s = await makeSim({ bodies: [ball('b', [0, 0, 0], 1, 0.015)] }); // 発泡スチロールの球
  const terminal = Math.sqrt((2 * 0.015 * (4 / 3) * g) / (0.0012 * 0.47));
  while (s.time < 0.9999) s.step();
  within(speed(s), terminal * Math.tanh((g * s.time) / terminal), 0.002, '速さ');
});

test('滑車でつないだ 2 つの重りの加速度は g·(m1−m2)/(m1+m2)', async () => {
  const box = (id, x, density) => ({ id, type: 'dynamic', canSleep: false, pos: [x, 0, 0], colliders: [{ shape: 'box', size: [2, 2, 2], density }] });
  const s = await makeSim({
    bodies: [box('a', -3, 1.3), box('b', 3, 1)],
    ropes: [{ id: 'r', a: { body: 'a', at: [0, 1, 0] }, b: { body: 'b', at: [0, 1, 0] }, via: [[-3, 60, 0], [3, 60, 0]] }],
  });
  while (s.time < 0.1) s.step();
  const v0 = s.byId.get('b').body.linvel().y, t0 = s.time;
  while (s.time < 0.6) s.step();
  within((s.byId.get('b').body.linvel().y - v0) / (s.time - t0), (g * 0.3) / 2.3, 0.01, '加速度');
});

test('渦電流ブレーキ区間の終端速度は g·sinθ / (λ(1 + I/mρ²))', async () => {
  const th = 0.2, k = slope(th), rate = 12;
  const s = await makeSim({ bodies: [{ ...ball('b', k.start), eddy: 1 }], wires: rails(k.path), fields: [{ rate, lo: [-50, -90, -9], hi: [300, 50, 9] }] }, { air: false });
  while (s.time < 1) s.step();
  within(speed(s), (g * Math.sin(th)) / (rate * rollFactor), 0.01, '終端速度');
});

test('ゆりかごは 1 個ぶつけると反対側の 1 個だけが飛び出す', async () => {
  const L = 12, rad = 1, gap = 0.003, th = 0.6, bodies = [{ id: 'f', type: 'fixed', colliders: [] }], joints = [], pivots = [];
  for (let i = 0; i < 5; i++) {
    const x = i * (2 * rad + gap), a = i === 0 ? -th : 0;
    pivots.push([x, 0]);
    bodies.push({ id: `c${i}`, type: 'dynamic', canSleep: false, pos: [x + L * Math.sin(a), -L * Math.cos(a), 0], rot: rotZ(a), colliders: [{ shape: 'ball', r: rad, density: 7.85, mu: 0.05, e: 0.9, groups: (2 << 16) | 1 }] });
    joints.push({ type: 'revolute', a: 'f', b: `c${i}`, anchorA: [x, 0, 0], anchorB: [0, L, 0], axis: [0, 0, 1] });
  }
  const s = await makeSim({ bodies, joints, cradles: [{ balls: [0, 1, 2, 3, 4].map((i) => `c${i}`), pivots, L, r: rad, e: 0.99 }] });
  const angle = (i) => { const q = s.byId.get(`c${i}`).body.rotation(); return 2 * Math.atan2(q.z, q.w); };
  const max = [0, 0, 0, 0, 0];
  while (s.time < 0.55) { s.step(); for (let i = 0; i < 5; i++) max[i] = Math.max(max[i], angle(i)); }
  assert.ok(max[4] > 0.9 * th, `反対の端の振れ角 ${max[4].toFixed(3)}(最初 ${th})`);
  for (const i of [1, 2, 3]) assert.ok(max[i] < 0.12 * th, `${i} 番目も動いてしまった(${max[i].toFixed(3)})`);
});

test('ドミノは端まで倒れ、波の速さは √(gh) の程度になる', async () => {
  const n = 40, gap = 2.1, H = 4.8, bodies = [{ id: 'f', type: 'fixed', colliders: [{ shape: 'box', size: [400, 2, 40], pos: [100, -1, 0], mu: 0.5, e: 0.1 }] }];
  for (let i = 0; i < n; i++) bodies.push({ id: `d${i}`, type: 'dynamic', pos: [i * gap, H / 2, 0], asleep: i > 0, colliders: [{ shape: 'box', size: [0.75, H, 2.4], density: 0.7, mu: 0.35, e: 0.15 }] });
  const s = await makeSim({ bodies });
  s.byId.get('d0').body.applyImpulseAtPoint({ x: 150, y: 0, z: 0 }, { x: 0, y: 4.5, z: 0 }, true);
  const t = new Array(n).fill(0);
  while (s.time < 1.7) { s.step(); for (let i = 0; i < n; i++) if (!t[i] && Math.abs(s.byId.get(`d${i}`).body.rotation().z) > 0.12) t[i] = s.time; }
  assert.equal(t.filter(Boolean).length, n, '途中で止まった');
  const v = ((n - 1 - 15) * gap) / (t[n - 1] - t[15]), unit = Math.sqrt(g * H);
  assert.ok(v > 0.9 * unit && v < 1.7 * unit, `波の速さ ${v.toFixed(0)}cm/s, √(gh) = ${unit.toFixed(0)}cm/s`);
});

test('同じ条件で走らせると、最後の 1 ビットまで同じ結果になる', async () => {
  const run = async () => {
    const s = await makeSim({ bodies: [{ id: 'f', type: 'fixed', colliders: [{ shape: 'box', size: [90, 2, 40], pos: [0, -21, 0], mu: 0.5, e: 0.4 }] }, ball('b', [-49, 40.2, 0]), ball('c', [30, -19.2, 3])], wires: rails(loopTrack()) });
    for (let i = 0; i < 2000; i++) s.step();
    return s.bodies.flatMap((x) => [...Object.values(x.body.translation()), ...Object.values(x.body.rotation())]);
  };
  assert.deepEqual(await run(), await run());
});
