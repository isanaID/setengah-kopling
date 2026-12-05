"""The shell checks of task 3b: file facts, sightline, cluster visibility, wheel sweep, lever and boot, seats and
cluster clearances, A-pillar widths. Each returns plain numbers for shell.json; gates.py decides pass or fail."""
import hashlib
import math
import os

import numpy as np

import frame
import glb_io
import shell_geom as geom
import sight

SIGHTLINE_BODIES = ("Dash", "Binnacle", "Hood")
SIGHTLINE_DEFINITION = (
    "worstDeg = the largest atan2(y - eyeY, z - eyeZ) over every vertex of the body: the angle in the car's "
    "vertical y-z plane, as the S1 brief prescribed (atan((y - 1.22) / (z + 0.10)), sample-brief.md). "
    "trueElevation = atan2(y - eyeY, horizontal distance), the angle above the horizontal plane. "
    "views.* = per head yaw (0, +63 toward +x, -63) the largest angle in that camera's vertical plane, "
    "atan2(y - eyeY, depth along the yawed forward), over vertices inside its horizontal field of view, "
    "with the true elevation of that point. Only Dash and Binnacle are gated (Ruling 20).")
VIEW_YAWS = {"yaw0": 0.0, "yawPlus63": float(frame.LOOK_YAW_DEG), "yawMinus63": -float(frame.LOOK_YAW_DEG)}
HALF_HFOV_DEG = math.degrees(math.atan(math.tan(math.radians(geom.FOV_DEG / 2)) * geom.SCREEN[0] / geom.SCREEN[1]))
SWEPT_GAP_NOTE = (
    "wheelSweptAboutAxis is sampled, not refined: the wheel surface every 1 mm with its (along, radius) points "
    "rounded to a 0.5 mm grid, the shell every 2 mm. The rounding can make a gap read up to 0.36 mm small; "
    "missed nearest points can only make it read larger, by up to about the sample spacing (Task 3c item 8c: "
    "2.0 mm reported where about 2.2 mm is true)")
RIM_REACH = 0.19                 # a little over the rim radius (WHEEL_OUTER_DIAMETER / 2 = 0.185)


def file_facts(path):
    with open(path, "rb") as f:
        data = f.read()
    meshes = geom.load(path)
    materials = {}
    for node, material in glb_io.triangles(path):
        materials.setdefault(node, []).append(material)
    lo, hi = geom.bbox(geom.merged(meshes))
    return {"bytes": len(data), "sha256": hashlib.sha256(data).hexdigest(),
            "triangles": int(sum(len(t) for t in meshes.values())), "bboxMin": geom.r6(lo), "bboxMax": geom.r6(hi),
            "bodies": {name: {"triangles": int(len(t)), "materials": materials[name],
                              "bboxMin": geom.r6(t.reshape(-1, 3).min(0)),
                              "bboxMax": geom.r6(t.reshape(-1, 3).max(0))} for name, t in meshes.items()}}


def true_elevation_deg(points):
    rel = np.asarray(points, dtype=float) - np.array(frame.EYE)
    return np.degrees(np.arctan2(rel[:, 1], np.hypot(rel[:, 0], rel[:, 2])))


def view_worst(points, yaw_deg):
    """Highest point in the vertical plane of a camera turned by yaw_deg, among points in its horizontal field."""
    yaw = math.radians(yaw_deg)
    rel = points - np.array(frame.EYE)
    depth = rel @ np.array([math.sin(yaw), 0.0, math.cos(yaw)])
    across = rel @ np.array([-math.cos(yaw), 0.0, math.sin(yaw)])
    inside = (depth > 0) & (np.degrees(np.abs(np.arctan2(across, depth))) <= HALF_HFOV_DEG)
    if not inside.any():
        return None
    angles = np.where(inside, np.degrees(np.arctan2(rel[:, 1], depth)), -np.inf)
    worst = int(angles.argmax())
    return {"worstDeg": round(float(angles[worst]), 3), "at": geom.r6(points[worst]),
            "trueElevationDeg": round(float(true_elevation_deg(points[worst:worst + 1])[0]), 3)}


def sightline(shell, floor_deg, gated):
    out = {}
    for body in SIGHTLINE_BODIES:
        pts = shell[body].reshape(-1, 3)
        angles = frame.elevation_deg_from_eye(pts)
        worst = int(angles.argmax())
        true = true_elevation_deg(pts)
        high = int(true.argmax())
        out[body] = {"worstDeg": round(float(angles[worst]), 3), "at": geom.r6(pts[worst]), "gated": body in gated,
                     "underFloor": bool(angles[worst] <= floor_deg),
                     "trueElevationWorst": {"deg": round(float(true[high]), 3), "at": geom.r6(pts[high])},
                     "views": {name: view_worst(pts, yaw) for name, yaw in VIEW_YAWS.items()}}
    return out


def cluster_visibility(shell, parts_dir, wheel, manifest):
    """Share of each gauge window and lamp the eye sees past the shell and the wheel (the cluster itself not counted)."""
    occluders = np.concatenate([geom.merged(shell), wheel])
    normal = np.array(manifest["dials"]["rpm"]["normal"])
    across = np.array([1.0, 0.0, 0.0])
    up = np.cross(across, normal)
    up = up if up[1] > 0 else -up
    out = {}
    for name, window in manifest["cluster"]["gaugeWindows"].items():
        pts = sight.disc_points(window["center"], across, up, window["radiusAcross"], window["radiusUp"], 400)
        out[name] = round(float(1 - sight.hidden_from(frame.EYE, pts, occluders).mean()), 4)
    for (node, material), tris in glb_io.triangles(os.path.join(parts_dir, "cluster.glb")).items():
        if material.startswith("ClusterLamp"):
            pts = geom.sample(tris, 0.001)
            out[material] = round(float(1 - sight.hidden_from(frame.EYE, pts, occluders).mean()), 4)
    return out


def swept_wheel_gap(shell, wheel, manifest):
    """Gap from each shell body to the solid the wheel sweeps when it turns, measured in the (along, radius) plane."""
    pivot, axis = np.array(manifest["wheel"]["pivot"]), np.array(manifest["wheel"]["axis"])

    def meridian(points):
        rel = points - pivot
        along = rel @ axis
        return np.stack([along, np.linalg.norm(rel - np.outer(along, axis), axis=1)], 1)

    cloud = np.unique(np.round(meridian(geom.sample(wheel, 0.001)) / 0.0005).astype(np.int64), axis=0) * 0.0005
    box_lo, box_hi = pivot - (RIM_REACH + geom.REACH), pivot + (RIM_REACH + geom.REACH)
    out = {}
    for body, tris in shell.items():
        near = geom.near_box(tris, box_lo, box_hi, 0)
        if not len(near):
            continue
        pts = meridian(geom.sample(near, lo=box_lo, hi=box_hi))
        pts = pts[(pts[:, 0] > cloud[:, 0].min() - geom.REACH) & (pts[:, 0] < cloud[:, 0].max() + geom.REACH)
                  & (pts[:, 1] < cloud[:, 1].max() + geom.REACH)]
        best = np.inf
        for first in range(0, len(pts), 2000):
            best = min(best, float(np.linalg.norm(pts[first:first + 2000, None, :] - cloud[None], axis=2).min()))
        if best <= geom.REACH:
            out[body] = {"gapMm": geom.mm(best), "touches": bool(best < 0.001)}
    return out


def posed_lever_and_boot(lever, boot, facts, gear):
    """The lever turned for a gear about its pivot, and the boot bent after it (Ruling 16)."""
    pivot = np.array(facts["pivot"])
    rotation = frame.lever_rotation(*frame.lever_tilt(gear))
    lever_posed = frame.pose_about(lever.reshape(-1, 3), pivot, rotation).reshape(-1, 3, 3)
    boot_posed = frame.bend_boot(boot.reshape(-1, 3), pivot, rotation, facts["bootBaseY"], facts["bootTopY"])
    return lever_posed, boot_posed.reshape(-1, 3, 3)


def lever_and_boot(shell, lever, boot, facts):
    """Per shell body near the lever and boot: the smallest gap over the 8 gears with its gear, and separately the
    most cutting edges with their gear."""
    worst = {}
    for gear in frame.GATE:
        posed = np.concatenate(posed_lever_and_boot(lever, boot, facts, gear))
        for body, tris in shell.items():
            d, n = geom.gap(tris, posed)
            if d is None:
                continue
            record = worst.setdefault(body, {"gapMm": None, "gear": None, "cuttingEdges": 0, "cuttingGear": None})
            if record["gapMm"] is None or geom.mm(d) < record["gapMm"]:
                record.update(gapMm=geom.mm(d), gear=gear)
            if n > record["cuttingEdges"]:
                record.update(cuttingEdges=n, cuttingGear=gear)
    return worst


def static_parts(shell, parts_dir):
    out = {}
    for label, names in (("seats", ["seats.glb"]), ("cluster", ["cluster.glb", "cluster-needles.glb"])):
        part = np.concatenate([geom.merged(geom.load(os.path.join(parts_dir, n))) for n in names])
        out[label] = {}
        for body, tris in shell.items():
            d, n = geom.gap(tris, part)
            if d is not None:
                out[label][body] = {"gapMm": geom.mm(d), "cuttingEdges": n}
    return out


def pillar_widths(shell):
    """Width of each A-pillar as the eye sees it: across the pillar's picture, in degrees and in mm at its range."""
    eye = np.array(frame.EYE)
    out = {}
    for body in ("APillarL", "APillarR"):
        pts = geom.sample(shell[body], 0.004)
        rel = pts - eye
        rng = np.linalg.norm(rel, axis=1)
        dirs = rel / rng[:, None]
        centre = dirs.mean(0) / np.linalg.norm(dirs.mean(0))
        flat = dirs - np.outer(dirs @ centre, centre)
        _, _, vt = np.linalg.svd(flat - flat.mean(0), full_matrices=False)
        along, across = flat @ vt[0], flat @ vt[1]
        bands = np.linspace(np.quantile(along, 0.1), np.quantile(along, 0.9), 9)
        widths_deg, widths_mm = [], []
        for lo, hi in zip(bands[:-1], bands[1:]):
            m = (along >= lo) & (along < hi)
            angle = across[m].max() - across[m].min()
            widths_deg.append(math.degrees(angle))
            widths_mm.append(1000 * angle * rng[m].mean())
        lo_x, hi_x = shell[body].reshape(-1, 3)[:, 0].min(), shell[body].reshape(-1, 3)[:, 0].max()
        out[body] = {"widthDegMinMedianMax": [round(float(f(widths_deg)), 2) for f in (np.min, np.median, np.max)],
                     "widthMmMinMedianMax": [round(float(f(widths_mm)), 1) for f in (np.min, np.median, np.max)],
                     "innerFaceAbsX": round(float(min(abs(lo_x), abs(hi_x))), 4)}
    return out
