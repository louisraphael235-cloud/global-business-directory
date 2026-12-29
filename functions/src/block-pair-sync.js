import { canonicalPair, buildBlockPairState } from "./block-policy.js";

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
