"""Design parameters of the cockpit shell and pedals (millimetres, car frame), with their sources.

build_kokpit.py writes them into the design: CHANGED as parameters.change on the s1 sample, NEW as
parameters.add. Source "parts.json" = assets/cockpit/src/parts/parts.json.
"""
import math

# Parameters the s1 sample already has and this build changes: name -> new expression.
CHANGED = {
    "DASH_W": "1560 mm",      # dash ends at the A-pillar inner faces (x +/-780)
    "DASH_TOP": "925 mm",     # far edge lower than s1 (955) so the bonnet shows above it
    "BIN_W": "400 mm",        # wide enough for the real cluster (317 mm) plus walls
}

# New parameters: name -> (expression, unit, comment).
NEW = {
    # --- from parts.json (3a parts) ---
    "CL_X0": ("-538.6 mm", "mm", "parts.json files.cluster.glb bboxMin x"),
    "CL_X1": ("-221.8 mm", "mm", "parts.json files.cluster.glb bboxMax x"),
    "CL_Y0": ("837.8 mm", "mm", "parts.json files.cluster.glb bboxMin y"),
    "CL_Y1": ("988.5 mm", "mm", "parts.json files.cluster.glb bboxMax y"),
    "CL_Z0": ("710.4 mm", "mm", "parts.json files.cluster.glb bboxMin z"),
    "CL_Z1": ("773 mm", "mm", "parts.json files.cluster.glb bboxMax z"),
    "HUB_BACK": ("78 mm", "mm", "measured on wheel.glb: the hub boss ends 77.8 mm forward of wheel.pivot along wheel.axis"),
    "BOOT_Y": ("535 mm", "mm", "parts.json lever.bootBaseY"),
    "BOOT_X0": ("-100 mm", "mm", "parts.json files.boot.glb bboxMin x"),
    "BOOT_X1": ("37.4 mm", "mm", "parts.json files.boot.glb bboxMax x"),
    "BOOT_Z0": ("200.1 mm", "mm", "parts.json files.boot.glb bboxMin z"),
    "BOOT_Z1": ("343.6 mm", "mm", "parts.json files.boot.glb bboxMax z"),
    "SEAT_IN": ("86 mm", "mm", "parts.json files.seats.glb: inner seat edge |x| (0.0861 measured on the mesh)"),
    "SEAT_OUT": ("674 mm", "mm", "parts.json files.seats.glb bboxMax x"),
    "SEAT_FLOOR": ("261.8 mm", "mm", "parts.json files.seats.glb bboxMin y"),
    # --- cabin ---
    "CABIN_HALF": ("720 mm", "mm", "door card inner face |x|"),
    "DOOR_T": ("60 mm", "mm", "door card thickness"),
    "SILL_Y": ("1000 mm", "mm", "window sill height"),
    "FLOOR_Y": ("250 mm", "mm", "carpet top"),
    "ROOF_Y": ("1700 mm", "mm", "headliner underside"),
    "CAB_BACK_Z": ("-900 mm", "mm", "rear end of floor and headliner"),
    "DOOR_BACK_Z": ("-600 mm", "mm", "rear end of the door cards"),
    # --- binnacle and cluster pocket ---
    "BROW_Y": ("1035 mm", "mm", "binnacle brow tip height"),
    "BROW_Z": ("680 mm", "mm", "binnacle brow tip"),
    "BIN_WALL": ("8 mm", "mm", "binnacle hood wall above the pocket"),
    "CL_GAP": ("18 mm", "mm", "pocket margin around the cluster, sideways"),
    "POCKET_Y": ("826 mm", "mm", "pocket floor"),
    "POCKET_Z": ("792 mm", "mm", "pocket back wall"),
    # --- column ---
    "COL_W": ("110 mm", "mm", "column shroud width"),
    "COL_UP": ("12 mm", "mm", "shroud top above the wheel axis (kept low: the cluster sits 31 mm above the axis)"),
    "COL_DOWN": ("60 mm", "mm", "shroud bottom below the wheel axis"),
    "COL_GAP": ("2 mm", "mm", "gap between the hub boss and the shroud"),
    "COL_END": ("250 mm", "mm", "shroud end along the axis, inside the dash"),
    # --- console ---
    "CON_SPINE": ("78 mm", "mm", "console half-width between the seats"),
    "CON_HALF": ("118 mm", "mm", "console half-width ahead of the seat backs"),
    "CON_SPINE_Y": ("500 mm", "mm", "console top between the seats"),
    "CON_TOP": ("545 mm", "mm", "console top around the boot"),
    "CON_BACK_Z": ("-450 mm", "mm", "console rear end"),
    "CON_STEP_Z": ("100 mm", "mm", "where the console widens"),
    "CON_RISE_Z": ("420 mm", "mm", "where the console starts to rise to the dash"),
    "BOOT_GAP": ("1.2 mm", "mm", "pocket wall outside the traced boot outline (boot-outline.json), all round"),
    # --- pillars, roof, mirrors ---
    "PIL_IN": ("780 mm", "mm", "A-pillar inner face |x| (old box pillar: centre 820, inner face 780)"),
    "PIL_W": ("55 mm", "mm", "A-pillar width across the car"),
    "PIL_D": ("50 mm", "mm", "A-pillar depth in the side view"),
    "PIL_Y0": ("1000 mm", "mm", "pillar foot, on the window sill"),
    "PIL_Z0": ("1182.75 mm", "mm", "pillar centreline at the foot (old pillar line: y 1060 z 1146 to y 1700 z 754)"),
    "PIL_Y1": ("1705 mm", "mm", "pillar head"),
    "PIL_RAKE": ("0.6125", "", "pillar centreline: z falls this much per unit of y"),
    "MIR_Y": ("1602 mm", "mm", "centre mirror housing bottom (old mirror centre 1600)"),
    "SMIR_X": ("890 mm", "mm", "side mirror housing inner |x|"),
    "SMIR_W": ("170 mm", "mm", "side mirror housing width"),
    "SMIR_Y": ("1010 mm", "mm", "side mirror housing bottom"),
    "SMIR_H": ("110 mm", "mm", "side mirror housing height"),
    "SMIR_Z": ("1075 mm", "mm", "side mirror glass plane"),
    # --- bonnet ---
    "HOOD_HALF": ("880 mm", "mm", "bonnet half-width"),
    "HOOD_Z0": ("1300 mm", "mm", "bonnet rear edge"),
    "HOOD_Z1": ("2150 mm", "mm", "bonnet front edge = CAR.length / 2"),
    "HOOD_Y0": ("930 mm", "mm", "bonnet height at the rear edge"),
    "HOOD_Y1": ("798 mm", "mm", "bonnet height at the front edge (-10.62 deg from the eye)"),
    # --- pedals ---
    "PED_PIV_Y": ("580 mm", "mm", "pedal pivot height (under the dash bottom at 600)"),
    "PED_PIV_Z": ("1000 mm", "mm", "pedal pivot"),
    "PAD_Y": ("420 mm", "mm", "clutch and brake pad centre height (170 above the carpet)"),
    "PAD_Z": ("880 mm", "mm", "clutch and brake pad centre"),
    "GAS_PAD_Y": ("392 mm", "mm", "gas pad centre height (its top stays under the dash edge at the glance view)"),
    "GAS_PAD_Z": ("880 mm", "mm", "gas pad centre (level with the brake: 25 mm further forward hid its top behind the dash)"),
    "PAD_W": ("60 mm", "mm", "clutch and brake pad width"),
    "PAD_H": ("70 mm", "mm", "clutch and brake pad height"),
    "GAS_PAD_W": ("45 mm", "mm", "gas pad width"),
    "GAS_PAD_H": ("105 mm", "mm", "gas pad height"),
    "PAD_T": ("12 mm", "mm", "pad thickness"),
    "PAD_TILT": ("20 deg", "deg", "pad face leans back from vertical"),
    "CLUTCH_X": ("-225 mm", "mm", "clutch pad centre"),
    "BRAKE_X": ("-395 mm", "mm", "brake pad centre"),
    "GAS_X": ("-510 mm", "mm", "gas pad centre"),
}

# Values of the s1 parameters this script reads (kokpit.sc.bak), for ev() only.
S1 = {"DASH_NEAR_Z": 700, "DASH_FAR_Z": 1275, "DASH_LIP": 915, "DASH_BOTTOM": 600, "DASH_KICK_Y": 660,
      "DASH_KICK_Z": 740, "WHEEL_X": -380, "WHEEL_Y": 900, "WHEEL_Z": 500, "WHEEL_TILT": math.radians(25),
      "BIN_FAR_Y": 925, "BIN_FAR_Z": 980, "STACK_W": 300, "STACK_H": 135, "STACK_Y": 737.5}


def outline_parameters(outline):
    """Centre of the traced boot foot (boot-outline.json) as two more parameters."""
    x, z = outline["centreMm"]
    return {"BOOT_CX": ("%.2f mm" % x, "mm", "boot-outline.json centreMm x: centre of the boot foot in plan view"),
            "BOOT_CZ": ("%.2f mm" % z, "mm", "boot-outline.json centreMm z: centre of the boot foot in plan view")}


def values(extra):
    """Every parameter as a number (mm, radians for angles): the s1 ones, the changed ones, NEW and `extra`."""
    out = dict(S1)
    for name, text in CHANGED.items():
        out[name] = float(text.split()[0])
    for name, (text, unit, _) in {**NEW, **extra}.items():
        number = float(text.split()[0])
        out[name] = math.radians(number) if unit == "deg" else number
    return out
