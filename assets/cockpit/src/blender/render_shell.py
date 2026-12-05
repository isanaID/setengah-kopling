"""Render check pictures of the SolidCraft shell and pedals together with the 3a parts.

    Blender -b --factory-startup --python-exit-code 1 --python assets/cockpit/src/blender/render_shell.py -- \
        --out assets/cockpit --shots <dir for PNGs> [--prefix r1-] [--pedals 0.0] [--sets base,f1]

--pedals turns the three pedals about their pivot by that share of full travel (0..1); the pivot and axis of
each pedal come from geometry/shell.json and the travel from frame.PEDAL_TRAVEL (checked against the game).
--sets picks the shot sets: base (the seven task 3b views) and f1 (fix round 1: glance-down at rest, the
boot base from the glance-down eye in gears N, 1 and R, glance-down with the head turned 63 deg toward +x).
The shell has plain SolidCraft colours; task 3c gives it its real materials.
"""
import argparse
import json
import math
import os
import sys

sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import bpy  # noqa: E402
from mathutils import Matrix  # noqa: E402

import frame  # noqa: E402
import kit  # noqa: E402
import render_previews as rp  # noqa: E402

BOOT_BASE_AIM = (-0.030, 0.540, 0.272)   # car frame: centre of the boot foot (boot-outline.json) at the console top
FOV_BOOT_DEG = 14                        # the boot base and the console round it fill the picture


def parse_args():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", required=True)
    parser.add_argument("--shots", required=True)
    parser.add_argument("--prefix", default="")
    parser.add_argument("--pedals", type=float, default=0.0)
    parser.add_argument("--sets", default="base", help="comma list of: " + ", ".join(SHOT_SETS))
    args = parser.parse_args(sys.argv[sys.argv.index("--") + 1:])
    args.sets = [name for name in args.sets.split(",") if name]
    unknown = [name for name in args.sets if name not in SHOT_SETS]
    if unknown:
        parser.error("unknown shot set %s" % unknown)
    return args


def load_pedals(geometry, share):
    """Import each pedal file (pad and arm) and turn it about its own pivot and axis from shell.json."""
    with open(os.path.join(geometry, "shell.json")) as f:
        pedals = json.load(f)["pedals"]
    for facts in pedals.values():
        objects = [ob for ob in kit.import_glb(os.path.join(geometry, facts["file"])).values() if ob.type == "MESH"]
        bpy.context.view_layer.update()
        pivot = rp.bl(facts["pivot"])
        turn = Matrix.Rotation(share * frame.PEDAL_TRAVEL, 4, rp.bl(facts["axis"]))
        for ob in objects:
            ob.matrix_world = Matrix.Translation(pivot) @ turn @ Matrix.Translation(-pivot) @ ob.matrix_world


def glance_direction(yaw_deg):
    """The game's glance-down view direction (pitch -GLANCE_DEG) with the head turned yaw_deg toward +x."""
    down, yaw = math.radians(frame.GLANCE_PITCH_DEG), math.radians(yaw_deg)
    return rp.bl((math.cos(down) * math.sin(yaw), -math.sin(down), math.cos(down) * math.cos(yaw)))


def base_shots(stage, shell):
    eye, glance = stage.eye, rp.bl(frame.GLANCE_EYE)
    yaw = math.radians(frame.LOOK_YAW_DEG)
    fov = rp.FOV_GAME_DEG
    stage.shoot("01-eye-forward", eye, (0, -1, 0), fov)
    stage.shoot("02-eye-left63", eye, (math.sin(yaw), -math.cos(yaw), 0), fov)
    stage.shoot("03-eye-right63", eye, (-math.sin(yaw), -math.cos(yaw), 0), fov)
    stage.shoot("04-glance-down", glance, glance_direction(0.0), fov)
    stage.shoot("05-eye-at-cluster-zoom", eye, rp.bl(stage.manifest["dials"]["rpm"]["center"]) - eye, 30)
    outside = rp.bl((2.3, 1.9, 3.0))
    stage.shoot("06-outside-front-left", outside, rp.bl((0.0, 0.9, 0.4)) - outside, 40)
    for name in ("Headliner", "SunVisorL", "SunVisorR"):
        shell[name].hide_render = True
    above = rp.bl((1.6, 2.9, -1.6))
    stage.shoot("07-above-rear-left-no-roof", above, rp.bl((-0.1, 0.6, 0.5)) - above, 45)
    for name in ("Headliner", "SunVisorL", "SunVisorR"):
        shell[name].hide_render = False


def f1_shots(stage, shell):
    """Fix round 1: the boot seat as the driver sees it at a glance."""
    glance = rp.bl(frame.GLANCE_EYE)
    stage.set_gear("N")
    stage.shoot("glance-down-rest", glance, glance_direction(0.0), rp.FOV_GAME_DEG)
    for gear in ("N", "1", "R"):
        stage.set_gear(gear)
        stage.shoot("boot-base-gear-%s" % gear, glance, rp.bl(BOOT_BASE_AIM) - glance, FOV_BOOT_DEG, rp.SIZE_CLOSE)
    stage.set_gear("N")
    stage.shoot("glance-down-yaw63", glance, glance_direction(frame.LOOK_YAW_DEG), rp.FOV_GAME_DEG)


SHOT_SETS = {"base": base_shots, "f1": f1_shots}


def main():
    bpy.context.preferences.filepaths.use_scripts_auto_execute = False
    args = parse_args()
    stage = rp.Stage(args)
    geometry = os.path.join(os.path.abspath(args.out), "src", "geometry")
    shell = kit.import_glb(os.path.join(geometry, "shell.glb"))
    load_pedals(geometry, args.pedals)
    bpy.context.view_layer.update()
    for name in args.sets:
        SHOT_SETS[name](stage, shell)


if __name__ == "__main__":
    main()
