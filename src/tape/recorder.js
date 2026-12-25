// シミュレーションを走らせながら、軌道テープに必要なものを全部拾う
export const SURFACES = ['none', 'rail', 'wood', 'funnel', 'copper', 'desk', 'tin', 'other'];
const surfOf = (s) => { const i = SURFACES.indexOf(s); return i > 0 ? i : 7; };

export class Recorder {
  /** times は 1ms 刻み(基準の重力での時間)。from ミリ秒より前は記録しない */
  constructor(sim, { seconds = 27 } = {}) {
    this.sim = sim; this.n = Math.round(seconds * 1000) + 1; this.i = 0;
    this.tracks = sim.bodies.filter((r) => r.def.type !== 'fixed').map((r) => ({ r, pos: new Float64Array(this.n * 3), rot: new Float64Array(this.n * 4) }));
    this.events = [];
    this.scal = { lampT: new Float64Array(this.n), scroll: new Float64Array(this.n), rope: new Float64Array(this.n), kin: new Float64Array(this.n), spin: new Float64Array(this.n), pot: new Float64Array(this.n) };
    this.every = 10;
    this.rolls = sim.balls.map((r) => ({ r, level: [], surf: [] }));
    this.pot0 = null;
    this.capture();
  }

  capture() {
    const { sim, i } = this;
    if (i >= this.n) return false;
    for (const t of this.tracks) {
      const p = t.r.body.translation(), q = t.r.body.rotation(), k = i * 3, m = i * 4;
      t.pos[k] = p.x; t.pos[k + 1] = p.y; t.pos[k + 2] = p.z;
      let s = 1;
      if (i > 0 && q.x * t.rot[m - 4] + q.y * t.rot[m - 3] + q.z * t.rot[m - 2] + q.w * t.rot[m - 1] < 0) s = -1;
      t.rot[m] = s * q.x; t.rot[m + 1] = s * q.y; t.rot[m + 2] = s * q.z; t.rot[m + 3] = s * q.w;
    }
    const S = this.scal;
    S.lampT[i] = sim.lamp?.T ?? 293; S.scroll[i] = sim.scroll?.s ?? 0; S.rope[i] = sim.ropes[0]?.lenB ?? 0;
    if (i % 10 === 0) { const e = sim.energy(); this.last = e; }
    S.kin[i] = this.last.trans / 1e4; S.spin[i] = this.last.rot / 1e4; S.pot[i] = this.last.pot / 1e4; // エルグ → mJ
    if (i % this.every === 0) for (const b of this.rolls) {
      const { r } = b, R = r.ball, v = r.body.linvel(), sp = Math.hypot(v.x, v.y, v.z);
      const rail = (R.railForce ?? 0) > 0, box = R.force > 0;
      const on = !r.body.isSleeping() && (rail || box) && sp > 1.5;
      b.level.push(on ? Math.min(255, Math.round(sp / 1.2)) : 0);
      b.surf.push(on ? surfOf(rail ? R.railSurf?.sound : R.other?.c.sound) : 0);
    }
    for (const e of sim.events.splice(0)) this.events.push(e);
    this.i++;
    return true;
  }

  finish(meta) {
    const r3 = (x) => Math.round(x * 1000) / 1000, r1 = (x) => Math.round(x * 10) / 10;
    return {
      ms: this.i - 1, meta,
      bodies: this.tracks.map((t) => ({ id: t.r.id, pos: t.pos.subarray(0, this.i * 3), rot: t.rot.subarray(0, this.i * 4), tolR: t.r.ball ? 0.006 : 0.0012 })),
      scalars: [['lampT', 4], ['scroll', 0.004], ['rope', 0.004], ['kin', 0.05], ['spin', 0.02], ['pot', 0.4]].map(([id, tol]) => ({ id, tol, data: this.scal[id].subarray(0, this.i) })),
      rolls: this.rolls.map((b) => ({ id: b.r.id, every: this.every, level: b.level, surf: b.surf })),
      events: this.events.map((e) => ({ ...e, t: Math.round(e.t * this.sim.k * 1000), ...(e.j !== undefined ? { j: Math.round(e.j) } : {}), x: r1(e.x), y: r1(e.y), z: r1(e.z), ...(e.v !== undefined ? { v: r3(e.v) } : {}) })),
    };
  }
}
