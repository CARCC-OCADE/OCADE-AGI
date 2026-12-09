<p align="center">

  <img src="assets/banner.png" alt="OCADE" width="100%">

</p>



# OCADE ☤







OCADE is a personal AI agent application maintained by CARCC. It combines model APIs,
tools, skills, session storage and gateway interfaces.

**Development status:** production verification is in progress. This checkout has not
passed launch acceptance. See [PROGRESS.md](PROGRESS.md) and
[PRODUCTION_READINESS_REPORT.md](PRODUCTION_READINESS_REPORT.md) for actual results and limitations.

Model providers include OpenAI, OpenRouter and configured compatible endpoints. See the
[provider documentation](website/docs/integrations/providers.md).

<table>

<tr><td><b>A real terminal interface</b></td><td>Full TUI with multiline editing, slash-command autocomplete, conversation history, interrupt-and-redirect, and streaming tool output.</td></tr>

<tr><td><b>Lives where you do</b></td><td>Telegram, Discord, Slack, WhatsApp, Signal, and CLI — all from a single gateway process. Voice memo transcription, cross-platform conversation continuity.</td></tr>

<tr><td><b>A closed learning loop</b></td><td>Agent-curated memory with periodic nudges. Autonomous skill creation after complex tasks. Skills self-improve during use. FTS5 session search with LLM summarization for cross-session recall. Honcho dialectic user modeling. Compatible with the <a href="https://agentskills.io">agentskills.io</a> open standard.</td></tr>

<tr><td><b>Scheduled automations</b></td><td>Built-in cron scheduler with delivery to any platform. Daily reports, nightly backups, weekly audits — all in natural language, running unattended.</td></tr>

<tr><td><b>Delegates and parallelizes</b></td><td>Spawn isolated subagents for parallel workstreams. In Desktop, choose their provider, model, and limits under Settings → Model → Subagents, then Apply the complete route. Write Python scripts that call tools via RPC, collapsing multi-step pipelines into zero-context-cost turns.</td></tr>

<tr><td><b>Runs anywhere, not just your laptop</b></td><td>Six built-in terminal backends — local, Docker, SSH, Modal, Daytona, and Vercel Sandbox — plus plugin backends such as Singularity/Apptainer. Daytona and Modal offer serverless persistence — your agent's environment hibernates when idle and wakes on demand, costing nearly nothing between sessions. Run it on a $5 VPS or a GPU cluster.</td></tr>

<tr><td><b>Research-ready</b></td><td>Batch trajectory generation, trajectory compression for training the next generation of tool-calling models.</td></tr>

</table>



---



## Source setup

Signed customer releases and all supported operating systems have not yet passed release verification.
Use an isolated development environment while remediation continues.

```sh
git clone https://github.com/CARCC-OCADE/OCADE-AGI.git
cd OCADE-AGI
```

On Linux, macOS or WSL2, review and run `./setup-ocade.sh` from the checkout.
On native Windows, review and run `./setup-ocade.ps1` under your organization's approved
PowerShell policy. Do not bypass security policy or antivirus to install this checkout.
[unverified] For what the PowerShell execution policy means for this step, see
[docs/companion/limitations.md, section 2](docs/companion/limitations.md#2-windows-execution-policy).
That section was written for the companion's install step, not for `setup-ocade.ps1`.
On Windows ARM64, setup installs Visual Studio Build Tools when its ARM64 C++ or Clang components
are missing. This is a download of several GB (the script estimates 10 GB of free space; not
measured on a clean machine **[unverified]**). Windows then shows a User Account Control prompt for
administrator approval. Setup and the installer do not ask you to confirm: they print the free space
and continue. Only running `scripts/build/windows-deps.ps1` directly from a console asks first
**[unverified]**.
Setup provisions the pinned toolchain through project PM tooling. Native Windows test and
installer limitations are recorded in the production report; no successful macOS/Linux run
or signed release is claimed here.

See [installation methods](website/docs/getting-started/installation.md) for implementation
options. Availability of a particular release channel must be verified separately.

### Troubleshooting



#### Windows Defender or antivirus flags `uv.exe` as malware



If your antivirus (Bitdefender, Windows Defender, etc.) quarantines `uv.exe` from the OCADE `bin` folder (`%LOCALAPPDATA%\ocade\bin\uv.exe`), the filename alone does not establish whether the detection is a false positive. The file is Astral's `uv` — the Rust Python package manager OCADE bundles to manage its Python environment. ML-based antivirus engines commonly flag unsigned Rust binaries that download and install packages.



**To verify your copy is authentic:**



```powershell

# Install GitHub CLI if needed

winget install --id GitHub.cli



# Login to GitHub

gh auth login



# Run verification

$uv = "$env:LOCALAPPDATA\ocade\bin\uv.exe"

$ver = (& $uv --version).Split(' ')[1]

[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$zip = "$env:TEMP\uv.zip"

Invoke-WebRequest "https://github.com/astral-sh/uv/releases/download/$ver/uv-x86_64-pc-windows-msvc.zip" -OutFile $zip -UseBasicParsing

gh attestation verify $zip --repo astral-sh/uv

Expand-Archive $zip "$env:TEMP\uv_x" -Force

(Get-FileHash "$env:TEMP\uv_x\uv.exe").Hash -eq (Get-FileHash $uv).Hash

```



A valid attestation and matching digest establish artifact provenance. They do not replace security review or authorize bypassing antivirus.



**To whitelist OCADE:**

- **Windows Defender:** Run PowerShell as Admin → `Add-MpPreference -ExclusionPath "$env:LOCALAPPDATA\ocade\bin"`

- **Bitdefender:** Add an exception in the Bitdefender console (Protection > Antivirus > Settings > Manage Exceptions)

- Whitelist the **folder**, not the file hash — OCADE updates `uv` and the hash changes every version



For more context, see the upstream Astral reports: astral-sh/uv#13553, astral-sh/uv#15011, astral-sh/uv#10079.



---



## Getting Started



```bash

ocade              # Interactive CLI — start a conversation

ocade model        # Choose your LLM provider and model

ocade tools        # Configure which tools are enabled

ocade config set   # Set individual config values

ocade config get   # Print individual config values

ocade gateway      # Start the messaging gateway (Telegram, Discord, etc.)

ocade setup        # Run the full setup wizard (configures everything at once)

ocade update       # Update to the latest version

ocade doctor       # Diagnose any issues

```



📖 **[Full documentation →](https://ocade.carcc.com/docs/)**



---



## Skip the API-key collection — OCADE Managed



OCADE works with whatever provider you want — that's not changing. But if you'd rather not collect five separate API keys for the model, web search, image generation, TTS, and a cloud browser, **[OCADE Managed](https://portal.nousresearch.com)** covers all of them under one subscription:



- **300+ models** — pick any of them with `/model <name>`

- **Tool Gateway** — web search, image generation (FAL), text-to-speech (OpenAI), cloud browser (Browser Use), all routed through your sub. No extra accounts.



One command from a fresh install:



```bash

ocade setup --portal

```



That logs you in via OAuth, sets OCADE as your provider, and turns on the Tool Gateway. Check what's wired up any time with `ocade portal info`. Full details on the [Tool Gateway docs page](https://ocade.carcc.com/docs/user-guide/features/tool-gateway).



You can still bring your own keys per-tool whenever you want — the gateway is per-backend, not all-or-nothing.



---



## CLI vs Messaging Quick Reference



OCADE has two entry points: start the terminal UI with `ocade`, or run the gateway and talk to it from Telegram, Discord, Slack, WhatsApp, Signal, or Email. Once you're in a conversation, many slash commands are shared across both interfaces.



| Action                         | CLI                                           | Messaging platforms                                                              |

| ------------------------------ | --------------------------------------------- | -------------------------------------------------------------------------------- |

| Start chatting                 | `ocade`                                      | Run `ocade gateway setup` + `ocade gateway start`, then send the bot a message |

| Start fresh conversation       | `/new` or `/reset`                            | `/new` or `/reset`                                                               |

| Change model                   | `/model [provider:model]`                     | `/model [provider:model]`                                                        |

| Set a personality              | `/personality [name]`                         | `/personality [name]`                                                            |

| Retry or undo the last turn    | `/retry`, `/undo`                             | `/retry`, `/undo`                                                                |

| Compress context / check usage | `/compress`, `/usage`, `/insights [--days N]` | `/compress`, `/usage`, `/insights [days]`                                        |

| Browse skills                  | `/skills` or `/<skill-name>`                  | `/<skill-name>`                                                                  |

| Interrupt current work         | `Ctrl+C` or send a new message                | `/stop` or send a new message                                                    |

| Platform-specific status       | `/platforms`                                  | `/status`, `/sethome`                                                            |



For the full command lists, see the [CLI guide](https://ocade.carcc.com/docs/user-guide/cli) and the [Messaging Gateway guide](https://ocade.carcc.com/docs/user-guide/messaging).



---



## Documentation



All documentation lives at **[ocade.carcc.com/docs](https://ocade.carcc.com/docs/)**:



| Section                                                                                             | What's Covered                                             |

| --------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- |

| [Quickstart](https://ocade.carcc.com/docs/getting-started/quickstart)                 | Install → setup → first conversation in 2 minutes          |

| [CLI Usage](https://ocade.carcc.com/docs/user-guide/cli)                              | Commands, keybindings, personalities, sessions             |

| [Configuration](https://ocade.carcc.com/docs/user-guide/configuration)                | Config file, providers, models, all options                |

| [Messaging Gateway](https://ocade.carcc.com/docs/user-guide/messaging)                | Telegram, Discord, Slack, WhatsApp, Signal, Home Assistant |

| [Security](https://ocade.carcc.com/docs/user-guide/security)                          | Command approval, DM pairing, container isolation          |

| [Tools & Toolsets](https://ocade.carcc.com/docs/user-guide/features/tools)            | 40+ tools, toolset system, terminal backends               |

| [Skills System](https://ocade.carcc.com/docs/user-guide/features/skills)              | Procedural memory, Skills Hub, creating skills             |

| [Memory](https://ocade.carcc.com/docs/user-guide/features/memory)                     | Persistent memory, user profiles, best practices           |

| [MCP Integration](https://ocade.carcc.com/docs/user-guide/features/mcp)               | Connect any MCP server for extended capabilities           |

| [Cron Scheduling](https://ocade.carcc.com/docs/user-guide/features/cron)              | Scheduled tasks with platform delivery                     |

| [Context Files](https://ocade.carcc.com/docs/user-guide/features/context-files)       | Project context that shapes every conversation             |

| [Architecture](https://ocade.carcc.com/docs/developer-guide/architecture)             | Project structure, agent loop, key classes                 |

| [Contributing](https://ocade.carcc.com/docs/developer-guide/contributing)             | Development setup, PR process, code style                  |

| [CLI Reference](https://ocade.carcc.com/docs/reference/cli-commands)                  | All commands and flags                                     |

| [Environment Variables](https://ocade.carcc.com/docs/reference/environment-variables) | Complete env var reference                                 |



---



## Migrating from OpenClaw or another agent



If you're coming from OpenClaw, Claude Code, Codex CLI or Cursor, OCADE can import your settings, memories and skills (and, for OpenClaw, API keys when you ask for them).



**During setup:** `ocade setup` asks whether to import from another agent, pre-selects the ones it finds (`~/.openclaw`, `~/.claude`, `~/.codex`, `~/.cursor`), installs the official `agent-importers` plugin and runs the import with a preview first.



**Anytime after install:**



```bash

ocade plugins install agent-importers          # once per profile

ocade import-agent openclaw                    # interactive migration (full preset)

ocade import-agent openclaw --dry-run          # preview what would be migrated

ocade import-agent openclaw --migrate-secrets  # also bring allowlisted API keys

ocade import-agent claude-code                 # or codex / cursor

```



What gets imported from OpenClaw:



- **SOUL.md** — persona file

- **Memories** — MEMORY.md and USER.md entries

- **Skills** — user-created skills → `~/.ocade/skills/openclaw-imports/`

- **Command allowlist** — approval patterns

- **Messaging settings** — platform configs, allowed users, working directory

- **API keys** — allowlisted secrets (Telegram, OpenRouter, OpenAI, Anthropic, ElevenLabs), only with `--migrate-secrets`

- **TTS assets** — workspace audio files

- **Workspace instructions** — AGENTS.md (with `--workspace-target`)



`ocade claw migrate` still works as the older spelling. See the [OpenClaw migration guide](https://ocade.carcc.com/docs/guides/migrate-from-openclaw) and [Import from Other Agents](https://ocade.carcc.com/docs/user-guide/import-from-other-agents).



---



## Contributing



We welcome contributions! See the [Contributing Guide](https://ocade.carcc.com/docs/developer-guide/contributing) for development setup, code style, and PR process.



Start with the [PM developer workflow](website/docs/reference/package-management.md#developer-workflow)

for activation, daily use, dependency changes, and leaving the environment.

[Development Setup](CONTRIBUTING.md#development-setup) covers the separate test environment and verification commands.



---



## Community



- 💬 Discord

- 📚 [Skills Hub](https://agentskills.io)

- 🐛 Issues

- 🔌 computer-use-linux — Linux desktop-control MCP server for OCADE and other MCP hosts, with AT-SPI accessibility trees, Wayland/X11 input, screenshots, and compositor window targeting.

- 🔌 OcadeClaw — Community WeChat bridge: Run OCADE and OpenClaw on the same WeChat account.



---



## License



Original proprietary OCADE material is governed by [LICENSE](LICENSE). Inherited code retains its open-source terms; see [scope](PROPRIETARY_SCOPE.md) and [upstream license](legal/upstream/LICENSE.MIT).



Built by CARCC.

