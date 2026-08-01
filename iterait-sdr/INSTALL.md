# Install — iterait-sdr (PRIVATE — pre-audit)

**Do not distribute publicly until a security audit is complete.**

The skill pack lives in the **private** GitHub repo `iterait-inc/skills`.

## 1) Skill (private GitHub)

```bash
gh auth status   # must have access to iterait-inc/skills
npx skills add iterait-inc/skills --skill iterait-sdr \
  -a claude-code -a cursor -a codex -y
```

Requires org membership / repo access. Product actions still require an Iterait
account.

## 2) SDR MCP (locked down)

Until audit, Cloud Run `sdr-mcp` is **not** anonymously invokable
(`--no-allow-unauthenticated`). The public hostname mapping for
`sdr.mcp.joiniterait.com` is removed.

| Field | Value |
|---|---|
| Service | `sdr-mcp` (project `welth-sdk-c4400`, `us-central1`) |
| URL (IAM) | `https://sdr-mcp-524020756893.us-central1.run.app/mcp` |
| Auth | GCP IAM to reach the service + Iterait login for tools |

Staff testing: grant yourself `roles/run.invoker` on `sdr-mcp`, then pass a
Google identity token to the MCP host **and** complete Iterait SDR login for
tool scopes.

### Cursor example (staff only)

```json
{
  "mcpServers": {
    "iterait-sdr": {
      "url": "https://sdr-mcp-524020756893.us-central1.run.app/mcp"
    }
  }
}
```

## 3) After security audit

1. Re-open distribution only with explicit approval.
2. Restore Cloud Run `--allow-unauthenticated` (app-layer auth) if intended.
3. Re-create domain mapping + DNS for `sdr.mcp.joiniterait.com` if intended.
4. Optionally flip `iterait-inc/skills` visibility back to public.
