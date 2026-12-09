# OCADE CLI Reference

Live sources when anything looks stale: `ocade --help`, `ocade <command> --help`,
https://ocade.carcc.com/docs/reference/cli-commands

### Global Flags

```
ocade [flags] [command]        (no subcommand = interactive chat)

  --version, -V             Show version
  -z, --oneshot PROMPT      One-shot: print ONLY the final response (for scripts/pipes)
  -m MODEL  --provider P    Model/provider override for this invocation
  -t, --toolsets LIST       Comma-separated toolsets for this invocation
  --resume, -r SESSION      Resume session by ID or title
  --continue, -c [NAME]     Resume by name, or most recent session
  --worktree, -w            Isolated git worktree mode (parallel agents)
  --skills, -s SKILL        Preload skills (comma-separate or repeat)
  --profile, -p NAME        Use a named profile
  --yolo                    Skip dangerous command approval
  --tui / --cli             Force the Ink TUI / classic REPL
  --ignore-rules            Skip AGENTS.md/SOUL.md/memory/skill injection
  --safe-mode               Disable ALL customizations (troubleshooting)
  --pass-session-id         Include session ID in system prompt
```

### Chat

```
ocade chat [flags]
  -q, --query TEXT          Single query, non-interactive
  --image PATH              Attach a local image to a single query
  -Q, --quiet               Suppress banner, spinner, tool previews
  --checkpoints             Enable filesystem checkpoints (/rollback)
  --max-turns N             Cap tool-calling iterations
  --source TAG              Session source tag (default: cli)
```
(plus the global flags above)

### Configuration

```
ocade setup [section]      Wizard (model|tts|terminal|gateway|tools|agent)
ocade model                Interactive model/provider picker
ocade fallback [add|remove|list]  Fallback provider chain
ocade config [show|edit|get|set|unset|path|env-path|check|migrate]
ocade login / logout       OAuth sign-in / clear stored auth
ocade doctor [--fix]       Check dependencies and config
ocade status [--full]      Component summary (--full: every section)
```

### Tools & Skills

```
ocade tools [list|enable NAME|disable NAME]   Per-platform toolsets (curses UI with no args)

ocade skills list|browse|search QUERY|inspect ID
ocade skills install ID    Hub identifier OR a direct https://…/SKILL.md URL
ocade skills config        Enable/disable skills per platform
ocade skills check|update|uninstall|publish PATH
ocade skills tap add REPO  Add a GitHub repo as a skill source
ocade bundles              Skill bundles (one /<name> alias loads several skills)
```

### MCP Servers

```
ocade mcp add NAME (--url or --command) | remove | list | test NAME
ocade mcp add NAME --url URL --auth oauth   Remote server with OAuth sign-in
ocade mcp configure NAME             Toggle tool selection
ocade mcp-serve                      Run OCADE as an MCP server (mcp-serve plugin)
```
Details (transport, tool discovery): `references/native-mcp.md`.

### Gateway (Messaging Platforms)

```
ocade gateway run|install|start|stop|restart|status|setup
```

20+ platforms: Telegram, Discord, Slack, WhatsApp (Baileys + Business Cloud API), iMessage (Photon — `ocade photon setup`), Signal, Email, SMS, Matrix, Mattermost, Teams, LINE, SimpleX, ntfy, Google Chat, Home Assistant, DingTalk, Feishu, WeCom, Weixin, API Server, Webhooks. Open WebUI connects via the API Server adapter. Most adapters ship under `plugins/platforms/`.
Docs: https://ocade.carcc.com/docs/user-guide/messaging/

### Sessions

```
ocade sessions list|browse|rename ID TITLE|delete ID|export OUT|prune|stats
```

### Cron / Webhooks

```
ocade cron list|create SCHED|edit ID|pause|resume|run ID|remove|status
    Schedules: '30m', 'every 2h', '0 9 * * *', ISO timestamp
ocade webhook subscribe NAME|list|remove NAME|test NAME
```
Webhook payloads/routes: `references/webhooks.md`.

### Profiles

```
ocade profile list|create NAME (--clone|--clone-all|--clone-from)|use|show|delete
ocade profile rename A B | alias NAME | export NAME | import FILE
ocade profile migrate-identity A B   Retry a completed rename's session/routing identity migration
```

### Credentials & Pools

```
ocade auth                 Interactive credential manager
ocade auth add [PROVIDER]  Add OAuth or API-key credential (ocade, openai-codex, qwen-oauth, …)
ocade auth list|remove P IDX|reset PROVIDER|status
```
Multiple credentials per provider form a pool that rotates automatically and skips exhausted keys.

### Other

```
ocade desktop / gui        Native desktop app
ocade dashboard            Web admin panel + embedded chat (--stop / --status)
ocade proxy                OpenAI-compatible local proxy backed by an OAuth provider
ocade portal               Quick setup / sign in via OCADE Managed
ocade kanban <verb>        Multi-agent work-queue board
ocade project              Named multi-folder workspaces (see references/projects-and-folders.md)
ocade skin list|use|set    Switch/tweak skins (see references/themes.md)
ocade pets <verb>          Pet mascots (see references/petdex.md)
ocade memory setup|status|off|reset   Memory provider
ocade secrets bitwarden|onepassword   External secret stores
ocade moa                  Mixture-of-Agents slots
ocade hooks / security / backup / import / checkpoints / console
ocade logs [-f] [errors]   View agent/error logs
ocade send                 One-off message through a gateway platform
ocade pairing / plugins / insights / journey / computer-use
ocade acp                  ACP server (IDE integration)
ocade completion bash|zsh|fish
ocade update / uninstall
```

Plugin- and provider-supplied subcommands (e.g. `ocade photon setup`) only appear once their plugin is installed/active. Importing from OpenClaw, Claude Code, Codex CLI or Cursor (`ocade import-agent <agent>`, plus the older `ocade claw migrate|cleanup`) comes from the `agent-importers` plugin; a fresh `ocade setup` that finds one of those agents offers to install it.

### Where to Find Things

| Looking for... | Location |
|---|---|
| Config options | `ocade config edit` · [Configuration docs](https://ocade.carcc.com/docs/user-guide/configuration) |
| Tools / toolsets | `ocade tools list` · [Tools reference](https://ocade.carcc.com/docs/reference/tools-reference) |
| Skills catalog | `ocade skills browse` · [Skills catalog](https://ocade.carcc.com/docs/reference/skills-catalog) |
| Provider setup | `ocade model` · [Providers guide](https://ocade.carcc.com/docs/integrations/providers) |
| Env variables | `ocade config env-path` · [Env vars reference](https://ocade.carcc.com/docs/reference/environment-variables) |
| Gateway logs | `~/.ocade/logs/gateway.log` (or `ocade logs`) |
| Sessions | `ocade sessions browse` (reads state.db) |
