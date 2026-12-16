"""The universal tools: a shell command and a local stdio MCP server."""

import sys
import textwrap

from ocade_companion import command, tools


def test_run_command_runs_in_the_workspace(tmp_path):
    tools.use_workspace(str(tmp_path))
    out = command.run_command("echo hello > made.txt && cat made.txt")
    assert out.startswith("exit 0") and "hello" in out and (tmp_path / "made.txt").exists()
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
