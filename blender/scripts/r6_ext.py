import sys, os; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import importlib, evlib, car_surface, car_parts, r6_surface, r6_parts
for m in (evlib, car_surface, car_parts, r6_surface, r6_parts): importlib.reload(m)
from r6_parts import *
reset(); world_light(1.)
M = mats(); node(M["paint"], "BSDF_PRINCIPLED").inputs["Base Color"].default_value = (.115, .130, .140, 1); P = build_exterior(M); ty, wh, di, ca = build_wheel(M, M["rubber"])
for y in (FRONT_AXLE, REAR_AXLE):
    for s in (1, -1):
        for o in (ty, wh, di, ca): c = dup(o); c.data.transform(Matrix.Translation((s * (TRACK / 2 + (.012 if y > 0 else .030)), y, WHEEL_R)) @ (Matrix() if s > 0 else Matrix.Rotation(math.pi, 4, "Z")))
for o in (ty, wh, di, ca): bpy.data.objects.remove(o)
print("tris", sum(tris(o) for o in bpy.data.objects if o.type == "MESH")); box("ground", (60, 60, .02), (0, 0, -.01), m=mat("floor_", (.10, .10, .11), 0, .35), bev=0)
s = bpy.data.lights.new("sun", "SUN"); s.energy = 2.2; s.angle = .2; so = link(bpy.data.objects.new("sun", s)); so.rotation_euler = (.7, .3, .4)
for k, (c, t, l) in {"r": ((0, -6.2, 1.75), (0, -.8, .62), 62), "r34": ((-3.0, -5.2, 1.35), (0, -.3, .56), 52), "f34": ((3.4, 5.0, 1.15), (0, .1, .52), 52), "side": ((9, 0, .85), (0, -.05, .60), 74)}.items(): render(os.path.join(RENDERS, "r6_" + k + ".png"), c, t, l, (960, 540), 20)
