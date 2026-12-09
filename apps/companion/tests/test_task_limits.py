"""Task limits: prompt length, queue size and task id format. The relay denies what is too large, so one
oversized task cannot stall the queue behind it."""

import json

import pytest

from companion.errors import QueueError
from companion.queue import COMPLETED, DENIED, MAX_PROMPT_CHARS, MAX_QUEUED_TASKS, LocalFileTaskQueue, Task
from support import make_harness, status_of


def _write_rows(path, rows):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps({"tasks": rows}), encoding="utf-8")


def _row(task_id, prompt="hello", status="queued"):
    return {"id": task_id, "capability": "chat.run", "prompt": prompt, "created_at": "0",
            "status": status, "reason": ""}


def test_a_prompt_at_the_limit_is_accepted_and_one_past_it_is_refused(state_dir):
    queue = LocalFileTaskQueue(state_dir / "tasks.json")
    queue.add_task("t1", "chat.run", "x" * MAX_PROMPT_CHARS)
    with pytest.raises(QueueError):
        queue.add_task("t2", "chat.run", "x" * (MAX_PROMPT_CHARS + 1))


def test_the_local_queue_refuses_more_queued_tasks_than_the_limit(state_dir):
    queue = LocalFileTaskQueue(state_dir / "tasks.json")
    for n in range(MAX_QUEUED_TASKS):
        queue.add_task(f"t{n}", "chat.run", "hi")
    with pytest.raises(QueueError):
        queue.add_task("one-too-many", "chat.run", "hi")


@pytest.mark.parametrize("task_id", ["../escape", "a b", "", "x" * 65, "t1/claim"])
def test_a_task_id_outside_the_expected_format_is_refused(state_dir, task_id):
    queue = LocalFileTaskQueue(state_dir / "tasks.json")
    with pytest.raises(QueueError):
        queue.add_task(task_id, "chat.run", "hi")
    with pytest.raises(QueueError):
        Task.from_mapping({"id": task_id, "capability": "chat.run", "prompt": "hi"})


def test_a_queued_listing_never_returns_more_than_the_limit(state_dir):
    _write_rows(state_dir / "tasks.json", [_row(f"t{n}") for n in range(MAX_QUEUED_TASKS + 50)])
    queue = LocalFileTaskQueue(state_dir / "tasks.json")

    listed = queue.list_queued()

    assert len(listed) == MAX_QUEUED_TASKS
    assert listed[0].id == "t0", "the oldest tasks are the ones listed"


def test_an_oversized_prompt_is_denied_and_the_task_behind_it_still_runs(state_dir):
    _write_rows(state_dir / "tasks.json", [_row("big", prompt="x" * (MAX_PROMPT_CHARS + 1)), _row("small")])
    queue = LocalFileTaskQueue(state_dir / "tasks.json")
    h = make_harness(state_dir, queue=queue)

    h.relay.poll_once()

    assert status_of(queue, "big") == DENIED
    assert queue.reason_of("big") == "prompt_too_long"
    assert [run["input"] for run in h.engine.started] == ["hello"], "only the small task reaches the engine"
    h.engine.script("run-1", [{"event": "run.completed", "seq": 1}])
    h.relay.pump()
    assert status_of(queue, "small") == COMPLETED
