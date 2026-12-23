#!/usr/bin/env bash
# Builds ONNX Runtime, which runs the models, from its source for the iPhone,
# the simulator and the Mac (where the package's tests run), into
# ./Vendor/onnxruntime.xcframework. Microsoft's own builds for Apple platforms
# went offline in November 2026. Takes about half an hour; run it once, and
# again only to move to another release.
#
# Needs Xcode, cmake and python3.

set -euo pipefail

VERSION="1.32.0"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
# Its source and what is built from it, some gigabytes, stay out of the
# folders the web app's tools look through.
WORK="$ROOT/../node_modules/.cache/reader-ios/onnxruntime"
export DEVELOPER_DIR="${DEVELOPER_DIR:-/Applications/Xcode.app/Contents/Developer}"
# CMake 4 refuses projects that ask for a CMake older than 3.5, as some of
# ONNX Runtime's dependencies still do.
export CMAKE_POLICY_VERSION_MINIMUM=3.5

if [ ! -d "$WORK/.git" ]; then
	mkdir -p "$(dirname "$WORK")"
	git clone --depth 1 --branch "v$VERSION" \
		https://github.com/microsoft/onnxruntime "$WORK"
fi
git -C "$WORK" describe --tags --exact-match | grep -qx "v$VERSION" || {
	echo "$WORK is not ONNX Runtime $VERSION; delete it and run again." >&2
	exit 1
}

python3 "$WORK/tools/ci_build/github/apple/build_apple_framework.py" \
	--config Release \
	--build_dir "$WORK/build/apple" \
	"$ROOT/tools/onnxruntime.json"

rm -rf "$ROOT/Core/Vendor/onnxruntime.xcframework"
mkdir -p "$ROOT/Core/Vendor"
cp -R "$WORK/build/apple/framework_out/onnxruntime.xcframework" "$ROOT/Core/Vendor/"
cp "$WORK/LICENSE" "$ROOT/Core/Vendor/onnxruntime.LICENSE"
# The licences of what ONNX Runtime is built with, which is in the framework.
cp "$WORK/ThirdPartyNotices.txt" "$ROOT/Core/Vendor/onnxruntime.NOTICES"
