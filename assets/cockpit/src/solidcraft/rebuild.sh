#!/bin/bash
# Rebuild kokpit.sc, the four geometry glbs and shell.json from scripts, and check them. From the repo root:
#   bash assets/cockpit/src/solidcraft/rebuild.sh
# All or nothing: every step writes into a temp folder, and only when the build, the export and every
# check in check_shell.py have passed are the results copied into assets/cockpit/src/. On any failure
# the script exits non-zero and the repo keeps its old kokpit.sc, glbs, shell.json, build.json and
# boot-outline.json. Saves never touch an existing design: `solidcraft-cli --save FILE` renames an
# existing FILE to FILE.bak.
set -euo pipefail
SRC=assets/cockpit/src
HERE=$SRC/solidcraft
CLI="$HOME/.local/bin/solidcraft-cli"
if [ ! -f "$HERE/build_kokpit.py" ]; then
  echo "rebuild.sh: run it from the repo root" >&2
  exit 2
fi
ROOT=$(pwd)
WORK=$(mktemp -d)
trap 'rm -rf "$WORK"' EXIT
mkdir -p "$WORK/geometry"
python3 -I "$SRC/blender/boot_outline.py" --parts "$SRC/parts" --out "$WORK/boot-outline.json"
python3 -I "$HERE/build_kokpit.py" --outline "$WORK/boot-outline.json" --out "$WORK/build.json"
"$CLI" run "$HERE/s1-sample.json" --save "$WORK/s1.sc" --quiet
"$CLI" run "$WORK/build.json" --in "$WORK/s1.sc" --save "$WORK/kokpit.sc" --quiet
# export.json names its files relative to the folder the run starts in: geometry/*.glb inside $WORK.
(cd "$WORK" && "$CLI" run "$ROOT/$HERE/export.json" --in kokpit.sc --quiet)
python3 -I "$SRC/blender/check_shell.py" --out assets/cockpit --geometry "$WORK/geometry" \
  --solidcraft-version "$("$CLI" --version)"
cp "$WORK/boot-outline.json" "$WORK/build.json" "$HERE/"
cp "$WORK/kokpit.sc" "$SRC/kokpit.sc"
cp "$WORK/geometry/shell.glb" "$WORK/geometry/pedal-clutch.glb" "$WORK/geometry/pedal-brake.glb" \
  "$WORK/geometry/pedal-gas.glb" "$WORK/geometry/shell.json" "$SRC/geometry/"
echo "rebuild.sh: all checks passed, results copied into $SRC"
