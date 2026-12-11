"""Create a body-only GLB from the selected Garen sculpt.

The source sculpt contains the model and its long staff in one mesh. This
keeps all body, armor, hair and detail components, removes the large staff
component, and leaves the separately rigged warhammer as the character weapon.
"""
import json
import struct
from collections import defaultdict
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "public/assets/hero-prototypes/garen-style-selected-v4-painted.glb"
OUTPUT = ROOT / "public/assets/hero-prototypes/garen-style-selected-v4-body-painted.glb"
HAMMER_SOURCE = ROOT / "public/assets/hero-prototypes/garen-v4-warhammer-prototype.glb"
HAMMER_OUTPUT = ROOT / "public/assets/hero-prototypes/garen-v4-heavy-warhammer.glb"


def read_glb(path):
    raw = path.read_bytes()
    magic, version, length = struct.unpack_from("<4sII", raw, 0)
    if magic != b"glTF" or version != 2 or length != len(raw):
        raise ValueError(f"Invalid GLB: {path}")
    json_length, json_kind = struct.unpack_from("<II", raw, 12)
    if json_kind != 0x4E4F534A:
        raise ValueError("GLB JSON chunk is missing")
    doc = json.loads(raw[20:20 + json_length].decode("utf-8"))
    cursor = 20 + json_length
    bin_length, bin_kind = struct.unpack_from("<II", raw, cursor)
    if bin_kind != 0x004E4942:
        raise ValueError("GLB binary chunk is missing")
    return doc, bytearray(raw[cursor + 8:cursor + 8 + bin_length])


def accessor_values(doc, binary, accessor_index):
    accessor = doc["accessors"][accessor_index]
    view = doc["bufferViews"][accessor["bufferView"]]
    formats = {5121: "B", 5123: "H", 5125: "I", 5126: "f"}
    components = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4}
    fmt = formats[accessor["componentType"]]
    stride = view.get("byteStride", struct.calcsize(fmt) * components[accessor["type"]])
    size = struct.calcsize(fmt)
    count = components[accessor["type"]]
    start = view.get("byteOffset", 0) + accessor.get("byteOffset", 0)
    result = []
    for index in range(accessor["count"]):
        result.extend(struct.unpack_from("<" + fmt * count, binary, start + index * stride))
    return result


def write_glb(doc, binary, path):
    json_chunk = json.dumps(doc, separators=(",", ":"), ensure_ascii=False).encode("utf-8")
    json_chunk += b" " * ((-len(json_chunk)) % 4)
    binary += b"\0" * ((-len(binary)) % 4)
    total = 12 + 8 + len(json_chunk) + 8 + len(binary)
    with path.open("wb") as output:
        output.write(struct.pack("<4sII", b"glTF", 2, total))
        output.write(struct.pack("<II", len(json_chunk), 0x4E4F534A))
        output.write(json_chunk)
        output.write(struct.pack("<II", len(binary), 0x004E4942))
        output.write(binary)


doc, binary = read_glb(SOURCE)
primitive = doc["meshes"][0]["primitives"][0]
position_accessor = primitive["attributes"]["POSITION"]
color_accessor = primitive["attributes"]["COLOR_0"]
positions = accessor_values(doc, binary, position_accessor)
indices = accessor_values(doc, binary, primitive["indices"])
vertex_count = doc["accessors"][position_accessor]["count"]

parent = list(range(vertex_count))


def find(value):
    while parent[value] != value:
        parent[value] = parent[parent[value]]
        value = parent[value]
    return value


def union(first, second):
    first, second = find(first), find(second)
    if first != second:
        parent[second] = first


for offset in range(0, len(indices), 3):
    a, b, c = indices[offset:offset + 3]
    union(a, b)
    union(b, c)

components = defaultdict(list)
for vertex in range(vertex_count):
    components[find(vertex)].append(vertex)
largest = sorted(components.values(), key=len, reverse=True)
if len(largest) < 2:
    raise ValueError("Selected sculpt no longer has a separate staff component")
staff = largest[1]
if not 0.05 <= len(staff) / vertex_count <= 0.12:
    raise ValueError(f"Unexpected second component size: {len(staff)} / {vertex_count}")
staff_root = find(staff[0])
main_root = find(largest[0][0])
# The reconstruction also contains tiny disconnected scan fragments around
# the silhouette. Keep the dominant body, remove the embedded staff and drop
# non-body islands instead of exporting them as floating bits on the character.
min_body_island_vertices = 128
keep_roots = {
    find(component[0]) for component in largest
    if find(component[0]) == main_root or (find(component[0]) != staff_root and len(component) >= min_body_island_vertices)
}
discarded_fragment_vertices = sum(
    len(component) for component in largest
    if find(component[0]) not in keep_roots and find(component[0]) != staff_root
)

kept_faces = []
for offset in range(0, len(indices), 3):
    triangle = indices[offset:offset + 3]
    if find(triangle[0]) in keep_roots:
        kept_faces.extend(triangle)
used_vertices = sorted(set(kept_faces))
remap = {old: new for new, old in enumerate(used_vertices)}
new_indices = [remap[vertex] for vertex in kept_faces]
new_positions = [component for vertex in used_vertices for component in positions[vertex * 3:vertex * 3 + 3]]
colors = accessor_values(doc, binary, color_accessor)
new_colors = [component for vertex in used_vertices for component in colors[vertex * 4:vertex * 4 + 4]]

new_binary = bytearray()
index_offset = len(new_binary)
new_binary.extend(struct.pack("<" + "I" * len(new_indices), *new_indices))
position_offset = len(new_binary)
new_binary.extend(struct.pack("<" + "f" * len(new_positions), *new_positions))
color_offset = len(new_binary)
new_binary.extend(struct.pack("<" + "B" * len(new_colors), *new_colors))

doc["bufferViews"] = [
    {"buffer": 0, "byteOffset": index_offset, "byteLength": len(new_indices) * 4},
    {"buffer": 0, "byteOffset": position_offset, "byteLength": len(new_positions) * 4},
    {"buffer": 0, "byteOffset": color_offset, "byteLength": len(new_colors)},
]
doc["accessors"] = [
    {"bufferView": 0, "componentType": 5125, "count": len(new_indices), "type": "SCALAR",
     "min": [min(new_indices)], "max": [max(new_indices)]},
    {"bufferView": 1, "componentType": 5126, "count": len(used_vertices), "type": "VEC3",
     "min": [min(new_positions[i::3]) for i in range(3)], "max": [max(new_positions[i::3]) for i in range(3)]},
    {"bufferView": 2, "componentType": 5121, "normalized": True, "count": len(used_vertices), "type": "VEC4",
     "min": [min(new_colors[i::4]) for i in range(4)], "max": [max(new_colors[i::4]) for i in range(4)]},
]
doc["meshes"][0]["primitives"][0]["indices"] = 0
doc["meshes"][0]["primitives"][0]["attributes"] = {"POSITION": 1, "COLOR_0": 2}
doc["buffers"] = [{"byteLength": len(new_binary)}]
write_glb(doc, new_binary, OUTPUT)

# The first weapon mesh had the correct style but a very narrow striking head.
# Enlarge its terminal section while keeping the long grip and shaft readable.
hammer_doc, hammer_binary = read_glb(HAMMER_SOURCE)
hammer_primitive = hammer_doc["meshes"][0]["primitives"][0]
hammer_position_accessor = hammer_primitive["attributes"]["POSITION"]
hammer_normal_accessor = hammer_primitive["attributes"]["NORMAL"]
hammer_positions = accessor_values(hammer_doc, hammer_binary, hammer_position_accessor)
hammer_normals = accessor_values(hammer_doc, hammer_binary, hammer_normal_accessor)
smoothstep = lambda value: value * value * (3 - 2 * value)
for vertex in range(len(hammer_positions) // 3):
    i = vertex * 3
    x, y, z = hammer_positions[i:i + 3]
    t = max(0.0, min(1.0, (x - 0.26) / 0.15))
    weight = smoothstep(t)
    factor = 1.0 + 1.25 * weight
    hammer_positions[i] = 0.425 + (x - 0.425) * (1.0 + 0.35 * weight)
    hammer_positions[i + 1] = 0.210 + (y - 0.210) * factor
    hammer_positions[i + 2] = 0.154 + (z - 0.154) * factor
    nx, ny, nz = hammer_normals[i:i + 3]
    nx /= 1.0 + 0.35 * weight
    ny /= factor
    nz /= factor
    length = max(1e-8, (nx * nx + ny * ny + nz * nz) ** 0.5)
    hammer_normals[i:i + 3] = [nx / length, ny / length, nz / length]

for accessor_index, values, component_format, component_count in (
    (hammer_position_accessor, hammer_positions, "f", 3),
    (hammer_normal_accessor, hammer_normals, "f", 3),
):
    accessor = hammer_doc["accessors"][accessor_index]
    view = hammer_doc["bufferViews"][accessor["bufferView"]]
    start = view.get("byteOffset", 0) + accessor.get("byteOffset", 0)
    packed = struct.pack("<" + component_format * len(values), *values)
    hammer_binary[start:start + len(packed)] = packed
    accessor["min"] = [min(values[i::component_count]) for i in range(component_count)]
    accessor["max"] = [max(values[i::component_count]) for i in range(component_count)]
write_glb(hammer_doc, hammer_binary, HAMMER_OUTPUT)

print(json.dumps({"bodyOutput": str(OUTPUT), "sourceVertices": vertex_count,
                  "removedEmbeddedWeaponVertices": len(staff), "removedFloatingFragmentVertices": discarded_fragment_vertices,
                  "retainedBodyVertices": len(used_vertices),
                  "retainedBodyTriangles": len(new_indices) // 3,
                  "weaponOutput": str(HAMMER_OUTPUT), "weaponHeadWidthScale": 2.25, "weaponHeadLengthScale": 1.35,
                  "bodyBytes": OUTPUT.stat().st_size, "weaponBytes": HAMMER_OUTPUT.stat().st_size}, ensure_ascii=False))
