---
name: iterait-sdr
description: >-
  Operate Iterait SDR WhatsApp outreach from natural language: search own and SDR
  contacts, create message templates, create DRAFT campaigns, start only after
  explicit approval, and read campaign results. Requires Iterait account auth via
  SDR MCP (mcp_auth). Not for Mutualista collections or Gol betting ops.
compatibility: Requires Iterait SDR MCP (sdr.mcp.joiniterait.com) and an Iterait account.
metadata:
  open-standard: agent-skills
  harnesses: [claude-code, codex, cursor]
  distribution: public
  mcp: https://sdr.mcp.joiniterait.com/mcp
---

# Iterait SDR

Skill for **Claude Code**, **Codex**, and **Cursor**. All product actions go
through the **Iterait SDR MCP**. Do not invent database, Firebase, or
infrastructure steps.

## When to load

- Search contacts with natural language (own contacts and SDR pool when entitled)
- Create WhatsApp message templates
- Create / preview DRAFT WhatsApp campaigns
- Start a campaign only after the user explicitly approves
- Show campaign results / analytics

## Auth gate (required)

Before any tool use:

1. Ensure the SDR MCP is connected (`https://sdr.mcp.joiniterait.com/mcp`).
2. If tools return unauthorized / `needsAuth`, ask the user to complete
   **mcp_auth** / Iterait login, then **wait**.
3. The browser flow requires explicit organization-admin approval and issues a
   revocable 30-day credential. Never ask the user to paste or expose the token.
4. Do not proceed until auth succeeds.

## Workflow (in order)

1. **Brief** — audience query, target size, template preference (one question at a time if unclear).
2. **`contacts_search` / `contacts_preview`** — NL search; prefer counts + masked samples.
3. **`templates_list` or `templates_create`** — pick or create an approved-ready template.
4. **Preview** — show eligible count, selected count, template preview, masked samples. Ask to create DRAFT.
5. **`campaigns_create_draft` + `campaigns_set_recipients`** — only after approve-to-create.
6. **Request send approval** — only when the user clearly says to start/send; call
   `campaigns_request_start_approval`, show its `verification_url`, and wait for
   the user to approve the exact draft in Iterait.
7. **Start** — after the user confirms browser approval, call `campaigns_start`
   with the returned `approval_id` and `confirm=true`. A changed draft requires a
   new approval; never substitute or reuse an approval id.
8. **`campaigns_results`** — when they ask for performance.

## Guardrails

- Org scope comes from the signed-in Iterait account — never override tenant.
- DRAFT by default; never start without explicit in-session approval, a matching
  browser approval for the exact draft, and `confirm=true`.
- Minimize PII in chat (counts, campaign ids, masked phones).
- Not for collections (Mutualista) or Gol product ops.

## Install

See [INSTALL.md](INSTALL.md).
