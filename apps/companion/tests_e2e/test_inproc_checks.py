"""Every in-process control check passes against the real companion code."""

from inproc_checks import run_all


def test_all_checks_pass(tmp_path):
    results = run_all(tmp_path / "companion")
    failed = [(n, d) for n, ok, d in results if not ok]
    assert not failed, failed
    assert len(results) >= 6
