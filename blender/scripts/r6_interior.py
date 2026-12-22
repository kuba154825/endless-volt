"""Cabin of the Halden R6 (left-hand drive). Eye point about (-.345, -.23, 1.00). Seats, stitching and materials come from car_interior."""
import car_interior as _ci
from car_interior import *
from r6_parts import *

DX = -.345
CANVAS = (1024, 768)  # layout of the live instrument texture, shared with src/render/screens.ts
TACHO, SPEEDO, SMALL, WINDOW = (256, 256, 250), (768, 256, 250), [(128, 640, 122), (384, 640, 122), (640, 640, 122)], (794, 530, 966, 754)


def build_interior(X, P):
    _ci.FINE = True; M = imats(); st = Stitch(); S = []; N = {}; top, GH = P["skin_top"], P["GH"]
    node(M["carpet"], "BSDF_PRINCIPLED").inputs["Base Color"].default_value = (.062, .046, .036, 1)
    M["alu"] = mat("metal_dark", (.125, .130, .138), 1, .36); M["face"] = mat("dial_bezel", (.70, .71, .73), 1, .16); M["char"] = mat("leather_dark2", (.044, .045, .048), 0, .56, normal=node(M["leather"], "TEX_IMAGE").image if node(M["leather"], "TEX_IMAGE") else None, normal_strength=.35)
    belt = sorted(((p.y, p.x, p.z) for p in [GH.at(u / 6, .55) for u in range(6, GH.nc * 6 - 6)])); xb = lambda y: catm(y, [(a, b) for a, b, _ in belt][::3]); zb = lambda y: catm(y, [(a, c) for a, _, c in belt][::3])

    # --- tub
    S.append(box("floor", (1.40, 1.9, .02), (0, .0, .205), m=M["carpet"], bev=.004))
    S.append(grid_loft("firewall", [[Vector((x, y, z)) for x in (-.72, -.3, .3, .72)] for y, z in ((.77, .205), (.90, .42), (.96, .70))], M["carpet"])); S[-1].data.materials[0].use_backface_culling = False
    for s in (-1, 1): S.append(box("sill", (.11, 1.40, .14), (s * .715, .0, .250), m=M["soft"], bev=.02)); S.append(box("sillplate", (.075, .56, .004), (s * .722, .10, .322), m=M["alu"], bev=.0015)); S.append(text("R6", .022, M["satin"], (s * .722, .10, .3245), (0, 0, 0), 1.1, .0004))
    # small rear seats between the wheel housings
    for s in (-1, 1):
        S.append(subd_box("rcush", (.36, .42, .13), (s * .275, -.98, .375), M["perf"], (.18, 0, 0), None, 3)); S.append(subd_box("rback", (.36, .11, .46), (s * .275, -1.235, .60), M["perf"], (-.42, 0, 0), None, 3))
        S.append(box("house", (.27, .84, .58), (s * .645, -1.07, .505), (0, 0, 0), M["char"], .05, 3)); st.along([Vector((s * .555, y, .7965)) for y in (-1.40, -1.1, -.72)]); st.along([Vector((s * .5085, y, .72)) for y in (-1.40, -1.1, -.72)], up=(-s, 0, 0))
    S.append(box("rtunnel", (.18, .60, .22), (0, -.98, .36), m=M["char"], bev=.03)); S.append(box("rmid", (.17, .10, .46), (0, -1.225, .58), (-.42, 0, 0), M["char"], .03))
    S.append(grid_loft("shelf", [[Vector((x * w, y, .800 + .012 * (1 - x * x))) for x in (-1, -.6, -.2, .2, .6, 1)] for y, w in ((-1.29, .66), (-1.42, .60), (-1.58, .46), (-1.76, .24))], M["carpet"])); recalc(S[-1]); S[-1].data.materials[0].use_backface_culling = False
    S.append(box("bulk", (1.40, .03, .56), (0, -1.36, .50), (-.12, 0, 0), M["carpet"], .01))

    # --- dashboard: low leather shelf, recessed metal band with round vents, saddle-leather roll below
    HW = .722; HOLE = .136; xs = sorted({i / 24 * 2 - 1 for i in range(25) if abs(abs(i / 24 * 2 - 1 - DX / HW) - HOLE / HW) > .02} | {(DX - HOLE) / HW, (DX + HOLE) / HW}); cy = lambda x: -.050 * (x / HW) ** 2
    def dash(prof, m, name="dash", hole=False):
        o = grid_loft(name, [[Vector((x * HW, y - .050 * x * x * (1 if y < .75 else -.4), z - .005 * x * x)) for x in xs] for y, z in prof], m); recalc(o)
        if hole:
            bm = bmesh.new(); bm.from_mesh(o.data); bmesh.ops.delete(bm, geom=[f for f in bm.faces if abs(f.calc_center_median().x - DX) < HOLE and f.calc_center_median().z > .665 and f.calc_center_median().y < .60], context="FACES"); bm.to_mesh(o.data); bm.free()
        smooth_angle(o, 60); S.append(o); return o
    dash([(.99, .716), (.90, .738), (.80, .758), (.70, .774), (.62, .781), (.598, .7805), (.56, .779), (.528, .769), (.516, .752)], M["leather"], hole=True); dash([(.516, .752), (.5145, .747), (.520, .744)], M["satin"], "dash_edge", True)
    dash([(.520, .744), (.541, .741), (.541, .70), (.541, .652), (.520, .648)], M["alu"], "dash_band", True); dash([(.520, .648), (.5135, .646), (.514, .641)], M["satin"], "dash_edge2"); dash([(.514, .641), (.500, .632), (.494, .610), (.500, .585), (.520, .566)], M["tan"], "dash_roll")
    dash([(.520, .566), (.524, .563), (.523, .558)], M["ambient"], "dash_amb"); dash([(.523, .558), (.545, .520), (.60, .485), (.70, .465), (.82, .458), (.96, .46)], M["char"], "dash_low")
    [st.along([Vector((x * HW, .585 + cy(x * HW), .7818 - .005 * x * x)) for x in q]) for q in ([-1 + i / 6 * ((DX - .158) / HW + 1) for i in range(7)], [(DX + .158) / HW + i / 16 * (1 - (DX + .158) / HW) for i in range(17)])]; st.along([Vector((x * HW, .4975 + cy(x * HW), .6325 - .005 * x * x)) for x in xs], up=(0, -.8, .6))

    # round vents: ring, turbine vanes, centre knob
    def vent(x, z, r):
        o = []; y = .531 + cy(x); T = Matrix.Translation((x, y, z)) @ Matrix.Rotation(-.10 * x / .6, 4, "Z")
        o.append(lathe("vr", [(.012, r), (-.012, r), (-.0155, r - .002), (-.0155, r - .0055), (-.010, r - .008), (.012, r - .009)], M["face"], 40, "Y")); recalc(o[-1]); o.append(cyl("vb", r - .004, .004, (0, .012, 0), "Y", M["soft"], 32))
        for k in range(9): a = k * 2 * math.pi / 9; q = box("vv", (r - .018, .014, .0018), ((r - .006) / 2 + .003, -.002, 0), (.55, 0, 0), M["piano"], 0); q.data.transform(Matrix.Rotation(a, 4, "Y")); o.append(q)
        o.append(lathe("vk", [(-.013, .0001), (-.013, .008), (-.011, .0098), (.006, .0105)], M["satin"], 24, "Y"))
        for q in o: q.data.transform(T); S.append(q)
    for x in (-.585, .235, .600): vent(x, .6965, .041)
    S.append(box("strip", (.225, .0035, .0035), (.418, .535 + cy(.418), .6965), (0, 0, -.055), M["ambient"], 0)); t_ = text("HALDEN", .015, M["satin"], (.418, .5385 + cy(.418), .7130), (math.pi / 2, 0, -.055), 1.7, .0005); S.append(t_)

    # --- instruments: every face is a disc cut out of one live texture
    V, F, UV = [], [], []; uv = lambda x, y: (x / CANVAS[0], 1 - y / CANVAS[1])
    def disc(T, r, c, n=56):
        k = len(V); V.append(T @ Vector((0, 0, 0))); UV.append(uv(c[0], c[1]))
        for i in range(n): a = i / n * 2 * math.pi; V.append(T @ Vector((math.cos(a) * r, 0, math.sin(a) * r))); UV.append(uv(c[0] + math.cos(a) * c[2], c[1] - math.sin(a) * c[2]))
        for i in range(n): F.append((k, k + 1 + i, k + 1 + (i + 1) % n))
    def bezel(T, r, deep, m):
        for prof, mm in (([(.002, r), (-deep, r + .0025), (-deep - .0020, r + .0040), (-deep - .0015, r + .0068), (.004, r + .0068)], m),): o = lathe("bz", prof, mm, 56, "Y"); recalc(o); o.data.materials[0].use_backface_culling = False; o.data.transform(T); S.append(o)
    A = Matrix.Translation((DX, .486, .7245)) @ Matrix.Rotation(-.34, 4, "X")
    for s, c in ((-1, TACHO), (1, SPEEDO)): T = A @ Matrix.Translation((s * .0755, 0, 0)) @ Matrix.Rotation(s * -.05, 4, "Z"); disc(T, .0560, c); bezel(T, .0560, .012, M["face"])
    k = len(V); w_, h_ = .0125, .0163  # digital window low between the dials
    T = A @ Matrix.Translation((0, .001, -.034))
    for x, z, u, v in ((-w_, -h_, WINDOW[0], WINDOW[3]), (w_, -h_, WINDOW[2], WINDOW[3]), (w_, h_, WINDOW[2], WINDOW[1]), (-w_, h_, WINDOW[0], WINDOW[1])): V.append(T @ Vector((x, -.001, z))); UV.append(uv(u, v))
    F.append((k, k + 1, k + 2, k + 3)); q = box("wf", (.030, .004, .038), (0, .0025, 0), m=M["satin"], bev=.002); q.data.transform(T); S.append(q)
    q = box("backp", (.300, .006, .150), (0, .008, 0), m=M["soft"], bev=.002); q.data.transform(A); S.append(q)
    # binnacle: one stitched leather tube around both dials
    def shell_(T, prof, m, ex_=.5, n=56):
        se = lambda a, e: math.copysign(abs(a) ** e, a); rows = [[T @ Vector((se(math.cos(a), ex_) * rx, y, se(math.sin(a), ex_) * rz + dz)) for a in [i / n * 2 * math.pi for i in range(n)]] for y, rx, rz, dz in prof]
        o = grid_loft("binn", rows, m, closed_u=True); recalc(o); smooth_angle(o, 50); o.data.materials[0].use_backface_culling = False; S.append(o); return rows
    r_ = shell_(A, [(.115, .120, .050, -.004), (.060, .146, .070, 0), (.0, .1525, .0755, .001), (-.046, .1545, .0775, .0025), (-.056, .1535, .0765, .0025), (-.0585, .1500, .0730, .0020), (-.055, .1470, .0700, .0015), (.0, .1440, .0668, 0), (.008, .1440, .0668, 0)], M["leather"])
    st.along([p + Vector((0, 0, .0012)) for p in r_[3][4:25]])
    # dash-top pod with fuel, oil and water, turned towards the driver
    B = Matrix.Translation((.022, .560, .8130)) @ Matrix.Rotation(-.30, 4, "Z") @ Matrix.Rotation(-.22, 4, "X")
    for i, c in enumerate(SMALL): T = B @ Matrix.Translation(((i - 1) * .0585, 0, 0)); disc(T, .0235, c, 40); bezel(T, .0235, .007, M["face"])
    q = box("pb", (.190, .005, .060), (0, .006, 0), m=M["soft"], bev=.002); q.data.transform(B); S.append(q)
    shell_(B, [(.090, .076, .022, -.022), (.045, .095, .0325, -.004), (.0, .1005, .0365, 0), (-.012, .1012, .0372, .0005), (-.0170, .0998, .0358, .0004), (-.012, .0972, .0335, 0), (.006, .0966, .0330, 0)], M["leather"], .42)
    # real needles: pivot in the dial centre, pointing at twelve o'clock at rest
    M["needle"] = mat("needle", (.85, .17, .02), 0, .42); M["cap_"] = mat("needle_cap", (.035, .034, .032), 0, .35)
    def needle(nm, T, L, w0):
        n = prism([(-w0 * .62, -L * .24), (w0 * .62, -L * .24), (w0, 0), (w0 * .24, L), (-w0 * .24, L), (-w0, 0)], "Y", -.0052, -.0040); n.data.materials.append(M["needle"]); c_ = cyl("cap", w0 * 3.1, .0052, (0, -.0046, 0), "Y", M["cap_"], 28, .0010); o = join([n, c_], nm); o.matrix_world = T; N[nm] = o
    for s, nm in ((-1, "needle_rpm"), (1, "needle_speed")): needle(nm, A @ Matrix.Translation((s * .0755, 0, 0)) @ Matrix.Rotation(s * -.05, 4, "Z"), .0455, .00135)
    for i, nm in enumerate(("needle_fuel", "needle_oil", "needle_water")): needle(nm, B @ Matrix.Translation(((i - 1) * .0585, 0, 0)), .0165, .00085)
    d = obj_from("screen_driver", V, F, M["screen_driver"], False); lay = d.data.uv_layers.new(name="UVMap")
    for l in d.data.loops: lay.data[l.index].uv = UV[l.vertex_index]
    if d.data.polygons[0].normal.y > 0: d.data.flip_normals()
    N["screen_driver"] = d

    # --- centre stack: small framed screen, toggles and two knurled dials
    T2 = Matrix.Translation((.022, .462, .690)) @ Matrix.Rotation(.09, 4, "Z") @ Matrix.Rotation(-.24, 4, "X"); w, h = .112, .0658
    scr = obj_from("screen_center", [(-w, 0, -h), (w, 0, -h), (w, 0, h), (-w, 0, h)], [(0, 1, 2, 3)], M["screen_center"], False, [(0, 0), (1, 0), (1, 1), (0, 1)]); fr = [box("cs", (.238, .014, .145), (0, .0078, 0), m=M["piano"], bev=.006, seg=3), box("cr", (.246, .012, .153), (0, .0110, 0), m=M["face"], bev=.005, seg=3), box("ca", (.18, .09, .12), (0, .058, -.005), m=M["soft"], bev=.01), box("cp", (.246, .030, .036), (0, .004, -.098), (-.18, 0, 0), M["piano"], .006, 3)]
    for i in range(6): fr.append(box("tg", (.0200, .013, .0085), (-.0625 + i * .025, -.0155, -.0955), (-.50, 0, 0), M["red"] if i == 3 else M["satin"], .0022))
    for s in (-1, 1):
        for prof, m in (([(-.0125, .0165), (-.030, .0160), (-.0325, .0142), (-.0325, .0001)], M["satin"]), ([(-.010, .0195), (-.0135, .0190), (-.0135, .0160)], M["piano"])): o = lathe("kn", prof, m, 32, "Y"); recalc(o); o.data.transform(Matrix.Translation((s * .1010, 0, -.0965))); fr.append(o)
        for k in range(20): a = k / 20 * 2 * math.pi; fr.append(box("kr", (.0016, .015, .0016), (s * .1010 + math.cos(a) * .0163, -.021, -.0965 + math.sin(a) * .0163), m=M["face"], bev=0))
    for o in fr + [scr]: o.data.transform(T2)
    S += fr; N["screen_center"] = scr

    # --- tunnel console
    prof = [(.58, .520), (.50, .490), (.38, .462), (.20, .447), (.02, .443), (-.10, .446), (-.12, .478), (-.30, .488), (-.44, .486), (-.48, .46), (-.50, .30)]
    o = grid_loft("console", [[Vector((sx, y, zz)) for sx, zz in ((-.108, .21), (-.112, z - .035), (-.103, z - .006), (-.090, z), (.090, z), (.103, z - .006), (.112, z - .035), (.108, .21))] for y, z in prof], M["char"], flip=True); recalc(o); smooth_angle(o, 40); S.append(o)
    S.append(box("ctop", (.156, .40, .006), (0, .195, .4500), (.050, 0, 0), M["alu"], .002)); S.append(box("cedge", (.164, .41, .004), (0, .195, .4480), (.050, 0, 0), M["satin"], .0015))
    for s in (-1, 1): S.append(tube("rail", [Vector((s * .0955, y, z)) for y, z in ((.46, .500), (.40, .492), (.20, .476), (-.02, .470), (-.07, .452))], .0062, M["satin"], 10, 24)); st.along([Vector((s * .086, y, .5085)) for y in (-.43, -.30, -.16)])
    S.append(subd_box("armrest", (.190, .34, .056), (0, -.295, .484), M["tan"], (0, 0, 0), None, 3))
    S.append(lathe("cup", [(.452, .042), (.4545, .039), (.453, .036), (.41, .0335), (.402, .029), (.402, .0001)], M["satin"], 32, "Z")); S[-1].data.transform(Matrix.Translation((0, .055, -.002)))
    g = [cyl("gb", .021, .012, (0, 0, .004), "Z", M["piano"], 28, .003), tube("gs", [Vector((0, 0, .0)), Vector((0, -.004, .030)), Vector((0, -.012, .050))], [.0085, .0075, .0085], M["satin"], 14, 8), subd_box("gk", (.034, .046, .030), (0, -.015, .062), M["leather"], (.25, 0, 0), None, 2), cyl("gt", .0105, .002, (0, -.0190, .0785), "Z", M["satin"], 24, .0006)]
    g = join(g, "gear_selector"); g.location = (0, .285, .4570); N["gear_selector"] = g
    S.append(lathe("dial", [(.452, .024), (.468, .0235), (.471, .021), (.4715, .0001)], M["satin"], 48, "Z")); S[-1].data.transform(Matrix.Translation((0, .165, .0)))

    # --- steering column, round three-spoke wheel, paddles, stalks, pedals
    colR = Matrix.Translation((DX, .285, .690)) @ Matrix.Rotation(-.38, 4, "X")
    for o in (cyl("col", .038, .22, (0, .155, 0), "Y", M["soft"], 28, .008), box("colb", (.100, .15, .080), (0, .135, -.012), m=M["soft"], bev=.022, seg=3)): o.data.transform(colR); S.append(o)
    for s, nm in ((-1, "stalk_L"), (1, "stalk_R")):
        o = join([cyl("s", .0070, .110, (s * .058, 0, 0), "X", M["soft"], 14, .002), cyl("t", .0092, .034, (s * .118, 0, 0), "X", M["alu"], 16, .003), cyl("e", .0088, .008, (s * .138, 0, 0), "X", M["piano"], 16, .002)], nm); o.matrix_world = colR @ Matrix.Translation((s * .045, .078, -.022)) @ Matrix.Rotation(s * .16, 4, "Y"); N[nm] = o
    R = .178; ring = [Vector((math.cos(i / 80 * 2 * math.pi) * R, 0, math.sin(i / 80 * 2 * math.pi) * R)) for i in range(80)]; w = [tube("ring", ring, .0158, M["leather"], 12, closed=True, flat=1.12, up=(0, 1, 0))]; pol = lambda a, r, y: Vector((math.cos(a) * r, y, math.sin(a) * r))
    for s in (-1, 1):
        a0 = [math.radians(d_) for d_ in (-24, -12, 0, 12, 24, 36)]; w.append(tube("grip", [pol(a if s > 0 else math.pi - a, R, 0) for a in a0], [.0160, .0180, .0184, .0184, .0180, .0160], M["perf"], 12, 14, flat=1.12, up=(0, 1, 0)))
    w.append(tube("mark", [pol(math.pi / 2 + d_, R, 0) for d_ in (-.045, 0, .045)], .0163, M["tan"], 12, 5, flat=1.12, up=(0, 1, 0)))
    sw = Stitch(); sw.along([p * (1 - .0158 / R) for p in ring] + [ring[0] * (1 - .0158 / R)], 320, .0075, .005, .0010, up=(0, 1, 0))
    def spoke(a, w0, w1):  # forged blade: narrow at the rim, slotted in the middle
        d_, n_ = pol(a, 1, 0), pol(a + math.pi / 2, 1, 0)
        for sd in (-1, 1):
            rows = []
            for t in (0, .2, .4, .6, .8, 1): r = .046 + t * .122; c = d_ * r + n_ * sd * (w0 + (w1 - w0) * t); hw = .0075 + .0035 * (2 * t - 1) ** 2; y = .012 - .014 * math.sin(t * math.pi * .55) + .004 * t; rows.append([c + n_ * x * hw + Vector((0, y + yy, 0)) for x, yy in ((-1, -.0025), (-.72, -.0048), (.72, -.0048), (1, -.0025), (1, .0035), (-1, .0035))])
            o = grid_loft("sp", rows, M["satin"], closed_u=True, cap=True); recalc(o); smooth_angle(o, 38); w.append(o)
    for a in (math.radians(6), math.pi - math.radians(6), -math.pi / 2): spoke(a, .024 if a > -1 else .019, .013)
    w.append(lathe("hub", [(.020, .050), (-.006, .0555), (-.015, .0535), (-.0205, .046), (-.0235, .030), (-.0245, .0001)], M["leather"], 48, "Y")); w.append(lathe("hubr", [(-.0075, .0560), (-.0110, .0572), (-.0135, .0552)], M["satin"], 48, "Y"))
    sw.along([pol(i / 40 * 2 * math.pi, .0415, -.0222) for i in range(41)], 80, .0072, .0048, .0009, up=(0, -1, 0))
    for sgn in (-1, 1): q = prism([(sgn * x * .013, z * .013) for x, z in ((.15, -1), (.55, -1), (1.05, .35), (1.05, 1), (.62, 1), (.62, .45))], "Y", -.0262, -.0240); q.data.materials.append(M["satin"]); w.append(q)  # emblem: two rising ridges
    for s in (-1, 1):
        a = math.radians(6) if s > 0 else math.pi - math.radians(6); c = pol(a, .105, -.0065); w.append(box("pod", (.050, .007, .030), c, (0, s * -.105, 0), M["piano"], .003))
        for i in range(3): w.append(cyl("bt", .0052, .004, c + Vector(((i - 1) * .0150, -.0042, (i - 1) * .0150 * s * .105)), "Y", M["satin"] if i == 1 else M["soft"], 16, .001))
        w.append(prism([(s * x, z) for x, z in rounded([(.070, -.012), (.070, .044), (.122, .078), (.139, .066), (.132, .006), (.100, -.018)], .010)], "Y", .024, .028)); w[-1].data.materials.append(M["satin"]); bevel(w[-1], .0009, 1); w.append(box("pl", (.011, .0012, .0022), (s * .118, .0234, .045), m=M["piano"], bev=0))
        if s > 0: w.append(box("pl", (.0022, .0012, .011), (s * .118, .0234, .045), m=M["piano"], bev=0))
    for o in w:
        def grip_(v):
            a = abs(math.degrees(math.atan2(v.z, abs(v.x)))) if v.length > .14 else 99; up_ = math.degrees(math.atan2(v.z, abs(v.x))); h_ = math.exp(-((up_ - 22) / 26) ** 2)
            return (.25 + .75 * h_, .15 + .55 * h_, 0) if v.length > .14 else ((.75, .1, 0) if o.name.startswith(("pod", "bt", "prism")) else (.35, .22, .15))
        wear(o, grip_)
    w.append(sw.make(M["thread"])); wheel = join(w, "steering_wheel"); wheel.matrix_world = colR; N["steering_wheel"] = wheel
    for nm, x, wd, h, y in (("pedal_throttle", DX + .110, .050, .165, .735), ("pedal_brake", DX + .015, .080, .075, .715)):
        pz = -.175 - (h - .075) * .25; o = join([tube("pa", [Vector((0, 0, 0)), Vector((0, -.018, -.06)), Vector((0, -.040, -.155))], .007, M["soft"], 8, 8), box("pp", (wd, .010, h), (0, -.050, pz), (-.32, 0, 0), M["satin"], .004)] + [box("ps", (wd * .82, .006, .007), (0, -.0565 + k_ * .0063, pz + k_ * .019), (-.32, 0, 0), M["soft"], .002) for k_ in (-1, 0, 1)], nm); o.location = (x, y + .045, .465); N[nm] = o
    S.append(box("deadpedal", (.080, .012, .22), (DX - .190, .800, .345), (-.55, 0, 0), M["satin"], .005))
    for s in (-1, 1): S.append(box("mat", (.44, .56, .012), (s * DX, .42, .222), m=M["carpet"], bev=.005))

    # --- low sport seats: charcoal shells and bolsters, perforated saddle centres
    M["cloth"] = mat("cloth", (.12, .11, .10), 0, .9); M["belt"] = mat("seatbelt", (.150, .040, .018), 0, .8); M2 = dict(M); M2["tan"] = M["char"]; M2["perf"] = M["cloth"]; M2["belt"] = M["belt"]; seats = Stitch()
    for x, drv in ((DX, True), (-DX, False)):
        side = -1 if drv else 1; n0 = len(seats.V); objs = seat(M2, seats, x, drv)
        def f(v, belt_):
            c = v.copy(); c.x = x + (v.x - x) * .92; c.z -= .045
            if belt_: c.x -= side * .080 * max(0, min(1, (c.z - .60) / .40)); c.y += .03 * max(0, min(1, (c.z - .60) / .40))
            return c
        for o in objs:
            b_ = o.name.startswith(("belt", "anchor", "tongue"))
            for v in o.data.vertices: v.co = f(v.co, b_)
        for i in range(n0, len(seats.V)): seats.V[i] = f(Vector(seats.V[i]), False)
        # piping and thread lie on the cushions: every point is dropped onto the finished surface
        V_, F_ = [], []
        for o in objs:
            if o.name.startswith(("cushion", "bol", "b_", "shell", "head")): k0 = len(V_); V_ += [v.co.copy() for v in o.data.vertices]; F_ += [tuple(i + k0 for i in p.vertices) for p in o.data.polygons]
        tree = BVHTree.FromPolygons(V_, F_); RB = Matrix.Translation((x, -.335, .36)) @ Matrix.Rotation(.33, 4, "X"); back_ = (RB.to_3x3() @ Vector((0, -1, 0))).normalized()
        def drop(p, d_, sink):
            h_ = tree.ray_cast(p - d_ * .18, d_); return h_[0] + d_ * sink if h_[0] else None
        for s in (-1, 1):
            up_ = [drop(f(RB @ Vector((s * .1475, .03, z)), False), back_, .0012) for z in [.07 + i * .021 for i in range(23)]]; low = [drop(f(Vector((x + s * .1475, y, .45)), False), Vector((0, 0, -1)), .0012) for y in [-.27 + i * .021 for i in range(21)]]
            for pts in (up_, low): objs.append(tube("piping", [p for p in pts if p], .0034, M["tan"], 8))
        objs.append(tube("piping", [p for p in [drop(f(RB @ Vector((t / 10 * .143, .03, .47)), False), back_, .0012) for t in range(-10, 11)] if p], .0032, M["tan"], 8))
        keep = []
        for i in range(n0, len(seats.V), 5):
            c_ = seats.V[i + 2]; d_ = Vector((0, 0, -1)) if c_.y > -.36 and c_.z < .47 else back_; h_ = drop(c_, d_, 0)
            for q in range(5): seats.V[i + q] = seats.V[i + q] + ((h_ - c_ - d_ * .0006) if h_ and (h_ - c_).length < .07 else Vector((0, 0, -3)))
        S += objs
    S.append(seats.make(M["thread"]))

    # --- door cards follow the belt line of the body
    for s in (-1, 1):
        ys = [-.60 + i * 1.28 / 16 for i in range(17)]; at = lambda x, y, z: Vector((s * (x - .812 + xb(y) + .008 * math.cos((y - .05) * 2.4)), y, z + (zb(y) - .800) * max(0, min(1, (z - .30) / .50))))
        def card(prof, m):
            o = grid_loft("card", [[at(x, y, z) for y in ys] for x, z in prof], m, flip=s < 0); recalc(o)
            if sum(p.normal.x for p in o.data.polygons) * s > 0: o.data.flip_normals()
            smooth_angle(o, 50); S.append(o)
        card([(.806, .806), (.776, .806), (.756, .799), (.747, .783), (.744, .752), (.750, .724)], M["leather"]); card([(.750, .724), (.754, .721), (.754, .714)], M["satin"]); card([(.754, .714), (.757, .680), (.756, .640)], M["tan"]); card([(.756, .640), (.753, .636), (.756, .630)], M["ambient"])
        card([(.756, .630), (.757, .590), (.753, .562), (.692, .557), (.675, .548), (.671, .532), (.692, .510), (.742, .495), (.752, .44), (.745, .36), (.728, .325), (.738, .312), (.80, .30)], M["char"])
        st.along([at(.7445, y, .771) for y in ys], up=(-s, 0, 0)); st.along([at(.7555, y, .705) for y in ys], up=(-s, 0, 0)); st.along([at(.701, y, .5595) for y in ys[1:-1]])
        c = at(.744, .20, .600); S.append(box("pull", (.018, .16, .018), c, m=M["satin"], bev=.007, seg=3)); S.append(box("rel", (.012, .070, .016), at(.750, .42, .672), m=M["satin"], bev=.005))
        for i in range(4 if s < 0 else 1): S.append(box("sw", (.018, .022, .008), at(.720, .21 + i * .032, .5625), m=M["piano"], bev=.003))
        c = at(.748, .47, .405); S.append(cyl("spk", .070, .006, c, "X", M["piano"], 40, .002)); S.append(lathe("spr", [(-.004, .069), (-.004, .075), (.004, .075), (.004, .069)], M["satin"], 40, "X")); S[-1].data.transform(Matrix.Translation(c))
        for r in range(1, 5):
            for k_ in range(r * 6): a = k_ / (r * 6) * 2 * math.pi; S.append(cyl("sd", .0032, .002, c + Vector((-s * .0035, math.cos(a) * r * .0145, math.sin(a) * r * .0145)), "X", M["satin"], 6))

    # --- headliner and pillar trims: the greenhouse offset inwards, windows left open
    h = GH.mesh("headliner", 3, 2.4, M["weave"], v0=.35)
    for v in h.data.vertices: v.co -= top.normal(v.co)[0] * .032
    recalc(h); h.data.flip_normals(); so = h.modifiers.new("s", "SOLIDIFY"); so.thickness = .012; so.offset = 1; apply_mods(h)
    for poly, ax, a, b in ((WS, "Z", .5, 1.6), (WIN_F, "X", -1.2, -.2), (WIN_F, "X", .2, 1.2), (WIN_R, "X", -1.2, -.2), (WIN_R, "X", .2, 1.2), (BL, "Z", .5, 1.6)): cut(h, offset(poly, .006), ax, a, b)
    h.data.materials.clear(); h.data.materials.append(M["weave"])
    for p in h.data.polygons: p.material_index = 0
    smooth_angle(h, 45); S.append(h)
    roof = lambda x, y: top.bvh.ray_cast(Vector((x, y, 2)), Vector((0, 0, -1)))[0].z - .046
    for s in (-1, 1):
        S.append(subd_box("visor", (.30, .13, .020), (s * .265, .010, roof(s * .265, .010) - .010), M["weave"], (-.16, s * .09, 0), None, 2)); S.append(box("ml", (.030, .045, .003), (s * .040, -.03, roof(0, -.03) - .0255), (-.06, 0, 0), M["ambient"], .001))
    S.append(box("ohc", (.13, .15, .022), (0, -.02, roof(0, -.02) - .012), (-.06, 0, 0), M["soft"], .008))
    mc = Vector((0, .215, 1.078)); b_ = subd_box("mirror_body", (.215, .032, .064), (0, .010, 0), M["piano"], (0, 0, 0), None, 3); gl = obj_from("mirror_inner", [Vector((math.copysign(abs(math.cos(a)) ** .35, math.cos(a)) * .099, -.0090, math.copysign(abs(math.sin(a)) ** .35, math.sin(a)) * .0250)) for a in [i / 40 * 2 * math.pi for i in range(40)]], [tuple(range(40))], M["mirror"], False); recalc(gl)
    if gl.data.polygons[0].normal.y > 0: gl.data.flip_normals()
    TM = Matrix.Translation(mc) @ Matrix.Rotation(.22, 4, "Z") @ Matrix.Rotation(.05, 4, "X")
    for o in (b_, gl): o.data.transform(TM)
    S.append(b_); N["mirror_inner"] = gl; S.append(tube("mst", [mc + Vector((0, .018, .01)), Vector((0, .225, 1.118)), Vector((0, .195, roof(0, .195) + .012))], .007, M["soft"], 8, 8))
    S.append(st.make(M["thread"]))
    age(S, N)
    for o in S + list(N.values()):
        if not (o.name.startswith("screen") or o.name in ("mirror_inner",)): planar_uv(o, 26. if o.data.materials and o.data.materials[0].name.startswith("leather") else 18.)
    return S, N


def wear(o, f):
    """f(position) -> (polish, creasing, dust) in 0..1, stored as a vertex colour the game reads."""
    me = o.data; a = me.color_attributes.get("Wear") or me.color_attributes.new("Wear", "FLOAT_COLOR", "POINT"); M_ = o.matrix_world
    for v, c in zip(me.vertices, a.data): r_, g_, b_ = f(M_ @ v.co if o.parent is None and o.name.split(".")[0] not in ("steering_wheel",) else v.co); c.color = (min(1, max(0, r_)), min(1, max(0, g_)), min(1, max(0, b_)), 1)
    me.color_attributes.active_color = a; me.color_attributes.render_color_index = me.color_attributes.active_color_index


def age(S, N):
    bump = lambda x, c, w: math.exp(-((x - c) / w) ** 2)
    for o in S:
        k = o.name.split(".")[0]; c = sum((v.co for v in o.data.vertices), Vector()) / max(1, len(o.data.vertices)); drv = 1. if c.x < 0 else .55
        if k == "cushion": f = lambda v: (.9 * drv * bump(v.y, -.02, .26), .25 + .45 * drv * bump(v.y, .12, .12), .1)
        elif k in ("bol", "b_bol", "b_sh"): out_ = 1. if (c.x < DX if c.x < 0 else c.x > -DX) else .55; f = lambda v: (.95 * drv * out_, (.45 + .55 * out_) * drv, 0)
        elif k in ("b_mid", "head_p"): f = lambda v: (.65 * drv, .4 * drv, 0)
        elif k in ("head", "b_shell", "shell_b"): f = lambda v: (.3 * drv, .3, .15)
        elif k == "armrest": f = lambda v: (.95, .75, 0)
        elif k == "card": f = lambda v: ((.9 * drv if .535 < v.z < .60 else .22) , (.65 if .52 < v.z < .60 else .28), .55 * max(0, min(1, (v.z - .76) / .03)))
        elif k == "dash": f = lambda v: (.10, .20, max(0, min(1, (v.z - .73) / .03)))
        elif k == "dash_roll": f = lambda v: (.30, .42, .12)
        elif k == "dash_low": f = lambda v: (.12, .25, .1)
        elif k in ("binn",): f = lambda v: (.25, .30, .75 * max(0, min(1, (v.z - .75) / .04)))
        elif k in ("sillplate", "deadpedal", "ctop", "rail", "kn", "kr", "tg", "pull", "rel", "sw"): f = lambda v: (.95 if c.x < .2 else .5, 0, .1)
        elif k == "mat": f = lambda v: (.95 * bump(v.y, .50, .14) * bump(v.x, c.x + .05, .15) * drv, 0, .5)
        elif k in ("floor", "carpet"): f = lambda v: (.25, 0, .5)
        elif k == "console": f = lambda v: (.45, .38, .25)
        elif k in ("house", "shelf", "rcush", "rback"): f = lambda v: (.08, .12, .55)
        elif k == "belt": f = lambda v: (.6 * drv, .3, .1)
        elif k == "headliner": f = lambda v: (.05, 0, .1)
        else: f = lambda v: (.3, .15, .25)
        wear(o, f)
    for k, o in N.items():
        if k.startswith("pedal"): wear(o, lambda v: (1, 0, .2))
        elif k == "gear_selector": wear(o, lambda v: (1, .35, 0))
        elif k.startswith("stalk"): wear(o, lambda v: (.7, 0, .1))
