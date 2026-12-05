"""The pedal checks of task 3b: pivot, axis, pad top at rest and at full travel, pad and arm materials, clearances,
and whether the top of each pad shows from the glance-down eye."""
import os

import numpy as np

import frame
import glb_io
import shell_geom as geom

PEDALS = {"PedalClutch": "pedal-clutch.glb", "PedalBrake": "pedal-brake.glb", "PedalGas": "pedal-gas.glb"}
PEDAL_AXIS = (-1.0, 0.0, 0.0)    # a positive turn about it moves the pad forward and down
CLEARANCE_BODIES = ("Floor", "Firewall", "SteeringColumn", "Dash", "CentreConsole")
STATES = (("Rest", 0.0), ("Full", 1.0))


def pedal_parts(path):
    """{node name: material name} of one pedal file (the pad and the arm are separate nodes)."""
    return {node: material for node, material in glb_io.triangles(path)}


def pedal_geometry(tris):
    """Pivot (centre of the 20 mm boss at the top), the driver-side top edge of the pad, and its middle point."""
    pts = tris.reshape(-1, 3)
    boss = pts[pts[:, 1] > pts[:, 1].max() - 0.021][:, 1:]
    pivot = np.array([(pts[:, 0].min() + pts[:, 0].max()) / 2, (boss[:, 0].min() + boss[:, 0].max()) / 2,
                      (boss[:, 1].min() + boss[:, 1].max()) / 2])
    pad = pts[pts[:, 2] < pts[:, 2].min() + 0.06]
    top = pad[pad[:, 1] > pad[:, 1].max() - 1e-5]
    edge = top[top[:, 2] < top[:, 2].min() + 1e-5]
    return pivot, edge, np.array([pivot[0], edge[0, 1], edge[0, 2]])


def posed(meshes, pivots, share):
    return {n: geom.turn(t, pivots[n], PEDAL_AXIS, share * frame.PEDAL_TRAVEL) for n, t in meshes.items()}


def clearances(meshes, pivots, shell):
    """Smallest gap per pedal pair (shell body or other pedal) over rest and full, with the state, and cutting edges."""
    clear = {}
    for state, share in STATES:
        turned = posed(meshes, pivots, share)
        for name, tris in turned.items():
            against = {b: shell[b] for b in CLEARANCE_BODIES}
            against.update({n: t for n, t in turned.items() if n > name})
            for other, other_tris in against.items():
                d, n = geom.gap(tris, other_tris)
                record = clear.setdefault("%s-%s" % (name, other),
                                          {"gapMm": None, "state": None, "cuttingEdges": 0, "cuttingState": None})
                if d is not None and (record["gapMm"] is None or geom.mm(d) < record["gapMm"]):
                    record.update(gapMm=geom.mm(d), state=state.lower())
                if n > record["cuttingEdges"]:
                    record.update(cuttingEdges=n, cuttingState=state.lower())
    return clear


def pad_glance(meshes, pivots, edges, shell, others):
    """Share of 41 points along each pad's top edge that the glance-down eye sees on screen, and their mean pixel."""
    view = geom.View(frame.GLANCE_EYE, frame.GLANCE_PITCH_DEG, 0.0)
    out = {name: {} for name in meshes}
    for state, share in STATES:
        turned = posed(meshes, pivots, share)
        occluders = np.concatenate([geom.merged(shell), others] + list(turned.values()))
        for name in meshes:
            ends = edges[name]
            x0, x1 = ends[:, 0].min(), ends[:, 0].max()
            line = np.array([[x, ends[0, 1], ends[0, 2]] for x in np.linspace(x0 + 0.002, x1 - 0.002, 41)])
            line = geom.turn_points(line, pivots[name], PEDAL_AXIS, share * frame.PEDAL_TRAVEL)
            line = line + 0.0015 * (view.eye - line) / np.linalg.norm(view.eye - line, axis=1)[:, None]   # off the pad
            px, py, on_screen = view.project(line)
            seen = on_screen & ~geom.hidden(view.eye, line, occluders)
            out[name]["padTopSeen" + state] = round(float(seen.mean()), 3)
            out[name]["padTopPixel" + state] = [round(float(px.mean()), 1), round(float(py.mean()), 1)]
    return out


def pedal_facts(geometry_dir, shell, others):
    """Per pedal: file, parts and materials, pivot, axis, pad top at rest and full; plus the clearances."""
    meshes = {name: geom.merged(geom.load(os.path.join(geometry_dir, f))) for name, f in PEDALS.items()}
    out, pivots, edges = {}, {}, {}
    for name, tris in meshes.items():
        pivot, edge, top_mid = pedal_geometry(tris)
        pivots[name], edges[name] = pivot, edge
        out[name] = {"file": PEDALS[name], "parts": pedal_parts(os.path.join(geometry_dir, PEDALS[name])),
                     "pivot": geom.r6(pivot), "axis": list(PEDAL_AXIS), "padTopRest": geom.r6(top_mid),
                     "padTopFull": geom.r6(geom.turn_points(top_mid[None], pivot, PEDAL_AXIS, frame.PEDAL_TRAVEL)[0]),
                     "padWidthMm": geom.mm(edge[:, 0].max() - edge[:, 0].min())}
    for name, seen in pad_glance(meshes, pivots, edges, shell, others).items():
        out[name].update(seen)
    return out, clearances(meshes, pivots, shell)
