// 撮影後の処理: ピントのぼけ → 光のにじみ → 現像(AgX)
import * as THREE from 'three';
import { HEAD } from './glsl.js';

const TRI = (() => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3)); return g; })();
const VS = HEAD + `in vec3 position; out vec2 uv; void main() { uv = position.xy * .5 + .5; gl_Position = vec4(position.xy, 0., 1.); }`;
const FS = HEAD + `in vec2 uv; layout(location = 0) out vec4 o; uniform vec2 px; float luma(vec3 c) { return dot(c, vec3(.2126, .7152, .0722)); }\n`;

/** 半分の大きさに縮めながら、にじみの半径(錯乱円)を w に入れる */
const HALF = FS + `uniform sampler2D t; uniform vec4 L; // L: レンズの係数, 1/ピント距離, 上限
float coc(float w) { return clamp(L.x * (L.y - w), -L.z, L.z); }
void main() {
  vec4 s = vec4(0.); float k = 0., c = 0., far = 0.;
  for (int i = 0; i < 4; i++) { vec4 q = texture(t, uv + px * (vec2(i & 1, i >> 1) - .5)); float w = 1. / (1. + luma(q.rgb)), r = coc(q.a); s.rgb += q.rgb * w; k += w; c = abs(r) > abs(c) ? r : c; }
  o = vec4(s.rgb / k, c);
}`;
/** 手前のぼけがどこまで広がるか(16 画素ごとの最大値) */
const TILE = FS + `uniform sampler2D t; void main() { float m = 0.; for (int y = 0; y < 4; y++) for (int x = 0; x < 4; x++) m = max(m, -texture(t, uv + px * (vec2(x, y) * 2. - 3.)).a); o = vec4(m); }`;
const WIDE = FS + `uniform sampler2D t; uniform float R; void main() { float m = 0.; for (int y = -2; y <= 2; y++) for (int x = -2; x <= 2; x++) { vec2 d = vec2(x, y); float v = texture(t, uv + d * px).r; m = max(m, v * step(max(length(d) - 1.5, 0.) * 8., v)); } o = vec4(m); }`;
/** 円い絞りの形に集める。奥のぼけは手前のくっきりした物へにじまない */
const GATHER = FS + `uniform sampler2D t, n; uniform float jit;
void main() {
  vec4 c = texture(t, uv); float near = texture(n, uv).r, own = abs(c.a), R = max(own, near);
  if (R < .35) { o = vec4(c.rgb, 0.); return; }
  float a = 6.2831853 * fract(52.9829189 * fract(dot(gl_FragCoord.xy + jit * 3.7, vec2(.06711056, .00583715)))), cover = 0.; vec3 s = c.rgb; float tot = 1.;
  int N = int(clamp(R * R * 1.4, 12., float(TAPS)));
  for (int i = 0; i < N; i++) {
    float r = R * sqrt((float(i) + .5) / float(N)); a += 2.39996323; vec4 q = textureLod(t, uv + vec2(cos(a), sin(a)) * r * px, 0.);
    float z = abs(q.a); if (q.a > c.a) z = min(z, own * 1.6); // 奥にあるものは、自分のぼけより大きくは広がらない
    float m = smoothstep(r - .7, r + .7, z); if (q.a < -.4) cover += m; s += mix(s / tot, q.rgb, m); tot += 1.;
  }
  o = vec4(s / tot, clamp(max(smoothstep(.35, 1.1, own), cover / float(N) * 2.2), 0., 1.));
}`;
/** 集めた点のすき間を、ぼけの大きさに応じてならす */
const FILL = FS + `uniform sampler2D t, n; void main() {
  vec4 c = texture(t, uv); float R = max(abs(texture(n, uv).a), c.a * 1.5) * .42; vec3 s = c.rgb; float k = 1., a = c.a;
  if (R > .4) for (int i = 0; i < 8; i++) { float q = 6.2831853 * (float(i) + .5) / 8., r = R * (i % 2 == 0 ? 1. : .55); vec2 u = uv + vec2(cos(q), sin(q)) * r * px; vec4 v = texture(t, u); float w = step(.3, v.a) * smoothstep(0., .5, min(v.a, c.a) + .5 - abs(v.a - c.a)); s += v.rgb * w; a += v.a * w; k += w; }
  o = vec4(s / k, a / k);
}`;
const DOWN = FS + `uniform sampler2D t; void main() { vec3 s = texture(t, uv).rgb * 4.; for (int i = 0; i < 4; i++) s += texture(t, uv + px * (vec2(i & 1, i >> 1) * 2. - 1.)).rgb; o = vec4(s / 8., 1.); }`;
const UP = FS + `uniform sampler2D t, b; uniform float k; void main() { vec3 s = vec3(0.); const float h = .5;
  s += texture(t, uv + vec2(-2. * h, 0.) * px).rgb + texture(t, uv + vec2(2. * h, 0.) * px).rgb + texture(t, uv + vec2(0., 2. * h) * px).rgb + texture(t, uv + vec2(0., -2. * h) * px).rgb;
  s += 2. * (texture(t, uv + vec2(-h, h) * px).rgb + texture(t, uv + vec2(h, h) * px).rgb + texture(t, uv + vec2(h, -h) * px).rgb + texture(t, uv + vec2(-h, -h) * px).rgb);
  o = vec4(mix(texture(b, uv).rgb, s / 12., k), 1.); }`;
const FINAL = FS + `uniform sampler2D t, d, b; uniform vec4 E, R; uniform vec2 size; uniform float seed, sharp; // E: 露出, にじみ, 周辺減光, 粒子  R: 全体の中での位置と大きさ
const mat3 IN = mat3(.856627153315983, .137318972929847, .11189821299995, .0951212405381588, .761241990602591, .0767994186031903, .0482516061458583, .101439036467562, .811302368396859);
const mat3 OUT = mat3(1.1271005818144368, -.1413297634984383, -.14132976349843826, -.11060664309660323, 1.157823702216272, -.11060664309660294, -.016493938717834573, -.016493938717834257, 1.2519364065950405);
const mat3 TO2020 = mat3(.6274, .0691, .0164, .3293, .9195, .0880, .0433, .0113, .8956), TO709 = mat3(1.6605, -.1246, -.0182, -.5876, 1.1329, -.1006, -.0728, -.0083, 1.1187);
vec3 agx(vec3 c) {
  c = IN * (TO2020 * c); c = clamp((log2(max(c, 1e-10)) + 12.47393) / 16.5, 0., 1.);
  vec3 x2 = c * c, x4 = x2 * x2; c = 15.5 * x4 * x2 - 40.14 * x4 * c + 31.96 * x4 - 6.868 * x2 * c + .4298 * x2 + .1191 * c - .00232;
  c = pow(max(c, 0.), vec3(1.16)); float l = luma(c); c = l + (c - l) * 1.2; // 少しだけ締めて、色を戻す
  return clamp(TO709 * pow(max(OUT * c, 0.), vec3(2.2)), 0., 1.);
}
float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
void main() {
  vec3 c = texture(t, uv).rgb; vec2 U = R.xy + uv * R.zw;
  if (sharp > 0.) { // 小さく描いて引き伸ばしたときだけ、まわり 4 点の明るさの範囲内で輪郭を締める
    vec3 a = texture(t, uv + vec2(px.x, 0.)).rgb, e = texture(t, uv - vec2(px.x, 0.)).rgb, f = texture(t, uv + vec2(0., px.y)).rgb, g = texture(t, uv - vec2(0., px.y)).rgb;
    c = clamp(c + (c * 4. - a - e - f - g) * sharp, min(c, min(min(a, e), min(f, g))), max(c, max(max(a, e), max(f, g))));
  }
  #ifdef DOF
  vec4 q = texture(d, uv); c = mix(c, q.rgb, q.a);
  #endif
  c = mix(c, texture(b, U).rgb, E.y);
  vec2 p = (U - .5) * size / min(size.x, size.y); float v = 1. / (1. + dot(p, p) * E.z); c *= v * v * E.x;
  c = agx(c); c = mix(c * 12.92, 1.055 * pow(max(c, vec3(1e-5)), vec3(1. / 2.4)) - .055, step(.0031308, c));
  vec2 g = floor(U * size / max(1., E.w > 0. ? size.y / 1500. : 1.)); float n = hash(g + seed * 61.7) + hash(g + 19.3 + seed * 37.1) - 1., y = luma(c);
  c += n * (E.w * (1. - y) * (.35 + y) + .6 / 255.);
  o = vec4(c, 1.);
}`;
/** 重ね撮り: これまでの平均に、新しい 1 枚を混ぜる。はみ出した輝点は 60 で頭打ちにする */
const ACC = FS + `uniform sampler2D t, p; uniform float k, seed; float h(vec2 p) { vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
void main() { ivec2 i = ivec2(gl_FragCoord.xy); vec4 a = texelFetch(p, i, 0), c = min(texelFetch(t, i, 0), vec4(60.)); if (k > .999) { o = c; return; } vec4 m = mix(a, c, k); o = m * (1. + (h(gl_FragCoord.xy + seed * 7.31) - .5) * .0009); }`;

export class Post {
  constructor(engine) {
    this.e = engine; this.gl = engine.gl; this.scene = new THREE.Scene(); this.mesh = new THREE.Mesh(TRI); this.mesh.frustumCulled = false; this.scene.add(this.mesh); this.scene.matrixWorldAutoUpdate = false;
    const V = (v) => ({ value: v }), m = (f, u, defines = {}, extra = {}) => new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: VS, fragmentShader: f, uniforms: { px: V(new THREE.Vector2()), ...u }, defines, depthTest: false, depthWrite: false, blending: THREE.NoBlending, ...extra });
    this.half = m(HALF, { t: V(null), L: V(new THREE.Vector4()) }); this.tile = m(TILE, { t: V(null) }); this.wide = m(WIDE, { t: V(null), R: V(0) });
    this.gather = m(GATHER, { t: V(null), n: V(null), jit: V(0) }, { TAPS: engine.q.taps ?? 48 }); this.fill = m(FILL, { t: V(null), n: V(null) }); this.down = m(DOWN, { t: V(null) }); this.up = m(UP, { t: V(null), b: V(null), k: V(0.6) });
    const fu = { t: V(null), d: V(null), b: V(null), E: V(new THREE.Vector4()), size: V(new THREE.Vector2()), seed: V(0), sharp: V(0), R: V(new THREE.Vector4(0, 0, 1, 1)) }; this.final = m(FINAL, fu, { DOF: 1 }); this.finalSharp = m(FINAL, fu);
    this.copy = m(FS + 'uniform sampler2D t; void main() { o = texture(t, uv); }', { t: V(null) });
    this.acc = m(ACC, { t: V(null), p: V(null), k: V(1), seed: V(0) });
    this.rt = {}; this.size = [0, 0];
  }
  #rt(k, w, h, o = {}) {
    const r = this.rt[k]; if (r && r.width === w && r.height === h) return r;
    if (r) { r.setSize(w, h); return r; }
    return (this.rt[k] = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, format: THREE.RGBAFormat, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false, ...o }));
  }
  target(w, h) { return this.#rt('hdr', w, h, { depthBuffer: true, samples: this.e.q.msaa }); }
  #pass(mat, src, dst, u = {}) {
    const U = mat.uniforms; if (src) { U.t.value = src.texture; U.px.value.set(1 / src.width, 1 / src.height); } for (const k in u) U[k].value = u[k];
    this.mesh.material = mat; this.gl.setRenderTarget(dst); this.gl.render(this.scene, this.e.dummy);
  }
  /** 画面の点 (u, v) に写っている物までの奥行き(cm)。どの端末でも読めるように、8 ビット × 3 に詰めて取り出す */
  depthAt(u, v) {
    if (!this.rt.hdr) return Infinity; const t = this.#rt('pick', 1, 1, { type: THREE.UnsignedByteType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }), b = new Uint8Array(4);
    this.pick ??= new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: VS, fragmentShader: FS + 'uniform sampler2D t; uniform vec2 q; void main() { float a = clamp(textureLod(t, q, 0.).a * 1.9, 0., .9999); vec3 e = fract(a * vec3(1., 256., 65536.)); o = vec4(e - e.yzz * vec3(1. / 256., 1. / 256., 0.), 1.); }', uniforms: { t: { value: null }, px: { value: new THREE.Vector2() }, q: { value: new THREE.Vector2() } }, depthTest: false, depthWrite: false, blending: THREE.NoBlending });
    this.pick.uniforms.q.value.set(u, v); this.#pass(this.pick, this.rt.hdr, t); this.gl.readRenderTargetPixels(t, 0, 0, 1, 1, b); const a = (b[0] + b[1] / 256 + b[2] / 65536) / 255 / 1.9; return a > 0 ? 1 / a : Infinity;
  }

  /**
   * opt.accum: { i } 重ね撮りの i 枚目。ぼけはレンズ上の位置をずらした多重露光で作るので、後処理では作らない
   * opt.hold:  まだ現像しない  opt.tile: 大きな 1 枚の一部(にじみは keepBloom で取っておいた全体のものを使う)
   */
  finish(cam, w, h, opt = {}) {
    const hw = Math.max(1, w >> 1), hh = Math.max(1, h >> 1); let src = this.rt.hdr;
    if (opt.accum) {
      const n = opt.accum.i, a = this.#rt(n % 2 ? 'accB' : 'accA', w, h), b = this.#rt(n % 2 ? 'accA' : 'accB', w, h); this.acc.uniforms.p.value = b.texture; this.#pass(this.acc, src, a, { k: 1 / (n + 1), seed: n }); src = a;
      if (opt.hold) return;
    }
    const lens = !opt.accum && cam.aperture > 0 && this.e.q.dof, half = this.#rt('half', hw, hh), T = opt.tile, use = T && this.rt.keep;
    // 錯乱円の直径 = 口径 × 像距離 × |1/ピント距離 − 1/距離|(薄肉レンズの式)。半分の画像での半径に直すので 1/4
    this.half.uniforms.L.value.set(lens ? (cam.aperture * this.e.pxPerRad) / 4 : 0, 1 / cam.focus, Math.max(3, h * 0.0085), 0); this.#pass(this.half, src, half);
    if (lens) {
      const tw = Math.max(1, hw >> 3), th = Math.max(1, hh >> 3), a = this.#rt('ta', tw, th, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }), b = this.#rt('tb', tw, th);
      this.#pass(this.tile, half, a); this.#pass(this.wide, a, b); const g = this.#rt('dof', hw, hh); this.gather.uniforms.n.value = b.texture; this.gather.uniforms.jit.value = opt.noise ?? 0; this.#pass(this.gather, half, g); this.fill.uniforms.n.value = half.texture; this.#pass(this.fill, g, this.#rt('dof2', hw, hh));
    }
    // 光のにじみ
    const n = 6; let s = half; if (use) s = this.rt.keep; else { for (let i = 1; i <= n; i++) { const d = this.#rt(`d${i}`, Math.max(1, hw >> i), Math.max(1, hh >> i)); this.#pass(this.down, s, d); s = d; }
    for (let i = n - 1; i >= 1; i--) { const d = this.#rt(`u${i}`, Math.max(1, hw >> i), Math.max(1, hh >> i)); this.up.uniforms.b.value = this.rt[`d${i}`].texture; this.#pass(this.up, s, d, { k: 0.62 }); s = d; } }
    if (opt.keepBloom) { const d = this.#rt('keep', s.width, s.height); this.#pass(this.copy, s, d); return; }
    const f = lens ? this.final : this.finalSharp; f.uniforms.d.value = lens ? this.rt.dof2.texture : null; f.uniforms.b.value = s.texture; f.uniforms.E.value.set(2 ** (cam.ev ?? 0), cam.bloom ?? 0.045, cam.vignette ?? 0.16, opt.grain ?? 0.022); const full = T ? [T.W, T.H] : opt.size ?? [w, h]; f.uniforms.size.value.set(...full); T ? f.uniforms.R.value.set(T.x / T.W, T.y / T.H, w / T.W, h / T.H) : f.uniforms.R.value.set(0, 0, 1, 1); f.uniforms.sharp.value = opt.sharp ?? 0; f.uniforms.seed.value = (opt.noise ?? 0) % 64;
    this.#pass(f, src, opt.out ?? null);
  }
}
