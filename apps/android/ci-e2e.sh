#!/usr/bin/env bash
# Runs inside the Android emulator job: installs the test build, turns the OCADE service on,
# hands it a CI device token, then waits for Gemini-planned phone steps to finish the task.
set -euo pipefail
APK=apps/android/app/build/outputs/apk/debug/app-debug.apk
adb wait-for-device
adb install -r "$APK"
adb shell settings put secure enabled_accessibility_services in.ocade.bubble/in.ocade.bubble.OcadeService
adb shell settings put secure accessibility_enabled 1
REPLY=$(python3 apps/android/ci_task.py create "Open the Settings app, then open the Display settings, then go back to the home screen and finish.")
TOKEN=$(python3 -c "import json,sys;print(json.loads(sys.argv[1])['token'])" "$REPLY")
TASK=$(python3 -c "import json,sys;print(json.loads(sys.argv[1])['task_id'])" "$REPLY")
adb shell am start -n in.ocade.bubble/.MainActivity --es ci_token "$TOKEN"
python3 apps/android/ci_task.py wait "$TOKEN" "$TASK"
adb shell dumpsys accessibility | grep -i ocade | head -5 || true
