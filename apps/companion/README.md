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


How it acts, fastest first: file and app tools (spreadsheets, text, `video_edit` through FFmpeg), then
`invoke` (press, fill or toggle a control by its name through UI Automation, no mouse), then keyboard
shortcuts, clicks by index, and screenshots only when nothing else can see the app.

**Swarm** (the Swarm button in OCADE Control): a Supervisor splits the goal into up to ten parts, an
Advisor orders parts that share a file, app or window so they never touch it at once, workers run in
parallel, and a Monitor checks the result. Screen parts take turns on the one mouse and keyboard; each
agent has its own coloured cursor beside the bubble.

Tray menu: Pause, Ask before each task, Start with this computer, Quit after each task, Unpair this computer, Quit.

Phones: `ocade-companion --android [SERIAL]` drives an Android phone over adb (USB debugging, nothing
installed on the phone); `--iphone` drives an iPhone through WebDriverAgent. Each pairs as its own device.
Files the Companion creates stay in `~/OCADE Workspace`.

Other commands: `ocade-companion connect`, `ocade-companion pair CODE`, `ocade-companion once` (run one queued task and exit).
`.github/workflows/companion-cloud-e2e.yml` runs real tasks on GitHub's Windows, macOS and Linux
computers, authenticated by the runner's OIDC token.
