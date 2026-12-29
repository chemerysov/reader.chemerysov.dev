#!/usr/bin/env bash
# Writes ./App/Resources/licenses.txt, which the app shows: the licence of
# Reader and of everything built into the app. Run it after ./tools/espeak.sh,
# ./tools/onnxruntime.sh and `pnpm install`, and again when a package is
# added or moves to another release (`swift package resolve` in ./Core/
# fetches the Swift ones).

set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
WEB="$ROOT/../licenses"
PACKAGES="$ROOT/Core/.build/checkouts"
NODE="$ROOT/../node_modules"
OUT="$ROOT/App/Resources/licenses.txt"

part() {
	printf '\n\n%s\n%s\n\n' "$1" "$(printf '%s' "$1" | sed 's/./=/g')"
}

{
	echo "Reader is free software under the GNU General Public License, version 3"
	echo "or later. Its source code: https://github.com/chemerysov/reader.chemerysov.dev"
	part "eSpeak NG"
	# The note is the web app's, which says how its own copy was built.
	perl -0pe 's/compiled to WebAssembly by\s+tools\/espeak\/build\.sh/built by ios\/tools\/espeak.sh/' \
		"$WEB/espeak-ng/1-eSpeak-NG.txt"
	echo
	cat "$WEB/espeak-ng/COPYING.APACHE"
	echo
	cat "$WEB/espeak-ng/COPYING.UCD"
	part "ONNX Runtime"
	cat "$ROOT/Core/Vendor/onnxruntime.LICENSE"
	part "Swift Markdown"
	cat "$PACKAGES/swift-markdown/LICENSE.txt"
	echo
	cat "$PACKAGES/swift-markdown/NOTICE.txt"
	part "swift-cmark"
	cat "$PACKAGES/swift-cmark/COPYING"
	part "franc"
	cat "$WEB/franc/LICENSE"
	# What the web app's importers are built with (./tools/export.mjs).
	part "htmlparser2"
	cat "$NODE/htmlparser2/LICENSE"
	part "entities"
	cat "$(dirname "$(realpath "$NODE/htmlparser2")")/entities/LICENSE"
	part "fflate"
	cat "$NODE/fflate/LICENSE"
	# What the reading of a website is built with, the web app's own.
	beside() { dirname "$(realpath "$NODE/$1")"; }
	for package in \
		"React:$NODE/react" \
		"React DOM:$NODE/react-dom" \
		"Scheduler:$(beside react-dom)/scheduler" \
		"Base UI:$NODE/@base-ui/react" \
		"Base UI utilities:$(beside @base-ui/react)/utils" \
		"Floating UI:$(beside @base-ui/react)/../@floating-ui/utils" \
		"Lucide:$NODE/lucide-react" \
		"cn:$NODE/cn" \
		"clsx:$(beside class-variance-authority)/clsx" \
		"Class Variance Authority:$NODE/class-variance-authority"; do
		part "${package%%:*}"
		cat "${package#*:}"/[Ll][Ii][Cc][Ee][Nn][SsCc][Ee]*
	done
	part "Code adapted from other projects"
	cat "$WEB/adapted/1-adapted.txt"
	echo
	cat "$WEB/adapted/2-Supertonic-LICENSE"
	part "What ONNX Runtime is built with"
	cat "$ROOT/Core/Vendor/onnxruntime.NOTICES"
	part "GNU General Public License, version 3"
	cat "$ROOT/../LICENSE"
} >"$OUT"
