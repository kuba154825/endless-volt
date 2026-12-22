"""Pipeline proof: cube -> Cycles/EEVEE render -> GLB."""
import bpy, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from evlib import ROOT, reset
reset()
bpy.ops.mesh.primitive_cube_add(size=1, location=(0, 0, .5))
cube = bpy.context.object; cube.name = "proof_cube"
b = cube.modifiers.new("b", "BEVEL"); b.width = .06; b.segments = 4
m = bpy.data.materials.new("proof"); m.use_nodes = True
p = next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
p.inputs["Base Color"].default_value = (.05, .35, .9, 1); p.inputs["Metallic"].default_value = .6
p.inputs["Roughness"].default_value = .25
cube.data.materials.append(m)
bpy.ops.object.camera_add(location=(2.4, -2.4, 1.9), rotation=(1.13, 0, .785)); bpy.context.scene.camera = bpy.context.object
bpy.ops.object.light_add(type="AREA", location=(1, -3, 4), rotation=(.6, .2, 0)); bpy.context.object.data.energy = 400; bpy.context.object.data.size = 3
s = bpy.context.scene
s.world = bpy.data.worlds.new("w"); s.world.color = (.3, .3, .35)
s.render.engine = "CYCLES"; s.cycles.samples = 24
s.render.resolution_x = s.render.resolution_y = 400
s.render.filepath = os.path.join(ROOT, "blender/renders/proof_cube.png")
bpy.ops.render.render(write_still=True)
bpy.ops.object.select_all(action="DESELECT"); cube.select_set(True)
bpy.ops.export_scene.gltf(filepath=os.path.join(ROOT, "public/assets/proof_cube.glb"), use_selection=True, export_apply=True)
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(ROOT, "blender/proof_cube.blend"))
print("ok", bpy.app.version_string, bpy.app.background)
