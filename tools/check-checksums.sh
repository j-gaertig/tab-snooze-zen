#!/usr/bin/env bash
# Verifies that SHA256SUMS matches every file under src/ and install.sh's FILES list.
set -euo pipefail
here="$(cd "$(dirname "$0")/.." && pwd)"
cd "$here"

sha256_of() {
  if command -v sha256sum >/dev/null 2>&1; then
    sha256sum -- "$1" | awk '{ print $1 }'
  elif command -v shasum >/dev/null 2>&1; then
    shasum -a 256 -- "$1" | awk '{ print $1 }'
  else
    echo "Neither sha256sum nor shasum found." >&2
    exit 1
  fi
}

src_files=()
while IFS= read -r f; do
  src_files+=("$f")
done < <(LC_ALL=C find src -type f | LC_ALL=C sort)

expected="$(
  for f in "${src_files[@]}"; do
    printf '%s  %s\n' "$(sha256_of "$f")" "$f"
  done
)"

if [[ ! -f SHA256SUMS ]] || ! diff -u <(printf '%s\n' "$expected") SHA256SUMS; then
  echo "SHA256SUMS is out of date with src/. Regenerate it before committing." >&2
  exit 1
fi

install_files="$(
  awk '
    /^readonly FILES=\(/ { in_list = 1; next }
    in_list && /^\)/ { in_list = 0; next }
    in_list && /"[^"]+"/ {
      gsub(/^[[:space:]]*"|"[[:space:]]*$/, "")
      print "src/" $0
    }
  ' install.sh | LC_ALL=C sort
)"

if ! diff -u <(printf '%s\n' "${src_files[@]}") <(printf '%s\n' "$install_files"); then
  echo "install.sh FILES list does not match src/." >&2
  exit 1
fi
