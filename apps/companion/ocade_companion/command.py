"""The universal tools: any program's command line, and any MCP server on this computer.

run_command reaches every app that has a CLI or scripting host (PowerShell and COM on Windows, AppleScript on
macOS, bash, blender --background, ffmpeg, git, python, ...) with no window and no mouse: the fastest way there is.
mcp starts a local stdio MCP server once (for example `npx -y @modelcontextprotocol/server-filesystem DIR`) and
lists or calls its tools, so any app with an MCP server is controllable without code in OCADE.
"""

from __future__ import annotations

import json
import os
import platform
import shlex
import subprocess
import threading

from . import stop, tools

MAX_OUTPUT = 12_000


# The shells a person can open from MADEE's terminal on the web; "default" is PowerShell on Windows, bash elsewhere.
# Windows shells otherwise answer in an old character set that has no Hindi.
_UTF8 = "[Console]::OutputEncoding = New-Object Text.UTF8Encoding $false; "
SHELLS = {
    "powershell": lambda c: ["powershell", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "RemoteSigned", "-Command", _UTF8 + c],
    "pwsh": lambda c: ["pwsh", "-NoProfile", "-NonInteractive", "-Command", _UTF8 + c],
    "cmd": lambda c: ["cmd", "/d", "/s", "/c", "chcp 65001 >nul & " + c],
    "bash": lambda c: ["/bin/bash", "-lc", c],
    "sh": lambda c: ["/bin/sh", "-c", c],
    "zsh": lambda c: ["zsh", "-lc", c],
}


def _shell(command: str, shell: str = "default") -> list[str]:
    if shell == "default":
        shell = "powershell" if platform.system() == "Windows" else "bash"
    return SHELLS[shell](command)


def run_command(command: str, timeout: float = 120, cwd: str = "", shell: str = "default") -> str:
    """Runs a shell command (PowerShell on Windows, bash elsewhere, or the named shell) in the workspace;
    returns exit code and output."""
    where = tools.inside(cwd) if cwd else tools.workspace()
    code, stdout, stderr = stop.run(_shell(command, shell), timeout=max(1, min(float(timeout), 900)), cwd=where)
    out = (stdout + ("\n[stderr]\n" + stderr if stderr.strip() else "")).strip()
    if len(out) > MAX_OUTPUT:
        out = out[:MAX_OUTPUT // 2] + "\n...[cut]...\n" + out[-MAX_OUTPUT // 2:]
    return f"exit {code}\n{out}"


class _Server:
    """One stdio MCP server process, kept running between calls."""

    def __init__(self, command: str):
        # Windows takes the line as it is: splitting and joining it again would escape the quotes around a path.
        args = command if platform.system() == "Windows" else shlex.split(command)
        self.proc = subprocess.Popen(args, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                                     text=True, encoding="utf-8", cwd=tools.workspace(), env=os.environ.copy(),
                                     shell=platform.system() == "Windows")
        self.lock = threading.Lock()
        self.next = 0
        self.request("initialize", {"protocolVersion": "2025-06-18", "capabilities": {},
                                    "clientInfo": {"name": "ocade-companion", "version": "1"}})
        self._send({"jsonrpc": "2.0", "method": "notifications/initialized"})

    def _send(self, message: dict) -> None:
        self.proc.stdin.write(json.dumps(message) + "\n")
        self.proc.stdin.flush()

    def request(self, method: str, params: dict) -> dict:
        with self.lock:
            self.next += 1
            self._send({"jsonrpc": "2.0", "id": self.next, "method": method, "params": params})
            while True:
                line = self.proc.stdout.readline()
                if not line:
                    raise RuntimeError("the MCP server stopped")
                try:
                    message = json.loads(line)
                except ValueError:
                    continue  # a server that logs to stdout
                if message.get("id") == self.next:
                    if "error" in message:
                        raise RuntimeError(message["error"].get("message", "MCP error"))
                    return message.get("result", {})


_servers: dict[str, _Server] = {}
_guard = threading.Lock()


def mcp(server: str, tool: str = "", arguments: dict | str | None = None) -> str:
    """Lists a local MCP server's tools (no tool given) or calls one. arguments may arrive as JSON text."""
    if isinstance(arguments, str):
        arguments = json.loads(arguments or "{}")
    with _guard:
        live = _servers.get(server)
        if live is None or live.proc.poll() is not None:
            live = _servers[server] = _Server(server)
    if not tool:
        listed = stop.waiting(live.request, "tools/list", {}).get("tools", [])
        return "\n".join(f"- {t['name']}: {t.get('description', '')[:160]} args={json.dumps(t.get('inputSchema', {}).get('properties', {}))[:300]}"
                         for t in listed) or "no tools"
    result = stop.waiting(live.request, "tools/call", {"name": tool, "arguments": arguments or {}})
    text = "\n".join(c.get("text", f"[{c.get('type')}]") for c in result.get("content", []))
    return ("error: " if result.get("isError") else "") + text[:MAX_OUTPUT]
