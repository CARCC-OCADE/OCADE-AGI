---
sidebar_position: 13
title: "Web App Plugins"
description: "Connect GitHub, Canva, Notion and other services to online chat, or build your own plugin"
---

# Web app plugins

Plugins let online chat at [ocade.in/app](https://ocade.in/app) use other services. Open **Apps and connectors** and select **Connect** next to a service.

- You sign in on the service's own page. OCADE never sees your password.
- The sign-in is kept encrypted with your account and is sent only to that service. **Remove** deletes it, and tells the service to forget it where the service supports that.
- OCADE shows which plugin it used under each answer.
- Before a plugin creates, changes or deletes anything, the chat stops and shows you what it is about to do. Turn off **Ask before it changes anything** for a plugin to skip this.

Some services accept only apps they have approved. Until OCADE is approved there, **Connect** asks for an access key instead.

## OCADE Toolkit

OCADE's own plugin needs no sign-in. It gives exact arithmetic, unit conversion (tola, quintal and gunta included), world time, date maths and secure IDs. Any other MCP client can use it too, at `https://ocade.in/mcp`.

## Build your own

A plugin is an [MCP](https://modelcontextprotocol.io) server on a public https address, and optionally a file that describes it. The server can be written in any language. A complete example in one file is in [`launch/plugins/example`](https://github.com/CARCC-OCADE/OCADE-AGI/tree/main/launch/plugins/example).

1. Deploy a server that speaks MCP over streamable HTTP.
2. Mark every tool that only reads with `"annotations": { "readOnlyHint": true }`. OCADE asks the user before it runs any other tool.
3. In **Apps and connectors**, select **Add your own plugin** and paste the address, or **Import plugin** and open your `ocade-plugin.json`.

### `ocade-plugin.json`

```json
{
  "version": 1,
  "name": "Shop orders",
  "description": "Looks up and refunds orders in a demo shop.",
  "server": { "url": "https://shop-orders.example.workers.dev/mcp", "auth": "none" },
  "instructions": "Look an order up with find_order before refunding it.",
  "starter": "Where is order 1002?"
}
```

| Field | Meaning |
|---|---|
| `version` | Always `1` |
| `name` | Up to 60 characters |
| `server.url` | Public https address of the MCP server |
| `server.auth` | `oauth` (default), `token` or `none` |
| `description` | One line, up to 200 characters |
| `instructions` | How OCADE should use the tools, up to 4,000 characters |
| `starter` | An example request |

### Sign-in

For `oauth`, OCADE follows the MCP authorization specification: it reads your server's protected resource metadata, registers itself with your authorization server (dynamic client registration) and signs the user in with PKCE (`S256`). Allow the redirect address `https://ocade.in/plugins/callback`. Refresh tokens are used when your server issues them.
