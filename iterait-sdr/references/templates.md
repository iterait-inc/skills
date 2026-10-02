# WhatsApp templates (`templates_create`)

`templates_create` takes one argument, `template`, shaped like Meta's
message-template payload plus Iterait media-source fields. The MCP server
validates the whole payload locally before anything reaches Meta, and
validation errors name the failing field (for example
`components.1.text: FOOTER text cannot contain emojis`). Templates that fail
at Meta still leave a `FAILED_TO_CREATE` record, so get the payload right
first.

## Top-level fields

| Field | Required | Rule |
| --- | --- | --- |
| `name` | yes | `^[a-z0-9_]+$`, max 512. Use a versioned slug: `promo_septiembre_v1`. |
| `category` | yes | `MARKETING`, `UTILITY`, or `AUTHENTICATION`. Outreach is `MARKETING`. |
| `language_code` | no | Meta locale, default `es`. Also `es_MX`, `en_US`, etc. |
| `parameter_format` | no | `POSITIONAL` (default, `{{1}}`) or `NAMED` (`{{first_name}}`). Do not mix. |
| `components` | yes | 1 to 4 items. Exactly one `BODY`; at most one each of `HEADER`, `FOOTER`, `BUTTONS`. |
| `template_image_url` | for IMAGE header | Public `https://` JPEG or PNG. |
| `template_image_base64` | for IMAGE header | JPEG or PNG bytes as base64 or a data URI. Use when the user attached a file. Not persisted. |
| `template_document_url` | for DOCUMENT header | Public `https://` PDF. |
| `template_document_base64` | for DOCUMENT header | PDF bytes as base64 or a data URI. |
| `whatsapp_business_account_id` | no | Only when the org has more than one WABA. |

Provide a URL or base64 for a media header, never both. Never invent
`example.header_handle`; Iterait mints it from the source you provide. WebP,
HEIC, and GIF are rejected.

## Component rules

- **HEADER** — `format` is `TEXT` (default), `IMAGE`, `DOCUMENT`, `VIDEO`, or
  `LOCATION`. `TEXT` needs `text` up to 60 characters, no newlines, no emojis,
  no `*`, `_`, `~`, or backtick formatting, at most one variable. Media formats
  carry no `text`.
- **BODY** — `text` up to 1024 characters. A variable cannot be the first or
  last thing in the text. With variables, add `example.body_text` (positional)
  or `example.body_text_named_params` (named).
- **FOOTER** — `text` up to 60 characters, no newlines, no emojis, no variables.
- **BUTTONS** — 1 to 10 buttons. Labels up to 25 characters and unique. At most
  2 `URL`, 1 `PHONE_NUMBER`, 1 `COPY_CODE`. `URL` needs an `https://` url and
  an `example` if the url ends in `{{1}}`. `PHONE_NUMBER` needs an E.164 number.

## Example: text only

```json
{
  "name": "seguimiento_demo_v1",
  "category": "MARKETING",
  "language_code": "es",
  "components": [
    {
      "type": "BODY",
      "text": "Hola {{1}}, soy {{2}} de Iterait. Vi que te interesa automatizar WhatsApp. ¿Te muestro una demo de 10 minutos?",
      "example": { "body_text": [["Ana", "Juan"]] }
    },
    { "type": "FOOTER", "text": "Responde STOP para no recibir más mensajes" },
    {
      "type": "BUTTONS",
      "buttons": [
        { "type": "QUICK_REPLY", "text": "Sí, quiero la demo" },
        { "type": "QUICK_REPLY", "text": "Ahora no" }
      ]
    }
  ]
}
```

## Example: image header from an attached file

Read the attached JPEG or PNG, base64-encode it, and pass it at the top level.
The header component itself carries only `type` and `format`.

```json
{
  "name": "promo_septiembre_v1",
  "category": "MARKETING",
  "language_code": "es",
  "template_image_base64": "data:image/png;base64,iVBORw0KGgo...",
  "components": [
    { "type": "HEADER", "format": "IMAGE" },
    {
      "type": "BODY",
      "text": "Hola {{1}}, este mes tenemos 20% de descuento en el plan anual. ¿Quieres que te cuente más?",
      "example": { "body_text": [["Ana"]] }
    },
    { "type": "FOOTER", "text": "Responde STOP para salir" },
    {
      "type": "BUTTONS",
      "buttons": [
        { "type": "QUICK_REPLY", "text": "Cuéntame más" },
        { "type": "URL", "text": "Ver oferta", "url": "https://joiniterait.com/promo" }
      ]
    }
  ]
}
```

For a public image, replace `template_image_base64` with
`"template_image_url": "https://cdn.example.com/promo.png"`.

## Example: named parameters

```json
{
  "name": "recordatorio_cita_v1",
  "category": "UTILITY",
  "parameter_format": "NAMED",
  "components": [
    {
      "type": "BODY",
      "text": "Hola {{first_name}}, te recordamos tu cita el {{appointment_date}}. Confirma con un mensaje.",
      "example": {
        "body_text_named_params": [
          { "param_name": "first_name", "example": "Ana" },
          { "param_name": "appointment_date", "example": "12 de septiembre" }
        ]
      }
    }
  ]
}
```

## After creation

The response carries `template_id` and `status`. `PENDING` means Meta is
reviewing; use `templates_list` later to confirm `APPROVED` before drafting a
campaign. `FAILED_TO_CREATE` with a `status_reason` means Meta rejected the
payload; fix the copy and create a new name, since the failed record stays.
