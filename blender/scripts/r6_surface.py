"""Master surfaces of the Halden R6, an original rear-engined petrol coupe (same axes and method as car_surface)."""
from car_surface import *



class Smooth(Patch):
    """The two ends of the centre line are corners of the patch; there the net folds onto itself and leaves a dimple. Refit those few centimetres."""
    def mesh(self, name, *a, **k):
        import numpy as np
        o = super().mesh(name, *a, **k)
        for p in (self.at(0, self.nr), self.at(self.nc, self.nr)):
            q = lambda v: (1, v.y - p.y, v.x ** 2, (v.y - p.y) ** 2)
            ring = [v.co for v in o.data.vertices if .045 < (v.co - p).length < .13]
            if len(ring) < 8: continue
            c = np.linalg.lstsq(np.array([q(v) for v in ring]), np.array([v.z for v in ring]), rcond=None)[0]
            for v in o.data.vertices:
                d = (v.co - p).length
                if d < .075: w = min(1, (.075 - d) / .03); v.co.z = v.co.z * (1 - w) + float(np.dot(c, q(v.co))) * w
        o.data.update(); return o


FRONT_AXLE, REAR_AXLE, WHEEL_R, TRACK = 1.285, -1.195, .34, 1.60


def lower_body():
    # perimeter columns: x, y at the widest level, shoulder height, extra flare around the wheels
    C = [  # x      y      shoulder  flare
        (0.00, 2.165, .548, 0), (.33, 2.140, .560, 0), (.61, 2.040, .612, 0), (.815, 1.850, .694, .004),
        (.892, 1.575, .772, .016), (.905, 1.285, .806, .026), (.888, .980, .792, .008), (.860, .620, .772, 0),
        (.848, .200, .780, -.004), (.860, -.250, .800, .002), (.905, -.640, .834, .016), (.950, -.960, .866, .034),
        (.962, -1.210, .874, .040), (.948, -1.500, .862, .026), (.895, -1.810, .828, .006), (.700, -2.090, .790, 0),
        (.37, -2.225, .776, 0), (0.00, -2.262, .772, 0)]
    n = len(C)
    # vertical sections as (inset, height); close rows make crisp character lines
    front = [(.25, .112), (.080, .120), (.022, .165), (.000, .245), (.000, .325), (.006, .400), (.016, .455), (.028, .492), (.042, .515), (.078, .540)]
    side = [(.130, .130), (.036, .138), (.010, .178), (.030, .270), (.052, .400), (.044, .540), (.020, .640), (.006, .696), (.010, .728), (.034, .772)]
    rear = [(.300, .300), (.165, .306), (.066, .350), (.016, .430), (.000, .520), (.000, .600), (.010, .670), (.022, .708), (.034, .735), (.062, .766)]
    base = {'f': .57, 's': .79, 'r': .785}
    net = [[] for _ in range(15)]
    centre = lambda y: catm(y, [(2.17, .552), (1.95, .612), (1.6, .672), (1.28, .716), (.98, .764), (.5, .82), (0, .86), (-.6, .895), (-1.1, .918), (-1.45, .902), (-1.8, .856), (-2.05, .808), (-2.27, .770)])
    st = lambda x: max(0., min(1., x)) ** 2 * (3 - 2 * max(0., min(1., x)))
    for i, (x, y, zs, fl) in enumerate(C):
        a = C[max(0, i - 1)]; b = C[min(n - 1, i + 1)]
        nx, ny = (b[1] - a[1]) * -1, (b[0] - a[0])
        if i in (0, n - 1): nx, ny = 0, (1 if i == 0 else -1)
        L = math.hypot(nx, ny); nx /= L; ny /= L
        wf = st((y - 1.42) / .50); wr = st((-1.38 - y) / .55); ws = 1 - wf - wr
        mixv = lambda k, c: front[k][c] * wf + side[k][c] * ws + rear[k][c] * wr
        dz = zs - (base['f'] * wf + base['s'] * ws + base['r'] * wr)
        for r in range(10):
            z = mixv(r, 1) + dz * (0, 0, 0, .05, .15, .35, .6, .8, .85, 1.)[r]
            f = fl * (0, .2, .6, 1.2, 1.7, 1.9, 1.5, 1., .9, .5)[r]
            d = mixv(r, 0) - f
            net[r].append(Vector((0 if i in (0, n - 1) else x - nx * d, y - ny * d, z)))
        e = .092 * wf + .052 * ws + .092 * wr
        e2 = .175 * wf + .098 * ws + .165 * wr
        p7 = Vector((x - nx * e, y - ny * e, zs + .004 * wf)); p8 = Vector((x - nx * e2, y - ny * e2, zs + (.020 * wf + .010 * ws + .004 * wr)))
        if i in (0, n - 1): p7.x = p8.x = 0
        net[10].append(p7); net[11].append(p8)
        yc = p8.y * .97 - (.10 if i < 4 else 0) * (1 - i / 4) + (.06 if i > n - 4 else 0) * ((i - n + 4) / 3)
        cz = centre(yc)
        crest = .046 * math.exp(-((y - 1.32) / .52) ** 2) + .016 * math.exp(-((y + 1.15) / .5) ** 2)
        for k, f in ((12, .74), (13, .40), (14, 0.)):
            w = (1 - f) ** .8
            z = p8.z * (1 - w) + cz * w + (crest if k == 12 else ((-.022 * math.exp(-((y - 1.30) / .55) ** 2)) if k == 13 else 0))
            net[k].append(Vector((p8.x * f, p8.y + (yc - p8.y) * (1 - f), z)))
    return Smooth(net, True)


def greenhouse():
    # base curve (slightly below the shoulder surface) and roof rail curve share column meaning
    B = [(0, 1.000, .760), (.30, .978, .760), (.55, .885, .760), (.690, .705, .764), (.742, .470, .770), (.762, .160, .780),
         (.764, -.200, .795), (.750, -.560, .820), (.712, -.920, .850), (.648, -1.230, .862), (.565, -1.480, .860), (.450, -1.665, .850), (.24, -1.755, .842), (0, -1.775, .840)]
    T = [(0, .150, 1.206), (.22, .140, 1.204), (.41, .090, 1.195), (.492, .000, 1.184), (.522, -.115, 1.188), (.537, -.250, 1.198),
         (.540, -.410, 1.200), (.530, -.570, 1.188), (.504, -.710, 1.164), (.462, -.820, 1.136), (.402, -.890, 1.114), (.32, -.930, 1.103), (.165, -.955, 1.101), (0, -.962, 1.102)]
    zc = lambda y: catm(y, [(.15, 1.211), (0., 1.233), (-.2, 1.247), (-.45, 1.244), (-.7, 1.208), (-.96, 1.109)])
    net = [[] for _ in range(9)]
    for i in range(len(B)):
        b, t = Vector(B[i]), Vector(T[i])
        dn = Vector((b.x - t.x, b.y - t.y, 0)); dn = dn.normalized() if dn.length > 1e-6 else Vector((0, 1, 0))
        if i in (0, len(B) - 1): dn.x = 0
        bul = .030 if 3 < i < 10 else .018
        for k, f in enumerate((-.12, .10, .36, .64, .87)):
            p = b.lerp(t, f) + Vector((dn.x, dn.y, .6)) * bul * 4 * max(0, f) * (1 - max(0, f))
            net[k].append(p)
        inn = t.copy(); inn.x *= .90; inn.y = -.40 + (t.y + .40) * (.80 if t.y > -.2 else .90); inn.z += .024 if t.y > -.2 else .017
        net[5].append(t + Vector((0, 0, .004))); net[6].append(inn)
        for k, f in ((7, .5), (8, 0.)):
            y = inn.y * .88 - .048
            z = zc(y) if f == 0 else inn.z * .35 + zc(y) * .65
            net[k].append(Vector((inn.x * f, y, z)))
    return Smooth(net, True)
