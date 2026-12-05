"""The rules of task 3b as pass/fail gates on the shell.json numbers. Each failed rule gives one line that names it.

check_shell.py writes the lines into shell.json `checksFailed` and exits 1 when there is any.
"""
import frame

SHELL_BODIES = ["Dash", "Binnacle", "SteeringColumn", "CentreConsole", "APillarL", "APillarR", "Headliner",
                "SunVisorL", "SunVisorR", "MirrorCentre", "MirrorL", "MirrorR", "MirrorGlass", "DoorPanelL",
                "DoorPanelR", "Floor", "Firewall", "Hood"]
SIGHTLINE_FLOOR_DEG = frame.SIGHTLINE_FLOOR_DEG
SIGHTLINE_GATED = ("Dash", "Binnacle")      # Ruling 20: the Hood's angle is reported, not gated
SEEN_ALL = 0.9999                           # cluster windows, lamps and pad tops must all show
BOOT_MIN_GAP_MM = 0.9                       # boot and lever to the console, every gear (fix brief item 1)
BOOT_SIDE_GAP_MAX_MM = 2.0                  # ... or no open pocket floor seen at all
TOUCH_MM = 1.0                              # any other pair closer than this counts as touching
PILLAR_MM = (60.0, 80.0)
PILLAR_INNER_ABS_X = 0.78                   # the old box pillars' inner face
MIRROR_LOWEST_Y = 1.60
CAR_HALF_WIDTH = 0.9                        # CAR.width 1.8 m
TRIANGLE_BUDGET = frame.SHELL_TRIANGLE_BUDGET


def missing_bodies(shell):
    """Shell bodies the checks need but shell.glb lacks (solidcraft-cli exports an unknown body name without error)."""
    missing = sorted(set(SHELL_BODIES) - set(shell))
    return ["body names: shell.glb lacks %s, so nothing else was measured" % missing] if missing else []


def names(report):
    fails = []
    shell = sorted(report["files"]["shell.glb"]["bodies"])
    if shell != sorted(SHELL_BODIES):
        fails.append("body names: shell.glb has %s, expected %s" % (shell, sorted(SHELL_BODIES)))
    for name, facts in report["pedals"].items():
        parts = facts["parts"]
        if sorted(parts) != sorted([name + "Pad", name + "Arm"]):
            fails.append("rule 4 pedal parts: %s has nodes %s, expected %sPad and %sArm" % (facts["file"], sorted(parts), name, name))
        elif parts[name + "Pad"] == parts[name + "Arm"]:
            fails.append("rule 4 pedal parts: %s pad and arm share material %s" % (facts["file"], parts[name + "Pad"]))
    return fails


def pose(check):
    return ["pose constants: %s" % line for line in check["problems"]]


def sightline(bodies):
    return ["rule 1 sightline: %s reaches %.3f deg from the eye (y-z plane), limit %.1f" % (b, bodies[b]["worstDeg"], SIGHTLINE_FLOOR_DEG)
            for b in SIGHTLINE_GATED if bodies[b]["worstDeg"] > SIGHTLINE_FLOOR_DEG]


def cluster(seen):
    return ["rule 2 cluster: only %.1f%% of %s is seen from the eye past the shell and wheel" % (share * 100, name)
            for name, share in seen.items() if share < SEEN_ALL]


def _where(key, value):
    return "" if value is None else " (%s %s)" % (key, value)


def _pairs(rule, records, min_mm, where_key):
    fails = []
    for pair, rec in records.items():
        if rec.get("cuttingEdges", 0) > 0:
            fails.append("%s: %s, %d cutting edges%s" % (rule, pair, rec["cuttingEdges"],
                                                          _where(where_key, rec.get("cutting" + where_key.capitalize()))))
        if rec.get("gapMm") is not None and rec["gapMm"] < min_mm:
            fails.append("%s: %s gap %.2f mm%s, needs at least %.1f mm" % (rule, pair, rec["gapMm"],
                                                                        _where(where_key, rec.get(where_key)), min_mm))
    return fails


def clearance(clear):
    fails = ["rule 3 wheel sweep: %s gap %.2f mm, needs at least %.1f mm" % (body, rec["gapMm"], TOUCH_MM)
             for body, rec in clear["wheelSweptAboutAxis"].items() if rec["gapMm"] < TOUCH_MM]
    fails += _pairs("rule 3 lever and boot, 8 gears", clear["leverAndBootIn8Gears"], BOOT_MIN_GAP_MM, "gear")
    for label in ("seats", "cluster"):
        fails += _pairs("rule 3 %s" % label, clear[label], TOUCH_MM, "state")
    fails += _pairs("rule 4 pedal clearance", clear["pedals"], TOUCH_MM, "state")
    return fails


def boot_seat(seat):
    if not seat["pocket"]:
        return ["rule 3 boot seat: %s" % seat["note"]]
    fails = []
    if not seat["floorPointsInPocket"]:
        fails.append("rule 3 boot seat: no pocket floor found beside the boot, so how much of it shows cannot be "
                     "measured (pocket floor y %s)" % seat["pocketFloorY"])
    if seat["sideGapMin"] < BOOT_MIN_GAP_MM:
        fails.append("rule 3 boot seat: side gap down to %.2f mm at %d deg, needs at least %.1f mm"
                     % (seat["sideGapMin"], seat["sideGapMinAtDeg"], BOOT_MIN_GAP_MM))
    floor_seen = max(seat["floorSeenFraction"].values())
    if seat["sideGapMax"] > BOOT_SIDE_GAP_MAX_MM and floor_seen > 0:
        fails.append("rule 3 boot seat: side gap up to %.2f mm at %d deg (target at most %.1f) and %.1f%% of the open "
                     "pocket floor is seen at a glance (%s)" % (seat["sideGapMax"], seat["sideGapMaxAtDeg"],
                                                               BOOT_SIDE_GAP_MAX_MM, floor_seen * 100, seat["floorSeenFraction"]))
    return fails


def pedals(facts):
    fails = []
    for name, f in facts.items():
        for state in ("Rest", "Full"):
            if f["padTopSeen" + state] < SEEN_ALL:
                fails.append("rule 4 pad top: %.0f%% of the %s pad top shows at the glance (%s)" % (f["padTopSeen" + state] * 100, name, state.lower()))
        (y0, z0), (y1, z1) = f["padTopRest"][1:], f["padTopFull"][1:]
        if not (z1 > z0 and y1 < y0):
            fails.append("rule 4 pedal travel: the %s pad does not move forward and down" % name)
    return fails


def road_and_cabin(report):
    fails = []
    for body, p in report["aPillars"].items():
        lo, _, hi = p["widthMmMinMedianMax"]
        if lo < PILLAR_MM[0] or hi > PILLAR_MM[1]:
            fails.append("rule 5 pillar: %s is %.1f-%.1f mm wide from the eye, needs %g-%g" % (body, lo, hi, *PILLAR_MM))
        if p["innerFaceAbsX"] < PILLAR_INNER_ABS_X - 1e-4:
            fails.append("rule 5 pillar: %s inner face at |x| %.4f, inboard of %.2f" % (body, p["innerFaceAbsX"], PILLAR_INNER_ABS_X))
    if report["centreMirror"]["lowestY"] < MIRROR_LOWEST_Y:
        fails.append("rule 5 mirror: centre mirror hangs to y %.4f, below %.2f" % (report["centreMirror"]["lowestY"], MIRROR_LOWEST_Y))
    bodies = report["files"]["shell.glb"]["bodies"]
    for body in ("DoorPanelL", "DoorPanelR", "APillarL", "APillarR"):
        widest = max(abs(bodies[body]["bboxMin"][0]), abs(bodies[body]["bboxMax"][0]))
        if widest > CAR_HALF_WIDTH:
            fails.append("rule 6 cabin: %s reaches |x| %.3f, outside the %.1f m car" % (body, widest, 2 * CAR_HALF_WIDTH))
    roof, above = bodies["Headliner"]["bboxMin"][1], report["headroom"]["mustBeAboveY"]
    if roof <= above:
        fails.append("rule 6 headroom: headliner underside y %.3f is not above the eye and headrests (%.3f)" % (roof, above))
    return fails


def budget(report):
    if report["totalTriangles"] > TRIANGLE_BUDGET:
        return ["rule 7 budget: %d triangles, limit %d" % (report["totalTriangles"], TRIANGLE_BUDGET)]
    return []


def failed_checks(report):
    """Every failed rule, one line each; empty when the shell passes."""
    return (names(report) + pose(report["poseJsCheck"]) + sightline(report["sightline"]["bodies"])
            + cluster(report["clusterSeenFromEye"]) + clearance(report["clearance"]) + boot_seat(report["bootSeat"])
            + pedals(report["pedals"]) + road_and_cabin(report) + budget(report))
