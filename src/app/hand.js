// 触って遊ぶときの指の動き: 球を落とす・ねらう、物をつまむ・つつく、見回す
//
//   球を選んでいるとき  触れる = その場所の上から落とす  長押し = 手に持ってねらい、離すと落ちる  なぞる = 見回す
//   ゆびのとき          動く物をなぞる = つまんで運ぶ    触れる = つつく(鉄琴などは鳴る)            何もない所をなぞる = 見回す
//   2 本指はいつでも、寄る・ずらす
const LONG = 230, SLIP = 9; // 長押しとみなす時間(ミリ秒)と、なぞったとみなす距離(画素)
export const FINGER = 0;

export class Hand {
  /** free(): 指の動きを、こちらで受け取ってよいか  used(したこと): 何かしたら知らせる */
  constructor(el, player, { free, used = () => {} }) {
    this.el = el; this.p = player; this.tool = 1; this.P = new Map(); this.mode = null; this.over = null; this.last = null; this.turn = 0; this.id = null; this.used = used;
    el.addEventListener('pointerdown', (e) => { if (free()) this.#down(e); }); el.addEventListener('pointermove', (e) => { if (free()) this.#move(e); });
    for (const k of ['pointerup', 'pointercancel']) el.addEventListener(k, (e) => this.#up(e)); el.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') { this.over = null; if (free() && !this.mode) this.#clear(); } });
  }
  /** 光線つきで裏方に伝える。keep: 前とほとんど同じ所を指していたら伝えない */
  #tell(name, [x, y], rest = [], keep = false) {
    const p = this.p, r = p.ray(x, y), D = p.raw.dist, q = r[0].map((c, i) => c + r[1][i] * D), l = this.last; if (keep && l?.name === name && Math.hypot(q[0] - l.q[0], q[1] - l.q[1], q[2] - l.q[2]) < D * 0.0014) return;
    this.last = { name, q }; p.link.do(name, ...r, ...rest);
  }
  #clear() { this.last = null; this.p.link?.do('hover', null); }
  /** 1 コマに 1 回: カメラが動いていても、指の下を指しつづける */
  tick() {
    if (!this.p.live || this.p.paused) return; if (this.mode === 'hold') this.#tell('move', this.at, [], true); else if (this.tool === FINGER) { if (this.last) this.#clear(); } else if (this.mode === 'press') this.#tell('hover', this.at, [], true); else if (!this.mode && this.over) this.#tell('hover', this.over, [], true);
  }
  /** モードが変わったとき、していたことをやめる */
  drop() { clearTimeout(this.timer); if (this.mode === 'hold') this.p.link?.do('cancel'); this.mode = this.P.size ? 'none' : null; this.over = this.last = null; if (this.p.live) this.p.live.hold = false; }

  #down(e) {
    const { p } = this, at = [e.clientX, e.clientY]; try { this.el.setPointerCapture(e.pointerId); } catch { /* もう離れた指 */ } this.P.set(e.pointerId, { x: at[0], y: at[1] });
    if (this.P.size > 1) { if (this.mode === 'hold' && performance.now() - this.held > 400) return; clearTimeout(this.timer); if (this.mode === 'hold') p.link.do('cancel'); else this.#clear(); this.mode = 'two'; p.live.hold = false; return; } // 持って運んでいる最中の 2 本目は数えない
    this.id = e.pointerId; this.mouse = e.pointerType === 'mouse'; this.from = this.at = at; const turn = ++this.turn; if (e.button === 2 || e.shiftKey) { this.mode = 'pan'; return; } if (e.button) { this.mode = 'none'; return; }
    this.mode = 'press'; p.live.hold = true; p.live.used = performance.now(); this.grab = null; this.timer = setTimeout(() => this.#long(), LONG);
    if (this.tool === FINGER) { this.grab = undefined; p.link.ask('look', ...p.ray(...at)).then((r) => { if (turn !== this.turn) return; this.grab = r || null; if (this.mode === 'wait') this.#lift(); }); } else this.#tell('hover', at);
  }
  #long() {
    if (this.mode !== 'press') return; if (this.tool === FINGER) { if (this.grab) this.#lift(); return; }
    this.mode = 'hold'; this.held = performance.now(); this.#tell('hold', this.at, [this.tool - 1, this.p.lift()]); buzz(); this.used('hold');
  }
  /** 動く物を指していたらつまみ、そうでなければ見回す */
  #lift() { if (!this.grab) { this.mode = 'look'; this.p.live.hold = false; return; } this.mode = 'hold'; this.held = performance.now(); this.#tell('pinch', this.from, [this.p.lift()]); buzz(); this.used('pinch'); }
  #two() { const [a, b] = [...this.P.values()]; return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, d: Math.hypot(a.x - b.x, a.y - b.y) || 1 }; }
  #move(e) {
    const { p } = this, q = this.P.get(e.pointerId), x = e.clientX, y = e.clientY; if (e.pointerType === 'mouse') { this.over = [x, y]; this.mouse = true; } if (!q) return; const dx = x - q.x, dy = y - q.y;
    if (this.mode === 'two') { const a = this.#two(); q.x = x; q.y = y; const b = this.#two(); p.zoom(a.d / b.d); p.pan(b.x - a.x, b.y - a.y); return; }
    if (e.pointerId !== this.id) return;
    if (this.mode === 'press') { if (Math.hypot(x - this.from[0], y - this.from[1]) < SLIP) return; clearTimeout(this.timer); if (this.tool !== FINGER) this.#clear(); if (this.grab === undefined) this.mode = 'wait'; else this.#lift(); }
    q.x = x; q.y = y; this.at = [x, y]; if (this.mode === 'look') p.orbit(dx, dy); else if (this.mode === 'pan') p.pan(dx, dy);
  }
  #up(e) {
    if (!this.P.delete(e.pointerId)) return; const { p } = this, live = p.live && !p.paused, ok = e.type === 'pointerup';
    if (e.pointerId === this.id) {
      clearTimeout(this.timer); if (live && ok && this.mode === 'press') { if (this.tool === FINGER) { this.#tell('poke', this.at); this.used('poke'); } else { this.#tell('tap', this.at, [this.tool - 1, p.lift()]); this.used('tap'); } } else if (live && this.mode === 'hold') p.link.do(ok ? 'release' : 'cancel');
      if (this.mode !== 'two') this.mode = 'none';
    }
    if (this.P.size) { if (this.mode === 'two') { this.mode = 'look'; this.id = [...this.P.keys()][0]; } return; }
    this.mode = null; this.last = null; if (p.live) { p.live.hold = false; p.live.used = performance.now(); if (e.pointerType !== 'mouse') this.#clear(); }
  }
}
/** つかんだ手ごたえ */
function buzz() { try { navigator.vibrate?.(9); } catch { /* 使えない端末では何もしない */ } }
