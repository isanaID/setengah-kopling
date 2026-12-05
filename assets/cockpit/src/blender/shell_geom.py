"""Geometry helpers for the 3b checks: triangle meshes as numpy arrays (T, 3, 3), car frame, metres.

Plain Python + numpy + scipy (no Blender).
"""
import math
import os
import sys

sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import numpy as np  # noqa: E402
from scipy.spatial import cKDTree  # noqa: E402

import frame  # noqa: E402
import glb_io  # noqa: E402
import sight  # noqa: E402

np.seterr(all="ignore")          # macOS numpy prints false matmul warnings

SAMPLE = 0.002                   # spacing of surface sample points in gap() (m)
REACH = 0.03                     # pairs further apart than this are reported as "more than REACH"
REFINE_BELOW = 0.005             # a sampled gap under this is measured again from corners and edge points
EDGE_STEP = 0.0005               # spacing of the edge points in that exact pass
FOV_DEG, SCREEN = float(frame.FOV_DEG), (1280, 720)


def load(path):
    """{node name: triangles (T, 3, 3)} of a glb, materials merged."""
    out = {}
    for (node, _), tris in glb_io.triangles(path).items():
        out[node] = np.concatenate([out[node], tris]) if node in out else tris
    return out


def merged(meshes):
    return np.concatenate(list(meshes.values()))


def bbox(tris):
    pts = tris.reshape(-1, 3)
    return pts.min(0), pts.max(0)


def near_box(tris, lo, hi, margin):
    """Triangles whose own box comes within `margin` of the box lo..hi."""
    tmin, tmax = tris.min(1), tris.max(1)
    return tris[((tmax >= lo - margin) & (tmin <= hi + margin)).all(1)]


def _clip(pts, lo, hi):
    return pts if lo is None else pts[((pts >= lo) & (pts <= hi)).all(1)]


def sample(tris, step=SAMPLE, lo=None, hi=None):
    """Points on the triangles about `step` apart (corners included), optionally clipped to a box."""
    chunks = [tris.reshape(-1, 3)]
    edge = np.linalg.norm(tris - tris[:, [1, 2, 0]], axis=2).max(1)
    counts = np.maximum(1, np.ceil(edge / step).astype(int))
    for n in np.unique(counts):
        if n == 1:
            continue
        group = tris[counts == n]
        i, j = np.meshgrid(np.arange(n + 1), np.arange(n + 1), indexing="ij")
        keep = (i + j) <= n
        u, v = i[keep] / n, j[keep] / n
        w = 1 - u - v
        pts = (group[:, None, 0] * w[None, :, None] + group[:, None, 1] * u[None, :, None]
               + group[:, None, 2] * v[None, :, None]).reshape(-1, 3)
        chunks.append(_clip(pts, lo, hi))
    return _clip(np.concatenate(chunks), lo, hi)


def edge_points(tris, step=EDGE_STEP):
    """Corners plus points every `step` along every edge: the closest pair of two meshes is corner-face or edge-edge."""
    starts, ends = tris.reshape(-1, 3), tris[:, [1, 2, 0]].reshape(-1, 3)
    counts = np.maximum(1, np.ceil(np.linalg.norm(ends - starts, axis=1) / step).astype(int))
    chunks = [starts]
    for n in np.unique(counts):
        if n == 1:
            continue
        s, e = starts[counts == n], ends[counts == n]
        t = (np.arange(1, n) / n)[None, :, None]
        chunks.append((s[:, None] + t * (e - s)[:, None]).reshape(-1, 3))
    return np.concatenate(chunks)


def point_triangle_distance(points, tris):
    """Smallest distance from each point to any of the triangles."""
    best = np.full(len(points), np.inf)
    if not len(tris) or not len(points):
        return best
    a, b, c = tris[:, 0], tris[:, 1], tris[:, 2]
    normal = np.cross(b - a, c - a)
    area2 = np.linalg.norm(normal, axis=1)
    good = area2 > 1e-14
    a, b, c, normal = a[good], b[good], c[good], normal[good] / area2[good, None]
    rows = max(1, 400000 // max(1, len(a)))
    for first in range(0, len(points), rows):
        p = points[first:first + rows, None, :]
        height = ((p - a[None]) * normal[None]).sum(2)
        foot = p - height[..., None] * normal[None]
        inside = np.ones(height.shape, dtype=bool)
        dist = np.full(height.shape, np.inf)
        for s, e in ((a, b), (b, c), (c, a)):
            side = (np.cross((e - s)[None], foot - s[None]) * normal[None]).sum(2)
            inside &= side >= 0
            along = np.clip(((p - s[None]) * (e - s)[None]).sum(2) / ((e - s) ** 2).sum(1)[None], 0, 1)
            dist = np.minimum(dist, np.linalg.norm(p - (s[None] + along[..., None] * (e - s)[None]), axis=2))
        dist = np.where(inside, np.abs(height), dist)
        best[first:first + rows] = dist.min(1)
    return best


def edges_of(tris):
    return tris.reshape(-1, 3), tris[:, [1, 2, 0]].reshape(-1, 3)


def cuts(tris_a, tris_b):
    """Number of edges of one mesh that pass through a triangle of the other."""
    if not len(tris_a) or not len(tris_b):
        return 0
    return int(sight.segments_hit(*edges_of(tris_a), tris_b).sum() + sight.segments_hit(*edges_of(tris_b), tris_a).sum())


def nearest(pts_a, pts_b):
    """Smallest distance between two point clouds, inf when they are further apart than REACH."""
    grid = 0.0002                                        # merge points closer than 0.2 mm: duplicates slow the tree
    pts_a = np.unique(np.round(pts_a / grid).astype(np.int64), axis=0) * grid
    pts_b = np.unique(np.round(pts_b / grid).astype(np.int64), axis=0) * grid
    return cKDTree(pts_a).query(pts_b, distance_upper_bound=REACH, workers=-1)[0].min()


def exact_gap(tris_a, tris_b, sampled):
    """Nearest distance between two meshes about `sampled` apart, from corners and edge points to triangles.

    Exact to about EDGE_STEP / 2 (the edge-to-edge case), both directions.
    """
    reach = sampled + 2 * SAMPLE
    best = np.inf
    for src, dst in ((tris_a, tris_b), (tris_b, tris_a)):
        pts = edge_points(src)
        close = np.isfinite(cKDTree(sample(dst)).query(pts, distance_upper_bound=reach, workers=-1)[0])
        pts = pts[close]
        if len(pts):
            best = min(best, float(point_triangle_distance(pts, near_box(dst, pts.min(0), pts.max(0), reach)).min()))
    return best


def gap(shell_tris, part_tris):
    """(smallest gap, number of cutting edges) between a shell body and a part; gap None when further than REACH.

    Both surfaces are turned into points SAMPLE apart and the nearest pair is taken; a result under
    REFINE_BELOW is then measured again with exact_gap, so small gaps are exact to about 0.25 mm.
    """
    lo_a, hi_a = bbox(shell_tris)
    lo_b, hi_b = bbox(part_tris)
    if ((lo_a > hi_b + REACH) | (lo_b > hi_a + REACH)).any():
        return None, 0
    near_a, near_b = near_box(shell_tris, lo_b, hi_b, REACH), near_box(part_tris, lo_a, hi_a, REACH)
    if not len(near_a) or not len(near_b):
        return None, 0
    pts_a = sample(near_a, SAMPLE, lo=lo_b - REACH, hi=hi_b + REACH)
    pts_b = sample(near_b, SAMPLE, lo=lo_a - REACH, hi=hi_a + REACH)
    if not len(pts_a) or not len(pts_b):
        return None, 0
    d = float(nearest(pts_a, pts_b))
    if d > REACH:
        return None, cuts(near_a, near_b)
    if d < REFINE_BELOW:
        d = min(d, exact_gap(near_a, near_b, d))
    return d, cuts(near_a, near_b)


def turn_points(points, pivot, axis, angle):
    return np.asarray(pivot) + (np.asarray(points) - pivot) @ frame.rotation_about(axis, angle).T


def turn(tris, pivot, axis, angle):
    return turn_points(tris.reshape(-1, 3), pivot, axis, angle).reshape(-1, 3, 3)


def hidden(eye, points, tris):
    """True per point when a triangle lies between `eye` and it. No view-cone filter: every triangle whose box
    meets the box of the sight lines is tested, also those reaching behind the eye."""
    eye = np.asarray(eye, dtype=float)
    lo, hi = np.minimum(points.min(0), eye), np.maximum(points.max(0), eye)
    near = near_box(tris, lo, hi, 0.0)
    return sight.segments_hit(np.broadcast_to(eye, points.shape), points, near)


class View:
    """A game camera: vertical FOV 68 at 1280x720, pitched down by `pitch_deg`, turned toward +x by `yaw_deg`.

    The same as three.js rotation order YXZ with rotation.y = PI + yaw and rotation.x = -pitch.
    """

    def __init__(self, eye, pitch_deg=0.0, yaw_deg=0.0):
        p, y = math.radians(pitch_deg), math.radians(yaw_deg)
        self.eye = np.asarray(eye, dtype=float)
        self.forward = np.array([math.cos(p) * math.sin(y), -math.sin(p), math.cos(p) * math.cos(y)])
        self.up = np.array([math.sin(p) * math.sin(y), math.cos(p), math.sin(p) * math.cos(y)])
        self.right = np.array([-math.cos(y), 0.0, math.sin(y)])        # yaw 0: the driver's right is car -x
        self.focal = (SCREEN[1] / 2) / math.tan(math.radians(FOV_DEG) / 2)

    def project(self, points):
        """(px, py, on_screen) of each point."""
        rel = np.asarray(points, dtype=float) - self.eye
        depth = rel @ self.forward
        px = SCREEN[0] / 2 + self.focal * (rel @ self.right) / depth
        py = SCREEN[1] / 2 - self.focal * (rel @ self.up) / depth
        on = (depth > 0) & (px >= 0) & (px < SCREEN[0]) & (py >= 0) & (py < SCREEN[1])
        return px, py, on


def r6(v):
    return [round(float(x), 6) for x in np.asarray(v).ravel()]


def mm(value):
    return None if value is None else round(value * 1000, 2)
