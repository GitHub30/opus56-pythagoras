// 再生の中心。時計・カメラ・描画の解像度・静止画の重ね撮りを受け持つ。
import * as THREE from 'three';
import { Director, mood, overview } from './director.js';
import { ROOM } from '../machine/dress.js';
import { AT } from '../live/kinds.js';
import { LiveLink } from '../live/link.js';

export const PRE = -3200, POST = 3000; // 本編の前後(ミリ秒)
const DEG = Math.PI / 180, clamp = (x, a, b) => Math.min(b, Math.max(a, x)), ease = (x) => x * x * (3 - 2 * x), mix = (a, b, u) => a + (b - a) * u;
const STILL = 72; // 止まっているときに重ねる枚数
const TURN = 1500, READY = 900, IDLE = 2600, GLOW = 15000; // TURN: 連鎖の先頭がこれ以上(ミリ秒)離れたら、道のりをたどらずに、その場面へつなぎかえる  READY: 出発を待っている時刻  IDLE: 連鎖が止まってから、全体の眺めに戻るまで  GLOW: 明かりを眺める長さ
/** いちばん粗い解像度でも間に合わない端末で、順に省くもの */
const CUTS = [(q) => { q.mirror = Math.min(q.mirror, 0.25); }, (q) => { q.dof = 0; }, (q) => { q.mirror = 0; }];
/** すき間なく散らばる点の列(R2 列) */
const spread = (i) => [(0.5 + (i + 1) * 0.7548776662466927) % 1, (0.5 + (i + 1) * 0.5698402909980532) % 1];
/** 正方形の点を、密度を変えずに円板へ写す。絞りの穴の中の位置に使う */
function disk([a, b]) { const x = 2 * a - 1, y = 2 * b - 1; if (!x && !y) return [0, 0]; const [r, p] = Math.abs(x) > Math.abs(y) ? [x, (Math.PI / 4) * (y / x)] : [y, Math.PI / 2 - (Math.PI / 4) * (x / y)]; return [r * Math.cos(p), r * Math.sin(p)]; }

export class Player {
  constructor(engine, assets, sound, { maxPixels = 2.6e6, maxRatio = 2 } = {}) {
    this.e = engine; this.canvas = engine.gl.domElement; this.world = assets.world; this.sound = sound; this.maxPixels = maxPixels; this.maxRatio = maxRatio;
    this.setTape(assets.tape); this.home = assets.tape; this.litAt = assets.tape.meta.lit * 1000; this.gravity = 1; this.slow = 1; this.t = PRE; this.playing = false; this.clock = null;
    this.free = null; this.back = null; this.inset = { l: 0, r: 0, t: 0, b: 0 }; this.insetNow = { ...this.inset };
    this.look = { aperture: 1, ev: 0, shutter: 0 }; // 写真モードの調整(絞りは演出の値に対する倍率、shutter はミリ秒)
    this.scale = 1; this.frames = []; this.good = 0; this.hold = 0; this.still = 0; this.key = ''; this.n = 0; this.last = 0; this.focusAt = null; this.listeners = []; this.busy = false; this.full = { mirror: engine.q.mirror, dof: engine.q.dof }; this.lite = { ...this.full }; this.cut = 0;
    this.eye = new THREE.Vector3(); this.target = new THREE.Vector3(); this.live = null; this.link = null; this.wait = null; this.paused = false; this.resize();
  }
  on(f) { this.listeners.push(f); }
  setTape(tape) { this.tape = tape; this.e.setTape?.(tape); this.director = new Director(tape, this.world); this.end = tape.ms + POST; this.lit = tape.meta?.lit !== undefined && tape.meta.lit !== null; this.still = 0; }

  // ------------------------------------------------------------ 時計
  get rate() { return this.gravity * this.slow; }
  play() {
    if (this.t >= this.end - 1) this.t = PRE;
    this.playing = true; this.frames.length = 0; this.#start();
  }
  pause() { if (!this.playing) return; this.playing = false; this.clock = null; this.sound.stop(); this.still = 0; }
  toggle() { this.playing ? this.pause() : this.play(); }
  seek(t) { this.t = clamp(t, PRE, this.end); this.still = 0; if (this.playing) this.#start(); }
  setSlow(s) { this.slow = s; if (this.playing) this.#start(); }
  setGravity(k) { this.gravity = k; if (this.playing) this.#start(); }
  /** 音声時計で予約した音と、画面の時計を合わせる。スピーカーから出るまでの遅れのぶん、画面も待つ */
  #start() {
    const ctx = this.sound.ctx, now = performance.now(); let lead = 0;
    if (ctx && ctx.state === 'running') { const at = ctx.currentTime + 0.06; this.sound.play(this.t, this.rate, { at, pitch: Math.max(0.35, this.slow) }); lead = 60 + Math.min(300, 1000 * (ctx.outputLatency || ctx.baseLatency || 0)); } else this.sound.stop();
    this.clock = { t: this.t, p: now + lead, rate: this.rate };
  }

  // ------------------------------------------------------------ 画面の大きさ
  resize() {
    const w = Math.max(2, this.canvas.clientWidth || innerWidth), h = Math.max(2, this.canvas.clientHeight || innerHeight); let r = Math.min(this.maxRatio, devicePixelRatio || 1); r = Math.min(r, Math.sqrt(this.maxPixels / (w * h)));
    const W = Math.round(w * r), H = Math.round(h * r); this.css = [w, h]; if (W !== this.W || H !== this.H) { this.W = W; this.H = H; this.e.gl.setSize(W, H, false); this.still = 0; }
  }
  /** 1 コマにかかった時間から、描く解像度を上げ下げする。現像は常に画面の解像度で行う */
  #adapt(dt) {
    if (dt > 400) return; const F = this.frames; F.push(dt); if (F.length < 24) return;
    const m = [...F].sort((a, b) => a - b)[12]; F.length = 0; const goal = this.goal ?? 17.5;
    if (m > goal * 1.75 && this.scale <= 0.42 && this.cut < CUTS.length) { CUTS[this.cut++](this.lite); return; }
    if (m > goal * 1.22 && this.scale > 0.42) { this.scale = Math.max(0.42, this.scale * clamp(Math.sqrt(goal / m) * 1.02, 0.6, 0.93)); this.good = 0; this.hold = Math.min(40, (this.hold || 4) * 1.6); }
    else if (m < goal * 1.08 && this.scale < 1) { if (++this.good > this.hold) { this.scale = Math.min(1, this.scale * 1.09); this.good = 0; } } else this.good = 0;
  }

  // ------------------------------------------------------------ カメラ
  /** 板で隠れていない範囲 */
  #visible() { const [w, h] = this.css, i = this.insetNow; return { w: Math.max(40, w - i.l - i.r), h: Math.max(40, h - i.t - i.b), sx: (i.l - i.r) / w, sy: (i.b - i.t) / h }; }
  camera(t) {
    const V = this.#visible(), [, H] = this.css, d = this.live ? this.#watch(V.w / V.h) : this.director.at(t, V.w / V.h); this.auto = d.at; let c = { at: d.at, az: d.az, el: d.el, dist: d.dist, fov: d.fov, aperture: d.aperture };
    const f = this.free;
    if (f) { if (f.follow) for (let i = 0; i < 3; i++) f.at[i] = d.at[i] + f.off[i]; c = { ...f, at: [...f.at], aperture: clamp(f.dist * 0.0034, 0.1, 0.6) }; }
    else if (this.back) { const u = ease(clamp((performance.now() - this.back.p) / 900, 0, 1)), b = this.back.c; if (u >= 1) this.back = null; else { let da = (c.az - b.az) % (2 * Math.PI); if (da > Math.PI) da -= 2 * Math.PI; if (da < -Math.PI) da += 2 * Math.PI; c = { at: c.at.map((x, i) => mix(b.at[i], x, u)), az: b.az + da * u, el: mix(b.el, c.el, u), dist: Math.exp(mix(Math.log(b.dist), Math.log(c.dist), u)), fov: mix(b.fov, c.fov, u), aperture: mix(b.aperture, c.aperture, u) }; } }
    this.raw = c; Director.eye(c, this.tmp ??= [0, 0, 0]); this.eye.set(...this.tmp); this.target.set(...c.at);
    const m = this.live ? this.#dusk() : mood(t, this.lit), focus = this.focusAt ? Math.max(4, this.depthOf(this.focusAt)) : c.dist;
    return { cam: { eye: this.eye, target: this.target, fov: (2 / DEG) * Math.atan((Math.tan((c.fov * DEG) / 2) * H) / V.h), focus, aperture: c.aperture * this.look.aperture, shift: [V.sx, V.sy], ev: m.ev + this.look.ev }, m };
  }
  // ------------------------------------------------------------ 触って遊ぶ
  /** 裏方(Worker)と、足した球を描く用意をしておく。何度呼んでもよい */
  prepare() {
    if (this.wait) return this.wait;
    const link = (this.link = new LiveLink(this.world, this.home.buffer, { onEvents: (e) => { if (this.live) this.sound.strike(e, this.live.rate, this.pan3); }, onFail: () => { this.link = this.wait = null; if (this.live) { this.leave(); this.broken?.(); } } }));
    return (this.wait = Promise.all([link.ready, this.e.balls.prepare()]).then(() => link, (e) => { this.link = this.wait = null; throw e; }));
  }
  /** 装置に手を出せるようにする。動いている最中なら、いま見えている瞬間から続ける */
  async touch() {
    const link = await this.prepare(), going = this.playing, t = clamp(this.t, 0, this.home.ms), done = t >= this.home.ms - 1, mid = t > READY && !done; if (!this.raw) this.camera(this.t);
    this.pause(); if (!(await link.sync('enter', t, mid))) return false; if (done) link.do('reset', true);
    const L = (this.live = { link, seen: -1, same: false, t, over: !mid, view: 'auto', rate: mid && !going ? 0 : 1, dusk: t > this.litAt ? 1 : 0, lit: 0, calm: 0, wait: done ? 300 : 0, go: 0, used: 0, hold: false }); if (L.over) this.#swing(); this.free = null; this.focusAt = null; this.still = 0; this.key = ''; this.frames.length = 0; this.sound.begin(L.rate); return true;
  }
  /** 記録の再生に戻る */
  leave() { if (!this.live) return; this.back = { c: this.raw, p: performance.now() }; this.link?.ops.splice(0); this.live = null; this.paused = false; this.free = null; this.focusAt = null; this.sound.stop(); this.t = PRE; this.still = 0; this.key = ''; this.last = 0; }
  /** 並べ直す。go なら、並んだところで出発させる */
  again(go) { const L = this.live; L.link.do('reset', true); L.go = go ? 950 : 0; L.lit = 0; L.calm = 0; L.wait = 300; if (L.rate === 0) this.setRate(1); if (!L.over) { L.over = true; this.#swing(); } }
  setRate(r) { this.live.rate = r; this.sound.setRate(r); }
  setView(v) { const L = this.live; L.view = v; if (v === 'over' && !L.over) { L.over = true; this.#swing(); } }
  /** いまの構図から、次の構図へなめらかにつなぐ */
  #swing() { if (!this.free) this.back = { c: this.raw, p: performance.now() }; }
  /** 連鎖を追いかけるカメラ。動いていないあいだは、机の全体を見せる */
  #watch(aspect) { const L = this.live; return L.over ? overview(aspect) : this.director.at(L.t, aspect); }
  /** 連鎖が動きだしたら、カメラを先頭へ向かわせる。明かりがともったら、そのまましばらく眺める */
  #chase(dt, fresh) {
    const L = this.live, H = L.link.state, end = this.home.ms + POST; if (L.wait > 0) { L.wait -= dt; return; } if (L.view !== 'auto' || L.hold) return; let goal = -1; // wait: 並べ直しが裏方に伝わるまでの、古い知らせを聞き流す
    if (L.lit > 0 && L.lit < GLOW) goal = Math.min(end, this.litAt + L.lit); else if (H[AT.leading]) goal = H[AT.lead];
    if (goal < 0) { L.calm += dt; if (L.calm > IDLE && !L.over && !this.free) { L.over = true; this.#swing(); } return; }
    L.calm = 0; if (L.over || Math.abs(goal - L.t) > TURN) { if (!fresh || performance.now() - L.used < 700) return; /* 続けて触っているあいだは、指の下の物が逃げないように、カメラを動かさない */ L.over = false; L.t = goal; this.#swing(); } else L.t += clamp((goal - L.t) * (1 - Math.exp(-dt / 220)), -4 * dt, 4 * dt);
  }
  /** 電球がともったら部屋を暗くし、しばらく眺めたら、また昼の明るさに戻して遊べるようにする */
  #dusk() { const s = ease(this.live.dusk); return { day: 1 + (0.105 - 1) * s, sunK: 1 + (0.16 - 1) * s, ev: 0.85 * s }; }
  /** その場で動く世界の 1 コマ。絵が変わったかを返す */
  #step(dt) {
    const L = this.live, k = L.link, ms = this.paused ? 0 : Math.min(50, dt); if (L.go && (L.go -= ms) <= 0) { L.go = 0; k.do('start'); } k.frame(ms * L.rate, ms);
    const H = k.state, lit = H[AT.lit] === 1; L.lit = lit ? L.lit + ms : 0; const was = L.dusk; L.dusk = clamp(L.dusk + (lit && L.lit < GLOW ? ms / 1500 : -ms / 3200), 0, 1);
    const same = H[AT.resting] === 1 || H[AT.frozen] === 1, fresh = k.serial !== L.seen, moved = fresh && !(same && L.same); if (fresh) { L.seen = k.serial; L.same = same; } this.#chase(ms, fresh); if (moved) this.e.setLive(H, ms / 1000); this.sound.roll(H, L.rate, this.pan3); return moved || was !== L.dusk;
  }
  /** 画面の点(CSS px)を通る光線: [出発点, 向き, 1cm 先での 1 画素の大きさ] */
  ray(x, y) {
    const [w, h] = this.css, v = this.e.view, P = v.projectionMatrix.elements, d = new THREE.Vector3((2 * x / w - 1 + P[8]) / P[0], (1 - 2 * y / h + P[9]) / P[5], -1).transformDirection(v.matrixWorld);
    return [new THREE.Vector3().setFromMatrixPosition(v.matrixWorld).toArray(), d.toArray(), 2 / (P[5] * h)];
  }
  /** 空間の点が、画面のどこ(CSS px)に見えるか。カメラの後ろなら null */
  project(p) { const [w, h] = this.css, v = this.e.view, q = new THREE.Vector3(...p).applyMatrix4(v.matrixWorldInverse); if (q.z > -1) return null; q.applyMatrix4(v.projectionMatrix); return [(q.x * 0.5 + 0.5) * w, (0.5 - q.y * 0.5) * h]; }
  /** 球を落とす高さ。画面で見て、ほどよく上から落ちてくるように */
  lift() { const c = this.raw; return clamp(0.28 * 2 * Math.tan((c.fov * DEG) / 2) * c.dist, 6, 18); }

  /** カメラの向きに沿った奥行き */
  depthOf(p) { const d = this.target.clone().sub(this.eye).normalize(); return new THREE.Vector3(...p).sub(this.eye).dot(d); }
  /** 画面の点(CSS px)に写っている物の、空間での位置 */
  pick(x, y) {
    const [w, h] = this.css, u = clamp(x / w, 0, 1), q = clamp(1 - y / h, 0, 1), z = this.e.post.depthAt(u, q); if (!(z < 600)) return null;
    const v = this.e.view, P = v.projectionMatrix.elements; return new THREE.Vector3(((2 * u - 1 + P[8]) * z) / P[0], ((2 * q - 1 + P[9]) * z) / P[5], -z).applyMatrix4(v.matrixWorld).toArray();
  }

  /** 自由視点へ。いまの構図からそのまま続ける */
  takeOver() {
    if (this.free) return this.free; this.camera(this.t); const c = this.raw, d = this.auto; this.back = null; // 触って遊んでいるあいだは、指の下の物が逃げないように、追いかけない
    return (this.free = { at: [...c.at], off: c.at.map((x, i) => x - d[i]), az: c.az, el: c.el, dist: c.dist, fov: c.fov, follow: !this.live, aim: { az: c.az, el: c.el, dist: c.dist } });
  }
  release() { if (!this.free) return; this.back = { c: this.raw, p: performance.now() }; this.free = null; this.focusAt = null; this.still = 0; }
  orbit(dx, dy) { const a = this.takeOver().aim, k = 0.0052 * (400 / Math.max(300, Math.min(...this.css))); a.az -= dx * k; a.el = clamp(a.el + dy * k, 0.02, 1.5); }
  zoom(k) { const a = this.takeOver().aim; a.dist = clamp(a.dist * k, 9, 300); }
  pan(dx, dy) {
    const f = this.takeOver(), k = (2 * Math.tan((f.fov * DEG) / 2) * f.dist) / this.#visible().h, ca = Math.cos(f.az), sa = Math.sin(f.az), se = Math.sin(f.el), ce = Math.cos(f.el), mv = [-dx * k * ca - dy * k * sa * se, dy * k * ce, dx * k * sa - dy * k * ca * se], lo = [-118, 0, -44], hi = [118, 62, 44];
    for (let i = 0; i < 3; i++) { const x = clamp(f.at[i] + mv[i], lo[i], hi[i]), m = x - f.at[i]; f.at[i] = x; f.off[i] += m; }
  }
  /** 指した物へ寄って、そこを中心に回れるようにする */
  goTo(p) { const f = this.takeOver(); f.follow = false; f.to = p.map((x, i) => clamp(x, [-118, 0, -44][i], [118, 62, 44][i])); }
  #moveFree(dt) {
    const f = this.free; if (!f) return; const u = 1 - Math.exp(-dt / 70), a = f.aim; f.az += (a.az - f.az) * u; f.el += (a.el - f.el) * u; f.dist *= (a.dist / f.dist) ** u;
    if (f.to) { let far = 0; for (let i = 0; i < 3; i++) { f.at[i] += (f.to[i] - f.at[i]) * u; far = Math.max(far, Math.abs(f.to[i] - f.at[i])); } if (far < 0.01) f.to = null; }
    // 部屋の中・机の上から出ない
    const e = Math.cos(f.el), dir = [Math.sin(f.az) * e, Math.sin(f.el), Math.cos(f.az) * e], lo = [ROOM.x0 + 9, 1.6, ROOM.z0 + 12], hi = [ROOM.x1 - 12, ROOM.y1 - 10, ROOM.z1 - 12]; let max = 1e9;
    for (let i = 0; i < 3; i++) { if (dir[i] > 1e-4) max = Math.min(max, (hi[i] - f.at[i]) / dir[i]); else if (dir[i] < -1e-4 && i !== 1) max = Math.min(max, (lo[i] - f.at[i]) / dir[i]); }
    if (f.dist > max) f.dist = Math.max(6, max); const need = Math.asin(clamp((1.6 - f.at[1]) / f.dist, -1, 1)); if (f.el < need) f.el = need;
  }

  // ------------------------------------------------------------ 1 コマ
  start() { const f = (now) => { this.raf = requestAnimationFrame(f); this.frame(now); }; this.raf = requestAnimationFrame(f); }
  frame(now) {
    if (this.busy) return; const dt = this.last ? now - this.last : 16; if (dt < 11 && (this.playing || this.live)) return; this.last = now; this.n++;
    const run = this.live ? this.#step(dt) : this.playing; // 絵が動いているか
    if (this.playing) { const c = this.clock; this.t = c.t + Math.max(0, now - c.p) * c.rate; if (this.t >= this.end) { this.t = this.end; this.pause(); this.ended?.(); } }
    // 板の出入りに合わせて、なめらかに構図をずらす
    let moving = false; for (const k in this.inset) { const d = this.inset[k] - this.insetNow[k]; if (Math.abs(d) > 0.4) { this.insetNow[k] += d * (1 - Math.exp(-Math.min(50, dt) / 90)); moving = true; } else this.insetNow[k] = this.inset[k]; }
    this.#moveFree(Math.min(60, dt)); const { cam, m } = this.camera(this.t), e = this.e; e.day = m.day; e.sunK = m.sunK;
    const key = [...cam.eye.toArray(), ...cam.target.toArray(), cam.fov, cam.focus, cam.aperture, cam.ev, ...cam.shift, this.t, this.look.shutter, this.W, this.H, m.day].map((x) => Math.round(x * 2000)).join();
    if (key !== this.key || run || this.back || moving) { this.key = key; this.still = 0; this.since = now; }
    if (run) this.#adapt(dt);
    if (run || this.still === 0 && now - (this.since ?? now) < 90) this.#draw(cam);
    else if (this.still < STILL) { this.#sample(cam, this.still, this.W, this.H, { hold: this.still < 5 || (this.still < 24 && this.still % 3 !== 2) }); this.still++; }
    if (this.playing) this.sound.update(this.pan3, 0.28);
    for (const f of this.listeners) f(this);
  }
  /** 動いているあいだの 1 枚。解像度は自動で決まる */
  #draw(cam) { const w = Math.max(64, Math.round((this.W * this.scale) / 2) * 2), h = Math.max(64, Math.round((this.H * this.scale) / 2) * 2); Object.assign(this.e.q, this.lite); if (!this.live) this.e.setTime(Math.max(0, this.t)); this.e.render(cam, w, h, { noise: this.n % 64, size: [this.W, this.H], sharp: this.scale > 0.97 ? 0 : 0.12 + 0.25 * (1 - this.scale) }); }
  /** 重ね撮りの 1 枚: 画素の中の位置・絞りの中の位置・露光中の時刻を、毎回少しずつ変える */
  #sample(cam, i, w, h, opt = {}) {
    const [a, b] = spread(i), l = disk([(a * 7.13 + 0.31) % 1, (b * 5.71 + 0.77) % 1]), s = this.look.shutter, u = ((i * 0.6180339887) % 1) - 0.5, R = cam.aperture / 2;
    Object.assign(this.e.q, this.full); if (opt.tile) this.e.q.mirror = 1; if (!this.live && (s > 0 || i === 0)) this.e.setTime(Math.max(0, this.t + s * u * this.gravity));
    this.e.render({ ...cam, lens: [l[0] * R, l[1] * R] }, w, h, { accum: { i }, jitter: [a - 0.5, b - 0.5], noise: i, size: [w, h], ...opt });
  }
  /** 音の左右と遠近: いまのカメラから見た向き */
  pan3 = (x, z) => { const e = this.eye, dx = x - e.x, dz = z - e.z, fx = this.target.x - e.x, fz = this.target.z - e.z, d = Math.hypot(dx, dz) || 1, f = Math.hypot(fx, fz) || 1; return [clamp(((dx * -fz + dz * fx) / d / f) * 1.4, -1, 1), clamp(1.25 - d / 170, 0, 1)]; };

  // ------------------------------------------------------------ 写真
  /** 画面と同じ構図を W × H で撮る。大きな絵は小さく区切って、1 枚ずつ重ね撮りしながら仕上げる */
  async photo(W, H, { samples = 96, onStep = () => {}, stop = () => false } = {}) {
    this.busy = true; const e = this.e, gl = e.gl; let out;
    try {
      const { cam, m } = this.camera(this.t), rest = () => new Promise((r) => setTimeout(r, 0)); e.day = m.day; e.sunK = m.sunK; cam.shift = [0, 0]; cam.fov = this.raw.fov; if (W / H < this.css[0] / this.css[1]) cam.fov = (2 / DEG) * Math.atan((Math.tan((cam.fov * DEG) / 2) * (this.#visible().w / this.#visible().h)) / (W / H)); cam.eye = cam.eye.clone(); cam.target = cam.target.clone();
      // にじみは画面全体に広がるので、先に小さな全体像から作っておく
      const k = Math.min(1, 900 / Math.max(W, H)), sw = Math.round((W * k) / 2) * 2, sh = Math.round((H * k) / 2) * 2; for (let i = 0; i < 16; i++) { this.#sample(cam, i, sw, sh, { hold: i < 15, keepBloom: i === 15 }); if (i % 4 === 3) await rest(); }
      const size = Math.min(1024, Math.max(W, H)), edge = 32, nx = Math.ceil(W / size), ny = Math.ceil(H / size), c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d'); let done = 0;
      for (let ty = 0; ty < ny; ty++) for (let tx = 0; tx < nx; tx++) {
        const x0 = tx * size, y0 = ty * size, w = Math.min(size, W - x0), h = Math.min(size, H - y0), tw = w + 2 * edge, th = h + 2 * edge, tile = { W, H, x: x0 - edge, y: y0 - edge }; out = this.#target(out, tw, th);
        for (let i = 0; i < samples; i++) { this.#sample(cam, i, tw, th, { tile, hold: i < samples - 1, out, grain: 0.02 }); onStep(++done / (nx * ny * samples)); if (i % 2) await rest(); if (stop()) return null; }
        const px = new Uint8Array(w * h * 4); gl.readRenderTargetPixels(out, edge, edge, w, h, px); const img = new ImageData(w, h); for (let y = 0; y < h; y++) img.data.set(px.subarray((h - 1 - y) * w * 4, (h - y) * w * 4), y * w * 4); g.putImageData(img, x0, H - y0 - h);
      }
      return await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.96));
    } finally { out?.dispose(); this.busy = false; this.still = 0; this.key = ''; this.last = 0; }
  }
  #target(t, w, h) { if (t && t.width === w && t.height === h) return t; t?.dispose(); return new THREE.WebGLRenderTarget(w, h, { type: THREE.UnsignedByteType, format: THREE.RGBAFormat, depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }); }
}
