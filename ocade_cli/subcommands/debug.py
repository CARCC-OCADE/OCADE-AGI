"""``ocade debug`` subcommand parser."""

from __future__ import annotations

import argparse
from typing import Callable


def build_debug_parser(subparsers, *, cmd_debug: Callable) -> None:
    """Attach the ``debug`` subcommand to ``subparsers``."""
    debug_parser = subparsers.add_parser(
        "debug", help="Debug tools — upload logs and system info for support",
        description="Debug utilities for OCADE. Use 'ocade debug share' to "
        "upload an allowlisted debug summary (versions, config key names, error "
        "counts; no log text) to a public paste, or 'ocade debug share --carcc' "
        "to send full redacted logs to private CARCC storage.",
        formatter_class=argparse.RawDescriptionHelpFormatter,
        epilog="""\
Examples:
    ocade debug share              Upload debug report (asks for confirmation)
    ocade debug share --yes        Skip confirmation (for scripts/CI)
    ocade debug share --lines 500  Scan/include more log lines
    ocade debug share --expire 30  Keep dpaste.com fallback pastes for 30 days
    ocade debug share --local      Print report locally (no upload)
    ocade debug share --carcc --no-redact  Send unredacted logs to CARCC storage
    ocade debug share --carcc       Upload to CARCC-internal storage (private)
    ocade debug delete <url>       Delete a previously uploaded paste
""")
    debug_sub = debug_parser.add_subparsers(dest="debug_command")
    share_parser = debug_sub.add_parser(
        "share", help="Upload an allowlisted debug summary to a public paste (full logs: --carcc)")
    share_parser.add_argument(
        "--lines", type=int, default=200,
        help="Log lines per file: scanned for the public summary's error counts, "
            "included verbatim (redacted) with --carcc / --local (default: 200)")
    share_parser.add_argument(
        "--expire", type=int, default=1,
        help="dpaste.com fallback retention in days (minimum 1; default: 1). "
            "paste.rs pastes are always deleted after 6 hours, but if the "
            "upload falls back to dpaste.com the pastes live for this many "
            "days and cannot be deleted.")
    share_parser.add_argument(
        "--local", action="store_true", help="Print the report locally instead of uploading")
    share_parser.add_argument(
        "-y", "--yes", action="store_true",
        help="Skip the confirmation prompt and upload immediately. Required "
            "in non-interactive contexts (scripts/CI); without it, and with "
            "no TTY on stdin, the command refuses rather than upload silently.")
    share_parser.add_argument(
        "--no-redact", action="store_true",
        help="Disable secret redaction of the logs sent with --carcc or printed "
            "with --local (default: redact). The public paste never carries log "
            "text, so this flag cannot put logs there.")
    share_parser.add_argument(
        "--carcc", "--nous", action="store_true",  # --nous: the pre-rename spelling, kept for existing scripts
        help="Upload the debug bundle to CARCC-internal storage (AWS S3) instead "
            "of a public paste service. The bundle is private — viewable only "
            "by CARCC staff (and allowlisted Discord mods) via a Google-login-"
            "gated viewer — and auto-deletes after 14 days. Still force-redacts "
            "secrets unless --no-redact is also passed.")
    delete_parser = debug_sub.add_parser(
        "delete", help="Delete a paste uploaded by 'ocade debug share'")
    delete_parser.add_argument(
        "urls", nargs="*", default=[],
        help="One or more paste URLs to delete (e.g. https://paste.rs/abc123)")
    debug_parser.set_defaults(func=cmd_debug)
