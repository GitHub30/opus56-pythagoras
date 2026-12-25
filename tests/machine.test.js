// 公開する world.json をそのまま走らせ、最初の 1 球から最後の巻物まで完走することを確かめる
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { makeSim } from './helpers.js';

const world = JSON.parse(fs.readFileSync(new URL('../public/assets/world.json', import.meta.url)));

test('装置は人の手を借りずに完走する', async (t) => {
  const s = await makeSim(world), log = [];
  while (s.time < 26.5) { s.step(); if (s.events.length) log.push(...s.events.splice(0)); }
  const hits = (f) => log.filter((e) => e.type === 'hit' && f(e));

  await t.test('銅鑼が鳴る', () => assert.ok(hits((e) => e.sb === 'gong' || e.sa === 'gong').length >= 1));
  await t.test('ドミノが全部倒れる', () => {
    const dominoes = s.bodies.filter((r) => /^(d|grow)\d/.test(r.id) || r.def.freeze);
    assert.ok(dominoes.length > 120, `ドミノの数 ${dominoes.length}`);
    const standing = dominoes.filter((r) => { const q = r.body.rotation(); return 1 - 2 * (q.x * q.x + q.z * q.z) > 0.9; });
    assert.equal(standing.length, 0, `立ったままの札: ${standing.map((r) => r.id).join(' ')}`);
  });
  await t.test('糸が張り、ゆりかごが打つ', () => assert.ok(log.some((e) => e.type === 'taut') && log.some((e) => e.cradle)));
  await t.test('鉄琴が 13 音を 0.21 秒ずつ正確に刻む', () => {
    const bars = hits((e) => e.sa === 'bar' || e.sb === 'bar');
    assert.deepEqual(bars.map((e) => e.na ?? e.nb), [...Array(13).keys()]);
    for (let i = 1; i < bars.length; i++) assert.ok(Math.abs(bars[i].t - bars[i - 1].t - 0.21) < 0.004, `${i} 音目の間隔 ${(bars[i].t - bars[i - 1].t).toFixed(3)}s`);
  });
  await t.test('電球が灯り、巻物が最後までほどける', () => {
    assert.ok(s.lamp.lit && s.lamp.T > 2600, `フィラメント ${s.lamp.T.toFixed(0)}K`);
    assert.ok(s.scroll.done && s.scroll.s === world.scroll.len);
  });
  await t.test('机から何も落ちない', () => {
    for (const r of s.bodies) assert.ok(r.body.translation().y > -1, `${r.id} が落ちた`);
  });
});
