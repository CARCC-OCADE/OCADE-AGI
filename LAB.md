# OCADE LAB

New features and bigger design improvements, on branch `ocade-lab`. Nothing here is in the stable app until the owner says
"move X".

## Ready to try

### Did I? (web app, phone and computer)

"Did I lock the door? Did I turn off the gas? Did I take my medicine?" Tap once when you do it. Later, one look tells
you: a green Yes with the time, or Not yet today. If you want to be sure, take a photo: the date and time are written on
it, and you can send it to your family. A medicine asks you before you mark it twice on one day. Every morning the list
starts fresh. It works without internet, without AI and without a server, and nothing leaves the device unless you press
Send proof.

1. Open ocade.in/app and tap **Did I?** in the menu on the left. Three things are chosen already. Tap **Add to my list**.
2. Lock your door and tap **Done**, or **Done with photo** and take a picture.
3. Leave the house, open **Did I?** again and look. Tap the name to see the photo and the last times.

Good to know: OCADE remembers what you tap, it cannot see the door itself. The list stays on one device, so a phone and a
computer have separate lists. Photos are deleted after 7 days. There is no alarm: it answers, it does not remind.
Pictures: `launch/lab-shots/builder-r1/`.

## Rounds

| Round | What changed | Proof | Open |
|---|---|---|---|
| Builder 1 | New page Did I?. Short messages at the bottom of the app were white on white (black on black in dark); now readable | `launch/app/did-i.spec.js` | A real phone camera and share sheet are NOT TESTED ON REAL DEVICE |

## Ideas not built

- **Is this a trick?** Share a strange message or link to OCADE; it checks it for signs of fraud on the phone itself and says in one sentence what to do.
- **Bill catcher.** The computer notices bills in Downloads, shows what is due this week, opens the payment page and stops before paying.
- **One big button for parents.** You teach a task on your computer; your parents get one large button on theirs that does it, and you see the proof that it worked.
- **Where did I put it?** Take a photo when you put away a passport or a spare key; later say its name and see the photo of the place.
