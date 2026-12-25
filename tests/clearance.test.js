// 見た目だけの部品(支柱・枠・小物)が、動く物の通り道をふさいでいないかを、記録済みの軌道で確かめる
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import zlib from 'node:zlib';
import * as THREE from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import { buildParts } from '../src/render/parts.js';
import { Tape } from '../src/tape/tape.js';

const at = (n) => new URL(`../public/assets/${n}`, import.meta.url);
const world = JSON.parse(fs.readFileSync(at('world.json'))), raw = zlib.gunzipSync(fs.readFileSync(at('motion.bin')));
const tape = new Tape(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));

// 部屋を除いた静止物を 1 つの網にし、三角形ごとに元の部品名を覚えておく
const only = { ...world, visuals: world.visuals.filter((v) => !v.room && v.body === undefined) };
const { stat } = buildParts(only), tri = [], names = [];
{
  let last = -1; const owner = new Uint16Array(stat.n); // 部品の境目を頂点の番号から求める
  const vis = only.visuals.filter((v) => v.kind !== 'bulb'); let k = 0;
  for (const [i, v] of vis.entries()) { const one = buildParts({ ...only, visuals: [v] }).stat.n; owner.fill(i, k, k + one); k += one; }
  assert.equal(k, stat.n);
  for (const [name, idx] of stat.groups) for (let i = 0; i < idx.length; i += 3) { tri.push(idx[i], idx[i + 1], idx[i + 2]); const v = vis[owner[idx[i]]]; names.push(`${v.id ?? v.kind}:${v.tone ?? v.mat}@${v.pos?.map((x) => x.toFixed(0)) ?? v.pts?.slice(0, 3).map((x) => x.toFixed(0))}`); last = name; }
  void last;
}
const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(stat.P.slice(0, stat.n * 3), 3)); g.setIndex(tri);
const bvh = new MeshBVH(g, { indirect: true, maxLeafTris: 8 });
const p = new THREE.Vector3(), hit = {};

test('球はどの支柱や枠にもめり込まない', () => {
  const bad = new Map();
  for (const b of world.bodies.filter((b) => b.ball || /^cradle/.test(b.id))) {
    const r = b.ball?.r ?? 1.1, T = tape.byId.get(b.id), o = [0, 0, 0], old = [1e9, 0, 0];
    for (let t = 0; t <= tape.ms; t += 4) {
      tape.position(T, t, o); if (Math.hypot(o[0] - old[0], o[1] - old[1], o[2] - old[2]) < 0.12) continue; old.splice(0, 3, ...o);
      const h = bvh.closestPointToPoint(p.set(...o), hit, 0, r - 0.09); if (!h || h.distance > r - 0.09) continue;
      const key = `${b.id} × ${names[h.faceIndex]}`, m = bad.get(key) ?? { depth: 0, t }; if (r - h.distance > m.depth) { m.depth = r - h.distance; m.at = o.map((x) => +x.toFixed(1)); m.tm = t; } bad.set(key, m);
    }
  }
  const list = [...bad].map(([k, m]) => `${k} 深さ${m.depth.toFixed(2)}cm t=${m.tm}ms ${m.at}`);
  assert.deepEqual(list, []);
});

test('倒れたドミノや動く板は、支柱や皿にめり込まない', () => {
  const bad = new Map(), q = new THREE.Quaternion(), c = new THREE.Vector3(), n = new THREE.Vector3(), a = new THREE.Vector3(), d = new THREE.Vector3(), e = new THREE.Vector3();
  const idx = (f) => [0, 1, 2].map((k) => tri[f * 3 + k]);
  for (const b of world.bodies.filter((b) => /^(dom|grow|seesaw|latch|bucket|stopper|gong)/.test(b.id))) {
    const T = tape.byId.get(b.id), o = [0, 0, 0], r = [0, 0, 0, 1];
    for (const v of world.visuals.filter((v) => v.body === b.id && (v.kind === 'box' || v.kind === 'bucket'))) {
      const [sx, sy, sz] = v.size ?? [0, 0, 0], pts = [];
      if (v.kind === 'bucket') for (let i = 0; i < 24; i++) for (const h of [-0.48, -0.2, 0.1, 0.48]) pts.push([(v.r + 0.1) * Math.cos(i * 0.2618), v.h * h, (v.r + 0.1) * Math.sin(i * 0.2618)]);
      else for (const x of [-1, 0, 1]) for (const y of [-1, 0, 1]) for (const z of [-1, 0, 1]) if (x || y || z) pts.push([(x * sx) / 2, (y * sy) / 2, (z * sz) / 2]);
      const vq = new THREE.Quaternion(...(v.rot ?? [0, 0, 0, 1])), vp = new THREE.Vector3(...(v.pos ?? [0, 0, 0]));
      for (let t = 0; t <= tape.ms; t += t === 0 ? 1 : 137) {
        tape.position(T, t, o); tape.rotation(T, t, r); q.set(...r);
        for (const s of pts) {
          p.set(...s).applyQuaternion(vq).add(vp).applyQuaternion(q); p.x += o[0]; p.y += o[1]; p.z += o[2];
          const h = bvh.closestPointToPoint(p, hit, 0, 0.8); if (!h || h.distance < 0.1) continue;
          const [i, j, k] = idx(h.faceIndex); a.fromArray(stat.P, i * 3); d.fromArray(stat.P, j * 3).sub(a); e.fromArray(stat.P, k * 3).sub(a); n.crossVectors(d, e).normalize(); c.copy(p).sub(h.point);
          if (c.dot(n) > -h.distance * 0.8) continue; // 外側にいる
          const key = `${b.id} × ${names[h.faceIndex]}`, m = bad.get(key) ?? { depth: 0 }; if (h.distance > m.depth) { m.depth = h.distance; m.t = t; m.at = p.toArray().map((x) => +x.toFixed(1)); } bad.set(key, m);
        }
      }
    }
  }
  const list = [...bad].map(([k, m]) => `${k} 深さ${m.depth.toFixed(2)}cm t=${m.t}ms ${m.at}`);
  assert.deepEqual(list, []);
});
