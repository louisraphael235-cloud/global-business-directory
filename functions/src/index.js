import { initializeApp, getApps } from "firebase-admin/app";
import { getFirestore, FieldPath } from "firebase-admin/firestore";
import { getDatabase } from "firebase-admin/database";
import { onDocumentWritten } from "firebase-functions/v2/firestore";
import { onCall, HttpsError } from "firebase-functions/v2/https";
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


// One-time/admin repair: backfill historical follows and reconcile stale counter-ledger rows.
// Transactions compare each edge with its current document, so retries and concurrent trigger
// deliveries converge without double-counting.
export const rebuildFollowCountAggregates = onCall(
  { region: "us-central1", timeoutSeconds: 540, memory: "512MiB" },
  async request => {
    const adminUid = "XWHEYBX7B0TMLIAC2UPhghngLZH3";
    if (!request.auth || request.auth.uid !== adminUid) {
      throw new HttpsError("permission-denied", "Only the GBD administrator can rebuild follow statistics.");
    }

    async function reconcileCollection(collectionName) {
      let cursor = null;
      let processed = 0;
      while (true) {
        let query = db.collection(collectionName)
          .orderBy(FieldPath.documentId())
          .limit(250);
        if (cursor) query = query.startAfter(cursor);
        const page = await query.get();
        if (page.empty) break;
        for (let offset = 0; offset < page.docs.length; offset += 20) {
          const chunk = page.docs.slice(offset, offset + 20);
          await Promise.all(chunk.map(item => synchronizeFollowCount(db, item.id)));
        }
        processed += page.size;
        cursor = page.docs[page.docs.length - 1];
        if (page.size < 250) break;
      }
      return processed;
    }

    const followsProcessed = await reconcileCollection("follows");
    const ledgerProcessed = await reconcileCollection("followCountEdges");
    return {
      success: true,
      followsProcessed,
      ledgerRowsReconciled: ledgerProcessed,
      message: "Historical follow counts have been reconciled."
    };
  }
);
