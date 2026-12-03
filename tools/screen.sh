#!/usr/bin/env bash
# Screenshot of the whole screen (COSMIC), moved to the given path.
set -euo pipefail
out="${1:-/tmp/zts-screen.png}"
saved="$(WAYLAND_DISPLAY="${WAYLAND_DISPLAY:-wayland-1}" timeout 15 cosmic-screenshot --interactive=false --modal=false --notify=false | tail -1)"
mv "$saved" "$out"
echo "$out"
