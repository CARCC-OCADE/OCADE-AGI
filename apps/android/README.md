# OCADE Control for Android

Optional. People use OCADE on a phone as the web app: open ocade.in, tap **Install app**, sign in once. A web app cannot
control other apps, so this small app adds that part. It opens [ocade.in/app](https://ocade.in/app) full screen as a Trusted Web Activity, so the screens
update with the website and Google sign-in works. Only the small control part (reading the screen as text and pressing
buttons through Accessibility) is in this app and needs an app update.

## How a phone connects

1. In the installed web app: **Connected devices**, **Let OCADE control this phone**, **Download OCADE Control**, open it.
   The button is not shown before the web app is installed.
2. The app opens the web app. Signing in there connects the phone. No code is shown or typed.
3. The app shows the remaining steps with pictures, opens the right settings page for each and ticks it off when Android
   says it is done: restricted settings (Android 13 and later, for apps from outside the Play Store) and Accessibility.
   Notifications and running with the screen off are optional.

Android 16 and later have Advanced Protection, which can keep this app from using Accessibility. The app detects it and explains it.
It never tries to get around it, and it does not declare itself an accessibility tool.

## Safety on the phone

`Guard.java` checks every step on the phone itself. Paying, deleting, sending, password changes and permissions are asked
every time; each app is allowed once, always or denied. `Secrets.java` hides passwords, one-time codes and card numbers
before anything is sent. The bubble has Pause and Stop on screen for as long as a task runs.

## Release key

Android accepts an update only when it is signed with the same key as the installed app. Make the key once, keep it for good.

```bash
keytool -genkeypair -v -keystore ocade-release.jks -alias ocade -keyalg RSA -keysize 4096 -validity 36500 -dname "CN=OCADE, O=CARCC Private Limited, C=IN"
```

1. Store the file and its password in two safe places that are not this repository, for example a password manager and an
   offline drive. If both are lost, nobody can update the installed app.
2. Add them as secrets of the `companion-latest` release job: `OCADE_ANDROID_KEYSTORE_BASE64` (the file, base64),
   `OCADE_ANDROID_KEYSTORE_PASSWORD`.
3. Print the certificate's SHA-256 and put it in `ANDROID_KEYS` in `launch/routes.mjs`. It is public. Without it the web
   app opens with an address bar.

```bash
keytool -list -v -keystore ocade-release.jks -alias ocade | grep SHA256:
```

A release build without the key stops with an error. It never falls back to the debug key. Copies that were installed from an
earlier, debug-signed download cannot update: remove them once, then install the new one and sign in.

## Build and test

```bash
gradle -p apps/android assembleDebug testDebugUnitTest
```

`emulator.test.mjs` runs the real app on an emulator or a phone with USB debugging, against the local server in
`supabase/tests/stack.mjs` (Postgres 16, Docker, Deno and `npm ci` in `launch/`). It covers connecting, setup, tasks, questions,
passwords, Stop, a restart, removal and speed. Without a phone it skips and says why.

```bash
gradle -p apps/android assembleDebug -Papi=http://127.0.0.1:54621/functions/v1/ocade-app/
DENO=$(which deno) COMPANION_PYTHON=$(which python3) node --test apps/android/emulator.test.mjs
```

The phone reaches the server through `adb reverse`, which the test sets up. `ANDROID_SERIAL` picks one of several phones, and
`SLOW=4` waits longer on an emulator without KVM; Stop must still take less than a second. The phone's language must be
English. The test turns on Accessibility through adb and clears the test app's data; a person turns it on by hand.
`ci-local.sh` runs the same test inside `android-emulator-runner`.
