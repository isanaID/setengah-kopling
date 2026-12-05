"""Helpers that append SolidCraft commands to one command script (car-frame millimetres in, SolidCraft out).

A car point (X, Y, Z) is modelled in SolidCraft at (X, -Z, Y). Lengths are expressions over the design
parameters, so the saved design follows its parameters; `ev()` evaluates the same expressions here for
edge picks.
"""
import math
import re

commands = []
_values = {}


def use_values(values):
    """The parameter values (numbers) that ev() substitutes; set once before the first ev()."""
    _values.clear()
    _values.update(values)


def ev(expr):
    """Evaluate a length expression of this build to a number (mm)."""
    if isinstance(expr, (int, float)):
        return float(expr)
    text = re.sub(r"\s*mm\b", "", expr)
    # eval is safe here: the only inputs are the constant expressions written in the build scripts.
    return float(eval(text, {"__builtins__": {}}, dict(_values, sin=math.sin, cos=math.cos, tan=math.tan)))


def cmd(command, **params):
    commands.append({"command": command, "params": params})


def neg(expr):
    return "-(%s)" % expr


def mid(a, b):
    return "((%s) + (%s))/2" % (a, b)


def span(a, b):
    return "(%s) - (%s)" % (b, a)


def _targets(params, target):
    if target:
        params["targets"] = target if isinstance(target, list) else [target]


def box(x0, x1, y0, y1, z0, z1, operation="join", target=None, body=None, name=None):
    """An axis-aligned box given by its car-frame limits."""
    params = {"center": [mid(x0, x1), neg(mid(z0, z1)), mid(y0, y1)],
              "length": span(x0, x1), "width": span(z0, z1), "height": span(y0, y1), "operation": operation}
    _targets(params, target)
    if body:
        params["body_name"] = body
    if name:
        params["name"] = name
    cmd("solid.box", **params)


def profile(name, x_centre, width, points, operation="new", target=None, body=None):
    """A side-view outline (car y, z pairs) extruded across the car, centred on x_centre."""
    cmd("sketch.create", plane={"origin": [x_centre, "0 mm", "0 mm"], "x_dir": [0, 1, 0], "y_dir": [0, 0, 1]},
        name=name + "Profile")
    cmd("sketch.line", points=[[neg(z), y] for y, z in points], closed=True)
    cmd("sketch.finish")
    params = {"sketch": name + "Profile", "distance": width, "direction": "symmetric", "operation": operation,
              "name": name}
    _targets(params, target)
    if body:
        params["body_name"] = body
    cmd("solid.extrude", **params)


def plan_cut(name, y0, y1, points, target):
    """A plan-view outline (car x, z pairs) drawn at height y0 and cut upward to y1 out of `target`."""
    cmd("sketch.create", plane={"origin": ["0 mm", "0 mm", y0], "x_dir": [1, 0, 0], "y_dir": [0, 1, 0]},
        name=name + "Profile")
    cmd("sketch.line", points=[[x, neg(z)] for x, z in points], closed=True)
    cmd("sketch.finish")
    cmd("solid.extrude", sketch=name + "Profile", distance=span(y0, y1), direction="positive", operation="cut",
        targets=[target], name=name)


def cylinder_x(x0, x1, y, z, radius, operation="join", target=None, body=None, name=None):
    params = {"base": [x0, neg(z), y], "axis": [1, 0, 0], "height": span(x0, x1), "radius": radius,
              "operation": operation}
    if target:
        params["targets"] = [target]
    if body:
        params["body_name"] = body
    if name:
        params["name"] = name
    cmd("solid.cylinder", **params)


def fillet(body, radius, car_points, name):
    """Round the edges that pass through the given car-frame points (numbers, mm)."""
    cmd("solid.fillet", body=body, radius=radius, name=name,
        edges=[[ev(x), -ev(z), ev(y)] for x, y, z in car_points])


def look(bodies, color, roughness=0.7, metallic=0.0, label=None):
    cmd("appearance.assign", bodies=bodies, color=color, name=label,
        pbr={"metallic": metallic, "roughness": roughness, "dielectric_ior": 1.5})
