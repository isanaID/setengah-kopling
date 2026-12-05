"""Render check pictures of the exported glbs (not of the Blender scene that made them).

    Blender -b --factory-startup --python-exit-code 1 --python assets/cockpit/src/blender/render_previews.py -- \
        --out <dir with wheel.glb, lever.glb, src/parts/*> --shots <dir for PNGs> [--prefix fix2-] [--sets collar,lever]

Gear shots pose the lever and bend the boot with the same maths the game will use (frame.bend_boot).
--sets picks groups of pictures (eye, lever, collar, wheel, cluster, layout); all of them when left out.
Materials come in single-sided from the glbs, so the renderer drops back faces as the game does.
"""
import argparse
import json
import math
import os
import sys

sys.dont_write_bytecode = True                        # no __pycache__ next to the scripts
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import bpy  # noqa: E402
import numpy as np  # noqa: E402
from mathutils import Matrix, Vector  # noqa: E402

import frame  # noqa: E402
import kit  # noqa: E402

FOV_GAME_DEG = frame.FOV_DEG
GLANCE_DEG = frame.GLANCE_PITCH_DEG
LOOK_YAW_DEG = frame.LOOK_YAW_DEG
SIZE_GAME = (1280, 720)
SIZE_CLOSE = (760, 570)       # leather grain compresses badly; this keeps each close-up PNG under 400 KB
SIZE_WIDE = (1280, 640)
SIZE_ZOOM = (1024, 576)
SIZE_COLLAR = (680, 510)      # as SIZE_CLOSE: small enough to stay under 400 KB
FOV_COLLAR_DEG = 8            # the collar fills the picture from the glance-down eye
GLTF_TO_BLENDER = np.array([[1.0, 0, 0], [0, 0, -1.0], [0, 1.0, 0]])


def parse_args():
    if "--" not in sys.argv:
        raise SystemExit("usage: Blender -b --factory-startup --python render_previews.py -- --out DIR --shots DIR")
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", required=True)
    parser.add_argument("--shots", required=True)
    parser.add_argument("--prefix", default="")
    parser.add_argument("--sets", default=",".join(SHOT_SETS))
    args = parser.parse_args(sys.argv[sys.argv.index("--") + 1:])
    unknown = [name for name in args.sets.split(",") if name not in SHOT_SETS]
    if unknown:
        raise SystemExit("unknown --sets %s; choose from %s" % (", ".join(unknown), ", ".join(SHOT_SETS)))
    return args


def bl(point_gltf):
    return Vector(frame.to_blender(point_gltf))


def setup_scene():
    kit.reset_scene()
    scene = bpy.context.scene
    scene.render.engine = "BLENDER_EEVEE_NEXT"
    scene.eevee.taa_render_samples = 32
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGB"
    scene.render.image_settings.compression = 100
    scene.render.dither_intensity = 0.0           # dither noise makes the PNGs three times bigger
    scene.view_settings.view_transform = "Standard"
    world = bpy.data.worlds.new("Sky")
    world.use_nodes = True
    background = world.node_tree.nodes["Background"]
    background.inputs["Color"].default_value = (0.55, 0.65, 0.80, 1.0)
    background.inputs["Strength"].default_value = 0.9
    scene.world = world

    sun = bpy.data.objects.new("Sun", bpy.data.lights.new("Sun", "SUN"))
    sun.data.energy = 3.0
    sun.rotation_euler = (math.radians(50), 0, math.radians(200))   # from ahead, a little to the left
    scene.collection.objects.link(sun)

    bpy.ops.mesh.primitive_plane_add(size=6, location=(0, 0, 0.1))
    floor = bpy.context.active_object
    floor.name = "Floor"
    grey = bpy.data.materials.new("FloorGrey")
    grey.use_nodes = True
    grey.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (0.25, 0.25, 0.25, 1)
    floor.data.materials.append(grey)

    camera = bpy.data.objects.new("Camera", bpy.data.cameras.new("Camera"))
    camera.data.sensor_fit = "VERTICAL"
    camera.data.clip_start = 0.05
    scene.collection.objects.link(camera)
    scene.camera = camera
    return scene, camera


class Stage:
    """The scene, the camera, the loaded parts and where the pictures go."""

    def __init__(self, args):
        out = os.path.abspath(args.out)
        parts_dir = os.path.join(out, "src", "parts")
        os.makedirs(args.shots, exist_ok=True)
        with open(os.path.join(parts_dir, "parts.json")) as f:
            self.manifest = json.load(f)
        self.scene, self.camera = setup_scene()
        self.shots, self.prefix = args.shots, args.prefix
        self.wheel = list(kit.import_glb(os.path.join(out, "wheel.glb")).values())
        self.lever = list(kit.import_glb(os.path.join(out, "lever.glb")).values())
        self.boot = list(kit.import_glb(os.path.join(parts_dir, "boot.glb")).values())[0]
        self.boot_rest = np.array([frame.to_gltf(p) for p in kit.points(self.boot)])
        for name in ("cluster.glb", "seats.glb"):
            kit.import_glb(os.path.join(parts_dir, name))
        self.needles = kit.import_glb(os.path.join(parts_dir, "cluster-needles.glb"))
        self.eye = bl(frame.EYE)

    def shoot(self, name, position, direction, fov_deg, size=SIZE_GAME):
        self.scene.render.resolution_x, self.scene.render.resolution_y = size
        self.camera.location = position
        self.camera.rotation_euler = Vector(direction).to_track_quat("-Z", "Y").to_euler()
        self.camera.data.angle_y = math.radians(fov_deg)
        self.scene.render.filepath = os.path.join(self.shots, self.prefix + name + ".png")
        bpy.ops.render.render(write_still=True)

    def show_wheel(self, shown):
        for ob in self.wheel:
            ob.hide_render = not shown

    def set_gear(self, gear):
        """Pose the lever for a gear about its pivot and bend the boot after it, as the game will."""
        lever = self.manifest["lever"]
        rotation = frame.lever_rotation(*frame.lever_tilt(gear))
        pivot = bl(lever["pivot"])
        turn = Matrix(GLTF_TO_BLENDER @ rotation @ GLTF_TO_BLENDER.T).to_4x4()
        for ob in self.lever:
            ob.matrix_world = Matrix.Translation(pivot) @ turn @ Matrix.Translation(-pivot)
        bent = frame.bend_boot(self.boot_rest, np.array(lever["pivot"]), rotation, lever["bootBaseY"], lever["bootTopY"])
        kit.set_points(self.boot, bent @ GLTF_TO_BLENDER.T)


def eye_shots(stage):
    eye = stage.eye
    down, yaw = math.radians(GLANCE_DEG), math.radians(LOOK_YAW_DEG)
    dials = stage.manifest["dials"]
    dial_mid = (bl(dials["rpm"]["center"]) + bl(dials["speedo"]["center"])) / 2
    stage.shoot("01-eye-forward", eye, (0, -1, 0), FOV_GAME_DEG)
    stage.shoot("02-eye-at-cluster", eye, dial_mid - eye, FOV_GAME_DEG)
    stage.shoot("04-eye-at-cluster-zoom", eye, dial_mid - eye, 24, SIZE_ZOOM)
    stage.show_wheel(False)
    stage.shoot("03-eye-at-cluster-no-wheel", eye, dial_mid - eye, FOV_GAME_DEG)
    stage.shoot("05-eye-at-cluster-zoom-no-wheel", eye, dial_mid - eye, 24, SIZE_ZOOM)
    stage.show_wheel(True)
    stage.shoot("06-eye-look-left63", eye, (math.sin(yaw), -math.cos(yaw), 0), FOV_GAME_DEG)
    stage.shoot("07-eye-look-right63", eye, (-math.sin(yaw), -math.cos(yaw), 0), FOV_GAME_DEG)
    for gear in ("N", "R"):
        stage.set_gear(gear)
        stage.shoot("08-eye-down35-gear%s" % gear, eye, (0, -math.cos(down), -math.sin(down)), FOV_GAME_DEG)
    stage.set_gear("N")


def lever_shots(stage):
    """Knob and boot from the passenger side and from the driver's glance, per gear, with the boot bent."""
    pivot = bl(stage.manifest["lever"]["pivot"])
    aim = pivot + Vector((0, 0, 0.12))
    side_view = pivot + Vector((0.55, 0.26, 0.24))
    for gear in ("N", "1", "3", "R"):
        stage.set_gear(gear)
        stage.shoot("09-lever-side-gear%s" % gear, side_view, aim - side_view, 30, SIZE_CLOSE)
    for gear in ("N", "R"):
        stage.set_gear(gear)
        stage.shoot("10-lever-from-eye-zoom-gear%s" % gear, stage.eye, aim - stage.eye, 22, SIZE_CLOSE)
    stage.set_gear("N")
    top_view = pivot + Vector((0.02, 0.10, 0.50))
    stage.shoot("11-lever-collar-from-above", top_view, aim - top_view, 24, SIZE_CLOSE)


def collar_shots(stage):
    """The glance-down view of the game, and the collar close up from that eye, per gear, with the boot bent.

    The close-ups are where a see-through hole beside the shaft would show the seat or the floor.
    """
    eye = bl(frame.GLANCE_EYE)
    down = math.radians(frame.GLANCE_PITCH_DEG)
    lever = stage.manifest["lever"]
    stage.shoot("19-glance-down-gearN", eye, (0, -math.cos(down), -math.sin(down)), FOV_GAME_DEG)
    for gear in ("N", "1", "3", "6", "R"):
        stage.set_gear(gear)
        rotation = frame.lever_rotation(*frame.lever_tilt(gear))
        collar = bl(frame.pose_about(np.array(lever["collarCentre"]), np.array(lever["pivot"]), rotation))
        stage.shoot("20-collar-from-glance-eye-gear%s" % gear, eye, collar - eye, FOV_COLLAR_DEG, SIZE_COLLAR)
    stage.set_gear("N")


def wheel_shots(stage):
    wheel_pivot = bl(frame.WHEEL_PIVOT)
    stage.shoot("12-wheel-rim-from-eye", stage.eye, wheel_pivot + Vector((0.10, 0, 0.12)) - stage.eye, 22, SIZE_CLOSE)
    close = wheel_pivot + Vector((0.16, 0.22, 0.20))
    stage.shoot("13-wheel-rim-close", close, wheel_pivot + Vector((0.13, 0, 0.12)) - close, 30, SIZE_CLOSE)


def cluster_shots(stage):
    """Cluster square on, needles at rest and at the end of their scales (turned by +sweep about their axis)."""
    stage.show_wheel(False)
    dials = stage.manifest["dials"]
    dial_mid = (bl(dials["rpm"]["center"]) + bl(dials["speedo"]["center"])) / 2
    normal = bl(frame.DIAL_NORMAL)
    stage.shoot("14-cluster-needles-at-rest", dial_mid + normal * 0.36, -normal, 50, SIZE_WIDE)
    for name, needle in stage.needles.items():
        facts = stage.manifest["needles"][name]
        sweep = math.radians((facts["endDeg"] - facts["restDeg"]) % 360)
        pivot = bl(facts["pivot"])
        spin = Matrix.Translation(pivot) @ Matrix.Rotation(sweep, 4, bl(facts["axis"])) @ Matrix.Translation(-pivot)
        needle.matrix_world = spin @ needle.matrix_world
    stage.shoot("15-cluster-needles-at-end", dial_mid + normal * 0.36, -normal, 50, SIZE_WIDE)
    stage.shoot("16-cluster-oblique", dial_mid + Vector((0.20, 0.24, 0.08)), Vector((-0.20, -0.24, -0.08)), 45, SIZE_WIDE)
    stage.show_wheel(True)


def layout_shots(stage):
    stage.camera.data.type = "ORTHO"
    stage.camera.data.ortho_scale = 2.2
    stage.shoot("17-side-from-left", Vector((5, -0.1, 0.75)), (-1, 0, 0), FOV_GAME_DEG)
    stage.shoot("18-top", Vector((0, -0.1, 5)), (0, 0, -1), FOV_GAME_DEG)


def main():
    # The glbs are our own output, but keep the same guard as the build: no Python from loaded files.
    bpy.context.preferences.filepaths.use_scripts_auto_execute = False
    args = parse_args()
    stage = Stage(args)
    for name in args.sets.split(","):
        SHOT_SETS[name](stage)


# In this order when all are made: layout_shots leaves the camera orthographic.
SHOT_SETS = {"eye": eye_shots, "lever": lever_shots, "collar": collar_shots, "wheel": wheel_shots,
             "cluster": cluster_shots, "layout": layout_shots}


if __name__ == "__main__":
    main()
