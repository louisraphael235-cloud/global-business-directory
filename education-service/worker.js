const MAX_QUERY_LENGTH = 120;
const MAX_RESULTS = 50;

const ALLOWED_ORIGINS = new Set([
  "https://gbd-rebuild-preview.pages.dev",
  "https://global-business-director-7b2ee.web.app",
  "https://global-business-director-7b2ee.firebaseapp.com"
]);

function getCorsOrigin(request, env) {
  const origin = request.headers.get("Origin") || "";
  const configured = (env.ALLOWED_ORIGINS || "")
    .split(",")
    .map(value => value.trim())
    .filter(Boolean);
  const allowed = new Set([...ALLOWED_ORIGINS, ...configured]);

  // Permit only the exact preview hostname and its explicit preview subdomains.
  const previewMatch = /^https:\/\/[a-z0-9-]+\.gbd-rebuild-preview\.pages\.dev$/i.test(origin);
  return allowed.has(origin) || previewMatch ? origin : "";
}

function jsonResponse(data, status, corsOrigin) {
  const headers = {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "Vary": "Origin"
  };
  if (corsOrigin) {
    headers["Access-Control-Allow-Origin"] = corsOrigin;
    headers["Access-Control-Allow-Methods"] = "GET, POST, OPTIONS";
    headers["Access-Control-Allow-Headers"] = "Content-Type";
    headers["Access-Control-Max-Age"] = "86400";
  }
  return new Response(JSON.stringify(data), { status, headers });
}

function normalizeQuery(value) {
  return String(value || "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .slice(0, MAX_QUERY_LENGTH);
}

function makeFtsExpression(query) {
  const tokens = query.match(/[\p{L}\p{N}]+/gu) || [];
  const uniqueTokens = [...new Set(tokens)].slice(0, 8);
  if (!uniqueTokens.length) return "";
  return uniqueTokens.map(token => '"' + token.replace(/"/g, '""') + '"*').join(" AND ");
}

function normalizeCategory(value) {
  const category = String(value || "all").trim().toLowerCase();
  const aliases = {
    "primary school": "primary",
    elementary: "primary",
    "elementary school": "primary",
    "primary education": "primary",
    "secondary school": "secondary",
    "high school": "secondary",
    "middle school": "secondary",
    "secondary education": "secondary",
    "pre university": "pre-university",
    "junior college": "pre-university",
    "centralized institute": "pre-university",
    "centralised institute": "pre-university",
    "higher education": "tertiary",
    university: "university",
    universities: "university",
    college: "college",
    colleges: "college"
  };
  return aliases[category] || category;
}

function categorySql(category) {
  const level = "EXISTS (SELECT 1 FROM json_each(i.education_levels_json) e WHERE lower(trim(CAST(e.value AS TEXT))) = ?)";
  if (category === "university") {
    return { sql: "i.institution_type = 'university'", values: [] };
  }
  if (category === "college") {
    return { sql: "i.institution_type = 'college'", values: [] };
  }
  if (category === "primary") {
    return {
      sql: "i.institution_type = 'school' AND EXISTS (SELECT 1 FROM json_each(i.education_levels_json) e WHERE lower(trim(CAST(e.value AS TEXT))) IN (?, ?, ?, ?))",
      values: ["primary", "primary school", "elementary", "elementary school"]
    };
  }
  if (category === "secondary") {
    return {
      sql: "i.institution_type = 'school' AND EXISTS (SELECT 1 FROM json_each(i.education_levels_json) e WHERE lower(trim(CAST(e.value AS TEXT))) IN (?, ?, ?, ?, ?))",
      values: ["secondary", "secondary school", "high school", "middle school", "secondary education"]
    };
  }
  if (category === "pre-university") {
    return {
      sql: "i.institution_type = 'school' AND EXISTS (SELECT 1 FROM json_each(i.education_levels_json) e WHERE lower(trim(CAST(e.value AS TEXT))) IN (?, ?, ?))",
      values: ["pre-university", "pre university", "pre_university"]
    };
  }
  if (category === "tertiary") {
    return {
      sql: "(i.institution_type IN ('university','college','technical_vocational') OR " + level + ")",
      values: ["tertiary"]
    };
  }
  if (category !== "all") {
    return { error: "Unsupported education category." };
  }
  return { sql: "1 = 1", values: [] };
}

function mapInstitution(row) {
  return {
    id: row.id,
    name: row.canonical_name,
    type: row.institution_type,
    educationLevels: JSON.parse(row.education_levels_json || "[]"),
    countryCode: row.country_code || "",
    country: row.country_name || "",
    region: row.admin_region || "",
    city: row.locality || "",
    latitude: row.latitude == null ? null : Number(row.latitude),
    longitude: row.longitude == null ? null : Number(row.longitude),
    status: row.status,
    sourceCount: Number(row.source_count || 0)
  };
}

async function handleSearch(request, env, corsOrigin) {
  if (!env.EDUCATION_DB) {
    return jsonResponse({ ok: false, error: "Education database binding is not configured." }, 503, corsOrigin);
  }

  let input;
  if (request.method === "GET") {
    const url = new URL(request.url);
    input = {
      q: url.searchParams.get("q") || "",
      category: url.searchParams.get("category") || url.searchParams.get("type") || "all",
      limit: url.searchParams.get("limit") || "20"
    };
  } else {
    try {
      input = await request.json();
    } catch {
      return jsonResponse({ ok: false, error: "Request body must be valid JSON." }, 400, corsOrigin);
    }
  }

  const query = normalizeQuery(input.q || input.query);
  if (query.length < 2) {
    return jsonResponse({ ok: false, error: "Enter at least 2 characters to search." }, 400, corsOrigin);
  }

  const match = makeFtsExpression(query);
  if (!match) {
    return jsonResponse({ ok: false, error: "Enter a searchable institution name or location." }, 400, corsOrigin);
  }

  const category = normalizeCategory(input.category || input.type || "all");
  const filter = categorySql(category);
  if (filter.error) {
    return jsonResponse({ ok: false, error: filter.error }, 400, corsOrigin);
  }

  const requestedLimit = Number.parseInt(input.limit, 10);
  const limit = Number.isFinite(requestedLimit)
    ? Math.min(Math.max(requestedLimit, 1), MAX_RESULTS)
    : 20;

  try {
    const statement = env.EDUCATION_DB.prepare(
      `SELECT
         i.id,
         i.canonical_name,
         i.institution_type,
         i.education_levels_json,
         i.country_code,
         i.country_name,
         i.admin_region,
         i.locality,
         i.latitude,
         i.longitude,
         i.status,
         (SELECT COUNT(*) FROM institution_sources s WHERE s.institution_id = i.id) AS source_count,
         bm25(institution_search, 0.0, 5.0, 1.5, 1.0, 1.0) AS relevance
       FROM institution_search
       JOIN institutions i ON i.id = institution_search.institution_id
       WHERE institution_search MATCH ?
         AND i.status = 'active'
         AND ${filter.sql}
       GROUP BY i.id
       ORDER BY relevance ASC, i.canonical_name COLLATE NOCASE ASC
       LIMIT ?`
    );

    const result = await statement.bind(match, ...filter.values, limit).all();
    const rows = (result.results || []).map(mapInstitution);
    return jsonResponse({
      ok: true,
      query,
      category,
      count: rows.length,
      limit,
      results: rows,
      coverage: "Available indexed records only; not a guarantee of complete worldwide coverage."
    }, 200, corsOrigin);
  } catch (error) {
    return jsonResponse({
      ok: false,
      error: "Education search could not be completed.",
      detail: env.ENVIRONMENT === "development" ? String(error.message || error) : undefined
    }, 500, corsOrigin);
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const corsOrigin = getCorsOrigin(request, env);

    if (request.method === "OPTIONS") {
      if (!corsOrigin) return new Response(null, { status: 403 });
      return new Response(null, {
        status: 204,
        headers: {
          "Access-Control-Allow-Origin": corsOrigin,
          "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
          "Access-Control-Allow-Headers": "Content-Type",
          "Access-Control-Max-Age": "86400",
          "Vary": "Origin"
        }
      });
    }

    if (url.pathname === "/health" && request.method === "GET") {
      const connected = Boolean(env.EDUCATION_DB);
      return jsonResponse({
        ok: connected,
        service: "gbd-education-search",
        database: connected ? "connected" : "not-configured",
        mode: "read-only-api"
      }, connected ? 200 : 503, corsOrigin);
    }

    if (url.pathname === "/search" && ["GET", "POST"].includes(request.method)) {
      return handleSearch(request, env, corsOrigin);
    }

    return jsonResponse({ ok: false, error: "Not found." }, 404, corsOrigin);
  }
};
