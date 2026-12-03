#!/usr/bin/env bash
# Installs Zen Tab Snooze from a local checkout or extracted release archive
# into a Zen profile that has fx-autoconfig set up.
#
#   ./install.sh                     install into Zen's default profile
#   ./install.sh --profile <dir>     install into a specific profile folder
#   ./install.sh --uninstall         remove it again (snoozed tabs file is kept)
#   ./install.sh --no-verify         skip SHA256SUMS verification (development only)
#
# Inspect src/ and install.sh before running. Quit Zen first; the new script is
# picked up on the next start.
set -euo pipefail

script="${BASH_SOURCE[0]:-}"
if [[ -z "$script" || ! -f "$script" || -L "$script" ]]; then
  echo "Run install.sh from a local checkout or extracted release archive (do not pipe it to bash)." >&2
  exit 1
fi
here="$(cd -P -- "$(dirname -- "$script")" && pwd -P)"

readonly FILES=(
  "JS/zen-tab-snooze.uc.mjs"
  "resources/zen-tab-snooze/TabSnooze.sys.mjs"
  "resources/zen-tab-snooze/calendar.svg"
  "resources/zen-tab-snooze/locales/de/zen-tab-snooze.ftl"
  "resources/zen-tab-snooze/locales/en-US/zen-tab-snooze.ftl"
  "resources/zen-tab-snooze/snooze-sprite.svg"
  "resources/zen-tab-snooze/zen-tab-snooze.css"
)

profile=""
uninstall=0
verify=1
quiet=0

usage() {
  cat <<'EOF'
Usage: ./install.sh [options]

Options:
  --profile <dir>   Install into a specific Zen profile folder
  --uninstall       Remove Zen Tab Snooze (keeps zen-tab-snooze.json)
  --no-verify       Skip SHA256SUMS verification (for local development)
  --quiet           Suppress informational output
  -h, --help        Show this help
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --profile)
      if [[ $# -lt 2 || -z "$2" ]]; then
        echo "--profile requires a directory path" >&2
        exit 2
      fi
      profile="$2"
      shift 2
      ;;
    --uninstall) uninstall=1; shift ;;
    --no-verify) verify=0; shift ;;
    --quiet) quiet=1; shift ;;
    -h|--help) usage; exit 0 ;;
    *) echo "Unknown option: $1" >&2; exit 2 ;;
  esac
done

say() { [[ $quiet == 1 ]] || echo "$@"; }

refuse_symlink() {
  if [[ -L "$1" ]]; then
    echo "Refusing to follow symlink: $1" >&2
    exit 1
  fi
}

check_no_symlinks_under() {
  local base="$1"
  local rel="$2"
  local cur="$base"
  local part
  local -a parts
  IFS='/' read -ra parts <<< "$rel"
  for part in "${parts[@]}"; do
    [[ -z "$part" ]] && continue
    cur="$cur/$part"
    refuse_symlink "$cur"
  done
}

sha256_of() {
  if command -v sha256sum >/dev/null 2>&1; then
    sha256sum -- "$1" | awk '{ print $1 }'
  elif command -v shasum >/dev/null 2>&1; then
    shasum -a 256 -- "$1" | awk '{ print $1 }'
  else
    echo "Neither sha256sum nor shasum found; cannot verify checksums." >&2
    exit 1
  fi
}

verify_checksums() {
  local sums="$here/SHA256SUMS"
  if [[ -L "$sums" || ! -f "$sums" ]]; then
    echo "Missing or invalid checksum file: $sums" >&2
    exit 1
  fi
  local rel expected actual
  for rel in "${FILES[@]}"; do
    expected="$(awk -v target="src/$rel" '
      {
        hash = substr($0, 1, 64)
        sep = substr($0, 65, 2)
        file = substr($0, 67)
        if (length(hash) == 64 && hash ~ /^[0-9a-fA-F]+$/ && sep == "  " && file == target) {
          print tolower(hash)
          count++
        }
      }
      END { if (count != 1) exit 1 }
    ' "$sums")" || {
      echo "Checksum entry missing or duplicated for src/$rel in SHA256SUMS" >&2
      exit 1
    }
    actual="$(sha256_of "$here/src/$rel")"
    if [[ "$actual" != "$expected" ]]; then
      echo "Checksum mismatch for src/$rel" >&2
      echo "  expected: $expected" >&2
      echo "  actual:   $actual" >&2
      exit 1
    fi
  done
}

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

refuse_symlink "$profile"
[[ -d "$profile" ]] || { echo "Profile folder not found: $profile" >&2; exit 1; }
chrome="$profile/chrome"
refuse_symlink "$chrome"

clear_startup_cache() {
  local name dir
  name="$(basename -- "$profile")"
  for dir in "$profile/startupCache" "$HOME/.cache/zen/$name/startupCache"; do
    if [[ -d "$dir" && ! -L "$dir" ]]; then
      rm -rf -- "$dir" 2>/dev/null || true
    fi
  done
}

if [[ $uninstall == 1 ]]; then
  refuse_symlink "$chrome/JS"
  refuse_symlink "$chrome/resources"
  refuse_symlink "$chrome/JS/zen-tab-snooze.uc.mjs"
  refuse_symlink "$chrome/resources/zen-tab-snooze"
  rm -f -- "$chrome/JS/zen-tab-snooze.uc.mjs"
  if [[ -d "$chrome/resources/zen-tab-snooze" ]]; then
    rm -rf -- "$chrome/resources/zen-tab-snooze"
  fi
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

refuse_symlink "$here/src"
for rel in "${FILES[@]}"; do
  check_no_symlinks_under "$here/src" "$rel"
  if [[ ! -f "$here/src/$rel" ]]; then
    echo "Missing source file: $here/src/$rel" >&2
    exit 1
  fi
done

if [[ $verify == 1 ]]; then
  verify_checksums
fi

refuse_symlink "$chrome/JS"
refuse_symlink "$chrome/resources"
refuse_symlink "$chrome/resources/zen-tab-snooze"
for rel in "${FILES[@]}"; do
  check_no_symlinks_under "$chrome" "$rel"
done

install -d -m 0755 -- "$chrome/JS" "$chrome/resources"
if [[ -e "$chrome/resources/zen-tab-snooze" ]]; then
  [[ -d "$chrome/resources/zen-tab-snooze" ]] || {
    echo "Expected directory at $chrome/resources/zen-tab-snooze" >&2
    exit 1
  }
  rm -rf -- "$chrome/resources/zen-tab-snooze"
fi

for rel in "${FILES[@]}"; do
  dest="$chrome/$rel"
  install -d -m 0755 -- "$(dirname -- "$dest")"
  install -m 0644 -- "$here/src/$rel" "$dest"
done

clear_startup_cache

say "Installed Zen Tab Snooze into $profile"
say "Restart Zen to load it."
