"""Read facts back out of a .glb file. Plain Python + numpy, no Blender needed."""
import json
import struct

import numpy as np

COMPONENT_DTYPE = {5120: np.int8, 5121: np.uint8, 5122: np.int16, 5123: np.uint16,
                   5125: np.uint32, 5126: np.float32}
TYPE_SIZE = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4, "MAT4": 16}


def read_glb(path):
    """Return (gltf dict, binary chunk bytes)."""
    with open(path, "rb") as f:
        data = f.read()
    magic, version, length = struct.unpack_from("<4sII", data, 0)
    if magic != b"glTF" or version != 2:
        raise ValueError("%s: not a glTF 2 binary" % path)
    gltf, blob, offset = None, b"", 12
    while offset < length:
        chunk_len, chunk_type = struct.unpack_from("<I4s", data, offset)
        body = data[offset + 8: offset + 8 + chunk_len]
        if chunk_type == b"JSON":
            gltf = json.loads(body)
        elif chunk_type == b"BIN\x00":
            blob = body
        offset += 8 + chunk_len
    if gltf is None:
        raise ValueError("%s: no JSON chunk" % path)
    return gltf, blob


def accessor_array(gltf, blob, index):
    acc = gltf["accessors"][index]
    view = gltf["bufferViews"][acc["bufferView"]]
    dtype = np.dtype(COMPONENT_DTYPE[acc["componentType"]])
    width = TYPE_SIZE[acc["type"]]
    start = view.get("byteOffset", 0) + acc.get("byteOffset", 0)
    stride = view.get("byteStride", 0) or dtype.itemsize * width
    rows = np.ndarray((acc["count"],), dtype=np.dtype((np.void, stride)), buffer=blob, offset=start)
    flat = np.frombuffer(rows.tobytes(), dtype=np.uint8).reshape(acc["count"], stride)
    return flat[:, : dtype.itemsize * width].copy().view(dtype).reshape(acc["count"], width)


def _node_matrix(node):
    if "matrix" in node:
        return np.array(node["matrix"], dtype=float).reshape(4, 4).T
    t = node.get("translation", [0, 0, 0])
    x, y, z, w = node.get("rotation", [0, 0, 0, 1])
    s = node.get("scale", [1, 1, 1])
    rot = np.array([
        [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
        [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
        [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]])
    m = np.eye(4)
    m[:3, :3] = rot * np.array(s)
    m[:3, 3] = t
    return m


def _world_primitives(gltf, blob):
    """Yield (node, primitive, positions Nx3 in the file's world frame) for every mesh primitive in the scene."""
    def walk(index, parent):
        node = gltf["nodes"][index]
        world = parent @ _node_matrix(node)
        if "mesh" in node:
            for prim in gltf["meshes"][node["mesh"]]["primitives"]:
                pos = accessor_array(gltf, blob, prim["attributes"]["POSITION"]).astype(float)
                with np.errstate(all="ignore"):     # macOS numpy prints false matmul warnings here
                    pos = pos @ world[:3, :3].T + world[:3, 3]
                yield node, prim, pos
        for child in node.get("children", []):
            yield from walk(child, world)

    scene = gltf["scenes"][gltf.get("scene", 0)]
    for root in scene["nodes"]:
        yield from walk(root, np.eye(4))


def _material_name(gltf, prim):
    return gltf["materials"][prim["material"]]["name"] if "material" in prim else None


def world_meshes(gltf, blob):
    """Yield (node name, material name, positions Nx3 in the file's world frame, triangle count)."""
    for node, prim, pos in _world_primitives(gltf, blob):
        yield node.get("name"), _material_name(gltf, prim), pos, gltf["accessors"][prim["indices"]]["count"] // 3


def triangles(path):
    """{(node name, material name): array (T, 3, 3) of triangle corners in the file's world frame}."""
    gltf, blob = read_glb(path)
    out = {}
    for node, prim, pos in _world_primitives(gltf, blob):
        corners = pos[accessor_array(gltf, blob, prim["indices"]).ravel()].reshape(-1, 3, 3)
        key = (node.get("name"), _material_name(gltf, prim))
        out[key] = np.concatenate([out[key], corners]) if key in out else corners
    return out


def _image_size(data):
    """Pixel size (width, height) of a PNG or JPEG held in memory. Anything else is an error."""
    if data[:8] == b"\x89PNG\r\n\x1a\n":
        return struct.unpack(">II", data[16:24])
    if data[:2] != b"\xff\xd8":
        raise ValueError("image is neither PNG nor JPEG, its size cannot be read")
    i = 2
    while i + 9 <= len(data):
        marker, size = struct.unpack(">HH", data[i:i + 4])
        if 0xFFC0 <= marker <= 0xFFCF and marker not in (0xFFC4, 0xFFC8, 0xFFCC):
            height, width = struct.unpack(">HH", data[i + 5:i + 9])
            return width, height
        i += 2 + size
    raise ValueError("JPEG has no size marker, its size cannot be read")


def glb_stats(path):
    """Triangles, bytes, bounding box, textures and names of one glb."""
    import os
    gltf, blob = read_glb(path)
    lo, hi, tris, nodes = None, None, 0, []
    for name, mat, pos, count in world_meshes(gltf, blob):
        tris += count
        nodes.append({"node": name, "material": mat, "triangles": count})
        lo = pos.min(0) if lo is None else np.minimum(lo, pos.min(0))
        hi = pos.max(0) if hi is None else np.maximum(hi, pos.max(0))
    images = []
    for img in gltf.get("images", []):
        view = gltf["bufferViews"][img["bufferView"]]
        data = blob[view.get("byteOffset", 0): view.get("byteOffset", 0) + view["byteLength"]]
        try:
            width, height = _image_size(data)
        except ValueError as error:
            raise ValueError("%s, image %s: %s" % (os.path.basename(path), img.get("name"), error)) from error
        images.append({"name": img.get("name"), "mime": img.get("mimeType"),
                       "bytes": view["byteLength"], "width": int(width), "height": int(height)})
    return {
        "bytes": os.path.getsize(path),
        "triangles": tris,
        "bboxMin": [round(float(v), 4) for v in lo],
        "bboxMax": [round(float(v), 4) for v in hi],
        "primitives": nodes,
        "textures": images,
        "materials": [{"name": m.get("name"), "alphaMode": m.get("alphaMode", "OPAQUE"),
                       "doubleSided": bool(m.get("doubleSided", False)),
                       "metallicFactor": m.get("pbrMetallicRoughness", {}).get("metallicFactor", 1.0)}
                      for m in gltf.get("materials", [])],
        "meshNames": [m.get("name") for m in gltf.get("meshes", [])],
        "extensionsUsed": gltf.get("extensionsUsed", []),
        "hasCamerasLightsAnimations": bool(gltf.get("cameras") or gltf.get("animations")
                                           or "KHR_lights_punctual" in gltf.get("extensionsUsed", [])),
    }
