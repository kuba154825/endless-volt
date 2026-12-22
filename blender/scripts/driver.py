"""Driver's gloved hands and jacket sleeves for the cockpit view.

Hand frame (right hand, holding the rim at 3 o'clock): origin = centre of the rim tube, +X away from the
wheel hub, +Y away from the driver, +Z up along the rim. The left hand is the mirror image.
Sleeves run from the origin along -Y (towards the driver), one metre long is NOT assumed: see LEN.
"""
import sys, os; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import importlib, evlib; importlib.reload(evlib)
from evlib import *
from mathutils.bvhtree import BVHTree
from mathutils import noise
reset()
glove, tan = mat("glove", (.030, .030, .033), 0, .50), mat("glove_tan", (.250, .105, .042), 0, .52)
sleeve, band = mat("sleeve", (.050, .048, .046), 0, .88), mat("sleeve_band", (.020, .021, .024), 0, .70)
thread, metal = mat("thread", (.62, .40, .20), 0, .75), mat("satin_metal", (.62, .63, .65), 1, .30)


def capsules(chains):
    """Overlapping limbs, later fused by a voxel remesh."""
    bm = bmesh.new()
    for ch in chains:
        for (p, r), (q, s) in zip(ch, ch[1:]):
            p, q = Vector(p), Vector(q); d = q - p; M = d.to_track_quat("Z", "Y").to_matrix().to_4x4()
            bmesh.ops.create_cone(bm, cap_ends=True, segments=20, radius1=r, radius2=s, depth=d.length, matrix=Matrix.Translation((p + q) / 2) @ M)
        for p, r in ch: bmesh.ops.create_uvsphere(bm, u_segments=20, v_segments=12, radius=r, matrix=Matrix.Translation(p))
    me = bpy.data.meshes.new("raw"); bm.to_mesh(me); bm.free(); return link(bpy.data.objects.new("raw", me))


Z = (.0345, .0120, -.0108, -.0325); LENF = (1., 1.06, 1., .88); ch = []
for i, z in enumerate(Z):
    k = LENF[i]; t = 1.0 if i < 3 else .88; W = (.0500, -.078, z * .55 - .010)
    K = (.0400, .0150, z); P = (.0130 + .001 * i, .0355 * (.5 + .5 * k), z - .0015); D = (-.0190, .0285, z - .003); T = (-.0305 * (.6 + .4 * k), .0085, z - .003)
    ch.append([(W, .0165), ((.0475, -.030, z * .85 - .005), .0150 * t), (K, .0128 * t)])        # back of the hand
    ch.append([(K, .0126 * t), (P, .0112 * t), (D, .0102 * t), (T, .0092 * t)])               # finger round the rim
    ch.append([((.0445, .0165, z), .0118 * t), ((.0445, .0165, z), .0118 * t)] if False else [(K, .0134 * t), ((.0385, .0195, z), .0125 * t)])
ch.append([((.0480, -.074, .006), .0190), ((.0330, -.050, .0130), .0178), ((.0130, -.0385, .0290), .0138), ((-.0080, -.0305, .0490), .0118), ((-.0200, -.0235, .0660), .0104)])  # thumb across the rim
ch.append([((.0400, -.060, -.012), .0200), ((.0340, -.030, -.014), .0150), ((.0335, -.006, -.014), .0120)])     # heel of the palm
ch.append([((.0500, -.076, -.008), .0255), ((.0530, -.100, -.013), .0262), ((.0555, -.122, -.017), .0275)])      # wrist
h = capsules(ch)
r = h.modifiers.new("r", "REMESH"); r.mode = "VOXEL"; r.voxel_size = .0019; apply_mods(h)
s = h.modifiers.new("s", "SMOOTH"); s.factor = .5; s.iterations = 7; apply_mods(h)
# creases where leather bunches: finger joints, palm, wrist
for v in h.data.vertices:
    p = v.co; n = v.normal; a = 0.
    a += .0011 * noise.noise(p * 95) + .0006 * noise.noise(p * 230)
    if p.y > -.070: a += .0010 * math.sin((p.y * 1.0 + p.x * .7) * 330) * max(0, noise.noise(p * 38))
    else: a += .0016 * math.sin(p.y * 420 + 2.2 * noise.noise(p * 45))
    v.co = p + n * a
d = h.modifiers.new("d", "DECIMATE"); d.ratio = 5200 / tris(h); apply_mods(h); h.data.shade_smooth()
bm = bmesh.new(); bm.from_mesh(h.data)  # clean edges for the wrist strap
for y in (-.0885, -.1030): bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=(0, y, 0), plane_no=(0, 1, 0))
bm.to_mesh(h.data); bm.free(); h.data.shade_smooth()
h.name = "hand_R"; h.data.materials.append(glove); h.data.materials.append(tan)
for f in h.data.polygons:
    c = f.center
    if -.1030 < c.y < -.0885: f.material_index = 1  # wrist strap
bvh = BVHTree.FromObject(h, bpy.context.evaluated_depsgraph_get())
def on(p, lift=.0004):
    q = bvh.find_nearest(Vector(p)); return q[0] + q[1] * lift
parts = [h]
# three raised seams on the back, contrast stitching beside each
V, F = [], []
def stitch(pts):
    P = catmull(pts, 60); acc = 0; nx = .002
    for a, b in zip(P, P[1:]):
        L = (b - a).length
        while nx < acc + L:
            c = on(a.lerp(b, (nx - acc) / L), .0006); t = (b - a).normalized(); n = bvh.find_nearest(c)[1]; sd = t.cross(n).normalized(); k = len(V); V.extend([c - t * .0019, c - sd * .0006, c + n * .0007, c + sd * .0006, c + t * .0019]); F.extend([(k, k + 1, k + 2), (k, k + 2, k + 3), (k + 4, k + 2, k + 1), (k + 4, k + 3, k + 2)]); nx += .0056
        acc += L
for z in (.0235, .0008, -.0220):
    line = [on((.062, y, z * (.72 + .28 * (y + .07) / .075)), .0002) for y in [-.068 + i * .0105 for i in range(8)]]; parts.append(tube("seam", line, .0013, glove, 6, 22)); 
    for o in (-.0032, .0032): stitch([p + Vector((0, 0, o)) for p in line])
stitch([(.085, -.0872, z) for z in (-.040, -.02, 0, .02, .034)]); stitch([(.085, -.1042, z) for z in (-.044, -.02, 0, .02, .032)])
parts.append(obj_from("st", V, F, thread))
c = on((.09, -.0955, .012), .0004); n = bvh.find_nearest(c)[1]; sn = cyl("snap", .0052, .0022, (0, 0, 0), "Z", metal, 20, .0007); sn.data.transform(Matrix.Translation(c) @ n.to_track_quat("Z", "Y").to_matrix().to_4x4()); parts.append(sn)
hand = join(parts, "hand_R"); planar_uv(hand, 26.); left = mirror_x(hand, "hand_L")


def arm(name, L, r0, r1, cuff, seed):
    """Sleeve along -Y with folds that gather near the joint at each end."""
    n, seg = 44, 26; rows = []
    for i in range(n + 1):
        t = i / n; r = r0 + (r1 - r0) * t ** .8; row = []
        for j in range(seg):
            a = j / seg * 2 * math.pi; q = Vector((math.cos(a), math.sin(a), 0)); g = .35 + .65 * (abs(t - .5) * 2) ** 1.5
            f = .0030 * g * math.sin(t * L * 210 + 2.4 * noise.noise(Vector((q.x * 1.3, q.y * 1.3, t * 5 + seed)))) + .0045 * noise.noise(Vector((q.x * 1.6, q.y * 1.6, t * 9 + seed)))
            if cuff and t < .075: f = .0022 if t < .066 else .0002
            row.append(Vector((q.x * (r + f) * 1.05, -L * t, q.y * (r + f) * .95)))
        rows.append(row)
    o = grid_loft(name, rows, sleeve, closed_u=True, cap=True); recalc(o); o.data.materials.append(band)
    if cuff:
        for f in o.data.polygons:
            y = -f.center.y / L
            if y < .07 or .30 < y < .335 or .365 < y < .385: f.material_index = 1
    smooth_angle(o, 60); planar_uv(o, 14.); return o
fore = arm("arm_fore", .27, .0312, .0420, True, 1.); upper = arm("arm_upper", .30, .0435, .0560, False, 7.)
objs = [hand, left, fore, upper]; print({o.name: tris(o) for o in objs}); export(objs, "driver"); save("driver")
