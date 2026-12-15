#!/bin/sh
# Fetches the bundled sidecars (uv, evcxr_jupyter) into apps/desktop/src-tauri/binaries as
# <name>-<target triple>, the layout Tauri's `externalBin` expects.
# Usage: scripts/fetch-sidecars.sh [aarch64-apple-darwin | x86_64-apple-darwin | universal-apple-darwin | x86_64-unknown-linux-gnu]
# Without an argument it fetches the host's triple.
set -eu
cd "$(dirname "$0")/.."

UV_VERSION=0.13.15
UV_SHA256_aarch64=fd5de59c5e2bb987ee79ecfc4176973a0ad0befa8a8833e2dbf09a17678a6c21
UV_SHA256_x86_64=75e3ab5a3697d6dcc63c1a164d22e1737b7f3d14f81ee0a139eae6727f95def5
EVCXR_VERSION=0.23.0
# evcxr publishes a macOS build for Apple silicon only; the Intel one is compiled.
EVCXR_SHA256_aarch64=be7d6661bbd4009d90a8eb2fc792cb87a5fd8495d07ecb0de54d678e1d529ba8

UV_SHA256_linux_x86_64=0bfe1e1319fcf977189b2cae1e39de6525f9412714a580b5c6d209d03e7dceab
EVCXR_SHA256_linux_x86_64=71c629aeaa58275d1f835c722976ecf70534c41f093f4063a4a4fc81218a5f96

out=apps/desktop/src-tauri/binaries
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
mkdir -p "$out"

fetch() { # <url> <sha256> <archive>
  curl --proto '=https' --tlsv1.2 -fsSL -o "$3" "$1"
  echo "$2  $3" | shasum -a 256 -c - >/dev/null
}

for_arch() { # <arch>: puts uv and evcxr_jupyter for that CPU in $out
  arch=$1
  triple=$arch-apple-darwin
  eval "uv_sha=\$UV_SHA256_$arch"
  fetch "https://github.com/astral-sh/uv/releases/download/$UV_VERSION/uv-$triple.tar.gz" "$uv_sha" "$work/uv-$arch.tgz"
  tar -xzf "$work/uv-$arch.tgz" -C "$work" "uv-$triple/uv"
  cp "$work/uv-$triple/uv" "$out/uv-$triple"
  if [ "$arch" = aarch64 ]; then
    fetch "https://github.com/evcxr/evcxr/releases/download/v$EVCXR_VERSION/evcxr_jupyter-v$EVCXR_VERSION-$triple.tar.gz" "$EVCXR_SHA256_aarch64" "$work/evcxr.tgz"
    tar -xzf "$work/evcxr.tgz" -C "$work"
    cp "$work/evcxr_jupyter-v$EVCXR_VERSION-$triple/evcxr_jupyter" "$out/evcxr_jupyter-$triple"
  else
    cargo install --locked --version "$EVCXR_VERSION" --target "$triple" --root "$work/evcxr-$arch" evcxr_jupyter
    cp "$work/evcxr-$arch/bin/evcxr_jupyter" "$out/evcxr_jupyter-$triple"
  fi
  chmod +x "$out/uv-$triple" "$out/evcxr_jupyter-$triple"
}

for_linux_x86_64() { # uv and evcxr_jupyter both publish a Linux x86_64 build
  triple=x86_64-unknown-linux-gnu
  fetch "https://github.com/astral-sh/uv/releases/download/$UV_VERSION/uv-$triple.tar.gz" "$UV_SHA256_linux_x86_64" "$work/uv.tgz"
  tar -xzf "$work/uv.tgz" -C "$work" "uv-$triple/uv"
  cp "$work/uv-$triple/uv" "$out/uv-$triple"
  fetch "https://github.com/evcxr/evcxr/releases/download/v$EVCXR_VERSION/evcxr_jupyter-v$EVCXR_VERSION-$triple.tar.gz" "$EVCXR_SHA256_linux_x86_64" "$work/evcxr.tgz"
  tar -xzf "$work/evcxr.tgz" -C "$work"
  cp "$work/evcxr_jupyter-v$EVCXR_VERSION-$triple/evcxr_jupyter" "$out/evcxr_jupyter-$triple"
  chmod +x "$out/uv-$triple" "$out/evcxr_jupyter-$triple"
}

target=${1:-$(rustc -vV | sed -n 's/^host: //p')}
case $target in
  aarch64-apple-darwin) for_arch aarch64 ;;
  x86_64-apple-darwin) for_arch x86_64 ;;
  x86_64-unknown-linux-gnu) for_linux_x86_64 ;;
  universal-apple-darwin)
    for_arch aarch64
    for_arch x86_64
    for tool in uv evcxr_jupyter; do
      lipo -create -output "$out/$tool-universal-apple-darwin" "$out/$tool-aarch64-apple-darwin" "$out/$tool-x86_64-apple-darwin"
    done
    ;;
  *) echo "unsupported target: $target" >&2; exit 1 ;;
esac
ls -l "$out"
