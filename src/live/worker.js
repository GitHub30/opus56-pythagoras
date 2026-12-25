// 裏方(Worker)。物理の計算だけを受け持ち、画面の描画を待たせない
import { Live } from './live.js';
import { Tape } from '../tape/tape.js';

/** 128bit をまとめて計算する命令(SIMD)が使えるかを調べる、いちばん小さなプログラム。使えれば、速い版の物理エンジンを読む */
const SIMD = new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11]);
let live = null;

async function init({ world, tape }) {
  const M = await (WebAssembly.validate(SIMD) ? import('@dimforge/rapier3d-simd-compat') : import('@dimforge/rapier3d-deterministic-compat')), X = M.default ?? M;
  await X.init(); live = new Live(X, world, new Tape(tape)); postMessage({ type: 'ready', size: live.size() });
}
/** 画面 1 コマぶん: 触った内容を順に伝え、ms ミリ秒進め、姿勢を buf に書いて返す */
function step({ ms, real, ops, buf }) {
  const out = ops.map(([id, name, ...a]) => { const r = live[name](...a); return [id, typeof r === 'string' ? r : !!r]; }).filter(([id]) => id);
  live.advance(ms, 26, real); live.write(buf); postMessage({ type: 'state', buf, events: live.take(), out }, [buf.buffer]);
}
onmessage = async ({ data }) => { try { data.type === 'init' ? await init(data) : step(data); } catch (e) { postMessage({ type: 'fail', text: String(e?.stack ?? e) }); } };
