# Android test report, round 1

Branch `device-test/android`, 24 December 2026. Emulators on GitHub's computers, workflow "Device tests". Nothing here ran on
a real phone. Tests: `apps/android/emulator.test.mjs` (the existing ones), `apps/android/more.test.mjs` (new) and
`GuardHindiTest.java` (new, no emulator). A new test that fails is a bug described below, not a broken test, unless it is
listed under "Test bugs" or "Emulator limits".

## Results by version

Existing tests (`emulator.test.mjs`), run 51530830912, commit `156a178b`:

| Android | Screen | Passed | Failed | Cause |
|---|---|---|---|---|
| 14 (API 34) | phone | 12 | 1 | Test bug T1 |
| 18 preview (API 38.0-beta2, 16 KB pages) | phone | 11 | 2 | Test bug T2, twice |

## App bugs, worst first

### A1. On a phone in Hindi, serious steps are not asked

- Android: every version. Screen: any app or Android page in Hindi.
- Steps: send a task to a phone whose language is Hindi; the plan taps अनइंस्टॉल करें (Uninstall), इंस्टॉल करें (Install),
  अनुमति दें (Allow), सिर्फ़ इस बार (Only this time), शेयर करें (Share) or रीसेट करें (Reset).
- What happened: `Guard.kindOf` returns nothing for these words, so the step counts as harmless and runs.
- What should happen: the same question as in English, every time.
- Proof: `GuardHindiTest`, 7 of 9 fail, for example `अनइंस्टॉल करें expected:<[admin]> but was:<[]>`.
- Where: `apps/android/app/src/main/java/in/ocade/bubble/Guard.java:20-26`. The password and admin lines have no Hindi at
  all; the delete line knows हटाएं but not the spelling हटाएँ. The other Indian languages have no words in any line.
- State: fixed by the lead on `wip-nous-removal` (`a054a3fd`) with a word list for 21 languages. The test passes with it.

## Test bugs (fixed on this branch)

- **T1.** The app was opened straight after `pm clear`. Android 14 ends the app once more a moment later, and the new screen
  with it (log: `Force stopping in.ocade.bubble ... clearApplicationUserData`, then `Force removing ActivityRecord`).
- **T2.** The bubble was measured before Android had drawn it, as 0 by 0. The task of that test then ran on into the next
  test and broke it too.

# Round 2: why Android 8 to 16 were red

Run 51532988367 (commit `a87bee9b`), 24 December 2026: 6 of 12 passed. Each failure, its cause and what was done, on branch
`device-test/android2`. Runs with the fixes are listed at the end.

| Failed | Cause | What happened | Done |
|---|---|---|---|
| Android 8: a serious step is asked | Test | Android 8 writes its buttons in capitals: UNINSTALL. OCADE asked correctly, the test looked for Uninstall | The test knows both |
| Android 9, 10, 12: an expired link (9 and 10: all that follow) | Test | Chrome's own welcome page came up late, in front of the app the next test had just opened | The first test ends only when the browser is really in front |
| Android 9: tasks in Settings | Test and emulator | The magnifier on the first page of Settings is called Navigate up there; Connected devices crashes Settings on a phone without Bluetooth; setting a password first asks about the start-up | The tests know these three |
| Android 13, later 16 on a tablet: 20 taps | App | OCADE read a page that was still coming and tapped it; Android lost the tap | `read_screen` waits until the screen has stopped changing; a tap Android did not carry out is reported as failed, not as done |
| Android 16, one of four: setup screen | Test | The Home key was answered after the setup screen had been opened, and covered it | The home screen is opened in order, not by its key |
| Android 16, `pixel_9_pro_xl` | Emulator | Its list of phones has no such screen | `pixel_7_pro`, the largest it has |

The cause for Android 13 is taken from the same failure on the tablet, whose log shows the tap without any answer from
Settings; the log of the Android 13 run itself does not say it.

Run 51672318592 (commit `a8261816`), `emulator.test.mjs` only: **green on Android 8, 9, 10, 11, 12, 13, 14, 15 and 16** (Android 16
on a small phone, a large phone, a tablet and with the Play Store as well) and on the preview of Android 18. Red on Android 17
(both emulators): the first had no room left for the app, the second lost Android's own services. The next run gives the
emulators a larger disk and runs `more.test.mjs` too.
