# ocade.in design rules

One system for every page the Worker serves: the landing page (`story/`), the web app (`app/`), and the
legal and portal pages (`style.css`). Change a token here and in the stylesheets together.

## Tokens

| Token | Dark | Light | Use |
|---|---|---|---|
| Canvas | `#000000` | `#ffffff` | page background |
| Surface | `#191919` | `#f4f4f4` | sidebar, composer, cards, secondary buttons |
| Raised | `#262626` | `#ffffff` | menus, dialogs, toasts |
| Line | `rgb(255 255 255 / .1)` | `rgb(0 0 0 / .1)` | borders, dividers |
| Text 1 | `#e6e5e3` | `#0d0d0d` | body and headings |
| Text 2 | text 1 at 70% | text 1 at 70% | secondary text, icons |
| Text 3 | text 1 at 65% → 47% | same | captions, placeholders, disabled |
| Action | `#2c67c5` on `#fff` text | same | primary buttons only |
| Send | `#ededed` on `#0d0d0d` | `#0d0d0d` on `#fff` | the send button |

Type: system UI font. Scale 28 / 16 / 15 / 14 / 13 / 12 px; weights 400, 500, 600, 700; body 15/24.
Radii: 6 (chips, inputs inside cards), 10 (menu items, inputs), 12 (cards, icon buttons), 26 (composer,
dialogs), 999 (buttons). Spacing: multiples of 4. Elevation: flat surfaces; only floating layers (menus,
dialogs, toasts) take a shadow with a 1px light ring. No gradients, glass, glows or tinted backgrounds.
Icons: 20px line icons, 1.75 stroke, round caps and joins.

## The 36 laws and where they apply

| # | Law | What it says | Rule on ocade.in |
|---|---|---|---|
| 1 | Aesthetic-usability effect | Pleasing design is perceived as easier to use | One calm palette and type scale on every page; nothing decorative that competes with content |
| 2 | Choice overload | Too many options stall decisions | Model picker, suggestions and menus show at most 5–7 items; more lives behind "More" |
| 3 | Chunking | Grouped information is easier to process | Sidebar, settings and legal pages are split into titled groups |
| 4 | Cognitive bias | People decide with mental shortcuts | Defaults are the safe choice; a destructive action is never the default button |
| 5 | Cognitive load | Mental effort needed to use an interface | One task per screen; helper text only where a decision is made |
| 6 | Doherty threshold | Response under 400 ms keeps people engaged | Every press shows feedback at once (pressed state, optimistic message, spinner after 300 ms) |
| 7 | Fitts's law | Time to a target depends on its size and distance | Targets at least 40 px desktop, 44 px touch; send and primary action at the hand's resting place |
| 8 | Flow | Full focus without interruption | No modal interruptions while typing; shortcuts for frequent actions |
| 9 | Goal-gradient effect | Motivation rises near the goal | Setup and downloads show progress; task status shows each step |
| 10 | Hick's law | Decision time grows with the number of choices | Sidebar groups, short menus, one primary button |
| 11 | Jakob's law | People expect sites to work like others they know | Chat layout, sidebar, composer and settings follow familiar chat apps |
| 12 | Law of common region | Items in one bounded area read as a group | Cards and grouped rows have one shared surface |
| 13 | Law of proximity | Near items read as related | 4 px inside a control, 8–12 px inside a group, 24+ px between groups |
| 14 | Law of Prägnanz | People read shapes in their simplest form | Plain rounded rectangles and circles only |
| 15 | Law of similarity | Similar-looking items read as alike | One style per button kind, one icon style, one link style |
| 16 | Law of uniform connectedness | Visually connected items read as related | Segmented controls and grouped rows share one outline |
| 17 | Mental model | People bring expectations from experience | Words people already use: New chat, Settings, Delete, Connect |
| 18 | Miller's law | Working memory holds about 7 items | No group shows more than about 7 items without a heading |
| 19 | Occam's razor | The simplest workable option is best | No element without a job; remove before adding |
| 20 | Paradox of the active user | People skip manuals and start using | Hints sit inline (placeholders, empty states), never in separate tours |
| 21 | Pareto principle | 80% of use comes from 20% of features | Chat, new chat and search are first; rarer tools sit lower or in menus |
| 22 | Parkinson's law | Tasks fill the time available | Autofill, sensible defaults and one-click actions shorten every task |
| 23 | Peak-end rule | Experiences are judged by peaks and the end | Clear success states (sent, connected, done) and a calm finish line for tasks |
| 24 | Postel's law | Accept liberal input, output conservatively | Inputs trim, accept pasted codes and links, and explain errors with a fix |
| 25 | Serial position effect | First and last items are remembered best | Most used items first and last in the sidebar; key action last in dialogs |
| 26 | Tesler's law | Complexity cannot vanish, only move | The system handles pairing, retries and formats so the person does not |
| 27 | Von Restorff effect | The item that differs is remembered | Blue appears only on the primary action of a view |
| 28 | Working memory | Short-term store for the current task | Drafts persist; the chat title and context stay visible |
| 29 | Zeigarnik effect | Unfinished tasks are remembered | Running tasks and unsent drafts stay visible until finished |
| 30 | Law of continuity | The eye follows lines and curves | Aligned left edges; one column per reading flow |
| 31 | Law of closure | The mind completes incomplete shapes | Light outlines are enough to define groups; no heavy boxes |
| 32 | Figure-ground | Foreground is separated from background | Floating layers are raised with contrast, a ring and a shadow; the page behind dims |
| 33 | Progressive disclosure | Show advanced options only when needed | Settings and activity details open on demand |
| 34 | Recognition over recall | Recognising is easier than remembering | Recent chats, suggestions and visible shortcuts on hover |
| 35 | Error prevention | Prevent errors before they happen | Destructive actions confirm and offer undo; invalid buttons are disabled with a reason |
| 36 | Selective attention and banner blindness | People ignore what looks like ads or noise | No banners that look promotional; notices appear inline next to what they concern |
