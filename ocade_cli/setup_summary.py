"""Setup-completion summary (tool availability + "Setup Complete!" banner). setup.py names are
resolved through the module object so test patches on ``ocade_cli.setup.<name>`` take effect."""

import logging
from tools import tool_backend_helpers

logger = logging.getLogger("ocade_cli.setup")

# provider -> (label, env vars: any one set means available; empty = always).
# Local engines are (label, module, hint) and must be importable.
_TTS_SUMMARY_ROWS = {
    "elevenlabs": ("ElevenLabs", ("ELEVENLABS_API_KEY",)),
    "openai": ("OpenAI", ("VOICE_TOOLS_OPENAI_KEY", "OPENAI_API_KEY")),
    "minimax": ("MiniMax", ("MINIMAX_API_KEY",)), "mistral": ("Mistral Voxtral", ("MISTRAL_API_KEY",)),
    "gemini": ("Google Gemini", ("GEMINI_API_KEY", "GOOGLE_API_KEY")),
    "neutts": ("NeuTTS", "neutts", "run 'ocade setup tts'"),
    "kittentts": ("KittenTTS", "kittentts", "run 'ocade setup tts'")}
_TTS_SUMMARY_DEFAULT = ("Edge TTS", ())
_STT_SUMMARY_ROWS = {
    "openai": ("OpenAI", ("VOICE_TOOLS_OPENAI_KEY", "OPENAI_API_KEY")), "groq": ("Groq Whisper", ("GROQ_API_KEY",)),
    "elevenlabs": ("ElevenLabs Scribe", ("ELEVENLABS_API_KEY",)), "xai": ("xAI", ()),
    "deepinfra": ("DeepInfra", ("DEEPINFRA_API_KEY",))}
_STT_SUMMARY_DEFAULT = ("Local Whisper", "faster_whisper", "run 'ocade tools' → Speech-to-Text")

# Browser "missing" hint keyed by the configured provider; anything else gets the generic hint.
_BROWSER_MISSING_HINTS = {
    "Browserbase": "BROWSERBASE_API_KEY/BROWSERBASE_PROJECT_ID",
    "Browser Use": "BROWSER_USE_API_KEY",
    "Local browser": "Chromium: run 'ocade pm install chromium'"}
_BROWSER_MISSING_DEFAULT = "Chromium (run 'ocade pm install chromium'), or configure Browser Use or Browserbase"
_WEB_MISSING = ("EXA_API_KEY, PARALLEL_API_KEY, FIRECRAWL_API_KEY/FIRECRAWL_API_URL, TAVILY_API_KEY, "
                "PERPLEXITY_API_KEY, KEENABLE_API_KEY, or SEARXNG_URL")

_DONE_BANNER = (
    "┌─────────────────────────────────────────────────────────┐",
    "│              ✓ Setup Complete!                          │",
    "└─────────────────────────────────────────────────────────┘")
# (command, description) rows; the description carries its own alignment padding.
_EDIT_WIZARD_ROWS = (
    ("ocade setup", "          Re-run the full wizard"), ("ocade setup model", "    Change model/provider"),
    ("ocade setup terminal", " Change terminal backend"), ("ocade setup gateway", "  Configure messaging"),
    ("ocade setup tools", "    Configure tool providers"))
_EDIT_CONFIG_ROWS = (
    ("ocade config", "         View current settings"), ("ocade config edit", "    Open config in your editor"),
    ("ocade config set <key> <value>", ""))
_READY_ROWS = (
    ("ocade", "              Start chatting"), ("ocade gateway", "      Start messaging gateway"),
    ("ocade doctor", "       Check for issues"))


def _voice_provider_status(kind: str, provider: str, rows: dict, default: tuple) -> tuple:
    """Summary row for a TTS/STT provider. A keyed provider whose key is missing
    falls through to the default row, matching the runtime fallback."""
    row = rows.get(provider, default)
    if isinstance(row[1], tuple) and row[1] and not any(_setup.get_env_value(v) for v in row[1]):
        row = default
    if isinstance(row[1], tuple):
        return (f"{kind} ({row[0]})", True, None)
    label, module, hint = row
    if _setup._module_installed(module):
        return (f"{kind} ({label}{' local' if kind == 'Text-to-Speech' else ''})", True, None)
    return (f"{kind} ({label} — not installed)", False, hint)


def _first_available_plugin_provider(registry: str, skip: str | None = None):
    """display_name of the first plugin-registered provider in ``agent.<registry>`` that reports
    available (fail-soft: any error means none), skipping ``skip``."""
    try:
        import importlib
        from ocade_cli.plugins import _ensure_plugins_discovered
        _ensure_plugins_discovered()
        for provider in importlib.import_module(f"agent.{registry}").list_providers():
            if provider.name == skip:
                continue
            try:
                if provider.is_available():
                    return provider.display_name
            except Exception:
                continue
    except Exception:
        pass
    return None


# ---- tool_status row builders: each takes the config and returns a (name, available, hint)
# row or None (row omitted). Evaluated in _TOOL_ROW_BUILDERS order.

def _env_any(*names: str) -> bool:
    return any(_setup.get_env_value(name) for name in names)


def _section(config, key: str) -> dict:
    section = config.get(key) if isinstance(config, dict) else None
    return section if isinstance(section, dict) else {}


def _vision_row(config):
    # Use the same runtime resolver as the actual vision tools.
    try:
        from agent.auxiliary_client import get_available_vision_backends
        ok = bool(get_available_vision_backends())
    except Exception:
        ok = False
    return ("Vision (image analysis)", ok, None if ok else "run 'ocade setup' to configure")


def _web_row(config):
    # Web tools (Exa, Parallel, Firecrawl, Tavily, Perplexity, SearXNG): direct credentials only.
    web_cfg = _section(config, "web")
    chosen = [str(web_cfg.get(k) or "").strip().lower() for k in ("backend", "search_backend", "extract_backend")]
    direct = {
        "exa": _env_any("EXA_API_KEY"), "firecrawl": _env_any("FIRECRAWL_API_KEY", "FIRECRAWL_API_URL"),
        "parallel": _env_any("PARALLEL_API_KEY"), "tavily": _env_any("TAVILY_API_KEY") or "tavily" in chosen,
        "perplexity": _env_any("PERPLEXITY_API_KEY"), "searxng": _env_any("SEARXNG_URL"),
    }
    if not any(direct.values()):
        return ("Web Search & Extract", False, _WEB_MISSING)
    current = next((c for c in chosen if c), "")
    return (f"Web Search & Extract ({current})" if current else "Web Search & Extract", True, None)


_BROWSER_LABELS = {"browserbase": "Browserbase", "browser-use": "Browser Use", "firecrawl": "Firecrawl",
                   "local": "Local browser"}


def _browser_row(config):
    # Browser tools (local Chromium, Lightpanda, Browserbase, Browser Use, or Firecrawl).
    from tools.browser_use_cli import _find_cli
    from tools.tool_backend_helpers import normalize_browser_cloud_provider

    browser_cfg = _section(config, "browser")
    harness = _find_cli() is not None
    browserbase = _env_any("BROWSERBASE_API_KEY") and _env_any("BROWSERBASE_PROJECT_ID")
    browser_use = _env_any("BROWSER_USE_API_KEY")
    firecrawl = _env_any("FIRECRAWL_API_KEY", "FIRECRAWL_API_URL")

    def _local_runnable() -> bool:
        if not harness:
            return False
        if str(browser_cfg.get("engine") or "auto").strip().lower() == "lightpanda":
            return True
        from ocade_cli.browser_runtime import chromium_executable
        return chromium_executable() is not None

    if "cloud_provider" in browser_cfg:
        provider = normalize_browser_cloud_provider(browser_cfg.get("cloud_provider"))
        cloud = {"browserbase": browserbase, "browser-use": browser_use, "firecrawl": firecrawl}
        current = provider if provider in cloud else "local"
        available = harness and cloud[current] if current in cloud else _local_runnable()
    elif browser_use:
        current, available = "browser-use", harness
    elif browserbase:
        current, available = "browserbase", harness
    else:
        current, available = "local", _local_runnable()
    label = _BROWSER_LABELS.get(current, current)
    if available:
        return (f"Browser Automation ({label})", True, None)
    return ("Browser Automation", False, _BROWSER_MISSING_HINTS.get(label, _BROWSER_MISSING_DEFAULT))


def _image_gen_row(config):
    # FAL direct, or any plugin-registered provider (OpenAI, etc.)
    from tools.tool_backend_helpers import fal_key_is_configured

    if fal_key_is_configured():
        return ("Image Generation", True, None)
    # Probe plugin-registered providers so OpenAI-only setups don't show as "missing FAL_KEY".
    backend = _first_available_plugin_provider("image_gen_registry", skip="fal")
    if backend:
        return (f"Image Generation ({backend})", True, None)
    return ("Image Generation", False, "FAL_KEY or OPENAI_API_KEY")


def _video_gen_row(config):
    # Opt-in via `ocade tools` → Video Generation. Only show the row when a plugin reports
    # available so we don't badger users who don't care about video gen with a "missing" line.
    backend = _first_available_plugin_provider("video_gen_registry")
    return (f"Video Generation ({backend})", True, None) if backend else None


def _tts_row(config):
    # Configured provider, gated on its key (or local install)
    provider = _setup.cfg_get(config, "tts", "provider", default="edge")
    return _voice_provider_status("Text-to-Speech", provider, _TTS_SUMMARY_ROWS, _TTS_SUMMARY_DEFAULT)


def _stt_row(config):
    provider = _setup.cfg_get(config, "stt", "provider", default="local") or "local"
    return _voice_provider_status("Speech-to-Text", provider, _STT_SUMMARY_ROWS, _STT_SUMMARY_DEFAULT)


def _modal_row(config):
    if _setup.cfg_get(config, "terminal", "backend") == "modal":
        if tool_backend_helpers.has_direct_modal_credentials():
            return ("Modal Execution (direct Modal)", True, None)
        return ("Modal Execution", False, "run 'ocade setup terminal'")
    return None


def _skills_hub_row(config):
    # Late import: ocade_cli.setup is imported by many commands and this pulls in httpx + the
    # skills guard. The .env read keeps a token saved earlier in this wizard run counted; the
    # runtime chain adds GH_TOKEN, `gh auth login` and GitHub App credentials (#121131).
    from tools.skills_hub_github import GitHubAuth

    ok = bool(_setup.get_env_value("GITHUB_TOKEN")) or GitHubAuth().is_authenticated()
    return ("Skills Hub (GitHub)", ok, None if ok else "GITHUB_TOKEN")


def _always_on_rows(config):
    # Terminal (system deps met), task planning (in-memory), skills (bundled + user-created).
    return [("Terminal/Commands", True, None), ("Task Planning (todo)", True, None),
            ("Skills (view, create, edit)", True, None)]


_TOOL_ROW_BUILDERS = (
    _vision_row, _web_row, _browser_row, _image_gen_row, _video_gen_row, _tts_row, _stt_row,
    _modal_row, _skills_hub_row, _always_on_rows)


def _print_cmd_rows(rows):
    """Print (command, description) rows as '   <green cmd><desc>'."""
    for cmd, desc in rows:
        print(f"   {_setup.color(cmd, _setup.Colors.GREEN)}{desc}")


def _print_section_header(title):
    print(_setup.color("─" * 60, _setup.Colors.DIM), end="\n\n")
    print(_setup.color(title, _setup.Colors.CYAN, _setup.Colors.BOLD), end="\n\n")


def _print_setup_summary(config: dict, ocade_home):
    """Print the setup completion summary."""
    from ocade_constants import display_ocade_home as _dhh
    # Provider readiness — the one thing setup must produce. A user who cancelled the API-key
    # prompt mid-wizard used to exit "successfully" with NO working model; say so loudly.
    try:
        from ocade_cli.auth import resolve_provider
        resolve_provider()
    except Exception:
        print()
        _setup.print_warning("No inference provider is configured — Ocade cannot chat yet.")
        _setup._info("  Finish this one step with either of:",
              "    ocade model            (pick any provider/model)",
              "    ocade setup model      (guided provider setup)")

    print()
    _setup.print_header("Tool Availability Summary")

    tool_status = []
    for build in _TOOL_ROW_BUILDERS:
        row = build(config)
        tool_status.extend(row if isinstance(row, list) else [] if row is None else [row])

    available_count = sum(1 for _, avail, _ in tool_status if avail)
    _setup._info(f"{available_count}/{len(tool_status)} tool categories available:", None)
    for name, available, missing_var in tool_status:
        print(f"   {_setup.color('✓', _setup.Colors.GREEN)} {name}" if available else
              f"   {_setup.color('✗', _setup.Colors.RED)} {name} "
              f"{_setup.color(f'(missing {missing_var})', _setup.Colors.DIM)}")
    print()

    if available_count < len(tool_status):
        _setup.print_warning("Some tools are disabled. Run 'ocade setup tools' to configure them,")
        _setup.print_warning(f"or edit {_dhh()}/.env directly to add the missing API keys.")
        print()

    print()
    for line in _DONE_BANNER:
        print(_setup.color(line, _setup.Colors.GREEN))
    print()
    print(_setup.color(f"📁 All your files are in {_dhh()}/:", _setup.Colors.CYAN, _setup.Colors.BOLD), end="\n\n")
    for label, value in (("Settings:", f"  {_setup.get_config_path()}"), ("API Keys:", f"  {_setup.get_env_path()}"),
                         ("Data:", f"      {ocade_home}/cron/, sessions/, logs/")):
        print(f"   {_setup.color(label, _setup.Colors.YELLOW)}{value}")
    print()

    _print_section_header("📝 To edit your configuration:")
    _print_cmd_rows(_EDIT_WIZARD_ROWS)
    print()
    _print_cmd_rows(_EDIT_CONFIG_ROWS)
    print("                          Set a specific value\n\n   Or edit the files directly:")
    for path in (_setup.get_config_path(), _setup.get_env_path()):
        print(f"   {_setup.color(f'nano {path}', _setup.Colors.DIM)}")
    print()

    _print_section_header("🚀 Ready to go!")
    _print_cmd_rows(_READY_ROWS)
    print()


import ocade_cli.setup as _setup
