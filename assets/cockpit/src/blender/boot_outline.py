"""Trace the plan-view outline of the gear boot's foot, the shape the console's boot pocket is cut to.

    python3 -I assets/cockpit/src/blender/boot_outline.py [--parts assets/cockpit/src/parts] [--out FILE]

Plain Python + numpy (no Blender). Reads src/parts/boot.glb and parts.json (lever pivot, bootBaseY,
bootTopY). The boot is posed in all 8 gears with the Ruling 16 bend (frame.bend_boot); every boot
point from the base up to BAND above it counts. Around the centre of that foot, radius k is the largest
boot radius in the sectors [k-1, k) and [k, k+1) degrees, over all gears. A polygon through
centre + (radius k + gap) at angle k then keeps every boot point at least `gap` (radially) inside it.
Angles run in the car x-z plane from +x toward +z. The same input always gives the same file.
"""
import argparse
import hashlib
import json
import os
import sys

sys.dont_write_bytecode = True
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

import numpy as np  # noqa: E402

import frame  # noqa: E402
import shell_geom as geom  # noqa: E402

BAND = 0.012          # boot points up to this far above bootBaseY (the pocket is 11 mm deep plus 1 mm)
FACE_STEP = 0.0005    # sample spacing on the boot surface (m)
SECTORS = 360         # one-degree sectors


def foot_points(boot_tris, base_y, band=BAND):
    """Corner, edge and face points of the boot from its base up to `band` above it."""
    low = boot_tris[boot_tris[:, :, 1].min(1) <= base_y + band]
    pts = np.concatenate([geom.sample(low, FACE_STEP), geom.edge_points(low)])
    return pts[pts[:, 1] <= base_y + band]


def posed(points, lever, gear):
    rotation = frame.lever_rotation(*frame.lever_tilt(gear))
    return frame.bend_boot(points, np.array(lever["pivot"]), rotation, lever["bootBaseY"], lever["bootTopY"])


def centre_of(points):
    """Centre of the foot's plan-view box (x, z)."""
    return np.array([(points[:, 0].min() + points[:, 0].max()) / 2, (points[:, 2].min() + points[:, 2].max()) / 2])


def polar(points, centre):
    """(angle in degrees 0..360, radius) of each point about the centre, in the x-z plane."""
    dx, dz = points[:, 0] - centre[0], points[:, 2] - centre[1]
    return np.degrees(np.arctan2(dz, dx)) % 360, np.hypot(dx, dz)


def sector_max(points, centre):
    """Largest radius per one-degree sector (0 where a sector holds no point)."""
    angle, radius = polar(points, centre)
    best = np.zeros(SECTORS)
    np.maximum.at(best, np.minimum(angle.astype(int), SECTORS - 1), radius)
    return best


def trace(boot_tris, lever):
    rest = foot_points(boot_tris, lever["bootBaseY"])
    centre = centre_of(rest)
    sectors = np.max([sector_max(posed(rest, lever, gear), centre) for gear in frame.GATE], axis=0)
    if (sectors <= 0).any():
        raise SystemExit("boot_outline: no boot point in sector(s) %s" % np.flatnonzero(sectors <= 0).tolist())
    radii = np.maximum(sectors, np.roll(sectors, 1))        # vertex k sits between sector k-1 and sector k
    return centre, radii


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--parts", default="assets/cockpit/src/parts")
    parser.add_argument("--out", default="assets/cockpit/src/solidcraft/boot-outline.json")
    args = parser.parse_args()
    boot_path = os.path.join(args.parts, "boot.glb")
    with open(os.path.join(args.parts, "parts.json")) as f:
        lever = json.load(f)["lever"]
    with open(boot_path, "rb") as f:
        digest = hashlib.sha256(f.read()).hexdigest()
    centre, radii = trace(geom.merged(geom.load(boot_path)), lever)
    out = {"source": "src/parts/boot.glb", "sha256": digest, "bootBaseYMm": round(lever["bootBaseY"] * 1000, 2),
           "bandTopYMm": round((lever["bootBaseY"] + BAND) * 1000, 2), "gears": list(frame.GATE),
           "centreMm": [round(float(v) * 1000, 2) for v in centre], "stepDeg": 360 / SECTORS,
           "note": __doc__.split("\n\n")[2].replace("\n", " "),
           "radiiMm": [round(float(r) * 1000, 2) for r in radii]}
    with open(args.out, "w") as f:
        json.dump(out, f, indent=1)
        f.write("\n")
    print("boot_outline: centre %s mm, radius %.2f..%.2f mm" % (out["centreMm"], min(out["radiiMm"]), max(out["radiiMm"])))


if __name__ == "__main__":
    main()
