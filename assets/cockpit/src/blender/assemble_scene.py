"""The Blender half of assemble.py: load the inputs, bake every node into the car frame, give each
mesh world-scale UVs and its CC0 material, and export cockpit.glb and the three pedal files.

Geometry is never moved: bake_world only folds each node's transform (SolidCraft's mm and Z-up
root, or the identity of the 3a files) into its vertices, so the exported nodes are in metres,
+y up, in the car frame, with no root rotation or scale.
"""
import hashlib
import os

import bpy
import numpy as np

import frame
import game_light
import gates
import kit
import kit_tex

PARTS_IN_COCKPIT = ("boot.glb", "cluster.glb", "seats.glb")      # from src/parts/, names kept
PEDAL_FILES = ("pedal-clutch.glb", "pedal-brake.glb", "pedal-gas.glb")
PART_NODES = ("GearBoot", "Cluster", "ClusterFaces", "ClusterGlass", "SeatDriver", "SeatPassenger")
BODY_FINISH = {
    "Dash": "plastic", "Binnacle": "plastic", "SteeringColumn": "plastic", "CentreConsole": "plastic",
    "APillarL": "plastic", "APillarR": "plastic", "DoorPanelL": "plastic", "DoorPanelR": "plastic",
    "Headliner": "fabric", "SunVisorL": "fabric", "SunVisorR": "fabric",
    "MirrorCentre": "mirror", "MirrorL": "mirror", "MirrorR": "mirror", "MirrorGlass": "glass",
    "Floor": "carpet", "Firewall": "carpet", "Hood": "paint",
}
PEDAL_FINISH = {"rubber": "rubber", "metal": "metal"}             # shell.json pedals.*.parts -> finish
TILE_M = {"plastic": frame.PLASTIC_TILE, "fabric": frame.FABRIC_TILE, "mirror": frame.PLASTIC_TILE,
          "glass": frame.PLASTIC_TILE, "carpet": frame.CARPET_TILE, "paint": 0.5,
          "rubber": frame.RUBBER_TILE, "metal": frame.METAL_TILE}

HOOD_BLUE = 0x2B5FAE                       # contract M13
# The game's ambient light is green from below (the hemisphere light's ground colour and the env map's
# lower half) and blue from the side and above (sky and horizon). One baseColorFactor cannot make both
# neutral, so the fabric gets two: HeadlinerFabric, neutral for faces looking straight down (the
# headliner, the visors' undersides), and SunVisorEdge, neutral for faces looking sideways (the visors'
# edges and bevels, and their tops, which face the headliner). Both come from game_light, which reads
# the light from the game's files at every build. A visor face goes to SunVisorEdge when its normal's
# up component is above VISOR_EDGE_ABOVE (the undersides are at -1, the edges near 0).
VISOR_BODIES = ("SunVisorL", "SunVisorR")
VISOR_EDGE_ABOVE = -0.5
PLASTIC_ROUGHNESS_GAIN = 1.2               # CabinPlastic rougher than the scan, in its packed map (factor stays 1)
HEADLINER_GAIN = 4.6                       # Fabric030 (mean sRGB 91) lightened to a light grey (mean sRGB ~190)
CARPET_TINT = 0.05                         # Fabric034 (mean sRGB 161) darkened to near-black needle felt
RUBBER_GAIN = 8.0                          # rubber_tiles (mean sRGB 33) lightened so the pads stand off the carpet (r2: 4.0 read only 1.2x the carpet)
MIRROR_TINT = 0.45                         # Plastic012B darker for the mirror housings
# rubber_tiles is a 2 m sheet of 0.5 m tiles with seams. Each pad's UVs are shifted so the middle of
# the pad lands here, in the middle of one tile (column 0, measured on the normal map: seams at
# u 0 and 0.25, and at image rows 16 and 272 of 1024, so Blender v from 1 - 16/1024 to 1 - 272/1024).
RUBBER_TILE_MIDDLE_UV = (0.125, 1.0 - 144 / 1024)
RUBBER_TILE_UV = 0.25                      # one tile in UV units (0.5 m of the 2 m sheet)
RUBBER_MAPS = {"Color": "rubber_tiles_diff_1k.jpg", "NormalGL": "rubber_tiles_nor_gl_1k.jpg",
               "Roughness": "rubber_tiles_rough_1k.jpg"}


def srgb_hex_to_linear(value):
    rgb = np.array([(value >> 16) & 255, (value >> 8) & 255, value & 255]) / 255.0
    return tuple(round(float(c), 4) for c in kit_tex.srgb_to_linear(rgb))


def fabric_tints(light):
    """{"down": HeadlinerFabric's factor, "side": SunVisorEdge's}, from the game's light (game_light.read())."""
    return {"down": game_light.neutral_tint(light, -1.0), "side": game_light.neutral_tint(light, 0.0)}


def _cc0(cc0_dir, work_dir, prefix, metallic=0.0, roughness_gain=1.0):
    return kit_tex.cc0_texture_set(cc0_dir, work_dir, prefix, 1024, metallic, roughness_gain)


def make_finishes(cc0_dir, work_dir, light):
    """One material per finish (two for the fabric). Every one has a base colour map; only metal is metallic."""
    plastic = _cc0(cc0_dir, work_dir, "Plastic012B_1K-JPG")
    rough_plastic = _cc0(cc0_dir, work_dir, "Plastic012B_1K-JPG", roughness_gain=PLASTIC_ROUGHNESS_GAIN)
    fabric_maps = {kind: kit.find_file(cc0_dir, "Fabric030_1K-JPG_%s.jpg" % kind) for kind in ("Color", "NormalGL", "Roughness")}
    rubber_maps = {kind: kit.find_file(cc0_dir, name) for kind, name in RUBBER_MAPS.items()}
    white = kit_tex.plain_texture(work_dir, "plain-white")
    tints = fabric_tints(light)
    fabric = kit_tex.photo_texture_set(work_dir, "Fabric030-light", fabric_maps, 1024, color_gain=HEADLINER_GAIN)
    return {
        "plastic": kit_tex.make_material("CabinPlastic", textures=rough_plastic),
        "mirror": kit_tex.make_material("MirrorHousing", color=(MIRROR_TINT,) * 3, textures=plastic),
        "glass": kit_tex.make_material("MirrorGlassDark", color=(0.02, 0.022, 0.025), roughness=0.05, color_png=white),
        "fabric": kit_tex.make_material("HeadlinerFabric", color=tints["down"], textures=fabric),
        "visorEdge": kit_tex.make_material("SunVisorEdge", color=tints["side"], textures=fabric),
        "carpet": kit_tex.make_material("Carpet", color=(CARPET_TINT,) * 3, textures=_cc0(cc0_dir, work_dir, "Fabric034_1K-JPG")),
        "paint": kit_tex.make_material("HoodPaint", color=srgb_hex_to_linear(HOOD_BLUE), roughness=0.35, color_png=white),
        "rubber": kit_tex.make_material("PedalRubber", textures=kit_tex.photo_texture_set(
            work_dir, "rubber_tiles-light", rubber_maps, 1024, color_gain=RUBBER_GAIN)),
        "metal": kit_tex.make_material("PedalMetal", color=frame.DARK_METAL_TINT, metallic=1.0,
                                       textures=_cc0(cc0_dir, work_dir, "Metal011_1K-JPG", 1.0), roughness_scale=0.7),
    }


def load_meshes(path):
    """Import one glb, bake every mesh into the car frame (Blender axes) and drop the empty root nodes."""
    loaded = kit.import_glb(path)
    meshes = {}
    for name, ob in sorted(loaded.items()):
        if ob.type == "MESH":
            kit.bake_world(ob)
            meshes[name] = ob
    for ob in loaded.values():
        if ob.type != "MESH":
            bpy.data.objects.remove(ob)
    return meshes


def _expect(found, wanted, what):
    if sorted(found) != sorted(wanted):
        raise RuntimeError("%s: expected nodes %s, found %s" % (what, sorted(wanted), sorted(found)))


def _dress(ob, finish, made):
    ob.data.materials.clear()
    ob.data.materials.append(made[finish])
    kit.box_uv(ob, TILE_M[finish])


def _split_visor(ob, made):
    """The visor faces that do not look down get SunVisorEdge (slot 1). Blender's z is the car's up.
    Returns the number of faces moved."""
    ob.data.materials.append(made["visorEdge"])
    up = np.empty(len(ob.data.polygons) * 3)
    ob.data.polygons.foreach_get("normal", up)
    edge = (up.reshape(-1, 3)[:, 2] > VISOR_EDGE_ABOVE).astype(np.int32)
    ob.data.polygons.foreach_set("material_index", edge)
    return int(edge.sum())


def _centre_pad_on_tile(pad):
    """Shift the pad's UVs so each box-projection group (the faces kit.box_uv projected along the same
    axis: the pad face, its edges) has its middle in the middle of one rubber tile, with no seam on it.
    Returns per group the UV span (tile units; a tile is 0.25) and whether it fits inside one tile."""
    mesh = pad.data
    layer = mesh.uv_layers[0]
    uv = np.empty(len(mesh.loops) * 2)
    layer.data.foreach_get("uv", uv)
    uv = uv.reshape(-1, 2)
    _loop_vertex, loop_poly = kit._loop_data(mesh)
    normals = np.empty(len(mesh.polygons) * 3)
    mesh.polygons.foreach_get("normal", normals)
    axis = np.abs(normals.reshape(-1, 3)).argmax(1)[loop_poly]
    groups = {}
    for a in sorted(set(axis.tolist())):
        rows = axis == a
        middle = (uv[rows].min(0) + uv[rows].max(0)) / 2
        span = np.ptp(uv[rows], 0)
        uv[rows] = uv[rows] + (np.array(RUBBER_TILE_MIDDLE_UV) - middle)
        groups["blender-" + "xyz"[a]] = {"uvSpan": [round(float(v), 4) for v in span], "insideOneTile": bool((span < RUBBER_TILE_UV).all())}
    layer.data.foreach_set("uv", uv.ravel())
    return groups


def build_scene(inputs, cc0_dir, work_dir, light):
    """Everything in one Blender scene. Returns the objects per output file and notes for assemble.json.
    light: the game's light (game_light.read()), for the fabric tints."""
    kit.reset_scene()
    parts = {}
    for name in PARTS_IN_COCKPIT:
        parts.update(load_meshes(inputs[name]))
    _expect(parts, PART_NODES, "3a parts")
    jpeg_alpha_dropped = drop_jpeg_alpha_links()
    shell = load_meshes(inputs["shell.glb"])
    _expect(shell, gates.SHELL_BODIES, "shell.glb")
    _expect(BODY_FINISH, gates.SHELL_BODIES, "BODY_FINISH")
    made = make_finishes(cc0_dir, work_dir, light)
    for name, ob in shell.items():
        _dress(ob, BODY_FINISH[name], made)
    visor_edge_faces = {name: _split_visor(shell[name], made) for name in VISOR_BODIES}
    outputs = {"cockpit.glb": [shell[n] for n in gates.SHELL_BODIES] + [parts[n] for n in PART_NODES]}
    notes = {"padUv": {}, "jpegAlphaLinksDropped": jpeg_alpha_dropped, "visorEdgeFaces": visor_edge_faces}
    for pedal, info in inputs["pedals"].items():
        meshes = load_meshes(inputs[info["file"]])
        _expect(meshes, info["parts"], info["file"])
        for node, kind in sorted(info["parts"].items()):
            _dress(meshes[node], PEDAL_FINISH[kind], made)
            if kind == "rubber":
                notes["padUv"][node] = _centre_pad_on_tile(meshes[node])
        outputs[info["file"]] = [meshes[n] for n in sorted(info["parts"])]
    notes["imagesMerged"] = share_images()
    return outputs, notes


def _pixel_key(image):
    pixels = np.empty(image.size[0] * image.size[1] * image.channels, dtype=np.float32)
    image.pixels.foreach_get(pixels)
    return (tuple(image.size), image.colorspace_settings.name, hashlib.sha256(pixels.tobytes()).hexdigest())


def share_images():
    """Images with the same pixels are one image (the shell's Plastic012B maps are the cluster's, the
    plain white JPEG is the cluster glass's): every user is pointed at one of them (a 3a
    image first, else the name that sorts first), so each file embeds it once."""
    first, merged = {}, []
    # Images that came in with a 3a part (packed) sort first, so the 3a materials keep their own names.
    for image in sorted(bpy.data.images, key=lambda i: (i.packed_file is None, i.name)):
        if image.name in ("Render Result", "Viewer Node") or image.users == 0:
            continue
        key = _pixel_key(image)
        if key in first:
            image.user_remap(first[key])
            merged.append([image.name, first[key].name])
        else:
            first[key] = image
    return merged


def drop_jpeg_alpha_links():
    """The glTF importer wires a base colour image's alpha into the BSDF alpha of a BLEND material
    (ClusterGlass: image alpha times the factor 0.15). A JPEG has no alpha (it reads 1 everywhere), but
    the exporter then writes the image as PNG. Put the same constant on the BSDF instead (1 times the
    factor), so the exporter writes the factor and keeps the JPEG. Any other wiring is an error."""
    dropped = []
    for mat in sorted(bpy.data.materials, key=lambda m: m.name):
        if not mat.use_nodes:
            continue
        tree = mat.node_tree
        for link in list(tree.links):
            node = link.from_node
            if not (node.type == "TEX_IMAGE" and link.from_socket.name == "Alpha" and node.image.file_format == "JPEG"):
                continue
            target, socket = link.to_node, link.to_socket
            tree.links.remove(link)
            if target.type == "BSDF_PRINCIPLED":
                socket.default_value = 1.0
            elif target.type == "MATH" and target.operation == "MULTIPLY" and not any(i.is_linked for i in target.inputs[:2]):
                socket.default_value = 1.0
                value = target.inputs[0].default_value * target.inputs[1].default_value
                out_link = next(l for l in tree.links if l.from_node == target)
                if out_link.to_node.type != "BSDF_PRINCIPLED" or out_link.to_socket.name != "Alpha":
                    raise RuntimeError("%s: image alpha reaches %s, not the BSDF alpha" % (mat.name, out_link.to_socket.name))
                alpha = out_link.to_socket
                tree.links.remove(out_link)
                alpha.default_value = value
            else:
                raise RuntimeError("%s: JPEG alpha goes into %s, which assemble does not know" % (mat.name, target.type))
            dropped.append(mat.name)
    return dropped


def export(outputs, out_dir):
    paths = {}
    for name, objects in outputs.items():
        paths[name] = os.path.join(out_dir, name)
        kit.export_glb(objects, paths[name])
    return paths


def pedal_inputs(shell_json):
    """The three pedals as shell.json lists them: file name and part kinds (rubber pad, metal arm)."""
    pedals = {name: {"file": facts["file"], "parts": facts["parts"]} for name, facts in sorted(shell_json["pedals"].items())}
    if sorted(p["file"] for p in pedals.values()) != sorted(PEDAL_FILES):
        raise RuntimeError("shell.json pedals name %s, expected %s" % (sorted(p["file"] for p in pedals.values()), PEDAL_FILES))
    return pedals


CC0_MAP_NAMES = ["%s_%s.jpg" % (prefix, kind) for prefix in ("Plastic012B_1K-JPG", "Fabric030_1K-JPG", "Fabric034_1K-JPG",
                                                           "Metal011_1K-JPG") for kind in ("Color", "NormalGL", "Roughness")]
CC0_MAP_NAMES += list(RUBBER_MAPS.values())


def cc0_sources(cc0_dir):
    """The photo-scan maps this build reads, by path (for their sha256 in assemble.json)."""
    return [kit.find_file(cc0_dir, name) for name in CC0_MAP_NAMES]


def material_table(light):
    """The materials this build makes, for assemble.json."""
    tints = fabric_tints(light)
    return [
    {"material": "CabinPlastic", "bodies": [b for b, f in BODY_FINISH.items() if f == "plastic"], "source": "ambientCG Plastic012B",
     "tileM": frame.PLASTIC_TILE, "baseColorFactor": [1, 1, 1], "roughnessGainInImage": PLASTIC_ROUGHNESS_GAIN},
    {"material": "HeadlinerFabric", "bodies": ["Headliner", "SunVisorL/R faces looking down"], "source": "ambientCG Fabric030",
     "tileM": frame.FABRIC_TILE, "colorGainInImage": HEADLINER_GAIN, "baseColorFactor": list(tints["down"]),
     "tintFor": "light on a face looking straight down (game_light)"},
    {"material": "SunVisorEdge", "bodies": ["SunVisorL/R faces with normal up > %s" % VISOR_EDGE_ABOVE], "source": "ambientCG Fabric030",
     "tileM": frame.FABRIC_TILE, "colorGainInImage": HEADLINER_GAIN, "baseColorFactor": list(tints["side"]),
     "tintFor": "light on a face looking sideways (game_light)"},
    {"material": "MirrorHousing", "bodies": [b for b, f in BODY_FINISH.items() if f == "mirror"], "source": "ambientCG Plastic012B",
     "tileM": frame.PLASTIC_TILE, "baseColorFactor": [MIRROR_TINT] * 3},
    {"material": "MirrorGlassDark", "bodies": ["MirrorGlass"], "source": "plain 8 px white JPEG",
     "tileM": frame.PLASTIC_TILE, "baseColorFactor": [0.02, 0.022, 0.025], "roughness": 0.05},
    {"material": "Carpet", "bodies": [b for b, f in BODY_FINISH.items() if f == "carpet"], "source": "ambientCG Fabric034",
     "tileM": frame.CARPET_TILE, "baseColorFactor": [CARPET_TINT] * 3},
    {"material": "HoodPaint", "bodies": ["Hood"], "source": "plain 8 px white JPEG", "tileM": TILE_M["paint"],
     "baseColorFactor": list(srgb_hex_to_linear(HOOD_BLUE)), "roughness": 0.35},
    {"material": "PedalRubber", "bodies": ["PedalClutchPad", "PedalBrakePad", "PedalGasPad"], "source": "Poly Haven rubber_tiles 1k",
     "tileM": frame.RUBBER_TILE, "colorGainInImage": RUBBER_GAIN, "baseColorFactor": [1, 1, 1]},
    {"material": "PedalMetal", "bodies": ["PedalClutchArm", "PedalBrakeArm", "PedalGasArm"], "source": "ambientCG Metal011",
     "tileM": frame.METAL_TILE, "baseColorFactor": list(frame.DARK_METAL_TINT), "metallic": 1.0, "roughnessScale": 0.7},
    ]
