import { initializeApp, getApps } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { getDatabase } from "firebase-admin/database";
import { onDocumentWritten } from "firebase-functions/v2/firestore";
import { affectedPeers } from "./block-trigger-policy.js";
import { syncPairFromCurrentDocuments } from "./block-pair-sync.js";
import { enforceBlockedPairSideEffects } from "./block-side-effects.js";
import { synchronizeFollowCount } from "./follow-counts.js";

if (getApps().length === 0) initializeApp();

const db = getFirestore();
const realtime = getDatabase(undefined, "https://gbd-rebuild-default-rtdb.firebaseio.com");

export const synchronizeBlockPairs = onDocumentWritten(
  { document: "users/{uid}", region: "us-central1", retry: true },
  async event => {
    const before = event.data?.before?.exists ? event.data.before.get("blockedUsers") : [];
    const after = event.data?.after?.exists ? event.data.after.get("blockedUsers") : [];
    const changedUid = event.params.uid;
    const peers = affectedPeers(before, after);
    if (!peers.length) return;

    await Promise.all(peers.map(async peerUid => {
      const state = await syncPairFromCurrentDocuments(db, changedUid, peerUid);
      // The sync helper re-reads both current user records, so stale/out-of-order
      // trigger events cannot re-enable access after a newer unblock.
      if (state.blocked === true) {
        await enforceBlockedPairSideEffects({
          firestore: db,
          realtime,
          uidA: changedUid,
          uidB: peerUid
        });
      }
    }));
  }
);


// Keep public aggregate counts in sync without exposing the private follows collection.
export const synchronizeFollowCounts = onDocumentWritten(
  { document: "follows/{followId}", region: "us-central1", retry: true },
  async event => synchronizeFollowCount(db, event.params.followId)
);
