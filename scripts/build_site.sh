#!/usr/bin/env bash
set -euo pipefail

# Assemble static GitHub Pages bundle for the Vagus Live Web Strategy Theater.
# Usage:
#   ./scripts/build_site.sh              # builds dist/vagus.wasm then populates _site/
#   ./scripts/build_site.sh --skip-build # reuses existing dist/vagus.wasm

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SITE_DIR="${ROOT_DIR}/_site"
SKIP_BUILD=0

for arg in "$@"; do
  case "$arg" in
    --skip-build)
      SKIP_BUILD=1
      ;;
    -h|--help)
      sed -n '3,7p' "$0"
      exit 0
      ;;
    *)
      echo "unknown argument: $arg" >&2
      exit 2
      ;;
  esac
done

mkdir -p "${ROOT_DIR}/dist"

if [ "${SKIP_BUILD}" -eq 0 ]; then
  echo "==> Building freestanding Wasm module (dist/vagus.wasm)"
  (
    cd "${ROOT_DIR}"
    blood build --emit cdylib --target wasm32-unknown -o dist/vagus.wasm vagus_abi
  )
fi

if [ ! -s "${ROOT_DIR}/dist/vagus.wasm" ]; then
  echo "error: ${ROOT_DIR}/dist/vagus.wasm is missing or empty" >&2
  exit 1
fi

echo "==> Assembling ${SITE_DIR}"
rm -rf "${SITE_DIR}"
mkdir -p "${SITE_DIR}/presets" "${SITE_DIR}/data"

find "${ROOT_DIR}/examples/studio/web" -maxdepth 1 -mindepth 1 ! -name '*.wasm' -exec cp -r {} "${SITE_DIR}/" \;
cp -r "${ROOT_DIR}/packages/vagus-ui" "${SITE_DIR}/vagus-ui"
cp "${ROOT_DIR}/dist/vagus.wasm" "${SITE_DIR}/vagus.wasm"
cp -r "${ROOT_DIR}/examples/presets/." "${SITE_DIR}/presets/"
cp "${ROOT_DIR}"/examples/data/*.jsonl "${SITE_DIR}/data/"
cp "${ROOT_DIR}"/examples/data/*.json "${SITE_DIR}/data/"
: > "${SITE_DIR}/.nojekyll"

echo "==> _site/ ready:"
ls -lh "${SITE_DIR}" "${SITE_DIR}/presets" "${SITE_DIR}/data"
