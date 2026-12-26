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
const databaseURL = process.env.GBD_DATABASE_URL ||
  (projectId ? `https://${projectId}-default-rtdb.firebaseio.com` : undefined);

if (!getApps().length) {
  initializeApp({ ...(projectId ? { projectId } : {}), ...(databaseURL ? { databaseURL } : {}) });
}
const database = getDatabase();
const staleAfterMs = Number(process.env.PRESENCE_STALE_AFTER_MS) || DEFAULT_STALE_AFTER_MS;

async function recomputeMember(uid) {
  if (!uid || uid.includes("/")) throw new Error("Invalid presence member id.");
  const memberRef = database.ref(`presence/${uid}`);
  const now = Date.now();
  const result = await memberRef.transaction(current => {
    if (!current || typeof current !== "object") return current;
    const next = { ...current };
    const publicStatus = calculatePublicPresence(next, now, staleAfterMs);
    if (publicStatus) next.public = publicStatus;
    else delete next.public;
    return next;
  }, undefined, false);
  return result.committed;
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
// The cursor is stored outside /presence and is inaccessible to clients.
export const cleanupExpiredPresence = onSchedule("every 1 minutes", async () => {
  const batchSize = 200;
  const cursorRef = database.ref("_presenceMaintenance/cursor");
  const cursorSnapshot = await cursorRef.get();
  const cursor = cursorSnapshot.val();
  let query = database.ref("presence").orderByKey();
  if (typeof cursor === "string" && cursor) query = query.startAfter(cursor);
  const snapshot = await query.limitToFirst(batchSize).get();
  const members = snapshot.val() || {};
  const entries = Object.entries(members);
  if (!entries.length) {
    await cursorRef.remove();
    return;
  }

  const now = Date.now();
  for (const [uid, record] of entries) {
    const memberRef = database.ref(`presence/${uid}`);
    await memberRef.transaction(current => {
      if (!current || typeof current !== "object") return current;
      const next = { ...current };
      next.connections = pruneStaleConnections(next.connections, now, staleAfterMs);
      if (!Object.keys(next.connections).length) delete next.connections;
      const publicStatus = calculatePublicPresence(next, now, staleAfterMs);
      if (publicStatus) next.public = publicStatus;
      else delete next.public;
      return next;
    }, undefined, false);
  }

  if (entries.length < batchSize) await cursorRef.remove();
  else await cursorRef.set(entries[entries.length - 1][0]);
  logger.info("Presence cleanup batch completed", { processed: entries.length });
});
