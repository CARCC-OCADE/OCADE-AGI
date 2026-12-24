# Old and new places

What moved in the app when the owner's list (`reports/useless-options.md`) was done, on branch `device-test/designer3`.
"Test" is the test that opens the old address: `launch/app/journey.spec.js`, "old address … still leads to what it held",
unless another file is named.

## Menu

| Old place | New place | Old link still works |
|---|---|---|
| Online chat, Offline chat (two entries) | Chat; Online and Offline are the switch in the message box | Yes, `#/online`, `#/offline`: test |
| Library | Files, tab "Saved answers" | Yes, `#/library`: test |
| Recipes | Saved jobs | Yes, `#/recipes`: test; shared links `#/recipes/…`: `app.spec.js`, "a shared recipe link" |
| Skills; When this, do that; Ask my PC | Saved jobs, the other three tabs | Yes, `#/skills`, `#/skills/automations`, `#/skills/files`: test; shared links `#/skills/…`: `control.spec.js`, "a shared skill" |
| MADEE | Code | Yes, `#/code`: test |
| Study | The same, without a group above it | Yes, `#/study`: test |
| Image Studio, Business, Content | Not in the menu. Until they are removed, Search (Ctrl+K) and their addresses open them | Yes until then: `app.spec.js`, "every studio is one Ctrl+K away" |
| Connected devices | OCADE Control, Manage (top bar) | Yes, `#/devices`: test |
| Activity | OCADE Control, Manage | Yes, `#/activity`: test |
| Permissions: rules for apps, state of each device | OCADE Control, Manage, Permissions | Yes, `#/permissions`: test |
| Permissions: microphone, camera and the others of this browser | Settings, Privacy and data | `#/permissions` has one line that leads there: `control.spec.js`, "permissions: every one has a reason" |
| Apps and connectors | OCADE Control, Manage | Yes, `#/apps`: test |
| Filter above the chats | Search (Ctrl+K), which did the same | It had no address |
| Home page, Invest | Profile menu | `control.spec.js`, "home page and Invest" |
| Settings (a line) | The gear beside the profile | Yes, `#/settings` |

## Top bar and profile menu

| Old place | New place |
|---|---|
| Light and dark button | Profile menu, Search, and Settings, Appearance |
| Bell | The same, shown only when there is something to read |
| Profile menu: Profile | Settings, About you |
| Profile menu: Keyboard shortcuts, Take the tour | Settings, Help; the shortcuts also with `?` |

## Settings: eight places

| Old section | New place | Old link still works |
|---|---|---|
| General, Language, Notifications | General | Yes, unchanged addresses |
| Appearance, Accessibility | Appearance | Yes, unchanged |
| Profile, Personalization, Custom instructions | About you, "You and your style" | Yes, `#/settings/profile`, `#/settings/instructions`: test |
| Memory | About you, "Memory" | Yes, `#/settings/memory` unchanged; `#/memory`: test |
| Privacy, Data controls | Privacy and data | Yes, unchanged |
| Security | Account and plan, "Account" | Yes, `#/settings/security`: test |
| Account, Usage, Subscription, API keys | Account and plan | Yes, unchanged |
| Offline intelligence, Model storage | Offline chat | Yes, `#/settings/storage`: test |
| Connected devices, Apps and connectors | OCADE Control, Manage | Yes, `#/settings/devices`, `#/settings/apps`: test |
| OCADE Control permissions | OCADE Control | Yes, unchanged |
| Which devices OCADE Control may use | Connected devices, the menu of each device | `ui.spec.js`, "OCADE Control can be turned off for one device" |
| Help and support, About, Keyboard shortcuts | Help | Yes, `#/settings/shortcuts`: test |

## Under an answer and after a task

| Old place | New place |
|---|---|
| Read aloud (a button) | The menu of the answer |
| Save to Library | The menu of the answer: "Save this answer" |
| Download as Word, Save as PDF; Share link and Export of a chat | One menu: Share |
| Save as recipe | The menu of the task: "Save as a job" |
| Time, steps and model calls of a task | "What OCADE did" |

## Gone for good

- Ratings: good and bad response, and the stars of recipes. Nobody received them.
- Markdown downloads of an answer or a chat. Word and PDF stay; "Download my data" and "Export chats" stay.
- "Copy selected text", and "Continue generating" where nothing was cut off.
- Appearance: Glass in eleven kinds, density, cursor colour, a free accent colour. The five accent colours stay.
- General: Layout, "Name chats automatically" (always on), "New chats open in" (the last choice is kept).
- Tones: "Warm and affectionate" and "Debate partner" in the settings. Typed as `/tone` they still work.
- Memory: five switches became one. Somebody who had switched memory off for online chats keeps it off until they turn the
  one switch on.
- Privacy: the second copies of the memory and instructions switches.
- OCADE Control: "Try two ways at once"; the names and dots of the agents in the bar.
- Apps: the list of computer tool servers.

## Not done, and why

- "Work only in the background" stays a switch: the list says to remove it once that is the default everywhere, and it is not.
- Swarm, model, Search the web, Enhance, "How freely OCADE acts" and the list of commands belong to the message box, which
  the Feature Maker builds.
- "Try two ways at once" is not offered after a failed task yet; the list allows it, it does not ask for it.
