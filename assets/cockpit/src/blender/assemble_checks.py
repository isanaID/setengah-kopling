"""The checks assemble.py makes on the files it exported. Plain Python + numpy, no Blender.

Every function returns a list of problems (empty when the check passes), so assemble.py can list
every failure at once and write them into assemble.json as checksFailed.
"""
import hashlib

import numpy as np

import frame
import glb_io

BOX_TOLERANCE = 0.0001                  # 0.1 mm: a node's bounding box may move this much
NO_MAP_MATERIALS = ("ClusterFace",)     # contract M1: dial faces (and needles, not in these files)
METALLIC = ("PedalMetal", "LeverShaft", "ClusterRing")
LARGE_IMAGES = {"cockpit.glb": {"cluster-dials": (2048, 1024)}, "wheel.glb": {"Leather031_2K": (2048, 2048)}}  # name prefix
AREA_TOLERANCE = 1e-3                   # share of a node's area vector the bake may change it by
# Signed volume, sum of v0 . (v1 x v2) / 6 over a node's triangles: it changes sign when a closed body
# is turned inside out, which the area vector (about 0 on a closed mesh) cannot show. The bake only
# rescales float32 coordinates (mm to m), so the volume may move by float rounding: relative 1e-4 is
# 15 times the largest change measured on the real files (6.6e-6, MirrorGlass, fix round 1), and an
# inside-out body changes it by 2 (relative). The 1e-9 m^3 (1 mm^3) floor keeps a node whose volume is
# about 0 (an open sheet) from failing on rounding; such nodes have the area vector.
VOLUME_TOLERANCE, VOLUME_FLOOR = 1e-4, 1e-9
MATERIAL_KEYS = ("alphaMode", "alphaCutoff", "doubleSided")
PBR_KEYS = ("baseColorFactor", "metallicFactor", "roughnessFactor")
TEXTURE_SLOTS = ("baseColorTexture", "metallicRoughnessTexture")


def _corners(gltf, blob, prim, pos):
    return pos[glb_io.accessor_array(gltf, blob, prim["indices"]).ravel()].reshape(-1, 3, 3)


def node_facts(path):
    """{node name: {"lo", "hi", "area": area-weighted normal sum, "normalAgree": share of triangles whose
    NORMAL attribute points the way the winding does}} in the file's world frame (car frame, metres)."""
    gltf, blob = glb_io.read_glb(path)
    facts = {}
    for node, prim, pos in glb_io._world_primitives(gltf, blob):
        tri = _corners(gltf, blob, prim, pos)
        cross = np.cross(tri[:, 1] - tri[:, 0], tri[:, 2] - tri[:, 0])
        # NORMAL is in the node's own frame, so its agreement with the winding is measured there too.
        local = glb_io.accessor_array(gltf, blob, prim["attributes"]["POSITION"]).astype(float)
        normals = glb_io.accessor_array(gltf, blob, prim["attributes"]["NORMAL"]).astype(float)
        idx = glb_io.accessor_array(gltf, blob, prim["indices"]).ravel().reshape(-1, 3)
        local_cross = np.cross(local[idx[:, 1]] - local[idx[:, 0]], local[idx[:, 2]] - local[idx[:, 0]])
        agree = (np.einsum("ij,ij->i", normals[idx].sum(1), local_cross) > 0).sum()
        f = facts.setdefault(node["name"], {"lo": pos.min(0), "hi": pos.max(0), "area": np.zeros(3),
                                            "volume": 0.0, "agree": 0, "triangles": 0})
        f["lo"], f["hi"] = np.minimum(f["lo"], pos.min(0)), np.maximum(f["hi"], pos.max(0))
        f["area"] = f["area"] + cross.sum(0) / 2
        f["volume"] += float(np.einsum("ij,ij->i", tri[:, 0], np.cross(tri[:, 1], tri[:, 2])).sum() / 6)
        f["agree"] += int(agree)
        f["triangles"] += len(tri)
    for f in facts.values():
        f["normalAgree"] = f["agree"] / max(f["triangles"], 1)
    return facts


def volume_problem(out_name, node, before, after):
    """None, or a line when the signed volume flipped its sign or moved more than the tolerance."""
    flipped = abs(before) > VOLUME_FLOOR and np.sign(after) != np.sign(before)
    if flipped or abs(after - before) > VOLUME_TOLERANCE * abs(before) + VOLUME_FLOOR:
        return "%s: node %s signed volume %.6g m^3, %.6g m^3 in its input (%s)" % (
            out_name, node, after, before, "turned inside out" if flipped else "changed")
    return None


def node_problems(input_files, output_files, placement):
    """Every input node is in its output file with its name, its box within 0.1 mm, its area vector,
    its signed volume (winding, also of closed bodies) and its normals' agreement with the winding unchanged.
    placement: {input name: output name}."""
    found = []
    outputs = {name: node_facts(path) for name, path in output_files.items()}
    for in_name, path in input_files.items():
        out_name = placement[in_name]
        for node, before in node_facts(path).items():
            after = outputs[out_name].get(node)
            if after is None:
                found.append("%s: node %s from %s is missing" % (out_name, node, in_name))
                continue
            shift = max(np.abs(after["lo"] - before["lo"]).max(), np.abs(after["hi"] - before["hi"]).max())
            if shift > BOX_TOLERANCE:
                found.append("%s: node %s box moved %.3f mm" % (out_name, node, shift * 1000))
            size = max(np.linalg.norm(before["area"]), 1e-12)
            if np.linalg.norm(after["area"] - before["area"]) > AREA_TOLERANCE * max(size, 1e-6) + 1e-9:
                found.append("%s: node %s area vector changed (winding flipped?)" % (out_name, node))
            volume = volume_problem(out_name, node, before["volume"], after["volume"])
            if volume:
                found.append(volume)
            if after["normalAgree"] < before["normalAgree"] - 0.01:
                found.append("%s: node %s normals agree with winding on %.1f%% of triangles, %.1f%% before" % (
                    out_name, node, after["normalAgree"] * 100, before["normalAgree"] * 100))
    return found


def frame_problems(name, path):
    """Nodes in metres, +y up, car frame: no root, no rotation, scale or matrix, translation zero."""
    gltf, _blob = glb_io.read_glb(path)
    found = []
    for node in gltf["nodes"]:
        bad = [k for k in ("rotation", "scale", "matrix", "children") if k in node]
        if any(abs(v) > 1e-9 for v in node.get("translation", [0, 0, 0])):
            bad.append("translation")
        if bad or "mesh" not in node:
            found.append("%s: node %s has %s" % (name, node.get("name"), ", ".join(bad) or "no mesh"))
    return found


def _images_by_material(gltf):
    """{material name: {slot: image index}}."""
    out = {}
    for mat in gltf.get("materials", []):
        slots = dict(mat.get("pbrMetallicRoughness", {}))
        slots.update({k: mat[k] for k in ("normalTexture", "occlusionTexture") if k in mat})
        out[mat.get("name")] = {slot: gltf["textures"][v["index"]]["source"]
                                for slot, v in slots.items() if isinstance(v, dict) and "index" in v}
    return out


def material_problems(name, path):
    """Contract M1 maps, metallicFactor, and UVs on every textured primitive."""
    gltf, _blob = glb_io.read_glb(path)
    found = []
    for mat in gltf.get("materials", []):
        pbr = mat.get("pbrMetallicRoughness", {})
        if "baseColorTexture" not in pbr and mat.get("name") not in NO_MAP_MATERIALS:
            found.append("%s: material %s has no baseColorTexture" % (name, mat.get("name")))
        metal = pbr.get("metallicFactor", 1.0)
        if (metal != 0) != (mat.get("name") in METALLIC):
            found.append("%s: material %s metallicFactor %s" % (name, mat.get("name"), metal))
        for key in ("metallicFactor", "roughnessFactor"):          # glTF 2.0 schema: 0 to 1, default 1
            if not 0.0 <= pbr.get(key, 1.0) <= 1.0:
                found.append("%s: material %s %s %s outside 0..1" % (name, mat.get("name"), key, pbr[key]))
        if any(c > 1 for c in pbr.get("baseColorFactor", [1, 1, 1, 1])):
            found.append("%s: material %s baseColorFactor above 1" % (name, mat.get("name")))
    for mesh in gltf.get("meshes", []):
        for prim in mesh["primitives"]:
            mat = gltf["materials"][prim["material"]] if "material" in prim else {}
            if "baseColorTexture" in mat.get("pbrMetallicRoughness", {}) and "TEXCOORD_0" not in prim["attributes"]:
                found.append("%s: mesh %s uses %s without UVs" % (name, mesh.get("name"), mat.get("name")))
    return found


def texture_problems(name, path, png_allowed):
    """Sizes (1024 except the named large images), JPEG except PNGs carried over from 3a, each image once."""
    stats = glb_io.glb_stats(path)
    gltf, blob = glb_io.read_glb(path)
    found = []
    for img in stats["textures"]:
        limit = next((size for prefix, size in LARGE_IMAGES.get(name, {}).items()
                      if (img["name"] or "").startswith(prefix)), (frame.TEXTURE_MAX, frame.TEXTURE_MAX))
        if img["width"] > limit[0] or img["height"] > limit[1]:
            found.append("%s: image %s is %dx%d, limit %dx%d" % (name, img["name"], img["width"], img["height"], *limit))
        if img["mime"] != "image/jpeg" and img["name"] not in png_allowed:
            found.append("%s: image %s is %s, not JPEG" % (name, img["name"], img["mime"]))
    seen = {}
    for i, img in enumerate(gltf.get("images", [])):
        seen.setdefault(_image_digest(gltf, blob, i), []).append(img.get("name"))
    found += ["%s: one image embedded %d times as %s" % (name, len(names), names) for names in seen.values() if len(names) > 1]
    if stats["extensionsUsed"]:
        found.append("%s: extensionsUsed %s" % (name, stats["extensionsUsed"]))
    return found


def _image_digest(gltf, blob, index):
    view = gltf["bufferViews"][gltf["images"][index]["bufferView"]]
    start = view.get("byteOffset", 0)
    return hashlib.sha256(blob[start:start + view["byteLength"]]).hexdigest()


def _material_summary(gltf, blob):
    """{material: comparable facts}: factors, alpha, sides, and per texture slot the image's name and size."""
    out = {}
    images = _images_by_material(gltf)
    for mat in gltf.get("materials", []):
        pbr = mat.get("pbrMetallicRoughness", {})
        facts = {k: mat.get(k) for k in MATERIAL_KEYS}
        facts.update({k: pbr.get(k) for k in PBR_KEYS})
        facts["normalScale"] = mat.get("normalTexture", {}).get("scale")
        for slot, index in sorted(images[mat.get("name")].items()):
            img = gltf["images"][index]
            facts[slot] = (img.get("name"), img.get("mimeType"))
        out[mat.get("name")] = facts
    return out


def roundtrip_problems(input_files, cockpit_path):
    """The 3a parts' materials come out of the Blender import and export as they went in."""
    gltf_out, blob_out = glb_io.read_glb(cockpit_path)
    after = _material_summary(gltf_out, blob_out)
    found = []
    for in_name, path in input_files.items():
        gltf, blob = glb_io.read_glb(path)
        for mat, facts in _material_summary(gltf, blob).items():
            if after.get(mat) != facts:
                found.append("cockpit.glb: material %s from %s changed: %s -> %s" % (mat, in_name, facts, after.get(mat)))
    return found


def budget_problems(stats, layout_bytes):
    tris = sum(s["triangles"] for s in stats.values())
    size = sum(s["bytes"] for s in stats.values()) + layout_bytes
    found = []
    if tris > frame.RUNTIME_TRIANGLE_BUDGET:
        found.append("budget: %d triangles, limit %d" % (tris, frame.RUNTIME_TRIANGLE_BUDGET))
    if size > frame.RUNTIME_BYTE_BUDGET:
        found.append("budget: %d bytes, limit %d" % (size, frame.RUNTIME_BYTE_BUDGET))
    return found


def sha256(path):
    with open(path, "rb") as f:
        return hashlib.sha256(f.read()).hexdigest()


def identical_problems(first, second):
    """Two builds from the same inputs must give byte-identical files."""
    return ["rebuild: %s differs between two builds" % name
            for name in sorted(first) if sha256(first[name]) != sha256(second[name])]


def game_validate_problems(layout_path, pose_js_path):
    """Run the game's own validateLayout() (src/cockpit-pose.js, read only) on layout.json with node."""
    import pathlib
    import shutil
    import subprocess
    node = shutil.which("node")
    if node is None:
        return ["layout.json: node not found, validateLayout() could not run"]
    script = ("const {validateLayout} = await import(process.argv[1]);"
              "const fs = await import('node:fs');"
              "validateLayout(JSON.parse(fs.readFileSync(process.argv[2], 'utf8')));"
              "console.log('validateLayout: ok');")
    run = subprocess.run([node, "--input-type=module", "-e", script, pathlib.Path(pose_js_path).resolve().as_uri(),
                          layout_path], capture_output=True, text=True, timeout=60, stdin=subprocess.DEVNULL)
    if run.returncode != 0 or "validateLayout: ok" not in run.stdout:
        errors = [line for line in run.stderr.splitlines() if line.startswith("Error")] or ["(no message)"]
        return ["layout.json: validateLayout() failed: %s" % errors[0].strip()]
    return []
