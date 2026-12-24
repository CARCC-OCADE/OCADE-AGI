"""Runs the real Companion against a local server instead of ocade.in, for the end-to-end tests.

    python against.py API FOLDER [companion arguments]      settings and workspace stay inside FOLDER
The page a person would see in their browser is printed as "OPEN url" instead of being opened."""

import sys
import webbrowser
from pathlib import Path

from ocade_companion import __main__, client, tools

api, folder = sys.argv[1], Path(sys.argv[2])
client.API = api
client.config_dir = lambda: (folder / "settings").mkdir(parents=True, exist_ok=True) or folder / "settings"
tools.use_workspace(str(folder / "work"))
webbrowser.open = lambda url: print("OPEN", url, flush=True)
if sys.argv[3:4] == ["connect"]:
    __main__.tray = lambda: 0  # no desktop here; the test starts `serve` itself
sys.argv = ["ocade-companion", *sys.argv[3:]]
sys.exit(__main__.main())
