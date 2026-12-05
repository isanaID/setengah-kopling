"""Materials and UVs of the instrument cluster (split from part_cluster.py in Task 3c).

The dial artwork and the lamp icons keep the source UVs; every other face gets the dark plastic
(or the ring's brushed metal, or a plain map under the glass) on world-scale box UVs, so every
static mesh has a base colour map (contract M1). The needles stay plain: they are drawn by the game.
"""
import os

import frame
import kit
import kit_tex

LAMP_TINTS = {"IndicatorRed": (0.08, 0.012, 0.012), "IndicatorYellow": (0.08, 0.055, 0.008),
              "IndicatorGreen": (0.012, 0.07, 0.018), "IndicatorBlue": (0.012, 0.028, 0.09)}


def is_hand(ob):
    return ob.name.endswith("Hand")


def is_face(ob):
    return ob.name.endswith("DialFace")


def materials(cc0_dir, work_dir):
    """Every static part has a base colour map (contract M1): the dark plastic (Plastic012B, near
    black already, so its tint is white), brushed metal for the ring, a plain map under the glass."""
    icons = os.path.join(work_dir, "cluster-lamp-icons.png")
    plastic = kit_tex.cc0_texture_set(cc0_dir, work_dir, "Plastic012B_1K-JPG", 1024)
    # Rougher plastic: the gain is in the packed map (glTF's roughnessFactor stops at 1).
    housing = kit_tex.cc0_texture_set(cc0_dir, work_dir, "Plastic012B_1K-JPG", 1024, roughness_gain=1.2)
    drum = kit_tex.cc0_texture_set(cc0_dir, work_dir, "Plastic012B_1K-JPG", 1024, roughness_gain=1.75)
    metal = kit_tex.cc0_texture_set(cc0_dir, work_dir, "Metal011_1K-JPG", 1024, metallic=1.0)
    clear = kit_tex.plain_texture(work_dir, "cluster-glass-white")
    made = {
        "face": kit_tex.make_material("ClusterFace", roughness=0.6, alpha_mask=True,
                                  color_png=os.path.join(work_dir, "cluster-dials.png")),
        "housing": kit_tex.make_material("ClusterHousing", textures=housing),
        "GlossyRim": kit_tex.make_material("ClusterRing", metallic=1.0, textures=metal, roughness_scale=0.6),
        "Glossy": kit_tex.make_material("ClusterGloss", textures=plastic, roughness_scale=0.55),
        "Matte": kit_tex.make_material("ClusterDrum", textures=drum),
        "ClearPlastic": kit_tex.make_material("ClusterGlass", color=(0.05, 0.05, 0.06), roughness=0.08, alpha=0.15,
                                              color_png=clear),
        "RedPlastic": kit_tex.make_material("NeedleRed", color=(0.80, 0.05, 0.03), roughness=0.45),
        "WhitePlastic": kit_tex.make_material("NeedleHub", color=(0.02, 0.02, 0.02), roughness=0.4),
    }
    made["GlossyCounterSpecial"] = made["Glossy"]
    made["MatteCounterSpecial"] = made["Matte"]
    for source_name, tint in LAMP_TINTS.items():
        made[source_name] = kit_tex.make_material(
            "ClusterLamp%sOff" % source_name.replace("Indicator", ""), color=tint, roughness=0.5, color_png=icons)
    return made


def swap_materials(ob, made):
    if not ob.material_slots:
        ob.data.materials.append(made["housing"])
    for slot in ob.material_slots:
        source = slot.material.name if slot.material else ""
        if source == "DashboardGauges":
            slot.material = made["face"] if is_face(ob) else made["housing"]
        else:
            slot.material = made.get(source, made["housing"])


def uses_texture(ob):
    return is_face(ob) or any(s.material and s.material.name.startswith("ClusterLamp") for s in ob.material_slots)


def keep_only_uvmap(ob):
    for layer in list(ob.data.uv_layers):
        if layer.name != "UVMap" or not uses_texture(ob):
            ob.data.uv_layers.remove(layer)


def plastic_uvs(ob):
    """World-scale box UVs on every face that does not show the dial art or a lamp icon (car frame)."""
    if is_hand(ob):
        return
    if not uses_texture(ob):
        kit.box_uv(ob, frame.PLASTIC_TILE)
        return
    keeps_art = [s.material is not None and (s.material.name == "ClusterFace" or s.material.name.startswith("ClusterLamp"))
                 for s in ob.material_slots]
    kit.box_uv(ob, frame.PLASTIC_TILE, only=[not keeps_art[p.material_index] for p in ob.data.polygons])
