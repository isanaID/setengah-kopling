"""Instrument cluster from cephei's Car Dashboard (CC-BY 3.0): real size, tilted to the eye, glTF materials.

The source uses Cycles node materials. Here they become plain Principled materials:
the dial artwork is flattened into one PNG (with the two counter windows cut out by alpha),
the warning lamps become dark tinted icons (off), and the rest gets the dark plastic (cluster_dress.py).
"""
import math
import os

import bpy
import numpy as np
from mathutils import Matrix, Vector

import frame
import cluster_dress as dress
import kit
import kit_tex

SOURCE_BLEND = "dashboard_blendswap.blend"
DIAL_ART = "dashboardFull.png"
ICON_MASK = "iconsMask.png"
LEFT_OUT = {"Plane", "Plane.001", "Plane.003"}          # backdrop and leather hood; the shell makes the hood
GLASS = "GlassCover"
BIG_DIALS = {"rpm": "Tach", "speedo": "Speedometer"}
NEEDLE_NAMES = {"Tach": "NeedleRpm", "Speedometer": "NeedleSpeedo", "Gas": "NeedleFuel",
                "Water": "NeedleTemp", "Oil": "NeedleOil", "Voltage": "NeedleVolt"}
ATLAS_SIZE = (2048, 1024)
FACE_BASE_SRGB = 0.15                                    # dark dial face under the white marks
ICON_GROUND, ICON_LIFT = 0.15, 0.85                      # lamp sheet: dim ground plus this much where an icon is
UV_FIT_TOLERANCE = 2e-3                                  # dial UVs must be a flat projection within this
MARK_RING_FROM = 0.9                                     # white pixels beyond this share of the largest radius are the tick ring
WINDOW_SHARE_MAX = 0.3                                   # the counter windows are at most this share of the dial art
# Circle.009 is the long lamp strip: wide, but flat, so one subdivision level is enough for it too.
SMALL_PARTS = ("Circle.009",)


# --- reading the source ------------------------------------------------------

def _world_points(ob):
    return np.array([ob.matrix_world @ v.co for v in ob.data.vertices])


def _pivot(ob):
    return np.array(ob.matrix_world.translation)


def _uv_fit(face):
    """Affine map from source (x, z) on the dial face to UV, and the UV box the face covers."""
    mesh = face.data
    layer = mesh.uv_layers["UVMap"]
    world = _world_points(face)
    rows = np.array([[world[l.vertex_index][0], world[l.vertex_index][2], 1.0] for l in mesh.loops])
    uvs = np.array([layer.data[i].uv[:] for i in range(len(mesh.loops))])
    fit, _res, _rank, _sv = np.linalg.lstsq(rows, uvs, rcond=None)
    if np.abs(rows @ fit - uvs).max() > UV_FIT_TOLERANCE:
        raise RuntimeError("%s: dial UVs are not a flat projection" % face.name)
    return fit, uvs.min(0), uvs.max(0)


def _mark_angles(art, face, pivot):
    """Clockwise-from-12 angles (deg) of the first and last white mark on a dial, as the driver reads it."""
    fit, uv_lo, uv_hi = _uv_fit(face)
    height, width = art.shape[:2]
    rows, cols = np.nonzero((art[..., 3] > 0.5) & (art[..., :3].min(2) > 0.8))
    uv = np.stack([(cols + 0.5) / width, (rows + 0.5) / height], 1)
    inside = np.all((uv >= uv_lo) & (uv <= uv_hi), 1)
    xz = (uv[inside] - fit[2]) @ np.linalg.inv(fit[:2])
    dx, dz = xz[:, 0] - pivot[0], xz[:, 1] - pivot[2]
    radius = np.hypot(dx, dz)
    ring = radius > MARK_RING_FROM * radius.max()
    bins = np.zeros(1440, dtype=bool)                    # quarter-degree bins
    bins[(np.degrees(np.arctan2(dx[ring], dz[ring])) % 360 * 4).astype(int) % 1440] = True
    filled = np.nonzero(bins)[0]
    gaps = np.diff(np.concatenate([filled, [filled[0] + 1440]]))
    filled = np.roll(filled, -(gaps.argmax() + 1))       # start right after the big gap at the bottom
    steps = (filled - filled[0]) % 1440                   # rising offsets from the first filled bin
    runs = np.split(steps, np.nonzero(np.diff(steps) > 1)[0] + 1)
    if len(runs) == 1:                                    # one unbroken arc: use its two ends
        zero, end = filled[0] / 4, (filled[0] + steps[-1]) / 4
    else:                                                 # separate ticks: use the middle of the first and last
        zero, end = (filled[0] + runs[0].mean() + 0.5) / 4, (filled[0] + runs[-1].mean() + 0.5) / 4
    return zero % 360, end % 360, float(radius.max())


def _bake_emit(ob, material, image):
    """Bake the material's emission into `image` through the object's UVMap layer."""
    ob.data.uv_layers.active = ob.data.uv_layers["UVMap"]
    ob.data.uv_layers["UVMap"].active_render = True
    target = material.node_tree.nodes.new("ShaderNodeTexImage")
    target.image = image
    target.select = True
    material.node_tree.nodes.active = target
    originals = [slot.material for slot in ob.material_slots]
    for slot in ob.material_slots:
        slot.material = material
    bpy.ops.object.select_all(action="DESELECT")
    ob.select_set(True)
    bpy.context.view_layer.objects.active = ob
    bpy.ops.object.bake(type="EMIT", margin=0, use_clear=False)
    for slot, original in zip(ob.material_slots, originals):
        slot.material = original


def _window_mask(faces):
    """True where the source material is see-through (the two counter windows), in dial-art UV space."""
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.samples = 1
    source = bpy.data.materials["DashboardGauges"]
    tree = source.node_tree
    see_through = next(l for l in tree.links if l.from_node.type == "BSDF_TRANSPARENT")
    shown_when_mask_is_one = list(see_through.to_node.inputs).index(see_through.to_socket) == 2

    def bake(use_mask):
        mat = source.copy()
        nodes, links = mat.node_tree.nodes, mat.node_tree.links
        emit = nodes.new("ShaderNodeEmission")
        if use_mask:
            mask = next(n for n in nodes if n.type == "TEX_IMAGE" and n.image and n.image.name.startswith("rectangleMask"))
            links.new(mask.outputs["Alpha"], emit.inputs["Color"])
        links.new(emit.outputs["Emission"], next(n for n in nodes if n.type == "OUTPUT_MATERIAL").inputs["Surface"])
        image = bpy.data.images.new("bake", ATLAS_SIZE[0], ATLAS_SIZE[1], alpha=False)
        image.colorspace_settings.name = "Non-Color"
        for face in faces:
            _bake_emit(face, mat, image)
        return kit_tex.image_array(image)[..., 0] > 0.5

    covered, masked = bake(False), bake(True)
    window = covered & (masked if shown_when_mask_is_one else ~masked)
    if not 0 < window.sum() < WINDOW_SHARE_MAX * covered.sum():
        raise RuntimeError("counter window mask looks wrong: %d of %d texels" % (window.sum(), covered.sum()))
    return window


# --- textures and materials --------------------------------------------------

def _half_size(pixels):
    """Halve an RGBA image, averaging colour weighted by alpha."""
    alpha = pixels[..., 3:4]
    stacked = np.concatenate([pixels[..., :3] * alpha, alpha], 2)
    h, w = stacked.shape[:2]
    small = stacked.reshape(h // 2, 2, w // 2, 2, 4).mean((1, 3))
    return small


def _write_dial_art(art_premultiplied, window, path):
    """White/red/yellow marks over a dark face, alpha 0 in the counter windows."""
    alpha = art_premultiplied[..., 3:4]
    out = np.ones(art_premultiplied.shape, dtype=np.float32)
    out[..., :3] = FACE_BASE_SRGB * (1 - alpha) + art_premultiplied[..., :3]
    out[..., 3] = np.where(window, 0.0, 1.0)
    kit_tex.save_array(out, path)


def _write_lamp_icons(src_dir, path):
    """Icon sheet for the lamps: bright icon shapes on a dim ground; the material tint makes them dark."""
    mask = kit_tex.load_pixels(kit.find_file(src_dir, ICON_MASK), 512)
    out = np.ones(mask.shape, dtype=np.float32)
    out[..., :3] = ICON_GROUND + ICON_LIFT * (1 - mask[..., :3])
    kit_tex.save_array(out, path)


# --- geometry ----------------------------------------------------------------

def _lighten_modifiers(ob):
    """Keep triangle counts sane: small parts need less subdivision, the glass needs no thickness."""
    small = ob.name.endswith("StopPin") or ob.name in SMALL_PARTS or dress.is_hand(ob)
    for mod in list(ob.modifiers):
        if mod.type == "SUBSURF":
            mod.levels = 1 if small else min(mod.levels, 2)
        if mod.type == "SOLIDIFY" and ob.name == GLASS:
            ob.modifiers.remove(mod)


def _rest_pose(hand, zero_deg):
    """Turn a needle about its own pivot (source Y axis) so its tip points at the zero mark."""
    pivot = _pivot(hand)
    rel = _world_points(hand) - pivot
    tip = rel[np.hypot(rel[:, 0], rel[:, 2]).argmax()]
    turn = math.radians(zero_deg) - math.atan2(tip[0], tip[2])
    here = Matrix.Translation(pivot)
    hand.matrix_world = here @ Matrix.Rotation(turn, 4, "Y") @ here.inverted() @ hand.matrix_world


def _to_car_frame(rpm_pivot, speedo_pivot, face_y):
    """Source -> Blender car frame: turn to face the driver, scale, tilt to the dial normal, move to the dials.

    The size comes from the two dial centres in frame.py: the source is scaled until its two big
    dials are as far apart as those.
    """
    centre_src = (rpm_pivot + speedo_pivot) / 2
    centre_src[1] = face_y
    spacing = np.linalg.norm(np.subtract(frame.DIAL_RPM, frame.DIAL_SPEEDO))
    scale = spacing / np.linalg.norm(rpm_pivot - speedo_pivot)
    normal = frame.to_blender(frame.DIAL_NORMAL)
    centre = frame.to_blender((np.array(frame.DIAL_RPM) + np.array(frame.DIAL_SPEEDO)) / 2)
    return (Matrix.Translation(centre) @ Matrix.Rotation(math.atan2(normal[2], normal[1]), 4, "X")
            @ Matrix.Rotation(math.pi, 4, "Z") @ Matrix.Scale(scale, 4) @ Matrix.Translation(-centre_src)), scale


def _gltf_point(matrix, p):
    return frame.rounded(frame.to_gltf(matrix @ Vector(p)))


def dial_plane_axes():
    """Unit vectors in the dial face (glTF frame): across (+x, the driver's left) and up."""
    across = np.array([1.0, 0.0, 0.0])
    up = frame.unit(np.cross(frame.DIAL_NORMAL, across))
    return across, up if up[1] > 0 else -up


# --- build steps -------------------------------------------------------------

def _read_source(src_dir, work_dir, hands, faces):
    """Facts taken from the untouched source, and the two textures written to work_dir."""
    art = _half_size(kit_tex.load_pixels(kit.find_file(src_dir, DIAL_ART)))
    straight = art.copy()
    straight[..., :3] /= np.maximum(art[..., 3:4], 1e-6)
    window = _window_mask([faces["Tach"], faces["Speedometer"]])
    _write_dial_art(art, window, os.path.join(work_dir, "cluster-dials.png"))
    _write_lamp_icons(src_dir, os.path.join(work_dir, "cluster-lamp-icons.png"))
    face_y = float(_world_points(faces["Tach"])[:, 1].mean())
    return {
        "marks": {key: _mark_angles(straight, faces[key], _pivot(hands[key])) for key in hands},
        "face_y": face_y,
        "face_half_width": float(np.ptp(_world_points(faces["Tach"])[:, 0]) / 2),
        "pivots": {key: np.array([_pivot(h)[0], face_y, _pivot(h)[2]]) for key, h in hands.items()},
    }


def _prepare_meshes(meshes, made, to_car):
    for ob in meshes.values():
        _lighten_modifiers(ob)
        kit.apply_modifiers(ob)
        kit.bake_world(ob)
        dress.swap_materials(ob, made)
        dress.keep_only_uvmap(ob)
        kit.transform_mesh(ob, to_car)
        dress.plastic_uvs(ob)
        kit.shade_smooth(ob, 40)


def _group(meshes, hands, pivots, to_car):
    """Join the static parts into Cluster (plastic and ring) and ClusterFaces (dial faces and lamps, with the art's UVs).

    Each needle becomes its own object with its origin on its dial pivot.
    """
    static = [ob for n, ob in meshes.items() if n != GLASS and not dress.is_hand(ob)]
    two_sided = kit.choose_sides(static + [meshes[GLASS]] + list(hands.values()), frame.to_blender(frame.EYE))
    textured = [ob for ob in static if dress.uses_texture(ob)]
    plain = [ob for ob in static if not dress.uses_texture(ob)]
    faces = kit.join(textured, "ClusterFaces")
    body = kit.join(plain, "Cluster")
    glass = meshes[GLASS]
    glass.name = "ClusterGlass"
    needles = []
    for key, hand in hands.items():
        hand.name = NEEDLE_NAMES[key]
        pivot_car = to_car @ Vector(pivots[key])
        kit.transform_mesh(hand, Matrix.Translation(-pivot_car))
        hand.location = pivot_car
        needles.append(hand)
    return [body, faces, glass], needles, two_sided


def _gauge_windows(faces, source, to_car, scale):
    """What must be readable of each gauge, as a flat ellipse in the dial plane (glTF frame).

    Big dials: a circle about the needle pivot out to just past the tick ring. Small gauges: the whole face.
    """
    across, up = dial_plane_axes()
    windows = {}
    for key, face in faces.items():
        if key in BIG_DIALS.values():
            radius = source["marks"][key][2] * scale * frame.MARK_RING_MARGIN
            windows[NEEDLE_NAMES[key]] = {"center": _gltf_point(to_car, source["pivots"][key]),
                                          "radiusAcross": round(radius, 5), "radiusUp": round(radius, 5)}
            continue
        pts = np.array([frame.to_gltf(to_car @ Vector(p)) for p in _world_points(face)])
        a, b = pts @ across, pts @ up
        middle = pts.mean(0) + across * ((a.max() + a.min()) / 2 - a.mean()) + up * ((b.max() + b.min()) / 2 - b.mean())
        windows[NEEDLE_NAMES[key]] = {"center": frame.rounded(middle), "radiusAcross": round(np.ptp(a) / 2, 5),
                                      "radiusUp": round(np.ptp(b) / 2, 5)}
    return windows


def _manifest(source, to_car, scale, statics, windows, two_sided):
    cluster_pts = np.array([frame.to_gltf(p) for ob in statics for p in kit.points(ob)])
    angles = frame.elevation_deg_from_eye(cluster_pts)
    marks, pivots = source["marks"], source["pivots"]

    def dial(key):
        zero, last, mark_radius = marks[key]
        return {"center": _gltf_point(to_car, pivots[key]), "normal": list(frame.DIAL_NORMAL),
                "radius": round(source["face_half_width"] * scale, 5), "markRingRadius": round(mark_radius * scale, 5),
                "zeroMarkDeg": round(zero, 2), "lastMarkDeg": round(last, 2),
                "sweepDeg": round((last - zero) % 360, 2)}

    return {
        "dials": {name: dial(key) for name, key in BIG_DIALS.items()},
        "cluster": {"sourceScale": round(float(scale), 6),
                    "worstSightlineDeg": round(float(angles.max()), 2),
                    "sightlineFloorDeg": frame.SIGHTLINE_FLOOR_DEG,
                    "anglesAre": "clockwise from 12 o'clock as the driver reads the dial",
                    "gaugeWindows": windows, "twoSidedMeshes": two_sided},
        "needles": {NEEDLE_NAMES[key]: {"pivot": _gltf_point(to_car, pivots[key]),
                                        "axis": frame.rounded(-np.array(frame.DIAL_NORMAL)),
                                        "restDeg": round(marks[key][0], 2), "endDeg": round(marks[key][1], 2)}
                    for key in marks},
        "needleNote": "A positive right-handed rotation about a needle's axis turns it clockwise as the driver "
                      "sees it, the same convention as the wheel. The axis points away from the driver.",
    }


def _check_dials(manifest):
    """The placed dial centres must sit on the constants in frame.py."""
    for name, wanted in (("rpm", frame.DIAL_RPM), ("speedo", frame.DIAL_SPEEDO)):
        miss = np.linalg.norm(np.subtract(manifest["dials"][name]["center"], wanted))
        if miss > frame.DIAL_PLACE_TOLERANCE:
            raise RuntimeError("%s dial centre is %.2f mm off frame.py" % (name, miss * 1000))


def build(src_dir, cc0_dir, work_dir, cluster_path, needles_path):
    loaded = kit.append_objects(kit.find_file(src_dir, SOURCE_BLEND))
    meshes = {n: ob for n, ob in loaded.items() if ob.type == "MESH" and n not in LEFT_OUT}
    hands = {n[:-4]: ob for n, ob in meshes.items() if dress.is_hand(ob)}
    faces = {n[:-8]: ob for n, ob in meshes.items() if dress.is_face(ob)}

    source = _read_source(src_dir, work_dir, hands, faces)
    made = dress.materials(cc0_dir, work_dir)
    for key, hand in hands.items():
        _rest_pose(hand, source["marks"][key][0])
    to_car, scale = _to_car_frame(source["pivots"]["Tach"], source["pivots"]["Speedometer"], source["face_y"])
    windows = _gauge_windows(faces, source, to_car, scale)
    _prepare_meshes(meshes, made, to_car)
    statics, needles, two_sided = _group(meshes, hands, source["pivots"], to_car)
    kit.export_glb(statics, cluster_path)
    kit.export_glb(needles, needles_path)
    manifest = _manifest(source, to_car, scale, statics, windows, two_sided)
    _check_dials(manifest)
    return manifest
