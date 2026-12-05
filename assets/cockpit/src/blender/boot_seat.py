"""The boot seat (rule 3): the gap between the gear boot and the console pocket all the way round, and how much of
the pocket floor beside the boot the driver sees at a glance, in all 8 gears with the Ruling 16 bend.

Side gap: horizontal and radial about the centre of the boot's foot. Per one-degree sector it is the pocket wall's
radius (horizontal rays cast at three heights in the pocket, against the exported console) minus the boot's
furthest point in that sector between the pocket floor and the console top. The wall is read at each boot
point's own angle, so the sector edges add no error.
Open floor: pocket-floor points (console faces at the floor height, 1 mm apart) outside the boot's plan outline.
Seen: no triangle of any part between the glance-down eye and the point, and the point inside the frame of the
view (68 deg vertical FOV, 1280x720, pitch -35 deg, head yaw 0 or +63 deg toward +x).
"""
import numpy as np

import boot_outline
import frame
import shell_geom as geom
import shell_checks
import sight

POCKET_RADIUS = 0.11       # console points this close to the boot centre (plan view) belong to the pocket region
FLOOR_TOL = 0.0005         # floor faces lie within this of the pocket floor height
WALL_STEP_DEG = 0.25
VIEWS = {"glanceYaw0": 0.0, "glanceYawPlus63": float(frame.LOOK_YAW_DEG)}     # X held; X held together with Z (turns toward +x)


def pocket_levels(console, centre, base_y):
    """(floor y, top y) of the pocket: the lowest console point near the boot base and the console top round it."""
    pts = console.reshape(-1, 3)
    plan = np.hypot(pts[:, 0] - centre[0], pts[:, 2] - centre[1])
    region = pts[plan < POCKET_RADIUS]
    top = float(region[:, 1].max())
    floor = region[region[:, 1] >= base_y - 0.005][:, 1]
    return (float(floor.min()) if len(floor) else top), top


def wall_radii(console, centre, floor_y, top_y):
    """Pocket wall radius at every WALL_STEP_DEG, the smallest of three heights in the pocket."""
    angles = np.arange(0, 360, WALL_STEP_DEG)
    dirs = np.stack([np.cos(np.radians(angles)), np.zeros_like(angles), np.sin(np.radians(angles))], 1)
    lo = np.array([centre[0] - POCKET_RADIUS * 2, floor_y - 0.002, centre[1] - POCKET_RADIUS * 2])
    hi = np.array([centre[0] + POCKET_RADIUS * 2, top_y + 0.002, centre[1] + POCKET_RADIUS * 2])
    near = geom.near_box(console, lo, hi, 0.0)
    heights = (floor_y + 0.001, (floor_y + top_y) / 2, top_y - 0.001)
    return angles, np.min([sight.ray_distance(np.array([centre[0], y, centre[1]]), dirs, near) for y in heights], axis=0)


def side_gaps(boot_points, centre, wall_angles, walls):
    """Smallest gap per one-degree sector between the boot points and the wall (inf where a sector has no point)."""
    angle, radius = boot_outline.polar(boot_points, centre)
    wall = np.interp(angle, np.append(wall_angles, 360.0), np.append(walls, walls[0]))
    per_sector = np.full(boot_outline.SECTORS, np.inf)
    np.minimum.at(per_sector, np.minimum(angle.astype(int), boot_outline.SECTORS - 1), wall - radius)
    return per_sector


def floor_points(console, centre, floor_y):
    tris = console[(np.abs(console[:, :, 1] - floor_y) < FLOOR_TOL).all(1)]
    mid = tris.mean(1)
    tris = tris[np.hypot(mid[:, 0] - centre[0], mid[:, 2] - centre[1]) < POCKET_RADIUS]
    return geom.sample(tris, 0.001) if len(tris) else np.zeros((0, 3))


def open_floor(points, boot_points, centre):
    """Floor points outside the boot's plan outline (further out than the boot's furthest point in their sector)."""
    furthest = boot_outline.sector_max(boot_points, centre)
    angle, radius = boot_outline.polar(points, centre)
    return points[radius > furthest[np.minimum(angle.astype(int), boot_outline.SECTORS - 1)]]


def floor_seen(points, occluders):
    """Per view: share of the points seen on screen; and the share seen at all from the glance eye."""
    if not len(points):
        return {name: 0.0 for name in VIEWS}, 0.0
    eye = np.array(frame.GLANCE_EYE)
    lifted = points + 0.0003 * (eye - points) / np.linalg.norm(eye - points, axis=1)[:, None]
    seen = ~geom.hidden(eye, lifted, occluders)
    shares = {name: round(float((seen & geom.View(eye, frame.GLANCE_PITCH_DEG, yaw).project(lifted)[2]).mean()), 4)
              for name, yaw in VIEWS.items()}
    return shares, round(float(seen.mean()), 4)


def boot_seat(shell, lever, boot, facts, others):
    """Side gap all round and open pocket floor seen, worst over the 8 gears."""
    console = shell["CentreConsole"]
    rest = boot_outline.foot_points(boot, facts["bootBaseY"], band=0.03)
    centre = boot_outline.centre_of(rest[rest[:, 1] <= facts["bootBaseY"] + boot_outline.BAND])
    floor_y, top_y = pocket_levels(console, centre, facts["bootBaseY"])
    if top_y - floor_y < 0.001:
        return {"pocket": False, "note": "no pocket under the boot base in CentreConsole"}
    wall_angles, walls = wall_radii(console, centre, floor_y, top_y)
    floor = floor_points(console, centre, floor_y)
    occluders_static = np.concatenate([geom.merged(shell), others])
    gaps, seen, per_gear = [], {name: 0.0 for name in VIEWS}, {}
    for gear in frame.GATE:
        lever_posed, boot_posed = shell_checks.posed_lever_and_boot(lever, boot, facts, gear)
        band = boot_outline.posed(rest, facts, gear)
        band = band[band[:, 1] <= top_y]
        gaps.append(side_gaps(band, centre, wall_angles, walls))
        uncovered = open_floor(floor, band, centre)
        shares, any_view = floor_seen(uncovered, np.concatenate([occluders_static, lever_posed, boot_posed]))
        per_gear[gear] = dict(shares, openFloorPoints=int(len(uncovered)), seenFromEyeAnyDirection=any_view)
        seen = {name: max(seen[name], shares[name]) for name in VIEWS}
    gaps = np.array(gaps)
    narrowest, widest = gaps.min(0), gaps.max(0)
    return {"pocket": True, "centre": geom.r6(centre), "pocketFloorY": round(floor_y, 5), "consoleTopY": round(top_y, 5),
            "sideGapUnit": "mm", "sideGapMin": geom.mm(float(narrowest.min())),
            "sideGapMinAtDeg": int(narrowest.argmin()), "sideGapMax": geom.mm(float(widest.max())),
            "sideGapMaxAtDeg": int(widest.argmax()), "sideGapMedian": geom.mm(float(np.median(widest))),
            "floorSeenFraction": seen, "floorPointsInPocket": int(len(floor)), "perGear": per_gear,
            "baseToFloorMm": geom.mm(float(rest[:, 1].min() - floor_y)), "method": __doc__.split("\n\n", 1)[1].replace("\n", " ")}
