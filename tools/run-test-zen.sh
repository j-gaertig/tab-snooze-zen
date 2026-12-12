#!/usr/bin/env bash
# Starts Zen with a throwaway test profile and Marionette (port 2829).
# Copy only the loader, never the user's mods, settings or browsing data.
# Usage: run-test-zen.sh [--visible | --install-only]
set -euo pipefail
here="$(cd "$(dirname "$0")/.." && pwd)"
profile="${ZTS_PROFILE:-/tmp/zts-profile}"
headless="--headless"
[[ "${1:-}" == "--visible" ]] && headless=""

if [[ ! -f "$profile/.zts-test" ]]; then
  if [[ -e "$profile" || -L "$profile" ]]; then
    echo "Choose a new ZTS_PROFILE directory, not an existing profile." >&2
    exit 1
  fi
  utils="${FX_AUTOCONFIG_UTILS:-}"
  if [[ -z "$utils" ]]; then
    root="$HOME/.config/zen"
    path="$(awk '/^Default=/{print substr($0, 9); exit}' "$root/installs.ini")"
    [[ "$path" == /* ]] || path="$root/$path"
    utils="$path/chrome/utils"
  fi
  mkdir -p "$(dirname "$profile")"
  mkdir -m 700 "$profile"
  mkdir "$profile/chrome"
  cp -R "$utils" "$profile/chrome/utils"
  if [[ ! -f "$utils/boot.sys.mjs" && -f "$utils/../JS/sine.sys.mjs" ]]; then
    cp -R "$utils/../JS" "$profile/chrome/JS"
  fi
  cat > "$profile/user.js" <<'EOF'
user_pref("zen.tab-snooze.test-profile", true);
user_pref("zen.welcome-screen.seen", true);
user_pref("browser.shell.checkDefaultBrowser", false);
user_pref("browser.aboutwelcome.enabled", false);
user_pref("marionette.port", 2829);
user_pref("intl.locale.requested", "de,en-US");
user_pref("app.update.enabled", false);
user_pref("sine.engine.auto-update", false);
user_pref("sine.auto-updates", false);
user_pref("sine.allow-unsafe-js", true);
EOF
  touch "$profile/.zts-test"
fi

if [[ -f "$profile/chrome/JS/sine.sys.mjs" ]]; then
  mods="$profile/chrome/sine-mods"
  mkdir -p "$mods/zen-tab-snooze"
  cp -R "$here/src" "$here/theme.json" "$mods/zen-tab-snooze/"
  node -e 'const mod = require(process.argv[1]);
    console.log(JSON.stringify({[mod.id]: {...mod, enabled: true, style: {}, preferences: ""}}))' \
    "$here/theme.json" > "$mods/mods.json"
else
  "$here/install.sh" --profile "$profile" --no-verify --quiet
fi
[[ "${1:-}" != "--install-only" ]] || exit 0
MOZ_REMOTE_ALLOW_SYSTEM_ACCESS=1 exec zen-browser $headless -profile "$profile" -no-remote -purgecaches --marionette --window-size 1400,900
