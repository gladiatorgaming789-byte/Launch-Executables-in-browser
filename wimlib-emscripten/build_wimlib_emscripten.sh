#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
WORK="${1:-$ROOT/.wimlib-build}"
OUT="${2:-$ROOT/wimlib-runtime}"
PINNED_REV="cd5e231c348c255ae5088873b5a66ee0eb96fa07"

mkdir -p "$WORK" "$OUT"
if [[ ! -d "$WORK/.git" ]]; then
  git clone --filter=blob:none https://github.com/ebiggers/wimlib.git "$WORK"
fi
git -C "$WORK" fetch --depth=1 origin "$PINNED_REV"
git -C "$WORK" checkout --detach "$PINNED_REV"

(cd "$WORK" && ./bootstrap)
patch --dry-run -p1 -d "$WORK" < "$ROOT/wimlib-emscripten/wimlib-callback-io.patch"
patch -p1 -d "$WORK" < "$ROOT/wimlib-emscripten/wimlib-callback-io.patch"
python3 "$ROOT/wimlib-emscripten/patch_wimlib_callbacks.py" "$WORK"

(
  cd "$WORK"
  emconfigure ./configure \
    --host=wasm32-unknown-emscripten \
    --disable-shared \
    --without-fuse \
    --without-ntfs-3g \
    --disable-nls
  emmake make -j2 libwim.la
  emcc \
    "$ROOT/wimlib-emscripten/async_io.c" \
    "$ROOT/wimlib-emscripten/launchbox_wimlib_api.c" \
    .libs/libwim.a \
    -lm \
    -I"$ROOT/wimlib-emscripten" \
    -I"$WORK/include" -I"$WORK/src" \
    -O2 -D_FILE_OFFSET_BITS=64 \
    -sASYNCIFY=1 \
    -sASYNCIFY_STACK_SIZE=65536 \
    -sALLOW_MEMORY_GROWTH=1 \
    -sMODULARIZE=1 \
    -sEXPORT_NAME=createLaunchBoxWimModule \
    -sENVIRONMENT=web,node \
    -sFILESYSTEM=0 \
    -sEXIT_RUNTIME=0 \
    -sASSERTIONS=1 \
    --no-entry \
    -sEXPORTED_FUNCTIONS='["_malloc","_free","_lb_wim_open_source","_lb_wim_get_image_count","_lb_wim_has_source","_lb_wim_get_image_name","_lb_wim_get_image_edition","_lb_wim_get_image_description","_lb_wim_get_image_architecture","_lb_wim_export_selected","_lb_wim_close_source","_wimlib_get_error_string"]' \
    -sEXPORTED_RUNTIME_METHODS='["UTF8ToString"]' \
    -o "$OUT/wimlib-runtime.js"
)

echo "Built LaunchBox WIM runtime:"
ls -lh "$OUT/wimlib-runtime.js" "$OUT/wimlib-runtime.wasm"
