# ocade.in design rules

The measure is the "Add OCADE to this device" sheet: one title, short steps, quiet drawings, one accent, generous space.
The app follows what Windows 11 and macOS taught people about side bars, menus, dialogs and keys, with OCADE's own look.
Tokens and components live at the top of `app/app.css`; use them, do not write new values or a second version of a part.
The landing page (`story/`) and the legal and portal pages (`style.css`) have their own sheets and are not described here.

## Tokens (`:root` in `app/app.css`)

| What | Tokens | Rule |
|---|---|---|
| Depth | `--bg`, `--surface`, `--raised` with `--shadow` | Three levels: the page; a card on it (a fill, no border); what floats above (menu, dialog, toast). A floating thing never holds another. |
| Other fills | `--side`, `--sunken`, `--control`, `--thumb` | Side bar; code and quotes; buttons and fields; the chosen part of a segment. |
| State | `--hover`, `--active` | Laid over any surface: pointed at; pressed, open or selected. |
| Text | `--ink`, `--ink-2`, `--muted` | Main, second, captions. All pass AA on every surface. `--silver` is for drawings only, never text. |
| Lines | `--line`, `--line-2` | Between rows; around controls. |
| Accent | `--accent`, `--on-accent`, `--focus`, `--accent-soft` | The person's colour. Only for the one main button and the focus. What is switched on (switch, tick, slider) is ink. |
| Meaning | `--ok`, `--warn`, `--bad` | Always with a word. Red is for errors and the last step before something is lost. |
| Space | `--s1` to `--s7`: 4 8 12 16 24 32 48 | 8 inside a group, 24 between groups. `--edge` is the page's margin; title and content share it. |
| Corners | `--r-xs` 4, `--r-sm` 6, `--r` 8, `--r-lg` 12, `--r-xl` 20, `--r-full` | Small parts; small buttons; buttons and fields; cards and menus; dialogs and the message box; round things. |
| Type | `--fs-xs` 12, `-sm` 13, `-md` 14, `--fs` 15, `-lg` 17, `-xl` 22, `-2xl` 28 | Captions; second lines; controls; body; dialog title; page title; welcome. Weights 400, 500, 600. No capitals for headings. |
| Heights | `--row` 36, `--item` 32 | Buttons and fields; rows of menus and the side bar. Touch: 44 px at least. |
| Motion | `--t-fast` 100 ms, `--t` 160 ms, `--t-slow` 260 ms, `--ease` | Press; state; something arriving. Only transform and opacity move; nothing moves with reduced motion. |
| Loading | `--skeleton` | One flat tint in the shape of what is coming. |

Icons: 24 px grid, 1.75 line, round ends (`app/icons.js`). No emoji, no letters as icons.

## Few buttons, every action

- One main button per screen (`.btn.primary`), at most two others beside it, the rest under More: `actions(ctx, list)` in
  `app/ui.js`. On a phone the main button and More stay.
- What belongs to one thing in a list is in its menu, by its "..." button and by right click, long press or the menu key:
  `contextMenu(ctx, node, () => list)`. The same list for both, so nothing is only reachable by a right click.
- Each action has a name that says what it does and, if it is frequent, `keys` ("Ctrl+E"), shown in the menu and the tooltip.
- Deleting is last, under More, in neutral ink in lists; the question that follows has the red button.
- Every section asks through one message box: `promptBox(ctx, { label, placeholder, send, attach, action })`. Attach left,
  send right, Enter sends, Shift+Enter breaks the line; pasted and dropped files count. A failed send keeps the words.

## Components

| Part | Class | Notes |
|---|---|---|
| Buttons | `.btn`, `.primary`, `.danger`, `.small`, `.link-btn`, `.icon-btn` | States are built in; working: `aria-busy=true`. Icon buttons need `aria-label` and `title` (the system's own tooltip). |
| Fields | plain `input`, `select`, `textarea`, `.switch` | A visible label; wrong: `aria-invalid=true` and a sentence that says how to fix it. |
| Choice | `.seg` for 2 to 4 options, `select` for more | A track with a raised thumb. |
| Groups | `.section` > `h2` + `.rows` | A title above, one card, hairlines inside. Text left, one control right. |
| Tiles | `.cards` > `.tile` | Selected: accent outline. |
| Menu | `ctx.openMenu(button, items)` | Arrows, Home, End, Escape; the focus returns. |
| Dialog | `.dialog`, on phones `.sheet` | Title, one sentence, buttons at the end: Cancel, then the main one. |
| Result | `resultCard`, `resultWait` in `app/made.js` | What OCADE made: large preview, title, Download, one menu. While it is made: what, how far, Stop; same size. |
| Tabs | `.seg` with `role=tablist` | Parts of one place, at most four; each has its own address. |
| Waiting | `load`, `openPart`, `busy` in `app/loading.js` | Shape at once, one line after a second, a way out after ten. |
| Nothing here | `.empty-state` | What will be here and the one step that fills it. No box around it. |
| Side bar | `.sidebar`, `.side-scroll`, `.side-foot` | Seven places, no groups, then the chats; folded it is a rail of icons. What belongs to OCADE Control is in Manage, in its top bar. A drawer under 901 px. |
| Installed window | `display-mode: window-controls-overlay` | The top bar moves the window and stays clear of the system's buttons. |

## The 36 laws and where they apply

| # | Law | What it says | Rule on ocade.in |
|---|---|---|---|
| 1 | Aesthetic-usability effect | Pleasing design is perceived as easier to use | One calm palette and type scale on every page; nothing decorative that competes with content |
| 2 | Choice overload | Too many options stall decisions | Model picker, suggestions and menus show at most 5–7 items; more lives behind "More" |
| 3 | Chunking | Grouped information is easier to process | Sidebar, settings and legal pages are split into titled groups |
| 4 | Cognitive bias | People decide with mental shortcuts | Defaults are the safe choice; a destructive action is never the default button |
| 5 | Cognitive load | Mental effort needed to use an interface | One task per screen; helper text only where a decision is made |
| 6 | Doherty threshold | Response under 400 ms keeps people engaged | Every press shows feedback at once (pressed state, optimistic message, spinner after 300 ms) |
| 7 | Fitts's law | Time to a target depends on its size and distance | Targets at least 32 px with a mouse, 44 px on touch; send and primary action at the hand's resting place |
| 8 | Flow | Full focus without interruption | No modal interruptions while typing; shortcuts for frequent actions |
| 9 | Goal-gradient effect | Motivation rises near the goal | Setup and downloads show progress; task status shows each step |
| 10 | Hick's law | Decision time grows with the number of choices | Sidebar groups, short menus, one primary button |
| 11 | Jakob's law | People expect sites to work like others they know | Chat layout, sidebar, composer and settings follow familiar chat apps |
| 12 | Law of common region | Items in one bounded area read as a group | A group is one card |
| 13 | Law of proximity | Near items read as related | 4 px inside a control, 8–12 px inside a group, 24+ px between groups |
| 14 | Law of Prägnanz | People read shapes in their simplest form | Plain rounded rectangles and circles only |
| 15 | Law of similarity | Similar-looking items read as alike | One style per button kind, one icon style, one link style |
| 16 | Law of uniform connectedness | Visually connected items read as related | Segments share one track, rows one card |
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
| 27 | Von Restorff effect | The item that differs is remembered | The accent marks the main action, nothing else |
| 28 | Working memory | Short-term store for the current task | Drafts persist; the chat title and context stay visible |
| 29 | Zeigarnik effect | Unfinished tasks are remembered | Running tasks and unsent drafts stay visible until finished |
| 30 | Law of continuity | The eye follows lines and curves | Aligned left edges; one column per reading flow |
| 31 | Law of closure | The mind completes incomplete shapes | A quiet fill is enough to define a group; no boxes in boxes |
| 32 | Figure-ground | Foreground is separated from background | Floating layers are raised with a ring and a shadow; the page behind dims |
| 33 | Progressive disclosure | Show advanced options only when needed | Settings and activity details open on demand |
| 34 | Recognition over recall | Recognising is easier than remembering | Recent chats, suggestions and visible shortcuts on hover |
| 35 | Error prevention | Prevent errors before they happen | Destructive actions confirm and offer undo; invalid buttons are disabled with a reason |
| 36 | Selective attention and banner blindness | People ignore what looks like ads or noise | No banners that look promotional; notices appear inline next to what they concern |
