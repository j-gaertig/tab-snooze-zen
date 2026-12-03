#!/usr/bin/env bash
# Starts Zen with a throwaway test profile and Marionette (port 2829).
# The profile is created on first use, with fx-autoconfig copied from the
# directory in $FX_AUTOCONFIG_UTILS (default: the default Zen profile's chrome/utils).
# Usage: run-test-zen.sh [--visible]
set -euo pipefail
here="$(cd "$(dirname "$0")/.." && pwd)"
profile="${ZTS_PROFILE:-/tmp/zts-profile}"
headless="--headless"
[[ "${1:-}" == "--visible" ]] && headless=""

if [[ ! -f "$profile/chrome/utils/boot.sys.mjs" ]]; then
  utils="${FX_AUTOCONFIG_UTILS:-}"
  if [[ -z "$utils" ]]; then
    root="$HOME/.config/zen"
    rel="$(awk -F= '/^Default=/{print $2; exit}' "$root/installs.ini")"
    utils="$root/$rel/chrome/utils"
  fi
  mkdir -p "$profile/chrome"
  cp -R "$utils" "$profile/chrome/utils"
  cat > "$profile/user.js" <<'EOF'
user_pref("zen.welcome-screen.seen", true);
user_pref("browser.shell.checkDefaultBrowser", false);
user_pref("browser.aboutwelcome.enabled", false);
user_pref("marionette.port", 2829);
user_pref("intl.locale.requested", "de,en-US");
user_pref("app.update.enabled", false);
EOF
fi

"$here/install.sh" --profile "$profile" --no-verify --quiet
MOZ_REMOTE_ALLOW_SYSTEM_ACCESS=1 exec zen-browser $headless -profile "$profile" -no-remote --marionette --window-size 1400,900
