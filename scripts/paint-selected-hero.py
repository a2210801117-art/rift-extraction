"""Bake the selected concept's painted palette onto its single-image 3D mesh.

Run with the TripoSR environment's Python, which supplies trimesh, scipy and Pillow.
The generated mesh stays static and unrigged; this is an offline asset step.
"""
from pathlib import Path
import argparse

import numpy as np
from PIL import Image, ImageFilter
from scipy import ndimage
from scipy.sparse import coo_matrix
import trimesh
from trimesh.smoothing import filter_taubin

ROOT = Path(__file__).resolve().parents[1]
parser = argparse.ArgumentParser()
parser.add_argument("--source", type=Path, default=ROOT / "public/assets/hero-prototypes/garen-style-selected-v2.glb")
parser.add_argument("--reference", type=Path, default=ROOT / "shots/art-direction/hero-style-selected-v2.png")
parser.add_argument("--back-reference", type=Path, help="Optional matching rear-view image for backside vertex colors")
parser.add_argument("--output", type=Path, default=ROOT / "public/assets/hero-prototypes/garen-style-selected-v2-painted.glb")
parser.add_argument("--smooth-iterations", type=int, default=10)
parser.add_argument("--smooth-lambda", type=float, default=0.32)
parser.add_argument("--smooth-nu", type=float, default=0.34)
parser.add_argument("--keep-orientation", action="store_true", help="Recolor an already oriented GLB without mirroring its geometry again")
parser.add_argument("--color-smooth-iterations", type=int, default=2)
parser.add_argument("--color-smooth-strength", type=float, default=0.22)
parser.add_argument("--color-median-size", type=int, default=5, help="Odd pixel window for edge-preserving median denoise; 1 disables")
parser.add_argument("--color-contrast", type=float, default=1.12, help="Contrast lift applied before sRGB-to-linear conversion")
parser.add_argument("--color-saturation", type=float, default=1.16, help="Saturation multiplier around the per-vertex gray value")
args = parser.parse_args()
SOURCE, REFERENCE, OUTPUT = args.source, args.reference, args.output

mesh = trimesh.load(SOURCE, force="mesh")
# The reconstruction mirrors the source image horizontally. Reflect local Y to
# put the signature hammer back on the left while leaving the camera-facing side intact.
if not args.keep_orientation:
    mesh.vertices[:, 1] *= -1
mesh.fix_normals()
# Ease scan-like facets without softening the large armor silhouette.
if args.smooth_iterations > 0:
    filter_taubin(mesh, lamb=args.smooth_lambda, nu=args.smooth_nu, iterations=args.smooth_iterations)

def prepare_reference(path):
    reference = Image.open(path)
    pixels = np.asarray(reference.convert("RGB"))
    foreground = None

    # Exclude transparent or studio backgrounds so they cannot become black/gray
    # patches on the projected mesh. For opaque images, flood only border-connected
    # pixels whose color is close to the background sampled at the image edges.
    if "A" in reference.getbands():
        alpha = np.asarray(reference.getchannel("A"))
        if np.any(alpha < 250):
            foreground = alpha > 8

    if foreground is None:
        border = np.concatenate((pixels[0], pixels[-1], pixels[:, 0], pixels[:, -1]), axis=0).astype(np.float32)
        bg = np.median(border, axis=0)
        distance = np.linalg.norm(pixels.astype(np.float32) - bg, axis=2)
        candidate = distance < 34.0
        seeds = np.zeros(candidate.shape, dtype=bool)
        seeds[0] = candidate[0]; seeds[-1] = candidate[-1]
        seeds[:, 0] |= candidate[:, 0]; seeds[:, -1] |= candidate[:, -1]
        background = ndimage.binary_propagation(seeds, structure=np.ones((3, 3), dtype=bool), mask=candidate)
        if 0.01 < background.mean() < 0.9:
            foreground = ~background

    if foreground is not None and foreground.any() and not foreground.all():
        nearest = ndimage.distance_transform_edt(~foreground, return_distances=False, return_indices=True)
        pixels = pixels[nearest[0], nearest[1]]

    if args.color_median_size > 1:
        size = args.color_median_size if args.color_median_size % 2 else args.color_median_size + 1
        pixels = np.asarray(Image.fromarray(pixels).filter(ImageFilter.MedianFilter(size=size)))
    return pixels


pixels = prepare_reference(REFERENCE)

vertices = mesh.vertices
u = (vertices[:, 1].max() - vertices[:, 1]) / np.ptp(vertices[:, 1])
v = (vertices[:, 0].max() - vertices[:, 0]) / np.ptp(vertices[:, 0])
x = np.clip(np.rint(u * (pixels.shape[1] - 1)).astype(int), 0, pixels.shape[1] - 1)
y = np.clip(np.rint(v * (pixels.shape[0] - 1)).astype(int), 0, pixels.shape[0] - 1)
front_colors = pixels[y, x].astype(np.float32)
if args.back_reference:
    back_pixels = prepare_reference(args.back_reference)
    bx = np.clip(np.rint((1.0 - u) * (back_pixels.shape[1] - 1)).astype(int), 0, back_pixels.shape[1] - 1)
    by = np.clip(np.rint(v * (back_pixels.shape[0] - 1)).astype(int), 0, back_pixels.shape[0] - 1)
    back_colors = back_pixels[by, bx].astype(np.float32)
    # Front image corresponds to surfaces facing +Z; the rear view is mirrored
    # in screen-space and assigned to -Z-facing surfaces. Blend smoothly at sides.
    front_weight = np.clip((mesh.vertex_normals[:, 2] + 0.15) / 0.3, 0.0, 1.0)[:, None]
    colors = front_colors * front_weight + back_colors * (1.0 - front_weight)
else:
    colors = front_colors

# Keep the concept's hues while lifting the dark, low-contrast source pixels so
# the red sash, teal cloth and steel plates remain legible at MOBA camera distance.
colors = np.clip((colors - 22.0) * args.color_contrast + 22.0, 0, 255)
gray = colors.mean(axis=1, keepdims=True)
colors = np.clip(gray + (colors - gray) * args.color_saturation, 0, 255)
# Neighboring mesh vertices often sample adjacent concept pixels. A restrained
# surface-space color pass removes speckled transitions without blurring the
# hero's large material/color boundaries.
if args.color_smooth_iterations > 0 and args.color_smooth_strength > 0:
    edges = mesh.edges_unique
    n = len(mesh.vertices)
    rows = np.concatenate((edges[:, 0], edges[:, 1]))
    cols = np.concatenate((edges[:, 1], edges[:, 0]))
    adjacency = coo_matrix((np.ones(len(rows), dtype=np.float32), (rows, cols)), shape=(n, n)).tocsr()
    degree = np.asarray(adjacency.sum(axis=1)).reshape(-1, 1)
    degree[degree == 0] = 1
    for _ in range(args.color_smooth_iterations):
        neighbor_mean = adjacency @ colors / degree
        colors = colors * (1.0 - args.color_smooth_strength) + neighbor_mean * args.color_smooth_strength
# glTF COLOR_0 is linear-light data. The concept pixels are sRGB, so convert
# before packing the colors; otherwise dark painted armor is rendered washed out.
srgb = np.clip(colors / 255.0, 0.0, 1.0)
linear = np.where(srgb <= 0.04045, srgb / 12.92, ((srgb + 0.055) / 1.055) ** 2.4)
colors = np.column_stack(((linear * 255).round().astype(np.uint8), np.full(len(vertices), 255, dtype=np.uint8)))
mesh.visual = trimesh.visual.ColorVisuals(mesh=mesh, vertex_colors=colors)
mesh.export(OUTPUT)
print(f"Wrote {OUTPUT} ({len(mesh.vertices):,} vertices, {OUTPUT.stat().st_size:,} bytes)")
