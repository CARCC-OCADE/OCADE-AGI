# OCADE Companion

The tray app that lets [ocade.in/app](https://ocade.in/app) carry out tasks on your computer.

```bash
pip install "ocade-companion @ git+https://github.com/CARCC-OCADE/OCADE-AGI#subdirectory=apps/companion"
ocade-companion
```

1. Sign in at ocade.in/app, open **Computers** and press **Get pairing code**.
2. Enter the code in the Companion's pairing window. It then waits quietly in the system tray.
3. Send a task from **Tasks**. Gemini plans each step on the server; the Companion asks before it
   starts (turn off with *Ask before each task*) and reports every step back to the website.

Tray menu: Pause, Ask before each task, Quit after each task, Unpair this computer, Quit.
Files the Companion creates stay in `~/OCADE Workspace`.

Other commands: `ocade-companion pair CODE`, `ocade-companion once` (run one queued task and exit).
`.github/workflows/companion-cloud-e2e.yml` runs real tasks on GitHub's Windows, macOS and Linux
computers, authenticated by the runner's OIDC token.
