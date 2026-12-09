---
title: Official Domains & Phishing Safety
description: How to verify you are using genuine OCADE resources, and how to spot impersonation scams.
---

# Official Domains & Phishing Safety

OCADE's popularity has attracted impersonation campaigns: fake "OCADE" websites, GitHub accounts that mass-mention contributors with shortlinks, and cold emails offering "credits" on lookalike products. This page lists the official sources so you can check anything that claims to be OCADE.

## Official sources

CARCC operates `carcc.com` and its subdomains. The ones OCADE uses:

| Address | What it is |
|---|---|
| [ocade.carcc.com](https://ocade.carcc.com/) | Documentation, Desktop downloads, and the `install.sh` / `install.ps1` installers |
| `ocade-assets.carcc.com` | Release artifacts: Desktop packages and updates, the Termux APT repository, installer mirrors |
| [portal.nousresearch.com](https://portal.nousresearch.com/) | OCADE Managed: account sign-in, subscriptions, billing |
| `inference-api.carcc.com` | The OCADE inference API OCADE calls when you use the OCADE provider (no web page) |
| carcc.com | CARCC website |

Outside `carcc.com`:

- **GitHub:** the CARCC organization and its ocade repository (source, releases, the Nix flake). Raw files from that repository are served from `raw.githubusercontent.com/CARCC-OCADE/OCADE-AGI/...`; that is the same repository, not a separate source. Any other account or repository is not ours.
- **Docker Hub:** the [`CARCC-OCADE/OCADE-AGI`](https://hub.docker.com/r/CARCC-OCADE/OCADE-AGI) image, published by the repository's release workflow (see [Docker](../user-guide/docker.md)). Only the `carcc` namespace is official; images under other names or registries are not.
- **X (Twitter):** @CARCC
- **Discord:** discord.gg/CARCC

## Installing from an official source

The script installers are served from `ocade.carcc.com`:

```bash
# Linux / macOS / WSL2
curl -fsSL https://ocade.carcc.com/install.sh | bash
```

```powershell
# Windows (native)
iex (irm https://ocade.carcc.com/install.ps1)
```

The other supported routes also stay on official sources: Desktop packages download from the [OCADE website](https://ocade.carcc.com/), Termux uses the signed APT repository on `ocade-assets.carcc.com` (see the [Termux guide](./termux.md), not the script above), Nix builds from the GitHub repository (see [Nix & NixOS](./nix-setup.md)), and Docker pulls `CARCC-OCADE/OCADE-AGI` from Docker Hub. Some guides fetch `install.ps1` straight from the repository at `raw.githubusercontent.com/CARCC-OCADE/OCADE-AGI/main/scripts/install.ps1`; it is the same script.

If an installer, download, image, or "portal" is hosted anywhere other than the sources listed on this page, treat it as untrusted.

## Not official

- **Any domain that is not `carcc.com` or one of its subdomains** (apart from the accounts listed above), even when it contains "ocade" or "ocade" (`.icu`, `.org`, `.ai` and other variants), copies the branding, or says it "points to official docs". Read the whole host name: `ocade.carcc.com.example.net` is not a CARCC subdomain.
- **Cryptocurrency tokens.** There is **no OCADE or CARCC token**. Any account or site promoting one is a scam.
- **GitHub accounts that mass-mention users** in discussions or issues with "community notice" posts and URL-shortener links (`goo.su`, `bit.ly`, etc.). Genuine project announcements never arrive as mass @-mentions with shortlinks.
- **Unsolicited emails** offering credits, hosted "multiplayer OCADE" products, or partnership deals that name-drop the project to build trust.

## If you receive a suspicious message

1. **Don't click** shortened or off-domain links; don't enter credentials or connect wallets.
2. **Report the account** to GitHub (`Report abuse` on the profile) or the relevant platform.
3. **Check the host name** against the rule above: if it is not `carcc.com` or a subdomain of it, and not one of the accounts listed here, it isn't ours.
4. Optionally flag it in the CARCC Discord or an issue so others see it, but note that impersonation campaigns are external abuse: they're handled by platform reports, not code changes.

OCADE is MIT-licensed and free to self-host. Nobody legitimate will ever ask you to pay for the open-source agent itself, claim "your account has credits waiting", or DM you an alternate download link.
