#!/usr/bin/env node
import { realpathSync } from "node:fs";
import { writeFile as fsWriteFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { parseArgs as parseCliArgs } from "node:util";

const NOMINATIM_URL = "https://nominatim.openstreetmap.org/search";
const OVERPASS_URL = "https://overpass-api.de/api/interpreter";
const USER_AGENT = "iterait-sdr-skill (https://www.joiniterait.com)";
const REQUEST_TIMEOUT_MS = 90_000;
const RETRY_DELAY_MS = 5_000;
const RETRYABLE_STATUSES = new Set([429, 502, 503, 504]);
const DEFAULT_LIMIT = 100;
const MAX_LIMIT = 500;
const TAG_PATTERN = /^([A-Za-z0-9_:]+)(?:=([A-Za-z0-9_:.\- ]+))?$/;
const RELATION_AREA_OFFSET = 3_600_000_000;

const FIELD_SOURCES = {
  phone: ["phone", "contact:phone", "contact:mobile", "contact:whatsapp"],
  email: ["email", "contact:email"],
  website: ["website", "contact:website", "url"],
  city: ["addr:city"],
};
const REQUIRABLE_FIELDS = ["phone", "email", "website"];
const LEAD_KEYS = [
  "source", "osm_type", "osm_id", "osm_url", "name", "category",
  "phone", "email", "website", "address", "city", "lat", "lon",
];

export class UsageError extends Error {}
export class UpstreamError extends Error {}

export function parseArgs(argv) {
  let values;
  try {
    ({ values } = parseCliArgs({
      args: argv,
      strict: true,
      allowPositionals: false,
      options: {
        place: { type: "string" },
        tag: { type: "string", multiple: true },
        name: { type: "string" },
        require: { type: "string", multiple: true },
        limit: { type: "string" },
        format: { type: "string" },
        out: { type: "string" },
      },
    }));
  } catch (error) {
    throw new UsageError(error.message);
  }

  const place = values.place?.trim();
  if (!place) throw new UsageError("--place is required");
  if (!values.tag?.length) throw new UsageError("at least one --tag key[=value] is required");

  const tags = values.tag.map((raw) => {
    const match = TAG_PATTERN.exec(raw);
    if (!match) throw new UsageError(`invalid --tag ${JSON.stringify(raw)}; expected key or key=value with letters, digits, _ : . - or spaces`);
    return { key: match[1], value: match[2] ?? null };
  });

  const name = values.name ?? null;
  if (name !== null && (name === "" || /[\u0000-\u001f\u007f]/.test(name))) {
    throw new UsageError("--name must be non-empty text without control characters");
  }

  const require = [...new Set(values.require ?? [])];
  for (const field of require) {
    if (!REQUIRABLE_FIELDS.includes(field)) throw new UsageError(`invalid --require ${JSON.stringify(field)}; expected phone, email or website`);
  }

  const limit = values.limit === undefined ? DEFAULT_LIMIT : Number(values.limit);
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_LIMIT) {
    throw new UsageError(`--limit must be an integer from 1 to ${MAX_LIMIT}`);
  }

  const format = values.format ?? "json";
  if (format !== "json" && format !== "csv") throw new UsageError("--format must be json or csv");

  return { place, tags, name, require, limit, format, out: values.out ?? null };
}

function formatTag({ key, value }) {
  return value === null ? key : `${key}=${value}`;
}

function escapeQlRegexLiteral(text) {
  const regex = text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return regex.replace(/[\\"]/g, "\\$&");
}

export function buildOverpassQuery({ place, tags, name, require, limit }) {
  const scope = place.osm_type === "relation" ? "(area.searchArea)" : `(${place.bbox.join(",")})`;
  const nameFilter = name === null ? '["name"]' : `["name"~"${escapeQlRegexLiteral(name)}",i]`;
  const lines = ["[out:json][timeout:60];"];
  if (place.osm_type === "relation") lines.push(`area(${RELATION_AREA_OFFSET + place.osm_id})->.searchArea;`);
  lines.push("(");
  for (const { key, value } of tags) {
    const tagFilter = value === null ? `["${key}"]` : `["${key}"="${value}"]`;
    lines.push(`  nwr${tagFilter}${nameFilter}${scope};`);
  }
  lines.push(")->.matches;");
  // Narrowing in the query keeps --limit counting only leads that survive --require.
  for (const field of require) {
    lines.push(`(${FIELD_SOURCES[field].map((key) => `nwr.matches["${key}"];`).join(" ")})->.matches;`);
  }
  lines.push(`.matches out center tags ${limit};`);
  return lines.join("\n");
}

function firstValue(tags, keys) {
  for (const key of keys) {
    const value = tags[key]?.split(";")[0].trim();
    if (value) return value;
  }
  return null;
}

export function normalizeElement(element, queryTags) {
  const tags = element.tags ?? {};
  const name = tags.name?.trim();
  if (!name) return null;
  const matched = queryTags.find(({ key, value }) => (value === null ? key in tags : tags[key] === value));
  const address = [tags["addr:street"], tags["addr:housenumber"]].filter(Boolean).join(" ") || null;
  const point = element.center ?? element;
  return {
    source: "openstreetmap",
    osm_type: element.type,
    osm_id: element.id,
    osm_url: `https://www.openstreetmap.org/${element.type}/${element.id}`,
    name,
    category: matched ? `${matched.key}=${tags[matched.key]}` : null,
    phone: firstValue(tags, FIELD_SOURCES.phone),
    email: firstValue(tags, FIELD_SOURCES.email),
    website: firstValue(tags, FIELD_SOURCES.website),
    address,
    city: firstValue(tags, FIELD_SOURCES.city),
    lat: point.lat ?? null,
    lon: point.lon ?? null,
  };
}

// OpenStreetMap is publicly editable, so a text cell can carry a spreadsheet formula.
const FORMULA_START = /^[=+\-@\t\r]/;
const PLAIN_PHONE = /^\+[0-9 ()\-.]+$/;

function csvCell(value) {
  if (value === null || value === undefined) return "";
  let text = String(value);
  if (typeof value === "string" && FORMULA_START.test(text) && !PLAIN_PHONE.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function toCsv(leads) {
  const rows = [LEAD_KEYS, ...leads.map((lead) => LEAD_KEYS.map((key) => lead[key]))];
  return rows.map((row) => row.map(csvCell).join(",")).join("\n") + "\n";
}

async function requestJson(service, url, init, { fetch, sleep }) {
  for (let attempt = 1; ; attempt += 1) {
    let response;
    try {
      response = await fetch(url, {
        ...init,
        headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch (error) {
      throw new UpstreamError(`${service} request failed (${error.name})`);
    }
    if (attempt === 1 && RETRYABLE_STATUSES.has(response.status)) {
      await sleep(RETRY_DELAY_MS);
      continue;
    }
    if (!response.ok) throw new UpstreamError(`${service} returned HTTP ${response.status}`);
    try {
      return await response.json();
    } catch (error) {
      throw new UpstreamError(`${service} returned an unreadable response (${error.name})`);
    }
  }
}

async function geocode(placeQuery, deps) {
  const url = `${NOMINATIM_URL}?${new URLSearchParams({ q: placeQuery, format: "jsonv2", limit: "1" })}`;
  const matches = await requestJson("nominatim", url, { method: "GET" }, deps);
  const match = Array.isArray(matches) ? matches[0] : undefined;
  if (!match) throw new UpstreamError(`nominatim: place not found: ${placeQuery}`);
  const osmId = Number(match.osm_id);
  const [south, north, west, east] = (match.boundingbox ?? []).map(Number);
  const bbox = [south, west, north, east];
  if (!Number.isSafeInteger(osmId) || bbox.length !== 4 || !bbox.every(Number.isFinite)) {
    throw new UpstreamError("nominatim returned a match without a valid osm_id and boundingbox");
  }
  return { display_name: match.display_name ?? null, osm_type: match.osm_type ?? null, osm_id: osmId, bbox };
}

export async function run({ argv, fetch, sleep, stdout, stderr, writeFile }) {
  try {
    const args = parseArgs(argv);
    const deps = { fetch, sleep };
    const place = await geocode(args.place, deps);
    const query = buildOverpassQuery({ place, tags: args.tags, name: args.name, require: args.require, limit: args.limit });
    const response = await requestJson("overpass", OVERPASS_URL, { method: "POST", body: new URLSearchParams({ data: query }) }, deps);
    if (typeof response?.remark === "string" && /error/i.test(response.remark)) {
      throw new UpstreamError(`overpass query failed: ${response.remark.trim()}`);
    }
    if (!Array.isArray(response?.elements)) throw new UpstreamError("overpass returned an unexpected response");
    const leads = response.elements
      .map((element) => normalizeElement(element, args.tags))
      .filter((lead) => lead !== null && args.require.every((field) => lead[field] !== null))
      .slice(0, args.limit);
    const result = {
      attribution: "© OpenStreetMap contributors",
      license: "ODbL 1.0",
      place: { display_name: place.display_name, osm_type: place.osm_type, osm_id: place.osm_id },
      query: { tags: args.tags.map(formatTag), name: args.name, require: args.require, limit: args.limit },
      count: leads.length,
      leads,
    };
    const output = args.format === "csv" ? toCsv(leads) : `${JSON.stringify(result, null, 2)}\n`;
    if (args.out === null) {
      stdout.write(output);
    } else {
      try {
        await writeFile(args.out, output);
      } catch (error) {
        throw new UpstreamError(`cannot write ${args.out} (${error.code ?? error.name})`);
      }
      stderr.write(`osm_search: wrote ${leads.length} leads to ${args.out}\n`);
    }
    return 0;
  } catch (error) {
    if (error instanceof UsageError) {
      stderr.write(`osm_search: ${error.message}\n`);
      return 2;
    }
    if (error instanceof UpstreamError) {
      stderr.write(`osm_search: ${error.message}\n`);
      return 1;
    }
    throw error;
  }
}

function isMainModule() {
  try {
    return realpathSync(process.argv[1]) === fileURLToPath(import.meta.url);
  } catch {
    return false;
  }
}

if (isMainModule()) {
  process.exitCode = await run({
    argv: process.argv.slice(2),
    fetch: globalThis.fetch,
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    stdout: process.stdout,
    stderr: process.stderr,
    writeFile: (path, content) => fsWriteFile(path, content, "utf8"),
  });
}
