#!/usr/bin/env bash
# Fails (and deletes the offending files) when the Gemini key appears in anything about to be uploaded.
# Prints file names only, never the key. Usage: scan-artifacts.sh <dir>...
set -uo pipefail

key="${GEMINI_API_KEY:-}"
if [ -z "$key" ]; then echo "no GEMINI_API_KEY in this run; nothing to scan for"; exit 0; fi
leaks=0
for dir in "$@"; do
  [ -d "$dir" ] || continue
  while IFS= read -r file; do
    echo "::error::provider key found in artifact file: $file (file removed)"
    rm -f -- "$file"
    leaks=$((leaks + 1))
  done < <(grep -rlF -- "$key" "$dir" 2>/dev/null || true)
done
# Trace and report archives are zips: scan their unpacked text as well.
for dir in "$@"; do
  while IFS= read -r archive; do
    if unzip -p "$archive" 2>/dev/null | grep -qF -- "$key"; then
      echo "::error::provider key found inside archive: $archive (file removed)"
      rm -f -- "$archive"
      leaks=$((leaks + 1))
    fi
  done < <(find "$dir" -type f \( -name '*.zip' -o -name '*.trace' \) 2>/dev/null)
done
if [ "$leaks" -gt 0 ]; then exit 1; fi
echo "artifact scan clean"
