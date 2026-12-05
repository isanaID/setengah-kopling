"""Read the game's light from the text of src/world-scene.js, src/sky-env.js and src/render-look.js
(read only), and give the light a surface gets from it. Plain Python + numpy, no Blender.

assemble_scene.py turns that light into the headliner and sun-visor tints, render_assembled.py builds
its sky from it, so a change in the game's light changes the tints at the next build instead of
leaving them stale. Comments are removed first (pose_js.strip_comments); every value must be found
exactly once in its file, and the two lines of sky-env.js's gradient must be the formula this module
copies. Anything else stops the build with a line naming the file.

The intensities come from render-look.js: render.js sets hemi.intensity and sun.intensity from
LOOK[TONE] after world-scene.js made the lights, and TONE is TONE_CHOICES[0] (ACES, settled at gate M14).
"""
import os
import re

import numpy as np

import pose_js

FILES = {"world": ("src", "world-scene.js"), "sky": ("src", "sky-env.js"), "look": ("src", "render-look.js")}
HEX = r"(0x[0-9a-fA-F]{6})"
NUM = r"(-?[0-9]*\.?[0-9]+)"
# skyColors()'s gradient with every space removed: zenith above (square root of the height), ground
# below (reached a quarter of the way down). game_light copies exactly this.
SKY_ABOVE = "if(dir.y>=0)c.copy(horizon).lerp(zenith,Math.sqrt(dir.y));"
SKY_BELOW = "elsec.copy(horizon).lerp(ground,Math.min(1,-dir.y*4));"
ELEVATION_STEPS, AZIMUTH_STEPS = 2048, 1024


def default_paths():
    return {key: os.path.join(pose_js.REPO_ROOT, *parts) for key, parts in FILES.items()}


def _text(path):
    if not os.path.isfile(path):
        raise SystemExit("game_light: %s not found; the headliner and visor tints are made from the game's light"
                         % pose_js.label(path))
    with open(path) as f:
        return pose_js.strip_comments(f.read())


def _once(text, path, what, pattern):
    found = re.findall(pattern, text)
    if len(found) != 1:
        raise SystemExit("game_light: %s found %d times in %s, expected once (pattern %s)"
                         % (what, len(found), pose_js.label(path), pattern))
    return found[0]


def read(paths=None):
    """The game's light as a dict of plain values, plus "files": the label of each file read."""
    paths = dict(default_paths(), **(paths or {}))
    world, sky, look = (_text(paths[k]) for k in ("world", "sky", "look"))
    hemi = _once(world, paths["world"], "new THREE.HemisphereLight(sky, ground, intensity)",
                 r"new THREE\.HemisphereLight\(\s*%s\s*,\s*%s\s*,\s*%s\s*\)" % (HEX, HEX, NUM))
    sun = _once(world, paths["world"], "new THREE.DirectionalLight(colour, intensity)",
                r"new THREE\.DirectionalLight\(\s*%s\s*,\s*%s\s*\)" % (HEX, NUM))
    env = {name: int(_once(sky, paths["sky"], name, r"\bconst %s = %s;" % (name, HEX)), 16)
           for name in ("ZENITH", "HORIZON", "GROUND", "SUN_COLOR")}
    flat = re.sub(r"\s+", "", sky)
    for line in (SKY_ABOVE, SKY_BELOW):
        if flat.count(line) != 1:
            raise SystemExit("game_light: the sky gradient in %s is no longer `%s` (found %d times); "
                             "game_light.env_radiance copies it, update both" % (pose_js.label(paths["sky"]), line, flat.count(line)))
    tones = _once(look, paths["look"], "TONE_CHOICES", r"\bexport const TONE_CHOICES = Object\.freeze\(\[\s*'(\w+)'")
    aces = _once(look, paths["look"], "LOOK.%s" % tones, r"\b%s: Object\.freeze\(\{\s*exposure: %s, hemi: %s, sun: %s \}\)"
                 % (tones, NUM, NUM, NUM))
    sun_raw = _once(look, paths["look"], "SUN_RAW", r"\bconst SUN_RAW = \{ x: %s, y: %s, z: %s \};" % (NUM, NUM, NUM))
    return {
        "files": {key: pose_js.label(path) for key, path in sorted(paths.items())},
        "hemiSky": int(hemi[0], 16), "hemiGround": int(hemi[1], 16),
        "hemiIntensity": float(aces[1]), "hemiIntensityInConstructor": float(hemi[2]),
        "sunColor": int(sun[0], 16), "sunIntensity": float(aces[2]), "sunIntensityInConstructor": float(sun[1]),
        "sunRaw": [float(v) for v in sun_raw], "tone": tones, "exposure": float(aces[0]),
        "envZenith": env["ZENITH"], "envHorizon": env["HORIZON"], "envGround": env["GROUND"], "envSunColor": env["SUN_COLOR"],
    }


def srgb_hex_to_linear(value):
    rgb = np.array([(value >> 16) & 255, (value >> 8) & 255, value & 255]) / 255.0
    return np.where(rgb <= 0.04045, rgb / 12.92, ((rgb + 0.055) / 1.055) ** 2.4)


def env_radiance(light, up):
    """sky-env.js's gradient (linear), for the height `up` (sine of the elevation) of each direction."""
    zenith, horizon, ground = (srgb_hex_to_linear(light[k]) for k in ("envZenith", "envHorizon", "envGround"))
    up = np.asarray(up, dtype=float)[..., None]
    return np.where(up >= 0, horizon + (zenith - horizon) * np.sqrt(np.clip(up, 0, 1)),
                    horizon + (ground - horizon) * np.clip(-up * 4, 0, 1))


def light_on(light, normal_up):
    """Linear light on a surface whose normal has height `normal_up` (its y in the car frame): albedo
    times this is what three.js shows from the ambient light. The env map's diffuse share is the
    cosine-weighted mean of its radiance (its irradiance / pi), the hemisphere light's is
    mix(ground, sky, (y + 1) / 2) * intensity / pi. The sun patch in the env map and the sun itself are
    left out: the patch turns with the car's heading and the sun is shadowed in the cabin."""
    elevation = ((np.arange(ELEVATION_STEPS) + 0.5) / ELEVATION_STEPS - 0.5) * np.pi
    azimuth = (np.arange(AZIMUTH_STEPS) + 0.5) / AZIMUTH_STEPS * 2 * np.pi
    side = np.sqrt(max(0.0, 1.0 - normal_up * normal_up))
    cos_el = np.cos(elevation)[:, None]
    cosine = np.clip(normal_up * np.sin(elevation)[:, None] + side * cos_el * np.cos(azimuth)[None, :], 0, None)
    solid = cos_el * (np.pi / ELEVATION_STEPS) * (2 * np.pi / AZIMUTH_STEPS)
    weight = (cosine * solid).sum(1)
    env = (env_radiance(light, np.sin(elevation)) * weight[:, None]).sum(0) / np.pi
    sky, ground = srgb_hex_to_linear(light["hemiSky"]), srgb_hex_to_linear(light["hemiGround"])
    hemi = (ground + (sky - ground) * (normal_up + 1) / 2) * light["hemiIntensity"] / np.pi
    return env + hemi


def neutral_tint(light, normal_up):
    """baseColorFactor that makes light_on(normal_up) neutral: each channel scaled down to the dimmest."""
    lit = light_on(light, normal_up)
    return tuple(round(float(c), 4) for c in lit.min() / lit)


def describe(light):
    """The values as assemble.json writes them (colours as 0x hex strings)."""
    return {k: ("0x%06x" % v if k.startswith(("hemiSky", "hemiGround", "sunColor", "env")) else v)
            for k, v in light.items()}


def changes(old, new):
    """One line per value that differs from the last build's assemble.json gameLight (files left out);
    old must be that dict, not None."""
    return ["%s %s -> %s" % (k, old.get(k), v) for k, v in sorted(new.items()) if k != "files" and old.get(k) != v]
