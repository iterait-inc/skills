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

## 3) Local prospecting tools (optional)

The OpenStreetMap search needs only Node 18.3 or later:

```bash
node scripts/osm_search.mjs --place "Quito, Ecuador" --tag amenity=cafe --limit 5
```

LinkedIn also needs Google Chrome and one package, installed outside the skill:

```bash
npm install --prefix ~/.iterait-sdr playwright-core@1
```

```bash
node scripts/linkedin.mjs login
```

Sign in to LinkedIn yourself in the Chrome window that opens. The skill never
asks for or stores your password. The signed-in session stays in
`~/.iterait-sdr/linkedin-profile/`; delete that folder to sign out. Read `references/linkedin.md` for the account
risk before you use it.

## 4) Verify

1. The skill appears as `iterait-sdr`.
2. The MCP exposes prospect discovery/materialization, contacts, templates,
   DRAFT campaign, credit-charging conversation analysis, browser approval, start, and
   results tools.
3. Unauthenticated calls return `401` with OAuth resource metadata.
4. Starting a real send still requires the separate single-use browser approval.
