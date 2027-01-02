/**
 * Builds a strictly allowlisted public directory projection.
 * The private businesses/{id} document remains the source of truth.
 * Contact details and verification badges are deliberately excluded.
 */
const PUBLIC_STRING_LIMITS = {
  businessName: 120,
  category: 80,
  country: 100,
  city: 100,
  description: 3000,
  address: 240,
  phone: 40
};

function safeString(value, max) {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function safeHttpsUrl(value) {
  if (typeof value !== "string" || !value.trim()) return "";
  try {
    const url = new URL(value.trim());
    return url.protocol === "https:" ? url.toString().slice(0, 2048) : "";
  } catch {
    return "";
  }
}

function safePhotoList(value) {
  if (!Array.isArray(value)) return [];
  return value.slice(0, 10).map(safeHttpsUrl).filter(Boolean);
}

export function buildPublicBusinessProjection({ businessId, business, now }) {
  if (typeof businessId !== "string" || !businessId.trim() || !business || typeof business !== "object") return null;
  if (business.status !== "approved" || business.deletedAt || business.suspendedAt) return null;

  const businessName = safeString(business.businessName, PUBLIC_STRING_LIMITS.businessName);
  const category = safeString(business.category, PUBLIC_STRING_LIMITS.category);
  if (!businessName || !category) return null;

  const offerings = Array.isArray(business.offerings)
    ? business.offerings.slice(0, 30).map(item => safeString(item, 120)).filter(Boolean)
    : [];

  const publicContactVisibility = business.publicContactVisibility && typeof business.publicContactVisibility === "object"
    ? business.publicContactVisibility : {};

  const projection = {
    businessId: businessId.trim(),
    businessName,
    category,
    country: safeString(business.country, PUBLIC_STRING_LIMITS.country),
    city: safeString(business.city, PUBLIC_STRING_LIMITS.city),
    description: safeString(business.description, PUBLIC_STRING_LIMITS.description),
    offerings,
    profilePhoto: safeHttpsUrl(business.profilePhoto),
    coverPhoto: safeHttpsUrl(business.coverPhoto),
    photos: safePhotoList(business.photos),
    published: true,
    publishedAt: now,
    updatedAt: now
  };

  if (publicContactVisibility.address === true) projection.address = safeString(business.address, PUBLIC_STRING_LIMITS.address);
  if (publicContactVisibility.phone === true) projection.phone = safeString(business.phone, PUBLIC_STRING_LIMITS.phone);
  if (publicContactVisibility.website === true) projection.website = safeHttpsUrl(business.website);

  return projection;
}
