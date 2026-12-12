#!/usr/bin/env bash
# Copies the files into the test profile and swaps the stylesheet in the running test Zen.
set -euo pipefail
here="$(cd "$(dirname "$0")/.." && pwd)"
"$here/tools/run-test-zen.sh" --install-only
python3 "$here/tools/mn.py" js '
const wu = window.windowUtils;
const css = window.gZenTabSnooze.store.resourceURL + "zen-tab-snooze.css";
for (const uri of window.__ztsSheets ?? [Services.io.newURI(css)]) {
  try { wu.removeSheet(uri, wu.AUTHOR_SHEET); } catch {}
}
const uri = Services.io.newURI(css + "?" + Date.now());
wu.loadSheet(uri, wu.AUTHOR_SHEET);
window.__ztsSheets = [uri];
return "reloaded";'
