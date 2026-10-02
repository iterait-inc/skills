# Install — iterait-sdr

## 1) Skill

```bash
npx skills add iterait-inc/skills --skill iterait-sdr \
  -a claude-code -a cursor -a codex -y
```

The skill is public. Product actions still require an Iterait account and
explicit organization-administrator authorization.

## 2) SDR MCP

| Field | Value |
|---|---|
| URL | `https://sdr.mcp.joiniterait.com/mcp` |
| Auth | OAuth PKCE + Iterait browser sign-in |

### Codex

```bash
codex mcp add iterait-sdr \
  --url https://sdr.mcp.joiniterait.com/mcp \
  --oauth-client-id iterait-sdr-codex
codex mcp login iterait-sdr
```

Restart Codex after adding the server.

### Claude Code

```bash
claude mcp add --transport http iterait-sdr \
  https://sdr.mcp.joiniterait.com/mcp
```

Claude registers a public OAuth client dynamically. Choose **Authenticate** and
complete the Iterait browser approval when prompted.

### Claude and Cowork

In **Customize → Connectors**, add a custom web connector with:

```text
https://sdr.mcp.joiniterait.com/mcp
```

Leave the advanced OAuth Client ID and Client Secret fields empty. Claude
registers a public OAuth client dynamically and uses its hosted callback. Choose
**Connect** and complete the Iterait browser approval when prompted.

### Cursor

```json
{
  "mcpServers": {
    "iterait-sdr": {
      "url": "https://sdr.mcp.joiniterait.com/mcp"
    }
  }
}
```

## 3) Verify

1. The skill appears as `iterait-sdr`.
2. The MCP exposes prospect discovery/materialization, contacts, templates,
   DRAFT campaign, credit-charging conversation analysis, browser approval, start, and
   results tools.
3. Unauthenticated calls return `401` with OAuth resource metadata.
4. Starting a real send still requires the separate single-use browser approval.
