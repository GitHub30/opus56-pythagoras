// その場で遊ぶための装置。Node(検証)と Worker(本番)で同じものが動く。
//
// 装置を、力の受け渡しで並ぶ 6 つの区間に分ける。
//   球が転がる → (銅鑼) → 札の列 → 打ち上げ → 重りが下りる → ゆりかごと鋼球
// それぞれの区間は、次のどちらかの状態にある。
//   なぞる(taped) … だれも手を出していないあいだ。前の区間から力が届いたら、記録済みの軌道どおりに動く
//   ほどく(free)  … 足した球が触れる直前、または指でつまんだ瞬間から。姿勢と速さを引き継ぎ、以後はその場で計算する
// ほどけるのは触られた区間だけなので、札の列のどこに球を落としても、その先の仕掛けは最後まで働く。
// 足した球と、皿の回路・電球・巻物は、いつもその場で計算している。
import { Sim } from '../physics/sim.js';
import { Q, V } from '../machine/vec.js';
import { ROOM } from '../machine/dress.js';
import { SURFACES } from '../tape/recorder.js';
import { POS_V, ROT_T } from '../tape/tape.js';
import { buildSolids } from './solids.js';
import { KINDS, MAX, HEAD, STRIDE, BALL } from './kinds.js';
export { KINDS, MAX, HEAD, STRIDE, BALL };

const G = { machine: 1, look: 2, user: 4, free: 8, rail: 16, box: 32, ray: 64 }, mask = (member, filter = 0xffff) => ((member << 16) | filter) >>> 0;
const DT = 0.001, SLOW = 0.002; // 刻み幅(秒)。計算が間に合わない端末では倍にする
const FREE = /^(dom\d|grow[0-4]|red$|marble|ballA$|ballB$)/; // どこにも留まっていない物
const READY = 900, PULL = 1000; // 記録の中で、すべてが落ち着いて出発を待っている時刻と、ピンが下がりはじめる時刻(ミリ秒)
const CALM = 40; // 何も動かないまま、見回り(10 歩ごと)をこの回数だけ過ごしたら、剛体の計算を休む
const HANG = /^(gong|cradle|bucket)/, SOOTHE = 5; // 吊られて揺れる物は、だれも触れずにこの秒数が過ぎたら、軸の摩擦を強めて静める
/** 区間がほどけているとき、連鎖がどこまで進んだかを測る目印の球 */
const LEAD = { run: ['ballA'], toss: ['red'], pour: ['marble0', 'bucket'], swing: ['ballB'] };
const ZERO = { x: 0, y: 0, z: 0 }, RAIL = { sound: 'rail' };

/** 区間 */
const PARTS = [['run', /^(pin|ballA)$/], ['gong', /^gong$/], ['row', /^dom/], ['toss', /^(grow|seesaw|red)/], ['pour', /^(latch|marble|bucket|stopper)/], ['swing', /^(cradle|ballB)/]];
/** 力の受け渡し。from の記録が時刻 at になったら、次の区間 to も同じ時刻からなぞりはじめる。to がもうほどけていたら、触れる直前 hit に from もほどく */
const LINKS = [{ from: 'run', to: 'gong', at: 4096 }, { from: 'run', to: 'row', at: 5925 }, { from: 'row', to: 'toss', at: 9332 }, { from: 'toss', to: 'pour', at: 10700, hit: 10828 }, { from: 'pour', to: 'swing', at: 19476 }];
const TOSS = 9340, SWING = 19480, LIFT = 1.1; // その場で計算した札が次の板を叩いたとき・止め具が上がりきったときに、なぞりはじめる時刻。LIFT は止め具の上がった高さ
const len3 = (x, y, z) => Math.sqrt(x * x + y * y + z * z);

export class Live {
  constructor(RAPIER, world, tape, { dt = DT } = {}) {
    this.R = RAPIER; this.world = world; this.tape = tape; this.fine = dt;
    const s = (this.sim = new Sim(RAPIER, world, { live: true, dt })), { look, kiss, rail, tip } = buildSolids(world, world.bodies.filter((b) => FREE.test(b.id)));
    for (const [list, g] of [[look, mask(G.look, G.user | G.free)], [kiss, mask(G.look, G.user)], [rail, mask(G.rail, G.box)], [tip, mask(G.rail, G.ray)]]) s.addFixed(list.map((c) => ({ shape: c.shape, size: c.size, verts: c.verts, tris: c.tris, pos: c.pos, rot: c.rot, sound: c.sound, mu: c.mu, e: c.e, mute: true, groups: g })));
    this.machine = s.bodies.filter((r) => r.def.type !== 'fixed'); this.n = this.machine.length; this.pose = new Float64Array(this.n * STRIDE); this.from = null; this.blend = 1;
    this.parts = PARTS.map(([id]) => ({ id, bodies: [], events: [], rolls: [] })); this.part = Object.fromEntries(this.parts.map((p) => [p.id, p]));
    this.machine.forEach((r, i) => {
      const free = FREE.test(r.id); this.#groups(r, mask(G.machine | (free ? G.free : 0) | (free && !r.ball ? G.box : 0))); r.track = tape.byId.get(r.id); r.at = i * STRIDE; r.reach = this.#reach(r.def); r.arm = r.reach * r.reach; [r.t0, r.t1] = busy(r.track);
      r.part = this.part[PARTS.find(([, re]) => re.test(r.id))[0]]; r.part.bodies.push(r);
    });
    for (const p of this.parts) p.end = Math.min(tape.ms, Math.max(...p.bodies.map((r) => r.t1)));
    this.red = s.byId.get('red'); this.stopper = s.byId.get('stopper'); this.lift = this.stopper.def.pos[1] + LIFT;
    const order = (id) => this.parts.indexOf(s.byId.get(id)?.part); for (const e of tape.events) if (e.type === 'hit' && e.t > READY && e.a !== 'scroll') this.parts[Math.max(order(e.a), order(e.b), 0)].events.push(e); // 音のもとになる出来事を区間に分ける。電球と巻物の分は、その場で起こる
    this.switch = tape.events.filter((e) => e.type === 'circuit'); this.litTape = tape.events.find((e) => e.flag === 'lit').t; for (const r of tape.rolls) s.byId.get(r.id).roll = r;
    this.paths = new Map(Object.values(LEAD).flat().map((id) => { const b = tape.byId.get(id), [a, z] = busy(b), out = [], p = [0, 0, 0]; for (let t = a; t <= z; t += 40) { tape.position(b, t, p); out.push([t, ...p]); } return [id, out]; }));
    this.rails = this.#centers(); this.balls = []; this.strays = []; this.serial = 0; this.events = []; this.acc = 0; this.load = 0; this.aim = null; this.hand = null; this.lead = READY; this.leading = false; this.still = false;
    this.reset(false);
  }
  #groups(r, g) { for (let i = 0; i < r.body.numColliders(); i++) r.body.collider(i).setCollisionGroups(g); }
  #reach(def) { let m = 0; for (const c of def.colliders) { const p = c.pos ?? [0, 0, 0], k = c.shape === 'box' ? V.len(c.size) / 2 : c.shape === 'ball' ? c.r : c.shape === 'cyl' ? Math.hypot(c.r, c.h / 2) : 3; m = Math.max(m, V.len(p) + k); } return m; }
  /** 2 本 1 組のレールの、球が乗る中心線(指さしを吸い付けるため)。傾きの急な所は、走っていない球は乗れずに落ちるので除く */
  #centers() {
    const out = [], W = this.world.wires; for (let k = 0; k + 1 < W.length; k += 2) {
      const L = W[k].pts, R = W[k + 1].pts, n = Math.min(L.length, R.length) / 3;
      for (let i = 3; i < n - 3; i += 3) { const a = [0, 1, 2].map((c) => L[i * 3 + c]), b = [0, 1, 2].map((c) => R[i * 3 + c]), t = V.norm([0, 1, 2].map((c) => L[i * 3 + 3 + c] - L[i * 3 - 3 + c])), side = V.sub(b, a), g = V.len(side); let up = V.norm(V.cross(side, t)); if (up[1] < 0) up = V.mul(up, -1); if (up[1] > 0.92) out.push({ p: V.lerp(a, b, 0.5), up, g }); }
    } return out;
  }

  // ------------------------------------------------------------ はじめの状態
  /** 装置を並べ直し、足した球を片づける。smooth なら、いまの姿勢から元の姿勢へすべらせて見せる */
  reset(smooth = true) {
    if (smooth) { this.from = Float64Array.from(this.pose); this.blend = 0; }
    this.release(); this.sim.hand = null; for (const b of [...this.balls]) smooth ? this.#fade(b) : this.#drop(b); this.enter(READY, false);
  }
  /** 記録の時刻 t(ミリ秒)の姿から始める。going は、装置が動いている最中かどうか */
  enter(t, going) {
    const s = this.sim, { tape, part } = this, T = Math.min(tape.ms, Math.max(READY, t)), { Fixed, Dynamic } = this.R.RigidBodyType;
    const home = T >= LINKS[3].hit ? part.pour : part.toss; if (this.red.part !== home) this.#adopt(home); // 赤い球は、受け皿に落ちたら次の区間のもの
    for (const p of this.parts) { const L = LINKS.find((l) => l.to === p.id); p.free = false; p.started = L ? T >= L.at : T > PULL; p.T = T; p.run = going && p.started && T < p.end; p.ei = p.events.findIndex((e) => e.t > T); if (p.ei < 0) p.ei = p.events.length; }
    this.passed = LINKS.map((l) => T >= (l.hit ?? l.at)); this.touched = false; this.strays.length = 0; s.pairs.clear(); s.events.length = 0; s.melt.length = 0; s.pinned = true; s.setTime(T / 1000); s.ruleDone.fill(T > SWING); this.sw = -1;
    // 札だけは、まだ倒れていなければ「眠っている動く物」にしておく(ほどくときに 121 枚を起こさずに済む)。ほかは動かない物として置き、記録どおりに置き直していく
    for (const r of this.machine) { r.frozen = false; r.kept = false; r.taped = true; r.began = r.t0 <= T; r.ended = false; const nap = r.part.id === 'row' && !r.began; if (r.def.type === 'dynamic') r.body.setBodyType(nap ? Dynamic : Fixed, false); if (nap) r.taped = false; this.#pose(r, T); }
    this.#lull(this.machine.filter((r) => !r.taped)); this.#lampAt(T); this.calm = CALM + 1; this.stale = false; this.busyAt = s.tau; this.soothed = undefined; this.lead = T; this.leading = false;
  }
  #adopt(p) { const r = this.red, i = r.part.bodies.indexOf(r); r.part.bodies.splice(i, 1); p.bodies.push(r); r.part = p; }
  #lampAt(T) {
    const { lamp, scroll } = this.sim, { tape } = this; Object.assign(lamp, { T: tape.scalar('lampT', T), lit: T >= this.litTape, on: false, since: 0 }); this.litAt = lamp.lit ? this.litTape : -1; this.sim.tapeOn = false; this.#switch(T);
    if (this.sim.tapeOn) { lamp.on = true; lamp.since = (this.switch[this.sw].t) / 1000; } const len = tape.scalar('scroll', T); Object.assign(scroll, { s: len, v: Math.max(0, tape.scalar('scroll', T + 2) - len) / 0.002, go: lamp.lit ? this.litTape / 1000 + 0.25 : -1, done: len >= scroll.len - 1e-3 });
  }
  #switch(T) { while (this.sw + 1 < this.switch.length && this.switch[this.sw + 1].t <= T) this.sim.tapeOn = this.switch[++this.sw].on; }
  /**
   * 並べた札をいっせいに眠らせる(眠っている物には計算がかからない)。
   * 前後に 1 歩ずつ空回しする。前の 1 歩で接触を求め、後の 1 歩で「眠った」ことを島の管理に伝える。
   * 後の 1 歩を省くと、次に起こしたとき、机の支えが数ミリ秒だけ抜けて沈む。
   */
  #lull(list) {
    const s = this.sim, idle = () => { s.w.step(s.queue); s.queue.drainContactForceEvents(() => {}); }, still = (b) => { b.setLinvel(ZERO, false); b.setAngvel(ZERO, false); };
    for (const r of list) still(r.body); idle(); for (const r of list) { still(r.body); r.body.sleep(); } idle();
  }
  /** 記録の時刻 T の姿勢に置く */
  #pose(r, T) {
    const p = [0, 0, 0], q = [0, 0, 0, 1], P = this.pose, o = r.at; this.tape.position(r.track, T, p); this.tape.rotation(r.track, T, q); P[o] = p[0]; P[o + 1] = p[1]; P[o + 2] = p[2]; P[o + 3] = q[0]; P[o + 4] = q[1]; P[o + 5] = q[2]; P[o + 6] = q[3];
    r.body.setTranslation({ x: p[0], y: p[1], z: p[2] }, false); r.body.setRotation({ x: q[0], y: q[1], z: q[2], w: q[3] }, false);
  }

  // ------------------------------------------------------------ なぞる
  /** 区間 p を、記録の時刻 t からなぞりはじめる */
  #go(p, t) { if (p.free || p.started) return; p.started = p.run = true; p.T = t; p.ei = p.events.findIndex((e) => e.t > t); if (p.ei < 0) p.ei = p.events.length; }
  #trace(ms) {
    const now = this.sim.tau * 1000;
    for (const p of this.parts) {
      if (p.free || !p.run) continue; const T = (p.T = Math.min(this.tape.ms, p.T + (p.even ? 0 : ms))); p.even = false; this.stale = true;
      for (const r of p.bodies) { if (T < r.t0 || r.ended) continue; if (!r.began) { r.began = true; if (r.body.isDynamic()) r.body.setBodyType(this.R.RigidBodyType.Fixed, false); r.taped = true; } this.#pose(r, T); if (T >= r.t1) r.ended = true; }
      for (; p.ei < p.events.length && p.events[p.ei].t <= T; p.ei++) this.events.push({ ...p.events[p.ei], t: now / 1000 });
      if (p.id === 'swing') this.#switch(T);
      for (let i = 0; i < LINKS.length; i++) {
        const l = LINKS[i]; if (l.from !== p.id || this.passed[i]) continue; const to = this.part[l.to]; if (T >= l.at && !to.run) { this.#go(to, T); to.even = to.run && this.parts.indexOf(to) > this.parts.indexOf(p); } if (T < (l.hit ?? l.at)) continue; // even: この回のうちに順番が回ってくるので、二重に進めない
        this.passed[i] = true; if (to.free) { this.loosen(p); break; } if (l.to === 'pour') this.#adopt(to);
      }
      if (p.run && T >= p.end) { p.run = false; if (T >= this.tape.ms) this.loosen(p); } // 記録が終わっても揺れているものは、その場の計算に引き継いで自然に止める
    }
    const { toss, pour, swing } = this.part; void toss; if (pour.free && !swing.free && !swing.started && this.stopper.body.translation().y > this.lift) this.#go(swing, SWING); // 止め具がその場の計算で上がったとき
  }
  /** なぞるのをやめ、いまの姿勢と速さから、その場の計算に引き継ぐ。区間を書かなければ全部 */
  loosen(p) {
    if (!p) { for (const q of this.parts) this.loosen(q); return; }
    if (p.free) return; const { sim: s, tape } = this, T = p.T, { Dynamic } = this.R.RigidBodyType, v = [0, 0, 0], x = [0, 0, 0], a = [0, 0, 0, 1], b = [0, 0, 0, 1], run = p.run; p.free = true; p.run = false; this.touched = true; this.calm = 0;
    if (p.id === 'run') { s.pinned = false; for (const m of s.movers) m.t0 = p.started ? s.tau - (T - PULL) / 1000 : Infinity; } if (p.id === 'swing') s.tapeOn = null; if (p.id === 'pour') s.ruleDone.fill(T > SWING);
    for (const r of p.bodies) {
      if (r.def.type !== 'dynamic') { r.taped = false; continue; } if (!r.taped) continue; r.taped = false; let sp = 0, om = [0, 0, 0];
      if (run && r.began && !r.ended) { tape.position(r.track, T, x, v); sp = V.len(v); tape.rotation(r.track, Math.max(0, T - 2), a); tape.rotation(r.track, T + 2, b); const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2], b[3] - a[3]], q = 2 / 0.004; om = [q * (d[0] * a[3] - d[3] * a[0] - (d[1] * a[2] - d[2] * a[1])), q * (d[1] * a[3] - d[3] * a[1] - (d[2] * a[0] - d[0] * a[2])), q * (d[2] * a[3] - d[3] * a[2] - (d[0] * a[1] - d[1] * a[0]))]; }
      const go = sp > 0.4 || V.len(om) > 0.08; if (!go && r.def.freeze && this.#fallen(r)) { s.fix(r); continue; } // 倒れて止まった札は、固めておく
      // 眠らせるのは丸ごとの組でないと働かない(一部だけを眠らせると、机との接触を見失って落ちていく)。だから、起こしたまま渡して自然に眠らせる
      const B = r.body; B.setBodyType(Dynamic, true); B.wakeUp(); B.setLinvel(go ? { x: v[0], y: v[1], z: v[2] } : ZERO, true); B.setAngvel(go ? { x: om[0], y: om[1], z: om[2] } : ZERO, true);
    }
  }
  #fallen(r) { const q = r.body.rotation(); return 1 - 2 * (q.x * q.x + q.z * q.z) < 0.9; }
  /** 出発のピンを下げる */
  start() {
    const p = this.part.run; if (p.started) return false; if (!p.free) { this.#go(p, p.T); return true; }
    p.started = true; for (const m of this.sim.movers) m.t0 = this.sim.tau + (PULL - READY) / 1000; this.calm = 0; return true;
  }

  // ------------------------------------------------------------ 指さす・落とす・つまむ
  /** 光線が最初に当たる所。レールは細くて指しにくいので、px(その距離 1cm あたりの 1 画素の大きさ)で近い所へ吸い付ける */
  pick(o, d, px = 0, skip = null) {
    const s = this.sim, w = s.w; if (this.stale && this.calm > CALM) { w.step(s.queue); s.queue.drainContactForceEvents(() => {}); this.stale = false; } // なぞって動かした分を、当たりを探す木に伝える
    const hit = w.castRayAndGetNormal(new this.R.Ray({ x: o[0], y: o[1], z: o[2] }, { x: d[0], y: d[1], z: d[2] }), 900, true, undefined, mask(0xffff), undefined, skip?.body), t = hit ? hit.timeOfImpact : Infinity; let best = null;
    if (px) { let near = 15; for (const c of this.rails) { const e = V.sub(c.p, o), u = V.dot(e, d); if (u < 1 || u > t + 1.6) continue; const f = V.sub(e, V.mul(d, u)), m = V.len(f) / (px * u); if (m < near) { near = m; best = c; } } }
    if (!hit) return best && { p: best.p, n: best.up, rail: best, rec: null, c: RAIL, t: V.dot(V.sub(best.p, o), d) };
    const info = s.colliderInfo.get(hit.collider.handle), rec = info?.rec ?? null, p = V.mad(o, d, t); if (best && !(rec && rec.def.type === 'dynamic' && !rec.ball)) return { p: best.p, n: best.up, rail: best, rec: null, c: RAIL, t };
    return { p, n: [hit.normal.x, hit.normal.y, hit.normal.z], rail: null, rec: rec && rec.def.type === 'dynamic' ? rec : null, c: info?.c ?? null, t };
  }
  /** 半径 r の球を、指した所の真上 h の高さに置くとしたら、中心はどこか */
  #above(k, r, h, skip) {
    let c; if (k.rail) c = V.mad(k.p, k.n, Math.sqrt(Math.max(0.01, (r + 0.1) ** 2 - (k.rail.g / 2) ** 2)) + 0.02);
    else if (k.rec && !k.rec.ball) { const b = k.rec.body.translation(), top = k.p[1] + this.#clear(k, r), f = this.#ahead(k.rec), g = Math.min(1.1, 0.39 + r * 0.62); c = f ? [b.x - f[0] * g, top, b.z - f[1] * g] : [k.p[0] * 0.8 + b.x * 0.2, top, k.p[2] * 0.8 + b.z * 0.2]; } // 札を指したら、その札の上から。立っている札なら、列の進む向きへ倒れるように、後ろの角をねらう(真ん中に落ちると、どちらへ倒れるか分からない)
    else c = V.mad(k.p, k.n, r + 0.04);
    if (k.rail) h = Math.min(h, 2.4); else if (k.c?.sound === 'copper') h = Math.min(h, 4.5); // 針金の上と皿の中へは、跳ね出さないように、低い所からそっと
    const ball = new this.R.Ball(r * 0.96), id = { x: 0, y: 0, z: 0, w: 1 }, w = this.sim.w; for (let i = 0; i < 12 && w.intersectionWithShape({ x: c[0], y: c[1], z: c[2] }, id, ball, undefined, mask(0xffff), undefined, skip?.body); i++) c[1] += r * 0.7; // 隣の札などと重なるなら、抜ける高さまで上げる
    const up = w.castShape({ x: c[0], y: c[1] + 0.05, z: c[2] }, id, { x: 0, y: 1, z: 0 }, ball, 0, h + 1, true, undefined, mask(0xffff), undefined, skip?.body), rise = up ? Math.min(h, Math.max(0, up.time_of_impact ?? up.timeOfImpact ?? 0) - 0.05) : h;
    return { c, top: [c[0], c[1] + Math.max(0, rise), c[2]] };
  }
  /** まだ立っている札から見た、列の次の札の向き */
  #ahead(r) { const m = /^dom(\d+)$/.exec(r.id); if (!m || r.frozen || this.#fallen(r)) return null; const i = +m[1], a = r.def.pos, n = this.sim.byId.get(`dom${i + 1}`) ?? this.sim.byId.get('grow0'), b = n.def.pos, l = Math.hypot(b[0] - a[0], b[2] - a[2]); return [(b[0] - a[0]) / l, (b[2] - a[2]) / l]; }
  #clear(k, r) { const c = k.rec.body.collider(0), hit = c.castRay(new this.R.Ray({ x: k.p[0], y: k.p[1] + 60, z: k.p[2] }, { x: 0, y: -1, z: 0 }), 60, true); return (hit >= 0 ? 60 - hit : 0) + r + 0.05; }

  /** 指した所へ球を落とす */
  tap(o, d, px, kind, h) { const k = this.pick(o, d, px); if (!k) return null; const { top } = this.#above(k, KINDS[kind].r, h, null); return this.#spawn(kind, top); }
  /** 指でつつく。動く物なら横向きに軽くはじき、動かない物なら、たたいた音だけが鳴る */
  poke(o, d, px) {
    const k = this.pick(o, d, px); if (!k) return false; const sound = k.c?.sound ?? k.rec?.def.sound;
    this.events.push({ t: this.sim.tau, at: 0, type: 'hit', a: k.rec?.id ?? 'world', b: 'finger', sa: sound, sb: 'finger', na: k.c?.note, j: 700, x: k.p[0], y: k.p[1], z: k.p[2] }); if (!k.rec) return false; this.#take(k.rec); const b = k.rec.body, f = V.norm([d[0], Math.max(-0.15, d[1] * 0.2), d[2]]), j = b.mass() * (k.rec.ball ? 60 : 34); b.wakeUp(); b.applyImpulseAtPoint({ x: f[0] * j, y: f[1] * j, z: f[2] * j }, { x: k.p[0], y: k.p[1], z: k.p[2] }, true); return true;
  }
  /** 指で触れる物を、その場の計算に切り替える */
  #take(r) { this.calm = 0; if (r.user) return; this.loosen(r.part); this.sim.thaw(r); if (!r.ball && !this.strays.includes(r)) this.strays.push(r); }
  /** 指した物が、つまんで動かせる物か */
  look(o, d, px) { const r = this.pick(o, d, px)?.rec; return r ? (r.ball ? 'ball' : 'part') : null; }
  /** 落ちる所の印だけを出す(マウスを乗せたとき) */
  hover(o, d, px) { if (this.hand) return; const k = o && this.pick(o, d, px); this.aim = k ? { p: k.p, n: k.n } : null; }
  /** 指した物をつまむ */
  pinch(o, d, px, h) {
    const k = this.still ? null : this.pick(o, d, px); this.release(); if (!k?.rec) return null; {
      const r = k.rec; this.#take(r); const b = r.body, pin = !r.user && !FREE.test(r.id), p = b.translation(), q = b.rotation(), at = Q.rot([-q.x, -q.y, -q.z, q.w], V.sub(k.p, [p.x, p.y, p.z]));
      this.hand = { rec: r, at, pin, up: !r.ball && !pin, target: pin ? [...k.p] : [p.x, p.y, p.z], depth: V.dot(V.sub(k.p, o), d), h, half: r.ball ? r.ball.R : this.#tall(r), own: false }; b.wakeUp(); this.sim.hand = this.hand; this.move(o, d, px); return r.ball ? 'ball' : 'part';
    }
  }
  /** 新しい球を手に持って、指した所の上にかまえる */
  hold(o, d, px, kind, h) {
    const k = this.pick(o, d, px); this.release(); if (!k) return null; const { c, top } = this.#above(k, KINDS[kind].r, h, null), rec = this.#spawn(kind, top); this.hand = { rec, at: [0, 0, 0], pin: false, up: false, target: top, depth: 0, h, half: KINDS[kind].r, own: true }; this.sim.hand = this.hand; this.aim = { p: k.p, n: k.n, c }; return 'new';
  }
  /** 手に持った新しい球を、落とさずに片づける */
  cancel() { const h = this.hand; if (h?.own) { this.hand = this.sim.hand = null; this.aim = null; this.#fade(h.rec); } else this.release(); }
  #tall(r) { const c = r.def.colliders[0]; return c.shape === 'box' ? c.size[1] / 2 : 1; }
  move(o, d, px) {
    const h = this.hand; if (!h) return; this.calm = 0;
    if (h.pin) { h.target = V.mad(o, d, h.depth); return; }
    const k = this.pick(o, d, h.rec.ball ? px : 0, h.rec); if (!k) return;
    if (h.own) { const { c, top } = this.#above(k, h.half, h.h, h.rec); h.target = top; this.aim = { p: k.p, n: k.n, c }; if (this.still) h.rec.body.setTranslation({ x: top[0], y: top[1], z: top[2] }, false); return; } // 時を止めているあいだは、計算を通さずに置く
    if (h.rec.ball) { const { c, top } = this.#above(k, h.half, 2.6, h.rec); h.target = top; this.aim = { p: k.p, n: k.n, c }; return; }
    const flat = k.n[1] > 0.5, x = k.p[0] + (flat ? 0 : k.n[0] * 1.6), z = k.p[2] + (flat ? 0 : k.n[2] * 1.6); let y = k.p[1]; // 札を置く所。横の面を指していたら、その手前の足もと
    if (!flat) { const g = this.sim.w.castRay(new this.R.Ray({ x, y: y + 0.5, z }, { x: 0, y: -1, z: 0 }), 90, true, undefined, mask(0xffff), undefined, h.rec.body); y = g ? y + 0.5 - (g.timeOfImpact ?? g.toi) : y - h.half; }
    h.floor = y + h.half + 0.03; h.goal = [x, h.floor + 5.4, z]; this.aim = { p: [x, y, z], n: [0, 1, 0], c: h.goal };
  }
  /** 札は、隣を引っかけない高さまで真上へ抜いてから横へ運ぶ */
  #carry() {
    const h = this.sim.hand; if (!h?.goal || h.put !== undefined) return; const p = h.rec.body.translation(), g = h.goal, far = Math.hypot(g[0] - p.x, g[2] - p.z), top = Math.max(g[1], h.crest ?? 0);
    h.crest = far > 0.6 ? Math.max(h.crest ?? 0, g[1], p.y) : 0; h.target = far < 0.6 ? g : p.y < top - 1.1 ? [p.x, top, p.z] : [g[0], top, g[2]]; // 上げきるまで横へ動かさず、着くまで下ろさない
  }
  release() {
    const h = this.hand; this.hand = null; this.aim = null; if (!h || !h.rec.body.isValid()) { this.sim.hand = null; return; } this.calm = 0;
    if (h.up && h.floor !== undefined) { const v = h.rec.body.linvel(); if (len3(v.x, 0, v.z) < 45) { const g = h.goal ?? h.target; h.target = [g[0], h.floor, g[2]]; h.put = 0.55; return; } } // 札は、そっと置く
    this.sim.hand = null;
  }

  #spawn(kind, p) {
    const K = KINDS[kind], id = `user${++this.serial}`; if (this.balls.length >= MAX) this.#drop(this.#oldest());
    const col = { shape: 'ball', r: K.r, density: K.mass ? 0 : K.density, mu: K.mu, e: K.e, eMax: K.eMax, sound: K.sound, groups: mask(G.user) };
    const a = this.serial * 2.399963, b = this.serial * 1.17, rot = Q.mul(Q.axis([0, 1, 0], a), Q.axis([1, 0, 0], b)); // 木目や模様の向きが、1 個ずつ違うように
    const rec = this.sim.add({ id, type: 'dynamic', pos: p, rot, ball: { r: K.r, crr: K.crr, e: K.thin, k: K.k, mass: K.mass }, ccd: true, sound: K.sound, eddy: K.eddy, conduct: K.conduct, colliders: [col] });
    const used = new Set(this.balls.map((b) => b.slot)); let slot = 0; while (used.has(slot)) slot++; Object.assign(rec, { user: true, kind, slot, born: this.serial, size: 0, fade: 0, ground: -999, gx: 1e9, gy: 0, gz: 0, reach: K.r, arm: K.r * K.r }); this.balls.push(rec); this.calm = 0;
    if (this.balls.filter((b) => !b.fade).length > MAX - 2) this.#fade(this.#oldest()); return rec;
  }
  /** 片づける順番: 床に落ちているもの、つぎに古いもの */
  #oldest() { const L = this.balls.filter((b) => this.hand?.rec !== b && !b.fade), low = L.filter((b) => b.body.translation().y < -20); return (low.length ? low : L).reduce((a, b) => (a.born < b.born ? a : b)); }
  /** その場で止めて、すっと小さくして消す */
  #fade(b) { b.fade = 1; b.body.setEnabled(false); if (this.hand?.rec === b) { this.hand = null; this.aim = null; } if (this.sim.hand?.rec === b) this.sim.hand = null; }
  #drop(rec) { const i = this.balls.indexOf(rec); if (i >= 0) this.balls.splice(i, 1); if (this.hand?.rec === rec) { this.hand = null; this.aim = null; } this.sim.remove(rec); }

  // ------------------------------------------------------------ 時間を進める
  /** ms ミリ秒進める。budget ミリ秒を超えて計算が長びいたら、そこで切り上げる(そのぶん、ゆっくり動いて見える) */
  advance(ms, budget = 26, real = ms) {
    const s = this.sim, t0 = performance.now(), zero = s.tau; this.#animate(real / 1000); this.still = !(ms > 0); this.acc = Math.min(this.acc + ms, 70); let n = 0, went = 0, hard = 0;
    for (;;) {
      const busyNow = this.calm <= CALM, h = busyNow ? s.dt * 1000 : Math.min(this.balls.length || this.strays.length ? 4 : 16, Math.floor(this.acc + 1e-6)); if (h <= 0 || this.acc < h - 1e-9) break; // 何も触れ合っていなければ、大またで進む
      this.#tick(h, busyNow); this.acc -= h; went += h; if (busyNow) hard += h; if ((++n & 3) === 0 && performance.now() - t0 > budget) { this.acc = 0; break; }
    }
    if (hard > 4) { this.load += ((performance.now() - t0) / went - this.load) * 0.08; if (this.load > 0.62 && s.dt < SLOW) s.setDt(SLOW); else if (this.load < 0.2 && s.dt > this.fine) s.setDt(this.fine); }
    for (const e of s.events.splice(0)) this.events.push(e); for (const e of this.events) if (e.at === undefined) e.at = Math.max(0, Math.round((e.t - zero) * 1000)); return went; // at: この回の始まりから何ミリ秒めか
  }
  /** 並べ直しのすべりこみと、球の現れ方・消え方。スローでも同じ速さで見せる */
  #animate(dt) {
    if (this.blend < 1) this.blend = Math.min(1, this.blend + dt / 0.75);
    for (let i = this.balls.length - 1; i >= 0; i--) { const b = this.balls[i]; if (b.fade) { b.size -= dt / 0.22; if (b.size <= 0) this.#drop(b); } else if (b.size < 1) b.size = Math.min(1, b.size + dt / 0.09); }
  }
  #tick(ms, busyNow) {
    const s = this.sim, dt = ms / 1000; this.#trace(ms); this.#meets(dt); const lit = s.lamp.lit;
    if (!busyNow) s.idle(ms);
    else {
      this.#carry(); if (s.hand?.put !== undefined && (s.hand.put -= dt) <= 0) s.hand = null;
      s.step(); this.stale = false; for (const m of s.melt.splice(0)) this.#melt(m); if (s.stepCount % 10 === 0) this.calm = this.#quiet() ? this.calm + 1 : 0; if (s.stepCount % 200 === 0) this.#soothe();
    }
    if (!lit && s.lamp.lit) this.litAt = s.tau * 1000;
  }
  /** 固めてあった物・なぞっている物 r に、その場で動いている物 by が当たったか、支えにしていた by が動いた */
  #melt({ r, by }) {
    if (r.taped) {
      const { toss, row, pour, swing } = this.part, inner = !by.user && !this.strays.includes(by); // 装置どうしの、決められた触れ合いか
      if (inner && r.part === toss && by.part === row) { if (r.id === 'grow0') this.#go(toss, TOSS); return; } // 倒れてきた札が次の板を叩いた: ここから先は記録どおり
      if (inner && r.part === swing && by.part === pour) return; this.loosen(r.part);
    }
    this.calm = 0; this.sim.thaw(r);
  }
  /** いつまでも揺れていると絵を仕上げられないので、一段落したら止めてやる */
  #soothe() {
    const s = this.sim; for (const b of this.balls) if (!b.fade && astray(b.body)) this.#fade(b); for (const r of this.strays) if (!r.frozen && astray(r.body)) s.fix(r); if (s.hand || this.running || s.energyPeak > 900) this.busyAt = s.tau; const on = s.tau - this.busyAt > SOOTHE; if (on === this.soothed) return; this.soothed = on;
    for (const r of this.machine) if (HANG.test(r.id)) { r.body.setAngularDamping(on ? 1.4 : r.def.angDamp ?? 0); r.body.setLinearDamping(on ? 1.4 : r.def.linDamp ?? 0); }
  }
  /** 剛体が、どれも動いていないか */
  #quiet() { const s = this.sim; if (s.hand || s.energyPeak > (this.soothed ? 2.5 : 0.12) || this.balls.some((b) => b.size < 1)) return false; if (!s.pinned) for (const m of s.movers) if (s.tau > m.t0 - 0.2 && s.tau < m.t0 + m.dur + 0.1) return false; return true; }
  /** その場で動いている物が、なぞっている区間に触れるか(触れる一歩手前で気づいて、その区間をほどく) */
  #meets(dt) {
    for (const u of this.balls) if (!u.fade) this.#meet(u, dt); if (!this.touched) return;
    for (const u of this.sim.balls) if (!u.user && !u.taped) this.#meet(u, dt); for (const u of this.strays) this.#meet(u, dt, true);
  }
  #meet(u, dt, box = false) {
    const b = u.body, sleep = box || b.isSleeping(), p = b.translation(), v = b.linvel(), R = u.ball?.R ?? u.reach, x = p.x + v.x * dt, y = p.y + v.y * dt, z = p.z + v.z * dt, P = this.pose, pad = 0.03; // 1 歩先の球と、1 歩先の装置で比べる
    for (const part of this.parts) {
      if (part.free || part === u.part || (sleep && !part.run)) continue;
      for (const m of part.bodies) {
        if (sleep && (!m.began || m.ended)) continue; const o = m.at, dx = x - P[o], dy = y - P[o + 1], dz = z - P[o + 2], far = R + m.reach + pad; if (dx * dx + dy * dy + dz * dz > far * far) continue;
        const l = Q.rot([-P[o + 3], -P[o + 4], -P[o + 5], P[o + 6]], [dx, dy, dz]); if (m.def.colliders.some((c) => gap(c, l) < R + pad)) { this.loosen(part); break; }
      }
    }
  }

  // ------------------------------------------------------------ 描画側へ渡す
  size() { return HEAD + this.n * STRIDE + MAX * BALL; }
  get running() { return this.parts.some((p) => p.run); }
  /** 絵が変わらない状態か(描画側は、このあいだに何枚も重ねて絵を仕上げる) */
  get resting() {
    const { lamp: L, scroll: S } = this.sim; if (this.running || this.calm <= CALM || this.blend < 1 || this.hand || this.sim.hand || this.balls.some((b) => b.size < 1 || b.fade)) return false;
    return (L.on ? L.T > 2660 : L.T < 620) && (S.go < 0 || S.done);
  }
  /** 球の転がる速さを、面の種類ごとにまとめる(転がる音の素) */
  #rolls(H) {
    const lv = { rail: 0, wood: 0, funnel: 0, hollow: 0 }, add = (surf, sp, r) => { const k = surf === 'rail' || surf === 'copper' || surf === 'metal' ? 'rail' : surf === 'funnel' || surf === 'ceramic' ? 'funnel' : 'wood', q = r.user && r.kind === 4 && k === 'wood' ? 'hollow' : k; lv[q] = Math.hypot(lv[q], sp * (r.user ? [1, 0.75, 0.6, 0.35, 0.5][r.kind] : 1)); };
    for (const r of this.sim.balls) {
      if (r.taped) { if (!r.part.run || r.ended || !r.began) continue; const k = r.roll, i = Math.min(k.n - 1, Math.floor(r.part.T / k.every)); if (k.level[i] > 1) add(SURFACES[k.surf[i]], k.level[i] * 1.2, r); continue; }
      const B = r.ball, b = r.body; if (this.calm > CALM || !b.isDynamic() || b.isSleeping()) continue; const rail = (B.railForce ?? 0) > 0; if (!rail && !(B.force > 0)) continue; const v = b.linvel(), sp = len3(v.x, v.y, v.z); if (sp > 1.5) add(rail ? B.railSurf?.sound : B.other?.c.sound, sp, r);
    }
    H[12] = lv.rail; H[13] = lv.wood; H[14] = lv.funnel; H[15] = lv.hollow;
  }
  /** 連鎖がいまどこまで進んだか。記録の時刻に直して答える(カメラが追いかけるのに使う)。何も進んでいなければ、前の答えのまま */
  #progress() {
    let f = -1; const near = (id) => { const r = this.sim.byId.get(id), v = r.body.linvel(); if (!r.body.isDynamic() || r.body.isSleeping() || len3(v.x, v.y, v.z) < 2) return; const p = r.body.translation(); let m = 400, at = -1; for (const [t, x, y, z] of this.paths.get(id)) { const d = (x - p.x) ** 2 + (y - p.y) ** 2 + (z - p.z) ** 2; if (d < m) { m = d; at = t; } } f = Math.max(f, at); };
    for (const p of this.parts) {
      if (p.id === 'gong') continue; if (!p.free) { if (p.run) f = Math.max(f, p.T); continue; }
      for (const r of p.bodies) if (/^(dom|grow)/.test(r.id) && !r.frozen && r.t0 > f && r.body.isDynamic() && !r.body.isSleeping() && !this.strays.includes(r)) { const w = r.body.angvel(); if (len3(w.x, w.y, w.z) > 1.5) f = r.t0 + 60; }
      if (this.calm <= CALM) for (const id of LEAD[p.id] ?? []) near(id);
    }
    this.leading = f >= 0; if (f >= 0) this.lead = f;
  }
  /** 球の真下にある台の高さ。接地の影と、台ごしに映り込まないための目安に使う */
  #ground(b, p) {
    if (Math.abs(p.x - b.gx) + Math.abs(p.y - b.gy) + Math.abs(p.z - b.gz) < 0.02) return b.ground; b.gx = p.x; b.gy = p.y; b.gz = p.z;
    const h = this.sim.w.castRay(new this.R.Ray({ x: p.x, y: p.y, z: p.z }, { x: 0, y: -1, z: 0 }), 60, true, undefined, mask(0xffff, 0xffff ^ G.user), undefined, b.body); return (b.ground = h ? p.y - h.timeOfImpact : -999);
  }
  write(out) {
    const s = this.sim, H = out, P = this.pose, f = this.from, e = this.blend, u = e * e * (3 - 2 * e), extra = this.calm > CALM ? 0 : Math.min(this.acc, 3) / 1000, L = s.lamp; // 刻みの端数だけ先を読み、動きの粒をなくす
    H[0] = s.tau * 1000; H[1] = this.touched ? 1 : 0; H[2] = this.running || this.calm <= CALM ? 1 : 0; H[3] = L.T; H[4] = s.scroll.s; H[5] = s.scroll.v; H[6] = L.lit && L.on ? 1 : 0; H[7] = this.litAt < 0 ? -1 : s.tau * 1000 - this.litAt; H[8] = this.resting ? 1 : 0; H[9] = this.load; H[10] = this.balls.length; H[11] = this.part.run.started ? 1 : 0; this.#rolls(H);
    H[16] = this.aim ? 1 : 0; if (this.aim) { H.set(this.aim.p, 17); H.set(this.aim.n, 20); } H[23] = this.hand ? (this.hand.own ? 2 : 1) : 0; H[24] = H[25] = H[26] = H[27] = 0; if (this.hand) { const p = this.hand.rec.body.translation(); H[24] = p.x; H[25] = p.y; H[26] = p.z; H[27] = this.hand.rec.ball?.R ?? 0; }
    this.#progress(); H[28] = this.lead; H[29] = this.leading ? 1 : 0; H[30] = s.dt; H[31] = this.still && !this.hand && this.blend >= 1 && !this.balls.some((b) => b.size < 1 || b.fade) ? 1 : 0;
    for (const r of this.machine) {
      const o = r.at, k = HEAD + o; if (!r.taped && !(r.kept && (r.frozen || r.body.isSleeping()))) { const b = r.body, p = b.translation(), q = b.rotation(), awake = !r.frozen && !b.isSleeping(); r.kept = !awake; P[o] = p.x; P[o + 1] = p.y; P[o + 2] = p.z; P[o + 3] = q.x; P[o + 4] = q.y; P[o + 5] = q.z; P[o + 6] = q.w; if (extra && awake && b.isDynamic()) { const v = b.linvel(); P[o] += v.x * extra; P[o + 1] += v.y * extra; P[o + 2] += v.z * extra; } }
      if (f && e < 1) { let d = 0; for (let c = 3; c < 7; c++) d += f[o + c] * P[o + c]; const g = d < 0 ? -1 : 1; let l = 0; for (let c = 0; c < 7; c++) { out[k + c] = f[o + c] * (c > 2 ? g : 1) * (1 - u) + P[o + c] * u; if (c > 2) l += out[k + c] ** 2; } l = Math.sqrt(l); for (let c = 3; c < 7; c++) out[k + c] /= l; out[k + 1] += 2.2 * Math.sin(Math.PI * u) * Math.min(1, len3(f[o] - P[o], f[o + 1] - P[o + 1], f[o + 2] - P[o + 2])); } else for (let c = 0; c < 7; c++) out[k + c] = P[o + c];
    }
    const z = HEAD + this.n * STRIDE; for (let i = 0; i < MAX; i++) out[z + i * BALL + 8] = -1; // 種類が -1 の枠は空き
    for (const b of this.balls) { const k = z + b.slot * BALL, p = b.body.translation(), q = b.body.rotation(), v = b.body.linvel(), x = b.fade || b.body.isSleeping() ? 0 : extra; out[k] = p.x + v.x * x; out[k + 1] = p.y + v.y * x; out[k + 2] = p.z + v.z * x; out[k + 3] = q.x; out[k + 4] = q.y; out[k + 5] = q.z; out[k + 6] = q.w; out[k + 7] = b.ball.R * Math.max(0.02, b.size); out[k + 8] = b.kind; out[k + 9] = this.#ground(b, p); out[k + 10] = b.born; }
    return out;
  }
  take() { const e = this.events; this.events = []; return e; }
}

/** 記録の中で、動きはじめる時刻と、動き終わる時刻。置いてあるだけの物にもある、目に見えないほどの揺らぎは数えない */
function busy(b) {
  let a = Infinity, z = 0;
  const scan = (T, n, v, unit, A, B, slope, dim, lim) => { for (let i = 0; i + 1 < n; i++) { const L = T[i + 1] - T[i]; if (T[i + 1] <= 960) continue; let d = 0; for (let c = 0; c < dim; c++) d = Math.max(d, Math.abs(v[(i + 1) * dim + c] - v[i * dim + c]) * unit + (Math.abs(A[i * dim + c]) + Math.abs(B[i * dim + c])) * slope(L) * 0.15); if (d > lim * (L > 400 ? 3 : 1)) { a = Math.min(a, T[i]); z = Math.max(z, T[i + 1]); } } };
  scan(b.pt, b.np, b.pv, 1, b.pa, b.pb, (L) => POS_V * L, 3, 0.007); scan(b.rt, b.nr, b.rv, 1 / 32767, b.ra, b.rb, () => ROT_T, 4, 0.0016); return a < Infinity ? [Math.max(960, a), z] : [0, 0];
}
/** 部屋の外へ抜けてしまったか(あってはならないが、起きたときに、いつまでも落ちつづけないように) */
function astray(b) { const p = b.translation(), m = 12; return !(p.x > ROOM.x0 - m && p.x < ROOM.x1 + m && p.y > ROOM.y0 - m && p.y < ROOM.y1 + m && p.z > ROOM.z0 - m && p.z < ROOM.z1 + m); }
/** 局所座標の点から、部品の表面までの距離(中なら負) */
function gap(c, l) {
  let p = l; if (c.pos) p = [l[0] - c.pos[0], l[1] - c.pos[1], l[2] - c.pos[2]]; if (c.rot) p = Q.rot([-c.rot[0], -c.rot[1], -c.rot[2], c.rot[3]], p);
  if (c.shape === 'ball') return V.len(p) - c.r;
  if (c.shape === 'cyl') { const a = Math.hypot(p[0], p[2]) - c.r, b = Math.abs(p[1]) - c.h / 2; return Math.min(Math.max(a, b), 0) + Math.hypot(Math.max(a, 0), Math.max(b, 0)); }
  const s = c.size ?? [2, 2, 2], a = Math.abs(p[0]) - s[0] / 2, b = Math.abs(p[1]) - s[1] / 2, d = Math.abs(p[2]) - s[2] / 2; return Math.min(Math.max(a, b, d), 0) + Math.hypot(Math.max(a, 0), Math.max(b, 0), Math.max(d, 0));
}
