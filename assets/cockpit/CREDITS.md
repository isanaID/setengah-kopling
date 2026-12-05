# Cockpit asset credits

The files in this folder are adapted from the works below. The adapted parts are built by
`src/blender/adapt_parts.py`; the changes listed here are everything that script does.
`cockpit.glb` and the three pedal files are assembled by `src/blender/assemble.py` from the
SolidCraft geometry in `src/geometry/` (our own work) and the adapted parts; that script only
adds UVs and the CC0 materials below and moves no geometry. `src/assemble.json` lists every
input with its sha256.

## CC-BY sources

### Generic Sedan Car

- Author: mmcworks
- Source: https://sketchfab.com/3d-models/generic-sedan-car-58c33766470d46e7b2aed542650494e5
- Licence: Creative Commons Attribution 4.0 International (CC BY 4.0), https://creativecommons.org/licenses/by/4.0/
- Used in: `wheel.glb` (object `steering-wheel`), `src/parts/seats.glb` (objects `front-seat`, `front-seat-backrest`;
  copied into `cockpit.glb` as nodes `SeatDriver` and `SeatPassenger`)
- Changes to the wheel: moved onto our steering axis for a right-hand-drive car; scaled to 0.37 m
  outer diameter; smoothed (two subdivision levels); rim cross-section reshaped from a flat band
  to 30 × 32 mm at the top (measured on the exported file) and about 26–33 mm elsewhere, which
  keeps the source's grip shape; its outline made circular; original materials removed; new UVs;
  leather and plastic materials from ambientCG applied.
- Changes to the seats: cushion and backrest joined; one seat mirrored to make the driver's seat;
  both placed at x ±0.38 m and raised 0.03 m; backrest stood up from 30.6° to 25.2° about its
  hinge, the cushion left where it was; smoothed (one subdivision level); original materials
  removed; new UVs; fabric material from ambientCG applied.

### Manual transmission shifter

- Author: kryoxshade
- Source: https://sketchfab.com/3d-models/none-dff28ef3fae0432db721049c3891c322
- Licence: Creative Commons Attribution 4.0 International (CC BY 4.0), https://creativecommons.org/licenses/by/4.0/
- Used in: `lever.glb` (shaft and knob), `src/parts/boot.glb` (boot; copied into `cockpit.glb` as node `GearBoot`)
- Changes: lever stood up from a 27.1° lean to 6.4°; knob scaled to 0.356 of the source, which
  makes it 50.2 mm across at its widest (50.0 × 50.4 mm, measured on the exported file) and
  109 mm tall, and centred on the lever line; the source's shaft replaced by a new plain tube,
  8.8 mm across, on the same line, for a 0.24 m lever; the tube runs only from inside the boot's
  collar up into the knob; boot reshaped: base widened to 0.14 m at console level, top collar
  moved up to sit right under the knob around the shaft, 0.175 m tall in all; the collar's hole
  made round, 1 mm wider than the shaft all round, and continued 6 mm down as a sleeve with a
  floor, so the boot is a closed skin; lever and boot reduced to 2,732 (the knob's lower opening closed) and 3,948 triangles; original
  materials and UVs removed; new UVs; leather material from ambientCG applied to knob and boot,
  brushed dark metal (ambientCG Metal011) on the shaft.

### Car Dashboard

- Author: cephei
- Source: http://www.blendswap.com/blends/view/72706 (listing: https://blendswap.com/blend/11857)
- Licence: Creative Commons Attribution 3.0 Unported (CC BY 3.0), https://creativecommons.org/licenses/by/3.0/
- Used in: `src/parts/cluster.glb` (copied into `cockpit.glb` as nodes `Cluster`, `ClusterFaces`,
  `ClusterGlass`), `src/parts/cluster-needles.glb`
- Changes: scaled to 0.0432 of the source, which makes each big dial face 90 mm across; turned to face
  the driver and tilted 16°; the hood and backdrop planes left out;
  subdivision levels lowered to cut triangles; Cycles node materials replaced by plain glTF
  materials; the dial artwork (`dashboardFull.png`) combined with the counter-window cut-out into
  one 2048 × 1024 texture; warning lamps shown switched off; the odometer digits are left out
  (the source's `numbers.png` was missing), the drums are plain dark; cover glass made a
  separate, thin, tinted mesh; the six needles exported as their own file, set to the low end of
  each scale.

## CC0 materials

ambientCG (CC0 1.0, https://ambientcg.com/license):

- Leather031 (2K on the wheel rim, 1K on the gear knob and boot): https://ambientcg.com/a/Leather031
- Plastic012B: wheel hub and spokes (512 px); in `cockpit.glb` the cluster housing, drum and gloss
  parts and, as material `CabinPlastic`, the dash, binnacle, steering column, centre console,
  A-pillars and door cards; darker, as `MirrorHousing`, the three mirror housings (1K, tile 0.12 m):
  https://ambientcg.com/a/Plastic012B
- Fabric030: seats (1K); lightened in the image (x4.6 in linear light) and tinted, as
  `HeadlinerFabric`, the headliner and sun visors (tile 0.25 m): https://ambientcg.com/a/Fabric030
- Fabric034: darkened, as `Carpet`, the floor and footwell walls (1K, tile 0.25 m):
  https://ambientcg.com/a/Fabric034
- Metal011: gear lever shaft, cluster ring and, tinted dark, as `PedalMetal`, the three pedal arms
  (1K, tile 0.10 m): https://ambientcg.com/a/Metal011

Poly Haven (CC0 1.0, https://polyhaven.com/license):

- rubber_tiles (1K): lightened in the image (x8 in linear light), as `PedalRubber`, the three pedal
  pads (the 2 m sheet at real size; each pad face sits inside one tile, away from the seams):
  https://polyhaven.com/a/rubber_tiles

Colour maps are tinted in the material (glTF `baseColorFactor`); where a material must be lighter
than its photo scan, the colour map itself is lightened, because `baseColorFactor` cannot go
above 1. Normal maps are the OpenGL versions; roughness and metalness are packed into one JPEG
per material (green and blue channels). The metalness channel is used only on the metal
materials; every other material has `metallicFactor` 0. No ambient occlusion map is used: the
materials do not reference the packed image as occlusion, and its red channel carries no data
(it was written as 1; JPEG compression does not keep it exactly constant).

The mirror glass and the hood paint use a plain 8 px white JPEG tinted in the material (our own).
CC0 needs no credit; these sources are listed for provenance.
