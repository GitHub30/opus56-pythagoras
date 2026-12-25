# 焼き込んだ光をブラウザ用に変換する。  python encode.py <焼き込み先> <出力先> [雑音除去の強さ]
#   day.webp   空 + 太陽の照り返し(暗い所の階調を残すため、立方根で符号化した RGB)   lamp.webp  電球の光(白黒)
#   sun.webp   太陽が直接見えている割合(白黒)   desk.webp 同じものの、机の天板専用の細かい地図
#   probes.bin 場所ごとの明るさ(半精度 RGBA、rgb = 昼, a = 電球。gzip)   light.json 目盛り
import sys, json, gzip, os
import numpy as np
from PIL import Image
from scipy import ndimage as nd

D, O = sys.argv[1], sys.argv[2]; strength = float(sys.argv[3]) if len(sys.argv) > 3 else 1.0
q = int(sys.argv[4]) if len(sys.argv) > 4 else 90
S = json.load(open(f'{D}/scene.json')); P = S['light']['PROBES']
load = lambda n: np.load(f'{D}/{n}.npy').astype('f4')[::-1]  # 上から下へ
sky, sun, lamp = load('sky'), load('sun'), load('lamp')
mask = sky[..., 3] > 0.5; H, W = mask.shape
day = np.maximum(sky[..., :3] + sun[..., :3], 0); lam = np.maximum(lamp[..., :1], 0)

# 展開図の区画ごとに番号を振り、別の区画の色と混ざらないように雑音を取る(非局所平均の簡易版)
rects = np.frombuffer(gzip.open(f'{os.path.dirname(__file__)}/../../public/assets/charts.bin').read(), 'u2').reshape(-1, 4)
s = W / S['light']['ATLAS']['width']; cid = np.zeros((H, W), 'i4')
for i, (x, y, w, h) in enumerate(rects):
    y &= 0x7fff; cid[int(np.floor(y * s)):int(np.ceil((y + h) * s)), int(np.floor(x * s)):int(np.ceil((x + w) * s))] = i + 1
cid[~mask] = 0

def denoise(img, k):
    """区画の内側だけで働くバイラテラル。明るさの差は雑音の大きさ(平方根に比例)に対して測る"""
    out = img
    for step in (1, 2):
        g = np.sqrt(out.mean(-1) + 1e-4); base = nd.uniform_filter(g, 3); acc = np.zeros_like(out); ws = np.zeros((H, W), 'f4')
        for dy in (-2, -1, 0, 1, 2):
            for dx in (-2, -1, 0, 1, 2):
                a = np.roll(out, (dy * step, dx * step), (0, 1)); c = np.roll(cid, (dy * step, dx * step), (0, 1)); b = np.roll(base, (dy * step, dx * step), (0, 1))
                w = np.exp(-(dx * dx + dy * dy) / 3.0) * np.exp(-((b - base) / (0.05 * k)) ** 2) * (c == cid); acc += a * w[..., None]; ws += w
        out = acc / np.maximum(ws, 1e-6)[..., None]
    return out
if strength > 0: day, lam = denoise(day, strength), denoise(lam, strength)
# 区画の外へ色を広げ、境目で暗くならないようにする
idx = nd.distance_transform_edt(~mask, return_distances=False, return_indices=True)
day, lam = day[idx[0], idx[1]], lam[idx[0], idx[1]]
sd, sl = float(np.percentile(day[mask], 99.97)), float(np.percentile(lam[mask], 99.97))
r = np.random.default_rng(1)
def save(a, scale, name):
    x = np.cbrt(np.clip(a / scale, 0, 1)) * 255 + r.random(a.shape[:2] + (1,)) - 0.5
    im = Image.fromarray(np.clip(np.round(x), 0, 255).astype('u1').repeat(3, -1) if a.shape[-1] == 1 else np.clip(np.round(x), 0, 255).astype('u1'))
    im.save(f'{O}/{name}.webp', quality=q, method=6); print(name, im.size, f'{os.path.getsize(f"{O}/{name}.webp")/1024:.0f}KB', f'目盛り {scale:.2f}')
save(day, sd, 'day'); save(lam, sl, 'lamp')

# 太陽が直接見えている割合。影の輪郭をぼかさないよう、ごく弱い雑音除去だけをかける
vis = np.clip(load('direct')[..., :1], 0, 1); vis = vis[idx[0], idx[1]]
def soft(a):  # 半影の中の粒だけをならす: 周りとの差が小さいところほど強く平均する
    m = nd.gaussian_filter(a, (0.8, 0.8, 0)); return a + (m - a) * np.clip(1 - np.abs(m - a) / 0.12, 0, 1)
save1 = lambda a, name: (Image.fromarray(np.round(np.clip(a[..., 0], 0, 1) * 255).astype('u1')).convert('RGB').save(f'{O}/{name}.webp', quality=q, method=6), print(name, a.shape, f'{os.path.getsize(f"{O}/{name}.webp")/1024:.0f}KB'))
save1(soft(vis), 'sun'); save1(soft(np.clip(np.load(f'{D}/desk.npy').astype('f4')[::-1, :, :1], 0, 1)), 'desk')

# 格子: 物に埋まった点は、近くの埋まっていない点の値で補う
nx, ny, nz = P['size']; sh = (nx, ny, nz, 6)
pd = np.maximum(np.load(f'{D}/sky_probe.npy') + np.load(f'{D}/sun_probe.npy'), 0).reshape(*sh, 3); pl = np.maximum(np.load(f'{D}/lamp_probe.npy'), 0).mean(-1).reshape(sh)
bad = np.load(f'{D}/bad.npy').reshape(nx, ny, nz); ii = nd.distance_transform_edt(bad, sampling=P['step'], return_distances=False, return_indices=True)
pd, pl = pd[tuple(ii)], pl[tuple(ii)]
V = np.concatenate([pd, pl[..., None]], -1).transpose(3, 2, 1, 0, 4)  # 向き, z, y, x
raw = gzip.compress(np.minimum(V, 60).astype('<f2').tobytes(), 9, mtime=0); open(f'{O}/probes.bin', 'wb').write(raw); print('格子', V.shape, f'{len(raw)/1024:.0f}KB')
json.dump({'day': round(sd, 4), 'lamp': round(sl, 4)}, open(f'{O}/light.json', 'w'))
