import sys, os; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import importlib, evlib, car_surface, car_parts
for m in (evlib, car_surface, car_parts): importlib.reload(m)
from car_parts import *
reset(); world_light(1.)
M = mats(); P = build_exterior(M)
ty, wh, di, ca = build_wheel(M, M["rubber"])
for y in (FRONT_AXLE, REAR_AXLE):
    for s in (1, -1):
        for o in (ty, wh, di, ca):
            c = dup(o); c.data.transform(Matrix.Translation((s * TRACK / 2 + s * .008, y, WHEEL_R)) @ (Matrix() if s > 0 else Matrix.Rotation(math.pi, 4, "Z")))
for o in (ty, wh, di, ca): bpy.data.objects.remove(o)
W, info = build_wipers(M, P)
print("tris", {o.name: tris(o) for o in bpy.data.objects if o.type == "MESH" and tris(o) > 2500}, "total", sum(tris(o) for o in bpy.data.objects if o.type == "MESH"))
box("ground", (60, 60, .02), (0, 0, -.01), m=mat("floor_", (.30, .30, .31), 0, .5), bev=0)
s = bpy.data.lights.new("sun", "SUN"); s.energy = 2.5; s.angle = .2; so = link(bpy.data.objects.new("sun", s)); so.rotation_euler = (.7, .3, .4)
V = {"f34": ((3.9, 5.3, 1.35), (0, .15, .52), 50), "r34": ((-3.9, -5.3, 1.7), (0, -.2, .55), 50), "side": ((9.5, 0, .9), (0, 0, .60), 68), "front": ((.9, 6, .8), (0, 1, .5), 60)}
for k, (c, t, l) in V.items(): render(os.path.join(RENDERS, "ext_" + k + ".png"), c, t, l, (1100, 600), 32)
save("car_ext_wip")
