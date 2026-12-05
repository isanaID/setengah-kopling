"""Front seats from the Generic Sedan (CC-BY 4.0, mmcworks): driver seat mirrored for RHD, plus a passenger seat."""
import numpy as np
from mathutils import Matrix

import frame
import kit
import kit_tex

SOURCE_BLEND = "01-passat-generic-sedan-full-v1.blend"
PARTS = ("front-seat", "front-seat-backrest")
HEADREST_ABOVE = 1.08      # source height (m) above which the backrest mesh is headrest only
CUSHION_AHEAD_OF = 0.15    # glTF z beyond which the seat mesh is cushion only
FABRIC_DARKEN = 0.40       # Fabric030 is mid grey; the spec wants dark grey cloth
BACKREST_LEAN_DEG = 25.0   # the backrest stands this far from vertical (the sedan's leans about 31.6 deg)
LEAN_FIT_FROM = 0.40       # source heights (m) from here up to HEADREST_ABOVE give the backrest's lean
LEAN_FIT_STEP = 0.025      # in bands this tall: a line through each band's front-most and rear-most points
HINGE_BAND = 0.05          # the hinge is the middle of the backrest's lowest band of this height


def backrest_lean(points):
    """Lean of the backrest from vertical (deg) in the sedan frame (forward -y, up +z): the mean slope
    of two lines, one through the front-most and one through the rear-most point of each height band."""
    edges = np.arange(LEAN_FIT_FROM, HEADREST_ABOVE, LEAN_FIT_STEP)
    bands = [points[(points[:, 2] >= low) & (points[:, 2] < low + LEAN_FIT_STEP)] for low in edges]
    bands = [b for b in bands if len(b)]
    heights = [b[:, 2].mean() for b in bands]
    front = np.polyfit(heights, [b[:, 1].min() for b in bands], 1)[0]
    rear = np.polyfit(heights, [b[:, 1].max() for b in bands], 1)[0]
    return float(np.degrees(np.arctan((front + rear) / 2)))


def _stand_up(backrest):
    """Turn the backrest (with its headrest) forward about its foot until it leans BACKREST_LEAN_DEG.

    Returns the lean before and after, the hinge (sedan frame) and the lowest headrest height after.
    """
    pts = kit.points(backrest)
    head = pts[:, 2] > HEADREST_ABOVE
    low = pts[pts[:, 2] < pts[:, 2].min() + HINGE_BAND]
    hinge = np.array([0.0, (low[:, 1].min() + low[:, 1].max()) / 2, low[:, 2].min()])
    before = backrest_lean(pts)
    turn = np.radians(before - BACKREST_LEAN_DEG)        # about +x: points above the hinge move to -y (forward)
    rotation = np.array([[1, 0, 0], [0, np.cos(turn), -np.sin(turn)], [0, np.sin(turn), np.cos(turn)]])
    moved = hinge + (pts - hinge) @ rotation.T
    kit.set_points(backrest, moved)
    return {"backrestLeanSourceDeg": round(before, 2), "backrestLeanDeg": round(backrest_lean(moved), 2),
            "hingeSedanFrame": [round(float(v), 4) for v in hinge[1:]], "headAbove": float(moved[head, 2].min())}


def _load_seat(src_dir, name):
    """One sedan front seat (cushion + backrest stood up) as a single mesh in the sedan's own frame,
    and the headrest anchor measured before the backrest was stood up (so the cushion keeps its place)."""
    parts = kit.append_objects(kit.find_file(src_dir, SOURCE_BLEND), set(PARTS))
    pieces = [parts[p] for p in PARTS]
    for ob in pieces:
        kit.bake_world(ob)
    anchor = _source_anchor(np.vstack([kit.points(ob) for ob in pieces]))
    stood = _stand_up(parts["front-seat-backrest"])
    seat = kit.join(pieces, name)
    seat.data.materials.clear()
    return seat, anchor, stood


def _source_anchor(pts):
    """Headrest centre x and headrest front y, in the sedan frame."""
    head = pts[pts[:, 2] > HEADREST_ABOVE]
    return (head[:, 0].max() + head[:, 0].min()) / 2, head[:, 1].min()


def _place(seat, seat_x, mirrored, anchor):
    """Move the seat so the headrest of the reclined source seat would be centred on seat_x with its
    front face at HEADREST_FRONT_Z. The stood-up headrest ends up further forward than that."""
    head_x, head_front_y = anchor
    flip = -1.0 if mirrored else 1.0
    move = Matrix.Translation((seat_x - flip * head_x, -frame.HEADREST_FRONT_Z - head_front_y, frame.SEAT_LIFT))
    kit.transform_mesh(seat, move @ Matrix.Diagonal((flip, 1.0, 1.0, 1.0)))


def _facts(seat, stood):
    pts = np.array([frame.to_gltf(p) for p in kit.points(seat)])
    head = pts[pts[:, 1] > stood["headAbove"] + frame.SEAT_LIFT - 1e-6]
    cushion = pts[pts[:, 2] > CUSHION_AHEAD_OF]
    return {"headrestFrontZ": round(float(head[:, 2].max()), 4),
            "headrestTopY": round(float(pts[:, 1].max()), 4),
            "headrestCentreX": round(float((head[:, 0].max() + head[:, 0].min()) / 2), 4),
            "cushionTopY": round(float(cushion[:, 1].max()), 4),
            "cushionFrontZ": round(float(pts[:, 2].max()), 4),
            "backrestLeanDeg": stood["backrestLeanDeg"], "backrestLeanSourceDeg": stood["backrestLeanSourceDeg"]}


def build(src_dir, cc0_dir, work_dir, out_path):
    fabric = kit_tex.make_material(
        "SeatFabric", color=(FABRIC_DARKEN,) * 3,
        textures=kit_tex.cc0_texture_set(cc0_dir, work_dir, "Fabric030_1K-JPG", 1024))
    # The sedan is left-hand drive. Its driver seat becomes our passenger seat as it is,
    # and its mirror image becomes our right-hand driver seat, so the outboard side stays outboard.
    seats = []
    for name, seat_x, mirrored in (("SeatDriver", frame.SEAT_DRIVER_X, True),
                                   ("SeatPassenger", frame.SEAT_PASSENGER_X, False)):
        seat, anchor, stood = _load_seat(src_dir, name)
        _place(seat, seat_x, mirrored, anchor)
        kit.weld(seat)
        kit.subdivide(seat, 1)
        kit.shade_smooth(seat, 60)
        kit.box_uv(seat, frame.FABRIC_TILE)
        seat.data.materials.append(fabric)
        seats.append((seat, stood))
    # Single-sided: each seat is open only underneath, at the floor.
    kit.export_glb([seat for seat, _stood in seats], out_path)
    return {"driver": _facts(*seats[0]), "passenger": _facts(*seats[1]),
            "fabricTile": frame.FABRIC_TILE, "backrestHinge": seats[0][1]["hingeSedanFrame"]}
