"""The browse deadline also covers connection durability setup before DDL."""
import sqlite3

import pytest

from persistence.sqlite.admin import _reconcile
from persistence.sqlite._state import repair


def test_durability_setup_is_interrupted_before_browse_transaction(tmp_path, monkeypatch):
    path = tmp_path / "state.db"
    with sqlite3.connect(path) as conn:
        conn.execute("CREATE TABLE kept(value TEXT)")
        conn.execute("INSERT INTO kept VALUES ('history')")
    now = [0.0]
    budget = _reconcile._Budget(3)
    budget._clock = lambda: now[0]
    budget.deadline = 3.0
    interrupted = []

    def delayed_durability_setup(conn):
        now[0] = 4.0
        try:
            conn.execute(
                "WITH RECURSIVE n(x) AS (VALUES(1) UNION ALL "
                "SELECT x+1 FROM n WHERE x<10000) SELECT sum(x) FROM n"
            ).fetchone()
        except sqlite3.OperationalError as exc:
            interrupted.append(str(exc))
        return False

    monkeypatch.setattr(repair, "_reapply_durability_barriers", delayed_durability_setup)
    with pytest.raises(_reconcile.BrowseBudgetExceeded):
        _reconcile._apply_additive_schema(path, budget)
    assert interrupted == ["interrupted"]
    with sqlite3.connect(path) as conn:
        assert conn.execute("SELECT value FROM kept").fetchall() == [("history",)]
