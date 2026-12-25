// 素材ファイルの読み込み
import * as THREE from 'three';
import { Tape } from './tape/tape.js';

const url = (n) => new URL(`assets/${n}`, document.baseURI).href;
async function get(n) { const r = await fetch(url(n)); if (!r.ok) throw new Error(`${n} を読み込めない(${r.status})`); return r; }
/** gzip で置いてあるファイルを広げる */
async function unzip(n) { const r = await get(n); return new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer(); }

/** 重力を変えた実験の軌道。使うときに初めて読む */
const tapes = new Map();
export function loadTape(n) { if (!tapes.has(n)) { const p = unzip(n).then((b) => new Tape(b)); tapes.set(n, p); p.catch(() => tapes.delete(n)); } return tapes.get(n); }

async function image(n, format, size, mips = false) {
  const blob = await (await get(n)).blob(), opt = { colorSpaceConversion: 'none', premultiplyAlpha: 'none' };
  if (size) Object.assign(opt, { resizeWidth: size[0], resizeHeight: size[1], resizeQuality: 'medium' });
  const bmp = await createImageBitmap(blob, opt), t = new THREE.Texture(bmp);
  t.format = format; t.type = THREE.UnsignedByteType; t.colorSpace = THREE.NoColorSpace; t.flipY = false; t.generateMipmaps = mips; t.minFilter = mips ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter; t.magFilter = THREE.LinearFilter; if (mips) t.anisotropy = 4; t.unpackAlignment = 1; t.needsUpdate = true;
  t.onUpdate = () => { t.onUpdate = null; bmp.close(); }; // GPU へ渡し終えたら、元の絵は手放す
  return t;
}

export async function loadAssets(onStep = () => {}, { small = false } = {}) {
  let done = 0; const jobs = [], add = (p) => { jobs.push(p.then((v) => { onStep(++done / jobs.length); return v; })); }, size = small ? [2048, 1024] : null;
  add(get('world.json').then((r) => r.json())); add(Promise.all(['charts.bin', 'ranges.bin'].map(unzip)).then(([a, b]) => ({ rects: new Uint16Array(a), ranges: new Uint16Array(b) }))); add(loadTape('motion.bin'));
  add(unzip('probes.bin').then((b) => new Uint16Array(b))); add(get('light.json').then((r) => r.json())); add(image('day.webp', THREE.RGBAFormat, size)); add(image('lamp.webp', THREE.RedFormat, size));
  add(image('sun.webp', THREE.RedFormat, size)); add(image('desk.webp', THREE.RedFormat, small ? [2784, 984] : null, true));
  const [world, charts, tape, probes, light, day, lamp, sun, desk] = await Promise.all(jobs);
  return { world, charts, tape, probes, light, day, lamp, sun, desk };
}
