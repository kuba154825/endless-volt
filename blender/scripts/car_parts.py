"""Exterior of the Volt GT: panels cut from the master surface, glass, lamps, wheels, wipers."""
from car_surface import *
from mathutils.bvhtree import BVHTree
import numpy as np

GAP = .0042


def mats():
    M = {}
    M["paint"] = mat("paint", (.030, .115, .165), .60, .30, coat=1.)
    M["black"] = mat("trim_black", (.012, .012, .013), 0, .16, coat=.6)
    M["plastic"] = mat("plastic", (.022, .022, .024), 0, .62)
    M["rubber"] = mat("rubber", (.018, .018, .019), 0, .82)
    M["satin"] = mat("satin_metal", (.62, .63, .65), 1, .30)
    M["glass"] = mat("glass", (.75, .80, .80), 0, .02, alpha=.22)
    M["glass_ws"] = mat("glass_windscreen", (.80, .84, .84), 0, .02, alpha=.12)
    M["lamp_glass"] = mat("lamp_glass", (.8, .85, .9), 0, .03, alpha=.16)
    M["lamp_red"] = mat("lamp_red", (.35, .008, .010), 0, .08, coat=1.)
    M["led_white"] = mat("led_white", (.9, .92, .95), 0, .3, emit=(1, .97, .92), strength=4)
    M["led_drl"] = mat("led_drl", (.9, .92, .95), 0, .3, emit=(.9, .96, 1), strength=3)
    M["led_red"] = mat("led_red", (.6, .01, .01), 0, .3, emit=(1, .02, .012), strength=3)
    M["led_brake"] = mat("led_brake", (.5, .01, .01), 0, .3, emit=(1, .02, .012), strength=1.5)
    M["led_amber"] = mat("led_amber", (.6, .25, .02), 0, .3, emit=(1, .42, .03), strength=1.5)
    M["led_reverse"] = mat("led_reverse", (.7, .7, .7), 0, .3, emit=(1, 1, 1), strength=.5)
    M["mirror"] = mat("mirror", (.92, .93, .94), 1, .02)
    M["mesh"] = mat("grille", (.03, .03, .032), .4, .5)
    M["rim"] = mat("rim", (.42, .43, .45), 1, .26, coat=.4)
    M["rim_dark"] = mat("rim_dark", (.035, .036, .04), .6, .34, coat=.5)
    M["disc"] = mat("brake_disc", (.46, .45, .44), 1, .34)
    M["caliper"] = mat("caliper", (.62, .22, .035), .2, .35, coat=.6)
    return M


def rounded(pts, r, seg=5):
    """Fillet every corner of a 2D polygon. r may be a list."""
    n = len(pts); out = []
    for i, p in enumerate(pts):
        p = Vector(p); a = Vector(pts[i - 1]); b = Vector(pts[(i + 1) % n])
        R = r[i] if isinstance(r, (list, tuple)) else r
        da, db = (a - p), (b - p)
        R = min(R, da.length * .48, db.length * .48)
        if R < 1e-4: out.append(p); continue
        s, e = p + da.normalized() * R, p + db.normalized() * R
        for k in range(seg + 1):
            t = k / seg; out.append((1 - t) ** 2 * s + 2 * t * (1 - t) * p + t * t * e)
    return out


def offset(poly, d):
    """Grow (+) or shrink (-) a closed 2D polygon."""
    P = [Vector(p) for p in poly]; n = len(P)
    area = sum(P[i].x * P[(i + 1) % n].y - P[(i + 1) % n].x * P[i].y for i in range(n))
    s = 1 if area > 0 else -1; out = []
    for i in range(n):
        a = (P[i] - P[i - 1]); b = (P[(i + 1) % n] - P[i])
        a = a.normalized() if a.length > 1e-9 else b.normalized(); b = b.normalized() if b.length > 1e-9 else a
        na, nb = Vector((a.y, -a.x)) * s, Vector((b.y, -b.x)) * s
        m = na + nb; m = m / max(.35, m.length_squared / 2) if m.length > 1e-6 else na
        out.append(P[i] + m * d)
    return out


def sym(half):
    """Half outline from centre top around to centre bottom -> full symmetric polygon."""
    return [tuple(p) for p in half] + [(-p[0], p[1]) for p in reversed(half) if abs(p[0]) > 1e-6]


def prism(poly, axis, a, b, flip=False):
    """Extrude 2D polygon along axis. axis X: (y,z); Y: (x,z); Z: (x,y)."""
    f = {"X": lambda p, t: (t, p[0], p[1]), "Y": lambda p, t: (p[0], t, p[1]), "Z": lambda p, t: (p[0], p[1], t)}[axis]
    n = len(poly); V = [f(p, a) for p in poly] + [f(p, b) for p in poly]
    F = [tuple(range(n)), tuple(range(2 * n - 1, n - 1, -1))] + [(i, i + n, (i + 1) % n + n, (i + 1) % n) for i in range(n)]
    o = obj_from("prism", V, F, None, smooth=False); recalc(o)
    return o


def dup(o, name=None):
    c = o.copy(); c.data = o.data.copy(); link(c); c.name = name or o.name + "_c"; return c


def cut(o, poly, axis, a, b, op="DIFFERENCE"):
    return boolean(o, prism(poly, axis, a, b), op)


def empty_mesh(o): return len(o.data.polygons) == 0


class Skin:
    """Master surface with BVH, used to classify faces and restore exact normals after booleans."""
    def __init__(self, patch, name, du, dv):
        self.solid = patch.mesh(name + "_solid", du, dv, cap=True)
        ref = patch.mesh(name + "_ref", 24, 10)
        self.V = [v.co.copy() for v in ref.data.vertices]; self.N = [v.normal.copy() for v in ref.data.vertices]
        self.F = [tuple(p.vertices) for p in ref.data.polygons]
        self.bvh = BVHTree.FromPolygons(self.V, self.F)
        bpy.data.objects.remove(ref)
        # inner offset solid
        inn = dup(self.solid, name + "_inner"); self.inner = inn

    def shell(self, t, name, drop=.3):
        """Hollow shell of thickness t, open underneath."""
        inn = dup(self.solid); zmin = min(v.co.z for v in inn.data.vertices)
        for v in inn.data.vertices:
            n = self.normal(v.co)[0]
            low = v.co.z < zmin + .012
            v.co -= n * t
            if low: v.co.z = zmin - drop
        # push the whole lowest ring below so that the shell is open
        for p in inn.data.polygons:
            if all(inn.data.vertices[i].co.z < zmin for i in p.vertices): pass
        recalc(inn)
        o = dup(self.solid, name)
        return boolean(o, inn)

    def normal(self, p):
        loc, n, i, d = self.bvh.find_nearest(p)
        if loc is None: return Vector((0, 0, 1)), 9
        f = self.F[i]; w = [1 / max(1e-7, (loc - self.V[k]).length) ** 2 for k in f]; s = sum(w)
        out = Vector((0, 0, 0))
        for k, a in zip(f, w): out += self.N[k] * (a / s)
        return out.normalized(), d

    def outer_only(self, o, tol=.0016):
        bm = bmesh.new(); bm.from_mesh(o.data)
        kill = []
        for f in bm.faces:
            c = f.calc_center_median(); n, d = self.normal(c)
            if d > tol or n.dot(f.normal) < .5: kill.append(f)
        bmesh.ops.delete(bm, geom=kill, context="FACES"); bm.to_mesh(o.data); bm.free()
        return o

    def drop_inner(self, o, t):
        """Remove the hidden inside skin but keep the gap walls."""
        bm = bmesh.new(); bm.from_mesh(o.data); kill = []
        for f in bm.faces:
            c = f.calc_center_median(); n, d = self.normal(c)
            if d > t * .8 and n.dot(f.normal) < -.6: kill.append(f)
        bmesh.ops.delete(bm, geom=kill, context="FACES"); bm.to_mesh(o.data); bm.free()
        return o

    def fix(self, o, tol=.0025, m=None):
        """Custom split normals: exact on the outer skin, rolled over the last millimetres at an edge, flat on gap walls."""
        me = o.data
        m = m or next((x for x in me.materials if x), None)  # booleans may insert empty slots
        me.materials.clear()
        if m: me.materials.append(m)
        for p in me.polygons: p.material_index = 0
        bm = bmesh.new(); bm.from_mesh(me)
        bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=.00035)
        bmesh.ops.dissolve_degenerate(bm, edges=bm.edges, dist=.0003)
        bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 4])
        bm.to_mesh(me); bm.free()
        me.shade_smooth()
        out = [None] * len(me.loops)
        cache = {}
        dark = bpy.data.materials.get("plastic")
        if m and m.name == "paint" and dark: me.materials.append(dark)
        for p in me.polygons:
            n, d = self.normal(p.center)
            skin = d < tol and n.dot(p.normal) > .55
            if not skin and len(me.materials) > 1: p.material_index = 1  # gap walls and inside skins are unpainted
            for li in p.loop_indices:
                vi = me.loops[li].vertex_index
                if skin:
                    if vi not in cache: cache[vi] = self.normal(me.vertices[vi].co)[0]
                    out[li] = cache[vi]
                else: out[li] = p.normal.copy()
        me.normals_split_custom_set(out)
        return o


# ---------------------------------------------------------------- outlines
DOOR = rounded([(.800, .205), (.765, .52), (.700, .78), (.690, 1.02), (-.640, 1.02), (-.690, .80), (-.800, .60), (-.755, .36), (-.640, .205)], [.05, .3, .12, 0, 0, .12, .16, .12, .05])
WIN_F = rounded([(.700, .822), (.640, .835), (.140, 1.150), (-.080, 1.183), (-.330, 1.196), (-.585, 1.196), (-.615, .872), (0, .836)], [.02, .02, .10, .12, .1, .012, .012, .2])
WIN_R = rounded([(-.640, .874), (-.622, 1.193), (-.780, 1.176), (-.940, 1.115), (-1.215, .962), (-1.235, .930), (-1.10, .902)], [.012, .012, .10, .10, .05, .02, .2])
WS = rounded(sym([(0, 1.100), (.31, 1.080), (.56, .985), (.675, .815), (.600, .470), (.512, .150), (.43, .190), (.22, .222), (0, .228)]), [.2] + [.2, .16, .05, .3, .06, .1, .2] + [.2] + [.2, .1, .06, .3, .05, .16, .2], 4)
BL = rounded(sym([(0, -1.205), (.20, -1.195), (.40, -1.150), (.470, -1.190), (.575, -1.660), (.555, -1.880), (.44, -2.010), (.24, -2.080), (0, -2.095)]), [.2] + [.2, .1, .05, .3, .08, .1, .2] + [.2] + [.2, .1, .08, .3, .05, .1, .2], 4)
HOOD = rounded(sym([(0, 2.215), (.30, 2.200), (.56, 2.105), (.700, 1.930), (.750, 1.560), (.745, 1.200), (.730, .985), (.590, 1.105), (.315, 1.195), (0, 1.215)]), [.2] + [.2, .16, .1, .3, .3, .03, .16, .2] + [.2] + [.2, .16, .03, .3, .3, .1, .16, .2], 4)
DECK = rounded(sym([(0, -2.00), (.50, -1.90), (.660, -2.060), (.640, -2.250), (.36, -2.368), (0, -2.385)]), [0] + [.02, .06, .08, .2] + [.2] + [.2, .08, .06, .02], 4)
HEAD = lambda s: [(s * x, z) for x, z in rounded([(.405, .530), (.420, .556), (.70, .580), (.965, .640), (.985, .618), (.86, .574), (.66, .541)], [.008, .008, .1, .006, .006, .08, .1])]
TAIL = rounded(sym([(0, .797), (.62, .795), (1.02, .770), (1.02, .728), (.62, .757), (0, .759)]), [0, .2, 0, 0, .2, 0, .2, 0, 0, .2], 4)
INTAKE = rounded(sym([(0, .322), (.56, .318), (.66, .272), (.58, .188), (0, .180)]), [0, .03, .03, .03, 0, .03, .03, .03], 4)
VENT = lambda s: [(s * x, z) for x, z in rounded([(.735, .200), (.725, .400), (.752, .425), (.800, .420), (.800, .215)], .014)]
DIFF = rounded(sym([(0, .445), (.54, .440), (.68, .390), (.62, .200), (0, .200)]), [0, .04, .03, .03, 0, .03, .03, .04], 4)
PLATE = rounded([(-.265, .500), (.265, .500), (.265, .625), (-.265, .625)], .015)
PORT = rounded([(-1.855, .630), (-1.745, .630), (-1.745, .740), (-1.855, .740)], .03)
HANDLE = rounded([(-.590, .640), (-.370, .640), (-.370, .668), (-.590, .668)], .012)


def build_exterior(M, q=1.):
    P = {}
    LB = lower_body(); GH = greenhouse()
    body = Skin(LB, "body", max(3, round(7 * q)), max(2, round(4 * q))); top = Skin(GH, "gh", max(4, round(7 * q)), max(3, round(5 * q)))
    T = .020
    sh = body.shell(T, "shell"); sh.data.materials.append(M["paint"])
    # cabin opening, wheel arches
    base = [GH.at(u / 4, .55) for u in range(0, GH.nc * 4 + 1)]
    open_ = offset(sym([(p.x, p.y) for p in base]), -.030)
    cut(sh, open_, "Z", .70, 1.1)
    for y in (FRONT_AXLE, REAR_AXLE):
        cut(sh, [(y + math.cos(a) * .372, .335 + math.sin(a) * .372) for a in [i / 64 * 2 * math.pi for i in range(64)]], "X", -1.2, -.52)
        cut(sh, [(y + math.cos(a) * .372, .335 + math.sin(a) * .372) for a in [i / 64 * 2 * math.pi for i in range(64)]], "X", .52, 1.2)
    # apertures: lens = piece of the original skin, body gets a slightly larger hole
    def aperture(poly, axis, a, b, m, name, inset=.0, lens=True, gap=GAP):
        l = None
        if lens:
            l = dup(body.solid, name); l.data.materials.clear(); l.data.materials.append(m)
            cut(l, offset(poly, -gap / 2), axis, a, b, "INTERSECT"); body.outer_only(l); body.fix(l)
            if inset:
                for v in l.data.vertices: v.co -= body.normal(v.co)[0] * inset
        cut(sh, offset(poly, gap / 2), axis, a, b)
        return l
    P["lens_front"] = [aperture(HEAD(s), "Y", 1.80, 2.6, M["lamp_glass"], "lens") for s in (1, -1)]
    P["lens_rear"] = [aperture(TAIL, "Y", -2.6, -1.93, M["lamp_glass"], "lens_r")]
    aperture(INTAKE, "Y", 2.0, 2.6, None, "", lens=False)
    for s in (1, -1): aperture(VENT(s), "Y", 1.9, 2.6, None, "", lens=False)
    aperture(DIFF, "Y", -2.6, -2.0, None, "", lens=False)
    aperture(PLATE, "Y", -2.6, -2.2, None, "", lens=False)
    P["charge_port"] = aperture(PORT, "X", -1.2, -.8, M["paint"], "charge_port", gap=.003)
    P["handles"] = [aperture(HANDLE, "X", *((.8, 1.2) if s > 0 else (-1.2, -.8)), M["satin"], "handle", inset=.002, gap=.003) for s in (1, -1)]
    # doors, hood, deck
    def panel(poly, axis, a, b, name):
        p = dup(sh, name); cut(p, offset(poly, -GAP / 2), axis, a, b, "INTERSECT"); cut(sh, offset(poly, GAP / 2), axis, a, b)
        body.drop_inner(p, T); return body.fix(p)
    P["door_R"] = panel(DOOR, "X", .5, 1.3, "door_R"); P["door_L"] = panel(DOOR, "X", -1.3, -.5, "door_L")
    P["hood"] = panel(HOOD, "Z", .60, 1.1, "hood"); P["deck"] = panel(DECK, "Z", .84, 1.1, "deck")
    # bumper split lines: shallow grooves
    for s in (1, -1):
        for line in ([(1.862, .400), (1.905, .500), (1.950, .640)], [(-1.808, .430), (-1.900, .560), (-1.985, .745)]):
            n = [Vector(p) for p in line]; w = GAP / 2
            pl = [(p.x + w, p.y) for p in n] + [(p.x - w, p.y) for p in reversed(n)]
            cut(sh, pl, "X", *((.80, 1.3) if s > 0 else (-1.3, -.80)))
    body.drop_inner(sh, T); body.fix(sh)
    # sill and lower lip are gloss black
    for o in (sh, P["door_L"], P["door_R"]):
        o.data.materials.append(M["black"])
        for f in o.data.polygons:
            if f.center.z < .178 + .06 * max(0, min(1, (-1.7 - f.center.y) / .4)) and f.center.z < .27: f.material_index = 2
    sh.name = "body_shell"; P["body"] = sh

    # --- greenhouse
    roof = top.shell(.024, "roof"); roof.data.materials.append(M["paint"])
    wins = [("windscreen", WS, "Z", .6, 1.5, "glass_ws"), ("glass_FL", WIN_F, "X", -1.2, -.3, "glass"), ("glass_FR", WIN_F, "X", .3, 1.2, "glass"),
            ("glass_RL", WIN_R, "X", -1.2, -.3, "glass"), ("glass_RR", WIN_R, "X", .3, 1.2, "glass"), ("glass_back", BL, "Z", .6, 1.5, "glass")]
    P["glass"] = []; seals = []
    for name, poly, ax, a, b, m in wins:
        g = dup(top.solid, name); g.data.materials.append(M[m]); cut(g, offset(poly, -.001), ax, a, b, "INTERSECT"); top.outer_only(g); top.fix(g)
        P["glass"].append(g)
        r = dup(top.solid, "seal"); r.data.materials.append(M["black"])
        cut(r, offset(poly, .016), ax, a, b, "INTERSECT"); cut(r, offset(poly, -.004), ax, a, b); top.outer_only(r); top.fix(r)
        for v in r.data.vertices: v.co += top.normal(v.co)[0] * .0012
        seals.append(r)
        cut(roof, poly, ax, a, b)
    # keep only what is above the shoulder
    bm = bmesh.new(); bm.from_mesh(roof.data)  # only the part above the headliner can never be seen
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.normal.z < -.72 and abs(f.calc_center_median().x) < .50 and -1.10 < f.calc_center_median().y < .06 and top.normal(f.calc_center_median())[1] > .018], context="FACES"); bm.to_mesh(roof.data); bm.free()
    top.fix(roof)  # the inside skin stays: it is visible from the cabin around the pillars
    P["roof"] = roof; P["seals"] = seals
    pil = rounded([(-.575, .855), (-.575, 1.205), (-.665, 1.205), (-.665, .858)], .004)
    for s in (1, -1):  # gloss B pillar
        r = dup(top.solid, "bp"); r.data.materials.append(M["black"]); cut(r, pil, "X", *((.3, 1.2) if s > 0 else (-1.2, -.3)), "INTERSECT"); top.outer_only(r); top.fix(r)
        for v in r.data.vertices: v.co += top.normal(v.co)[0] * .0016
        seals.append(r)
    # gasket where cabin meets body
    ring = [GH.at(u / 6, .62) for u in range(0, GH.nc * 6 + 1)]
    loop = ring + [mx(p) for p in reversed(ring[1:-1])]
    loop = [Vector((p.x, p.y, body.bvh.ray_cast(Vector((p.x, p.y, 1.2)), Vector((0, 0, -1)))[0].z)) if body.bvh.ray_cast(Vector((p.x, p.y, 1.2)), Vector((0, 0, -1)))[0] else p for p in loop]
    seals.append(tube("gasket", loop, .0075, M["rubber"], 6, closed=True))
    P["skin_body"], P["skin_top"], P["GH"], P["LB"] = body, top, GH, LB

    # --- pockets behind the apertures
    ex = []
    ex.append(box("bay_f", (1.30, .10, .20), (0, 2.12, .25), m=M["plastic"], bev=.01))
    bars = []
    for i in range(7): bars.append(box("bar", (1.24, .012, .006), (0, 2.265 - abs(0) * .0, .190 + i * .021), (.5, 0, 0), M["black"], .001, 1))
    ex += bars
    for i in range(-9, 10): ex.append(box("bar", (.005, .010, .15), (i * .064, 2.255 - .05 * (i / 9) ** 2, .252), m=M["mesh"], bev=0))
    for s in (1, -1):
        ex.append(box("vent", (.10, .02, .24), (s * .765, 1.98, .31), (0, 0, s * -.5), M["plastic"], .004))
        for i in range(4): ex.append(box("vf", (.09, .03, .004), (s * .765, 2.05, .245 + i * .045), (0, .1 * s, s * -.5), M["satin"] if i == 3 else M["black"], .001, 1))
    # headlamps
    P["head"] = []; P["drl"] = []; P["amber"] = []
    fpt = lambda x, z: body.bvh.ray_cast(Vector((x, 3, z)), Vector((0, -1, 0)))[0]
    for s in (1, -1):
        hs = []
        ex.append(grid_loft("lampbox", [[Vector((s * x, (fpt(s * x, z) or Vector((0, 1.86, 0))).y - .075, z)) for x in (.38, .5, .6, .7, .8, .9, .945)] for z in (.515, .56, .62, .66)], M["plastic"], flip=s < 0))
        path = []
        for k in range(18):
            t = k / 17; x = .425 + t * .515; z = .5385 + .035 * t + .044 * t * t
            p = fpt(s * x, z)
            if p: path.append(p - body.normal(p)[0] * .016)
        P["drl"].append(tube("drl", path, .0042, M["led_drl"], 8))
        for k, (x, z) in enumerate(((.545, .5535), (.655, .562), (.762, .5785))):
            p = fpt(s * x, z) - Vector((0, .034, 0))
            c = cyl("proj", .0125, .03, (0, 0, 0), "Y", M["satin"], 24, .002); l = cyl("lens", .0100, .032, (0, .0006, 0), "Y", M["led_white"], 20, .003)
            sq = Matrix.Translation(p) @ Matrix.Diagonal((1.7, 1, .82, 1))
            for o in (c, l): o.data.transform(sq)
            ex.append(c); hs.append(l)
        P["head"] += hs
        am = [p - Vector((0, .006, -.010)) for p in path[9:16]]
        P["amber"].append(tube("amber", am, .0028, M["led_amber"], 6))
    # tail lamps
    rpt = lambda x, z: body.bvh.ray_cast(Vector((x, -3, z)), Vector((0, 1, 0)))[0]
    def rin(x, z, d):
        p = rpt(x, z)
        return p - body.normal(p)[0] * d
    xs = [i / 40 * 2 - 1 for i in range(41)]
    ex.append(grid_loft("tailbox", [[(rpt(x * .955, z) or Vector((0, -2, 0))) * 1 + Vector((0, .05, 0)) for x in xs] for z in (.745, .765, .785, .805)], M["plastic"], flip=True))
    P["tail"] = [tube("tail", [rin(x * .945, .7815 - .016 * max(0, abs(x) - .6) / .4, .013) for x in xs], .0045, M["led_red"], 8)]
    P["brake"] = [tube("brk", [rin(s * (.50 + .40 * t / 8), .768 - .013 * t / 8, .014) for t in range(9)], .0055, M["led_brake"], 8) for s in (1, -1)]
    P["brake"].append(box("brk3", (.30, .006, .008), (0, -1.250, 1.140), (.45, 0, 0), M["led_brake"], .002))
    P["amber"] += [tube("amb", [rin(s * (.905 + .05 * t / 4), .765 - .008 * t / 4, .016) for t in range(5)], .0045, M["led_amber"], 6) for s in (1, -1)]
    P["reverse"] = [box("rev", (.09, .01, .010), (s * .46, -2.205, .412), m=M["led_reverse"], bev=.003) for s in (1, -1)]
    # diffuser, plate, underbody
    ex.append(box("diff", (1.22, .03, .24), (0, -2.130, .345), (.35, 0, 0), M["black"], .006))
    for i in range(-3, 4): ex.append(box("fin", (.007, .15, .070), (i * .165, -2.120 + .012 * abs(i), .285), (.42, 0, 0), M["black"], .003))
    ex.append(box("plate_bay", (.55, .02, .14), (0, -2.335, .562), m=M["plastic"], bev=.004)); ex.append(box("plate", (.50, .006, .11), (0, -2.349, .562), m=mat("plate", (.75, .76, .74), 0, .45), bev=.003))
    ex.append(box("floor", (1.62, 2.12, .03), (0, .02, .150), m=M["plastic"], bev=.01)); ex.append(box("floor_f", (1.16, 1.02, .03), (0, 1.52, .165), m=M["plastic"], bev=.01)); ex.append(box("floor_r", (1.16, 1.0, .03), (0, -1.46, .195), (-.10, 0, 0), M["plastic"], .01))
    # wheel arch liners
    for y in (FRONT_AXLE, REAR_AXLE):
        for s in (1, -1):
            rows = [[Vector((s * x, y + math.cos(a) * .378, .335 + math.sin(a) * .378)) for a in [(-20 + i * 11) * math.pi / 180 for i in range(21)]] for x in (.935, .56)]
            o = grid_loft("liner", rows, M["plastic"], flip=s > 0); recalc(o); ex.append(o)
            o.data.materials[0].use_backface_culling = False
            ex.append(cyl("liner_in", .378, .004, (s * .558, y, .335), "X", M["plastic"], 32))
    # cowl under the wipers
    cw = [[Vector((p.x * f, p.y + d, z)) for p in [GH.at(u / 4, .5) for u in range(0, 17)]] for f, d, z in ((1.0, .075, .772), (1., .03, .783), (.98, -.03, .776))]
    for s in (1, -1): ex.append(grid_loft("cowl", [[Vector((s * p.x, p.y, p.z)) for p in r] for r in cw], M["plastic"], flip=s > 0)); recalc(ex[-1])
    P["extra"] = ex

    # --- door mirrors
    for s, tag in ((-1, "L"), (1, "R")):
        rows = []
        for k, (dy, sx, sz) in enumerate(((.118, .22, .16), (.108, .52, .44), (.070, .86, .80), (.018, 1., .98), (-.040, 1.02, 1.02), (-.056, 1., 1.))):
            rows.append([Vector((s * (1.000 + math.copysign(abs(math.cos(a)) ** .55, math.cos(a)) * .108 * sx - .035 * (1 - sx)), .575 + dy - .020 * math.cos(a), .897 + math.copysign(abs(math.sin(a)) ** .55, math.sin(a)) * (.062 - .010 * math.cos(a)) * sz - .010 * (1 - sz))) for a in [i / 28 * 2 * math.pi for i in range(28)]])
        h = grid_loft("mir_h", rows, M["paint"], closed_u=True, cap=True, subd=1); recalc(h); smooth_angle(h, 50)
        inner = [p.copy() for p in rows[-1]]; c = sum(inner, Vector()) / len(inner)
        g = obj_from("mirror_glass_" + tag, [c + Vector((0, -.0012, 0))] + [c + (p - c) * .93 + Vector((0, -.0012, 0)) for p in inner], [(0, i + 1, (i + 1) % 28 + 1) for i in range(28)], M["mirror"]); recalc(g)
        if g.data.polygons[0].normal.y > 0: g.data.flip_normals()
        a = Vector((s * .852, .60, .800)); st = tube("stalk", [a, Vector((s * .885, .60, .826)), Vector((s * .935, .588, .842)), Vector((s * .975, .580, .848))], [.024, .019, .017, .019], M["black"], 12, 10, flat=.42)
        P["mirror_" + tag] = join([h, st], "mirror_" + tag); P["mirror_glass_" + tag] = g
        tube_ = tube("ind", [Vector((s * (.955 + .13 * t / 6), .668 - .045 * (t / 6) ** 2 - .02 * t / 6, .884)) for t in range(7)], .003, M["led_amber"], 6); P["amber"].append(tube_)
    # small glyph: an original lightning-arc emblem, front and rear
    def glyph(at, scale, rot):
        pts = [(-.5, .1), (-.05, .5), (.03, .12), (.5, .02), (.05, -.5), (-.03, -.10)]
        o = prism([(x * scale, y * scale) for x, y in pts], "Y", -.0015, .0015); o.data.materials.append(M["satin"]); bevel(o, .0006, 1)
        o.data.transform(Matrix.Translation(at) @ Matrix.Rotation(rot, 4, "X")); return o
    p = body.bvh.ray_cast(Vector((0, 2.30, 1)), Vector((0, 0, -1)))[0]
    ex.append(glyph(p + Vector((0, 0, .001)), .055, -math.pi / 2 + .18)); p = rpt(0, .70); ex.append(glyph(p + Vector((0, -.001, 0)), .06, 0))
    for o in (body.solid, body.inner, top.solid, top.inner): bpy.data.objects.remove(o)
    return P


# ---------------------------------------------------------------- wheels
def tread_profile():
    w = .1225; r = WHEEL_R
    return [(-.108, .247), (-.119, .256), (-.1245, .275), (-.1255, .297), (-.121, .318), (-.112, .3315), (-.098, .3372), (-.080, .3392), (-.0555, .3398), (-.0535, .3325), (-.0475, .3325), (-.0455, .3399),
            (-.0045, .34), (-.003, .3325), (.003, .3325), (.0045, .34), (.0455, .3399), (.0475, .3325), (.0535, .3325), (.0555, .3398), (.080, .3392), (.098, .3372), (.112, .3315), (.121, .318), (.1255, .297), (.1245, .275), (.119, .256), (.108, .247)]


def build_wheel(M, tyre_mat, seg=50):
    """Wheel centred on the origin, outer face towards +X."""
    parts = []
    tyre = lathe("tyre", tread_profile(), tyre_mat, seg, uv_rep=(24, 1)); recalc(tyre)
    rim = [(-.112, .249), (-.116, .255), (-.111, .257), (-.105, .246), (-.090, .232), (-.02, .222), (.06, .226), (.098, .240), (.108, .2505), (.115, .2575), (.1185, .2545), (.114, .247), (.106, .239), (.085, .228)]
    parts.append(lathe("barrel", rim, M["rim"], seg)); recalc(parts[-1])
    # five twin blades with dark aero inserts
    for k in range(5):
        a0 = k * 2 * math.pi / 5
        for side in (-1, 1):
            rows = []
            for i in range(7):
                t = i / 6; r = .050 + t * .186
                off = side * (.13 + .19 * t + .05 * t * t) * (1 - .10 * t)
                wd = (.0165 - .004 * t) / r; x = .070 + .030 * math.sin(t * 1.9) + .010 * t; th = .024 - .008 * t
                a = a0 + off
                pt = lambda aa, xx: Vector((xx, math.cos(aa) * r, math.sin(aa) * r))
                rows.append([pt(a - wd, x - th), pt(a - wd * 1.02, x - .003), pt(a - wd * .72, x + .0008), pt(a + wd * .72, x + .0008), pt(a + wd * 1.02, x - .003), pt(a + wd, x - th)])
            o = grid_loft("blade", rows, M["rim"], closed_u=True, cap=True); recalc(o); smooth_angle(o, 42); parts.append(o)
        rows = []
        for i in range(7):
            t = i / 6; r = .088 + t * .143; hw = (.105 + .18 * t + .04 * t * t) * .93
            rows.append([Vector((.070 + .024 * math.sin(t * 1.9) - .010 - .012 * (1 - (j / 6 * 2 - 1) ** 2), math.cos(a0 + (j / 6 * 2 - 1) * hw) * r, math.sin(a0 + (j / 6 * 2 - 1) * hw) * r)) for j in range(7)])
        o = grid_loft("aero", rows, M["rim_dark"]); so = o.modifiers.new("s", "SOLIDIFY"); so.thickness = .004; so.offset = 0; apply_mods(o); recalc(o); smooth_angle(o, 40); parts.append(o)
    hub = lathe("hub", [(.030, .070), (.066, .070), (.078, .062), (.081, .050), (.079, .034), (.084, .032), (.0865, .028), (.0870, .0001)], M["rim"], 40); recalc(hub); parts.append(hub)
    parts.append(cyl("cap", .026, .004, (.0875, 0, 0), "X", M["black"], 32, .0012))
    for k in range(5):
        a = (k + .5) * 2 * math.pi / 5; parts.append(cyl("nut", .0085, .016, (.079, math.cos(a) * .050, math.sin(a) * .050), "X", M["satin"], 6, .0015))
    parts.append(cyl("valve", .003, .03, (.112, .235, 0), "X", M["rubber"], 8))
    wheel = join(parts, "wheel")
    disc = [lathe("d", [(-.012, .075), (-.012, .176), (-.0135, .178), (.0135, .178), (.012, .176), (.012, .075), (.030, .072), (.034, .060), (.034, .030)], M["disc"], 64)]
    recalc(disc[0])
    for k in range(30):
        a = k / 30 * 2 * math.pi; r = .10 + .062 * ((k * 3) % 5) / 4; disc.append(cyl("h", .0036, .0275, (0, math.cos(a) * r, math.sin(a) * r), "X", M["plastic"], 6))
    disc = join(disc, "brake_disc")
    cal = []
    rows = []
    for x, ro, ri in ((-.040, .186, .118), (-.046, .182, .122), (.034, .182, .122), (.040, .186, .118)): pass
    outl = []
    for i in range(13): a = -.62 + i / 12 * 1.24; outl.append((math.cos(a) * .196, math.sin(a) * .196))
    for i in range(13): a = .60 - i / 12 * 1.20; outl.append((math.cos(a) * .112, math.sin(a) * .112))
    c = prism(outl, "X", -.044, .040); c.data.materials.append(M["caliper"])
    sl = prism([(math.cos(a) * r, math.sin(a) * r) for a, r in [(-.9 + i / 12 * 1.8, .181) for i in range(13)] + [(.9 - i / 12 * 1.8, .05) for i in range(13)]], "X", -.018, .018)
    boolean(c, sl); bevel(c, .005, 2, 40); cal.append(c)
    for a in (-.34, 0, .34): cal.append(cyl("pist", .019, .007, (.041, math.cos(a) * .150, math.sin(a) * .150), "X", M["caliper"], 14, .003, bseg=1))
    caliper = join(cal, "caliper")
    return tyre, wheel, disc, caliper


# ---------------------------------------------------------------- wipers
def build_wipers(M, P):
    top = P["skin_top"]; out = []
    ws = lambda x, s: None
    # plane fitted through the glass: also defines the UV space of the rain simulation
    O = Vector((0, 1.085, .806)); up = (Vector((0, .235, 1.206)) - O).normalized(); right = Vector((1, 0, 0)); n = right.cross(up).normalized()
    if n.z < 0: n = -n
    info = {"O": O, "U": right, "V": up, "N": n}
    for tag, px, L, r0 in (("L", -.600, .630, .055), ("R", -.030, .560, .055)):
        q = top.bvh.find_nearest(O + right * px - up * .055)[0]
        base = q + Vector((0, .030, -.012))
        def hit(p, lift):
            h = top.bvh.ray_cast(p + n * .3, -n)
            return (h[0] if h[0] else p) + n * lift
        ang = .075
        d = (right * math.cos(ang) + up * math.sin(ang))
        side = n.cross(d).normalized()
        tipc = base + d * (r0 + L * .52)
        parts = [cyl("piv", .017, .026, (0, 0, 0), "Z", M["plastic"], 24, .004)]
        parts[0].data.transform(Matrix.Translation(base) @ n.to_track_quat("Z", "Y").to_matrix().to_4x4())
        c = hit(tipc, .021)
        parts.append(tube("arm", [base + n * .008, base + d * .10 + n * .024, base.lerp(c, .55) + n * .020, c], [.0095, .0085, .0055, .0045], M["plastic"], 8, 16, flat=.55, up=n))
        bl = [hit(base + d * (r0 + L * t / 20), .0052) for t in range(21)]
        parts.append(tube("blade", [p + n * .0045 for p in bl], [.002] + [.0068] * 19 + [.002], M["plastic"], 6, flat=.6, up=n))
        rub = []
        for p in bl: rub.append([p - side * .0011 + n * .0025, p - side * .0008 - n * .0046, p + side * .0008 - n * .0046, p + side * .0011 + n * .0025])
        parts.append(grid_loft("rub", rub, M["rubber"])); recalc(parts[-1])
        parts.append(box("clip", (.045, .016, .010), (0, 0, 0), m=M["plastic"], bev=.003)); parts[-1].data.transform(Matrix.Translation(c) @ Matrix((d, side, n)).transposed().to_4x4())
        o = join(parts, "wiper_" + tag)
        # local frame: +X along the blade, +Z = rotation axis (glass normal)
        F = Matrix((d, side, n)).transposed().to_4x4(); F.translation = base
        o.data.transform(F.inverted()); o.matrix_world = F
        o["r0"] = r0; o["len"] = L
        out.append(o)
    return out, info
