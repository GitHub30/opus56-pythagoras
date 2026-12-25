// 装置の部品表を組み立てる。1 つの記述から「物理(当たり判定・質量)」と「見た目(形・素材)」の両方が出る。
import { V, Q } from './vec.js';

/** 材料の物性(密度 g/cm³、摩擦係数、反発係数) */
export const MATERIAL = {
  steel: { density: 7.85, mu: 0.3, e: 0.35, sound: 'steel' },
  bronze: { density: 8.25, mu: 0.3, e: 0.35, sound: 'steel' }, // ベリリウム銅(硬くてよく弾み、電気を通す)
  brass: { density: 8.5, mu: 0.3, e: 0.35, sound: 'brass' },
  copper: { density: 8.96, mu: 0.3, e: 0.3, sound: 'brass' },
  glass: { density: 2.5, mu: 0.25, e: 0.45, sound: 'glass' },
  wood: { density: 0.65, mu: 0.4, e: 0.25, sound: 'wood' },
  paper: { density: 0.8, mu: 0.45, e: 0.1, sound: 'book' },
  felt: { density: 0.3, mu: 0.6, e: 0.05, sound: 'felt' },
  desk: { density: 0.7, mu: 0.45, e: 0.25, sound: 'desk' },
};

const r5 = (x) => Math.round(x * 1e5) / 1e5;
const rnd = (a) => a.map(r5);
const r7 = (a) => a.map((x) => Math.round(x * 1e7) / 1e7);

export class Builder {
  constructor() {
    this.bodies = [{ id: 'world', type: 'fixed', colliders: [], sound: 'desk' }];
    this.joints = []; this.wires = []; this.revolves = []; this.ropes = [];
    this.movers = []; this.rules = []; this.cradles = []; this.fields = []; this.visuals = []; this.marks = {};
    this.lights = [];
  }

  /** 動かない部品。phys=false なら見た目だけ */
  fixed(part, phys = true) {
    if (phys) this.bodies[0].colliders.push(this.#collider(part));
    if (part.visible !== false) this.visuals.push(this.#visual(part, null));
    return part;
  }

  /** 動く部品(剛体)。parts は剛体のローカル座標で書く */
  body(id, { type = 'dynamic', pos = [0, 0, 0], rot = Q.id, parts, ...rest }) {
    const b = { id, type, pos: rnd(pos), rot: r7(rot), colliders: [], ...rest };
    for (const p of parts) {
      if (p.phys !== false) b.colliders.push(this.#collider(p));
      if (p.visible !== false) this.visuals.push(this.#visual(p, id));
    }
    b.sound ??= MATERIAL[parts[0].mat]?.sound;
    this.bodies.push(b);
    return b;
  }

  ball(id, { pos, r, mat = 'steel', density, look, ...rest }) {
    return this.body(id, {
      pos, ball: { r, crr: mat === 'steel' ? 0.0015 : 0.003 }, ccd: true, sound: MATERIAL[mat].sound,
      parts: [{ kind: 'ball', r, mat, density, look: look ?? mat, mu: rest.mu, e: rest.e }], ...rest,
    });
  }

  #collider(p) {
    const m = MATERIAL[p.mat] ?? MATERIAL.wood;
    const c = {
      density: p.density ?? m.density, mu: p.mu ?? m.mu, e: p.e ?? m.e, sound: p.sound ?? m.sound,
    };
    if (p.pos) c.pos = rnd(p.pos);
    if (p.rot) c.rot = r7(p.rot);
    if (p.note !== undefined) c.note = p.note;
    if (p.eMax) c.eMax = true;
    if (p.muMin) c.muMin = true;
    if (p.groups !== undefined) c.groups = p.groups;
    switch (p.kind) {
      case 'box': c.shape = 'box'; c.size = rnd(p.size); break;
      case 'ball': c.shape = 'ball'; c.r = p.r; break;
      case 'cyl': c.shape = 'cyl'; c.r = p.r; c.h = p.h; break;
      case 'capsule': c.shape = 'capsule'; c.r = p.r; c.h = p.h; break;
      case 'hull': c.shape = 'hull'; c.pts = rnd(p.pts); break;
      case 'prism': { // XY 平面の凸多角形を Z 方向に depth だけ押し出す
        c.shape = 'hull'; c.pts = [];
        for (let i = 0; i < p.pts.length; i += 2) for (const s of [-1, 1]) c.pts.push(r5(p.pts[i]), r5(p.pts[i + 1]), r5((s * p.depth) / 2));
        break;
      }
      default: throw new Error(`no collider for ${p.kind}`);
    }
    return c;
  }

  #visual(p, body) {
    const v = { ...p };
    delete v.phys; delete v.density; delete v.mu; delete v.e; delete v.visible; delete v.eMax; delete v.muMin; delete v.groups;
    if (body) v.body = body;
    if (v.pos) v.pos = rnd(v.pos);
    if (v.rot) v.rot = r7(v.rot);
    return v;
  }

  /** 見た目だけの部品 */
  look(part) { this.visuals.push(this.#visual(part, part.body ?? null)); return part; }

  wire(id, pts, r, opt = {}) {
    const { mat = 'brass', visible = true, phys = true, trim = 0, ...rest } = opt; // trim: 見た目だけ、始まりをこの長さ(cm)切り詰める
    const flat = rnd(pts.flat());
    if (phys) this.wires.push({ id, r, pts: flat, ...rest });
    let from = 0; for (let s = 0; s < trim; from++) s += Math.hypot(...[0, 1, 2].map((c) => pts[from + 1][c] - pts[from][c]));
    if (visible) this.visuals.push({ kind: 'tube', r, pts: flat.slice(from * 3), mat, id });
  }

  joint(j) { this.joints.push(j); return j; }
  rope(r) { this.ropes.push(r); return r; }
  mark(name, p) { this.marks[name] = Array.isArray(p) ? rnd(p) : p; }

  finish(extra = {}) {
    const { bodies, joints, wires, revolves, ropes, movers, rules, cradles, fields, visuals, marks } = this;
    return { gravity: 979.76, dt: 0.001, solverIterations: 5, contactHz: 120, bodies, joints, wires, revolves, ropes, movers, rules, cradles, fields, visuals, marks, ...extra };
  }
}

export { V, Q };
