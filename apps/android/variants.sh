#!/usr/bin/env bash
# Builds the test copies more.test.mjs needs, into apps/android/variants: `web.apk` opens the web app on this computer
# instead of ocade.in, `old.apk` is the same with a lower version number, `probe.apk` is the app OCADE is told to use.
# The product's own source is copied and only the copy is changed.
set -euo pipefail
cd "$(dirname "$0")"
API=http://127.0.0.1:54621/functions/v1/ocade-app/ WEB=http://127.0.0.1:4178/app
mkdir -p variants
root=$(mktemp -d)
mkdir -p "$root/apps/companion" "$root/apps/android"
cp -r ../companion/ocade_companion "$root/apps/companion/" # the build reads words.txt from there
copy=$root/apps/android
cp -r app build.gradle settings.gradle gradle.properties "$copy"
main=$copy/app/src/main/java/in/ocade/bubble/MainActivity.java
sed -i "s#https://ocade.in/app#$WEB#" "$main"
grep -q "Uri.parse(\"$WEB\")" "$main"
gradle -p "$copy" assembleDebug -Papi=$API
cp "$copy/app/build/outputs/apk/debug/app-debug.apk" variants/web.apk
sed -i -E 's/versionCode [0-9]+/versionCode 1/' "$copy/app/build.gradle"
gradle -p "$copy" assembleDebug -Papi=$API
cp "$copy/app/build/outputs/apk/debug/app-debug.apk" variants/old.apk
gradle -p probe assembleDebug
cp probe/build/outputs/apk/debug/*-debug.apk variants/probe.apk
ls -l variants
