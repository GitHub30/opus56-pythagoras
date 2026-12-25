// 解説。数値は facts.json(tools/facts.mjs が装置を実際に走らせて測ったもの)から差し込む。
import F from './facts.json';

const fr = (a, b) => `<span class="fr"><span>${a}</span><span>${b}</span></span>`, sq = (x) => `<span class="rt">√<span>${x}</span></span>`, n = (x, d = 1) => (+x).toFixed(d), v = (x) => `<i>${x}</i>`, cm = (x) => x.toLocaleString('ja-JP');
const eq = (html) => `<p class="eq">${html}</p>`;
/** 式の値と、装置で測った値を並べる */
const table = (rows, unit = true) => `<table><thead><tr><th scope="col"><span class="sr">量</span></th><th scope="col">式</th><th scope="col">装置</th></tr></thead><tbody>${rows.map(([k, a, b, u]) => `<tr><th scope="row">${k}</th><td>${a ?? '—'}</td><td>${b}${u && unit ? `<small>${u}</small>` : ''}</td></tr>`).join('')}</tbody></table>`;
/** 全体に対する割合の横棒 */
function parts(title, list, unit) {
  const sum = list.reduce((a, x) => a + x.v, 0);
  return `<figure class="parts"><figcaption>${title}</figcaption><div class="seg" role="img" aria-label="${list.map((x) => `${x.k} ${n(x.v)}${unit}(${Math.round((x.v / sum) * 100)}%)`).join('、')}">${list.map((x) => `<span tabindex="0" title="${x.k} ${n(x.v)}${unit}(${Math.round((x.v / sum) * 100)}%)" style="flex:${x.v};background:${x.c}">${n(x.v)}</span>`).join('')}</div><ul>${list.map((x) => `<li><b style="background:${x.c}"></b>${x.k}</li>`).join('')}</ul></figure>`;
}
const R = F.rail, L = F.loop, D = F.domino, S = F.seesaw, G = F.groove, U = F.funnel, P = F.pulley, C = F.cradle, B = F.brake, X = F.bars, E = F.lamp;
const lap = [...U.laps].filter((x) => x.R < 6.4 && x.ecc < 0.45).sort((a, b) => b.R - a.R).filter((_, i) => i !== 0 || true).slice(-3), T0 = (r) => Math.sqrt((7 / 5) * ((4 * Math.PI ** 2) / (979.76 * U.k)) * r ** 3);
const longest = Math.max(...X.notes.map((x) => x.L));

/** t: 場面の始まり(ミリ秒)  slow: ゆっくり見るときの [始まり, 終わり, 速さ] */
export const CHAPTERS = [
  { t: 1000, name: 'レールを下る', slow: [2400, 4300, 0.25], html: `
    <p>電気もバネも使いません。動力は、鋼球が高さ${n(R.h)}cmぶん持っていた位置エネルギーだけです。球は2本の真鍮線のあいだに沈みこんで転がるので、進む速さのわりに速く回り、エネルギーの${n(R.spinShare * 100, 0)}%を回転が受けもちます。</p>
    ${eq(`${v('m')}${v('g')}${v('h')} = ${fr('1', '2')}${v('m')}${v('v')}² + ${fr('1', '2')}${v('I')}${v('ω')}² + 熱`)}
    ${parts('銅鑼に当たる直前の内訳(mJ)', [{ k: '進む勢い', v: R.trans, c: '#d08a2e' }, { k: '回る勢い', v: R.spin, c: '#4f8fd6' }, { k: '摩擦の熱', v: R.loss, c: '#c2553f' }], 'mJ')}
    ${table([['回転の取り分', `${n(R.spinTheory * 100)}`, n(R.spinShare * 100), '%'], ['速さ(摩擦がなければ)', n(R.ideal), n(R.v), 'cm/s']])}` },
  { t: 4104, name: '宙返り', slow: [4600, 5250, 0.1], html: `
    <p>円を描いて走るには、中心へ向かう力が要ります。頂点では重力がその役をつとめるので、${v('v')}²/${v('r')} が ${v('g')} より大きければ、球はレールに押しつけられたまま通りぬけます。足りなければ、途中で落ちます。</p>
    ${eq(`${v('v')}<sub>頂点</sub> &gt; ${sq(`${v('g')}${v('r')}`)}`)}
    ${table([['頂点で要る速さ', n(L.vMin), n(L.vTop), 'cm/s'], ['頂点で感じる重さ', n(L.gTopT, 2), n(L.gTop, 2), '倍'], ['底で感じる重さ', n(L.gBotT, 2), n(L.gPeak, 2), '倍']])}` },
  { t: 5930, name: 'ドミノの波', slow: [6000, 7600, 0.25], html: `
    <p>${D.n}枚の札が、となりを押し倒しながら机をまわります。最初の一押しの強さは、数枚で忘れられてしまいます。波の速さを決めるのは、札の高さと間隔、そして重力です。</p>
    ${eq(`${v('v')} ≈ ${n(D.ratio, 2)} ${sq(`${v('g')}${v('h')}`)}`)}
    ${table([[`${sq(`${v('g')}${v('h')}`)} と波の速さ`, n(D.unit), n(D.v), 'cm/s']])}
    <p class="note">測ったのは、机の上の${D.length}cmを${n(D.time, 2)}秒で走る区間です。</p>` },
  { t: 9370, name: '育つドミノ', slow: [9900, 10900, 0.25], html: `
    <p>札は1枚ごとに1.25倍ずつ大きくなります。同じ形なら、倒れるときに放つエネルギーは背丈の4乗に比例します。小さな札を倒す${n(S.steps[0].push, 3)}mJのひと押しが、最後の板では${n(S.steps[6].gain, 0)}mJ、およそ${cm(Math.round(S.amp / 1000) * 1000)}倍。その勢いがシーソーを叩き、赤い球を${n(S.angle, 0)}°の角度で打ち上げます。</p>
    ${eq(`${v('E')} ∝ ${v('h')}⁴`)}
    ${table([['打ち上げの速さ', null, n(S.v0, 0), 'cm/s'], ['いちばん高い所(空気がなければ)', n(S.apexT), n(S.apex), 'cm'], ['飛んだ距離(空気がなければ)', n(S.distT), n(S.dist), 'cm']])}` },
  { t: 10840, name: 'ガラス玉の坂道', slow: [10700, 12200, 0.25], html: `
    <p>赤い球が皿に落ちると、てこの反対側で門が上がり、6個のガラス玉が走りだします。V字の溝では、球は底ではなく両側の斜面に支えられて転がります。回転の半径が小さくなるぶん余計に回らなければならず、加速は平らな坂より鈍くなります。</p>
    ${eq(`${v('a')} = ${fr(`${v('g')} sin ${v('θ')}`, `1 + ${fr('2', `5 cos²${v('α')}`)}`)}`)}
    ${table([['すべるだけなら', n(G.slide), '—', ''], ['転がる(抵抗なし)', n(G.theory), '—', ''], ['転がる(抵抗あり)', n(G.withRoll), n(G.a), 'cm/s²']])}` },
  { t: 13000, name: '漏斗の惑星', slow: [13300, 15400, 0.5], html: `
    <p>漏斗の深さは、中心からの距離 ${v('ρ')} に反比例させてあります。太陽の重力と同じ形です。だから玉は惑星のように回り、周期の2乗が距離の3乗に比例します。惑星とちがうのは、摩擦のせいで少しずつ落ちていくところです。</p>
    ${eq(`${v('T')}² ∝ ${v('ρ')}³`)}
    ${table(lap.map((x) => [`平均の半径 ${n(x.R, 2)}cm の周期`, n(T0(x.R), 2), n(x.T, 2), '秒']))}` },
  { t: 15060, name: '6個目で動く滑車', slow: [18900, 19700, 0.25], html: `
    <p>バケツの反対側には、${n(P.stopper)}gの真鍮の栓がぶら下がっています。玉が5個入ったバケツは${n(P.five)}g。わずかに重いのに動きません。ゆりかごの球が栓に寄りかかっていて、その摩擦が支えているからです。6個目で${n(P.six)}gになると摩擦に勝ち、栓が上がります。</p>
    ${eq(`${v('a')} = ${v('g')} ${fr(`${v('M')} − ${v('m')}`, `${v('M')} + ${v('m')}`)}`)}
    ${table([['加速度(摩擦がなければ)', n(P.theory), n(P.a), 'cm/s²'], ['玉1個の重さ', null, n(P.marble, 2), 'g']])}` },
  { t: 19480, name: 'ゆりかご', slow: [19450, 20050, 0.1], html: `
    <p>同じ重さの球が正面からぶつかると、速さがそっくり入れかわります。それが1組ずつ順に伝わるので、片側の1個が止まり、反対側の1個だけが飛び出します。まん中の3個はほとんど動きません(速さ${n(C.mid)}cm/s)。</p>
    ${eq(`${v('v')} = ${sq(`2${v('g')}${v('L')}(1 − cos ${v('θ')})`)}`)}
    ${table([['ぶつかる速さ', n(C.theory), n(C.vin), 'cm/s'], ['飛び出す速さ', n(C.vin), n(C.vout), 'cm/s'], ['伝わった運動量', cm(C.pin), cm(C.pout), 'g·cm/s']])}` },
  { t: 19952, name: '磁石の拍子と鉄琴', slow: [20050, 22000, 0.25], html: `
    <p>球はベルを鳴らしたあと、磁石にはさまれた溝を通ります。動く金属の中には渦電流が流れ、速いほど強いブレーキがかかります。だから、どんな勢いで入っても出るときは同じ速さ。13枚の音板をいつも同じ拍で打てるのは、この溝のおかげです。</p>
    ${eq(`${v('v')}<sub>∞</sub> = ${fr(`${v('g')} sin ${v('θ')}`, `${v('λ')}(1 + ${fr('2', `5 cos²${v('α')}`)})`)}`)}
    ${table([['溝を出る速さ', n(B.theory, 2), n(B.v, 2), 'cm/s'], ['音と音のあいだ', '0.210', n(X.gap / 1000, 3), '秒'], ['跳ねる高さ', n(X.hopT, 2), n(X.hop, 2), 'cm']])}
    <p class="note">溝に入るときの速さは${n(B.vIn, 0)}cm/s。旋律はこの作品のためのものです。</p>
    <figure class="bars"><figcaption>音板の長さ(cm)。音の高さは長さの2乗に反比例します</figcaption>${X.notes.map((x) => `<div title="${x.n} ${x.f}Hz ${n(x.L, 2)}cm"><span>${x.n}</span><b style="width:${((x.L / longest) * 100).toFixed(1)}%"></b><span>${n(x.L, 1)}</span></div>`).join('')}</figure>` },
  { t: 23890, name: '明かりがともる', slow: [23800, 25000, 0.25], html: `
    <p>銅の皿は2つに割れています。球が切れ目をまたぐと回路がつながり、フィラメントが熱くなります。物は温度の4乗で光を放つので、入ってくる電気とつり合ったところで温度が落ちつきます。はじめにちらつくのは、揺れる球が切れ目から外れるたびに電気が途切れるからです。</p>
    ${eq(`${v('C')} ${fr(`d${v('T')}`, `d${v('t')}`)} = ${v('P')} − ${v('σ')}′${v('T')}⁴`)}
    ${table([['つり合う温度', '2700', n(E.T, 0), 'K'], ['巻物が開く時間(ただ落ちるなら)', n(E.fall, 3), n(E.scrollTime, 3), '秒']])}
    <p class="note">ここで部屋が暗くなるのは演出です。</p>` },
];
export const chapterAt = (t) => { let i = 0; while (i + 1 < CHAPTERS.length && CHAPTERS[i + 1].t <= t + 1) i++; return i; };

export const PLANETS = [
  { id: 'moon', name: '月', g: 162.5, tape: 'motion-moon.bin' },
  { id: 'mars', name: '火星', g: 372, tape: 'motion-mars.bin' },
  { id: 'earth', name: '地球', g: 979.76, tape: 'motion.bin' },
  { id: 'jupiter', name: '木星', g: 2479, tape: 'motion-jupiter.bin' },
];

export const ABOUT = `
  <p>「ころん、ことん。」は、名前もしかけも、壁の絵も旋律も、新しく作った作品です。既存の番組や作品とは関係ありません。</p>
  <h3>動き</h3><p>手で付けた動きは、最初に球を放すピンだけです。${F.all.bodies}個の物体の運動を1ミリ秒ごとに${cm(F.all.steps)}回解き、その結果を再生しています。ぶつかった回数は${cm(F.all.events)}回。計算によらずに決めたのは、カメラの動きと、最後に部屋を暗くするところだけです。</p>
  <h3>さわって遊ぶ</h3><p>好きな所に球を落としたり、札をつまんで運んだりできます。手を出した所から先は、その場で1ミリ秒ごとに計算し直しています。球は5種類あり、重さも跳ね方も音も違います。鉄琴の下の皿に鋼球を落とすと、電気が通って明かりがともります。</p>
  <h3>光</h3><p>部屋の中を何度もはね返る光は、時間をかけて先に計算し、物の表面に焼きつけてあります。動く物の影、机への映り込み、ガラスの屈折、レンズのぼけは、見ているその場で計算しています。</p>
  <h3>音</h3><p>録音は使っていません。ぶつかった強さと、物の形と材質で決まる固有振動から、1つずつ波形を作っています。</p>
  <h3>見くらべる数字</h3><p>解説の「式」は教科書の式で求めた値、「装置」はこの装置の計算結果を測った値です。実物を測ったものではありません。</p>
  <h3>使ったもの</h3><p>three.js(MIT)、Rapier(Apache-2.0)、Blender Cycles(光の下ごしらえ)、書体は Kaisei Decol と Zen Kaku Gothic New(どちらも SIL OFL 1.1)。<a href="licenses.txt" target="_blank" rel="noopener">使用許諾の全文</a></p>
  <p><a href="https://github.com/GitHub30/opus56-pythagoras" target="_blank" rel="noopener">ソースコードを見る</a></p>`;
