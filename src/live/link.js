// 画面の側から、裏方(Worker)で動く装置とやりとりする窓口
import { AT } from './kinds.js';

export class LiveLink {
  /** onEvents(出来事の一覧): 音を鳴らす側へ渡す  onFail(): 計算が続けられなくなったとき */
  constructor(world, tape, { onEvents = () => {}, onFail = () => {} } = {}) {
    this.ops = []; this.wait = new Map(); this.id = 0; this.ms = this.real = 0; this.state = null; this.serial = 0; this.busy = false; this.dead = false;
    const w = (this.w = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' }));
    this.ready = new Promise((ok, ng) => {
      const fail = (text) => { if (this.dead) return; this.close(); console.error(text); ng(new Error(text)); onFail(); };
      w.onerror = (e) => fail(e.message ?? '裏方の読み込みに失敗した');
      w.onmessage = ({ data: d }) => {
        if (d.type === 'ready') { this.spare = [new Float32Array(d.size), new Float32Array(d.size)]; ok(this); return; } if (d.type === 'fail') { fail(d.text); return; }
        this.busy = false; if (this.state) this.spare.push(this.state); this.state = d.buf; this.serial++; for (const [id, r] of d.out) { this.wait.get(id)?.(r); this.wait.delete(id); } if (d.events.length) onEvents(d.events);
      };
    });
    w.postMessage({ type: 'init', world, tape });
  }
  /** 触った内容を、次のコマで伝える */
  do(name, ...a) { this.ops.push([0, name, ...a]); }
  /** 答えの要ることを伝える */
  ask(name, ...a) { const id = ++this.id; this.ops.push([id, name, ...a]); return new Promise((r) => this.wait.set(id, r)); }
  /** 絵が変わらない状態で落ち着いているか(すべてが静まったか、時を止めているか) */
  get resting() { return !this.busy && !this.ops.length && !!this.state && (this.state[AT.resting] === 1 || (this.ms === 0 && this.state[AT.frozen] === 1)); }
  /** 1 コマに 1 回呼ぶ。ms: 世界を進める長さ  real: 実際に過ぎた時間。前のぶんがまだ計算中なら、次にまとめる(遅い端末では、ゆっくり動いて見える) */
  frame(ms, real) {
    if (this.dead || !this.spare) return; this.ms = Math.min(60, this.ms + ms); this.real = Math.min(100, this.real + real); if (this.busy || this.resting) { if (this.resting) this.ms = this.real = 0; return; }
    const buf = this.spare.pop(); if (!buf) return; this.busy = true; this.w.postMessage({ type: 'step', ms: this.ms, real: this.real, ops: this.ops, buf }, [buf.buffer]); this.ops = []; this.ms = this.real = 0;
  }
  /** 頼みごとを 1 つ伝え、その結果の姿が届くまで待つ(1 コマごとの呼び出しが始まる前に使う) */
  async sync(name, ...a) { let done = false; this.ask(name, ...a).then(() => { done = true; }); while (!done && !this.dead) { this.frame(0, 0); await new Promise((r) => setTimeout(r, 4)); } return !this.dead; }
  close() { this.dead = true; this.w.terminate(); for (const f of this.wait.values()) f(null); this.wait.clear(); }
}
