#!/usr/bin/env bash
# The script for android-emulator-runner: the built test app on the runner's emulator, against the server on the same
# runner. Installs nothing. Needs DENO and PG_BIN, Docker, `npm ci` in launch/, and the app built with
#   gradle -p apps/android assembleDebug -Papi=http://127.0.0.1:54621/functions/v1/ocade-app/
set -euo pipefail
: "${DENO:?path to deno}" "${PG_BIN:?folder with initdb and postgres}"
cd "$(dirname "$0")/../.."
ADB=${ADB:-adb}
export ADB
export OUT=${OUT:-$PWD/apps/android/out} # pictures and logs
mkdir -p "$OUT"
# The test skips itself when there is no phone. Here that must be a failure.
timeout 300 "$ADB" wait-for-device
timeout 600 bash -c 'until [ "$("$ADB" shell getprop sys.boot_completed | tr -d "\r")" = 1 ]; do sleep 1; done'
failed=0
node --test apps/android/emulator.test.mjs || { failed=1; "$ADB" logcat -b crash,main -d -s OcadeService AndroidRuntime:E | tail -n 40; "$ADB" shell dumpsys accessibility | grep -E "(Bound|Enabled|Binding|Crashed) services" || true; }
"$ADB" logcat -d > "$OUT/logcat.txt" || true
exit $failed
