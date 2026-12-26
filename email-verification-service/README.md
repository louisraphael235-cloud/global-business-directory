# GBD Email Verification — Review Worker

This is a separate Cloudflare Worker for the **GBD Rebuild review project only**. It is not deployed by this commit and does not change Firebase, Cloudflare Pages, production hosting, or production rules.

## Endpoints

- `GET /health` — health check.
- `POST /v1/send` — validates the signed-in Firebase ID token, rate-limits the IP, creates a six-digit challenge and sends it through Resend.
- `POST /v1/verify` — validates the ID token and code, then marks the Firebase Authentication account email as verified using Google Workload Identity Federation.

Both POST routes require `Authorization: Bearer <Firebase ID token>` and a review-preview Origin. CORS intentionally rejects production domains.

## Security behavior

- Six-digit codes are generated with Web Crypto.
- Only a salted SHA-256 code hash is stored in Durable Object storage; the plaintext code is sent to Resend and is never returned to the browser or logged.
- Codes expire after 10 minutes, are one-time use, and allow at most five incorrect attempts.
- Per-user resend cooldown is 60 seconds.
- IP send limit is eight requests per 15-minute window.
- Firebase ID tokens are validated by Identity Toolkit `accounts:lookup`; UID and email are taken from that verified response, not from browser-supplied fields.
- The Worker uses no service-account private key.
- Resend credentials must be configured as a Cloudflare Worker secret; never put them in Git or frontend files.

## Remaining Cloudflare setup (not done by this commit)

1. Deploy this Worker to the review Cloudflare account only when explicitly approved, to establish its Worker identity.
2. Configure Google Workload Identity Federation for that exact deployed Worker identity.
3. Add the `GOOGLE_AUTH` federated-credentials binding to Wrangler configuration and grant the dedicated service account only the Firebase Authentication permission needed for user updates (or a narrowly scoped approved role).
4. Set the `RESEND_API_KEY` Worker secret and confirm the sender address is permitted by Resend.
5. Deploy to review and test only after the above is configured.

The account page now contains the six-digit code, verify, resend-countdown and change-email screens. It activates this flow only when `window.GBD_EMAIL_VERIFICATION_ENDPOINT` is set in the review-only branch configuration. Until the review Worker is deployed and configured, the existing Firebase email-link flow remains as a safe fallback.

The Worker intentionally returns a setup error if Google federation is absent. It must not be connected to production.

## Local checks

From the repository root:

```sh
node --test email-verification-service/security.test.mjs email-verification-service/worker.test.mjs
```
