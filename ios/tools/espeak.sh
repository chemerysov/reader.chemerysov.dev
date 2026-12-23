#!/usr/bin/env bash
# Builds eSpeak NG, which turns text into phonemes, for the iPhone, the
# simulator and the Mac (where the package's tests run), into
# ./Core/Vendor/espeak-ng.xcframework. The release is the one the web app's
# build has (../tools/espeak/build.sh), and the app reads the same data,
# ../public/espeak-ng-data/. Run it once, and again only to move to another
# release.
#
# Needs Xcode and cmake.

set -euo pipefail

VERSION="1.52.0"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
export DEVELOPER_DIR="${DEVELOPER_DIR:-/Applications/Xcode.app/Contents/Developer}"

curl -sL "https://github.com/espeak-ng/espeak-ng/archive/refs/tags/$VERSION.tar.gz" |
	tar xz -C "$WORK"
SRC="$WORK/espeak-ng-$VERSION"

HEADERS="$WORK/headers"
mkdir -p "$HEADERS/espeak-ng"
cp "$SRC/src/include/espeak-ng/speak_lib.h" "$HEADERS/espeak-ng/"
cat >"$HEADERS/module.modulemap" <<'MAP'
module CEspeakNG {
    header "espeak-ng/speak_lib.h"
    export *
}
MAP

# One static library for a platform: eSpeak NG with the Unicode tables it uses.
build() {
	local name="$1"
	shift
	# Without the bundle setting, CMake refuses to configure the command-line
	# tool for iOS, which is not built here. Apple's byte-order functions are
	# in <sys/endian.h>; on iOS <endian.h> is an older header without them.
	# The path to the data may be long: an app's folders are, in the
	# simulator above all, and eSpeak NG allows 160 characters unless told.
	cmake -Wno-author -S "$SRC" -B "$WORK/$name" -DCMAKE_BUILD_TYPE=MinSizeRel \
		-DCMAKE_OSX_ARCHITECTURES=arm64 -DCMAKE_MACOSX_BUNDLE=OFF \
		-DCMAKE_C_FLAGS="-DHAVE_SYS_ENDIAN_H -DN_PATH_HOME=1024" "$@" \
		-DUSE_ASYNC=OFF -DUSE_MBROLA=OFF -DUSE_LIBSONIC=OFF -DUSE_LIBPCAUDIO=OFF \
		-DUSE_KLATT=OFF -DUSE_SPEECHPLAYER=OFF -DBUILD_SHARED_LIBS=OFF >/dev/null
	cmake --build "$WORK/$name" --target espeak-ng -j8 >/dev/null
	libtool -static -o "$WORK/$name/libespeak.a" \
		"$WORK/$name/src/libespeak-ng/libespeak-ng.a" \
		"$WORK/$name/src/ucd-tools/libucd.a"
}

build ios -DCMAKE_SYSTEM_NAME=iOS -DCMAKE_OSX_SYSROOT=iphoneos \
	-DCMAKE_OSX_DEPLOYMENT_TARGET=26.0
build simulator -DCMAKE_SYSTEM_NAME=iOS -DCMAKE_OSX_SYSROOT=iphonesimulator \
	-DCMAKE_OSX_DEPLOYMENT_TARGET=26.0
build mac -DCMAKE_OSX_DEPLOYMENT_TARGET=15.0

OUT="$ROOT/Core/Vendor/espeak-ng.xcframework"
rm -rf "$OUT"
mkdir -p "$ROOT/Core/Vendor"
xcodebuild -create-xcframework \
	-library "$WORK/ios/libespeak.a" -headers "$HEADERS" \
	-library "$WORK/simulator/libespeak.a" -headers "$HEADERS" \
	-library "$WORK/mac/libespeak.a" -headers "$HEADERS" \
	-output "$OUT" >/dev/null
cp "$SRC/COPYING" "$ROOT/Core/Vendor/espeak-ng.COPYING"
