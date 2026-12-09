"""scripts/supabase/migration_dry_run.py: pairing, naming, uniqueness and destructive-statement checks.

Every test builds its own migration directory under tmp_path. No test reads the real pending directory,
and none opens a socket: the network is blocked for the whole module.
"""

from __future__ import annotations

import importlib.util
import socket
import sys
from pathlib import Path

import pytest

SCRIPT = Path(__file__).resolve().parents[3] / "scripts" / "supabase" / "migration_dry_run.py"
VERSION_A = "20261210000000"
VERSION_B = "20261211000000"


def _load():
    spec = importlib.util.spec_from_file_location("migration_dry_run", SCRIPT)
    mod = importlib.util.module_from_spec(spec)
    sys.modules["migration_dry_run"] = mod
    spec.loader.exec_module(mod)
    return mod


mdr = _load()


@pytest.fixture(autouse=True)
def _no_network(monkeypatch):
    def _refuse(*args, **kwargs):
        raise AssertionError("migration_dry_run must not open a network connection")

    monkeypatch.setattr(socket, "socket", _refuse)
    monkeypatch.setattr(socket, "create_connection", _refuse)
    monkeypatch.setattr(socket, "getaddrinfo", _refuse)


def _write(directory: Path, name: str, body: str = "create table public.t (id int);\n") -> None:
    directory.mkdir(parents=True, exist_ok=True)
    (directory / name).write_text(body, encoding="utf-8")


def _pair(directory: Path, version: str = VERSION_A, name: str = "model_registry") -> None:
    """A forward file and its rollback. The rollback drops a table, so it carries a backup note."""
    _write(directory, f"{version}_{name}.sql")
    _write(
        directory,
        f"{version}_{name}.down.sql",
        "-- backup: supabase-schema-20261209T110518Z.sql\ndrop table if exists public.t;\n",
    )


def _scan(directory: Path):
    return mdr.scan_directory(directory)


def _messages(directory: Path) -> list[str]:
    return [f.render() for f in _scan(directory).findings]


# --- pairing and naming -------------------------------------------------------------------------


def test_clean_pair_has_no_findings(tmp_path):
    _pair(tmp_path)
    result = _scan(tmp_path)
    assert result.findings == []
    assert result.forward == [f"{VERSION_A}_model_registry.sql"]
    assert result.down == [f"{VERSION_A}_model_registry.down.sql"]


def test_forward_without_rollback_is_flagged(tmp_path):
    _write(tmp_path, f"{VERSION_A}_model_registry.sql")
    assert any("missing rollback file" in m and ".down.sql" in m for m in _messages(tmp_path))


def test_rollback_without_forward_is_flagged(tmp_path):
    _write(tmp_path, f"{VERSION_A}_orphan.down.sql", "-- backup: ref\nselect 1;\n")
    assert any("rollback file has no forward migration" in m for m in _messages(tmp_path))


def test_rollback_with_different_name_does_not_pair(tmp_path):
    _write(tmp_path, f"{VERSION_A}_one.sql")
    _write(tmp_path, f"{VERSION_A}_two.down.sql")
    messages = _messages(tmp_path)
    assert any("missing rollback file" in m for m in messages)
    assert any("rollback file has no forward migration" in m for m in messages)


@pytest.mark.parametrize(
    "name",
    [
        "model_registry.sql",
        "2026121000000_model_registry.sql",
        "20261210000000-model-registry.sql",
        "20261210000000_ModelRegistry.sql",
        "20261210000000_model_registry.SQL",
    ],
)
def test_bad_names_are_flagged(tmp_path, name):
    _write(tmp_path, name)
    assert any("name must be" in m for m in _messages(tmp_path))


@pytest.mark.parametrize("version", ["20261399000000", "20260230000000", "20261210250000"])
def test_impossible_timestamp_is_flagged(tmp_path, version):
    _pair(tmp_path, version=version)
    assert any("is not a valid YYYYMMDDHHMMSS date" in m for m in _messages(tmp_path))


def test_duplicate_version_prefix_is_flagged_on_each_file(tmp_path):
    _pair(tmp_path, version=VERSION_A, name="first")
    _pair(tmp_path, version=VERSION_A, name="second")
    messages = _messages(tmp_path)
    assert sum("shared with" in m for m in messages) == 2


def test_distinct_versions_are_not_duplicates(tmp_path):
    _pair(tmp_path, version=VERSION_A, name="first")
    _pair(tmp_path, version=VERSION_B, name="second")
    assert _messages(tmp_path) == []


def test_non_sql_files_are_skipped_not_checked(tmp_path):
    _pair(tmp_path)
    _write(tmp_path, "NOTES.md", "not a migration\n")
    result = _scan(tmp_path)
    assert result.skipped == ["NOTES.md"]
    assert result.findings == []


def test_invalid_utf8_is_a_finding_not_a_crash(tmp_path):
    _pair(tmp_path)
    (tmp_path / f"{VERSION_B}_bad.sql").write_bytes(b"\xff\xfe select 1;")
    _write(tmp_path, f"{VERSION_B}_bad.down.sql", "-- backup: ref\nselect 1;\n")
    assert any("not valid UTF-8" in m for m in _messages(tmp_path))


# --- destructive statements ----------------------------------------------------------------------


@pytest.mark.parametrize(
    "sql",
    [
        "drop table public.t;",
        "DROP TABLE IF EXISTS public.t;",
        "Drop   Table public.t;",
        "drop policy if exists p on public.t;",
        "alter table public.t drop column email;",
        "ALTER TABLE public.t DROP COLUMN email;",
        "alter table if exists public.t drop email;",
        "alter table public.t drop constraint c, drop column email;",
    ],
)
def test_destructive_statement_without_note_is_flagged(sql):
    assert mdr.find_destructive(sql), sql


@pytest.mark.parametrize(
    "sql",
    [
        "alter table public.t drop constraint t_pkey;",
        "alter table public.t alter column c drop default;",
        "alter table public.t alter column c drop not null;",
        "alter table public.t alter column c drop identity;",
        "alter table public.t add column c int;",
        "create table public.t (id int);",
        "revoke all on public.t from anon;",
    ],
)
def test_non_destructive_statement_is_not_flagged(sql):
    assert mdr.find_destructive(sql) == [], sql


def test_drop_without_note_is_flagged_with_line_number(tmp_path):
    _write(tmp_path, f"{VERSION_A}_x.sql", "select 1;\n\ndrop table public.t;\n")
    _write(tmp_path, f"{VERSION_A}_x.down.sql", "-- backup: ref\nselect 1;\n")
    messages = _messages(tmp_path)
    assert f"{VERSION_A}_x.sql: line 3 drops a table without a preceding backup note" in messages[0]


def test_note_before_drop_clears_it(tmp_path):
    _write(tmp_path, f"{VERSION_A}_x.sql", "-- backup: supabase-schema-20261209T110518Z.sql\ndrop table public.t;\n")
    _write(tmp_path, f"{VERSION_A}_x.down.sql", "-- backup: ref\nselect 1;\n")
    assert _messages(tmp_path) == []


def test_note_after_drop_does_not_clear_it(tmp_path):
    _write(tmp_path, f"{VERSION_A}_x.sql", "drop table public.t;\n-- backup: ref\n")
    _write(tmp_path, f"{VERSION_A}_x.down.sql", "-- backup: ref\nselect 1;\n")
    assert any("drops a table" in m for m in _messages(tmp_path))


@pytest.mark.parametrize("note", ["-- backup:", "-- backup:   ", "--backup: "])
def test_empty_note_does_not_count(tmp_path, note):
    _write(tmp_path, f"{VERSION_A}_x.sql", f"{note}\ndrop table public.t;\n")
    _write(tmp_path, f"{VERSION_A}_x.down.sql", "-- backup: ref\nselect 1;\n")
    assert any("drops a table" in m for m in _messages(tmp_path))


def test_note_covers_only_its_own_file(tmp_path):
    _write(tmp_path, f"{VERSION_A}_x.sql", "-- backup: ref\ndrop table public.t;\n")
    _write(tmp_path, f"{VERSION_A}_x.down.sql", "-- backup: ref\nselect 1;\n")
    _write(tmp_path, f"{VERSION_B}_y.sql", "drop policy p on public.t;\n")
    _write(tmp_path, f"{VERSION_B}_y.down.sql", "-- backup: ref\nselect 1;\n")
    messages = _messages(tmp_path)
    assert len(messages) == 1 and f"{VERSION_B}_y.sql" in messages[0]


def test_rollback_file_is_scanned_too(tmp_path):
    _write(tmp_path, f"{VERSION_A}_x.sql", "select 1;\n")
    _write(tmp_path, f"{VERSION_A}_x.down.sql", "drop table public.t;\n")
    messages = _messages(tmp_path)
    assert len(messages) == 1 and f"{VERSION_A}_x.down.sql" in messages[0]


@pytest.mark.parametrize(
    "sql",
    [
        "-- drop table public.t;\nselect 1;",
        "/* drop table public.t; */\nselect 1;",
        "/*\n drop policy p on public.t;\n*/ select 1;",
        "select 'drop table public.t';",
        "select 'it''s fine; drop table public.t';",
        "comment on table public.t is 'do not drop table public.t';",
        'select "drop table" from public.t;',
    ],
)
def test_commented_or_quoted_text_is_not_a_statement(sql):
    assert mdr.find_destructive(sql) == [], sql


def test_line_numbers_survive_multiline_comments_and_strings():
    sql = "/* one\ntwo\nthree */\nselect 'a\nb';\ndrop table public.t;\n"
    assert mdr.find_destructive(sql) == [(6, "table")]


def test_dollar_quoted_body_is_scanned_as_code(tmp_path):
    body = "create function public.f() returns void language plpgsql as $$ begin drop table public.t; end $$;\n"
    _write(tmp_path, f"{VERSION_A}_f.sql", body)
    _write(tmp_path, f"{VERSION_A}_f.down.sql", "-- backup: ref\nselect 1;\n")
    assert any("drops a table" in m for m in _messages(tmp_path))


def test_multiple_findings_are_reported_in_line_order():
    hits = mdr.find_destructive("drop policy p on t;\nalter table t drop column c;\ndrop table t;\n")
    assert [kind for _, kind in hits] == ["policy", "column", "table"]


# --- command line -------------------------------------------------------------------------------


def test_cli_exits_zero_on_clean_directory(tmp_path, capsys):
    _pair(tmp_path)
    assert mdr.main(["--dir", str(tmp_path)]) == 0
    assert "0 finding(s)" in capsys.readouterr().out


def test_cli_exits_one_and_names_the_file_on_findings(tmp_path, capsys):
    _write(tmp_path, f"{VERSION_A}_x.sql", "drop table public.t;\n")
    assert mdr.main(["--dir", str(tmp_path)]) == 1
    out = capsys.readouterr().out
    assert f"{VERSION_A}_x.sql: line 1" in out


def test_cli_exits_two_on_missing_directory(tmp_path, capsys):
    assert mdr.main(["--dir", str(tmp_path / "absent")]) == 2
    assert "is not a directory" in capsys.readouterr().err
