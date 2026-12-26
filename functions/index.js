import { initializeApp, getApps } from "firebase-admin/app";
import { getDatabase } from "firebase-admin/database";
import { onValueWritten } from "firebase-functions/v2/database";
import { onSchedule } from "firebase-functions/v2/scheduler";
import { logger } from "firebase-functions";
import {
  DEFAULT_STALE_AFTER_MS,
  calculatePublicPresence,
  pruneStaleConnections
} from "./presence-core.js";

const projectId = process.env.GCLOUD_PROJECT || process.env.GCP_PROJECT;
const emulatorHost = process.env.FIREBASE_DATABASE_EMULATOR_HOST;
const databaseURL = emulatorHost && projectId
  ? `http://${emulatorHost}?ns=${projectId}`
  : (process.env.GBD_DATABASE_URL ||
    (projectId ? `https://${projectId}-default-rtdb.firebaseio.com` : undefined));
if (!getApps().length) {
  initializeApp({ ...(projectId ? { projectId } : {}), ...(databaseURL ? { databaseURL } : {}) });
}
const database = getDatabase();
const staleAfterMs = Math.max(10_000, Number(process.env.PRESENCE_STALE_AFTER_MS) || DEFAULT_STALE_AFTER_MS);

async function recomputeMember(uid, pruneExpired = false) {
  if (!uid || uid.includes("/")) throw new Error("Invalid presence member id.");
  let evaluatedAt = Date.now();
  const memberRef = database.ref(`presence/${uid}`);
  const result = await memberRef.transaction(current => {
    evaluatedAt = Date.now();
    const next = current && typeof current === "object" ? { ...current } : {};
    if (pruneExpired) {
      next.connections = pruneStaleConnections(next.connections, evaluatedAt, staleAfterMs);
      if (!Object.keys(next.connections).length) delete next.connections;
    }
    next.publicRevision = (Number(next.publicRevision) || 0) + 1;
    return next;
  }, undefined, false);
  if (!result.committed) return false;

  const record = result.snapshot.val() || {};
  const online = Boolean(calculatePublicPresence(record, evaluatedAt, staleAfterMs));
  const revision = Number(record.publicRevision) || 1;
  const publicRef = database.ref(`publicPresence/${uid}`);
  await publicRef.transaction(existing => {
    if (existing && Number(existing.revision) >= revision) return;
    return { online, updatedAt: evaluatedAt, revision };
  }, undefined, false);
  return true;
}

const connectionOptions = {
  ref: "/presence/{uid}/connections/{connectionId}",
  ...(process.env.GBD_DATABASE_INSTANCE ? { instance: process.env.GBD_DATABASE_INSTANCE } : {})
};
const settingsOptions = {
  ref: "/presence/{uid}/settings",
  ...(process.env.GBD_DATABASE_INSTANCE ? { instance: process.env.GBD_DATABASE_INSTANCE } : {})
};

export const refreshPresenceOnConnectionChange = onValueWritten(connectionOptions, async event => {
  await recomputeMember(event.params.uid);
});
export const refreshPresenceOnPreferenceChange = onValueWritten(settingsOptions, async event => {
  await recomputeMember(event.params.uid);
});

// Bounded, resumable cleanup: each run examines at most 200 member records.
export const cleanupExpiredPresence = onSchedule({
  schedule: "every 1 minutes",
  timeoutSeconds: 120,
  memory: "256MiB",
  maxInstances: 1
}, async () => {
  const batchSize = 200;
  const cursorRef = database.ref("_presenceMaintenance/cursor");
  const cursor = (await cursorRef.get()).val();
  let query = database.ref("presence").orderByKey();
  if (typeof cursor === "string" && cursor) query = query.startAfter(cursor);
  const snapshot = await query.limitToFirst(batchSize).get();
  const entries = Object.entries(snapshot.val() || {});
  if (!entries.length) {
    await cursorRef.remove();
    return;
  }
  for (const [uid] of entries) await recomputeMember(uid, true);
  if (entries.length < batchSize) await cursorRef.remove();
  else await cursorRef.set(entries[entries.length - 1][0]);
  logger.info("Presence cleanup batch completed", { processed: entries.length });
});
