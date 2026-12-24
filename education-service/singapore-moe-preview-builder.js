/**
 * GBD Singapore MOE preview builder.
 *
 * Purpose: transform official MOE dataset rows into a review-only preview.
 * This module does not write to D1, fetch remote data, or import records.
 *
 * Usage:
 *   const preview = buildSingaporeMoePreview(rows, metadata);
 *   console.log(JSON.stringify(preview, null, 2));
 */

const SOURCE = {
  name: "Singapore MOE General Information of Schools",
  publisher: "Singapore Ministry of Education",
  datasetId: "d_688b934f82c1059ed0a6993d2a829089",
  countryCode: "SG",
  countryName: "Singapore",
  licence: "Singapore Open Data Licence 1.0",
  licenceUrl: "https://data.gov.sg/open-data-licence",
  attribution:
    'Source: Singapore Ministry of Education, "General information of schools", data.gov.sg, Singapore Open Data Licence 1.0 (https://data.gov.sg/open-data-licence).',
};

const LEVELS = {
  PRIMARY: "primary",
  SECONDARY: "secondary",
  JUNIOR_COLLEGE: "pre-university",
  CENTRALIZED_INSTITUTE: "pre-university",
  MIXED_LEVEL: "mixed",
};

const SAFE_FIELDS = [
  "school_name",
  "url_address",
  "address",
  "postal_code",
  "mainlevel_code",
  "type_code",
  "nature_code",
  "session_code",
  "dgp_code",
  "zone_code",
  "mrt_desc",
  "bus_desc",
  "telephone_no",
  "telephone_no_2",
  "email_address",
];

const PERSONAL_OR_UNAPPROVED_FIELDS = [
  "principal_name",
  "first_vp_name",
  "second_vp_name",
  "third_vp_name",
  "fourth_vp_name",
  "fifth_vp_name",
  "sixth_vp_name",
  "fax_no",
  "fax_no_2",
  "mothertongue1_code",
  "mothertongue2_code",
  "mothertongue3_code",
];

function clean(value) {
  if (value === null || value === undefined) return "";
  return String(value).trim();
}

function normalizeLevel(value) {
  const raw = clean(value).toUpperCase().replace(/\s+/g, " ").trim();
  const code = raw.replace(/[ -]+/g, "_");
  if (LEVELS[code]) return LEVELS[code];

  // MOE publishes variants such as "SECONDARY (S1-S5)" and
  // "SECONDARY (S1-S4)"; keep these within the secondary category.
  if (/^SECONDARY(?:\s|$)/.test(raw)) return "secondary";
  if (/^PRIMARY(?:\s|$)/.test(raw)) return "primary";
  if (/^JUNIOR COLLEGE(?:\s|$)/.test(raw)) return "pre-university";
  if (/^CENTRALIZED INSTITUTE(?:\s|$)/.test(raw)) return "pre-university";
  return null;
}

function normalizeRow(row, index) {
  const name = clean(row.school_name || row.School_Name || row.schoolName);
  const levelCode = clean(row.mainlevel_code || row.Mainlevel_Code);
  const level = normalizeLevel(levelCode);
  const postalCode = clean(row.postal_code || row.Postal_Code);
  const rawWebsite = clean(row.url_address || row.Url_Address);
  // Some official MOE rows publish a bare domain rather than a scheme.
  // Normalize only valid-looking hostnames; do not guess malformed URLs.
  const website = rawWebsite && !/^https?:\/\//i.test(rawWebsite) &&
    /^[a-z0-9.-]+\.[a-z]{2,}(?:\/[^\s]*)?$/i.test(rawWebsite)
    ? `https://${rawWebsite}`
    : rawWebsite;
  const email = clean(row.email_address || row.Email_Address);
  const telephone = clean(row.telephone_no || row.Telephone_No);

  const errors = [];
  if (!name) errors.push("missing_school_name");
  if (!level) errors.push("unmapped_mainlevel_code");
  if (postalCode && !/^\d{6}$/.test(postalCode)) errors.push("invalid_singapore_postal_code");
  if (website && !/^https?:\/\//i.test(website)) errors.push("website_not_absolute_http_url");
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) errors.push("invalid_institutional_email");

  const sourceRecordId = clean(
    row._id || row.id || row.school_code || row.School_Code
  );

  return {
    previewNumber: index + 1,
    source: {
      name: SOURCE.name,
      datasetId: SOURCE.datasetId,
      sourceRecordId: sourceRecordId || null,
      attribution: SOURCE.attribution,
      licence: SOURCE.licence,
      licenceUrl: SOURCE.licenceUrl,
    },
    institution: {
      name,
      type: "school",
      educationLevels: level ? [level] : [],
      countryCode: SOURCE.countryCode,
      country: SOURCE.countryName,
      address: clean(row.address || row.Address),
      postalCode,
      website,
      institutionalEmail: email,
      telephone: telephone || null,
      telephoneSecondary: clean(row.telephone_no_2 || row.Telephone_No_2) || null,
      transport: {
        nearestMrt: clean(row.mrt_desc || row.MRT_Desc) || null,
        bus: clean(row.bus_desc || row.Bus_Desc) || null,
      },
      administrative: {
        planningArea: clean(row.dgp_code || row.DGP_Code) || null,
        zone: clean(row.zone_code || row.Zone_Code) || null,
        schoolType: clean(row.type_code || row.Type_Code) || null,
        nature: clean(row.nature_code || row.Nature_Code) || null,
        session: clean(row.session_code || row.Session_Code) || null,
        originalMainLevelCode: levelCode || null,
      },
    },
    validation: {
      status: errors.length ? "needs-review" : "preview-only",
      errors,
      excludedColumns: PERSONAL_OR_UNAPPROVED_FIELDS.filter((field) =>
        Object.prototype.hasOwnProperty.call(row, field)
      ),
    },
  };
}

export function buildSingaporeMoePreview(rows, metadata = {}) {
  if (!Array.isArray(rows)) {
    throw new TypeError("Expected dataset rows as an array.");
  }

  const previewRows = rows.slice(0, 10).map(normalizeRow);
  const names = new Map();
  for (const item of previewRows) {
    const key = item.institution.name.toLocaleLowerCase("en").replace(/\s+/g, " ").trim();
    if (!key) continue;
    names.set(key, (names.get(key) || 0) + 1);
  }

  for (const item of previewRows) {
    const key = item.institution.name.toLocaleLowerCase("en").replace(/\s+/g, " ").trim();
    if (key && names.get(key) > 1) {
      item.validation.errors.push("duplicate_name_within_preview");
      item.validation.status = "needs-review";
    }
  }

  return {
    mode: "review-only-no-database-write",
    source: SOURCE,
    datasetMetadata: {
      retrievedAt: metadata.retrievedAt || null,
      datasetUpdatedAt: metadata.datasetUpdatedAt || null,
      sourceRowCount: Number.isInteger(metadata.sourceRowCount)
        ? metadata.sourceRowCount
        : null,
      returnedRowCount: rows.length,
      previewRowCount: previewRows.length,
    },
    rules: {
      maxPreviewRows: 10,
      safeFields: SAFE_FIELDS,
      excludedFields: PERSONAL_OR_UNAPPROVED_FIELDS,
      noGeocoding: true,
      noD1Writes: true,
      manualApprovalRequiredBeforeImport: true,
    },
    summary: {
      validPreviewRows: previewRows.filter((item) => item.validation.status === "preview-only").length,
      rowsNeedingReview: previewRows.filter((item) => item.validation.status === "needs-review").length,
      duplicateNames: [...names.entries()].filter(([, count]) => count > 1).map(([name]) => name),
    },
    records: previewRows,
  };
}
