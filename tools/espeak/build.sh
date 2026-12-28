#!/usr/bin/env bash
# Builds eSpeak NG for the browser: ./src/speech/espeak/ (the WebAssembly
# module) and ./public/espeak-ng-data/ (its data, one file per language so that
# each is fetched only when a text needs it). Both are committed; run this only
# to move to another eSpeak NG release.
#
# Needs emscripten, cmake and a native espeak-ng of the same release, whose
# compiled data is copied (brew install emscripten cmake espeak-ng).

set -euo pipefail

VERSION="1.52.0"
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

DATA="$(espeak-ng --version | sed -n 's/.*Data at: //p')"
espeak-ng --version | grep -q "$VERSION" || {
	echo "The native espeak-ng is not $VERSION; its data would not match." >&2
	exit 1
}

curl -sL "https://github.com/espeak-ng/espeak-ng/archive/refs/tags/$VERSION.tar.gz" |
	tar xz -C "$WORK"
SRC="$WORK/espeak-ng-$VERSION"

# Emscripten's wchar.h declares the functions this header renames; reading it
# first keeps the two apart.
perl -0pi -e 's/#include_next <wctype.h>\n#endif/#include_next <wctype.h>\n#include <wchar.h>\n#endif/' \
	"$SRC/src/include/compat/wctype.h"

emcmake cmake -S "$SRC" -B "$SRC/build" -DCMAKE_BUILD_TYPE=MinSizeRel \
	-DUSE_ASYNC=OFF -DUSE_MBROLA=OFF -DUSE_LIBSONIC=OFF -DUSE_LIBPCAUDIO=OFF \
	-DUSE_KLATT=OFF -DUSE_SPEECHPLAYER=OFF -DBUILD_SHARED_LIBS=OFF
cmake --build "$SRC/build" --target espeak-ng -j8

OUT="$ROOT/src/speech/espeak"
mkdir -p "$OUT"
emcc -Oz -I "$SRC/src/include" "$ROOT/tools/espeak/reader.c" \
	"$SRC/build/src/libespeak-ng/libespeak-ng.a" \
	"$SRC/build/src/ucd-tools/libucd.a" \
	-o "$OUT/espeak-ng.mjs" \
	-sMODULARIZE -sEXPORT_ES6 -sENVIRONMENT=web,worker,node \
	-sALLOW_MEMORY_GROWTH -sINITIAL_MEMORY=16MB \
	-sEXPORTED_RUNTIME_METHODS=FS,ccall,UTF8ToString \
	-sEXPORTED_FUNCTIONS=_free,_malloc

# The module asks for Node's own modules only when it runs in Node; written
# so that the app's bundler does not look for them.
perl -pi -e 's/import\("node:module"\)/import(\/* \@vite-ignore *\/ "node:" + "module")/' \
	"$OUT/espeak-ng.mjs"

PUBLIC="$ROOT/public/espeak-ng-data"
rm -rf "$PUBLIC"
mkdir -p "$PUBLIC"
cp "$DATA"/phondata "$DATA"/phonindex "$DATA"/phontab "$DATA"/intonations "$PUBLIC/"
cp "$DATA"/*_dict "$PUBLIC/"
# The English dictionary is compiled anew, with the words of its phrases set
# apart and the names it lacks.
cp -R "$DATA" "$WORK/espeak-ng-data"
node "$ROOT/tools/espeak/apart.mjs" "$SRC/dictsource/en_list"
node "$ROOT/tools/espeak/names.mjs" "$SRC/dictsource/en_extra"
(cd "$SRC/dictsource" && espeak-ng --path="$WORK" --compile=en)
cp "$WORK/espeak-ng-data/en_dict" "$PUBLIC/"
# The language definitions are many small text files; one file holds them all.
node -e '
const fs = require("node:fs")
const path = require("node:path")
const [data, out] = process.argv.slice(1)
const files = {}
const walk = (dir) => {
  for (const name of fs.readdirSync(path.join(data, dir)).sort()) {
    const file = `${dir}/${name}`
    if (fs.statSync(path.join(data, file)).isDirectory()) walk(file)
    else files[file] = fs.readFileSync(path.join(data, file), "utf8")
  }
}
walk("lang")
fs.writeFileSync(out, JSON.stringify(files))
' "$DATA" "$PUBLIC/lang.json"
