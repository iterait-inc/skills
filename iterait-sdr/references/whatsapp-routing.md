# WhatsApp phone-number and routing tools

Use these tools to inspect organization-owned phone numbers and route each
supported communication mode to an Iterait agent.

## Resolve inventory and current state

1. Call `whatsapp_phone_numbers_list` to list privacy-reduced numbers, provider
   IDs, readiness, supported modes, and assignments.
2. Call `whatsapp_phone_number_get(phone_number_id=...)` for one exact number.
3. Call `whatsapp_assignment_get(phone_number_id=...)` immediately before a
   routing decision to read canonical `chat` and `call` assignments.
4. Call `agents_list` and resolve the target `agent_id`; never guess it.

Every read is scoped server-side to the credential's organization. Never accept
or invent an `organization_id`, and never wrap an endpoint that trusts a caller-
supplied organization.

## Assign or replace a route

Routing is a preview/apply operation:

1. Call `whatsapp_assignment_preview` with the exact `phone_number_id`, target
   `agent_id`, and `mode` (`chat` or `call`).
2. Show `impact`, every warning, expiry, current agent, and target agent. State
   clearly when `will_replace_existing_assignment=true` because new inbound
   traffic will move to another agent.
3. Obtain explicit user confirmation after displaying the preview.
4. Call `whatsapp_assignment_apply(preview_id=..., confirm=true)` once.
5. Report the returned canonical assignment and refreshed phone-number state.

Do not update the agent document first or perform rollback choreography. The
toolset communication assignment is the sole authoritative routing write.

## Remove a route

1. Call `whatsapp_assignment_remove(phone_number_id=..., mode=...)`. Despite its
   name, this only creates a removal preview; it does not remove immediately.
2. Show that `will_remove_assignment=true` and any returned warnings.
3. Obtain explicit confirmation.
4. Apply the returned preview with
   `whatsapp_assignment_apply(preview_id=..., confirm=true)`.

Removing a route does not disconnect the WhatsApp number. Use the separate
disconnect workflow only when the user explicitly asks to disconnect.

## Preview safety

Assignment previews are organization-bound, actor-bound, single-use, and expire
after approximately five minutes. The server binds them to the observed routing
revision. If the route changes before apply, the tool returns a stale/conflict
error; inspect current state, create a new preview, show its impact, and ask for
confirmation again. Never suppress replacement warnings or silently regenerate
and apply a preview.
