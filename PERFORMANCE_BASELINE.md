# Performance baseline (Python side)

Measured cold-process timings for the CLI startup path, the agent turn loop, and the
session-resume path. Every number below is a p50 over the stated number of fresh processes.
No figure here is an estimate unless it says so.

## Environment and method

- Host: 4 vCPU Linux, shared with other agent sessions running test suites. The 1-minute load
  average during the runs was 22 to 60, so wall-clock numbers carry heavy noise. CPU time
  (user + sys of the child process, from `getrusage(RUSAGE_CHILDREN)`) is the more stable figure
  and is reported next to wall time. Re-run on an idle host before comparing against a change.
- Interpreter: the checkout's test environment (`python -m pm.build_env --source . --out .venv
  --group dev --group test`), Python 3.14.9.
- `OCADE_HOME` and `OCADE_RUNTIME_DIR` point at a scratch directory, and
  `OCADE_DISABLE_LAZY_INSTALLS=1` is set. Without the latter, `import ocade_bootstrap` started a
  detached default-plugins installer during this pass (observed as a live `pm/worker.py` process),
  which inflates wall time.
- Harness: a loop of `subprocess.run` calls that records wall time and child CPU time per run.

## Cold start: `ocade --help` and imports

| Command (fresh process) | n | p50 wall (ms) | p50 CPU (ms) |
|---|---|---|---|
| `python -c pass` (interpreter floor) | 11 | 71 | 22 |
| `python -m ocade_cli.main --help` | 11 | 1357 (min 605) | 524 |
| `import ocade_cli.main` | 9 | 602 | 229 |
| `import cli` | 7 | 1406 | 578 |
| `import persistence_assembly` | 7 | 314 | 201 |
| `import run_agent` | 7 | 4479 | 1354 |
| `import tools.schemas` | 5 | 3627 | 1280 |
| `import openai` | 5 | 1694 | 728 |

## Agent turn loop (cold process)

One turn of `AIAgent.run_conversation("hello")` against a loopback stub OpenAI-compatible server
(127.0.0.1, SSE streaming). Phases are measured in-process with `perf_counter` inside one fresh
interpreter. n = 5. Wall time only, under the load described above.

| Phase | p50 (ms) | min (ms) | max (ms) |
|---|---|---|---|
| `import run_agent` | 3677 | 3434 | 4326 |
| `AIAgent(...)` construction | 3056 | 1650 | 3458 |
| first `run_conversation` | 3573 | 2398 | 4534 |
| total process | 10605 | 7493 | 11936 |

Construction is dominated by the OpenAI SDK load (`import openai` p50 728 ms CPU). The first turn
is dominated by tool discovery and plugin discovery (see the hot-path inventory).

## Session resume under interruption

Covered by `tests/persistence_sqlite/conversation_store/test_resume_after_interruption.py`
(3 tests, passing). The tests use a real SQLite file. The first writer is left unclosed, which
is how a restarted process sees a transcript whose last tool call never got its result. They
assert that committed rows reload in order, that the dangling tool call is not replayed to the
model, and that the next turn after resume is appended without duplicating history. This is a
behaviour contract, not a timing test.

## Hot-path inventory (what the profiles showed)

Counts come from instrumenting one cold agent turn. Real regex compiles are cache misses in
`re._compile`. Marginal import costs are p50 CPU of `import <base>` versus
`import <base>, <module>`.

Inside this area (paths the performance work owns):

- `ocade --help` spends a large share of its CPU in the eager imports of the config and redaction
  stack and in the parser build (cProfile: `_build_cli_parser` about 0.73 s of a 1.26 s `main()`
  under profiler overhead). Each candidate module checked on the `--help` path (`process_identity`,
  `profiles_run_elsewhere`, `old_updater_main`, `update_receipt`, `subcommands.cron`,
  `profile_cmd`, `main_tui_launch`) measured within noise (under 6 ms CPU marginal each). None
  was made lazy.
- `ocade_cli.model_setup_flows*` is imported at the top of `ocade_cli/main.py` and costs about
  21 ms CPU marginal. It is not made lazy because tests monkeypatch `ocade_cli.main._model_flow_*`
  names, and the dispatch lambdas resolve those names as module globals. Making it lazy means
  reworking that dispatch, for roughly 20 ms.

Outside this area (recorded for the owning areas, not edited here):

- `plugins/dashboard_auth/basic/__init__.py:118` computes `_DUMMY_HASH = hash_password(...)` at
  import time. That is one scrypt (N=2^14, r=8) per import, about 30 ms CPU (estimated: scrypt
  alone p50 57 ms CPU against about 25 ms for the bare interpreter). Plugin discovery imports it
  on every process start. Making it a lazily cached value keeps the constant-time verify path.
- `approval/detection/patterns.py:868` (133 compiles) and `tools/skills_guard.py:559` (132
  compiles) compile their pattern tables at import. Marginal CPU: about 73 ms and about 28 ms.
  `approval/detection/patterns.py` says the precompile is deliberate, so this is a trade-off to
  decide, not a clear bug.
- `agent/redact.py` pulls in 62 module-level pattern compiles plus `asyncio`. Marginal CPU of
  `import agent.redact` is about 80 ms on top of the interpreter floor.
- A cold turn starts 13 subprocesses in total: 5 from `agent/environment_probe.py` (`python3 -c`,
  `python -c`, `python3 -m pip --version`, `pip --version`, the PEP 668 check), 7 git probes from
  `ocade_cli/_subprocess_compat.py` (`git config` x3, `status`, `rev-parse` x2, `log`), and 1
  `uname -p` from `platform.processor()`. Whether each is needed on every process is the owning
  area's call.
- `tools.schemas` runs `discover_builtin_tools()` and plugin discovery at import. This is the
  largest single cost of the turn path: `import tools.schemas` p50 1280 ms CPU.
- About 760 `@dataclass` decorations run during one turn's imports (count from instrumenting
  `dataclasses.dataclass`). `persistence/conversation/messages.py` and `sessions.py` alone show about
  83 ms of self import time each in `-X importtime` (persistence_assembly run, one pass).
- `httpx/_utils.py:186` and `:190` account for 25 real regex compiles per turn. This is third-party
  code.

## Changes in this pass

- Added the resume-under-interruption reliability tests (above).
- No hot-path code was changed. Every candidate in the in-scope list either measured within noise
  or needs a dispatch rework to be lazy, so none qualified for a change on these numbers.

## Reproduce

```bash
export OCADE_HOME=$(mktemp -d) OCADE_RUNTIME_DIR=$(mktemp -d) OCADE_DISABLE_LAZY_INSTALLS=1
python bench.py 11 -- .venv/bin/python -m ocade_cli.main --help
python bench.py 9  -- .venv/bin/python -c "import ocade_cli.main"
python bench.py 7  -- .venv/bin/python -c "import run_agent"
```

`bench.py` is a scratch harness (not committed): it runs the command N times and prints the p50
of wall and child CPU time.
