#!/usr/bin/env node
// LinkedIn prospecting through the user's own Chrome. The user signs in by hand;
// this script never handles credentials and every send needs a click in the window.
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, realpathSync, renameSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const LINKEDIN = "https://www.linkedin.com";
const LEDGER_FILE = "linkedin-ledger.json";

export const LIMITS = {
  actionsPerBatch: 10,
  perDay: { connect: 15, message: 25 },
  noteMaxChars: 200,
  nameMaxChars: 100,
  textMinChars: 1,
  textMaxChars: 1000,
  actionWaitMs: [30_000, 90_000],
  searchPageWaitMs: [4_000, 8_000],
  searchMaxResults: 50,
  searchMaxPages: 10,
  approvalTimeoutMs: 10 * 60_000,
  controlTimeoutMs: 10_000,
};

const PROFILE_URL = /^https:\/\/www\.linkedin\.com\/in\/[A-Za-z0-9\-_%.]+\/?$/;

const NEXT = {
  pending: ["approved", "skipped_duplicate", "not_approved"],
  approved: ["sent", "failed", "not_attempted", "skipped_duplicate"],
};

// English and Spanish accessible names; matched whole, case-insensitive.
const LABELS = {
  connect: ["Invite .+ to connect", "Connect", "Invitar a .+ a conectar", "Conectar"],
  more: ["More", "More actions", "Más", "Más acciones"],
  addNote: ["Add a note", "Añadir una nota"],
  sendWithoutNote: ["Send without a note", "Enviar sin nota"],
  send: ["Send", "Enviar"],
  message: ["Message", "Message .+", "Enviar mensaje", "Enviar mensaje a .+"],
  closeConversation: ["Close your conversation with .+", "Cerrar (tu )?conversación con .+"],
};
// A failure after the ledger records the attempt may have reached LinkedIn.
const MAY_HAVE_SENT = "send_may_have_gone_out";

const label = (control) => new RegExp(`^(${LABELS[control].join("|")})$`, "i");

const NOISE =
  /^(View|Ver)\b.*\b(profile|perfil)\b|degree connection|de \d\S* grado|^[·•]|^\d+(st|nd|rd|th|º|°|er|o)?\+?$|^(Connect|Conectar|Message|Enviar mensaje|Follow|Seguir|Pending|Pendiente|Contact info|Información de contacto)$|^Status is /i;
const HELPER_SUFFIX = /\s*(View .+['’]s profile|Ver (el )?perfil de .+)$/i;
const CONTACT_SUFFIX = /\s*[·•]?\s*(Contact info|Información de contacto)$/i;

export class CliError extends Error {
  constructor(exitCode, message, output) {
    super(message);
    this.exitCode = exitCode;
    this.output = output;
  }
}

const FLAGS = { login: ["timeout-min"], status: [], search: ["keywords", "limit", "out"], profile: ["url"], send: ["batch"] };

const USAGE = `Usage: linkedin.mjs <command>
  login [--timeout-min 10]      open LinkedIn sign-in and wait for you to sign in by hand
  status                        report whether this Chrome profile is signed in
  search --keywords "…" [--limit 20] [--out file.json]
  profile --url https://www.linkedin.com/in/<slug>/
  send --batch batch.json       connection requests and messages, approved in the browser
Exit codes: 0 ok, 1 runtime failure, 2 invalid input or missing setup, 3 not approved.`;

export function parseArgs(argv) {
  const [command, ...rest] = argv;
  if (!Object.hasOwn(FLAGS, command ?? "")) throw new CliError(2, USAGE);
  const opts = {};
  for (let i = 0; i < rest.length; i += 2) {
    const flag = rest[i].startsWith("--") ? rest[i].slice(2) : "";
    if (!FLAGS[command].includes(flag)) throw new CliError(2, `Unknown argument ${rest[i]} for ${command}.\n${USAGE}`);
    if (rest[i + 1] === undefined) throw new CliError(2, `Missing value for --${flag}.`);
    opts[flag] = rest[i + 1];
  }
  const integer = (flag, fallback, min, max) => {
    const value = Number(opts[flag] ?? fallback);
    if (!Number.isInteger(value) || value < min || value > max) throw new CliError(2, `--${flag} must be an integer from ${min} to ${max}.`);
    return value;
  };
  switch (command) {
    case "login":
      return { command, timeoutMin: integer("timeout-min", 10, 1, 60) };
    case "search":
      if (!opts.keywords?.trim()) throw new CliError(2, "search needs --keywords.");
      return { command, keywords: opts.keywords.trim(), limit: integer("limit", 20, 1, LIMITS.searchMaxResults), out: opts.out };
    case "profile": {
      const url = normalizeProfileUrl(opts.url ?? "");
      if (!url) throw new CliError(2, "profile needs --url https://www.linkedin.com/in/<slug>/.");
      return { command, url };
    }
    case "send":
      if (!opts.batch) throw new CliError(2, "send needs --batch <file.json>.");
      return { command, batch: opts.batch };
    default:
      return { command };
  }
}

export function normalizeProfileUrl(href) {
  let url;
  try {
    url = new URL(href, LINKEDIN);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || !/^(www\.)?linkedin\.com$/i.test(url.hostname)) return null;
  const raw = url.pathname.match(/^\/in\/([^/]+)/)?.[1];
  if (!raw) return null;
  let slug;
  try {
    slug = encodeURIComponent(decodeURIComponent(raw).toLowerCase());
  } catch {
    return null;
  }
  const normalized = `${LINKEDIN}/in/${slug}/`;
  return PROFILE_URL.test(normalized) ? normalized : null;
}

// Cc and Cf cover control characters, bidirectional overrides and zero-width characters.
const hasHiddenCharacters = (text) => /[\p{Cc}\p{Cf}]/u.test(text);

export function validateBatch(batch) {
  const errors = [];
  const actions = Array.isArray(batch?.actions) ? batch.actions : null;
  if (!actions || actions.length === 0 || actions.length > LIMITS.actionsPerBatch) {
    throw new CliError(2, `Batch must be { "actions": [...] } with 1 to ${LIMITS.actionsPerBatch} actions.`);
  }
  const seen = new Set();
  const valid = actions.map((action, i) => {
    const at = `actions[${i}]`;
    const allowed = { connect: ["type", "profile_url", "name", "note"], message: ["type", "profile_url", "name", "text"] }[action?.type];
    if (!allowed) return void errors.push(`${at}.type must be "connect" or "message".`);
    const extra = Object.keys(action).filter((key) => !allowed.includes(key));
    if (extra.length) errors.push(`${at} has unknown fields: ${extra.join(", ")}.`);
    if (typeof action.profile_url !== "string" || !PROFILE_URL.test(action.profile_url)) {
      errors.push(`${at}.profile_url must look like https://www.linkedin.com/in/<slug>/.`);
      return null;
    }
    const profile_url = normalizeProfileUrl(action.profile_url);
    if (seen.has(`${action.type} ${profile_url}`)) errors.push(`${at} repeats an earlier ${action.type} to ${profile_url}.`);
    seen.add(`${action.type} ${profile_url}`);
    const { name } = action;
    if (typeof name !== "string" || !name.trim() || name.length > LIMITS.nameMaxChars || hasHiddenCharacters(name)) {
      errors.push(`${at}.name must be the person's name as on the profile: non-empty text of at most ${LIMITS.nameMaxChars} characters without control characters.`);
    }
    if (action.type === "connect") {
      const { note } = action;
      if (note !== undefined && (typeof note !== "string" || !note.trim() || note.length > LIMITS.noteMaxChars || hasHiddenCharacters(note))) {
        errors.push(`${at}.note must be non-empty text of at most ${LIMITS.noteMaxChars} characters without control characters when given.`);
      }
      return { type: "connect", profile_url, name, note };
    }
    const { text } = action;
    if (typeof text !== "string" || text.trim().length < LIMITS.textMinChars || text.length > LIMITS.textMaxChars || hasHiddenCharacters(text.replaceAll("\n", ""))) {
      errors.push(`${at}.text must be ${LIMITS.textMinChars} to ${LIMITS.textMaxChars} characters without control characters other than line breaks.`);
    }
    return { type: "message", profile_url, name, text };
  });
  if (errors.length) throw new CliError(2, `Invalid batch:\n${errors.join("\n")}`);
  return valid;
}

export function advance(action, status, reason) {
  if (!NEXT[action.status]?.includes(status)) throw new Error(`Illegal action transition ${action.status} -> ${status}`);
  action.status = status;
  if (reason) action.reason = reason;
}

export function localDate(date = new Date()) {
  const pad = (n) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function remainingToday(ledger, today) {
  return Object.fromEntries(
    Object.entries(LIMITS.perDay).map(([type, cap]) => [
      type,
      Math.max(0, cap - ledger.sends.filter((send) => send.date === today && send.type === type).length),
    ]),
  );
}

// Every entry counts as a send: "attempting" may have reached LinkedIn, and old entries have no status.
const sentKeys = (ledger) => new Set(ledger.sends.map((send) => `${send.type} ${normalizeProfileUrl(send.profile_url)}`));

export function planBatch(actions, ledger, today) {
  const done = sentKeys(ledger);
  const planned = actions.map((action) => {
    const entry = { ...action, status: "pending" };
    if (done.has(`${action.type} ${action.profile_url}`)) advance(entry, "skipped_duplicate", "already in the send ledger");
    return entry;
  });
  const remaining = remainingToday(ledger, today);
  const exceeded = Object.keys(remaining).filter(
    (type) => planned.filter((a) => a.status === "pending" && a.type === type).length > remaining[type],
  );
  return { actions: planned, remaining, exceeded };
}

export function readLedger(home) {
  const file = join(home, LEDGER_FILE);
  if (!existsSync(file)) return { sends: [] };
  let ledger;
  try {
    ledger = JSON.parse(readFileSync(file, "utf8"));
  } catch (err) {
    throw new CliError(2, `${file} is not valid JSON (${err.message}). Fix or move it by hand; sends stay blocked until then.`);
  }
  if (!Array.isArray(ledger?.sends)) throw new CliError(2, `${file} has no "sends" list. Fix or move it by hand.`);
  return ledger;
}

// Appends the entry, or replaces the earlier entry with the same id.
export function recordSend(home, entry) {
  const ledger = readLedger(home);
  const i = ledger.sends.findIndex((send) => send.id === entry.id);
  if (i === -1) ledger.sends.push(entry);
  else ledger.sends[i] = entry;
  mkdirSync(home, { recursive: true });
  const file = join(home, LEDGER_FILE);
  const temp = `${file}.${process.pid}.tmp`;
  writeFileSync(temp, `${JSON.stringify(ledger, null, 2)}\n`);
  renameSync(temp, file);
}

const escapeHtml = (value) =>
  String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

export function approvalHtml(actions, remaining, token) {
  const rows = actions
    .map((a, i) => {
      const body = a.type === "connect" && a.note === undefined ? "<em>(no note)</em>" : escapeHtml(a.type === "connect" ? a.note : a.text);
      return `<tr><td>${i + 1}</td><td>${a.type === "connect" ? "Connection request" : "Message"}</td><td>${escapeHtml(a.name)}</td>` +
        `<td>${escapeHtml(a.profile_url)}</td><td class="text">${body}</td></tr>`;
    })
    .join("");
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Approve LinkedIn actions</title>
<style>
body{font:15px/1.5 system-ui,sans-serif;margin:24px;color:#1a1a1a;background:#fff}
table{border-collapse:collapse;width:100%;margin:16px 0}
th,td{border:1px solid #ccc;padding:8px;text-align:left;vertical-align:top}
td.text{white-space:pre-wrap;word-break:break-word}
a.choice{display:inline-block;padding:10px 20px;margin-right:12px;border-radius:6px;text-decoration:none;font-weight:600}
#approve{background:#0a66c2;color:#fff}#cancel{border:1px solid #555;color:#1a1a1a}
a.choice:focus{outline:3px solid #f5a623;outline-offset:2px}
</style></head><body><main>
<h1>Approve LinkedIn actions</h1>
<p>An AI agent asks to perform these ${actions.length} actions from the LinkedIn account signed in to this window. Nothing is sent until you approve.</p>
<p>Remaining today: ${remaining.connect} connection requests, ${remaining.message} messages.</p>
<table><thead><tr><th>#</th><th>Action</th><th>Name</th><th>Profile</th><th>Note or message</th></tr></thead><tbody>${rows}</tbody></table>
<p><a class="choice" id="approve" href="#approve-${token}">Approve and send</a><a class="choice" id="cancel" href="#cancel-${token}">Cancel</a></p>
</main></body></html>`;
}

const randomPause = ([min, max]) => new Promise((resolve) => setTimeout(resolve, min + Math.random() * (max - min)));

export const sdrHome = () => process.env.ITERAIT_SDR_HOME || join(homedir(), ".iterait-sdr");

function loadPlaywright(home) {
  try {
    return createRequire(join(home, "package.json"))("playwright-core");
  } catch (err) {
    if (err.code !== "MODULE_NOT_FOUND") throw err;
    const shown = process.env.ITERAIT_SDR_HOME ? home : "~/.iterait-sdr";
    throw new CliError(2, `playwright-core is not installed. Run: npm install --prefix ${shown} playwright-core`);
  }
}

// headless exists only for the test suite; the CLI always opens a visible window.
export async function openBrowser(home, { headless = false } = {}) {
  const { chromium } = loadPlaywright(home);
  let context;
  try {
    context = await chromium.launchPersistentContext(join(home, "linkedin-profile"), {
      channel: "chrome",
      headless,
      viewport: null,
      // Playwright's defaults encrypt the saved session with a fixed key; use the OS keychain instead.
      ignoreDefaultArgs: ["--password-store=basic", "--use-mock-keychain"],
    });
  } catch (err) {
    if (/distribution 'chrome' is not found|executable doesn't exist/i.test(err.message)) {
      throw new CliError(2, "Google Chrome is not installed. Install it from https://www.google.com/chrome/ and retry.");
    }
    throw err;
  }
  context.setDefaultTimeout(LIMITS.controlTimeoutMs);
  return { context, page: context.pages()[0] ?? (await context.newPage()) };
}

export async function screenshot(page, debugDir, name) {
  mkdirSync(debugDir, { recursive: true });
  const file = join(debugDir, `${new Date().toISOString().replace(/[:.]/g, "-")}-${name}.png`);
  try {
    await page.screenshot({ path: file, fullPage: true });
    return file;
  } catch (err) {
    return `(screenshot failed: ${err.message})`;
  }
}

async function assertClear(page) {
  const path = new URL(page.url()).pathname;
  if (/^\/(checkpoint|authwall|uas|login)(\/|$)/.test(path) || (await page.locator('iframe[src*="captcha" i]').count())) {
    throw new CliError(1, `LinkedIn showed ${path} (sign-in, checkpoint or CAPTCHA). The run stopped. Resolve it by hand in the Chrome window, or run login if signed out.`);
  }
}

export async function isSignedIn(page, baseUrl) {
  await page.goto(`${baseUrl}/feed/`, { waitUntil: "load" });
  return new URL(page.url()).pathname.startsWith("/feed");
}

async function login(page, baseUrl, timeoutMin) {
  await page.goto(`${baseUrl}/login`, { waitUntil: "domcontentloaded" });
  process.stderr.write(`Sign in to LinkedIn in the Chrome window. Waiting up to ${timeoutMin} minutes.\n`);
  try {
    await page.waitForURL((url) => url.pathname.startsWith("/feed"), { timeout: timeoutMin * 60_000 });
  } catch {
    throw new CliError(1, `Not signed in after ${timeoutMin} minutes.`);
  }
  return { signed_in: true };
}

const toLines = (text) => text.split("\n").map((line) => line.trim()).filter(Boolean);

export function pickFields(name, lines) {
  const rest = lines
    .slice(lines.indexOf(name) + 1)
    .map((line) => line.replace(CONTACT_SUFFIX, ""))
    .filter((line) => line && line !== name && !NOISE.test(line));
  return { headline: rest[0] ?? "", location: rest[1] ?? "" };
}

export async function searchPeople(page, baseUrl, keywords, limit, { pause = randomPause } = {}) {
  const found = new Map();
  for (let n = 1; n <= LIMITS.searchMaxPages && found.size < limit; n++) {
    if (n > 1) await pause(LIMITS.searchPageWaitMs);
    const url = new URL("/search/results/people/", baseUrl);
    url.searchParams.set("keywords", keywords);
    url.searchParams.set("page", String(n));
    await page.goto(url.href, { waitUntil: "domcontentloaded" });
    await assertClear(page);
    const hasResults = await page.locator('main li a[href*="/in/"]').first().waitFor({ state: "attached" }).then(() => true, () => false);
    if (!hasResults && n === 1) throw new Error("No people results on page 1: the search is empty or LinkedIn's layout changed.");
    if (!hasResults) break;
    const rows = await page.evaluate(() =>
      [...document.querySelectorAll("main li")]
        .filter((li) => li.querySelector('a[href*="/in/"]') && !li.parentElement.closest("main li"))
        .map((li) => ({
          anchors: [...li.querySelectorAll('a[href*="/in/"]')].map((a) => ({ href: a.getAttribute("href"), text: a.innerText })),
          text: li.innerText,
        })),
    );
    const before = found.size;
    for (const row of rows) {
      const anchor = row.anchors
        .map((a) => ({ url: normalizeProfileUrl(a.href), name: toLines(a.text).map((l) => l.replace(HELPER_SUFFIX, "")).find((l) => l && !NOISE.test(l)) }))
        .find((a) => a.url && a.name);
      if (!anchor || found.has(anchor.url)) continue;
      found.set(anchor.url, { name: anchor.name, ...pickFields(anchor.name, toLines(row.text)), profile_url: anchor.url });
    }
    if (found.size === before) break;
  }
  return [...found.values()].slice(0, limit);
}

const topCard = (page) => page.locator("main section").filter({ has: page.locator("h1") }).first();

async function openProfile(page, baseUrl, profileUrl) {
  await page.goto(baseUrl + new URL(profileUrl).pathname, { waitUntil: "domcontentloaded" });
  await assertClear(page);
  const nameFound = await page.locator("main h1").first().waitFor().then(() => true, () => false);
  if (!nameFound) throw new Error("control_not_found: profile name (main h1)");
}

const profileName = async (page) => toLines(await page.locator("main h1").first().innerText())[0] ?? "";
const comparableName = (name) => name.normalize("NFC").replace(/\s+/g, " ").trim().toLowerCase();

export async function readProfile(page, baseUrl, profileUrl) {
  await openProfile(page, baseUrl, profileUrl);
  const name = await profileName(page);
  return { name, ...pickFields(name, toLines(await topCard(page).innerText())), profile_url: profileUrl };
}

const visible = (scope, role, control) => scope.getByRole(role, { name: label(control) }).filter({ visible: true });

// beforeClick runs once the button is visible, so a missing button never reaches it.
async function click(scope, control, beforeClick = () => {}) {
  const button = visible(scope, "button", control).first();
  try {
    await button.waitFor();
  } catch (err) {
    if (err.name !== "TimeoutError") throw err;
    throw new Error(`control_not_found: ${LABELS[control][0]} / ${LABELS[control].at(-1)}`);
  }
  beforeClick();
  await button.click();
}

async function connect(page, note, commit) {
  const card = topCard(page);
  if (await page.getByRole("dialog").filter({ visible: true }).count()) throw new Error("unexpected_dialog: a dialog was already open on the profile");
  if (!(await visible(card, "button", "connect").count())) {
    if (!(await visible(card, "button", "more").count())) throw new Error("control_not_found: Connect (no Connect or More button on the profile card)");
    await click(card, "more");
  }
  try {
    await visible(card, "button", "connect").or(visible(card, "menuitem", "connect")).first().click();
  } catch (err) {
    if (err.name !== "TimeoutError") throw err;
    throw new Error("control_not_found: Connect (not on the card or in the More menu)");
  }
  const dialog = page.getByRole("dialog").filter({ visible: true }).first();
  if (note) {
    await click(dialog, "addNote");
    await dialog.locator("#custom-message, textarea").first().waitFor();
    let box = dialog.locator("#custom-message");
    if (!(await box.count())) box = dialog.locator("textarea");
    if ((await box.count()) !== 1) throw new Error("control_not_found: note textarea in the invitation dialog");
    await box.fill(note);
    if ((await box.inputValue()) !== note) throw new Error("text_mismatch: the note box does not hold the approved note");
    await click(dialog, "send", commit);
  } else {
    await click(dialog, "sendWithoutNote", commit);
  }
  const closed = await dialog.waitFor({ state: "hidden" }).then(() => true, () => false);
  if (!closed) throw new Error("send_not_confirmed: the invitation dialog stayed open");
}

async function message(page, text, commit) {
  const composer = page.locator('div[role="textbox"][contenteditable="true"]').filter({ visible: true });
  if (await composer.count()) throw new Error("conversation_overlay_open: close the open LinkedIn chat windows, then re-run");
  await click(topCard(page), "message");
  const dialog = page.getByRole("dialog").filter({ visible: true });
  const opened = await composer.or(dialog).first().waitFor().then(() => true, () => false);
  if (!opened) throw new Error("control_not_found: message box after clicking Message");
  if (!(await composer.count())) throw new Error("not_connected: LinkedIn offered InMail or a paywall instead of a message box");
  if ((await composer.count()) !== 1) throw new Error("control_not_found: more than one message box opened");
  const form = page.locator("form").filter({ has: composer });
  if ((await form.count()) !== 1) throw new Error("control_not_found: message form around the message box");
  if (await form.getByText(/InMail/i).count()) throw new Error("not_connected: only InMail is available");
  if ((await composer.innerText()).trim()) throw new Error("message_box_not_empty: LinkedIn restored a draft; clear it by hand");
  await composer.click();
  for (const [i, line] of text.split("\n").entries()) {
    if (i) await page.keyboard.press("Shift+Enter");
    await page.keyboard.insertText(line);
  }
  const lineEndings = (value) => value.replace(/\r\n?/g, "\n");
  if (lineEndings(await composer.innerText()) !== lineEndings(text)) throw new Error("text_mismatch: the message box does not hold the approved text");
  const send = form.getByRole("button", { name: label("send") }).and(form.locator('[type="submit"]')).filter({ visible: true }).first();
  try {
    await send.waitFor();
  } catch (err) {
    if (err.name !== "TimeoutError") throw err;
    throw new Error("control_not_found: Send / Enviar submit button in the message form");
  }
  const box = await composer.elementHandle();
  commit();
  await send.click();
  const cleared = await page
    .waitForFunction((element) => !element.innerText.trim(), box, { timeout: LIMITS.controlTimeoutMs })
    .then(() => true, () => false);
  if (!cleared) throw new Error("send_not_confirmed: the message box did not clear after Send");
  try {
    const close = visible(page, "button", "closeConversation");
    if ((await close.count()) === 1) await close.click();
  } catch {
    // The message is sent; a chat left open makes the next message stop before typing.
  }
}

// Returns the action's outcome. The ledger entry is written just before the final click,
// so a failure or crash after it can never lead a re-run to send twice.
async function performAction(page, baseUrl, action, home) {
  await openProfile(page, baseUrl, action.profile_url);
  const landedPath = new URL(page.url()).pathname;
  const profile_url = normalizeProfileUrl(landedPath);
  if (!profile_url) throw new Error(`unexpected_page: LinkedIn opened ${landedPath}, not a member profile`);
  if (sentKeys(readLedger(home)).has(`${action.type} ${profile_url}`)) {
    return { status: "skipped_duplicate", reason: `already in the send ledger as ${profile_url}` };
  }
  const shown = await profileName(page);
  if (comparableName(shown) !== comparableName(action.name)) {
    throw new Error(`profile_mismatch: the profile shows "${shown}", the batch names "${action.name}"`);
  }
  const entry = { id: randomUUID(), date: localDate(), type: action.type, profile_url, at: new Date().toISOString(), status: "attempting" };
  let recorded = false;
  const commit = () => {
    recordSend(home, entry);
    recorded = true;
  };
  try {
    if (action.type === "connect") await connect(page, action.note, commit);
    else await message(page, action.text, commit);
  } catch (err) {
    if (recorded) err.message = `${MAY_HAVE_SENT}: ${err.message}. Check LinkedIn by hand; the ledger keeps this action so a re-run skips it`;
    throw err;
  }
  try {
    recordSend(home, { ...entry, status: "sent" });
  } catch (err) {
    return { status: "sent", reason: `sent, but the ledger still lists it as attempting: ${err.message}` };
  }
  return { status: "sent" };
}

export async function awaitApproval(page, actions, remaining, timeoutMs = LIMITS.approvalTimeoutMs) {
  await page.goto("about:blank");
  const token = randomUUID();
  await page.setContent(approvalHtml(actions, remaining, token));
  await page.bringToFront();
  const decided = await page
    .waitForURL((url) => url.hash === `#approve-${token}` || url.hash === `#cancel-${token}`, { timeout: timeoutMs })
    .then(() => true, () => false);
  return decided && new URL(page.url()).hash === `#approve-${token}`;
}

export async function sendBatch(page, baseUrl, plan, { home, pause = randomPause, approvalTimeoutMs } = {}) {
  const { actions } = plan;
  if (!(await isSignedIn(page, baseUrl))) {
    throw new CliError(1, `Not signed in to LinkedIn (landed on ${new URL(page.url()).pathname}). Run login, then retry.`);
  }
  const pending = actions.filter((a) => a.status === "pending");
  const approved = await awaitApproval(page, pending, plan.remaining, approvalTimeoutMs);
  for (const action of pending) advance(action, approved ? "approved" : "not_approved", approved ? undefined : "not_approved");
  let attempted = 0;
  let stopped = false;
  for (const action of actions.filter((a) => a.status === "approved")) {
    if (stopped) {
      advance(action, "not_attempted", "an earlier action failed");
      continue;
    }
    if (attempted++) await pause(LIMITS.actionWaitMs);
    try {
      const { status, reason } = await performAction(page, baseUrl, action, home);
      advance(action, status, reason);
    } catch (err) {
      advance(action, "failed", `${err.message} (screenshot: ${await screenshot(page, join(home, "debug"), action.type)})`);
      stopped = true;
    }
  }
  // Counted from this run's outcomes, so an unreadable ledger now cannot hide sends already made.
  const used = (type) => actions.filter((a) => a.type === type && (a.status === "sent" || a.reason?.startsWith(MAY_HAVE_SENT))).length;
  const remaining_today = Object.fromEntries(Object.entries(plan.remaining).map(([type, left]) => [type, Math.max(0, left - used(type))]));
  return { results: toResults(actions), remaining_today };
}

const toResults = (actions) => actions.map(({ type, profile_url, status, reason }) => ({ type, profile_url, status, reason: reason ?? null }));

async function withBrowser(home, fn, { screenshotOnError = true } = {}) {
  const { context, page } = await openBrowser(home);
  try {
    return await fn(page);
  } catch (err) {
    if (screenshotOnError) err.message += ` (screenshot: ${await screenshot(page, join(home, "debug"), "error")})`;
    throw err;
  } finally {
    await context.close();
  }
}

export async function run(args, home, today = localDate()) {
  switch (args.command) {
    case "login":
      return withBrowser(home, (page) => login(page, LINKEDIN, args.timeoutMin), { screenshotOnError: false });
    case "status":
      return withBrowser(home, async (page) => ({ signed_in: await isSignedIn(page, LINKEDIN) }), { screenshotOnError: false });
    case "profile":
      return withBrowser(home, (page) => readProfile(page, LINKEDIN, args.url));
    case "search": {
      const results = await withBrowser(home, (page) => searchPeople(page, LINKEDIN, args.keywords, args.limit));
      if (!args.out) return { results };
      writeFileSync(args.out, `${JSON.stringify({ results }, null, 2)}\n`);
      return { count: results.length, out: args.out };
    }
    case "send": {
      let batch;
      try {
        batch = JSON.parse(readFileSync(args.batch, "utf8"));
      } catch (err) {
        throw new CliError(2, `Cannot read batch ${args.batch}: ${err.message}`);
      }
      const plan = planBatch(validateBatch(batch), readLedger(home), today);
      const [type] = plan.exceeded;
      if (type) {
        const wanted = plan.actions.filter((a) => a.status === "pending" && a.type === type).length;
        throw new CliError(2, `Daily cap: the batch has ${wanted} new ${type} actions and ${plan.remaining[type]} are left today.`, {
          remaining_today: plan.remaining,
        });
      }
      if (!plan.actions.some((a) => a.status === "pending")) return { results: toResults(plan.actions), remaining_today: plan.remaining };
      return withBrowser(home, (page) => sendBatch(page, LINKEDIN, plan, { home }));
    }
  }
}

async function main() {
  try {
    const output = await run(parseArgs(process.argv.slice(2)), sdrHome());
    process.stdout.write(`${JSON.stringify(output)}\n`);
    const statuses = (output.results ?? []).map((r) => r.status);
    process.exitCode = statuses.includes("failed") || output.results?.some((r) => r.reason?.startsWith("sent, but")) ? 1 : statuses.includes("not_approved") ? 3 : 0;
  } catch (err) {
    process.stdout.write(`${JSON.stringify(err.output ?? { error: err.message })}\n`);
    process.stderr.write(`${err.message}\n`);
    process.exitCode = err instanceof CliError ? err.exitCode : 1;
  }
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
