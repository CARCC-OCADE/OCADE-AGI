"""Which tool categories work here, and through what: a direct key, a local backend, or the
self-hosted tool gateway (``tools.managed_tool_gateway``)."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Dict, Iterable, Optional, Set

from ocade_cli.config import get_env_value, load_config
from tools.managed_tool_gateway import is_managed_tool_gateway_ready
from utils import is_truthy_value
from tools.tool_backend_helpers import (
    coerce_modal_mode, MANAGED_PROVIDER, fal_key_is_configured, has_direct_modal_credentials, managed_tools_enabled, normalize_browser_cloud_provider,
    resolve_modal_backend_state, resolve_openai_audio_api_key
)


_DEFAULT_PLATFORM_TOOLSETS = {"cli": "ocade-cli"}


@dataclass(frozen=True)
class _FeatureSpec:
    """Per-feature parameters shared by the status, defaults and Tool Gateway offer surfaces."""

    label: str
    included_by_default: bool
    gateway: str  # managed gateway probed for readiness (video rides image's fal-queue)
    section_field: Optional[tuple[str, str]] = None  # config (section, selection field); None = no selection


_FEATURES: dict[str, _FeatureSpec] = {
    "web": _FeatureSpec("Web tools", True, "firecrawl", ("web", "backend")),
    "image_gen": _FeatureSpec("Image generation", True, "fal-queue", ("image_gen", "provider")),
    "video_gen": _FeatureSpec("Video generation", False, "fal-queue", ("video_gen", "provider")),
    "tts": _FeatureSpec("OpenAI TTS", True, "openai-audio", ("tts", "provider")),
    "stt": _FeatureSpec("Speech-to-text", True, "openai-audio", ("stt", "provider")),
    "browser": _FeatureSpec("Browser automation", True, "browser-use", ("browser", "cloud_provider")),
    "modal": _FeatureSpec("Modal execution", False, "modal"),
}

_FEATURE_ORDER = tuple(_FEATURES)
_GATEWAY_SECTION_FIELDS = {k: s.section_field for k, s in _FEATURES.items() if s.section_field}


def _uses_gateway(section: object) -> bool:
    """True when a config section explicitly opts into the gateway (legacy ``use_gateway: true``)."""
    return isinstance(section, dict) and is_truthy_value(section.get("use_gateway"), default=False)


def _selected_provider(section: object, name_key: str = "provider") -> Optional[str]:
    """Stored provider for a section (``read_selection`` semantics): ``MANAGED_PROVIDER`` for the managed
    selection (stored ``gateway`` or legacy ``use_gateway: true``), a vendor name for BYOK, else None."""
    if not isinstance(section, dict):
        return None
    if _uses_gateway(section):
        return MANAGED_PROVIDER
    value = section.get(name_key)
    return None if value is None else (str(value).strip().lower() or None)


@dataclass(frozen=True)
class ToolFeatureState:
    key: str
    label: str
    included_by_default: bool
    available: bool
    active: bool
    managed: bool
    direct_override: bool
    toolset_enabled: bool
    current_provider: str = ""
    explicit_configured: bool = False


@dataclass(frozen=True)
class ToolFeatures:
    gateway_configured: bool
    features: dict[str, ToolFeatureState]

    def __getattr__(self, name: str) -> ToolFeatureState:  # ``features.web`` -> per-key state
        if name in _FEATURE_ORDER:
            return self.features[name]
        raise AttributeError(name)

    def items(self) -> Iterable[ToolFeatureState]:
        return (self.features[key] for key in _FEATURE_ORDER)


def _section(config: dict[str, object], key: str) -> dict[str, object]:
    """``config[key]`` when it is a dict, else ``{}`` (read-only view)."""
    value = config.get(key)
    return value if isinstance(value, dict) else {}


def _norm(value: object, default: str = "") -> str:
    return str(value or default).strip().lower()


def _toolset_enabled(config: dict[str, object], toolset_key: str) -> bool:
    """True when some platform's configured toolsets cover every tool of ``toolset_key``."""
    from tools.toolsets import resolve_toolset

    platform_toolsets = config.get("platform_toolsets")
    if not isinstance(platform_toolsets, dict) or not platform_toolsets:
        platform_toolsets = {"cli": [_DEFAULT_PLATFORM_TOOLSETS["cli"]]}
    target_tools = set(resolve_toolset(toolset_key))
    if not target_tools:
        return False
    from ocade_cli.toolset_validation import parse_platform_toolsets_value
    for platform, raw_toolsets in platform_toolsets.items():
        toolset_names = list(parse_platform_toolsets_value(raw_toolsets) or [])
        if not toolset_names:
            toolset_names = [t for t in (_DEFAULT_PLATFORM_TOOLSETS.get(platform),) if t]
        available_tools: set[str] = set()
        for toolset_name in toolset_names:
            if isinstance(toolset_name, str) and toolset_name:
                try:
                    available_tools.update(resolve_toolset(toolset_name))
                except Exception:
                    continue
        if target_tools.issubset(available_tools):
            return True
    return False


def _has_browser_harness() -> bool:
    """browser_exec's engine (browser-harness, a core venv dependency) is importable: the only local
    requirement for a cloud browser provider, which hosts its own Chromium."""
    from tools.browser_use_cli import _find_cli

    return _find_cli() is not None


def _local_browser_runnable(browser_cfg: dict[str, object]) -> bool:
    """True when the *local* browser would actually start: browser-harness plus the engine it attaches
    to — ``lightpanda serve`` when ``browser.engine`` selects it, else a Chromium the launcher can run."""
    if not _has_browser_harness():
        return False
    if str(browser_cfg.get("engine") or "auto").strip().lower() == "lightpanda":
        return True
    from ocade_cli.browser_runtime import chromium_executable

    return chromium_executable() is not None


# kind -> (default provider, provider -> display label)
_PROVIDER_LABELS = {
    "browser": ("local", {
        "browserbase": "Browserbase", "browser-use": "Browser Use", "firecrawl": "Firecrawl",
        "local": "Local browser",
    }),
    "tts": ("edge", {
        "openai": "OpenAI TTS", "elevenlabs": "ElevenLabs", "edge": "Edge TTS", "xai": "xAI TTS",
        "mistral": "Mistral Voxtral TTS", "neutts": "NeuTTS",
    }),
    "stt": ("local", {
        "openai": "OpenAI Whisper", "groq": "Groq Whisper", "mistral": "Mistral Voxtral Transcribe",
        "local": "Local faster-whisper",
    }),
}


def _provider_label(kind: str, current_provider: str) -> str:
    default, mapping = _PROVIDER_LABELS[kind]
    return mapping.get(current_provider or default, current_provider or mapping[default])


def _local_stt_backend_available() -> bool:
    """True when faster-whisper imports or a custom local STT command is configured."""
    if get_env_value("OCADE_LOCAL_STT_COMMAND"):
        return True
    try:
        from speech.transcription.transcriber import _HAS_FASTER_WHISPER

        return bool(_HAS_FASTER_WHISPER)
    except Exception:
        return False


def _any_env(*names: str) -> bool:
    """True when any of the named env vars (via get_env_value) is set."""
    return any(get_env_value(name) for name in names)


def _state(key: str, **fields) -> ToolFeatureState:
    spec = _FEATURES[key]
    fields.setdefault("direct_override", fields["active"] and not fields["managed"])
    return ToolFeatureState(key, spec.label, spec.included_by_default, **fields)


def _web_feature(web_cfg: dict[str, object], tool_enabled: bool, managed: bool, web_gw: bool, direct_firecrawl: bool) -> ToolFeatureState:
    # Per-capability overrides decide the active search/extract backend independently of web.backend.
    backend, search_backend, extract_backend = (_norm(web_cfg.get(k)) for k in ("backend", "search_backend", "extract_backend"))
    # The MANAGED_PROVIDER selection is serviced by Firecrawl — normalize so downstream vendor checks hold.
    if backend == MANAGED_PROVIDER or web_gw:
        backend = "firecrawl"
    # Direct readiness per vendor; a stored managed selection suppresses direct credentials.
    # Keyless Tavily is opt-in: selecting it writes web.backend (or a per-capability override).
    direct = {
        "exa": _any_env("EXA_API_KEY") and not web_gw,
        "firecrawl": direct_firecrawl,
        "parallel": _any_env("PARALLEL_API_KEY") and not web_gw,
        "tavily": (_any_env("TAVILY_API_KEY") or "tavily" in {backend, search_backend, extract_backend}) and not web_gw,
        "perplexity": _any_env("PERPLEXITY_API_KEY") and not web_gw,
        "searxng": _any_env("SEARXNG_URL"),
    }
    web_managed = managed and (
        (backend == "firecrawl" and not direct_firecrawl) or MANAGED_PROVIDER in {search_backend, extract_backend})
    active = web_managed or direct.get(backend) or direct.get(search_backend) or (extract_backend in ("tavily", "perplexity") and direct[extract_backend])
    return _state(
        "web", available=bool(managed or any(direct.values())), active=bool(tool_enabled and active),
        managed=web_managed, toolset_enabled=tool_enabled,
        current_provider=backend or search_backend or extract_backend or "",
        explicit_configured=bool(backend or search_backend or extract_backend),
    )


def managed_image_partner(config: dict[str, object]) -> Optional[str]:
    """Partner the image request is dispatched to (``"FAL"``, ``"Krea"`` or ``"Nous Portal"``);
    ``None`` when a direct vendor owns it. Reads the stored values the way the runtime dispatcher
    does, so the label and the route cannot disagree."""
    from tools.image_generation_managed import FAL, KREA, PORTAL, managed_route

    section = _section(config, "image_gen")
    return {FAL: "FAL", KREA: "Krea", PORTAL: "Nous Portal"}.get(
        managed_route(section.get("provider"), section.get("model")))


def _fal_feature(key: str, tool_enabled: bool, direct: bool, managed: bool, selected: Optional[str]) -> ToolFeatureState:
    # image_gen / video_gen: same FAL_KEY, independently gated managed availability.
    fal_managed = tool_enabled and managed and not direct
    if selected not in (None, MANAGED_PROVIDER) or (selected is None and direct):
        label = "FAL"
    else:
        label = "Tool gateway" if (fal_managed or selected == MANAGED_PROVIDER) else ""
    return _state(
        key, available=bool(managed or direct), active=bool(tool_enabled and (fal_managed or direct)),
        managed=fal_managed, toolset_enabled=tool_enabled, current_provider=label,
        explicit_configured=selected is not None or direct,
    )


def _audio_provider(cfg: dict[str, object], default: str, gw: bool) -> str:
    provider = _norm(cfg.get("provider"), default)
    return "openai" if (provider == MANAGED_PROVIDER or gw) else (provider or default)


def _audio_features(
    tts_cfg: dict[str, object], stt_cfg: dict[str, object], tts_tool_enabled: bool,
    managed: dict[str, bool], selected: dict[str, Optional[str]], use_gateway: dict[str, bool],
) -> tuple[ToolFeatureState, ToolFeatureState]:
    tts_gw, stt_gw = use_gateway["tts"], use_gateway["stt"]
    # STT default is "local" (faster-whisper, needs a pip install); Nous subscribers are routed to the
    # managed audio gateway by apply_nous_managed_defaults. The MANAGED_PROVIDER selection is serviced by OpenAI
    # — normalize so downstream vendor checks hold.
    tts_current = _audio_provider(tts_cfg, "edge", tts_gw)
    stt_current = _audio_provider(stt_cfg, "local", stt_gw)
    # Whisper reuses the TTS audio key (VOICE_TOOLS_OPENAI_KEY, falling back to OPENAI_API_KEY).
    audio_key = bool(resolve_openai_audio_api_key())
    direct_openai_tts, direct_openai_stt = audio_key and not tts_gw, audio_key and not stt_gw
    tts_available = bool({
        "edge": True, "neutts": True, "openai": managed["tts"] or direct_openai_tts,
        "elevenlabs": _any_env("ELEVENLABS_API_KEY") and not tts_gw, "mistral": _any_env("MISTRAL_API_KEY"),
    }.get(tts_current, False))
    tts = _state(
        "tts", available=tts_available, active=bool(tts_tool_enabled and tts_available),
        managed=tts_tool_enabled and tts_current == "openai" and managed["tts"] and not direct_openai_tts,
        toolset_enabled=tts_tool_enabled, current_provider=_provider_label("tts", tts_current),
        # Mirrors the stored selection so status/picker markers stay in lockstep with dispatch.
        explicit_configured=selected["tts"] is not None and selected["tts"] != "edge",
    )
    # STT isn't a model-callable tool (the gateway voice middleware calls it on every inbound voice
    # message): "enabled" whenever a usable provider is configured, toolset_enabled reported True so
    # status never flags it "tool disabled".
    stt_available = bool({
        "local": _local_stt_backend_available() and not stt_gw, "openai": managed["stt"] or direct_openai_stt,
        "groq": _any_env("GROQ_API_KEY") and not stt_gw, "mistral": _any_env("MISTRAL_API_KEY") and not stt_gw,
    }.get(stt_current, False))
    stt = _state(
        "stt", available=stt_available, active=stt_available, toolset_enabled=True,
        managed=stt_current == "openai" and managed["stt"] and not direct_openai_stt,
        current_provider=_provider_label("stt", stt_current), explicit_configured=selected["stt"] is not None,
    )
    return tts, stt


def _browser_feature(
    browser_cfg: dict[str, object], tool_enabled: bool, managed: bool, browser_gw: bool, direct_firecrawl: bool,
) -> ToolFeatureState:
    """Resolve browser availability using the same precedence as runtime."""
    explicit = "cloud_provider" in browser_cfg
    provider = normalize_browser_cloud_provider(browser_cfg.get("cloud_provider") if explicit else None)
    if provider == MANAGED_PROVIDER or browser_gw:
        provider = "browser-use"
    direct_browserbase = bool(get_env_value("BROWSERBASE_API_KEY") and get_env_value("BROWSERBASE_PROJECT_ID")) and not browser_gw
    direct_browser_use = _any_env("BROWSER_USE_API_KEY") and not browser_gw
    local_available = _has_browser_harness()
    local_runnable = _local_browser_runnable(browser_cfg)
    browser_use_managed = bool(tool_enabled and local_available and managed and not direct_browser_use)

    if explicit:
        cloud_available = {
            "browserbase": local_available and direct_browserbase,
            "browser-use": local_available and (managed or direct_browser_use), "firecrawl": local_available and direct_firecrawl,
        }
        current = provider if provider in cloud_available else "local"
        available = bool(cloud_available.get(current, local_runnable))
        managed_now = browser_use_managed if current == "browser-use" else False
    elif managed or direct_browser_use:
        current, available, managed_now = "browser-use", bool(local_available), browser_use_managed
    elif direct_browserbase:
        current, available, managed_now = "browserbase", bool(local_available), False
    else:
        current, available, managed_now = "local", bool(local_runnable), False
    return _state(
        "browser", available=available, active=bool(tool_enabled and available), managed=managed_now,
        toolset_enabled=tool_enabled, current_provider=_provider_label("browser", current), explicit_configured=explicit,
    )


def _modal_feature(terminal_cfg: dict[str, object], tool_enabled: bool, managed: bool, managed_tools_flag: bool) -> ToolFeatureState:
    terminal_backend = _norm(terminal_cfg.get("backend"), "local")
    modal_mode = coerce_modal_mode(terminal_cfg.get("modal_mode"))
    direct_modal = has_direct_modal_credentials()
    modal_state = resolve_modal_backend_state(modal_mode, has_direct=direct_modal, managed_ready=managed, managed_enabled=managed_tools_flag)
    is_modal = terminal_backend == "modal"
    # A non-modal terminal backend, or a resolved managed/direct selection, is always "available";
    # otherwise report what the mode could use.
    selected = modal_state["selected_backend"] if is_modal else None
    if not is_modal or selected in ("managed", "direct"):
        available, active = True, bool(tool_enabled)
        managed_now = selected == "managed" and bool(tool_enabled)
        direct_override = is_modal and selected == "direct" and bool(tool_enabled)
    else:
        managed_now = direct_override = active = False
        available = bool({"managed": managed, "direct": direct_modal}.get(modal_mode, managed or direct_modal))
    return _state(
        "modal", available=available, active=active, managed=managed_now, direct_override=direct_override,
        toolset_enabled=tool_enabled, current_provider="Modal" if is_modal else terminal_backend or "local",
        explicit_configured=is_modal,
    )


def get_tool_features(config: Optional[dict[str, object]] = None) -> ToolFeatures:
    if config is None:
        config = load_config() or {}
    gateway_configured = managed_tools_enabled()
    enabled = {key: _toolset_enabled(config, key) for key in ("web", "image_gen", "video_gen", "tts", "browser", "terminal")}
    # Stored selections (strict model): MANAGED_PROVIDER = managed gateway; vendor name = that vendor direct;
    # None = never configured (autodetect). Lockstep with tool_backend_helpers.read_selection: a
    # merged ``stt.provider: local`` here means the raw file holds it — a genuine selection.
    selected = {
        key: _selected_provider(_section(config, section_key), field)
        for key, (section_key, field) in _GATEWAY_SECTION_FIELDS.items()
    }
    use_gateway = {key: value == MANAGED_PROVIDER for key, value in selected.items()}
    # Managed availability per feature. A stored VENDOR selection pins the category to direct
    # credentials — managed availability must not light it up (the runtime errors, not reroutes).
    # Features without a config selection field (modal) have no pin and read as unselected.
    managed = {
        key: (
            is_managed_tool_gateway_ready(spec.gateway)
            and (selected.get(key) is None or use_gateway.get(key, False))
        )
        for key, spec in _FEATURES.items()
    }
    direct_firecrawl = _any_env("FIRECRAWL_API_KEY", "FIRECRAWL_API_URL") and not use_gateway["web"]
    fal_configured = fal_key_is_configured()
    tts, stt = _audio_features(_section(config, "tts"), _section(config, "stt"), enabled["tts"], managed, selected, use_gateway)

    def _fal(key: str) -> ToolFeatureState:
        return _fal_feature(key, enabled[key], fal_configured and not use_gateway[key], managed[key], selected[key])

    features = {  # insertion order == _FEATURE_ORDER
        "web": _web_feature(_section(config, "web"), enabled["web"], managed["web"], use_gateway["web"], direct_firecrawl),
        "image_gen": _fal("image_gen"),
        "video_gen": _fal("video_gen"),
        "tts": tts,
        "stt": stt,
        "browser": _browser_feature(
            _section(config, "browser"), enabled["browser"], managed["browser"], use_gateway["browser"], direct_firecrawl,
        ),
        "modal": _modal_feature(_section(config, "terminal"), enabled["terminal"], managed["modal"], gateway_configured),
    }
    return ToolFeatures(gateway_configured=gateway_configured, features=features)
