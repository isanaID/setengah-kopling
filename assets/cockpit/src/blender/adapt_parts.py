"""Rebuild the CC-BY cockpit parts from their downloaded sources, in one headless Blender run.

    Blender -b --factory-startup --python-exit-code 1 --python assets/cockpit/src/blender/adapt_parts.py -- \
        --src <unpacked sources dir> --cc0 <unpacked cc0 dir> --out <dir>

--src holds the unpacked Generic Sedan, shifter and Car Dashboard downloads (any folder layout).
--cc0 holds the unpacked ambientCG materials (any folder layout; the maps are found by file name).
--out receives wheel.glb, lever.glb and src/parts/*.
The game's lever and glance constants are read from src/cockpit-pose.js, found from this
script's own place in the repo (--pose-js <file> points at another copy); the run fails when
that file is missing or differs from frame.py.
Nothing else is read and no path is stored in the outputs. Everything is built and checked in a
temporary folder first. The run fails (exit 1) when a part breaks a budget, a size or a fit
check, and then --out is left exactly as it was.
"""
import argparse
import json
import os
import shutil
import sys
import tempfile
import time
import warnings

HERE = os.path.dirname(os.path.abspath(__file__))
sys.dont_write_bytecode = True                        # no __pycache__ next to the scripts
# This machine's numpy prints false "encountered in matmul" warnings on finite numbers. A real
# NaN still stops the build: parts.json is written with allow_nan=False.
warnings.filterwarnings("ignore", message=".*encountered in matmul", category=RuntimeWarning)
sys.path.insert(0, HERE)

import bpy  # noqa: E402
import numpy as np  # noqa: E402

import frame  # noqa: E402
import glb_io  # noqa: E402
import kit  # noqa: E402
import lever_checks  # noqa: E402
import part_cluster  # noqa: E402
import part_lever  # noqa: E402
import part_seats  # noqa: E402
import part_wheel  # noqa: E402
import pose_js  # noqa: E402
import sight  # noqa: E402


def parse_args():
    if "--" not in sys.argv:
        raise SystemExit("usage: Blender -b --factory-startup --python adapt_parts.py -- --src DIR --cc0 DIR --out DIR")
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--src", required=True)
    parser.add_argument("--cc0", required=True)
    parser.add_argument("--out", required=True)
    parser.add_argument("--pose-js", default=pose_js.default_path(HERE))
    return parser.parse_args(sys.argv[sys.argv.index("--") + 1:])


def prove_axis_mapping(work_dir):
    """Export one triangle with a corner at Blender (1, 2, 3) and read it back: glTF must say (1, 3, -2)."""
    mesh = bpy.data.meshes.new("AxisProbe")
    mesh.from_pydata([(1, 2, 3), (0, 0, 0), (0.5, 0, 0)], [], [(0, 1, 2)])
    probe = bpy.data.objects.new("AxisProbe", mesh)
    bpy.context.scene.collection.objects.link(probe)
    path = os.path.join(work_dir, "axis-probe.glb")
    kit.export_glb([probe], path)
    gltf, blob = glb_io.read_glb(path)
    positions = np.concatenate([pos for _n, _m, pos, _t in glb_io.world_meshes(gltf, blob)])
    bpy.data.objects.remove(probe)
    expected = frame.to_gltf((1, 2, 3))
    found = positions[np.abs(positions - expected).sum(1).argmin()]
    if not np.allclose(found, expected, atol=1e-6):
        raise RuntimeError("axis mapping is not (x, z, -y): Blender (1,2,3) came back as %s" % found)
    return {"blender": [1, 2, 3], "gltf": frame.rounded(found)}


def wheel_turn_check(path):
    """Turn the exported wheel +30 deg about the steering axis: the top of the rim must move toward -x."""
    gltf, blob = glb_io.read_glb(path)
    positions = np.concatenate([pos for _n, _m, pos, _t in glb_io.world_meshes(gltf, blob)])
    pivot = np.array(frame.WHEEL_PIVOT)
    top = positions[positions[:, 1].argmax()]
    turned = pivot + frame.rotation_about(frame.WHEEL_AXIS, np.radians(30)) @ (top - pivot)
    if not turned[0] < top[0]:
        raise RuntimeError("wheel turns the wrong way: top x %.4f -> %.4f" % (top[0], turned[0]))
    return {"topBefore": frame.rounded(top, 4), "topAfterPlus30Deg": frame.rounded(turned, 4)}


def check_pose_js(path):
    """frame.py holds copies of the game's lever and glance constants; every build compares them."""
    game = pose_js.read_pose_js(path, "adapt_parts")
    ours = {"leverSide": frame.LEVER_SIDE, "leverFore": frame.LEVER_FORE, "glancePitchDeg": frame.GLANCE_PITCH_DEG,
            "glanceLean": frame.GLANCE_LEAN, "gate": {key: list(value) for key, value in frame.GATE.items()}}
    problems = pose_js.differences(game, ours, "frame.py")
    return dict(game, ran=True, matchesFrame=not problems), problems


def seen_through_wheel(wheel_path, cluster_path, windows):
    """Share of each gauge, and of each lamp colour, that the eye sees past the wheel (1.0 = all of it)."""
    wheel = np.concatenate(list(glb_io.triangles(wheel_path).values()))
    across, up = part_cluster.dial_plane_axes()
    seen = {}
    for name, window in windows.items():
        points = sight.disc_points(window["center"], across, up, window["radiusAcross"], window["radiusUp"])
        seen[name] = round(1 - float(sight.hidden_from(frame.EYE, points, wheel).mean()), 3)
    for (_node, material), corners in glb_io.triangles(cluster_path).items():
        if material.startswith("ClusterLamp"):
            seen[material] = round(1 - float(sight.hidden_from(frame.EYE, corners.reshape(-1, 3), wheel).mean()), 3)
    return seen


def needle_turn_check(needles_path, needles):
    """Turn each exported needle +10 deg about its axis from parts.json: it must move clockwise for the driver."""
    across, up = part_cluster.dial_plane_axes()
    by_node = {node: corners.reshape(-1, 3) for (node, _m), corners in glb_io.triangles(needles_path).items()
               if _m == "NeedleRed"}
    rows, problems = {}, []
    for name, facts in needles.items():
        rel = by_node[name] - facts["pivot"]
        tip = rel[np.linalg.norm(rel, axis=1).argmax()]
        turned = frame.rotation_about(facts["axis"], np.radians(10)) @ tip
        # clockwise from 12 as the driver reads it: the driver's right is -x
        before, after = (np.degrees(np.arctan2(-(v @ across), v @ up)) % 360 for v in (tip, turned))
        rows[name] = {"tipDeg": round(float(before), 2), "tipDegAfterPlus10": round(float(after), 2)}
        if abs((after - before + 180) % 360 - 180 - 10) > 0.01 or abs((before - facts["restDeg"] + 180) % 360 - 180) > 2:
            problems.append("needle %s: tip at %.1f deg (rest %.1f), +10 deg gives %.1f" % (name, before, facts["restDeg"], after))
    return rows, problems


def budget_problems(stats):
    """Triangle, byte, texture-size and mesh-name rules from the brief, checked on the exported files."""
    problems = []
    for label, limit in frame.TRIANGLE_BUDGET.items():
        used = sum(stats[name]["triangles"] for name in label.split(" + "))
        if used > limit:
            problems.append("%s: %d triangles, budget %d" % (label, used, limit))
    triangles = sum(s["triangles"] for s in stats.values())
    size = sum(s["bytes"] for s in stats.values())
    if triangles > frame.TRIANGLE_BUDGET_TOTAL:
        problems.append("total %d triangles, budget %d" % (triangles, frame.TRIANGLE_BUDGET_TOTAL))
    if size > frame.BYTE_BUDGET_TOTAL:
        problems.append("total %d bytes, budget %d" % (size, frame.BYTE_BUDGET_TOTAL))
    for name, stat in stats.items():
        problems += texture_problems(name, stat) + material_problems(name, stat)
        nodes = {p["node"] for p in stat["primitives"]}
        problems += ["%s: mesh name %s is not a node name" % (name, m) for m in stat["meshNames"] if m not in nodes]
    return problems


def texture_problems(name, stat):
    """Only the images named in frame.LARGE_TEXTURES may be 2048; every other one at most 1024."""
    problems = []
    for image in stat["textures"]:
        large = name in frame.LARGE_TEXTURES and (image["name"] or "").startswith(frame.LARGE_TEXTURES[name])
        limit = frame.TEXTURE_MAX_LARGE if large else frame.TEXTURE_MAX
        if max(image["width"], image["height"]) > limit:
            problems.append("%s: texture %s is %dx%d, limit %d" % (name, image["name"], image["width"], image["height"], limit))
    return problems


def material_problems(name, stat):
    """Leather, fabric and plastic must not be metallic: metallicFactor 0 on all but frame.METAL_MATERIALS."""
    return ["%s: material %s has metallicFactor %s, must be 0" % (name, m["name"], m["metallicFactor"])
            for m in stat["materials"] if m["name"] not in frame.METAL_MATERIALS and m["metallicFactor"] != 0]


def fit_problems(manifest):
    cluster = manifest["cluster"]
    problems = []
    if cluster["worstSightlineDeg"] > frame.SIGHTLINE_FLOOR_DEG:
        problems.append("cluster reaches %.2f deg from the eye, floor is %.1f" % (cluster["worstSightlineDeg"], frame.SIGHTLINE_FLOOR_DEG))
    problems += ["%s: only %.0f%% shows through the wheel" % (name, share * 100)
                 for name, share in cluster["seenThroughWheel"].items() if name.startswith("Needle") and share < 1]
    return problems


def build_parts(args, files, work):
    wheel = part_wheel.build(args.src, args.cc0, work, files["wheel.glb"])
    lever = part_lever.build(args.src, args.cc0, work, files["lever.glb"], files["boot.glb"])
    seats = part_seats.build(args.src, args.cc0, work, files["seats.glb"])
    cluster = part_cluster.build(args.src, args.cc0, work, files["cluster.glb"], files["cluster-needles.glb"])
    return wheel, lever, seats, cluster


def output_paths(out):
    parts_dir = os.path.join(out, "src", "parts")
    files = {"wheel.glb": os.path.join(out, "wheel.glb"), "lever.glb": os.path.join(out, "lever.glb")}
    files.update({name: os.path.join(parts_dir, name)
                  for name in ("cluster.glb", "cluster-needles.glb", "boot.glb", "seats.glb")})
    return files, os.path.join(parts_dir, "parts.json")


def check_and_describe(args, files, axis_proof, built):
    """Run every check on the exported files. Returns the parts.json content and the list of failed checks."""
    wheel, lever, seats, cluster = built
    pose_check, problems = check_pose_js(args.pose_js)
    problems += lever_checks.collar_problems(lever)
    lever["gearCheck"], gear_problems = lever_checks.gear_check(files["boot.glb"], lever)
    lever["seeThroughCheck"], hole_problems = lever_checks.see_through_check(files["lever.glb"], files["boot.glb"], lever)
    turn_check, needle_problems = needle_turn_check(files["cluster-needles.glb"], cluster["needles"])
    cluster["cluster"]["seenThroughWheel"] = seen_through_wheel(
        files["wheel.glb"], files["cluster.glb"], cluster["cluster"]["gaugeWindows"])
    stats = {name: glb_io.glb_stats(path) for name, path in files.items()}
    manifest = {
        "frame": "glTF: metres, +y up, +z forward, +x = driver's left",
        "eye": list(frame.EYE),
        "glanceEye": list(frame.GLANCE_EYE),
        "poseJsCheck": pose_check,
        "axisMappingProof": axis_proof,
        "wheel": dict(wheel, turnCheck=wheel_turn_check(files["wheel.glb"])),
        "lever": lever,
        "seats": seats,
        "dials": cluster["dials"],
        "cluster": cluster["cluster"],
        "needles": cluster["needles"],
        "note": cluster["needleNote"],
        "needleTurnCheck": turn_check,
        "files": stats,
        "totals": {"triangles": sum(s["triangles"] for s in stats.values()),
                   "bytes": sum(s["bytes"] for s in stats.values())},
    }
    problems += gear_problems + hole_problems + needle_problems + budget_problems(stats) + fit_problems(manifest)
    manifest["checksFailed"] = problems
    return manifest, problems


def publish(staged, staged_json, out):
    """Copy the checked files from the temporary folder into --out."""
    files, parts_json = output_paths(out)
    os.makedirs(os.path.dirname(parts_json), exist_ok=True)
    for name, path in files.items():
        shutil.copyfile(staged[name], path)
    shutil.copyfile(staged_json, parts_json)


def main():
    args = parse_args()
    # The downloads are untrusted: never let a .blend run its Python (drivers, scripts), whatever flags Blender got.
    bpy.context.preferences.filepaths.use_scripts_auto_execute = False
    started = time.time()
    kit.reset_scene()
    with tempfile.TemporaryDirectory() as work:
        staged, staged_json = output_paths(os.path.join(work, "out"))
        axis_proof = prove_axis_mapping(work)
        built = build_parts(args, staged, work)
        manifest, problems = check_and_describe(args, staged, axis_proof, built)
        if problems:
            raise SystemExit("adapt_parts: FAILED CHECKS, nothing written to --out\n  " + "\n  ".join(problems))
        with open(staged_json, "w") as f:
            json.dump(manifest, f, indent=2, allow_nan=False)
            f.write("\n")
        publish(staged, staged_json, os.path.abspath(args.out))
    print("adapt_parts: done in %.1f s, %d triangles, %.2f MB" % (
        time.time() - started, manifest["totals"]["triangles"], manifest["totals"]["bytes"] / 1e6))


if __name__ == "__main__":
    main()
