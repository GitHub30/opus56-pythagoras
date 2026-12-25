# 静止物の光を Cycles で焼き込む。  python bake.py <書き出し先> <層: sky|sun|lamp|direct> <縮小率> <サンプル数> [スレッド数]
#   sky 空の光  sun 太陽の照り返し(間接光だけ)  lamp 電球  direct 太陽が直接見えている割合(0〜1)
import bpy, json, sys, time, os
import numpy as np
from mathutils import Vector, Matrix
from mathutils.bvhtree import BVHTree

D, layer, scale, spp = sys.argv[1], sys.argv[2], float(sys.argv[3]), int(sys.argv[4])
threads = int(sys.argv[5]) if len(sys.argv) > 5 else 0
S = json.load(open(f'{D}/scene.json')); L = S['light']
load = lambda n, t: np.fromfile(f'{D}/{n}.bin', dtype=t)
P, N, UV, I, SL = load('pos', 'f4').reshape(-1, 3), load('nrm', 'f4').reshape(-1, 3), load('uv', 'f4').reshape(-1, 2), load('idx', 'u4').reshape(-1, 3), load('slot', 'u2')
to = lambda a: np.stack([a[:, 0], -a[:, 2], a[:, 1]], 1)  # y が上 → z が上
vec = lambda v: Vector((v[0], -v[2], v[1]))

bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
sc.render.engine = 'CYCLES'; cy = sc.cycles
cy.device = 'CPU'; cy.samples = spp; cy.use_adaptive_sampling = False; cy.use_denoising = False
cy.max_bounces = 7; cy.diffuse_bounces = 6; cy.glossy_bounces = 2; cy.transmission_bounces = 0
cy.caustics_reflective = False; cy.caustics_refractive = False; cy.sample_clamp_indirect = 12; cy.sample_clamp_direct = 0
if threads: sc.render.threads_mode = 'FIXED'; sc.render.threads = threads
sc.world = bpy.data.worlds.new('w'); sc.world.use_nodes = True
sc.world.node_tree.nodes['Background'].inputs[1].default_value = 0

def mesh(name, P, N, UV, I, slots, mats):
    me = bpy.data.meshes.new(name); n, t = len(P), len(I)
    me.vertices.add(n); me.vertices.foreach_set('co', P.astype('f4').ravel())
    me.loops.add(t * 3); me.loops.foreach_set('vertex_index', I.astype('i4').ravel())
    me.polygons.add(t); me.polygons.foreach_set('loop_start', np.arange(0, t * 3, 3, dtype='i4')); me.polygons.foreach_set('loop_total', np.full(t, 3, 'i4'))
    me.polygons.foreach_set('material_index', slots.astype('i4')); me.polygons.foreach_set('use_smooth', np.ones(t, bool))
    lay = me.uv_layers.new(name='lm'); lay.data.foreach_set('uv', UV[I.ravel()].astype('f4').ravel())
    for m in mats: me.materials.append(m)
    me.update(); me.validate(clean_customdata=False)
    if N is not None: me.normals_split_custom_set_from_vertices(N)
    ob = bpy.data.objects.new(name, me); sc.collection.objects.link(ob); return ob

W, H = int(L['ATLAS']['width'] * scale), int(L['ATLAS']['height'] * scale)
img = bpy.data.images.new('lm', W, H, float_buffer=True, alpha=True); img.colorspace_settings.name = 'Non-Color'
mats = []
def material(name, color, image):
    m = bpy.data.materials.new(name); m.use_nodes = True; nt = m.node_tree; nt.nodes.clear()
    o = nt.nodes.new('ShaderNodeOutputMaterial'); b = nt.nodes.new('ShaderNodeBsdfDiffuse'); b.inputs[0].default_value = (*((1, 1, 1) if layer == 'direct' else color), 1)
    if layer == 'direct':  # 面の向きを太陽の方向にそろえると、cosθ を含まない「見えている割合」がそのまま出る
        g = nt.nodes.new('ShaderNodeCombineXYZ'); d = vec(L['SUN']).normalized()
        for i in range(3): g.inputs[i].default_value = d[i]
        nt.links.new(g.outputs[0], b.inputs['Normal'])
    nt.links.new(b.outputs[0], o.inputs[0]); t = nt.nodes.new('ShaderNodeTexImage'); t.image = image; nt.nodes.active = t; t.select = True
    return m
for s in S['slots']:
    c = [x * (0.55 if s['cls'] == 1 else 1) for x in s['color']]  # 金属は鏡面なので、散らす光は控えめに
    mats.append(material(s['name'], c, img))
t0 = time.time()
ob = mesh('scene', to(P), to(N), UV, I, SL, mats)

# --- 光源 ---
w = L['WINDOW']
if layer == 'sky':
    a = bpy.data.lights.new('sky', 'AREA'); a.shape = 'RECTANGLE'
    dy, dz = 144.0, 160.0; a.size, a.size_y = dz, dy
    A = dy * dz; m = max(L['SKY_L']); a.color = [c / m for c in L['SKY_L']]; a.energy = m * A * np.pi  # 面光源: 放射輝度 = energy/(π A)
    o = bpy.data.objects.new('sky', a); sc.collection.objects.link(o)
    o.matrix_world = Matrix.Translation(vec([w['x'] - 7, 86.0, -32.0])) @ Vector((1, 0, 0)).to_track_quat('-Z', 'Y').to_matrix().to_4x4() @ Matrix.Identity(4)
elif layer in ('sun', 'direct'):
    a = bpy.data.lights.new('sun', 'SUN'); m = max(L['SUN_L']) if layer == 'sun' else 1; a.color = [c / m for c in L['SUN_L']] if layer == 'sun' else (1, 1, 1); a.energy = m * np.pi; a.angle = 0.0093
    o = bpy.data.objects.new('sun', a); sc.collection.objects.link(o); o.rotation_mode = 'QUATERNION'; o.rotation_quaternion = (-vec(L['SUN'])).to_track_quat('-Z', 'Y')
else:
    a = bpy.data.lights.new('lamp', 'POINT'); a.shadow_soft_size = 1.1; a.color = (1, 1, 1); a.energy = L['LAMP_I'] * 4 * np.pi * np.pi / np.pi
    a.energy = L['LAMP_I'] * 4 * np.pi ** 2  # 点光源: 放射強度 I = energy/(4π²)
    o = bpy.data.objects.new('lamp', a); sc.collection.objects.link(o); o.location = vec(S['bulb'])

flt = {'INDIRECT'} if layer == 'sun' else {'DIRECT'} if layer == 'direct' else {'DIRECT', 'INDIRECT'}
def bake(target, image, samples, margin):
    cy.samples = samples
    for x in bpy.data.objects: x.select_set(False)
    target.select_set(True); bpy.context.view_layer.objects.active = target
    bpy.ops.object.bake(type='DIFFUSE', pass_filter=flt, margin=margin, margin_type='EXTEND', use_clear=True)
    px = np.empty(image.size[0] * image.size[1] * 4, 'f4'); image.pixels.foreach_get(px)
    return px.reshape(image.size[1], image.size[0], 4)

def visible(target, image):
    """影ありを影なしで割って「見えている割合」にする(Cycles が法線の傾きに応じて入れる減光を打ち消す)"""
    v = bake(target, image, spp, 0); a.use_shadow = False; full = bake(target, image, 4, 0); a.use_shadow = True
    v[..., :3] = np.where(full[..., :1] > 0.02, v[..., :1] / np.maximum(full[..., :1], 0.02), 0); return v

t1 = time.time(); px = visible(ob, img) if layer == 'direct' else bake(ob, img, spp, 0); print(f'{layer}: 準備 {t1-t0:.0f}s 焼き込み {W}x{H} {spp}spp {time.time()-t1:.0f}s', flush=True)
np.save(f'{D}/{layer}.npy', px.astype('f2'))

if layer == 'direct':  # 机の天板だけは、影の輪郭がよく見えるので専用の細かい地図にする
    k = L['DESKMAP']; dw, dh = int(k['width'] * scale), int(k['height'] * scale); x, z = k['w'] / 2, k['d'] / 2
    Id = bpy.data.images.new('desk', dw, dh, float_buffer=True, alpha=True); Id.colorspace_settings.name = 'Non-Color'
    pl = mesh('deskmap', to(np.array([[-x, 0.004, -z], [x, 0.004, -z], [x, 0.004, z], [-x, 0.004, z]], 'f4')), None, np.array([[0, 1], [1, 1], [1, 0], [0, 0]], 'f4'), np.array([[0, 2, 1], [0, 3, 2]]), np.zeros(2, 'i4'), [material('d', (1, 1, 1), Id)])
    for f in ('visible_diffuse', 'visible_glossy', 'visible_transmission', 'visible_volume_scatter', 'visible_shadow', 'visible_camera'): setattr(pl, f, False)
    t2 = time.time(); np.save(f'{D}/desk.npy', visible(pl, Id).astype('f2')); print(f'direct: 机 {dw}x{dh} {time.time()-t2:.0f}s', flush=True); sys.exit(0)

# --- 明るさの格子: 各点に 6 方向の極小の面を置き、その面が受ける光を測る ---
pr = L['PROBES']; nx, ny, nz = pr['size']; n = nx * ny * nz
gx, gy, gz = np.meshgrid(np.arange(nx), np.arange(ny), np.arange(nz), indexing='ij')
C = np.stack([pr['min'][0] + gx * pr['step'][0], pr['min'][1] + gy * pr['step'][1], pr['min'][2] + gz * pr['step'][2]], -1).reshape(-1, 3)
dirs = np.array([[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]], 'f4')
Ip = bpy.data.images.new('pr', n // 32 * 1 if False else 512, -(-n * 6 // 512), float_buffer=True, alpha=True); Ip.colorspace_settings.name = 'Non-Color'
iw, ih = Ip.size; V, U, T = [], [], []; e = 0.02
k = np.arange(n * 6); c = np.repeat(C, 6, 0); d = np.tile(dirs, (n, 1)); a = np.where(np.abs(d[:, 1:2]) > 0.5, [[1, 0, 0]], [[0, 1, 0]]).astype('f4'); u = np.cross(a, d); v = np.cross(d, u)
corners = [(-1, -1), (1, -1), (1, 1), (-1, 1)]
VV = np.stack([c + (u * s + v * t) * e + d * e for s, t in corners], 1).reshape(-1, 3)
cu, cv = (k % iw), (k // iw)
UU = np.stack([np.stack([(cu + 0.5 + s * 0.499) / iw, (cv + 0.5 + t * 0.499) / ih], 1) for s, t in corners], 1).reshape(-1, 2)
q = k[:, None] * 4; TT = np.concatenate([q + [0, 1, 2], q + [0, 2, 3]], 1).reshape(-1, 3)
po = mesh('probes', to(VV), None, UU, TT, np.zeros(len(TT), 'i4'), [material('p', (0.8, 0.8, 0.8), Ip)])
for f in ('visible_diffuse', 'visible_glossy', 'visible_transmission', 'visible_volume_scatter', 'visible_shadow', 'visible_camera'): setattr(po, f, False)
t2 = time.time(); pp = bake(po, Ip, max(64, spp * 4), 0).reshape(-1, 4)[: n * 6, :3].reshape(n, 6, 3); print(f'{layer}: 格子 {n} 点 {time.time()-t2:.0f}s', flush=True)
np.save(f'{D}/{layer}_probe.npy', pp.astype('f4'))
if layer == 'sky':  # 物の内側に埋まった点を見つける
    bvh = BVHTree.FromPolygons([tuple(x) for x in to(P)], [tuple(x) for x in I.tolist()])
    rays = [Vector((x, y, z)).normalized() for x in (-1, 0, 1) for y in (-1, 0, 1) for z in (-1, 0, 1) if (x, y, z) != (0, 0, 0)]
    bad = np.zeros(n, bool)
    for i, p in enumerate(to(C)):
        b = 0; near = 1e9
        for r in rays:
            h = bvh.ray_cast(Vector(p), r)
            if h[0] is not None and h[1].dot(r) > 0: b += 1
        bad[i] = b >= 7
    np.save(f'{D}/bad.npy', bad); print('埋まった点', bad.sum(), '/', n)
