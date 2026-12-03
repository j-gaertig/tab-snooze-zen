#!/usr/bin/env bash
# Installs Zen Tab Snooze into a Zen profile that has fx-autoconfig set up.
#
#   ./install.sh                     install into Zen's default profile
#   ./install.sh --profile <dir>     install into a specific profile folder
#   ./install.sh --uninstall         remove it again (snoozed tabs file is kept)
#
# Without a checkout next to it (e.g. piped from curl) it downloads the
# files from GitHub first:
#   curl -fsSL https://raw.githubusercontent.com/j-gaertig/tab-snooze-zen/main/install.sh | bash
#
# Quit Zen first; the new script is picked up on the next start.
set -euo pipefail

repo="${ZTS_REPO:-j-gaertig/tab-snooze-zen}"
branch="${ZTS_BRANCH:-main}"
# Piped from curl there is no script file, so fall back to the current folder.
if ! here="$(cd "$(dirname "${BASH_SOURCE[0]:-$0}")" 2>/dev/null && pwd)"; then
  here="$(pwd)"
fi
profile=""
uninstall=0
quiet=0

while [[ $# -gt 0 ]]; do
  case "$1" in
    --profile) profile="$2"; shift 2 ;;
    --uninstall) uninstall=1; shift ;;
    --quiet) quiet=1; shift ;;
    *) echo "Unknown option: $1" >&2; exit 2 ;;
  esac
done

say() { [[ $quiet == 1 ]] || echo "$@"; }

find_zen_root() {
  for dir in "$HOME/.config/zen" "$HOME/.zen" "$HOME/.var/app/app.zen_browser.zen/.zen" \
             "$HOME/Library/Application Support/zen"; do
    [[ -f "$dir/profiles.ini" ]] && { echo "$dir"; return; }
  done
}

# Prints "<IsRelative> <Path>" of the profile Zen starts with: the locked
# default from installs.ini, else the Default=1 profile in profiles.ini.
# Values keep everything after the first "=", so paths may contain "=".
default_profile() {
  local root="$1"
  local locked=""
  if [[ -f "$root/installs.ini" ]]; then
    locked="$(awk 'index($0, "Default=") == 1 { print substr($0, 9); exit }' "$root/installs.ini")"
  fi
  if [[ -n "$locked" ]]; then
    echo "1 $locked"
    return
  fi
  awk '
    function flush() { if (isdef && path != "") { print rel " " path; found = 1; exit } }
    /^\[/ { flush(); path = ""; rel = 1; isdef = 0; next }
    index($0, "Path=") == 1 { path = substr($0, 6) }
    index($0, "IsRelative=") == 1 { rel = substr($0, 12) }
    $0 == "Default=1" { isdef = 1 }
    END { if (!found) flush() }
  ' "$root/profiles.ini"
}

if [[ -z "$profile" ]]; then
  root="$(find_zen_root)"
  [[ -n "$root" ]] || { echo "Could not find Zen's profiles.ini. Use --profile <dir>." >&2; exit 1; }
  found="$(default_profile "$root")"
  [[ -n "$found" ]] || { echo "Could not work out the default profile. Use --profile <dir>." >&2; exit 1; }
  rel="${found%% *}"
  path="${found#* }"
  if [[ "$rel" == "0" || "$path" == /* ]]; then
    profile="$path"
  else
    profile="$root/$path"
  fi
fi

[[ -d "$profile" ]] || { echo "Profile folder not found: $profile" >&2; exit 1; }
chrome="$profile/chrome"

clear_startup_cache() {
  local name; name="$(basename "$profile")"
  rm -rf "$profile/startupCache" "$HOME/.cache/zen/$name/startupCache" 2>/dev/null || true
}

if [[ $uninstall == 1 ]]; then
  rm -f "$chrome/JS/zen-tab-snooze.uc.mjs"
  rm -rf "$chrome/resources/zen-tab-snooze"
  clear_startup_cache
  say "Removed Zen Tab Snooze from $profile"
  say "Your snoozed tabs are still in $profile/zen-tab-snooze.json."
  exit 0
fi

if [[ ! -f "$chrome/utils/boot.sys.mjs" ]]; then
  cat >&2 <<EOF
fx-autoconfig is not set up in this profile ($chrome/utils/boot.sys.mjs is missing).
Zen Tab Snooze is a chrome script and needs it (or Sine, which ships it):
  https://github.com/MrOtherGuy/fx-autoconfig
EOF
  exit 1
fi

if [[ ! -f "$here/src/JS/zen-tab-snooze.uc.mjs" ]]; then
  say "Downloading Zen Tab Snooze from github.com/$repo"
  tmp="$(mktemp -d)"
  trap 'rm -rf "$tmp"' EXIT
  curl -fsSL "https://github.com/$repo/archive/refs/heads/$branch.tar.gz" | tar -xz -C "$tmp" --strip-components=1
  here="$tmp"
fi

mkdir -p "$chrome/JS" "$chrome/resources"
cp "$here/src/JS/zen-tab-snooze.uc.mjs" "$chrome/JS/"
rm -rf "$chrome/resources/zen-tab-snooze"
cp -R "$here/src/resources/zen-tab-snooze" "$chrome/resources/"
clear_startup_cache

say "Installed Zen Tab Snooze into $profile"
say "Restart Zen to load it."
