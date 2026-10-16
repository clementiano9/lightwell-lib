#!/bin/sh
# Builds the deterministic test fixtures under tests/fixtures.
#   scripts/make-fixtures.sh                 everything below
#   scripts/make-fixtures.sh --images        image fixtures (magick -seed 7, no text drawing)
#   scripts/make-fixtures.sh --update-sums   rewrite tests/fixtures/SHA256SUMS from the files on disk
# SHA256SUMS is the committed truth: it is written once when absent and never overwritten otherwise.
# Text images need dist/lightwell-vision (scripts/build-swift.sh); voice.m4a depends on the system voice, so it is only checked for existence.
set -eu
ROOT=$(cd "$(dirname "$0")/.." && pwd)
FIX="$ROOT/tests/fixtures"
IMG="$FIX/images"
AVIF_SRC="$HOME/ai-projects/design-inspirations/G61uRrYawAAk6KF.avif"
VISION="${TASTE_VISION:-$ROOT/dist/lightwell-vision}"

DO_IMAGES=0
DO_REST=0
UPDATE_SUMS=0
if [ "$#" -eq 0 ]; then DO_IMAGES=1; DO_REST=1; fi
for a in "$@"; do
  case "$a" in
    --images) DO_IMAGES=1 ;;
    --update-sums) UPDATE_SUMS=1 ;;
    *) echo "make-fixtures: unknown flag $a" >&2; exit 2 ;;
  esac
done

# One thread keeps the seeded noise identical from run to run; -strip and the chunk filter drop timestamps.
MG() { magick -limit thread 1 -seed 7 "$@"; }
OUT_FLAGS="-depth 8 -strip -define png:exclude-chunk=all -define png:compression-level=9 -define png:compression-strategy=1"

# A crisp phone interface screenshot: cards, hairlines, rows of text-like bars and one soft photo. Nothing in it is grain,
# but its edges are dense enough that a plain noise estimate over the whole image reads it as grainy.
make_clean_ui() {
  T=$(mktemp -d)
  {
    printf '%s\n' 'fill #e9ecf0' 'rectangle 0,0 299,40'
    printf '%s\n' 'fill #ffffff' 'stroke #dde1e6' 'roundrectangle 14,56 286,300 12,12' 'roundrectangle 14,316 286,620 12,12'
    printf '%s\n' 'stroke none'
    i=0
    while [ "$i" -lt 24 ]; do
      printf 'fill #%s\nrectangle 30,%d %d,%d\n' "$([ $((i % 4)) -eq 0 ] && echo 2b2f36 || echo 9aa1ab)" $((72 + i * 9)) $((90 + (i * 37) % 170)) $((76 + i * 9))
      j=$((i % 12))
      printf 'fill #9aa1ab\nrectangle 30,%d %d,%d\n' $((332 + j * 9 + (i / 12) * 112)) $((110 + (i * 23) % 150)) $((336 + j * 9 + (i / 12) * 112))
      i=$((i + 1))
    done
    printf '%s\n' 'fill #4f7cff' 'roundrectangle 200,560 272,604 10,10' 'fill #ffffff' 'rectangle 214,580 258,584'
  } > "$T/ui.mvg"
  # shellcheck disable=SC2086
  MG -size 300x640 xc:'#f4f5f7' -draw "@$T/ui.mvg" \( -size 110x70 plasma:fractal -blur 0x2 \) -geometry +160+450 -composite $OUT_FLAGS "$IMG/clean-ui.png"
  rm -rf "$T"
}

# Flat vector art on a phone canvas: many small solid shapes with hard edges, no noise and no gradients.
make_flat_vector() {
  T=$(mktemp -d)
  i=0
  : > "$T/v.mvg"
  while [ "$i" -lt 900 ]; do
    x=$(( (i * 97) % 270 + 15 ))
    y=$(( (i * 53) % 610 + 15 ))
    r=$(( 2 + (i * 7) % 7 ))
    case $((i % 4)) in 0) c='#7a5cf0' ;; 1) c='#f6a8c4' ;; 2) c='#ffffff' ;; *) c='#2d2a4a' ;; esac
    if [ $((i % 3)) -eq 0 ]; then
      printf 'fill %s\npolygon %d,%d %d,%d %d,%d\n' "$c" "$x" "$((y - r))" "$((x + r))" "$((y + r))" "$((x - r))" "$((y + r))" >> "$T/v.mvg"
    else
      printf 'fill %s\ncircle %d,%d %d,%d\n' "$c" "$x" "$y" "$((x + r))" "$y" >> "$T/v.mvg"
    fi
    i=$((i + 1))
  done
  # shellcheck disable=SC2086
  MG -size 300x640 xc:'#cdbdf5' -draw "@$T/v.mvg" $OUT_FLAGS "$IMG/flat-vector.png"
  rm -rf "$T"
}

make_images() {
  mkdir -p "$IMG"
  # shellcheck disable=SC2086
  MG -size 600x400 gradient:'#d9a066-#2a1f2e' -attenuate 0.6 +noise Gaussian $OUT_FLAGS "$IMG/dusk-grain.png"
  # shellcheck disable=SC2086
  MG -size 600x400 gradient:'#cfe3f0-#5a7fa0' $OUT_FLAGS "$IMG/cool-clean.png"
  # shellcheck disable=SC2086
  MG -size 600x400 xc:'#c48a8f' -fill white -draw 'rectangle 200,140 399,259' $OUT_FLAGS "$IMG/rose-flat.png"
  # shellcheck disable=SC2086
  MG -size 600x400 xc:'#0e0b16' -attenuate 0.02 +noise Gaussian $OUT_FLAGS "$IMG/night.png"
  # shellcheck disable=SC2086
  MG -size 600x400 gradient:'#f2efe9-#d8d2c8' $OUT_FLAGS "$IMG/bright-muted.png"
  # shellcheck disable=SC2086
  MG -size 300x400 xc:'#ff3b6b' -size 300x400 xc:'#00c2ff' +append $OUT_FLAGS "$IMG/vivid.png"
  # shellcheck disable=SC2086
  MG "$IMG/dusk-grain.png" -resize 50% $OUT_FLAGS "$IMG/dusk-grain-small.png"
  make_clean_ui
  make_flat_vector
  cp "$IMG/night.png" "$IMG/-dash.png"
  MG "$IMG/cool-clean.png" -strip -quality 90 "$IMG/gps.jpg"
  exiftool -q -overwrite_original -GPSLatitude=38.72 -GPSLatitudeRef=N -GPSLongitude=9.14 -GPSLongitudeRef=W "$IMG/gps.jpg"
  if [ ! -f "$AVIF_SRC" ]; then echo "make-fixtures: missing $AVIF_SRC" >&2; exit 1; fi
  cp "$AVIF_SRC" "$IMG/sample.avif"
}

make_text_images() {
  if [ ! -x "$VISION" ]; then echo "make-fixtures: missing $VISION, run scripts/build-swift.sh first" >&2; exit 1; fi
  "$VISION" render-text "grainy dusk menu" "$IMG/text-menu.png" --w 800 --h 300 --pct 12 >/dev/null
  "$VISION" render-text "COSMOS" "$IMG/wordmark.png" --w 800 --h 300 --pct 15 >/dev/null
  "$VISION" render-text 'Settings and privacy\nNotifications are turned off\nChoose a theme for the app\nSave every capture to the library\nReview your account details' \
    "$IMG/ui-copy.png" --w 800 --h 800 --pct 3 >/dev/null
}

make_video() {
  mkdir -p "$FIX/video"
  ffmpeg -y -v error -f lavfi -i "color=c=0x2a1f2e:s=320x240:d=2:r=25" -f lavfi -i "color=c=0xd9a066:s=320x240:d=2:r=25" \
    -f lavfi -i "color=c=0x5a7fa0:s=320x240:d=2:r=25" -filter_complex "[0][1][2]concat=n=3:v=1:a=0[v]" -map "[v]" \
    -c:v libx264 -pix_fmt yuv420p -threads 1 -fflags +bitexact -flags:v +bitexact -map_metadata -1 -movflags +faststart \
    "$FIX/video/cuts.mp4"
}

make_audio() {
  mkdir -p "$FIX/audio"
  T=$(mktemp -d)
  say -o "$T/v.aiff" "keep the dusk light for the game menu"
  afconvert -f m4af -d aac "$T/v.aiff" "$FIX/audio/voice.m4a"
  rm -rf "$T"
}

make_pages() {
  mkdir -p "$FIX/pages"
  {
    printf '%s\n' '<!doctype html>' '<html lang="en"><head><meta charset="utf-8">' \
      '<meta property="og:title" content="Dusk Poster">' '<meta property="og:type" content="article">' \
      '<meta property="og:image" content="/img.png">' '<meta property="og:site_name" content="Fox Studio Notes">' \
      '<title>Dusk Poster | Fox Studio Notes</title></head><body>' '<nav><a href="/">Home</a> <a href="/about">About</a></nav>' \
      '<article><h1>Dusk Poster</h1>'
    i=0
    while [ "$i" -lt 9 ]; do
      printf '<p>%s</p>\n' "Warm light falls across the poster at the end of the day, and the grain in the paper catches every edge of the lettering. Paragraph $i of the note describes how the palette moves from ochre to aubergine, how the shapes stay soft, and why the whole page feels quiet. The type stays small and the image does the talking, which is the point of a poster made for dusk."
      i=$((i + 1))
    done
    printf '%s\n' '</article><footer>Fox Studio Notes</footer></body></html>'
  } > "$FIX/pages/og.html"
  {
    printf '%s\n' '<!doctype html>' '<html lang="en"><head><meta charset="utf-8"><title>Plain Title Page</title></head><body>' \
      '<article><h1>Plain Title Page</h1>'
    i=0
    while [ "$i" -lt 6 ]; do
      printf '<p>%s</p>\n' "This page has no Open Graph tags, so the title comes from the title element. Paragraph $i keeps the article long enough for the reader mode extraction to accept it as the main content of the page."
      i=$((i + 1))
    done
    printf '%s\n' '</article></body></html>'
  } > "$FIX/pages/no-og.html"
}

make_bin() { chmod +x "$FIX/bin/fake-yt-dlp"; }

# Static files are hashed with the images; generated media (video, audio) is not.
write_sums() {
  (
    cd "$FIX"
    { for d in images pages bin; do [ -d "$d" ] && find "$d" -type f; done; for f in hook-design.json video/cuts.mp4; do [ -f "$f" ] && echo "$f"; done; true; } | LC_ALL=C sort | while IFS= read -r f; do shasum -a 256 "$f"; done > SHA256SUMS.tmp
    mv SHA256SUMS.tmp SHA256SUMS
  )
}

if [ "$DO_IMAGES" -eq 1 ]; then make_images; fi
if [ "$DO_REST" -eq 1 ]; then make_text_images; make_video; make_audio; make_pages; make_bin; fi
if [ "$UPDATE_SUMS" -eq 1 ] || [ ! -f "$FIX/SHA256SUMS" ]; then write_sums; fi
