"""Shared helpers for all Endless Volt asset scripts (Blender 5.x)."""
import bpy, bmesh, math, os, sys, random
from mathutils import Vector, Matrix, Euler, Quaternion

ROOT = os.environ.get("EV_ROOT") or os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
OUT = os.path.join(ROOT, ".tmp", "raw")
RENDERS = os.path.join(ROOT, "blender", "renders")
TEX = os.path.join(ROOT, "blender", "textures")
for d in (OUT, RENDERS, TEX):
    os.makedirs(d, exist_ok=True)


def reset():
    """Empty the file without read_factory_settings (that would unload the MCP add-on)."""
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o, do_unlink=True)
    for coll in (bpy.data.meshes, bpy.data.materials, bpy.data.images, bpy.data.curves,
                 bpy.data.lights, bpy.data.cameras, bpy.data.node_groups, bpy.data.worlds):
        for d in list(coll):
            coll.remove(d)
    for c in list(bpy.data.collections):
        bpy.data.collections.remove(c)


def node(mat, kind):
    return next(n for n in mat.node_tree.nodes if n.type == kind)


def mat(name, color=(.8, .8, .8), metal=0., rough=.5, emit=None, strength=1., coat=0., alpha=1.,
        normal=None, normal_strength=1., image=None, trans=0., clip=False, double=False):
    m = bpy.data.materials.get(name)
    if m:
        return m
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    m.use_backface_culling = not double
    nt = m.node_tree
    p = node(m, "BSDF_PRINCIPLED")
    c = tuple(color) + (1.,) if len(color) == 3 else color
    p.inputs["Base Color"].default_value = c
    p.inputs["Metallic"].default_value = metal
    p.inputs["Roughness"].default_value = rough
    p.inputs["Coat Weight"].default_value = coat
    p.inputs["Coat Roughness"].default_value = .03
    p.inputs["Alpha"].default_value = alpha
    p.inputs["Transmission Weight"].default_value = trans
    m.diffuse_color = c
    if emit:
        p.inputs["Emission Color"].default_value = tuple(emit) + (1.,)
        p.inputs["Emission Strength"].default_value = strength
    if image:
        t = nt.nodes.new("ShaderNodeTexImage"); t.image = image
        nt.links.new(t.outputs["Color"], p.inputs["Base Color"])
        if clip:
            nt.links.new(t.outputs["Alpha"], p.inputs["Alpha"])
    if normal:
        t = nt.nodes.new("ShaderNodeTexImage"); t.image = normal
        normal.colorspace_settings.name = "Non-Color"
        nm = nt.nodes.new("ShaderNodeNormalMap"); nm.inputs["Strength"].default_value = normal_strength
        nt.links.new(t.outputs["Color"], nm.inputs["Color"])
        nt.links.new(nm.outputs["Normal"], p.inputs["Normal"])
    return m


def link(o, coll=None):
    (coll or bpy.context.scene.collection).objects.link(o)
    return o


def obj_from(name, verts, faces, material=None, smooth=True, uvs=None):
    me = bpy.data.meshes.new(name)
    me.from_pydata([tuple(v) for v in verts], [], faces)
    me.validate()
    o = link(bpy.data.objects.new(name, me))
    if material:
        me.materials.append(material)
    if smooth:
        me.shade_smooth()
    if uvs:
        lay = me.uv_layers.new(name="UVMap")
        for l in me.loops:
            lay.data[l.index].uv = uvs[l.vertex_index]
    return o


def select(objs, active=None):
    bpy.ops.object.select_all(action="DESELECT")
    objs = objs if isinstance(objs, (list, tuple)) else [objs]
    for o in objs:
        o.hide_set(False); o.select_set(True)
    bpy.context.view_layer.objects.active = active or objs[0]


def apply_mods(o):
    dg = bpy.context.evaluated_depsgraph_get()
    dg.update()
    me = bpy.data.meshes.new_from_object(o.evaluated_get(dg), preserve_all_data_layers=True, depsgraph=dg)
    old = o.data
    o.modifiers.clear()
    o.data = me
    me.name = o.name
    if old.users == 0:
        bpy.data.meshes.remove(old)
    return o


def apply_xform(o, keep_origin=False):
    if keep_origin:
        t = Matrix.Translation(o.matrix_world.translation)
        o.data.transform(t.inverted() @ o.matrix_world); o.matrix_world = t
    else:
        o.data.transform(o.matrix_world); o.matrix_world = Matrix()
    return o


def set_origin(o, p):
    """Move the pivot without moving geometry (rotation is kept identity)."""
    p = Vector(p)
    apply_xform(o)
    o.data.transform(Matrix.Translation(-p))
    o.location = p
    bpy.context.view_layer.update()
    return o


def join(objs, name):
    objs = [o for o in objs if o]
    bpy.context.view_layer.update()
    for o in objs:
        if o.modifiers:
            apply_mods(o)
        if o.data.users > 1:
            o.data = o.data.copy()
        apply_xform(o)
    if len(objs) > 1:
        select(objs)
        bpy.ops.object.join()
    o = objs[0]
    o.name = name; o.data.name = name
    return o


def smooth_angle(o, deg=35):
    select(o)
    bpy.ops.object.shade_smooth_by_angle(angle=math.radians(deg))
    return o


def bevel(o, w, seg=2, angle=35, apply=True):
    b = o.modifiers.new("bev", "BEVEL")
    b.width = w; b.segments = seg; b.limit_method = "ANGLE"; b.angle_limit = math.radians(angle)
    b.harden_normals = False
    n = o.modifiers.new("wn", "WEIGHTED_NORMAL"); n.keep_sharp = True; n.weight = 80
    if apply:
        apply_mods(o)
    return o


def box(name, size, loc=(0, 0, 0), rot=(0, 0, 0), m=None, bev=.004, seg=2):
    sx, sy, sz = (s / 2 for s in size)
    v = [(x, y, z) for x in (-sx, sx) for y in (-sy, sy) for z in (-sz, sz)]
    f = [(0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)]
    o = obj_from(name, v, f, m)
    if bev:
        bevel(o, min(bev, min(size) * .49), seg)
    o.data.transform(Matrix.LocRotScale(Vector(loc), Euler(rot), None))
    return o


def cyl(name, r, depth, loc=(0, 0, 0), axis="Z", m=None, seg=32, bev=0., r2=None, bseg=2):
    me = bpy.data.meshes.new(name); bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=seg, radius1=r, radius2=r if r2 is None else r2, depth=depth)
    bm.to_mesh(me); bm.free()
    o = link(bpy.data.objects.new(name, me))
    if m: me.materials.append(m)
    me.shade_smooth()
    if bev: bevel(o, bev, bseg)
    else: smooth_angle(o)
    R = {"Z": Matrix(), "X": Matrix.Rotation(math.pi / 2, 4, "Y"), "Y": Matrix.Rotation(math.pi / 2, 4, "X")}[axis]
    o.data.transform(Matrix.Translation(loc) @ R)
    return o


def sphere(name, r, loc=(0, 0, 0), m=None, seg=16, rings=10, scale=(1, 1, 1)):
    me = bpy.data.meshes.new(name); bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=seg, v_segments=rings, radius=r)
    bm.to_mesh(me); bm.free()
    o = link(bpy.data.objects.new(name, me))
    if m: me.materials.append(m)
    me.shade_smooth()
    me.transform(Matrix.LocRotScale(Vector(loc), None, Vector(scale)))
    return o


def lathe(name, profile, m=None, seg=64, axis="X", closed=False, uv_rep=(1, 1)):
    """profile: [(axial, radius)] revolved around `axis`."""
    n = len(profile); v = []; uv = []
    for i in range(seg + 1):
        a = 2 * math.pi * i / seg
        for j, (x, r) in enumerate(profile):
            c, s = math.cos(a) * r, math.sin(a) * r
            v.append({"X": (x, c, s), "Y": (s, x, c), "Z": (c, s, x)}[axis])
            uv.append((i / seg * uv_rep[0], j / max(1, n - 1) * uv_rep[1]))
    f = []
    for i in range(seg):
        for j in range(n if closed else n - 1):
            a, b = i * n + j, i * n + (j + 1) % n
            c, d = (i + 1) * n + (j + 1) % n, (i + 1) * n + j
            f.append((a, b, c, d))
    o = obj_from(name, v, f, m, uvs=uv)
    bm = bmesh.new(); bm.from_mesh(o.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(o.data); bm.free()
    smooth_angle(o, 40)
    return o


def catmull(pts, n, closed=False):
    """Centripetal-ish Catmull-Rom resample to n points."""
    P = [Vector(p) for p in pts]
    out = []; k = len(P); segs = k if closed else k - 1
    for i in range(n):
        t = i / (n if closed else n - 1) * segs
        s = min(int(t), segs - 1); u = t - s
        g = (lambda j: P[j % k]) if closed else (lambda j: P[max(0, min(k - 1, j))])
        a, b, c, d = g(s - 1), g(s), g(s + 1), g(s + 2)
        out.append(.5 * ((2 * b) + (c - a) * u + (2 * a - 5 * b + 4 * c - d) * u * u + (3 * b - a - 3 * c + d) * u ** 3))
    return out


def tube(name, pts, r, m=None, seg=8, n=None, closed=False, flat=1., cap=True, up=(0, 0, 1)):
    """Sweep an ellipse (r, r*flat) along a smooth path. r may be a list."""
    P = catmull(pts, n, closed) if n else [Vector(p) for p in pts]
    k = len(P); V = []; F = []; uv = []; L = 0; up = Vector(up)
    for i, p in enumerate(P):
        a = P[(i - 1) % k] if (closed or i) else P[0]
        b = P[(i + 1) % k] if (closed or i < k - 1) else P[-1]
        t = (b - a).normalized()
        side = t.cross(up)
        side = side.normalized() if side.length > 1e-4 else t.orthogonal().normalized()
        nn = side.cross(t).normalized()
        R = r[min(len(r) - 1, round(i / (k - 1) * (len(r) - 1)))] if isinstance(r, (list, tuple)) else r
        if i: L += (p - P[i - 1]).length
        for j in range(seg):
            a_ = 2 * math.pi * j / seg
            V.append(p + side * math.cos(a_) * R + nn * math.sin(a_) * R * flat)
            uv.append((j / seg, L))
    for i in range(k if closed else k - 1):
        for j in range(seg):
            a, b = i * seg + j, i * seg + (j + 1) % seg
            c, d = ((i + 1) % k) * seg + (j + 1) % seg, ((i + 1) % k) * seg + j
            F.append((a, b, c, d))
    if cap and not closed:
        F.append(tuple(range(seg))[::-1]); F.append(tuple((k - 1) * seg + j for j in range(seg)))
    o = obj_from(name, V, F, m, uvs=uv)
    recalc(o); smooth_angle(o, 50)
    return o


def recalc(o):
    bm = bmesh.new(); bm.from_mesh(o.data)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(o.data); bm.free()
    return o


def grid_loft(name, rows, m=None, closed_u=False, cap=False, flip=False, subd=0, crease=None):
    """rows: list of equal-length point lists."""
    n = len(rows[0]); V = [p for r in rows for p in r]; F = []
    for i in range(len(rows) - 1):
        for j in range(n if closed_u else n - 1):
            q = (i * n + j, i * n + (j + 1) % n, (i + 1) * n + (j + 1) % n, (i + 1) * n + j)
            F.append(q[::-1] if flip else q)
    if cap:
        F.append(tuple(range(n))[::-1] if not flip else tuple(range(n)))
        k = (len(rows) - 1) * n
        F.append(tuple(k + j for j in range(n)) if not flip else tuple(k + j for j in range(n))[::-1])
    uv = [(j / max(1, n - 1), i / max(1, len(rows) - 1)) for i in range(len(rows)) for j in range(n)]
    o = obj_from(name, V, F, m, uvs=uv)
    if subd:
        s = o.modifiers.new("s", "SUBSURF"); s.levels = s.render_levels = subd
        apply_mods(o); o.data.shade_smooth()
    return o


def mirror_x(o, name=None):
    c = o.copy(); c.data = o.data.copy(); link(c)
    c.data.transform(o.matrix_world); c.matrix_world = Matrix()
    c.data.transform(Matrix.Scale(-1, 4, (1, 0, 0))); c.data.flip_normals()
    c.name = name or o.name + "_m"; c.data.name = c.name
    if o.location.length:
        l = o.location.copy(); l.x = -l.x
        set_origin(c, l)
    return c


def boolean(o, cutter, op="DIFFERENCE", solver=None, remove=True):
    b = o.modifiers.new("bool", "BOOLEAN"); b.operation = op; b.object = cutter
    ids = [i.identifier for i in b.bl_rna.properties["solver"].enum_items]
    b.solver = solver if solver in ids else ("MANIFOLD" if "MANIFOLD" in ids else "EXACT")
    bpy.context.view_layer.update()
    apply_mods(o)
    if remove:
        bpy.data.objects.remove(cutter, do_unlink=True)
    return o


def planar_uv(o, scale=1., name="UVMap"):
    """Box-projected UVs in metres so tileable normal maps have a real-world size."""
    me = o.data
    lay = me.uv_layers.get(name) or me.uv_layers.new(name=name)
    me.uv_layers.active = lay
    M = o.matrix_world
    for p in me.polygons:
        n = p.normal; ax = max(range(3), key=lambda i: abs(n[i]))
        for li in p.loop_indices:
            c = M @ me.vertices[me.loops[li].vertex_index].co
            lay.data[li].uv = ((c.y, c.z), (c.x, c.z), (c.x, c.y))[ax][0] * scale, ((c.y, c.z), (c.x, c.z), (c.x, c.y))[ax][1] * scale
    return o


def tris(o):
    o.data.calc_loop_triangles()
    return len(o.data.loop_triangles)


def world_light(strength=1., gradient=True):
    w = bpy.data.worlds.new("w"); bpy.context.scene.world = w; w.use_nodes = True
    nt = w.node_tree; bg = next(n for n in nt.nodes if n.type == "BACKGROUND")
    bg.inputs["Strength"].default_value = strength
    if gradient:
        tc = nt.nodes.new("ShaderNodeTexCoord"); sp = nt.nodes.new("ShaderNodeSeparateXYZ")
        r = nt.nodes.new("ShaderNodeValToRGB")
        e = r.color_ramp.elements
        e[0].position = .0; e[0].color = (.05, .05, .055, 1); e[1].position = 1; e[1].color = (.35, .5, .8, 1)
        a = e.new(.49); a.color = (.12, .12, .12, 1); b = e.new(.51); b.color = (.95, .95, 1, 1)
        mp = nt.nodes.new("ShaderNodeMapRange"); mp.inputs[1].default_value = -1
        nt.links.new(tc.outputs["Generated"], sp.inputs[0]); nt.links.new(sp.outputs["Z"], mp.inputs[0])
        nt.links.new(mp.outputs[0], r.inputs[0]); nt.links.new(r.outputs[0], bg.inputs["Color"])
    else:
        bg.inputs["Color"].default_value = (.8, .85, .9, 1)


def gpu():
    s = bpy.context.scene
    s.render.engine = "CYCLES"
    try:
        pr = bpy.context.preferences.addons["cycles"].preferences
        for t in ("OPTIX", "CUDA"):
            try:
                pr.compute_device_type = t; pr.get_devices()
                for d in pr.devices: d.use = d.type == t
                if any(d.use for d in pr.devices): break
            except Exception: pass
        s.cycles.device = "GPU"
    except Exception as e:
        print("gpu unavailable", e)


def render(path, cam, target, lens=40, res=(1100, 620), samples=48, ortho=None, transparent=False):
    s = bpy.context.scene; gpu()
    c = bpy.data.objects.get("_cam")
    if not c:
        c = link(bpy.data.objects.new("_cam", bpy.data.cameras.new("_cam")))
    c.location = cam
    c.rotation_euler = (Vector(target) - Vector(cam)).to_track_quat("-Z", "Y").to_euler()
    c.data.lens = lens; c.data.clip_start = .01
    c.data.type = "ORTHO" if ortho else "PERSP"
    if ortho: c.data.ortho_scale = ortho
    s.camera = c; s.cycles.samples = samples; s.cycles.use_denoising = not transparent
    s.render.film_transparent = transparent
    s.render.resolution_x, s.render.resolution_y = res; s.render.resolution_percentage = 100
    s.render.image_settings.file_format = "PNG"
    s.render.image_settings.color_mode = "RGBA" if transparent else "RGB"
    s.render.filepath = path
    bpy.ops.render.render(write_still=True)


def export(objs, name, **kw):
    select(objs)
    p = os.path.join(OUT, name + ".glb")
    bpy.ops.export_scene.gltf(filepath=p, use_selection=True, export_apply=True, export_yup=True,
                              export_vertex_color="ACTIVE", export_image_format="AUTO", **kw)
    print(name, "KB", os.path.getsize(p) // 1024, "tris", sum(tris(o) for o in objs if o.type == "MESH"))


def save(name):
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(ROOT, "blender", name + ".blend"), compress=True)
