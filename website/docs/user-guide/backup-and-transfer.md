---
sidebar_position: 8
title: "Backup & Transfer"
description: "Back up your whole agent from Settings"
---

# Backup & Transfer

**Settings ▸ Backup & Transfer** in OCADE Desktop (and the Webapp) saves your whole agent to one file.

## Back up

**Back up** runs [`ocade backup`](../reference/cli-commands.md#ocade-backup) on the agent Settings is showing, then asks where to save the zip. The zip holds the whole OCADE home: every profile, memory, persona, skills, conversations, scheduled jobs, settings, and your keys and logins (`.env`, `auth.json`). Keep it private. To restore it, run `ocade import <zip>`.

## From the command line

```bash
ocade backup -o my-agent.zip                 # on this computer
# copy my-agent.zip to the other agent's machine, then on it:
ocade import my-agent.zip --keep-host        # prints the undo point
ocade import <undo point> --force --keep-host   # undo
```

[`ocade import --keep-host`](../reference/cli-commands.md#--keep-host-replace-an-agent-but-keep-its-hosts-setup) lists exactly what it keeps.
