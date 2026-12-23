#!/usr/bin/env bash
# The script for android-emulator-runner: the built test app on the runner's emulator, against the server on the same
# runner. Installs nothing. Needs DENO, COMPANION_PYTHON and PG_BIN, Docker, `npm ci` in launch/, and the app built with
#   gradle -p apps/android assembleDebug -Papi=http://127.0.0.1:54621/functions/v1/ocade-app/
set -euo pipefail
: "${DENO:?path to deno}" "${COMPANION_PYTHON:?a Python that can run the Companion}" "${PG_BIN:?folder with initdb and postgres}"
cd "$(dirname "$0")/../.."
ADB=${ADB:-adb}
export ADB
# The test skips itself when there is no phone. Here that must be a failure.
timeout 300 "$ADB" wait-for-device
timeout 600 bash -c 'until [ "$("$ADB" shell getprop sys.boot_completed | tr -d "\r")" = 1 ]; do sleep 1; done'
failed=0
node --test apps/android/emulator.test.mjs || { failed=1; "$ADB" logcat -b crash,main -d -s OcadeService AndroidRuntime:E | tail -n 40; "$ADB" shell dumpsys accessibility | grep -E "(Bound|Enabled|Binding|Crashed) services" || true; }
# The website's cable page against the same phone. ADB takes one computer at a time, so its server lets go first.
if [ -d launch/dist ]; then
  "$ADB" kill-server
  (cd launch && ADB_TCP=127.0.0.1:5555 npx playwright test app/usb.spec.js --project=chromium-desktop --reporter=list) || failed=1
fi
exit $failed
