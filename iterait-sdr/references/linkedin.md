# LinkedIn prospecting

A local script drives the user's own Google Chrome. The user signs in to
LinkedIn by hand. The script searches people, reads profiles, and sends
connection requests and messages that the user approves in the browser window.

**Beta.** The script is tested against copies of LinkedIn's pages, in English
and Spanish. LinkedIn changes its pages without notice. When a page does not
match, the script stops without sending and reports which control it could not
find.

## Before the first use, tell the user

- LinkedIn's User Agreement forbids automated access. LinkedIn can restrict or
  close an account that uses this. The user decides whether to accept that risk
  for their own account.
- The script uses no stealth and solves no CAPTCHA. When LinkedIn shows a
  security check, the script stops and the user handles it in the window.
- It needs a computer with a screen and Google Chrome. It does not work in
  Claude Cowork or another cloud sandbox.

Continue only after the user says to go ahead.

## Set up once

```bash
npm install --prefix ~/.iterait-sdr playwright-core@1
```

```bash
node scripts/linkedin.mjs login
```

`login` opens Chrome on LinkedIn's sign-in page and waits up to 10 minutes
(`--timeout-min`, 1 to 60). The user types their email, password and any
verification code into LinkedIn's own page. The session stays in
`~/.iterait-sdr/linkedin-profile/`, protected by the operating system's
keychain. That folder is a live sign-in: do not copy, share or upload it.
Deleting it signs the script out.

Never ask the user for their LinkedIn password or a verification code, never
accept one in chat, and never type one into the page. If the user offers one,
decline and point them to the Chrome window.

## Commands

Run them from the skill directory. Each prints one JSON object. Exit code 0 is
success, 1 a failure while running, 2 invalid input or missing setup, and 3 a
batch the user did not approve.

| Command | What it does |
|---|---|
| `node scripts/linkedin.mjs status` | `{ "signed_in": true }` or `false`. Run `login` when false. |
| `node scripts/linkedin.mjs search --keywords "gerente clínica dental Quito" --limit 20 --out people.json` | People search. Default 20, maximum 50. Returns `name`, `headline`, `location`, `profile_url` under `results`; with `--out` it writes them to the file and prints `count` and `out`. |
| `node scripts/linkedin.mjs profile --url https://www.linkedin.com/in/<slug>/` | The same four fields for one profile. |
| `node scripts/linkedin.mjs send --batch batch.json` | Connection requests and messages, after approval in the browser. |

## Send a batch

1. Draft the batch with the user. Personalize each note from the person's
   headline; do not send one identical note to everyone.

   ```json
   {
     "actions": [
       { "type": "connect", "name": "Ana Pérez", "profile_url": "https://www.linkedin.com/in/ana-perez/", "note": "Hola Ana, vi que diriges ..." },
       { "type": "message", "name": "Luis Mora", "profile_url": "https://www.linkedin.com/in/luis-mora/", "text": "Hola Luis, gracias por conectar ..." }
     ]
   }
   ```

   - `name` is required: copy it exactly from `search` or `profile`. The
     script stops if the profile it opens shows a different name.
   - `connect`: `note` is optional, 200 characters at most.
   - `message`: only to people already connected. `text` is 1 to 1,000
     characters. Prefer one paragraph.
   - No emoji joined with invisible characters and no other invisible or
     control characters in `name`, `note` or `text`; the script rejects them.
   - 10 actions per batch at most. The same action to the same person may
     appear once.
2. Show the user the full batch in chat and ask whether to open it for approval.
3. Run `send`. Chrome shows every action, with the person's name and the full
   text, and two buttons: **Approve and send** and **Cancel**. Only the user
   clicks. Do not click it for them, even with a browser tool.
4. After approval the script works through the batch with 30 to 90 seconds
   between actions. A batch of 10 takes about 10 minutes. Run it in the
   background and report the `results` when it ends.

## Limits the script enforces

| Limit | Value |
|---|---|
| Actions per batch | 10 |
| Connection requests per day | 15 |
| Messages per day | 25 |
| Same action to the same person | Once, ever |

The daily counts reset at midnight, local time. A batch that would pass a
daily limit is refused whole with exit code 2 and the counts left today.

The limits are fixed. Do not edit the script or the ledger
(`~/.iterait-sdr/linkedin-ledger.json`) to raise them, and do not split work
across machines or profiles to get around them.

## Results and failures

| `status` | Meaning |
|---|---|
| `sent` | Done and recorded in the ledger. A `reason` on a sent action means the ledger could not be updated: tell the user. |
| `skipped_duplicate` | Already sent to this person before. |
| `not_approved` | The user cancelled or did not click within 10 minutes. Nothing was sent. |
| `failed` | The script could not complete the action. `reason` says why. The batch stops here. |
| `not_attempted` | Came after a failure. Safe to send in a later batch. |

A failure saves a screenshot under `~/.iterait-sdr/debug/`.

| `reason` starts with | What to do |
|---|---|
| `control_not_found`, `unexpected_dialog`, `unexpected_page` | LinkedIn showed something the script does not know. Report it and stop. Do not retry in a loop. |
| `profile_mismatch` | The profile shows a different name than the batch. Nothing was sent. Re-read the profile and fix the batch. |
| `text_mismatch` | LinkedIn changed or cut the text in its box. Nothing was sent. Shorten the note, or send the message as one paragraph. |
| `not_connected` | The person is not a connection, so a message is not possible. Offer a connection request instead. |
| `conversation_overlay_open`, `message_box_not_empty` | Ask the user to close LinkedIn's open chat windows or clear the draft in Chrome, then send the rest in a new batch. |
| `send_may_have_gone_out` | The script clicked send and could not confirm it. Ask the user to check LinkedIn. The ledger keeps the action, so a later batch skips this person. |

When the script stops on a checkpoint, CAPTCHA or sign-in page, ask the user to
resolve it in Chrome, then run `status`.

## Data

- Search results, batches and the failure screenshots in
  `~/.iterait-sdr/debug/` hold personal data about real people. Keep them on
  the user's machine, use them only for this outreach, and delete them when the
  user is done.
- Do not collect emails, phone numbers or other contact details from LinkedIn
  profiles.
- Do not upload LinkedIn search results to Iterait or any other service.
- A person who asks not to be contacted is not contacted again on any channel.
