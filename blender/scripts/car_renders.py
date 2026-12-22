"""Quality-gate renders of blender/car.blend (run after car_build)."""
import sys, os; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from evlib import *
for o in bpy.data.objects:
    if o.name.startswith("car_lod") or o.name in ("tyre", "wheel", "brake_disc", "caliper"): o.hide_render = True
R = {"front34": ((3.9, 5.3, 1.35), (0, .15, .52), 50), "rear34": ((-3.9, -5.3, 1.7), (0, -.2, .55), 50), "side": ((9.5, 0, .9), (0, 0, .60), 68), "top": ((.01, 0, 11), (0, 0, 0), 68),
     "eye": ((-.37, -.27, 1.03), (-.27, 1.2, .83), 19), "dash": ((-.02, -.18, .98), (-.12, .6, .70), 23)}
fl = box("ground", (60, 60, .02), (0, 0, -.01), m=mat("floor_", (.20, .20, .21), 0, .45), bev=0)
sl = bpy.data.lights.new("sun", "SUN"); sl.energy = 2.8; sl.angle = .15; so = link(bpy.data.objects.new("sun", sl)); so.rotation_euler = (.75, .35, .4)
for k, (c, t, l) in R.items(): render(os.path.join(RENDERS, "car_" + k + ".png"), c, t, l, (1200, 660), 32)
bpy.data.objects.remove(fl)
