// 形そのものが変わるもの: 巻物の紙、滑車の糸、電球のフィラメントとガラス
import * as THREE from 'three';
import { HEAD, VERT, FRAG } from './glsl.js';
import { NAMES } from './materials.js';
import { LAMP_I } from './light.js';

const TAU = Math.PI * 2;

/** 毎フレーム書き換える網。頂点の並びは描画エンジンの「動くもの」と同じ */
class Net {
  constructor(engine, mat, body, cols, rows, { flip = false, materials }) {
    const n = (cols + 1) * (rows + 1); this.cols = cols; this.rows = rows;
    this.P = new Float32Array(n * 3); this.N = new Float32Array(n * 3); this.O = new Float32Array(n * 3);
    const M = new Uint8Array(n * 4), B = new Float32Array(n).fill(body); for (let i = 0; i < n; i++) M.set([mat, 0, 90, 0], i * 4);
    const g = (this.g = new THREE.BufferGeometry());
    g.setAttribute('position', (this.aP = new THREE.BufferAttribute(this.P, 3))); g.setAttribute('aN', (this.aN = new THREE.BufferAttribute(this.N, 3))); g.setAttribute('aO', (this.aO = new THREE.BufferAttribute(this.O, 3)));
    g.setAttribute('aM', new THREE.BufferAttribute(M, 4, false)); g.setAttribute('aB', new THREE.BufferAttribute(B, 1));
    const I = []; for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) { const a = j * (cols + 1) + i, c = a + cols + 1; flip ? I.push(a, c + 1, a + 1, a, c, c + 1) : I.push(a, a + 1, c + 1, a, c + 1, c); }
    g.setIndex(I);
    for (const p of [this.aP, this.aN, this.aO]) p.setUsage(THREE.DynamicDrawUsage);
    for (const [scene, m] of materials) { const o = new THREE.Mesh(g, m); o.frustumCulled = false; o.matrixAutoUpdate = false; scene.add(o); (this.list ??= []).push(o); }
    void engine;
  }
  set(k, p, n, o) { k *= 3; this.P[k] = p[0]; this.P[k + 1] = p[1]; this.P[k + 2] = p[2]; this.N[k] = n[0]; this.N[k + 1] = n[1]; this.N[k + 2] = n[2]; if (o) { this.O[k] = o[0]; this.O[k + 1] = o[1]; this.O[k + 2] = o[2]; } }
  flush() { this.aP.needsUpdate = this.aN.needsUpdate = this.aO.needsUpdate = true; }
}

const FIL_VERT = HEAD + `in vec3 position; uniform mat4 uVP; void main() { gl_Position = uVP * vec4(position, 1.); }`;

export class Extras {
  constructor(engine, world, { title }) {
    this.e = engine; this.world = world; this.scene = new THREE.Scene(); this.glass = new THREE.Scene();
    this.scene.matrixWorldAutoUpdate = this.glass.matrixWorldAutoUpdate = false;
    this.#scroll(world.scroll, title); this.#rope(world); this.#bulb(world);
  }
  #mats(uniforms) {
    const e = this.e, o = { cls: 2, dynamic: true, uniforms };
    return [[e.dynScene, e.material(FRAG, o)], [e.dynLite, e.material(FRAG, { ...o, lite: true })], [e.dynShade, e.dynDepth]];
  }

  // ------------------------------------------------------------ 巻物
  #scroll(S, title) {
    this.S = S; const e = this.e, mats = this.#mats({ tDecal: { value: title } }), m = NAMES.indexOf('washi'), w = e.idx.get('~world');
    this.sheet = new Net(e, m, w, 10, 40, { flip: true, materials: mats }); this.back = new Net(e, m, w, 10, 40, { materials: mats }); this.roll = new Net(e, m, w, 44, 3, { flip: true, materials: mats }); this.ends = [-1, 1].map((q) => new Net(e, m, w, 44, 6, { flip: q > 0, materials: mats }));
  }
  /** ほどけた長さ s。紙は上の軸から垂れ、絵を内側にして巻かれた軸が手前にぶら下がる */
  #scrollAt(s) {
    const S = this.S, rest = Math.max(0, S.len - s), r = Math.sqrt(S.core * S.core + (S.paper * rest) / Math.PI) + S.paper, W = S.w / 2, z0 = S.z + 0.43;
    const y1 = S.y - s; // 巻き軸の中心の高さ
    const N = this.sheet;
    for (let j = 0; j <= N.rows; j++) for (let i = 0; i <= N.cols; i++) {
      const u = i / N.cols, v = j / N.rows, x = S.x - W + S.w * u, y = S.y - s * v;
      // 紙の弾力で、わずかに横へ反る
      const bow = 0.1 * Math.sin(Math.PI * u) * Math.sin(Math.PI * Math.min(1, v * 1.02)) * Math.min(1, s / 8), dx = 0.1 * Math.PI * Math.cos(Math.PI * u) * Math.sin(Math.PI * v) * Math.min(1, s / 8) / S.w, l = Math.hypot(dx, 1);
      const k = j * (N.cols + 1) + i; N.set(k, [x, y, z0 + bow + 0.012], [-dx / l, 0, 1 / l], [u, 1 - (s * v) / S.len, 0.5]); this.back.set(k, [x, y, z0 + bow - 0.012], [dx / l, 0, -1 / l], [-1 - u, s * v, 4]);
    }
    N.flush(); this.back.flush();
    const zc = z0 + r, R = this.roll, ph = (this.turn = this.turnOf(s));
    for (let j = 0; j <= R.rows; j++) for (let i = 0; i <= R.cols; i++) { const a = (i / R.cols) * TAU, c = Math.cos(a), k = Math.sin(a), x = S.x - W + (S.w * j) / R.rows; R.set(j * (R.cols + 1) + i, [x, y1 + r * k, zc + r * c], [0, k, c], [-1 - j / R.rows, (a + ph) * r, 3]); }
    R.flush();
    // 小口: 巻いた紙の渦
    this.ends.forEach((E, q) => { const sg = q ? 1 : -1; for (let j = 0; j <= E.rows; j++) for (let i = 0; i <= E.cols; i++) { const a = (i / E.cols) * TAU, rr = r * (1 - 0.32 * (j / E.rows)); E.set(j * (E.cols + 1) + i, [S.x + sg * W, y1 + rr * Math.sin(a), zc + rr * Math.cos(a)], [sg, 0, 0], [-3, rr * 4, 5]); } E.flush(); });
    return [S.x, y1, zc, ph];
  }
  /** ほどけた長さから、軸の回転角(∫ds/r)を求める */
  turnOf(s) { const S = this.S, c = S.paper / Math.PI, R0 = Math.sqrt(S.core * S.core + c * S.len), R1 = Math.sqrt(S.core * S.core + c * Math.max(0, S.len - s)); return (2 / c) * (R0 - R1); }

  // ------------------------------------------------------------ 糸と滑車
  #rope(world) {
    const r = (this.R = world.ropes[0]); this.rope = new Net(this.e, NAMES.indexOf('thread'), this.e.idx.get('~world'), 6, 74, { materials: this.#mats({}).slice(0, 2) }); // 糸は細く、太陽の見かけの大きさのほうが勝つので、影は落とさない
    this.ia = this.e.idx.get(r.a.body); this.ib = this.e.idx.get(r.b.body); this.len0 = 0;
  }
  #at(i, l) {
    const D = this.e.bodyData, n = this.e.nb * 4 + i * 4, p = i * 4, x = D[n], y = D[n + 1], z = D[n + 2], w = D[n + 3], tx = 2 * (y * l[2] - z * l[1]), ty = 2 * (z * l[0] - x * l[2]), tz = 2 * (x * l[1] - y * l[0]);
    return [D[p] + l[0] + w * tx + y * tz - z * ty, D[p + 1] + l[1] + w * ty + z * tx - x * tz, D[p + 2] + l[2] + w * tz + x * ty - y * tx];
  }
  #ropeAt() {
    const { wheel: W } = this.R, a = this.#at(this.ia, this.R.a.at), b = this.#at(this.ib, this.R.b.at), pts = [], rr = W.r + 0.03;
    // 滑車への接点
    const tan = (p, sg) => { const dx = p[0] - W.x, dy = p[1] - W.y, d = Math.hypot(dx, dy), q = Math.acos(rr / d), f = Math.atan2(dy, dx) + sg * q; return f; };
    let fa = tan(a, 1), fb = tan(b, -1); while (fb < fa) fb += TAU;
    const pa = [W.x + rr * Math.cos(fa), W.y + rr * Math.sin(fa), W.z], pb = [W.x + rr * Math.cos(fb), W.y + rr * Math.sin(fb), W.z];
    const la = Math.hypot(a[0] - pa[0], a[1] - pa[1], a[2] - pa[2]), lb = Math.hypot(b[0] - pb[0], b[1] - pb[1], b[2] - pb[2]), len = la + lb + rr * (fb - fa);
    this.len0 = Math.max(this.len0, len);
    const slack = Math.max(0, this.len0 - len), amp = Math.min(1.6, Math.sqrt((3 * la * slack) / 8)); // 余った長さのぶんだけ、ほぼ放物線にたわむ
    const NA = 24, NW = 24, NB = this.rope.rows - NA - NW;
    for (let i = 0; i <= NA; i++) { const t = i / NA, h = amp * 4 * t * (1 - t); pts.push([a[0] + (pa[0] - a[0]) * t + h * 0.8, a[1] + (pa[1] - a[1]) * t, a[2] + (pa[2] - a[2]) * t + h * 0.6]); }
    for (let i = 1; i <= NW; i++) { const f = fa + ((fb - fa) * i) / NW; pts.push([W.x + rr * Math.cos(f), W.y + rr * Math.sin(f), W.z]); }
    for (let i = 1; i <= NB; i++) { const t = i / NB; pts.push([pb[0] + (b[0] - pb[0]) * t, pb[1] + (b[1] - pb[1]) * t, pb[2] + (b[2] - pb[2]) * t]); }
    const N = this.rope, C = N.cols; let s = 0;
    for (let j = 0; j < pts.length; j++) {
      const p = pts[j], q0 = pts[Math.max(0, j - 1)], q1 = pts[Math.min(pts.length - 1, j + 1)], t = [q1[0] - q0[0], q1[1] - q0[1], q1[2] - q0[2]], l = Math.hypot(...t) || 1; t[0] /= l; t[1] /= l; t[2] /= l;
      if (j) s += Math.hypot(p[0] - q0[0], p[1] - q0[1], p[2] - q0[2]);
      const u = [t[1], -t[0], 0], ul = Math.hypot(u[0], u[1]) || 1; u[0] /= ul; u[1] /= ul; const v = [t[1] * u[2] - t[2] * u[1], t[2] * u[0] - t[0] * u[2], t[0] * u[1] - t[1] * u[0]];
      for (let i = 0; i <= C; i++) { const a = (i / C) * TAU, c = Math.cos(a), k = Math.sin(a), n = [u[0] * c + v[0] * k, u[1] * c + v[1] * k, u[2] * c + v[2] * k]; N.set(j * (C + 1) + i, [p[0] + n[0] * 0.055, p[1] + n[1] * 0.055, p[2] + n[2] * 0.055], n, [s, 2 + c, k]); }
    }
    N.flush();
  }

  // ------------------------------------------------------------ 電球
  #bulb(world) {
    const v = world.visuals.find((x) => x.kind === 'bulb'), [bx, by, bz] = v.pos, c = world.marks.bulb, e = this.e;
    const tube = (pts, r, segs) => { const g = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p))), segs, r, 5); return g; };
    // フィラメント: 支柱のあいだを W の字に渡る、細かく巻いたコイル
    const zig = [[-1.05, 0.75], [-0.62, -0.75], [-0.2, 0.8], [0.2, -0.75], [0.62, 0.8], [1.05, -0.75]], coil = [];
    for (let i = 0; i < zig.length - 1; i++) { const [x0, y0] = zig[i], [x1, y1] = zig[i + 1], n = 46; for (let k = 0; k < n; k++) { const t = k / n, a = t * n * 1.05, x = x0 + (x1 - x0) * t, y = y0 + (y1 - y0) * t; coil.push([c[0] + x + 0.05 * Math.cos(a), c[1] + y, c[2] + 0.05 * Math.sin(a) + 0.25 * Math.sin(x * 2.2)]); } }
    this.fil = { value: new THREE.Vector4(0, 0, 0, 0) };
    const fm = new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: FIL_VERT, fragmentShader: HEAD + `uniform vec4 c; layout(location = 0) out vec4 o; void main() { o = vec4(c.rgb + vec3(.05, .045, .04), gl_FragCoord.w); }`, uniforms: { uVP: e.u.uVP, c: this.fil }, side: THREE.DoubleSide });
    const add = (scene, g, m, order = 0) => { const o = new THREE.Mesh(g, m); o.frustumCulled = false; o.matrixAutoUpdate = false; o.renderOrder = order; scene.add(o); return o; };
    add(this.scene, tube(coil, 0.017, coil.length * 2), fm);
    // 支柱と、口金の上のガラスの柱
    const wm = new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: FIL_VERT, fragmentShader: HEAD + `uniform vec4 c; uniform vec3 s; layout(location = 0) out vec4 o; void main() { o = vec4(s + c.rgb * .012, gl_FragCoord.w); }`, uniforms: { uVP: e.u.uVP, c: this.fil, s: (this.wireC = { value: new THREE.Vector3(0.12, 0.12, 0.12) }) }, side: THREE.DoubleSide });
    for (const [x, y] of [[-1.05, 0.75], [1.05, -0.75]]) add(this.scene, tube([[c[0] + x * 0.22, by + 1.1, c[2]], [c[0] + x * 0.3, by + 2.0, c[2]], [c[0] + x, c[1] - 1.1, c[2] + 0.25 * Math.sin(x * 2.2)], [c[0] + x, c[1] + y, c[2] + 0.25 * Math.sin(x * 2.2)]], 0.03, 24), wm);
    for (const x of [-0.2, 0.62]) add(this.scene, tube([[c[0], by + 2.1, c[2]], [c[0] + x * 0.6, c[1] + 0.2, c[2]], [c[0] + x, c[1] + 0.86, c[2] + 0.25 * Math.sin(x * 2.2)]], 0.014, 16), wm);
    // ガラス球(回転面)
    const pr = [[1.2, 0.12], [1.22, 0.7], [1.45, 1.4], [2.05, 2.3], [2.55, 3.3], [2.68, 4.1], [2.5, 5.0], [1.95, 5.85], [1.1, 6.42], [0.4, 6.6], [0.16, 6.72], [0, 6.86]];
    const curve = new THREE.CatmullRomCurve3(pr.map(([r, y]) => new THREE.Vector3(r, y, 0))).getPoints(60).map((p) => new THREE.Vector2(Math.max(0, p.x), p.y)), g = new THREE.LatheGeometry(curve, 72); g.translate(bx, by, bz);
    const stem = new THREE.LatheGeometry([[0.62, 0.1], [0.5, 0.9], [0.22, 1.5], [0.18, 2.1], [0.3, 2.3], [0, 2.4]].map(([r, y]) => new THREE.Vector2(r, y)), 24); stem.translate(bx, by, bz);
    const shell = (side, k) => new THREE.RawShaderMaterial({
      glslVersion: THREE.GLSL3, side, transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
      uniforms: { ...e.u, c: this.fil, uK: { value: k } }, defines: e.defines,
      vertexShader: HEAD + `in vec3 position; in vec3 normal; uniform mat4 uVP; out vec3 vP, vN; void main() { vP = position; vN = normal; gl_Position = uVP * vec4(position, 1.); }`,
      fragmentShader: HEAD + `in vec3 vP, vN; layout(location = 0) out vec4 o; uniform vec4 c; uniform float uK;` + this.e.lightCode + `
        void main() { vec3 V = normalize(uEye - vP), N = normalize(vN); if (dot(N, V) < 0.) N = -N; float nv = clamp(dot(N, V), 0., 1.), f = .04 + .96 * pow(1. - nv, 5.); f = 2. * f / (1. + f); // 表裏 2 面の反射
          vec3 r = env(vP, reflect(-V, N), .03) * uDay * f + uSunL * uDay * uSunK * window(vP) * spec(N, V, uSunDir, vec3(.08), .07, .01);
          vec3 L = uLampPos - vP; float d2 = dot(L, L); r += c.rgb * (.00022 + .0016 * pow(1. - nv, 2.)) * uK; // 内側の照り返しと、薄い曇り
          float edge = pow(1. - nv, 3.); o = vec4(r, clamp(f + edge * .35 * (1. - min(uLamp.w, 1.)), 0., 1.) * .9); }`,
    });
    add(this.glass, stem, shell(THREE.FrontSide, 2), 0); add(this.glass, g, shell(THREE.BackSide, 1), 1); add(this.glass, g, shell(THREE.FrontSide, 1), 2);
  }

  update(t) {
    const e = this.e, D = e.bodyData, T = e.lampT, x = T / 2700;
    const s = e.tape.scalar('scroll', t), [a, b, c, ph] = this.#scrollAt(s), r = e.idx.get('~roll') * 4; D.set([a, b, c], r); D.set([Math.sin(ph / 2), 0, 0, Math.cos(ph / 2)], e.nb * 4 + r);
    this.#ropeAt();
    // 黒体の色(赤→橙→電球色)。明るさは可視域の放射なので温度のおよそ 9 乗で増える
    const g = x > 0.28 ? 420 * x ** 9 : 0; this.fil.value.set(g, g * 0.62 * Math.min(1, x ** 2.6), g * 0.27 * Math.min(1, x ** 5.5), 0);
    const amb = e.day * 0.12; this.wireC.value.set(amb, amb, amb); void LAMP_I;
  }
}
