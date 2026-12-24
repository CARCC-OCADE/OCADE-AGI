# AI map: what each section can do, and whether AI can use it

24 December 2026, read from the code on `ocade-lab` a4442ad7. "Own box" means AI works only from that section's own button.
"From chat" is what the ordinary message box can use, through the shared list `launch/app/actions.js`.
The last column is kept up to date as items are finished.

## How AI is reached today

| Route on the server | What it does | Counts against | Used by |
|---|---|---|---|
| `chat` | Text answer; PDFs and pictures as data; plugins; web search | chat messages, or the person's own key | every section below |
| `image` | One picture | chat messages, or own key | Image Studio |
| `enhance` | Rewrites a wish into a clear prompt | 60 an hour, free | message box |
| `translate` | The app's own texts | 40 an hour, free | language setting |
| `plan`, `step`, `ask` | Steps on a connected device | tasks | OCADE Companion |

## Sections

| Section | Option | AI today | Through | From chat |
|---|---|---|---|---|
| Chat | Answer, regenerate, continue, edit | yes | `app.js` reply | it is the chat |
| Chat | Web search | only with the Search switch on | `chat` with `search` | planned: OCADE decides |
| Chat | Attach text, Office files, PDFs, pictures | read only | `intake.js`, `files.ts` | planned: as things for actions |
| Chat | HTML and SVG answers in the canvas | yes | `canvas.js` | planned: `make_tool`, can be saved |
| Chat | Rename, move, export, share, delete | no | `app.js` | no: one press is faster |
| Offline chat | Answer, read a picture | yes, model on the device | `offline.js`, `engine.js` | stays separate, no actions |
| OCADE Control | Send a task, Swarm, two ways at once | yes | `ocade_app_tasks`, `index.ts` planTask | planned: asks first |
| OCADE Control | Stop, change instructions, undo | no AI needed | `device-actions.js` | no: one press is faster |
| Library, Recipes | Save, use, rate, share | no | `pages.js`, `recipes.js` | planned: find a recipe |
| Files | Find, open, favourite, delete | no | `store.js` files | `find_files` |
| Projects | New, rename, put a chat in, delete | no | `store.js` folders | planned |
| Memory | Add, switch off, delete | read in each chat | `ocade_app_memory` | planned: remember, forget asks first |
| MADEE | Plan, code, review, ask, rewrite, complete | own box | `madee.js` ai | planned: new project |
| MADEE | Files, search, commits, branches, GitHub, preview | no | `madee-core.js` | no |
| Image Studio | Create with the tools, edit, photo, fill a selection | own box | `studio-ai.js`, `image` | `make_picture`; editing planned |
| Image Studio | Layers, filters, adjustments, selections, export | through a drawing script | `studio-ops.js` | planned through the script |
| Office: Sheets | Formula, explain, analyse, ask | own box | `office-sheet.js` | `make_sheet`; changing planned |
| Office: Sheets | Charts, pivot, sort, clean, import, export | no | `office-book.js` | planned: clean, chart |
| Office: Docs | Write, rewrite, shorten, translate and more | own box | `office-doc.js` | planned |
| Office: Slides | Make a deck, notes, rewrite | own box | `office-slides.js` | planned: deck, also from other files |
| Business: audit | Checks without AI, then a review | own box | `business.js` | planned |
| Business: PDF | Merge, split, extract, rotate, pictures to PDF | no | `pdf-tools.js` | planned |
| Business: PDF | Analyse | own box | `business.js` | works: attach the PDF |
| Business: PDF | Sign | no | `pdf-tools.js` | never: the person signs |
| Study | Ask, guide, summary, quiz, flashcards, research | own box | `study.js` ground | planned |
| Content | Edit plan from subtitles | own box | `create.js` edl | planned: cut and caption |
| Content | Split, trim, order, subtitles, export | no | `create.js` | planned through the edit plan |
| Devices | Connect, rename, remove | no | `connect.js` | never: needs the device |
| Skills | Run, teach, share | no AI by design | `control-pages.js` | planned: run asks first |
| Automations | New, on, off | no | `control-pages.js` | planned: made switched off |
| Permissions | Apps, freedom, devices | no | `control-pages.js` | never |
| Settings | Look, language, tone, reading aloud | no | `pages.js` | planned, can be undone |
| Settings | Keys, security, plan, account | no | `pages.js` | never: opens the page only |
| Plugins | Tools of other services | yes, in chat; changes ask first | `index.ts` connectorTools | yes |

## What the list does not hold on purpose

Paying, passwords, permissions, keys, deleting the account and signing are not actions at all, so no model answer and no text in
a file can start them. OCADE may open the right page; the person presses.
