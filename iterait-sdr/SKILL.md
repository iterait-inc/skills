---
name: iterait-sdr
description: >-
  Operate Iterait SDR WhatsApp outreach from natural language: search the shared
  prospect pool and organization contacts, create message templates, create DRAFT
  campaigns, analyze conversations into actionable suggestions, start only after
  explicit approval, read campaign results, configure Iterait agents, connect
  WhatsApp numbers, inspect connection health, and manage agent routing.
  Requires Iterait account auth via SDR MCP (mcp_auth). Not for Mutualista
  collections or Gol betting ops.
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
- Analyze campaign or customer conversations against the live resolved SDR prompt
  and return customer-state-aware, evidence-linked suggestions
- Create or update Iterait agents without implicitly assigning integrations
- Connect, inspect, refresh, diagnose, route, or disconnect WhatsApp numbers

## Auth gate (required)

Before any tool use:

1. Ensure the SDR MCP is connected (`https://sdr.mcp.joiniterait.com/mcp`).
2. If tools return unauthorized / `needsAuth`, ask the user to complete
   **mcp_auth** / Iterait login, then **wait**.
3. The browser flow requires explicit organization-admin approval and issues a
   revocable 30-day credential. Never ask the user to paste or expose the token.
4. Do not proceed until auth succeeds.

## Tools by kind

- **Agents:** `agents_list`, `create_agent`, `update_agent`. Read
  [references/agents.md](references/agents.md) before creating or changing an agent.
- **WhatsApp connection:** `whatsapp_connection_start`,
  `whatsapp_connection_get`, `whatsapp_connection_refresh`,
  `whatsapp_connection_diagnostics`, `whatsapp_connection_disconnect_preview`,
  `whatsapp_connection_disconnect`. Read
  [references/whatsapp-connection.md](references/whatsapp-connection.md) before
  connecting, troubleshooting, refreshing, or disconnecting WhatsApp.
- **WhatsApp phone numbers:** `whatsapp_phone_numbers_list`,
  `whatsapp_phone_number_get`. Use these to resolve organization-owned provider
  IDs, readiness, supported modes, and current privacy-reduced assignments.
- **WhatsApp routing:** `whatsapp_assignment_get`,
  `whatsapp_assignment_preview`, `whatsapp_assignment_apply`,
  `whatsapp_assignment_remove`. Read
  [references/whatsapp-routing.md](references/whatsapp-routing.md) before changing
  chat or call routing.
- **Prospects and contacts:** `prospects_search`, `prospects_materialize`,
  `prospect_materialization_job_get`, `prospect_materialization_job_resume`,
  `contacts_search`, `contacts_preview`.
- **Templates and campaigns:** `templates_list`, `templates_create` (see
  [references/templates.md](references/templates.md)),
  `campaigns_list`, `campaigns_get`, `campaigns_create_draft`,
  `campaigns_set_recipients`, `campaigns_request_start_approval`,
  `campaigns_start`, `campaigns_results`.
- **Conversation analysis:** `conversations_candidates`,
  `conversations_analyze_async`, `conversations_analyze_campaign`,
  `conversation_analysis_job_get`, `conversation_analysis_job_resume`.

## Workflow (in order)

1. **Brief** — audience query, target size, template preference (one question at a time if unclear).
2. **`prospects_search`** — NL search over the shared Iterait pool
   (vertical/city/country). Filter by this organization's outbound campaign
   recipient delivery, not by conversation history or pool vs campaign IDs
   (those are different ID spaces).
   - `last_interaction_state=never`: no successful Meta send (`sent` /
     `delivered` / `read`). Failed attempts are retryable and still match.
     In-flight `queued`/`unknown` recipients are excluded.
   - `last_interaction_state=interacted` plus inclusive RFC 3339
     `last_interaction_after` / `last_interaction_before`: last **successful**
     send time only.
   - `cooldown_days=N` (1–365) with default `state=any`: never-contacted,
     failed-only, **or** last successful send at least N days ago. Cannot
     combine with an explicit interaction state or timestamp bounds.
   Samples include `last_campaign_outcome`
   (`never|failed|in_flight|sent|delivered|read`), `last_interaction_at`, and
   `days_since_last_campaign`. Prefer counts + masked samples.
3. **Approve prospect unlock** — show the selected count and explain that net-new
   contacts may consume `contact_pull` credits. Ask for explicit approval before
   materializing them.
4. **`prospects_materialize`** — only after unlock approval, start the durable,
   idempotent job that copies selected pool ids into the organization as
   export-locked contacts. Poll `prospect_materialization_job_get` until it is
   complete. If it reports a retryable failure, use
   `prospect_materialization_job_resume`; completed batches are not reprocessed.
   Report `charged_count`, `credits_charged`, `omitted_for_credits_count`, and
   `balance_remaining`. Campaigns use organization contact ids only.
5. **`contacts_search` / `contacts_preview`** — apply organization-local
   filters to owned and already materialized contacts. Campaign delivery
   queries (`failed delivery` / `no se entregó`, delivered but not read, read
   with no reply, no response) use the same recipient `delivery_status`
   ledger. Workflow-pending and ready-to-buy stay on conversation metrics.
6. **`templates_list` or `templates_create`** — pick or create an approved-ready template.
   Read [references/templates.md](references/templates.md) for the payload
   shape, Meta limits, and full examples before calling `templates_create`;
   the tool validates locally and names the failing field.
   **IMAGE headers from Cowork/Claude:** if the user attached a JPEG/PNG, read
   the file and pass `template_image_base64`. If they gave a public `https://`
   JPEG/PNG URL, pass `template_image_url`. Do not invent `example.header_handle`,
   and do not send a local path or a Claude-private file URL — the backend cannot
   read those. WebP/HEIC/GIF are rejected. DOCUMENT headers: `template_document_url`
   or `template_document_base64` with a PDF.
7. **Preview** — show eligible count, selected count, template preview, masked samples. Ask to create DRAFT.
8. **`campaigns_create_draft` + `campaigns_set_recipients`** — only after approve-to-create.
9. **Request send approval** — only when the user clearly says to start/send; call
   `campaigns_request_start_approval`, show its `verification_url`, and wait for
   the user to approve the exact draft in Iterait.
10. **Start** — after the user confirms browser approval, call `campaigns_start`
   with the returned `approval_id` and `confirm=true`. A changed draft requires a
   new approval; never substitute or reuse an approval id.
11. **`campaigns_results`** — when they ask for performance. Report the
    campaign `status` using the lifecycle below.
12. **`conversations_candidates`** — first preview up to 50 deterministically
    ranked candidates for free. It returns opaque handles, selection reasons, and
    no transcript or direct customer identifiers.
13. **`conversations_analyze`** — analyze up to ten selected conversations
    synchronously. It charges one `conversation_analysis` credit for each valid
    result and returns opaque action handles. The ten-conversation limit is a
    model-call safety boundary, not an arbitrary sample size.
14. **`conversations_analyze_campaign`** — for full-campaign work, start the
    durable asynchronous job. The server ranks eligible conversations and
    processes them in batches of ten. Poll `conversation_analysis_job_get` until
    complete, following `next_cursor` to read all result pages. If it reports
    `blocked_payment` or a retryable failure, resolve the cause and call
    `conversation_analysis_job_resume`; completed batches are not reprocessed.
15. Explain that all outputs are suggestions. Never execute a suggestion without
    a separate explicit request and the appropriate approval-gated tool.

**Deprecation:** `contact_source=kitchen_commerce` is a temporary food/hospitality preset only — sunset **2026-09-01**. Prefer NL like “restaurants in Guayaquil”. Never download/export Iterait pool contacts.

## Campaign lifecycle

`campaigns_list`, `campaigns_get` and `campaigns_results` return one of five
normalized `status` values:

| Status | Meaning |
|---|---|
| DRAFT | Not started. |
| SENDING | A dispatch job is active: messages are being handed to Meta. |
| RUNNING | Dispatch finished. Waiting for numbers to reach a terminal delivery outcome (at most 48 hours after the last send). |
| COMPLETED | Every attempted send has a terminal delivery outcome. Contacts the dispatch skipped still count as pending. |
| FAILED | The dispatch job broke. Resumable from the Iterait app. |

- Flow: DRAFT → SENDING → RUNNING → COMPLETED. A broken dispatch moves a
  campaign to FAILED; Resume (or adding new contacts and sending them) moves it
  back to SENDING.
- Numbers a normal dispatch did not send do not make a campaign FAILED. They
  raise the pending recipient count, and "Send new contacts" in the Iterait app
  sends them.
- COMPLETED means every send has a final delivery outcome. It does not mean the
  conversation is over: replies keep flowing to the agent after COMPLETED or
  FAILED, and reply counts keep updating.
- `campaigns_start` accepts only DRAFT campaigns, with the approval flow above.
  Resuming a FAILED campaign or sending new contacts to an existing one is done
  in the Iterait app, not through this MCP.
- Campaigns are single-message: `campaigns_create_draft` accepts exactly one
  step. Do not propose multi-step follow-up sequences inside a campaign.

## Guardrails

- Org scope comes from the signed-in Iterait account — never override tenant.
- WhatsApp routing is owned only by toolset communication assignments. Never
  write or ask to write a WhatsApp phone-number ID into an agent document.
- Treat assignment and disconnect previews as actor-bound, short-lived snapshots.
  Show warnings, obtain explicit confirmation, then apply the exact preview once.
- Never materialize shared-pool prospects without explicit user approval of the
  selected count and potential credit charge.
- DRAFT by default; never start without explicit in-session approval, a matching
  browser approval for the exact draft, and `confirm=true`.
- Minimize PII in chat (counts, campaign ids, masked phones).
- Conversation analysis never changes campaigns, CRM state, or messages, but it
  is billable. Treat suggested copy, CRM corrections, prompt changes, and
  follow-ups as proposals requiring human review. Never contact opted-out or
  deterministically non-contactable customers.
- Iterait orchestrates analysis server-side using its configured model provider.
  The connected MCP client receives privacy-reduced structured findings and
  opaque handles, not raw transcripts, direct customer identifiers, internal
  message ids, or the resolved prompt. Do not ask to move raw conversation data
  into Claude/Codex for local analysis.
- Not for collections (Mutualista) or Gol product ops.

## Install

See [INSTALL.md](INSTALL.md).
