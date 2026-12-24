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
# Newer versions say so before Android's own services answer.
timeout 300 bash -c 'until "$ADB" shell service check settings | grep -q ": found" && "$ADB" shell settings get secure accessibility_enabled; do sleep 1; done'
"$ADB" logcat -G 16M || true # the whole run, not only its end
failed=0
for suite in ${SUITES:-emulator more}; do
  node --test --test-reporter=spec "apps/android/$suite.test.mjs" 2>&1 | tee "$OUT/$suite.txt" || { failed=1; "$ADB" logcat -b crash,main -d -s OcadeService AndroidRuntime:E | tail -n 40; "$ADB" shell dumpsys accessibility | grep -E "(Bound|Enabled|Binding|Crashed) services" || true; }
done
"$ADB" logcat -d > "$OUT/logcat.txt" || true
exit $failed
