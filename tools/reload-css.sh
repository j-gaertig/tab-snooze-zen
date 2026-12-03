#!/usr/bin/env bash
# Copies the files into the test profile and swaps the stylesheet in the running test Zen.
set -euo pipefail
here="$(cd "$(dirname "$0")/.." && pwd)"
"$here/install.sh" --profile "${ZTS_PROFILE:-/tmp/zts-profile}" --no-verify --quiet
python3 "$here/tools/mn.py" js '
const wu = window.windowUtils;
for (const uri of window.__ztsSheets ?? [Services.io.newURI("chrome://userchrome/content/zen-tab-snooze/zen-tab-snooze.css")]) {
  try { wu.removeSheet(uri, wu.AUTHOR_SHEET); } catch {}
}
const uri = Services.io.newURI("chrome://userchrome/content/zen-tab-snooze/zen-tab-snooze.css?" + Date.now());
wu.loadSheet(uri, wu.AUTHOR_SHEET);
window.__ztsSheets = [uri];
return "reloaded";'
