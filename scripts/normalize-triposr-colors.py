"""Normalize TripoSR's vertex colors for glTF and preserve its 3D color field."""
from pathlib import Path
import argparse

import numpy as np
import trimesh
from scipy.sparse import coo_matrix
from trimesh.smoothing import filter_taubin


parser = argparse.ArgumentParser()
parser.add_argument("--source", type=Path, required=True)
parser.add_argument("--output", type=Path, required=True)
parser.add_argument("--flip-y", action="store_true", help="Match the game's hero facing convention")
parser.add_argument("--smooth-iterations", type=int, default=8)
parser.add_argument("--color-smooth-iterations", type=int, default=3)
parser.add_argument("--color-smooth-strength", type=float, default=0.18)
args = parser.parse_args()

mesh = trimesh.load(args.source, force="mesh")
colors = np.asarray(mesh.visual.vertex_colors).copy()
if colors.ndim != 2 or len(colors) != len(mesh.vertices):
    raise ValueError("The source mesh has no per-vertex color field")

if args.flip_y:
    mesh.vertices[:, 1] *= -1
    mesh.fix_normals()
if args.smooth_iterations > 0:
    filter_taubin(mesh, lamb=0.32, nu=0.34, iterations=args.smooth_iterations)

# TripoSR exports its neural RGB samples as display-space bytes. glTF COLOR_0
# is linear-light data; convert once before the engine applies its lighting.
srgb = colors[:, :3].astype(np.float32) / 255.0
linear = np.where(srgb <= 0.04045, srgb / 12.92, ((srgb + 0.055) / 1.055) ** 2.4)
colors[:, :3] = np.round(np.clip(linear, 0.0, 1.0) * 255).astype(np.uint8)

if args.color_smooth_iterations > 0 and args.color_smooth_strength > 0:
    edges = mesh.edges_unique
    n = len(mesh.vertices)
    rows = np.concatenate((edges[:, 0], edges[:, 1]))
    cols = np.concatenate((edges[:, 1], edges[:, 0]))
    adjacency = coo_matrix((np.ones(len(rows), dtype=np.float32), (rows, cols)), shape=(n, n)).tocsr()
    degree = np.asarray(adjacency.sum(axis=1)).reshape(-1, 1)
    degree[degree == 0] = 1
    linear_rgb = colors[:, :3].astype(np.float32)
    for _ in range(args.color_smooth_iterations):
        neighbor_mean = adjacency @ linear_rgb / degree
        linear_rgb = linear_rgb * (1.0 - args.color_smooth_strength) + neighbor_mean * args.color_smooth_strength
    colors[:, :3] = np.round(np.clip(linear_rgb, 0.0, 255.0)).astype(np.uint8)

mesh.visual = trimesh.visual.ColorVisuals(mesh=mesh, vertex_colors=colors)
args.output.parent.mkdir(parents=True, exist_ok=True)
mesh.export(args.output)
print(f"Wrote {args.output} ({len(mesh.vertices):,} vertices, {args.output.stat().st_size:,} bytes)")
