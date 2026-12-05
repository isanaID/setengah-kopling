"""Fit checks of the gear lever and boot on the exported files (glTF frame), split from part_lever.py in Task 3c.

collar_gap: the full sweep of the gap round the shaft. see_through_check: does anything show
through the collar from the eye (back faces count as see-through, the game draws one side only).
gear_check: the boot bent per gear (Ruling 16) against the shaft and the knob.
"""
import math

import numpy as np

import frame
import glb_io
import sight

SHAFT_LINES = 8              # lines along the shaft surface tested against the boot, plus the centre line
COLLAR_SWEEP_DEG = 1         # the gap round the shaft is measured on rays this far apart round the lever line
COLLAR_SWEEP_STEP = 0.00025  # and this far apart along it


def across_axes(direction):
    """Two unit vectors square to `direction` and to each other."""
    first = frame.unit(np.cross(direction, [0.0, 1.0, 0.0] if abs(direction[1]) < 0.9 else [1.0, 0.0, 0.0]))
    return first, np.cross(direction, first)


def along_across(points_gltf, pivot, lean):
    rel = np.asarray(points_gltf, dtype=float) - pivot
    along = rel @ lean
    return along, np.linalg.norm(rel - np.outer(along, lean), axis=1)


def collar_gap(boot_triangles, shaft_triangles, pivot, lean, low, high):
    """Smallest and largest gap between the shaft and the boot all round the lever line (glTF frame).

    A full sweep: rays go straight out from the lever line every COLLAR_SWEEP_DEG round it and every
    COLLAR_SWEEP_STEP along it, from just above the shaft's lower end `low` to just under the top of
    the collar (or `high`, the knob's lower end, if that is lower). Per ray the gap is the nearest boot
    hit minus the nearest shaft hit, so the flat faces of the polygonal shaft count; rays under the
    shaft's slanted lower end, which meet no shaft, give no gap. Returns the least
    and greatest gap, the lever distance and turn (deg) of the greatest, and the widest boot radius met
    (the hole radius). Fails when a ray misses the boot.
    """
    near = boot_triangles[(along_across(boot_triangles.reshape(-1, 3), pivot, lean)[1]
                           .reshape(-1, 3) < frame.COLLAR_LIP_RADIUS).any(1)]
    along, across = along_across(near.reshape(-1, 3), pivot, lean)
    top = min(high, float(along[across < frame.COLLAR_LIP_RADIUS].max()))
    first, second = across_axes(lean)
    turns = np.radians(np.arange(0, 360, COLLAR_SWEEP_DEG))
    dirs = np.outer(np.cos(turns), first) + np.outer(np.sin(turns), second)
    levels = np.arange(low + COLLAR_SWEEP_STEP, top - COLLAR_SWEEP_STEP / 2, COLLAR_SWEEP_STEP)
    boot = np.array([sight.ray_distance(pivot + lean * level, dirs, near) for level in levels])
    if not np.isfinite(boot).all():
        raise RuntimeError("the boot does not surround the shaft: %d of %d rays miss the boot" % (
            int((~np.isfinite(boot)).sum()), boot.size))
    shaft = np.array([sight.ray_distance(pivot + lean * level, dirs, shaft_triangles) for level in levels])
    gaps = np.where(np.isfinite(shaft), boot - shaft, np.nan)      # the shaft's lower end is cut slanted
    level, turn = np.unravel_index(np.nanargmax(gaps), gaps.shape)
    return {"min": float(np.nanmin(gaps)), "max": float(np.nanmax(gaps)), "maxAlong": float(levels[level]),
            "maxTurnDeg": float(np.degrees(turns[turn])), "holeRadius": float(boot.max()),
            "rays": int(boot.size), "raysBelowShaftEnd": int((~np.isfinite(shaft)).sum())}


def collar_problems(facts):
    """The gap round the shaft must be open everywhere and nowhere wider than COLLAR_CLEARANCE_MAX."""
    if 0 < facts["collarClearanceMin"] and facts["collarClearanceMax"] <= frame.COLLAR_CLEARANCE_MAX:
        return []
    return ["collar hole: clearance round the shaft is %.2f to %.2f mm, allowed 0 to %.1f mm" % (
        facts["collarClearanceMin"] * 1000, facts["collarClearanceMax"] * 1000, frame.COLLAR_CLEARANCE_MAX * 1000)]


def _view_disc(eye, centre):
    """A grid of points on a disc round `centre`, square to the line from the eye."""
    first, second = across_axes(frame.unit(centre - np.asarray(eye)))
    steps = np.arange(-frame.COLLAR_VIEW_RADIUS, frame.COLLAR_VIEW_RADIUS, frame.COLLAR_VIEW_STEP)
    a, b = (grid.ravel() for grid in np.meshgrid(steps, steps))
    inside = a * a + b * b <= frame.COLLAR_VIEW_RADIUS ** 2
    return centre + np.outer(a[inside], first) + np.outer(b[inside], second)


def see_through_check(lever_path, boot_path, facts):
    """In every gear, from the driver's eye and from the glance-down eye: does anything show through the collar?

    The lever is posed and the boot bent as in the game. Rays go from the eye to a disc of points
    round the collar. Every material here is single-sided, so the game skips a back face: a ray
    whose nearest face is a back face shows whatever lies behind it (the inside of the boot, or the
    background). Per gear and eye: rays cast, rays that meet back faces only (they show the
    background) and rays whose nearest face is a back face. Both counts must be 0; a boot with
    flipped normals fails on the second.
    """
    pivot = np.array(facts["pivot"])
    boot = np.concatenate(list(glb_io.triangles(boot_path).values())).reshape(-1, 3)
    lever = np.concatenate(list(glb_io.triangles(lever_path).values())).reshape(-1, 3)
    rows, problems = {}, []
    for gear in frame.GATE:
        rotation = frame.lever_rotation(*frame.lever_tilt(gear))
        bent = frame.bend_boot(boot, pivot, rotation, facts["bootBaseY"], facts["bootTopY"])
        scene = np.concatenate([bent, frame.pose_about(lever, pivot, rotation)]).reshape(-1, 3, 3)
        centre = frame.pose_about(np.array(facts["collarCentre"]), pivot, rotation)
        rows[gear] = {}
        for name, eye in (("eye", frame.EYE), ("glanceEye", frame.GLANCE_EYE)):
            front, back, back_first = sight.ray_faces(eye, _view_disc(eye, centre), scene)
            row = {"rays": len(front), "showBackground": int((back & ~front).sum()),
                   "backFaceNearest": int(back_first.sum())}
            rows[gear][name] = row
            if row["showBackground"] or row["backFaceNearest"]:
                problems.append("gear %s, %s: of %d rays %d see through the collar and %d meet a back face first" % (
                    gear, name, len(front), row["showBackground"], row["backFaceNearest"]))
    return rows, problems


def gear_check(boot_path, facts):
    """Pose the lever for every gear, bend the exported boot the way the game will, and measure the fit.

    Per gear: how many of the shaft's lines cut the bent boot (must be 0), the smallest gap between
    the shaft and the boot along the shaft (must be > 0), and the gap from the top of the collar to
    the knob's lower end (must be 0..KNOB_ON_COLLAR_MAX_GAP).
    """
    pivot = np.array(facts["pivot"])
    lean = np.array(facts["leanDirection"])
    low, high = facts["shaftAlongLever"][0], facts["knobLowAlongLever"]
    boot = np.concatenate(list(glb_io.triangles(boot_path).values()))
    first, second = across_axes(lean)
    turns = np.arange(SHAFT_LINES) * 2 * math.pi / SHAFT_LINES
    offsets = np.vstack([np.zeros(3), facts["shaftRadius"] * (np.outer(np.cos(turns), first) + np.outer(np.sin(turns), second))])
    rows, problems = {}, []
    for gear in frame.GATE:
        rotation = frame.lever_rotation(*frame.lever_tilt(gear))
        bent = frame.bend_boot(boot.reshape(-1, 3), pivot, rotation, facts["bootBaseY"], facts["bootTopY"])
        starts = frame.pose_about(pivot + lean * low + offsets, pivot, rotation)
        ends = frame.pose_about(pivot + lean * high + offsets, pivot, rotation)
        cuts = int(sight.segments_hit(starts, ends, bent.reshape(-1, 3, 3)).sum())
        along, across = along_across(bent, pivot, rotation @ lean)
        clearance = float(across[(along > low) & (along < high)].min()) - facts["shaftRadius"]
        knob_gap = high - float(along[across < frame.COLLAR_LIP_RADIUS].max())
        rows[gear] = {"shaftLinesCuttingBoot": cuts, "shaftClearance": round(clearance, 4),
                      "knobAboveCollar": round(knob_gap, 4)}
        if cuts or clearance <= 0 or not 0 <= knob_gap <= frame.KNOB_ON_COLLAR_MAX_GAP:
            problems.append("gear %s: %s" % (gear, rows[gear]))
    return rows, problems
