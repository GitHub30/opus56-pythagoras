// 画面の上での操作: 1 本指で回す、2 本指で寄る・ずらす、軽く触れる、2 度触れる
// 間隔は、処理が混んでいても狂わないように、触れた時刻(timeStamp)で測る
/** off(): 触って遊んでいるあいだなど、指の動きを受け取らないとき */
export function bindGestures(el, player, { tap, double, moved, off = () => false }) {
  const P = new Map(); let far = 0, t0 = 0, last = null, single = 0, many = false;
  const two = () => { const [a, b] = [...P.values()]; return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, d: Math.hypot(a.x - b.x, a.y - b.y) || 1 }; };
  el.addEventListener('pointerdown', (e) => { if (off()) return; el.setPointerCapture?.(e.pointerId); P.set(e.pointerId, { x: e.clientX, y: e.clientY, b: e.button }); if (P.size === 1) { far = 0; many = false; t0 = e.timeStamp; } else many = true; });
  el.addEventListener('pointermove', (e) => {
    const p = P.get(e.pointerId); if (!p) return; const dx = e.clientX - p.x, dy = e.clientY - p.y;
    if (P.size === 1) { far += Math.hypot(dx, dy); if (far < 7) return; p.x = e.clientX; p.y = e.clientY; p.b === 2 || e.shiftKey ? player.pan(dx, dy) : player.orbit(dx, dy); }
    else if (P.size === 2) { const a = two(); p.x = e.clientX; p.y = e.clientY; const b = two(); player.zoom(a.d / b.d); player.pan(b.x - a.x, b.y - a.y); }
    moved();
  });
  const up = (e) => {
    if (!P.delete(e.pointerId) || P.size || off()) return; if (many || far >= 7 || e.type !== 'pointerup' || e.timeStamp - t0 > 450) return; const now = e.timeStamp, x = e.clientX, y = e.clientY;
    if (last && now - last.t < 330 && Math.hypot(x - last.x, y - last.y) < 34) { clearTimeout(single); last = null; double(x, y); return; }
    last = { t: now, x, y }; clearTimeout(single); single = setTimeout(() => tap(x, y), 240);
  };
  el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up); el.addEventListener('contextmenu', (e) => e.preventDefault());
  el.addEventListener('wheel', (e) => { e.preventDefault(); player.zoom(Math.exp(Math.max(-90, Math.min(90, e.deltaY)) * (e.ctrlKey ? 0.009 : 0.0014))); moved(); }, { passive: false });
}
