# GBD External Notification Worker Source Availability Check

Date: 2026-12-13
GBD application repository: `louisraphael235-cloud/global-business-directory`
Application audit branch: `gbd-global-social-rebuild-dec13`

## Result

A read-only GitHub repository and code search was performed using the connected GitHub account for:

- `gbd-call-notifications`
- `CALL_SUBSCRIPTIONS`
- `VAPID`

The connected account currently exposes one repository: `louisraphael235-cloud/global-business-directory`. No separate Cloudflare Worker repository or matching Worker source file was returned by the searches.

The GBD application repository tree contains references to the deployed Worker URL, but does not contain its Worker implementation or Wrangler configuration.

## What this means

The Cloudflare Worker cannot yet be audited from source. In particular, we cannot confirm:

- Firebase ID token verification and UID derivation.
- Authorization checks for `/notify` and `/notify-message`.
- Whether the caller is allowed to notify the target user or access the referenced conversation/message.
- KV namespace binding and subscription key structure.
- VAPID private-key storage and use.
- Subscription expiration, invalid endpoint cleanup, or device unsubscribe handling.
- CORS/origin restrictions, rate limits, request validation, and abuse protections.
- Whether production and test environments are isolated.

No assumptions about these behaviors should be treated as verified.

## Required input to proceed

The Worker source must be made available for review. Suitable options:

1. Connect the GitHub repository that contains the Worker source, if it is stored in a separate repository.
2. Provide the Worker source file(s) and Wrangler configuration from Cloudflare.
3. If the Worker is edited only in the Cloudflare dashboard, provide the complete current Worker script and its non-secret binding/configuration names.

Do not paste secrets, private VAPID keys, API tokens, service-account keys, or raw credentials. Redact secret values while preserving variable/binding names.

## Safety boundary

- No request was sent to the production Worker endpoints.
- No Cloudflare dashboard or Worker settings were changed.
- No KV data or secrets were read or modified.
- No Firebase configuration, rules, users, or data were changed.
- No app code was changed.
- No CLI, emulator, test, or deployment command was run.

This is a source-availability checkpoint, not a security approval of the deployed Worker.
