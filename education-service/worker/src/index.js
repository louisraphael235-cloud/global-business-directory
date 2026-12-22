/**
 * GBD worldwide education directory search.
 *
 * Deploy as a SEPARATE Cloudflare Worker and bind only the dedicated
 * non-production D1 database as EDUCATION_DB.
 * No writes, imports, Firebase access, or Geoapify calls are performed here.
 */

const DEFAULT_ORIGIN_PATTERN = /^https:\/\/([a-z0-9-]+\.)?gbd-rebuild-preview\.pages\.dev$/i;
const MAX_QUERY_LENGTH = 120;
const MAX_LIMIT = 50;
const DEFAULT_LIMIT = 20;

function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "public, max-age=30, stale-while-revalidate=60",
      "X-Content-Type-Options": "nosniff",
      ...headers,
    },
  });
}

function allowedOrigin(origin, env) {
  if (!origin) return "";
  const configured = (env.ALLOWED_ORIGINS || "")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);
  if (configured.includes(origin)) return origin;
  return DEFAULT_ORIGIN_PATTERN.test(origin) ? origin : "";
}

function makeCorsHeaders(origin, env) {
  const allowed = allowedOrigin(origin, env);
  if (!allowed) return {};
  return {
    "Access-Control-Allow-Origin": allowed,
    "Access-Control-Allow-Methods": "GET, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Vary": "Origin",
  };
}

function normalizeQuery(value) {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("und")
    .trim();
}

function makeFtsExpression(value) {
  const tokens = normalizeQuery(value).match(/[\p{L}\p{N}]+/gu) || [];
  if (!tokens.length) return "";
  // Quote every token before adding a prefix wildcard. User input cannot
  // inject FTS operators, column filters, or SQL.
  return tokens.slice(0, 8).map((token) => '"' + token.replace(/"/g, '""') + '"*').join(" AND ");
}

function validCountryCode(value) {
  return /^[A-Za-z]{2,3}$/.test(value);
}

function validType(value) {
  return ["school", "college", "university", "technical_vocational", "other"].includes(value);
}

function validLevel(value) {
  return /^[A-Za-z0-9._-]{1,24}$/.test(value);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const origin = request.headers.get("Origin") || "";
    const cors = makeCorsHeaders(origin, env);

    if (request.method === "OPTIONS") {
      if (origin && !allowedOrigin(origin, env)) {
        return json({ error: "Origin not allowed" }, 403);
      }
      return new Response(null, { status: 204, headers: cors });
    }

    if (request.method !== "GET") {
      return json({ error: "Method not allowed" }, 405, cors);
    }

    if (origin && !allowedOrigin(origin, env)) {
      return json({ error: "Origin not allowed" }, 403, cors);
    }

    if (!env.EDUCATION_DB) {
      return json({ error: "Education database is not configured" }, 503, cors);
    }

    try {
      if (url.pathname === "/health") {
        const result = await env.EDUCATION_DB.prepare("SELECT 1 AS ok").first();
        return json({
          ok: result?.ok === 1,
          service: "gbd-education-search",
          database: "connected",
          mode: "read-only-api",
        }, 200, cors);
      }

      if (url.pathname !== "/search") {
        return json({ error: "Not found" }, 404, cors);
      }

      const rawQuery = (url.searchParams.get("q") || "").trim();
      if (rawQuery.length < 2 || rawQuery.length > MAX_QUERY_LENGTH) {
        return json({ error: "Enter a search of 2 to 120 characters" }, 400, cors);
      }

      const match = makeFtsExpression(rawQuery);
      if (!match) {
        return json({ results: [], count: 0, query: rawQuery }, 200, cors);
      }

      const country = (url.searchParams.get("country") || "").toUpperCase();
      const type = url.searchParams.get("type") || "";
      const level = url.searchParams.get("level") || "";
      const requestedLimit = Number.parseInt(url.searchParams.get("limit") || String(DEFAULT_LIMIT), 10);
      const limit = Number.isFinite(requestedLimit)
        ? Math.min(Math.max(requestedLimit, 1), MAX_LIMIT)
        : DEFAULT_LIMIT;

      if (country && !validCountryCode(country)) {
        return json({ error: "Country must be a 2- or 3-letter code" }, 400, cors);
      }
      if (type && !validType(type)) {
        return json({ error: "Invalid institution type" }, 400, cors);
      }
      if (level && !validLevel(level)) {
        return json({ error: "Invalid education level" }, 400, cors);
      }

      const conditions = [
        "institution_search MATCH ?",
        "i.status = 'active'",
      ];
      const values = [match];

      if (country) {
        conditions.push("i.country_code = ?");
        values.push(country);
      }
      if (type) {
        conditions.push("i.institution_type = ?");
        values.push(type);
      }
      if (level) {
        conditions.push("EXISTS (SELECT 1 FROM json_each(i.education_levels_json) AS lv WHERE lower(CAST(lv.value AS TEXT)) = lower(?))");
        values.push(level);
      }
      values.push(limit);

      // Avoid bm25() in aggregate/grouping contexts: SQLite rejects that
      // combination. DISTINCT removes duplicate institution rows when
      // multiple names for the same institution match.
      const sql = `
        SELECT DISTINCT
          i.id,
          i.canonical_name AS name,
          i.institution_type AS type,
          i.education_levels_json AS education_levels,
          i.country_code,
          i.country_name,
          i.admin_region,
          i.locality,
          i.latitude,
          i.longitude
        FROM institution_search
        JOIN institutions i ON i.id = institution_search.institution_id
        WHERE ${conditions.join(" AND ")}
        ORDER BY i.canonical_name COLLATE NOCASE ASC
        LIMIT ?
      `;

      const result = await env.EDUCATION_DB.prepare(sql).bind(...values).all();
      const rows = (result.results || []).map((row) => {
        let educationLevels = [];
        try {
          educationLevels = JSON.parse(row.education_levels || "[]");
          if (!Array.isArray(educationLevels)) educationLevels = [];
        } catch {
          educationLevels = [];
        }
        return {
          id: row.id,
          name: row.name,
          type: row.type,
          educationLevels,
          countryCode: row.country_code,
          country: row.country_name,
          region: row.admin_region,
          city: row.locality,
          latitude: row.latitude,
          longitude: row.longitude,
        };
      });

      return json({
        results: rows,
        count: rows.length,
        query: rawQuery,
        limit,
        coverage: "Available indexed records only; not a guarantee of complete worldwide coverage.",
      }, 200, cors);
    } catch (error) {
      // Keep database details out of public responses while retaining them
      // in Worker logs for diagnosis.
      console.error("GBD education search failed:", error);
      return json({ error: "Education search is temporarily unavailable" }, 500, cors);
    }
  },
};
