// 画面の部品: 再生バー、解説・重力・写真の板、終わりの一言
import { CHAPTERS, PLANETS, ABOUT, chapterAt } from './explain.js';
import { bindGestures } from './gestures.js';
import { Hand, FINGER } from './hand.js';
import { PRE } from './player.js';
import { AT, KINDS } from '../live/kinds.js';

const I = {
  play: '<path class="f" d="M7 4.6v14.8c0 .8.9 1.3 1.6.8l11-7.4a1 1 0 0 0 0-1.6l-11-7.4c-.7-.5-1.6 0-1.6.8z"/>', pause: '<path class="f" d="M6.5 4.5h3.6v15H6.5zM13.9 4.5h3.6v15h-3.6z"/>', again: '<path d="M4.5 12a7.5 7.5 0 1 0 2.4-5.5M4.6 3.8v4h4"/>',
  auto: '<path d="M3.5 7.5h10v9h-10zM13.5 10.6l6.8-3v8.8l-6.8-3"/>', free: '<path d="M12 3.5v17M3.5 12h17M9.6 5.9 12 3.5l2.4 2.4M9.6 18.1l2.4 2.4 2.4-2.4M5.9 9.6 3.5 12l2.4 2.4M18.1 9.6l2.4 2.4-2.4 2.4"/>',
  book: '<path d="M12 6.4C10 5 7 4.6 3.8 4.9v13.4c3.200-.3 6.200.1 8.200 1.500 2-1.400 5-1.800 8.200-1.500V4.900C17 4.600 14 5 12 6.400zM12 6.400v13.400"/>', star: '<circle cx="12" cy="12" r="5.6"/><path d="M6.700 14.200C3.700 16 2 17.700 2.400 18.500c.700 1.200 5.600-.600 11-3.900s9.200-6.900 8.500-8.100c-.500-.800-2.700-.400-5.700.800"/>',
  photo: '<path d="M4 7.500h3.600L9.300 5h5.400l1.700 2.500H20v11H4z"/><circle cx="12" cy="12.800" r="3.400"/>', on: '<path d="M4 9.500v5h3.200l4.300 3.700V5.800L7.200 9.500zM15 9.200a4 4 0 0 1 0 5.600M17.500 6.700a7.500 7.500 0 0 1 0 10.600"/>', off: '<path d="M4 9.500v5h3.200l4.300 3.700V5.800L7.200 9.500zM15.500 9.700l4.600 4.600M20.100 9.700l-4.600 4.600"/>',
  hand: '<path d="M9 13.200V5.100a1.600 1.600 0 0 1 3.200 0v5.500M12.200 10.600V9.400a1.500 1.500 0 0 1 3 0v1.700M15.200 11.100v-.700a1.500 1.500 0 0 1 3 0v1.500M18.200 12.100a1.400 1.400 0 0 1 2.800 0v3.400a5.500 5.500 0 0 1-5.500 5.500h-1.700a5.600 5.600 0 0 1-4.400-2.100L4.900 14.300a1.600 1.600 0 0 1 2.400-2.100L9 13.900"/>',
  stand: '<path d="M4.200 19.500v-13h3.400v13zM10.300 19.500v-13h3.400v13zM16.400 19.500v-13h3.400v13z"/>', whole: '<path d="M4 9V5h4M16 5h4v4M20 15v4h-4M8 19H4v-4M8.500 10.200h7v3.600h-7z"/>', back: '<path d="M9 5.500 4.200 10.300 9 15.100M4.700 10.300h9.800a4.900 4.900 0 0 1 0 9.800H11"/>',
  close: '<path d="M6 6l12 12M18 6 6 18"/>', prev: '<path d="M14.500 5.500 8 12l6.500 6.500"/>', next: '<path d="M9.500 5.500 16 12l-6.500 6.500"/>',
};
const unit = (v) => { const l = Math.hypot(...v) || 1; return v.map((x) => x / l); };
const svg = (k) => `<svg viewBox="0 0 24 24" aria-hidden="true">${I[k]}</svg>`, $ = (s, r = document) => r.querySelector(s);
const el = (tag, cls, html = '') => { const e = document.createElement(tag); if (cls) e.className = cls; e.innerHTML = html; return e; };
const TOOLS = ['ゆび', '鋼球', 'ガラス', '木', 'ゴム', 'ピンポン'], RATES = [1, 0.5, 0.25, 0]; // 触って遊ぶときの道具と速さ(0 は時を止める)
const SLOW = [[1, '1×'], [0.5, '½×'], [0.25, '¼×'], [0.1, '⅒×']], sec = (t) => `${(Math.max(0, t) / 1000).toFixed(1)}秒`;

export class UI {
  constructor(root, player, { loadTape }) {
    this.root = root; this.p = player; this.loadTape = loadTape; this.panel = null; this.chapter = -1; this.seen = -1; this.planet = PLANETS[2]; this.tuned = false; this.tick = 0; this.wake = 0;
    root.innerHTML = `
      <svg class="aim" aria-hidden="true"><path class="halo"/><path class="ring"/><path class="drop"/></svg>
      <div class="cap off"><b></b><span></span></div>
      <p class="hint off" role="status"></p>
      <button class="enter fade">${svg('hand')}さわって遊ぶ</button>
      <div class="end" hidden></div>
      <section class="sheet" hidden></section>
      <div class="bar fade">
        <div class="time" role="slider" tabindex="0" aria-label="再生位置" aria-valuemin="0" aria-valuemax="${(player.tape.ms / 1000).toFixed(1)}"><div class="track"><b></b>${CHAPTERS.map((c) => `<s style="left:${((c.t / player.tape.ms) * 100).toFixed(2)}%"></s>`).join('')}</div><i class="ball"></i><output></output></div>
        <div class="keys"><button data-k="play"></button><button data-k="slow" aria-label="再生の速さ"><span class="val">1×</span>速さ</button><button data-k="view"></button><button data-k="book" aria-expanded="false">${svg('book')}しくみ</button><button data-k="star" aria-expanded="false">${svg('star')}重力</button><button data-k="photo" aria-expanded="false">${svg('photo')}写真</button><button data-k="sound"></button></div>
      </div>
      <div class="deck" hidden>
        <div class="tools" role="radiogroup" aria-label="触れたときにすること">${TOOLS.map((n, i) => `<button role="radio" data-t="${i}">${i ? `<i style="--n:${i - 1}"></i>` : svg('hand')}${n}</button>`).join('')}</div>
        <div class="keys"><button data-d="go"></button><button data-d="reset">${svg('stand')}並べ直す</button><button data-d="slow" aria-label="時間の進む速さ"></button><button data-d="view"></button><button data-d="photo" aria-expanded="false">${svg('photo')}写真</button><button data-d="sound"></button><button data-d="back" aria-label="映像にもどる">${svg('back')}もどる</button></div>
      </div>`;
    this.cap = $('.cap', root); this.bar = $('.bar', root); this.time = $('.time', root); this.sheet = $('.sheet', root); this.endCard = $('.end', root); this.key = Object.fromEntries([...root.querySelectorAll('.keys button')].map((b) => [b.dataset.k, b]));
    const on = (k, f) => this.key[k].addEventListener('click', () => { f(); this.poke(); });
    on('play', () => { this.until = 0; this.endCard.hidden = true; player.toggle(); }); on('slow', () => { const i = SLOW.findIndex((x) => x[0] === player.slow); this.setSlow(SLOW[(i + 1) % SLOW.length][0]); });
    on('view', () => { if (player.free) player.release(); else player.takeOver(); }); on('book', () => this.open('book')); on('star', () => this.open('star')); on('photo', () => this.open('photo')); on('sound', () => player.sound.setOn(!player.sound.on));
    this.#bindTime(); this.#bindKeys(); this.#bindDeck();
    bindGestures(player.canvas, player, { off: () => !!player.live && !player.paused, tap: (x, y) => this.#tap(x, y), double: (x, y) => { const q = player.pick(x, y); if (q) { player.goTo(q); player.focusAt = null; } this.poke(); }, moved: () => this.poke() });
    addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse') this.poke(); }); addEventListener('resize', () => this.layout()); player.on(() => this.update()); player.ended = () => this.#ended(); this.layout();
  }
  show() { this.root.hidden = false; this.layout(); this.poke(); }
  poke() { this.wake = performance.now(); this.root.classList.remove('idle'); }
  setSlow(s) { this.p.setSlow(s); $('.val', this.key.slow).textContent = SLOW.find((x) => x[0] === s)?.[1] ?? `${s}×`; }

  // ------------------------------------------------------------ 配置
  layout() {
    const w = innerWidth, h = innerHeight, side = w >= 760 && w >= h, R = this.root.style, open = !!this.panel; this.side = side; const W = side ? Math.min(400, w * 0.4) : 0;
    this.root.classList.toggle('open', open); R.setProperty('--side', open && side ? `${W}px` : '0px'); const live = !!this.p.live, bh = (live ? this.deck : this.bar).offsetHeight; R.setProperty('--barh', `${bh}px`); this.sheet.style.width = side ? `${W}px` : '';
    this.p.inset = open ? (side ? { l: 0, r: W, t: 0, b: 0 } : { l: 0, r: 0, t: 0, b: this.sheet.offsetHeight + bh }) : { l: 0, r: 0, t: 0, b: 0 }; if (live && !this.p.inset.b) this.p.inset.b = bh - 14; this.p.resize(); this.wasF = null; if (this.panel === 'book') this.#graph();
  }

  // ------------------------------------------------------------ 毎コマの更新
  update() {
    const p = this.p; if (p.live) return this.#updateLive(); if (this.until && p.playing && p.t >= this.until) { this.until = 0; p.pause(); this.setSlow(1); }
    const t = Math.max(0, p.t), f = Math.min(1, t / p.tape.ms), now = performance.now(), i = p.t < 200 ? -1 : chapterAt(t);
    if (p.playing !== this.wasPlaying || p.t >= p.end !== this.wasEnd) { this.wasPlaying = p.playing; this.wasEnd = p.t >= p.end; const k = p.playing ? ['pause', 'とめる'] : p.t >= p.end ? ['again', 'もう一度'] : ['play', '再生']; this.key.play.innerHTML = svg(k[0]) + k[1]; }
    const free = !!p.free; if (free !== this.wasFree) { this.wasFree = free; this.key.view.innerHTML = svg(free ? 'free' : 'auto') + (free ? '自由' : '自動'); this.key.view.setAttribute('aria-pressed', free); this.key.view.setAttribute('aria-label', free ? '視点は自由。押すと自動に戻る' : '視点は自動。押すと自由に動かせる'); }
    const s = p.sound.on; if (s !== this.wasSound) { this.wasSound = s; this.key.sound.innerHTML = svg(s ? 'on' : 'off') + (s ? '音あり' : '音なし'); this.key.sound.setAttribute('aria-pressed', !s); }
    if (f !== this.wasF) { this.wasF = f; const w = this.time.clientWidth, x = f * w; $('.track b', this.time).style.transform = `scaleX(${f})`; $('.ball', this.time).style.transform = `translateX(${x.toFixed(2)}px) rotate(${(x / 9).toFixed(3)}rad)`; }
    // 場面が変わったら題を出し、しばらくしたら消す
    if (i !== this.seen) { this.seen = i; this.capAt = now; if (i >= 0) { $('b', this.cap).textContent = i + 1; $('span', this.cap).textContent = CHAPTERS[i].name; } if (this.panel === 'book' && !this.pinned && i >= 0) this.#chapter(i); }
    const idle = p.playing && !this.panel && !this.drag && now - this.wake > 3200; this.root.classList.toggle('idle', idle); this.cap.classList.toggle('off', i < 0 || this.panel === 'photo' || (this.panel === 'book' && !this.side) || (idle && now - this.capAt > 3000));
    if (this.panel === 'book' && (this.tick++ % 6 === 0 || !p.playing) && this.gt !== p.t) { this.gt = p.t; this.#graphNow(); }
    if (this.tick % 30 === 0) this.time.setAttribute('aria-valuenow', (t / 1000).toFixed(1));
  }
  #tap() { if (this.panel === 'photo') return this.#focus(...arguments); if (this.root.classList.contains('idle') || !this.p.playing) this.poke(); else this.wake = -1e9; }
  #focus(x, y) { const q = this.p.pick(x, y); if (q) { this.p.focusAt = q; this.p.still = 0; const s = $('.said', this.sheet); if (s) s.textContent = 'ピントを合わせました'; } }

  #bindTime() {
    const T = this.time, out = $('output', T), p = this.p, at = (e) => { const r = T.getBoundingClientRect(); return Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)); };
    const go = (e) => { const f = at(e), t = f * p.tape.ms; this.endCard.hidden = true; p.seek(t); out.style.left = `${f * 100}%`; out.textContent = `${sec(t)} ${CHAPTERS[chapterAt(t)].name}`; };
    T.addEventListener('pointerdown', (e) => { T.setPointerCapture(e.pointerId); this.until = 0; this.drag = { play: p.playing }; p.pause(); T.classList.add('drag'); go(e); }); T.addEventListener('pointermove', (e) => { if (this.drag) go(e); });
    const up = () => { if (!this.drag) return; const { play } = this.drag; this.drag = null; T.classList.remove('drag'); if (play) p.play(); this.poke(); }; T.addEventListener('pointerup', up); T.addEventListener('pointercancel', up);
  }
  #bindKeys() {
    addEventListener('keydown', (e) => {
      if (this.root.hidden || e.ctrlKey || e.metaKey || e.altKey || /INPUT|TEXTAREA/.test(e.target.tagName)) return; const p = this.p, k = e.key; this.poke(); if (p.live) { if (this.#liveKey(k, e)) e.preventDefault(); return; }
      if (k === ' ' && e.target.tagName !== 'BUTTON') { this.endCard.hidden = true; p.toggle(); } else if (k === 'ArrowRight' || k === 'ArrowLeft') p.seek(p.t + (k === 'ArrowRight' ? 1 : -1) * (e.shiftKey ? 1000 / 60 : 1000)); else if (k === 'm') p.sound.setOn(!p.sound.on); else if (/^\d$/.test(k)) p.seek(CHAPTERS[(+k + 9) % 10].t); else if (k === 'Escape' && this.panel) this.close(); else return; e.preventDefault();
    });
  }

  // ------------------------------------------------------------ 板
  open(name) {
    if (this.panel === name) return this.close(); if (this.panel) this.#leave(); this.panel = name; this.endCard.hidden = true; const S = this.sheet; S.hidden = false; S.className = `sheet${name === 'book' || name === 'about' ? '' : ' short'}`;
    for (const k of ['book', 'star', 'photo']) this.key[k].setAttribute('aria-expanded', k === name || (k === 'book' && name === 'about')); this.dk.photo.setAttribute('aria-expanded', name === 'photo'); this.pinned = false;
    if (name === 'book') this.#book(); else if (name === 'star') this.#gravity(); else if (name === 'photo') this.#photo(); else this.#about(); this.layout();
  }
  close() { this.#leave(); this.panel = null; this.sheet.hidden = true; for (const b of [this.key.book, this.key.star, this.key.photo, this.dk.photo]) b.setAttribute('aria-expanded', false); this.layout(); this.poke(); }
  #leave() { if (this.panel === 'photo') { this.stop = true; this.p.paused = false; Object.assign(this.p.look, { aperture: 1, ev: 0, shutter: 0 }); this.p.focusAt = null; this.p.still = 0; } }
  #head(title, extra = '') { return `<header><h2 tabindex="-1">${title}</h2>${extra}<button class="icon" data-close aria-label="閉じる">${svg('close')}</button></header>`; }
  #wire() { $('[data-close]', this.sheet).addEventListener('click', () => this.close()); }

  #book() {
    this.sheet.innerHTML = this.#head('', `<button class="icon" data-go="-1" aria-label="前の場面">${svg('prev')}</button><button class="icon" data-go="1" aria-label="次の場面">${svg('next')}</button>`) + `<div class="energy"><canvas role="img" aria-label="装置に残っている位置エネルギーの移り変わり"></canvas><p><span>残っている位置エネルギー</span><span></span></p></div><div class="body"></div>`; this.#wire();
    for (const b of this.sheet.querySelectorAll('[data-go]')) b.addEventListener('click', () => { const i = this.chapter + +b.dataset.go; this.p.seek(CHAPTERS[i].t); this.seen = i; this.#chapter(i); });
    const c = $('canvas', this.sheet), go = (e) => { const r = c.getBoundingClientRect(); this.p.seek(Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)) * this.p.tape.ms); }; c.addEventListener('pointerdown', (e) => { c.setPointerCapture(e.pointerId); this.gdrag = true; go(e); }); c.addEventListener('pointermove', (e) => { if (this.gdrag) go(e); }); for (const k of ['pointerup', 'pointercancel']) c.addEventListener(k, () => { this.gdrag = false; });
    this.#chapter(Math.max(0, chapterAt(this.p.t)));
  }
  #chapter(i) {
    this.chapter = i; const c = CHAPTERS[i], b = $('.body', this.sheet); $('h2', this.sheet).innerHTML = `<small>${i + 1}</small>${c.name}`; $('[data-go="-1"]', this.sheet).disabled = i === 0; $('[data-go="1"]', this.sheet).disabled = i === CHAPTERS.length - 1;
    b.innerHTML = `${c.html}<div class="acts"><button class="slowly" data-slow>この場面をゆっくり見る</button><button class="slowly" data-about>この作品について</button></div>`; b.scrollTop = 0;
    $('[data-slow]', b).addEventListener('click', () => { const [from, to, r] = c.slow; this.p.seek(from); this.setSlow(r); this.until = to; this.p.play(); }); $('[data-about]', b).addEventListener('click', () => this.open('about'));
  }
  #about() { this.sheet.innerHTML = this.#head('この作品について') + `<div class="body">${ABOUT}</div>`; this.#wire(); }

  /** 位置エネルギーの残りを、装置の全体を通して 1 本の線で見せる */
  #graph() {
    const c = $('.energy canvas', this.sheet); if (!c || !c.clientWidth) return; const T = this.p.tape, r = Math.min(3, devicePixelRatio || 1), w = c.clientWidth, h = c.clientHeight, g = c.getContext('2d'); c.width = w * r; c.height = h * r; g.scale(r, r);
    const end = T.scalar('pot', T.ms); this.pot = (t) => Math.max(0, T.scalar('pot', t) - end); this.pot0 = this.pot(0); const y = (v) => 5 + (h - 8) * (1 - v / this.pot0), line = () => { for (let x = 0; x <= w; x += 1) { const v = y(this.pot((x / w) * T.ms)); x ? g.lineTo(x, v) : g.moveTo(x, v); } };
    g.strokeStyle = '#3a3026'; g.lineWidth = 1; g.beginPath(); g.moveTo(0, h - 0.5); g.lineTo(w, h - 0.5); g.stroke(); g.fillStyle = 'rgb(208 138 46 / .16)'; g.beginPath(); line(); g.lineTo(w, h); g.lineTo(0, h); g.fill(); g.strokeStyle = '#d08a2e'; g.lineWidth = 2; g.lineJoin = 'round'; g.beginPath(); line(); g.stroke();
    this.gbase = g.getImageData(0, 0, c.width, c.height); this.gy = y; this.gt = null; this.#graphNow();
  }
  #graphNow() {
    const c = $('.energy canvas', this.sheet); if (!c || !this.gbase) return; const T = this.p.tape, g = c.getContext('2d'), t = Math.min(T.ms, Math.max(0, this.p.t)), x = (t / T.ms) * c.clientWidth, v = this.pot(t), k = T.scalar('kin', t) + T.scalar('spin', t); g.putImageData(this.gbase, 0, 0);
    g.strokeStyle = 'rgb(243 232 211 / .6)'; g.lineWidth = 1; g.beginPath(); g.moveTo(x, 0); g.lineTo(x, c.clientHeight); g.stroke(); g.fillStyle = '#1c1611'; g.beginPath(); g.arc(x, this.gy(v), 6, 0, 7); g.fill(); g.fillStyle = '#d08a2e'; g.beginPath(); g.arc(x, this.gy(v), 4, 0, 7); g.fill();
    $('.energy p span + span', this.sheet).innerHTML = `<b>${v.toFixed(0)}</b>mJ ・ 動き<b>${k.toFixed(1)}</b>mJ`;
  }

  // ------------------------------------------------------------ 重力の実験
  #gravity() {
    let pick = this.planet, tuned = this.tuned; const S = this.sheet;
    S.innerHTML = this.#head('重力を変えてみる') + `<div class="body"><div class="stars" role="radiogroup" aria-label="どこで動かすか">${PLANETS.map((q) => `<button role="radio" data-id="${q.id}">${q.name}<small>${(q.g / 100).toFixed(q.g < 1000 ? 1 : 1)}m/s²</small></button>`).join('')}</div><p class="say"></p><label class="check" hidden><input type="checkbox"><span></span></label><div class="acts"><button class="go">この重力で動かす</button></div><p class="note" role="status"></p></div>`; this.#wire();
    const say = $('.say', S), label = $('.check', S), box = $('input', label), draw = () => {
      for (const b of S.querySelectorAll('[role=radio]')) b.setAttribute('aria-checked', b.dataset.id === pick.id); const k = Math.sqrt(pick.g / 979.76), earth = pick.id === 'earth'; label.hidden = earth; box.checked = tuned;
      say.innerHTML = earth ? '重力だけで動く物は、重力が変わっても同じ道すじをたどります。変わるのは時間の流れだけです。月、火星、木星で確かめられます。' : `同じ道すじを、${k < 1 ? `地球の${(1 / k).toFixed(2)}倍の時間をかけて` : `地球の${(1 / k * 100).toFixed(0)}%の時間で`}たどります。ただし磁石のブレーキだけは重力と無関係に効くので、このままでは鉄琴の途中で拍がずれ、明かりはともりません。`;
      $('span', label).textContent = `磁石の効きを${k.toFixed(2)}倍にして、${pick.name}に合わせる`; this.layout();
    };
    for (const b of S.querySelectorAll('[role=radio]')) b.addEventListener('click', () => { pick = PLANETS.find((q) => q.id === b.dataset.id); draw(); }); box.addEventListener('change', () => { tuned = box.checked; }); $('.go', S).addEventListener('click', () => this.travel(pick, tuned)); draw();
  }
  async travel(planet, tuned = false) {
    const note = $('.sheet:not([hidden]) .note[role=status]', this.root), earth = planet.id === 'earth'; if (note) note.textContent = '軌道を読み込んでいます'; this.p.pause();
    try { const tape = await this.loadTape(earth ? planet.tape : planet.tape.replace('.bin', tuned ? '-tuned.bin' : '.bin')); this.planet = planet; this.tuned = tuned; this.p.setTape(tape); this.p.sound.setTape(tape); this.p.setGravity(Math.sqrt(planet.g / 979.76)); this.setSlow(1); if (this.panel) this.close(); this.endCard.hidden = true; this.p.release(); this.p.seek(PRE); this.p.play(); }
    catch { if (note) note.textContent = '読み込めませんでした。通信を確かめて、もう一度押してください。'; }
  }

  // ------------------------------------------------------------ 写真
  #photo() {
    this.p.live ? (this.hand.drop(), this.p.paused = true) : this.p.pause(); this.stop = false; const S = this.sheet, L = this.p.look, wide = innerWidth >= innerHeight;
    S.innerHTML = this.#head('写真を撮る') + `<div class="body"><p class="note said" role="status">触れた物にピントが合います。指で回したり、寄ったりもできます。</p>
      <label class="slide">ぼけ<input type="range" data-l="aperture" min="-3" max="2.6" step="0.1" value="0"><output></output></label><label class="slide">露光時間<input type="range" data-l="shutter" min="0" max="6" step="1" value="0"><output></output></label><label class="slide">明るさ<input type="range" data-l="ev" min="-2" max="2" step="0.1" value="0"><output></output></label>
      <div class="acts"><button class="go" data-shot="0">画面の大きさで保存</button><button class="slowly" data-shot="1">4Kで保存(${wide ? '3840×2160' : '2160×3840'})</button></div><div class="meter" hidden><b></b></div></div>`; this.#wire();
    const shut = [0, 2, 4, 8, 17, 33, 67], show = () => { for (const i of S.querySelectorAll('input')) { const v = +i.value, o = $('output', i.parentNode); if (i.dataset.l === 'aperture') { L.aperture = v <= -3 ? 0 : 2 ** v; o.textContent = v <= -3 ? 'なし' : `${L.aperture.toFixed(1)}倍`; } else if (i.dataset.l === 'shutter') { L.shutter = shut[v]; o.textContent = v ? `1/${Math.round(1000 / shut[v])}秒` : '一瞬'; } else { L.ev = v; o.textContent = `${v > 0 ? '+' : ''}${v.toFixed(1)}`; } } this.p.still = 0; this.p.key = ''; };
    for (const i of S.querySelectorAll('input')) i.addEventListener('input', show); show();
    for (const b of S.querySelectorAll('[data-shot]')) b.addEventListener('click', async () => {
      if (this.shooting) { this.stop = true; return; } this.shooting = true; this.stop = false; const big = b.dataset.shot === '1', [W, H] = big ? (wide ? [3840, 2160] : [2160, 3840]) : [Math.round(innerWidth * devicePixelRatio), Math.round(innerHeight * devicePixelRatio)], said = $('.said', S), m = $('.meter', S), keep = b.textContent; m.hidden = false; b.textContent = '中止する'; said.textContent = '1枚ずつ重ねて、仕上げています'; this.layout();
      try { const blob = await this.p.photo(W, H, { samples: big ? 48 : 96, onStep: (f) => { $('b', m).style.transform = `scaleX(${f})`; }, stop: () => this.stop }); if (blob) { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `koron-koton-${this.p.live ? 'asobi' : `${(Math.max(0, this.p.t) / 1000).toFixed(2)}s`}-${W}x${H}.jpg`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); said.textContent = `保存しました(${W}×${H})`; } else said.textContent = '中止しました'; }
      catch (e) { console.error(e); said.textContent = '撮れませんでした。小さい方の大きさで試してください。'; } this.shooting = false; b.textContent = keep; m.hidden = true; this.layout();
    });
  }

  // ------------------------------------------------------------ 触って遊ぶ
  #bindDeck() {
    const p = this.p, root = this.root; this.deck = $('.deck', root); this.hintBox = $('.hint', root); this.aim = $('.aim', root); this.dk = Object.fromEntries([...root.querySelectorAll('[data-d]')].map((b) => [b.dataset.d, b])); this.told = new Set(); this.drops = 0;
    this.hand = new Hand(p.canvas, p, { free: () => !!p.live && !p.paused, used: (what) => this.#used(what) }); for (const b of root.querySelectorAll('[data-t]')) b.addEventListener('click', () => this.setTool(+b.dataset.t));
    $('.enter', root).addEventListener('click', () => this.play()); p.broken = () => { this.#off(); this.say('計算が止まってしまったので、映像に戻りました。\nもう一度「さわって遊ぶ」を押すと、はじめからやり直せます。', 9000); };
    const on = (k, f) => this.dk[k].addEventListener('click', f);
    on('go', () => this.#go()); on('reset', () => { this.hand.drop(); p.again(false); }); on('slow', () => { const i = RATES.indexOf(p.live.rate); this.#rate(RATES[(i + 1) % RATES.length]); }); on('view', () => { if (p.free) p.release(); else p.setView(p.live.view === 'auto' ? 'over' : 'auto'); });
    on('photo', () => this.open('photo')); on('sound', () => p.sound.setOn(!p.sound.on)); on('back', () => { if (this.panel) this.close(); this.hand.drop(); p.leave(); this.#off(); });
  }
  /** 触って遊ぶ画面へ。映像の途中なら、その瞬間から手を出せる */
  async play() {
    const p = this.p; if (this.entering || p.live) return; this.entering = true; this.until = 0; if (this.panel) this.close(); this.endCard.hidden = true; this.root.classList.add('wait'); let ok = false; if (!p.wait || !p.link?.spare) this.say('準備しています', 60000);
    try { if (this.planet.id !== 'earth') { p.pause(); p.setTape(p.home); p.sound.setTape(p.home); p.setGravity(1); this.setSlow(1); this.planet = PLANETS[2]; this.tuned = false; p.seek(PRE); } ok = await p.touch(); } catch (e) { console.error(e); }
    this.entering = false; this.root.classList.remove('wait'); if (!ok) { this.say('さわって遊ぶ用意ができませんでした。\n通信を確かめて、もう一度押してください。', 9000); return; }
    this.root.classList.add('live'); this.bar.hidden = true; this.deck.hidden = false; this.seen = -1; this.cap.classList.add('off'); this.was = {}; this.setTool(this.hand.tool, true); this.layout(); if (p.live.rate === 0) this.#tell('frozen');
  }
  /** 映像の画面に戻す */
  #off() { this.root.classList.remove('live'); this.bar.hidden = false; this.deck.hidden = true; this.aim.classList.remove('on'); this.p.canvas.style.cursor = ''; this.say(''); this.wasPlaying = this.wasEnd = this.wasFree = this.wasSound = undefined; this.layout(); this.poke(); }
  #go() { const p = this.p, L = p.live; this.hand.drop(); if (L.link.state[AT.started] === 1) p.again(true); else { if (L.rate === 0) this.#rate(1); L.link.do('start'); } }
  #rate(r) { this.p.setRate(r); if (r === 0) this.#tell('frozen'); }
  setTool(i, first = false) { this.hand.drop(); this.hand.tool = i; for (const b of this.root.querySelectorAll('[data-t]')) { const on = +b.dataset.t === i; b.setAttribute('aria-checked', on); b.tabIndex = on ? 0 : -1; } this.p.canvas.style.cursor = i === FINGER ? 'grab' : 'crosshair'; if (first || i === FINGER) this.#tell(i === FINGER ? 'finger' : 'ball'); }
  /** 説明は、それぞれ 1 度だけ */
  #tell(k) {
    if (this.told.has(k)) return; this.told.add(k); const mouse = matchMedia('(hover: hover) and (pointer: fine)').matches, press = mouse ? 'クリックした' : '触れた';
    this.say({ ball: `${press}所に、球が落ちます。\n${mouse ? '押したままに' : '長押し'}すると、ねらってから落とせます。`, finger: `札や球は、つまんで運べます。\n${mouse ? 'クリックする' : '軽く触れる'}と、つつけます。\n鉄琴やベルは、たたくと鳴ります。`, start: '「うごかす」を押すと、連鎖が始まります。\n途中で球を落としても大丈夫です。', frozen: '時間が止まっています。\n球をいくつか置いてから、速さを押して動かしてみてください。' }[k], 7500);
  }
  #used(what) { this.poke(); if (what !== 'tap' && what !== 'hold') return; if (++this.drops === 1) this.hintUntil = Math.min(this.hintUntil, performance.now() + 2600); if (this.drops === 4 && this.p.live.link.state[AT.started] !== 1) this.#tell('start'); }
  say(text, ms = 6000) { if (text) this.hintBox.innerHTML = text.split('\n').map((x) => `<span>${x}</span>`).join(''); this.hintUntil = text ? performance.now() + ms : 0; this.hintBox.classList.toggle('off', !text); }
  #updateLive() {
    const p = this.p, L = p.live, H = L.link.state, w = this.was, put = (k, v, f) => { if (w[k] !== v) { w[k] = v; f(this.dk[k], v); } }; if (this.hintUntil && performance.now() > this.hintUntil) this.say(''); this.hand.tick();
    put('go', H[AT.started] === 1 || L.go > 0, (b, v) => { b.innerHTML = svg(v ? 'again' : 'play') + (v ? 'もう一度' : 'うごかす'); }); put('slow', L.rate, (b, v) => { b.innerHTML = v ? `<span class="val">${SLOW.find((x) => x[0] === v)[1]}</span>速さ` : `${svg('pause')}停止中`; b.setAttribute('aria-pressed', v === 0); });
    put('view', p.free ? 'free' : L.view, (b, v) => { b.innerHTML = svg({ free: 'free', auto: 'auto', over: 'whole' }[v]) + { free: '自由', auto: '自動', over: '全体' }[v]; b.setAttribute('aria-label', { free: '視点は自由。押すと元に戻る', auto: '視点は連鎖を追いかける。押すと全体のまま動かさない', over: '視点は全体。押すと連鎖を追いかける' }[v]); b.setAttribute('aria-pressed', v !== 'auto'); });
    put('sound', p.sound.on, (b, v) => { b.innerHTML = svg(v ? 'on' : 'off') + (v ? '音あり' : '音なし'); b.setAttribute('aria-pressed', !v); }); this.#mark(H);
  }
  /** ねらっている所の輪と、手に持った球から真下への線 */
  #mark(H) {
    const p = this.p, S = this.aim, on = H[AT.aim] === 1 && !p.paused; if (on !== this.marked) { this.marked = on; S.classList.toggle('on', on); } if (!on) return;
    const c = [H[17], H[18], H[19]], n = [H[20], H[21], H[22]], k = p.ray(0, 0)[2] * Math.max(1, p.depthOf(c)), held = H[AT.hand] > 0, R = Math.max((held ? H[AT.handR] : KINDS[Math.max(0, this.hand.tool - 1)].r) * 1.3, (this.hand.mouse ? 11 : 24) * k), a = Math.abs(n[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
    const u = unit([n[1] * a[2] - n[2] * a[1], n[2] * a[0] - n[0] * a[2], n[0] * a[1] - n[1] * a[0]]), v = [n[1] * u[2] - n[2] * u[1], n[2] * u[0] - n[0] * u[2], n[0] * u[1] - n[1] * u[0]]; let d = '';
    for (let i = 0; i < 40; i++) { const t = (i / 40) * 2 * Math.PI, q = p.project([0, 1, 2].map((j) => c[j] + n[j] * 0.12 + R * (Math.cos(t) * u[j] + Math.sin(t) * v[j]))); if (!q) return; d += `${i ? 'L' : 'M'}${q[0].toFixed(1)} ${q[1].toFixed(1)}`; } d += 'Z';
    let line = ''; if (held) { const q = p.project([H[24], H[25] - H[AT.handR], H[26]]), e = p.project(c); if (q && e) line = `M${q[0].toFixed(1)} ${q[1].toFixed(1)}L${e[0].toFixed(1)} ${e[1].toFixed(1)}`; } S.children[0].setAttribute('d', d + line); S.children[1].setAttribute('d', d); S.children[2].setAttribute('d', line);
  }
  #liveKey(k, e) {
    const p = this.p, L = p.live, turn = { ArrowLeft: [-26, 0], ArrowRight: [26, 0], ArrowUp: [0, -20], ArrowDown: [0, 20] }[k]; if (k === 'Escape') { if (this.panel) this.close(); else this.dk.back.click(); return true; } if (this.panel) return false;
    if (e.target.getAttribute?.('role') === 'radio' && turn) { this.setTool((this.hand.tool + (turn[0] + turn[1] > 0 ? 1 : 5)) % 6); $(`[data-t="${this.hand.tool}"]`, this.root).focus(); return true; }
    if (turn) p.orbit(...turn); else if (/^[1-6]$/.test(k)) this.setTool(+k - 1); else if (k === ' ' && e.target.tagName !== 'BUTTON') this.#rate(L.rate ? 0 : 1); else if (k === 'Enter' && e.target === p.canvas) { const [w, h] = p.css; L.link.do('tap', ...p.ray(w / 2, (h - p.inset.b) / 2), Math.max(0, this.hand.tool - 1), p.lift()); this.#used('tap'); } else if (k === 'g') this.#go(); else if (k === 'r') p.again(false); else if (k === 'm') p.sound.setOn(!p.sound.on); else return false; return true;
  }

  // ------------------------------------------------------------ 終わり
  #ended() {
    if (this.panel) return; const E = this.endCard, earth = this.planet.id === 'earth', ok = this.p.lit; this.poke(); E.hidden = false;
    E.innerHTML = `${ok ? (earth ? '' : `<p>${this.planet.name}でも、最後まで動きました。</p>`) : `<p>${this.planet.name}では、明かりはともりませんでした。</p>`}<div><button class="go" data-a></button><button class="slowly" data-b></button></div>`; const a = $('[data-a]', E), b = $('[data-b]', E);
    if (ok) { a.textContent = 'もう一度'; a.onclick = () => { E.hidden = true; this.p.play(); }; if (earth) { b.textContent = 'さわって遊ぶ'; b.onclick = () => this.play(); } else { b.textContent = '地球に戻る'; b.onclick = () => this.travel(PLANETS[2]); } }
    else { a.textContent = '磁石を合わせて、もう一度'; a.onclick = () => this.travel(this.planet, true); b.textContent = '地球に戻る'; b.onclick = () => this.travel(PLANETS[2]); }
  }
}
