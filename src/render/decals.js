// 部屋に飾る絵と、巻物の題字。すべてこの装置のために計算で描いた、もとの作品。
//   壁の設計図 … 実際の部品表を正面と真上から投影した線画
//   画帳       … 鉛筆の下描き(放物線、螺旋、倒れていくドミノ)
//   額 1・2    … 振り子の周期をずらした波と、減衰する二重振り子の軌跡(ハーモノグラフ)
import * as THREE from 'three';
import { rng } from '../machine/vec.js';

const S = 2048;
export const TITLE = 'ころん、ことん。';
export const TITLE_FONT = '"Koton Title", "Yu Mincho", "Hiragino Mincho ProN", "Noto Serif CJK JP", serif';

export function decalAtlas(world, font = TITLE_FONT) {
  const c = document.createElement('canvas'); c.width = c.height = S; const g = c.getContext('2d');
  blueprint(g, 0, S / 2, S, S / 2, world, font); sketch(g, 0, S / 2 - 715, 1024, 715, world); print1(g, 1024, 0, 512, 1024); print2(g, 1536, S / 4, 512, 512);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.anisotropy = 8; return t;
}
export function titleTexture(font = TITLE_FONT) {
  const W = 1024, H = 1804, c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d'), r = rng(31);
  g.fillStyle = '#e9dfc8'; g.fillRect(0, 0, W, H);
  // 漉き込まれた繊維
  for (let i = 0; i < 900; i++) { const x = r() * W, y = r() * H, a = r() * 6.28, l = 14 + r() * 60; g.strokeStyle = r() < 0.6 ? 'rgba(255,250,236,.35)' : 'rgba(150,124,84,.10)'; g.lineWidth = 0.6 + r() * 1.4; g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + Math.cos(a) * l * 0.5 + (r() - 0.5) * 20, y + Math.sin(a) * l * 0.5 + (r() - 0.5) * 20, x + Math.cos(a) * l, y + Math.sin(a) * l); g.stroke(); }
  // 上下の裂地と細い筋
  for (const [y, h] of [[0, 120], [H - 190, 190]]) { g.fillStyle = '#23405a'; g.fillRect(0, y, W, h); g.strokeStyle = 'rgba(222,196,140,.30)'; g.lineWidth = 2; for (let x = -h; x < W + h; x += 26) { g.beginPath(); g.moveTo(x, y); g.lineTo(x + h, y + h); g.moveTo(x + h, y); g.lineTo(x, y + h); g.stroke(); } }
  g.fillStyle = '#b98a3e'; g.fillRect(0, 120, W, 9); g.fillRect(0, H - 199, W, 9);
  // 題字(縦書き 2 行)
  g.fillStyle = '#17120e'; g.textAlign = 'center'; g.textBaseline = 'middle';
  const col = (text, x, y, size) => { g.font = `${size}px ${font}`; [...text].forEach((ch, i) => { const p = '、。'.includes(ch); g.fillText(ch, x + (p ? size * 0.6 : 0), y + i * size * 1.03 - (p ? size * 0.56 : 0)); }); };
  col('ころん、', 716, 372, 330); col('ことん。', 316, 590, 330);
  // 朱の印: 球とドミノ
  g.fillStyle = '#b3301f'; const sx = 150, sy = 1420, q = 128; g.beginPath(); g.roundRect(sx - q / 2, sy - q / 2, q, q, 14); g.fill();
  g.fillStyle = '#e9dfc8'; g.beginPath(); g.arc(sx - 24, sy + 20, 24, 0, 7); g.fill(); g.save(); g.translate(sx + 28, sy + 4); g.rotate(-0.32); g.fillRect(-9, -42, 18, 80); g.restore();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.anisotropy = 8; return t;
}

const rotv = (q, v) => { const [x, y, z, w] = q, tx = 2 * (y * v[2] - z * v[1]), ty = 2 * (z * v[0] - x * v[2]), tz = 2 * (x * v[1] - y * v[0]); return [v[0] + w * tx + y * tz - z * ty, v[1] + w * ty + z * tx - x * tz, v[2] + w * tz + x * ty - y * tx]; };
function hull(p) { p.sort((a, b) => a[0] - b[0] || a[1] - b[1]); const f = (L) => { const o = []; for (const q of L) { while (o.length > 1 && (o[o.length - 1][0] - o[o.length - 2][0]) * (q[1] - o[o.length - 2][1]) - (o[o.length - 1][1] - o[o.length - 2][1]) * (q[0] - o[o.length - 2][0]) <= 0) o.pop(); o.push(q); } o.pop(); return o; }; return f(p).concat(f([...p].reverse())); }

/** 部品表を、決めた向きの平面へ投影して輪郭だけ描く */
function project(g, world, ax, ay, X, Y, k) {
  const body = new Map(world.bodies.map((b) => [b.id, b])), put = (p) => [X(p[ax]), Y(p[ay])];
  for (const v of world.visuals) {
    if (v.room || v.kind === 'bulb' || /^~/.test(v.body ?? '')) continue;
    const b = v.body ? body.get(v.body) : null, q1 = v.rot ?? [0, 0, 0, 1], at = (l) => { const p = rotv(q1, l), a = v.pos ?? [0, 0, 0]; let w = [p[0] + a[0], p[1] + a[1], p[2] + a[2]]; if (b) { const t = rotv(b.rot ?? [0, 0, 0, 1], w); w = [t[0] + b.pos[0], t[1] + b.pos[1], t[2] + b.pos[2]]; } return w; };
    g.beginPath(); let P = null;
    if (v.kind === 'box') { const [a, e, c] = v.size; P = []; for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1]) P.push(put(at([(x * a) / 2, (y * e) / 2, (z * c) / 2]))); P = hull(P); }
    else if (v.kind === 'ball') { const c = put(at([0, 0, 0])); g.arc(c[0], c[1], v.r * k, 0, 7); }
    else if (v.kind === 'cyl') { P = []; for (let i = 0; i < 12; i++) for (const s of [-1, 1]) P.push(put(at([v.r * Math.cos(i * 0.5236), (s * v.h) / 2, v.r * Math.sin(i * 0.5236)]))); P = hull(P); }
    else if (v.kind === 'tube') { for (let i = 0; i < v.pts.length; i += 3) { const p = put(at([v.pts[i], v.pts[i + 1], v.pts[i + 2]])); i ? g.lineTo(...p) : g.moveTo(...p); } }
    else if (v.profile) { for (const s of [-1, 1]) for (let i = 0; i < v.profile.length; i += 2) { const p = put(at([s * v.profile[i], v.profile[i + 1], 0])); i ? g.lineTo(...p) : g.moveTo(...p); } }
    else if (v.pts) { P = []; for (let i = 0; i < v.pts.length; i += 2) for (const s of [-1, 1]) P.push(put(at([v.pts[i], v.pts[i + 1], (s * v.depth) / 2]))); P = hull(P); }
    if (P) { P.forEach((p, i) => (i ? g.lineTo(...p) : g.moveTo(...p))); g.closePath(); }
    g.stroke();
  }
}

function blueprint(g, x0, y0, W, H, world, font) {
  g.save(); g.beginPath(); g.rect(x0, y0, W, H); g.clip(); const r = rng(5);
  const bg = g.createRadialGradient(x0 + W * 0.45, y0 + H * 0.4, 50, x0 + W / 2, y0 + H / 2, W * 0.62); bg.addColorStop(0, '#2b5f93'); bg.addColorStop(1, '#1b426d'); g.fillStyle = bg; g.fillRect(x0, y0, W, H);
  for (let i = 0; i < 3200; i++) { g.fillStyle = `rgba(255,255,255,${r() * 0.03})`; g.fillRect(x0 + r() * W, y0 + r() * H, 1 + r() * 26, 1 + r() * 2); }
  g.lineCap = g.lineJoin = 'round'; const k = 6.5, cx = x0 + W / 2 - 60, line = (a, b, c, d) => { g.beginPath(); g.moveTo(a, b); g.lineTo(c, d); g.stroke(); };
  g.strokeStyle = 'rgba(214,232,248,.13)'; g.lineWidth = 1; for (let i = 0; i <= 40; i++) line(x0 + 60 + i * 48, y0 + 40, x0 + 60 + i * 48, y0 + H - 40); for (let i = 0; i <= 19; i++) line(x0 + 40, y0 + 56 + i * 48, x0 + W - 40, y0 + 56 + i * 48);
  g.strokeStyle = 'rgba(228,240,250,.85)'; g.lineWidth = 3; g.strokeRect(x0 + 40, y0 + 40, W - 80, H - 80); g.lineWidth = 1; g.strokeRect(x0 + 50, y0 + 50, W - 100, H - 100);
  g.strokeStyle = 'rgba(232,243,252,.72)'; g.lineWidth = 1.15; const base = y0 + 410, plan = y0 + 712;
  project(g, world, 0, 1, (x) => cx + x * k, (y) => base - y * k, k); project(g, world, 0, 2, (x) => cx + x * k, (z) => plan + z * k, k);
  // 寸法線と中心線
  g.lineWidth = 1.2; const dim = (x1, x2, y) => { line(x1, y, x2, y); for (const [x, s] of [[x1, 1], [x2, -1]]) { line(x, y - 9, x, y + 9); g.beginPath(); g.moveTo(x, y); g.lineTo(x + s * 14, y - 4); g.lineTo(x + s * 14, y + 4); g.closePath(); g.fill(); } };
  g.fillStyle = 'rgba(232,243,252,.85)'; dim(cx - 116 * k, cx + 116 * k, base + 28 + 3.6 * k); g.setLineDash([22, 6, 4, 6]); line(cx - 830, plan, cx + 830, plan); line(cx, y0 + 70, cx, y0 + H - 70); g.setLineDash([]);
  // 表題欄
  const tx = x0 + W - 330, ty = y0 + H - 210; g.fillStyle = 'rgba(27,66,109,.92)'; g.fillRect(tx, ty, 270, 150); g.strokeRect(tx, ty, 270, 150); for (const f of [0.4, 0.62, 0.81]) line(tx, ty + 150 * f, tx + 270, ty + 150 * f); line(tx + 120, ty + 60, tx + 120, ty + 150);
  g.fillStyle = 'rgba(236,245,252,.95)'; g.font = `34px ${font}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(TITLE, tx + 140, ty + 31);
  g.restore();
}

/** 鉛筆の線。少しずつ揺らし、二度書きする */
function pencil(g, r, pts, w = 1.6, a = 0.5) {
  for (let k = 0; k < 2; k++) { g.strokeStyle = `rgba(58,52,48,${a * (0.7 + 0.3 * r())})`; g.lineWidth = w * (0.7 + 0.5 * r()); g.beginPath(); let jx = 0, jy = 0; pts.forEach(([x, y], i) => { jx = jx * 0.8 + (r() - 0.5) * 0.9; jy = jy * 0.8 + (r() - 0.5) * 0.9; i ? g.lineTo(x + jx, y + jy) : g.moveTo(x + jx, y + jy); }); g.stroke(); }
}
const curve = (n, f) => Array.from({ length: n + 1 }, (_, i) => f(i / n));
function sketch(g, x0, y0, W, H) {
  const r = rng(11); g.save(); g.beginPath(); g.rect(x0, y0, W, H); g.clip(); g.fillStyle = '#efe6d2'; g.fillRect(x0, y0, W, H); g.lineCap = g.lineJoin = 'round';
  for (let i = 0; i < 900; i++) { g.fillStyle = `rgba(120,96,60,${r() * 0.05})`; g.fillRect(x0 + r() * W, y0 + r() * H, 1 + r() * 3, 1 + r() * 3); }
  const at = (x, y) => [x0 + x, y0 + y], L = (a, b, c, d, w, al) => pencil(g, r, curve(24, (t) => at(a + (c - a) * t, b + (d - b) * t)), w, al);
  // 螺旋のレールと宙返り
  pencil(g, r, curve(260, (t) => at(170 + Math.cos(t * 19) * 78, 110 + t * 210 + Math.sin(t * 19) * 20)), 1.8, 0.6); L(170, 60, 170, 390, 2.2, 0.5); L(180, 60, 180, 390, 1.4, 0.35);
  pencil(g, r, curve(160, (t) => { const u = t * 8.4; return t < 0.25 ? at(250 + t * 520, 330 + t * 120) : t < 0.8 ? at(410 + Math.sin((t - 0.25) * 11.42) * 62 + (t - 0.25) * 60, 300 + Math.cos((t - 0.25) * 11.42) * 62) : at(443 + (t - 0.8) * 640, 362 - (t - 0.8) * 60 + u * 0); }), 2, 0.6);
  // 放物線と、等しい時間ごとの球
  const par = (t) => at(610 + t * 330, 330 - 4 * 210 * t * (1 - t) * 1.05 + t * 26); pencil(g, r, curve(60, par), 1.6, 0.5); for (let i = 0; i <= 10; i++) { const [x, y] = par(i / 10); g.fillStyle = 'rgba(170,60,40,.55)'; g.beginPath(); g.arc(x, y, 7, 0, 7); g.fill(); pencil(g, r, curve(20, (t) => [x + 7 * Math.cos(t * 6.4), y + 7 * Math.sin(t * 6.4)]), 1, 0.5); }
  L(590, 345, 960, 345, 1.4, 0.4); L(610, 90, 610, 350, 1.2, 0.35);
  // 倒れていくドミノ
  for (let i = 0; i < 15; i++) { const a = Math.max(0, 1.22 - i * 0.17), x = 90 + i * 34, y = 620, c = Math.cos(a), s = Math.sin(a), q = (u, v) => at(x + u * c + v * s, y + u * s - v * c); pencil(g, r, [[0, 0], [9, 0], [9, 82], [0, 82], [0, 0]].flatMap((p, j, A) => (j ? curve(8, (t) => q(A[j - 1][0] + (p[0] - A[j - 1][0]) * t, A[j - 1][1] + (p[1] - A[j - 1][1]) * t)) : [])), 1.4, 0.55); }
  L(60, 622, 640, 622, 1.8, 0.5);
  // 漏斗の断面と軌道
  pencil(g, r, curve(60, (t) => { const p = 16 + 120 * t; return at(810 + p, 470 + 1900 / p); }), 1.8, 0.6); pencil(g, r, curve(60, (t) => { const p = 16 + 120 * t; return at(810 - p, 470 + 1900 / p); }), 1.8, 0.6); for (let i = 0; i < 5; i++) { const p = 132 - i * 24, y = 470 + 1900 / p; pencil(g, r, curve(60, (t) => at(810 + p * Math.cos(t * 6.3), y + p * 0.16 * Math.sin(t * 6.3))), 1.1, 0.4); }
  // 走り書き(文字ではなく、線と記号)
  for (let k = 0; k < 9; k++) { const x = 300 + (k % 3) * 24, y = 60 + k * 17, n = 40 + r() * 90; pencil(g, r, curve(40, (t) => at(x + t * n, y + Math.sin(t * n * 0.55) * 3.2 * (0.5 + r() * 0.5))), 1.1, 0.4); }
  const sh = g.createLinearGradient(x0, 0, x0 + W, 0); sh.addColorStop(0, 'rgba(90,70,40,.22)'); sh.addColorStop(0.06, 'rgba(90,70,40,0)'); g.fillStyle = sh; g.fillRect(x0, y0, W, H); g.restore();
}

function paper(g, r, x0, y0, W, H, color) { g.fillStyle = color; g.fillRect(x0, y0, W, H); for (let i = 0; i < 1400; i++) { g.fillStyle = r() < 0.5 ? `rgba(255,255,255,${r() * 0.07})` : `rgba(80,60,30,${r() * 0.05})`; g.fillRect(x0 + r() * W, y0 + r() * H, 1 + r() * 4, 1 + r() * 2); } }
/** 長さの違う 15 本の振り子がつくる波 */
function print1(g, x0, y0, W, H) {
  const r = rng(21); g.save(); g.beginPath(); g.rect(x0, y0, W, H); g.clip(); paper(g, r, x0, y0, W, H, '#e8dcc2'); const pal = ['#a8391f', '#c9792a', '#d6a441', '#5f7d5a', '#23505b', '#1d2f4f'];
  for (let j = 0; j < 15; j++) { const y = y0 + H * (0.1 + j * 0.056); for (let i = 0; i < 9; i++) { const a = Math.cos((i / 9) * 2 * Math.PI * (0.55 + j * 0.062)) , x = x0 + W / 2 + a * W * 0.35; g.globalAlpha = 0.18 + 0.82 * (i / 8) ** 2; g.fillStyle = pal[Math.floor((j / 15) * pal.length)]; g.beginPath(); g.ellipse(x, y, W * 0.028, (W * 0.028 * 58 * 512) / (44 * 1024) * (1024 / 1024) * 1.52, 0, 0, 7); g.fill(); } }
  g.globalAlpha = 1; g.restore();
}
/** 減衰する 2 組の振り子の軌跡 */
function print2(g, x0, y0, W, H) {
  const r = rng(23); g.save(); g.beginPath(); g.rect(x0, y0, W, H); g.clip(); paper(g, r, x0, y0, W, H, '#ded3bb'); g.strokeStyle = 'rgba(28,46,74,.62)'; g.lineWidth = 0.9; g.beginPath();
  for (let i = 0; i < 9000; i++) { const t = i * 0.021, d = Math.exp(-t * 0.0125), x = x0 + W / 2 + W * 0.21 * d * (Math.sin(2.0 * t) + Math.sin(3.004 * t + 1.3)), y = y0 + H / 2 + H * 0.21 * d * (Math.sin(3.0 * t + 0.4) + Math.sin(2.003 * t + 2.1)); i ? g.lineTo(x, y) : g.moveTo(x, y); }
  g.stroke(); g.restore();
}
