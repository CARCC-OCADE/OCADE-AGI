"""The universal tools: a shell command and a local stdio MCP server."""

import platform
import sys
import textwrap

from ocade_companion import command, tools

WINDOWS = platform.system() == "Windows"


def test_run_command_runs_in_the_workspace(tmp_path):
    tools.use_workspace(str(tmp_path))
    out = command.run_command("echo नमस्ते > made.txt; cat made.txt")  # bash and PowerShell
    assert out.startswith("exit 0") and "नमस्ते" in out and (tmp_path / "made.txt").exists()
    assert command.run_command("exit 3").startswith("exit 3")


def test_mcp_lists_and_calls_a_local_server(tmp_path):
    tools.use_workspace(str(tmp_path))
    server = tmp_path / "server.py"
    server.write_text(textwrap.dedent('''
        import json, sys
        for line in sys.stdin:
            m = json.loads(line)
            if "id" not in m:
                continue
            if m["method"] == "initialize":
                r = {"protocolVersion": "2025-06-18", "capabilities": {}, "serverInfo": {"name": "t", "version": "1"}}
            elif m["method"] == "tools/list":
                r = {"tools": [{"name": "add", "description": "adds", "inputSchema": {"properties": {"a": {}, "b": {}}}}]}
            else:
                a = m["params"]["arguments"]
                r = {"content": [{"type": "text", "text": str(a["a"] + a["b"])}]}
            print("log line that is not json", flush=True)
            print(json.dumps({"jsonrpc": "2.0", "id": m["id"], "result": r}), flush=True)
    '''))
    cmd = f'"{sys.executable}" "{server}"'
    assert "add: adds" in command.mcp(cmd)
    assert command.mcp(cmd, "add", {"a": 2, "b": 3}) == "5"
    ok, out = tools.run("mcp", {"server": cmd, "tool": "add", "arguments": {"a": 1, "b": 1}})
    assert ok and out.startswith("2")


def test_open_windows_lists_titles_from_wmctrl(monkeypatch):
    from ocade_companion import screen

    monkeypatch.setattr(screen, "SYSTEM", "Linux")
    monkeypatch.setattr("shutil.which", lambda name: "/usr/bin/wmctrl")

    class Done:
        stdout = "0x1  0 host Mozilla Firefox\n0x2  0 host Blender\n0x3  0 host Blender\n0x4  0 host Desktop\n"

    assert screen.open_windows(run=lambda *a, **k: Done()) == ["Mozilla Firefox", "Blender"]


def test_a_terminal_task_runs_the_command_directly_and_reports_its_output(tmp_path, monkeypatch):
    from ocade_companion import agent

    tools.use_workspace(str(tmp_path))
    reports = []
    monkeypatch.setattr(agent, "call", lambda route, body, token: reports.append((route, body)) or {})
    task = {"id": "t1", "goal": "echo from-the-web", "scope": ["terminal:cmd" if WINDOWS else "terminal:sh"]}
    status, out = agent.run_task("tok", task)
    assert status == "done" and "from-the-web" in out and out.startswith("exit 0")
    assert reports == [("report", {"task_id": "t1", "status": "done", "result": out})]
    assert agent.terminal_shell({"scope": ["terminal:evil"]}) == ""
    assert agent.terminal_shell({"scope": ["Excel"]}) == ""
