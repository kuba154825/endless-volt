"""Class-A style body surfaces for the Volt GT: bicubic B-spline patches from authored control nets.

Axes: +Y forward, +X right, Z up, metres. Origin on the ground below the centre of gravity.
Front axle y=+1.50, rear axle y=-1.45, wheel radius 0.34.
"""
from evlib import *

FRONT_AXLE, REAR_AXLE, WHEEL_R, TRACK = 1.50, -1.45, .34, 1.64


def bspline(P, u):
    """uniform cubic B-spline on control list P (ghosts already added); u in [0, n-3]."""
    i = min(int(u), len(P) - 4); t = u - i
    a = (1 - t) ** 3 / 6; b = (3 * t ** 3 - 6 * t * t + 4) / 6; c = (-3 * t ** 3 + 3 * t * t + 3 * t + 1) / 6; d = t ** 3 / 6
    return a * P[i] + b * P[i + 1] + c * P[i + 2] + d * P[i + 3]


def mx(p):
    return Vector((-p.x, p.y, p.z))


class Patch:
    """net[row][col]; columns start and end on the symmetry plane; optionally the last row does as well."""
    def __init__(self, net, top_sym):
        self.net = net; self.top = top_sym
        self.nc = len(net[0]) - 1
        self.nr = len(net) - 1
        rows = []
        for r in net:
            rows.append([mx(r[1])] + r + [mx(r[-2])])
        first = [2 * a - b for a, b in zip(rows[0], rows[1])]
        last = [mx(p) for p in rows[-2]] if top_sym else [2 * a - b for a, b in zip(rows[-1], rows[-2])]
        self.g = [first] + rows + [last]

    def at(self, u, v):
        """u in [0,nc] along the perimeter, v in [0,nr] from sill to centre"""
        return bspline([bspline(r, u) for r in self.g[int(min(v, self.nr - 1e-9)):int(min(v, self.nr - 1e-9)) + 4]], v - int(min(v, self.nr - 1e-9)))

    def mesh(self, name, du, dv, m=None, v0=0, v1=None, **kw):
        nu = round(self.nc * du); v1 = self.nr if v1 is None else v1; nv = round((v1 - v0) * dv)
        cap = kw.get('cap')
        full = []
        cols = [[self.at(i / du, v0 + j / dv) for i in range(nu + 1)] for j in range(nv + 1)]
        V = []; F = []; idx = {}
        def vid(j, i, side):
            p = cols[j][i]
            if abs(p.x) < 1e-6: side = 0
            k = (j, i, side)
            if k not in idx:
                idx[k] = len(V); V.append((p.x if side >= 0 else -p.x, p.y, p.z))
            return idx[k]
        for s in (1, -1):
            for j in range(nv):
                for i in range(nu):
                    q = [vid(j, i, s), vid(j, i + 1, s), vid(j + 1, i + 1, s), vid(j + 1, i, s)]
                    q2 = []
                    for a in q:
                        if a not in q2: q2.append(a)
                    if len(q2) < 3: continue
                    F.append(tuple(q2[::-1] if s > 0 else q2))
        if cap:  # close the underside so booleans see a solid
            loop = [vid(0, i, 1) for i in range(nu + 1)] + [vid(0, i, -1) for i in range(nu - 1, 0, -1)]
            c = len(V); V.append((0, 0, sum(V[k][2] for k in loop) / len(loop)))
            for k in range(len(loop)): F.append((loop[k], loop[(k + 1) % len(loop)], c))
        o = obj_from(name, V, F, m)
        recalc(o)
        return o


def lower_body():
    # perimeter columns: x, y at the widest level, shoulder height, extra flare around the wheels
    C = [  # x      y      shoulder  flare
        (0.00, 2.395, .610, 0), (.34, 2.375, .612, 0), (.64, 2.290, .632, 0), (.860, 2.090, .680, 0),
        (.950, 1.810, .735, .014), (.962, 1.500, .768, .028), (.952, 1.190, .776, .012), (.925, .800, .780, 0),
        (.905, .250, .792, -.004), (.908, -.300, .808, -.004), (.934, -.780, .830, .004), (.972, -1.150, .856, .020),
        (.988, -1.450, .872, .034), (.974, -1.780, .878, .016), (.920, -2.110, .880, 0), (.715, -2.340, .884, 0),
        (.37, -2.415, .888, 0), (0.00, -2.430, .890, 0)]
    n = len(C)
    # vertical sections as (inset, height); close rows make crisp character lines
    front = [(.22, .128), (.060, .138), (.018, .185), (.000, .265), (.004, .350), (.012, .430), (.012, .490), (.000, .528), (.006, .548), (.045, .580)]
    side = [(.140, .148), (.040, .156), (.018, .195), (.034, .290), (.062, .420), (.054, .560), (.022, .648), (.000, .684), (.002, .702), (.024, .752)]
    rear = [(.330, .250), (.190, .258), (.080, .310), (.040, .400), (.044, .510), (.062, .620), (.046, .720), (.004, .800), (.000, .818), (.014, .856)]
    base = {'f': .61, 's': .80, 'r': .885}
    net = [[] for _ in range(15)]
    centre = lambda y: catm(y, [(2.40, .614), (2.2, .664), (1.9, .715), (1.5, .765), (1.1, .815), (.5, .85), (0, .87), (-1., .885), (-1.7, .892), (-2.1, .892), (-2.44, .894)])
    st = lambda x: max(0., min(1., x)) ** 2 * (3 - 2 * max(0., min(1., x)))
    for i, (x, y, zs, fl) in enumerate(C):
        a = C[max(0, i - 1)]; b = C[min(n - 1, i + 1)]
        nx, ny = (b[1] - a[1]) * -1, (b[0] - a[0])
        if i in (0, n - 1): nx, ny = 0, (1 if i == 0 else -1)
        L = math.hypot(nx, ny); nx /= L; ny /= L
        wf = st((y - 1.60) / .55); wr = st((-1.62 - y) / .55); ws = 1 - wf - wr
        mixv = lambda k, c: front[k][c] * wf + side[k][c] * ws + rear[k][c] * wr
        dz = zs - (base['f'] * wf + base['s'] * ws + base['r'] * wr)
        for r in range(10):
            z = mixv(r, 1) + dz * (0, 0, 0, .05, .15, .35, .6, .8, .85, 1.)[r]
            f = fl * (0, .2, .6, 1.2, 1.7, 1.9, 1.5, 1., .9, .5)[r]
            d = mixv(r, 0) - f
            net[r].append(Vector((0 if i in (0, n - 1) else x - nx * d, y - ny * d, z)))
        e = .085 * wf + .050 * ws + .026 * wr
        e2 = .170 * wf + .095 * ws + .060 * wr
        p7 = Vector((x - nx * e, y - ny * e, zs + .004 * wf)); p8 = Vector((x - nx * e2, y - ny * e2, zs + (.020 * wf + .010 * ws + .004 * wr)))
        if i in (0, n - 1): p7.x = p8.x = 0
        net[10].append(p7); net[11].append(p8)
        yc = p8.y * .97 - (.10 if i < 4 else 0) * (1 - i / 4) + (.06 if i > n - 4 else 0) * ((i - n + 4) / 3)
        cz = centre(yc)
        crest = .022 * math.exp(-((y - 1.45) / .60) ** 2) + .010 * math.exp(-((y + 1.45) / .5) ** 2)
        for k, f in ((12, .74), (13, .40), (14, 0.)):
            w = (1 - f) ** .8
            z = p8.z * (1 - w) + cz * w + (crest if k == 12 else (-.006 if k == 13 else .006 if y > .8 else 0))
            net[k].append(Vector((p8.x * f, p8.y + (yc - p8.y) * (1 - f), z)))
    return Patch(net, True)


def catm(x, pts):
    pts = sorted(pts)
    if x <= pts[0][0]: return pts[0][1]
    if x >= pts[-1][0]: return pts[-1][1]
    for i in range(len(pts) - 1):
        if x <= pts[i + 1][0]:
            t = (x - pts[i][0]) / (pts[i + 1][0] - pts[i][0])
            m = lambda k: ((pts[min(k + 1, len(pts) - 1)][1] - pts[max(k - 1, 0)][1]) / (pts[min(k + 1, len(pts) - 1)][0] - pts[max(k - 1, 0)][0]))
            h = pts[i + 1][0] - pts[i][0]
            return (2 * t ** 3 - 3 * t * t + 1) * pts[i][1] + (t ** 3 - 2 * t * t + t) * h * m(i) + (-2 * t ** 3 + 3 * t * t) * pts[i + 1][1] + (t ** 3 - t * t) * h * m(i + 1)


def greenhouse():
    # base curve (slightly below the shoulder surface) and roof rail curve share column meaning
    B = [(0, 1.150, .790), (.30, 1.128, .790), (.58, 1.035, .788), (.735, .850, .785), (.792, .600, .788), (.810, .250, .796),
         (.814, -.200, .808), (.808, -.650, .826), (.780, -1.080, .848), (.728, -1.480, .866), (.650, -1.830, .874), (.540, -2.060, .878), (.30, -2.165, .880), (0, -2.185, .880)]
    T = [(0, .170, 1.232), (.24, .160, 1.230), (.44, .110, 1.221), (.530, .015, 1.210), (.562, -.100, 1.212), (.580, -.250, 1.222),
         (.586, -.440, 1.228), (.580, -.640, 1.224), (.560, -.820, 1.208), (.528, -.970, 1.188), (.478, -1.075, 1.170), (.39, -1.130, 1.160), (.20, -1.160, 1.160), (0, -1.170, 1.161)]
    zc = lambda y: catm(y, [(.17, 1.236), (0., 1.256), (-.25, 1.270), (-.5, 1.270), (-.8, 1.250), (-1.17, 1.168)])
    net = [[] for _ in range(9)]
    for i in range(len(B)):
        b, t = Vector(B[i]), Vector(T[i])
        dn = Vector((b.x - t.x, b.y - t.y, 0)); dn = dn.normalized() if dn.length > 1e-6 else Vector((0, 1, 0))
        if i in (0, len(B) - 1): dn.x = 0
        bul = .030 if 3 < i < 10 else .018
        for k, f in enumerate((-.12, .10, .36, .64, .87)):
            p = b.lerp(t, f) + Vector((dn.x, dn.y, .6)) * bul * 4 * max(0, f) * (1 - max(0, f))
            net[k].append(p)
        inn = t.copy(); inn.x *= .90; inn.y = -.48 + (t.y + .48) * (.80 if t.y > -.2 else .92); inn.z += .024 if t.y > -.2 else .017
        net[5].append(t + Vector((0, 0, .004))); net[6].append(inn)
        for k, f in ((7, .5), (8, 0.)):
            y = inn.y * .9 - .048
            z = zc(y) if f == 0 else inn.z * .35 + zc(y) * .65
            net[k].append(Vector((inn.x * f, y, z)))
    return Patch(net, True)
