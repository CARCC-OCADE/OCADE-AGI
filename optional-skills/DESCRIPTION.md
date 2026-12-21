# Optional Skills

Official skills from the upstream Hermes Agent by Nous Research. They are **not activated by default**.

These skills ship with the ocade repository but are not copied to
`~/.ocade/skills/` during setup. They are discoverable via the Skills Hub:

```bash
ocade skills browse               # browse all skills, official shown first
ocade skills browse --source official  # browse only official optional skills
ocade skills search <query>       # finds optional skills labeled "official"
ocade skills install <identifier> # copies to ~/.ocade/skills/ and activates
```

## Why optional?

Some skills are useful but not broadly needed by every user:

- **Niche integrations** — specific paid services, specialized tools
- **Experimental features** — promising but not yet proven
- **Heavyweight dependencies** — require significant setup (API keys, installs)

By keeping them optional, we keep the default skill set lean while still
providing curated, tested, official skills for users who want them.
