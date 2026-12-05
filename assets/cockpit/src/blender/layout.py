"""layout.json for the game (spec section 7.2), copied from parts.json and shell.json. Plain Python.

Every number is taken from the two json files by key, never retyped. SOURCES says where each
value of the layout comes from, so assemble_checks.py can compare the written file with them.
"""
import math

UNIT_TOLERANCE = 1e-3          # the same tolerance as validateLayout() in src/cockpit-pose.js
PEDALS = {"pedalClutch": "PedalClutch", "pedalBrake": "PedalBrake", "pedalGas": "PedalGas"}
DIAL_FIELDS = ("center", "normal", "radius", "markRingRadius", "zeroMarkDeg", "lastMarkDeg", "sweepDeg")


def sources(shell):
    """(layout key path, source file, source key path) for every value the layout copies."""
    rows = [(("eye",), "parts.json", ("eye",)),
            (("parts", "wheel", "pivot"), "parts.json", ("wheel", "pivot")),
            (("parts", "wheel", "axis"), "parts.json", ("wheel", "axis")),
            (("parts", "lever", "pivot"), "parts.json", ("lever", "pivot")),
            (("parts", "lever", "boot", "baseY"), "parts.json", ("lever", "bootBaseY")),
            (("parts", "lever", "boot", "topY"), "parts.json", ("lever", "bootTopY"))]
    for key, name in PEDALS.items():
        rows.append((("parts", key, "file"), "shell.json", ("pedals", name, "file")))
        rows.append((("parts", key, "pivot"), "shell.json", ("pedals", name, "pivot")))
        rows.append((("parts", key, "axis"), "shell.json", ("pedals", name, "axis")))
    for dial in ("speedo", "rpm"):
        rows += [(("dials", dial, field), "parts.json", ("dials", dial, field)) for field in DIAL_FIELDS]
    if sorted(shell["pedals"]) != sorted(PEDALS.values()):
        raise RuntimeError("shell.json pedals are %s, expected %s" % (sorted(shell["pedals"]), sorted(PEDALS.values())))
    return rows


def get(tree, path):
    for key in path:
        if not isinstance(tree, dict) or key not in tree:
            raise KeyError("/".join(path))
        tree = tree[key]
    return tree


def _put(tree, path, value):
    for key in path[:-1]:
        tree = tree.setdefault(key, {})
    tree[path[-1]] = value


def build_layout(parts, shell):
    """The layout dict: copied values plus the fixed file names and the boot's node name."""
    files = {"parts.json": parts, "shell.json": shell}
    layout = {}
    for path, source, key in sources(shell):
        _put(layout, path, get(files[source], key))
    layout["parts"]["wheel"]["file"] = "wheel.glb"
    layout["parts"]["lever"]["file"] = "lever.glb"
    layout["parts"]["lever"]["boot"]["node"] = "GearBoot"
    return _ordered(layout)


def _ordered(layout):
    """Keys in the spec's order (file, pivot, axis), so the file reads like section 7.2."""
    order = ("file", "pivot", "axis", "boot")
    parts = {name: {k: block[k] for k in order if k in block} for name, block in layout["parts"].items()}
    parts["lever"]["boot"] = {k: layout["parts"]["lever"]["boot"][k] for k in ("node", "baseY", "topY")}
    names = ("wheel", "lever", "pedalClutch", "pedalBrake", "pedalGas")
    return {"eye": layout["eye"], "parts": {n: parts[n] for n in names}, "dials": layout["dials"]}


def _finite(value):
    if isinstance(value, bool):
        return False
    if isinstance(value, (int, float)):
        return math.isfinite(value)
    return isinstance(value, list) and all(_finite(v) for v in value)


def problems(layout, parts, shell):
    """Every way the layout breaks spec 7.2 or differs from its source."""
    found = []
    files = {"parts.json": parts, "shell.json": shell}
    for path, source, key in sources(shell):
        try:
            value = get(layout, path)
        except KeyError:
            found.append("layout.json: %s missing" % ".".join(path))
            continue
        if value != get(files[source], key):
            found.append("layout.json: %s is %s, %s %s says %s" % (
                ".".join(path), value, source, ".".join(key), get(files[source], key)))
        if path[-1] != "file" and not _finite(value):
            found.append("layout.json: %s is not finite numbers: %s" % (".".join(path), value))
    for path in [("parts", "wheel", "axis")] + [("parts", k, "axis") for k in PEDALS] + \
            [("dials", d, "normal") for d in ("speedo", "rpm")]:
        try:
            vec = get(layout, path)
        except KeyError:
            continue
        if abs(math.sqrt(sum(v * v for v in vec)) - 1) > UNIT_TOLERANCE:
            found.append("layout.json: %s is not unit length (%s)" % (".".join(path), vec))
    for path, wanted in ((("parts", "wheel", "file"), "wheel.glb"), (("parts", "lever", "file"), "lever.glb"),
                         (("parts", "lever", "boot", "node"), "GearBoot")):
        try:
            value = get(layout, path)
        except KeyError:
            value = None
        if value != wanted:
            found.append("layout.json: %s is %s, expected %s" % (".".join(path), value, wanted))
    return found
