// 装置を設計して public/assets に書き出す
//   npm run world            … 見た目の変更だけを反映(設計値は tools/design.json を使う)
//   npm run world -- --solve … 着地点や音板の位置を解き直す
import fs from 'node:fs';
import zlib from 'node:zlib';
import { design, assemble, makeSim } from '../src/machine/world.js';
import { Recorder } from '../src/tape/recorder.js';
import { encodeTape, Tape } from '../src/tape/tape.js';

const at = (p) => new URL(p, import.meta.url), t0 = performance.now(), clock = () => `${((performance.now() - t0) / 1000).toFixed(0)}s`;
let dress;
try { ({ dress } = await import('../src/machine/dress.js')); } catch (e) { if (e.code !== 'ERR_MODULE_NOT_FOUND') throw e; }
const file = at('./design.json');
let d, o;
if (process.argv.includes('--solve') || !fs.existsSync(file)) {
  const r = await design({ log: console.log, dress });
  d = { land: r.land, bars: r.bars, bowl: r.bowl }; o = r.o;
  fs.writeFileSync(file, JSON.stringify(d, null, 1));
} else { d = JSON.parse(fs.readFileSync(file)); o = assemble({ ...d, dress }); }
fs.mkdirSync(at('../public/assets'), { recursive: true });
fs.writeFileSync(at('../public/assets/world.json'), JSON.stringify(o.world));
const w = o.world;
console.log(`剛体 ${w.bodies.length} / 当たり判定 ${w.bodies.reduce((a, b) => a + b.colliders.length, 0)} / 見た目の部品 ${w.visuals.length} / world.json ${(fs.statSync(at('../public/assets/world.json')).size / 1024).toFixed(0)}KB  ${clock()}`);
if (process.argv.includes('--no-tape')) process.exit(0);

// 最初から最後まで走らせて、軌道テープに記録する
const s = await makeSim(JSON.parse(JSON.stringify(w))), rec = new Recorder(s, { seconds: 27.5 });
do s.step(); while (rec.capture());
if (!s.lamp.lit || !s.scroll.done) throw new Error('装置が完走しなかった');
const bin = encodeTape(rec.finish({ lit: s.flags.lit })), gz = zlib.gzipSync(bin, { level: 9 });
fs.writeFileSync(at('../public/assets/motion.bin'), gz);
// 書き出したものを読み直し、元の計算とのずれを測る
const tape = new Tape(bin.buffer), p = [0, 0, 0], q = [0, 0, 0, 1];
let worst = 0, who = '', turn = 0, whoR = '', keys = 0;
for (const t of rec.tracks) {
  const b = tape.byId.get(t.r.id); keys += b.np + b.nr;
  for (let i = 0; i < rec.i; i += 3) {
    tape.position(b, i, p); tape.rotation(b, i, q);
    const e = Math.hypot(p[0] - t.pos[i * 3], p[1] - t.pos[i * 3 + 1], p[2] - t.pos[i * 3 + 2]);
    if (e > worst) { worst = e; who = `${t.r.id}@${i}ms`; }
    const c = Math.abs(q[0] * t.rot[i * 4] + q[1] * t.rot[i * 4 + 1] + q[2] * t.rot[i * 4 + 2] + q[3] * t.rot[i * 4 + 3]), a = 2 * Math.acos(Math.min(1, c));
    if (a > turn) { turn = a; whoR = `${t.r.id}@${i}ms`; }
  }
}
console.log(`テープ ${(gz.length / 1024).toFixed(0)}KB(展開後 ${(bin.length / 1024).toFixed(0)}KB)鍵点 ${keys} / 位置の最大誤差 ${(worst * 10).toFixed(3)}mm ${who} / 向き ${((turn * 180) / Math.PI).toFixed(2)}° ${whoR} / 出来事 ${rec.events.length}  ${clock()}`);
