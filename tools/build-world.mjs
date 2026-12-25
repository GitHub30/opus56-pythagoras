// 装置を設計して public/assets/world.json に書き出す。 npm run world
import fs from 'node:fs';
import { design } from '../src/machine/world.js';
const t0 = performance.now();
const r = await design({ log: (m) => console.log(m) });
fs.mkdirSync('public/assets', { recursive: true });
fs.writeFileSync('public/assets/world.json', JSON.stringify(r.o.world));
fs.writeFileSync('public/assets/design.json', JSON.stringify({ land: r.land, bars: r.bars, bowl: r.bowl }, null, 1));
const w = r.o.world;
console.log(`剛体 ${w.bodies.length} / 当たり判定 ${w.bodies.reduce((a, b) => a + b.colliders.length, 0)} / 見た目の部品 ${w.visuals.length} / ${(fs.statSync('public/assets/world.json').size / 1024).toFixed(0)}KB / ${((performance.now() - t0) / 1000).toFixed(0)}s`);
