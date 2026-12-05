"""Write the SolidCraft command script that turns the s1 sample design into the cockpit shell and pedals.

Rebuild everything (design, glbs, checks) with the one recorded command, from the repo root:

    bash assets/cockpit/src/solidcraft/rebuild.sh

That script runs this file with --outline and --out inside its own temp folder. Never pass `--save` an
existing design file by hand: solidcraft-cli renames the old file to FILE.bak, and that once destroyed
the original kokpit.sc.bak.

All sizes are millimetres in the CAR frame (+x driver's left, +y up, +z forward); sc_script.py turns them
into SolidCraft commands and kokpit_params.py holds the parameters with their sources.
"""
import argparse
import json
import math
import os
import sys

sys.dont_write_bytecode = True
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

import kokpit_params as kp  # noqa: E402
from sc_script import (box, cmd, commands, cylinder_x, ev, fillet, look, mid, plan_cut,  # noqa: E402
                       profile, use_values)

OUTLINE = {}          # boot-outline.json, read in main()


# ---------------------------------------------------------------------------------------------------
def parameters():
    for name, text in kp.CHANGED.items():
        cmd("parameters.change", name=name, expression=text)
    for name, (text, unit, comment) in {**kp.NEW, **kp.outline_parameters(OUTLINE)}.items():
        cmd("parameters.add", name=name, expression=text, unit=unit, comment=comment)


def drop_sample_parts():
    """The CC-BY wheel replaces the sample wheel; binnacle and column are rebuilt around the real cluster."""
    cmd("timeline.delete", features=["Stalks", "WheelPlace", "HubFront", "HubBoss", "SpokeDown", "SpokeBar",
                                     "RimTorus", "ColumnShroud", "BinnacleEdges", "DialRpm", "DialSpeedo",
                                     "BinnacleBlock", "BinnacleProfile"])


def brow_top(z):
    """Height of the binnacle hood top at car z (a straight line from the brow tip to the far end)."""
    return "BROW_Y - (BROW_Y - BIN_FAR_Y - 10 mm)*((%s) - BROW_Z)/(BIN_FAR_Z - BROW_Z)" % z


def dash_top(z):
    return "DASH_LIP + (DASH_TOP - DASH_LIP)*((%s) - DASH_NEAR_Z)/(DASH_FAR_Z - DASH_NEAR_Z)" % z


def binnacle():
    embed = "3 mm"       # the hood sits this far into the dash top, so no seam shows
    profile("Binnacle", "WHEEL_X", "BIN_W", [
        (dash_top("DASH_NEAR_Z") + " - " + embed, "DASH_NEAR_Z"),
        ("BROW_Y", "BROW_Z"),
        ("BIN_FAR_Y + 10 mm", "BIN_FAR_Z"),
        (dash_top("BIN_FAR_Z") + " - " + embed, "BIN_FAR_Z"),
    ], body="Binnacle")
    fillet("Binnacle", "15 mm", [
        ("WHEEL_X - BIN_W/2", mid("BROW_Y", "BIN_FAR_Y + 10 mm"), mid("BROW_Z", "BIN_FAR_Z")),
        ("WHEEL_X + BIN_W/2", mid("BROW_Y", "BIN_FAR_Y + 10 mm"), mid("BROW_Z", "BIN_FAR_Z")),
    ], "BinnacleHoodEdges")
    # One pocket for the cluster, cut through the binnacle face and into the dash.
    near = "BROW_Z - 20 mm"
    pocket = [("POCKET_Y", near), ("POCKET_Y", "POCKET_Z"),
              (brow_top("POCKET_Z") + " - BIN_WALL", "POCKET_Z"), (brow_top(near) + " - BIN_WALL", near)]
    profile("ClusterPocket", mid("CL_X0", "CL_X1"), "CL_X1 - CL_X0 + 2*CL_GAP", pocket, operation="cut",
            target=["Dash", "Binnacle"])


def glovebox():
    """A shut line on the passenger side: four shallow grooves."""
    x0, x1, y0, y1, w, d = "250 mm", "650 mm", "690 mm", "830 mm", "3 mm", "3 mm"
    z0, z1 = "DASH_NEAR_Z - 1 mm", "DASH_NEAR_Z + " + d
    box(x0, x1, y1, y1 + " + " + w, z0, z1, "cut", "Dash", name="GloveTop")
    box(x0, x1, y0 + " - " + w, y0, z0, z1, "cut", "Dash", name="GloveBottom")
    box(x0 + " - " + w, x0, y0 + " - " + w, y1 + " + " + w, z0, z1, "cut", "Dash", name="GloveRight")
    box(x1, x1 + " + " + w, y0 + " - " + w, y1 + " + " + w, z0, z1, "cut", "Dash", name="GloveLeft")
    box("420 mm", "480 mm", "800 mm", "812 mm", "DASH_NEAR_Z - 6 mm", "DASH_NEAR_Z + 2 mm", "join", "Dash",
        name="GloveLatch")


def along_axis(s, h):
    """Car (y, z) of a point s mm along the wheel axis from the pivot and h mm above it."""
    y = "WHEEL_Y - (%s)*sin(WHEEL_TILT) + (%s)*cos(WHEEL_TILT)" % (s, h)
    z = "WHEEL_Z + (%s)*cos(WHEEL_TILT) + (%s)*sin(WHEEL_TILT)" % (s, h)
    return y, z


def column():
    start = "HUB_BACK + COL_GAP"
    profile("ColumnShroud", "WHEEL_X", "COL_W", [
        along_axis(start, "COL_UP"), along_axis("COL_END", "COL_UP"),
        along_axis("COL_END", "-COL_DOWN"), along_axis(start, "-COL_DOWN"),
    ], body="SteeringColumn")
    y, z = along_axis("130 mm", "-18 mm")
    cylinder_x("WHEEL_X - 160 mm", "WHEEL_X + 160 mm", y, z, "7 mm", "join", "SteeringColumn", name="Stalks")
    cylinder_x("WHEEL_X - 175 mm", "WHEEL_X - 150 mm", y, z, "10 mm", "join", "SteeringColumn", name="StalkTipR")
    cylinder_x("WHEEL_X + 150 mm", "WHEEL_X + 175 mm", y, z, "10 mm", "join", "SteeringColumn", name="StalkTipL")


def console():
    top_front_y, front_z = "DASH_BOTTOM", "DASH_KICK_Z + 5 mm"
    profile("ConsoleSpine", "0 mm", "2*CON_SPINE", [
        ("FLOOR_Y", "CON_BACK_Z"), ("CON_SPINE_Y", "CON_BACK_Z"), ("CON_SPINE_Y", "CON_STEP_Z"),
        ("FLOOR_Y", "CON_STEP_Z"),
    ], body="CentreConsole")
    profile("ConsoleFront", "0 mm", "2*CON_HALF", [
        ("FLOOR_Y", "CON_STEP_Z"), ("CON_TOP", "CON_STEP_Z"), ("CON_TOP", "CON_RISE_Z"),
        (top_front_y, front_z), ("FLOOR_Y", front_z),
    ], operation="join", target="CentreConsole")
    fillet("CentreConsole", "10 mm", [
        ("CON_HALF", "CON_TOP", mid("CON_STEP_Z", "CON_RISE_Z")),
        ("-CON_HALF", "CON_TOP", mid("CON_STEP_Z", "CON_RISE_Z")),
        ("CON_HALF", mid("CON_TOP", top_front_y), mid("CON_RISE_Z", front_z)),
        ("-CON_HALF", mid("CON_TOP", top_front_y), mid("CON_RISE_Z", front_z)),
    ], "ConsoleEdges")
    boot_opening()
    # Handbrake: a slot in the spine and a lever in it.
    box("-16 mm", "16 mm", "CON_SPINE_Y - 12 mm", "CON_SPINE_Y + 1 mm", "-310 mm", "-40 mm", "cut",
        "CentreConsole", name="HandbrakeSlot")
    box("-10 mm", "10 mm", "CON_SPINE_Y - 12 mm", "CON_SPINE_Y + 16 mm", "-180 mm", "-55 mm", "join",
        "CentreConsole", name="HandbrakeArm")
    cmd("solid.cylinder", base=["0 mm", "170 mm", "CON_SPINE_Y + 8 mm"], axis=[0, 1, 0], height="130 mm",
        radius="14 mm", operation="join", targets=["CentreConsole"], name="HandbrakeGrip")
    # A cup holder behind the boot.
    cmd("solid.cylinder", base=["0 mm", "-150 mm", "CON_TOP - 30 mm"], axis=[0, 0, 1], height="31 mm",
        radius="34 mm", operation="cut", targets=["CentreConsole"], name="CupHolder")


def boot_opening():
    """The pocket the gear boot sits in: its floor 1 mm under the boot base, its wall BOOT_GAP outside the boot's
    traced foot (boot-outline.json, all 8 gears with the Ruling 16 bend), so no pocket floor shows beside the boot."""
    if abs(ev("BOOT_Y") - OUTLINE["bootBaseYMm"]) > 0.01:
        raise SystemExit("build_kokpit: BOOT_Y %.2f mm is not the traced boot base %.2f mm" % (ev("BOOT_Y"), OUTLINE["bootBaseYMm"]))
    if ev("CON_TOP + 1 mm") > OUTLINE["bandTopYMm"]:
        raise SystemExit("build_kokpit: the pocket reaches above the traced band of the boot (%.2f mm)" % OUTLINE["bandTopYMm"])
    step = math.radians(OUTLINE["stepDeg"])
    points = []
    for k, radius in enumerate(OUTLINE["radiiMm"]):
        reach = "(%.2f mm + BOOT_GAP)" % float(radius)
        points.append(("BOOT_CX + %s*%.6f" % (reach, math.cos(k * step)), "BOOT_CZ + %s*%.6f" % (reach, math.sin(k * step))))
    plan_cut("BootOpening", "BOOT_Y - 1 mm", "CON_TOP + 1 mm", points, "CentreConsole")


def floor_and_firewall():
    box("-PIL_IN - 20 mm", "PIL_IN + 20 mm", "FLOOR_Y - 22 mm", "FLOOR_Y", "CAB_BACK_Z", "1000 mm", "new",
        body="Floor", name="FloorSlab")
    profile("ToeBoard", "0 mm", "2*PIL_IN", [
        ("FLOOR_Y", "1000 mm"), ("DASH_BOTTOM", "1199 mm"), ("DASH_BOTTOM", "1224 mm"),
        ("FLOOR_Y - 22 mm", "1012 mm"),
    ], body="Firewall")
    for sign, tag in (("-", "R"), ("", "L")):
        x0, x1 = (sign + "PIL_IN", sign + "(PIL_IN + 20 mm)")
        lo, hi = (x1, x0) if sign else (x0, x1)
        box(lo, hi, "FLOOR_Y", "DASH_BOTTOM", "DASH_NEAR_Z", "1224 mm", "join", "Firewall",
            name="FootwellSide" + tag)


def doors():
    for sign, tag in ((-1, "R"), (1, "L")):
        body = "DoorPanel" + tag

        def x(expr_in, expr_out):          # limits ordered for this side
            a, b = ("-(%s)" % expr_out, "-(%s)" % expr_in) if sign < 0 else (expr_in, expr_out)
            return a, b

        x0, x1 = x("CABIN_HALF", "CABIN_HALF + DOOR_T")
        box(x0, x1, "FLOOR_Y", "SILL_Y", "DOOR_BACK_Z", "DASH_NEAR_Z", "new", body=body, name="DoorCard" + tag)
        x0, x1 = x("CABIN_HALF - 30 mm", "CABIN_HALF + 1 mm")
        box(x0, x1, "640 mm", "700 mm", "-250 mm", "450 mm", "join", body, name="Armrest" + tag)
        x0, x1 = x("CABIN_HALF - 8 mm", "CABIN_HALF + 1 mm")
        box(x0, x1, "960 mm", "SILL_Y", "DOOR_BACK_Z", "DASH_NEAR_Z", "join", body, name="SillRoll" + tag)
        x0, x1 = x("CABIN_HALF - 1 mm", "CABIN_HALF + 14 mm")
        box(x0, x1, "790 mm", "850 mm", "230 mm", "400 mm", "cut", body, name="HandleRecess" + tag)
        x0, x1 = x("CABIN_HALF + 2 mm", "CABIN_HALF + 14 mm")
        box(x0, x1, "808 mm", "832 mm", "260 mm", "370 mm", "join", body, name="Handle" + tag)
        x0, x1 = x("CABIN_HALF - 1 mm", "CABIN_HALF + 25 mm")
        box(x0, x1, "330 mm", "440 mm", "-150 mm", "500 mm", "cut", body, name="MapPocket" + tag)
        # The door's front quarter, outside the dash end, up to the pillar foot.
        x0, x1 = x("PIL_IN", "PIL_IN + PIL_W")
        box(x0, x1, "DASH_BOTTOM", "SILL_Y", "DASH_NEAR_Z - 10 mm", pillar_z("PIL_Y0", "PIL_D/2*1.1727"), "join",
            body, name="DoorQuarter" + tag)
        edge_x = sign * (ev("CABIN_HALF") - 30)
        fillet(body, "12 mm", [(edge_x, 700, 100), (edge_x, 640, 100)], "ArmrestEdges" + tag)


def pillar_z(y, offset):
    return "PIL_Z0 - PIL_RAKE*((%s) - PIL_Y0) + (%s)" % (y, offset)


def pillars():
    half = "PIL_D/2*1.1727"          # half the depth measured along z: 1/cos(atan(PIL_RAKE))
    for sign, tag in ((-1, "R"), (1, "L")):
        centre = "%s(PIL_IN + PIL_W/2)" % ("-" if sign < 0 else "")
        profile("APillar" + tag, centre, "PIL_W", [
            ("PIL_Y0", pillar_z("PIL_Y0", "-" + half)), ("PIL_Y1", pillar_z("PIL_Y1", "-" + half)),
            ("PIL_Y1", pillar_z("PIL_Y1", half)), ("PIL_Y0", pillar_z("PIL_Y0", half)),
        ], body="APillar" + tag)
        inner = sign * ev("PIL_IN")
        y_mid = ev(mid("PIL_Y0", "PIL_Y1"))
        fillet("APillar" + tag, "12 mm", [
            (inner, y_mid, ev(pillar_z(y_mid, "-" + half))),
            (sign * ev("PIL_IN + PIL_W"), y_mid, ev(pillar_z(y_mid, "-" + half))),
        ], "PillarTrim" + tag)


def roof_and_visors():
    roof_half = "PIL_IN + PIL_W"
    profile("Headliner", "0 mm", "2*(%s)" % roof_half, [
        ("ROOF_Y", "CAB_BACK_Z"), ("ROOF_Y", "760 mm"), ("ROOF_Y - 15 mm", "800 mm"), ("ROOF_Y + 30 mm", "800 mm"),
        ("ROOF_Y + 30 mm", "CAB_BACK_Z"),
    ], body="Headliner")
    for sign, tag in ((-1, "R"), (1, "L")):
        x0, x1 = ("-530 mm", "-230 mm") if sign < 0 else ("230 mm", "530 mm")
        box(x0, x1, "ROOF_Y - 20 mm", "ROOF_Y - 2 mm", "600 mm", "745 mm", "new", body="SunVisor" + tag,
            name="Visor" + tag)
        y_mid = ev("ROOF_Y") - 11
        fillet("SunVisor" + tag, "22 mm", [(ev(x0), y_mid, 600), (ev(x1), y_mid, 600), (ev(x0), y_mid, 745),
                                           (ev(x1), y_mid, 745)], "VisorCorners" + tag)


def mirrors():
    # Centre mirror: housing, stalk to the header, glass facing the driver.
    box("-110 mm", "110 mm", "MIR_Y", "MIR_Y + 60 mm", "732 mm", "760 mm", "new", body="MirrorCentre",
        name="MirrorCentreHousing")
    fillet("MirrorCentre", "14 mm", [(-110, ev("MIR_Y") + 30, 732), (110, ev("MIR_Y") + 30, 732),
                                     (-110, ev("MIR_Y") + 30, 760), (110, ev("MIR_Y") + 30, 760)],
           "MirrorCentreCorners")
    box("-12 mm", "12 mm", "MIR_Y + 40 mm", "ROOF_Y - 15 mm", "759 mm", "790 mm", "join", "MirrorCentre",
        name="MirrorStalk")
    box("-100 mm", "100 mm", "MIR_Y + 6 mm", "MIR_Y + 54 mm", "730.5 mm", "732 mm", "new", body="MirrorGlass",
        name="GlassCentre")
    for sign, tag in ((-1, "R"), (1, "L")):
        def x(a, b):
            return ("-(%s)" % b, "-(%s)" % a) if sign < 0 else (a, b)

        x0, x1 = x("SMIR_X", "SMIR_X + SMIR_W")
        box(x0, x1, "SMIR_Y", "SMIR_Y + SMIR_H", "SMIR_Z", "SMIR_Z + 70 mm", "new", body="Mirror" + tag,
            name="MirrorHousing" + tag)
        outer = sign * ev("SMIR_X + SMIR_W")
        fillet("Mirror" + tag, "25 mm", [(outer, ev("SMIR_Y"), ev("SMIR_Z") + 35),
                                        (outer, ev("SMIR_Y + SMIR_H"), ev("SMIR_Z") + 35)], "MirrorRound" + tag)
        x0, x1 = x("PIL_IN + PIL_W - 5 mm", "SMIR_X + 1 mm")
        box(x0, x1, "SMIR_Y + 15 mm", "SMIR_Y + 50 mm", "SMIR_Z + 20 mm", "SMIR_Z + 60 mm", "join", "Mirror" + tag,
            name="MirrorArm" + tag)
        x0, x1 = x("SMIR_X + 10 mm", "SMIR_X + SMIR_W - 22 mm")
        box(x0, x1, "SMIR_Y + 10 mm", "SMIR_Y + SMIR_H - 10 mm", "SMIR_Z - 1.5 mm", "SMIR_Z", "join", "MirrorGlass",
            name="Glass" + tag)


def hood():
    profile("Hood", "0 mm", "2*HOOD_HALF", [
        ("HOOD_Y0", "HOOD_Z0"), ("HOOD_Y1", "HOOD_Z1"), ("HOOD_Y1 - 40 mm", "HOOD_Z1"), ("HOOD_Y0 - 40 mm", "HOOD_Z0"),
    ], body="Hood")
    y_mid, z_mid = ev(mid("HOOD_Y0", "HOOD_Y1")), ev(mid("HOOD_Z0", "HOOD_Z1"))
    fillet("Hood", "30 mm", [(ev("HOOD_HALF"), y_mid, z_mid), (-ev("HOOD_HALF"), y_mid, z_mid)], "HoodEdges")


def pedal(body, x, pad_y, pad_z, pad_w, pad_h):
    """A hanging pedal as two bodies, so the pad and the arm get their own materials: `body`Pad, whose face
    leans back by PAD_TILT, and `body`Arm, the straight arm with the pivot boss (its end sits 1 mm into the pad)."""
    def pad_point(up, out):       # up along the pad face, out = toward the firewall through its thickness
        y = "%s + (%s)*cos(PAD_TILT) + (%s)*sin(PAD_TILT)" % (pad_y, up, out)
        z = "%s + (%s)*sin(PAD_TILT) - (%s)*cos(PAD_TILT)" % (pad_z, up, out)
        return y, z

    profile(body + "Pad", x, pad_w, [pad_point("-(%s)/2" % pad_h, "0 mm"), pad_point("(%s)/2" % pad_h, "0 mm"),
                                     pad_point("(%s)/2" % pad_h, "-PAD_T"), pad_point("-(%s)/2" % pad_h, "-PAD_T")],
            body=body + "Pad")
    arm_end_a, arm_end_b = pad_point("12 mm", "-PAD_T + 1 mm"), pad_point("-12 mm", "-PAD_T + 1 mm")
    profile(body + "Arm", x, "14 mm", [
        ("PED_PIV_Y + 7 mm", "PED_PIV_Z - 5 mm"), ("PED_PIV_Y + 7 mm", "PED_PIV_Z + 6 mm"), arm_end_b, arm_end_a,
    ], body=body + "Arm")
    cylinder_x("%s - 11 mm" % x, "%s + 11 mm" % x, "PED_PIV_Y", "PED_PIV_Z", "10 mm", "join", body + "Arm",
               name=body + "Boss")


def pedals():
    pedal("PedalClutch", "CLUTCH_X", "PAD_Y", "PAD_Z", "PAD_W", "PAD_H")
    pedal("PedalBrake", "BRAKE_X", "PAD_Y", "PAD_Z", "PAD_W", "PAD_H")
    pedal("PedalGas", "GAS_X", "GAS_PAD_Y", "GAS_PAD_Z", "GAS_PAD_W", "GAS_PAD_H")


PEDALS = ["PedalClutch", "PedalBrake", "PedalGas"]
PLASTIC = ["Dash", "Binnacle", "SteeringColumn", "CentreConsole", "APillarL", "APillarR", "DoorPanelL", "DoorPanelR"]


def looks():
    look(PLASTIC, "#23272d", 0.7, label="dash-plastic")
    look(["Headliner", "SunVisorL", "SunVisorR"], "#b9bcc0", 0.95, label="headliner-fabric")
    look(["MirrorCentre", "MirrorL", "MirrorR"], "#101113", 0.5, label="mirror-plastic")
    look(["MirrorGlass"], "#1a2026", 0.1, label="mirror-glass")
    look(["Floor", "Firewall"], "#17181a", 1.0, label="carpet")
    look(["Hood"], "#2b5fae", 0.4, label="hood-paint")
    look([name + "Pad" for name in PEDALS], "#1b1c1e", 0.9, label="rubber")
    look([name + "Arm" for name in PEDALS], "#6b6e72", 0.45, metallic=0.9, label="metal")


def parse_args():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--outline", default=os.path.join(HERE, "boot-outline.json"), help="from blender/boot_outline.py")
    parser.add_argument("--out", default=os.path.join(HERE, "build.json"))
    return parser.parse_args()


def read_outline(path):
    """boot-outline.json, with every number checked to be a number (they go into design expressions)."""
    with open(path) as f:
        outline = json.load(f)
    numbers = [outline["bootBaseYMm"], outline["bandTopYMm"], outline["stepDeg"], *outline["centreMm"], *outline["radiiMm"]]
    if not all(isinstance(v, (int, float)) and math.isfinite(v) for v in numbers):
        raise SystemExit("build_kokpit: %s holds a value that is not a finite number" % path)
    if abs(outline["stepDeg"] * len(outline["radiiMm"]) - 360) > 1e-6:
        raise SystemExit("build_kokpit: %s does not go once round (%d radii of %g deg)" % (path, len(outline["radiiMm"]), outline["stepDeg"]))
    return outline


def main():
    args = parse_args()
    OUTLINE.update(read_outline(args.outline))
    use_values(kp.values(kp.outline_parameters(OUTLINE)))
    parameters()
    drop_sample_parts()
    binnacle()
    glovebox()
    column()
    console()
    floor_and_firewall()
    doors()
    pillars()
    roof_and_visors()
    mirrors()
    hood()
    pedals()
    looks()
    with open(args.out, "w") as f:
        json.dump({"commands": commands}, f, indent=1)
    print("%d commands" % len(commands))


if __name__ == "__main__":
    main()
