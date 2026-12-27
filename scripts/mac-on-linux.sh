#!/usr/bin/env bash
# Builds the Mac app on a Linux machine, for when no Mac is available.
#   scripts/mac-on-linux.sh arm64    Apple silicon
#   scripts/mac-on-linux.sh x64      Intel
# The result carries an ad-hoc signature: enough for macOS to run it, but not a developer certificate.
set -euo pipefail
cd "$(dirname "$0")/.."
arch="${1:?arm64 or x64}"
root="$PWD"; work="$(mktemp -d)"; trap 'rm -rf "$work"' EXIT

node scripts/fetch-engine.mjs "darwin-$arch"

# The speech module for Mac. npm only installs the one for this computer, so fetch it and check it against the lock file.
name="sherpa-onnx-darwin-$arch"
read -r url sum < <(node -p "const p=require('./package-lock.json').packages['node_modules/$name']; p.resolved+' '+p.integrity")
curl -fsSL "$url" -o "$work/speech.tgz"
[ "sha512-$(openssl dgst -sha512 -binary "$work/speech.tgz" | base64 -w0)" = "$sum" ] || { echo "The speech module does not match the lock file." >&2; exit 1; }
trap 'rm -rf "$work"; [ -d "$root/node_modules/.sherpa-onnx-linux" ] && mv "$root/node_modules/.sherpa-onnx-linux" "$root/node_modules/sherpa-onnx-linux-x64"' EXIT
[ -d node_modules/sherpa-onnx-linux-x64 ] && mv node_modules/sherpa-onnx-linux-x64 node_modules/.sherpa-onnx-linux # not needed inside a Mac app
rm -rf node_modules/sherpa-onnx-darwin-*; mkdir -p "node_modules/$name"
tar -xzf "$work/speech.tgz" -C "node_modules/$name" --strip-components=1

# Signing tool, pinned.
curl -fsSL "https://github.com/indygreg/apple-platform-rs/releases/download/apple-codesign%2F0.29.0/apple-codesign-0.29.0-x86_64-unknown-linux-musl.tar.gz" -o "$work/sign.tgz"
echo "dbe85cedd8ee4217b64e9a0e4c2aef92ab8bcaaa41f20bde99781ff02e600002  $work/sign.tgz" | sha256sum -c --quiet
tar -xzf "$work/sign.tgz" -C "$work"; sign="$(find "$work" -name rcodesign -type f)"

npx electron-builder --mac dir "--$arch" -c.npmRebuild=false --publish never
app="$(find dist -maxdepth 2 -name Vespereel.app -path "*mac*" | { [ "$arch" = arm64 ] && grep arm64 || grep -v arm64; })"

# Programs inside Resources are signed first, then the app around them.
find "$app/Contents/Resources" -type f \( -path '*/engine/*' -o -name '*.node' -o -name '*.dylib' \) -print0 | while IFS= read -r -d '' f; do "$sign" sign "$f" >/dev/null 2>&1; done
"$sign" sign "$app" 2>&1 | tail -1

version="$(node -p "require('./package.json').version")"; out="$root/dist/Vespereel-$version-mac-$arch.zip"; rm -f "$out"
(cd "$(dirname "$app")" && zip -qry -9 "$out" Vespereel.app)
rm -rf "node_modules/$name"
echo "Made $out"
