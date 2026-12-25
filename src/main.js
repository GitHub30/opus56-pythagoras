// 起動: 素材を読み、装置を組み立て、開始画面から本編へつなぐ
import { loadAssets, loadTape } from './assets.js';
import { Engine } from './render/engine.js';
import { decalAtlas, titleTexture, TITLE } from './render/decals.js';
import { Sound } from './app/sound.js';
import { Player } from './app/player.js';
import { UI } from './app/ui.js';

const $ = (s) => document.querySelector(s), cover = $('#cover'), ball = $('.rail i'), say = $('#load p'), q = new URLSearchParams(location.search);
let shown = 0; const progress = (f, text) => { shown = Math.max(shown, f); ball.style.left = `${shown * 100}%`; ball.style.setProperty('--turn', `${(shown * ball.parentNode.clientWidth) / 12}rad`); if (text) say.textContent = text; };
const breathe = () => new Promise((r) => setTimeout(r, 0)); // 画面に手番を返す
function fail(text) { $('#load').hidden = $('#ready').hidden = true; $('#fail').hidden = false; $('#fail p').textContent = text; cover.classList.remove('gone'); cover.hidden = false; }

async function boot() {
  const canvas = $('#view'), probe = document.createElement('canvas').getContext('webgl2'); if (!probe) return fail('このブラウザでは WebGL2 が使えないため、装置を描けません。Chrome か Safari の新しい版で開いてください。');
  const touch = matchMedia('(pointer: coarse)').matches, memory = navigator.deviceMemory ?? 8, max = probe.getParameter(probe.MAX_TEXTURE_SIZE), small = q.has('small') || memory < 6 || max < 8192; probe.getExtension('WEBGL_lose_context')?.loseContext();
  const fonts = document.fonts.load(`40px "Koton Title"`, TITLE).catch(() => {});
  const assets = await loadAssets((f) => progress(f * 0.45, '素材を運んでいます'), { small }); await fonts;
  assets.decals = decalAtlas(assets.world); await breathe(); assets.title = titleTexture(); progress(0.5); await breathe();
  const engine = new Engine(canvas, q.get('q') ?? (touch || small ? 'low' : 'high')); canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); fail('描画が止まってしまいました。もう一度読み込んでください。'); });
  let k = 0; await engine.build(assets, async (text, f) => { progress(0.5 + 0.38 * (1 - Math.exp(-(k += 1) / 7)), text); void f; await breathe(); });
  const sound = new Sound(assets.tape); let j = 0; await sound.synth(48000, async () => { progress(0.88 + 0.11 * Math.min(1, ++j / 32), '音を合わせています'); await breathe(); });
  const player = new Player(engine, assets, sound, { maxPixels: +(q.get('px') ?? (touch ? 3.2e6 : 5.2e6)), maxRatio: touch ? 2.4 : 2 }), ui = new UI($('#hud'), player, { loadTape });
  // 本編で初めて使う組み合わせを、先に 1 度ずつ描いておく(途中で引っかからないように)
  player.scale = 0.5; for (const t of [0, 10600, 21600, 26000]) { player.t = t; player.playing = true; player.clock = { t, p: performance.now() + 1e6, rate: 0 }; player.frame(performance.now() + t); await breathe(); } player.playing = false; player.clock = null; player.t = -3200; player.scale = touch ? 0.75 : 1; player.still = 0; player.last = 0; player.frames.length = 0;
  progress(1, '準備ができました'); player.start(); cover.classList.add('live'); $('#load').hidden = true; $('#ready').hidden = false;

  setTimeout(() => player.prepare().catch(() => {}), 400); // 触って遊ぶための計算を、裏で用意しておく
  const start = (withSound, touchIt = false) => {
    sound.on = withSound; try { const C = window.AudioContext ?? window.webkitAudioContext, ctx = new C({ latencyHint: 'interactive' }); sound.connect(ctx); ctx.resume().then(() => { if (player.playing) player.seek(player.t); else if (player.live) sound.begin(player.live.rate); }); } catch (e) { console.warn('音は使えません', e); }
    cover.classList.add('gone'); setTimeout(() => { cover.hidden = true; }, 1000); ui.show(); if (touchIt) ui.play(); else { ui.wake = -1e9; player.play(); } canvas.focus({ preventScroll: true });
  };
  $('#go').addEventListener('click', () => start(true)); $('#mute').addEventListener('click', () => start(false)); $('#play').addEventListener('click', () => start(true, true));
  document.addEventListener('visibilitychange', () => { if (document.hidden) { player.pause(); sound.ctx?.suspend(); } else sound.ctx?.resume(); });
  addEventListener('resize', () => { player.resize(); }); if (q.has('dev')) Object.assign(window, { player, ui, engine, sound });
}
boot().catch((e) => { console.error(e); fail('装置を組み立てられませんでした。通信を確かめて、もう一度読み込んでください。'); });
