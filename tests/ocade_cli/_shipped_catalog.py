"""A stand-in for the checkout's ``plugin-catalog/``: real entry files, parsed by the real loader."""

from pathlib import Path

ENTRIES = {
    "ocade-tag": ("platform", ["FEISHU_APP_ID", "FEISHU_APP_SECRET"]),
    "fluxer-platform": ("platform", ["FLUXER_BOT_TOKEN"]),
    "honcho": ("memory", []),
    "mem0": ("memory", []),
}


def ship(monkeypatch, tmp_path: Path, *names: str) -> None:
    import ocade_cli.plugin_catalog as catalog

    folder = tmp_path / "shipped-catalog"
    folder.mkdir()
    for name in names:
        category, env = ENTRIES[name]
        (folder / f"{name}.yaml").write_text(
            f"name: {name}\nrepo: https://github.com/example/{name}\nsha: {'a' * 40}\ndescription: Stand-in.\n"
            f"maintainer: example\ntier: community\ncategory: {category}\ncapabilities:\n  provides_tools: []\n"
            f"  provides_hooks: []\n  provides_middleware: []\n  requires_env: {env}\n", encoding="utf-8")
    monkeypatch.setattr(catalog, "get_catalog_dir", lambda: folder)
