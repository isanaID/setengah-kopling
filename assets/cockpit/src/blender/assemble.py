"""Assemble the runtime cockpit files from the Task 3b geometry and the Task 3a parts, headless.

    Blender -b --factory-startup --python-exit-code 1 --python assets/cockpit/src/blender/assemble.py -- \
        --cc0 <unpacked cc0 dir> [--out <dir>] [--world-scene <file>] [--sky-env <file>] [--render-look <file>]

--cc0 holds the unpacked ambientCG zips (Plastic012B, Fabric030, Fabric034, Metal011) and Poly Haven's
rubber_tiles 1k maps, in any folder layout (the maps are found by file name).
--out (default: assets/cockpit, found from this script's place) receives cockpit.glb, the three
pedal files and layout.json; src/assemble.json is always written there, also when a check fails.

Reads assets/cockpit/src/geometry/{shell,pedal-*}.glb and shell.json, src/parts/{boot,cluster,
seats}.glb and parts.json, and (for the checks only) wheel.glb and lever.glb from assets/cockpit
(found from this script's place, whatever --out says). The game's light is read from the repo's
src/world-scene.js, src/sky-env.js and src/render-look.js (read only; the three options point at other
copies) and turns into the fabric tints at every build (game_light.py); the run prints whether the
light differs from the one the last assemble.json in --out recorded. Geometry is never moved. The scene is built twice in a temporary folder; the run fails (exit 1,
--out left as it was apart from src/assemble.json) when the two builds differ or any check fails.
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
COCKPIT = os.path.normpath(os.path.join(HERE, "..", ".."))
REPO = os.path.normpath(os.path.join(COCKPIT, "..", ".."))
sys.dont_write_bytecode = True
warnings.filterwarnings("ignore", message=".*encountered in matmul", category=RuntimeWarning)
sys.path.insert(0, HERE)

import bpy  # noqa: E402

import assemble_checks as checks  # noqa: E402
import assemble_scene as scene  # noqa: E402
import game_light  # noqa: E402
import glb_io  # noqa: E402
import kit_tex  # noqa: E402
import layout  # noqa: E402
import pose_js  # noqa: E402

PARTS = ("boot.glb", "cluster.glb", "seats.glb")
RUNTIME = ("cockpit.glb",) + scene.PEDAL_FILES + ("wheel.glb", "lever.glb")
PNG_FROM_3A = ("cluster-dials", "cluster-lamp-icons")          # 3a's own PNGs, kept as they came in
REBUILD = ("/Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup --python-exit-code 1 "
           "--python assets/cockpit/src/blender/assemble.py -- --cc0 <folder with the unpacked CC0 maps>")


def parse_args():
    if "--" not in sys.argv:
        raise SystemExit("usage: Blender -b --factory-startup --python assemble.py -- --cc0 DIR [--out DIR]")
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cc0", required=True)
    parser.add_argument("--out", default=COCKPIT)
    defaults = game_light.default_paths()
    parser.add_argument("--world-scene", default=defaults["world"])
    parser.add_argument("--sky-env", default=defaults["sky"])
    parser.add_argument("--render-look", default=defaults["look"])
    return parser.parse_args(sys.argv[sys.argv.index("--") + 1:])


def label(path):
    full = os.path.normpath(os.path.abspath(path))
    return os.path.relpath(full, REPO) if full.startswith(REPO + os.sep) else "outside the repo: " + os.path.basename(full)


def input_files():
    geometry, parts = os.path.join(COCKPIT, "src", "geometry"), os.path.join(COCKPIT, "src", "parts")
    files = {"shell.glb": os.path.join(geometry, "shell.glb"), "shell.json": os.path.join(geometry, "shell.json"),
             "parts.json": os.path.join(parts, "parts.json")}
    files.update({name: os.path.join(geometry, name) for name in scene.PEDAL_FILES})
    files.update({name: os.path.join(parts, name) for name in PARTS})
    files.update({name: os.path.join(COCKPIT, name) for name in ("wheel.glb", "lever.glb")})
    missing = [label(p) for p in files.values() if not os.path.isfile(p)]
    if missing:
        raise SystemExit("assemble: missing inputs: " + ", ".join(missing))
    return files


def read_json(path):
    with open(path) as f:
        return json.load(f)


def build_once(files, shell_json, cc0_dir, folder, light):
    """One full build in its own folder: fresh Blender data, fresh texture cache."""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.preferences.filepaths.use_scripts_auto_execute = False
    kit_tex.reset()
    tex, out = os.path.join(folder, "tex"), os.path.join(folder, "out")
    os.makedirs(tex)
    inputs = {name: files[name] for name in PARTS + scene.PEDAL_FILES + ("shell.glb",)}
    inputs["pedals"] = scene.pedal_inputs(shell_json)
    outputs, notes = scene.build_scene(inputs, cc0_dir, tex, light)
    return scene.export(outputs, out), notes


def write_json(data, path):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w") as f:
        json.dump(data, f, indent=2, allow_nan=False)
        f.write("\n")


def placement(shell_json):
    where = {name: "cockpit.glb" for name in PARTS + ("shell.glb",)}
    where.update({info["file"]: info["file"] for info in shell_json["pedals"].values()})
    return where


def node_set_problems(built, files, where):
    """Each output file holds exactly the nodes of its inputs, no more."""
    found = []
    for out_name, path in built.items():
        wanted = set()
        for in_name, target in where.items():
            if target == out_name:
                wanted |= set(checks.node_facts(files[in_name]))
        extra = sorted(set(checks.node_facts(path)) - wanted)
        if extra:
            found.append("%s: nodes not in any input: %s" % (out_name, extra))
    return found


def run_checks(files, built, second, layout_path, parts_json, shell_json, notes):
    runtime = dict(built, **{name: files[name] for name in ("wheel.glb", "lever.glb")})
    where = placement(shell_json)
    problems = checks.node_problems({n: files[n] for n in where}, built, where)
    problems += node_set_problems(built, files, where)
    for name, path in built.items():
        problems += checks.frame_problems(name, path)
    for name, path in runtime.items():
        problems += checks.material_problems(name, path) + checks.texture_problems(name, path, PNG_FROM_3A)
    problems += checks.roundtrip_problems({n: files[n] for n in PARTS}, built["cockpit.glb"])
    stats = {name: glb_io.glb_stats(path) for name, path in runtime.items()}
    problems += checks.budget_problems(stats, os.path.getsize(layout_path))
    problems += layout.problems(read_json(layout_path), parts_json, shell_json)
    problems += checks.game_validate_problems(layout_path, os.path.join(REPO, *pose_js.POSE_JS_IN_REPO))
    problems += checks.identical_problems(built, second)
    problems += ["%s: rubber UVs of the %s faces span %s, more than one tile (a seam crosses them)" % (pad, group, facts["uvSpan"])
                 for pad, groups in sorted(notes["padUv"].items()) for group, facts in sorted(groups.items())
                 if not facts["insideOneTile"]]
    return stats, problems


def describe(stats, layout_path):
    files = {}
    for name in RUNTIME:
        s = stats[name]
        files[name] = {"bytes": s["bytes"], "triangles": s["triangles"], "bboxMin": s["bboxMin"], "bboxMax": s["bboxMax"],
                       "nodes": [{"node": p["node"], "material": p["material"], "triangles": p["triangles"]}
                                 for p in s["primitives"]],
                       "materials": s["materials"],
                       "textures": [{k: t[k] for k in ("name", "mime", "width", "height", "bytes")} for t in s["textures"]]}
    layout_bytes = os.path.getsize(layout_path)
    totals = {"triangles": sum(f["triangles"] for f in files.values()),
              "glbBytes": sum(f["bytes"] for f in files.values()), "layoutBytes": layout_bytes}
    totals["bytes"] = totals["glbBytes"] + layout_bytes
    totals["triangleBudget"], totals["byteBudget"] = scene.frame.RUNTIME_TRIANGLE_BUDGET, scene.frame.RUNTIME_BYTE_BUDGET
    return files, totals


def game_light_paths(args):
    return [os.path.abspath(p) for p in (args.world_scene, args.sky_env, args.render_look)]


def publish(built, layout_path, out):
    for name, path in built.items():
        shutil.copyfile(path, os.path.join(out, name))
    shutil.copyfile(layout_path, os.path.join(out, "layout.json"))


def light_report(light, out):
    """The game light's values for assemble.json, and one line for the console saying whether they differ
    from the ones the last assemble.json in `out` recorded (the tints are recomputed either way). The line
    stays out of assemble.json, which must not depend on the run before it."""
    described = game_light.describe(light)
    last = os.path.join(out, "src", "assemble.json")
    old = read_json(last).get("gameLight") if os.path.isfile(last) else None
    changed = game_light.changes(old, described) if old is not None else []
    tints = scene.fabric_tints(light)
    where = ", ".join(sorted(light["files"].values()))
    if old is None:
        line = "game light read from %s (the last assemble.json in --out recorded none); fabric tints %s / %s" % (
            where, tints["down"], tints["side"])
    elif not changed:
        line = "game light as in the last build (%s); fabric tints %s / %s" % (where, tints["down"], tints["side"])
    else:
        line = "game light CHANGED since the last build (%s): %s; fabric tints recomputed: %s / %s" % (
            where, "; ".join(changed), tints["down"], tints["side"])
    return described, line


def not_written(summary):
    """After failed checks nothing reaches --out: the hashes would name files that do not exist there."""
    summary["sha256"] = {name: "not written (checks failed)" for name in summary["sha256"]}
    summary["failedBuild"] = summary.pop("outputs")
    summary["failedBuild"]["layout.json"]["sha256"] = "not written (checks failed)"
    return summary


def main():
    args = parse_args()
    started = time.time()
    files = input_files()
    light = game_light.read({"world": args.world_scene, "sky": args.sky_env, "look": args.render_look})
    parts_json, shell_json = read_json(files["parts.json"]), read_json(files["shell.json"])
    out = os.path.abspath(args.out)
    light_facts, light_line = light_report(light, out)
    print("assemble: " + light_line)
    with tempfile.TemporaryDirectory() as work:
        built, notes = build_once(files, shell_json, os.path.abspath(args.cc0), os.path.join(work, "a"), light)
        second, _ = build_once(files, shell_json, os.path.abspath(args.cc0), os.path.join(work, "b"), light)
        layout_path = os.path.join(work, "layout.json")
        with open(layout_path, "w") as f:
            json.dump(layout.build_layout(parts_json, shell_json), f, indent=2, allow_nan=False)
            f.write("\n")
        stats, problems = run_checks(files, built, second, layout_path, parts_json, shell_json, notes)
        outputs, totals = describe(stats, layout_path)
        summary = {
            "frame": "glTF: metres, +y up, +z forward, +x = driver's left; every node baked, no root transform",
            "rebuild": REBUILD,
            "inputs": {label(p): checks.sha256(p) for p in sorted(files.values()) + sorted(game_light_paths(args))},
            "cc0Maps": {os.path.basename(p): checks.sha256(p) for p in scene.cc0_sources(args.cc0)},
            "materials": scene.material_table(light),
            "gameLight": light_facts,
            "outputs": dict(outputs, **{"layout.json": {"bytes": totals["layoutBytes"], "sha256": checks.sha256(layout_path)}}),
            "sha256": {name: checks.sha256(path) for name, path in built.items()},
            "totals": totals,
            "rebuildIdentical": not any(p.startswith("rebuild:") for p in problems),
            "notes": notes,
            "checksFailed": problems,
            "runtimeFilesWritten": not problems,
        }
        if problems:
            summary = not_written(summary)
        else:
            publish(built, layout_path, out)
        write_json(summary, os.path.join(out, "src", "assemble.json"))
    if problems:
        raise SystemExit("assemble: FAILED CHECKS, runtime files not written\n  " + "\n  ".join(problems))
    print("assemble: done in %.1f s, %d triangles, %.2f MB" % (time.time() - started, totals["triangles"], totals["bytes"] / 1e6))


if __name__ == "__main__":
    main()
