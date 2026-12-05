"""Gear lever (knob + shaft, moving) and boot (bends with the lever) from the kryoxshade shifter (CC-BY 4.0).

The source has three meshes: a short tube (the visible shaft), the knob with its long neck, and a
rubber boot whose top hole fits the tube. Here the knob keeps its shape at a real size, the boot is
reshaped so that its collar ends right under the knob on the lever line, and the tube becomes a
plain shaft from inside the collar up into the knob. The collar hole is a true circle 1 mm wider
than the shaft and continues down as a short sleeve with a floor, so nothing shows through it.

In the game the boot bends with the lever (frame.bend_boot); lever_checks.gear_check() proves that fit per gear
and lever_checks.see_through_check() proves that no ray from the driver's eye passes through the collar.
"""
import math

import numpy as np

import frame
import glb_io
import kit
import kit_tex
import lever_checks as checks

SOURCE_GLB = "transmission shift.glb"
SHAFT, KNOB, BOOT = "Untitled", "Untitled.001", "Untitled.002"
KNOB_TRIANGLES = 2400
BOOT_TRIANGLES = 3900
AXIS_SLICES = 12             # the knob is cut in this many slices along its length to find its centre line and width
BOOT_BASE_BAND = 0.05        # bottom share of the boot height that counts as its base
WELD_SOURCE_UNITS = 0.0001   # weld distance before scaling (the source is about three times life size)


def _shortest_turn(a, b):
    """3x3 rotation taking unit vector a onto unit vector b."""
    axis = np.cross(a, b)
    if np.linalg.norm(axis) < 1e-9:
        return np.eye(3)
    return frame.rotation_about(axis, math.acos(float(np.clip(a @ b, -1, 1))))


def _slices(pts, point, direction):
    """Cut a long body in AXIS_SLICES along `direction`: per slice its middle and its two widths across."""
    first, second = checks.across_axes(direction)
    rel = pts - point
    along = rel @ direction
    edges = np.linspace(along.min(), along.max(), AXIS_SLICES + 1)
    middles, widths = [], []
    for low, high in zip(edges[:-1], edges[1:]):
        part = rel[(along >= low) & (along <= high)]
        a, b = part @ first, part @ second
        middles.append(point + direction * (low + high) / 2
                       + first * (a.max() + a.min()) / 2 + second * (b.max() + b.min()) / 2)
        widths.append((np.ptp(a), np.ptp(b)))
    return np.array(middles), np.array(widths)


def _centre_line(pts):
    """Centre line of the knob: a line through the middles of its slices. Returns a point and a unit direction (up)."""
    point = pts.mean(0)
    direction = np.linalg.svd(pts - point)[2][0]
    for _ in range(2):
        direction = direction if direction[2] > 0 else -direction
        middles = _slices(pts, point, direction)[0]
        point = middles.mean(0)
        direction = np.linalg.svd(middles - point)[2][0]
    return point, direction if direction[2] > 0 else -direction


def _widest(pts, point, direction):
    """The widest slice of the knob: its diameter (mean of two widths), both widths, and how far its middle is off the line."""
    middles, widths = _slices(pts, point, direction)
    k = widths.mean(1).argmax()
    off = middles[k] - point
    off = off - direction * (off @ direction)
    return float(widths[k].mean()), widths[k], float(np.linalg.norm(off))


def _lever_turn(direction):
    """Rotations that bring a source direction onto the lever's lean: about the vertical only, and in full."""
    lean = frame.unit(frame.to_blender(frame.LEVER_LEAN))
    turn = frame.rotation_about((0, 0, 1), math.atan2(lean[1], lean[0]) - math.atan2(direction[1], direction[0]))
    return turn, _shortest_turn(turn @ direction, lean) @ turn, lean


def _place_knob(knob, point, direction, scale, rotation, lean, pivot):
    """Put the knob's own centre line on the lever line with its top LEVER_LENGTH from the pivot.

    Returns the lever distance (pivot = 0) of the knob's lower end.
    """
    pts = kit.points(knob)
    along = (pts - point) @ direction
    top = point + direction * along.max()
    kit.set_points(knob, pivot + lean * frame.LEVER_LENGTH + (pts - top) @ rotation.T * scale)
    return frame.LEVER_LENGTH - float(np.ptp(along)) * scale


def _shape_boot(boot, turn, rotation, lean, pivot, scale, knob_low):
    """Reshape the boot between two placements of the source mesh.

    As a base it stands flat on the console under the pivot, widened to BOOT_BASE_DIAMETER.
    As a collar it is fixed to the lever, hole on the lever line, top just under the knob.
    Each vertex is blended from the first at the bottom to the second at the top.
    """
    pts = kit.points(boot)
    hole = kit.boundary_points(boot)
    low = pts[:, 2].min()
    base = pts[pts[:, 2] < low + BOOT_BASE_BAND * (pts[:, 2].max() - low)]
    base_centre = np.array([(base[:, 0].max() + base[:, 0].min()) / 2, (base[:, 1].max() + base[:, 1].min()) / 2, low])
    widen = frame.BOOT_BASE_DIAMETER / (scale * max(np.ptp(base[:, 0]), np.ptp(base[:, 1])))
    base_point = pivot - lean * (frame.BOOT_BASE_BELOW_PIVOT / lean[2])
    as_base = base_point + ((pts - base_centre) * [widen, widen, 1.0]) @ turn.T * scale

    collar = (pts - hole.mean(0)) @ rotation.T * scale
    along = collar @ lean
    across = np.linalg.norm(collar - np.outer(along, lean), axis=1)
    lip = along[across < frame.COLLAR_LIP_RADIUS].max()          # the boot's top, above its hole
    as_collar = pivot + lean * (knob_low - frame.KNOB_ABOVE_COLLAR - lip) + collar

    share = (pts[:, 2] - low) / (hole[:, 2].min() - low)
    weight = frame.smoothstep(0.0, frame.BOOT_RIGID_TOP, share)[:, None]
    kit.set_points(boot, as_base + weight * (as_collar - as_base))


def _round_hole(boot, pivot, lean, radius):
    """Put the corners of the collar hole on a true circle round the lever line, square to it.

    Decimation leaves the hole lopsided. The corners keep their order round the line and are
    spread evenly; boot vertices within COLLAR_BLEND_REACH follow the corners near them, less
    with distance.
    """
    pts = kit.points(boot)
    rim = kit.boundary_indices(boot)
    rel = pts[rim] - pivot
    along = rel @ lean
    first, second = checks.across_axes(lean)
    turn = np.arctan2(rel @ second, rel @ first)
    order = np.argsort(turn)
    even = np.arange(len(rim)) * 2 * math.pi / len(rim)
    start = np.angle(np.exp(1j * (turn[order] - even)).mean())      # the even spread nearest to where the corners are
    spread = np.empty(len(rim))
    spread[order] = start + even
    target = pivot + lean * along.mean() + radius * (np.outer(np.cos(spread), first) + np.outer(np.sin(spread), second))
    distance = np.linalg.norm(pts[:, None, :] - pts[rim][None], axis=2)
    pull = 1.0 / (distance ** 2 + 1e-12)
    follow = 1 - frame.smoothstep(0.0, frame.COLLAR_BLEND_REACH, distance.min(1))
    moved = pts + follow[:, None] * (pull @ (target - pts[rim])) / pull.sum(1, keepdims=True)
    moved[rim] = target
    kit.set_points(boot, moved)


def _lift_collar(boot, pivot, lean, knob_low):
    """Slide the collar along the lever until its top is KNOB_ABOVE_COLLAR under the knob; the folds below stretch."""
    pts = kit.points(boot)
    along, across = checks.along_across(pts, pivot, lean)
    hole = checks.along_across(kit.boundary_points(boot), pivot, lean)[0].mean()
    lift = knob_low - frame.KNOB_ABOVE_COLLAR - along[across < frame.COLLAR_LIP_RADIUS].max()
    weight = frame.smoothstep(hole - 2 * frame.COLLAR_BLEND_REACH, hole - frame.COLLAR_BLEND_REACH, along)
    kit.set_points(boot, pts + np.outer(weight * lift, lean))


def _close_collar(boot, pivot, lean, knob_low):
    """Make the hole round, bring the collar up under the knob, then continue the hole down as a
    sleeve with a floor, so the boot is a closed skin.

    A ray that enters the gap round the shaft from above now ends on the sleeve or on its floor,
    both facing it, whatever side the game draws. Returns the hole's centre and corner count, the
    lowest point of the sleeve (Blender z) and the lever distance of its floor.
    """
    _round_hole(boot, pivot, lean, frame.SHAFT_RADIUS + frame.SHAFT_CLEARANCE)
    _lift_collar(boot, pivot, lean, knob_low)
    rim = kit.boundary_points(boot)
    floor = kit.close_hole_with_sleeve(boot, -lean * frame.COLLAR_SLEEVE_DEPTH)
    return {"centre": rim.mean(0), "corners": len(rim), "lowest": float(floor[:, 2].min()),
            "floorAlong": float(((floor - pivot) @ lean).mean())}


def _make_shaft(shaft, pivot, lean, radius, low, high):
    """Lay the source tube on the lever line as a plain round shaft from `low` to `high` (lever distances)."""
    pts = kit.points(shaft)
    centre = pts.mean(0)
    direction = np.linalg.svd(pts - centre)[2][0]
    direction = direction if direction[2] > 0 else -direction
    rel = pts - centre
    along = rel @ direction
    across = (rel - np.outer(along, direction)) @ _shortest_turn(direction, lean).T
    across = across / np.maximum(np.linalg.norm(across, axis=1, keepdims=True), 1e-9) * radius
    span = (along - along.min()) / np.ptp(along)
    kit.set_points(shaft, pivot + np.outer(low + span * (high - low), lean) + across)


def _dress(shaft, knob, boot, cc0_dir, work_dir):
    """Names, smooth shading, UVs at the textures' tile sizes and the three materials."""
    leather = kit_tex.cc0_texture_set(cc0_dir, work_dir, "Leather031_1K-JPG", 1024)
    metal = kit_tex.cc0_texture_set(cc0_dir, work_dir, "Metal011_1K-JPG", 1024, metallic=1.0)
    for ob, name in ((shaft, "LeverShaft"), (knob, "LeverKnob"), (boot, "GearBoot")):
        ob.name = name
        kit.shade_smooth(ob, 50)
    kit.box_uv(knob, frame.LEATHER_TILE)
    kit.box_uv(boot, frame.LEATHER_TILE)
    kit.box_uv(shaft, frame.METAL_TILE)
    knob.data.materials.append(kit_tex.make_material("LeverKnob", color=(0.75, 0.75, 0.75), textures=leather))
    boot.data.materials.append(kit_tex.make_material("GearBoot", color=(0.6, 0.6, 0.6), textures=leather))
    shaft.data.materials.append(kit_tex.make_material("LeverShaft", color=frame.DARK_METAL_TINT, metallic=1.0,
                                                      textures=metal, roughness_scale=0.7))


def measure(lever_path, boot_path, hole):
    """Lever and boot sizes read back from the exported files (glTF frame). `hole` comes from _close_collar()."""
    pivot = np.array(frame.LEVER_PIVOT)
    lean = frame.unit(frame.LEVER_LEAN)
    lever = glb_io.triangles(lever_path)
    knob = lever[("LeverKnob", "LeverKnob")].reshape(-1, 3)
    shaft = lever[("LeverShaft", "LeverShaft")].reshape(-1, 3)
    boot_triangles = np.concatenate(list(glb_io.triangles(boot_path).values()))
    boot = boot_triangles.reshape(-1, 3)
    diameter, widths, off_line = _widest(knob, pivot, lean)
    knob_along = checks.along_across(knob, pivot, lean)[0]
    shaft_along, shaft_across = checks.along_across(shaft, pivot, lean)
    shaft_radius = float(shaft_across.max())
    gap = checks.collar_gap(boot_triangles, lever[("LeverShaft", "LeverShaft")], pivot, lean,
                     float(shaft_along.min()), float(knob_along.min()))
    return {
        "pivot": list(frame.LEVER_PIVOT),
        "leanDirection": frame.rounded(lean),
        "leanFromVerticalDeg": round(math.degrees(math.acos(lean[1])), 2),
        "knobTop": frame.rounded(pivot + lean * knob_along.max(), 4),
        "knobTopVertex": frame.rounded(knob[knob_along.argmax()], 4),
        "leverLength": round(float(knob_along.max()), 4),
        "knobDiameter": round(diameter, 4),
        "knobWidestSection": frame.rounded(widths, 4),
        "knobCentreOffLeverLine": round(off_line, 4),
        "knobHeight": round(float(np.ptp(knob_along)), 4),
        "knobLowAlongLever": round(float(knob_along.min()), 4),
        "shaftRadius": round(shaft_radius, 4),
        "shaftAlongLever": [round(float(shaft_along.min()), 4), round(float(shaft_along.max()), 4)],
        "bootBaseY": round(float(boot[:, 1].min()), 4),
        "bootTopY": math.floor(hole["lowest"] * 1e4) / 1e4,     # rounded down, so the whole sleeve is at or above it
        "bootHighestY": round(float(boot[:, 1].max()), 4),
        "collarCentre": frame.rounded(frame.to_gltf(hole["centre"]), 4),
        "collarHoleRadius": round(gap["holeRadius"], 4),
        "collarHoleCorners": hole["corners"],
        "collarClearanceMin": round(gap["min"], 5),
        "collarClearanceMax": round(gap["max"], 5),
        "collarClearanceMaxAt": {"alongLever": round(gap["maxAlong"], 5), "turnDeg": round(gap["maxTurnDeg"], 1)},
        "collarClearanceRays": {"cast": gap["rays"], "underShaftEnd": gap["raysBelowShaftEnd"]},
        "collarClearanceMethod": "full sweep: rays out from the lever line every %d deg round it and every %.2f mm "
                                 "along it; per ray the nearest boot hit minus the nearest shaft hit" % (
                                     checks.COLLAR_SWEEP_DEG, checks.COLLAR_SWEEP_STEP * 1000),
        "collarClearanceLimit": frame.COLLAR_CLEARANCE_MAX,
        "collarSleeveFloorAlongLever": round(hole["floorAlong"], 4),
        "bootTopYNote": "lowest point of the collar sleeve; the boot from here up moves rigidly with the lever",
        "bootBend": "per boot vertex: lerp(rest, lever-posed, smoothstep(bootBaseY, bootTopY, y)); "
                    "lever pose = rotation about pivot by Euler(fore, 0, -side, 'XYZ')",
    }


def build(src_dir, cc0_dir, work_dir, lever_path, boot_path):
    parts = kit.import_glb(kit.find_file(src_dir, SOURCE_GLB))
    shaft, knob, boot = parts[SHAFT], parts[KNOB], parts[BOOT]
    for ob in (shaft, knob, boot):
        kit.bake_world(ob)
        kit.weld(ob, WELD_SOURCE_UNITS)
        ob.data.materials.clear()
        kit.drop_uvs(ob)

    point, direction = _centre_line(kit.points(knob))
    scale = frame.KNOB_DIAMETER / _widest(kit.points(knob), point, direction)[0]
    turn, rotation, lean = _lever_turn(direction)
    pivot = frame.to_blender(frame.LEVER_PIVOT)
    knob_low = _place_knob(knob, point, direction, scale, rotation, lean, pivot)
    _shape_boot(boot, turn, rotation, lean, pivot, scale, knob_low)
    kit.decimate_to(knob, KNOB_TRIANGLES)
    kit.decimate_to(boot, BOOT_TRIANGLES)
    kit.cap_hole(knob)          # the knob's lower end was an open ring round the shaft (3a QA r2, D2)
    hole = _close_collar(boot, pivot, lean, knob_low)
    _make_shaft(shaft, pivot, lean, frame.SHAFT_RADIUS,
                hole["floorAlong"] + frame.SHAFT_ABOVE_SLEEVE_FLOOR, knob_low + frame.SHAFT_INTO_KNOB)
    _dress(shaft, knob, boot, cc0_dir, work_dir)
    # Single-sided: the boot and the knob are closed skins (the knob's lower ring has a flat cap the
    # shaft passes through), and the shaft's own open ends are inside the knob and the collar sleeve.
    kit.export_glb([shaft, knob], lever_path)
    kit.export_glb([boot], boot_path)

    facts = measure(lever_path, boot_path, hole)
    facts.update({"sourceLeanFromVerticalDeg": round(math.degrees(math.acos(direction[2])), 1),
                  "sourceScale": round(float(scale), 5)})
    return facts
