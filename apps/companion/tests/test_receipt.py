"""Proof receipts: each computer task leaves a checkable record in the workspace."""

from __future__ import annotations

import hashlib
import json

import pytest

from ocade_companion import agent, tools


@pytest.fixture
def workspace(tmp_path):
    tools.use_workspace(str(tmp_path))
    yield tmp_path
    tools._chosen.clear()


def test_a_task_writes_a_receipt_with_file_fingerprints(workspace, monkeypatch):
    replies = iter([
        {"parts": [{"functionCall": {"name": "write_file", "args": {"path": "notes.txt", "content": "hello"}}}]},
        {"parts": [{"functionCall": {"name": "finish", "args": {"summary": "notes written"}}}]},
    ])
    monkeypatch.setattr(agent, "_plan", lambda *a: next(replies))
    monkeypatch.setattr(agent, "call", lambda *a, **k: {})
    status, result = agent.run_task("t", {"id": "task-9", "goal": "write notes"}, log=lambda *_: None)
    assert status == "done"
    assert result.endswith("Proof receipt: receipts/task-9.json in the OCADE workspace.")
    proof = json.loads((workspace / "receipts" / "task-9.json").read_text())
    assert proof["goal"] == "write notes" and proof["status"] == "done"
    assert [s["action"] for s in proof["steps"]] == ["write_file"]
    assert proof["files"] == {"notes.txt": hashlib.sha256(b"hello").hexdigest()}
    body = {k: v for k, v in proof.items() if k != "fingerprint"}
    assert proof["fingerprint"] == hashlib.sha256(json.dumps(body, sort_keys=True).encode()).hexdigest()
