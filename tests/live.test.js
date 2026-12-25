// 触って遊ぶモード: 落とす・つまむ・つつく・うごかす・並べ直すが、どれも壊れずに働くことを確かめる
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import zlib from 'node:zlib';
import RAPIER from '@dimforge/rapier3d-simd-compat';
import { Live } from '../src/live/live.js';
import { KINDS, HEAD, STRIDE, MAX, AT } from '../src/live/kinds.js';
import { Tape } from '../src/tape/tape.js';
import { voicesOf } from '../src/app/sound.js';
import { Director, overview } from '../src/app/director.js';
import { ROOM } from '../src/machine/dress.js';

const file = (n) => fs.readFileSync(new URL(`../public/assets/${n}`, import.meta.url)), raw = file('world.json').toString(), b = zlib.gunzipSync(file('motion.bin')), tape = new Tape(b.buffer.slice(b.byteOffset, b.byteOffset + b.length));
await RAPIER.init();
const world = JSON.parse(raw), fresh = () => new Live(RAPIER, JSON.parse(raw), tape), D = (id) => world.bodies.find((x) => x.id === id).pos, M = world.marks;
/** 目 o から点 a を指す光線。1 画素の大きさは、スマホの縦画面で机の全体を見ているとき相当 */
const look = (a, o = [-120, 150, 0]) => { const d = a.map((x, i) => x - o[i]), l = Math.hypot(...d); return [o, d.map((x) => x / l), 0.001]; }, above = (x, z) => look([x, 0, z], [x, 90, z]);
const run = (L, sec, until = () => false) => { for (let t = 0; t < sec * 1000 && !until(); t += 16) L.advance(16, 1e9); }, lit = (L) => L.sim.lamp.lit, up = (L, id) => { const q = L.sim.byId.get(id).body.rotation(); return 1 - 2 * (q.x * q.x + q.z * q.z); };
const shape = (L) => { const out = L.write(new Float32Array(L.size())); return { head: out.slice(0, HEAD), parts: out.slice(HEAD, HEAD + L.n * STRIDE), balls: out.slice(HEAD + L.n * STRIDE) }; };
const apart = (a, c) => { let m = 0; for (let i = 0; i < a.length; i += STRIDE) m = Math.max(m, Math.hypot(a[i] - c[i], a[i + 1] - c[i + 1], a[i + 2] - c[i + 2])); return m; };

test('触るまでは、何も動かない', () => {
  const L = fresh(), a = shape(L).parts; run(L, 3); const s = shape(L); assert.ok(apart(a, s.parts) < 1e-4, `ずれ ${apart(a, s.parts)}cm`); assert.equal(s.head[AT.resting], 1); assert.equal(s.head[AT.leading], 0); assert.equal(L.take().length, 0);
});

test('「うごかす」だけなら本編と同じ動きをして、同じ時刻に明かりがともる', () => {
  const L = fresh(); assert.ok(L.start()); let worst = 0; const p = [0, 0, 0];
  for (let k = 0; k < 25; k++) { run(L, 1); const s = shape(L).parts, T = L.parts[0].free ? null : L.sim.tau * 1000; if (T === null || T > tape.ms) break; L.machine.forEach((r, i) => { if (!r.track || r.def.type !== 'dynamic') return; tape.position(r.track, T, p); worst = Math.max(worst, Math.hypot(p[0] - s[i * STRIDE], p[1] - s[i * STRIDE + 1], p[2] - s[i * STRIDE + 2])); }); }
  assert.ok(worst < 0.02, `本編とのずれ ${worst.toFixed(3)}cm`); assert.ok(lit(L)); assert.ok(Math.abs(L.litAt - tape.meta.lit * 1000) < 40, `ともった時刻 ${L.litAt} / 本編 ${tape.meta.lit * 1000}`);
});

test('途中の札に球を落とすと、そこから先の連鎖が動いて明かりがともる', () => {
  for (const [id, kind] of [['dom60', 0], ['dom100', 2]]) { const L = fresh(), p = D(id); L.tap(...look([p[0], p[1] + 1, p[2]]), kind, 14); run(L, 24, () => lit(L)); assert.ok(lit(L), `${id} に ${KINDS[kind].id} を落としても、明かりがともらない`); }
});

test('皿に鋼球を落とせば電気が通り、ガラス玉では通らない', () => {
  for (const [kind, want] of [[0, true], [1, false]]) { const L = fresh(); L.tap(...above(M.bowl[0], M.bowl[2]), kind, 14); run(L, 4, () => lit(L)); assert.equal(lit(L), want, KINDS[kind].id); }
});

test('どの球も、どこへ落としても、床より下や部屋の外へは行かない', () => {
  const spots = [[-30, 30], [40, -10], [112, 38], [-150, 100], [30, 90], [-90, -128], [-187, -30], [M.funnel[0] + 3, M.funnel[2]], [M.wheel[0], M.wheel[2]]], L = fresh();
  for (let i = 0; i < spots.length * 2; i++) { const [x, z] = spots[i % spots.length]; L.tap([x, 95, z], [0, -1, 0], 0.001, (i * 2 + (i >= spots.length ? 1 : 0)) % 5, 14); run(L, 0.3); }
  run(L, 5); for (const u of L.balls) { const p = u.body.translation(), r = KINDS[u.kind].r; assert.ok(p.y > ROOM.y0 + r * 0.9 && p.x > ROOM.x0 - 4 && p.x < ROOM.x1 && p.z > ROOM.z0 && p.z < ROOM.z1, `${KINDS[u.kind].id} が (${p.x.toFixed(1)}, ${p.y.toFixed(1)}, ${p.z.toFixed(1)}) にある`); }
});

test('置いた球は、やがて止まる', () => {
  const L = fresh(); for (let k = 0; k < 5; k++) L.tap(...above(-40 + k * 7, 14 + k * 3), k, 10); run(L, 40, () => L.resting); assert.ok(L.resting, 'いつまでも静まらない');
  for (const u of L.balls) { const y = u.body.translation().y; assert.ok(Math.abs(y - KINDS[u.kind].r) < 0.05 || y < -70, `${KINDS[u.kind].id} の高さ ${y.toFixed(3)}`); }
});

test('札をつまんで運び、立てたまま置ける。となりの札は倒れない', () => {
  const L = fresh(), p = D('dom70'), to = [p[0] - 12, 0, p[2] - 11]; assert.equal(L.pinch(...look([p[0], p[1], p[2]]), 14), 'part'); const from = [p[0], 0, p[2]];
  for (let i = 1; i <= 20; i++) { L.move(...look(from.map((x, c) => x + ((to[c] - x) * i) / 20))); run(L, 0.06); } run(L, 1.2); L.release(); run(L, 2.5);
  const q = L.sim.byId.get('dom70').body.translation(); assert.ok(Math.hypot(q.x - to[0], q.z - to[2]) < 1.5, `置いた所 (${q.x.toFixed(1)}, ${q.z.toFixed(1)}) / ねらい (${to[0].toFixed(1)}, ${to[2].toFixed(1)})`); for (const id of ['dom69', 'dom70', 'dom71']) assert.ok(up(L, id) > 0.99, `${id} が倒れた`);
});

test('手に持った球は、離すまで落ちず、やめれば消える', () => {
  const L = fresh(); assert.equal(L.hold(...above(-20, 18), 0, 12), 'new'); run(L, 1.5); const y = L.balls[0].body.translation().y; assert.ok(y > 9, `高さ ${y.toFixed(1)}`); assert.equal(shape(L).head[AT.hand], 2);
  L.move(...above(-14, 20)); run(L, 0.8); const p = L.balls[0].body.translation(); assert.ok(Math.hypot(p.x + 14, p.z - 20) < 0.6, `(${p.x.toFixed(1)}, ${p.z.toFixed(1)})`); L.release(); run(L, 1.5); assert.ok(L.balls[0].body.translation().y < 2);
  L.hold(...above(-20, 18), 1, 12); L.cancel(); run(L, 0.6); assert.equal(L.balls.length, 1);
});

test('鉄琴・ベル・銅鑼は、指でたたくと鳴る。立っている札は、つつくと倒れて連鎖が始まる', () => {
  const L = fresh(), bars = world.bodies[0].colliders.filter((c) => c.sound === 'bar'), bell = world.bodies[0].colliders.find((c) => c.sound === 'bell'), sa = (p) => { L.poke(...look(p, [p[0], p[1] + 60, p[2] + 30])); return L.take()[0]; };
  bars.forEach((c) => { const e = sa(c.pos); assert.equal(e.sa, 'bar'); assert.equal(voicesOf(e)[0].v, `bar${c.note}`); }); assert.equal(sa(bell.pos).sa, 'bell'); L.poke(...look(D('gong'))); assert.equal(L.take()[0].sa, 'gong');
  L.reset(false); const p = D('dom30'), q = D('dom31'); L.poke(...look([p[0], p[1] + 2, p[2]], [2 * p[0] - q[0] + (p[0] - q[0]) * 20, 30, 2 * p[2] - q[2] + (p[2] - q[2]) * 20])); run(L, 3); assert.ok(up(L, 'dom30') < 0.9 && up(L, 'dom45') < 0.9, '連鎖が始まらない');
});

test('並べ直すと、球が片づき、すべての部品が元の場所に戻る', () => {
  const L = fresh(), a = shape(L).parts; for (const id of ['dom40', 'dom90', 'grow2']) L.tap(...look(D(id)), 0, 14); L.start(); run(L, 7); assert.ok(apart(a, shape(L).parts) > 3); L.reset(true); run(L, 1.5);
  const s = shape(L); assert.ok(apart(a, s.parts) < 1e-3, `ずれ ${apart(a, s.parts)}cm`); assert.equal(L.balls.length, 0); assert.equal(s.head[AT.resting], 1); assert.equal(s.head[AT.lit], 0); L.start(); run(L, 26, () => lit(L)); assert.ok(lit(L), '並べ直したあと、完走しない');
});

test('でたらめに触りつづけても、壊れた値にならず、球の数も増えすぎない', () => {
  let seed = 20250; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647, L = fresh(), any = () => { const p = rnd() < 0.6 ? L.machine[Math.floor(rnd() * L.n)].def.pos : [-110 + rnd() * 220, 0, -40 + rnd() * 85]; return look([p[0] + rnd() * 2, p[1], p[2]], [-120 + rnd() * 240, 90, 120]); }, k = () => Math.floor(rnd() * 5);
  const acts = [() => L.tap(...any(), k(), 14), () => L.tap(...any(), k(), 14), () => L.tap(...any(), k(), 14), () => L.poke(...any()), () => L.pinch(...any(), 14), () => L.hold(...any(), k(), 14), () => L.move(...any()), () => L.move(...any()), () => L.release(), () => L.cancel(), () => L.start(), () => { if (rnd() < 0.15) L.reset(rnd() < 0.5); }];
  for (let i = 0; i < 700; i++) { if (rnd() < 0.2) acts[Math.floor(rnd() * acts.length)](); L.advance(rnd() < 0.06 ? 0 : 16, 1e9, 16); const s = shape(L); for (const x of [s.head, s.parts, s.balls]) assert.ok(x.every(Number.isFinite), `${i} コマめに壊れた値`); assert.ok(L.balls.length <= MAX); for (const e of L.take()) for (const o of voicesOf(e)) assert.ok(o.g > 0 && o.g < 2.5 && o.v, JSON.stringify(e)); }
});

test('足した球がぶつかった音には、どれも鳴らし方がある', () => {
  const W = new Set([...world.bodies.flatMap((x) => (x.colliders ?? []).map((c) => c.sound ?? x.sound)), 'ceramic', 'book', 'felt', 'pane', 'floor', 'wall', 'rug', 'rail', 'funnel', 'copper'].filter(Boolean));
  for (const { sound } of KINDS) for (const other of W) assert.ok(voicesOf({ sa: sound, sb: other, j: 900, nb: 3 }).length, `${sound} と ${other} が当たっても鳴らない`);
});

test('全体の眺めは、どの縦横比でも部屋の中にあり、おもなしかけが画面に入る', () => {
  const sub = (a, c) => a.map((x, i) => x - c[i]), dot = (a, c) => a[0] * c[0] + a[1] * c[1] + a[2] * c[2], norm = (a) => a.map((x) => x / Math.hypot(...a)), ids = ['dom0', 'dom60', 'dom100', 'grow4', 'red', 'bucket', 'marble0'];
  for (let aspect = 0.42; aspect < 2.6; aspect += 0.04) {
    const c = overview(aspect), e = Director.eye(c), f = norm(sub(c.at, e)), r = norm([-f[2], 0, f[0]]), u = [r[1] * f[2] - r[2] * f[1], r[2] * f[0] - r[0] * f[2], r[0] * f[1] - r[1] * f[0]], k = Math.tan((c.fov * Math.PI) / 360), where = `縦横比 ${aspect.toFixed(2)}`;
    assert.ok(e[0] > ROOM.x0 + 10 && e[0] < ROOM.x1 - 10 && e[1] > 40 && e[1] < ROOM.y1 - 10 && e[2] > ROOM.z0 + 10 && e[2] < ROOM.z1 - 10, `${where}: 部屋の外 ${e.map((x) => x.toFixed(0))}`); assert.ok(c.fov < 62, `${where}: 画角 ${c.fov}`);
    for (const id of ids) { const q = sub(D(id), e), z = dot(q, f), x = dot(q, r) / (z * k * aspect), y = dot(q, u) / (z * k); assert.ok(z > 5 && Math.abs(x) < 1 && Math.abs(y) < 1.02, `${where}: ${id} が (${x.toFixed(2)}, ${y.toFixed(2)})`); }
  }
});
