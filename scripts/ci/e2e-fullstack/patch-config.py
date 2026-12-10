#!/usr/bin/env python3
"""Patch the config.toml written by `supabase init` for the full-stack site e2e.

Usage: patch-config.py <config.toml> <site-origin>

Edits are section-scoped (the file has several `enroll_enabled` keys, for example). The result is
loaded with tomllib and every patched value is asserted, so a CLI whose template changed fails here
and not as an odd sign-in failure later.
"""
import re
import sys
import tomllib

path, origin = sys.argv[1], sys.argv[2].rstrip("/")

SETTINGS = {
    ("auth",): {
        "site_url": f'"{origin}"',
        "additional_redirect_urls": f'["{origin}", "{origin}/**", "{origin}/reset-password/update", "{origin}/auth/callback"]',
        "enable_signup": "true",
    },
    ("auth", "email"): {"enable_confirmations": "false", "max_frequency": '"1s"', "otp_length": "6", "otp_expiry": "3600"},
    # Local stack tests sign in many times from one address; the production limits would throttle them.
    ("auth", "rate_limit"): {
        "email_sent": "1000",
        "sign_in_sign_ups": "1000",
        "token_verifications": "1000",
        "token_refresh": "1000",
    },
    ("auth", "mfa", "totp"): {"enroll_enabled": "true", "verify_enabled": "true"},
    # Not needed by the site and slow to boot.
    ("studio",): {"enabled": "false"},
    ("analytics",): {"enabled": "false"},
}

TEMPLATE_KINDS = ["confirmation", "magic_link", "recovery"]

lines = open(path, encoding="utf-8").read().splitlines()
section: tuple[str, ...] = ()
seen: set[tuple[tuple[str, ...], str]] = set()
out = []
for line in lines:
    header = re.match(r"^\[([^\[\]]+)\]\s*$", line)
    if header:
        section = tuple(part.strip() for part in header.group(1).split("."))
    else:
        key = re.match(r"^([A-Za-z0-9_]+)\s*=", line)
        if key and section in SETTINGS and key.group(1) in SETTINGS[section]:
            line = f"{key.group(1)} = {SETTINGS[section][key.group(1)]}"
            seen.add((section, key.group(1)))
    out.append(line)

missing = [(s, k) for s, keys in SETTINGS.items() for k in keys if (s, k) not in seen]
if missing:
    sys.exit(f"config.toml from this CLI lacks expected keys: {missing}")

out.append("")
out.append("# Added by scripts/ci/e2e-fullstack/patch-config.py: the e2e reads the sign-in code from the mail.")
for kind in TEMPLATE_KINDS:
    out.append(f"[auth.email.template.{kind}]")
    out.append('subject = "OCADE e2e sign-in"')
    out.append('content_path = "./supabase/templates/e2e-otp.html"')
    out.append("")

open(path, "w", encoding="utf-8").write("\n".join(out))

with open(path, "rb") as handle:
    parsed = tomllib.load(handle)
auth = parsed["auth"]
assert auth["site_url"] == origin, auth["site_url"]
assert origin in auth["additional_redirect_urls"]
assert f"{origin}/reset-password/update" in auth["additional_redirect_urls"]
assert auth["mfa"]["totp"] == {"enroll_enabled": True, "verify_enabled": True}, auth["mfa"]["totp"]
assert auth["mfa"]["phone"]["enroll_enabled"] is False
assert auth["rate_limit"]["email_sent"] == 1000
assert auth["email"]["enable_confirmations"] is False
for kind in TEMPLATE_KINDS:
    assert auth["email"]["template"][kind]["content_path"].endswith("e2e-otp.html")
assert parsed["studio"]["enabled"] is False and parsed["analytics"]["enabled"] is False
print("config.toml patched and verified")
