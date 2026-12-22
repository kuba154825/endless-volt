"""Exterior of the Halden R6. The panel, glass and roof stages are shared with car_parts (same code, this car's outlines);
everything behind the apertures, the wing, exhausts, lamps and wheels is its own."""
import car_parts as _base
from car_parts import *
from r6_surface import *

DOOR = rounded([(.662, .172), (.640, .48), (.590, .72), (.584, .98), (-.556, .98), (-.606, .77), (-.700, .58), (-.660, .34), (-.560, .172)], [.05, .3, .12, 0, 0, .12, .16, .12, .05])
WIN_F = rounded([(.592, .793), (.530, .806), (.105, 1.100), (-.110, 1.136), (-.330, 1.147), (-.532, 1.143), (-.560, .856), (0, .812)], [.02, .02, .10, .12, .1, .012, .012, .2])
WIN_R = rounded([(-.600, .862), (-.582, 1.138), (-.730, 1.112), (-.865, 1.048), (-1.120, .918), (-1.140, .892), (-1.01, .880)], [.012, .012, .10, .10, .05, .02, .2])
WS = rounded(sym([(0, .952), (.30, .930), (.53, .840), (.634, .665), (.560, .330), (.474, .078), (.40, .142), (.21, .180), (0, .186)]), [.2] + [.2, .16, .05, .3, .06, .1, .2] + [.2] + [.2, .1, .06, .3, .05, .16, .2], 4)
BL = rounded(sym([(0, -1.000), (.18, -.992), (.36, -.952), (.432, -.990), (.528, -1.320), (.500, -1.510), (.385, -1.632), (.20, -1.694), (0, -1.706)]), [.2] + [.2, .1, .05, .3, .10, .1, .2] + [.2] + [.2, .1, .10, .3, .05, .1, .2], 4)
HOOD = rounded(sym([(0, 1.945), (.27, 1.930), (.455, 1.850), (.535, 1.680), (.555, 1.380), (.590, 1.060), (.652, .835), (.565, .948), (.305, 1.046), (0, 1.066)]), [.2] + [.2, .16, .12, .3, .3, .03, .16, .2] + [.2] + [.2, .16, .03, .3, .3, .12, .16, .2], 4)
DECK = rounded(sym([(0, -1.66), (.43, -1.60), (.585, -1.745), (.560, -1.955), (.33, -2.062), (0, -2.082)]), [0] + [.02, .08, .10, .2] + [.2] + [.2, .10, .08, .02], 4)
HEAD = lambda s: [(s * x, z) for x, z in rounded([(.505, .505), (.488, .600), (.545, .664), (.680, .694), (.760, .652), (.764, .560), (.670, .502)], [.03, .05, .05, .05, .05, .05, .04], 5)]
TAIL = rounded(sym([(0, .716), (.55, .714), (.99, .690), (.99, .612), (.74, .622), (.56, .638), (0, .640)]), [0, .2, 0, 0, .1, .1, 0, .1, .1, 0, 0, .2], 4)
INTAKE = rounded(sym([(0, .292), (.33, .288), (.395, .235), (.34, .160), (0, .152)]), [0, .03, .03, .03, 0, .03, .03, .03], 4)
VENT = lambda s: [(s * x, z) for x, z in rounded([(.485, .200), (.470, .310), (.540, .348), (.790, .372), (.800, .230), (.560, .178)], .022)]
DIFF = rounded(sym([(0, .420), (.395, .418), (.435, .380), (.415, .305), (0, .305)]), [0, .02, .02, .02, 0, .02, .02, .02], 4)
PLATE = rounded([(-.265, .462), (.265, .462), (.265, .582), (-.265, .582)], .015)
PORT = rounded([(.905, .655), (1.010, .655), (1.010, .760), (.905, .760)], .035)
HANDLE = rounded([(-.490, .650), (-.290, .650), (-.290, .678), (-.490, .678)], .012)
GRILLE = rounded(sym([(0, -1.800), (.345, -1.772), (.400, -1.800), (.372, -1.905), (0, -1.938)]), [0, .02, .02, .03, 0, .03, .02, .02], 4)
REARVENT = lambda s: [(s * x, z) for x, z in rounded([(.690, .588), (.812, .570), (.852, .445), (.738, .430)], [.02, .012, .012, .02])]
PIPE = lambda s: [(s * x, z) for x, z in rounded([(.470, .300), (.462, .418), (.735, .432), (.748, .312)], .045)]
SCOOP = rounded([(-.728, .665), (-.752, .700), (-.800, .560), (-.772, .455), (-.742, .520)], [.01, .008, .02, .008, .03])

_src = open(_base.__file__, encoding="utf8").read(); _src = _src[_src.index("def build_exterior("):_src.index("    # --- pockets behind the apertures")]
for _a, _b in (('"Y", 1.80, 2.6, M["lamp_glass"]', '"Y", 1.58, 2.6, M["lamp_glass"]'), ('"Y", -2.6, -1.93, M["lamp_glass"]', '"Y", -2.6, -1.70, M["lamp_glass"]'), ('aperture(INTAKE, "Y", 2.0', 'aperture(INTAKE, "Y", 1.8'), ('aperture(VENT(s), "Y", 1.9', 'aperture(VENT(s), "Y", 1.55'), ('aperture(DIFF, "Y", -2.6, -2.0', 'aperture(DIFF, "Y", -2.6, -1.8'),
        ('    aperture(PLATE, "Y", -2.6, -2.2, None, "", lens=False)\n', '    aperture(PLATE, "Y", -2.6, -2.0, None, "", lens=False)\n    aperture(GRILLE, "Z", .60, 1.1, None, "", lens=False)\n    for s in (1, -1):\n        aperture(REARVENT(s), "Y", -2.6, -1.60, None, "", lens=False); aperture(PIPE(s), "Y", -2.6, -1.70, None, "", lens=False); aperture(SCOOP, "X", *((.7, 1.2) if s > 0 else (-1.2, -.7)), None, "", lens=False)\n'),
        ('aperture(PORT, "X", -1.2, -.8,', 'aperture(PORT, "X", .7, 1.2,'), ('panel(HOOD, "Z", .60, 1.1', 'panel(HOOD, "Z", .48, 1.1'), ('panel(DECK, "Z", .84, 1.1', 'panel(DECK, "Z", .60, 1.1'),
        ('[(1.862, .400), (1.905, .500), (1.950, .640)], [(-1.808, .430), (-1.900, .560), (-1.985, .745)]', '[(1.640, .420), (1.690, .500), (1.730, .600)], [(-1.545, .450), (-1.640, .540), (-1.730, .660)]'), ('(.80, 1.3) if s > 0 else (-1.3, -.80)', '(.60, 1.3) if s > 0 else (-1.3, -.60)'),
        ('f.center.z < .178 +', 'f.center.z < .156 +'), ('[(-.575, .855), (-.575, 1.205), (-.665, 1.205), (-.665, .858)]', '[(-.530, .845), (-.530, 1.155), (-.612, 1.155), (-.612, .848)]')):
    assert _a in _src, _a
    _src = _src.replace(_a, _b)
exec(_src.replace("def build_exterior(", "def _shell(") + "\n    return P\n", globals())


def text(s, h, m, loc, rot, spacing=1., extrude=.0012):
    c = bpy.data.curves.new("t", "FONT"); c.body = s; c.size = h; c.space_character = spacing; c.extrude = extrude; c.align_x = "CENTER"; c.align_y = "CENTER"; c.resolution_u = 3
    o = link(bpy.data.objects.new("t", c)); bpy.context.view_layer.update(); me = bpy.data.meshes.new_from_object(o.evaluated_get(bpy.context.evaluated_depsgraph_get())); bpy.data.objects.remove(o); o = link(bpy.data.objects.new("text", me)); me.materials.clear(); me.materials.append(m)
    for p in me.polygons: p.material_index = 0
    me.transform(Matrix.LocRotScale(Vector(loc), Euler(rot), None)); return o


def build_exterior(M, q=1.):
    P = _shell(M, q); body = P["skin_body"]; ex = []; bvh = body.bvh
    fpt = lambda x, z: bvh.ray_cast(Vector((x, 3, z)), Vector((0, -1, 0)))[0] or Vector((x, 1.55, z))
    rpt = lambda x, z: bvh.ray_cast(Vector((x, -3, z)), Vector((0, 1, 0)))[0] or Vector((x, -1.65, z))
    tpt = lambda x, y: bvh.ray_cast(Vector((x, y, 2)), Vector((0, 0, -1)))[0]
    inn = lambda p, d: p - body.normal(p)[0] * d
    chrome = mat("chrome", (.80, .80, .81), 1, .10); hot = mat("pipe_inner", (.10, .085, .075), .8, .55)
    # --- nose
    ex.append(box("bay", (.86, .06, .20), (0, 1.94, .225), m=M["plastic"], bev=.01))
    for i in range(6): z = .172 + i * .022; ex.append(tube("bar", [inn(fpt(x, z), .012) for x in (-.36, -.2, 0, .2, .36)], .0032, M["black"], 6, 12))
    for s in (1, -1):
        ex.append(grid_loft("ventbay", [[inn(fpt(s * x, z), .075) for x in (.45, .55, .65, .75, .83)] for z in (.17, .26, .38)], M["plastic"], flip=s < 0))
        for i in range(3): z = .232 + i * .045; ex.append(tube("vb", [inn(fpt(s * x, z + (x - .5) * .10), .016) for x in (.485, .58, .68, .785)], .0045, M["black"], 8, 12, flat=.6))
        ex.append(tube("vl", [inn(fpt(s * x, .196 + (x - .5) * .16), .010) for x in (.50, .60, .70, .79)], .0038, M["satin"], 6, 12))
    P["head"], P["drl"], P["amber"], P["reverse"] = [], [], [], []
    for s in (1, -1):  # deep upright lamps: four projectors inside an open light ring
        ex.append(grid_loft("lampbox", [[inn(fpt(s * x, z), .085) for x in (.47, .54, .62, .70, .78)] for z in (.49, .55, .62, .70)], M["plastic"], flip=s < 0))
        ring = [(.530, .640), (.512, .585), (.530, .532), (.600, .522), (.680, .530), (.735, .570), (.740, .625), (.705, .662)]
        P["drl"].append(tube("drl", [inn(fpt(s * x, z), .016) for x, z in ring], .0050, M["led_drl"], 8, 30))
        for i, (x, z) in enumerate(((.580, .620), (.665, .635), (.590, .562), (.672, .578))):
            p = inn(fpt(s * x, z), .040); n = Vector((0, 1, .10)).normalized(); R_ = n.to_track_quat("Z", "Y").to_matrix().to_4x4()
            for o in (cyl("pr", .0290, .040, (0, 0, 0), "Z", M["satin"], 28, .004), cyl("pk", .0245, .042, (0, 0, .0005), "Z", M["black"], 28, .003)): o.data.transform(Matrix.Translation(p) @ R_); ex.append(o)
            l = sphere("pl", .0205, (0, 0, .014), M["led_white"], 20, 10, (1, 1, .55)); l.data.transform(Matrix.Translation(p) @ R_); P["head"].append(l)
        P["amber"].append(tube("am", [inn(fpt(s * x, z), .012) for x, z in ((.745, .590), (.748, .620), (.735, .648))], .0036, M["led_amber"], 6, 10))
    # --- tail: dark full-width panel, one continuous light line, LED matrix at the ends, name in the middle
    xs = [i / 44 * 2 - 1 for i in range(45)]
    ex.append(grid_loft("panel", [[inn(rpt(x * .955, z - .012 * abs(x) ** 4), .020) for x in xs] for z in (.618, .650, .685, .722)], M["black"], flip=True)); recalc(ex[-1]); ex[-1].data.materials[0].use_backface_culling = False
    P["tail"] = [tube("tl", [inn(rpt(x * .945, .7025 - .016 * abs(x) ** 4), .010) for x in xs], .0062, M["led_red"], 8, 70, flat=.8)]
    P["brake"] = []
    for s in (1, -1):
        for r_ in range(3):
            for k in range(11): x = .600 + k * .030; z = .678 - r_ * .0165 - .016 * (x / .945) ** 4; P["brake"].append(box("bl", (.0215, .006, .0085), inn(rpt(s * x, z), .013), m=M["led_brake"], bev=.0012, seg=1))
        P["amber"].append(tube("ab", [inn(rpt(s * x, .690 - .016 * (x / .945) ** 4), .012) for x in (.62, .72, .82, .925)], .0030, M["led_amber"], 6, 12))
        P["reverse"].append(box("rv", (.085, .006, .009), inn(rpt(s * .47, .598), -.001), m=M["led_reverse"], bev=.002))
    for o in [text("HALDEN", .043, M["satin"], (0, 0, 0), (0, 0, 0), 1.85)]:
        for v in o.data.vertices: x, z, d = v.co.x, .668 + v.co.y, v.co.z; v.co = inn(rpt(x, z), .0175 - d)  # wrapped onto the panel
        ex.append(o)
    o = text("R6", .050, M["satin"], (0, 0, 0), (0, 0, 0), 1.05)
    for v in o.data.vertices: x, z, d = .205 + v.co.x + v.co.y * .16, .608 + v.co.y, v.co.z; v.co = inn(rpt(x, z), -.0014 - d)
    ex.append(o)
    y0 = rpt(0, .52).y
    ex.append(box("pb", (.55, .02, .14), (0, y0 + .034, .522), m=M["plastic"], bev=.004)); ex.append(box("pl", (.505, .006, .108), (0, y0 + .018, .522), m=mat("plate", (.78, .78, .75), 0, .42), bev=.004)); t = text("HA 606 R", .080, mat("plate_ink", (.012, .014, .02), 0, .5), (0, 0, 0), (0, 0, 0), 1.08, .0008); t.data.transform(Matrix.Translation((0, y0 + .0145, .520)) @ Matrix.Rotation(math.pi / 2, 4, "X")); ex.append(t)
    # --- slatted engine lid, third brake light, wing on two struts
    ex.append(grid_loft("lidbay", [[inn(tpt(x, y), .055) for x in (-.43, -.2, 0, .2, .43)] for y in (-1.76, -1.85, -1.95)], M["plastic"])); recalc(ex[-1]); ex[-1].data.materials[0].use_backface_culling = False
    for i in range(37):
        x = -.378 + i * .021; y1, y2 = -1.768 - .022 * (x / .4) ** 2 * -1, -1.944 + .036 * (x / .4) ** 2; ex.append(box("sl", (.0055, abs(y2 - y1) + .02, .024), inn(tpt(x, (y1 + y2) / 2), .016), (-.13, 0, 0), M["black"], .001, 1))
    ex.append(tube("rib", [inn(tpt(x, -1.856 - .016 * (1 - (x / .4) ** 2)), .008) for x in (-.39, -.2, 0, .2, .39)], .0055, M["black"], 6, 14, flat=.6))
    rows = []; W = .665
    for i in range(41):
        u = i / 40 * 2 - 1; x = u * W; e = max(0., abs(u) - .90) / .10; ch = .178 * (1 - .52 * e ** 2); yc = -2.105 + .150 * abs(u) ** 2.4; zc_ = .918 - .030 * abs(u) ** 3 - .030 * e ** 2; row = []
        for a, th in ((0, 0), (.06, .0075), (.22, .0125), (.50, .0135), (.80, .0095), (.96, .0085), (1., .0165), (1.02, .0165), (1.02, .0030), (.80, -.0030), (.50, -.0050), (.22, -.0045), (.06, -.0028)): row.append(Vector((x, yc + ch * (.45 - a), zc_ + th - .018 * a)))
        rows.append(row)
    w = grid_loft("wing", rows, M["paint"], closed_u=True, cap=True); recalc(w); smooth_angle(w, 38); P["wing"] = [w]
    for s in (1, -1):
        b0 = tpt(s * .345, -2.02); a = Vector((s * .345, -2.075, .912)); rr = [[Vector((s * .345 + dx * .013, lerp_.y + dy * L, lerp_.z)) for dx, dy in ((-1, -.8), (-.6, -1), (.6, -1), (1, -.8), (1, .8), (.6, 1), (-.6, 1), (-1, .8))] for lerp_, L in ((b0 - Vector((0, 0, .02)), .062), (b0.lerp(a, .5), .048), (a, .056))]; o = grid_loft("strut", rr, M["black"], closed_u=True, cap=True); recalc(o); smooth_angle(o, 35); ex.append(o); ex.append(box("foot", (.044, .135, .010), b0 + Vector((0, 0, .003)), (-.18, 0, 0), M["black"], .004))
    hump = [[Vector((x, y, (tpt(x, y).z if tpt(x, y) else .8) + h * (1 - (abs(x) / .235) ** 4) * .021 - .001)) for x in [-.235 + i * .0235 for i in range(21)]] for y, h in ((-1.985, 0), (-2.010, .75), (-2.042, 1), (-2.060, .85), (-2.064, 0))]; o = grid_loft("hump", hump, M["black"]); recalc(o); smooth_angle(o, 50); ex.append(o); P["brake"].append(tube("b3", [Vector((x, -2.0655, (tpt(x, -2.062).z) + .0105)) for x in (-.18, -.09, 0, .09, .18)], .0034, M["led_brake"], 6, 14))
    # --- corner vents, exhausts, diffuser, underside
    for s in (1, -1):
        ex.append(grid_loft("rv", [[inn(rpt(s * x, z), .06) for x in (.67, .75, .82, .87)] for z in (.42, .50, .60)], M["plastic"], flip=s > 0))
        for i in range(5): z = .462 + i * .025; ex.append(tube("rs", [inn(rpt(s * x, z - (x - .74) * .16), .010) for x in (.712 - i * .004, .77, .838 - i * .006)], .0042, M["black"], 6, 9, flat=.55))
        e_ = rpt(s * .604, .45).y - .012 + 2.208; c = Vector((s * .604, -2.135, .366)); out_ = [(x - s * .604, z - .366) for x, z in PIPE(s)]; sc = lambda k, y: [Vector((c.x + x * k, y + e_, c.z + z * k)) for x, z in out_]
        o = grid_loft("tip", [sc(.90, -1.95), sc(.93, -2.150), sc(.955, -2.200), sc(.94, -2.208), sc(.86, -2.206), sc(.83, -2.190), sc(.81, -2.02)], chrome, closed_u=True); recalc(o); smooth_angle(o, 40); ex.append(o); o.data.materials[0].use_backface_culling = False
        ex.append(box("tb", (.26, .01, .12), (s * .604, -2.03 + e_, .366), m=hot, bev=.002))
        for k in (-1, 1): p = lathe("pp", [(-2.10, .0400), (-2.185, .0405), (-2.190, .0385), (-2.186, .0360), (-2.06, .0350)], chrome, 26, "Y"); p.data.transform(Matrix.Translation((s * .604 + k * .052, e_, .366)) @ Matrix.Diagonal((1.12, 1, .92, 1))); ex.append(p); ex.append(cyl("ph", .036, .004, (s * .604 + k * .052, -2.075 + e_, .366), "Y", hot, 20))
        ex.append(grid_loft("scoop", [[Vector((s * x, y, z)) for y in (-.72, -.76, -.81)] for x, z in ((.815, .44), (.815, .58), (.825, .71))], M["plastic"], flip=s > 0)); recalc(ex[-1]); ex[-1].data.materials[0].use_backface_culling = False
    ex.append(box("db", (.90, .03, .13), (0, -2.05, .365), m=M["plastic"], bev=.004))
    for i in range(5): z = .322 + i * .0215; ex.append(tube("ds", [inn(rpt(x, z), .012) for x in (-.40, -.2, 0, .2, .40)], .0045, M["black"], 6, 14, flat=.55))
    for x in (-.28, -.14, 0, .14, .28): ex.append(box("fin", (.007, .20, .065), (x, -1.93, .272), (.30, 0, 0), M["black"], .003))
    ex.append(box("lip", (.86, .16, .016), (0, -1.94, .294), (.24, 0, 0), M["black"], .006)); ex.append(box("fl", (1.52, 1.70, .03), (0, .02, .125), m=M["plastic"], bev=.01)); ex.append(box("ff", (1.08, .82, .03), (0, 1.40, .140), m=M["plastic"], bev=.01)); ex.append(box("fr", (1.08, .92, .03), (0, -1.45, .200), (-.10, 0, 0), M["plastic"], .01))
    for y in (FRONT_AXLE, REAR_AXLE):
        for s in (1, -1):
            o = grid_loft("liner", [[Vector((s * x, y + math.cos(a) * .378, .335 + math.sin(a) * .378)) for a in [(-20 + i * 11) * math.pi / 180 for i in range(21)]] for x in (.905, .54)], M["plastic"], flip=s > 0); recalc(o); ex.append(o); ex.append(cyl("li", .378, .004, (s * .538, y, .335), "X", M["plastic"], 32))
    GH = P["GH"]; cw = [[Vector((p.x * f, p.y + d, z)) for p in [GH.at(u / 4, .5) for u in range(0, 17)]] for f, d, z in ((1., .070, .744), (1., .03, .756), (.98, -.03, .750))]
    for s in (1, -1): ex.append(grid_loft("cowl", [[Vector((s * p.x, p.y, p.z)) for p in r_] for r_ in cw], M["plastic"], flip=s > 0)); recalc(ex[-1])
    P["extra"] = ex
    # --- door mirrors: rounded shells on two-tone arms
    for s, tag in ((-1, "L"), (1, "R")):
        rows = []
        for dy, sx, sz in ((.105, .20, .18), (.096, .52, .48), (.062, .85, .82), (.012, 1., 1.), (-.040, 1.03, 1.03), (-.055, 1., 1.)): rows.append([Vector((s * (.952 + math.copysign(abs(math.cos(a)) ** .72, math.cos(a)) * .100 * sx - .030 * (1 - sx)), .545 + dy - .020 * math.cos(a), .872 + math.copysign(abs(math.sin(a)) ** .72, math.sin(a)) * .064 * sz - .008 * (1 - sz))) for a in [i / 28 * 2 * math.pi for i in range(28)]])
        h = grid_loft("mh", rows, M["paint"], closed_u=True, cap=True, subd=1); recalc(h); smooth_angle(h, 50); inner = [p.copy() for p in rows[-1]]; c = sum(inner, Vector()) / len(inner)
        g = obj_from("mirror_glass_" + tag, [c + Vector((0, -.0012, 0))] + [c + (p - c) * .93 + Vector((0, -.0012, 0)) for p in inner], [(0, i + 1, (i + 1) % 28 + 1) for i in range(28)], M["mirror"]); recalc(g)
        if g.data.polygons[0].normal.y > 0: g.data.flip_normals()
        st = tube("sk", [Vector((s * .800, .575, .772)), Vector((s * .830, .572, .796)), Vector((s * .880, .560, .820)), Vector((s * .925, .552, .828))], [.026, .020, .017, .020], M["black"], 12, 10, flat=.42); P["mirror_" + tag] = join([h, st], "mirror_" + tag); P["mirror_glass_" + tag] = g; P["amber"].append(tube("mi", [Vector((s * (.905 + .125 * t / 6), .632 - .040 * (t / 6) ** 2 - .018 * t / 6, .860)) for t in range(7)], .003, M["led_amber"], 6))
    P["extra"] += P.pop("wing")
    for o in (body.solid, body.inner, P["skin_top"].solid, P["skin_top"].inner): bpy.data.objects.remove(o)
    return P


def build_wheel(M, tyre_mat, seg=52):
    """Forged centre-lock wheel: five Y spokes, outer face towards +X."""
    tyre, _w, disc, caliper = _base.build_wheel(M, tyre_mat, seg); bpy.data.objects.remove(_w); parts = []
    rim = [(-.112, .249), (-.116, .255), (-.111, .257), (-.105, .246), (-.090, .234), (-.02, .226), (.060, .230), (.098, .2425), (.108, .2505), (.115, .2575), (.1185, .2545), (.114, .247), (.100, .2415), (.080, .234)]
    parts.append(lathe("barrel", rim, M["rim"], seg)); recalc(parts[-1])
    def spoke(pts, w0, w1, m):
        rows = []
        for i, (a, r, x) in enumerate(pts):
            t = i / (len(pts) - 1); w = (w0 + (w1 - w0) * t) / r; th = .026 - .009 * t; pt = lambda aa, xx: Vector((xx, math.cos(aa) * r, math.sin(aa) * r)); rows.append([pt(a - w, x - th), pt(a - w, x - .005), pt(a - w * .62, x + .0012), pt(a + w * .62, x + .0012), pt(a + w, x - .005), pt(a + w, x - th)])
        o = grid_loft("sp", rows, m, closed_u=True, cap=True); recalc(o); smooth_angle(o, 40); parts.append(o)
    for k in range(5):
        a0 = k * 2 * math.pi / 5; X = lambda r: .056 + .040 * math.sin((r - .04) / .20 * 1.45)
        spoke([(a0, r, X(r)) for r in (.036, .060, .090, .118)], .0225, .0190, M["rim"])
        for sd in (-1, 1): spoke([(a0 + sd * (.045 + .255 * t ** .85), .100 + .137 * t, X(.100 + .137 * t)) for t in (0, .18, .38, .58, .78, .90, 1.)], .0112, .0098, M["rim"])
    hub = lathe("hub", [(.020, .058), (.056, .058), (.064, .052), (.066, .044)], M["rim_dark"], 36); recalc(hub); parts.append(hub)
    parts.append(cyl("lock", .036, .026, (.074, 0, 0), "X", M["rim_dark"], 6, .004, bseg=2)); parts.append(cyl("lk2", .027, .012, (.090, 0, 0), "X", mat("lock_red", (.42, .035, .02), .6, .3), 32, .003)); parts.append(cyl("cap", .018, .003, (.0965, 0, 0), "X", M["black"], 28, .001))
    return tyre, join(parts, "wheel"), disc, caliper


_w = open(_base.__file__, encoding="utf8").read(); _w = _w[_w.index("def build_wipers("):]
for _a, _b in (("Vector((0, 1.085, .806))", "Vector((0, .965, .790))"), ("Vector((0, .235, 1.206))", "Vector((0, .190, 1.188))"), ('("L", -.600, .630, .055), ("R", -.030, .560, .055)', '("L", -.430, .540, .050), ("R", .045, .455, .050)'),
        ("q = top.bvh.find_nearest(O + right * px - up * .055)[0]", "q = top.bvh.ray_cast(Vector((px, catm(abs(px), [(0, .952), (.30, .930), (.53, .840)]) + .028, 2)), Vector((0, 0, -1)))[0]")):
    assert _a in _w, _a
    _w = _w.replace(_a, _b)
exec(_w, globals())
