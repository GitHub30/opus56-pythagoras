# 焼き込んだ光をブラウザ用に変換する。  python encode.py <焼き込み先> <出力先> [画質]
#   day.webp   空 + 太陽の照り返し(暗い所の階調を残すため、立方根で符号化した RGB)   lamp.webp  電球の光(白黒)
#   sun.webp   太陽が直接見えている割合(白黒)   desk.webp 同じものの、机の天板専用の細かい地図
#   ranges.bin 区画ごとの明るさの範囲(day と lamp を元の値に戻すのに使う)
#   probes.bin 場所ごとの明るさ(半精度 RGBA、rgb = 昼, a = 電球。gzip)   light.json 目盛り
import sys, json, gzip, os
import numpy as np
from PIL import Image
from scipy import ndimage as nd
from oidn import clean

D, O = sys.argv[1], sys.argv[2]; q = int(sys.argv[3]) if len(sys.argv) > 3 else 92
S = json.load(open(f'{D}/scene.json')); P = S['light']['PROBES']
load = lambda n: np.load(f'{D}/{n}.npy').astype('f4')[::-1]  # 上から下へ
sky, sun, lamp = load('sky'), load('sun'), load('lamp')
mask = sky[..., 3] > 0.5; H, W = mask.shape
day = np.maximum(sky[..., :3] + sun[..., :3], 0); lam = np.maximum(lamp[..., :1], 0)

# 展開図の区画ごとに番号を振る
rects = np.frombuffer(gzip.open(f'{os.path.dirname(__file__)}/../../public/assets/charts.bin').read(), 'u2').reshape(-1, 4)
s = W / S['light']['ATLAS']['width']; cid = np.zeros((H, W), 'i4')
for i, (x, y, w, h) in enumerate(rects):
    y &= 0x7fff; cid[int(np.floor(y * s)):int(np.ceil((y + h) * s)), int(np.floor(x * s)):int(np.ceil((x + w) * s))] = i + 1
cid[~mask] = 0

# 別の物の内側に隠れた点(光がまったく届かない)は、見えている点の値で埋めておく。残すと、継ぎ目に黒い色がにじむ
seen = mask & ((day.mean(-1) > 1e-4) | (lam[..., 0] > 1e-5)); print(f'隠れた点 {(mask & ~seen).sum() / mask.sum() * 100:.1f}%')
idx = nd.distance_transform_edt(~seen, return_distances=False, return_indices=True); fill = lambda a: a[idx[0], idx[1]]
near = fill(cid); n = len(rects) + 1; own = np.where(cid > 0, cid, near); cnt = np.maximum(np.bincount(cid[seen], minlength=n), 1)

def smooth(img):
    """雑音を取り、区画ごとの平均を元の値に合わせて、明るさがずれないようにする"""
    full = fill(img); out = clean(full, near)
    for c in range(img.shape[-1]):
        a, b = (np.bincount(cid[seen], v[..., c][seen], minlength=n) / cnt for v in (full, out)); out[..., c] += (a - b)[near]
    return np.maximum(fill(out), 0)

# 8 ビットの刻みを細かく使うため、区画ごとの最小から最大までを 0〜255 に引き伸ばして記録する。元に戻すための範囲は ranges.bin に置く
r = np.random.default_rng(1); table = np.zeros((n, 8), 'f4')
def pack(img, scale, name, at):
    x = np.cbrt(np.clip(img / scale, 0, 1)); y = np.empty_like(x)
    for c in range(x.shape[-1]):
        v, k = x[..., c], cid[seen]; lo = np.full(n, 9.0, 'f4'); hi = np.zeros(n, 'f4'); np.minimum.at(lo, k, v[seen]); np.maximum.at(hi, k, v[seen]); lo = np.minimum(lo, hi); span = np.maximum(hi - lo, 0.03)
        table[:, at + c], table[:, at + 4 + c] = lo, span; y[..., c] = (v - lo[own]) / span[own]
    z = np.clip(np.round(y * 255 + r.random(y.shape[:2] + (1,)) - 0.5), 0, 255).astype('u1'); im = Image.fromarray(z.repeat(3, -1) if z.shape[-1] == 1 else z)
    im.save(f'{O}/{name}.webp', quality=q, method=6); print(name, im.size, f'{os.path.getsize(f"{O}/{name}.webp")/1024:.0f}KB', f'目盛り {scale:.2f}')
day, lam = smooth(day), smooth(lam); sd, sl = float(np.percentile(day[seen], 99.99)), float(np.percentile(lam[seen], 99.99)); pack(day, sd, 'day', 0); pack(lam, sl, 'lamp', 3)
open(f'{O}/ranges.bin', 'wb').write(gzip.compress(np.round(np.clip(table[1:], 0, 1) * 65535).astype('<u2').tobytes(), 9, mtime=0))

# 太陽が直接見えている割合
save1 = lambda a, name: (Image.fromarray(np.round(np.clip(a[..., 0], 0, 1) * 255).astype('u1')).convert('RGB').save(f'{O}/{name}.webp', quality=q, method=6), print(name, a.shape, f'{os.path.getsize(f"{O}/{name}.webp")/1024:.0f}KB'))
save1(fill(clean(fill(np.clip(load('direct')[..., :1], 0, 1)), near, False)), 'sun')
desk = np.clip(np.load(f'{D}/desk.npy').astype('f4')[::-1, :, :1], 0, 1); save1(clean(np.ascontiguousarray(desk), np.zeros(desk.shape[:2], 'i4'), False), 'desk')

# 格子: 物に埋まった点は、近くの埋まっていない点の値で補う
nx, ny, nz = P['size']; sh = (nx, ny, nz, 6)
pd = np.maximum(np.load(f'{D}/sky_probe.npy') + np.load(f'{D}/sun_probe.npy'), 0).reshape(*sh, 3); pl = np.maximum(np.load(f'{D}/lamp_probe.npy'), 0).mean(-1).reshape(sh)
bad = np.load(f'{D}/bad.npy').reshape(nx, ny, nz); ii = nd.distance_transform_edt(bad, sampling=P['step'], return_distances=False, return_indices=True)
pd, pl = pd[tuple(ii)], pl[tuple(ii)]
V = np.concatenate([pd, pl[..., None]], -1).transpose(3, 2, 1, 0, 4)  # 向き, z, y, x
raw = gzip.compress(np.minimum(V, 60).astype('<f2').tobytes(), 9, mtime=0); open(f'{O}/probes.bin', 'wb').write(raw); print('格子', V.shape, f'{len(raw)/1024:.0f}KB')
json.dump({'day': round(sd, 4), 'lamp': round(sl, 4)}, open(f'{O}/light.json', 'w'))
