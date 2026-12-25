"""焼き込んだ光の雑音を取る。Blender に付いてくる OpenImageDenoise を直接呼ぶ。

展開図には別々の面が隣り合って並んでいるので、そのまま渡すと隣の面の色が混ざる。
そこで区画ごとに違う色と向きを「手がかりの画像」として渡し、区画の境目をくっきり保たせる。
"""
import ctypes, glob, os, site
import numpy as np

def _library():
    roots = site.getsitepackages(); found = [p for r in roots for p in glob.glob(f'{r}/bpy/lib/libOpenImageDenoise.so*')]
    if not found: raise RuntimeError('OpenImageDenoise が見つからない(bpy を入れた Python で実行する)')
    o = ctypes.CDLL(sorted(found)[0]); P, S, Z = ctypes.c_void_p, ctypes.c_char_p, ctypes.c_size_t
    o.oidnNewDevice.restype = P; o.oidnNewDevice.argtypes = [ctypes.c_int]; o.oidnCommitDevice.argtypes = [P]; o.oidnSetDeviceInt.argtypes = [P, S, ctypes.c_int]
    o.oidnNewFilter.restype = P; o.oidnNewFilter.argtypes = [P, S]; o.oidnSetFilterBool.argtypes = [P, S, ctypes.c_bool]
    o.oidnSetSharedFilterImage.argtypes = [P, S, P, ctypes.c_int, Z, Z, Z, Z, Z]
    for f in ('oidnCommitFilter', 'oidnExecuteFilter', 'oidnReleaseFilter', 'oidnReleaseDevice'): getattr(o, f).argtypes = [P]
    o.oidnGetDeviceError.argtypes = [P, ctypes.POINTER(S)]; o.oidnGetDeviceError.restype = ctypes.c_int
    return o

def clean(img, chart, hdr=True, threads=3):
    """img: (H, W, 1 か 3)。chart: 区画の番号 (H, W)。返り値は同じ形"""
    o = _library(); d = o.oidnNewDevice(0); o.oidnSetDeviceInt(d, b'numThreads', threads); o.oidnCommitDevice(d)
    H, W = img.shape[:2]; one = img.shape[-1] == 1; color = np.ascontiguousarray(np.repeat(img, 3, -1) if one else img, 'f4'); out = np.empty_like(color)
    r = np.random.default_rng(7); n = int(chart.max()) + 1; tint = r.uniform(0.1, 0.9, (n, 3)).astype('f4'); way = r.normal(size=(n, 3)).astype('f4'); way /= np.linalg.norm(way, axis=1, keepdims=True)
    albedo, normal = np.ascontiguousarray(tint[chart]), np.ascontiguousarray(way[chart])
    f = o.oidnNewFilter(d, b'RT')
    for name, a in ((b'color', color), (b'albedo', albedo), (b'normal', normal), (b'output', out)): o.oidnSetSharedFilterImage(f, name, a.ctypes.data, 3, W, H, 0, 0, 0)
    o.oidnSetFilterBool(f, b'hdr', hdr); o.oidnSetFilterBool(f, b'srgb', not hdr); o.oidnSetFilterBool(f, b'cleanAux', True); o.oidnCommitFilter(f); o.oidnExecuteFilter(f)
    m = ctypes.c_char_p(); e = o.oidnGetDeviceError(d, ctypes.byref(m)); o.oidnReleaseFilter(f); o.oidnReleaseDevice(d)
    if e: raise RuntimeError(f'OpenImageDenoise: {m.value}')
    return out[..., :1].copy() if one else out
