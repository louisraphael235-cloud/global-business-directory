import { initializeApp, applicationDefault } from "firebase-admin/app";
import { getFirestore, FieldPath } from "firebase-admin/firestore";
import { pathToFileURL } from "node:url";

/**
 * Safe, opt-in backfill for legacy notification documents.
 * Dry-run is the default. Writes require both --apply and --project=gbd-rebuild.
 */
export function isMissingReadAt(data) {
  return !!data && !Object.prototype.hasOwnProperty.call(data, "readAt");
}

export function parseArgs(argv) {
  const projectArg = argv.find(value => value.startsWith("--project="));
  const unknown = argv.filter(value => value !== "--apply" && value !== projectArg);
  if (unknown.length) throw new Error("Unsupported argument: " + unknown[0]);
  return {
    projectId: projectArg?.slice("--project=".length) || "",
    apply: argv.includes("--apply")
  };
}

export async function backfillMissingReadAt(db, { apply = false, pageSize = 200 } = {}) {
  let cursor = null;
  let scanned = 0;
  let missing = 0;
  let updated = 0;

  while (true) {
    let query = db.collection("notifications")
      .orderBy(FieldPath.documentId())
      .limit(pageSize);
    if (cursor) query = query.startAfter(cursor);
    const page = await query.get();
    if (page.empty) break;

    scanned += page.size;
    for (const doc of page.docs) {
      if (!isMissingReadAt(doc.data())) continue;
      missing += 1;
      if (!apply) continue;

      const changed = await db.runTransaction(async transaction => {
        const fresh = await transaction.get(doc.ref);
        if (!fresh.exists || !isMissingReadAt(fresh.data())) return false;
        transaction.set(doc.ref, { readAt: null }, { merge: true });
        return true;
      });
      if (changed) updated += 1;
    }

    cursor = page.docs[page.docs.length - 1];
    if (page.size < pageSize) break;
  }

  return { scanned, missing, updated, mode: apply ? "apply" : "dry-run" };
}

async function main() {
  const { projectId, apply } = parseArgs(process.argv.slice(2));
  if (projectId !== "gbd-rebuild") {
    throw new Error("Refusing to run: pass --project=gbd-rebuild explicitly. Production is not an allowed target.");
  }
  if (process.env.GCLOUD_PROJECT && process.env.GCLOUD_PROJECT !== projectId) {
    throw new Error("GCLOUD_PROJECT does not match the explicitly selected review project.");
  }
  if (process.env.GOOGLE_CLOUD_PROJECT && process.env.GOOGLE_CLOUD_PROJECT !== projectId) {
    throw new Error("GOOGLE_CLOUD_PROJECT does not match the explicitly selected review project.");
  }

  const app = initializeApp({ credential: applicationDefault(), projectId });
  const db = getFirestore(app);
  const result = await backfillMissingReadAt(db, { apply });
  process.stdout.write(JSON.stringify({ projectId, ...result }, null, 2) + "\n");
  if (!apply) process.stdout.write("Dry-run only. No documents were changed. Add --apply to write missing readAt: null fields.\n");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(error => {
    process.stderr.write("Notification backfill refused/failed: " + error.message + "\n");
    process.exitCode = 1;
  });
}
