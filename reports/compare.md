# Side-by-side plan: OCADE against the Claude, ChatGPT and Grok apps

UNFINISHED — stopped on the owner's word partway through filling OCADE's own numbers.

24 December 2026. The plan and what to count for each of twelve everyday jobs. OCADE's numbers come from the stand-in server (`launch/app/mock.js`), so "result right" means it matches what the stand-in was set to answer, not a real model. The Claude, ChatGPT and Grok columns are left empty and marked NOT TESTED on purpose: no one here can sign in to them, and we must not guess.

## What to count for each job

- **Steps:** user actions from the start of the job to its result (a type counts as one, each click one).
- **Seconds:** from the first action to the result on screen. On the stand-in the model wait is fixed (about 0.3 s), so this is the interface, not a real model.
- **Buttons in sight:** clickable things visible on the screen where the job is done, without the side bar or top bar (goal: one main, at most two others).
- **Page weight:** bytes the browser loads. OCADE is one app, so the weight is the first load; later jobs add almost nothing.
- **Result right or wrong:** does the answer or action match what was asked (against the stand-in's known reply).

## The twelve jobs

1. Ask a question in chat.
2. Ask a follow-up in the same chat.
3. Search the web and get sources.
4. Hold a temporary (private) chat.
5. Attach a file and ask about it.
6. Make a small web page (the canvas).
7. Give the computer a task (OCADE Control).
8. Change a task's instructions while it runs.
9. Stop a running task.
10. Make a document.
11. Make a spreadsheet.
12. Change the interface language.

## Numbers (OCADE only; the rest NOT TESTED)

Stand-in server, Chromium, 1280 x 800. The run was stopped after job 2, so most rows are NOT MEASURED.

| # | Job | OCADE steps | OCADE seconds | OCADE buttons | OCADE result | Claude | ChatGPT | Grok |
|---|---|---|---|---|---|---|---|---|
| — | First app load | — | 1.5 s to ready | — | weight 647 KB | NOT TESTED | NOT TESTED | NOT TESTED |
| 1 | Ask a question | 2 | 0.9 | 15 | right | NOT TESTED | NOT TESTED | NOT TESTED |
| 2 | Follow-up | 2 | fast (under 0.1) | 17 | right | NOT TESTED | NOT TESTED | NOT TESTED |
| 3 | Search the web | 3 | NOT MEASURED | NOT MEASURED | NOT MEASURED | NOT TESTED | NOT TESTED | NOT TESTED |
| 4 | Temporary chat | 3 | NOT MEASURED | NOT MEASURED | NOT MEASURED | NOT TESTED | NOT TESTED | NOT TESTED |
| 5 | Attach a file | 4 | NOT MEASURED | NOT MEASURED | NOT MEASURED | NOT TESTED | NOT TESTED | NOT TESTED |
| 6 | Make a web page | 3 | NOT MEASURED | NOT MEASURED | NOT MEASURED | NOT TESTED | NOT TESTED | NOT TESTED |
| 7 | Give a task | 2 | NOT MEASURED | NOT MEASURED | NOT MEASURED | NOT TESTED | NOT TESTED | NOT TESTED |
| 8 | Change instructions | 3 | NOT MEASURED | NOT MEASURED | NOT MEASURED | NOT TESTED | NOT TESTED | NOT TESTED |
| 9 | Stop a task | 1 | NOT MEASURED | NOT MEASURED | NOT MEASURED | NOT TESTED | NOT TESTED | NOT TESTED |
| 10 | Make a document | 2 | NOT MEASURED | NOT MEASURED | NOT MEASURED | NOT TESTED | NOT TESTED | NOT TESTED |
| 11 | Make a spreadsheet | 2 | NOT MEASURED | NOT MEASURED | NOT MEASURED | NOT TESTED | NOT TESTED | NOT TESTED |
| 12 | Change language | 4 | NOT MEASURED | NOT MEASURED | NOT MEASURED | NOT TESTED | NOT TESTED | NOT TESTED |

The step counts are from the planned flow and are firm; the seconds, buttons and result for jobs 3 to 12 were not measured before the stop. The harness that fills them is `launch/app/zz-cmp.spec.js` on this branch; it reached job 2 and then the work was stopped.

## NOT TESTED

- Jobs 3 to 12 of OCADE's own numbers (seconds, buttons, result).
- Every number for Claude, ChatGPT and Grok: no sign-in here; not guessed.
- Any real model answer: the stand-in server gives fixed replies.
