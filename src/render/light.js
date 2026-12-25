// 光の条件。焼き込み(Blender)と実時間の描画(WebGL)で同じ値を使う
import { ROOM } from '../machine/dress.js';

const n = (v) => { const l = Math.hypot(...v); return v.map((x) => x / l); };
/** 太陽の方向(原点から太陽へ)。朝の低い光が左奥の窓から差し込む */
export const SUN = n([-0.86, 0.46, -0.22]);
/** 太陽の放射照度 / π */
export const SUN_L = [6.6, 5.2, 3.55];
/** 窓の外の空の輝度 */
export const SKY_L = [8.2, 9.6, 11.0];
/** 電球の光: 色温度 2700K の色 × 強さ(cm² あたり) */
export const LAMP_C = [1.0, 0.56, 0.22];
export const LAMP_I = 150;
export const WINDOW = { x: ROOM.x0 - 4, z0: ROOM.win.z0 + 5, z1: ROOM.win.z1 - 5, y0: ROOM.win.y0 + 5, y1: ROOM.win.y1 - 5, mz: [1 / 3, 2 / 3].map((k) => ROOM.win.z0 + (ROOM.win.z1 - ROOM.win.z0) * k), my: ROOM.win.y0 + (ROOM.win.y1 - ROOM.win.y0) * 0.62, hz: 1.8, hy: 1.6 };
/** 光を測る格子(動くものを照らすための「場所ごとの明るさ」) */
export const PROBES = { min: [-122, 1.0, -46], size: [42, 12, 17], step: [244 / 41, 5.2, 92 / 16] };
/** 展開図の大きさ */
export const ATLAS = { width: 4096, height: 2048, fit: 0.905 };
/** 机の天板に落ちる太陽の影だけの、細かい地図(1cm あたり 24 点) */
export const DESKMAP = { width: 5568, height: 1968, w: 232, d: 82 };
