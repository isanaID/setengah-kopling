"""The car frame and the fixed cockpit numbers, in one place.

Game (glTF) frame: metres, +y up, +z forward, +x = driver's left. Driver sits at x -0.38 (RHD).
Blender frame used while building: forward = -Y, up = +Z, driver's left = +X.
The glTF exporter (+Y up) maps Blender (x, y, z) to glTF (x, z, -y); adapt_parts.py proves it.
"""
import math

import numpy as np

EYE = (-0.38, 1.22, -0.10)

WHEEL_PIVOT = (-0.38, 0.90, 0.50)
WHEEL_AXIS = (0.0, -0.422618, 0.906308)   # points forward and down
WHEEL_OUTER_DIAMETER = 0.37
WHEEL_TUBE_DIAMETER = 0.030                # rim cross-section, across (radial)
WHEEL_TUBE_DEPTH = 0.032                   # rim cross-section, along the steering axis
WHEEL_TUBE_TOLERANCE = 0.001               # the build fails when the exported rim misses the two sizes by more

# Dial centres. Their distance sets the size of the whole cluster (fix round 1, Ruling 17:
# 0.098 m apart makes the big dial faces 90 mm across, and y 0.904 puts every gauge inside
# the upper opening of the wheel as seen from the eye). Both stay centred on the driver.
DIAL_RPM = (-0.331, 0.904, 0.748387)
DIAL_SPEEDO = (-0.429, 0.904, 0.748387)
DIAL_NORMAL = (0.0, 0.275637, -0.961262)   # out of the dial face, toward the driver
SIGHTLINE_FLOOR_DEG = -10.5                # nothing in the cluster may be above this, seen from the eye
DIAL_PLACE_TOLERANCE = 0.0001              # a placed dial centre may miss its constant by this much (m)
MARK_RING_MARGIN = 1.04                    # a big dial must show out to this share of its tick ring radius

LEVER_PIVOT = (-0.03, 0.58, 0.27)
LEVER_LENGTH = 0.24                        # pivot to knob top, along the lever
LEVER_LEAN = (-0.05, 1.0, -0.10)           # glTF direction: slightly toward the driver and back
KNOB_DIAMETER = 0.050
SHAFT_RADIUS = 0.0044                      # the plain shaft tube
SHAFT_INTO_KNOB = 0.015                    # the shaft ends this far inside the knob's neck
SHAFT_CLEARANCE = 0.001                    # gap between the shaft and the boot's collar hole
COLLAR_CLEARANCE_MAX = 0.0015              # the build fails when the gap is wider than this anywhere round the shaft
COLLAR_BLEND_REACH = 0.012                 # boot vertices this close to the hole follow it when it is made round
COLLAR_SLEEVE_DEPTH = 0.006                # the hole continues down as a sleeve this deep, closed by a floor
SHAFT_ABOVE_SLEEVE_FLOOR = 0.0005          # the shaft's lower end stops this far above that floor
KNOB_ABOVE_COLLAR = 0.001                  # gap between the knob's lower end and the top of the boot
COLLAR_LIP_RADIUS = 0.016                  # the boot counts as "collar" within this distance of the lever line
BOOT_BASE_DIAMETER = 0.14
BOOT_BASE_BELOW_PIVOT = 0.045              # console level under the ball joint
BOOT_RIGID_TOP = 0.90                      # above this share of its height the boot keeps the collar's shape
KNOB_ON_COLLAR_MAX_GAP = 0.004             # in every gear the knob must stay this close above the collar

# The game's lever poses and glance-down camera, copied from src/cockpit-pose.js (LEVER_SIDE,
# LEVER_FORE, GATE, GLANCE_PITCH, GLANCE_LEAN). Every build reads that file and fails when a
# copy here differs (adapt_parts.check_pose_js).
# A gear tilts the lever about the pivot by three.js Euler(fore, 0, -side, 'XYZ'):
# side = column * LEVER_SIDE leans the knob to +x, fore = row * LEVER_FORE leans it to +z.
LEVER_SIDE = 0.16
LEVER_FORE = 0.22
GATE = {"N": (0, 0), "1": (1, 1), "2": (1, -1), "3": (0, 1), "4": (0, -1),
        "5": (-1, 1), "6": (-1, -1), "R": (-2, -1)}
GLANCE_PITCH_DEG = 35                      # the camera pitches down this far at full glance
GLANCE_LEAN = 0.1                          # and moves this far forward (+z)
GLANCE_EYE = (EYE[0], EYE[1], EYE[2] + GLANCE_LEAN)
LOOK_YAW_DEG = 63                          # the head turns this far left or right (X / Z held)
FOV_DEG = 68                               # the game camera's vertical field of view, at 1280 x 720
PEDAL_TRAVEL = 0.35                        # pedal turn at full press (rad); check_shell.py compares it with the game

# The see-through test round the boot collar: rays from the eye to a disc of points at the collar.
COLLAR_VIEW_RADIUS = 0.014                 # the disc reaches this far from the lever line
COLLAR_VIEW_STEP = 0.0003                  # distance between rays there (a 720p pixel is about 1.2 mm)

SEAT_DRIVER_X = -0.38
SEAT_PASSENGER_X = 0.38
SEAT_LIFT = 0.03                           # sedan floor to our floor
HEADREST_FRONT_Z = -0.36                   # glTF z of the headrest's front face

LEATHER_TILE = 0.45                        # ambientCG Leather031, stated
FABRIC_TILE = 0.25                         # Fabric030: about 4 px per thread at 1K -> 1 mm threads
PLASTIC_TILE = 0.12                        # Plastic012B: near-flat, scale is not critical
METAL_TILE = 0.10                          # Metal011: brush lines about 2.5 mm apart (materials/report.md)
CARPET_TILE = 0.25                         # Fabric034 needle felt: fibre clumps about 4 mm
RUBBER_TILE = 2.0                          # Poly Haven rubber_tiles, stated (2 m, square tiles of 0.5 m)
DARK_METAL_TINT = (0.30, 0.30, 0.32)       # Metal011 is light grey (mean 156): this tint makes it dark steel

# Limits from the brief. The build fails when one is broken.
TRIANGLE_BUDGET = {"wheel.glb": 12000, "lever.glb": 3000, "boot.glb": 4000,
                   "cluster.glb + cluster-needles.glb": 30000, "seats.glb": 12000}
TRIANGLE_BUDGET_TOTAL = 60000
SHELL_TRIANGLE_BUDGET = 60000              # Task 3b's own budget for shell.glb and the pedals (gates.py)
RUNTIME_TRIANGLE_BUDGET = 120_000          # Ruling 13: the six runtime glbs together (assemble.py)
RUNTIME_BYTE_BUDGET = 40 * 1024 * 1024     # Ruling 13: the six runtime glbs plus layout.json
BYTE_BUDGET_TOTAL = 20_000_000
TEXTURE_MAX = 1024                         # longest side of every image except the ones below
TEXTURE_MAX_LARGE = 2048
# Only these may be large: file -> start of the image name (wheel leather maps, cluster dial art).
LARGE_TEXTURES = {"wheel.glb": "Leather031_2K", "cluster.glb": "cluster-dials"}
METAL_MATERIALS = ("LeverShaft", "ClusterRing")      # every other 3a material must export metallicFactor 0


def to_blender(p):
    """glTF (x, y, z) -> Blender (x, -z, y)."""
    return np.array([p[0], -p[2], p[1]], dtype=float)


def to_gltf(p):
    """Blender (x, y, z) -> glTF (x, z, -y)."""
    return np.array([p[0], p[2], -p[1]], dtype=float)


def unit(v):
    v = np.asarray(v, dtype=float)
    return v / np.linalg.norm(v)


def rounded(v, digits=6):
    return [round(float(x), digits) for x in v]


def elevation_deg_from_eye(points_gltf):
    """Angle above the horizon of each point as seen from the eye, looking forward (+z)."""
    rel = np.asarray(points_gltf, dtype=float) - np.array(EYE)
    return np.degrees(np.arctan2(rel[:, 1], rel[:, 2]))


def rotation_about(axis, angle_rad):
    """3x3 right-handed rotation about a unit axis."""
    x, y, z = unit(axis)
    c, s = math.cos(angle_rad), math.sin(angle_rad)
    k = np.array([[0, -z, y], [z, 0, -x], [-y, x, 0]])
    return np.eye(3) * c + s * k + (1 - c) * np.outer([x, y, z], [x, y, z])


def smoothstep(lo, hi, x):
    """0 below lo, 1 above hi, a smooth S in between (same as three.js MathUtils.smoothstep)."""
    t = np.clip((np.asarray(x, dtype=float) - lo) / (hi - lo), 0.0, 1.0)
    return t * t * (3 - 2 * t)


def lever_tilt(gear):
    """(side, fore) in radians for a gear key of GATE, as leverTilt() in src/cockpit-pose.js."""
    column, row = GATE[gear]
    return column * LEVER_SIDE, row * LEVER_FORE


def lever_rotation(side, fore):
    """3x3 glTF-frame rotation of three.js Euler(fore, 0, -side, 'XYZ'): about z first, then about x."""
    return rotation_about((1, 0, 0), fore) @ rotation_about((0, 0, 1), -side)


def pose_about(points_gltf, pivot, rotation):
    with np.errstate(all="ignore"):     # macOS numpy prints false matmul warnings here
        return np.asarray(pivot) + (np.asarray(points_gltf, dtype=float) - pivot) @ rotation.T


def bend_boot(points_gltf, pivot, rotation, base_y, top_y):
    """The boot bend of Ruling 16: each vertex goes toward its lever-posed place, 0 at the base to 1 at the collar."""
    points = np.asarray(points_gltf, dtype=float)
    weight = smoothstep(base_y, top_y, points[:, 1])[:, None]
    return points + weight * (pose_about(points, pivot, rotation) - points)
