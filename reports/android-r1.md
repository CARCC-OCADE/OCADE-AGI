# Android test report, round 1

Branch `device-test/android`, 24 December 2026. Emulators on GitHub's computers, workflow "Device tests". Nothing here ran on
a real phone. Tests: `apps/android/emulator.test.mjs` (the existing ones), `apps/android/more.test.mjs` (new) and
`GuardHindiTest.java` (new, no emulator). A new test that fails is a bug described below, not a broken test, unless it is
listed under "Test bugs" or "Emulator limits".

## Results by version

(filled in as runs finish)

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
