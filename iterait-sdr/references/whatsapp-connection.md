# WhatsApp connection tools

Use these tools for WhatsApp Embedded Signup, normalized connection state,
readiness diagnosis, refresh, and disconnect. The browser provenance for signup
must remain `app.joiniterait.com`.

## Connect with Embedded Signup

1. Call `whatsapp_connection_get` without an attempt ID. If numbers are already
   connected, report that state and do not start another signup unless requested.
2. Call `whatsapp_connection_start`. It returns `connection_attempt_id`, an
   `open_url` action, expiry, and polling guidance.
3. Give the user the returned Iterait URL. Never replace it with a Meta URL,
   reconstruct its query string, or automate the browser approval.
4. Wait while the user completes signup.
5. Poll `whatsapp_connection_get(connection_attempt_id=...)` according to
   `poll_after_ms` until connected, failed, expired, or user cancellation.
6. On success, call `whatsapp_phone_numbers_list` and report readiness using
   privacy-reduced values.

Start actions expire after approximately ten minutes. If an attempt expires,
create a new one instead of reusing its URL.

## Inspect, refresh, and diagnose

- Use `whatsapp_connection_get` for normalized status, stage, connected count,
  safe error text, and update time.
- Use `whatsapp_connection_diagnostics` when the connection exists but is not
  operational. Report each returned check and its remediation signal.
- Use `whatsapp_connection_refresh` only when the user asks to resync or when
  stored connection assets may be stale. It syncs from Iterait's stored provider
  state; it does not launch Embedded Signup.

Do not repeatedly refresh as a polling substitute.

## Disconnect

Disconnect is destructive and always uses two calls:

1. Resolve the exact `phone_number_id` with `whatsapp_phone_numbers_list` or
   `whatsapp_phone_number_get`.
2. Call `whatsapp_connection_disconnect_preview(phone_number_id=...)`.
3. Show the critical warnings and explain that routing assignments will be
   removed and Iterait will stop routing the number.
4. Obtain explicit user confirmation after showing that preview.
5. Call `whatsapp_connection_disconnect(preview_id=..., confirm=true)` once.

Disconnect previews are actor-bound, organization-bound, single-use, and expire
after approximately five minutes. If expired, already used, or stale because
routing changed, create and confirm a new preview. Never retry a failed apply by
inventing or reusing another actor's preview ID.
