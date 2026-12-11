"""Package a TripoSR OBJ+texture atlas as one game-ready GLB."""
from pathlib import Path
import argparse

from PIL import Image
import trimesh
from trimesh.smoothing import filter_taubin
from trimesh.visual.material import PBRMaterial


parser = argparse.ArgumentParser()
parser.add_argument("--mesh", type=Path, required=True, help="TripoSR OBJ (some older runs name this file mesh.glb)")
parser.add_argument("--texture", type=Path, required=True)
parser.add_argument("--output", type=Path, required=True)
parser.add_argument("--flip-y", action="store_true", help="Mirror local Y to match the game's character facing convention")
parser.add_argument("--smooth-iterations", type=int, default=0)
args = parser.parse_args()

mesh = trimesh.load(args.mesh, file_type="obj", force="mesh")
if not isinstance(mesh.visual, trimesh.visual.TextureVisuals) or mesh.visual.uv is None:
    raise ValueError("Input mesh has no UV coordinates; cannot apply the baked texture atlas")
if args.flip_y:
    mesh.vertices[:, 1] *= -1
    mesh.fix_normals()
if args.smooth_iterations > 0:
    filter_taubin(mesh, lamb=0.32, nu=0.34, iterations=args.smooth_iterations)

texture = Image.open(args.texture).convert("RGBA")
mesh.visual.material = PBRMaterial(
    name="HeroPaintedSurface",
    baseColorTexture=texture,
    metallicFactor=0.04,
    roughnessFactor=0.82,
    doubleSided=True,
)
args.output.parent.mkdir(parents=True, exist_ok=True)
mesh.export(args.output, file_type="glb")
print(f"Wrote {args.output} ({len(mesh.vertices):,} vertices, {len(mesh.faces):,} faces)")
