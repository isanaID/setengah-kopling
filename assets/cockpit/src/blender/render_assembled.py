"""Render check pictures of the runtime cockpit files with light that imitates the game.

    Blender -b --factory-startup --python-exit-code 1 --python assets/cockpit/src/blender/render_assembled.py -- \
        --out assets/cockpit --shots <dir for JPEGs> [--prefix p-]

Loads cockpit.glb, wheel.glb, lever.glb and the three pedal files as they are (single-sided materials,
lever in N, pedals at rest). The light is read from the game's files by game_light.py (src/world-scene.js,
src/sky-env.js, src/render-look.js): the sun from SUN_RAW, and a world that adds the sky env map's
gradient to the hemisphere light. three.js's ACES curve is not in Blender; AgX with the game's exposure
stands in for it, so tones are close, not equal. As in the
game, only the sun casts shadows: the world light reaches every surface unoccluded (fast GI off).
"""
import argparse
import math
import os
import sys

sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import bpy  # noqa: E402
import numpy as np  # noqa: E402
from mathutils import Vector  # noqa: E402

import frame  # noqa: E402
import game_light  # noqa: E402
import kit  # noqa: E402
from render_previews import bl  # noqa: E402

FILES = ("cockpit.glb", "wheel.glb", "lever.glb", "pedal-clutch.glb", "pedal-brake.glb", "pedal-gas.glb")
SIZE = (1280, 720)
JPEG_QUALITY = 85
LIGHT = game_light.read()
SKY_ROWS = 256
CYCLES_SAMPLES = 128


linear = game_light.srgb_hex_to_linear


def sky_image():
    """Equirect image, height-only: env radiance (sky-env.js) plus the hemisphere light turned into radiance
    (three.js lights a surface with albedo * irradiance / pi, Blender with albedo * radiance)."""
    elevation = (np.arange(SKY_ROWS) + 0.5) / SKY_ROWS * math.pi - math.pi / 2       # bottom row first
    up = np.sin(elevation)[:, None]
    env = game_light.env_radiance(LIGHT, np.sin(elevation))
    # Sky colour above the horizon, ground colour below: a plane tilted by t from up then sees
    # ground + (sky - ground) * (1 + cos t) / 2, exactly three.js's hemisphere light mix.
    hemi = np.where(up >= 0, linear(LIGHT["hemiSky"]), linear(LIGHT["hemiGround"])) * LIGHT["hemiIntensity"] / math.pi
    rows = env + hemi
    pixels = np.ones((SKY_ROWS, 4, 4), dtype=np.float32)
    pixels[:, :, :3] = rows[:, None, :]
    image = bpy.data.images.new("GameSky", 4, SKY_ROWS, float_buffer=True)
    image.pixels.foreach_set(pixels.ravel())
    return image


def setup_scene():
    kit.reset_scene()
    scene = bpy.context.scene
    scene.render.engine = "BLENDER_EEVEE_NEXT"
    scene.eevee.taa_render_samples = 64
    scene.eevee.use_shadows = True          # the game's cabin shadow light: the sun casts shadows
    scene.eevee.use_fast_gi = False         # three.js hemisphere and env light are not occluded; nor is ours
    scene.render.image_settings.file_format = "JPEG"
    scene.render.image_settings.quality = JPEG_QUALITY
    scene.render.resolution_x, scene.render.resolution_y = SIZE
    try:
        scene.view_settings.view_transform = "AgX"
    except TypeError:
        scene.view_settings.view_transform = "Filmic"
    scene.view_settings.exposure = math.log2(LIGHT["exposure"])
    world = bpy.data.worlds.new("GameSky")
    world.use_nodes = True
    tree = world.node_tree
    env = tree.nodes.new("ShaderNodeTexEnvironment")
    env.image = sky_image()
    env.interpolation = "Linear"
    tree.links.new(env.outputs["Color"], next(n for n in tree.nodes if n.type == "BACKGROUND").inputs["Color"])
    scene.world = world
    sun = bpy.data.objects.new("Sun", bpy.data.lights.new("Sun", "SUN"))
    sun.data.energy = LIGHT["sunIntensity"]
    sun.data.color = tuple(linear(LIGHT["sunColor"]))
    sun.data.angle = math.radians(0.6)
    sun.rotation_euler = (-bl(LIGHT["sunRaw"])).to_track_quat("-Z", "Y").to_euler()
    scene.collection.objects.link(sun)
    camera = bpy.data.objects.new("Camera", bpy.data.cameras.new("Camera"))
    camera.data.sensor_fit = "VERTICAL"
    camera.data.clip_start = 0.02
    scene.collection.objects.link(camera)
    scene.camera = camera
    return scene, camera


def shoot(scene, camera, path, position_gltf, aim_gltf=None, direction_bl=None, fov_deg=frame.FOV_DEG):
    position = bl(position_gltf)
    direction = Vector(direction_bl) if direction_bl is not None else bl(aim_gltf) - position
    camera.location = position
    camera.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
    camera.data.angle_y = math.radians(fov_deg)
    scene.render.filepath = path
    bpy.ops.render.render(write_still=True)


def glance_direction(yaw_deg):
    down, yaw = math.radians(frame.GLANCE_PITCH_DEG), math.radians(yaw_deg)
    return bl((math.cos(down) * math.sin(yaw), -math.sin(down), math.cos(down) * math.cos(yaw)))


def main():
    bpy.context.preferences.filepaths.use_scripts_auto_execute = False
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", required=True)
    parser.add_argument("--shots", required=True)
    parser.add_argument("--prefix", default="")
    args = parser.parse_args(sys.argv[sys.argv.index("--") + 1:])
    scene, camera = setup_scene()
    for name in FILES:
        kit.import_glb(os.path.join(os.path.abspath(args.out), name))
    os.makedirs(args.shots, exist_ok=True)

    def path(name):
        return os.path.join(args.shots, args.prefix + name + ".jpg")

    yaw = math.radians(frame.LOOK_YAW_DEG)
    shoot(scene, camera, path("01-eye-forward"), frame.EYE, direction_bl=(0, -1, 0))
    shoot(scene, camera, path("02-eye-left63"), frame.EYE, direction_bl=(math.sin(yaw), -math.cos(yaw), 0))
    shoot(scene, camera, path("03-eye-right63"), frame.EYE, direction_bl=(-math.sin(yaw), -math.cos(yaw), 0))
    shoot(scene, camera, path("04-glance-down"), frame.GLANCE_EYE, direction_bl=glance_direction(0.0))
    shoot(scene, camera, path("05-dash-top-close"), (0.05, 1.12, 0.45), aim_gltf=(0.25, 0.90, 0.85), fov_deg=40)
    shoot(scene, camera, path("06-door-card-close"), (-0.25, 0.95, 0.05), aim_gltf=(-0.72, 0.70, 0.30), fov_deg=45)
    shoot(scene, camera, path("07-pedals-close"), (-0.22, 0.78, 0.45), aim_gltf=(-0.37, 0.45, 0.92), fov_deg=45)
    ambient_only_cycles(scene)
    shoot(scene, camera, path("08-eye-forward-ambient-cycles"), frame.EYE, direction_bl=(0, -1, 0))
    shoot(scene, camera, path("09-glance-down-ambient-cycles"), frame.GLANCE_EYE, direction_bl=glance_direction(0.0))


def ambient_only_cycles(scene):
    """The game's ambient light (hemisphere + env map) exactly: EEVEE's world light is a smooth fit that
    lets the bright sky reach surfaces facing down (a white plane facing down gets (0.16, 0.23, 0.20)
    in EEVEE, (0.099, 0.148, 0.073) in Cycles and in the integral of the game's light), so this shot uses
    Cycles, without the sun, and the meshes seen by the camera only (no shadow, no bounce), as three.js
    does for that light."""
    scene.render.engine = "CYCLES"
    scene.cycles.samples = CYCLES_SAMPLES
    scene.cycles.use_denoising = True
    for ob in scene.objects:
        if ob.type == "LIGHT":
            ob.hide_render = True
        elif ob.type == "MESH":
            ob.visible_shadow = ob.visible_diffuse = ob.visible_glossy = ob.visible_transmission = False


if __name__ == "__main__":
    main()
