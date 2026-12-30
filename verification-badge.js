/**
 * Shared GBD verification badge renderer.
 *
 * IMPORTANT: Call this only with a verification projection read from the
 * trusted, server-written public verification status. Never pass a profile
 * field, a client-submitted value, a founder flag, or a payment-only result.
 *
 * Expected projection:
 *   { status: "verified", source: "gbd-verification" }
 *
 * The badge is deliberately absent for every other value.
 */
export function appendVerifiedBadge(target, verification) {
  if (!target || typeof target.appendChild !== "function") return null;
  if (
    verification?.status !== "verified" ||
    verification?.source !== "gbd-verification"
  ) return null;

  const badge = target.ownerDocument.createElement("span");
  badge.className = "verified-check";
  badge.setAttribute("role", "img");
  badge.setAttribute("aria-label", "Verified by GBD");
  badge.setAttribute("title", "Verified by GBD");
  badge.setAttribute("data-gbd-verification-badge", "true");
  target.appendChild(badge);
  return badge;
}

/** Remove an existing GBD badge before rendering a fresh trusted status. */
export function clearVerifiedBadge(target) {
  if (!target || typeof target.querySelectorAll !== "function") return;
  target.querySelectorAll('[data-gbd-verification-badge="true"]').forEach(node => node.remove());
}
