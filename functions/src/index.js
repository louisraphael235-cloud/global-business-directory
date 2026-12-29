import { initializeApp, getApps } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { onDocumentWritten } from "firebase-functions/v2/firestore";
import { affectedPeers } from "./block-trigger-policy.js";
import { syncPairFromCurrentDocuments } from "./block-pair-sync.js";

if (getApps().length === 0) initializeApp();

const db = getFirestore();

export const synchronizeBlockPairs = onDocumentWritten(
  { document: "users/{uid}", region: "us-central1", retry: true },
  async event => {
    const before = event.data?.before?.exists ? event.data.before.get("blockedUsers") : [];
    const after = event.data?.after?.exists ? event.data.after.get("blockedUsers") : [];
    const changedUid = event.params.uid;
    const peers = affectedPeers(before, after);
    if (!peers.length) return;

    await Promise.all(peers.map(peerUid =>
      syncPairFromCurrentDocuments(db, changedUid, peerUid)
    ));
  }
);
