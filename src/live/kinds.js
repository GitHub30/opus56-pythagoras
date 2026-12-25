// 落とせる球の種類と、裏方(Worker)から画面へ渡す数の並び。画面側は、物理の計算を読み込まずにこれだけを使う

/**
 * e: 平らな面での反発  thin: 針金や皿など、たわんで勢いを吸う物に当たったときの反発(書いていなければ相手まかせ)
 * ピンポン玉だけは中が空洞で、殻の質量だけを持つ(2.7g、直径 40mm は実物と同じ)
 */
export const KINDS = [
  { id: 'steel', r: 0.8, density: 7.85, mu: 0.3, e: 0.72, crr: 0.004, sound: 'steel', eddy: 0.4, conduct: true },
  { id: 'glass', r: 0.8, density: 2.5, mu: 0.25, e: 0.8, crr: 0.005, sound: 'glass' },
  { id: 'wood', r: 1.15, density: 0.65, mu: 0.4, e: 0.55, crr: 0.008, sound: 'ball' },
  { id: 'rubber', r: 1.35, density: 1.05, mu: 0.9, e: 0.86, eMax: true, thin: 0.6, crr: 0.014, sound: 'rubber' },
  { id: 'pong', r: 2.0, mass: 2.7, k: 2 / 3, mu: 0.3, e: 0.88, eMax: true, thin: 0.6, crr: 0.006, sound: 'pong' },
];
export const MAX = 24; // 同時に置ける球の数。超えたら古いものから片づける
export const HEAD = 32, STRIDE = 7, BALL = 11; // 先頭のあれこれ、装置の 1 個ぶん(位置・向き)、足した球の 1 個ぶん(位置・向き・半径・種類・下の台の高さ・通し番号)
/** 先頭の並び */
export const AT = { tau: 0, touched: 1, moving: 2, lampT: 3, scroll: 4, scrollV: 5, lit: 6, litFor: 7, resting: 8, load: 9, count: 10, started: 11, rail: 12, wood: 13, funnel: 14, hollow: 15, aim: 16, aimP: 17, aimN: 20, hand: 23, handP: 24, handR: 27, lead: 28, leading: 29, frozen: 31 }; // hand: 1 つまんでいる 2 新しい球を持っている  frozen: 時を止めていて、絵も変わらない
