"""Read the game's pose constants from the text of src/cockpit-pose.js. Plain Python, no Blender.

adapt_parts.py (3a, inside Blender) and check_shell.py (3b, plain Python) both compare their own
copies in frame.py with this file and fail the build when a value differs. Comments (// and /* */)
are removed first, so a commented-out line never counts. Besides the constants, the body of
leverTilt() must be the formula frame.lever_tilt() copies: column * LEVER_SIDE, row * LEVER_FORE.
"""
import os
import re

POSE_JS_IN_REPO = ("src", "cockpit-pose.js")          # from the repo root, four folders above blender/
REPO_ROOT = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "..", ".."))
LEVER_TILT_FORMULA = "side = column * LEVER_SIDE, fore = row * LEVER_FORE"
# leverTilt's body with every space removed; "0 + " in front of a product is allowed (it turns -0 into +0).
LEVER_TILT_BODY = re.compile(r"const\[(\w+),(\w+)\]=GATE\.get\(gear\)\?\?\[0,0\];"
                             r"return\{side:(?:0\+)?\1\*LEVER_SIDE,fore:(?:0\+)?\2\*LEVER_FORE\};?$")


def default_path(script_dir):
    """Where src/cockpit-pose.js sits, seen from a script in assets/cockpit/src/blender/."""
    return os.path.join(script_dir, "..", "..", "..", "..", *POSE_JS_IN_REPO)


def label(path):
    """The file actually read: its path from the repo root, or only its name when it lies outside the repo."""
    full = os.path.normpath(os.path.abspath(path))
    if full.startswith(REPO_ROOT + os.sep):
        return os.path.relpath(full, REPO_ROOT).replace(os.sep, "/")
    return "outside the repo: " + os.path.basename(full)


def _read(path, who):
    if not os.path.isfile(path):
        raise SystemExit("%s: %s not found; the lever checks need the game's constants (see --pose-js)"
                         % (who, label(path)))
    with open(path) as f:
        return strip_comments(f.read())


def strip_comments(text):
    """The JavaScript text without // and /* */ comments. Quotes ('', "", ``) are skipped whole, so a
    // inside a string stays. A comment becomes one space (a block comment keeps its line breaks)."""
    out, i, n = [], 0, len(text)
    while i < n:
        c, nxt = text[i], text[i + 1] if i + 1 < n else ""
        if c in "'\"`":
            end = i + 1
            while end < n and text[end] != c:
                end += 2 if text[end] == "\\" else 1
            out.append(text[i:end + 1])
            i = end + 1
        elif c == "/" and nxt == "/":
            end = text.find("\n", i)
            i = n if end < 0 else end
            out.append(" ")
        elif c == "/" and nxt == "*":
            end = text.find("*/", i + 2)
            if end < 0:
                raise SystemExit("cockpit-pose.js: a /* comment is never closed")
            out.append(" " + "\n" * text.count("\n", i, end))
            i = end + 2
        else:
            out.append(c)
            i += 1
    return "".join(out)


def _number(text, path, who, name, pattern):
    found = re.findall(r"\bexport const %s = %s;" % (name, pattern), text)
    if len(found) != 1:
        raise SystemExit("%s: %s found %d times in %s, expected once" % (who, name, len(found), label(path)))
    return float(found[0])


def _lever_tilt_formula(text):
    """LEVER_TILT_FORMULA when leverTilt() has exactly that body, else the body found (spaces removed)."""
    found = re.search(r"export function leverTilt\(gear\)\s*\{(.*?)\n\}", text, re.S)
    body = re.sub(r"\s+", "", found.group(1)) if found else "leverTilt(gear) not found"
    return LEVER_TILT_FORMULA if LEVER_TILT_BODY.match(body) else "unrecognised: " + body


def read_pose_js(path, who="adapt_parts"):
    """The lever and glance constants of the game (the dict 3a writes as parts.json poseJsCheck)."""
    text = _read(path, who)
    block = re.search(r"const GATE = new Map\(\[(.*?)\]\);", text, re.S)
    entries = re.findall(r"\[\s*'?(\w+)'?\s*,\s*\[\s*(-?\d+)\s*,\s*(-?\d+)\s*\]\s*\]", block.group(1) if block else "")
    if not entries:
        raise SystemExit("%s: GATE not found in %s" % (who, label(path)))
    if not re.search(r"\bconst DEG = Math\.PI / 180;", text):
        raise SystemExit("%s: const DEG = Math.PI / 180 not found in %s" % (who, label(path)))

    def number(name, pattern):
        return _number(text, path, who, name, pattern)

    return {"file": label(path),
            "leverSide": number("LEVER_SIDE", r"([0-9.]+)"), "leverFore": number("LEVER_FORE", r"([0-9.]+)"),
            "glancePitchDeg": number("GLANCE_PITCH", r"([0-9.]+) \* DEG"), "glanceLean": number("GLANCE_LEAN", r"([0-9.]+)"),
            "gate": {key: [int(column), int(row)] for key, column, row in entries},
            "leverTiltFormula": _lever_tilt_formula(text)}


def read_pedal_travel(path, who):
    """PEDAL_TRAVEL (rad) of the game."""
    return _number(_read(path, who), path, who, "PEDAL_TRAVEL", r"([0-9.]+)")


def differences(game, ours, source_name):
    """One line per constant whose copy differs from the game's value, and one when leverTilt() is not
    the formula frame.lever_tilt() copies."""
    lines = ["%s is %s in the game, %s in %s" % (name, game[name], value, source_name)
             for name, value in ours.items() if game[name] != value]
    if game["leverTiltFormula"] != LEVER_TILT_FORMULA:
        lines.append("leverTilt() in the game is %s, frame.lever_tilt() uses %s" % (
            game["leverTiltFormula"], LEVER_TILT_FORMULA))
    return lines
