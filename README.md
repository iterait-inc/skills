# Iterait Skills

Public [Agent Skills](https://agentskills.io) for Iterait products. Install with
[`npx skills`](https://www.npmjs.com/package/skills). Runtime actions require an
**Iterait account** and the matching MCP server.

## Skills

| Skill | Install | Runtime |
|---|---|---|
| [`iterait-sdr`](./iterait-sdr) | `npx skills add iterait-inc/skills --skill iterait-sdr` | [SDR MCP](https://sdr.mcp.joiniterait.com/mcp) |

## Quick start

```bash
npx skills add iterait-inc/skills --skill iterait-sdr -a claude-code -a cursor -a codex -y
```

Then connect the SDR MCP in your agent (see [iterait-sdr/INSTALL.md](./iterait-sdr/INSTALL.md)) and sign in with your Iterait account when prompted.
