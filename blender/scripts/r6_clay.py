import sys, os; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import importlib, evlib, car_surface, r6_surface
for m in (evlib, car_surface, r6_surface): importlib.reload(m)
from r6_surface import *
reset(); world_light(1.)
paint = mat("paint", (.16, .19, .20), .6, .25, coat=1.); gl = mat("g", (.01, .012, .014), 0, .04); rub = mat("rub", (.02, .02, .02), 0, .7); fl = mat("floor", (.35, .35, .36), 0, .5)
lb = lower_body().mesh("body", 8, 5, paint, cap=True); gh = greenhouse().mesh("gh", 8, 8, gl, cap=True)
for y in (FRONT_AXLE, REAR_AXLE):
    for s in (-1, 1):
        c = cyl("cut", .385, .56, (s * .78, y, .345), "X", seg=64); boolean(lb, c)
        cyl("w", WHEEL_R, .245, (s * .805, y, WHEEL_R), "X", rub, 48, .02); cyl("r", .25, .25, (s * .81, y, WHEEL_R), "X", mat("rim", (.6, .6, .62), 1, .3), 40, .01)
box("floor", (60, 60, .02), (0, 0, -.01), m=fl, bev=0)
s = bpy.data.lights.new("sun", "SUN"); s.energy = 2.5; s.angle = .2; so = link(bpy.data.objects.new("sun", s)); so.rotation_euler = (.7, .3, .4)
V = {"f34": ((4.0, 5.2, 1.3), (0, .1, .55), 50), "r34": ((-2.6, -6.2, 1.55), (0, -.1, .6), 50), "side": ((9.5, 0, .9), (0, 0, .62), 70), "top": ((0.01, 0, 12), (0, 0, 0), 70)}
for k, (c, t, l) in V.items(): render(os.path.join(RENDERS, "r6clay_" + k + ".png"), c, t, l, (800, 430), 12)
