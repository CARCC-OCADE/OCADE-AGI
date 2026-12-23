# OCADE Companion

The tray app that lets [ocade.in/app](https://ocade.in/app) carry out tasks on your computer.

```bash
pip install "ocade-companion @ git+https://github.com/CARCC-OCADE/OCADE-AGI#subdirectory=apps/companion"
ocade-companion
```

1. Sign in at ocade.in/app and press **Connect a device**. An installed Companion connects at once
   through the `ocade://` link; otherwise get it, and on its first start it opens ocade.in, where your
   signed-in browser connects it. No code to type.
2. It waits in the system tray and starts with the computer (turn off with *Start with this computer*).
3. Send a task from **OCADE Control**. Gemini plans each step on the server, reading the screen through
   UI Automation on Windows; the website shows one live line of what OCADE is doing.


How it acts, fastest first, in the background: file and app tools (spreadsheets, text, `video_edit`
through FFmpeg, `office` for Excel and Word in a hidden instance, `browser` for web pages in a hidden
Chrome, Edge or Chromium tab), then `invoke` (press, fill or toggle a control by its name through UI
Automation, falling back to window messages, no mouse), then keyboard shortcuts, clicks by index, and
screenshots only when nothing else can see the app.

**Swarm** (the Swarm button in OCADE Control): a Supervisor splits the goal into up to ten parts, an
Advisor orders parts that share a file, app or window so they never touch it at once, workers run in
parallel, and a Monitor checks the result. Swarm agents never use your mouse or keyboard (set
`"swarm_real_mouse": true` in the Companion's `settings.json` to allow it as a last resort). Each agent
has its own coloured cursor: a click-through arrow that glides to the control the agent works on and
ripples as it acts, while your own pointer stays where you left it. Agents inside hidden apps wait in a
strip beside the bubble.

Creative apps in the background: `render` runs a Blender Python script the agent wrote (no window) and
renders a Shotcut / MLT project the agent wrote with Shotcut's engine (`melt`). Nothing is pre-written: the
agent authors every script and project from the goal.

Pop-ups never block a task. After every action that can open a window, OCADE looks for dialogs in front
(UI Automation on Windows; alert, confirm and cookie or sign-up overlays in the background browser). A
nuisance (update offer, tips, sign-in nag, cookie banner, survey) is cleared by its most declining button
(Reject all, Not now, Later, Skip, Close). A real decision (save or discard, delete, allow admin rights,
pay) is never pressed: it is described in the action's result so the planner answers it deliberately.

Tray menu: Pause, Ask before each task, Start with this computer, Quit after each task, Disconnect this computer, Quit.

Phones: `ocade-companion --android [SERIAL]` drives an Android phone over adb (USB debugging, nothing
installed on the phone); `--iphone` drives an iPhone through WebDriverAgent. Each connects as its own device: run `ocade-companion --android connect` once.
Files the Companion creates stay in `~/OCADE Workspace`.

Other commands: `ocade-companion connect` (opens ocade.in, where the signed-in browser approves this computer; there is no code), `ocade-companion once` (run one queued task and exit).
`.github/workflows/companion-cloud-e2e.yml` runs real tasks on GitHub's Windows, macOS and Linux
computers, authenticated by the runner's OIDC token.
