"""Offline source-mesh smoothing experiment for KayKit skinned heroes.

Usage: blender --background --python scripts/build-hero-surface-prototype.py -- SOURCE.glb OUTPUT.glb
The prototype subdivides only the main body surfaces, preserving the source rig,
materials, sockets and action set. It is intentionally exported to a prototype
folder; promote it only after checking gameplay deformations and visual quality.
"""
import bpy, sys, os
args=sys.argv[sys.argv.index('--')+1:]
if len(args)<2: raise SystemExit('expected source and output GLB paths')
source,output=args[:2]
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=source)
# Keep armor and fabric visibly crisp; subdivide the head and body panels that
# currently expose the strongest hard polygon seams in close-up.
smooth_names={'Knight_Head','Knight_Body','Knight_ArmLeft','Knight_ArmRight','Knight_LegLeft','Knight_LegRight'}
for obj in bpy.context.scene.objects:
 if obj.type!='MESH' or obj.name not in smooth_names: continue
 modifier=obj.modifiers.new('Hero surface refinement','SUBSURF')
 modifier.subdivision_type='CATMULL_CLARK'
 modifier.levels=2
 modifier.render_levels=2
 # Refine the rest-pose surface before skinning so the action remains intact.
 obj.modifiers.move(obj.modifiers.find(modifier.name),0)
 bpy.context.view_layer.objects.active=obj
 obj.select_set(True)
 bpy.ops.object.modifier_apply(modifier=modifier.name)
 obj.select_set(False)
 for polygon in obj.data.polygons: polygon.use_smooth=True
 os.makedirs(os.path.dirname(output),exist_ok=True)
bpy.ops.export_scene.gltf(filepath=output,export_format='GLB',export_apply=True,
 export_animations=True,export_animation_mode='ACTIONS',export_anim_single_armature=True,
 export_skins=True,export_texcoords=True,export_normals=True,export_materials='EXPORT',
 export_cameras=False,export_lights=False,export_yup=True,export_draco_mesh_compression_enable=False)
print('SURFACE_PROTOTYPE',output,'actions',len(bpy.data.actions),'meshes',sum(o.type=='MESH' for o in bpy.context.scene.objects))
