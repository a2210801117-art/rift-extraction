"""Inspect body GLBs and Babylon animation-rig GLBs in Blender's imported space."""
import bpy
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
ASSETS = ROOT / "public" / "assets"
PAIRS = [
    ("garen", ASSETS / "hero-prototypes" / "garen-style-selected-v4-body-painted.glb", ASSETS / "kaykit-adventurers" / "Knight-web.glb"),
    ("teemo", ASSETS / "hero-prototypes" / "teemo-style-v5-painted.glb", ASSETS / "kaykit-adventurers" / "Rogue-web.glb"),
    ("ahri", ASSETS / "hero-prototypes" / "ahri-style-v2-painted.glb", ASSETS / "kaykit-adventurers" / "Mage-web.glb"),
]


def object_bounds(objects):
    corners = [obj.matrix_world @ Vector(corner) for obj in objects for corner in obj.bound_box]
    if not corners:
        return None
    return {
        "min": [min(point[i] for point in corners) for i in range(3)],
        "max": [max(point[i] for point in corners) for i in range(3)],
    }


from mathutils import Vector

bpy.ops.wm.read_factory_settings(use_empty=True)
for hero, body_path, rig_path in PAIRS:
    record = {"hero": hero, "body": str(body_path), "rig": str(rig_path)}
    for role, path in (("body", body_path), ("rig", rig_path)):
        bpy.ops.wm.read_factory_settings(use_empty=True)
        bpy.ops.import_scene.gltf(filepath=str(path))
        bpy.context.view_layer.update()
        meshes = [obj for obj in bpy.context.scene.objects if obj.type == "MESH"]
        armatures = [obj for obj in bpy.context.scene.objects if obj.type == "ARMATURE"]
        record[role] = {
            "objects": [
                {"name": obj.name, "type": obj.type, "vertices": len(obj.data.vertices) if obj.type == "MESH" else None,
                 "location": list(obj.location), "rotation": list(obj.rotation_euler), "scale": list(obj.scale)}
                for obj in bpy.context.scene.objects if obj.type in {"MESH", "ARMATURE"}
            ],
            "bounds": object_bounds(meshes),
            "bones": [
                {"name": bone.name, "head": list(armature.matrix_world @ bone.head_local),
                 "tail": list(armature.matrix_world @ bone.tail_local)}
                for armature in armatures for bone in armature.data.bones
                if bone.name.lower().replace(".", "") in {"hips", "spine", "chest", "neck", "head", "upperarml", "upperarmr", "upperlegl", "upperlegr"}
            ],
            "actions": [action.name for action in bpy.data.actions],
        }
    print("HERO_RIG_INSPECT " + json.dumps(record, ensure_ascii=False))
