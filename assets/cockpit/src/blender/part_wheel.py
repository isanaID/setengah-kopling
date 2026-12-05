"""Steering wheel from the Generic Sedan (CC-BY 4.0, mmcworks): smooth it, size it, wrap the rim in leather."""
import math

import numpy as np

import frame
import glb_io
import kit
import kit_tex

SOURCE_BLEND = "01-passat-generic-sedan-full-v1.blend"
SUBDIVISION_LEVELS = 2
RIM_SHELL = 1.3           # a face is rim when all its corners are within this many tube half-thicknesses
RIM_BAND = 0.86           # points beyond this share of the outer radius belong to the rim band
TOP_SECTOR_DEG = 25       # the rim is measured this far either side of 12 o'clock (no spoke there)
SLICE_DEG = 5             # ... in slices this wide, so an out-of-round outline does not count as thickness
SLICE_MIN_POINTS = 8      # a slice with fewer rim points is skipped
RIM_INNER_SHARE = 0.7     # points beyond this share of the largest radius are rim, in the top sector
SPOKE_BAND = (0.3, 0.75)  # shares of the largest radius between which only spokes lie
FADE_START, FADE_END = 1.3, 3.0   # the rim reshaping fades out between these tube distances


def _circle_centre(xy):
    """Least-squares circle through 2D points; returns its centre."""
    rows = np.column_stack([2 * xy, np.ones(len(xy))])
    solution = np.linalg.lstsq(rows, (xy ** 2).sum(1), rcond=None)[0]
    return solution[:2]


def _fit_rim(pts):
    """Centre and axis (unit, toward the driver = source +Y) of the rim ring.

    The axis starts as the thin direction of the whole wheel. The centre is then the centre
    of the circle through the outermost point of each 15 degree sector, and the axis is
    refitted to the rim band alone (every point near the outer radius).
    """
    centre = pts.mean(0)
    normal = np.linalg.svd(pts - centre)[2][2]
    for _ in range(3):
        side = frame.unit(np.cross(normal, [0, 0, 1]))
        upward = np.cross(side, normal)
        rel = pts - centre
        xy = np.column_stack([rel @ side, rel @ upward])
        sector = ((np.degrees(np.arctan2(xy[:, 0], xy[:, 1])) + 180) // 15).astype(int)
        radial = np.hypot(xy[:, 0], xy[:, 1])
        outer = np.array([np.nonzero(sector == k)[0][radial[sector == k].argmax()] for k in np.unique(sector)])
        shift = _circle_centre(xy[outer])
        centre = centre + shift[0] * side + shift[1] * upward
        rel = pts - centre
        radial = np.linalg.norm(rel - np.outer(rel @ normal, normal), axis=1)
        band = pts[radial > RIM_BAND * radial.max()]
        normal = np.linalg.svd(band - band.mean(0))[2][2]
    if normal[1] < 0:
        normal = -normal
    return centre, normal


def _wheel_coords(pts, centre, toward_driver, left, up):
    """Axial, sideways and upward coordinates of points in the wheel's own frame."""
    rel = pts - centre
    return rel @ toward_driver, rel @ left, rel @ up


def _tube(pts, centre, toward_driver, left, up):
    """Rim cross-section measured at the top of the wheel, where no spoke joins.

    The top sector is cut in thin slices and the median slice is used: the sedan rim is not
    quite round, and over a wide arc that wobble would be counted as thickness.
    Returns ring radius, axial middle, radial half thickness and axial half thickness.
    """
    axial, side, upward = _wheel_coords(pts, centre, toward_driver, left, up)
    radial = np.hypot(side, upward)
    angle = np.degrees(np.arctan2(side, upward))
    rim = radial > RIM_INNER_SHARE * radial.max()
    rows = []
    for low in np.arange(-TOP_SECTOR_DEG, TOP_SECTOR_DEG, SLICE_DEG):
        part = rim & (angle >= low) & (angle < low + SLICE_DEG)
        if part.sum() >= SLICE_MIN_POINTS:
            rows.append([(radial[part].max() + radial[part].min()) / 2, (axial[part].max() + axial[part].min()) / 2,
                         np.ptp(radial[part]) / 2, np.ptp(axial[part]) / 2])
    if not rows:
        raise RuntimeError("no rim found in the top sector of the wheel")
    return tuple(np.median(np.array(rows), 0))


def _tube_distance(pts, axes, tube):
    """Distance from the tube centre line in units of the tube's own half thicknesses (1 = on the surface)."""
    pivot, n, left, up = axes
    ring_radius, axial_mid, half_radial, half_axial = tube
    axial, side, upward = _wheel_coords(pts, pivot, n, left, up)
    return np.hypot((np.hypot(side, upward) - ring_radius) / half_radial, (axial - axial_mid) / half_axial)


def _to_car_frame(ob):
    """Rigidly move the source wheel so its rim centre sits on the pivot and its axis on the steering axis."""
    pts = kit.points(ob)
    centre, n_src = _fit_rim(pts)
    left_src = frame.unit(np.cross(np.cross(n_src, [1, 0, 0]), n_src))   # source +X, made square to the axis
    up_src = np.cross(left_src, n_src)
    axial, side, upward = _wheel_coords(pts, centre, n_src, left_src, up_src)

    radial = np.hypot(side, upward)
    spokes = (radial > SPOKE_BAND[0] * radial.max()) & (radial < SPOKE_BAND[1] * radial.max())
    upside_down = upward[spokes].mean() > 0      # the single lower spoke must point down
    if upside_down:
        side, upward = -side, -upward

    n = -frame.to_blender(frame.WHEEL_AXIS)       # toward the driver
    left = np.array([1.0, 0.0, 0.0])
    up = np.cross(left, n)
    pivot = frame.to_blender(frame.WHEEL_PIVOT)
    kit.set_points(ob, pivot + np.outer(axial, n) + np.outer(side, left) + np.outer(upward, up))
    return {"sourceTiltDeg": round(math.degrees(math.atan2(n_src[2], n_src[1])), 2),
            "sourceWasUpsideDown": bool(upside_down)}, (pivot, n, left, up)


def _mark_rim_faces(ob, axes):
    """Material slot 0 = hub and spokes, slot 1 = rim (faces whose middle lies in the rim tube)."""
    mesh = ob.data
    centres = np.empty(len(mesh.polygons) * 3)
    mesh.polygons.foreach_get("center", centres)
    in_tube = _tube_distance(centres.reshape(-1, 3), axes, _tube(kit.points(ob), *axes)) < RIM_SHELL
    mesh.polygons.foreach_set("material_index", in_tube.astype(np.int32))
    mesh.update()


def _roundness(side, upward, outer_radius):
    """Per-point factor that pulls the rim's outer edge onto a true circle.

    The sedan rim bulges a few millimetres at four places; its outline is measured in
    5 degree sectors and each point gets the correction of its own direction.
    """
    angle = np.degrees(np.arctan2(side, upward))
    radial = np.hypot(side, upward)
    edges = np.arange(-180, 181, 5)
    sector = np.clip(np.digitize(angle, edges) - 1, 0, len(edges) - 2)
    outline = np.array([radial[sector == k].max() if np.any(sector == k) else outer_radius
                        for k in range(len(edges) - 1)])
    mids = (edges[:-1] + edges[1:]) / 2
    return outer_radius / np.interp(angle, mids, outline, period=360)


def _resize(ob, axes):
    """Scale the wheel to the real outer diameter and reshape the rim cross-section to a real grip.

    The sedan rim is a tall flat band (thin across, deep along the axis); a real rim is nearly round.
    The reshaping fades out smoothly into the spokes, so nothing tears where they join.
    """
    pivot, n, left, up = axes
    pts = kit.points(ob)
    tube = _tube(pts, *axes)
    ring_radius, axial_mid, half_radial, half_axial = tube
    distance = _tube_distance(pts, axes, tube)
    weight = np.clip((FADE_END - distance) / (FADE_END - FADE_START), 0, 1)
    weight = weight * weight * (3 - 2 * weight)

    target_ring = (frame.WHEEL_OUTER_DIAMETER - frame.WHEEL_TUBE_DIAMETER) / 2
    scale = target_ring / ring_radius
    axial, side, upward = _wheel_coords(pivot + (pts - pivot) * scale, pivot, n, left, up)
    axial = axial - axial_mid * scale
    radial = np.maximum(np.hypot(side, upward), 1e-9)
    radial = radial * (1 + weight * (_roundness(side, upward, (ring_radius + half_radial) * scale) - 1))
    widen = frame.WHEEL_TUBE_DIAMETER / 2 / (half_radial * scale)
    deepen = frame.WHEEL_TUBE_DEPTH / 2 / (half_axial * scale)
    new_radial = radial + weight * (radial - target_ring) * (widen - 1)
    new_axial = axial + weight * axial * (deepen - 1)
    grow = new_radial / np.maximum(np.hypot(side, upward), 1e-9)
    kit.set_points(ob, pivot + np.outer(new_axial, n) + np.outer(side * grow, left) + np.outer(upward * grow, up))
    return {"sourceRimSectionAfterScale": [round(2 * half_radial * scale, 4), round(2 * half_axial * scale, 4)],
            "rimSectionFactors": [round(widen, 3), round(deepen, 3)]}


def _wrap(angle, around):
    """Bring `angle` within half a turn of `around`."""
    return around + (angle - around + math.pi) % (2 * math.pi) - math.pi


def _write_uvs(ob, axes):
    """Rim: u along the rim, v around the tube, both in leather tiles. Hub and spokes: box projection."""
    pivot, n, left, up = axes
    kit.box_uv(ob, frame.PLASTIC_TILE)
    mesh = ob.data
    uv = np.empty(len(mesh.loops) * 2)
    mesh.uv_layers[0].data.foreach_get("uv", uv)
    uv = uv.reshape(-1, 2)

    pts = kit.points(ob)
    ring_radius, axial_mid, half_radial, half_axial = _tube(pts, *axes)
    tube_radius = (half_radial + half_axial) / 2
    axial, side, upward = _wheel_coords(pts, pivot, n, left, up)
    out = (np.hypot(side, upward) - ring_radius) / half_radial
    front = (axial - axial_mid) / half_axial
    along = np.arctan2(side, upward)            # 0 at 12 o'clock, seam at 6
    around = np.arctan2(out, front)             # 0 faces the driver, seam at the back
    for poly in mesh.polygons:
        if poly.material_index != 1:
            continue
        verts = list(poly.vertices)
        along_mid = math.atan2(side[verts].mean(), upward[verts].mean())
        around_mid = math.atan2(out[verts].mean(), front[verts].mean())
        for loop_index, v in zip(poly.loop_indices, verts):
            uv[loop_index, 0] = _wrap(along[v], along_mid) * ring_radius / frame.LEATHER_TILE
            uv[loop_index, 1] = _wrap(around[v], around_mid) * tube_radius / frame.LEATHER_TILE
    kit.write_uv(ob, uv)


def _check_rim(section):
    """The exported rim must have the cross-section frame.py asks for."""
    wanted = (frame.WHEEL_TUBE_DIAMETER, frame.WHEEL_TUBE_DEPTH)
    if max(abs(section[0] - wanted[0]), abs(section[1] - wanted[1])) > frame.WHEEL_TUBE_TOLERANCE:
        raise RuntimeError("wheel rim section is %.1f x %.1f mm, wanted %.1f x %.1f mm" % (
            section[0] * 1000, section[1] * 1000, wanted[0] * 1000, wanted[1] * 1000))


def measure(path):
    """Rim sizes read back from the exported wheel (the same slice method as the build uses)."""
    pts = np.array([frame.to_blender(p) for tris in glb_io.triangles(path).values() for p in tris.reshape(-1, 3)])
    n = -frame.to_blender(frame.WHEEL_AXIS)
    left = np.array([1.0, 0.0, 0.0])
    ring_radius, _mid, half_radial, half_axial = _tube(pts, frame.to_blender(frame.WHEEL_PIVOT), n, left, np.cross(left, n))
    section = [round(2 * half_radial, 4), round(2 * half_axial, 4)]
    _check_rim(section)
    return {"outerDiameter": round(2 * (ring_radius + half_radial), 4), "rimSection": section,
            "leatherTilesAroundRim": round(2 * math.pi * ring_radius / frame.LEATHER_TILE, 3)}


def build(src_dir, cc0_dir, work_dir, out_path):
    wheel = kit.append_objects(kit.find_file(src_dir, SOURCE_BLEND), {"steering-wheel"})["steering-wheel"]
    kit.bake_world(wheel)
    wheel.name = "Wheel"
    facts, axes = _to_car_frame(wheel)

    wheel.data.materials.clear()
    wheel.data.materials.append(kit_tex.make_material(
        "WheelHub", color=(0.35, 0.35, 0.37),
        textures=kit_tex.cc0_texture_set(cc0_dir, work_dir, "Plastic012B_1K-JPG", 512)))
    wheel.data.materials.append(kit_tex.make_material(
        "WheelRim", color=(0.8, 0.8, 0.8),
        textures=kit_tex.cc0_texture_set(cc0_dir, work_dir, "Leather031_2K-JPG", 2048)))
    kit.subdivide(wheel, SUBDIVISION_LEVELS)
    facts.update(_resize(wheel, axes))
    _mark_rim_faces(wheel, axes)
    kit.shade_smooth(wheel, 50)
    _write_uvs(wheel, axes)
    # Single-sided: the only open edge is the far end of the column boss, which points away from the driver.
    kit.export_glb([wheel], out_path)

    facts.update({"pivot": list(frame.WHEEL_PIVOT), "axis": list(frame.WHEEL_AXIS)})
    facts.update(measure(out_path))
    return facts
