// 描画の心臓部。素材の模様はすべて立体的な関数なので、どこまで寄っても解像度の限界がない。

export const HEAD = /* glsl */ `
precision highp float; precision highp int;
precision highp sampler2D; precision highp sampler3D; precision highp sampler2DShadow; precision highp samplerCube;
#define PI 3.14159265359
#define sat(x) clamp(x, 0., 1.)
/** 数でない値や無限大か。ひとつでも混じると、にじみやぼけの処理で画面に広がってしまう(比較の式は最適化で消されうるので、ビットで見る) */
bool broken(vec3 c) { return (floatBitsToUint(c.x + c.y + c.z) & 0x7f800000u) == 0x7f800000u; }
`;

// ---------------------------------------------------------------- 頂点
export const VERT = HEAD + /* glsl */ `
in vec3 position; in vec4 aN; in vec2 aLm; in vec3 aO; in vec4 aM;
uniform mat4 uVP; uniform sampler2D tBody; uniform sampler2D tMat; uniform vec4 uClip;
#ifdef DYNAMIC
in float aB; uniform sampler2D tBodyX;
flat out vec4 vX; out vec3 vL; flat out vec3 vC; flat out vec4 vQ; flat out vec2 vI;
#else
uniform sampler2D tRange; flat out vec4 vLo; flat out vec4 vSpan; // 焼き込んだ光の、区画ごとの範囲
#endif
out vec3 vP; centroid out vec3 vN; out vec3 vO; out vec2 vLm; // 法線は、輪郭の画素で面の外へはみ出さないように
flat out vec4 vA; flat out vec4 vB; flat out vec4 vK; flat out vec3 vT; out float vClip;
vec3 qrot(vec4 q, vec3 v) { return v + 2. * cross(q.xyz, cross(q.xyz, v) + q.w * v); }
void main() {
  vec3 p = position, n = aN.xyz;
  #ifdef DYNAMIC
  int i = int(aB + .5);
  vec4 t = texelFetch(tBody, ivec2(i, 0), 0), q = texelFetch(tBody, ivec2(i, 1), 0);
  p *= 1. + t.w; // t.w: 現れる途中・消える途中の球の、大きさの差(ふだんは 0)
  vL = p; vC = t.xyz; vQ = q; p = qrot(q, p) + t.xyz; n = qrot(q, n); vX = texelFetch(tBodyX, ivec2(i, 0), 0);
  vec3 up = abs(vec3(q.x * q.y + q.z * q.w, .5 - q.x * q.x - q.z * q.z, q.y * q.z - q.x * q.w)); // 各軸の高さ成分の半分
  vI = vec2(aB, t.y - dot(up, vX.x * vec3(.162, 1., .5))); // 番号と、札のいちばん低い所の高さ
  #else
  int c = int(aM.w + .5) + 256 * int(aN.w * 127. + .5); vLo = texelFetch(tRange, ivec2(0, c), 0); vSpan = texelFetch(tRange, ivec2(1, c), 0);
  #endif
  vP = p; vN = n; vO = aO; vLm = aLm;
  int m = int(aM.x + .5);
  vA = texelFetch(tMat, ivec2(m, 0), 0); vB = texelFetch(tMat, ivec2(m, 1), 0); vK = texelFetch(tMat, ivec2(m, 2), 0);
  vT = vec3(aM.y, aM.z / 255., float(m));
  vClip = dot(vec4(p, 1.), uClip);
  gl_Position = uVP * vec4(p, 1.);
}`;

export const DEPTH_VERT = HEAD + /* glsl */ `
in vec3 position; uniform mat4 uVP; uniform sampler2D tBody;
#ifdef DYNAMIC
in float aB;
#endif
vec3 qrot(vec4 q, vec3 v) { return v + 2. * cross(q.xyz, cross(q.xyz, v) + q.w * v); }
void main() {
  vec3 p = position;
  #ifdef DYNAMIC
  int i = int(aB + .5); p = qrot(texelFetch(tBody, ivec2(i, 1), 0), p) + texelFetch(tBody, ivec2(i, 0), 0).xyz;
  #endif
  gl_Position = uVP * vec4(p, 1.);
}`;
/** 奥行きを 8bit × 2 に分けて色にも書く(遮る物までの距離を調べるときに、比較なしで読むため) */
export const DEPTH_FRAG = HEAD + `layout(location = 0) out vec4 o; void main() { float z = gl_FragCoord.z * 255., h = floor(z); o = vec4(h / 255., z - h, 0., 1.); }`;

// ---------------------------------------------------------------- 光
export const LIGHT = /* glsl */ `
uniform vec3 uEye, uSunDir, uSunL, uLampPos; uniform vec4 uLamp; // xyz: 色 w: 強さ
uniform float uDay, uSunK;
uniform sampler3D tProbe; uniform vec3 uPrMin, uPrStep, uPrSize;
uniform sampler2D tEnv; uniform vec4 uEnvX; // 起点, 間隔, 個数, 高さ
uniform vec4 uRoomA, uRoomB, uDesk;
uniform sampler2DShadow tSunS; uniform sampler2DShadow tSunD; uniform sampler2D tSunSZ; uniform sampler2D tSunDZ; // S: 静止物の影 D: 動くものの影
uniform mat4 uSunSVP, uSunDVP; uniform vec3 uSunS, uSunD, uSunX, uSunY; // 地図の一辺(cm), 1 辺の画素数, 奥行きの幅(cm)
uniform sampler2D tSunMap; uniform sampler2D tSunDesk;
uniform vec4 uSph[NSPH]; uniform vec4 uSphC[NSPH]; uniform float uSphF[NSPH]; uniform int uSphN; // 球の一覧。uSphC.w: 0 金属 1 塗り物と木 2 ガラス
uniform vec4 uWin, uWinM; uniform float uWinX;
uniform float uJit;

float hash12(vec2 p) { vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float ign(vec2 p) { return fract(52.9829189 * fract(dot(p + uJit * vec2(47., 17.) * .695, vec2(.06711056, .00583715)))); }

#ifdef FREE
uniform vec4 uFloorU[2], uFloorV[2], uFloorA[2], uFloorB[2]; uniform vec3 uRug; uniform sampler2D tNear; // 床と敷物の展開図、球のそばにある札の一覧
#endif
/** 場所と向きごとの環境光(6 方向の立方体。w は電球の光) */
vec4 probe(vec3 P, vec3 N) {
  vec3 g = (P - uPrMin) / uPrStep; g = clamp(g, vec3(0.), uPrSize - 1.);
  vec3 u = vec3((g.xy + .5) / uPrSize.xy, 0.); float zs = 1. / (uPrSize.z * 6.), z = g.z + .5;
  vec3 w = N * N;
  float zx = (N.x > 0. ? 0. : 1.) * uPrSize.z, zy = (N.y > 0. ? 2. : 3.) * uPrSize.z, zz = (N.z > 0. ? 4. : 5.) * uPrSize.z;
  vec4 c = w.x * texture(tProbe, vec3(u.xy, (z + zx) * zs)) + w.y * texture(tProbe, vec3(u.xy, (z + zy) * zs)) + w.z * texture(tProbe, vec3(u.xy, (z + zz) * zs));
  #ifdef FREE
  if (P.y < -4.) { // 格子は机の上にしかない。床へ落ちた球は、床と敷物に焼き込んだ明るさから見積もる
    int k = length(P.xz - uRug.xy) < uRug.z ? 1 : 0; vec2 m = vec2(dot(uFloorU[k].xyz, vec3(P.xz, 1.)), dot(uFloorV[k].xyz, vec3(P.xz, 1.)));
    vec3 l = uFloorA[k].rgb + textureLod(tDay, m, 0.).rgb * uFloorB[k].rgb; l = l * l * l * uLmScale.x; c = mix(c, vec4(l * mix(vec3(.36, .27, .19), vec3(1.), N.y * .5 + .5), c.a * .15), smoothstep(-4., -24., P.y));
  }
  #endif
  return c;
}

vec2 octa(vec3 d) { d /= abs(d.x) + abs(d.y) + abs(d.z); vec2 p = d.y >= 0. ? d.xz : (1. - abs(d.zx)) * vec2(d.x >= 0. ? 1. : -1., d.z >= 0. ? 1. : -1.); return p * .5 + .5; }

/** 部屋の壁と机の面に当たる所まで光線を伸ばし、測定点から見た向きに直す */
vec3 parallax(vec3 P, vec3 R, vec3 c) {
  vec3 inv = 1. / (R + vec3(lessThan(abs(R), vec3(1e-5))) * 1e-5);
  vec3 a = (uRoomA.xyz - P) * inv, b = (uRoomB.xyz - P) * inv, m = max(a, b);
  float t = min(m.x, min(m.y, m.z));
  if (R.y < 0.) { float s = -P.y / R.y; vec3 h = P + R * s; if (s > 0. && abs(h.x) < uDesk.x && abs(h.z) < uDesk.y) t = min(t, s); }
  return P + R * max(t, 0.) - c;
}
const float LV[6] = float[6](0., .1, .2, .35, .6, 1.);
vec3 envTile(vec3 d, float k, int l) {
  float s = l == 0 ? 256. : l == 1 ? 128. : 64., x = l == 0 ? 0. : l == 1 ? 256. : 384. + (l == 3 || l == 5 ? 64. : 0.), y = l < 4 ? 0. : 64.;
  vec2 u = octa(d) * (s - 2.) + 1.;
  return texture(tEnv, (vec2(x, k * 256. + y) + u) / vec2(512., 256. * uEnvX.z)).rgb;
}
vec3 envAt(vec3 P, vec3 R, float rough, float k) {
  vec3 d = parallax(P, R, vec3(uEnvX.x + uEnvX.y * k, uEnvX.w, 8.));
  int l = rough < .1 ? 0 : rough < .2 ? 1 : rough < .35 ? 2 : rough < .6 ? 3 : 4;
  float f = sat((rough - LV[l]) / (LV[l + 1] - LV[l]));
  return mix(envTile(d, k, l), envTile(d, k, l + 1), f);
}
vec3 env(vec3 P, vec3 R, float rough) {
  #ifdef FREE
  if (P.y < -4. && R.y > 0.) { vec3 h = P + R * ((-3.6 - P.y) / R.y); if (abs(h.x) < uDesk.x && abs(h.z) < uDesk.y) return vec3(.06, .04, .028); } // 床から見上げた、机の裏
  #endif
  float k = clamp((P.x - uEnvX.x) / uEnvX.y, 0., uEnvX.z - 1.001), i = floor(k), f = smoothstep(.15, .85, k - i);
  return f <= 0. ? envAt(P, R, rough, i) : f >= 1. ? envAt(P, R, rough, i + 1.) : mix(envAt(P, R, rough, i), envAt(P, R, rough, i + 1.), f);
}

/** 窓枠の影。太陽の見かけの大きさ(0.53°)ぶんだけ縁がぼける */
float window(vec3 P) {
  float s = (uWinX - P.x) / uSunDir.x; vec2 h = P.yz + uSunDir.yz * s; float w = s * .0056;
  vec2 a = smoothstep(uWin.xy - w, uWin.xy + w, h) * (1. - smoothstep(uWin.zw - w, uWin.zw + w, h));
  float bz = uWinM.w, m1 = 1. - smoothstep(bz - w, bz + w, abs(h.y - uWinM.x)), m2 = 1. - smoothstep(bz - w, bz + w, abs(h.y - uWinM.y)), m3 = 1. - smoothstep(bz - .3 - w, bz - .3 + w, abs(h.x - uWinM.z));
  return a.x * a.y * (1. - m1) * (1. - m2) * (1. - m3);
}
const vec2 DISK[12] = vec2[12](vec2(-.326,-.406),vec2(-.840,-.074),vec2(-.696,.457),vec2(-.203,.621),vec2(.962,-.195),vec2(.473,-.480),vec2(.519,.767),vec2(.185,-.893),vec2(.507,.064),vec2(.896,.412),vec2(-.322,-.933),vec2(-.792,-.598));
/** 影の地図を引く。遮る物を探し、そこまでの距離に比例した幅の半影をつける(太陽の見かけの半径 0.265°)。
    g は面の傾きによる深さの変化。面と平行にずらして比べるので、ぼかしても縞が出ない */
float softShadow(sampler2DShadow t, sampler2D tz, mat4 vp, vec3 S, vec3 o, vec2 g, bool sure) {
  vec3 c = (vp * vec4(o, 1.)).xyz * .5 + .5; if (any(lessThan(c.xy, vec2(.002))) || any(greaterThan(c.xy, vec2(.998)))) return 1.;
  vec2 k = g * S.x / S.z; float e = (abs(k.x) + abs(k.y)) / S.y + .06 / S.z, a = 6.2831853 * ign(gl_FragCoord.xy), r = .34 / S.x, zb = 0., nb = 0.;
  mat2 m = mat2(cos(a), sin(a), -sin(a), cos(a));
  for (int i = 0; i < 6; i++) { vec2 d = m * DISK[i * 2] * r; vec2 q = texture(tz, c.xy + d).rg; float z = q.x + q.y / 255.; if (z < c.z + dot(d, k) - e - .3 / S.z) { zb += z; nb += 1.; } }
  if (nb < .5 && !sure) return 1.;
  float w = nb > .5 ? (c.z - zb / nb) * S.z * .0048 : .16, n = max(w / S.x * S.y, 1.1); // 半影の半径(画素)。遮る物が見つからないときは、見落とすほど細い物(レールなど)とみて、広めにぼかす
  if (n < 2.6) m = mat2(1.); // 狭い半影は、画素ごとに回さなくても 12 点でなめらかにつながる
  float s = 0.; for (int i = 0; i < 12; i++) { vec2 d = m * DISK[i] * n / S.y; s += texture(t, vec3(c.xy + d, c.z + dot(d, k) - e)); }
  return s / 12.;
}
vec2 sunSlope(vec3 N, float ndl) { return clamp(vec2(dot(N, uSunX), dot(N, uSunY)) / max(ndl, .04), -18., 18.); }
float staticShadow(vec3 P, vec3 N, float ndl) { return softShadow(tSunS, tSunSZ, uSunSVP, uSunS, P + N * .03, sunSlope(N, ndl), true); }
float movingShadow(vec3 P, vec3 N, float ndl) { return softShadow(tSunD, tSunDZ, uSunDVP, uSunD, P + N * .03, sunSlope(N, ndl), false); }
/** 1 点だけの粗い影 */
float roughShadow(vec3 P) { vec3 c = (uSunSVP * vec4(P, 1.)).xyz * .5 + .5; return any(lessThan(c.xy, vec2(.002))) || any(greaterThan(c.xy, vec2(.998))) ? 1. : texture(tSunS, vec3(c.xy, c.z - .0016)); }
/** 静止物: 太陽が見えている割合は、焼き込んだ地図から */
float bakedSun(vec3 P, vec3 N, vec2 lm) {
  float a = texture(tSunMap, lm).r, b = texture(tSunDesk, P.xz / (2. * uDesk.xy) + .5).r;
  return N.y > .999 && abs(P.y) < .02 && abs(P.x) < uDesk.x - .5 && abs(P.z) < uDesk.y - .5 ? b : a;
}

/** 球: 光をさえぎる量(厳密解) */
float sphereAO(vec3 P, vec3 N, float skip) {
  float ao = 1.;
  for (int i = 0; i < uSphN; i++) { vec3 d = uSph[i].xyz - P; float r = uSph[i].w, l2 = dot(d, d); if (l2 > 40. * r * r || abs(float(i) - skip) < .5) continue; float l = sqrt(l2); ao *= 1. - sat(dot(N, d) / l * r * r / l2) * .92; }
  return ao;
}
/** 球が太陽をさえぎる影(半影の幅は距離から厳密に決まる)と、ガラス玉が集める光 */
vec3 ballLight(vec3 P, float skip) {
  vec3 t = vec3(1.);
  for (int i = 0; i < uSphN; i++) {
    if (abs(float(i) - skip) < .5) continue;
    vec3 d = uSph[i].xyz - P; float r = uSph[i].w, k = dot(d, uSunDir); if (k < 0.) continue;
    float q = length(d - uSunDir * k), h = k * .00465 + .006; if (q > r + h) continue;
    float rim = 1. - smoothstep(r - h, r + h, q); if (uSphC[i].w < 1.5) { t *= 1. - rim; continue; }
    // 屈折率 1.5 の球は、中心から 1.5r の所に光を集め、その先では広がって薄くなる
    float f = 1.5 * r, w = clamp(abs(k - f) / f, .09, 7.), x = q / r, c = exp(-x * x / (w * w * .55)) / (w * w * .55 + .06) * .42;
    t *= mix(vec3(1.), uSphC[i].rgb * (.06 + c * .85), rim);
  }
  return t;
}

float D_GGX(float a2, float nh) { float d = (nh * a2 - nh) * nh + 1.; return a2 / (PI * d * d); }
float V_Smith(float a2, float nv, float nl) { return .5 / (nl * sqrt(nv * nv * (1. - a2) + a2) + nv * sqrt(nl * nl * (1. - a2) + a2) + 1e-5); }
vec2 envBRDF(float r, float nv) { vec4 c0 = vec4(-1., -.0275, -.572, .022), c1 = vec4(1., .0425, 1.04, -.04), q = r * c0 + c1; float a = min(q.x * q.x, exp2(-9.28 * nv)) * q.x + q.y; return vec2(-1.04, 1.04) * a + q.zw; }
vec3 fres(vec3 f0, float c) { return f0 + (1. - f0) * pow(1. - c, 5.); }
/** 直接光の鏡面反射(太陽は面積のある光源なので、わずかに広げる) */
vec3 spec(vec3 N, vec3 V, vec3 L, vec3 f0, float rough, float size) {
  vec3 H = normalize(V + L); float a = rough * rough, a1 = min(1., a + size), nl = sat(dot(N, L)), nv = max(dot(N, V), 1e-3), k = (a * a) / (a1 * a1);
  return fres(f0, sat(dot(V, H))) * D_GGX(a1 * a1, sat(dot(N, H))) * V_Smith(a * a, nv, nl) * nl * k * PI;
}
`;

// ---------------------------------------------------------------- 素材
export const SURFACE = /* glsl */ `
uniform sampler3D tN; uniform sampler2D tLut; uniform sampler2D tDecal;
struct Surf { vec3 alb; vec3 f0; float rough; float coat; float coatR; float h; float fuzz; float metal; float occ; };
vec4 nz(vec3 p) { return texture(tN, p); }
float h11(float p) { p = fract(p * .1031); p *= p + 33.33; p *= p + p; return fract(p); }

/** なめらかにつないだ雑音。p は「ますの数」。拡大しても角が出ない */
vec4 sn(vec3 p) { vec3 i = floor(p), f = p - i; f = f * f * (3. - 2. * f); return textureLod(tN, (i + f + .5) / 64., 0.); }

/** 木: 幹の芯のまわりに重なる年輪を、部品の形で切り出したときに見える模様をそのまま計算する */
void woodSurf(vec3 p, float seed, inout Surf s) {
  float m = vT.z, joint = 1e3, jw = fwidth(p.z); bool desk = m < .5, board = desk || abs(m - FLOOR) < .5;
  if (board) { // 机と床は板を継いで作る
    float w = desk ? 13.6 : 14., q = p.z / w, i = floor(q), h = h11(i + 3.7); joint = (.5 - abs(q - i - .5)) * w;
    p.x += h * 61.; p.y += 2.5 + h * 6.; p.z = (q - i - .5) * w * (h > .5 ? 1. : -1.) + (h11(i + 9.1) - .5) * 9.; seed += h;
    if (!desk) { float L = 126., u = p.x / L; joint = min(joint, (.5 - abs(fract(u) - .5)) * L); p.y += h11(floor(u) + i * 7.) * 4.; }
  }
  // 幹はまっすぐな円柱ではない: 先細り、ゆるい曲がり、こまかな波打ち
  vec4 w1 = sn(p * vec3(.030, .085, .085) + seed * 37.), w2 = sn(p * vec3(.085, .34, .34) + seed * 53.), w3 = nz(p * vec3(.0052, .031, .031) + seed * 1.7);
  vec2 c = p.yz + (w1.xy - .5) * 2.3 + (w2.xy - .5) * .42; float r = length(c) + p.x * .011;
  r = r / vK.z + (sn(vec3(r * .55, seed * 61., 3.)).x - .5) * 1.5 + (w3.x - .5) * .16; // 年ごとの育ちの差
  float fw = fwidth(r), f = fract(r), ring = floor(r);
  float late = f * f * (1.5 - .5 * f) * (1. - smoothstep(1. - max(.05, fw * 1.2), 1., f)); late = mix(late, .3, smoothstep(.22, .75, fw)) * (.4 + 1.05 * h11(ring + seed * 91.));
  vec4 st = nz(p * vec3(.0055, .13, .13) + seed), fi = nz(p * vec3(.016, .62, .62) + seed * 2.3), po = nz(p * vec3(.040, 1.05, 1.05) + seed * 5.1);
  float open = desk ? .45 : 1., pore = smoothstep(.68, .82, po.x) * (.3 + .7 * late) * vK.w * open;
  float t = sat(late * .78 + (st.x - .5) * .42 + (fi.x - .5) * .26 + (w1.z - .5) * .42 + .06);
  s.alb = mix(vA.rgb, vB.rgb, t) * (1. - .5 * pore) * (.88 + .24 * w2.w);
  #ifdef DYNAMIC
  if (m > DYE - .5 && m < DYE + 1.5) { // 染めたドミノ。木目は染料の下に透ける
    vec3 dye = texture(tLut, vec2((vT.x + .5) / 256., m < DYE + .5 ? .125 : .375)).rgb;
    float g = dot(s.alb, vec3(.4)) / dot(vA.rgb, vec3(.4));
    vec3 col = dye * (.42 + .72 * g) * (1. - .3 * pore);
    vec3 fn = abs(normalize(cross(dFdx(vO), dFdy(vO)))); float edge = 1. - max(fn.x, max(fn.y, fn.z)); // 角は少し擦れて木地が出る
    float wear = smoothstep(.02, .22, edge) * smoothstep(.42, .62, st.y * .5 + fi.y * .3 + w2.x * .3);
    s.alb = mix(col, s.alb, wear * .5);
  }
  #endif
  jw = max(jw, .004); float gr = clamp(.03 + .5 * jw - joint, 0., min(.06, jw)) / jw; s.alb *= 1. - .75 * gr; // 板の継ぎ目(幅 0.6mm の溝を、画素が覆う割合)
  s.rough = vB.w * (.8 + .4 * w2.y) + .14 * pore + (fi.y - .5) * .1; s.coat = vK.x * (1. - .5 * pore) * (1. - gr); s.coatR = s.rough * .62;
  s.h = (-.009 * pore + .0018 * (fi.x - .5) - .0012 * late) * vK.y - .006 * gr * vK.y * sat(1.4 - jw * 12.);
}

void metalSurf(vec3 p, float seed, inout Surf s) {
  vec4 a = nz(p * .017 + seed), b = nz(p * vec3(.12, 1.6, 1.6) + seed), c = nz(p.yzx * vec3(.3, 1.9, .5) + seed * 2.);
  float tar = smoothstep(.42, .72, a.x * .65 + a.y * .35), kind = vK.z;
  s.metal = 1.; s.f0 = mix(vA.rgb, vB.rgb, tar * .34 + (a.w - .5) * .16);
  s.rough = vB.w * (.72 + .62 * a.z) + tar * .05 + (b.x - .5) * .05; s.h = ((b.x - .5) * .0011 + (c.y - .5) * .0011) * vK.y;
  if (kind > .5 && kind < 1.5) { vec4 d = nz(p * .019 + 3.3); s.h += (d.x + d.y * .5) * .075 * vK.y; } // 銅: 槌目
  if (kind > 1.5 && kind < 2.5) { float q = length(p.xz - floor(p.xz / 80.) * 0.); s.h += .012 * nz(p * .03).x; s.rough += .1 * nz(p * .06).y; s.f0 *= .82 + .3 * nz(p * .045).z; }
  if (kind > 2.5) { vec3 film = texture(tLut, vec2((vT.x + .5) / 256., .625)).rgb; s.f0 = film * (.9 + .2 * a.x); s.rough = .16 + .1 * b.x; }
  s.alb = vec3(0.);
}

void plainSurf(vec3 p, float seed, inout Surf s) {
  float kind = vK.z; vec4 a = nz(p * .02 + seed), b = nz(p * .17 + seed);
  vec3 base = vA.rgb, low = vB.rgb;
  if (vT.x > .5 && kind < 4.5 && abs(kind - 3.) > .1 || kind == 6. && vT.x > .5) { vec3 v = texture(tLut, vec2((vT.x - .5 + 128. ) / 256., .875)).rgb; low *= v / base; base = v; }
  if (abs(vT.z - BOOK) < .5) { base = texture(tLut, vec2((vT.x + .5) / 256., .875)).rgb; low = base * .72; }
  s.alb = mix(base, low, sat(a.x * .8 + (b.x - .5) * .5)); s.rough = vB.w; s.coat = vK.x; s.coatR = .1 + .25 * a.y * vB.w; s.h = (b.y - .5) * .006 * vK.y;
  if (kind > .5 && kind < 1.5) { vec4 f = nz(p * vec3(.8, 1.1, .9)), g = nz(p * .33); s.fuzz = 1.; s.alb *= .62 + .55 * f.x + .3 * (g.x - .5); s.h = (f.y * .02 + g.y * .03) * vK.y; } // フェルト・絨毯
  else if (kind > 1.5 && kind < 2.5) { float fw = fwidth(p.x) * 26., t = sin(p.x * 26. + atan(p.z, p.y) * 2.) * exp(-fw * fw * .4); s.alb *= .72 + .3 * t; s.fuzz = .6; } // 糸
  else if (kind > 2.5 && kind < 3.5) { vec2 q = abs(dFdx(p.y)) + abs(dFdy(p.y)) > 1e-7 ? p.xy : p.xz; vec2 w = q * 9.; float k = sin(w.x * PI) * sin(w.y * PI), fade = exp(-dot(fwidth(w), vec2(1.2))); s.alb *= 1. + .28 * k * fade; s.fuzz = .5; s.h = k * .004 * fade; } // 織物
  else if (kind > 3.5 && kind < 4.5) { float l = nz(p.yxz * vec3(1.9, .02, .02)).x; s.alb *= .82 + .3 * l; } // 紙の小口
  else if (kind > 4.5 && kind < 5.5) { vec4 r = vK.w < .5 ? vec4(0., .5, 1., .5) : vK.w < 1.5 ? vec4(0., 0., 1., .5) : vT.x < 1.5 ? vec4(.0, .0, .5, .5) : vec4(.5, .0, .5, .5); // 絵
    vec2 q = vK.w < .5 ? vec2(vO.x, 1. - vO.z) : vO.xy; if (vK.w > 2.5 && q.x > 0.) { s.alb = texture(tDecal, q).rgb * (.95 + .1 * a.x); s.h = (b.y - .5) * .006 * vK.y; return; } if (vK.w > 2.5) return; if (min(min(q.x, q.y), min(1. - q.x, 1. - q.y)) > .002) { vec2 u = vK.w < .5 ? vec2(q.x * .5, .5 + q.y * .5 * .698) : vK.w < 1.5 ? vec2(q.x, q.y * .5) : vT.x < 1.5 ? vec2(.5 + q.x * .25, .5 + q.y * .5) : vec2(.75 + q.x * .25, .5 + q.y * .25); s.alb = texture(tDecal, u).rgb * (.95 + .1 * a.x); } }
  else if (kind > 5.5 && kind < 6.5) { vec4 l = nz(p * .0045), k = nz(p * .06); s.alb *= .93 + .12 * l.x; s.h = (k.x * .05 + b.x * .02) * vK.y; } // 塗り壁
  #ifdef FREE
  else if (kind > 7.5) { vec3 q = vL / max(vX.z, .01); // 球の表面の向き
    if (kind < 8.5) { // 2 色を練りまぜたゴム
      vec3 w = q * 1.15 + seed * 37.; w += (sn(w * 1.3).xyz - .5) * 1.9; float t = sn(w * 1.25 + 9.).x, e = fwidth(t) + .035; t = smoothstep(.5 - e, .5 + e, t);
      s.alb = mix(texture(tLut, vec2((vT.x + .5) / 256., .125)).rgb, texture(tLut, vec2((mod(vT.x + 118., 256.) + .5) / 256., .125)).rgb * .9 + .05, t); s.rough = .42 + .12 * t; s.h = 0.;
    } else { float y = abs(q.y), e = fwidth(q.y) + .004, band = smoothstep(.27 - e, .27 + e, y) * (1. - smoothstep(.36 - e, .36 + e, y)); s.alb = mix(s.alb, vec3(.56, .085, .04), band * .92) * (1. - .1 * (1. - smoothstep(.006, .006 + e, y))); s.fuzz = .3; s.h = 0.; } // 2 本の帯と、まん中の継ぎ目
  }
  #endif
  else if (kind > 6.5) { s.alb *= .75 + .5 * b.x; } // 葉
}

/** 映り込み用の簡略版: 模様を平均した色だけ */
vec3 meanColor() {
  #if CLS == 0
  if (vT.z > DYE - .5 && vT.z < DYE + 1.5) return texture(tLut, vec2((vT.x + .5) / 256., vT.z < DYE + .5 ? .125 : .375)).rgb * .85;
  return mix(vA.rgb, vB.rgb, .38);
  #else
  if (abs(vT.z - BOOK) < .5) return texture(tLut, vec2((vT.x + .5) / 256., .875)).rgb;
  if (vT.x > .5 && (vK.z < .5 || vK.z > 5.5 && vK.z < 6.5)) return texture(tLut, vec2((vT.x + 127.5) / 256., .875)).rgb;
  #ifdef FREE
  if (vK.z > 7.5 && vK.z < 8.5) return .5 * (texture(tLut, vec2((vT.x + .5) / 256., .125)).rgb + texture(tLut, vec2((mod(vT.x + 118., 256.) + .5) / 256., .125)).rgb);
  #endif
  return mix(vA.rgb, vB.rgb, .4);
  #endif
}
Surf surface() {
  Surf s; s.alb = vec3(.5); s.f0 = vec3(.04); s.rough = .5; s.coat = 0.; s.coatR = .2; s.h = 0.; s.fuzz = 0.; s.metal = 0.; s.occ = 1.;
  #if defined(LITE) && CLS != 1
  s.alb = meanColor();
  #elif CLS == 0
  woodSurf(vO, vT.y, s);
  #elif CLS == 1
  metalSurf(vO, vT.y, s);
  #else
  plainSurf(vO, vT.y, s);
  #endif
  return s;
}
/** 高さの変化から法線を傾ける */
vec3 bump(vec3 P, vec3 N, float h) {
  vec3 dx = dFdx(P), dy = dFdy(P); float hx = dFdx(h), hy = dFdy(h); vec3 r1 = cross(dy, N), r2 = cross(N, dx); float det = dot(dx, r1);
  vec3 g = sign(det) * (hx * r1 + hy * r2), n = abs(det) * N - g; float l = dot(n, n); return l > 1e-20 && l < 1e20 ? n * inversesqrt(l) : N; // 輪郭のごく斜めの面では 0 ÷ 0 になる
}
`;

// ---------------------------------------------------------------- 足した球だけの見え方
const NEAR = /* glsl */ `
#ifdef FREE
uniform sampler2D tBody; uniform sampler2D tBodyX;
vec3 qrot(vec4 q, vec3 v) { return v + 2. * cross(q.xyz, cross(q.xyz, v) + q.w * v); }
/** 球から出た光線が台に届く所は、その球自身の影の中かもしれない。near: 球が台にどれだけ近いか(1 で接している) */
float ownShade(vec3 P, vec3 d, vec3 C, float r, float near) {
  if (d.y > -1e-3 || near < .05) return 1.; float g = C.y - r / near; vec3 h = P + d * max((g - P.y) / d.y, 0.), e = C - h; float l2 = max(dot(e, e), r * r), k = dot(e, uSunDir), q = length(e - uSunDir * k), w = .03 + .006 * abs(k);
  float s = k > 0. ? (1. - smoothstep(r - w, r + w, q)) * window(h) * roughShadow(h + vec3(0., .12, 0.)) * uSunK : 0.; return (1. - pow(r * r / l2, 1.5)) * mix(1., .36, s);
}
/** この向きに見える、そばの札。rgb: 明るさ a: 見える割合。far より遠いものは見ない */
vec4 nearBox(vec3 P, vec3 d, int slot, float far) {
  float best = far, tint = -1., cov = 0.; vec3 n = vec3(0.);
  for (int k = 0; k < 8; k++) {
    int j = int(texelFetch(tNear, ivec2(k >> 2, slot), 0)[k & 3]); if (j < 1) break;
    vec4 x = texelFetch(tBodyX, ivec2(j, 0), 0), q = texelFetch(tBody, ivec2(j, 1), 0), p = vec4(-q.xyz, q.w); vec3 h = x.x * vec3(.081, .5, .25), o = qrot(p, P - texelFetch(tBody, ivec2(j, 0), 0).xyz), r = qrot(p, d);
    vec3 i = 1. / (r + vec3(lessThan(abs(r), vec3(1e-6))) * 1e-6), a = (-h - o) * i, b = (h - o) * i, m0 = min(a, b), m1 = max(a, b); float t0 = max(m0.x, max(m0.y, m0.z)), t1 = min(m1.x, min(m1.y, m1.z));
    if (t0 > t1 || t0 < 0. || t0 > best) continue; best = t0; tint = x.y; cov = smoothstep(0., .16, t1 - t0); n = qrot(q, -sign(r) * step(vec3(t0 - 1e-5), m0));
  }
  if (tint < 0.) return vec4(0.);
  vec3 h = P + d * best, dye = texture(tLut, vec2((mod(tint, 256.) + .5) / 256., tint < 255.5 ? .125 : .375)).rgb * .82; vec4 pr = probe(h + n, n); vec3 l = pr.rgb * uDay + uLamp.rgb * pr.a * uLamp.w; float s = dot(n, uSunDir);
  if (s > 0. && uDay * uSunK > .001) l += uSunL * uDay * uSunK * s * window(h) * roughShadow(h + n * .12); return vec4(dye * l, cov);
}
#endif
`;

// ---------------------------------------------------------------- 不透明なものすべて
export const FRAG = (HEAD + /* glsl */ `
in vec3 vP; centroid in vec3 vN; in vec3 vO; in vec2 vLm; flat in vec4 vA; flat in vec4 vB; flat in vec4 vK; flat in vec3 vT; in float vClip;
#ifdef DYNAMIC
flat in vec4 vX; in vec3 vL; flat in vec3 vC; flat in vec2 vI;
#ifndef FREE
uniform sampler2D tBody; uniform sampler2D tBodyX;
#endif
#else
flat in vec4 vLo; flat in vec4 vSpan;
#endif
layout(location = 0) out vec4 outColor;
uniform sampler2D tDay; uniform sampler2D tLampMap; uniform vec4 uLmScale; uniform sampler2D tDeskAO; uniform vec4 uDeskAO;
uniform sampler2D tMirror; uniform vec4 uMirror; uniform mat4 uMirrorVP;
` + LIGHT + SURFACE + NEAR + /* glsl */ `
#if defined(DYNAMIC) && !defined(LITE)
#ifndef FREE
vec3 qrot(vec4 q, vec3 v) { return v + 2. * cross(q.xyz, cross(q.xyz, v) + q.w * v); }
#endif
/** 列の前後の札にさえぎられる空の割合。札を「近い点のほうへ寄せた板」とみなした形態係数 */
float dominoAO(vec3 P, vec3 N, int self) {
  float ao = 1.;
  for (int k = 0; k < 4; k++) {
    int j = self + (k < 2 ? k - 2 : k - 1); float H = texelFetch(tBodyX, ivec2(j, 0), 0).x; if (H <= 0.) continue;
    vec3 c = texelFetch(tBody, ivec2(j, 0), 0).xyz - P; if (dot(c, c) > 6. * H * H) continue;
    vec4 q = texelFetch(tBody, ivec2(j, 1), 0); vec3 h = H * vec3(.081, .5, .25), l = qrot(vec4(-q.xyz, q.w), -c), d = clamp(l, -h, h) * .6 - l; // 札の座標で見た方向
    float d2 = max(dot(d, d), 1e-3), A = 4. * dot(abs(d), h.yzx * h.zxy) / sqrt(d2);
    ao *= 1. - .96 * sat(dot(qrot(q, d), N) / sqrt(d2)) * A / (PI * d2 + A);
  }
  return ao;
}
#endif
#ifndef LITE
float hitT = 1e9; // いちばん手前に映った球までの距離
/** 磨いた金属に映る球(光線と球の交点を解く)。面のざらつきのぶんだけ輪郭をぼかす */
vec4 mirrorSphere(vec3 P, vec3 R, float rough, float self) {
  float best = 1e9, cov = 0.; int hit = -1;
  for (int i = 0; i < uSphN; i++) {
    if (P.y < uSphF[i] || abs(float(i) - self) < .5) continue; // 台に載っている球は、台より下からは見えない
    vec3 d = uSph[i].xyz - P; float r = uSph[i].w, b = dot(d, R); if (b < 0. || b > best) continue;
    float q = sqrt(max(dot(d, d) - b * b, 0.)), w = b * rough * rough * .9 + .01, k = 1. - smoothstep(r - w, r + w, q);
    if (k > .01) { best = b; hit = i; cov = k * min(1., r * r / (w * w)); }
  }
  if (hit < 0) return vec4(0.); hitT = best;
  vec3 d = uSph[hit].xyz - P; float r = uSph[hit].w, b = dot(d, R), c = dot(d, d) - r * r, q = max(b * b - c, 0.);
  vec3 h = P + R * (b - sqrt(q)), n = normalize(h - uSph[hit].xyz), col = uSphC[hit].rgb; float kind = uSphC[hit].w;
  vec3 e = env(h, reflect(R, n), .05 + rough * .5), f = fres(vec3(.04), sat(-dot(R, n)));
  vec3 o = kind > 1.5 ? e * f + env(h, normalize(R - n * .6), .1) * mix(vec3(1.), col, .8) * .8 : kind > .5 ? col * (probe(h, n).rgb * uDay + uSunL * uDay * uSunK * sat(dot(n, uSunDir)) * window(h)) + e * f : e * col;
  return vec4(o * (kind > 1.5 ? uDay : 1.), cov);
}
#endif
void main() {
  if (vClip < 0.) discard;
  vec3 N = normalize(vN), P = vP, V = normalize(uEye - P);
  if (!gl_FrontFacing) N = -N;
  #ifdef DYNAMIC
  float self = vX.w;
  if (vX.z > 0. && abs(length(vP - vC) - vX.z) < .02 * vX.z) N = normalize(vP - vC); // 球は多角形ではなく、本物の球の法線で
  #else
  float self = -1.;
  #endif
  vec3 Ng = N;
  Surf s = surface();
  #ifndef LITE
  N = bump(P, N, s.h);
  vec3 nx = dFdx(N), ny = dFdy(N); float var = min(.5 * (dot(nx, nx) + dot(ny, ny)), .16); // 細い金属のちらつきを抑える
  s.rough = sqrt(sqrt(sat(pow(max(s.rough, .03), 4.) + var))); s.coatR = sqrt(sqrt(sat(pow(max(s.coatR, .06), 4.) + var * .5)));
  if (dot(N, V) < .02) N = normalize(N + V * (.02 - dot(N, V)));
  #endif

  // --- 環境光(窓の空・部屋の照り返し)と電球 ---
  vec3 amb; float lamp;
  #ifdef DYNAMIC
  vec4 pr = probe(P + Ng * .8, N); amb = pr.rgb; lamp = pr.a;
  if (vX.x > 0.) { // ドミノ: 足元の床と、前後の札に光をさえぎられる
    s.occ *= mix(1., .45 + .55 * smoothstep(-.25, 2.8, P.y - vI.y), 1. - abs(Ng.y));
    #ifndef LITE
    s.occ *= dominoAO(P, Ng, int(vI.x + .5));
    #endif
  }
  #else
  vec3 lm = vLo.rgb + texture(tDay, vLm).rgb * vSpan.rgb; amb = lm * lm * lm * uLmScale.x; float ll = vLo.a + texture(tLampMap, vLm).r * vSpan.a; lamp = ll * ll * ll * uLmScale.y;
  #endif
  float ao = s.occ;
  #ifndef LITE
  ao *= sphereAO(P, Ng, self);
  #ifndef DYNAMIC
  if (Ng.y > .5) { vec2 u = (P.xz - uDeskAO.xy) * uDeskAO.zw; vec4 q = texture(tDeskAO, u); ao *= mix(1., q.r, 1. - smoothstep(.3, .9, abs(P.y - (1. - q.a) * 32.))); }
  #endif
  #endif
  amb *= ao; lamp *= ao;
  vec3 ambient = amb * uDay + uLamp.rgb * lamp * uLamp.w;
  #ifdef FREE
  float under = 1.; if (Ng.y < 0.) under = 1. - pow(dot(Ng.xz, Ng.xz) / max(Ng.y * Ng.y, 1e-3) + 1. / max(vX.y * vX.y, 1e-4), -1.5) * smoothstep(0., -.35, Ng.y); ambient *= under; lamp *= under; // 球の下側は、自分の影が落ちた台に照らされる
  #endif

  // --- 太陽 ---
  float ndl = dot(N, uSunDir), ngl = dot(Ng, uSunDir); vec3 sun = vec3(0.);
  #ifndef DYNAMIC
  float seen = bakedSun(P, Ng, vLm); // 静止物どうしの影は焼き込み済み
  #endif
  if (uDay * uSunK > .001 && ngl > 0. && ndl > 0.) {
    #ifdef DYNAMIC
    float seen = window(P) * smoothstep(0., .06, ngl);
    #endif
    if (seen > .002) {
      #ifdef DYNAMIC
      #ifdef LITE
      seen *= roughShadow(P + Ng * .1);
      #else
      seen *= staticShadow(P, Ng, ngl);
      #endif
      #endif
      #ifndef LITE
      seen *= movingShadow(P, Ng, ngl);
      sun = uSunL * seen * uDay * uSunK * ballLight(P, self);
      #else
      sun = uSunL * seen * uDay * uSunK;
      #endif
    }
  }
  vec3 col;
  #ifdef LITE
  vec3 alb = s.metal > .5 ? s.f0 * .72 : s.alb; col = alb * (ambient + sun * sat(ndl));
  #else
  float nv = max(dot(N, V), 1e-3); vec3 R = reflect(-V, N);
  // 暗がりでは映り込みも暗くなる
  vec3 ref = probe(P + Ng * 2.5, Ng).rgb; float so = sat(dot(amb, vec3(1.)) / (dot(ref, vec3(1.)) * .8 + .02)); so = sat(so * (1. + .3 * nv));
  vec3 dayE = vec3(1.);
  vec3 toLamp = uLampPos - P; float ld2 = dot(toLamp, toLamp); vec3 Ll = toLamp / sqrt(ld2); float li = LAMPI / (ld2 + 1.) * uLamp.w;
  float lvis = sat(lamp * uLamp.w / (LAMPI / (ld2 + 1.) * max(dot(Ng, Ll), .05) * uLamp.w + 1e-4)); // 焼き込みから、電球が見えているかを逆算
  #if CLS == 1
  vec2 ab = envBRDF(s.rough, nv); vec3 fr = s.f0 * ab.x + ab.y;
  vec3 e = env(P, R, s.rough) * uDay + uLamp.rgb * lamp * uLamp.w * .5; vec4 ms = mirrorSphere(P, reflect(-V, normalize(mix(Ng, N, .3))), s.rough, self); e = mix(e * so, ms.rgb, ms.a);
  #ifdef FREE
  if (ms.a < .5) e *= ownShade(P, R, vC, vX.z, vX.y); vec4 nb = nearBox(P, normalize(reflect(-V, Ng)), int(vX.w + .5) - NFIX, min(hitT, 40.)); e = mix(e, nb.rgb, nb.a);
  #endif
  col = e * fr + sun * spec(N, V, uSunDir, s.f0, s.rough, .006) + uLamp.rgb * li * lvis * spec(N, V, Ll, s.f0, s.rough, .05);
  #else
  vec3 kd = vec3(1.); col = vec3(0.);
  if (s.coat > .01) { // ニス・釉薬の層
    float cr = s.coatR; vec2 ab = envBRDF(cr, nv); float fr = (.04 * ab.x + ab.y) * s.coat;
    vec3 e = env(P, R, cr) * uDay * so + uLamp.rgb * lamp * uLamp.w * .3;
    #ifndef DYNAMIC
    if (uMirror.w > .5 && Ng.y > .999 && P.y < .05 && P.y > -.2) { // 机に映る装置(鏡像を描いた絵を、ざらつきに応じてぼかす)
      vec4 q = uMirrorVP * vec4(P + N * vec3(1., 0., 1.) * 6., 1.); vec2 u = q.xy / q.w * .5 + .5; vec4 m0 = textureLod(tMirror, u, 2.); float hgt = m0.a, b = clamp(log2(1. + hgt * cr * uMirror.x / max(q.w, 1.)), 0., 5.);
      vec2 px = exp2(b) * uMirror.yz; vec3 m = textureLod(tMirror, u, b).rgb * .4 + .15 * (textureLod(tMirror, u + px * vec2(.7, .7), b).rgb + textureLod(tMirror, u + px * vec2(-.7, .7), b).rgb + textureLod(tMirror, u + px * vec2(.7, -.7), b).rgb + textureLod(tMirror, u + px * vec2(-.7, -.7), b).rgb);
      e = m;
    }
    #endif
    col += e * fr; kd *= 1. - fr;
    col += (sun * spec(N, V, uSunDir, vec3(.04), cr, .006) + uLamp.rgb * li * lvis * spec(N, V, Ll, vec3(.04), cr, .05)) * s.coat;
  } else { vec2 ab = envBRDF(s.rough, nv); col += (env(P, R, max(s.rough, .5)) * uDay * so) * (.04 * ab.x + ab.y) * .6; }
  float wrap = s.fuzz > 0. ? sat((ndl + .35 * s.fuzz) / (1. + .35 * s.fuzz)) : sat(ndl);
  col += kd * s.alb * (ambient + sun * wrap);
  if (s.fuzz > 0.) col += s.alb * ambient * s.fuzz * .5 * pow(1. - nv, 2.5); // 毛羽の縁の明るさ
  #if CLS == 2
  if (vK.z > 6.5 && vK.z < 7.5) { float back = sat(-dot(N, uSunDir)); col += vec3(.16, .3, .03) * uSunL * uDay * uSunK * back * window(P) * .35; } // 葉を透ける光
  #ifdef FREE
  if (vK.z > 8.5 && uDay * uSunK > .001) col += s.alb * uSunL * uDay * uSunK * window(vC) * roughShadow(vC + uSunDir * vX.z * 1.05) * .1; // ピンポン玉は薄い殻なので、日の当たった側の光が中に回って全体がほのかに光る
  #endif
  #endif
  #endif
  #endif
  if (broken(col)) discard;
  #ifdef LITE
  outColor = vec4(min(col, vec3(30.)), max(P.y, 0.)); // 高さは、机への映り込みのぼかしに使う
  #else
  outColor = vec4(min(col, vec3(48.)), gl_FragCoord.w); // w には奥行きの逆数を入れ、ピントのぼけに使う
  #endif
}`);

// ---------------------------------------------------------------- ガラス玉
export const GLASS_FRAG = HEAD + /* glsl */ `
in vec3 vP; centroid in vec3 vN; in vec3 vO; in vec2 vLm; flat in vec4 vA; flat in vec4 vB; flat in vec4 vK; flat in vec3 vT; in float vClip;
#ifdef DYNAMIC
flat in vec4 vX; in vec3 vL; flat in vec3 vC; flat in vec4 vQ;
#endif
#ifdef LITE
#define STEPS 8
#else
#define STEPS 16
#endif
layout(location = 0) out vec4 outColor;
uniform sampler2D tDay; uniform vec4 uLmScale; uniform sampler2D tLut;
` + LIGHT + NEAR + /* glsl */ `
#ifndef FREE
vec3 qrot(vec4 q, vec3 v) { return v + 2. * cross(q.xyz, cross(q.xyz, v) + q.w * v); }
#endif
uniform sampler3D tN;
float sn1(vec3 p) { vec3 i = floor(p), f = p - i; f = f * f * (3. - 2. * f); return textureLod(tN, (i + f + .5) / 64., 0.).x; }
float vane(vec3 x, float seed) { return sin(3. * (atan(x.z, x.x) + x.y * 1.9 + seed)); }
vec3 behind(vec3 P, vec3 d, vec3 sunC) { // 向こう側の景色
  vec3 e = env(P, d, .03) * uDay + sunC * 5. * smoothstep(.9965, .9992, dot(d, uSunDir));
  #ifdef FREE
  e *= mix(1., ownShade(P, d, vC, vX.z, vX.y), .6); vec4 nb = nearBox(P, d, int(vX.w + .5) - NFIX, 40.); e = mix(e, nb.rgb, nb.a);
  #endif
  return e;
}
void main() {
  if (vClip < 0.) discard;
  vec3 V = normalize(uEye - vP); vec3 N = normalize(vN); vec3 col; float alpha = 1.;
  if (vK.z > 1.5) { // 透明な板
    if (!gl_FrontFacing) N = -N; float nv = sat(dot(N, V)), f = .04 + .96 * pow(1. - nv, 5.);
    float rim = smoothstep(.25, .85, 1. - abs(N.z)); // 切り口には、板の中を伝わってきた光が集まる
    outColor = vec4(env(vP, reflect(-V, N), .04) * uDay * f + vec3(.75, .95, .88) * .012 * uDay + env(vP, normalize(N + vec3(0., .6, 0.)), .5) * vec3(.62, .86, .78) * uDay * rim * .55, .06 + f * .9 + rim * .42); return;
  }
  #ifdef DYNAMIC
  vec3 C = vC; float r = vX.z; vec4 q = vec4(-vQ.xyz, vQ.w); float seed = vX.w * .37;
  #ifdef FREE
  seed = vT.y * 9.;
  #endif
  #else
  vec3 C = vP - N * .8; float r = .8; vec4 q = normalize(vec4(.3, .2, .5, .7 + vT.y)); float seed = vT.y * 9.;
  #endif
  N = normalize(vP - C); float nv = sat(dot(N, V)), F = .04 + .96 * pow(1. - nv, 5.);
  vec3 P = C + N * r, d = refract(-V, N, 1. / 1.52), tint = texture(tLut, vec2((vT.x + 200.5) / 256., .875)).rgb;
  float L = -2. * dot(d, N) * r; vec3 E = P + d * L, Ne = normalize(E - C), o = refract(d, -Ne, 1.52); if (dot(o, o) < .01) o = reflect(d, -Ne);
  // 芯の渦: 軸のまわりにねじれた 3 枚の羽根と、その付け根の芯。光線との交点を手前から順に求める
  vec3 a = qrot(q, P - C) / r, b = qrot(q, d), sl = qrot(q, uSunDir), in_ = vec3(0.); float T = 1.;
  vec3 sunC = uDay * uSunK > .001 ? uSunL * (uDay * uSunK * window(C) * roughShadow(C)) : vec3(0.);
  vec3 lit = (probe(C, vec3(0., 1., 0.)).rgb * .9 + probe(C, V).rgb * .5) * uDay + uLamp.rgb * probe(C, V).a * uLamp.w, pale = mix(tint, vec3(.93, .91, .86), .82);
  float qa = dot(b.xz, b.xz), qb = dot(a.xz, b.xz), qc = qb * qb - qa * (dot(a.xz, a.xz) - .0042), rod = qc > 0. ? (-qb - sqrt(qc)) / max(qa, 1e-4) : 9., st = min(L / r, rod) / float(STEPS), g0 = vane(a, seed);
  for (int i = 1; i <= STEPS; i++) {
    float t1 = float(i) * st, g1 = vane(a + b * t1, seed);
    if (g0 * g1 < 0.) {
      float lo = t1 - st, hi = t1, gl = g0; for (int j = 0; j < 5; j++) { float m = .5 * (lo + hi), gm = vane(a + b * m, seed); if (gl * gm < 0.) hi = m; else { lo = m; gl = gm; } }
      vec3 x = a + b * (.5 * (lo + hi)); float rr = length(x.xz), an = atan(x.z, x.x) + x.y * 1.9 + seed;
      if (cos(3. * an) > 0.) {
        float edge = .47 - .5 * x.y * x.y, k = (1. - smoothstep(edge - .05, edge, rr)) * .94, grain = sn1(vec3(rr * 26., x.y * 1.6 + an, seed * 7.));
        vec3 n = normalize(vec3(-x.z, 1.9 * rr * rr, x.x) + 1e-4), c = mix(tint, pale, smoothstep(edge - .17, edge - .1, rr) * .85) * (.72 + .5 * grain);
        in_ += T * k * c * (lit + sunC * (.18 + .75 * abs(dot(n, sl)))); T *= 1. - k;
      }
    }
    g0 = g1;
  }
  if (rod < L / r) { vec3 x = a + b * rod; float k = 1. - smoothstep(.86, .93, abs(x.y)); in_ += T * k * tint * (lit + sunC * (.18 + .75 * sat(dot(vec3(x.x, 0., x.z) / .065, sl)))); T *= 1. - k; }
  vec3 absorb = exp(-(1. - tint) * vec3(.10) * L / r);
  col = in_ + T * behind(E, o, sunC) * absorb * (1. - F) * .96 + env(P, reflect(-V, N), .02) * uDay * F;
  float n1 = hash12(floor(a.xy * 40.)); col += sunC * spec(N, V, uSunDir, vec3(.04), .06, .01);
  vec3 tl = uLampPos - C; col += uLamp.rgb * uLamp.w * LAMPI / dot(tl, tl) * spec(N, V, normalize(tl), vec3(.04), .06, .06);
  if (broken(col)) discard;
  #ifdef LITE
  outColor = vec4(min(col, vec3(30.)), max(vP.y, 0.));
  #else
  outColor = vec4(min(col, vec3(48.)), gl_FragCoord.w);
  #endif
}`;

/** 窓の外の空 */
export const SKY_FRAG = HEAD + /* glsl */ `
in vec3 vP; centroid in vec3 vN; in vec3 vO; in vec2 vLm; in float vClip; layout(location = 0) out vec4 outColor; uniform vec3 uSky; uniform float uDay;
void main() { float y = sat((vP.y + 20.) / 220.); outColor = vec4(uSky * uDay * mix(vec3(.62, .66, .55), vec3(1.05), smoothstep(.1, .55, y)), 1.); }`;
