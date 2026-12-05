"""Small Blender helpers shared by adapt_parts.py and assemble.py: loading, mesh edits, UVs, export.

Textures and materials are in kit_tex.py."""
import math
import os

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector

JPEG_QUALITY = 88
FACING_SHARE = 0.995     # an open mesh "faces the viewpoint" when this share of its area does


# --- scene and loading -------------------------------------------------------

def reset_scene():
    """Empty the factory scene."""
    for ob in list(bpy.data.objects):
        bpy.data.objects.remove(ob)


def find_file(root: str, name: str) -> str:
    """The one file called `name` anywhere under `root`. None or more than one is an error."""
    found = sorted(os.path.join(folder, name) for folder, _dirs, files in os.walk(root) if name in files)
    where = "the folder given as %s" % os.path.basename(os.path.normpath(root))
    if not found:
        raise FileNotFoundError("%s not found under %s" % (name, where))
    if len(found) > 1:
        raise RuntimeError("%s found %d times under %s (%s); keep one copy" % (
            name, len(found), where, ", ".join(os.path.relpath(f, root) for f in found)))
    return found[0]


def append_objects(blend_path: str, names=None) -> dict:
    """Append objects from a .blend (no scripts run) and return them by name."""
    with bpy.data.libraries.load(blend_path, link=False) as (src, dst):
        dst.objects = [n for n in src.objects if names is None or n in names]
    found = {}
    for ob in dst.objects:
        if ob is not None:
            bpy.context.scene.collection.objects.link(ob)
            found[ob.name] = ob
    bpy.context.view_layer.update()
    return found


def import_glb(path: str) -> dict:
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=path)
    return {ob.name: ob for ob in bpy.data.objects if ob not in before}


# --- mesh edits --------------------------------------------------------------

def apply_modifiers(ob):
    """Replace the mesh by its evaluated (modifiers applied) version."""
    depsgraph = bpy.context.evaluated_depsgraph_get()
    mesh = bpy.data.meshes.new_from_object(ob.evaluated_get(depsgraph))
    ob.modifiers.clear()
    ob.data = mesh


def name_mesh_after_object(ob):
    """Give the mesh data the object's name. An older mesh that holds the name gives it up (no ".001")."""
    holder = bpy.data.meshes.get(ob.name)
    if holder is not None and holder is not ob.data:
        holder.name = ob.name + "-replaced"
    ob.data.name = ob.name


def bake_world(ob):
    """Move the object's transform (and its parents') into the vertices."""
    bpy.context.view_layer.update()
    world = ob.matrix_world.copy()
    ob.parent = None
    ob.data = ob.data.copy()
    ob.matrix_world = Matrix.Identity(4)
    transform_mesh(ob, world)


def transform_mesh(ob, matrix: Matrix):
    ob.data.transform(matrix)
    if matrix.determinant() < 0:
        ob.data.flip_normals()
    ob.data.update()


def points(ob) -> np.ndarray:
    flat = np.empty(len(ob.data.vertices) * 3)
    ob.data.vertices.foreach_get("co", flat)
    return flat.reshape(-1, 3)


def set_points(ob, pts: np.ndarray):
    ob.data.vertices.foreach_set("co", np.asarray(pts, dtype=float).ravel())
    ob.data.update()


def triangle_count(ob) -> int:
    ob.data.calc_loop_triangles()
    return len(ob.data.loop_triangles)


def weld(ob, distance_m: float = 0.0002):
    """Merge vertices that sit on top of each other (unwelded mirror seams, per-face vertices)."""
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=distance_m)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(ob.data)
    bm.free()
    ob.data.update()


def subdivide(ob, levels: int):
    mod = ob.modifiers.new("subdiv", "SUBSURF")
    mod.levels = levels
    apply_modifiers(ob)


def decimate_to(ob, target_triangles: int):
    current = triangle_count(ob)
    if current <= target_triangles:
        return
    mod = ob.modifiers.new("decimate", "DECIMATE")
    mod.ratio = target_triangles / current
    apply_modifiers(ob)


def shade_smooth(ob, sharp_angle_deg: float = 40.0):
    mesh = ob.data
    mesh.polygons.foreach_set("use_smooth", [True] * len(mesh.polygons))
    mesh.set_sharp_from_angle(angle=math.radians(sharp_angle_deg))
    mesh.update()


def join(objects, name: str):
    """Join objects into one mesh object called `name`."""
    bpy.ops.object.select_all(action="DESELECT")
    for ob in objects:
        ob.select_set(True)
    bpy.context.view_layer.objects.active = objects[0]
    bpy.ops.object.join()
    joined = bpy.context.view_layer.objects.active
    joined.name = name
    joined.data.name = name
    return joined


def boundary_indices(ob) -> list:
    """Indices of the vertices on open edges (edges with one face)."""
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    rim = sorted({v.index for e in bm.edges if e.is_boundary for v in e.verts})
    bm.free()
    return rim


def boundary_points(ob) -> np.ndarray:
    """Positions of the vertices on open edges."""
    return points(ob)[boundary_indices(ob)]


def _boundary_loop(bm) -> list:
    """The vertices of the mesh's one open loop, in order round it, starting from the lowest index."""
    edges = [e for e in bm.edges if e.is_boundary]
    start = min((v for e in edges for v in e.verts), key=lambda v: v.index)
    loop, previous = [start], None
    while True:
        here = loop[-1]
        ahead = sorted((e.other_vert(here) for e in here.link_edges if e.is_boundary), key=lambda v: v.index)
        step = next((v for v in ahead if v is not previous), None)
        if step is None or step is start:
            break
        previous = here
        loop.append(step)
    if len(loop) != len(edges):
        raise RuntimeError("expected one open loop, found %d open edges and a loop of %d" % (len(edges), len(loop)))
    return loop


def close_hole_with_sleeve(ob, offset) -> np.ndarray:
    """Continue the mesh's one open loop by `offset` as a sleeve and close the far end with a floor.

    The faces are made one by one in loop order (bmesh's extrude makes them in an order that
    changes from run to run). Returns the positions of the far ring.
    """
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    faces_before = len(bm.faces)
    near = _boundary_loop(bm)
    far = [bm.verts.new(v.co + Vector(tuple(offset))) for v in near]
    count = len(near)
    for k in range(count):
        n = (k + 1) % count
        bm.faces.new((near[k], near[n], far[n]))
        bm.faces.new((near[k], far[n], far[k]))
    for k in range(1, count - 1):
        bm.faces.new((far[0], far[k], far[k + 1]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    far_points = np.array([v.co[:] for v in far])
    bm.to_mesh(ob.data)
    bm.free()
    _plain_normals(ob.data, faces_before)
    ob.data.update()
    if not is_closed(ob):
        raise RuntimeError("%s is still open after its hole was closed" % ob.name)
    return far_points


def cap_hole(ob) -> np.ndarray:
    """Close the mesh's one open loop with a fan of triangles round the loop's middle.

    Each new triangle runs along its open edge the other way from the face already there, so the
    cap faces the same side as the rest of the skin (no normal recalculation of the old faces).
    Returns the position of the fan's middle.
    """
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    faces_before = len(bm.faces)
    loop = _boundary_loop(bm)
    middle = bm.verts.new(Vector(tuple(np.mean([v.co[:] for v in loop], axis=0))))
    for k, here in enumerate(loop):
        ahead = loop[(k + 1) % len(loop)]
        edge = bm.edges.get((here, ahead))
        runs_forward = edge.link_loops[0].vert is here          # the old face goes here -> ahead
        bm.faces.new((ahead, here, middle) if runs_forward else (here, ahead, middle))
    middle_point = np.array(middle.co[:])
    bm.to_mesh(ob.data)
    bm.free()
    _plain_normals(ob.data, faces_before)
    ob.data.update()
    if not is_closed(ob):
        raise RuntimeError("%s is still open after its hole was capped" % ob.name)
    return middle_point


def _plain_normals(mesh, first_face: int):
    """Faces from `first_face` on are new. An imported mesh stores a normal per face corner, and
    new corners get whatever was in memory; zero means "use the normal of the geometry"."""
    stored = mesh.attributes.get("custom_normal")
    if stored is None:
        return
    for polygon in list(mesh.polygons)[first_face:]:
        for corner in polygon.loop_indices:
            stored.data[corner].value = (0, 0)


def is_closed(ob) -> bool:
    """True when every edge has exactly two faces."""
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    closed = all(e.is_manifold for e in bm.edges)
    bm.free()
    return closed


def share_facing(ob, viewpoint) -> float:
    """Share of the surface area whose front side is turned toward `viewpoint` (Blender frame)."""
    mesh = ob.data
    count = len(mesh.polygons)
    normals, centres, areas = np.empty(count * 3), np.empty(count * 3), np.empty(count)
    mesh.polygons.foreach_get("normal", normals)
    mesh.polygons.foreach_get("center", centres)
    mesh.polygons.foreach_get("area", areas)
    toward = np.asarray(viewpoint, dtype=float) - centres.reshape(-1, 3)
    return float(areas[(normals.reshape(-1, 3) * toward).sum(1) > 0].sum() / areas.sum())


def choose_sides(objects, viewpoint):
    """Materials start single-sided. Make them double-sided where a mesh needs it.

    A closed mesh shows only its outside. An open mesh may stay single-sided when all of it
    faces the viewpoint (a dial face, a cover sheet); it is flipped first when all of it faces
    away. Any other open mesh can be seen from both sides, so its materials become double-sided.
    Returns the names of the objects that needed two sides.
    """
    two_sided = []
    for ob in objects:
        if is_closed(ob):
            continue
        facing = share_facing(ob, viewpoint)
        if facing < 1 - FACING_SHARE:
            ob.data.flip_normals()
        elif facing < FACING_SHARE:
            two_sided.append(ob.name)
            for slot in ob.material_slots:
                slot.material.use_backface_culling = False
    return two_sided


# --- UVs ---------------------------------------------------------------------

def _fresh_uv_layer(mesh):
    while mesh.uv_layers:
        mesh.uv_layers.remove(mesh.uv_layers[0])
    return mesh.uv_layers.new(name="UVMap")


def _loop_data(mesh):
    """Per-loop vertex index and polygon index."""
    loop_vertex = np.empty(len(mesh.loops), dtype=np.int64)
    mesh.loops.foreach_get("vertex_index", loop_vertex)
    totals = np.empty(len(mesh.polygons), dtype=np.int64)
    mesh.polygons.foreach_get("loop_total", totals)
    loop_poly = np.repeat(np.arange(len(mesh.polygons)), totals)
    return loop_vertex, loop_poly


def box_uv(ob, tile_m: float, only=None):
    """Box projection: one UV unit is `tile_m` metres. Each face uses the axis pair it faces most.

    only: optional bool per polygon; then just those polygons get new UVs and the others keep the
    ones in the mesh's first UV layer.
    """
    mesh = ob.data
    pts = points(ob)
    loop_vertex, loop_poly = _loop_data(mesh)
    normals = np.empty(len(mesh.polygons) * 3)
    mesh.polygons.foreach_get("normal", normals)
    axis = np.abs(normals.reshape(-1, 3)).argmax(1)[loop_poly]
    co = pts[loop_vertex]
    u = np.where(axis == 0, co[:, 1], co[:, 0])
    v = np.where(axis == 2, co[:, 1], co[:, 2])
    uv = np.stack([u, v], 1) / tile_m
    if only is not None:
        kept = np.empty(len(mesh.loops) * 2)
        mesh.uv_layers[0].data.foreach_get("uv", kept)
        uv = np.where(np.asarray(only, dtype=bool)[loop_poly][:, None], uv, kept.reshape(-1, 2))
        mesh.uv_layers[0].data.foreach_set("uv", uv.ravel())
        return
    _fresh_uv_layer(mesh).data.foreach_set("uv", uv.ravel())


def write_uv(ob, uv: np.ndarray):
    _fresh_uv_layer(ob.data).data.foreach_set("uv", np.asarray(uv, dtype=float).ravel())


def drop_uvs(ob):
    while ob.data.uv_layers:
        ob.data.uv_layers.remove(ob.data.uv_layers[0])


# --- export ------------------------------------------------------------------

def export_glb(objects, path: str):
    """Write the given objects as one .glb: +Y up, embedded images, no Draco, no cameras/lights/animation."""
    os.makedirs(os.path.dirname(path), exist_ok=True)
    bpy.ops.object.select_all(action="DESELECT")
    for ob in objects:
        name_mesh_after_object(ob)
        ob.hide_set(False)
        ob.select_set(True)
    bpy.context.view_layer.objects.active = objects[0]
    bpy.ops.export_scene.gltf(
        filepath=path, export_format="GLB", use_selection=True, export_yup=True,
        export_apply=True, export_cameras=False, export_lights=False, export_animations=False,
        export_draco_mesh_compression_enable=False, export_image_format="AUTO",
        export_jpeg_quality=JPEG_QUALITY, export_tangents=False, export_extras=False)
