"""Tileable detail normal maps baked from real high-poly geometry (leather grain, weave, carpet, tyre, perforation)."""
import sys, os; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from evlib import *
import numpy as np


def bake_tile(name, height, amp, n=320, res=512):
    """height(x, y) in 0..1 must tile on the unit square."""
    reset(); gpu()
    ext = .12; k = int(n * (1 + 2 * ext)); g = np.linspace(-ext, 1 + ext, k)
    X, Y = np.meshgrid(g, g); Z = height(X % 1, Y % 1) * amp
    V = np.stack([X - .5, Y - .5, Z], -1).reshape(-1, 3); i = np.arange(k * k).reshape(k, k)
    F = np.stack([i[:-1, :-1], i[:-1, 1:], i[1:, 1:], i[1:, :-1]], -1).reshape(-1, 4)
    hi = obj_from("hi", V.tolist(), F.tolist())
    lo = obj_from("lo", [(-.5, -.5, 0), (.5, -.5, 0), (.5, .5, 0), (-.5, .5, 0)], [(0, 1, 2, 3)], None, False, [(0, 0), (1, 0), (1, 1), (0, 1)])
    img = bpy.data.images.new(name, res, res, float_buffer=False); img.colorspace_settings.name = "Non-Color"
    m = bpy.data.materials.new("b"); m.use_nodes = True; t = m.node_tree.nodes.new("ShaderNodeTexImage"); t.image = img; m.node_tree.nodes.active = t
    lo.data.materials.append(m)
    s = bpy.context.scene; s.cycles.samples = 4
    select([hi, lo], lo)
    bpy.ops.object.bake(type="NORMAL", use_selected_to_active=True, cage_extrusion=.2, margin=0)
    img.filepath_raw = os.path.join(TEX, name + ".png"); img.file_format = "PNG"; img.save()
    print("baked", name)


rng = np.random.default_rng(4)
def cells(count, seed, second=False):
    P = np.random.default_rng(seed).random((count, 2))
    P = np.concatenate([P + (i, j) for i in (-1, 0, 1) for j in (-1, 0, 1)])
    P = P[(P > -.25).all(1) & (P < 1.25).all(1)]
    def f(X, Y):
        q = np.stack([X.ravel(), Y.ravel()], 1); d1 = np.full(len(q), 9.); d2 = d1.copy()
        for p in P:
            d = ((q - p) ** 2).sum(1); m = d < d1; d2 = np.where(m, d1, np.minimum(d2, d)); d1 = np.where(m, d, d1)
        return (np.sqrt(d1).reshape(X.shape), np.sqrt(d2).reshape(X.shape))
    return f
A, B = cells(420, 1), cells(1500, 2)
def leather(X, Y):
    a1, a2 = A(X, Y); b1, b2 = B(X, Y)
    return np.clip((a2 - a1) * 26, 0, 1) ** .6 * .75 + np.clip((b2 - b1) * 45, 0, 1) ** .7 * .25
def weave(X, Y):
    n = 16; u, v = X * n, Y * n; s = ((np.floor(u) + np.floor(v)) % 2)
    a = np.sin((u % 1) * np.pi) ** .6; b = np.sin((v % 1) * np.pi) ** .6
    return np.where(s > 0, a * .65 + .35 * b * (np.cos((v % 1 - .5) * 3) ** 2), b * .65 + .35 * a * (np.cos((u % 1 - .5) * 3) ** 2))
C = cells(1600, 5)
def carpet(X, Y):
    a, _ = C(X, Y); return np.clip(1 - a * 38, 0, 1) ** .7
def perf(X, Y):
    n = 14; u = (X * n) % 1 - .5; v = (Y * n + .5 * (np.floor(X * n) % 2)) % 1 - .5
    a1, a2 = A(X, Y); return 1 - np.clip((.20 - np.hypot(u, v)) * 14, 0, 1) - .12 * (1 - np.clip((a2 - a1) * 26, 0, 1))
def tyre(X, Y):
    # U repeats 24x around the tyre, V across from inner to outer sidewall
    v = Y; tread = (v > .28) & (v < .72)
    s = X + .35 * np.abs(v - .5) * 2
    sipe = np.abs(((s * 3) % 1) - .5) < .055; block = np.abs(((s * 1) % 1) - .5) < .10
    shoulder = (np.abs(v - .5) > .13)
    h = np.where(tread, 1 - .6 * (sipe & shoulder) - .9 * (block & shoulder) - .35 * (sipe & ~shoulder & (np.abs(v - .5) > .03)), .8)
    side = ~tread; rib = .5 + .5 * np.sin(X * 2 * np.pi * 6); band = ((v < .20) & (v > .12)) | ((v > .80) & (v < .88))
    return np.where(side & band, .8 + .15 * (rib > .5), h)
if __name__ == "__main__" or True:
    bake_tile("n_leather", leather, .010); bake_tile("n_weave", weave, .016); bake_tile("n_carpet", carpet, .02); bake_tile("n_perf", perf, .014); bake_tile("n_tyre", tyre, .018, 400)
