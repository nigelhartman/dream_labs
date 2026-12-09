#!/usr/bin/env bash
# Builds the device .so (aarch64 Linux) AND the macOS simulator .dylib (arm64, LS Preview),
# then copies both next to each other into Assets/NativeModules/.
#   bash ./build.sh [SPECSNDK_ROOT]      # both
#   SKIP_SIM=1 bash ./build.sh           # device only
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
BUILD_DIR="${SCRIPT_DIR}/build"
SIM_BUILD_DIR="${SCRIPT_DIR}/build-simulator"
# Optional output directory for the built .so / .dylib.
OUTPUT_SO_DIR="${SCRIPT_DIR}/../Assets/NativeModules"

# Optional override; default is ~/Dev/SpecsNDK ($HOME expands when this script runs).
SPECSNDK_ROOT_ARG="${1:-$HOME/Dev/SpecsNDK}"

# --- device (.so)
cmake -S "${SCRIPT_DIR}" -B "${BUILD_DIR}" \
  -DSPECSNDK_ROOT="${SPECSNDK_ROOT_ARG}" \
  -DCMAKE_BUILD_TYPE=Release
cmake --build "${BUILD_DIR}"

# --- simulator (.dylib), macOS only
if [[ "$(uname -s)" == "Darwin" && -z "${SKIP_SIM:-}" ]]; then
  cmake -S "${SCRIPT_DIR}" -B "${SIM_BUILD_DIR}" \
    -DSPECSNDK_ROOT="${SPECSNDK_ROOT_ARG}" \
    -DCMAKE_TOOLCHAIN_FILE="${SPECSNDK_ROOT_ARG}/SpecsNDK-Toolchain-Simulator-macOS.cmake" \
    -DCMAKE_BUILD_TYPE=Release
  cmake --build "${SIM_BUILD_DIR}"
fi

if [[ -n "${OUTPUT_SO_DIR:-}" ]]; then
  mkdir -p "${OUTPUT_SO_DIR}"
  cp "${BUILD_DIR}/libBallTrackModule.so" "${OUTPUT_SO_DIR}/"
  echo "Copied libBallTrackModule.so to ${OUTPUT_SO_DIR}"
  if [[ -f "${SIM_BUILD_DIR}/libBallTrackModule.dylib" && -z "${SKIP_SIM:-}" ]]; then
    cp "${SIM_BUILD_DIR}/libBallTrackModule.dylib" "${OUTPUT_SO_DIR}/"
    echo "Copied libBallTrackModule.dylib to ${OUTPUT_SO_DIR}"
  fi
fi

echo "Built BallTrackModule successfully."
