"""Measure the exported shell and pedals against the task 3b rules, write shell.json, and fail when a rule fails.

    python3 -I assets/cockpit/src/blender/check_shell.py [--out assets/cockpit] [--geometry DIR]

rebuild.sh runs it on the files it has just built in its temp folder (--geometry), before anything is copied.
Plain Python + numpy + scipy (no Blender). Everything is measured on the exported glbs, in the car frame
(metres, +x driver's left, +y up, +z forward). shell.json is written into the --geometry folder; then every
failed rule is printed and the script exits 1 (the numbers stay in shell.json for inspection).
"""
import argparse
import json
import os
import subprocess
import sys

sys.dont_write_bytecode = True
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

import numpy as np  # noqa: E402

import boot_seat  # noqa: E402
import frame  # noqa: E402
import gates  # noqa: E402
import pedal_checks  # noqa: E402
import pose_js  # noqa: E402
import shell_checks  # noqa: E402
import shell_geom as geom  # noqa: E402

SHELL_FILE = "shell.glb"
CLI = os.path.expanduser("~/.local/bin/solidcraft-cli")
REBUILD = "bash assets/cockpit/src/solidcraft/rebuild.sh"
REBUILD_NOTE = ("rebuild.sh, all in a temp folder: blender/boot_outline.py traces the boot foot into boot-outline.json; "
                "build_kokpit.py writes build.json; solidcraft-cli replays s1-sample.json (the s1 sample design as a "
                "script), then build.json, and saves kokpit.sc; export.json exports one glb per file (format glb, its "
                "body list, chord 0.3 mm); this script checks them. Only when everything passed are kokpit.sc, the "
                "glbs, shell.json, build.json and boot-outline.json copied into assets/cockpit/src/.")


def parse_args():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--out", default="assets/cockpit", help="holds wheel.glb, lever.glb and src/parts/")
    parser.add_argument("--geometry", help="the four glbs to check, and where shell.json goes (default <out>/src/geometry)")
    parser.add_argument("--pose-js", default=pose_js.default_path(HERE))
    parser.add_argument("--solidcraft-version", help="default: asks solidcraft-cli --version")
    return parser.parse_args()


def solidcraft_version(given):
    if given:
        return given
    try:
        return subprocess.run([CLI, "--version"], capture_output=True, text=True, timeout=30).stdout.strip() or "unknown"
    except (OSError, subprocess.SubprocessError):
        return "unknown"


def pose_check(path):
    """The game's lever, glance and pedal constants against the copies in frame.py."""
    game = dict(pose_js.read_pose_js(path, "check_shell"), pedalTravel=pose_js.read_pedal_travel(path, "check_shell"))
    ours = {"leverSide": frame.LEVER_SIDE, "leverFore": frame.LEVER_FORE, "glancePitchDeg": frame.GLANCE_PITCH_DEG,
            "glanceLean": frame.GLANCE_LEAN, "gate": {key: list(value) for key, value in frame.GATE.items()},
            "pedalTravel": frame.PEDAL_TRAVEL}
    problems = pose_js.differences(game, ours, "frame.py")
    return dict(game, matchesFrame=not problems, problems=problems)


def load_parts(out_dir, parts_dir):
    with open(os.path.join(parts_dir, "parts.json")) as f:
        manifest = json.load(f)
    parts = {name: geom.merged(geom.load(path)) for name, path in (
        ("wheel", os.path.join(out_dir, "wheel.glb")), ("lever", os.path.join(out_dir, "lever.glb")),
        ("boot", os.path.join(parts_dir, "boot.glb")), ("seats", os.path.join(parts_dir, "seats.glb")),
        ("cluster", os.path.join(parts_dir, "cluster.glb")))}
    return manifest, parts


def measure(shell, geometry_dir, out_dir, parts_dir, manifest, parts):
    """Everything shell.json reports except the frame notes and the gates."""
    others = np.concatenate([parts[n] for n in ("wheel", "lever", "boot", "seats", "cluster")])
    still = np.concatenate([parts[n] for n in ("wheel", "seats", "cluster")])        # lever and boot move per gear
    files = {SHELL_FILE: shell_checks.file_facts(os.path.join(geometry_dir, SHELL_FILE))}
    for name in pedal_checks.PEDALS.values():
        files[name] = shell_checks.file_facts(os.path.join(geometry_dir, name))
    pedals, pedal_clear = pedal_checks.pedal_facts(geometry_dir, shell, others)
    facts = manifest["lever"]
    mirror_low = float(shell["MirrorCentre"].reshape(-1, 3)[:, 1].min())
    return {
        "files": files, "totalTriangles": int(sum(f["triangles"] for f in files.values())),
        "triangleBudget": gates.TRIANGLE_BUDGET, "pedals": pedals, "pedalTravelRad": frame.PEDAL_TRAVEL,
        "sightline": {"floorDeg": gates.SIGHTLINE_FLOOR_DEG, "gated": list(gates.SIGHTLINE_GATED),
                      "definition": shell_checks.SIGHTLINE_DEFINITION,
                      "bodies": shell_checks.sightline(shell, gates.SIGHTLINE_FLOOR_DEG, gates.SIGHTLINE_GATED)},
        "clusterSeenFromEye": shell_checks.cluster_visibility(shell, parts_dir, parts["wheel"], manifest),
        "bootSeat": boot_seat.boot_seat(shell, parts["lever"], parts["boot"], facts, still),
        "clearance": {
            "note": "gapMm = smallest gap: surfaces sampled every %g mm, and gaps under %g mm measured again from corners "
                    "and edge points every %g mm to triangles (exact to about %g mm); cuttingEdges = edges of one mesh "
                    "through a triangle of the other; only pairs closer than %g mm are listed. Not wheelSweptAboutAxis: "
                    "see wheelSweptNote" % (geom.SAMPLE * 1000, geom.REFINE_BELOW * 1000, geom.EDGE_STEP * 1000,
                                            geom.EDGE_STEP * 500, geom.REACH * 1000),
            "wheelSweptNote": shell_checks.SWEPT_GAP_NOTE,
            "wheelSweptAboutAxis": shell_checks.swept_wheel_gap(shell, parts["wheel"], manifest),
            "leverAndBootIn8Gears": shell_checks.lever_and_boot(shell, parts["lever"], parts["boot"], facts),
            **shell_checks.static_parts(shell, parts_dir),
            "pedals": pedal_clear,
        },
        "aPillars": shell_checks.pillar_widths(shell),
        "centreMirror": {"lowestY": round(mirror_low, 4), "oldMirrorY": gates.MIRROR_LOWEST_Y},
        "headroom": {"headlinerUndersideY": files[SHELL_FILE]["bodies"]["Headliner"]["bboxMin"][1],
                     "mustBeAboveY": max(frame.EYE[1], manifest["files"]["seats.glb"]["bboxMax"][1])},
    }


def main():
    args = parse_args()
    out_dir = os.path.abspath(args.out)
    parts_dir = os.path.join(out_dir, "src", "parts")
    geometry_dir = os.path.abspath(args.geometry or os.path.join(out_dir, "src", "geometry"))
    manifest, parts = load_parts(out_dir, parts_dir)
    shell = geom.load(os.path.join(geometry_dir, SHELL_FILE))
    missing = gates.missing_bodies(shell)
    if missing:
        fail(missing)
    report = {
        "frame": "car frame: metres, +x driver's left, +y up, +z forward, origin at the car centre on the road; "
                 "SolidCraft models a car point (X, Y, Z) m at (1000 X, -1000 Z, 1000 Y) mm",
        "eye": list(frame.EYE), "glanceEye": list(frame.GLANCE_EYE),
        "solidcraftVersion": solidcraft_version(args.solidcraft_version),
        "poseJsCheck": pose_check(args.pose_js),
        **measure(shell, geometry_dir, out_dir, parts_dir, manifest, parts),
        "rebuild": REBUILD, "rebuildNote": REBUILD_NOTE,
    }
    report["checksFailed"] = gates.failed_checks(report)
    with open(os.path.join(geometry_dir, "shell.json"), "w") as f:
        json.dump(report, f, indent=2)
        f.write("\n")
    seat = report["bootSeat"]
    print("check_shell: %d triangles, boot side gap %s..%s mm, open floor seen %s" % (
        report["totalTriangles"], seat.get("sideGapMin"), seat.get("sideGapMax"), seat.get("floorSeenFraction")))
    if report["checksFailed"]:
        fail(report["checksFailed"])
    print("check_shell: all checks passed")


def fail(lines):
    print("check_shell: FAILED CHECKS\n  " + "\n  ".join(lines), file=sys.stderr)
    sys.exit(1)


if __name__ == "__main__":
    main()
