import { initializeApp, getApps } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { onDocumentWritten } from "firebase-functions/v2/firestore";
import { canonicalPair, buildBlockPairState } from "./block-policy.js";

if (getApps().length === 0) initializeApp();

const db = getFirestore();

function listOrEmpty(value) {
  return Array.isArray(value) ? value.filter(uid => typeof uid === "string" && uid.length > 0 && uid.length <= 128) : [];
}

export function affectedPeers(beforeValue, afterValue) {
  const before = new Set(listOrEmpty(beforeValue));
  const after = new Set(listOrEmpty(afterValue));
  return [...new Set([...before, ...after])].filter(uid => before.has(uid) !== after.has(uid));
}

export async function syncPairFromCurrentDocuments(firestore, changedUid, peerUid, now = new Date()) {
  const pair = canonicalPair(changedUid, peerUid);
  const changedRef = firestore.collection("users").doc(changedUid);
  const peerRef = firestore.collection("users").doc(peerUid);
  const pairRef = firestore.collection("blockPairs").doc(pair.pairId);

  return firestore.runTransaction(async transaction => {
    const [changedSnap, peerSnap] = await Promise.all([
      transaction.get(changedRef),
      transaction.get(peerRef)
    ]);

    if (!changedSnap.exists || !peerSnap.exists) {
      transaction.delete(pairRef);
      return { pairId: pair.pairId, deleted: true };
    }

    const state = buildBlockPairState(
      changedUid,
      changedSnap.get("blockedUsers"),
      peerUid,
      peerSnap.get("blockedUsers"),
      now
    );
    transaction.set(pairRef, state);
    return { pairId: pair.pairId, blocked: state.blocked };
  });
}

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
