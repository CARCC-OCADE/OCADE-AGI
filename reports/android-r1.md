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
