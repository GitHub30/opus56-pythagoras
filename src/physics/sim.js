// 装置全体の剛体シミュレーション。Node(検証・設計)とブラウザの Worker で同じものが動く。
//
// 単位系は CGS(cm, g, s)。机の上の装置なので、数値が 1 前後に収まって精度が良い。
//
// 役割分担
//   Rapier  … 箱・ドミノ・ジョイント・球どうしなど、一般の剛体接触
//   自作部   … 球とレール/漏斗(曲線のまま拘束)、糸と滑車、転がり抵抗、空気抵抗
//
// 毎ステップ使う演算は + - * / sqrt のみ。JavaScript の倍精度演算と WebAssembly は
// 仕様で結果が決まっているため、どの端末でも同じ軌道になる。

import { Wire, Revolve } from './curves.js';

const AIR_DENSITY = 0.0012; // g/cm³
const DRAG_CD = 0.47; // 球の抗力係数
const MAX_CONTACT = 10;

export class Sim {
  constructor(RAPIER, world, opts = {}) {
    this.RAPIER = RAPIER;
    this.def = world;
    this.g = world.gravity;
    this.dt = opts.dt ?? world.dt;
    // 重力だけで動く装置は、g を変えても軌道が同じで、時間だけ √(g0/g) 倍になる(相似則)。
    // 衝突も空気抵抗(速さの 2 乗)もこの法則に従う。そこで運動は常に基準の重力で解き、
    // 経過時間だけを k 倍速く進める。従わないのは渦電流(速さの 1 乗)と電球の発熱で、
    // この 2 つにだけ k が顔を出す。
    this.k = Math.sqrt((opts.gravity ?? world.gravity) / world.gravity);
    this.base = 0; // 刻み幅を変えた時点までの時間
    this.tau = 0; // 基準の重力で測った時間
    this.time = 0; // 実際に流れた時間 = tau / k
    this.stepCount = 0;
    this.air = opts.air ?? true;
    this.live = opts.live ?? false; // その場で遊ぶとき: 倒れた札も、触れればまた動く
    this.hand = null; // 指でつまんでいるもの
    this.pinned = false; // 出発のピンが記録をなぞっているあいだは、ここでは動かさない
    this.tapeOn = null; // 皿の球が記録をなぞっているあいだの、回路の開閉(null なら、その場の球の位置で決まる)
    this.events = [];
    this.flags = {};
    this.melt = []; // 当てられて、また動けるようにする札
    this.energyPeak = 0; // いちばん勢いのある物の、速さの 2 乗

    const w = (this.w = new RAPIER.World({ x: 0, y: -this.g, z: 0 }));
    w.timestep = this.dt;
    const ip = w.integrationParameters;
    ip.lengthUnit = 1;
    ip.numSolverIterations = world.solverIterations ?? 6;
    ip.contact_natural_frequency = world.contactHz ?? 120;
    ip.maxCcdSubsteps = 2;
    this.queue = new RAPIER.EventQueue(true);

    this.bodies = [];
    this.byId = new Map();
    this.colliderInfo = new Map();
    this.colliderCount = 0;
    this.balls = [];
    this.freezers = [];
    for (const def of world.bodies) this.#addBody(def);
    this.joints = (world.joints ?? []).map((j) => this.#addJoint(j));
    this.surfaces = [
      ...(world.wires ?? []).map((d) => new Wire(d)),
      ...(world.revolves ?? []).map((d) => new Revolve(d)),
    ];
    this.ropes = (world.ropes ?? []).map((r) => this.#addRope(r));
    this.cradles = (world.cradles ?? []).map((c) => ({ ...c, b: c.balls.map((id) => this.byId.get(id)), hits: 0 }));
    this.movers = (world.movers ?? []).map((m) => ({ ...m, b: this.byId.get(m.body) }));
    this.lamp = world.lamp ? { ...world.lamp, b: this.byId.get(world.lamp.ball), on: false, since: 0, T: 293, lit: false } : null;
    this.scroll = world.scroll ? { ...world.scroll, s: 0, v: 0, go: -1, done: false } : null;
    this.fields = world.fields ?? [];
    this.rules = world.rules ?? [];
    this.ruleDone = new Array(this.rules.length).fill(false);
    this.pairs = new Map();

    this.c = [];
    for (let i = 0; i < MAX_CONTACT; i++) {
      this.c.push({ s: null, seg: 0, nx: 0, ny: 0, nz: 0, gap: 0, gapT: 0, rest: 0, lam: 0, tx: 0, ty: 0, tz: 0, rx: 0, ry: 0, rz: 0, sp: 0 });
    }
  }

  #addBody(def) {
    const { RAPIER, w } = this;
    let desc;
    if (def.type === 'dynamic') desc = RAPIER.RigidBodyDesc.dynamic();
    else if (def.type === 'kinematic') desc = RAPIER.RigidBodyDesc.kinematicPositionBased();
    else desc = RAPIER.RigidBodyDesc.fixed();
    const p = def.pos ?? [0, 0, 0], q = def.rot ?? [0, 0, 0, 1];
    desc.setTranslation(p[0], p[1], p[2]).setRotation({ x: q[0], y: q[1], z: q[2], w: q[3] });
    if (def.type === 'dynamic') {
      desc.setCanSleep(this.live || (def.canSleep ?? true));
      if (def.ccd) desc.setCcdEnabled(true);
      if (def.linDamp) desc.setLinearDamping(def.linDamp);
      if (def.angDamp) desc.setAngularDamping(def.angDamp);
      if (def.ball) desc.setGravityScale(0); // 球の重力と空気抵抗は自前で積分する
      if (def.ball?.mass) { const { mass, r, k } = def.ball, I = k * mass * r * r; desc.setAdditionalMassProperties(mass, { x: 0, y: 0, z: 0 }, { x: I, y: I, z: I }, { x: 0, y: 0, z: 0, w: 1 }); } // 中が空洞の球は、質量と回りにくさを直に与える
      if (def.iters) desc.setAdditionalSolverIterations(def.iters);
    }
    const body = w.createRigidBody(desc);
    const rec = { id: def.id, def, body, ball: null, index: this.bodies.length };
    for (const c of def.colliders ?? []) {
      const cd = this.#colliderDesc(c);
      const col = w.createCollider(cd, body);
      this.colliderInfo.set(col.handle, { rec, c, n: ++this.colliderCount });
      if (rec.collider === undefined) rec.collider = col;
    }
    if (def.freeze) {
      // 小さく軽い札は、秒速 4cm 相当の力積より弱い接触の通知を受け取らない
      const lim = (body.mass() * 4) / this.dt;
      for (let i = 0; i < body.numColliders(); i++) body.collider(i).setContactForceEventThreshold(lim);
      this.freezers.push(rec);
      rec.still = 0;
    }
    if (this.live) { rec.frozen = rec.taped = false; rec.weight = def.ball?.mass ?? body.mass(); }
    if (def.asleep && def.type === 'dynamic') body.sleep();
    if (def.ball) {
      const R = def.ball.r, m = def.ball.mass ?? body.mass(); // 直に与えた質量は、次の 1 歩まで body.mass() に現れない
      rec.ball = {
        R, m, I: (def.ball.k ?? 0.4) * m * R * R, // 詰まった球は 2/5、薄い殻は 2/3
        e: def.ball.e, // 針金や皿に当たったときの反発。書いていなければ面のほうの値を使う
        drag: (0.5 * AIR_DENSITY * DRAG_CD * Math.PI * R * R) / m,
        crr: def.ball.crr ?? 0.0012,
        touching: new Set(), prev: new Set(),
        force: 0, surf: 0, lastImpact: -1,
      };
      this.balls.push(rec);
    }
    this.bodies.push(rec);
    this.byId.set(def.id, rec);
    return rec;
  }

  #colliderDesc(c) {
    const { RAPIER } = this;
    const D = RAPIER.ColliderDesc;
    let d;
    switch (c.shape) {
      case 'ball': d = D.ball(c.r); break;
      case 'box': d = c.round ? D.roundCuboid(c.size[0] / 2 - c.round, c.size[1] / 2 - c.round, c.size[2] / 2 - c.round, c.round) : D.cuboid(c.size[0] / 2, c.size[1] / 2, c.size[2] / 2); break;
      case 'cyl': d = D.cylinder(c.h / 2, c.r); break;
      case 'capsule': d = D.capsule(c.h / 2, c.r); break;
      case 'cone': d = D.cone(c.h / 2, c.r); break;
      case 'hull': d = D.convexHull(Float32Array.from(c.pts)); break;
      case 'mesh': d = D.trimesh(Float32Array.from(c.verts), Uint32Array.from(c.tris), RAPIER.TriMeshFlags.FIX_INTERNAL_EDGES); break;
      default: throw new Error(`unknown shape ${c.shape}`);
    }
    const p = c.pos ?? [0, 0, 0], q = c.rot ?? [0, 0, 0, 1];
    d.setTranslation(p[0], p[1], p[2]).setRotation({ x: q[0], y: q[1], z: q[2], w: q[3] });
    d.setDensity(c.density ?? 1);
    d.setFriction(c.mu ?? 0.4);
    d.setRestitution(c.e ?? 0.2);
    if (c.eMax) d.setRestitutionCombineRule(RAPIER.CoefficientCombineRule.Max);
    if (c.muMin) d.setFrictionCombineRule(RAPIER.CoefficientCombineRule.Min);
    if (c.groups !== undefined) d.setCollisionGroups(c.groups);
    if (c.sensor) d.setSensor(true);
    if (!c.mute) d.setActiveEvents(RAPIER.ActiveEvents.CONTACT_FORCE_EVENTS);
    // 球は転がり抵抗の計算に毎ステップの接触力を使う。それ以外は衝突音になる強さだけ拾う
    d.setContactForceEventThreshold(c.shape === 'ball' ? 0 : c.quiet ?? 0);
    return d;
  }

  #addJoint(j) {
    const { RAPIER, w } = this;
    const a = this.byId.get(j.a), b = this.byId.get(j.b);
    if (!a || !b) throw new Error(`joint body missing ${j.a} ${j.b}`);
    const v = (p) => ({ x: p[0], y: p[1], z: p[2] });
    let data;
    if (j.type === 'revolute') data = RAPIER.JointData.revolute(v(j.anchorA), v(j.anchorB), v(j.axis));
    else if (j.type === 'prismatic') data = RAPIER.JointData.prismatic(v(j.anchorA), v(j.anchorB), v(j.axis));
    else if (j.type === 'spherical') data = RAPIER.JointData.spherical(v(j.anchorA), v(j.anchorB));
    else if (j.type === 'fixed') data = RAPIER.JointData.fixed(v(j.anchorA), { x: 0, y: 0, z: 0, w: 1 }, v(j.anchorB), { x: 0, y: 0, z: 0, w: 1 });
    else throw new Error(`unknown joint ${j.type}`);
    if (j.limits) { data.limitsEnabled = true; data.limits = j.limits; }
    const joint = w.createImpulseJoint(data, a.body, b.body, false);
    if (j.contacts === false) joint.setContactsEnabled(false);
    return { def: j, joint, a, b };
  }

  #addRope(r) {
    const a = this.byId.get(r.a.body), b = this.byId.get(r.b.body);
    const E = r.via;
    let fixed = 0;
    for (let i = 0; i + 1 < E.length; i++) {
      const dx = E[i + 1][0] - E[i][0], dy = E[i + 1][1] - E[i][1], dz = E[i + 1][2] - E[i][2];
      fixed += Math.sqrt(dx * dx + dy * dy + dz * dz);
    }
    const rope = { def: r, a, b, E, fixed, L: r.length, tension: 0, lenA: 0, lenB: 0, wasTaut: false };
    if (!(rope.L > 0)) {
      const s = this.#ropeState(rope);
      rope.L = s.total + (r.slack ?? 0);
    }
    return rope;
  }

  #anchorWorld(rec, l) {
    const p = rec.body.translation(), q = rec.body.rotation();
    const tx = 2 * (q.y * l[2] - q.z * l[1]), ty = 2 * (q.z * l[0] - q.x * l[2]), tz = 2 * (q.x * l[1] - q.y * l[0]);
    return {
      x: p.x + l[0] + q.w * tx + q.y * tz - q.z * ty,
      y: p.y + l[1] + q.w * ty + q.z * tx - q.x * tz,
      z: p.z + l[2] + q.w * tz + q.x * ty - q.y * tx,
    };
  }

  #ropeState(rope) {
    const A = this.#anchorWorld(rope.a, rope.def.a.at), B = this.#anchorWorld(rope.b, rope.def.b.at);
    const e0 = rope.E[0], e1 = rope.E[rope.E.length - 1];
    let ax = A.x - e0[0], ay = A.y - e0[1], az = A.z - e0[2];
    let bx = B.x - e1[0], by = B.y - e1[1], bz = B.z - e1[2];
    const la = Math.sqrt(ax * ax + ay * ay + az * az) || 1e-6, lb = Math.sqrt(bx * bx + by * by + bz * bz) || 1e-6;
    ax /= la; ay /= la; az /= la; bx /= lb; by /= lb; bz /= lb;
    return { A, B, ax, ay, az, bx, by, bz, la, lb, total: la + lb + rope.fixed };
  }

  #solveRope(rope) {
    const { dt } = this;
    let wake = true;
    if (this.live) { // つり合って止まっているあいだは、両端とも眠らせておく
      const sa = rope.a.body.isSleeping(), sb = rope.b.body.isSleeping(); if (sa && sb) return; wake = sa || sb;
    }
    const s = this.#ropeState(rope);
    rope.lenA = s.la; rope.lenB = s.lb;
    const C = s.total - rope.L;
    rope.tension = 0;
    if (C < -0.6) { rope.wasTaut = false; return; }
    const ba = rope.a.body, bb = rope.b.body;
    const va = ba.isDynamic() ? ba.velocityAtPoint(s.A) : { x: 0, y: 0, z: 0 };
    const vb = bb.isDynamic() ? bb.velocityAtPoint(s.B) : { x: 0, y: 0, z: 0 };
    const gdt = this.g * dt;
    let cdot = 0, K = 0;
    if (ba.isDynamic()) { cdot += va.x * s.ax + (va.y - gdt) * s.ay + va.z * s.az; K += this.#invMassAt(ba, s.A, s.ax, s.ay, s.az); }
    if (bb.isDynamic()) { cdot += vb.x * s.bx + (vb.y - gdt) * s.by + vb.z * s.bz; K += this.#invMassAt(bb, s.B, s.bx, s.by, s.bz); }
    if (K <= 0) return;
    const bias = C > 0 ? (0.15 * C) / dt : C / dt;
    let lam = (cdot + bias) / K;
    if (lam <= 0) { rope.wasTaut = false; return; }
    const cap = rope.def.maxTension ? rope.def.maxTension * dt : Infinity;
    if (lam > cap) lam = cap;
    rope.tension = lam / dt;
    if (!rope.wasTaut && cdot > 15) this.events.push({ t: this.time, type: 'taut', id: rope.def.id, v: cdot, x: s.A.x, y: s.A.y, z: s.A.z });
    rope.wasTaut = true;
    if (ba.isDynamic()) ba.applyImpulseAtPoint({ x: -lam * s.ax, y: -lam * s.ay, z: -lam * s.az }, s.A, wake);
    if (bb.isDynamic()) bb.applyImpulseAtPoint({ x: -lam * s.bx, y: -lam * s.by, z: -lam * s.bz }, s.B, wake);
  }

  /** 点 P で方向 d に押したときの有効質量の逆数 */
  #invMassAt(body, P, dx, dy, dz) {
    const c = body.worldCom();
    const rx = P.x - c.x, ry = P.y - c.y, rz = P.z - c.z;
    const tx = ry * dz - rz * dy, ty = rz * dx - rx * dz, tz = rx * dy - ry * dx;
    const J = body.effectiveWorldInvInertia();
    const e = J.elements;
    // 対称行列 [m11 m12 m13 m22 m23 m33]
    const ix = e[0] * tx + e[1] * ty + e[2] * tz, iy = e[1] * tx + e[3] * ty + e[4] * tz, iz = e[2] * tx + e[4] * ty + e[5] * tz;
    return body.invMass() + tx * ix + ty * iy + tz * iz;
  }

  #solveBall(rec) {
    const { dt } = this;
    const b = rec.ball, body = rec.body;
    if (body.isSleeping() || !body.isEnabled() || !body.isDynamic()) { b.surf = 0; return; }
    const p = body.translation(), vv = body.linvel(), ww = body.angvel();
    const { R, m, I } = b;
    let vx = vv.x, vy = vv.y, vz = vv.z, wx = ww.x, wy = ww.y, wz = ww.z;

    // 重力と空気抵抗
    vy -= this.g * dt;
    if (this.air) {
      const sp = Math.sqrt(vx * vx + vy * vy + vz * vz);
      const f = 1 / (1 + b.drag * sp * dt);
      vx *= f; vy *= f; vz *= f;
    }
    // 渦電流ブレーキ: 磁石の並んだ区間を通る導体球には、速さに比例した抵抗がはたらく(レンツの法則)
    if (rec.def.eddy) {
      for (const f of this.fields) {
        if (p.x < f.lo[0] || p.x > f.hi[0] || p.y < f.lo[1] || p.y > f.hi[1] || p.z < f.lo[2] || p.z > f.hi[2]) continue;
        const q = 1 / (1 + (f.rate / this.k) * rec.def.eddy * dt);
        vx *= q; vy *= q; vz *= q; wx *= q; wy *= q; wz *= q;
      }
    }
    // 直前のステップで Rapier 側の面から受けていた力による転がり抵抗
    if (b.force > 0) {
      const wl = Math.sqrt(wx * wx + wy * wy + wz * wz);
      const dw = (b.crr * R * b.force * dt) / I;
      const s = wl > dw ? 1 - dw / wl : 0;
      wx *= s; wy *= s; wz *= s;
    }

    // --- 接触候補を集める ---
    let n = 0;
    const reach = R + 0.35 + Math.sqrt(vx * vx + vy * vy + vz * vz) * dt;
    const tmp = b.prev; b.prev = b.touching; b.touching = tmp; b.touching.clear();
    for (const s of this.surfaces) {
      if (n >= MAX_CONTACT) break;
      if (!s.near(p.x, p.y, p.z, reach)) continue;
      const seg = s.locate(p.x, p.y, p.z);
      const gap = s.eval(p.x, p.y, p.z, R, seg);
      if (gap > 0.35 + reach - R) continue;
      const c = this.c[n];
      c.s = s; c.seg = seg; c.gap = gap;
      c.nx = s.nx; c.ny = s.ny; c.nz = s.nz;
      const vn = vx * c.nx + vy * c.ny + vz * c.nz;
      if (gap + vn * dt > 0.05) continue;
      // めり込みは一気に直さず、毎ステップ 2 割ずつ戻す
      c.gapT = gap < 0 ? gap * 0.8 : 0;
      c.rest = !b.prev.has(s) && vn < -6 ? -(b.e === undefined ? s.e : (b.e + s.e) / 2) * vn : 0;
      c.vin = vn;
      c.lam = c.tx = c.ty = c.tz = c.rx = c.ry = c.rz = c.sp = 0;
      n++;
    }

    if (n > 0) {
      const mt = m / (1 + (m * R * R) / I);
      for (let it = 0; it < 14; it++) {
        for (let i = 0; i < n; i++) {
          const c = this.c[i], s = c.s;
          // 1 ステップ後の位置で隙間がちょうど gapT になる法線力積を求める(SHAKE 法)。
          // 曲がったレールでも速度の大きさを奪わない。
          const g1 = s.eval(p.x + vx * dt, p.y + vy * dt, p.z + vz * dt, R, c.seg);
          let den = c.nx * s.nx + c.ny * s.ny + c.nz * s.nz;
          if (den < 0.3) den = 0.3;
          let dl = (m * (c.gapT - g1)) / (dt * den);
          if (c.rest > 0) {
            const dr = m * (c.rest - (vx * c.nx + vy * c.ny + vz * c.nz));
            if (dr > dl) dl = dr;
          }
          const nl = c.lam + dl > 0 ? c.lam + dl : 0;
          dl = nl - c.lam; c.lam = nl;
          vx += (dl * c.nx) / m; vy += (dl * c.ny) / m; vz += (dl * c.nz) / m;

          // 静止摩擦/動摩擦(クーロン)。接触点の速度 u = v + ω×(-R n)
          let ux = vx - R * (wy * c.nz - wz * c.ny), uy = vy - R * (wz * c.nx - wx * c.nz), uz = vz - R * (wx * c.ny - wy * c.nx);
          const un = ux * c.nx + uy * c.ny + uz * c.nz;
          ux -= un * c.nx; uy -= un * c.ny; uz -= un * c.nz;
          let tx = c.tx - mt * ux, ty = c.ty - mt * uy, tz = c.tz - mt * uz;
          const tl = Math.sqrt(tx * tx + ty * ty + tz * tz), lim = s.mu * c.lam;
          if (tl > lim) { const f = lim / tl; tx *= f; ty *= f; tz *= f; }
          const dx = tx - c.tx, dy = ty - c.ty, dz = tz - c.tz;
          c.tx = tx; c.ty = ty; c.tz = tz;
          vx += dx / m; vy += dy / m; vz += dz / m;
          const q = -R / I;
          wx += q * (c.ny * dz - c.nz * dy); wy += q * (c.nz * dx - c.nx * dz); wz += q * (c.nx * dy - c.ny * dx);

          // 転がり抵抗と、接点まわりのスピン摩擦
          const wn = wx * c.nx + wy * c.ny + wz * c.nz;
          let rx = c.rx - I * (wx - wn * c.nx), ry = c.ry - I * (wy - wn * c.ny), rz = c.rz - I * (wz - wn * c.nz);
          const rl = Math.sqrt(rx * rx + ry * ry + rz * rz), rlim = s.crr * R * c.lam;
          if (rl > rlim) { const f = rlim / rl; rx *= f; ry *= f; rz *= f; }
          wx += (rx - c.rx) / I; wy += (ry - c.ry) / I; wz += (rz - c.rz) / I;
          c.rx = rx; c.ry = ry; c.rz = rz;
          const slim = s.spin * R * c.lam;
          let sp = c.sp - I * wn;
          if (sp > slim) sp = slim; else if (sp < -slim) sp = -slim;
          const ds = (sp - c.sp) / I; c.sp = sp;
          wx += ds * c.nx; wy += ds * c.ny; wz += ds * c.nz;
        }
      }
      let total = 0, best = 0, bs = null;
      for (let i = 0; i < n; i++) {
        const c = this.c[i];
        if (c.lam <= 0) continue;
        b.touching.add(c.s);
        total += c.lam;
        if (c.lam > best) { best = c.lam; bs = c.s; }
        if (!b.prev.has(c.s) && -c.vin > 9 && this.tau - b.lastImpact > 0.012) {
          b.lastImpact = this.tau;
          this.events.push({ t: this.time, type: 'hit', a: rec.id, b: c.s.id, sa: rec.def.sound, sb: c.s.sound, j: m * -c.vin, x: p.x, y: p.y, z: p.z });
        }
      }
      b.railForce = total / dt;
      b.railSurf = bs;
    } else { b.railForce = 0; b.railSurf = null; }

    body.setLinvel({ x: vx, y: vy, z: vz }, false);
    body.setAngvel({ x: wx, y: wy, z: wz }, false);
  }

  /**
   * ニュートンのゆりかご。
   * 一般的なソルバーは「接触し合う球の列」をまとめて 1 つの塊として解くため、端の 1 個だけが
   * 飛び出す現象を再現できない。実物では縮みの波が 1 対ずつ順に伝わるので、隣り合う 2 球の
   * 衝突(運動量保存+反発係数)を、近づく対がなくなるまで順番に解く。
   */
  #solveCradle(c) {
    const { dt } = this;
    const B = c.b, n = B.length;
    if (B.every((r) => r.body.isSleeping() || !r.body.isDynamic())) return;
    const P = B.map((r) => r.body.translation()), w = B.map((r) => r.body.angvel().z), was = [...w];
    const L = c.L, piv = c.pivots;
    // 振り子の角速度だけを状態量にする。球心の速度は ω × (球心 - 支点)
    const vel = (i) => [-w[i] * (P[i].y - piv[i][1]), w[i] * (P[i].x - piv[i][0])];
    let peak = 0;
    for (let sweep = 0; sweep < 40; sweep++) {
      let any = false;
      for (let i = 0; i + 1 < n; i++) {
        let nx = P[i + 1].x - P[i].x, ny = P[i + 1].y - P[i].y;
        const d = Math.sqrt(nx * nx + ny * ny); nx /= d; ny /= d;
        const a = vel(i), b = vel(i + 1);
        const u = (a[0] - b[0]) * nx + (a[1] - b[1]) * ny;
        const gap = d - 2 * c.r;
        if (u <= 1e-4 || gap - u * dt > 0.0008) continue;
        const e = u > 2 ? c.e : 0;
        // 振り子 i の、法線方向の力積 J に対する応答 dω = J·(腕 × n)/I
        const ai = -(P[i].y - piv[i][1]) * nx + (P[i].x - piv[i][0]) * ny;
        const aj = -(P[i + 1].y - piv[i + 1][1]) * nx + (P[i + 1].x - piv[i + 1][0]) * ny;
        const J = ((1 + e) * u) / (ai * ai + aj * aj);
        w[i] -= J * ai; w[i + 1] += J * aj;
        if (u > peak) peak = u;
        any = true;
      }
      if (!any) break;
    }
    for (let i = 0; i < n; i++) {
      if (w[i] === was[i]) continue;
      const v = vel(i);
      const wake = !this.live || peak > 0.8 || B[i].body.isSleeping();
      B[i].body.setLinvel({ x: v[0], y: v[1], z: 0 }, wake);
      B[i].body.setAngvel({ x: 0, y: 0, z: w[i] }, wake);
    }
    if (peak > 4) {
      c.hits++;
      const m = B[0].body.mass();
      this.events.push({ t: this.time, type: 'hit', a: B[0].id, b: B[1].id, sa: 'steel', sb: 'steel', cradle: true, j: 0.5 * m * peak, x: P[2].x, y: P[2].y, z: P[2].z });
    }
  }

  #move(m) {
    let s = (this.tau - m.t0) / m.dur;
    if (s < 0) s = 0; else if (s > 1) s = 1;
    s = s * s * (3 - 2 * s);
    m.b.body.setNextKinematicTranslation({
      x: m.from[0] + (m.to[0] - m.from[0]) * s,
      y: m.from[1] + (m.to[1] - m.from[1]) * s,
      z: m.from[2] + (m.to[2] - m.from[2]) * s,
    });
  }

  step() {
    const { dt } = this;
    if (!this.pinned) for (const m of this.movers) this.#move(m);
    if (this.hand) this.#hold(this.hand);
    for (const r of this.balls) this.#solveBall(r);
    for (const r of this.ropes) this.#solveRope(r);
    for (const c of this.cradles) this.#solveCradle(c);
    this.w.step(this.queue);
    this.stepCount++;
    this.tau = this.base + this.stepCount * dt;
    this.time = this.tau / this.k;

    for (const r of this.balls) { r.ball.force = 0; r.ball.other = null; }
    this.queue.drainContactForceEvents((ev) => {
      const h1 = ev.collider1(), h2 = ev.collider2();
      const a = this.colliderInfo.get(h1), b = this.colliderInfo.get(h2);
      if (!a || !b) return;
      const F = ev.totalForceMagnitude();
      if (a.rec.ball) { a.rec.ball.force += F; a.rec.ball.other = b; }
      if (b.rec.ball) { b.rec.ball.force += F; b.rec.ball.other = a; }
      if (this.live) { if (a.rec.frozen || a.rec.taped) this.#knock(a.rec, b.rec, F * dt); if (b.rec.frozen || b.rec.taped) this.#knock(b.rec, a.rec, F * dt); }
      this.#impact(a, b, F * dt);
    });
    if (this.stepCount % 10 === 0) this.live ? this.#tend() : this.#freeze();
    this.#circuit(dt);
    this.#unroll(dt);
    for (let i = 0; i < this.rules.length; i++) if (!this.ruleDone[i]) this.#rule(i);
  }

  /** 倒れて完全に止まった札は、以後は静止物として扱う(静止摩擦で動かないのと同じ) */
  #freeze() {
    const lim = 0.8;
    for (let i = this.freezers.length - 1; i >= 0; i--) {
      const r = this.freezers[i], b = r.body;
      if (b.isSleeping()) continue;
      const q = b.rotation();
      if (1 - 2 * (q.x * q.x + q.z * q.z) > 0.9) continue; // まだ立っている
      const v = b.linvel(), w = b.angvel();
      const e = v.x * v.x + v.y * v.y + v.z * v.z + w.x * w.x + w.y * w.y + w.z * w.z;
      r.still = e < lim ? r.still + 1 : 0;
      if (r.still < 14) continue;
      b.setBodyType(this.RAPIER.RigidBodyType.Fixed, false);
      this.freezers.splice(i, 1);
    }
  }

  // その場で遊ぶとき: 倒れて止まった札を固めておくのは同じ。ただし、何かが当たるか、支えが外れたら、また動く物に戻す
  // (その相手を melt に書き出し、どう戻すかは呼び出し側が決める)
  fix(r) { r.frozen = true; r.still = 0; r.body.setBodyType(this.RAPIER.RigidBodyType.Fixed, false); }
  thaw(r) { if (!r.frozen) return; r.frozen = false; r.still = 0; r.body.setBodyType(this.RAPIER.RigidBodyType.Dynamic, true); r.body.setLinvel({ x: 0, y: 0, z: 0 }, true); r.body.setAngvel({ x: 0, y: 0, z: 0 }, true); }
  #knock(r, by, J) { const w = by.def.type === 'dynamic' && !by.frozen && !by.taped ? by.weight : 0; if (w && J > r.weight * 3 + w * this.g * this.dt * 4) this.melt.push({ r, by }); }
  /** 10 歩ごとの見回り。動いている物に触れている物は起こし、倒れて止まった札は固める */
  #tend() {
    const near = []; this.energyPeak = 0;
    for (const r of this.bodies) {
      if (r.def.type !== 'dynamic' || r.frozen || r.taped) continue; const b = r.body; if (b.isSleeping() || !b.isDynamic() || !b.isEnabled()) continue;
      const v = b.linvel(), w = b.angvel(), vv = v.x * v.x + v.y * v.y + v.z * v.z, ww = w.x * w.x + w.y * w.y + w.z * w.z, e = vv + ww * (r.arm ?? 1); if (e > this.energyPeak) this.energyPeak = e;
      if (e > 0.5) near.push(r); if (!r.def.freeze) continue;
      const q = b.rotation(); r.still = 1 - 2 * (q.x * q.x + q.z * q.z) < 0.9 && vv + ww < 0.8 && this.hand?.rec !== r ? r.still + 1 : 0; if (r.still >= 14) this.fix(r);
    }
    for (const r of near) for (let i = 0; i < r.body.numColliders(); i++) { const c = r.body.collider(i); this.w.contactPairsWith(c, (o) => {
      const t = this.colliderInfo.get(o.handle)?.rec; if (!t || t === r || t.def.type !== 'dynamic' || !(t.frozen || t.taped || t.body.isSleeping())) return; let lean = false; const set = t.frozen || t.taped;
      this.w.contactPair(c, o, (m, flip) => { if (m.numContacts() > 0 && (!set || m.normal().y * (flip ? -1 : 1) > 0.3)) lean = true; }); if (lean) near.wake = [...(near.wake ?? []), [t, r]]; // 札は、寄りかかっていた相手が動いたときだけ
    }); }
    for (const [t, r] of near.wake ?? []) t.frozen || t.taped ? this.melt.push({ r: t, by: r }) : t.body.wakeUp();
  }

  /** 接触力の立ち上がりを「ぶつかった音」として拾う */
  #impact(a, b, J) {
    const key = a.n < b.n ? a.n * 1e6 + b.n : b.n * 1e6 + a.n;
    let rec = this.pairs.get(key);
    if (!rec) { rec = { t: -1, last: -1 }; this.pairs.set(key, rec); }
    const fresh = this.tau - rec.last > 0.004;
    rec.last = this.tau;
    const ma = a.rec.def.type === 'dynamic' ? a.rec.body.mass() : Infinity, mb = b.rec.def.type === 'dynamic' ? b.rec.body.mass() : Infinity;
    const mu = 1 / (1 / ma + 1 / mb);
    const dv = J / mu;
    if (dv > (fresh ? 5 : 22) && this.tau - rec.t > 0.02) {
      rec.t = this.tau;
      const p = (a.rec.def.type === 'dynamic' ? a : b).rec.body.translation();
      this.events.push({ t: this.time, type: 'hit', a: a.rec.id, b: b.rec.id, sa: a.c.sound ?? a.rec.def.sound, sb: b.c.sound ?? b.rec.def.sound, na: a.c.note, nb: b.c.note, j: J, x: p.x, y: p.y, z: p.z });
    }
  }

  /**
   * 2 つに割れた銅の皿を鋼球が橋渡しすると回路が閉じ、電球が灯る。
   * フィラメントは「電気で温まり、T⁴ で放射して冷える」熱収支をそのまま積分するので、
   * 球が転がって接点が途切れるあいだは、ちらついてから安定する。
   */
  #circuit(step) {
    const L = this.lamp, dt = step / this.k; // 発熱は実際の時間で進む
    if (!L) return;
    let p = L.b.body.translation();
    const bridge = (r, q) => { const dx = q.x - L.x, dz = q.z - L.z; return r.ball.railForce > 0 && dx * dx < L.half * L.half && dz * dz < 9 && q.y < L.y; };
    let on = this.tapeOn ?? bridge(L.b, p);
    if (!on && this.live) for (const r of this.balls) if (r.def.conduct) { const q = r.body.translation(); if (bridge(r, q)) { on = true; p = q; break; } } // 電気を通す球なら、どれが橋を架けてもよい
    if (on !== L.on) {
      L.on = on; L.since = this.time;
      this.events.push({ t: this.time, type: 'circuit', on, x: p.x, y: p.y, z: p.z });
    }
    const T = L.T, x = T / 2700, ratio = 2700 / T;
    // 抵抗は T^1.2 に比例(x^1.2 = x·x^0.2 を平方根で近似せず、べき乗を避けて有理式で評価)
    const r02 = 0.62 + 0.48 * x - 0.1 * x * x;
    L.T = T + (dt * 2700 * ((on ? ratio / r02 : 0) - x * x * x * x)) / 0.21;
    if (L.T < 293) L.T = 293;
    if (!L.lit && on && this.time - L.since > 0.1) {
      L.lit = true; this.flags.lit = this.time;
      this.events.push({ t: this.time, type: 'flag', flag: 'lit', x: p.x, y: p.y, z: p.z });
      if (this.scroll) this.scroll.go = this.tau + 0.25;
    }
  }

  /** 巻物: 軸が紙をほどきながら落ちる(並進と回転の運動方程式。ヨーヨーと同じ) */
  #unroll(dt) {
    const S = this.scroll;
    if (!S || S.go < 0 || this.tau < S.go || S.done) return;
    const rest = S.len - S.s;
    const r2 = S.core * S.core + (S.paper * rest) / Math.PI; // 残りの紙で決まる巻き半径の 2 乗
    const beta = (0.5 * (S.core * S.core * S.mCore + r2 * S.mPaper * (rest / S.len))) / (r2 * (S.mCore + S.mPaper * (rest / S.len)));
    S.v += (this.g / (1 + beta)) * dt;
    S.v *= 1 - 0.9 * dt;
    S.s += S.v * dt;
    if (S.s >= S.len) {
      S.s = S.len;
      if (S.v > 14) { this.events.push({ t: this.time, type: 'hit', a: 'scroll', b: 'scroll', sa: 'scroll', sb: 'scroll', j: S.v * 6, x: S.x, y: S.y - S.len, z: S.z }); S.v *= -0.34; } else { S.v = 0; S.done = true; }
    }
  }

  // ------------------------------------------------------------ その場で遊ぶための入口
  /** 剛体を足す。def は world.bodies と同じ書き方 */
  add(def) { return this.#addBody(def); }
  /** 動かない立体を、机や壁と同じ剛体に足す */
  addFixed(list) { const rec = this.bodies[0]; for (const c of list) { const col = this.w.createCollider(this.#colliderDesc(c), rec.body); this.colliderInfo.set(col.handle, { rec, c, n: ++this.colliderCount }); } }
  remove(rec) {
    for (let i = 0; i < rec.body.numColliders(); i++) this.colliderInfo.delete(rec.body.collider(i).handle);
    if (this.hand?.rec === rec) this.hand = null;
    this.w.removeRigidBody(rec.body); this.byId.delete(rec.id);
    for (const list of [this.bodies, this.balls]) { const i = list.indexOf(rec); if (i >= 0) list.splice(i, 1); }
    if (this.pairs.size > 4000) this.pairs.clear();
  }
  setDt(dt) { if (dt === this.dt) return; this.base = this.tau; this.stepCount = 0; this.dt = dt; this.w.timestep = dt; }
  setTime(tau) { this.base = tau; this.stepCount = 0; this.tau = tau; this.time = tau / this.k; }
  /** 剛体がどれも止まっているとき、時間だけを進める(電球の熱と巻物は動きつづける) */
  idle(ms) { for (let i = 0; i < ms; i++) { this.setTime(this.tau + 0.001); this.#circuit(0.001); this.#unroll(0.001); } }

  /**
   * 指でつまむ。指の先(target)へ向かう速さを毎ステップ狙い、出せる力には上限を置く。
   * だから重い物はゆっくり付いてきて、何かに引っかかれば止まる。
   */
  #hold(h) {
    const { dt } = this, b = h.rec.body, p = b.translation(), v = b.linvel(); if (!b.isDynamic()) return; if (b.isSleeping()) b.wakeUp();
    if (h.pin) { // 蝶番や糸で留まっている物は、触れた点を引く
      const A = this.#anchorWorld(h.rec, h.at), u = b.velocityAtPoint(A), ex = h.target[0] - A.x, ey = h.target[1] - A.y, ez = h.target[2] - A.z, d = Math.sqrt(ex * ex + ey * ey + ez * ez), f = d > 1e-6 ? Math.min(14, 160 / d) : 0;
      let jx = ex * f - u.x, jy = ey * f - u.y, jz = ez * f - u.z; const l = Math.sqrt(jx * jx + jy * jy + jz * jz); if (l < 1e-6) return; jx /= l; jy /= l; jz /= l;
      const j = Math.min(l / this.#invMassAt(b, A, jx, jy, jz), b.mass() * 12 * this.g * dt); b.applyImpulseAtPoint({ x: jx * j, y: jy * j, z: jz * j }, A, true); return;
    }
    const ex = h.target[0] - p.x, ey = h.target[1] - p.y, ez = h.target[2] - p.z, d = Math.sqrt(ex * ex + ey * ey + ez * ez), f = d > 1e-6 ? Math.min(20, 300 / d) : 0;
    let ax = ex * f - v.x, ay = ey * f - v.y + this.g * dt, az = ez * f - v.z; const l = Math.sqrt(ax * ax + ay * ay + az * az), lim = 26 * this.g * dt; if (l > lim) { ax *= lim / l; ay *= lim / l; az *= lim / l; }
    b.setLinvel({ x: v.x + ax, y: v.y + ay, z: v.z + az }, true);
    const w = b.angvel(), k = h.rec.ball ? 1 - 3 * dt : 1 - 14 * dt; let wx = w.x * k, wy = w.y * k, wz = w.z * k;
    if (h.up) { // 札は、つまんでいるあいだにまっすぐ起きる
      const q = b.rotation(), yx = 2 * (q.x * q.y - q.w * q.z), yy = 1 - 2 * (q.x * q.x + q.z * q.z), yz = 2 * (q.y * q.z + q.w * q.x), s = (yy < 0 ? -190 : 190) * dt;
      wx -= yz * s; wz += yx * s;
    }
    b.setAngvel({ x: wx, y: wy, z: wz }, true);
  }

  /** 状態の監視 */
  #rule(i) {
    const r = this.rules[i];
    if (r.type === 'touch') {
      const a = this.byId.get(r.a), b = this.byId.get(r.b);
      let hit = false;
      this.w.contactPair(a.collider, b.collider, () => { hit = true; });
      if (!hit) return;
    } else if (r.type === 'bridge') {
      // 2 つに割れた銅の皿を鋼球が橋渡しすると回路が閉じる
      const b = this.byId.get(r.body), p = b.body.translation(), dx = p.x - r.x, dz = p.z - r.z;
      if (!(b.ball.railForce > 0) || dx * dx + dz * dz > r.within * r.within) return;
    } else if (r.type === 'below') {
      const p = this.byId.get(r.body).body.translation();
      if (p[r.axis ?? 'y'] > r.value) return;
    } else if (r.type === 'above') {
      const p = this.byId.get(r.body).body.translation();
      if (p[r.axis ?? 'y'] < r.value) return;
    }
    this.ruleDone[i] = true;
    this.flags[r.flag] = this.time;
    const at = this.byId.get(r.body ?? r.a).body.translation();
    this.events.push({ t: this.time, type: 'flag', flag: r.flag, x: at.x, y: at.y, z: at.z });
  }

  /** 力学的エネルギー(エルグ)。並進・回転・位置に分けて返す */
  energy(filter) {
    let trans = 0, rot = 0, pot = 0;
    for (const r of this.bodies) {
      if (r.def.type !== 'dynamic' || (filter && !filter(r))) continue;
      const b = r.body, m = b.mass(), v = b.linvel(), w = b.angvel(), c = b.worldCom();
      // 速度は半ステップずれた値なので、位置と同時刻に直してから評価する
      const vy = v.y - 0.5 * this.g * this.dt;
      trans += 0.5 * m * (v.x * v.x + vy * vy + v.z * v.z);
      if (r.ball) rot += 0.5 * r.ball.I * (w.x * w.x + w.y * w.y + w.z * w.z);
      else {
        const e = b.effectiveAngularInertia().elements;
        rot += 0.5 * (w.x * (e[0] * w.x + e[1] * w.y + e[2] * w.z) + w.y * (e[1] * w.x + e[3] * w.y + e[4] * w.z) + w.z * (e[2] * w.x + e[4] * w.y + e[5] * w.z));
      }
      pot += m * this.g * c.y;
    }
    return { trans, rot, pot, total: trans + rot + pot };
  }

  free() { this.w.free(); this.queue.free?.(); }
}
