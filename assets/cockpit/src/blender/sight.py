"""Straight-line tests on triangle meshes: is a point hidden from the eye, does a segment cut a surface."""
import numpy as np

CHUNK = 64     # segments tested at once (keeps the working arrays small)
EPSILON = 1e-12
RAY_EPSILON = 1e-15   # ray_distance's own limit (as in 3b's boot_seat.py, where it came from)


def segments_hit(starts, ends, triangles):
    """For each segment start->end: True when it crosses any triangle. triangles: array (T, 3, 3)."""
    starts, ends = np.asarray(starts, dtype=float), np.asarray(ends, dtype=float)
    a = triangles[:, 0]
    edge1, edge2 = triangles[:, 1] - a, triangles[:, 2] - a
    hit = np.zeros(len(starts), dtype=bool)
    with np.errstate(all="ignore"):
        for first in range(0, len(starts), CHUNK):
            origin = starts[first:first + CHUNK, None, :]
            ray = ends[first:first + CHUNK, None, :] - origin
            p = np.cross(ray, edge2[None])
            det = (edge1[None] * p).sum(2)
            det = np.where(np.abs(det) < EPSILON, np.nan, det)      # parallel: never a hit
            from_a = origin - a[None]
            u = (from_a * p).sum(2) / det
            q = np.cross(from_a, edge1[None])
            v = (ray * q).sum(2) / det
            t = (edge2[None] * q).sum(2) / det
            hit[first:first + CHUNK] = ((u >= 0) & (v >= 0) & (u + v <= 1) & (t > 0) & (t < 1)).any(1)
    return hit


def ray_distance(origin, dirs, tris):
    """Distance along each ray from `origin` to the nearest triangle (inf when it meets none)."""
    a = tris[:, 0]
    e1, e2 = tris[:, 1] - a, tris[:, 2] - a
    s = origin - a
    q = np.cross(s, e1)
    best = np.full(len(dirs), np.inf)
    for first in range(0, len(dirs), CHUNK):
        d = dirs[first:first + CHUNK, None, :]
        p = np.cross(d, e2[None])
        det = (e1[None] * p).sum(2)
        det = np.where(np.abs(det) < RAY_EPSILON, np.nan, det)
        u = (s[None] * p).sum(2) / det
        v = (d * q[None]).sum(2) / det
        t = (e2[None] * q[None]).sum(2) / det
        hit = (u >= 0) & (v >= 0) & (u + v <= 1) & (t > 0)
        best[first:first + CHUNK] = np.where(hit, t, np.inf).min(1)
    return best


def ray_faces(origin, targets, triangles):
    """For each endless ray from `origin` through a target: which sides of the triangles it meets.

    Returns three boolean arrays: it meets a front face, it meets a back face, and the nearest
    face it meets is a back face. A front face is wound anticlockwise as seen from the origin,
    which is the side three.js draws for a single-sided material.
    """
    origin = np.asarray(origin, dtype=float)
    targets = np.asarray(targets, dtype=float)
    triangles = _near_rays(origin, targets, triangles)
    a = triangles[:, 0]
    edge1, edge2 = triangles[:, 1] - a, triangles[:, 2] - a
    from_a = (origin - a)[None]
    q = np.cross(from_a, edge1[None])
    front, back, back_first = (np.zeros(len(targets), dtype=bool) for _ in range(3))
    with np.errstate(all="ignore"):
        for first in range(0, len(targets), CHUNK):
            rows = slice(first, first + CHUNK)
            ray = (targets[rows] - origin)[:, None, :]
            p = np.cross(ray, edge2[None])
            det = (edge1[None] * p).sum(2)
            safe = np.where(np.abs(det) < EPSILON, np.nan, det)
            u = (from_a * p).sum(2) / safe
            v = (ray * q).sum(2) / safe
            t = (edge2[None] * q).sum(2) / safe
            met = (u >= 0) & (v >= 0) & (u + v <= 1) & (t > 0)
            front[rows] = (met & (det > 0)).any(1)
            back[rows] = (met & (det < 0)).any(1)
            nearest = np.where(met, t, np.inf).argmin(1)
            back_first[rows] = met.any(1) & (det[np.arange(len(nearest)), nearest] < 0)
    return front, back, back_first


def _near_rays(origin, targets, triangles):
    """Drop triangles that lie outside the cone of the rays (with each triangle's own size as margin)."""
    aim = targets - origin
    centre = aim.mean(0) / np.linalg.norm(aim.mean(0))
    rel = triangles - origin
    with np.errstate(all="ignore"):     # macOS numpy prints false matmul warnings here
        depth = aim @ centre
        ahead = rel @ centre
    spread = (np.linalg.norm(aim - np.outer(depth, centre), axis=1) / depth).max()
    off = np.linalg.norm(rel - ahead[..., None] * centre, axis=2)
    size = np.linalg.norm(triangles - triangles[:, [1, 2, 0]], axis=2).max(1)
    return triangles[((off - size[:, None]) <= spread * ahead).any(1)]


def hidden_from(eye, points, triangles):
    """For each point: True when a triangle lies between the eye and the point."""
    points = np.asarray(points, dtype=float)
    eye = np.asarray(eye, dtype=float)
    return segments_hit(np.broadcast_to(eye, points.shape), points, _in_view_cone(eye, points, triangles))


def _in_view_cone(eye, points, triangles):
    """Drop triangles that cannot lie between the eye and any of the points (a cheap box test in view angles).

    The test divides by depth (+z from the eye), so it only judges triangles wholly in front of the
    eye. A triangle that reaches behind the eye is kept whole (it may still cross a sight line in
    front), one wholly behind is dropped, and no triangle is dropped when a point itself is not in front.
    """
    if not (points[:, 2] > eye[2]).all():
        return triangles

    def angles(p):
        rel = p - eye
        return np.stack([rel[..., 0] / rel[..., 2], rel[..., 1] / rel[..., 2]], -1)

    target = angles(points)
    low, high = target.min(0), target.max(0)
    in_front = triangles[..., 2] > eye[2]
    ahead, straddles = in_front.all(1), in_front.any(1) & ~in_front.all(1)
    with np.errstate(all="ignore"):
        corners = angles(triangles)
    overlap = (corners.max(1) >= low).all(1) & (corners.min(1) <= high).all(1)
    return triangles[(ahead & overlap) | straddles]


def disc_points(centre, across, up, radius_across, radius_up, count=300):
    """Evenly spread points on a flat ellipse (a dial face) around `centre`."""
    k = np.arange(count) + 0.5
    r, turn = np.sqrt(k / count), k * 2.399963
    return (np.asarray(centre) + np.outer(radius_across * r * np.cos(turn), across)
            + np.outer(radius_up * r * np.sin(turn), up))
