# Iterait Skills

Public [Agent Skills](https://agentskills.io) for Iterait products. Skill
instructions are public; product actions still require an Iterait account and
authorization through the corresponding MCP server.

## Skills

| Skill | Install | Runtime |
|---|---|---|
| [`iterait-sdr`](./iterait-sdr) | `npx skills add iterait-inc/skills --skill iterait-sdr` | [Iterait SDR MCP](https://sdr.mcp.joiniterait.com/mcp) |

## Install

```bash
npx skills add iterait-inc/skills --skill iterait-sdr \
  -a claude-code -a cursor -a codex -y
```

See [iterait-sdr/INSTALL.md](./iterait-sdr/INSTALL.md) for MCP and OAuth setup.

## Safety model

- Tenant scope comes from the signed-in Iterait account.
- Unlocking net-new shared-pool prospects requires explicit approval and may
  consume contact-pull credits.
- Campaigns are created as DRAFTs.
- A real send requires explicit user intent plus a separate, single-use browser
  approval bound to the exact campaign state.
- Browser-approved credentials are revocable and expire automatically.
