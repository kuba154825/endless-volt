"""Foliage atlas (8x4 tiles of 512 px), rendered from modelled leaves, needles and bark."""
import sys, os; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from evlib import *
import numpy as np
TILES = ["oak", "birch", "maple", "spruce", "pine", "acacia", "bush", "heather", "grass", "sage", "frond", "blossom", "bark", "bark_birch", "bark_pine", "rock",
         "fern", "foxglove", "umbel", "ivy", "shrub", "tallgrass", "spruce2", "broad"]
R = random.Random(3)


def outline(kind):
    if kind == "oak": return [(0, 0), (.10, .12), (.20, .22), (.13, .32), (.27, .45), (.17, .56), (.27, .72), (.15, .82), (.11, .95), (0, 1)]
    if kind == "maple": return [(0, 0), (.10, .10), (.38, .02), (.30, .22), (.52, .42), (.30, .46), (.34, .66), (.16, .62), (0, 1)]
    if kind == "ivy": kind = "maple"; return [(0, 0), (.20, .06), (.42, .16), (.28, .40), (.30, .62), (.12, .66), (0, 1)]
    if kind == "birch": return [(0, 0), (.20, .14), (.31, .32), (.22, .55), (.10, .80), (0, 1)]
    if kind == "blossom": return [(0, 0), (.30, .20), (.42, .55), (.25, .90), (0, .82)]
    return [(0, 0), (.13, .2), (.19, .45), (.13, .75), (0, 1)]


def leaves(kind, n, size, spread, m, twigs=6):
    V, F, C = [], [], []
    def leaf(p, a, tilt, s, lum):
        ol = outline(kind); k = len(V); M_ = Matrix.Translation(p) @ Matrix.Rotation(a, 4, "Z") @ Matrix.Rotation(tilt[0], 4, "X") @ Matrix.Rotation(tilt[1], 4, "Y")
        mid = [(0, y) for _, y in ol]
        for (x, y) in ol: V.append(M_ @ Vector((x * s, y * s, abs(x) * s * .35))); C.append(lum)
        for (x, y) in ol: V.append(M_ @ Vector((-x * s, y * s, abs(x) * s * .35))); C.append(lum * .93)
        for (x, y) in mid: V.append(M_ @ Vector((0, y * s, 0))); C.append(lum * 1.12)
        c = len(ol)
        for i in range(c - 1): F.append((k + 2 * c + i, k + i, k + i + 1, k + 2 * c + i + 1)); F.append((k + 2 * c + i, k + 2 * c + i + 1, k + c + i + 1, k + c + i))
    tw = []
    for t in range(twigs):
        a = (t / max(1, twigs - 1) - .5) * 2.3 + R.uniform(-.15, .15); L = spread * R.uniform(.7, 1.) * (1 - .22 * abs(a))
        base = Vector((0, -.92, 0)); end = base + Vector((math.sin(a) * L, math.cos(a) * L * 1.05 + .12, 0)); mid = base.lerp(end, .5) + Vector((R.uniform(-.1, .1), .10, 0)); tw.append([base, mid, end])
    for i in range(n):
        q = R.choice(tw); t = R.uniform(.22, 1.) ** .8; p = (1 - t) ** 2 * q[0] + 2 * t * (1 - t) * q[1] + t * t * q[2]
        d = math.atan2(-(q[2] - q[0]).x, (q[2] - q[0]).y); side = R.choice((-1, 1)); a = d + side * R.uniform(.3, 1.25)
        off = .30 * R.random() ** .7 * t if n > 1000 else .05; p = p + Vector((math.cos(a) * off * side + R.uniform(-.04, .04), math.sin(a) * off * .8 + R.uniform(-.06, .06), i / n * .25)); p.x = max(-.93, min(.93, p.x)); p.y = min(.93, p.y)
        leaf(p, a, (R.uniform(-.5, .5), R.uniform(-.6, .6)), size * R.uniform(.7, 1.15), R.uniform(.55, 1.))
    o = obj_from("lv", V, F, m, smooth=False); at = o.data.color_attributes.new("lum", "FLOAT_COLOR", "POINT")
    for i, c in enumerate(C): at.data[i].color = (c, c, c, 1)
    for q in tw: tube("tw", q, [.016, .010, .005], mat("twig", (.16, .12, .09), 0, .9), 6, 10)


def colour(o, name, C):
    at = o.data.color_attributes.new("lum", "FLOAT_COLOR", "POINT")
    for i, c in enumerate(C): at.data[i].color = (c[0], c[1], c[2], 1) if isinstance(c, tuple) else (c, c, c, 1)


def fern(m):
    """one frond, base at the bottom, pinnae with toothed edges"""
    V, F, C = [], [], []
    tube("tw", [(0, -.98, 0), (.03, -.2, 0), (0, .96, 0)], .012, mat("twig", (.10, .12, .05), 0, .9), 5, 10)
    for i in range(34):
        t = i / 33; y = -.84 + 1.76 * t; L = .92 * math.sin(math.pi * min(1, .14 + t * .90)) ** .8 * (1 - .35 * t)
        for sd in (-1, 1):
            for j in range(11):
                u = (j + .5) / 11; c = Vector((sd * L * u, y + L * u * .34, .02 * sd)); r = .060 * (1 - u * .72) * (.5 + L); a = sd * (1.15); k = len(V); lum = R.uniform(.55, 1.) * (.7 + .3 * t)
                for q in (-1, 1): d = Vector((sd * .35, q * 1., 0)).normalized() * r * 1.5; e = Vector((d.y, -d.x, 0)) * .36; V += [c, c + d * .5 + e, c + d, c + d * .5 - e]; C += [lum * .8, lum, lum * 1.1, lum]; F.append((k, k + 1, k + 2, k + 3)); k += 4
    o = obj_from("fern", V, F, m, smooth=False); colour(o, "lum", C)


def flowers(m, kind):
    V, F, C = [], [], []
    def blob(c, r, col, n=6):
        k = len(V); V.append(c + Vector((0, 0, r * .6))); C.append(tuple(min(1, x * 1.25) for x in col))
        for i in range(n): a = i / n * 6.283; V.append(c + Vector((math.cos(a) * r, math.sin(a) * r * 1.15, 0))); C.append(col)
        for i in range(n): F.append((k, k + 1 + i, k + 1 + (i + 1) % n))
    for st in range(9 if kind == "foxglove" else 13):
        x = R.uniform(-.75, .75); h = R.uniform(.9, 1.85); lean = R.uniform(-.14, .14); tube("tw", [(x, -.98, 0), (x + lean * .4, -.98 + h * .5, 0), (x + lean, -.98 + h, 0)], .010, mat("stem", (.09, .15, .035), 0, .9), 5, 8)
        base = R.choice([(.62, .20, .46), (.72, .30, .52), (.50, .22, .62)]) if kind == "foxglove" else R.choice([(.80, .78, .70), (.78, .62, .18), (.55, .36, .72)])
        if kind == "foxglove":
            for i in range(24): t = i / 24; y = -.98 + h * (.42 + .56 * t); blob(Vector((x + lean * (.4 + .6 * t) + R.uniform(-.055, .055) * (1 - t * .6), y, .1 + R.random() * .05)), .046 * (1 - t * .62), tuple(c * R.uniform(.7, 1.1) for c in base))
        else:
            for i in range(26): a = R.uniform(0, 6.28); r = .13 * math.sqrt(R.random()); blob(Vector((x + lean + math.cos(a) * r, -.98 + h + math.sin(a) * r * .45, .1 + R.random() * .05)), .026, tuple(c * R.uniform(.75, 1.1) for c in base), 5)
    for i in range(60):
        x = R.uniform(-.8, .8); a = R.uniform(-.9, .9); L = R.uniform(.25, .62); w = .035; b = Vector((x, -.98, R.random() * .08)); d = Vector((math.sin(a), math.cos(a), 0)); e = Vector((d.y, -d.x, 0)) * w; g = R.uniform(.7, 1.1); k = len(V); V += [b, b + d * L * .5 + e, b + d * L, b + d * L * .5 - e]; C += [(.045 * g, .085 * g, .02 * g)] * 2 + [(.09 * g, .15 * g, .04 * g)] * 2; F.append((k, k + 1, k + 2, k + 3))
    o = obj_from("fl", V, F, m, smooth=False); colour(o, "lum", C)


def needles(m, kind):
    V, F, C = [], [], []
    def ned(p, a, L, w, z, lum):
        k = len(V); d = Vector((math.sin(a), math.cos(a), 0)); s = Vector((d.y, -d.x, 0)) * w
        V.extend([p - s, p + s, p + d * L * .7 + s * .8 + Vector((0, 0, z)), p + d * L + Vector((0, 0, z)), p + d * L * .7 - s * .8 + Vector((0, 0, z))]); C.extend([lum * .7, lum * .7, lum, lum * 1.1, lum]); F.append((k, k + 1, k + 2, k + 3, k + 4))
    if kind == "spruce2":
        axes = [((0, -.97), (R.uniform(-.05, .05), .95), 1.)]
        for i in range(15):
            t = i / 14; y = -.86 + t * 1.62
            for s in (-1, 1):
                if R.random() < .16: continue
                L = (.66 * (1 - t) ** .7 + .10) * R.uniform(.55, 1.15); axes.append(((0, y + R.uniform(-.04, .04)), (s * L * .80, y + L * R.uniform(.25, .75)), .7))
                if R.random() < .6: axes.append(((s * L * .42, y + L * .24), (s * L * R.uniform(.5, .8), y + L * R.uniform(.55, 1.0)), .5))
        for (a, b, k) in axes:
            a, b = Vector((*a, 0)), Vector((*b, 0)); n = int((b - a).length * 135); dr = math.atan2((b - a).x, (b - a).y); tube("tw", [a, b], .008 * k, mat("twig", (.13, .09, .06), 0, .9), 5)
            for i in range(n):
                t = (i + R.random()) / n; ned(a.lerp(b, t), dr + R.choice((-1, 1)) * R.uniform(.35, 1.05) * (1 - .5 * t), R.uniform(.055, .095), .0052, R.uniform(-.02, .05), R.uniform(.4, 1.))
    elif kind == "spruce":
        axes = [((0, -.97), (0, .96), 1.)]
        for i in range(17):
            t = i / 16; y = -.90 + t * 1.66
            for s in (-1, 1): L = .80 * (1 - t) ** .75 + .10; axes.append(((0, y), (s * L * .94, y + L * .52), .75))
        for (a, b, k) in axes:
            a, b = Vector((*a, 0)), Vector((*b, 0)); n = int((b - a).length * 105); dr = math.atan2((b - a).x, (b - a).y); tube("tw", [a, b], .009 * k, mat("twig", (.16, .12, .09), 0, .9), 5)
            for i in range(n):
                t = (i + R.random()) / n; ned(a.lerp(b, t), dr + R.choice((-1, 1)) * R.uniform(.45, .95) * (1 - .4 * t), R.uniform(.085, .13), .0062, R.uniform(-.02, .05), R.uniform(.5, 1.))
    else:
        for c in range(11):
            a0 = (c / 10 - .5) * 2.6; L0 = R.uniform(.45, 1.15); c0 = Vector((math.sin(a0) * L0 * .75, -.75 + math.cos(a0) * L0 * 1.12, 0)); tube("tw", [(0, -.96, 0), c0 * .55 + Vector((0, -.4, 0)), c0], .013, mat("twig", (.20, .13, .08), 0, .9), 5, 8)
            for i in range(170): ned(c0 + Vector((R.uniform(-.03, .03), R.uniform(-.09, .05), 0)), a0 * .8 + R.gauss(0, .72), R.uniform(.24, .40), .0058, R.uniform(-.03, .1), R.uniform(.45, 1.))
    o = obj_from("nd", V, F, m, smooth=False); at = o.data.color_attributes.new("lum", "FLOAT_COLOR", "POINT")
    for i, c in enumerate(C): at.data[i].color = (c, c, c, 1)


def blades(m, kind):
    V, F, C = [], [], []
    n = {"grass": 70, "heather": 46, "sage": 60, "frond": 26, "tallgrass": 120}[kind]
    for i in range(n):
        x = R.uniform(-.62, .62) * (1 if "grass" in kind else .5); a = x * 1.1 + R.uniform(-.35, .35); L = R.uniform(.9, 1.85) * (1 - .25 * abs(x)); w = {"grass": .017, "heather": .011, "sage": .010, "frond": .030, "tallgrass": .010}[kind]; lum = R.uniform(.45, 1.); k = len(V); seg = 7
        for s in range(seg + 1):
            t = s / seg; b = a + t * t * (.55 if kind != "sage" else .15) * (1 if a > 0 else -1); p = Vector((x + math.sin(b) * L * t * .75, -.97 + math.cos(b * .8) * L * t, i / n * .2)); sd = Vector((math.cos(b), -math.sin(b), 0)) * w * (1 - t ** 1.6 * .92)
            V.extend([p - sd, p + sd]); C.extend([lum * (.5 + .6 * t)] * 2)
        for s in range(seg): F.append((k + 2 * s, k + 2 * s + 1, k + 2 * s + 3, k + 2 * s + 2))
        if "grass" not in kind:
            for q in range(26 if kind != "frond" else 34):
                t = R.uniform(.25, 1.) if kind != "frond" else q / 34; b = a + t * t * .5 * (1 if a > 0 else -1); p = Vector((x + math.sin(b) * L * t * .75, -.97 + math.cos(b * .8) * L * t, i / n * .2 + .02)); r = {"heather": .022, "sage": .030, "frond": .10 * (1 - t * .7)}[kind]; e = b + R.choice((-1, 1)) * (R.uniform(.5, 1.3) if kind != "frond" else 1.); k = len(V)
                d = Vector((math.sin(e), math.cos(e), 0)) * r * 1.5; s_ = Vector((math.cos(e), -math.sin(e), 0)) * r * (.45 if kind != "frond" else .22); V.extend([p, p + d * .5 + s_, p + d, p + d * .5 - s_]); C.extend([lum * .8, lum, lum * 1.1, lum]); F.append((k, k + 1, k + 2, k + 3))
    o = obj_from("bl", V, F, m, smooth=False); at = o.data.color_attributes.new("lum", "FLOAT_COLOR", "POINT")
    for i, c in enumerate(C): at.data[i].color = (c, c, c, 1)


def noise_tex(kind):
    n = 512; rng = np.random.default_rng(9); 
    def fb(fx, fy, o=5, s=0):
        r = np.random.default_rng(s); out = np.zeros((n, n)); a = 1.; tot = 0
        for k in range(o):
            gx, gy = fx * 2 ** k, fy * 2 ** k; g = r.random((gy, gx)); X = np.linspace(0, gx, n, endpoint=False); Y = np.linspace(0, gy, n, endpoint=False); xi, yi = X.astype(int), Y.astype(int); u = X - xi; v = (Y - yi)[:, None]; u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v)
            f = lambda i, j: g[np.ix_((yi + j) % gy, (xi + i) % gx)]
            out += a * ((f(0, 0) * (1 - u) + f(1, 0) * u) * (1 - v) + (f(0, 1) * (1 - u) + f(1, 1) * u) * v); tot += a; a *= .55
        return out / tot
    if kind == "rock": a = fb(4, 4); b = fb(10, 3, 4, 2); c = .62 + .75 * (a - .5) + .5 * (b - .5); crack = np.clip(np.abs(fb(5, 5, 4, 8) - .5) * 14, 0, 1); c = c * (.62 + .38 * crack); rgb = np.stack([c, c * .98, c * .95], -1)
    elif kind == "bark_birch": a = fb(3, 3); d = (fb(5, 46, 3, 3) > .66) * 1.; k = (fb(4, 6, 3, 6) > .70) * 1.; c = np.clip(.80 + .25 * (a - .5) - .62 * d - .6 * k, .06, 1); rgb = np.stack([c, c * .97, c * .92], -1)
    else:
        r = np.abs(fb(16, 3, 5, 5) - .5) * 2; c = .24 + 1.0 * r ** .8 + .3 * (fb(8, 8, 4, 6) - .5); t = (1, .82, .66) if kind == "bark" else (1.15, .72, .50); rgb = np.stack([c * t[0], c * t[1], c * t[2]], -1) * .52
    return np.concatenate([np.clip(rgb, 0, 1), np.ones((n, n, 1))], -1)


reset(); S = 512; atlas = np.zeros((S * 4, S * 8, 4), np.float32)
for i, k in enumerate(TILES):
    if k in ("bark", "bark_birch", "bark_pine", "rock"): px = noise_tex(k)
    else:
        reset(); w = bpy.data.worlds.new("w"); bpy.context.scene.world = w; w.use_nodes = True; next(n for n in w.node_tree.nodes if n.type == "BACKGROUND").inputs[0].default_value = (1, 1, 1, 1); next(n for n in w.node_tree.nodes if n.type == "BACKGROUND").inputs[1].default_value = .75
        m = mat("leaf", (.8, .8, .8), 0, .6, double=True); at = m.node_tree.nodes.new("ShaderNodeVertexColor"); at.layer_name = "lum"; m.node_tree.links.new(at.outputs[0], node(m, "BSDF_PRINCIPLED").inputs["Base Color"])
        if k in ("spruce", "pine", "spruce2"): needles(m, k)
        elif k == "fern": fern(m)
        elif k in ("foxglove", "umbel"): flowers(m, k)
        elif k in ("grass", "heather", "sage", "frond", "tallgrass"): blades(m, k)
        else: leaves(k, {"oak": 1500, "birch": 1700, "maple": 1400, "acacia": 620, "bush": 1500, "blossom": 430, "ivy": 420, "shrub": 2000, "broad": 70}[k], {"oak": .092, "birch": .070, "maple": .092, "acacia": .115, "bush": .080, "blossom": .125, "ivy": .13, "shrub": .056, "broad": .62}[k], 1.62, m, 13)
        sl = bpy.data.lights.new("s", "SUN"); sl.energy = 1.0; so = link(bpy.data.objects.new("s", sl)); so.rotation_euler = (.5, .4, 0)
        bpy.context.scene.view_settings.view_transform = "Standard"
        p = os.path.join(ROOT, ".tmp", "leaf.png"); render(p, (0, 0, 5), (0, .0001, 0), 50, (S, S), 24, ortho=2.0, transparent=True)
        im = bpy.data.images.load(p, check_existing=False); px = np.array(im.pixels[:], np.float32).reshape(S, S, 4); bpy.data.images.remove(im)
        # bleed colour under transparent texels so that mip levels do not darken
        a = px[..., 3:4]; rgb = px[..., :3]; col = (rgb * a).sum((0, 1)) / max(1e-6, a.sum()); acc, wt = rgb * (a > .5), (a > .5) * 1.
        for r in (1, 2, 4, 8, 16):
            for ax in (0, 1):
                acc = acc + np.roll(acc, r, ax) + np.roll(acc, -r, ax); wt = wt + np.roll(wt, r, ax) + np.roll(wt, -r, ax)
        fill = np.where(wt > 0, acc / np.maximum(wt, 1e-6), col); px = np.concatenate([np.where(a > .5, rgb, fill), a], -1)
        px[:3, :, 3] = 0; px[-3:, :, 3] = 0; px[:, :3, 3] = 0; px[:, -3:, 3] = 0
    y, x = 3 - i // 8, i % 8; atlas[y * S:(y + 1) * S, x * S:(x + 1) * S] = px
reset(); im = bpy.data.images.new("foliage", S * 8, S * 4, alpha=True); im.pixels = atlas.ravel(); im.filepath_raw = os.path.join(TEX, "foliage.png"); im.file_format = "PNG"; im.save(); print("atlas done")
