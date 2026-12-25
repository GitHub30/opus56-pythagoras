// 実時間の描画エンジン
import * as THREE from 'three';
import { HEAD, VERT, FRAG, GLASS_FRAG, SKY_FRAG, DEPTH_VERT, DEPTH_FRAG, LIGHT } from './glsl.js';
import { buildParts } from './parts.js';
import { NAMES, TABLE, GLASS, materialOf } from './materials.js';
import { noiseVolume, colorTable, footprintTable, FOOT, GLASS_TINT } from './lut.js';
import { DOMINO } from '../machine/stage2.js';
import { SUN, SUN_L, SKY_L, LAMP_C, LAMP_I, WINDOW, PROBES, ATLAS } from './light.js';
import { ROOM } from '../machine/dress.js';
import { DESK } from '../machine/world.js';
import { Post } from './post.js';
import { Extras } from './extras.js';
import { Balls } from './balls.js';
import { AT, HEAD as TOP, STRIDE, BALL, MAX } from '../live/kinds.js';

const M4 = THREE.Matrix4, V3 = THREE.Vector3;
const tex = (data, w, h, format, type, opt = {}) => { const t = new THREE.DataTexture(data, w, h, format, type); t.minFilter = t.magFilter = THREE.NearestFilter; t.generateMipmaps = false; Object.assign(t, opt); t.needsUpdate = true; return t; };
const NFIX = 14, NSPH = NFIX + MAX; // 装置の球の数と、足した球まで含めた枠の数
const ENV = { n: 8, x0: -105, dx: 30, y: 17 };

export const QUALITY = {
  high: { sun: 3072, sunD: 2048, msaa: 4, mirror: 0.5, dof: 1 },
  low: { sun: 2048, sunD: 1536, msaa: 4, mirror: 0.34, dof: 1 },
};

export class Engine {
  constructor(canvas, quality = 'high') {
    this.q = { ...QUALITY[quality] };
    const r = (this.gl = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, depth: false, stencil: false, powerPreference: 'high-performance' }));
    r.outputColorSpace = THREE.LinearSRGBColorSpace; r.toneMapping = THREE.NoToneMapping; r.autoClear = false; r.info.autoReset = false; r.setPixelRatio(1);
    this.dummy = new THREE.Camera(); this.dummy.matrixAutoUpdate = false;
    this.view = new THREE.PerspectiveCamera(30, 1, 2, 900);
    this.day = 1; this.sunK = 1; this.lampT = 293; this.time = 0; this.lightCode = LIGHT;
  }

  /** assets: { world, charts, day, lamp, probes, tape, decals } */
  async build(assets, step = async () => {}) {
    const { world, tape } = assets; this.world = world; this.tape = tape;
    await step('形を組み立てています');
    const parts = (this.parts = buildParts(world));
    this.#uniforms(assets);
    await step('素材を塗っています');
    this.#meshes(parts, assets.charts);
    this.#dynamics(parts, world);
    this.extras = new Extras(this, world, assets);
    this.setTime(0);
    await step('光を通しています');
    this.#sunTargets(); this.#footprints(); this.#mirror();
    this.post = new Post(this);
    await this.compile(step);
    this.renderSunStatic();
    await step('映り込みを測っています');
    await this.captureEnv(step);
  }

  /** 使うシェーダーを先に用意しておく。対応していれば、画面を止めずに裏で同時に進む */
  async compile(step) {
    const list = [this.scene, this.dynScene, this.lite, this.dynLite, this.shade, this.dynShade, this.glass, this.dynGlass, this.extras.scene, this.extras.glass]; let done = 0;
    await Promise.all(list.map(async (s) => { await this.gl.compileAsync(s, this.dummy); await step('光の道筋を確かめています', ++done / list.length); }));
  }

  // -------------------------------------------------------------- 共通の値
  #uniforms({ day, lamp, sun, desk, light, probes, decals }) {
    const m = new Float32Array(64 * 4 * 4);
    NAMES.forEach((n, i) => { const t = TABLE[n]; m.set([...t.a, t.cls], i * 4); m.set([...t.b, t.rough], (64 + i) * 4); m.set([t.coat, t.bump, t.k[0], t.k[1]], (128 + i) * 4); });
    const noise = new THREE.Data3DTexture(noiseVolume(), 64, 64, 64); noise.format = THREE.RGBAFormat; noise.wrapS = noise.wrapT = noise.wrapR = THREE.RepeatWrapping; noise.minFilter = THREE.LinearMipmapLinearFilter; noise.magFilter = THREE.LinearFilter; noise.generateMipmaps = true; noise.needsUpdate = true;
    const [nx, ny, nz] = PROBES.size, pr = new THREE.Data3DTexture(probes, nx, ny, nz * 6); pr.format = THREE.RGBAFormat; pr.type = THREE.HalfFloatType; pr.minFilter = pr.magFilter = THREE.LinearFilter; pr.needsUpdate = true;
    const nb = (this.nb = this.parts.idx.count); this.bodyData = new Float32Array(nb * 2 * 4); this.bodyX = new Float32Array(nb * 4);
    for (let i = 0; i < nb; i++) { this.bodyData[(nb + i) * 4 + 3] = 1; this.bodyX[i * 4 + 3] = -1; }
    const sph = Array.from({ length: NSPH }, () => new THREE.Vector4(0, -999, 0, 0.1)), sphC = Array.from({ length: NSPH }, () => new THREE.Vector4());
    const lut = tex(colorTable(), 256, 4, THREE.RGBAFormat, THREE.FloatType);
    const W = WINDOW;
    this.u = {
      uVP: { value: new M4() }, uClip: { value: new THREE.Vector4(0, 0, 0, 1) }, uEye: { value: new V3() }, uJit: { value: 0 },
      tMat: { value: tex(m, 64, 4, THREE.RGBAFormat, THREE.FloatType) }, tN: { value: noise }, tLut: { value: lut }, tDecal: { value: decals },
      tBody: { value: tex(this.bodyData, nb, 2, THREE.RGBAFormat, THREE.FloatType) }, tBodyX: { value: tex(this.bodyX, nb, 1, THREE.RGBAFormat, THREE.FloatType) },
      tDay: { value: day }, tLampMap: { value: lamp }, tRange: { value: null }, uLmScale: { value: new THREE.Vector4(light.day, light.lamp, 0, 0) },
      tProbe: { value: pr }, uPrMin: { value: new V3(...PROBES.min) }, uPrStep: { value: new V3(...PROBES.step) }, uPrSize: { value: new V3(...PROBES.size) },
      uSunDir: { value: new V3(...SUN) }, uSunL: { value: new V3(...SUN_L) }, uSky: { value: new V3(...SKY_L) }, uDay: { value: 1 }, uSunK: { value: 1 }, uLamp: { value: new THREE.Vector4(...LAMP_C, 0) }, uLampPos: { value: new V3(...this.world.marks.bulb) },
      uWin: { value: new THREE.Vector4(W.y0, W.z0, W.y1, W.z1) }, uWinM: { value: new THREE.Vector4(W.mz[0], W.mz[1], W.my, W.hz) }, uWinX: { value: W.x },
      uRoomA: { value: new THREE.Vector4(ROOM.x0, ROOM.y0, ROOM.z0, 0) }, uRoomB: { value: new THREE.Vector4(ROOM.x1, ROOM.y1, ROOM.z1, 0) }, uDesk: { value: new THREE.Vector4(DESK.w / 2, DESK.d / 2, 0, 0) },
      tEnv: { value: null }, uEnvX: { value: new THREE.Vector4(ENV.x0, ENV.dx, ENV.n, ENV.y) },
      tSunS: { value: null }, tSunSZ: { value: null }, tSunD: { value: null }, tSunDZ: { value: null }, uSunSVP: { value: new M4() }, uSunDVP: { value: new M4() }, uSunS: { value: new V3() }, uSunD: { value: new V3() }, uSunX: { value: new V3() }, uSunY: { value: new V3() }, tSunMap: { value: sun }, tSunDesk: { value: desk },
      uSph: { value: sph }, uSphC: { value: sphC }, uSphF: { value: new Float32Array(NSPH).fill(-999) }, uSphN: { value: NFIX },
      tDeskAO: { value: null }, uDeskAO: { value: new THREE.Vector4(-DESK.w / 2, -DESK.d / 2, 1 / DESK.w, 1 / DESK.d) },
      tMirror: { value: null }, uMirror: { value: new THREE.Vector4(1, 0, 0, 0) }, uMirrorVP: { value: new M4() },
    };
    this.defines = { FLOOR: `${NAMES.indexOf('floor')}.`, DYE: `${NAMES.indexOf('paint')}.`, BOOK: `${NAMES.indexOf('book')}.`, LAMPI: `${LAMP_I}.`, NSPH, NFIX };
  }

  material(frag, { cls = 2, dynamic = false, lite = false, free = false, ...rest } = {}) {
    const defines = { ...this.defines, CLS: cls }; if (dynamic) defines.DYNAMIC = 1; if (lite) defines.LITE = 1; if (free) defines.FREE = 1;
    return new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: rest.vert ?? VERT, fragmentShader: frag, uniforms: { ...this.u, ...rest.uniforms }, defines, side: rest.side ?? THREE.FrontSide, transparent: !!rest.transparent, depthWrite: rest.depthWrite ?? !rest.transparent, ...(rest.transparent ? { blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor } : { blending: THREE.NoBlending }) }); // alpha は奥行きなので、半透明のものは書き換えない
  }

  // -------------------------------------------------------------- 形 → GPU
  #geometry(w, dynamic) {
    const n = w.n, N = new Int8Array(n * 4), A = new Uint8Array(n * 4), attr = {};
    for (let i = 0; i < n; i++) { for (let k = 0; k < 3; k++) N[i * 4 + k] = Math.round(w.N[i * 3 + k] * 127); A[i * 4] = w.M[i]; A[i * 4 + 1] = w.T[i]; A[i * 4 + 2] = w.S[i]; if (!dynamic) { A[i * 4 + 3] = w.C[i] & 255; N[i * 4 + 3] = w.C[i] >> 8; } } // 余りの 2 バイトに、展開図の区画の番号を入れる
    attr.position = new THREE.BufferAttribute(w.P.slice(0, n * 3), 3); attr.aN = new THREE.BufferAttribute(N, 4, true); attr.aO = new THREE.BufferAttribute(w.O.slice(0, n * 3), 3); attr.aM = new THREE.BufferAttribute(A, 4, false);
    if (dynamic) attr.aB = new THREE.BufferAttribute(w.B.slice(0, n), 1, false);
    else { const L = new Uint16Array(n * 2); for (let i = 0; i < n; i++) { L[i * 2] = Math.round((w.LM[i * 2] / ATLAS.width) * 65535); L[i * 2 + 1] = Math.round((w.LM[i * 2 + 1] / ATLAS.height) * 65535); } attr.aLm = new THREE.BufferAttribute(L, 2, true); }
    return attr;
  }
  #mesh(attr, index, box) {
    const g = new THREE.BufferGeometry(); for (const k in attr) g.setAttribute(k, attr[k]); g.setIndex(index); g.boundingSphere = new THREE.Sphere(new V3(), 1e6);
    return { g, box };
  }

  #meshes({ stat }, { rects: charts, ranges }) {
    // 展開図の区画は、焼き込んだときの割り付けをそのまま使う
    stat.LM = new Float32Array(stat.n * 2);
    for (let i = 0; i < stat.n; i++) {
      const c = stat.C[i], x = charts[c * 4], yt = charts[c * 4 + 1], y = yt & 0x7fff, w = charts[c * 4 + 2], h = charts[c * 4 + 3], [cw, ch] = stat.charts[c];
      let u = Math.min(1, Math.max(0, stat.U[i * 2] / cw)), v = Math.min(1, Math.max(0, stat.U[i * 2 + 1] / ch)); if (yt & 0x8000) [u, v] = [v, u];
      stat.LM[i * 2] = x + 0.5 + u * (w - 1); stat.LM[i * 2 + 1] = y + 0.5 + v * (h - 1);
    }
    this.floors = this.#floors(stat, ranges); this.u.tRange.value = tex(Float32Array.from(ranges, (x) => x / 65535), 2, ranges.length / 8, THREE.RGBAFormat, THREE.FloatType);
    const attr = this.#geometry(stat, false), scene = (this.scene = new THREE.Scene()), lite = (this.lite = new THREE.Scene()), shade = (this.shade = new THREE.Scene()), glass = (this.glass = new THREE.Scene());
    for (const s of [scene, lite, shade, glass]) s.matrixWorldAutoUpdate = false;
    this.items = [];
    const cls = { wood: 0, metal: 1, plain: 2 }, cell = 36;
    this.mats = {}; this.liteMats = {};
    for (const k in cls) { this.mats[k] = this.material(FRAG, { cls: cls[k] }); this.liteMats[k] = this.material(FRAG, { cls: cls[k], lite: true }); }
    this.skyMat = this.material(SKY_FRAG, { side: THREE.DoubleSide });
    this.depthMat = this.material(DEPTH_FRAG, { vert: DEPTH_VERT, side: THREE.DoubleSide });
    this.glassMat = this.material(GLASS_FRAG); this.paneMat = this.material(GLASS_FRAG, { transparent: true });
    for (const [name, idx] of stat.groups) {
      const [zone, kind] = name.split(':'), bins = new Map();
      for (let i = 0; i < idx.length; i += 3) { const x = stat.P[idx[i] * 3], key = zone === 'room' ? 'r' : Math.floor((x + 130) / cell); let b = bins.get(key); if (!b) bins.set(key, (b = [])); b.push(idx[i], idx[i + 1], idx[i + 2]); }
      for (const [, tri] of bins) {
        const box = new THREE.Box3(), p = new V3(); for (const v of tri) box.expandByPoint(p.fromArray(stat.P, v * 3));
        const { g } = this.#mesh(attr, new THREE.BufferAttribute(Uint32Array.from(tri), 1), box), item = { box, room: zone === 'room', kind, list: [] };
        const add = (s, mat, order = 0) => { const o = new THREE.Mesh(g, mat); o.frustumCulled = false; o.matrixAutoUpdate = false; o.renderOrder = order; s.add(o); item.list.push(o); return o; };
        if (kind === 'glass' || kind === 'pane') { item.main = add(glass, kind === 'glass' ? this.glassMat : this.paneMat, kind === 'glass' ? 0 : 5); }
        else if (kind === 'sky') { item.main = add(scene, this.skyMat, 9); item.lite = add(lite, this.skyMat); }
        else { item.main = add(scene, this.mats[kind], zone === 'room' ? 5 : 1); item.lite = add(lite, this.liteMats[kind]); if (zone !== 'room') item.shade = add(shade, this.depthMat); }
        this.items.push(item);
      }
    }
  }

  /** 床と敷物の上面が、展開図のどこに焼き込まれているか: 場所 (x, z) → 展開図の位置(1 次式)と、明るさの範囲。床に落ちた球を照らすのに使う */
  #floors(stat, ranges) {
    const out = { u: [], v: [], a: [], b: [] };
    for (const name of ['floor', 'rug']) {
      const m = NAMES.indexOf(name), by = new Map(); for (let i = 0; i < stat.n; i++) if (stat.M[i] === m && stat.N[i * 3 + 1] > 0.999) by.set(stat.C[i], (by.get(stat.C[i]) ?? []).concat(i));
      const [c, list] = [...by].map(([c, L]) => { const x = L.map((i) => stat.P[i * 3]); return [c, L, Math.max(...x) - Math.min(...x)]; }).sort((p, q) => q[2] - p[2])[0]; // いちばん広い面
      const fit = (k, size) => { const A = Array.from({ length: 3 }, () => [0, 0, 0, 0]); for (const i of list) { const r = [stat.P[i * 3], stat.P[i * 3 + 2], 1, stat.LM[i * 2 + k] / size]; for (let p = 0; p < 3; p++) for (let q = 0; q < 4; q++) A[p][q] += r[p] * r[q]; } // 最小二乗
        for (let p = 0; p < 3; p++) for (let q = 0; q < 3; q++) if (q !== p) { const f = A[q][p] / A[p][p]; for (let z = p; z < 4; z++) A[q][z] -= f * A[p][z]; } return new THREE.Vector4(A[0][3] / A[0][0], A[1][3] / A[1][1], A[2][3] / A[2][2], 0); };
      const R = (k) => new THREE.Vector4(...[0, 1, 2, 3].map((z) => ranges[c * 8 + k + z] / 65535)); out.u.push(fit(0, ATLAS.width)); out.v.push(fit(1, ATLAS.height)); out.a.push(R(0)); out.b.push(R(4));
    } return out;
  }

  // -------------------------------------------------------------- 動くもの
  #dynamics({ dyn, idx }, world) {
    const attr = this.#geometry(dyn, true), cls = { wood: 0, metal: 1, plain: 2 };
    this.dynScene = new THREE.Scene(); this.dynLite = new THREE.Scene(); this.dynShade = new THREE.Scene(); this.dynGlass = new THREE.Scene();
    for (const s of [this.dynScene, this.dynLite, this.dynShade, this.dynGlass]) s.matrixWorldAutoUpdate = false;
    this.dynDepth = this.material(DEPTH_FRAG, { vert: DEPTH_VERT, dynamic: true, side: THREE.DoubleSide });
    // 球の影は計算で描くので、影の地図には入れない。糸は細すぎて、実際にもほとんど影ができない
    const thread = NAMES.indexOf('thread');
    const radius = new Map(world.bodies.filter((b) => b.ball || /^cradle/.test(b.id)).map((b) => [idx.get(b.id), b.ball?.r ?? 1.1])), onBall = (i) => { const r = radius.get(dyn.B[i]); return r && Math.abs(Math.hypot(dyn.P[i * 3], dyn.P[i * 3 + 1], dyn.P[i * 3 + 2]) - r) < 0.01 * r; };
    for (const [name, tri] of dyn.groups) {
      const kind = name.split(':')[1], { g } = this.#mesh(attr, new THREE.BufferAttribute(Uint32Array.from(tri), 1));
      const cast = []; for (let i = 0; i < tri.length; i += 3) if (!onBall(tri[i]) && dyn.M[tri[i]] !== thread) cast.push(tri[i], tri[i + 1], tri[i + 2]);
      const add = (s, mat) => { const o = new THREE.Mesh(g, mat); o.frustumCulled = false; o.matrixAutoUpdate = false; s.add(o); };
      if (kind === 'glass') { add(this.dynGlass, this.material(GLASS_FRAG, { dynamic: true })); continue; } // ガラスの影は計算で描く
      add(this.dynScene, this.material(FRAG, { cls: cls[kind], dynamic: true })); add(this.dynLite, this.material(FRAG, { cls: cls[kind], dynamic: true, lite: true })); if (cast.length) { const o = new THREE.Mesh(this.#mesh(attr, new THREE.BufferAttribute(Uint32Array.from(cast), 1)).g, this.dynDepth); o.frustumCulled = false; o.matrixAutoUpdate = false; this.dynShade.add(o); }
    }
    // 球の一覧(映り込み・接地影・集光に使う)
    this.spheres = []; this.dominoes = [];
    for (const b of world.bodies) {
      const i = idx.get(b.id); if (!i) continue;
      const v = world.visuals.find((x) => x.body === b.id);
      if (b.ball || /^cradle/.test(b.id)) {
        const k = this.spheres.length, r = b.ball?.r ?? 1.1, glass = v.mat === 'glass', paint = v.look === 'lacquerRed';
        const c = glass ? GLASS_TINT[GLASS[v.look]].map((x) => 0.25 + 0.75 * x ** 0.6) : paint ? TABLE.lacquerRed.a : TABLE[v.look]?.a ?? [0.6, 0.6, 0.6];
        this.spheres.push({ id: b.id, y0: b.pos[1], i, r, k }); this.u.uSph.value[k].w = r; this.u.uSphC.value[k].set(...c, glass ? 2 : paint ? 1 : 0);
        this.bodyX.set([0, 0, r, k], i * 4);
      } else if (/^(dom|grow)\d/.test(b.id)) {
        const s = v.size, [mat, tint] = materialOf(v); this.bodyX.set([s[1], tint + (NAMES[mat] === 'grow' ? 256 : 0), 0, -1], i * 4); // 高さと染料の番号(球に映る札の色)
         this.dominoes.push({ i, size: s });
      }
    }
    this.wheel = idx.get('~wheel'); this.idx = idx; this.setTape(this.tape); this.balls = new Balls(this);
  }
  /** 軌道テープを差し替える(重力を変えた実験) */
  setTape(tape) { this.tape = tape; this.tracks = tape.bodies.map((b) => ({ b, i: this.idx.get(b.id) })); }

  /** 球の下が木や金属の台でふさがれているとき、その台の高さ。何もなければ -999。台より下の面には、この球は映らない */
  #under({ id, y0, r }, x, y, z) {
    const [fx, , fz] = this.world.marks.funnel;
    if (/^cradle/.test(id)) return y0 - r - 0.4;
    if (/^marble/.test(id)) return Math.hypot(x - fx, z - fz) < 9.6 && y > 14 && y < 24 ? -999 : y - r - 0.5;
    if (id === 'ballB') return y > 21 && z < -6.1 ? y - r - 0.9 : -999;
    if (id === 'red') return y > 30 && z < -12 ? y - r - 0.6 : -999;
    return x > -3 || (x > -83 && x < -72 && y < 26) ? y - r - 0.9 : -999; // ballA: 積み木の上と、銅鑼の下の受け皿
  }

  /** t: ミリ秒(基準の重力での時刻) */
  setTime(t) {
    this.time = t; this.balls?.clear();
    const D = this.bodyData, n = this.nb, p = [0, 0, 0], q = [0, 0, 0, 1], S = (id) => this.tape.scalar(id, t);
    for (const { b, i } of this.tracks) { this.tape.position(b, t, p); this.tape.rotation(b, t, q); D.set(p, i * 4); D.set(q, (n + i) * 4); }
    this.#settle(S('rope') - this.tape.scalar('rope', 0), S('lampT'), S('scroll'));
  }
  /** その場で動いている装置の姿を写す。H は裏方(Worker)が並べた数、dt は前のコマからの秒数 */
  setLive(H, dt = 0.016) {
    const D = this.bodyData, n = this.nb, end = H.length - MAX * BALL; let i = 1;
    for (let o = TOP; o < end; o += STRIDE, i++) { for (let c = 0; c < 3; c++) D[i * 4 + c] = H[o + c]; for (let c = 0; c < 4; c++) D[(n + i) * 4 + c] = H[o + 3 + c]; }
    this.balls.update(H, end, dt); const b = (this.bucket ??= this.world.bodies.find((x) => x.id === 'bucket')), S = this.tape;
    this.#settle(S.scalar('rope', 900) - S.scalar('rope', 0) - (b.pos[1] - D[this.idx.get('bucket') * 4 + 1]), H[AT.lampT], H[AT.scroll]); // 桶が下がったぶん、止め具の側の糸が短くなる
  }
  /** 剛体の姿勢が決まったあとの仕上げ。rope: 滑車から止め具までの糸の長さ  T: フィラメントの温度  scroll: 巻物のほどけた長さ */
  #settle(rope, T, scroll) {
    const D = this.bodyData, n = this.nb, [wx, wy, wz, wr] = this.world.marks.wheel, a = rope / wr;
    D.set([wx, wy, wz], this.wheel * 4); D.set([0, 0, Math.sin(a / 2), Math.cos(a / 2)], (n + this.wheel) * 4);
    for (const s of this.spheres) { const x = D[s.i * 4], y = D[s.i * 4 + 1], z = D[s.i * 4 + 2]; this.u.uSph.value[s.k].set(x, y, z, s.r); this.u.uSphF.value[s.k] = this.#under(s, x, y, z); }
    this.u.tBody.value.needsUpdate = true;
    // フィラメント: 温度の 4 乗で光り、低い温度ほど赤い
    const x = T / 2700; this.lampT = T;
    const g = Math.max(0, x) ** 9; this.u.uLamp.value.set(LAMP_C[0], LAMP_C[1] * Math.min(1, x ** 3), LAMP_C[2] * Math.min(1, x ** 6), g < 1e-3 ? 0 : g);
    this.extras?.update(scroll);
  }

  // -------------------------------------------------------------- 影
  #sunBasis() {
    const z = new V3(...SUN), x = new V3(0, 1, 0).cross(z).normalize(), y = z.clone().cross(x);
    return { x, y, z };
  }
  #ortho(cx, cy, hx, hy, z0, z1) { const { x, y, z } = this.#sunBasis(), d = z1 - z0; return new M4().set(x.x / hx, x.y / hx, x.z / hx, -cx / hx, y.x / hy, y.y / hy, y.z / hy, -cy / hy, (-2 * z.x) / d, (-2 * z.y) / d, (-2 * z.z) / d, (z1 + z0) / d, 0, 0, 0, 1); }
  #depthTarget(w, h) {
    const d = new THREE.DepthTexture(w, h, THREE.UnsignedIntType); d.compareFunction = THREE.LessEqualCompare; d.minFilter = d.magFilter = THREE.LinearFilter;
    return new THREE.WebGLRenderTarget(w, h, { depthTexture: d, format: THREE.RGFormat, type: THREE.UnsignedByteType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
  }
  #sunTargets() {
    const { x, y, z } = this.#sunBasis(), lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
    for (const px of [-117, 117]) for (const py of [-1, 58]) for (const pz of [-42, 42]) { const p = new V3(px, py, pz); [x, y, z].forEach((a, i) => { const v = p.dot(a); lo[i] = Math.min(lo[i], v); hi[i] = Math.max(hi[i], v); }); }
    const cx = (lo[0] + hi[0]) / 2, cy = (lo[1] + hi[1]) / 2, h = Math.max(hi[0] - lo[0], hi[1] - lo[1]) / 2 + 1; this.sunRange = [lo[2] - 2, hi[2] + 2];
    this.u.uSunSVP.value.copy(this.#ortho(cx, cy, h, h, ...this.sunRange));
    this.sunSpan = this.sunRange[1] - this.sunRange[0]; this.u.uSunS.value.set(2 * h, this.q.sun, this.sunSpan); this.u.uSunX.value.copy(x); this.u.uSunY.value.copy(y);
    this.sunS = this.#depthTarget(this.q.sun, this.q.sun); this.sunD = this.#depthTarget(this.q.sunD, this.q.sunD);
    this.u.tSunS.value = this.sunS.depthTexture; this.u.tSunSZ.value = this.sunS.texture; this.u.tSunD.value = this.sunD.depthTexture; this.u.tSunDZ.value = this.sunD.texture;
  }
  draw(scene, target, vp, clear = true, face) {
    const { gl } = this; if (vp) this.u.uVP.value.copy(vp);
    gl.setRenderTarget(target, face); if (clear) gl.clear(true, true, false); gl.render(scene, this.dummy);
  }
  #shadow(scene, target, vp) { this.gl.setClearColor(0xffffff, 1); this.draw(scene, target, vp); this.gl.setClearColor(0, 1); }
  renderSunStatic() { this.#shadow(this.shade, this.sunS, this.u.uSunSVP.value); }
  renderSunDynamic(center, radius) {
    const { x, y } = this.#sunBasis(), n = this.q.sunD, h = Math.min(150, Math.max(24, radius)), s = (2 * h) / n; // 1 texel ごとに動かして影の縁の揺れを防ぐ
    const cx = Math.round(center.dot(x) / s) * s, cy = Math.round(center.dot(y) / s) * s;
    this.u.uSunD.value.set(2 * h, n, this.sunSpan);
    this.u.uSunDVP.value.copy(this.#ortho(cx, cy, h, h, ...this.sunRange));
    this.#shadow(this.dynShade, this.sunD, this.u.uSunDVP.value);
  }

  // -------------------------------------------------------------- ドミノの接地影
  #footprints() {
    const { nu, nv, np } = FOOT, t = new THREE.Data3DTexture(footprintTable(DOMINO), nu, nv, np); t.format = THREE.RedFormat; t.minFilter = t.magFilter = THREE.LinearFilter; t.unpackAlignment = 1; t.needsUpdate = true;
    const n = this.dominoes.length, g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0]), 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
    this.footA = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4); this.footB = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3); g.setAttribute('iA', this.footA); g.setAttribute('iB', this.footB); g.instanceCount = n;
    const mat = new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, uniforms: { t: { value: t }, d: this.u.uDeskAO }, depthTest: false, depthWrite: false, transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.DstColorFactor, blendDst: THREE.ZeroFactor, blendEquation: THREE.AddEquation, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneFactor, blendEquationAlpha: THREE.MinEquation, side: THREE.DoubleSide,
      vertexShader: HEAD + `in vec3 position; in vec4 iA; in vec3 iB; uniform vec4 d; out vec3 c; flat out float y;
        void main() { vec2 q = vec2(mix(${FOOT.u0}., ${FOOT.u1}., position.x), mix(-${FOOT.v1}., ${FOOT.v1}., position.y)); c = vec3(position.x, q.y / ${FOOT.v1}., iB.x); y = 1. - iB.z / 32.; q *= iB.y;
        vec2 w = iA.xy + vec2(q.x * iA.z - q.y * iA.w, q.x * iA.w + q.y * iA.z); gl_Position = vec4((w - d.xy) * d.zw * 2. - 1., 0., 1.); }`,
      fragmentShader: HEAD + `in vec3 c; flat in float y; uniform sampler3D t; out vec4 o; void main() { float a = texture(t, vec3(c.x, abs(c.y), (c.z * ${np - 1}. + .5) / ${np}.)).r; float e = smoothstep(0., .12, c.x) * smoothstep(1., .85, c.x) * smoothstep(1., .75, abs(c.y)); o = vec4(vec3(mix(1., a, e)), y); }` });
    const mesh = new THREE.Mesh(g, mat); mesh.frustumCulled = false; this.footScene = new THREE.Scene(); this.footScene.add(mesh);
    this.deskAO = new THREE.WebGLRenderTarget(1536, 544, { format: THREE.RGBAFormat, type: THREE.UnsignedByteType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter }); this.u.tDeskAO.value = this.deskAO.texture;
  }
  renderFootprints() {
    const D = this.bodyData, n = this.nb, A = this.footA.array, B = this.footB.array, rot = (q, k, v) => { const x = D[q], y = D[q + 1], z = D[q + 2], w = D[q + 3], tx = 2 * (y * v[2] - z * v[1]), ty = 2 * (z * v[0] - x * v[2]), tz = 2 * (x * v[1] - y * v[0]); return [v[0] + w * tx + y * tz - z * ty, v[1] + w * ty + z * tx - x * tz, v[2] + w * tz + x * ty - y * tx]; };
    this.dominoes.forEach(({ i, size: [T, H] }, k) => {
      const q = (n + i) * 4, up = rot(q, 0, [0, 1, 0]), ex = rot(q, 0, [1, 0, 0]); let fx = up[0], fz = up[2]; const l = Math.hypot(fx, fz);
      if (l < 0.02) { fx = ex[0]; fz = ex[2]; } const m = 1 / (Math.hypot(fx, fz) || 1); fx *= m; fz *= m;
      const s = ex[0] * fx + ex[2] * fz >= 0 ? 1 : -1; // 倒れる側の下の角が床に残る
      const off = D[i * 4 + 1] < -1 ? 0 : 1; // 机から落ちた札の影は、天板には描かない
      A.set([D[i * 4] - (up[0] * H) / 2 + (s * ex[0] * T) / 2, D[i * 4 + 2] - (up[2] * H) / 2 + (s * ex[2] * T) / 2, fx, fz], k * 4); B.set([Math.acos(Math.min(1, Math.max(0, up[1]))) / (Math.PI / 2), (off * H) / DOMINO[1], Math.max(0, D[i * 4 + 1] - (up[1] * H) / 2 - (Math.abs(ex[1]) * T) / 2)], k * 3);
    });
    this.footA.needsUpdate = this.footB.needsUpdate = true;
    const { gl } = this; gl.setRenderTarget(this.deskAO); gl.setClearColor(0xffffff, 1); gl.clear(true, false, false); gl.setClearColor(0, 1); gl.render(this.footScene, this.dummy);
  }

  // -------------------------------------------------------------- 机への映り込み
  #mirror() { this.mirrorRT = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: true }); this.u.tMirror.value = this.mirrorRT.texture; }
  renderMirror(w, h) {
    const mw = Math.max(8, Math.round(w * this.q.mirror)), mh = Math.max(8, Math.round(h * this.q.mirror)); if (this.mirrorRT.width !== mw || this.mirrorRT.height !== mh) this.mirrorRT.setSize(mw, mh);
    const flip = new M4().makeScale(1, -1, 1), vp = this.VP.clone().multiply(flip), eye = this.u.uEye.value.clone();
    this.u.uMirrorVP.value.copy(vp); this.u.uMirror.value.set(this.pxPerRad * this.q.mirror, 1 / mw, 1 / mh, 1); this.u.uEye.value.y *= -1; this.u.uClip.value.set(0, 1, 0, -0.02);
    this.#sides(THREE.BackSide); this.draw(this.lite, this.mirrorRT, vp); this.draw(this.dynLite, this.mirrorRT, null, false); this.#sides(THREE.FrontSide);
    this.u.uClip.value.set(0, 0, 0, 1); this.u.uEye.value.copy(eye);
  }

  #sides(side) { for (const s of [this.lite, this.dynLite]) for (const o of s.children) o.material.side = side; }

  // -------------------------------------------------------------- 映り込みの測定
  async captureEnv(step = async () => {}) {
    const S = 256, cube = new THREE.WebGLCubeRenderTarget(S, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter });
    const rt = (this.envRT = new THREE.WebGLRenderTarget(512, 256 * ENV.n, { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter }));
    const F = [[[1, 0, 0], [0, -1, 0]], [[-1, 0, 0], [0, -1, 0]], [[0, 1, 0], [0, 0, 1]], [[0, -1, 0], [0, 0, -1]], [[0, 0, 1], [0, -1, 0]], [[0, 0, -1], [0, -1, 0]]];
    const mat = new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, depthTest: false, depthWrite: false, blending: THREE.NoBlending, uniforms: { t: { value: cube.texture }, r: { value: 0 }, s: { value: 1 }, o: { value: new THREE.Vector2() } },
      vertexShader: HEAD + 'in vec3 position; void main() { gl_Position = vec4(position.xy, 0., 1.); }',
      fragmentShader: HEAD + `uniform samplerCube t; uniform float r, s; uniform vec2 o; out vec4 c;
        vec3 dir(vec2 u) { u = u * 2. - 1.; vec3 d = vec3(u.x, 1. - abs(u.x) - abs(u.y), u.y); if (d.y < 0.) d.xz = (1. - abs(d.zx)) * vec2(d.x >= 0. ? 1. : -1., d.z >= 0. ? 1. : -1.); return normalize(d); }
        void main() { vec3 N = dir((gl_FragCoord.xy - o - 1.) / (s - 2.)); if (r < .01) { c = vec4(textureLod(t, N, .3).rgb, 1.); return; }
          vec3 u = abs(N.y) < .99 ? vec3(0., 1., 0.) : vec3(1., 0., 0.), T = normalize(cross(u, N)), B = cross(N, T); float a = r * r, w = 0.; vec3 sum = vec3(0.);
          for (int i = 0; i < 96; i++) { float e1 = (float(i) + .5) / 96., e2 = fract(float(i) * .61803398875), ph = 2. * PI * e2, ct = sqrt((1. - e1) / (1. + (a * a - 1.) * e1)), st = sqrt(1. - ct * ct); vec3 H = T * st * cos(ph) + B * st * sin(ph) + N * ct, L = 2. * ct * H - N; float nl = dot(N, L); if (nl <= 0.) continue;
            float d = ct * ct * (a * a - 1.) + 1., D = a * a / (PI * d * d), pdf = D * .25, om = 1. / (96. * pdf), lod = .5 * log2(om * ${S * S * 6}. / (4. * PI)) + 1.; vec3 v = textureLod(t, L, max(lod, 0.)).rgb; sum += min(v, vec3(40.)) * nl; w += nl; }
          c = vec4(sum / w, 1.); }` });
    const quad = new THREE.Scene(), g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3)); const qm = new THREE.Mesh(g, mat); qm.frustumCulled = false; quad.add(qm);
    const proj = new M4().makePerspective(-0.5, 0.5, 0.5, -0.5, 0.5, 900), tiles = [[0, 0, 256, 0], [256, 0, 128, 0.1], [384, 0, 64, 0.2], [448, 0, 64, 0.35], [384, 64, 64, 0.6], [448, 64, 64, 1]];
    for (const it of this.items) if (it.lite) it.lite.visible = true;
    const none = this.u.tEnv.value; this.u.tEnv.value = null; void none;
    for (let k = 0; k < ENV.n; k++) {
      const eye = new V3(ENV.x0 + ENV.dx * k, ENV.y, 8);
      F.forEach(([f, up], i) => { const m = new M4().lookAt(eye, eye.clone().add(new V3(...f)), new V3(...up)).setPosition(eye).invert(); this.u.uEye.value.copy(eye); cube.texture.generateMipmaps = i === 5; this.draw(this.lite, cube, proj.clone().multiply(m), true, i); });
      for (const [x, y, s, r] of tiles) { mat.uniforms.r.value = r; mat.uniforms.s.value = s; mat.uniforms.o.value.set(x, k * 256 + y); rt.viewport.set(x, k * 256 + y, s, s); rt.scissor.copy(rt.viewport); rt.scissorTest = true; this.gl.setRenderTarget(rt); this.gl.render(quad, this.dummy); }
      if (k % 2) await step('映り込みを測っています', (k + 1) / ENV.n);
    }
    this.u.tEnv.value = rt.texture; cube.dispose(); mat.dispose();
  }

  // -------------------------------------------------------------- 1 枚を描く
  /**
   * cam: { eye, target, up?, fov, focus, aperture }
   *   shift: 画面の中心をずらす量(-1〜1)。解説の板で隠れたぶん、見せたいものを見える側へ寄せる
   *   lens:  レンズの口径の中のどこから撮るか(cm)。ピントの合う面は動かないので、重ねると本物のぼけになる
   * opt.tile: { W, H, x, y } 大きな 1 枚のうち、左下 (x, y) から w × h だけを描く
   */
  setCamera(cam, w, h, { jitter = [0, 0], tile } = {}) {
    const W = tile?.W ?? w, H = tile?.H ?? h, v = this.view; v.fov = cam.fov; v.aspect = W / H; v.near = 2; v.far = 900; v.position.copy(cam.eye); v.up.set(...(cam.up ?? [0, 1, 0])); v.lookAt(cam.target); v.updateProjectionMatrix();
    const P = v.projectionMatrix.elements;
    if (cam.shift) { P[8] -= cam.shift[0]; P[9] -= cam.shift[1]; }
    if (cam.lens) { const [dx, dy] = cam.lens; v.translateX(dx); v.translateY(dy); P[8] -= (P[0] * dx) / cam.focus; P[9] -= (P[5] * dy) / cam.focus; }
    if (tile) { const a = W / w, b = H / h; P[0] *= a; P[8] = P[8] * a - (W - 2 * tile.x - w) / w; P[5] *= b; P[9] = P[9] * b - (H - 2 * tile.y - h) / h; }
    P[8] += (2 * jitter[0]) / w; P[9] += (2 * jitter[1]) / h; v.updateMatrixWorld(true);
    this.VP = (this.VP ?? new M4()).multiplyMatrices(v.projectionMatrix, v.matrixWorldInverse); this.u.uEye.value.copy(v.position); this.pxPerRad = H / 2 / Math.tan((cam.fov * Math.PI) / 360); this.cam = cam;
    const fr = new THREE.Frustum().setFromProjectionMatrix(this.VP); for (const it of this.items) if (it.main) it.main.visible = fr.intersectsBox(it.box);
    const flip = new THREE.Frustum().setFromProjectionMatrix(this.VP.clone().multiply(new M4().makeScale(1, -1, 1))); this.flipVisible = this.items.map((it) => flip.intersectsBox(it.box) && it.box.max.y > 0);
  }
  render(cam, w, h, opt = {}) {
    this.gl.info.reset(); this.setCamera(cam, w, h, opt);
    this.u.uDay.value = this.day; this.u.uSunK.value = this.sunK; this.u.uJit.value = opt.noise ?? 0;
    const dist = cam.eye.distanceTo(cam.target); this.renderSunDynamic(cam.target, dist * Math.tan((cam.fov * Math.PI) / 360) * Math.max(1, opt.tile ? opt.tile.W / opt.tile.H : w / h) * 1.7 + 12);
    this.renderFootprints();
    if (this.q.mirror && cam.eye.y > 0) { this.items.forEach((it, i) => { if (it.lite) it.lite.visible = this.flipVisible[i]; }); this.renderMirror(w, h); this.VP.multiplyMatrices(this.view.projectionMatrix, this.view.matrixWorldInverse); this.u.uVP.value.copy(this.VP); } else this.u.uMirror.value.w = 0;
    const rt = this.post.target(w, h);
    this.draw(this.dynScene, rt, this.VP); this.draw(this.scene, rt, null, false); this.draw(this.extras.scene, rt, null, false); this.draw(this.dynGlass, rt, null, false); this.draw(this.glass, rt, null, false); this.draw(this.extras.glass, rt, null, false);
    this.post.finish(cam, w, h, opt);
  }
}
