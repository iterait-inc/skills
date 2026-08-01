# Iterait Skills (PRIVATE — pre-audit)

**Status:** private / staff-only until a security audit completes. Do **not**
advertise or distribute publicly.

Private [Agent Skills](https://agentskills.io) for Iterait products. Install
requires GitHub access to `iterait-inc/skills` (`gh auth` with `repo` scope).
Runtime actions require an **Iterait account** and the matching MCP server.

## Skills

| Skill | Install | Runtime |
|---|---|---|
| [`iterait-sdr`](./iterait-sdr) | `npx skills add iterait-inc/skills --skill iterait-sdr` (private repo) | SDR MCP (IAM-locked until audit) |

## Staff install

```bash
gh auth status   # needs access to iterait-inc/skills
npx skills add iterait-inc/skills --skill iterait-sdr -a claude-code -a cursor -a codex -y
```

See [iterait-sdr/INSTALL.md](./iterait-sdr/INSTALL.md).
