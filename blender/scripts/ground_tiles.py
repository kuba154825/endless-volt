"""Tileable 1024 px ground materials. Colour (alpha = height) and normal (blue = occlusion).
Forest floor, moss and meadow are rendered from scattered leaf, twig and blade geometry; rock, asphalt and dirt are synthesised."""
import sys, os; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from evlib import *
import numpy as np
N = 1024; OUTT = os.path.join(TEX, "ground"); os.makedirs(OUTT, exist_ok=True)


def fb(fx, fy, o=5, seed=0, gain=.55, ridge=False, n=N):
    r = np.random.default_rng(seed); out = np.zeros((n, n)); a = 1.; tot = 0
    for k in range(o):
        gx, gy = fx * 2 ** k, fy * 2 ** k; g = r.random((gy, gx)); X = np.linspace(0, gx, n, endpoint=False); Y = np.linspace(0, gy, n, endpoint=False); xi, yi = X.astype(int), Y.astype(int); u = X - xi; v = (Y - yi)[:, None]; u = u ** 3 * (u * (u * 6 - 15) + 10); v = v ** 3 * (v * (v * 6 - 15) + 10); f = lambda i, j: g[np.ix_((yi + j) % gy, (xi + i) % gx)]
        q = (f(0, 0) * (1 - u) + f(1, 0) * u) * (1 - v) + (f(0, 1) * (1 - u) + f(1, 1) * u) * v; out += a * (1 - np.abs(q * 2 - 1) if ridge else q); tot += a; a *= gain
    return out / tot


def cells(c, seed):
    """tileable worley on a jittered c x c grid: distance to nearest, second nearest, cell id"""
    r = np.random.default_rng(seed); J = r.random((c, c, 2)); I = r.random((c, c)); g = np.arange(N) / N * c; X, Y = np.meshgrid(g, g); xi, yi = X.astype(int), Y.astype(int); d1 = np.full((N, N), 9.); d2 = d1.copy(); idn = np.zeros((N, N))
    for j in (-1, 0, 1):
        for i in (-1, 0, 1):
            cx, cy = (xi + i) % c, (yi + j) % c; d = np.hypot(xi + i + J[cy, cx, 0] - X, yi + j + J[cy, cx, 1] - Y); m = d < d1; d2 = np.where(m, d1, np.minimum(d2, d)); idn = np.where(m, I[cy, cx], idn); d1 = np.where(m, d, d1)
    return d1, d2, idn


def blur(a, r):
    for ax in (0, 1):
        c = np.zeros_like(a)
        for k in range(-r, r + 1): c += np.roll(a, k, ax)
        a = c / (2 * r + 1)
    return a


def write(name, rgb, h, k):
    gx = (np.roll(h, 1, 1) - np.roll(h, -1, 1)) * k; gy = (np.roll(h, 1, 0) - np.roll(h, -1, 0)) * k; l = np.sqrt(gx * gx + gy * gy + 1); ao = np.clip(1 - (blur(h, 9) - h) * 3.2, .25, 1); h = (h - h.min()) / max(1e-6, h.max() - h.min())
    for suf, px in (("c", np.dstack([np.clip(rgb, 0, 1), h])), ("n", np.dstack([gx / l * .5 + .5, gy / l * .5 + .5, ao, np.ones_like(h)]))):
        im = bpy.data.images.new(name + suf, N, N, alpha=True); im.colorspace_settings.name = "Non-Color"; im.pixels = px.astype(np.float32).ravel(); im.filepath_raw = os.path.join(OUTT, f"{name}_{suf}.png"); im.file_format = "PNG"; im.save(); bpy.data.images.remove(im)
srgb = lambda c: np.where(c < .0031, c * 12.92, 1.055 * np.maximum(c, 1e-6) ** (1 / 2.4) - .055)
mixc = lambda a, b, t: np.asarray(a) * (1 - t[..., None]) + np.asarray(b) * t[..., None]


def rock():
    d1, d2, i1 = cells(5, 1); e1, e2, i2 = cells(13, 2); h = .55 * fb(4, 4, 6, 3, .55, True) + .30 * fb(3, 3, 6, 4); crack = np.clip((d2 - d1) * 5, 0, 1) ** .5; c2 = np.clip((e2 - e1) * 5, 0, 1) ** .6; h = h * .75 + .16 * i1 + .06 * i2 + .16 * crack + .06 * c2 + .05 * fb(64, 64, 3, 9)
    base = mixc((.150, .140, .125), (.330, .305, .270), np.clip(fb(5, 5, 6, 6) * 1.6 - .3, 0, 1)); base = mixc(base, (.300, .215, .150), np.clip(fb(3, 3, 5, 8) * 3 - 1.7, 0, 1) * .55); base *= (.45 + .55 * crack * (.6 + .4 * c2))[..., None]; lich = np.clip(fb(9, 9, 5, 12) * 5 - 3.0, 0, 1); base = mixc(base, (.36, .37, .29), lich * .45); write("rock", srgb(base), h, 46)


def asphalt():
    d1, d2, i1 = cells(150, 1); e1, e2, i2 = cells(70, 2); st = np.clip(1 - d1 * 1.7, 0, 1); big = np.clip(1 - e1 * 2.1, 0, 1); h = .5 * st + .35 * big + .4 * fb(5, 5, 5, 3); wear = fb(4, 4, 6, 5); stain = fb(3, 3, 6, 7)
    c = (.052 + .050 * i1 * st + .045 * i2 * big + .030 * (wear - .5))[..., None] * np.array([1.0, .985, .955]); c *= (.62 + .75 * stain)[..., None]; cr = np.abs(fb(3, 3, 6, 11) - .5); ck = np.clip(1 - cr * 110, 0, 1) * (fb(2, 2, 3, 13) > .5); c *= (1 - .7 * ck)[..., None]; h = h - .8 * ck; write("asphalt", srgb(c), h, 7)


def dirt():
    d1, d2, i1 = cells(38, 1); e1, e2, i2 = cells(90, 2); p = np.clip(1 - d1 * (1.7 + 2 * i1), 0, 1) ** .6 * (i1 > .45); q = np.clip(1 - e1 * 1.9, 0, 1) ** .7 * (i2 > .3); n = fb(6, 6, 6, 3); h = .7 * p + .3 * q + .5 * n; base = mixc((.085, .062, .042), (.180, .135, .092), np.clip(n * 1.8 - .4, 0, 1)); base = mixc(base, (.26, .24, .21), np.clip(p * 1.6, 0, 1) * (.35 + .5 * i1)); base = mixc(base, (.23, .205, .17), q * .45); write("dirt", srgb(base * (.7 + .5 * np.clip(h, 0, 1))[..., None]), h, 13)


LEAF = [(0, 0), (.13, .12), (.24, .30), (.20, .52), (.25, .66), (.12, .84), (0, 1)]
def scatter(name, S, build):
    """render S metres of scattered geometry, wrapped at the borders"""
    reset(); rng = random.Random(7); V, F, C = [], [], []
    def put(pts, faces, col, x, y):
        for ox in (-S, 0, S):
            for oy in (-S, 0, S):
                if not (-.35 < x + ox < S + .35 and -.35 < y + oy < S + .35): continue
                k = len(V); V.extend([(p[0] + x + ox, p[1] + y + oy, p[2]) for p in pts]); C.extend([col] * len(pts)); F.extend([tuple(k + i for i in f) for f in faces])
    def leaf(x, y, z, s, a, tx, ty, col):
        M_ = Matrix.Rotation(a, 4, "Z") @ Matrix.Rotation(tx, 4, "X") @ Matrix.Rotation(ty, 4, "Y"); L = [M_ @ Vector((u * s, (v - .5) * s, abs(u) * s * .5)) for u, v in LEAF]; Rr = [M_ @ Vector((-u * s, (v - .5) * s, abs(u) * s * .5)) for u, v in LEAF]; pts = [p + Vector((0, 0, z)) for p in L + Rr]; n = len(LEAF); put(pts, [(i, i + 1, n + i + 1, n + i) for i in range(n - 1)], col, x, y)
    def blade(x, y, z, L, w, a, bend, col):
        d = Vector((math.cos(a), math.sin(a), 0)); s = Vector((-d.y, d.x, 0)) * w; put([s * -1 + Vector((0, 0, z)), s + Vector((0, 0, z)), d * L * bend * .4 + s * .7 + Vector((0, 0, z + L * .6)), d * L * bend * .4 - s * .7 + Vector((0, 0, z + L * .6)), d * L * bend + Vector((0, 0, z + L * (1 - bend * .45)))], [(0, 1, 2, 3), (3, 2, 4)], col, x, y)
    def twig(x, y, z, L, r, a, col):
        d = Vector((math.cos(a), math.sin(a), 0)) * L / 2; s = Vector((-d.y, d.x, 0)).normalized() * r; up = Vector((0, 0, r)); put([-d - s + Vector((0, 0, z)), d - s * .5 + Vector((0, 0, z)), d + up * .7 + Vector((0, 0, z)), -d + up * 1.4 + Vector((0, 0, z)), d + s * .5 + Vector((0, 0, z)), -d + s + Vector((0, 0, z))], [(0, 1, 2, 3), (3, 2, 4, 5)], col, x, y)
    soil, sc = build(rng, leaf, blade, twig, S)
    n = 256; g = np.linspace(-.1, S + .1, n); h = soil; ix = np.clip(((g / S) % 1 * N).astype(int), 0, N - 1); k = len(V)
    for j in range(n):
        for i in range(n): V.append((g[i], g[j], float(h[ix[j], ix[i]]))); C.append(tuple(float(q) for q in sc[ix[j], ix[i]]))
    F.extend([(k + j * n + i, k + j * n + i + 1, k + (j + 1) * n + i + 1, k + (j + 1) * n + i) for j in range(n - 1) for i in range(n - 1)])
    o = obj_from("g", V, F, None, smooth=False); at = o.data.color_attributes.new("c", "FLOAT_COLOR", "POINT"); at.data.foreach_set("color", [x for c in C for x in (*c, 1.)])
    w = bpy.data.worlds.new("w"); bpy.context.scene.world = w; w.use_nodes = True; bg = next(q for q in w.node_tree.nodes if q.type == "BACKGROUND"); bg.inputs[0].default_value = (1, 1, 1, 1)
    def M_(kind):
        m = bpy.data.materials.new(kind); m.use_nodes = True; nt = m.node_tree; nt.nodes.clear(); out = nt.nodes.new("ShaderNodeOutputMaterial")
        if kind == "col": a = nt.nodes.new("ShaderNodeVertexColor"); a.layer_name = "c"; b = nt.nodes.new("ShaderNodeBsdfDiffuse"); nt.links.new(a.outputs[0], b.inputs[0])
        else:
            q = nt.nodes.new("ShaderNodeNewGeometry"); b = nt.nodes.new("ShaderNodeEmission"); mm = nt.nodes.new("ShaderNodeVectorMath"); mm.operation = "MULTIPLY_ADD"; mm.inputs[1].default_value = (.5, .5, .5) if kind == "nor" else (0, 0, 4.); mm.inputs[2].default_value = (.5, .5, .5) if kind == "nor" else (0, 0, .2); nt.links.new(q.outputs["Normal" if kind == "nor" else "Position"], mm.inputs[0]); nt.links.new(mm.outputs[0], b.inputs[0])
        nt.links.new(b.outputs[0], out.inputs[0]); return m
    R_ = {}; sc_ = bpy.context.scene; sc_.view_settings.view_transform = "Raw"; o.data.materials.append(None)
    for kind, smp in (("col", 40), ("nor", 6), ("pos", 6)):
        o.data.materials[0] = M_(kind); p = os.path.join(ROOT, ".tmp", "tile.png"); render(p, (S / 2, S / 2, 5), (S / 2, S / 2 + 1e-5, 0), 50, (N, N), smp, ortho=S); im = bpy.data.images.load(p, check_existing=False); im.colorspace_settings.name = "Non-Color"; R_[kind] = np.array(im.pixels[:], np.float32).reshape(N, N, -1)[..., :3]; bpy.data.images.remove(im)
    nor = R_["nor"] * 2 - 1; hh = R_["pos"][..., 2]; ao = np.clip(1 - (blur(hh, 8) - hh) * 5, .3, 1); hh = (hh - hh.min()) / max(1e-6, hh.max() - hh.min()); flip = np.sign(nor[..., 2:3]); nor = nor * np.where(flip == 0, 1, flip)
    for suf, px in (("c", np.dstack([srgb(np.clip(R_["col"] * 1.12, 0, 1)), hh])), ("n", np.dstack([nor[..., 0] * .5 + .5, nor[..., 1] * .5 + .5, ao, np.ones_like(hh)]))):
        im = bpy.data.images.new(name + suf, N, N, alpha=True); im.colorspace_settings.name = "Non-Color"; im.pixels = px.astype(np.float32).ravel(); im.filepath_raw = os.path.join(OUTT, f"{name}_{suf}.png"); im.file_format = "PNG"; im.save()
    print("tile", name)


def b_forest(r, leaf, blade, twig, S):
    n = fb(4, 4, 5, 3); m = np.clip(fb(3, 3, 5, 21) * 4 - 1.9, 0, 1); soil = mixc((.030, .021, .013), (.075, .050, .030), n); soil = mixc(soil, (.045, .072, .015), m)
    for _ in range(5200):
        x, y = r.uniform(0, S), r.uniform(0, S)
        if m[int(y / S * N) % N, int(x / S * N) % N] > .35: g = r.uniform(.6, 1.2); blade(x, y, .015, r.uniform(.02, .05), .004, r.uniform(0, 6.28), r.uniform(.3, .9), (.060 * g, .098 * g, .018 * g))
    for _ in range(1050):
        g = r.uniform(.45, 1.15); c = r.choice([(.150, .072, .026), (.190, .100, .034), (.105, .058, .028), (.230, .140, .042), (.085, .080, .030), (.070, .042, .024)]); leaf(r.uniform(0, S), r.uniform(0, S), .02 + r.random() * .05, r.uniform(.055, .115), r.uniform(0, 6.28), r.gauss(0, .30), r.gauss(0, .30), tuple(q * g for q in c))
    for _ in range(170): g = r.uniform(.5, 1.1); twig(r.uniform(0, S), r.uniform(0, S), .035 + .03 * r.random(), r.uniform(.08, .42), r.uniform(.003, .008), r.uniform(0, 6.28), (.095 * g, .070 * g, .048 * g))
    return n * .05 + m * .02, soil
def b_moss(r, leaf, blade, twig, S):
    n = fb(4, 4, 5, 5); q = fb(7, 7, 4, 8); soil = mixc((.022, .034, .009), (.055, .078, .018), n)
    for _ in range(26000): x, y = r.uniform(0, S), r.uniform(0, S); h = n[int(y / S * N) % N, int(x / S * N) % N]; g = r.uniform(.5, 1.25) * (.55 + h); blade(x, y, h * .10, r.uniform(.018, .045), .0042, r.uniform(0, 6.28), r.uniform(.2, .9), (.082 * g, .120 * g, .022 * g))
    for _ in range(60): g = r.uniform(.6, 1.1); leaf(r.uniform(0, S), r.uniform(0, S), .10, r.uniform(.05, .09), r.uniform(0, 6.28), r.gauss(0, .3), r.gauss(0, .3), (.17 * g, .09 * g, .03 * g))
    return n * .10 + q * .02, soil
def b_meadow(r, leaf, blade, twig, S):
    n = fb(4, 4, 5, 9); soil = mixc((.045, .040, .018), (.080, .072, .030), n)
    for _ in range(19000): x, y = r.uniform(0, S), r.uniform(0, S); h = n[int(y / S * N) % N, int(x / S * N) % N]; g = r.uniform(.5, 1.2); d = r.random() < .22 + .3 * (h - .5); blade(x, y, h * .03, r.uniform(.06, .17), .0040, r.uniform(0, 6.28), r.uniform(.4, 1.1), (.200 * g, .170 * g, .070 * g) if d else (.088 * g, .125 * g, .030 * g))
    for _ in range(130): g = r.uniform(.8, 1.2); leaf(r.uniform(0, S), r.uniform(0, S), .05, r.uniform(.03, .06), r.uniform(0, 6.28), r.gauss(0, .3), r.gauss(0, .3), (.070 * g, .115 * g, .028 * g))
    return n * .03, soil
reset(); rock(); asphalt(); dirt(); print("synth done"); scatter("forest", 1.6, b_forest); scatter("moss", 1.1, b_moss); scatter("meadow", 1.6, b_meadow)
