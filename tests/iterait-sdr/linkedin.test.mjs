import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, before, describe, test } from "node:test";
import { fileURLToPath } from "node:url";

import {
  CliError,
  LIMITS,
  approvalHtml,
  awaitApproval,
  normalizeProfileUrl,
  openBrowser,
  parseArgs,
  planBatch,
  readLedger,
  readProfile,
  recordSend,
  run,
  searchPeople,
  sendBatch,
  validateBatch,
} from "../../iterait-sdr/scripts/linkedin.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const SCRIPT = join(HERE, "../../iterait-sdr/scripts/linkedin.mjs");
const FIXTURES = join(HERE, "fixtures/linkedin");
const JANE = "https://www.linkedin.com/in/jane-doe/";
const JUANA = "https://www.linkedin.com/in/juana-perez/";
const NO_CONNECT = "https://www.linkedin.com/in/no-connect/";
const profile = (slug) => `https://www.linkedin.com/in/${slug}/`;
const TODAY = "2026-11-16";
const REMAINING = { connect: 15, message: 25 };

const tempHome = () => mkdtempSync(join(tmpdir(), "iterait-sdr-test-"));
const rejectsWith = (fn, exitCode, pattern) =>
  assert.throws(fn, (err) => err instanceof CliError && err.exitCode === exitCode && pattern.test(err.message));
const sends = (type, count, date = TODAY) =>
  Array.from({ length: count }, (_, i) => ({ date, type, profile_url: `https://www.linkedin.com/in/p${i}/`, at: `${date}T10:00:00.000Z` }));

describe("batch validation", () => {
  test("accepts connect and message actions and normalizes profile URLs", () => {
    const actions = validateBatch({
      actions: [
        { type: "connect", profile_url: "https://www.linkedin.com/in/Jane-Doe", name: "Jane Doe", note: "Hola Jane" },
        { type: "message", profile_url: JANE, name: "Jane Doe", text: "Hi\nthere" },
      ],
    });
    assert.deepEqual(actions, [
      { type: "connect", profile_url: JANE, name: "Jane Doe", note: "Hola Jane" },
      { type: "message", profile_url: JANE, name: "Jane Doe", text: "Hi\nthere" },
    ]);
  });

  const connect = { type: "connect", profile_url: JANE, name: "Jane Doe" };
  const message = { type: "message", profile_url: JANE, name: "Jane Doe" };
  const invalid = {
    "more than ten actions": { actions: Array.from({ length: 11 }, (_, i) => ({ ...connect, profile_url: `https://www.linkedin.com/in/p${i}/` })) },
    "no actions": { actions: [] },
    "a company URL": { actions: [{ ...connect, profile_url: "https://www.linkedin.com/company/acme/" }] },
    "another host": { actions: [{ ...connect, profile_url: "https://evil.example/in/jane/" }] },
    "a query string": { actions: [{ ...connect, profile_url: `${JANE}?x=1` }] },
    "a missing name": { actions: [{ type: "connect", profile_url: JANE }] },
    "a blank name": { actions: [{ ...connect, name: "  " }] },
    "a name over 100 characters": { actions: [{ ...connect, name: "a".repeat(101) }] },
    "a name with a bidirectional override": { actions: [{ ...connect, name: "Jane ‮eoD" }] },
    "a note over 200 characters": { actions: [{ ...connect, note: "a".repeat(201) }] },
    "a note with a zero-width space": { actions: [{ ...connect, note: "Hi​ Jane" }] },
    "a note with a line break": { actions: [{ ...connect, note: "Hi\nJane" }] },
    "an empty message": { actions: [{ ...message, text: "  " }] },
    "a message over 1000 characters": { actions: [{ ...message, text: "a".repeat(1001) }] },
    "a message with a tab": { actions: [{ ...message, text: "Hi\tJane" }] },
    "a message with a carriage return": { actions: [{ ...message, text: "Hi\r\nJane" }] },
    "an unknown type": { actions: [{ ...connect, type: "follow" }] },
    "an unknown field": { actions: [{ ...connect, text: "wrong field" }] },
    "the same person twice in different case": { actions: [connect, { ...connect, profile_url: "https://www.linkedin.com/in/JANE-DOE" }] },
  };
  for (const [name, batch] of Object.entries(invalid)) {
    test(`rejects ${name}`, () => rejectsWith(() => validateBatch(batch), 2, /batch/i));
  }

  test("accepts the limits exactly", () => {
    assert.equal(validateBatch({ actions: [{ ...connect, name: "a".repeat(100), note: "a".repeat(200) }] }).length, 1);
    assert.equal(validateBatch({ actions: [{ ...message, text: "a".repeat(1000) }] }).length, 1);
  });
});

describe("planning against the ledger", () => {
  test("skips actions already sent or attempted on any date, per type", () => {
    const ledger = {
      sends: [
        { date: "2026-01-02", type: "connect", profile_url: JANE, at: "2026-01-02T10:00:00.000Z" },
        { id: "a", date: "2026-01-03", type: "connect", profile_url: JUANA, at: "2026-01-03T10:00:00.000Z", status: "attempting" },
      ],
    };
    const plan = planBatch(
      validateBatch({
        actions: [
          { type: "connect", profile_url: JANE, name: "Jane Doe" },
          { type: "connect", profile_url: JUANA, name: "Juana Pérez" },
          { type: "message", profile_url: JANE, name: "Jane Doe", text: "Hi" },
        ],
      }),
      ledger,
      TODAY,
    );
    assert.deepEqual(plan.actions.map((a) => a.status), ["skipped_duplicate", "skipped_duplicate", "pending"]);
    assert.deepEqual(plan.exceeded, []);
  });

  test("a re-run with a differently cased or escaped profile URL is a duplicate", () => {
    const ledger = { sends: [{ date: TODAY, type: "connect", profile_url: "https://www.linkedin.com/in/jos%c3%a9-p/", at: "t" }] };
    const plan = planBatch(
      validateBatch({
        actions: [
          { type: "connect", profile_url: "https://www.linkedin.com/in/JOS%C3%A9-P/", name: "José P" },
          { type: "connect", profile_url: "https://www.linkedin.com/in/Jane-Doe/", name: "Jane Doe" },
        ],
      }),
      { sends: [...ledger.sends, { date: TODAY, type: "connect", profile_url: JANE, at: "t" }] },
      TODAY,
    );
    assert.deepEqual(plan.actions.map((a) => a.status), ["skipped_duplicate", "skipped_duplicate"]);
  });

  test("counts only today's entries, attempted ones included, against the daily caps", () => {
    const attempting = sends("connect", 4).map((send, i) => ({ ...send, id: `a${i}`, status: "attempting" }));
    const ledger = { sends: [...sends("connect", 10), ...attempting, ...sends("connect", 15, "2026-11-15"), ...sends("message", 25, "2026-11-15")] };
    const plan = planBatch(validateBatch({ actions: [{ type: "connect", profile_url: JANE, name: "Jane Doe" }] }), ledger, TODAY);
    assert.deepEqual(plan.remaining, { connect: 1, message: 25 });
    assert.deepEqual(plan.exceeded, []);
  });

  test("flags a batch that would pass a daily cap", () => {
    const ledger = { sends: [...sends("connect", 14), ...sends("message", LIMITS.perDay.message)] };
    const plan = planBatch(
      validateBatch({
        actions: [
          { type: "connect", profile_url: JANE, name: "Jane Doe" },
          { type: "connect", profile_url: JUANA, name: "Juana Pérez" },
          { type: "message", profile_url: JANE, name: "Jane Doe", text: "Hi" },
        ],
      }),
      ledger,
      TODAY,
    );
    assert.deepEqual(plan.exceeded.sort(), ["connect", "message"]);
  });
});

describe("send ledger", () => {
  test("appends entries, updates an entry by id and leaves no temp files", () => {
    const home = tempHome();
    recordSend(home, { id: "1", date: TODAY, type: "connect", profile_url: JANE, at: "t1", status: "attempting" });
    recordSend(home, { id: "2", date: TODAY, type: "message", profile_url: JANE, at: "t2", status: "attempting" });
    recordSend(home, { id: "1", date: TODAY, type: "connect", profile_url: JANE, at: "t1", status: "sent" });
    assert.deepEqual(readLedger(home).sends.map((s) => [s.at, s.status]), [["t1", "sent"], ["t2", "attempting"]]);
    assert.deepEqual(readdirSync(home), ["linkedin-ledger.json"]);
  });

  test("refuses a corrupt ledger instead of overwriting it", () => {
    const home = tempHome();
    writeFileSync(join(home, "linkedin-ledger.json"), "{not json");
    rejectsWith(() => recordSend(home, { id: "1", date: TODAY, type: "connect", profile_url: JANE, at: "t" }), 2, /not valid JSON/);
    assert.equal(readFileSync(join(home, "linkedin-ledger.json"), "utf8"), "{not json");
  });
});

describe("profile URLs", () => {
  test("normalizes LinkedIn profile links", () => {
    assert.equal(normalizeProfileUrl("https://www.linkedin.com/in/jane-doe?miniProfileUrn=x"), JANE);
    assert.equal(normalizeProfileUrl("https://linkedin.com/in/jane-doe/details/experience/"), JANE);
    assert.equal(normalizeProfileUrl("/in/jane-doe/"), JANE);
  });

  test("gives one key per person regardless of case and percent-encoding", () => {
    for (const href of ["/in/Jane-Doe/", "/in/jane-doe", "https://www.linkedin.com/in/JANE-DOE/"]) assert.equal(normalizeProfileUrl(href), JANE, href);
    const jose = "https://www.linkedin.com/in/jos%C3%A9-p/";
    for (const href of ["/in/jos%c3%a9-p/", "/in/JOS%C3%A9-P", "/in/José-p/", "/in/JOSÉ-P/"]) assert.equal(normalizeProfileUrl(href), jose, href);
  });

  test("rejects anything that is not a LinkedIn member profile", () => {
    for (const href of ["https://evil.example/in/jane/", "http://www.linkedin.com/in/jane/", "https://www.linkedin.com/company/acme/", "/in/", "https://www.linkedin.com.evil.example/in/x/", "/in/%zz/"]) {
      assert.equal(normalizeProfileUrl(href), null, href);
    }
  });
});

describe("approval page", () => {
  test("renders batch text as text, never as markup", () => {
    const html = approvalHtml([{ type: "connect", profile_url: JANE, name: "<i>Jane</i>", note: '<script>alert("x")</script>' }], REMAINING, "t");
    assert.match(html, /&lt;script&gt;alert\(&quot;x&quot;\)&lt;\/script&gt;/);
    assert.match(html, /&lt;i&gt;Jane&lt;\/i&gt;/);
    assert.doesNotMatch(html, /<script|<i>/i);
  });

  test("marks a missing note so it differs from a note that reads (no note)", () => {
    const missing = approvalHtml([{ type: "connect", profile_url: JANE, name: "Jane Doe" }], REMAINING, "t");
    const literal = approvalHtml([{ type: "connect", profile_url: JANE, name: "Jane Doe", note: "(no note)" }], REMAINING, "t");
    assert.match(missing, /<em>\(no note\)<\/em>/);
    assert.doesNotMatch(literal, /<em>/);
  });
});

describe("command line", () => {
  test("parses search limits and rejects unknown or over-limit flags", () => {
    assert.deepEqual(parseArgs(["search", "--keywords", "cfo quito"]), { command: "search", keywords: "cfo quito", limit: 20, out: undefined });
    rejectsWith(() => parseArgs(["search", "--keywords", "x", "--limit", "51"]), 2, /limit/);
    rejectsWith(() => parseArgs(["send", "--batch", "b.json", "--yes", "1"]), 2, /Unknown argument --yes/);
    rejectsWith(() => parseArgs(["login", "--password", "x"]), 2, /Unknown argument --password/);
    rejectsWith(() => parseArgs(["profile", "--url", "https://evil.example/in/x/"]), 2, /profile needs/);
  });

  const cli = (home, ...args) => spawnSync(process.execPath, [SCRIPT, ...args], { env: { ...process.env, ITERAIT_SDR_HOME: home }, encoding: "utf8" });

  test("tells the user how to install playwright-core when it is missing", () => {
    const home = tempHome();
    const result = cli(home, "status");
    assert.equal(result.status, 2);
    assert.match(result.stderr, new RegExp(`npm install --prefix ${home} playwright-core`));
  });

  test("rejects an invalid batch before opening any browser", () => {
    const home = tempHome();
    const batch = join(home, "batch.json");
    writeFileSync(batch, JSON.stringify({ actions: [{ type: "connect", profile_url: "https://evil.example/in/x/", name: "X" }] }));
    const result = cli(home, "send", "--batch", batch);
    assert.equal(result.status, 2);
    assert.match(result.stderr, /Invalid batch/);
  });

  test("rejects a batch over the daily cap before opening any browser", async () => {
    const home = tempHome();
    writeFileSync(join(home, "linkedin-ledger.json"), JSON.stringify({ sends: sends("connect", 15) }));
    const batch = join(home, "batch.json");
    writeFileSync(batch, JSON.stringify({ actions: [{ type: "connect", profile_url: JANE, name: "Jane Doe" }] }));
    await assert.rejects(run(parseArgs(["send", "--batch", batch]), home, TODAY), (err) => err instanceof CliError && err.exitCode === 2 && /0 are left today/.test(err.message));
  });
});

const scratchHome = process.env.ITERAIT_SDR_HOME;
const browserSkip = !scratchHome || !existsSync(join(scratchHome, "node_modules/playwright-core"))
  ? "browser tests need ITERAIT_SDR_HOME set to a directory with playwright-core: npm install --prefix <dir> playwright-core"
  : false;
const browserTest = (name, fn) => test(name, { skip: browserSkip }, fn);

describe("browser flows against local fixtures", () => {
  let server;
  let baseUrl;
  let records;
  let onRecord;
  let browser;
  let page;
  let home;

  before(async () => {
    if (browserSkip) return;
    server = createServer((req, res) => {
      const url = new URL(req.url, "http://127.0.0.1");
      if (req.method === "POST" && url.pathname === "/__record") {
        let body = "";
        req.on("data", (chunk) => { body += chunk; });
        req.on("end", () => { records.push(JSON.parse(body)); onRecord?.(); res.end(); });
        return;
      }
      if (url.pathname === "/in/old-jane/") {
        res.writeHead(301, { location: "/in/jane-doe/" }).end();
        return;
      }
      const name = url.pathname === "/feed/" ? "feed.html"
        : url.pathname === "/profile.js" ? "profile.js"
        : url.pathname === "/search/results/people/" ? `search-${url.searchParams.get("page")}.html`
        : `profile-${url.pathname.match(/^\/in\/([a-z-]+)\/$/)?.[1]}.html`;
      const file = join(FIXTURES, name);
      if (!existsSync(file)) {
        res.writeHead(404, { "content-type": "text/html" }).end("<!doctype html><main></main>");
        return;
      }
      res.writeHead(200, { "content-type": name.endsWith(".js") ? "text/javascript" : "text/html; charset=utf-8" }).end(readFileSync(file));
    });
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;
    home = tempHome();
    symlinkSync(join(scratchHome, "node_modules"), join(home, "node_modules"));
    try {
      ({ context: browser, page } = await openBrowser(home, { headless: true }));
    } catch (err) {
      throw new Error(`Chrome could not start for the browser tests: ${err.message}`);
    }
  });

  after(async () => {
    await browser?.close();
    server?.close();
  });

  const freshHome = () => {
    const dir = tempHome();
    records = [];
    onRecord = undefined;
    return dir;
  };
  const noPause = async () => {};
  const runApproved = async (sendHome, batch, choice) => {
    const plan = planBatch(validateBatch(batch), readLedger(sendHome), TODAY);
    const run = sendBatch(page, baseUrl, plan, { home: sendHome, pause: noPause });
    await page.getByRole("link", { name: choice }).click({ timeout: 15_000 });
    return run;
  };
  const ledgerRows = (sendHome) => readLedger(sendHome).sends.map((s) => [s.type, s.profile_url, s.status]);
  const replan = (sendHome, batch) => planBatch(validateBatch(batch), readLedger(sendHome), TODAY).actions.map((a) => a.status);

  browserTest("search extracts people across pages, de-duplicated and normalized", async () => {
    const results = await searchPeople(page, baseUrl, "sales ecuador", 3, { pause: noPause });
    assert.deepEqual(results, [
      { name: "Jane Doe", headline: "Head of Sales at Acme", location: "Quito, Ecuador", profile_url: JANE },
      { name: "Carlos Ruiz", headline: "Director de Ventas", location: "Cuenca, Ecuador", profile_url: "https://www.linkedin.com/in/carlos-ruiz/" },
      { name: "María López", headline: "VP Growth at Example", location: "Bogotá, Colombia", profile_url: "https://www.linkedin.com/in/maria-lopez/" },
    ]);
    assert.equal((await searchPeople(page, baseUrl, "sales ecuador", 1, { pause: noPause })).length, 1);
  });

  browserTest("profile reads name, headline and location from the top card", async () => {
    assert.deepEqual(await readProfile(page, baseUrl, JANE), {
      name: "Jane Doe",
      headline: "Head of Sales at Acme",
      location: "Quito, Ecuador",
      profile_url: JANE,
    });
  });

  browserTest("approval page shows the recipient and reports Approve and Cancel clicks", async () => {
    const actions = [{ type: "connect", profile_url: JANE, name: "Jane Doe", note: "<b>bold?</b>" }];
    const approved = awaitApproval(page, actions, REMAINING);
    await page.getByRole("link", { name: "Approve and send" }).click();
    assert.equal(await approved, true);
    const table = await page.locator("table").innerText();
    assert.match(table, /<b>bold\?<\/b>/);
    assert.match(table, /Jane Doe/);
    const cancelled = awaitApproval(page, actions, REMAINING);
    await page.getByRole("link", { name: "Cancel" }).click();
    assert.equal(await cancelled, false);
  });

  browserTest("approval ignores a navigation to a guessable #approve", async () => {
    const decision = awaitApproval(page, [{ type: "message", profile_url: JANE, name: "Jane Doe", text: "Hi" }], REMAINING, 1_000);
    await page.getByRole("link", { name: "Approve and send" }).waitFor();
    await page.evaluate(() => { location.hash = "approve"; });
    assert.equal(await decision, false);
  });

  browserTest("approval times out as not approved", async () => {
    assert.equal(await awaitApproval(page, [{ type: "message", profile_url: JANE, name: "Jane Doe", text: "Hi" }], REMAINING, 200), false);
  });

  browserTest("an approval timeout in a send run sends nothing", async () => {
    const sendHome = freshHome();
    const plan = planBatch(validateBatch({ actions: [{ type: "connect", profile_url: JANE, name: "Jane Doe", note: "Hi" }] }), readLedger(sendHome), TODAY);
    const output = await sendBatch(page, baseUrl, plan, { home: sendHome, pause: noPause, approvalTimeoutMs: 300 });
    assert.deepEqual(output.results.map((r) => [r.status, r.reason]), [["not_approved", "not_approved"]]);
    assert.deepEqual(records, []);
    assert.deepEqual(readLedger(sendHome).sends, []);
  });

  browserTest("English profile: connect with a note, then a multi-line message", async () => {
    const sendHome = freshHome();
    const output = await runApproved(sendHome, {
      actions: [
        { type: "connect", profile_url: JANE, name: "Jane Doe", note: "Hi Jane, saw your talk on B2B sales." },
        { type: "message", profile_url: JANE, name: "Jane Doe", text: "Hi Jane,\nquick question about Acme." },
      ],
    }, "Approve and send");
    assert.deepEqual(output.results.map((r) => r.status), ["sent", "sent"]);
    assert.deepEqual(records, [
      { profile: "/in/jane-doe/", type: "connect", note: "Hi Jane, saw your talk on B2B sales." },
      { profile: "/in/jane-doe/", type: "message", text: "Hi Jane,\nquick question about Acme." },
    ]);
    assert.deepEqual(ledgerRows(sendHome), [["connect", JANE, "sent"], ["message", JANE, "sent"]]);
    assert.deepEqual(output.remaining_today, { connect: 14, message: 24 });
  });

  browserTest("Spanish profile: connect from the Más menu without a note, then a message", async () => {
    const sendHome = freshHome();
    // Decomposed accents and other case still name the same person.
    const name = "JUANA Pérez";
    const output = await runApproved(sendHome, {
      actions: [
        { type: "connect", profile_url: JUANA, name },
        { type: "message", profile_url: JUANA, name, text: "Hola Juana, ¿conversamos?" },
      ],
    }, "Approve and send");
    assert.deepEqual(output.results.map((r) => r.status), ["sent", "sent"]);
    assert.deepEqual(records, [
      { profile: "/in/juana-perez/", type: "connect", note: null },
      { profile: "/in/juana-perez/", type: "message", text: "Hola Juana, ¿conversamos?" },
    ]);
  });

  browserTest("Spanish profile: connect with a note uses the dialog's only textarea", async () => {
    const sendHome = freshHome();
    const output = await runApproved(sendHome, { actions: [{ type: "connect", profile_url: JUANA, name: "Juana Pérez", note: "Hola Juana" }] }, "Approve and send");
    assert.equal(output.results[0].status, "sent");
    assert.deepEqual(records, [{ profile: "/in/juana-perez/", type: "connect", note: "Hola Juana" }]);
  });

  browserTest("Cancel sends nothing", async () => {
    const sendHome = freshHome();
    const output = await runApproved(sendHome, { actions: [{ type: "connect", profile_url: JANE, name: "Jane Doe", note: "Hi" }] }, "Cancel");
    assert.deepEqual(output.results.map((r) => r.status), ["not_approved"]);
    assert.deepEqual(records, []);
    assert.deepEqual(readLedger(sendHome).sends, []);
  });

  browserTest("a missing Connect button fails closed, stops the batch and saves a screenshot", async () => {
    const sendHome = freshHome();
    const output = await runApproved(sendHome, {
      actions: [{ type: "connect", profile_url: NO_CONNECT, name: "Sam Lee" }, { type: "message", profile_url: JANE, name: "Jane Doe", text: "Hi" }],
    }, "Approve and send");
    assert.deepEqual(output.results.map((r) => r.status), ["failed", "not_attempted"]);
    assert.match(output.results[0].reason, /^control_not_found: .*Connect/);
    assert.deepEqual(records, []);
    assert.deepEqual(readLedger(sendHome).sends, []);
    const shots = readdirSync(join(sendHome, "debug"));
    assert.equal(shots.length, 1);
    assert.match(output.results[0].reason, new RegExp(shots[0]));
  });

  browserTest("a profile that shows another name fails closed before any click", async () => {
    const sendHome = freshHome();
    const output = await runApproved(sendHome, { actions: [{ type: "connect", profile_url: JANE, name: "John Smith", note: "Hi John" }] }, "Approve and send");
    assert.equal(output.results[0].status, "failed");
    assert.match(output.results[0].reason, /^profile_mismatch: /);
    assert.deepEqual(records, []);
    assert.deepEqual(readLedger(sendHome).sends, []);
  });

  browserTest("a note the box cuts short fails closed before Send", async () => {
    const sendHome = freshHome();
    const output = await runApproved(sendHome, {
      actions: [{ type: "connect", profile_url: profile("short-note"), name: "Lee Short", note: "Hi Lee, this note is longer than the box allows." }],
    }, "Approve and send");
    assert.equal(output.results[0].status, "failed");
    assert.match(output.results[0].reason, /^text_mismatch: /);
    assert.deepEqual(records, []);
    assert.deepEqual(readLedger(sendHome).sends, []);
  });

  const messageRefusals = {
    "only InMail is offered": ["inmail", "Ina Mail", /^not_connected: /],
    "a conversation is already open": ["open-chat", "Opal Chat", /^conversation_overlay_open: /],
    "LinkedIn restored a draft": ["draft", "Dana Draft", /^message_box_not_empty: /],
  };
  for (const [when, [slug, name, reason]] of Object.entries(messageRefusals)) {
    browserTest(`a message fails closed when ${when}`, async () => {
      const sendHome = freshHome();
      const output = await runApproved(sendHome, { actions: [{ type: "message", profile_url: profile(slug), name, text: "Hi" }] }, "Approve and send");
      assert.equal(output.results[0].status, "failed");
      assert.match(output.results[0].reason, reason);
      assert.deepEqual(records, []);
      assert.deepEqual(readLedger(sendHome).sends, []);
    });
  }

  browserTest("an unconfirmed invitation stays in the ledger and a re-run skips it", async () => {
    const sendHome = freshHome();
    const batch = { actions: [{ type: "connect", profile_url: profile("stuck-invite"), name: "Pat Kim" }] };
    const output = await runApproved(sendHome, batch, "Approve and send");
    assert.deepEqual(records, [{ profile: "/in/stuck-invite/", type: "connect", note: null }]);
    assert.deepEqual(ledgerRows(sendHome), [["connect", profile("stuck-invite"), "attempting"]]);
    assert.equal(output.results[0].status, "failed");
    assert.match(output.results[0].reason, /^send_may_have_gone_out: send_not_confirmed: .*Check LinkedIn/);
    assert.equal(output.remaining_today.connect, 14);
    assert.deepEqual(replan(sendHome, batch), ["skipped_duplicate"]);
  });

  browserTest("a re-run after a crash mid-send never sends twice", async () => {
    const sendHome = freshHome();
    const batch = { actions: [{ type: "message", profile_url: profile("crash-message"), name: "Cris Crash", text: "Hi Cris" }] };
    const output = await runApproved(sendHome, batch, "Approve and send");
    assert.deepEqual(records, [{ profile: "/in/crash-message/", type: "message", text: "Hi Cris" }]);
    assert.deepEqual(ledgerRows(sendHome), [["message", profile("crash-message"), "attempting"]]);
    assert.equal(output.results[0].status, "failed");
    assert.match(output.results[0].reason, /^send_may_have_gone_out: send_not_confirmed: /);
    assert.deepEqual(replan(sendHome, batch), ["skipped_duplicate"]);
  });

  browserTest("a ledger that breaks after a send keeps the send in the results", async () => {
    const sendHome = freshHome();
    onRecord = () => writeFileSync(join(sendHome, "linkedin-ledger.json"), "{not json");
    const output = await runApproved(sendHome, { actions: [{ type: "connect", profile_url: JANE, name: "Jane Doe" }] }, "Approve and send");
    assert.equal(output.results[0].status, "sent");
    assert.match(output.results[0].reason, /^sent, but the ledger still lists it as attempting/);
    assert.deepEqual(output.remaining_today, { connect: 14, message: 25 });
    assert.equal(records.length, 1);
  });

  browserTest("a profile URL that redirects is recorded and de-duplicated as the profile it lands on", async () => {
    const sendHome = freshHome();
    const batch = { actions: [{ type: "connect", profile_url: profile("old-jane"), name: "Jane Doe" }] };
    assert.equal((await runApproved(sendHome, batch, "Approve and send")).results[0].status, "sent");
    assert.deepEqual(ledgerRows(sendHome), [["connect", JANE, "sent"]]);
    const rerun = await runApproved(sendHome, batch, "Approve and send");
    assert.equal(rerun.results[0].status, "skipped_duplicate");
    assert.deepEqual(records.map((r) => r.profile), ["/in/jane-doe/"]);
    assert.equal(readLedger(sendHome).sends.length, 1);
  });
});
