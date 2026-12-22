"""Assemble the Halden R6 (same steps as car_build), bake AO, build LODs, render the quality gate and export GLBs."""
import sys, os; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import importlib, evlib, car_surface, car_parts, car_interior, r6_surface, r6_parts, r6_interior
for m in (evlib, car_surface, car_parts, car_interior, r6_surface, r6_parts, r6_interior): importlib.reload(m)
from r6_interior import *

reset(); world_light(1.1)
M = mats(); P = build_exterior(M)
tyre_m = mat("tyre", (.017, .017, .018), 0, .84, normal=bpy.data.images.load(os.path.join(TEX, "n_tyre.png"), check_existing=True), normal_strength=.9)
ty, wh, di, ca = build_wheel(M, tyre_m)
W, info = build_wipers(M, P)
S, N = build_interior(M, P)
top, body = P["skin_top"], P["skin_body"]

# windscreen: UV space = fitted plane, normalised by its extent
g = next(o for o in P["glass"] if o.name.startswith("windscreen"))
O, U_, V_ = info["O"], info["U"], info["V"]
uv = [((v.co - O).dot(U_), (v.co - O).dot(V_)) for v in g.data.vertices]
u0, u1 = min(a for a, _ in uv), max(a for a, _ in uv); v0, v1 = min(b for _, b in uv), max(b for _, b in uv)
lay = g.data.uv_layers.get("UVMap") or g.data.uv_layers.new(name="UVMap")
for l in g.data.loops: a, b = uv[l.vertex_index]; lay.data[l.index].uv = ((a - u0) / (u1 - u0), (b - v0) / (v1 - v0))
g.name = "windscreen"; org = O + U_ * u0 + V_ * v0
for k, v in {"org": org, "U": U_, "V": V_, "N": info["N"]}.items(): g[k] = [v.x, v.z, -v.y]  # glTF axes
g["size"] = [u1 - u0, v1 - v0]

big = sorted(((tris(o), o.name) for o in S), reverse=True)[:14]; print("largest interior parts", big)
def J(objs, name): return join([o for o in objs if o], name)
G = {}
G["body"] = J([P["body"], P["roof"], P["hood"], P["deck"]] + P["seals"] + P["extra"] + P["handles"], "body")
G["door_L"], G["door_R"], G["charge_port"] = P["door_L"], P["door_R"], P["charge_port"]
G["mirror_L"], G["mirror_R"], G["mirror_glass_L"], G["mirror_glass_R"] = (P[k] for k in ("mirror_L", "mirror_R", "mirror_glass_L", "mirror_glass_R"))
G["glass_side"] = J([o for o in P["glass"] if o is not g], "glass_side"); G["windscreen"] = g
G["lamp_lenses"] = J(P["lens_front"] + P["lens_rear"], "lamp_lenses")
for k, n in (("head", "light_head"), ("drl", "light_drl"), ("tail", "light_tail"), ("brake", "light_brake"), ("amber", "light_indicator"), ("reverse", "light_reverse")): G[n] = J(P[k], n)
G["interior"] = J(S, "interior")
G.update(N)
for w in W: G[w.name] = w
set_origin(G["door_L"], (-.855, .690, .5)); set_origin(G["door_R"], (.855, .690, .5)); set_origin(G["charge_port"], (.885, .910, .705))

# hubs: steering/suspension empties with a spinning child and a fixed caliper
hubs = []
for s, y, tag in ((-1, FRONT_AXLE, "FL"), (1, FRONT_AXLE, "FR"), (-1, REAR_AXLE, "RL"), (1, REAR_AXLE, "RR")):
    h = link(bpy.data.objects.new("hub_" + tag, None)); h.location = (s * (TRACK / 2 + (.012 if y > 0 else .030)), y, WHEEL_R)
    if s < 0: h.rotation_euler = (0, 0, math.pi)
    sp = link(bpy.data.objects.new("wheel_" + tag, None)); sp.parent = h
    for o, nm in ((ty, "tyre_"), (wh, "rim_"), (di, "disc_")): c = link(bpy.data.objects.new(nm + tag, o.data)); c.parent = sp
    c = link(bpy.data.objects.new("caliper_" + tag, ca.data)); c.parent = h
    c.rotation_euler = (math.pi * (0 if (s > 0) == (y > 0) else 1) + (.15 if s > 0 else -.15), 0, 0)  # calipers sit behind the axle line
    hubs += [h, sp] + list(sp.children) + [c]
bpy.context.view_layer.update()
for o in (ty, wh, di, ca): o.location = (6 + (ty, wh, di, ca).index(o), 0, 1)  # parked clear of the car for baking

# ---------------- AO atlas on a second UV channel
bake = [o for k, o in G.items() if not k.startswith(("glass", "windscreen", "lamp_l", "screen", "mirror_glass", "mirror_inner"))] + [ty, wh, di, ca]
for o in list(G.values()) + [ty, wh, di, ca]:
    if not o.data.uv_layers: planar_uv(o, 18.)
    lay = o.data.uv_layers.new(name="AO"); 
for o in bake: o.data.uv_layers.active = o.data.uv_layers["AO"]
select(bake)
bpy.ops.object.mode_set(mode="EDIT"); bpy.ops.mesh.select_all(action="SELECT")
bpy.ops.uv.smart_project(angle_limit=math.radians(60), island_margin=.0012, area_weight=.0, correct_aspect=True, scale_to_bounds=False)
bpy.ops.object.mode_set(mode="OBJECT")
ao = bpy.data.images.new("r6_ao", 2048, 2048); ao.colorspace_settings.name = "Non-Color"
used = {s.material for o in bake for s in o.material_slots if s.material}
for m in used:
    t = m.node_tree.nodes.new("ShaderNodeTexImage"); t.image = ao; t.name = "AO"; un = m.node_tree.nodes.new("ShaderNodeUVMap"); un.uv_map = "AO"; m.node_tree.links.new(un.outputs[0], t.inputs[0]); m.node_tree.nodes.active = t
hid = [o for o in bpy.data.objects if o not in bake]
for o in hid: o.hide_render = True
gpu(); sc = bpy.context.scene; sc.cycles.samples = 96; sc.world.light_settings.distance = .6
select(bake); bpy.ops.object.bake(type="AO", margin=4, use_clear=True)
for o in hid: o.hide_render = False
ao.filepath_raw = os.path.join(TEX, "r6_ao.png"); ao.file_format = "PNG"; ao.save(); ao.pack()

# occlusion goes through the exporter's settings group
grp = bpy.data.node_groups.new("glTF Material Output", "ShaderNodeTree"); grp.interface.new_socket("Occlusion", in_out="INPUT", socket_type="NodeSocketFloat"); grp.nodes.new("NodeGroupInput")
for m in used:
    n = m.node_tree.nodes.new("ShaderNodeGroup"); n.node_tree = grp
    sp = m.node_tree.nodes.new("ShaderNodeSeparateColor"); m.node_tree.links.new(m.node_tree.nodes["AO"].outputs[0], sp.inputs[0]); m.node_tree.links.new(sp.outputs[0], n.inputs[0])
for o in list(G.values()) + [ty, wh, di, ca]:
    o.data.uv_layers.active = o.data.uv_layers[0]; o.data.uv_layers[0].active_render = True
for o in (ty, wh, di, ca): o.hide_render = True; o.hide_set(True)

objs = list(G.values()) + hubs
if os.environ.get("R6_VIEWS", "0") == "1":
    for o in hid: o.hide_render = False
    s_ = bpy.data.lights.new("sun", "SUN"); s_.energy = 2.4; s_.angle = .2; so_ = link(bpy.data.objects.new("sun", s_)); so_.rotation_euler = (.7, .3, .4); gr = box("ground", (60, 60, .02), (0, 0, -.01), m=mat("floor_", (.10, .10, .11), 0, .35), bev=0)
    node(M["paint"], "BSDF_PRINCIPLED").inputs["Base Color"].default_value = (.115, .130, .140, 1)
    for k, (c, t, l) in {"cock": ((-.345, -.25, 1.00), (-.20, 1.0, .72), 19), "cabin": ((.30, -.55, 1.08), (-.12, .6, .62), 20), "r": ((0, -6.2, 1.75), (0, -.8, .62), 62), "f34": ((3.4, 5.0, 1.15), (0, .1, .52), 52)}.items(): render(os.path.join(RENDERS, "r6_" + k + ".png"), c, t, l, (960, 540), 24)
    for o in (so_, gr): bpy.data.objects.remove(o)
for o in objs:
    if o.type == "MESH": o.data.validate(clean_customdata=False)
total = sum(tris(o) for o in objs if o.type == "MESH")
print("LOD0 triangles", total, {k: tris(o) for k, o in G.items() if tris(o) > 1500}, "wheel set", tris(ty) + tris(wh) + tris(di) + tris(ca))
for m in bpy.data.materials:
    if m.name.startswith(("leather", "headliner", "carpet", "seatbelt", "cloth")):
        for l in [l for l in m.node_tree.links if l.to_socket.name == "Normal" and l.to_node.type == "BSDF_PRINCIPLED"]: m.node_tree.links.remove(l)
export(objs, "r6_lod0", export_extras=True)

# ---------------- LODs for traffic and distant cameras
def lod(name, body_t, wheel_t):
    keep = [k for k in G if k not in ("screen_driver", "screen_center", "gear_selector", "stalk_L", "stalk_R", "pedal_throttle", "pedal_brake")]
    b = J([dup(G[k]) for k in keep], name + "_body"); w = J([dup(ty), dup(wh)], name + "_wheel"); w.matrix_world = Matrix(); w.hide_set(False); w.hide_render = False
    for o, t in ((b, body_t), (w, wheel_t)):
        # interior details vanish first: split loose parts smaller than a few centimetres
        for _ in range(3):
            n = tris(o)
            if n <= t * 1.05: break
            d = o.modifiers.new("d", "DECIMATE"); d.ratio = t / n; d.use_collapse_triangulate = True; apply_mods(o)
        for l in list(o.data.uv_layers)[1:]: o.data.uv_layers.remove(l)
    # drop AO links for the light-weight versions by exporting without occlusion UVs
    print(name, tris(b), tris(w)); export([b, w], name)
    return b, w
save("r6")

