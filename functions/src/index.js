import { initializeApp, getApps } from "firebase-admin/app";
import { getFirestore, FieldPath, FieldValue } from "firebase-admin/firestore";
import { getDatabase } from "firebase-admin/database";
import { onDocumentWritten } from "firebase-functions/v2/firestore";
import { onCall, HttpsError } from "firebase-functions/v2/https";
import { affectedPeers, shouldEnforceBlockedPairSideEffects } from "./block-trigger-policy.js";
import { syncPairFromCurrentDocuments } from "./block-pair-sync.js";
import { enforceBlockedPairSideEffects } from "./block-side-effects.js";
import { synchronizeFollowCount } from "./follow-counts.js";
import { connectionListAccess, isAccountActive, isVisibleConnection, normalizeConnectionType } from "./member-connections.js";
import { acceptFriendRequest, unfriend } from "./friendship-lifecycle.js";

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
      if (shouldEnforceBlockedPairSideEffects(state)) {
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

// Return a visibility-filtered connection list. Admin SDK reads stay behind callable auth checks.
export const getMemberConnections = onCall(
  { region: 'us-central1', timeoutSeconds: 60, memory: '256MiB' },
  async request => {
    const viewerUid = request.auth?.uid;
    const targetUid = request.data?.targetId;
    const type = normalizeConnectionType(request.data?.type);
    if (!type) throw new HttpsError('invalid-argument', 'Connection type must be followers or following.');
    if (!viewerUid) throw new HttpsError('unauthenticated', 'Sign in to view connections.');
    if (typeof targetUid !== 'string' || !targetUid || targetUid.length > 128) throw new HttpsError('invalid-argument', 'A valid member ID is required.');
    const [controlSnap, viewerSnap, targetSnap, targetPublicSnap] = await Promise.all([
      db.doc('accountControls/' + viewerUid).get(),
      db.doc('users/' + viewerUid).get(),
      db.doc('users/' + targetUid).get(),
      db.doc('publicProfiles/' + targetUid).get()
    ]);
    if (!isAccountActive(controlSnap.exists, controlSnap.exists ? controlSnap.get('status') : undefined)) throw new HttpsError('permission-denied', 'This account cannot view connections.');
    if (!viewerSnap.exists || !targetSnap.exists) throw new HttpsError('permission-denied', 'The member profile is unavailable.');
    const targetControlSnap = viewerUid === targetUid ? controlSnap : await db.doc('accountControls/' + targetUid).get();
    if (!isAccountActive(targetControlSnap.exists, targetControlSnap.exists ? targetControlSnap.get('status') : undefined)) throw new HttpsError('permission-denied', 'This member account is unavailable.');
    const viewerData = viewerSnap.data(), targetData = targetSnap.data();
    let mutualFollow = viewerUid === targetUid;
    if (viewerUid !== targetUid) {
      const [forward, reverse] = await Promise.all([
        db.doc('follows/' + viewerUid + '_user_' + targetUid).get(),
        db.doc('follows/' + targetUid + '_user_' + viewerUid).get()
      ]);
      mutualFollow = forward.exists && reverse.exists;
    }
    const access = connectionListAccess({
      viewerUid, targetUid,
      viewerBlocksTarget: Array.isArray(viewerData.blockedUsers) && viewerData.blockedUsers.includes(targetUid),
      targetBlocksViewer: Array.isArray(targetData.blockedUsers) && targetData.blockedUsers.includes(viewerUid),
      mutualFollow,
      targetDiscoverable: targetPublicSnap.exists && targetPublicSnap.get('discoverable') === true
    });
    if (!access.allowed) {
      const message = access.reason === 'blocked' ? 'Connection lists are unavailable.' : access.reason === 'not-discoverable' ? 'This member profile is not discoverable.' : 'A mutual follow is required to view this connection list.';
      throw new HttpsError('permission-denied', message);
    }
    const edgeQuery = type === 'followers'
      ? db.collection('follows').where('targetId', '==', targetUid).where('targetType', '==', 'user').limit(100)
      : db.collection('follows').where('followerId', '==', targetUid).where('targetType', '==', 'user').limit(100);
    const edges = await edgeQuery.get();
    const candidateIds = edges.docs.map(edge => type === 'followers' ? edge.get('followerId') : edge.get('targetId')).filter(uid => typeof uid === 'string' && uid && uid !== targetUid);
    const uniqueIds = [...new Set(candidateIds)];
    const rows = await Promise.all(uniqueIds.map(async uid => {
      const [userSnap, publicSnap, controlSnap] = await Promise.all([db.doc('users/' + uid).get(), db.doc('publicProfiles/' + uid).get(), db.doc('accountControls/' + uid).get()]);
      if (!userSnap.exists || !publicSnap.exists || publicSnap.get('discoverable') !== true || !isAccountActive(controlSnap.exists, controlSnap.exists ? controlSnap.get('status') : undefined)) return null;
      const candidateData = userSnap.data();
      const profile = publicSnap.data();
      if (!isVisibleConnection({ ownerUid: targetUid, candidateUid: uid, owner: targetData, candidateProfile: { ...profile, blockedUsers: candidateData.blockedUsers } })) return null;
      return { uid, displayName: typeof profile.displayName === 'string' ? profile.displayName : 'Member', profilePhoto: typeof profile.profilePhoto === 'string' ? profile.profilePhoto : '', username: typeof profile.username === 'string' ? profile.username : '' };
    }));
    const connections = rows.filter(Boolean);
    return { type, count: connections.length, connections };
  }
);


// Accept a friend request through trusted backend code only. The recipient must
// be the authenticated caller; Firestore friendship state remains authoritative.
export const acceptFriendRequestCallable = onCall(
  { region: "us-central1", timeoutSeconds: 60, memory: "256MiB" },
  async request => {
    const actorUid = request.auth?.uid;
    if (!actorUid) throw new HttpsError("unauthenticated", "Sign in to accept friend requests.");
    const requestId = request.data?.requestId;
    if (typeof requestId !== "string" || !requestId || requestId.includes("/") || requestId.length > 128) {
      throw new HttpsError("invalid-argument", "A valid friend request ID is required.");
    }
    try {
      return await acceptFriendRequest({
        firestore: db,
        realtime,
        requestId,
        actorUid,
        serverTimestamp: () => FieldValue.serverTimestamp()
      });
    } catch (error) {
      const code = error?.message;
      if (code === "friend-request-not-found") throw new HttpsError("not-found", "Friend request not found.");
      if (code === "friend-request-not-authorized") throw new HttpsError("permission-denied", "Only the recipient can accept this request.");
      if (code === "friend-request-not-pending" || code === "accepted-request-without-active-friendship") throw new HttpsError("failed-precondition", "This friend request is no longer available.");
      if (code === "friend-account-unavailable" || code === "friend-account-inactive" || code === "friend-request-blocked") throw new HttpsError("failed-precondition", "This friendship cannot be created.");
      if (error instanceof TypeError) throw new HttpsError("invalid-argument", "Invalid friend request details.");
      throw new HttpsError("internal", "Unable to accept this friend request. Please try again.");
    }
  }
);

// End an accepted friendship. The caller must be one of its two members.
export const unfriendCallable = onCall(
  { region: "us-central1", timeoutSeconds: 60, memory: "256MiB" },
  async request => {
    const actorUid = request.auth?.uid;
    if (!actorUid) throw new HttpsError("unauthenticated", "Sign in to manage friendships.");
    const targetUid = request.data?.targetUid;
    if (typeof targetUid !== "string" || !targetUid || targetUid.length > 128 || targetUid === actorUid) {
      throw new HttpsError("invalid-argument", "A valid other member ID is required.");
    }
    try {
      return await unfriend({ firestore: db, realtime, actorUid, targetUid });
    } catch (error) {
      const code = error?.message;
      if (code === "friendship-not-found") throw new HttpsError("not-found", "Friendship not found.");
      if (code === "friendship-not-authorized") throw new HttpsError("permission-denied", "You are not a member of this friendship.");
      if (error instanceof TypeError) throw new HttpsError("invalid-argument", "Invalid friendship details.");
      throw new HttpsError("internal", "Unable to end this friendship. Please try again.");
    }
  }
);
