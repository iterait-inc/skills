# Install — iterait-sdr

## 1) Skill (public GitHub)

```bash
npx skills add iterait-inc/skills --skill iterait-sdr \
  -a claude-code -a cursor -a codex -y
```

Anyone can install. Product actions still require an Iterait account.

## 2) SDR MCP

Add the Iterait SDR MCP server to your agent:

| Field | Value |
|---|---|
| URL (canonical) | `https://sdr.mcp.joiniterait.com/mcp` |
| URL (Cloud Run) | `https://sdr-mcp-524020756893.us-central1.run.app/mcp` |
| Auth | Iterait login (`mcp_auth` / browser sign-in) |

Use the Cloud Run URL until the `sdr.mcp` DNS CNAME (`ghs.googlehosted.com`) is live.

### Cursor example (`mcp.json`)

```json
{
  "mcpServers": {
    "iterait-sdr": {
      "url": "https://sdr-mcp-524020756893.us-central1.run.app/mcp"
    }
  }
}
```

On first use, complete Iterait authentication when the agent prompts for
`mcp_auth`. Keys are org-scoped; campaigns and contacts stay in your organization.

## 3) Verify

1. Skill appears under your agent skills as `iterait-sdr`.
2. MCP tools list includes `contacts_search`, `templates_create`, `campaigns_create_draft`, `campaigns_start`, `campaigns_results`.
3. Unauthenticated calls fail closed until login completes.
