import { FieldValue } from "firebase-admin/firestore";

const TERMINAL_CALL_STATES = new Set(["ringing", "accepted", "active"]);

/**
 * Trusted cleanup after the source-of-truth block lists confirm a blocked pair.
 * Never creates presence grants; unblocking must not restore prior access.
 */
export async function enforceBlockedPairSideEffects({ firestore, realtime, uidA, uidB }) {
  if (!firestore || !realtime || !uidA || !uidB || uidA === uidB) {
    throw new TypeError("firestore, realtime, and two distinct user IDs are required");
  }

  // Revoke both directions in one RTDB multi-location update.
  await realtime.ref().update({
    [`presenceAccess/${uidA}/${uidB}`]: null,
    [`presenceAccess/${uidB}/${uidA}`]: null
  });

  // The current GBD relationship model stores follows with deterministic IDs.
  // Remove both user-to-user edges; this also prevents a mutual-follow
  // relationship from surviving a block. Unblocking never recreates them.
  const followIds = [
    `${uidA}_user_${uidB}`,
    `${uidB}_user_${uidA}`
  ];
  const followsRemoved = await Promise.all(followIds.map(async followId => {
    const ref = firestore.doc(`follows/${followId}`);
    const snapshot = await ref.get();
    if (!snapshot.exists) return false;
    await ref.delete();
    return true;
  }));

  // Query both caller/callee orientations; filter statuses before writing.
  const calls = firestore.collection("calls");
  const [forward, reverse] = await Promise.all([
    calls.where("callerId", "==", uidA).where("calleeId", "==", uidB).get(),
    calls.where("callerId", "==", uidB).where("calleeId", "==", uidA).get()
  ]);
  const activeCalls = [...forward.docs, ...reverse.docs]
    .filter(snapshot => TERMINAL_CALL_STATES.has(snapshot.get("status")));

  const ended = await Promise.all(activeCalls.map(snapshot =>
    snapshot.ref.update({
      status: "ended",
      endedReason: "blocked",
      endedAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp()
    })
  ));

  return {
    presenceGrantsRevoked: 2,
    followsRemoved: followsRemoved.filter(Boolean).length,
    callsEnded: ended.length
  };
}
