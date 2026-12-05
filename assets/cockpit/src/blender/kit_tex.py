"""Textures and materials for the headless Blender builds: image pixels in and out, the CC0 texture
sets re-encoded as glTF-ready JPEGs, and Principled materials the glTF exporter keeps as they are.

Split from kit.py (Task 3c). Both caches below live for one build; reset() empties them, so a
second build in the same Blender run starts from nothing.
"""
import os

import bpy
import numpy as np

import kit

# --- textures ----------------------------------------------------------------

def image_array(image) -> np.ndarray:
    """Pixels as float RGBA, shape (h, w, 4), row 0 at the bottom (same as UV space)."""
    width, height = image.size
    flat = np.empty(width * height * 4, dtype=np.float32)
    image.pixels.foreach_get(flat)
    return flat.reshape(height, width, 4)


def save_array(pixels: np.ndarray, path: str, quality: int = kit.JPEG_QUALITY):
    """Write float RGBA pixels (row 0 at the bottom) as .jpg or .png, values taken as they are."""
    height, width = pixels.shape[:2]
    is_png = path.lower().endswith(".png")
    image = bpy.data.images.new("tmp-save", width, height, alpha=is_png)
    image.pixels.foreach_set(np.ascontiguousarray(pixels, dtype=np.float32).ravel())
    image.filepath_raw = path
    image.file_format = "PNG" if is_png else "JPEG"
    image.save(quality=quality)
    bpy.data.images.remove(image)


def load_pixels(path: str, size=None) -> np.ndarray:
    image = bpy.data.images.load(path)
    image.colorspace_settings.name = "Non-Color"  # read stored values, no conversion
    if size and tuple(image.size) != (size, size):
        image.scale(size, size)
    pixels = image_array(image).copy()
    bpy.data.images.remove(image)
    return pixels


_texture_sets = {}
_materials_made = {}


def reset():
    """Forget the texture sets and materials made so far (call after the Blender scene is emptied)."""
    _texture_sets.clear()
    _materials_made.clear()


def cc0_texture_set(cc0_dir: str, work_dir: str, prefix: str, size: int, metallic: float = 0.0,
                    roughness_gain: float = 1.0) -> dict:
    """Re-encode one ambientCG material (Color, NormalGL, Roughness) at `size` px as three JPEGs.

    The third file is glTF's packed map: roughness in green, metalness in blue. JPEG does not
    keep the flat red and blue channels exactly, so make_material multiplies blue by 0 for a non-metal.
    roughness_gain (>= 1) makes the surface rougher in the image itself, min(1, gain * roughness), since
    glTF's roughnessFactor may not go above 1 (three.js clamps factor * map to 1 the same way). A gain
    other than 1 adds _r<gain * 100> to the packed file's name.
    """
    if roughness_gain < 1.0:
        raise ValueError("roughness_gain %s: use make_material(roughness_scale=...) to make a map smoother" % roughness_gain)
    key = (prefix, size, metallic, roughness_gain)
    if key in _texture_sets:
        return _texture_sets[key]
    out = {}
    for kind in ("Color", "NormalGL"):
        pixels = load_pixels(kit.find_file(cc0_dir, "%s_%s.jpg" % (prefix, kind)), size)
        out[kind] = os.path.join(work_dir, "%s_%d_%s.jpg" % (prefix, size, kind))
        save_array(pixels, out[kind])
    rough = load_pixels(kit.find_file(cc0_dir, "%s_Roughness.jpg" % prefix), size)
    packed = np.ones_like(rough)
    packed[..., 1] = np.minimum(rough[..., 0] * roughness_gain, 1.0)
    packed[..., 2] = metallic
    gain_tag = "" if roughness_gain == 1.0 else "_r%d" % round(roughness_gain * 100)
    out["ORM"] = os.path.join(work_dir, "%s_%d_ORM_m%d%s.jpg" % (prefix, size, round(metallic * 100), gain_tag))
    save_array(packed, out["ORM"])
    _texture_sets[key] = out
    return out


def srgb_to_linear(v: np.ndarray) -> np.ndarray:
    return np.where(v <= 0.04045, v / 12.92, ((v + 0.055) / 1.055) ** 2.4)


def linear_to_srgb(v: np.ndarray) -> np.ndarray:
    v = np.clip(v, 0.0, 1.0)
    return np.where(v <= 0.0031308, v * 12.92, 1.055 * v ** (1 / 2.4) - 0.055)


def photo_texture_set(work_dir: str, name: str, maps: dict, size: int, metallic: float = 0.0,
                      color_gain: float = 1.0) -> dict:
    """Like cc0_texture_set, for maps given by path (any naming): {"Color", "NormalGL", "Roughness"}.

    color_gain lightens (> 1) or darkens the colour map in linear light, in the image itself (a glTF
    baseColorFactor cannot go above 1). Writes <name>_<size>_{Color,NormalGL,ORM_m..}.jpg.
    """
    key = ("photo", name, size, metallic, color_gain)
    if key in _texture_sets:
        return _texture_sets[key]
    out = {}
    color = load_pixels(maps["Color"], size)
    if color_gain != 1.0:
        color[..., :3] = linear_to_srgb(srgb_to_linear(color[..., :3]) * color_gain)
    out["Color"] = os.path.join(work_dir, "%s_%d_Color.jpg" % (name, size))
    save_array(color, out["Color"])
    out["NormalGL"] = os.path.join(work_dir, "%s_%d_NormalGL.jpg" % (name, size))
    save_array(load_pixels(maps["NormalGL"], size), out["NormalGL"])
    rough = load_pixels(maps["Roughness"], size)
    packed = np.ones_like(rough)
    packed[..., 1] = rough[..., 0]
    packed[..., 2] = metallic
    out["ORM"] = os.path.join(work_dir, "%s_%d_ORM_m%d.jpg" % (name, size, round(metallic * 100)))
    save_array(packed, out["ORM"])
    _texture_sets[key] = out
    return out


def plain_texture(work_dir: str, name: str, rgb=(1.0, 1.0, 1.0), size: int = 8) -> str:
    """A small one-colour JPEG (for materials that need a base colour map but have no pattern)."""
    path = os.path.join(work_dir, "%s.jpg" % name)
    pixels = np.ones((size, size, 4), dtype=np.float32)
    pixels[..., :3] = rgb
    save_array(pixels, path)
    return path


# --- materials ---------------------------------------------------------------

def _image_node(tree, path: str, is_color: bool):
    node = tree.nodes.new("ShaderNodeTexImage")
    node.image = bpy.data.images.load(path, check_existing=True)
    node.image.colorspace_settings.name = "sRGB" if is_color else "Non-Color"
    return node


def make_material(name: str, color=(1.0, 1.0, 1.0), roughness: float = 0.5, metallic: float = 0.0,
                  textures: dict = None, color_png: str = None, alpha: float = 1.0, alpha_mask: bool = False,
                  roughness_scale: float = 1.0):
    """A Principled material the glTF exporter keeps: plain factors and/or image maps.

    textures: dict from cc0_texture_set. color_png: a single base colour image (its alpha is
    used as a cut-out when alpha_mask is True; a .jpg works too). `color` multiplies the base
    colour image. With textures, `roughness` is unused and `roughness_scale` multiplies the map's
    roughness (glTF roughnessFactor, at most 1: a rougher look goes into the image, see
    cc0_texture_set's roughness_gain).
    """
    if not 0.0 <= roughness_scale <= 1.0 or not 0.0 <= roughness <= 1.0:
        raise ValueError("material %s: roughness %s / roughness_scale %s outside glTF's 0..1"
                         % (name, roughness, roughness_scale))
    recipe = (tuple(color), roughness, metallic, repr(textures), color_png, alpha, alpha_mask, roughness_scale)
    if name in _materials_made:
        mat, made_with = _materials_made[name]
        if made_with != recipe:
            raise RuntimeError("material %s asked for twice with different settings" % name)
        return mat
    if bpy.data.materials.get(name):
        raise RuntimeError("a material called %s already came in with a download; pick another name" % name)
    mat = bpy.data.materials.new(name)
    _materials_made[name] = (mat, recipe)
    mat.use_nodes = True
    mat.use_backface_culling = True        # single-sided in glTF; choose_sides() relaxes it where needed
    tree = mat.node_tree
    bsdf = next(n for n in tree.nodes if n.type == "BSDF_PRINCIPLED")
    rgba = (color[0], color[1], color[2], 1.0)
    bsdf.inputs["Base Color"].default_value = rgba
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["Alpha"].default_value = alpha
    if alpha < 1.0:
        mat.surface_render_method = "BLENDED"

    color_path = color_png or (textures and textures["Color"])
    if color_path:
        _add_color_image(tree, bsdf, color_path, rgba, alpha_mask)
    if textures:
        _add_surface_maps(tree, bsdf, textures, metallic > 0, roughness_scale)
    return mat


def _add_color_image(tree, bsdf, path: str, rgba, alpha_mask: bool):
    """Base colour = image times `rgba`; with alpha_mask the image's alpha cuts the surface out."""
    image = _image_node(tree, path, True)
    mix = tree.nodes.new("ShaderNodeMix")
    mix.data_type = "RGBA"
    mix.blend_type = "MULTIPLY"
    mix.inputs["Factor"].default_value = 1.0
    tree.links.new(image.outputs["Color"], mix.inputs["A"])
    mix.inputs["B"].default_value = rgba
    tree.links.new(mix.outputs["Result"], bsdf.inputs["Base Color"])
    if alpha_mask:
        cut = tree.nodes.new("ShaderNodeMath")
        cut.operation = "ROUND"
        tree.links.new(image.outputs["Alpha"], cut.inputs[0])
        tree.links.new(cut.outputs[0], bsdf.inputs["Alpha"])


def _add_surface_maps(tree, bsdf, textures: dict, is_metal: bool, roughness_scale: float):
    """Normal map and the packed map's roughness (times `roughness_scale`) and metalness.

    For a non-metal the map's blue channel goes through a multiply by 0: the exporter then keeps
    the JPEG as it is and writes metallicFactor 0, so the channel's JPEG noise has no effect.
    """
    normal_image = _image_node(tree, textures["NormalGL"], False)
    normal_map = tree.nodes.new("ShaderNodeNormalMap")
    tree.links.new(normal_image.outputs["Color"], normal_map.inputs["Color"])
    tree.links.new(normal_map.outputs["Normal"], bsdf.inputs["Normal"])
    packed = _image_node(tree, textures["ORM"], False)
    split = tree.nodes.new("ShaderNodeSeparateColor")
    tree.links.new(packed.outputs["Color"], split.inputs["Color"])
    if roughness_scale == 1.0:
        tree.links.new(split.outputs["Green"], bsdf.inputs["Roughness"])
    else:
        scale = tree.nodes.new("ShaderNodeMath")
        scale.operation = "MULTIPLY"
        scale.inputs[1].default_value = roughness_scale
        tree.links.new(split.outputs["Green"], scale.inputs[0])
        tree.links.new(scale.outputs[0], bsdf.inputs["Roughness"])
    factor = tree.nodes.new("ShaderNodeMath")
    factor.operation = "MULTIPLY"
    factor.inputs[1].default_value = 1.0 if is_metal else 0.0
    tree.links.new(split.outputs["Blue"], factor.inputs[0])
    tree.links.new(factor.outputs[0], bsdf.inputs["Metallic"])
