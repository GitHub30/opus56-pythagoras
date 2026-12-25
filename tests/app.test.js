// 記録した軌道・カメラ・音・解説の数字が、たがいに食い違っていないかを確かめる
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import zlib from 'node:zlib';
import { Tape } from '../src/tape/tape.js';
import { Director, mood } from '../src/app/director.js';
import { Sound, strikeWave, rollWave, roomWave } from '../src/app/sound.js';
import { MELODY, freq } from '../src/machine/stage8.js';
import { ROOM } from '../src/machine/dress.js';

const file = (n) => fs.readFileSync(new URL(`../public/assets/${n}`, import.meta.url)), world = JSON.parse(file('world.json')), facts = JSON.parse(fs.readFileSync(new URL('../src/app/facts.json', import.meta.url)));
const tape = (n) => { const b = zlib.gunzipSync(file(n)); return new Tape(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)); }, earth = tape('motion.bin');
const barHits = (T) => T.events.filter((e) => e.type === 'hit' && (e.na !== undefined || e.nb !== undefined)).map((e) => [e.t, e.na ?? e.nb]);

test('カメラは、どの縦横比でも部屋の中にあり、机より下がらず、急に飛ばない', () => {
  const D = new Director(earth, world);
  for (const aspect of [0.42, 0.46, 0.75, 1, 1.5, 1.78, 2.3]) {
    let last = null; for (let t = -3200; t <= 30500; t += 1000 / 60) {
      const c = D.at(t, aspect), e = Director.eye(c), where = `縦横比 ${aspect} の ${(t / 1000).toFixed(2)} 秒`;
      assert.ok(e.every(Number.isFinite) && c.fov > 5 && c.fov < 95, `${where}: 画角 ${c.fov}`);
      assert.ok(e[0] > ROOM.x0 + 5 && e[0] < ROOM.x1 - 5 && e[2] > ROOM.z0 + 5 && e[2] < ROOM.z1 - 5 && e[1] > 5 && e[1] < ROOM.y1 - 5, `${where}: 部屋の外 ${e.map((x) => x.toFixed(0))}`);
      if (last) assert.ok(Math.hypot(e[0] - last[0], e[1] - last[1], e[2] - last[2]) * 60 < 420, `${where}: 速すぎる`); last = [...e];
    }
  }
});

test('部屋の明かりは、本編のあいだは変わらず、最後にだけ落ちる', () => {
  assert.deepEqual(mood(23000), { day: 1, sunK: 1, ev: 0 }); const m = mood(27500); assert.ok(m.day < 0.15 && m.sunK < 0.2 && m.ev > 0.5);
});

test('音板の波形は、設計した高さで鳴る', () => {
  const sr = 48000; for (const name of new Set(MELODY)) {
    const f = freq(name), w = strikeWave({ f: [f, f * 2.756], a: [1, 0.34], t: [1.7, 0.5], c: 0.13 }, sr), n = sr / 2, power = (g) => { let a = 0, b = 0; for (let i = 0; i < n; i++) { a += w[i] * Math.cos((2 * Math.PI * g * i) / sr); b += w[i] * Math.sin((2 * Math.PI * g * i) / sr); } return a * a + b * b; };
    let best = 0, at = 0; for (let k = -12; k <= 12; k++) { const g = f * (1 + k * 0.001), p = power(g); if (p > best) { best = p; at = g; } } assert.ok(Math.abs(at / f - 1) < 0.009, `${name}: ${at.toFixed(1)}Hz(設計 ${f.toFixed(1)}Hz)`);
  }
});

test('作った波形に、壊れた値や音割れがない', () => {
  const waves = [strikeWave({ f: [200, 700], a: [1, 0.5], t: [0.1, 0.05], c: 1, beat: 1, hiss: 0.5 }, 48000), rollWave([[600, 0.003, 1]], 48000, 1, 3000, 1), ...roomWave(48000)];
  for (const w of waves) { let peak = 0; for (const x of w) { assert.ok(Number.isFinite(x)); peak = Math.max(peak, Math.abs(x)); } assert.ok(peak > 0.05 && peak <= 1.001, `最大 ${peak}`); assert.ok(Math.abs(w.at(-1)) < 0.9); }
});

test('鳴らす音の一覧は時刻の順に並び、旋律の 13 音がそろっている', () => {
  const s = new Sound(earth), bars = s.list.filter((e) => /^bar/.test(e.v)); assert.deepEqual(bars.map((e) => +e.v.slice(3)), MELODY.map((_, i) => i));
  for (let i = 1; i < s.list.length; i++) assert.ok(s.list[i].t >= s.list[i - 1].t); for (let i = 1; i < 13; i++) assert.ok(Math.abs(bars[i].t - bars[i - 1].t - 210) <= 1); assert.ok(s.list.every((e) => e.t >= 100 && e.g > 0 && e.g < 2));
});

test('相似則: 重力が変わっても、磁石のブレーキに入るまでの道すじは同じ', () => {
  const p = [0, 0, 0], q = [0, 0, 0]; for (const id of ['moon', 'mars', 'jupiter']) for (const mode of ['', '-tuned']) {
    const T = tape(`motion-${id}${mode}.bin`); let worst = 0; for (const b of earth.bodies) { const c = T.byId.get(b.id); for (let t = 0; t <= 19900; t += 97) { earth.position(b, t, p); T.position(c, t, q); worst = Math.max(worst, Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2])); } } assert.ok(worst < 0.02, `${id}${mode}: ${worst.toFixed(4)}cm ずれている`);
  }
});

test('磁石を合わせれば、どの星でも 13 音が鳴って明かりがともる。合わせなければ失敗する', () => {
  for (const id of ['moon', 'mars', 'jupiter']) { const T = tape(`motion-${id}-tuned.bin`), raw = tape(`motion-${id}.bin`); assert.deepEqual(barHits(T).map((x) => x[1]), MELODY.map((_, i) => i)); assert.ok(T.meta.lit > 0); assert.equal(raw.meta.lit, null); }
  assert.ok(earth.meta.lit > 0);
});

test('解説の数字は、いまの装置を測ったもの', () => {
  assert.equal(facts.all.bodies, world.bodies.length - 1); assert.equal(facts.bars.first, barHits(earth)[0][0]); assert.equal(facts.domino.n, world.bodies.filter((b) => /^dom\d/.test(b.id)).length);
  const near = (a, b, tol, what) => assert.ok(Math.abs(a / b - 1) < tol, `${what}: ${a} と ${b}`); near(facts.rail.spinShare, facts.rail.spinTheory, 0.02, '回転の取り分'); near(facts.loop.gPeak, facts.loop.gBotT, 0.05, '宙返りの底'); near(facts.brake.v, facts.brake.theory, 0.05, '終端速度'); near(facts.cradle.vin, facts.cradle.theory, 0.02, 'ゆりかご'); near(facts.groove.a, facts.groove.withRoll, 0.07, 'V 溝'); near(facts.funnel.ratio, 1, 0.03, 'ケプラー');
});
