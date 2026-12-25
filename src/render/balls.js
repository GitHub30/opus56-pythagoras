// 足した球。種類ごとに 1 つの形を使い回し、置いた数だけ並べて描く
import * as THREE from 'three';
import { Writer } from './geometry.js';
import { FRAG, GLASS_FRAG } from './glsl.js';
import { NAMES, averageColor } from './materials.js';
import { GLASS_TINT } from './lut.js';
import { KINDS, MAX, BALL } from '../live/kinds.js';

/** 見え方。mats: 素材(球ごとに順に使う)  tint: 色番号  type: ほかの物に映るときの種類(0 金属 1 塗り物・木 2 ガラス) */
const LOOK = {
  steel: { cls: 1, mats: ['steel'], type: 0 },
  glass: { cls: 4, mats: ['glass'], type: 2, tint: (n) => n % 6 },
  wood: { cls: 0, mats: ['cherry', 'maple', 'walnut'], type: 1 },
  rubber: { cls: 2, mats: ['bounce'], type: 1, tint: (n) => (n * 97 + 40) % 256 },
  pong: { cls: 2, mats: ['pong'], type: 1 },
};
const NEAR = 8, REACH = 15; // 球の表面に映す札の数と、映す範囲(cm)
const hash = (n) => { const x = Math.sin(n * 12.9898) * 43758.5453; return x - Math.floor(x); };

export class Balls {
  constructor(engine) {
    const e = (this.e = engine), F = e.floors; this.base = e.idx.get('~ball0'); this.fix = e.spheres.length; this.used = 0; this.touch = new Float32Array(MAX); this.color = new Map();
    this.near = new Float32Array(MAX * 2 * 4); const t = (this.tNear = new THREE.DataTexture(this.near, 2, MAX, THREE.RGBAFormat, THREE.FloatType)); t.minFilter = t.magFilter = THREE.NearestFilter; t.needsUpdate = true;
    this.uniforms = { uFloorU: { value: F.u }, uFloorV: { value: F.v }, uFloorA: { value: F.a }, uFloorB: { value: F.b }, uRug: { value: new THREE.Vector3(...((r) => [r.pos[0], r.pos[2], r.r - 0.5])(e.world.visuals.find((v) => v.mat === 'rug'))) }, tNear: { value: t } };
  }
  /** シェーダーを裏で用意する。終わるまで球は描けない */
  prepare() { return (this.ready ??= this.#build()); }
  async #build() {
    const e = this.e, wait = new THREE.Scene(), list = [];
    this.kinds = KINDS.map((K) => {
      const L = LOOK[K.id], w = new Writer(4096), g = new THREE.InstancedBufferGeometry(), B = (a, n) => new THREE.BufferAttribute(a, n); w.begin({ grain: 'x', density: 1, seed: 3 }); w.ball(K.r, 60, 32); const n = w.n * 3;
      g.setAttribute('position', B(w.P.slice(0, n), 3)); g.setAttribute('aN', B(w.N.slice(0, n), 3)); g.setAttribute('aO', B(w.O.slice(0, n), 3)); g.setIndex(w.idx); g.instanceCount = 0;
      const aM = new THREE.InstancedBufferAttribute(new Uint8Array(MAX * 4), 4, false), aB = new THREE.InstancedBufferAttribute(new Float32Array(MAX), 1); for (const a of [aM, aB]) a.setUsage(THREE.DynamicDrawUsage); g.setAttribute('aM', aM); g.setAttribute('aB', aB);
      const o = { cls: L.cls, dynamic: true, free: true, uniforms: this.uniforms }, frag = L.cls === 4 ? GLASS_FRAG : FRAG, meshes = [[L.cls === 4 ? e.dynGlass : e.dynScene, e.material(frag, o)], [e.dynLite, e.material(frag, { ...o, lite: true })]].map(([scene, m]) => { const x = new THREE.Mesh(g, m); x.frustumCulled = false; x.matrixAutoUpdate = false; x.visible = false; wait.add(x); list.push([scene, x]); return x; });
      return { K, L, g, aM, aB, meshes, n: 0 };
    });
    await e.gl.compileAsync(wait, e.dummy); for (const [scene, x] of list) scene.add(x);
  }
  clear() { if (!this.used) return; this.used = 0; this.e.u.uSphN.value = this.fix; for (const k of this.kinds) { k.g.instanceCount = 0; for (const m of k.meshes) m.visible = false; } }
  /** H の at 番目から並ぶ球を写す */
  update(H, at, dt) {
    if (!this.kinds) return; const { e, base, fix } = this, D = e.bodyData, X = e.bodyX, nb = e.nb, S = e.u.uSph.value, C = e.u.uSphC.value, F = e.u.uSphF.value; let used = 0; for (const k of this.kinds) k.n = 0;
    for (let s = 0; s < MAX; s++) {
      const o = at + s * BALL, kind = H[o + 8], i = base + s, j = fix + s; if (kind < 0) { S[j].set(0, -999, 0, 0.1); this.touch[s] = 0; continue; } used = s + 1;
      const { K, L, aM, aB } = this.kinds[kind], q = this.kinds[kind].n++, x = H[o], y = H[o + 1], z = H[o + 2], r = H[o + 7], ground = H[o + 9], id = H[o + 10], mat = NAMES.indexOf(L.mats[id % L.mats.length]), tint = L.tint?.(id) ?? 0;
      D[i * 4] = x; D[i * 4 + 1] = y; D[i * 4 + 2] = z; D[i * 4 + 3] = r / K.r - 1; for (let c = 0; c < 4; c++) D[(nb + i) * 4 + c] = H[o + 3 + c];
      const near = Math.min(1, r / Math.max(r, y - ground)); this.touch[s] += (near - this.touch[s]) * (1 - Math.exp(-dt / 0.03)); X[i * 4] = 0; X[i * 4 + 1] = this.touch[s]; X[i * 4 + 2] = r; X[i * 4 + 3] = j;
      aM.array.set([mat, tint, Math.floor(hash(id) * 255), 0], q * 4); aB.array[q] = i; S[j].set(x, y, z, r); F[j] = ground - 0.5; const c = this.#colorOf(L, mat, tint); C[j].set(c[0], c[1], c[2], L.type); this.#neighbours(s, x, y, z, r);
    }
    for (const k of this.kinds) { k.g.instanceCount = k.n; for (const m of k.meshes) m.visible = k.n > 0; k.aM.needsUpdate = k.aB.needsUpdate = k.n > 0; }
    this.used = used; e.u.uSphN.value = fix + used; e.u.tBodyX.value.needsUpdate = true; this.tNear.needsUpdate = true;
  }
  /** ほかの物に映ったときの、平均の色 */
  #colorOf(L, mat, tint) {
    const key = mat * 1000 + tint; let c = this.color.get(key); if (c) return c;
    if (L.type === 2) c = GLASS_TINT[tint].map((x) => 0.25 + 0.75 * x ** 0.6); else if (NAMES[mat] === 'bounce') { const a = averageColor('paint', tint), b = averageColor('paint', (tint + 118) % 256); c = a.map((x, i) => (x + b[i]) / 2); } else c = averageColor(NAMES[mat], 0); this.color.set(key, c); return c;
  }
  /** 近くに立っている札を、近い順に拾っておく(球の表面に映すため) */
  #neighbours(s, x, y, z, r) {
    const D = this.e.bodyData, list = []; for (const { i, size } of this.e.dominoes) { const d = Math.hypot(D[i * 4] - x, D[i * 4 + 1] - y, D[i * 4 + 2] - z) - size[1] / 2 - r; if (d < REACH) list.push([d, i]); }
    list.sort((a, b) => a[0] - b[0]); for (let k = 0; k < NEAR; k++) this.near[s * NEAR + k] = list[k]?.[1] ?? 0;
  }
}
