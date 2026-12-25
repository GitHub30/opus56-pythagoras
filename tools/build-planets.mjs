// 重力を変えて走らせた軌道を書き出す
//   node tools/build-planets.mjs moon        … 磁石はそのまま
//   node tools/build-planets.mjs moon tuned  … 磁石の効きを √(g/g0) 倍にして、相似則がすべてで成り立つようにする
import fs from 'node:fs';
import zlib from 'node:zlib';
import { makeSim } from '../src/machine/world.js';
import { Recorder } from '../src/tape/recorder.js';
import { encodeTape } from '../src/tape/tape.js';

const G = { moon: 162.5, mars: 372, jupiter: 2479 }, [, , id, mode] = process.argv, g = G[id]; if (!g) throw new Error('moon / mars / jupiter のどれかを指定する');
const at = (p) => new URL(p, import.meta.url), w = JSON.parse(fs.readFileSync(at('../public/assets/world.json'))), k = Math.sqrt(g / w.gravity);
if (mode === 'tuned') for (const f of w.fields) f.rate *= k;
const s = await makeSim(w, { gravity: g }), rec = new Recorder(s, { seconds: 27.5 }); do s.step(); while (rec.capture());
const bars = rec.events.filter((e) => e.type === 'hit' && (e.na !== undefined || e.nb !== undefined)).map((e) => e.na ?? e.nb), lit = s.lamp.lit ? s.flags.lit : null;
const gz = zlib.gzipSync(encodeTape(rec.finish({ lit, gravity: g, k })), { level: 9 }), name = `motion-${id}${mode === 'tuned' ? '-tuned' : ''}.bin`; fs.writeFileSync(at(`../public/assets/${name}`), gz);
console.log(name, `${(gz.length / 1024).toFixed(0)}KB  点灯 ${lit !== null}  鳴った音板 ${bars.join(' ')}`);
