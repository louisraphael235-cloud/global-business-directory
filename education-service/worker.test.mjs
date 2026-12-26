import test from "node:test";
import assert from "node:assert/strict";
import worker from "./worker.js";

function makeEnv(rows = []) {
  const calls = [];
  return {
    calls,
    EDUCATION_DB: {
      prepare(sql) {
        return {
          bind(...values) {
            calls.push({ sql, values });
            return { async all() { return { results: rows }; } };
          }
        };
      }
    }
  };
}

const sample = {
  id: "sg-school-1",
  canonical_name: "Example Primary School",
  institution_type: "school",
  education_levels_json: '["primary"]',
  country_code: "SG",
  country_name: "Singapore",
  admin_region: "Central",
  locality: "Singapore",
  latitude: null,
  longitude: null,
  status: "active",
  source_count: 1
};

async function search(url, env, origin = "https://gbd-rebuild-preview.pages.dev") {
  return worker.fetch(new Request(url, { headers: { Origin: origin } }), env);
}

test("rejects queries shorter than two characters without querying D1", async () => {
  const env = makeEnv();
  const response = await search("https://worker.test/search?q=a", env);
  assert.equal(response.status, 400);
  assert.match((await response.json()).error, /2 characters/);
  assert.equal(env.calls.length, 0);
});

test("supports pre-university category and junior college alias", async () => {
  const env = makeEnv([]);
  const response = await search("https://worker.test/search?q=Junior%20College&category=junior%20college", env);
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.category, "pre-university");
  assert.match(env.calls[0].sql, /institution_type = 'school'/);
  assert.deepEqual(env.calls[0].values.slice(-4), ["pre-university", "pre university", "pre_university", 20]);
});

test("maps result fields and applies primary category with bounded result limit", async () => {
  const env = makeEnv([sample]);
  const response = await search("https://worker.test/search?q=Example%20Primary&category=primary&limit=999", env);
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.count, 1);
  assert.equal(body.results[0].name, "Example Primary School");
  assert.deepEqual(body.results[0].educationLevels, ["primary"]);
  assert.equal(body.results[0].country, "Singapore");
  assert.equal(body.results[0].city, "Singapore");
  assert.equal(body.limit, 50);
  assert.match(env.calls[0].sql, /institution_type = 'school'/);
  assert.deepEqual(env.calls[0].values.slice(-5), ["primary", "primary school", "elementary", "elementary school", 50]);
});

test("supports secondary alias and clamps minimum limit", async () => {
  const env = makeEnv([]);
  const response = await search("https://worker.test/search?q=Example&category=high%20school&limit=0", env);
  assert.equal(response.status, 200);
  assert.equal((await response.json()).category, "secondary");
  assert.deepEqual(env.calls[0].values.slice(-6), ["secondary", "secondary school", "high school", "middle school", "secondary education", 1]);
});

test("uses all category by default and never exposes database errors in production", async () => {
  const env = makeEnv();
  env.EDUCATION_DB.prepare = () => ({ bind: () => ({ all: async () => { throw new Error("private schema detail"); } }) });
  const response = await search("https://worker.test/search?q=Example", env);
  assert.equal(response.status, 500);
  const body = await response.json();
  assert.equal(body.category, undefined);
  assert.equal(body.detail, undefined);
  assert.match(body.error, /could not be completed/);
});

test("rejects unapproved browser origins without granting CORS access", async () => {
  const env = makeEnv([sample]);
  const response = await search("https://worker.test/search?q=Example", env, "https://evil.example");
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("Access-Control-Allow-Origin"), null);
});


test("normalizes accents and whitespace before building a safe full-text query", async () => {
  const env = makeEnv([]);
  const response = await search("https://worker.test/search?q=%20%C3%89cole%20%20Lumi%C3%A8re%20", env);
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.query, "Ecole  Lumiere");
  assert.match(env.calls[0].sql, /institution_search MATCH \?/);
  assert.deepEqual(env.calls[0].values, ['"Ecole"* AND "Lumiere"*', 20]);
});

test("rejects unsupported education categories before querying D1", async () => {
  const env = makeEnv([]);
  const response = await search("https://worker.test/search?q=Example&category=kindergarten", env);
  assert.equal(response.status, 400);
  assert.match((await response.json()).error, /Unsupported education category/);
  assert.equal(env.calls.length, 0);
});

test("health endpoint reports a missing database binding without exposing internals", async () => {
  const response = await worker.fetch(new Request("https://worker.test/health"), {});
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), {
    ok: false,
    service: "gbd-education-search",
    database: "not-configured",
    mode: "read-only-api"
  });
});
