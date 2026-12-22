"""Scenery kit: trees, undergrowth, rocks, road furniture, buildings and planet props.

Every mesh carries two vertex attributes read by the game's single prop shader:
  _col = rgb albedo multiplier, a = class/8  (0 solid, 1 textured, 2 deciduous leaf, 3 needle, 4 glow, 5 metal, 6 reflector, 7 rotor)
  _fx  = r leaf-drop threshold, g wind weight, b baked occlusion, a species/tint slot
"""
import sys, os; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import importlib, evlib; importlib.reload(evlib)
from evlib import *
TILES = ["oak", "birch", "maple", "spruce", "pine", "acacia", "bush", "heather", "grass", "sage", "frond", "blossom", "bark", "bark_birch", "bark_pine", "rock",
         "fern", "foxglove", "umbel", "ivy", "shrub", "tallgrass", "spruce2", "broad"]
SOLID, TEX_, LEAF, NEEDLE, GLOW, METAL, REFLECT, ROTOR = [i / 8 for i in range(8)]
R = random.Random(1)


def tuv(tile, u, v, pad=.004):
    i = TILES.index(tile); x, y = i % 8, 3 - i // 8
    u = min(max(u, 0), 1) * (1 - 2 * pad) + pad; v = min(max(v, 0), 1) * (1 - 2 * pad) + pad
    return ((x + u) / 8, (y + v) / 4)


class B:
    """Mesh accumulator with explicit normals and attributes."""
    def __init__(self): self.v, self.n, self.uv, self.c, self.fx, self.f = [], [], [], [], [], []
    def vert(self, p, n, uv, c, cls, fx): self.v.append(tuple(p)); self.n.append(tuple(n)); self.uv.append(uv); self.c.append((*c, cls)); self.fx.append(fx); return len(self.v) - 1

    def limb(self, pts, radii, tile, c=(1, 1, 1), seg=7, wind=(0, .1), vrep=None, occ=1.):
        P = [Vector(p) for p in pts]; k = len(P); rows = []; tot = sum((b - a).length for a, b in zip(P, P[1:])); L = 0
        for i, p in enumerate(P):
            t = (P[min(k - 1, i + 1)] - P[max(0, i - 1)]).normalized(); s = t.cross(Vector((.31, .95, .1))).normalized(); q = s.cross(t)
            if i: L += (p - P[i - 1]).length
            r = radii[i] if i < len(radii) else radii[-1]; row = []
            for j in range(seg + 1):
                a = j / seg * 2 * math.pi; n = s * math.cos(a) + q * math.sin(a); u = j / seg; vv = L / tot
                row.append(self.vert(p + n * r, n, tuv(tile, u, vv), c, TEX_, (0, wind[0] + (wind[1] - wind[0]) * L / tot, occ, 0)))
            rows.append(row)
        for a, b in zip(rows, rows[1:]):
            for j in range(seg): self.f.append((a[j], a[j + 1], b[j + 1], b[j]))

    def card(self, base, d, up, w, h, tile, c, cls, fx, center=None, bend=0., seg=1, blend=.8):
        """Quad strip growing from `base` along d; normals puff away from `center`."""
        d = d.normalized(); s = d.cross(up); s = s.normalized() if s.length > 1e-3 else Vector((1, 0, 0)); fn = s.cross(d); rows = []
        for i in range(seg + 1):
            t = i / seg; p = base + d * h * t - Vector((0, 0, 1)) * bend * h * t * t
            row = []
            for u in (-1, 1):
                q = p + s * w / 2 * u; n = (q - center).normalized() if center is not None else fn; n = (n * blend + fn * (1 - blend) * (1 if fn.dot(n) > 0 else -1)).normalized()
                row.append(self.vert(q, n, tuv(tile, .5 + u * .5, t), c, cls, (fx[0], fx[1] * (.55 + .45 * t), fx[2], fx[3])))
            rows.append(row)
        for a, b in zip(rows, rows[1:]): self.f.append((a[0], a[1], b[1], b[0]))

    def add(self, o, c, cls=SOLID, fx=(0, 0, 1, 0), tile=None, scale=.25, keep=False):
        """Absorb a helper object (flat/smooth corner normals preserved)."""
        apply_mods(o) if o.modifiers else None
        me = o.data; me.calc_loop_triangles(); M_ = o.matrix_world; seen = {}
        for t in me.loop_triangles:
            ix = []
            for li, vi in zip(t.loops, t.vertices):
                n = me.corner_normals[li].vector; key = (vi, round(n.x, 2), round(n.y, 2), round(n.z, 2))
                if key not in seen:
                    p = M_ @ me.vertices[vi].co; q = p * scale; an = [abs(n.x), abs(n.y), abs(n.z)]; ax = an.index(max(an)); uv = ((q.y, q.z), (q.x, q.z), (q.x, q.y))[ax]
                    f = lambda x: 1 - abs((x % 2) - 1)
                    seen[key] = self.vert(p, n, tuv(tile, f(uv[0]), f(uv[1])) if tile else (0, 0), c(p, n) if callable(c) else c, cls, fx(p) if callable(fx) else fx)
                ix.append(seen[key])
            self.f.append(tuple(ix))
        if not keep: bpy.data.objects.remove(o)
        return self

    def make(self, name):
        me = bpy.data.meshes.new(name); me.from_pydata(self.v, [], self.f); o = link(bpy.data.objects.new(name, me)); me.shade_smooth()
        uv = me.uv_layers.new(name="UVMap"); vi = [l.vertex_index for l in me.loops]
        uv.data.foreach_set("uv", [x for i in vi for x in self.uv[i]])
        for nm, d in (("_col", self.c), ("_fx", self.fx)): at = me.attributes.new(nm, "FLOAT_COLOR", "POINT"); at.data.foreach_set("color", [float(x) for q in d for x in q])
        me.normals_split_custom_set_from_vertices([Vector(n).normalized() for n in self.n]); me.materials.append(mat("prop", (.8, .8, .8), 0, .8, double=True)); return o


def tilt(d, a, az):
    d = d.normalized(); o = d.orthogonal().normalized(); return (Matrix.Rotation(az, 3, d) @ Matrix.Rotation(a, 3, o) @ d).normalized()


OUT_ = []
def done(b, name): o = b.make(name); OUT_.append(o); return o


# ------------------------------------------------------------------ trees
def broadleaf(name, seed, H, trunk_r, crown_r, crown_z, tile, bark, leafcol, slot, levels, cards, cs, fork=.30, flat=1., lods=(1., .22)):
    for lod, q in enumerate(lods):
        R.seed(seed); b = B(); ctr = Vector((0, 0, crown_z)); tips = []
        def grow(p, d, L, r, lv, w):
            n = 4 if lod == 0 else 2; pts = [p]; q_ = p.copy(); dd = d.copy()
            for i in range(n): dd = (dd + Vector((R.uniform(-.16, .16), R.uniform(-.16, .16), .10 if lv else .02))).normalized(); q_ = q_ + dd * L / n; pts.append(q_.copy())
            if lod == 0 or lv < 2: b.limb(pts, [r * (1 - .55 * i / n) for i in range(n + 1)], bark, (1, 1, 1), (8 if lv == 0 else 5 if lv == 1 else 3) if lod == 0 else 4, (w, w + .12 * (lv + 1)), occ=.75 if lv else .9)
            if lv >= levels: tips.append((pts[-1], dd)); tips.append((pts[len(pts) // 2], dd)); return
            k = R.choice((3, 4)) if lv else 5
            for i in range(k):
                t = .52 + .48 * i / max(1, k - 1) if lv else .42 + .58 * i / (k - 1); a = pts[min(n, int(t * n))].lerp(pts[min(n, int(t * n) + 1)], t * n - int(t * n))
                grow(a, tilt(dd, R.uniform(.45, .95) * (1.0 if lv else 1.05), i * 2.4 + R.uniform(-.4, .4)), L * R.uniform(.52, .72), r * .52, lv + 1, w + .12)
        grow(Vector((0, 0, -.25)), Vector((R.uniform(-.05, .05), R.uniform(-.05, .05), 1)), H * fork * 1.9, trunk_r, 0, 0.)
        N = int(cards * q); s = cs * (1. if lod == 0 else 1.95)
        for i in range(N):
            tp, td = tips[(i * 7919) % len(tips)]
            # blend skeleton tips with an ideal crown shell
            a, z = R.uniform(0, 2 * math.pi), R.uniform(-.75, 1.); rr = math.sqrt(1 - z * z) if z > 0 else math.sqrt(1 - (z / .8) ** 2 * .9); k = R.uniform(.55, 1.) ** .5
            sh = ctr + Vector((math.cos(a) * rr * crown_r * k, math.sin(a) * rr * crown_r * k, z * (H - crown_z) * k * flat)); p = tp.lerp(sh, .62); out = (p - ctr); on = out.normalized()
            d = (on + Vector((R.uniform(-.6, .6), R.uniform(-.6, .6), R.uniform(-.35, .55)))).normalized()
            depth = min(1, out.length / (crown_r * .95)); oc = (.42 + .58 * depth) * (.72 + .28 * (on.z * .5 + .5)); lum = R.uniform(.82, 1.12)
            b.card(p - d * s * .45, d, Vector((R.uniform(-1, 1), R.uniform(-1, 1), R.uniform(.2, 1))), s * 1.05, s, tile, tuple(x * lum for x in leafcol), LEAF, (R.random(), .55 + .45 * depth, oc, slot), ctr - Vector((0, 0, H * .10)), .10)
        done(b, f"{name}_lod{lod}")


def conifer(name, seed, H, r0, tile, bark, col, slot, crown0, base_w, whorls, per, droop, shape, lods=(1., .5)):
    for lod, q in enumerate(lods):
        R.seed(seed); b = B(); lean = Vector((R.uniform(-.2, .2), R.uniform(-.2, .2), 0)); ax = lambda z: lean * (z / H) ** 2 + Vector((0, 0, z))
        b.limb([ax(z * H) - Vector((0, 0, .3 * (z == 0))) for z in (0, .15, .4, .7, .97)], [r0 * 1.2, r0, r0 * .75, r0 * .42, r0 * .06], bark, (1, 1, 1), 7 if lod == 0 else 4, (0, .25), occ=.7)
        W = int(whorls * q)
        for i in range(W):
            t = i / (W - 1); z = crown0 + (H * .985 - crown0) * t; L = base_w * shape(t) + .12; n = max(3, int(per * (1 - .45 * t))) if lod == 0 else max(3, int(per * .6))
            for j in range(n):
                a = j / n * 2 * math.pi + i * 1.31 + R.uniform(-.25, .25); up_ = -.10 + .75 * t + R.uniform(-.10, .10); d = Vector((math.cos(a), math.sin(a), up_)); LL = L * R.uniform(.80, 1.10); lum = R.uniform(.80, 1.12)
                b.card(ax(z), d, Vector((0, 0, 1)), LL * (.78 if lod == 0 else 1.05), LL, tile, tuple(x * lum for x in col), NEEDLE, (R.random(), .15 + .5 * t + .2, .50 + .50 * t + .0, slot), ax(z - .9), droop, 2 if lod == 0 else 1, .55)
        b.card(ax(H * .93), Vector((0, 0, 1)), Vector((1, 0, 0)), .5, H * .09, tile, col, NEEDLE, (0, .9, 1, slot), None, 0, 1, 0)
        done(b, f"{name}_lod{lod}")


def pine(seed=8):
    for lod, q in enumerate((1., .30)):
        R.seed(seed); b = B(); H = 13.5; ax = lambda z: Vector((.55 * math.sin(z * .22), .4 * math.sin(z * .17 + 1) - .33, z))
        b.limb([ax(z) for z in (-.3, 2, 5, 8.5, 11, 12.6)], [.30, .25, .21, .16, .10, .04], "bark_pine", (1, 1, 1), 8 if lod == 0 else 4, (0, .25)); cl = []
        for i in range(16):
            z = 6.2 + i * .42; a = i * 2.4; L = (3.0 - .11 * i) * R.uniform(.7, 1.05); p = ax(z); e = p + Vector((math.cos(a) * L, math.sin(a) * L, .55 + .35 * R.random())); m = p.lerp(e, .5) + Vector((0, 0, -.12)); 
            if lod == 0 or i % 2 == 0: b.limb([p, m, e], [.055, .038, .015], "bark_pine", (1, .95, .9), 4 if lod == 0 else 3, (.2, .5), occ=.7)
            cl += [e, p.lerp(e, .68) + Vector((0, 0, .2))]
        cl.append(ax(12.8))
        for i in range(int(330 * q)):
            c = cl[i % len(cl)]; d = Vector((R.gauss(0, 1), R.gauss(0, 1), R.uniform(-.15, 1.2))).normalized(); s = (1.15 if lod == 0 else 2.1) * R.uniform(.75, 1.15); lum = R.uniform(.8, 1.1); p = c + Vector((d.x * .5, d.y * .5, d.z * .22))
            b.card(p - d * s * .4, d, Vector((R.uniform(-1, 1), R.uniform(-1, 1), .4)), s, s, "pine", (.070 * lum, .112 * lum, .052 * lum), NEEDLE, (R.random(), .6, .62 + .38 * max(0, d.z), .2), c - Vector((0, 0, .7)), 0, 1, .8)
        done(b, f"pine_lod{lod}")


def acacia(seed=5):
    for lod, q in enumerate((1., .28)):
        R.seed(seed); b = B(); tips = []; H = 5.6
        b.limb([(0, 0, -.2), (.1, .05, .9), (.28, .1, 1.7)], [.21, .16, .14], "bark", (.95, .9, .8), 7 if lod == 0 else 4)
        for i in range(6):
            a = i / 6 * 2 * math.pi; e = Vector((math.cos(a) * R.uniform(1.6, 2.5), math.sin(a) * R.uniform(1.6, 2.5), H * R.uniform(.80, .92))); m = Vector((.28, .1, 1.7)).lerp(e, .5) + Vector((0, 0, .25)); b.limb([(.28, .1, 1.65), m, e], [.095, .06, .02], "bark", (.95, .9, .8), 5 if lod == 0 else 3, (.1, .4))
            for k in range(3): f = e + Vector((R.uniform(-1.1, 1.1), R.uniform(-1.1, 1.1), R.uniform(.05, .4))); (b.limb([m.lerp(e, .4), f], [.03, .01], "bark", (.95, .9, .8), 3, (.2, .5)) if lod == 0 else None); tips.append(f)
            tips.append(e)
        for i in range(int(420 * q)):
            c = tips[i % len(tips)] + Vector((R.gauss(0, .42), R.gauss(0, .42), R.uniform(-.1, .32))); d = Vector((R.gauss(0, 1), R.gauss(0, 1), R.uniform(-.1, .5))).normalized(); s = (.85 if lod == 0 else 1.6) * R.uniform(.8, 1.2); lum = R.uniform(.8, 1.1)
            b.card(c - d * s * .4, d, Vector((R.uniform(-.5, .5), R.uniform(-.5, .5), 1)), s, s, "acacia", (.135 * lum, .160 * lum, .070 * lum), LEAF, (R.random() * .3 + .7, .6, .70 + .3 * R.random(), .9), Vector((0, 0, H * .35)), .05, 1, .7)
        done(b, f"acacia_lod{lod}")


def alien():
    for lod in (0, 1):
        R.seed(4); b = B(); sg = 18 if lod == 0 else 9
        b.limb([(0, 0, -.3), (.15, .05, 1.8), (.05, .1, 3.9), (.18, .05, 5.7)], [.36, .20, .15, .22], "bark", (.42, .50, .72), 9 if lod == 0 else 5, (0, .25))
        for (x, y, z, r, h) in ((.18, .05, 5.6, 2.3, 1.15), (.9, .5, 4.2, .85, .45), (-.65, .35, 3.3, .62, .34)):
            if r < 2: b.limb([(.08, .08, z - .9), (x * .7, y * .7, z - .35), (x, y, z)], [.07, .05, .06], "bark", (.42, .50, .72), 5 if lod == 0 else 3, (.1, .3))
            prof = [(0, h), (.35, h * .94), (.70, h * .66), (.93, h * .22), (1., -.05 * h), (.95, -.16 * h)]; under = [(.95, -.16 * h), (.6, .06 * h), (.12, .02 * h)]
            for pr, gl in ((prof, 0), (under, 1)):
                rows = []
                for k, (rr, zz) in enumerate(pr):
                    row = []
                    for j in range(sg + 1): a = j / sg * 2 * math.pi; wob = 1 + .05 * math.sin(a * 5 + z); p = Vector((x + math.cos(a) * rr * r * wob, y + math.sin(a) * rr * r * wob, z + zz)); n = Vector((math.cos(a) * (.25 + rr), math.sin(a) * (.25 + rr), (.9 - rr * .6) if not gl else -1.2)).normalized(); row.append(b.vert(p, n, (0, 0), (.10, .75, .62) if gl else (.16 + .05 * math.sin(a * 5), .10, .30 + .08 * (1 - rr)), GLOW if gl else SOLID, (0, .25 + .12 * rr, 1 if not gl else .7, 0)))
                    rows.append(row)
                for q, w in zip(rows, rows[1:]):
                    for j in range(sg): b.f.append((q[j], q[j + 1], w[j + 1], w[j]) if not gl else (q[j], q[j + 1], w[j + 1], w[j]))
            for k in range(14 if lod == 0 else 5): a = R.uniform(0, 6.28); rr = R.uniform(.25, .8); s = sphere("s", .055 * r, (x + math.cos(a) * rr * r, y + math.sin(a) * rr * r, z + h * (1 - rr ** 2.2) * .97), None, 6, 4, (1, 1, .5)); b.add(s, (.2, 1., .85), GLOW, (0, .3, 1, 0))
        done(b, f"glowcap_lod{lod}")
        R.seed(6); b = B(); b.limb([(0, 0, -.2), (.1, .2, 1.4), (-.1, .3, 2.9)], [.20, .13, .10], "bark", (.55, .35, .75), 7 if lod == 0 else 4, (0, .3))
        n = 15 if lod == 0 else 8
        for i in range(n): a = i * 2.4; d = Vector((math.cos(a), math.sin(a), R.uniform(.35, 1.5))); L = R.uniform(2.6, 3.8); b.card(Vector((-.1, .3, 2.8)), d, Vector((0, 0, 1)), L * .62, L, "frond", (.10, .34, .42) if i % 3 else (.34, .14, .50), NEEDLE, (0, .8, .85, .5), Vector((0, 0, 1.6)), .34, 5 if lod == 0 else 2, .4)
        for i in range(5): a = i * 1.256; b.add(sphere("s", .16, (-.1 + math.cos(a) * .25, .3 + math.sin(a) * .25, 2.75 - .2 * (i % 2)), None, 8, 6), (.75, .25, 1.), GLOW, (0, .3, 1, 0))
        done(b, f"frond_lod{lod}")


# ------------------------------------------------------------------ forest trees: trunk -> limbs -> branches -> twigs -> leaf clusters
def forest_tree(name, seed, H, r0, clear, spread, limbs, tile, bark, col, slot, cs, per, up=.55, trunkcol=(1, 1, 1), lods=((1, 1.), (.40, 1.62), (.10, 3.3))):
    for lod, (q, grow) in enumerate(lods):
        R.seed(seed); b = B(); lean = Vector((R.uniform(-.7, .7), R.uniform(-.7, .7), 0)); ax = lambda t: Vector((0, 0, -.35)) + lean * t * t + Vector((math.sin(t * 5 + seed) * .16 * t, math.cos(t * 4) * .16 * t, (H * .93) * t))
        n = 9 if lod == 0 else 5 if lod == 1 else 3; seg = 10 if lod == 0 else 6 if lod == 1 else 4
        b.limb([ax(i / n) for i in range(n + 1)], [r0 * (1.55 if i == 0 else 1.12 if i == 1 else 1) * (1 - .90 * (i / n) ** 1.15) + .012 for i in range(n + 1)], bark, trunkcol, seg, (0, .12), occ=.8)
        if lod == 0:  # root flare
            for i in range(5): a = i * 1.256 + .4; b.limb([(math.cos(a) * r0 * .5, math.sin(a) * r0 * .5, .55 * r0 / .35), (math.cos(a) * r0 * 1.5, math.sin(a) * r0 * 1.5, .08), (math.cos(a) * r0 * 2.6, math.sin(a) * r0 * 2.6, -.18)], [r0 * .42, r0 * .32, r0 * .10], bark, trunkcol, 5, (0, 0), occ=.6)
        tips = []
        for i in range(limbs):
            f = i / (limbs - 1); t = clear + (.97 - clear) * f ** .85; p = ax(t); a = i * 2.399 + R.uniform(-.35, .35); L = spread * (1 - .62 * f ** 1.5) * R.uniform(.78, 1.12); rise = up * (.55 + .9 * f) + R.uniform(-.12, .16)
            d = Vector((math.cos(a), math.sin(a), rise)).normalized(); r = max(.018, r0 * .40 * (1 - .72 * f)); m1 = p + d * L * .45 + Vector((0, 0, -.05 * L)); e = p + d * L + Vector((0, 0, .10 * L))
            if lod < 2 or i % 2 == 0: b.limb([p, m1, e], [r, r * .62, r * .22], bark, trunkcol, 6 if lod == 0 else 4 if lod == 1 else 3, (.10, .35), occ=.65)
            nb = 4 if L > 2 else 3
            for j in range(nb):
                g = .34 + .66 * (j + .4) / nb; q0 = p.lerp(m1, g / .45) if g < .45 else m1.lerp(e, (g - .45) / .55); sd = -1 if j % 2 else 1; d2 = (d + d.cross(Vector((0, 0, 1))).normalized() * sd * R.uniform(.55, 1.05) + Vector((0, 0, R.uniform(-.12, .42)))).normalized(); L2 = L * R.uniform(.34, .50) * (1.15 - .4 * g); e2 = q0 + d2 * L2
                if lod == 0 or (lod == 1 and j % 2 == 0): b.limb([q0, q0.lerp(e2, .55) + Vector((0, 0, .04)), e2], [r * .38, r * .24, .010], bark, trunkcol, 4 if lod == 0 else 3, (.3, .5), occ=.6)
                for k in range(3):
                    h = .42 + .58 * k / 2; s0 = q0.lerp(e2, h); e3 = s0 + (d2 + Vector((R.uniform(-.8, .8), R.uniform(-.8, .8), R.uniform(-.35, .5)))).normalized() * L2 * R.uniform(.30, .52)
                    if lod == 0: b.limb([s0, e3], [.013, .005], bark, trunkcol, 3, (.45, .6), occ=.6)
                    tips.append((e3, (e3 - s0).normalized(), f))
            tips.append((e, d, f))
        mid = ax(.5 + clear * .4); N = int(len(tips) * per * q); s = cs * grow
        for i in range(N):
            c, d, f = tips[(i * 5) % len(tips)] if q < 1 else tips[i % len(tips)]; o = Vector((R.gauss(0, 1), R.gauss(0, 1), R.gauss(0, .75))); o = o * (.62 * cs * (1 + .5 * (grow - 1))); dd = (d * .8 + o.normalized() * .9 + Vector((0, 0, R.uniform(-.45, .25)))).normalized(); p = c + o; z = p.z / H; out = (Vector((p.x, p.y, 0)).length / spread)
            oc = min(1., .34 + .42 * out + .34 * max(0, z - .35)); lum = R.uniform(.72, 1.18); sz = s * R.uniform(.72, 1.18)
            b.card(p - dd * sz * .5, dd, Vector((R.uniform(-1, 1), R.uniform(-1, 1), R.uniform(.1, 1))), sz, sz, tile, tuple(x * lum for x in col), LEAF, (R.random(), .5 + .4 * out, oc, slot), Vector((mid.x, mid.y, p.z - 1.2 - z * 2.)), .12, 1, .62)
        done(b, f"{name}_lod{lod}")


def spruce_tree(name, seed, H, r0, base_w, whorls, per, col, slot, tile="spruce2", bark="bark_pine", clear=.08):
    for lod, q in enumerate((1., .55, .30)):
        R.seed(seed); b = B(); ax = lambda t: Vector((math.sin(t * 2 + seed) * .18 * t, math.cos(t * 3) * .14 * t, H * t))
        b.limb([ax(t) - Vector((0, 0, .35 * (t == 0))) for t in ((0, .08, .25, .5, .75, .98) if lod < 2 else (0, .4, .98))], [r0 * 1.4, r0, r0 * .82, r0 * .56, r0 * .3, .015] if lod < 2 else [r0, r0 * .6, .02], bark, (1, 1, 1), 9 if lod == 0 else 5 if lod == 1 else 3, (0, .2), occ=.6)
        W = int(whorls * q)
        for i in range(W):
            t = i / (W - 1); z = clear + (.985 - clear) * t; L0 = base_w * ((1 - t) ** .80) * (1. if t > .1 else .82) + .22; n = max(3, int(per * (1 - .5 * t) * (1 if lod == 0 else .8)))
            for j in range(n):
                if R.random() < .10: continue
                a = j / n * 6.283 + i * 2.1 + R.uniform(-.4, .4); L = L0 * R.uniform(.58, 1.18); tilt_ = -.34 + .95 * t + R.uniform(-.20, .20); d = Vector((math.cos(a), math.sin(a), tilt_)); lum = R.uniform(.66, 1.15); p = ax(z + R.uniform(-.5, .5) / W); w = L * (.70 if lod == 0 else .85 if lod == 1 else 1.15)
                roll = Vector((-math.sin(a), math.cos(a), 0)) * R.uniform(-.55, .55) + Vector((0, 0, 1)); oc = .36 + .30 * t
                b.card(p, d, roll, w, L, tile, tuple(x * lum for x in col), NEEDLE, (R.random(), .22 + .5 * t, oc + .30, slot), p - Vector((0, 0, 1.1)), .26 * (1 - t), 3 if lod == 0 else 2 if lod == 1 else 1, .5)
                if lod == 0 and L > 1.: m = p + d.normalized() * L * .45; b.card(m, d + Vector((R.uniform(-.5, .5), R.uniform(-.5, .5), -.55)), roll, L * .42, L * .52, tile, tuple(x * lum * .85 for x in col), NEEDLE, (R.random(), .4, oc + .15, slot), p, .2, 1, .4)
        b.card(ax(.93), Vector((0, 0, 1)), Vector((1, 0, 0)), .5, H * .085, tile, col, NEEDLE, (0, .8, 1, slot), None, 0, 1, 0); b.card(ax(.93), Vector((0, 0, 1)), Vector((0, 1, 0)), .5, H * .085, tile, col, NEEDLE, (0, .8, 1, slot), None, 0, 1, 0); done(b, f"{name}_lod{lod}")


# ------------------------------------------------------------------ forest floor
NOTINT = .97
def understory():
    for lod in (0, 1):
        R.seed(5); b = B(); n = 11 if lod == 0 else 6
        for i in range(n):
            a = i * 2.399; L = R.uniform(.62, 1.02); d = Vector((math.cos(a), math.sin(a), R.uniform(.75, 1.6))); lum = R.uniform(.75, 1.15); b.card(Vector((math.cos(a) * .05, math.sin(a) * .05, -.02)), d, Vector((0, 0, 1)), L * .46 * (1 if lod == 0 else 1.5), L, "fern", (.115 * lum, .190 * lum, .042 * lum), NEEDLE, (R.random(), .7, .62 + .3 * R.random(), .5), Vector((0, 0, -.6)), .42, 4 if lod == 0 else 2, .5)
        done(b, f"fern_lod{lod}")
        for nm, tile, h in (("foxglove", "foxglove", 1.05), ("umbel", "umbel", .78)):
            R.seed(8); b = B()
            for i in range(5 if lod == 0 else 2): a = i * 1.1; b.card(Vector((math.cos(a * 2) * .14, math.sin(a * 2) * .14, -.03)), Vector((R.uniform(-.1, .1), R.uniform(-.1, .1), 1)), Vector((math.sin(a), math.cos(a), 0)), .9, h * R.uniform(.8, 1.1), tile, (1, 1, 1), LEAF, (0, .75, .9, NOTINT), Vector((0, 0, -.8)), 0, 2 if lod == 0 else 1, .6)
            done(b, f"{nm}_lod{lod}")
        for nm, tile, col, slot, r, h, n, cs in (("shrub", "shrub", (.095, .135, .040), .4, .75, 1.05, 34, .72), ("shrub2", "bush", (.112, .132, .044), .1, .95, 1.35, 38, .80), ("ivybush", "broad", (.100, .155, .045), NOTINT - .3, .55, .55, 13, .62)):
            R.seed(len(nm) * 7); b = B(); k = n if lod == 0 else n // 3
            for i in range(k):
                a, u = R.uniform(0, 6.283), R.uniform(-.1, 1.) ; rr = math.sqrt(max(0, 1 - max(0, u) ** 2)) * R.uniform(.45, 1.); p = Vector((math.cos(a) * rr * r, math.sin(a) * rr * r, h * .5 * (1 + u * .8) - .1)); d = Vector((math.cos(a) * (.4 + rr), math.sin(a) * (.4 + rr), .5 + u)).normalized(); s = cs * (1 if lod == 0 else 1.7) * R.uniform(.75, 1.2); lum = R.uniform(.72, 1.15)
                b.card(p - d * s * .5, d, Vector((R.uniform(-1, 1), R.uniform(-1, 1), .6)), s, s, tile, tuple(x * lum for x in col), LEAF, (.35 + .65 * R.random(), .6, .40 + .6 * max(0, min(1, p.z / h)), slot), Vector((0, 0, -.1)), .1, 1, .7)
            done(b, f"{nm}_lod{lod}")
        R.seed(3); b = B()
        for i in range(8 if lod == 0 else 4): a = i / 8 * 3.14 + R.uniform(-.2, .2); p = Vector((R.uniform(-.3, .3), R.uniform(-.3, .3), -.04)); lum = R.uniform(.8, 1.15); b.card(p, Vector((R.uniform(-.2, .2), R.uniform(-.2, .2), 1)), Vector((math.cos(a), math.sin(a), 0)), 1.05, R.uniform(.62, .95), "tallgrass", (.165 * lum, .185 * lum, .062 * lum), LEAF, (0, .85, .80, .92), Vector((0, 0, -.8)), .05, 2 if lod == 0 else 1, .8)
        done(b, f"tallgrass_lod{lod}")
        R.seed(6); b = B(); mossy = (.80, .86, .52); b.limb([(-2.6, 0, .20), (-1.2, .06, .24), (0, 0, .22), (1.4, -.05, .19), (2.5, .02, .15)], [.27, .29, .26, .24, .20], "bark", (.8, .78, .68), 10 if lod == 0 else 6, (0, 0), occ=.8)
        for x, a in ((-1.4, .5), (.6, -.7), (1.7, .9)): b.limb([(x, 0, .25), (x + .25, math.sin(a) * .5, .75)], [.07, .02], "bark", (.8, .78, .68), 5, (0, 0))
        if lod == 0:
            for i in range(9): x = R.uniform(-2.3, 2.3); b.card(Vector((x, R.uniform(-.15, .15), .40)), Vector((R.uniform(-.6, .6), R.uniform(-.8, .8), .8)), Vector((0, 0, 1)), .3, .42, "fern", (.10, .16, .035), NEEDLE, (0, .3, .9, .5), None, .3, 2, 0)
        done(b, f"log_lod{lod}"); b = B(); b.limb([(0, 0, -.2), (0, 0, .15), (.02, 0, .62)], [.50, .36, .31], "bark", (.8, .76, .64), 11 if lod == 0 else 6, (0, 0), occ=.8); c = cyl("c", .31, .02, (.02, 0, .62), "Z", seg=11); b.add(c, (.34, .25, .15), SOLID, (0, 0, .9, 0)); done(b, f"stump_lod{lod}")


def cliffs():
    from mathutils import noise
    for name, seed, sz in (("cliff_a", 3, (3.3, 2.5, 3.6)), ("cliff_b", 21, (2.6, 2.1, 2.7)), ("cliff_c", 40, (4.4, 2.6, 2.4))):
        for lod, lv in enumerate((5, 3)):
            me = bpy.data.meshes.new("r"); bm = bmesh.new(); bmesh.ops.create_icosphere(bm, subdivisions=lv, radius=1); R.seed(seed); pl = []
            for _ in range(20): a = R.uniform(0, 6.283); n = Vector((math.cos(a), math.sin(a), R.choice((R.uniform(-.12, .18), R.uniform(-.12, .18), R.uniform(.5, 1.4))))).normalized(); pl.append((n, R.uniform(.55, .90)))
            for v in bm.verts:
                p = v.co.copy()
                for n, d in pl:
                    k = p.dot(n) - d
                    if k > 0: p -= n * k * .96
                # vertical fractures and bedding steps
                fr = abs(noise.noise(Vector((p.x * 2.3 + seed, p.y * 2.3, p.z * .35)))); p *= 1 - .20 * max(0, .16 - fr) / .16; p *= 1 + .10 * noise.noise(p * 2.1 + Vector((seed, 0, 0))) + .035 * noise.noise(p * 7 + Vector((0, seed, 0))); v.co = Vector((p.x * sz[0], p.y * sz[1], p.z * sz[2] + sz[2] * .55))
            bm.to_mesh(me); bm.free(); o = link(bpy.data.objects.new("r", me)); smooth_angle(o, 34); b = B(); b.add(o, (1, 1, 1), TEX_, lambda p, s=sz: (0, 0, min(1, .38 + .62 * max(0, p.z / s[2])), 1), "rock", .12); done(b, f"{name}_lod{lod}")


def pylon():
    """Single-tower cable-stayed bridge head: two raked legs, cross beams, seven stay pairs per side."""
    b = B(); con = (.40, .395, .38); E = 5.0; H = 31.
    for s in (-1, 1):
        rows = []
        for i in range(9): t = i / 8; x = s * (E + 1.35 - 2.7 * t ** 1.2); w, d = .95 - .35 * t, 1.5 - .5 * t; z = -1.6 + (H + 1.6) * t; rows.append([Vector((x + a * w * .5, c * d * .5, z)) for a, c in ((-1, -.8), (-.8, -1), (.8, -1), (1, -.8), (1, .8), (.8, 1), (-.8, 1), (-1, .8))])
        o = grid_loft("leg", rows, closed_u=True, cap=True); recalc(o); smooth_angle(o, 30); b.add(o, con, TEX_, lambda p: (0, 0, .75 + .25 * min(1, max(0, p.z / 8)), 1), "rock", .10)
        for y in (-.78, .78): b.add(tube("led", [Vector((s * (E + 1.35 - 2.7 * t ** 1.2), y * (1 - .33 * t), -1.6 + (H + 1.6) * t)) for t in (.12, .3, .5, .7, .9)], .035, None, 5), (1., .88, .66), GLOW, (0, 0, 1, .9))
        for k in range(8):
            for sg in (-1, 1):
                top = Vector((s * (E - 1.15 + .02 * k), sg * .45, H - 1.0 - k * 1.55)); bot = Vector((s * (E + .62), sg * (58 - k * 6.6), .35)); b.add(tube("stay", [top, bot], .062, None, 6), (.70, .70, .68), SOLID, (0, 0, 1, 0)); q = bot.lerp(top, .045); b.add(tube("sock", [bot, q], .13, None, 8), (.055, .056, .06), SOLID, (0, 0, 1, 0)); b.add(tube("band", [q, bot.lerp(top, .052)], .125, None, 8), (.75, .42, .06), SOLID, (0, 0, 1, 0)); b.add(box("anc", (.62, 1.3, .42), (s * (E + .66), bot.y, .20), bev=.03, seg=1), con, TEX_, (0, 0, .9, 1), "rock", .2)
    for z, w in ((-1.0, 2 * E + 2.2), (H - 13, 2 * E - .4), (H - .6, 2 * E - 2.2)): b.add(box("beam", (w, 1.1, 1.0), (0, 0, z), bev=.08), con, TEX_, (0, 0, .9, 1), "rock", .12)
    done(b, "pylon_lod0")
    b = B(); rows = [[Vector((math.sin(a) * w, y, .15 + (1 - math.cos(a)) * .5 * h - .35)) for a in [(-1.35 + i / 8 * 2.7) for i in range(9)]] for y, w, h in ((-3.2, .85, .9), (-1.5, 1.15, 1.), (.8, 1.1, 1.), (2.6, .6, 1.1), (3.7, .04, 1.4))]; o = grid_loft("hull", rows); so = o.modifiers.new("s", "SOLIDIFY"); so.thickness = .06; apply_mods(o); recalc(o); b.add(o, (.78, .77, .73)); b.add(box("deck", (1.5, 4.2, .08), (0, -.4, .42), bev=.02), (.42, .27, .15)); b.add(box("cab", (1.1, 1.7, .5), (0, .2, .66), bev=.12), (.80, .79, .76)); b.add(cyl("mast", .05, 9, (0, .8, 4.9), "Z", seg=8), (.7, .7, .7), METAL)
    b.add(obj_from("sail", [(0, .7, 1.2), (.18, -1.2, 1.25), (.05, -2.9, 1.3), (.05, .7, 9.2), (.10, -.4, 5.4)], [(0, 1, 4), (1, 2, 4), (0, 4, 3), (4, 2, 3)]), (.86, .84, .78)); b.add(obj_from("jib", [(0, 3.5, .8), (.22, 1.6, 1.1), (0, .95, 7.6)], [(0, 1, 2)]), (.88, .86, .80)); done(b, "boat_lod0")


# ------------------------------------------------------------------ undergrowth and stones
def tuft(name, seed, n, w, h, tile, col, cls, slot, spread, glow=0):
    for lod, q in enumerate((1., .5)):
        R.seed(seed); b = B()
        for i in range(max(3, int(n * q))):
            a = i / max(3, int(n * q)) * math.pi * (1 if spread < .2 else 2) + R.uniform(-.2, .2); r = R.random() * spread; p = Vector((math.cos(a * 2.7) * r, math.sin(a * 2.7) * r, -.05)); d = Vector((math.cos(a + 1.57) * .3 * (r / max(.01, spread)), math.sin(a + 1.57) * .3, 1)); s = R.uniform(.75, 1.15); lum = R.uniform(.8, 1.12)
            b.card(p, d, Vector((math.cos(a), math.sin(a), 0)).cross(Vector((0, 0, 1))), w * s, h * s, tile, tuple(x * lum for x in col), cls, (R.random(), .7, .85, slot), Vector((0, 0, -h * .8)), 0, 1, .75)
        done(b, f"{name}_lod{lod}")


def rocks():
    from mathutils import noise
    for name, seed, sz, col in (("rock_a", 1, (1.1, .9, .62), 1), ("rock_b", 5, (.8, 1.2, .75), 1), ("boulder", 9, (2.6, 2.2, 2.0), 1), ("icestone", 13, (.7, .6, .42), 2)):
        for lod, lv in enumerate((3, 2)):
            me = bpy.data.meshes.new("r"); bm = bmesh.new(); bmesh.ops.create_icosphere(bm, subdivisions=lv + 1, radius=1)
            R.seed(seed); pl = [(Vector((R.gauss(0, 1), R.gauss(0, 1), R.gauss(0, 1))).normalized(), R.uniform(.62, .92)) for _ in range(13 if name != "icestone" else 5)]
            for v in bm.verts:
                p = v.co.copy()
                for n, d in pl:
                    k = p.dot(n) - d
                    if k > 0: p -= n * k * (.93 if name != "icestone" else .6)
                p *= 1 + .16 * noise.noise(p * 1.4 + Vector((seed, 0, 0))) + .05 * noise.noise(p * 5 + Vector((0, seed, 0))); v.co = Vector((p.x * sz[0], p.y * sz[1], p.z * sz[2] + sz[2] * .42))
            bm.to_mesh(me); bm.free(); o = link(bpy.data.objects.new("r", me)); smooth_angle(o, 38 if name != "icestone" else 70); b = B()
            b.add(o, (1, 1, 1) if name != "icestone" else (1.05, .92, .78), TEX_, lambda p, s=sz: (0, 0, min(1, .45 + .55 * max(0, p.z / s[2])), 1), "rock", .28 if name != "boulder" else .13); done(b, f"{name}_lod{lod}")
    b = B(); R.seed(3)
    for i in range(9):
        a = i * 2.4; L = R.uniform(.6, 2.1) * (1.5 if i == 0 else 1); d = Vector((math.cos(a) * .55, math.sin(a) * .55, 1)).normalized() if i else Vector((.06, 0, 1)); r = L * .13; me = cyl("c", r, L, (0, 0, L / 2), "Z", None, 6); bm = bmesh.new(); bm.from_mesh(me.data)
        for v in bm.verts:
            if v.co.z > L * .5: v.co.z += L * .3 if abs(v.co.x) + abs(v.co.y) < 1e-4 else 0; v.co.x *= .55; v.co.y *= .55
        bm.to_mesh(me.data); bm.free(); me.data.shade_flat(); me.data.transform(d.to_track_quat("Z", "Y").to_matrix().to_4x4()); me.data.transform(Matrix.Translation((math.cos(a) * .22, math.sin(a) * .22, -.15)))
        b.add(me, lambda p, n: (.18 + .1 * n.x, .55 + .25 * n.z, .85), GLOW, lambda p: (0, 0, min(1, .5 + p.z * .4), .4))
    done(b, "crystal_lod0")
    b = B(); R.seed(2)
    for i in range(11):
        a = i * 2.4; r = R.uniform(.05, .45); L = R.uniform(.35, 1.1); P0 = Vector((math.cos(a) * r, math.sin(a) * r, -.05)); c = Vector((math.cos(a) * L * .4, math.sin(a) * L * .4, L)); b.limb([P0, P0 + c * .5 + Vector((0, 0, .1)), P0 + c], [.022, .016, .010], "bark", (.3, .5, .6), 4, (0, .6)); b.add(sphere("s", .045 + .03 * R.random(), P0 + c, None, 7, 5), (.15, .95, .80) if i % 3 else (.85, .30, 1.), GLOW, (0, .6, 1, 0))
    done(b, "tendril_lod0")
    b = B()
    def col_(pts, r): o = tube("c", pts, r, None, 14, 9); b.add(o, lambda p, n: (.13 + .03 * math.sin(math.atan2(n.y, n.x) * 14), .20 + .05 * math.sin(math.atan2(n.y, n.x) * 14), .085), SOLID, lambda p: (0, 0, min(1, .6 + p.z * .2), 0))
    col_([(0, 0, -.1), (0, 0, 1.4), (0, 0, 2.7), (0, 0, 2.95)], [.17, .19, .17, .08]); col_([(.1, 0, 1.1), (.52, 0, 1.2), (.60, 0, 1.6), (.60, 0, 2.2)], [.10, .11, .11, .06]); col_([(-.1, 0, .8), (-.45, .1, .92), (-.52, .12, 1.2), (-.52, .12, 1.65)], [.09, .10, .10, .05]); done(b, "cactus_lod0")


# ------------------------------------------------------------------ road furniture (+Y is the driving direction)
def furniture():
    G, W, K, AL = (.50, .52, .53), (.82, .82, .80), (.035, .035, .038), (.62, .63, .64)
    b = B(); prof = [(.0, .185), (.020, .172), (.075, .135), (.088, .105), (.075, .070), (.018, .030), (.018, -.030), (.075, -.070), (.088, -.105), (.075, -.135), (.020, -.172), (.0, -.185)]
    o = grid_loft("w", [[Vector((-x - .02, y, .66 + z)) for x, z in prof] for y in (-2., 2.)]); s = o.modifiers.new("s", "SOLIDIFY"); s.thickness = .006; apply_mods(o); recalc(o); smooth_angle(o, 30); b.add(o, (.33, .34, .345), METAL)
    for y in (-1, 1): b.add(box("p", (.12, .09, 1.35), (.075, y, .20), bev=.008, seg=1), (.20, .205, .21), METAL); b.add(cyl("bolt", .022, .02, (-.045, y, .66), "X", seg=8), (.45, .46, .47), METAL)
    b.add(box("r", (.05, .055, .10), (-.02, 0, .90), bev=0), (.88, .88, .85), REFLECT); done(b, "rail_lod0")
    b = B(); b.add(box("p", (.11, .035, 1.05), (0, 0, .52), bev=.012), W); b.add(box("k", (.114, .039, .20), (0, 0, .84), (0, .28, 0), bev=.004, seg=1), K)
    for y, c in ((-.0215, (1., .62, .15)), (.0215, (1., 1., 1.))): b.add(box("r", (.045, .004, .14), (0, y, .84), bev=0), c, REFLECT)
    done(b, "post_lod0")
    for nm, s in (("sign_left", -1), ("sign_right", 1)):
        b = B(); b.add(box("b", (.86, .02, .86), (0, 0, 1.32), bev=.03), (.022, .022, .024)); b.add(box("bk", (.90, .012, .90), (0, .008, 1.32), bev=.03), (.55, .56, .56), METAL); b.add(cyl("p", .032, 1.7, (0, .035, .75), "Z", seg=10), G, METAL)
        for k in range(1): o = prism2([(-.20, .33), (.02, .33), (.28, 0), (.02, -.33), (-.20, -.33), (.06, 0)], s, 1.32); b.add(o, (.92, .55, .02), REFLECT)
        done(b, nm + "_lod0")
    b = B(); b.add(box("b", (2.3, .03, 1.25), (0, 0, 2.35), bev=.05), (.030, .16, .20)); b.add(box("b2", (2.22, .032, 1.17), (0, -.001, 2.35), bev=.045), (.72, .74, .72)); b.add(box("b3", (2.16, .034, 1.11), (0, -.002, 2.35), bev=.04), (.030, .16, .20))
    for x in (-.75, .75): b.add(cyl("p", .045, 3.1, (x, .05, 1.35), "Z", seg=12), G, METAL)
    def pic(pts, c=(.80, .82, .80)): o = prism2(pts, 1, 2.35, -.024); b.add(o, c)
    pic([(-.92, -.36), (-.55, .28), (-.36, -.02), (-.22, .16), (.10, -.36)]); pic([(-.63, .14), (-.55, .28), (-.47, .15), (-.55, .08)], (.05, .30, .36)); pic([(.30, .32), (.62, .38), (.52, .06), (.86, .10), (.40, -.40), (.52, -.06), (.20, -.02)], (.95, .62, .12)); done(b, "sign_info_lod0")
    b = B(); wood = (.62, .52, .42); b.limb([(0, 0, -.5), (0, 0, 4.5), (0, 0, 9.)], [.16, .14, .11], "bark", wood, 9, (0, 0)); b.add(box("x", (2.2, .11, .13), (0, .1, 8.35), bev=.01, seg=1), (.16, .125, .09))
    for x in (-.95, -.45, .45, .95): b.add(cyl("i", .045, .16, (x, .1, 8.5), "Z", seg=8, bev=.012), (.30, .36, .34))
    for s in (-1, 1): b.add(box("br", (.035, .03, .85), (s * .33, .12, 8.05), (0, s * .85, 0), bev=0), G, METAL)
    done(b, "pole_lod0")
    # bridge deck, 8 m module; edges are moved in the shader for other road widths (x > 2 shifts)
    b = B(); con = (.46, .455, .44); E = 3.7 + 1.3; cx = lambda z, n: tuple(.92 * v for v in con)
    sec = [(-E - .55, .0), (-E - .55, -.42), (-E + .2, -.60), (-3.2, -.68), (-2.5, -1.75), (-.9, -1.75), (-.35, -.72), (.35, -.72), (.9, -1.75), (2.5, -1.75), (3.2, -.68), (E - .2, -.60), (E + .55, -.42), (E + .55, .0), (E + .55, .24), (E + .08, .24), (E + .02, -.07), (-E - .02, -.07), (-E - .08, .24), (-E - .55, .24)]
    o = prism_y(sec, -4.0, 4.0); smooth_angle(o, 20); b.add(o, con, TEX_, lambda p: (0, 0, 1 if p.z > -.1 else .75, 1), "rock", .11)
    for s in (-1, 1):
        for z, r in ((.98, .034), (.70, .020), (.48, .020)): b.add(cyl("h", r, 8.0, (s * (E + .30), 0, z), "Y", seg=8), AL, METAL)
        for y in (-3, -1, 1, 3): b.add(box("p", (.09, .05, .80), (s * (E + .31), y, .60), (0, 0, 0), bev=.008, seg=1), (.42, .43, .44), METAL)
    b.add(box("jt", (2 * E, .05, .02), (0, 3.97, -.055), bev=0), K); done(b, "deck_lod0")
    b = B(); con2 = (.44, .435, .42)
    b.add(box("cap", (7.0, 1.5, .9), (0, 0, -.65), bev=.12), con2, TEX_, (0, 0, .85, 1), "rock", .13)
    for s in (-1, 1): b.add(cyl("c", .62, 2.2, (s * 2.1, 0, -2.0), "Z", seg=18), con2, TEX_, (0, 0, .9, 1), "rock", .13)
    done(b, "pier_lod0")
    # tunnel portal: arch profile matches the tube generated in code
    b = B(); W_ = 3.7 + 1.3 + .35; arch = [(-W_, -.6), (-W_, 2.6)] + [(math.cos(math.pi - k / 16 * math.pi) * W_, 2.6 + math.sin(k / 16 * math.pi) * 3.9) for k in range(1, 16)] + [(W_, 2.6), (W_, -.6)]
    outer = [(-W_ - 6.5, -1.5), (-W_ - 6.5, 6.4), (-W_ - 2.2, 8.4), (W_ + 2.2, 8.4), (W_ + 6.5, 6.4), (W_ + 6.5, -1.5)]
    wall = prism_y(outer, 0, 1.6); hole = prism_y([(x, z) for x, z in arch], -2, 4); boolean(wall, hole); smooth_angle(wall, 25); b.add(wall, (.42, .41, .385), TEX_, lambda p: (0, 0, .75 + .25 * min(1, p.z / 6), 1), "rock", .10)
    a2 = [(x * 1.0, z) for x, z in arch]; o2 = [(x * (1 + .55 / W_), z + (.55 if z > 2.7 else 0)) for x, z in arch]
    rows = [[Vector((x, y, z)) for x, z in pr] for pr, y in ((o2, .02), (o2, -.35), (a2, -.35), (a2, .8))]; o = grid_loft("lip", rows); recalc(o); smooth_angle(o, 35); b.add(o, (.56, .55, .52), TEX_, (0, 0, 1, 1), "rock", .12)
    b.add(box("cp", (2 * W_ + 4.9, 2.0, .35), (0, .75, 8.5), bev=.05), (.50, .49, .46), TEX_, (0, 0, 1, 1), "rock", .12)
    for s in (-1, 1): b.add(box("cw", (4.9, 2.0, .35), (s * (W_ + 4.4), .75, 7.55), (0, s * .436, 0), bev=.05), (.50, .49, .46), TEX_, (0, 0, 1, 1), "rock", .12)
    for x in (-2.4, 2.4): b.add(box("l", (.5, .2, .12), (x, -.45, 6.55), bev=.02), (1., .85, .6), GLOW, (0, 0, 1, .8))
    done(b, "portal_lod0")


def prism2(pts, s, z, y=-.014):
    P_ = [(s * x, zz) for x, zz in pts]; o = prism_y(P_, y, y + .01); o.data.transform(Matrix.Translation((0, 0, z))); return o


def prism_y(pts, a, b_):
    n = len(pts); V = [(x, a, z) for x, z in pts] + [(x, b_, z) for x, z in pts]; F = [tuple(range(n)), tuple(range(2 * n - 1, n - 1, -1))] + [(i, i + n, (i + 1) % n + n, (i + 1) % n) for i in range(n)]
    o = obj_from("pr", V, F, None, False); bm = bmesh.new(); bm.from_mesh(o.data); bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 4]); bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(o.data); bm.free(); return o


# ------------------------------------------------------------------ buildings and planet props
def buildings():
    def gable(b, w, d, h, rise, wall, roof, over=.45, z0=-.8, tile="rock"):
        o = prism_y([(-w / 2, z0), (w / 2, z0), (w / 2, h), (0, h + rise), (-w / 2, h)], -d / 2, d / 2); b.add(o, wall, TEX_ if tile else SOLID, lambda p: (0, 0, .7 + .3 * min(1, p.z / 2), 1), tile, .12)
        L = math.hypot(w / 2, rise) + over; a = math.atan2(rise, w / 2)
        for s in (-1, 1): b.add(box("rf", (L, d + 2 * over, .14), (s * (w / 4 + over * .35), 0, h + rise / 2 + .06 - over * .18), (0, s * a, 0), bev=.02, seg=1), roof)
        b.add(box("ridge", (.24, d + 2 * over, .12), (0, 0, h + rise + .10), bev=.03, seg=1), tuple(x * .8 for x in roof))
    def win(b, x, y, z, w, h, ax, fr=(.75, .74, .70)):
        sz = (w, .08, h) if ax == "y" else (.08, w, h); b.add(box("wf", tuple(q + (.16 if q > .1 else .03) for q in sz), (x, y, z), bev=.01, seg=1), fr); b.add(box("wg", tuple(q + (.0 if q > .1 else .06) for q in sz), (x, y, z), bev=0), (1., .72, .38), GLOW, (0, 0, 1, .9)); b.add(box("wb", (w, .15, .05) if ax == "y" else (.15, w, .05), (x, y, z), bev=0), fr)
    b = B(); gable(b, 7.5, 11, 3.1, 2.9, (.86, .82, .72), (.30, .13, .085)); b.add(box("ch", (.8, .8, 2.4), (1.6, 2.6, 5.6), bev=.03), (.36, .19, .14)); b.add(box("dr", (.1, 1.05, 2.1), (3.78, .6, 1.02), bev=.02), (.10, .20, .19))
    for y in (-3.6, -1.6, 3.2): win(b, 3.76, y, 1.65, 1.1, 1.2, "x"); win(b, -3.76, y, 1.65, 1.1, 1.2, "x")
    for x in (-1.7, 1.7): win(b, x, -5.51, 1.65, 1.1, 1.2, "y"); win(b, x, 5.51, 1.65, 1.1, 1.2, "y")
    win(b, 0, -5.51, 4.2, .9, 1., "y"); win(b, 0, 5.51, 4.2, .9, 1., "y"); done(b, "house_a_lod0")
    b = B(); gable(b, 9.5, 9, 4.6, 2.3, (.36, .22, .125), (.115, .10, .09), 1.1, tile="bark"); b.add(box("st", (9.6, 9.1, 2.2), (0, 0, .5), bev=.05), (.58, .56, .52), TEX_, (0, 0, .8, 1), "rock", .15)
    b.add(box("bal", (9.4, 1.3, .14), (0, -5.1, 2.75), bev=.02), (.26, .16, .09))
    for i in range(24): b.add(box("bl", (.10, .05, .95), (-4.6 + i * .4, -5.7, 3.25), bev=0), (.30, .185, .105))
    b.add(box("bh", (9.5, .10, .10), (0, -5.7, 3.75), bev=.01, seg=1), (.26, .16, .09))
    for x in (-3, 0, 3): win(b, x, -4.51, 4.0 - .3, 1.3, 1.4, "y"); win(b, x, 4.51, 3.7, 1.2, 1.2, "y")
    for x in (-3, 3): win(b, x, -4.56, .95, 1.3, 1.1, "y")
    for y in (-2.4, 2.4): win(b, 4.81, y, .95, 1.2, 1.1, "x"); win(b, -4.81, y, 3.6, 1.2, 1.2, "x")
    done(b, "house_b_lod0")
    b = B(); red = (.30, .062, .045); o = prism_y([(-5, -.8), (5, -.8), (5, 4), (3.3, 6.4), (0, 7.6), (-3.3, 6.4), (-5, 4)], -8, 8); b.add(o, red, TEX_, (0, 0, .95, 1), "bark", .10)
    b.v = b.v; roof = (.20, .205, .21)
    for (x0, z0, x1, z1) in ((5.4, 3.75, 3.3, 6.5), (3.4, 6.45, 0, 7.72)):
        for s in (-1, 1): a = math.atan2(z1 - z0, x0 - x1); L = math.hypot(x1 - x0, z1 - z0) + .12; b.add(box("r", (L, 17, .12), (s * (x0 + x1) / 2, 0, (z0 + z1) / 2 + .05), (0, s * a, 0), bev=.02, seg=1), roof, METAL)
    b.add(box("d", (3.6, .12, 3.6), (0, -8.02, 1.6), bev=.02), (.62, .60, .56)); b.add(box("d2", (3.3, .16, 3.3), (0, -8.02, 1.6), bev=.02), red); 
    for s in (-1, 1): b.add(box("xx", (.18, .20, 4.5), (0, -8.02, 1.6), (0, s * .79, 0), bev=0), (.62, .60, .56))
    win(b, 0, -8.02, 5.4, 1., 1., "y", (.62, .60, .56)); b.add(cyl("silo", 1.9, 9.5, (7.6, 3, 4), "Z", seg=28), (.55, .56, .57), METAL); b.add(sphere("dome", 1.92, (7.6, 3, 8.75), None, 28, 12, (1, 1, .55)), (.62, .63, .64), METAL); done(b, "barn_lod0")
    b = B(); b.add(cyl("t", 2.1, 82, (0, 0, 40), "Z", seg=20, r2=1.2), (.80, .81, .82)); b.add(box("n", (3.2, 9.5, 3.2), (0, .8, 82), bev=1.0, seg=4), (.80, .81, .82)); hubz = 82.
    b.add(sphere("hub", 1.7, (0, -5.0, hubz), None, 16, 10, (1, 1.35, 1)), (.80, .81, .82), ROTOR, (0, 0, 1, 0))
    for k in range(3):
        a = k * 2 * math.pi / 3; rows = []
        for i in range(10):
            t = i / 9; r = 1.2 + 42 * t; ch = (1.6 if t < .05 else 3.6 * (1 - t) ** .75 + .35); tw = .5 * (1 - t); row = []
            for j in range(8): q = j / 8 * 2 * math.pi; x = math.cos(q) * ch / 2 + ch * .12; y = math.sin(q) * (.16 * ch if t > .05 else ch / 2); xx, yy = x * math.cos(tw) - y * math.sin(tw), x * math.sin(tw) + y * math.cos(tw); row.append(Vector((xx * math.cos(a) + r * math.sin(a), -5.0 + yy, hubz - xx * math.sin(a) + r * math.cos(a))))
            rows.append(row)
        o = grid_loft("bl", rows, closed_u=True, cap=True); recalc(o); smooth_angle(o, 60); b.add(o, (.82, .83, .84), ROTOR, (0, 0, 1, 0))
    done(b, "turbine_lod0")
    WH, FO = (.72, .72, .71), (.75, .50, .16)
    b = B(); b.add(sphere("d", 4.4, (0, 0, 0), None, 32, 16, (1, 1, .82)), WH); 
    for i in range(8): a = i / 8 * 2 * math.pi; b.add(tube("rib", [(math.cos(a) * 4.45 * math.cos(q), math.sin(a) * 4.45 * math.cos(q), 3.66 * math.sin(q)) for q in [k / 8 * 1.45 for k in range(9)]], .07, None, 6), (.45, .46, .47), METAL)
    b.add(cyl("tun", 1.35, 4.5, (5.6, 0, .75), "X", seg=24, bev=.12), WH); b.add(cyl("hat", .95, .12, (7.86, 0, .8), "X", seg=24, bev=.03), (.75, .33, .08)); b.add(cyl("c2", 2.5, 7, (-1, 7.2, 1.5), "X", seg=28, bev=.5), WH); b.add(cyl("lnk", .9, 4, (0, 4.4, .9), "Y", seg=18), (.45, .46, .47), METAL)
    for a in (-.6, .1, .8, 3.8): b.add(sphere("w", .42, (math.cos(a) * 4.15, math.sin(a) * 4.15, 1.35), None, 14, 8, (1, 1, 1)), (1., .75, .42), GLOW, (0, 0, 1, .9))
    for x in (-3, -1, 1): b.add(box("w2", (.9, .1, .5), (x, 4.74, 1.9), bev=.03), (1., .75, .42), GLOW, (0, 0, 1, .9))
    b.add(cyl("mast", .05, 5, (-3, 9, 5), "Z", seg=8), AL2, METAL); b.add(sphere("bl", .12, (-3, 9, 7.5), None, 8, 6), (1., .12, .06), GLOW, (0, 0, 1, .9)); done(b, "habitat_lod0")
    b = B(); b.add(cyl("ds", 2.1, 1.7, (0, 0, 2.3), "Z", seg=8, bev=.06), FO, METAL)
    for i in range(4):
        a = i * math.pi / 2 + .785; f = Vector((math.cos(a) * 4.1, math.sin(a) * 4.1, .12)); 
        for q in ((1.95, 2.9), (1.95, 1.7)): b.add(tube("leg", [(math.cos(a) * q[0], math.sin(a) * q[0], q[1]), f], .085, None, 8), FO, METAL)
        b.add(cyl("pad", .48, .12, f - Vector((0, 0, .02)), "Z", seg=20, bev=.03), FO, METAL)
    b.add(cyl("noz", .75, .9, (0, 0, 1.0), "Z", seg=20, r2=.35), (.10, .10, .11), METAL); b.add(cyl("as", 1.55, 1.7, (0, 0, 4.0), "Z", seg=10, bev=.15), (.62, .62, .63)); b.add(box("cab", (2.0, 1.7, 1.5), (0, -.9, 4.3), bev=.3), (.70, .70, .70)); b.add(cyl("tank", .8, 1.6, (1.6, .3, 3.9), "Y", seg=18, bev=.3), WH); b.add(cyl("tank", .8, 1.6, (-1.6, .3, 3.9), "Y", seg=18, bev=.3), WH)
    for s in (-1, 1): b.add(box("w", (.5, .06, .4), (s * .5, -1.76, 4.5), (.2, 0, s * -.15), bev=.02), (.9, .75, .5), GLOW, (0, 0, 1, .9))
    b.add(lathe("dish", [(0, .02), (.08, .35), (.22, .62), (.24, .62), (.10, .35), (.02, .02)], None, 24, "Z"), WH); b.f = b.f; done(b, "lander_lod0")
    b = B()
    for i in range(3): a = i * 2.094; b.add(tube("l", [(math.cos(a) * 1.5, math.sin(a) * 1.5, -.4), (math.cos(a) * .35, math.sin(a) * .35, 9)], .07, None, 6), AL2, METAL)
    for k in range(6): z = .8 + k * 1.4; r = 1.5 - 1.15 * (z + .4) / 9.4; b.add(tube("rg", [(math.cos(i * 2.094) * r, math.sin(i * 2.094) * r, z) for i in range(3)], .035, None, 5, closed=True), AL2, METAL)
    d = lathe("dish", [(0, .02), (.12, .8), (.45, 1.6), (.95, 2.3), (1.0, 2.3), (.50, 1.6), (.16, .8), (.05, .02)], None, 36, "Z"); d.data.transform(Matrix.Translation((0, 0, 9.6)) @ Matrix.Rotation(.75, 4, "X")); b.add(d, WH)
    b.add(tube("fd", [(0, -.6, 10.2), (0, -1.2, 10.9)], .05, None, 6), AL2, METAL); b.add(sphere("bl", .14, (0, .4, 9.3), None, 8, 6), (1., .12, .06), GLOW, (0, 0, 1, .9)); b.add(box("bx", (1.2, .8, 1.3), (1.6, 0, .5), bev=.05), (.60, .60, .58)); done(b, "antenna_lod0")
    b = B()
    for k in range(3):
        x = (k - 1) * 3.4; b.add(cyl("p", .07, 1.8, (x, 0, .6), "Z", seg=8), AL2, METAL); b.add(box("fr", (3.1, 2.0, .06), (x, 0, 1.55), (.62, 0, 0), bev=.01, seg=1), AL2, METAL); b.add(box("pv", (2.96, 1.86, .02), (x, -.025, 1.59), (.62, 0, 0), bev=0), (.022, .035, .10), METAL)
        for i in range(1, 6): g = box("g", (.012, 1.86, .024), (x - 1.48 + i * .493, -.026, 1.592), (.62, 0, 0), bev=0); b.add(g, AL2, METAL)
    done(b, "solar_lod0")
    b = B(); b.add(lathe("sh", [(.0, .02), (.05, .9), (.28, 1.35), (.42, 1.38), (.46, 1.2), (.80, .85), (.95, .4), (.98, .02)], None, 36, "Z"), (.70, .58, .36), METAL); 
    for i in range(3): a = i * 2.094; b.add(tube("ant", [(math.cos(a) * .7, math.sin(a) * .7, .85), (math.cos(a) * 1.1, math.sin(a) * 1.1, 1.9)], .018, None, 5), AL2, METAL)
    b.add(cyl("m", .10, .35, (0, 0, 1.1), "Z", seg=12, bev=.02), WH); b.add(sphere("bl", .07, (0, 0, 1.33), None, 8, 6), (.3, 1., .5), GLOW, (0, 0, 1, .9)); done(b, "probe_lod0")
    b = B(); rows = []
    for t in [i / 12 for i in range(13)]: w = 1.15 * (1 - .55 * t) * (1 - .9 * max(0, t - .9) / .1 * .7); tw = t * .7; rows.append([Vector((math.cos(tw + q) * w * (1 if j % 2 == 0 else .82), math.sin(tw + q) * w * .62 * (1 if j % 2 == 0 else .82), -.5 + 9.5 * t)) for j, q in enumerate([k / 8 * 2 * math.pi for k in range(8)])])
    o = grid_loft("ob", rows, closed_u=True, cap=True); recalc(o); smooth_angle(o, 25); b.add(o, (.045, .040, .070), METAL)
    for k in range(4): q = k / 4 * 2 * math.pi + .39; b.add(tube("gl", [(math.cos(t * .7 + q) * 1.15 * (1 - .55 * t) * .90, math.sin(t * .7 + q) * 1.15 * (1 - .55 * t) * .60, -.5 + 9.5 * t) for t in [.12 + i / 10 * .74 for i in range(11)]], .035, None, 5), (.15, .95, .85) if k % 2 else (.7, .3, 1.), GLOW, (0, 0, 1, .6))
    done(b, "obelisk_lod0")
AL2 = (.55, .56, .57)


reset()
forest_tree("oak", 11, 17.5, .46, .26, 6.4, 13, "oak", "bark", (.098, .132, .036), .0, .90, 11)
forest_tree("birch", 23, 16.5, .19, .24, 3.7, 16, "birch", "bark_birch", (.140, .172, .050), .3, .74, 9, .62)
forest_tree("maple", 37, 18.5, .38, .24, 5.6, 14, "maple", "bark", (.112, .150, .042), .6, .86, 11, .60, (.92, .92, .90))
spruce_tree("spruce", 3, 21.0, .30, 3.5, 34, 9, (.040, .070, .036), .1)
pine(); acacia(); alien(); understory(); cliffs(); pylon()
tuft("bush", 2, 11, 1.5, 1.25, "bush", (.105, .145, .045), LEAF, .4, .42); tuft("heather", 4, 9, .85, .55, "heather", (.180, .120, .110), NEEDLE, .8, .38); tuft("sage", 6, 9, .95, .75, "sage", (.230, .240, .165), NEEDLE, .7, .30)
rocks(); furniture(); buildings()
for lod, (n, seg) in enumerate(((9, 3), (5, 2))):  # grass tuft from real blades
    R.seed(1); b = B()
    for i in range(n):
        a = i * 2.4; r = .03 + .17 * R.random(); L = R.uniform(.26, .52); w = .0105 * (1 if lod == 0 else 1.7); p = Vector((math.cos(a) * r, math.sin(a) * r, -.03)); lean_ = Vector((math.cos(a + .6), math.sin(a + .6), 0)) * R.uniform(.25, .75); s = Vector((-lean_.y, lean_.x, 0)).normalized(); rows = []; lum = R.uniform(.8, 1.2)
        for k in range(seg + 1): t = k / seg; q = p + Vector((0, 0, L * t * (1 - .18 * t))) + lean_ * L * t * t; ww = w * (1 - t ** 1.5) + .0008; rows.append([b.vert(q + s * ww * u, (lean_.x * .25, lean_.y * .25, 1), (t, 0), (lum, lum, lum), LEAF, (R.random(), t, .35 + .65 * t, .5)) for u in (-1, 1)])
        for x, y in zip(rows, rows[1:]): b.f.append((x[0], x[1], y[1], y[0]))
    done(b, f"grass_lod{lod}")
print({o.name: tris(o) for o in OUT_})
for i, o in enumerate(OUT_): o.location = (0, 0, 0)
export(OUT_, "scenery", export_attributes=True)
save("scenery")
