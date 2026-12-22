"""Interior of the Volt GT (left-hand drive). Eye point about (-.37, -.20, 1.02)."""
from car_parts import *

DX = -.37
FINE = False  # smooth every cushion fully


def imats():
    img = lambda n: (bpy.data.images.get(n) or bpy.data.images.load(os.path.join(TEX, n + ".png"), check_existing=True))
    M = {}
    M["leather"] = mat("leather_dark", (.030, .031, .034), 0, .52, normal=img("n_leather"), normal_strength=.35)
    M["tan"] = mat("leather_tan", (.285, .120, .048), 0, .50, normal=img("n_leather"), normal_strength=.35)
    M["perf"] = mat("leather_perf", (.255, .105, .042), 0, .55, normal=img("n_perf"), normal_strength=.8)
    M["weave"] = mat("headliner", (.165, .160, .150), 0, .92, normal=img("n_weave"), normal_strength=.6)
    M["carpet"] = mat("carpet", (.020, .020, .022), 0, .97, normal=img("n_carpet"), normal_strength=1.)
    M["soft"] = mat("soft_plastic", (.026, .027, .029), 0, .68)
    M["piano"] = mat("trim_black", (.012, .012, .013), 0, .16, coat=.6)
    M["wood"] = mat("open_wood", (.150, .078, .036), 0, .46)
    M["satin"] = mat("satin_metal", (.62, .63, .65), 1, .30)
    M["thread"] = mat("thread", (.62, .40, .20), 0, .75)
    M["ambient"] = mat("ambient_light", (.9, .6, .3), 0, .4, emit=(1, .55, .22), strength=1.5)
    M["belt"] = mat("seatbelt", (.028, .028, .030), 0, .80, normal=img("n_weave"), normal_strength=.7)
    M["screen_driver"] = mat("screen_driver", (.01, .01, .012), 0, .12, emit=(.12, .2, .24), strength=1)
    M["screen_center"] = mat("screen_center", (.01, .01, .012), 0, .12, emit=(.12, .2, .24), strength=1)
    M["mirror"] = mat("mirror", (.92, .93, .94), 1, .02)
    M["red"] = mat("button_red", (.5, .03, .02), 0, .4)
    return M


class Stitch:
    def __init__(self): self.V = []; self.F = []
    def along(self, pts, n=None, gap=.0112, length=.0066, w=.0011, up=None):
        P = catmull(pts, n or max(8, len(pts) * 8)); acc = 0; nxt = gap / 2
        for a, b in zip(P, P[1:]):
            L = (b - a).length
            while nxt < acc + L:
                c = a.lerp(b, (nxt - acc) / L); t = (b - a).normalized(); u = Vector(up) if up else Vector((0, 0, 1))
                s = t.cross(u); s = s.normalized() if s.length > 1e-4 else t.orthogonal().normalized(); u = s.cross(t)
                k = len(self.V); h = length / 2
                self.V += [c - t * h, c - s * w + u * w * .2, c + u * w, c + s * w + u * w * .2, c + t * h]
                self.F += [(k, k + 1, k + 2), (k, k + 2, k + 3), (k + 4, k + 2, k + 1), (k + 4, k + 3, k + 2)]
                nxt += gap
            acc += L
    def make(self, m):
        o = obj_from("stitching", self.V, self.F, m); return o


def subd_box(name, size, loc, m, rot=(0, 0, 0), tweak=None, lv=3, cuts=2, sharp=0):
    """Pillow shape: subdivided cage, optional tweak(v in -1..1 coordinates) -> v."""
    bm = bmesh.new(); bmesh.ops.create_cube(bm, size=2.)
    bmesh.ops.subdivide_edges(bm, edges=bm.edges, cuts=cuts, use_grid_fill=True)
    for v in bm.verts:
        p = v.co.copy()
        if tweak: p = Vector(tweak(p))
        v.co = Vector((p.x * size[0] / 2, p.y * size[1] / 2, p.z * size[2] / 2))
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free(); o = link(bpy.data.objects.new(name, me)); me.materials.append(m)
    s = o.modifiers.new("s", "SUBSURF"); s.levels = s.render_levels = 1 if not FINE and name in ('b_bol', 'rcush', 'rback', 'b_sh', 'head', 'shell_b', 'rb1', 'rb2', 'rside', 'visor', 'b_shell', 'head_p', 'mirror_body') else min(lv, 2); apply_mods(o); o.data.shade_smooth()
    o.data.transform(Matrix.LocRotScale(Vector(loc), Euler(rot), None))
    return o


def seat(M, st, x, driver=True):
    out = []; lean = .33
    # frame / base
    out.append(box("rail", (.42, .50, .05), (x, -.10, .245), m=M["soft"], bev=.01))
    out.append(subd_box("shell_b", (.50, .56, .15), (x, -.10, .315), M["leather"], (.10, 0, 0), lambda p: (p.x * (1 - .06 * (p.z < 0)), p.y, p.z), 2, 2))
    # cushion with two bolsters and a perforated centre
    cu = lambda p: (p.x, p.y + .10 * (p.z > .5) * (p.y > .5), p.z - .30 * (abs(p.x) < .5) * (p.z > .5))
    out.append(subd_box("cushion", (.31, .54, .13), (x, -.085, .385), M["perf"], (.13, 0, 0), None, 3, 2))
    for s in (-1, 1):
        out.append(subd_box("bol", (.115, .52, .17), (x + s * .200, -.09, .395), M["tan"], (.12, s * .28, 0), lambda p: (p.x * (1 - .22 * (p.z > .5)), p.y, p.z), 3, 2))
    # backrest
    R = Matrix.Translation((x, -.335, .36)) @ Matrix.Rotation(lean, 4, "X")
    def back(name, size, loc, m, rot=(0, 0, 0), tw=None):
        o = subd_box(name, size, loc, m, rot, tw, 3, 2); o.data.transform(R); return o
    out.append(back("b_shell", (.52, .12, .66), (0, -.055, .33), M["leather"], tw=lambda p: (p.x * (1 - .16 * max(0, p.z)), p.y, p.z)))
    out.append(back("b_mid", (.30, .11, .60), (0, .015, .33), M["perf"], tw=lambda p: (p.x * (1 - .06 * max(0, p.z)), p.y + .18 * (p.y > .5) * (abs(p.z) < .5), p.z)))
    for s in (-1, 1):
        out.append(back("b_bol", (.12, .17, .50), (s * .195, .035, .30), M["tan"], (0, s * .04, -s * .34), lambda p: (p.x * (1 - .2 * (p.y > .5)), p.y * (1 - .15 * max(0, p.z)), p.z)))
        out.append(back("b_sh", (.13, .12, .16), (s * .165, .012, .585), M["tan"], (0, s * .25, -s * .15)))
    out.append(back("head", (.27, .10, .19), (0, .015, .745), M["leather"], (-.04, 0, 0), lambda p: (p.x * (1 - .10 * abs(p.z)), p.y, p.z)))
    out.append(back("head_p", (.19, .05, .13), (0, .052, .745), M["perf"], (-.04, 0, 0)))
    for s in (-1, 1):
        c = cyl("post", .006, .10, (s * .06, .0, .655), "Z", M["satin"], 10); c.data.transform(R); out.append(c)
        st.along([R @ Vector((s * .150, .075, z)) for z in (.08, .2, .35, .5, .58)], up=R.to_3x3() @ Vector((0, 1, 0)))
        st.along([Vector((x + s * .150, y, .457 + (y + .085) * .13 + .002)) for y in (-.30, -.2, -.05, .1, .16)])
    st.along([R @ Vector((t * .145, .078 - .004 * abs(t), .535)) for t in (-1, -.5, 0, .5, 1)], up=R.to_3x3() @ Vector((0, 1, 0)))
    # side controls and belt
    side = -1 if driver else 1
    out.append(box("ctrl", (.016, .26, .05), (x + side * .262, -.08, .325), m=M["soft"], bev=.006)); out.append(box("cb", (.008, .10, .014), (x + side * .273, -.05, .338), m=M["satin"], bev=.003)); out.append(box("cb2", (.008, .016, .05), (x + side * .273, -.13, .345), m=M["satin"], bev=.003))
    out.append(box("buckle", (.022, .030, .075), (x - side * .262, -.26, .47), (.15, 0, 0), M["soft"], .005)); out.append(box("bk", (.012, .018, .012), (x - side * .262, -.252, .510), (.15, 0, 0), M["red"], .002))
    b = [Vector((x + side * .315, -.60, 1.075)), Vector((x + side * .295, -.555, .98)), Vector((x + side * .290, -.52, .75)), Vector((x + side * .295, -.47, .45)), Vector((x + side * .300, -.42, .27))]
    P = catmull(b, 24); rows = [[p + Vector((0, -.023, 0)), p + Vector((side * -.0015, 0, 0)), p + Vector((0, .023, 0))] for p in P]
    o = grid_loft("belt", rows, M["belt"]); so = o.modifiers.new("s", "SOLIDIFY"); so.thickness = .0016; apply_mods(o); recalc(o); out.append(o)
    out.append(box("anchor", (.020, .055, .075), (x + side * .322, -.60, 1.075), (0, side * .32, 0), M["soft"], .006)); out.append(box("tongue", (.006, .040, .05), (x + side * .287, -.50, .60), m=M["satin"], bev=.002))
    return out


def build_interior(X, P):
    M = imats(); st = Stitch(); S = []; N = {}
    top, body, GH = P["skin_top"], P["skin_body"], P["GH"]

    # --- tub
    S.append(box("floor", (1.44, 2.0, .02), (0, .02, .205), m=M["carpet"], bev=.004))
    S.append(grid_loft("firewall", [[Vector((x, .80 + .02 * math.cos(x * 2), .205)) for x in (-.74, -.3, .3, .74)], [Vector((x, .96, .42)) for x in (-.74, -.3, .3, .74)], [Vector((x, 1.02, .70)) for x in (-.76, -.3, .3, .76)]], M["carpet"], flip=False)); S[-1].data.materials[0].use_backface_culling = False
    for s in (-1, 1): S.append(box("sill", (.11, 1.5, .14), (s * .775, .05, .250), m=M["soft"], bev=.02)); S.append(box("sillplate", (.085, .60, .004), (s * .785, .10, .322), m=M["satin"], bev=.0015))
    # rear bench, bulkhead and parcel shelf
    for s in (-1, 1):
        S.append(subd_box("rcush", (.46, .46, .15), (s * .33, -.98, .42), M["perf"], (.18, 0, 0), None, 3)); S.append(subd_box("rback", (.44, .13, .52), (s * .325, -1.270, .67), M["perf"], (-.40, 0, 0), None, 3))
        S.append(subd_box("rb1", (.10, .15, .50), (s * .57, -1.235, .65), M["tan"], (-.40, 0, 0), None, 2)); S.append(subd_box("rb2", (.12, .44, .16), (s * .595, -.98, .425), M["tan"], (.18, 0, 0), None, 2))
        S.append(subd_box("rside", (.10, .80, .50), (s * .765, -1.06, .60), M["leather"], (0, s * .10, s * -.05), None, 2))
    S.append(box("rtunnel", (.14, .60, .22), (0, -.98, .40), m=M["leather"], bev=.03)); S.append(box("rmid", (.11, .13, .50), (0, -1.26, .64), (-.40, 0, 0), M["leather"], .03))
    S.append(grid_loft("shelf", [[Vector((x, y, z + .02 * (1 - (x / .7) ** 2))) for x in (-.72, -.5, -.2, .2, .5, .72)] for y, z in ((-1.33, .875), (-1.45, .885), (-1.75, .875), (-2.08, .855))], M["carpet"])); recalc(S[-1]); S[-1].data.materials[0].use_backface_culling = False
    S.append(box("bulk", (1.46, .03, .66), (0, -1.40, .54), (-.12, 0, 0), M["carpet"], .01))

    # --- dashboard: one continuous wrap from door to door
    xs = [i / 24 * 2 - 1 for i in range(25)]
    def dash(profile, m, name="dash", halfw=.765, curve=.055, sx=None):
        rows = []
        for y, z in profile:
            rows.append([Vector((x * halfw, y - curve * x * x * (1 if y < .8 else -.8), z - .006 * x * x)) for x in (sx or xs)])
        o = grid_loft(name, rows, m); recalc(o)
        return o
    crest = [(1.12, .772), (1.00, .786), (.86, .797), (.72, .803), (.62, .803), (.565, .798), (.538, .786), (.527, .768)]
    d1 = dash(crest, M["leather"]); S.append(d1)
    S.append(dash([(.527, .768), (.522, .762), (.530, .757), (.560, .755)], M["satin"], "dash_edge"))
    S.append(dash([(.560, .755), (.562, .738), (.558, .722)], M["piano"], "vent_slot"))
    S.append(dash([(.558, .722), (.528, .720), (.5225, .715), (.5215, .706)], M["satin"], "dash_edge2"))
    S.append(dash([(.5215, .706), (.522, .660), (.530, .628), (.540, .618)], M["wood"], "dash_wood"))
    S.append(dash([(.540, .618), (.552, .616), (.556, .611)], M["ambient"], "dash_amb"))
    S.append(dash([(.556, .611), (.545, .600), (.540, .575), (.552, .535), (.590, .495), (.66, .470), (.80, .46), (.98, .47)], M["leather"], "dash_low"))
    for o in S[-7:]: smooth_angle(o, 60)
    cy = lambda x: -.055 * (x / .765) ** 2
    st.along([Vector((x * .755, .598 + cy(x * .755), .8045 - .006 * x * x)) for x in xs])
    st.along([Vector((x * .755, .5420 + cy(x * .755), .574 - .006 * x * x)) for x in xs], up=(0, -1, 0))
    for i in range(34):  # vent fins across the slot
        x = -.72 + i * 1.44 / 33
        if abs(x) < .20: continue
        S.append(box("fin", (.0022, .030, .030), (x, .545 + cy(x), .7385), (0, 0, .15 * (1 if x > 0 else -1)), M["piano"], 0))
    for x in (-.655, -.245, .245, .655): S.append(box("vk", (.012, .018, .010), (x, .530 + cy(x), .7385), m=M["satin"], bev=.002))
    # driver display with a slim hood
    drv = []
    c = Vector((DX, .505, .874)); tilt = -.16
    frame = box("bin", (.335, .022, .128), (0, .0125, 0), m=M["piano"], bev=.008, seg=3); hood_ = grid_loft("hoodb", [[Vector((x * w, y, z - .010 * x * x)) for x in [i / 8 - 1 for i in range(17)]] for y, z, w in ((.10, .058, .165), (.02, .073, .180), (-.040, .076, .184), (-.043, .072, .183), (.012, .066, .178))], M["leather"])
    recalc(hood_); hood_.data.materials[0].use_backface_culling = False
    leg = box("leg", (.13, .05, .085), (0, .035, -.088), m=M["soft"], bev=.01)
    scr = obj_from("screen_driver", [(-.158, 0, -.055), (.158, 0, -.055), (.158, 0, .055), (-.158, 0, .055)], [(0, 1, 2, 3)], M["screen_driver"], False, [(0, 0), (1, 0), (1, 1), (0, 1)])
    T = Matrix.Translation(c) @ Matrix.Rotation(tilt, 4, "X")
    for o in (frame, hood_, leg, scr): o.data.transform(T)
    S += [frame, hood_, leg]; N["screen_driver"] = scr
    st.along([T @ Vector((x * .175, -.030, .0775 - .010 * x * x)) for x in [i / 6 - 1 for i in range(13)]])
    # centre screen, slightly turned to the driver
    T2 = Matrix.Translation((.005, .462, .700)) @ Matrix.Rotation(.10, 4, "Z") @ Matrix.Rotation(-.20, 4, "X")
    f2 = box("cs", (.372, .012, .228), (0, .0068, 0), m=M["piano"], bev=.0055, seg=3); rimf = box("csr", (.377, .008, .233), (0, .0095, 0), m=M["satin"], bev=.0035)
    scr2 = obj_from("screen_center", [(-.177, 0, -.104), (.177, 0, -.104), (.177, 0, .104), (-.177, 0, .104)], [(0, 1, 2, 3)], M["screen_center"], False, [(0, 0), (1, 0), (1, 1), (0, 1)])
    arm = box("csa", (.12, .08, .09), (0, .045, -.02), m=M["soft"], bev=.01)
    for o in (f2, rimf, scr2, arm): o.data.transform(T2)
    S += [f2, rimf, arm]; N["screen_center"] = scr2
    # climate strip
    S.append(box("clim", (.30, .016, .030), (0, .528, .585), (-.15, 0, 0), M["piano"], .004))
    for i in range(7): S.append(box("cb", (.026, .006, .010), (-.108 + i * .036, .5185, .5855), (-.15, 0, 0), M["satin"] if i in (0, 6) else M["soft"], .002))

    # --- centre console
    prof = [(.60, .490), (.50, .455), (.36, .435), (.20, .430), (.02, .432), (-.10, .440), (-.12, .478), (-.30, .490), (-.46, .488), (-.50, .46), (-.52, .30)]
    rows = [[Vector((sx, y, zz)) for sx, zz in ((-.118, .21), (-.122, z - .035), (-.112, z - .006), (-.098, z), (.098, z), (.112, z - .006), (.122, z - .035), (.118, .21))] for y, z in prof]
    o = grid_loft("console", rows, M["leather"], flip=True); recalc(o); smooth_angle(o, 40); S.append(o)
    S.append(box("ctop", (.176, .46, .006), (0, .255, .437), (-.010, 0, 0), M["wood"], .002)); S.append(box("cedge", (.186, .47, .004), (0, .255, .4350), (-.010, 0, 0), M["satin"], .0015))
    S.append(subd_box("armrest", (.205, .36, .060), (0, -.305, .505), M["tan"], (0, 0, 0), None, 3)); st.along([Vector((-.078, y, .5315)) for y in (-.44, -.30, -.17)]); st.along([Vector((.078, y, .5315)) for y in (-.44, -.30, -.17)])
    for y in (.09, .185):
        S.append(lathe("cup", [(.442, .043), (.4445, .040), (.443, .037), (.40, .0345), (.392, .030), (.392, .0001)], M["satin"], 32, "Z")); S[-1].data.transform(Matrix.Translation((.0, y, 0)))
        S.append(cyl("cupin", .0355, .003, (0, y, .4425), "Z", M["piano"], 32))
    S.append(box("pad", (.105, .16, .004), (0, .385, .4425), (-.05, 0, 0), M["soft"], .0015))
    knob = box("gear_selector", (.036, .062, .030), (0, 0, .021), m=M["satin"], bev=.007, seg=3); k2 = box("ks", (.026, .040, .02), (0, 0, .004), m=M["piano"], bev=.004); g = join([knob, k2], "gear_selector"); g.location = (0, .292, .441); N["gear_selector"] = g
    S.append(lathe("dial", [(.440, .026), (.456, .0255), (.459, .023), (.4595, .0001)], M["satin"], 48, "Z")); S[-1].data.transform(Matrix.Translation((0, .012, .0)))
    S.append(tube("ambc", [Vector((s_ * .1195, y, .400)) for s_, y in ((-1, .50), (-1, .2), (-1, -.05))], .0022, M["ambient"], 6)); S.append(tube("ambc", [Vector((.1195, y, .400)) for y in (.50, .2, -.05)], .0022, M["ambient"], 6))

    # --- steering column, wheel, stalks, pedals
    hubp = Vector((DX, .285, .690)); ct = .40
    colR = Matrix.Translation(hubp) @ Matrix.Rotation(-ct, 4, "X")  # local -Y looks at the driver
    c1 = cyl("col", .038, .24, (0, .165, 0), "Y", M["soft"], 28, .008); c2 = box("colb", (.105, .17, .085), (0, .145, -.012), m=M["soft"], bev=.022, seg=3)
    for o in (c1, c2): o.data.transform(colR); S.append(o)
    for s, nm in ((-1, "stalk_L"), (1, "stalk_R")):
        a = [cyl("s", .0075, .115, (s * .060, 0, 0), "X", M["soft"], 14, .002), cyl("t", .0100, .036, (s * .122, 0, 0), "X", M["satin"], 16, .003), cyl("e", .0095, .008, (s * .143, 0, 0), "X", M["piano"], 16, .002)]
        o = join(a, nm); o.matrix_world = colR @ Matrix.Translation((s * .045, .075, .012)) @ Matrix.Rotation(s * -.12, 4, "Y"); N[nm] = o
    w = []; R = .178
    ring = []
    for i in range(72):
        a = i / 72 * 2 * math.pi; r = R; x, z = math.cos(a) * r, math.sin(a) * r
        if z < -.140: z = -.140 - (abs(z) - .140) * .25
        ring.append(Vector((x, 0, z)))
    w.append(tube("ring", ring, .0158, M["leather"], 10, closed=True, flat=1.12, up=(0, 1, 0)))
    for s in (-1, 1):
        grip = [p for p in ring if p.x * s > .150 and -.075 < p.z < .085]; grip.sort(key=lambda p: p.z)
        w.append(tube("grip", grip, [.0160, .0182, .0186, .0186, .0182, .0160], M["perf"], 10, 12, flat=1.12, up=(0, 1, 0)))
    st.V_, st.F_ = None, None
    sw = Stitch(); sw.along([p * (1 - .0158 / R) for p in ring] + [ring[0] * (1 - .0158 / R)], 300, .0075, .005, .0010, up=(0, 1, 0))
    w.append(subd_box("hub", (.150, .046, .115), (0, .004, -.004), M["leather"], (0, 0, 0), lambda p: (p.x * (1 - .20 * (p.z < -.5)), p.y, p.z), 3))
    w.append(prism([(x * .022, z * .022 - .002) for x, z in [(-.5, .1), (-.05, .5), (.03, .12), (.5, .02), (.05, -.5), (-.03, -.10)]], "Y", -.0205, -.018)); w[-1].data.materials.append(M["satin"])
    for s in (-1, 1):
        rows = []
        for t, hw, th in ((0, .036, .013), (.35, .026, .011), (.7, .019, .010), (1, .022, .010)):
            x = s * (.060 + t * .112); z0 = .004 + .004 * t; y0 = .006 - .004 * t
            rows.append([Vector((x, y0 - th, z0 + hw * .8)), Vector((x, y0 - th, z0 - hw * .8)), Vector((x, y0 - th * .4, z0 - hw)), Vector((x, y0 + th, z0 - hw * .8)), Vector((x, y0 + th, z0 + hw * .8)), Vector((x, y0 - th * .4, z0 + hw))])
        o = grid_loft("spoke", rows, M["satin"], closed_u=True, cap=True, subd=2); recalc(o); w.append(o)
        w.append(box("pod", (.052, .008, .040), (s * .098, -.0115, .005), (0, 0, 0), M["piano"], .003)); w.append(cyl("roll", .0065, .010, (s * .098, -.0145, .010), "X", M["satin"], 16, .002))
        for i in (-1, 1): w.append(box("bt", (.012, .003, .006), (s * .098 + i * .016, -.0162, -.004), (0, 0, 0), M["soft"], .001))
        w.append(box("paddle", (.034, .004, .070), (s * .112, .024, .030), (0, 0, s * .10), M["piano"], .0018))
    rows = [[Vector((x, .006 - .010, z)), Vector((-x if False else x, .006 + .010, z))] for x, z in ((0, 0),)]
    for s in (-1, 1): w.append(tube("lowspoke", [Vector((s * .020, .006, -.045)), Vector((s * .026, .004, -.09)), Vector((s * .034, .001, -.146))], [.010, .0085, .0095], M["satin"], 10, 8, flat=.7, up=(0, 1, 0)))
    w.append(sw.make(M["thread"]))
    wheel = join(w, "steering_wheel"); wheel.matrix_world = colR; N["steering_wheel"] = wheel
    for nm, x, wd, h, y in (("pedal_throttle", DX + .115, .052, .165, .765), ("pedal_brake", DX + .015, .085, .075, .745)):
        pv = Vector((x, y + .045, .470)); arm_ = tube("pa", [Vector((0, 0, 0)), Vector((0, -.018, -.06)), Vector((0, -.040, -.155))], .007, M["soft"], 8, 8)
        pad = box("pp", (wd, .010, h), (0, -.050, -.175 - (h - .075) * .25), (-.32, 0, 0), M["satin"], .004); strips = [box("ps", (wd * .82, .006, .007), (0, -.0565 - .0, -.175 - (h - .075) * .25 + k * .019), (-.32, 0, 0), M["soft"], .002) for k in (-1, 0, 1)]
        for k, q in zip((-1, 0, 1), strips): q.data.transform(Matrix.Translation((0, k * .019 * -.33 * -1 * .95 * -1, 0)))
        o = join([arm_, pad] + strips, nm); o.location = pv; N[nm] = o
    S.append(box("deadpedal", (.085, .012, .22), (DX - .205, .845, .345), (-.55, 0, 0), M["satin"], .005)); S.append(box("mat", (.50, .60, .012), (DX, .45, .222), m=M["carpet"], bev=.005)); S.append(box("matR", (.50, .60, .012), (-DX, .45, .222), m=M["carpet"], bev=.005))

    # --- seats
    S += seat(M, st, DX, True); S += seat(M, st, -DX, False)

    # --- door cards
    for s in (-1, 1):
        ys = [-.62 + i * 1.34 / 16 for i in range(17)]
        off = lambda y: .010 * math.cos((y - .05) * 2.4)
        def card(profile, m, y0=0, y1=17):
            o = grid_loft("card", [[Vector((s * (x + off(y)), y, z + (.012 * (y < -.3)))) for y in ys[y0:y1]] for x, z in profile], m, flip=s < 0); recalc(o)
            # normals must face the cabin
            if sum(p.normal.x for p in o.data.polygons) * s > 0: o.data.flip_normals()
            smooth_angle(o, 50); return o
        S.append(card([(.800, .806), (.772, .806), (.752, .798), (.744, .782), (.742, .750), (.752, .716)], M["leather"]))
        S.append(card([(.752, .716), (.757, .712), (.757, .706)], M["ambient"]))
        S.append(card([(.757, .706), (.758, .670), (.760, .636)], M["wood"])); S.append(card([(.760, .636), (.752, .633), (.752, .628)], M["satin"]))
        S.append(card([(.752, .628), (.756, .590), (.752, .560)], M["tan"]))
        S.append(card([(.752, .560), (.690, .556), (.672, .548), (.668, .532), (.690, .512), (.742, .500), (.752, .45), (.745, .37), (.725, .33), (.735, .315), (.80, .30)], M["leather"]))
        st.along([Vector((s * (.7435 + off(y)), y, .770 + (.012 * (y < -.3)))) for y in ys], up=(-s, 0, 0)); st.along([Vector((s * (.700 + off(y)), y, .5575 + (.012 * (y < -.3)))) for y in ys[1:-1]])
        S.append(box("pull", (.020, .17, .020), (s * .742, .20, .594), m=M["satin"], bev=.007, seg=3)); S.append(box("rel", (.012, .075, .018), (s * .748, .42, .672), m=M["satin"], bev=.005))
        for i in range(4 if s < 0 else 1): S.append(box("sw", (.020, .024, .008), (s * .718, .26 + i * .034 - .05, .5605), (0, 0, 0), M["piano"], .003))
        spk = cyl("spk", .072, .006, (s * .742, .50, .405), "X", M["piano"], 40, .002); S.append(spk); S.append(lathe("spr", [(-.004, .071), (-.004, .077), (.004, .077), (.004, .071)], M["satin"], 40, "X")); S[-1].data.transform(Matrix.Translation((s * .742, .50, .405)))
        for r in range(1, 5):
            for k in range(r * 6): a = k / (r * 6) * 2 * math.pi; S.append(cyl("sd", .0032, .002, (s * .7385, .50 + math.cos(a) * r * .0145, .405 + math.sin(a) * r * .0145), "X", M["satin"], 6))

    # --- headliner and pillar trims: the greenhouse offset inwards, windows left open
    h = GH.mesh("headliner", 3, 2.4, M["weave"], v0=.35)
    for v in h.data.vertices: v.co -= top.normal(v.co)[0] * .034
    recalc(h); h.data.flip_normals()
    so = h.modifiers.new("s", "SOLIDIFY"); so.thickness = .012; so.offset = 1; apply_mods(h)
    for poly, ax, a, b in ((WS, "Z", .5, 1.6), (WIN_F, "X", -1.2, -.2), (WIN_F, "X", .2, 1.2), (WIN_R, "X", -1.2, -.2), (WIN_R, "X", .2, 1.2), (BL, "Z", .5, 1.6)): cut(h, offset(poly, .006), ax, a, b)
    h.data.materials.clear(); h.data.materials.append(M["weave"])
    for p in h.data.polygons: p.material_index = 0
    smooth_angle(h, 45); S.append(h)
    for s in (-1, 1):
        S.append(subd_box("visor", (.34, .15, .018), (s * .29, .085, 1.178), M["weave"], (-.13, s * .06, 0), None, 2)); S.append(tube("grab", [Vector((s * .505, y, z)) for y, z in ((-.18, 1.185), (-.20, 1.165), (-.27, 1.160), (-.34, 1.163), (-.36, 1.183))], .007, M["soft"], 8, 14))
    S.append(box("ohc", (.15, .17, .022), (0, .055, 1.196), (-.13, 0, 0), M["soft"], .008)); 
    for s in (-1, 1): S.append(box("ml", (.035, .05, .003), (s * .045, .045, 1.1835), (-.13, 0, 0), M["ambient"], .001))
    mc = Vector((0, .295, 1.118)); body_ = subd_box("mirror_body", (.235, .034, .072), (0, .010, 0), M["piano"], (0, 0, 0), None, 3); gl = obj_from("mirror_inner", [Vector((math.copysign(abs(math.cos(a)) ** .35, math.cos(a)) * .108, -.0095, math.copysign(abs(math.sin(a)) ** .35, math.sin(a)) * .0285)) for a in [i / 40 * 2 * math.pi for i in range(40)]], [tuple(range(40))], M["mirror"], False); recalc(gl)
    if gl.data.polygons[0].normal.y > 0: gl.data.flip_normals()
    TM = Matrix.Translation(mc) @ Matrix.Rotation(.22, 4, "Z") @ Matrix.Rotation(.06, 4, "X")
    for o in (body_, gl): o.data.transform(TM)
    S.append(body_); N["mirror_inner"] = gl; S.append(tube("mst", [mc + Vector((0, .02, .01)), Vector((0, .315, 1.155)), Vector((0, .285, 1.178))], .008, M["soft"], 8, 8))
    S.append(st.make(M["thread"]))
    for o in S + list(N.values()):
        keep = o.name.startswith("screen") or o.name in ("mirror_inner",)
        if not keep: planar_uv(o, 26. if o.data.materials and o.data.materials[0].name.startswith('leather') else 18.)
    return S, N
