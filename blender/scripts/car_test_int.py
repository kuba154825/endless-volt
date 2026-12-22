import sys, os; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import importlib, evlib, car_surface, car_parts, car_interior
for m in (evlib, car_surface, car_parts, car_interior): importlib.reload(m)
from car_interior import *
reset(); world_light(1.6)
M = mats(); P = build_exterior(M); W, info = build_wipers(M, P)
S, N = build_interior(M, P)
print("interior tris", sum(tris(o) for o in S) + sum(tris(o) for o in N.values()), "total", sum(tris(o) for o in bpy.data.objects if o.type == "MESH"), len(S))
s = bpy.data.lights.new("sun", "SUN"); s.energy = 3; s.angle = .1; so = link(bpy.data.objects.new("sun", s)); so.rotation_euler = (.5, .5, .3)
V = {"eye": ((-.37, -.24, 1.02), (-.25, 1.2, .80), 20), "dash": ((-.05, -.35, 1.05), (-.10, .6, .68), 24), "cabin": ((-.75, .95, 1.12), (.15, -.6, .55), 20), "f34": ((3.9, 5.3, 1.35), (0, .15, .52), 50)}
for k, (c, t, l) in V.items(): render(os.path.join(RENDERS, "int_" + k + ".png"), c, t, l, (1100, 620), 48)
save("car_int_wip")
