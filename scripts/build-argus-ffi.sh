#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
FFI_DIR="$ROOT_DIR/argus-ffi"

echo "==> Building argus-ffi for Apple & Android..."
cd "$FFI_DIR"

if [[ "${1:-all}" == "apple" || "${1:-all}" == "all" ]]; then
  echo "--> Building Apple targets..."
  for target in aarch64-apple-ios aarch64-apple-ios-sim aarch64-apple-darwin; do
    if rustup target list --installed | grep -q "^${target}$"; then
      cargo build --release --target "$target"
    else
      echo "Skipping $target (not installed; run: rustup target add $target)"
    fi
  done
fi

if [[ "${1:-all}" == "android" || "${1:-all}" == "all" ]]; then
  if command -v cargo-ndk >/dev/null 2>&1; then
    echo "--> Building Android JNI libs via cargo-ndk..."
    cargo ndk \
      -t arm64-v8a \
      -t armeabi-v7a \
      -t x86_64 \
      -o "$ROOT_DIR/src-tauri/gen/android/app/src/main/jniLibs" \
      build --release
  else
    echo "cargo-ndk not found. Install with: cargo install cargo-ndk"
  fi
fi
