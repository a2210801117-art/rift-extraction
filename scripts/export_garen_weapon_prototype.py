import bpy
from pathlib import Path

WORKSPACE = Path(r'C:\Users\Administrator\WorkBuddy\2026-12-05-11-17-17')
source = WORKSPACE / 'public/assets/hero-prototypes/garen-style-selected-v4-painted.glb'
output = WORKSPACE / 'public/assets/hero-prototypes/garen-v4-warhammer-prototype.glb'

bpy.ops.object.select_all(action='SELECT')
bpy.ops.object.delete(use_global=False)
bpy.ops.import_scene.gltf(filepath=str(source))
mesh = next(obj for obj in bpy.context.scene.objects if obj.type == 'MESH')
bpy.context.view_layer.objects.active = mesh
mesh.select_set(True)
bpy.ops.object.mode_set(mode='EDIT')
bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.mesh.separate(type='LOOSE')
bpy.ops.object.mode_set(mode='OBJECT')

parts = [obj for obj in bpy.context.scene.objects if obj.type == 'MESH']
weapon_candidates = [
    obj for obj in parts
    if len(obj.data.vertices) > 1000
    and max(obj.dimensions) > 0.8
    and sorted(obj.dimensions)[1] < 0.24
]
if not weapon_candidates:
    raise RuntimeError('Could not identify the long weapon component in the selected Garen sculpt.')
weapon = max(weapon_candidates, key=lambda obj: len(obj.data.vertices))

for obj in list(bpy.context.scene.objects):
    if obj != weapon:
        bpy.data.objects.remove(obj, do_unlink=True)
weapon.name = 'Garen_V4_Warhammer'
for polygon in weapon.data.polygons:
    polygon.use_smooth = True

bpy.ops.object.select_all(action='DESELECT')
weapon.select_set(True)
bpy.context.view_layer.objects.active = weapon
bpy.ops.export_scene.gltf(
    filepath=str(output), export_format='GLB', use_selection=True, export_apply=True,
    export_yup=True, export_texcoords=True, export_normals=True,
    export_materials='EXPORT', export_animations=False,
)
print('EXPORTED_WEAPON', output, 'verts', len(weapon.data.vertices), 'bytes', output.stat().st_size)
