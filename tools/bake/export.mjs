// 静止物の形と展開図を Blender に渡すために書き出す。  node tools/bake/export.mjs <出力先>
import fs from 'node:fs';
import zlib from 'node:zlib';
import { buildParts } from '../../src/render/parts.js';
import { NAMES, TABLE, averageColor } from '../../src/render/materials.js';
import * as light from '../../src/render/light.js';

const out = process.argv[2]; fs.mkdirSync(out, { recursive: true });
const world = JSON.parse(fs.readFileSync(new URL('../../public/assets/world.json', import.meta.url)));
const { stat: w } = buildParts(world);
const atlas = w.pack(light.ATLAS.width, 2, light.ATLAS.fit);
if (atlas.height > light.ATLAS.height) throw new Error(`展開図が入りきらない(高さ ${atlas.height})`);
// 展開図の区画はブラウザ側で計算し直さず、この結果をそのまま使う(端末ごとの丸め誤差で並びが変わらないように)
const rects = new Uint16Array(w.rects.length * 4);
w.rects.forEach((r, i) => rects.set([r.x, r.y | (r.t ? 0x8000 : 0), r.w, r.h], i * 4));
fs.writeFileSync(new URL('../../public/assets/charts.bin', import.meta.url), zlib.gzipSync(Buffer.from(rects.buffer), { level: 9 }));

const slots = new Map(), I = [], S = [];
for (const [name, g] of w.groups) {
  if (/glass|pane|sky/.test(name)) continue;
  for (let i = 0; i < g.length; i += 3) {
    const v = g[i], key = `${w.M[v]}/${w.T[v]}`;
    if (!slots.has(key)) slots.set(key, slots.size);
    I.push(g[i], g[i + 1], g[i + 2]); S.push(slots.get(key));
  }
}
const put = (n, a) => fs.writeFileSync(`${out}/${n}.bin`, Buffer.from(a.buffer, a.byteOffset, a.byteLength));
const uv = new Float32Array(w.n * 2);
for (let i = 0; i < w.n; i++) { uv[i * 2] = w.LM[i * 2] / light.ATLAS.width; uv[i * 2 + 1] = 1 - w.LM[i * 2 + 1] / light.ATLAS.height; }
put('pos', w.P.subarray(0, w.n * 3)); put('nrm', w.N.subarray(0, w.n * 3)); put('uv', uv); put('idx', Uint32Array.from(I)); put('slot', Uint16Array.from(S));
fs.writeFileSync(`${out}/scene.json`, JSON.stringify({
  slots: [...slots.keys()].map((k) => { const [m, t] = k.split('/').map(Number), name = NAMES[m]; return { name, cls: TABLE[name].cls, color: averageColor(name, t), rough: TABLE[name].rough }; }),
  light: { SUN: light.SUN, SUN_L: light.SUN_L, SKY_L: light.SKY_L, LAMP_C: light.LAMP_C, LAMP_I: light.LAMP_I, WINDOW: light.WINDOW, PROBES: light.PROBES, ATLAS: light.ATLAS, DESKMAP: light.DESKMAP }, bulb: world.marks.bulb,
}));
console.log(`頂点 ${w.n} 三角形 ${S.length} 素材 ${slots.size} 展開図 ${atlas.width}×${atlas.height}`);
