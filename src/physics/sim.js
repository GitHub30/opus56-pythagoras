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
    this.g = opts.gravity ?? world.gravity;
    // 重力だけで動く装置は、g を変えても軌道が同じで時間だけ √(g0/g) 倍になる(相似則)。
    // 刻み幅も同じ比で伸ばし、1 ステップで落ちる距離を一定に保つ。
    this.k = Math.sqrt(this.g / world.gravity);
    this.dt = (opts.dt ?? world.dt) / this.k;
    this.time = 0;
    this.stepCount = 0;
    this.air = opts.air ?? true;
    this.events = [];
    this.flags = {};

    const w = (this.w = new RAPIER.World({ x: 0, y: -this.g, z: 0 }));
    w.timestep = this.dt;
    const ip = w.integrationParameters;
    ip.lengthUnit = 1;
    ip.numSolverIterations = world.solverIterations ?? 6;
    ip.contact_natural_frequency = (world.contactHz ?? 120) * this.k;
    ip.maxCcdSubsteps = 2;
    this.queue = new RAPIER.EventQueue(true);

    this.bodies = [];
    this.byId = new Map();
    this.colliderInfo = new Map();
    this.balls = [];
    for (const def of world.bodies) this.#addBody(def);
    this.joints = (world.joints ?? []).map((j) => this.#addJoint(j));
    this.surfaces = [
      ...(world.wires ?? []).map((d) => new Wire(d)),
      ...(world.revolves ?? []).map((d) => new Revolve(d)),
    ];
    this.ropes = (world.ropes ?? []).map((r) => this.#addRope(r));
    this.movers = (world.movers ?? []).map((m) => ({ ...m, b: this.byId.get(m.body) }));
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
      desc.setCanSleep(def.canSleep ?? true);
      if (def.ccd) desc.setCcdEnabled(true);
      if (def.linDamp) desc.setLinearDamping(def.linDamp * this.k);
      if (def.angDamp) desc.setAngularDamping(def.angDamp * this.k);
      if (def.ball) desc.setGravityScale(0); // 球の重力と空気抵抗は自前で積分する
      if (def.iters) desc.setAdditionalSolverIterations(def.iters);
    }
    const body = w.createRigidBody(desc);
    const rec = { id: def.id, def, body, ball: null, index: this.bodies.length };
    for (const c of def.colliders ?? []) {
      const cd = this.#colliderDesc(c);
      const col = w.createCollider(cd, body);
      this.colliderInfo.set(col.handle, { rec, c });
      if (rec.collider === undefined) rec.collider = col;
    }
    if (def.asleep && def.type === 'dynamic') body.sleep();
    if (def.ball) {
      const R = def.ball.r, m = body.mass();
      rec.ball = {
        R, m, I: 0.4 * m * R * R,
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
    d.setActiveEvents(RAPIER.ActiveEvents.CONTACT_FORCE_EVENTS);
    d.setContactForceEventThreshold(0);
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
    if (!rope.wasTaut && cdot > 15 * this.k) this.events.push({ t: this.time, type: 'taut', id: rope.def.id, v: cdot, x: s.A.x, y: s.A.y, z: s.A.z });
    rope.wasTaut = true;
    if (ba.isDynamic()) ba.applyImpulseAtPoint({ x: -lam * s.ax, y: -lam * s.ay, z: -lam * s.az }, s.A, true);
    if (bb.isDynamic()) bb.applyImpulseAtPoint({ x: -lam * s.bx, y: -lam * s.by, z: -lam * s.bz }, s.B, true);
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
    const { dt, k } = this;
    const b = rec.ball, body = rec.body;
    if (body.isSleeping() || !body.isEnabled()) { b.surf = 0; return; }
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
      c.rest = !b.prev.has(s) && vn < -6 * k ? -s.e * vn : 0;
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
        if (!b.prev.has(c.s) && -c.vin > 9 * k && this.time - b.lastImpact > 0.012 / k) {
          b.lastImpact = this.time;
          this.events.push({ t: this.time, type: 'hit', a: rec.id, b: c.s.id, sa: rec.def.sound, sb: c.s.sound, j: (m * -c.vin) / k, x: p.x, y: p.y, z: p.z });
        }
      }
      b.railForce = total / dt;
      b.railSurf = bs;
    } else { b.railForce = 0; b.railSurf = null; }

    body.setLinvel({ x: vx, y: vy, z: vz }, false);
    body.setAngvel({ x: wx, y: wy, z: wz }, false);
  }

  #move(m) {
    const T = this.time * this.k;
    let s = (T - m.t0) / m.dur;
    if (s < 0) s = 0; else if (s > 1) s = 1;
    s = s * s * (3 - 2 * s);
    m.b.body.setNextKinematicTranslation({
      x: m.from[0] + (m.to[0] - m.from[0]) * s,
      y: m.from[1] + (m.to[1] - m.from[1]) * s,
      z: m.from[2] + (m.to[2] - m.from[2]) * s,
    });
  }

  step() {
    const { dt, k } = this;
    for (const m of this.movers) this.#move(m);
    for (const r of this.balls) this.#solveBall(r);
    for (const r of this.ropes) this.#solveRope(r);
    this.w.step(this.queue);
    this.stepCount++;
    this.time = this.stepCount * dt;

    for (const r of this.balls) { r.ball.force = 0; r.ball.other = null; }
    this.queue.drainContactForceEvents((ev) => {
      const h1 = ev.collider1(), h2 = ev.collider2();
      const a = this.colliderInfo.get(h1), b = this.colliderInfo.get(h2);
      if (!a || !b) return;
      const F = ev.totalForceMagnitude();
      if (a.rec.ball) { a.rec.ball.force += F; a.rec.ball.other = b; }
      if (b.rec.ball) { b.rec.ball.force += F; b.rec.ball.other = a; }
      this.#impact(a, b, F * dt, h1, h2);
    });
    for (let i = 0; i < this.rules.length; i++) if (!this.ruleDone[i]) this.#rule(i);
  }

  /** 接触力の立ち上がりを「ぶつかった音」として拾う */
  #impact(a, b, J, h1, h2) {
    const { k } = this;
    const key = h1 < h2 ? h1 * 1e6 + h2 : h2 * 1e6 + h1;
    let rec = this.pairs.get(key);
    if (!rec) { rec = { t: -1, last: -1 }; this.pairs.set(key, rec); }
    const fresh = this.time - rec.last > 0.004 / k;
    rec.last = this.time;
    const ma = a.rec.def.type === 'dynamic' ? a.rec.body.mass() : Infinity, mb = b.rec.def.type === 'dynamic' ? b.rec.body.mass() : Infinity;
    const mu = 1 / (1 / ma + 1 / mb);
    const dv = J / mu / k;
    if (dv > (fresh ? 5 : 22) && this.time - rec.t > 0.02 / k) {
      rec.t = this.time;
      const p = (a.rec.def.type === 'dynamic' ? a : b).rec.body.translation();
      this.events.push({ t: this.time, type: 'hit', a: a.rec.id, b: b.rec.id, sa: a.c.sound ?? a.rec.def.sound, sb: b.c.sound ?? b.rec.def.sound, na: a.c.note, nb: b.c.note, j: J / k, x: p.x, y: p.y, z: p.z });
    }
  }

  /** 電気接点など、状態の監視 */
  #rule(i) {
    const r = this.rules[i];
    if (r.type === 'touch') {
      const a = this.byId.get(r.a), b = this.byId.get(r.b);
      let hit = false;
      this.w.contactPair(a.collider, b.collider, () => { hit = true; });
      if (!hit) return;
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
