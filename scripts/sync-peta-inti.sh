#!/usr/bin/env bash
# Salin inti peta bersama (peta-inti) dari kemudipeta ke vendor/peta-inti/, plus fflate ESM
# browser ke vendor/fflate.module.js dan lisensi MIT-nya ke vendor/fflate.LICENSE. Tiap salinan inti diberi baris kepala
# "// salinan dari kemudipeta <short sha>". Gagal keras kalau sumber punya subfolder, berkas
# non-.js, pohon kerja kotor, atau import nama polos (bukan ./ atau ../), dengan tanda kutip
# tunggal maupun ganda, statis maupun import() dinamis. Simulator tidak punya build step.
#
# Pakai: scripts/sync-peta-inti.sh [path-repo-kemudipeta]   (default ../kemudipeta)
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
KEMUDI="${1:-$ROOT/../kemudipeta}"
SRC="$KEMUDI/app/src/js/peta-inti"
FFLATE="$KEMUDI/app/node_modules/fflate/esm/browser.js"
FFLATE_PKG="$KEMUDI/app/node_modules/fflate/package.json"
FFLATE_LICENSE="$KEMUDI/app/node_modules/fflate/LICENSE"
DEST="$ROOT/vendor/peta-inti"

die() { echo "sync-peta-inti: $*" >&2; exit 1; }

[ -d "$SRC" ] || die "folder inti tidak ada: $SRC"
[ -f "$FFLATE" ] || die "fflate esm/browser.js tidak ada: $FFLATE (jalankan npm install di kemudipeta/app)"
[ -f "$FFLATE_LICENSE" ] || die "lisensi fflate tidak ada: $FFLATE_LICENSE (MIT mewajibkan salinannya ikut)"

# Folder inti harus datar dan hanya berisi .js, supaya glob *.js menyalin semuanya.
extra="$(find "$SRC" -mindepth 1 \( -type d -o \( -type f ! -name '*.js' \) \) -print)"
[ -z "$extra" ] || die "folder inti berisi subfolder atau berkas non-.js:
$extra"

# Baris kepala harus menunjuk isi yang benar-benar disalin.
dirty="$(git -C "$KEMUDI" status --porcelain -- app/src/js/peta-inti)"
[ -z "$dirty" ] || die "pohon kerja peta-inti kotor, commit dulu:
$dirty"
SHA="$(git -C "$KEMUDI" rev-parse --short HEAD)"

# Sumber import: from '…' / from "…" / import('…') / import("…"). Yang tidak diawali ./ atau ../ ditolak.
bare="$(grep -nEo "(from[[:space:]]*|import[[:space:]]*\([[:space:]]*)['\"][^'\"]+['\"]" "$SRC"/*.js \
  | grep -vE "['\"]\.\.?/" || true)"
[ -z "$bare" ] || die "import nama polos ditemukan (hanya path relatif yang boleh):
$bare"

rm -rf "$DEST"
mkdir -p "$DEST"
for f in "$SRC"/*.js; do
  name="$(basename "$f")"
  { echo "// salinan dari kemudipeta $SHA"; cat "$f"; } > "$DEST/$name"
done

FFLATE_VER="$(sed -nE 's/.*"version":[[:space:]]*"([^"]+)".*/\1/p' "$FFLATE_PKG" | head -n 1)"
[ -n "$FFLATE_VER" ] || die "versi fflate tidak terbaca dari $FFLATE_PKG"
{ echo "// salinan dari fflate $FFLATE_VER (esm/browser.js, lisensi MIT: lihat vendor/fflate.LICENSE), lewat kemudipeta $SHA"; cat "$FFLATE"; } \
  > "$ROOT/vendor/fflate.module.js"
cp "$FFLATE_LICENSE" "$ROOT/vendor/fflate.LICENSE"

echo "sync-peta-inti: kemudipeta $SHA, fflate $FFLATE_VER"
for f in "$DEST"/*.js; do
  printf '  %s  %s\n' "vendor/peta-inti/$(basename "$f")" "$(head -n 1 "$f")"
done
echo "  vendor/fflate.module.js  $(head -n 1 "$ROOT/vendor/fflate.module.js")"
echo "  vendor/fflate.LICENSE  $(head -n 3 "$ROOT/vendor/fflate.LICENSE" | tail -n 1)"
