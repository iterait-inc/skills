# Changelog

## 1.4.0 — 2026-11-16

- Added `scripts/osm_search.mjs`: free prospect search on OpenStreetMap by
  category and place, with phone, email and website when the map has them.
  No Iterait account, credits or API key. See `references/openstreetmap.md`.
- Added `scripts/linkedin.mjs`: LinkedIn people search and profile reading
  through the user's own Chrome, plus connection requests and messages. The
  user signs in by hand, approves every batch in the browser window, and the
  script enforces fixed daily limits. Beta. See `references/linkedin.md`.
- Both tools run on the user's machine and need Node 18.3 or later. LinkedIn also
  needs Google Chrome and `playwright-core`, and does not run in Claude Cowork.

## 1.3.0 — 2026-09-11

- `templates_create` now publishes a typed schema (name pattern, category
  enum, discriminated components with Meta limits) and validates locally
  before any Meta call.
- Backend validation errors surfaced through the MCP now include the field
  location (`components.0.text: Field required`).
- Added `references/templates.md` with the payload shape and full examples,
  including an IMAGE header from an attached file.

## 1.2.0 — 2026-08-24

- Point `prospects_search` last-interaction filters at this organization's
  outbound campaign recipient delivery (`sent` / `delivered` / `read`).
- Treat Meta `failed` as retryable `never`; exclude in-flight `queued`/`unknown`.
- Document `cooldown_days` on last successful send time only and reject
  combinations with explicit interaction states or timestamp bounds.
- Point `contacts_search` failed-delivery / delivered-not-read / read-no-reply /
  no-response queries at the same recipient ledger.
- Do not equate pool prospect IDs with campaign contact IDs.

## 1.1.0 — 2026-08-13

- Added harness-neutral agent creation and safe agent updates.
- Added WhatsApp Embedded Signup, connection state, inventory, diagnostics,
  refresh, assignment preview/apply/removal, and confirmed disconnect guidance.
- Added organization-local prospect interaction filters.
- Made this directory the canonical skill source for internal discovery,
  standalone ZIPs, and Claude Cowork plugin packaging.

## Unreleased

- Document the five normalized campaign statuses (DRAFT, SENDING, RUNNING,
  COMPLETED, FAILED) returned by campaign list, get and results, with their
  meanings and transitions. `campaigns_start` stays DRAFT-only.
- Campaign drafts are single-message: `campaigns_create_draft` accepts exactly one
  step. Replies keep flowing to the agent after a campaign is COMPLETED.
- Mint IMAGE/DOCUMENT `example.header_handle` from `template_image_url` /
  `template_document_url` or attached `template_image_base64` /
  `template_document_base64` on `templates_create`. Cowork should pass JPEG/PNG
  bytes from an attached file as base64; a public HTTPS URL also works. Do not
  invent Meta handles. WebP/HEIC/GIF are rejected.
- Support Claude and Cowork hosted OAuth callbacks through an exact redirect
  allowlist while retaining loopback callbacks for local clients.
- Add prompt-aware SDR conversation analysis with a free deterministic candidate
  preview, charged synchronous batches of ten, and durable campaign-wide jobs.
- Keep analysis server-side and return privacy-reduced findings with opaque
  handles instead of raw transcripts, direct identifiers, or resolved prompts.
- Add a least-privilege `conversations:analyze` scope.

## v0.2.0 — 2026-08-04

- Add shared Iterait prospect-pool search and organization materialization.
- Require explicit approval before a potentially credit-charging prospect unlock.
- Document export locks and materialization accounting fields.
- Require browser approval bound to the exact campaign draft before sending.
- Add Claude Code MCP installation through dynamic OAuth registration.
- Document the September 1, 2026 sunset for `contact_source=kitchen_commerce`.

## v0.1.0 — 2026-08-02

- Initial audited public release with organization contact search, WhatsApp
  templates, DRAFT campaigns, browser-approved starts, and campaign results.
