// 描画用の立体が閉じていて、表裏と大きさが正しいこと
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Writer } from '../src/render/geometry.js';

function check(name, build, theory, tol = 0.01) {
  test(`${name}: 体積が理論値と合い、裏返った面がない`, () => {
    const w = new Writer(64); // 容量の拡張も一緒に試す
    w.begin({ rot: [0.1, 0.2, 0.3, Math.sqrt(1 - 0.14)], pos: [3, -2, 5] });
    build(w);
    const { P, N, idx: I } = w;
    let vol = 0, flipped = 0;
    for (let i = 0; i < I.length; i += 3) {
      const [a, b, c] = [I[i] * 3, I[i + 1] * 3, I[i + 2] * 3], A = [P[a] - 3, P[a + 1] + 2, P[a + 2] - 5], B = [P[b] - 3, P[b + 1] + 2, P[b + 2] - 5], C = [P[c] - 3, P[c + 1] + 2, P[c + 2] - 5];
      vol += (A[0] * (B[1] * C[2] - B[2] * C[1]) - A[1] * (B[0] * C[2] - B[2] * C[0]) + A[2] * (B[0] * C[1] - B[1] * C[0])) / 6;
      const u = [B[0] - A[0], B[1] - A[1], B[2] - A[2]], v = [C[0] - A[0], C[1] - A[1], C[2] - A[2]], x = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
      if (Math.hypot(...x) > 1e-6 && x[0] * (N[a] + N[b] + N[c]) + x[1] * (N[a + 1] + N[b + 1] + N[c + 1]) + x[2] * (N[a + 2] + N[b + 2] + N[c + 2]) <= 0) flipped++;
    }
    assert.equal(flipped, 0, '裏返った面がある');
    assert.ok(Math.abs(vol / theory - 1) < tol, `体積 ${vol.toFixed(3)} / 理論 ${theory.toFixed(3)}`);
    // 展開図: 詰めたあと、どの頂点も自分の区画の中にある
    w.pack(1024, 2);
    for (let i = 0; i < w.n; i++) { const r = w.rects[w.C[i]]; assert.ok(w.LM[i * 2] >= r.x && w.LM[i * 2] <= r.x + r.w && w.LM[i * 2 + 1] >= r.y && w.LM[i * 2 + 1] <= r.y + r.h); }
  });
}
const helix = [], bowl = [];
for (let i = 0; i <= 200; i++) { const a = (i / 200) * 6; helix.push(5 * Math.cos(a), a, 5 * Math.sin(a)); }
for (let i = 0; i <= 40; i++) { const p = 2 + (8 * i) / 40; bowl.push(p, -10 / p); }
check('角材', (w) => w.box([2, 3, 4], 0.05), 24);
check('円柱', (w) => w.cyl(2, 3), Math.PI * 12);
check('ろくろ', (w) => w.lathe([0, 0, 2, 0, 2, 1, 1, 3, 0, 3], 96), Math.PI * 4 + ((Math.PI * 2) / 3) * 7);
check('針金', (w) => w.tube(helix, 0.2, { segs: 24 }), Math.PI * 0.04 * Math.hypot(30, 6), 0.02);
check('V 溝の角材', (w) => w.extrude([-1.5, -1.5, 1.5, -1.5, 1.5, 0.68, 0.95, 0.68, 0, 0, -0.95, 0.68, -1.5, 0.68], 10, 0.05), (3 * 2.18 - 0.95 * 0.68) * 10);
check('球', (w) => w.ball(1.5), (4 / 3) * Math.PI * 3.375);
check('漏斗', (w) => w.shell(bowl, 0.06, 96), 0.12 * 2 * Math.PI * 52.6, 0.02);

test('展開図の区画どうしが重ならない', () => {
  const w = new Writer(); w.begin({});
  for (let i = 0; i < 60; i++) w.box([1 + (i % 7), 0.3 + (i % 5), 2 + (i % 3) * 4], 0.05);
  const { width, height } = w.pack(512, 2), used = new Uint8Array(width * height);
  for (const r of w.rects) for (let y = r.y - 1; y < r.y + r.h + 1; y++) for (let x = r.x - 1; x < r.x + r.w + 1; x++) { assert.equal(used[y * width + x], 0); used[y * width + x] = 1; }
});
