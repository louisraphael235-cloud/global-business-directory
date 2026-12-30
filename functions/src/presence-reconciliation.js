import { canonicalPair, isPairBlocked } from "./block-policy.js";

/**
 * Reconcile one derived RTDB presence-access pair from authoritative Firestore
 * friendship, account and block records. Directional grants also respect each
 * target's current RTDB showOnlineStatus preference.
 *
 * This is convergence/repair logic, not a substitute for rules-level privacy
 * checks: cross-user presence reads must remain disabled until the RTDB rules
 * independently enforce opt-out and the current block state.
 */
export async function reconcilePresencePair({ firestore, realtime, leftUid, rightUid }) {
  if (!firestore || !realtime) {
    throw new TypeError("Firestore and Realtime Database are required");
  }
  const pair = canonicalPair(leftUid, rightUid);
  const [friendshipSnap, memberASnap, memberBSnap, controlASnap, controlBSnap] =
    await Promise.all([
      firestore.doc(`friendships/${pair.pairId}`).get(),
      firestore.doc(`users/${pair.memberA}`).get(),
      firestore.doc(`users/${pair.memberB}`).get(),
      firestore.doc(`accountControls/${pair.memberA}`).get(),
      firestore.doc(`accountControls/${pair.memberB}`).get()
    ]);

  const friendship = friendshipSnap.exists ? friendshipSnap.data() : null;
  const memberA = memberASnap.exists ? memberASnap.data() : null;
  const memberB = memberBSnap.exists ? memberBSnap.data() : null;
  const controlsActive =
    (!controlASnap.exists || controlASnap.get("status") === "active") &&
    (!controlBSnap.exists || controlBSnap.get("status") === "active");
  const eligible = Boolean(
    friendship &&
    friendship.status === "active" &&
    friendship.memberA === pair.memberA &&
    friendship.memberB === pair.memberB &&
    memberA && memberB &&
    controlsActive &&
    !isPairBlocked(pair.memberA, memberA.blockedUsers, pair.memberB, memberB.blockedUsers)
  );

  const [settingsA, settingsB] = await Promise.all([
    realtime.ref(`presenceSettings/${pair.memberA}`).get(),
    realtime.ref(`presenceSettings/${pair.memberB}`).get()
  ]);
  const showA = !settingsA.exists() || settingsA.val()?.showOnlineStatus !== false;
  const showB = !settingsB.exists() || settingsB.val()?.showOnlineStatus !== false;

  const grants = eligible
    ? {
        [`presenceAccess/${pair.memberA}/${pair.memberB}`]: showB ? true : null,
        [`presenceAccess/${pair.memberB}/${pair.memberA}`]: showA ? true : null
      }
    : {
        [`presenceAccess/${pair.memberA}/${pair.memberB}`]: null,
        [`presenceAccess/${pair.memberB}/${pair.memberA}`]: null
      };
  await realtime.ref().update(grants);

  return {
    pairId: pair.pairId,
    eligible,
    viewerAToB: eligible && showB,
    viewerBToA: eligible && showA
  };
}
