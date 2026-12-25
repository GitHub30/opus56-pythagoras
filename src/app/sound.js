// 音。録音は一切使わず、記録された衝突の「場所・時刻・力積」から、物体の固有振動を足し合わせて鳴らす。
//
//   固有振動 … 物の形と材質で決まる、高さ f と減り方 τ の組。叩かれた物は、その全部が混ざった音で鳴る
//   接触時間 … 硬い物どうしほど一瞬しか触れず、短い接触ほど高い振動まで起こせる(だから硬い音は明るい)
//   転がる音 … 表面の細かなでこぼこに次々と当たる音。速いほど大きく、高くなる
import { MELODY, freq } from '../machine/stage8.js';
import { rng } from '../machine/vec.js';
import { SURFACES } from '../tape/recorder.js';
import { AT } from '../live/kinds.js';

/** 素材の組 → 固有振動。f: Hz  a: 強さ  t: 減衰時間(秒)  c: 接触時間(ミリ秒)  g: 音量  j: その音量になる力積  wet: 残響に送る量 */
const V = (f, a, t, c, g, j, o = {}) => ({ f, a, t, c, g, j, ...o });
const VOICES = {
  tock: V([1930, 2790, 3940, 5230, 7080, 240, 410], [1, 0.8, 0.55, 0.35, 0.2, 0.3, 0.25], [0.012, 0.01, 0.007, 0.006, 0.004, 0.03, 0.022], 0.12, 0.2, 90, { spread: 0.16, n: 6 }),
  clack: V([168, 246, 392, 640, 1010, 1720, 2680, 4100], [0.8, 0.9, 0.7, 0.55, 0.6, 0.7, 0.5, 0.25], [0.05, 0.045, 0.034, 0.024, 0.018, 0.013, 0.009, 0.006], 0.2, 0.17, 90, { spread: 0.12, n: 5 }),
  block: V([310, 540, 830, 1320, 2050, 3150], [0.9, 1, 0.8, 0.6, 0.4, 0.2], [0.05, 0.036, 0.028, 0.02, 0.013, 0.008], 0.3, 0.42, 1100, { spread: 0.05, n: 3 }),
  thud: V([72, 113, 184, 292, 470, 760], [1, 1, 0.8, 0.5, 0.25, 0.12], [0.13, 0.1, 0.075, 0.05, 0.034, 0.02], 1.6, 0.8, 6000, { n: 2 }),
  knock: V([128, 266, 492, 845, 1430, 2300], [0.9, 1, 0.8, 0.55, 0.35, 0.16], [0.09, 0.07, 0.048, 0.03, 0.02, 0.012], 0.6, 0.7, 6500, { n: 2 }),
  wood: V([210, 385, 660, 1130, 1950, 3050], [0.7, 1, 0.8, 0.6, 0.35, 0.18], [0.06, 0.05, 0.034, 0.022, 0.014, 0.009], 0.3, 0.3, 700, { spread: 0.08, n: 3 }),
  cup: V([262, 437, 790, 1270, 2120], [1, 0.9, 0.6, 0.35, 0.2], [0.075, 0.06, 0.04, 0.026, 0.015], 0.5, 0.5, 520, { n: 2 }),
  soft: V([96, 158, 270, 450], [1, 0.8, 0.5, 0.25], [0.07, 0.05, 0.035, 0.02], 3.5, 0.3, 600, { n: 2 }),
  glass: V([4310, 6140, 8230, 10450, 1180], [1, 0.8, 0.5, 0.3, 0.25], [0.009, 0.007, 0.005, 0.004, 0.012], 0.05, 0.22, 200, { spread: 0.1, n: 5 }),
  glassWood: V([720, 1260, 2330, 3720, 5600], [0.8, 1, 0.75, 0.5, 0.3], [0.026, 0.02, 0.014, 0.009, 0.006], 0.12, 0.22, 330, { spread: 0.1, n: 5 }),
  funnel: V([412, 908, 1583, 2446, 3490, 4710], [0.8, 1, 0.8, 0.6, 0.35, 0.2], [0.62, 0.5, 0.34, 0.24, 0.15, 0.1], 0.12, 0.16, 230, { n: 3, spread: 0.03, wet: 0.5 }),
  tin: V([884, 1432, 2215, 3124, 4356, 5910], [0.7, 1, 0.9, 0.7, 0.45, 0.25], [0.13, 0.12, 0.09, 0.07, 0.045, 0.03], 0.08, 0.2, 260, { n: 4, spread: 0.05, wet: 0.35 }),
  clunk: V([236, 392, 884, 1432, 2215, 3124], [1, 0.9, 0.7, 0.6, 0.4, 0.2], [0.07, 0.06, 0.13, 0.12, 0.09, 0.05], 0.4, 0.3, 380),
  rail: V([1348, 2482, 3910, 5620, 7710], [0.8, 1, 0.8, 0.55, 0.3], [0.32, 0.24, 0.16, 0.1, 0.06], 0.07, 0.16, 900, { n: 4, spread: 0.06, wet: 0.4 }),
  gong: V([261.6, 398, 523.6, 644, 765, 899, 1066, 1284, 1467, 1815, 2310, 2920], [1, 0.75, 0.85, 0.6, 0.6, 0.5, 0.42, 0.34, 0.28, 0.2, 0.13, 0.08], [3.4, 2.6, 2.5, 1.9, 1.7, 1.4, 1.1, 0.85, 0.7, 0.5, 0.34, 0.22], 0.5, 0.36, 2200, { wet: 0.5, beat: 0.8 }),
  bell: V([784, 1568, 1868, 2352, 3136, 4076, 4704, 6430], [0.45, 1, 0.55, 0.4, 0.6, 0.3, 0.22, 0.12], [1.9, 2.2, 1.3, 0.9, 1.1, 0.6, 0.42, 0.24], 0.09, 0.28, 880, { wet: 0.5, beat: 1.3 }),
  strike: V([880, 1690, 2640, 4120, 190, 330], [1, 0.8, 0.5, 0.25, 0.6, 0.5], [0.022, 0.016, 0.011, 0.007, 0.06, 0.045], 0.15, 0.42, 340),
  click: V([3120, 5230, 7410, 9820, 430, 770], [1, 0.8, 0.5, 0.3, 0.16, 0.14], [0.013, 0.01, 0.007, 0.005, 0.07, 0.05], 0.05, 0.34, 1500, { n: 3, spread: 0.02 }),
  bowl: V([1255, 2772, 4520, 6710], [1, 0.65, 0.4, 0.2], [1.15, 0.7, 0.4, 0.2], 0.07, 0.3, 2000, { wet: 0.5, beat: 2.1 }),
  paper: V([310, 655, 1240], [0.7, 0.6, 0.3], [0.05, 0.035, 0.02], 1.2, 0.34, 900, { hiss: 0.8 }),
  pin: V([1905, 3320, 4790], [1, 0.7, 0.4], [0.03, 0.022, 0.014], 0.1, 0.14, 100),
  knob: V([720, 1480, 2350, 3700], [0.8, 1, 0.6, 0.3], [0.018, 0.014, 0.009, 0.006], 0.25, 0.26, 600, { spread: 0.08, n: 3 }), // 木の球
  dull: V([96, 172, 318, 560, 905], [0.8, 0.9, 0.75, 0.4, 0.18], [0.045, 0.038, 0.026, 0.015, 0.009], 1.6, 0.31, 1900, { spread: 0.06, n: 3 }), // ゴムの球
  pong: V([1160, 1980, 3350, 5200, 7600], [1, 0.7, 0.5, 0.35, 0.2], [0.0085, 0.007, 0.005, 0.0035, 0.002], 0.3, 0.36, 480, { spread: 0.05, n: 4 }), // 空洞の殻
  china: V([1480, 2630, 4120, 6050, 8200], [0.8, 1, 0.7, 0.5, 0.3], [0.13, 0.1, 0.07, 0.045, 0.03], 0.07, 0.2, 900, { n: 3, spread: 0.06, wet: 0.4 }), // 花びん・カップ・鉢
  pane: V([1120, 2090, 3370, 5120], [1, 0.8, 0.5, 0.3], [0.06, 0.045, 0.03, 0.018], 0.12, 0.2, 900, { n: 2, spread: 0.05, wet: 0.35 }), // 窓ガラス・電球
  floor: V([84, 142, 236, 410, 720, 1240], [1, 0.9, 0.7, 0.45, 0.3, 0.15], [0.09, 0.07, 0.05, 0.034, 0.022, 0.014], 0.7, 0.5, 5200, { n: 2 }), // 床板
  spark: V([6200, 9100], [0.3, 0.2], [0.002, 0.002], 0.03, 0.05, 100, { hiss: 1.2 }),
};
/** ぶつかった 2 つの素材(名前順)→ 音色 */
const PAIR = {
  'domino|domino': 'tock', 'desk|domino': 'clack', 'domino|wood': 'clack', 'block|desk': 'thud', 'block|domino': 'block', 'block|block': 'block', 'block|felt': 'thud', 'block|wood': 'knock', 'block|steel': 'strike',
  'wood|wood': 'knock', 'steel|wood': 'wood', 'rail|steel': 'rail', 'gong|steel': 'gong', 'cup|wood': 'cup', 'cup|felt': 'soft', 'felt|glass': 'soft', 'glass|glass': 'glass', 'glass|wood': 'glassWood', 'funnel|glass': 'funnel', 'glass|tin': 'tin',
  'tin|wood': 'clunk', 'desk|tin': 'clunk', 'steel|steel': 'click', 'bell|steel': 'bell', 'copper|steel': 'bowl', 'scroll|scroll': 'paper',
};

/** 足した球が触れた物 → その物の鳴り方。名前順の組(PAIR)に無いときに使う */
const STRUCK = {
  desk: 'wood', wood: 'wood', block: 'block', domino: 'tock', cup: 'cup', felt: 'soft', book: 'soft', rug: 'soft', wall: 'soft', floor: 'floor', ceramic: 'china', pane: 'pane', metal: 'pin', brass: 'pin', bell: 'bell', gong: 'gong', tin: 'tin', funnel: 'funnel', copper: 'bowl', rail: 'rail', steel: 'click', glass: 'glass', ball: 'knob', rubber: 'dull', pong: 'pong', scroll: 'paper',
};
/** 球そのものの鳴り方と、相手を鳴らす力。やわらかい球は長く触れているので、相手の高い振動を起こせない(low より上を削る) */
const OWN = { steel: { hit: 1 }, glass: { v: 'glass', own: 0.7, hit: 0.9 }, ball: { v: 'knob', own: 1, hit: 0.75, low: 5200 }, rubber: { v: 'dull', own: 1, hit: 0.5, low: 780 }, pong: { v: 'pong', own: 1, hit: 0.5, low: 4200 }, finger: { hit: 0.75, low: 2600 } };
/** ぶつかった出来事 → 鳴らす音の一覧 [{ v 音色, g 強さ, k 高さの倍率, wet 残響, low 削る高さ }] */
export function voicesOf(e) {
  const pair = [e.sa, e.sb].sort().join('|'), out = [], add = (v, j, o = {}) => { const d = VOICES[v], g = d.g * Math.min(1.7, (j / d.j) ** 0.72) * (o.hit ?? 1); if (g >= 0.012) out.push({ v, g, k: 1, wet: d.wet, ...o }); }, bar = e.na ?? e.nb ?? 0;
  if (pair === 'bar|steel') return [{ v: `bar${bar}`, g: 0.21, k: 1, wet: 0.45 }];
  if (PAIR[pair]) { const v = PAIR[pair], big = /^grow(\d)/.exec(e.a) ?? /^grow(\d)/.exec(e.b); add(v, e.j, { k: big && v === 'block' ? 1.5 / 1.2 ** +big[1] : 1 }); return out; }
  let [A, B] = [e.sa, e.sb]; if (!OWN[A] || (OWN[B] && A === 'steel')) [A, B] = [B, A]; const o = OWN[A]; if (!o) return out; // A: 当たりに行った球(か指)  B: 相手
  if (B === 'bar') out.push({ v: `bar${bar}`, g: 0.21 * o.hit * Math.min(1, (e.j / 900) ** 0.6), k: 1, wet: 0.45, low: o.low }); else if (STRUCK[B]) add(STRUCK[B], e.j, { hit: o.hit, low: o.low });
  if (o.v && !(B === A)) add(o.v, e.j, { hit: o.own }); return out;
}

const norm = (a, peak = 1) => { let m = 1e-9; for (const x of a) m = Math.max(m, Math.abs(x)); for (let i = 0; i < a.length; i++) a[i] *= peak / m; return a; };
/** 減衰する正弦波を足し合わせる。接触時間 c の半正弦の力で叩いたときの、各振動の起こりやすさも掛ける */
export function strikeWave(v, sr, k = 1, seed = 1) {
  const r = rng(seed), n = Math.ceil(sr * Math.min(5, Math.max(0.03, ...v.t) * 6.2)), out = new Float32Array(n), Tc = v.c / 1000;
  v.f.forEach((f0, i) => {
    const jit = 1 + (r() - 0.5) * 0.014, f = f0 * k * jit; if (f > sr * 0.45) return;
    const x = 2 * f * Tc, force = Math.abs(Math.abs(x - 1) < 1e-3 ? Math.PI / 4 : Math.cos((Math.PI * x) / 2) / (1 - x * x)), lines = v.beat ? [[f - v.beat / 2, 0.55], [f + v.beat / 2, 0.45]] : [[f, 1]]; // わずかなゆがみで 2 つに割れた振動が、うなりを生む
    for (const [ff, q] of lines) { // 漸化式 y[n] = 2ρcosω y[n-1] − ρ² y[n-2]
      const w = (2 * Math.PI * ff) / sr, rho = Math.exp(-1 / (v.t[i] * sr)), b = 2 * rho * Math.cos(w), c = rho * rho; let y1 = 0, y2 = -(v.a[i] * q * (force + 0.02) * Math.sin(w)) / rho;
      for (let s = 0; s < n; s++) { const y = b * y1 - c * y2; y2 = y1; y1 = y; out[s] += y; }
    }
  });
  norm(out, 1); if (v.hiss) { let lp = 0; for (let s = 0; s < n; s++) { lp += ((r() * 2 - 1) - lp) * 0.5; out[s] += lp * v.hiss * Math.exp(-s / (sr * 0.02)); } }
  const fade = Math.min(n, Math.round(sr * 0.004)); for (let s = 0; s < fade; s++) out[n - 1 - s] *= s / fade; // 終わりの段差をなくす
  return norm(out, 1);
}
/** 転がる音の素: 小さな衝突をでたらめな間隔で並べ、表面の響きを付ける。つなぎ目なしで繰り返せる */
export function rollWave(modes, sr, seconds, density, seed) {
  const r = rng(seed), n = Math.round(sr * seconds), dry = new Float32Array(n), out = new Float32Array(n);
  for (let i = 0; i < seconds * density; i++) dry[Math.floor(r() * n)] += (r() * 2 - 1) * (0.3 + r() ** 3 * 1.6);
  for (const [f, tau, a] of modes) { const w = (2 * Math.PI * f) / sr, rho = Math.exp(-1 / (tau * sr)), b = 2 * rho * Math.cos(w), c = rho * rho, g = a * Math.sin(w); let y1 = 0, y2 = 0; for (let p = 0; p < 2; p++) for (let s = 0; s < n; s++) { const y = b * y1 - c * y2 + g * dry[s]; y2 = y1; y1 = y; if (p) out[s] += y; } }
  return norm(out, 0.9);
}
/** 小さな部屋の響き: はじめの数回の跳ね返りと、高い音ほど早く消える尾 */
export function roomWave(sr) {
  const r = rng(77), n = Math.round(sr * 1.25), ch = [new Float32Array(n), new Float32Array(n)];
  for (const c of [0, 1]) {
    const o = ch[c]; let lo = 0, mid = 0;
    for (let s = Math.round(sr * 0.012); s < n; s++) { const t = s / sr, w = r() * 2 - 1; lo += (w - lo) * 0.08; mid += (w - mid) * 0.35; o[s] = 0.9 * lo * Math.exp(-t / 0.26) + 0.35 * (mid - lo) * Math.exp(-t / 0.19) + 0.12 * (w - mid) * Math.exp(-t / 0.09); }
    for (const [d, g] of [[0.0061, 0.5], [0.0093, -0.4], [0.0137, 0.34], [0.0182, -0.26], [0.0239, 0.22], [0.0313, 0.16]]) o[Math.round(sr * d * (c ? 1.07 : 0.96))] += g * 0.5;
  }
  return ch;
}

// 転がる音: 表面の響き(modes)は変わらず、速いほど細かなでこぼこに速く当たるので、高い音まで(lo → hi Hz)出てくる
const ROLL = {
  rail: { modes: [[610, 0.0032, 0.7], [1340, 0.0036, 0.9], [2470, 0.0028, 0.9], [3900, 0.0021, 0.7], [5610, 0.0015, 0.5]], density: 6200, g: 0.3, ref: 115, lo: 1100, hi: 8200, p: 1.1 },
  wood: { modes: [[190, 0.006, 0.8], [330, 0.005, 1], [620, 0.003, 0.7], [1150, 0.002, 0.4], [2100, 0.0014, 0.2]], density: 2600, g: 0.22, ref: 55, lo: 420, hi: 2900, p: 1.2 },
  funnel: { modes: [[412, 0.03, 0.4], [908, 0.024, 0.6], [1583, 0.014, 0.6], [2446, 0.007, 0.5], [3490, 0.004, 0.3]], density: 3200, g: 0.17, ref: 60, lo: 700, hi: 4600, p: 1.2 },
  hollow: { modes: [[820, 0.004, 0.8], [1650, 0.003, 1], [2900, 0.002, 0.7], [4700, 0.0014, 0.4]], density: 1500, g: 0.15, ref: 60, lo: 900, hi: 5200, p: 1.2 },
  paper: { modes: [[1800, 0.0016, 1], [3600, 0.001, 0.8], [900, 0.002, 0.4]], density: 9000, g: 0.34, ref: 120, lo: 1500, hi: 6500, p: 1 },
};

export class Sound {
  constructor(tape) { this.on = true; this.ctx = null; this.live = null; this.setTape(tape); }
  setTape(tape) {
    this.tape = tape;
    // 鳴らす出来事の一覧。はじめの 0.1 秒は、置いた物が落ち着くだけの微小な接触なので鳴らさない
    const list = [{ t: 1000, v: 'pin', g: 0.14, x: -105, z: -20 }];
    for (const e of tape.events) {
      if (e.t < 100) continue;
      if (e.type === 'circuit') { if (e.on) list.push({ t: e.t, v: 'spark', g: 0.035, x: e.x, z: e.z }); continue; }
      if (e.type !== 'hit') continue;
      if (e.sa === 'bar' || e.sb === 'bar' || PAIR[[e.sa, e.sb].sort().join('|')]) for (const o of voicesOf(e)) list.push({ t: e.t, x: e.x, z: e.z, ...o });
    }
    list.sort((a, b) => a.t - b.t);
    // 同じ瞬間の同じ音はまとめる(音の強さは二乗和で足す)
    this.list = []; for (const e of list) { const p = this.list.at(-1); if (p && p.v === e.v && e.t - p.t <= 3 && Math.abs(p.x - e.x) < 12) { p.g = Math.hypot(p.g, e.g); continue; } this.list.push(e); }
    // 転がる音: 面の種類ごとに、いちばん効く球の速さをまとめる
    const n = Math.max(...tape.rolls.map((r) => r.n)); this.every = tape.rolls[0].every; this.levels = {};
    const put = (key, ids, surfs) => { const a = (this.levels[key] = new Float32Array(n)); for (const r of tape.rolls) if (ids.test(r.id)) for (let i = 0; i < r.n; i++) if (surfs.includes(SURFACES[r.surf[i]])) a[i] = Math.hypot(a[i], (r.level[i] * 1.2) / ROLL[key].ref); };
    put('rail', /^ball/, ['rail', 'copper']); put('wood', /^(marble|ballB|red)/, ['wood', 'other', 'tin']); put('funnel', /^marble/, ['funnel']);
    const P = (this.levels.paper = new Float32Array(n)); for (let i = 1; i < n; i++) P[i] = Math.max(0, (tape.scalar('scroll', i * this.every) - tape.scalar('scroll', (i - 1) * this.every)) / (this.every / 1000)) / ROLL.paper.ref;
    for (const k in this.levels) { const a = this.levels[k]; for (let i = 1; i < n; i++) a[i] = Math.max(a[i], a[i - 1] * 0.8); } // 一瞬だけ離れた隙間で音が途切れないように
  }

  /** 波形をすべて計算しておく。1 音色ごとに pause() で画面に手番を返す。AudioContext はまだ要らない */
  async synth(sr = 48000, pause = async () => {}) {
    const buf = (...ch) => { const b = new AudioBuffer({ length: ch[0].length, numberOfChannels: ch.length, sampleRate: sr }); ch.forEach((x, i) => b.copyToChannel(x, i)); return b; };
    this.bufs = {};
    for (const [name, v] of Object.entries(VOICES)) { const n = v.n ?? 1; this.bufs[name] = Array.from({ length: n }, (_, i) => buf(strikeWave(v, sr, 1 + (n > 1 ? (i / (n - 1) - 0.5) * (v.spread ?? 0) : 0), 100 + i))); await pause(); }
    // 音板: 両端が自由な棒の固有振動の比 1 : 2.756 : 5.404 : 8.933。長い棒(低い音)ほど長く響く
    for (const [i, name] of MELODY.entries()) { const f = freq(name), q = 1500 / f; this.bufs[`bar${i}`] = [buf(strikeWave(V([1, 2.756, 5.404, 8.933].map((x) => x * f), [1, 0.34, 0.16, 0.06], [1.7 * q, 0.5 * q, 0.17 * q, 0.07 * q], 0.13, 1, 1), sr, 1, 300 + i))]; if (i % 4 === 3) await pause(); }
    this.loops = {}; for (const [i, [k, v]] of Object.entries(ROLL).entries()) { this.loops[k] = buf(rollWave(v.modes, sr, 2.3, v.density, 500 + i)); await pause(); }
  }
  /** 出口までの配線。ctx は AudioContext か OfflineAudioContext */
  connect(ctx) {
    this.ctx = ctx; this.master = ctx.createGain(); this.master.gain.value = this.on ? 1 : 0;
    const lim = ctx.createDynamicsCompressor(); lim.threshold.value = -9; lim.knee.value = 8; lim.ratio.value = 7; lim.attack.value = 0.002; lim.release.value = 0.16;
    const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 38; const out = ctx.createGain(); out.gain.value = 1.5;
    const ir = roomWave(ctx.sampleRate), room = new AudioBuffer({ length: ir[0].length, numberOfChannels: 2, sampleRate: ctx.sampleRate }); ir.forEach((x, i) => room.copyToChannel(x, i)); // 残響の波形だけは、出力と同じ標本化周波数でないと受けつけられない
    this.wet = ctx.createConvolver(); this.wet.normalize = true; this.wet.buffer = room; const wg = ctx.createGain(); wg.gain.value = 1.1;
    this.mix = ctx.createGain(); this.mix.connect(this.master); this.wet.connect(wg).connect(this.master); this.master.connect(hp).connect(out).connect(lim).connect(ctx.destination);
  }

  setOn(on) { this.on = on; if (this.master) this.master.gain.setTargetAtTime(on ? 1 : 0, this.ctx.currentTime, 0.03); }

  /** テープの時刻 t(ミリ秒)から、速さ rate で鳴らしはじめる。at はその瞬間の音声時計の時刻。pitch は音の高さの倍率(スロー再生では低くなる) */
  play(t, rate, { at = this.ctx.currentTime + 0.06, pitch = 1 } = {}) {
    this.stop(); if (!this.ctx) return; const L = this.#open(Object.keys(this.levels), at, pitch); Object.assign(L, { t0: t, at, rate, pitch, i: this.list.findIndex((e) => e.t >= t - 0.5), step: Math.max(0, Math.ceil(t / this.every)) }); if (L.i < 0) L.i = this.list.length;
  }
  /** 出口を作り、転がる音(kinds)を音量 0 で回しはじめる */
  #open(kinds, at, pitch) {
    const { ctx } = this, dry = ctx.createGain(), wet = ctx.createGain(); dry.connect(this.mix); wet.connect(this.wet); const L = (this.live = { dry, wet, rolls: {} });
    for (const k of kinds) { const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain(), p = ctx.createStereoPanner(); s.buffer = this.loops[k]; s.loop = true; f.type = 'lowpass'; f.Q.value = 0.3; f.frequency.value = ROLL[k].lo; g.gain.value = 0; s.connect(f).connect(g).connect(p); p.connect(dry); const w = ctx.createGain(); w.gain.value = 0.25; p.connect(w).connect(wet); s.playbackRate.value = pitch; s.start(at, 0.1); L.rolls[k] = { s, f, g, p }; }
    return L;
  }
  /** 1 つ鳴らす */
  #ring(L, e, i, at, pan, pitch) {
    const { ctx } = this, B = this.bufs[e.v], s = ctx.createBufferSource(), g = ctx.createGain(), p = ctx.createStereoPanner(), [lr, near] = pan(e.x, e.z); s.buffer = B[(Math.imul(i + 1, 2654435761) >>> 8) % B.length]; s.playbackRate.value = (e.k ?? 1) * pitch;
    g.gain.value = e.g * (0.55 + 0.45 * near); p.pan.value = lr * 0.75; if (e.low) { const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.Q.value = 0.4; f.frequency.value = e.low; s.connect(f).connect(g); } else s.connect(g); g.connect(p); p.connect(L.dry); const w = ctx.createGain(); w.gain.value = (e.wet ?? 0.22) * (1.3 - 0.5 * near); p.connect(w).connect(L.wet); s.start(at);
  }
  stop() {
    const L = this.live; if (!L) return; this.live = null; const now = this.ctx.currentTime;
    L.dry.gain.setTargetAtTime(0, now, 0.025); L.wet.gain.setTargetAtTime(0, now, 0.025); for (const k in L.rolls) L.rolls[k].s.stop(now + 0.2); setTimeout(() => { L.dry.disconnect(); L.wet.disconnect(); }, 400);
  }
  /** 少し先の出来事まで予約する。pan(x, z) は、いまのカメラから見た左右(-1〜1)と近さ(0〜1) */
  update(pan, ahead = 0.28) {
    const L = this.live; if (!L) return; const { ctx } = this, until = L.t0 + (ctx.currentTime + ahead - L.at) * 1000 * L.rate, when = (t) => L.at + (t - L.t0) / 1000 / L.rate;
    for (; L.i < this.list.length && this.list[L.i].t < until; L.i++) {
      const e = this.list[L.i]; this.#ring(L, e, L.i, Math.max(ctx.currentTime, when(e.t)), pan, L.pitch);
    }
    const N = this.levels.rail.length, hop = Math.max(1, Math.round(2 * L.rate)); // 20 ミリ秒ごとに、転がる音の大きさと高さを動かす
    for (; L.step < N && L.step * this.every < until; L.step += hop) for (const k in L.rolls) { const v = this.levels[k][L.step], r = L.rolls[k], w = Math.max(ctx.currentTime, when(L.step * this.every)); const q = ROLL[k]; r.g.gain.setTargetAtTime(q.g * Math.min(1.5, v ** q.p), w, 0.014); r.f.frequency.setTargetAtTime(q.lo + (q.hi - q.lo) * Math.min(1.2, v), w, 0.03); }
    if (L.step >= N && !L.done) { L.done = true; for (const k in L.rolls) L.rolls[k].g.gain.setTargetAtTime(0, Math.max(ctx.currentTime, when(N * this.every)), 0.05); }
  }

  // ------------------------------------------------------------ 触って遊ぶとき: 起きた瞬間に鳴らす
  begin(rate) { this.stop(); if (!this.ctx) return; const L = this.#open(Object.keys(ROLL), this.ctx.currentTime, 1); L.now = true; L.n = 0; L.ring = new Map(); L.scroll = 0; this.setRate(rate); }
  setRate(rate) { const L = this.live; if (!L?.now) return; L.pitch = Math.max(0.35, Math.min(1, rate)); for (const k in L.rolls) L.rolls[k].s.playbackRate.setTargetAtTime(L.pitch, this.ctx.currentTime, 0.03); }
  /** 裏方から届いた出来事を鳴らす。e.at は、その回の計算の始まりから何ミリ秒めか */
  strike(events, rate, pan) {
    const L = this.live; if (!L?.now || !this.on) return; const { ctx } = this, now = ctx.currentTime, list = [];
    for (const e of events) {
      const at = Math.min(80, (e.at ?? 0) / Math.max(0.1, rate || 1)) / 1000; if (e.type === 'circuit') { if (e.on) list.push({ v: 'spark', g: 0.035, x: e.x, z: e.z, at }); continue; } if (e.type !== 'hit') continue;
      for (const o of voicesOf(e)) { const p = list.find((q) => q.v === o.v && Math.abs(q.at - at) < 0.004 && Math.abs(q.x - e.x) < 12); if (p) p.g = Math.hypot(p.g, o.g); else list.push({ ...o, x: e.x, z: e.z, at }); }
    }
    list.sort((a, b) => b.g - a.g); for (const e of list.slice(0, 26)) { const last = L.ring.get(e.v); if (last && now - last.t < 0.03 && e.g < last.g * 0.35) continue; L.ring.set(e.v, { t: now, g: e.g }); this.#ring(L, e, L.n++, now + 0.008 + e.at, pan, L.pitch); } // 大きな音の直後の、ごく小さな同じ音は聞こえない
  }
  /** 転がる音の大きさを、いまの速さに合わせる */
  roll(H, rate, pan) {
    const L = this.live; if (!L?.now) return; void pan; const now = this.ctx.currentTime, set = (k, sp) => { const q = ROLL[k], r = L.rolls[k], v = rate > 0 ? sp / q.ref : 0; if (v === r.v) return; r.v = v; r.g.gain.setTargetAtTime(q.g * Math.min(1.5, v ** q.p), now, v > 0 ? 0.02 : 0.035); r.f.frequency.setTargetAtTime(q.lo + (q.hi - q.lo) * Math.min(1.2, v), now, 0.03); };
    set('rail', H[AT.rail]); set('wood', H[AT.wood]); set('funnel', H[AT.funnel]); set('hollow', H[AT.hollow]); set('paper', Math.max(0, H[AT.scrollV]));
  }
}
