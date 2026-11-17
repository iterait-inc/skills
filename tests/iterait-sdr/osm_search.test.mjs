import assert from "node:assert/strict";
import { test } from "node:test";

import {
  buildOverpassQuery,
  normalizeElement,
  parseArgs,
  run,
  toCsv,
  UsageError,
} from "../../iterait-sdr/scripts/osm_search.mjs";

const CUENCA_RELATION = {
  place_id: 1,
  osm_type: "relation",
  osm_id: 2385546,
  display_name: "Cuenca, Azuay, Ecuador",
  boundingbox: ["-2.95", "-2.85", "-79.10", "-78.90"],
};

const DENTIST_NODE = {
  type: "node",
  id: 111,
  lat: -2.9,
  lon: -79.0,
  tags: {
    amenity: "dentist",
    name: "Clínica Dental Sonrisa",
    "contact:phone": " +593 7 282 0000 ; +593 99 000 0000",
    email: "hola@sonrisa.ec",
    "addr:street": "Av. Solano",
    "addr:housenumber": "1-23",
    "addr:city": "Cuenca",
  },
};

const DENTIST_WAY = {
  type: "way",
  id: 222,
  center: { lat: -2.91, lon: -79.01 },
  nodes: [1, 2, 3],
  tags: { amenity: "dentist", name: "Odontología Andes", website: "https://andes.ec" },
};

const UNNAMED_NODE = { type: "node", id: 333, lat: -2.92, lon: -79.02, tags: { amenity: "dentist" } };

function jsonResponse(status, body) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

function harness(responses, argv) {
  const calls = [];
  const sleeps = [];
  const out = { stdout: "", stderr: "", files: {} };
  const queue = [...responses];
  return {
    calls,
    sleeps,
    out,
    exec: () =>
      run({
        argv,
        fetch: async (url, init) => {
          calls.push({ url: String(url), init });
          const next = queue.shift();
          if (!next) throw new Error("unexpected fetch");
          return next();
        },
        sleep: async (ms) => {
          sleeps.push(ms);
        },
        stdout: { write: (text) => (out.stdout += text) },
        stderr: { write: (text) => (out.stderr += text) },
        writeFile: async (path, content) => {
          out.files[path] = content;
        },
      }),
  };
}

const BASE_ARGV = ["--place", "Cuenca, Ecuador", "--tag", "amenity=dentist"];

test("parseArgs applies defaults and parses repeated tags", () => {
  const args = parseArgs([...BASE_ARGV, "--tag", "healthcare", "--require", "phone", "--require", "phone"]);
  assert.deepEqual(args, {
    place: "Cuenca, Ecuador",
    tags: [
      { key: "amenity", value: "dentist" },
      { key: "healthcare", value: null },
    ],
    name: null,
    require: ["phone"],
    limit: 100,
    format: "json",
    out: null,
  });
});

test("parseArgs rejects missing or invalid options", () => {
  const invalid = [
    ["--tag", "amenity=dentist"],
    ["--place", "Cuenca"],
    [...BASE_ARGV, "--limit", "0"],
    [...BASE_ARGV, "--limit", "501"],
    [...BASE_ARGV, "--limit", "ten"],
    [...BASE_ARGV, "--format", "xml"],
    [...BASE_ARGV, "--require", "fax"],
    [...BASE_ARGV, "--unknown", "x"],
    [...BASE_ARGV, "--name", "a\nb"],
    ["--place", "Cuenca", "--tag", 'amenity=x"];node(1);out;//'],
    ["--place", "Cuenca", "--tag", 'amen"ity'],
    ["--place", "Cuenca", "--tag", "amenity=dentist=x"],
  ];
  for (const argv of invalid) {
    assert.throws(() => parseArgs(argv), UsageError, argv.join(" "));
  }
});

test("relation places query the OSM area", () => {
  const query = buildOverpassQuery({
    place: { osm_type: "relation", osm_id: 2385546, bbox: [-2.95, -79.1, -2.85, -78.9] },
    tags: [{ key: "amenity", value: "dentist" }, { key: "healthcare", value: null }],
    name: null,
    require: [],
    limit: 5,
  });
  assert.equal(
    query,
    [
      "[out:json][timeout:60];",
      "area(3602385546)->.searchArea;",
      "(",
      '  nwr["amenity"="dentist"]["name"](area.searchArea);',
      '  nwr["healthcare"]["name"](area.searchArea);',
      ")->.matches;",
      ".matches out center tags 5;",
    ].join("\n"),
  );
});

test("non-relation places query the bounding box in south, west, north, east order", () => {
  const query = buildOverpassQuery({
    place: { osm_type: "node", osm_id: 9, bbox: [-2.95, -79.1, -2.85, -78.9] },
    tags: [{ key: "amenity", value: "dentist" }],
    name: null,
    require: ["phone"],
    limit: 10,
  });
  assert.doesNotMatch(query, /area/);
  assert.match(query, /nwr\["amenity"="dentist"\]\["name"\]\(-2\.95,-79\.1,-2\.85,-78\.9\);/);
  assert.match(
    query,
    /\(nwr\.matches\["phone"\]; nwr\.matches\["contact:phone"\]; nwr\.matches\["contact:mobile"\]; nwr\.matches\["contact:whatsapp"\];\)->\.matches;/,
  );
});

test("--name is a case-insensitive literal with regex metacharacters and quotes escaped", () => {
  const query = buildOverpassQuery({
    place: { osm_type: "node", osm_id: 9, bbox: [0, 0, 1, 1] },
    tags: [{ key: "amenity", value: "cafe" }],
    name: 'Joe\'s "Best" (c.a.) \\ 1+1',
    require: [],
    limit: 1,
  });
  const filter = String.raw`["name"~"Joe's \"Best\" \\(c\\.a\\.\\) \\\\ 1\\+1",i]`;
  assert.ok(query.includes(filter), query);
});

test("normalizeElement maps a node and a way with center into leads", () => {
  const tags = [{ key: "amenity", value: "dentist" }];
  assert.deepEqual(normalizeElement(DENTIST_NODE, tags), {
    source: "openstreetmap",
    osm_type: "node",
    osm_id: 111,
    osm_url: "https://www.openstreetmap.org/node/111",
    name: "Clínica Dental Sonrisa",
    category: "amenity=dentist",
    phone: "+593 7 282 0000",
    email: "hola@sonrisa.ec",
    website: null,
    address: "Av. Solano 1-23",
    city: "Cuenca",
    lat: -2.9,
    lon: -79.0,
  });
  const way = normalizeElement(DENTIST_WAY, [{ key: "healthcare", value: null }, { key: "amenity", value: null }]);
  assert.equal(way.category, "amenity=dentist");
  assert.equal(way.website, "https://andes.ec");
  assert.equal(way.phone, null);
  assert.equal(way.address, null);
  assert.deepEqual([way.lat, way.lon], [-2.91, -79.01]);
  assert.equal(normalizeElement(UNNAMED_NODE, tags), null);
});

test("toCsv writes a header and quotes commas, quotes and newlines", () => {
  const lead = { ...normalizeElement(DENTIST_NODE, [{ key: "amenity", value: "dentist" }]), name: 'Dr. "Ana", Dental\nSur' };
  const [header, row] = toCsv([lead]).split(/\n(?=openstreetmap)/);
  assert.equal(header, "source,osm_type,osm_id,osm_url,name,category,phone,email,website,address,city,lat,lon");
  assert.equal(
    row,
    'openstreetmap,node,111,https://www.openstreetmap.org/node/111,"Dr. ""Ana"", Dental\nSur",amenity=dentist,+593 7 282 0000,hola@sonrisa.ec,,Av. Solano 1-23,Cuenca,-2.9,-79\n',
  );
});

test("toCsv neutralizes spreadsheet formulas but keeps phones and coordinates", () => {
  const lead = {
    ...normalizeElement(DENTIST_NODE, [{ key: "amenity", value: "dentist" }]),
    name: '=HYPERLINK("https://x/?"&B2,"Ver")',
    phone: "+593 7 123 4567",
    email: "@cmd",
    address: "-1+1",
    city: "\tCuenca",
    lat: -2.9,
  };
  const row = toCsv([lead]).split("\n")[1];
  assert.equal(
    row,
    `openstreetmap,node,111,https://www.openstreetmap.org/node/111,"'=HYPERLINK(""https://x/?""&B2,""Ver"")",amenity=dentist,+593 7 123 4567,'@cmd,,'-1+1,'\tCuenca,-2.9,-79`,
  );
});

test("run geocodes, queries Overpass and prints the JSON result", async () => {
  const h = harness(
    [
      () => jsonResponse(200, [CUENCA_RELATION]),
      () => jsonResponse(200, { elements: [DENTIST_NODE, UNNAMED_NODE, DENTIST_WAY] }),
    ],
    [...BASE_ARGV, "--limit", "5"],
  );
  assert.equal(await h.exec(), 0);
  const [geocode, overpass] = h.calls;
  assert.equal(new URL(geocode.url).searchParams.get("q"), "Cuenca, Ecuador");
  assert.equal(geocode.init.headers["User-Agent"], "iterait-sdr-skill (https://www.joiniterait.com)");
  assert.equal(overpass.url, "https://overpass-api.de/api/interpreter");
  assert.equal(overpass.init.method, "POST");
  assert.match(overpass.init.body.get("data"), /area\(3602385546\)/);
  assert.equal(overpass.init.headers["User-Agent"], "iterait-sdr-skill (https://www.joiniterait.com)");
  assert.ok(overpass.init.signal instanceof AbortSignal);
  const result = JSON.parse(h.out.stdout);
  assert.equal(result.attribution, "© OpenStreetMap contributors");
  assert.equal(result.license, "ODbL 1.0");
  assert.deepEqual(result.place, { display_name: "Cuenca, Azuay, Ecuador", osm_type: "relation", osm_id: 2385546 });
  assert.deepEqual(result.query, { tags: ["amenity=dentist"], name: null, require: [], limit: 5 });
  assert.equal(result.count, 2);
  assert.deepEqual(result.leads.map((lead) => lead.osm_id), [111, 222]);
  assert.equal(h.out.stderr, "");
});

test("run drops leads missing a required field and writes CSV to --out", async () => {
  const h = harness(
    [
      () => jsonResponse(200, [CUENCA_RELATION]),
      () => jsonResponse(200, { elements: [DENTIST_NODE, DENTIST_WAY] }),
    ],
    [...BASE_ARGV, "--require", "phone", "--format", "csv", "--out", "leads.csv"],
  );
  assert.equal(await h.exec(), 0);
  const lines = h.out.files["leads.csv"].trim().split("\n");
  assert.equal(lines.length, 2);
  assert.match(lines[1], /^openstreetmap,node,111,/);
  assert.equal(h.out.stdout, "");
  assert.equal(h.out.stderr, "osm_search: wrote 1 leads to leads.csv\n");
});

test("run retries once after 5 s on a retryable status", async () => {
  const h = harness(
    [
      () => jsonResponse(200, [CUENCA_RELATION]),
      () => jsonResponse(429, {}),
      () => jsonResponse(200, { elements: [DENTIST_NODE] }),
    ],
    BASE_ARGV,
  );
  assert.equal(await h.exec(), 0);
  assert.deepEqual(h.sleeps, [5000]);
  assert.equal(h.calls.length, 3);
  assert.equal(JSON.parse(h.out.stdout).count, 1);
});

test("run gives up after one retry and names the service and status", async () => {
  const h = harness(
    [
      () => jsonResponse(200, [CUENCA_RELATION]),
      () => jsonResponse(504, {}),
      () => jsonResponse(503, {}),
    ],
    BASE_ARGV,
  );
  assert.equal(await h.exec(), 1);
  assert.equal(h.calls.length, 3);
  assert.equal(h.out.stderr, "osm_search: overpass returned HTTP 503\n");
});

test("run does not retry a non-retryable status", async () => {
  const h = harness([() => jsonResponse(403, {})], BASE_ARGV);
  assert.equal(await h.exec(), 1);
  assert.deepEqual(h.sleeps, []);
  assert.equal(h.out.stderr, "osm_search: nominatim returned HTTP 403\n");
});

test("run exits 1 when the place is not found", async () => {
  const h = harness([() => jsonResponse(200, [])], BASE_ARGV);
  assert.equal(await h.exec(), 1);
  assert.equal(h.calls.length, 1);
  assert.match(h.out.stderr, /^osm_search: nominatim: place not found: Cuenca, Ecuador\n$/);
});

test("run exits 1 when Overpass reports a runtime error", async () => {
  const h = harness(
    [
      () => jsonResponse(200, [CUENCA_RELATION]),
      () => jsonResponse(200, { elements: [], remark: "runtime error: Query timed out in \"query\" at line 3" }),
    ],
    BASE_ARGV,
  );
  assert.equal(await h.exec(), 1);
  assert.match(h.out.stderr, /^osm_search: overpass query failed: runtime error/);
});

test("run exits 2 on a usage error without any network call", async () => {
  const h = harness([], ["--place", "Cuenca", "--tag", 'amenity=x"];node(1);out;//']);
  assert.equal(await h.exec(), 2);
  assert.equal(h.calls.length, 0);
  assert.equal(h.out.stderr.split("\n").length, 2);
  assert.match(h.out.stderr, /^osm_search: invalid --tag/);
});

for (const [label, body] of [["a null body", null], ["elements that are not a list", { elements: { 0: DENTIST_NODE } }]]) {
  test(`run exits 1 when Overpass returns ${label}`, async () => {
    const h = harness([() => jsonResponse(200, [CUENCA_RELATION]), () => jsonResponse(200, body)], BASE_ARGV);
    assert.equal(await h.exec(), 1);
    assert.equal(h.out.stderr, "osm_search: overpass returned an unexpected response\n");
    assert.equal(h.out.stdout, "");
  });
}
