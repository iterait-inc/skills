# Agent tools

Use these tools to manage organization-scoped app agents. Agent configuration and
WhatsApp routing are separate concerns.

## Inspect agents

Call `agents_list` before creation, updates, or routing. Reuse returned `agent_id`
values; never guess an ID. The list excludes internal agents and sensitive agent
profile content.

## Create an agent

Call `create_agent` with:

- `agent_name`: required, 1–120 characters.
- `template_id` and `template_version`: optional; use only when the user selected
  a known template and version.
- `channels`: optional subset of `chat`, `comments`, and `voice`; defaults to
  `chat`.
- `agent_profile`: optional JSON object containing the intended public agent
  configuration.

Creation deliberately starts with no tool or communication assignments and does
not apply a template's tool defaults. Do not imply that creating an agent makes
it live on WhatsApp. Route it separately only when requested.

## Update an agent

Call `update_agent` with a valid `agent_id` and at least one of `agent_name`,
`channels`, or `agent_profile`. It does not change templates, tools, WhatsApp
numbers, or routing. Preserve unspecified fields and do not send an empty update.

Never add `whatsapp_phone_number_id` or equivalent routing state to an agent
document. The communication assignment on the WhatsApp toolset is authoritative.

## Recommended sequence

1. Call `agents_list` and identify the target by ID and name.
2. Summarize the requested creation or field changes.
3. Call `create_agent` or `update_agent`.
4. Report the returned agent ID and changed fields.
5. If WhatsApp routing is also requested, follow
   [whatsapp-routing.md](whatsapp-routing.md) as a separate operation.

All authorization and organization membership checks are server-owned. A not
found result must be treated as unavailable, not bypassed with another endpoint.
