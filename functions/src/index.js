import { initializeApp, getApps } from "firebase-admin/app";
import { getStorage } from "firebase-admin/storage";
import { createHash } from "node:crypto";
import { getFirestore, FieldPath, FieldValue, Timestamp } from "firebase-admin/firestore";
import { getDatabase } from "firebase-admin/database";
import { onDocumentCreated, onDocumentUpdated, onDocumentWritten } from "firebase-functions/v2/firestore";
import { onValueWritten } from "firebase-functions/v2/database";
import { onObjectFinalized } from "firebase-functions/v2/storage";
import { onCall, HttpsError } from "firebase-functions/v2/https";
import { affectedPeers, shouldEnforceBlockedPairSideEffects } from "./block-trigger-policy.js";
import { syncPairFromCurrentDocuments } from "./block-pair-sync.js";
import { enforceBlockedPairSideEffects } from "./block-side-effects.js";
import { synchronizeFollowCount } from "./follow-counts.js";
import { buildFollowNotification, isActiveNotificationAccount, isBlockedFollowPair } from "./follow-notifications.js";
import { newlyAddedLikeActors, resolvePostNotificationRecipient, buildPostActivityNotification } from "./post-notifications.js";
import { buildMessageNotification, buildCallNotification } from "./private-activity-notifications.js";
import { connectionListAccess, isAccountActive, isVisibleConnection, normalizeConnectionType } from "./member-connections.js";
import { createAcceptFriendRequestHandler, createUnfriendHandler } from "./friendship-callables.js";
import { createGetDiscoverableMembersHandler } from "./discover-members-callable.js";
import { createSubmitSupportReportHandler } from "./support-report-callable.js";
import { createAdminModerationHandler } from "./admin-moderation-callable.js";
import { createSubmitBusinessVerificationHandler } from "./business-verification-submit-callable.js";
import { createReviewBusinessVerificationHandler } from "./business-verification-review-callable.js";
import { createBusinessVerificationUploadSlotHandler } from "./business-verification-upload-slot-callable.js";
import { createGetBusinessVerificationEvidenceUrlHandler } from "./business-verification-evidence-url-callable.js";
import { reconcilePresenceForMember } from "./presence-preference-reconciliation.js";
import { presenceVisibilityChanged } from "./presence-preference-policy.js";
import { buildPublicBusinessProjection } from "./public-business-projection.js";

if (getApps().length === 0) initializeApp();

const db = getFirestore();
const realtime = getDatabase(undefined, "https://gbd-rebuild-default-rtdb.firebaseio.com");

// Publish only an allowlisted projection of approved business listings.
// Re-read the source document on every event so delayed/retried events cannot
// republish a listing after it has been rejected, suspended, or deleted.
export const synchronizePublicBusinessProjection = onDocumentWritten(
  { document: "businesses/{businessId}", region: "us-central1", retry: true },
  async event => {
    const businessId = event.params.businessId;
    const publicRef = db.doc("publicBusinesses/" + businessId);
    const sourceRef = db.doc("businesses/" + businessId);
    const current = await sourceRef.get();

    if (!current.exists) {
      await publicRef.delete().catch(error => {
        if (error.code !== 5 && error.code !== "not-found") throw error;
      });
      return;
    }

    const projection = buildPublicBusinessProjection({
      businessId,
      business: current.data(),
      now: FieldValue.serverTimestamp()
    });
    if (!projection) {
      await publicRef.delete().catch(error => {
        if (error.code !== 5 && error.code !== "not-found") throw error;
      });
      return;
    }

    const existingProjection = await publicRef.get();
    if (existingProjection.exists && existingProjection.get("publishedAt")) {
      projection.publishedAt = existingProjection.get("publishedAt");
    }
    await publicRef.set(projection);
  }
);


// Reconcile only accepted friendship edges when a member changes online-status privacy.
export const synchronizePresencePreference = onValueWritten(
  { ref: "presenceSettings/{uid}", instance: "gbd-rebuild-default-rtdb", region: "us-central1", retry: true },
  async event => {
    const before = event.data?.before?.val() ?? null;
    const after = event.data?.after?.val() ?? null;
    if (!presenceVisibilityChanged(before, after)) return;
    return reconcilePresenceForMember({ firestore: db, realtime, uid: event.params.uid });
  }
);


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


// Create a recipient-scoped follow notification from the trusted follow edge.
export const createFollowNotification = onDocumentCreated(
  { document: "follows/{followId}", region: "us-central1", retry: true },
  async event => {
    const follow = event.data?.data();
    if (!follow || typeof follow.followerId !== "string" || typeof follow.targetId !== "string") return;
    const actorUid = follow.followerId;
    let recipientUid = follow.targetId;
    let business = null;
    if (follow.targetType === "business") {
      const businessSnap = await db.doc("businesses/" + follow.targetId).get();
      if (!businessSnap.exists) return;
      business = businessSnap.data();
      recipientUid = business.ownerId;
    } else if (follow.targetType !== "user") {
      return;
    }
    if (typeof recipientUid !== "string" || !recipientUid || actorUid === recipientUid) return;

    const [actorSnap, recipientSnap, actorControl, recipientControl, actorProfileSnap] = await Promise.all([
      db.doc("users/" + actorUid).get(),
      db.doc("users/" + recipientUid).get(),
      db.doc("accountControls/" + actorUid).get(),
      db.doc("accountControls/" + recipientUid).get(),
      db.doc("publicProfiles/" + actorUid).get()
    ]);
    if (!actorSnap.exists || !recipientSnap.exists ||
        !isActiveNotificationAccount(actorControl.exists, actorControl.exists ? actorControl.get("status") : undefined) ||
        !isActiveNotificationAccount(recipientControl.exists, recipientControl.exists ? recipientControl.get("status") : undefined)) return;

    const actorData = actorSnap.data(), recipientData = recipientSnap.data();
    if (isBlockedFollowPair(actorUid, actorData.blockedUsers, recipientUid, recipientData.blockedUsers)) return;
    const notification = buildFollowNotification({
      follow,
      followId: event.params.followId,
      business,
      actorUid,
      recipientUid,
      actorProfile: actorProfileSnap.exists ? actorProfileSnap.data() : null,
      createdAt: FieldValue.serverTimestamp()
    });
    if (!notification) return;

    const notificationRef = db.doc("notifications/follow_" + event.params.followId);
    try {
      await notificationRef.create(notification);
    } catch (error) {
      // Firestore create is idempotent across retried trigger deliveries.
      if (error?.code === 6 || error?.code === "already-exists") return;
      throw error;
    }
  }
);



// Create recipient-scoped post-like notifications only for newly added likes.
export const createPostLikeNotifications = onDocumentUpdated(
  { document: "posts/{postId}", region: "us-central1", retry: true },
  async event => {
    const before = event.data?.before?.data();
    const after = event.data?.after?.data();
    if (!before || !after || !Array.isArray(after.likes)) return;
    const added = newlyAddedLikeActors(before.likes, after.likes);
    if (!added.length) return;
    const postId = event.params.postId;
    let business = null;
    let targetType = after.authorType === "business" ? "business" : "post";
    if (targetType === "business") {
      if (typeof after.businessId !== "string" || !after.businessId) return;
      const businessSnap = await db.doc("businesses/" + after.businessId).get();
      if (!businessSnap.exists || businessSnap.get("status") !== "approved") return;
      business = businessSnap.data();
    }
    const target = resolvePostNotificationRecipient(after, business);
    if (!target) return;
    const recipientUid = target.recipientUid;
    await Promise.all(added.filter(uid => uid !== recipientUid).map(async actorUid => {
      const [actorSnap, recipientSnap, actorControl, recipientControl, actorProfile] = await Promise.all([
        db.doc("users/" + actorUid).get(), db.doc("users/" + recipientUid).get(),
        db.doc("accountControls/" + actorUid).get(), db.doc("accountControls/" + recipientUid).get(),
        db.doc("publicProfiles/" + actorUid).get()
      ]);
      if (!actorSnap.exists || !recipientSnap.exists ||
          !isActiveNotificationAccount(actorControl.exists, actorControl.exists ? actorControl.get("status") : undefined) ||
          !isActiveNotificationAccount(recipientControl.exists, recipientControl.exists ? recipientControl.get("status") : undefined)) return;
      if (isBlockedFollowPair(actorUid, actorSnap.get("blockedUsers"), recipientUid, recipientSnap.get("blockedUsers"))) return;
      const notificationRef = db.doc("notifications/like_" + postId + "_" + actorUid);
      try {
        const notification = buildPostActivityNotification({
          type: "like", recipientUid, actorUid, targetId: postId, targetType,
          businessId: target.businessId,
          actorName: actorProfile.exists ? actorProfile.get("displayName") : "",
          createdAt: FieldValue.serverTimestamp()
        });
        if (!notification) return;
        await notificationRef.create(notification);
      } catch (error) {
        if (error?.code === 6 || error?.code === "already-exists") return;
        throw error;
      }
    }));
  }
);

// Create recipient-scoped notifications when a new comment is added to a post.
export const createPostCommentNotification = onDocumentCreated(
  { document: "posts/{postId}/comments/{commentId}", region: "us-central1", retry: true },
  async event => {
    const comment = event.data?.data();
    if (!comment || typeof comment.authorId !== "string" || !comment.authorId) return;
    const postSnap = await db.doc("posts/" + event.params.postId).get();
    if (!postSnap.exists) return;
    const post = postSnap.data();
    let business = null;
    let targetType = post.authorType === "business" ? "business" : "post";
    if (targetType === "business") {
      if (typeof post.businessId !== "string" || !post.businessId) return;
      const businessSnap = await db.doc("businesses/" + post.businessId).get();
      if (!businessSnap.exists || businessSnap.get("status") !== "approved") return;
      business = businessSnap.data();
    }
    const target = resolvePostNotificationRecipient(post, business);
    if (!target) return;
    const recipientUid = target.recipientUid;
    const actorUid = comment.authorId;
    if (actorUid === recipientUid) return;
    const [actorSnap, recipientSnap, actorControl, recipientControl, actorProfile] = await Promise.all([
      db.doc("users/" + actorUid).get(), db.doc("users/" + recipientUid).get(),
      db.doc("accountControls/" + actorUid).get(), db.doc("accountControls/" + recipientUid).get(),
      db.doc("publicProfiles/" + actorUid).get()
    ]);
    if (!actorSnap.exists || !recipientSnap.exists ||
        !isActiveNotificationAccount(actorControl.exists, actorControl.exists ? actorControl.get("status") : undefined) ||
        !isActiveNotificationAccount(recipientControl.exists, recipientControl.exists ? recipientControl.get("status") : undefined)) return;
    if (isBlockedFollowPair(actorUid, actorSnap.get("blockedUsers"), recipientUid, recipientSnap.get("blockedUsers"))) return;
    const notificationRef = db.doc("notifications/comment_" + event.params.postId + "_" + event.params.commentId);
    try {
      const notification = buildPostActivityNotification({
        type: "comment", recipientUid, actorUid, targetId: event.params.postId, targetType,
        businessId: target.businessId,
        actorName: actorProfile.exists ? actorProfile.get("displayName") : "",
        commentText: comment.text,
        createdAt: FieldValue.serverTimestamp()
      });
      if (!notification) return;
      await notificationRef.create(notification);
    } catch (error) {
      if (error?.code === 6 || error?.code === "already-exists") return;
      throw error;
    }
  }
);

// Create private message notifications from trusted conversation message writes.
// Message text/media is deliberately excluded from the notification payload.
export const createPrivateMessageNotification = onDocumentCreated(
  { document: "conversations/{conversationId}/messages/{messageId}", region: "us-central1", retry: true },
  async event => {
    const message = event.data?.data();
    if (!message || message.callEvent === true || typeof message.senderId !== "string" || !message.senderId) return;
    const conversationSnap = await db.doc("conversations/" + event.params.conversationId).get();
    if (!conversationSnap.exists) return;
    const participants = conversationSnap.get("participants");
    if (!Array.isArray(participants) || participants.length !== 2 ||
        !participants.includes(message.senderId)) return;
    const recipientUid = participants.find(uid => uid !== message.senderId);
    if (typeof recipientUid !== "string" || !recipientUid) return;
    const [actorSnap, recipientSnap, actorControl, recipientControl, actorProfile] = await Promise.all([
      db.doc("users/" + message.senderId).get(), db.doc("users/" + recipientUid).get(),
      db.doc("accountControls/" + message.senderId).get(), db.doc("accountControls/" + recipientUid).get(),
      db.doc("publicProfiles/" + message.senderId).get()
    ]);
    if (!actorSnap.exists || !recipientSnap.exists ||
        !isActiveNotificationAccount(actorControl.exists, actorControl.exists ? actorControl.get("status") : undefined) ||
        !isActiveNotificationAccount(recipientControl.exists, recipientControl.exists ? recipientControl.get("status") : undefined) ||
        isBlockedFollowPair(message.senderId, actorSnap.get("blockedUsers"), recipientUid, recipientSnap.get("blockedUsers"))) return;
    const notification = buildMessageNotification({
      actorUid: message.senderId, recipientUid, conversationId: event.params.conversationId,
      actorName: actorProfile.exists ? actorProfile.get("displayName") : message.senderName,
      createdAt: FieldValue.serverTimestamp()
    });
    if (!notification) return;
    try {
      await db.doc("notifications/message_" + event.params.conversationId + "_" + event.params.messageId).create(notification);
    } catch (error) {
      if (error?.code === 6 || error?.code === "already-exists") return;
      throw error;
    }
  }
);

// Call notifications are emitted only for incoming ringing calls and terminal outcomes
// that occur before acceptance. No signaling payload, SDP, ICE, or message body is copied.
export const createPrivateCallNotifications = onDocumentWritten(
  { document: "calls/{callId}", region: "us-central1", retry: true },
  async event => {
    const before = event.data?.before?.exists ? event.data.before.data() : null;
    const after = event.data?.after?.exists ? event.data.after.data() : null;
    if (!after || !Array.isArray(after.participants) || after.participants.length !== 2 ||
        typeof after.callerId !== "string" || typeof after.calleeId !== "string" ||
        after.callerId === after.calleeId || !after.participants.includes(after.callerId) ||
        !after.participants.includes(after.calleeId) || typeof after.conversationId !== "string") return;

    let type, actorUid, recipientUid, actorName;
    if (!before && after.status === "ringing") {
      type = "call"; actorUid = after.callerId; recipientUid = after.calleeId; actorName = after.callerName;
    } else if (before?.status === "ringing" && after.status === "rejected") {
      type = "call_declined"; actorUid = after.calleeId; recipientUid = after.callerId; actorName = after.calleeName;
    } else if (before?.status === "ringing" && after.status === "ended") {
      type = "missed_call"; actorUid = after.callerId; recipientUid = after.calleeId; actorName = after.callerName;
    } else {
      return;
    }

    const [actorSnap, recipientSnap, actorControl, recipientControl] = await Promise.all([
      db.doc("users/" + actorUid).get(), db.doc("users/" + recipientUid).get(),
      db.doc("accountControls/" + actorUid).get(), db.doc("accountControls/" + recipientUid).get()
    ]);
    if (!actorSnap.exists || !recipientSnap.exists ||
        !isActiveNotificationAccount(actorControl.exists, actorControl.exists ? actorControl.get("status") : undefined) ||
        !isActiveNotificationAccount(recipientControl.exists, recipientControl.exists ? recipientControl.get("status") : undefined) ||
        isBlockedFollowPair(actorUid, actorSnap.get("blockedUsers"), recipientUid, recipientSnap.get("blockedUsers"))) return;
    const notification = buildCallNotification({
      type, actorUid, recipientUid, callId: event.params.callId,
      conversationId: after.conversationId, actorName,
      callType: after.callType, createdAt: FieldValue.serverTimestamp()
    });
    if (!notification) return;
    try {
      await db.doc("notifications/call_" + event.params.callId + "_" + type).create(notification);
    } catch (error) {
      if (error?.code === 6 || error?.code === "already-exists") return;
      throw error;
    }
  }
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


// Friend lifecycle callables keep authorization and error mapping independently testable.
export const acceptFriendRequestCallable = onCall(
  { region: "us-central1", timeoutSeconds: 60, memory: "256MiB" },
  createAcceptFriendRequestHandler({ firestore: db, realtime, FieldValue, HttpsError })
);

export const unfriendCallable = onCall(
  { region: "us-central1", timeoutSeconds: 60, memory: "256MiB" },
  createUnfriendHandler({ firestore: db, realtime, HttpsError })
);


// Trusted, paginated member discovery. Block filtering is performed with Admin SDK reads,
// never by trusting client-side filtering or broad client Firestore queries.
export const getDiscoverableMembers = onCall(
  { region: "us-central1", timeoutSeconds: 60, memory: "256MiB" },
  createGetDiscoverableMembersHandler({ firestore: db, HttpsError })
);


// Public support reports are validated, rate-limited and written only by this trusted callable.
export const submitSupportReport = onCall(
  { region: "us-central1", timeoutSeconds: 30, memory: "256MiB" },
  createSubmitSupportReportHandler({ firestore: db, FieldValue, HttpsError })
);


// Admin moderation and its immutable audit record are committed atomically by the trusted backend.
export const administerModeration = onCall(
  { region: "us-central1", timeoutSeconds: 30, memory: "256MiB" },
  createAdminModerationHandler({ firestore: db, FieldValue, HttpsError })
);


// Create business conversations from trusted private records; never trust owner IDs or names from clients.
export const startBusinessConversation = onCall(
  { region: "us-central1", timeoutSeconds: 30, memory: "256MiB" },
  async request => {
    const customerId = request.auth?.uid;
    if (!customerId) throw new HttpsError("unauthenticated", "Sign in to message this business.");
    const businessId = request.data?.businessId;
    if (typeof businessId !== "string" || !businessId.trim() || businessId.length > 128 || businessId.includes("/")) {
      throw new HttpsError("invalid-argument", "A valid business ID is required.");
    }
    const businessRef = db.doc("businesses/" + businessId);
    const customerRef = db.doc("users/" + customerId);
    const customerControlRef = db.doc("accountControls/" + customerId);
    const conversationId = businessId + "_" + customerId;
    const conversationRef = db.doc("conversations/" + conversationId);

    return db.runTransaction(async transaction => {
      const [businessSnap, customerSnap, customerControlSnap, conversationSnap] = await Promise.all([
        transaction.get(businessRef), transaction.get(customerRef),
        transaction.get(customerControlRef), transaction.get(conversationRef)
      ]);
      if (!businessSnap.exists || businessSnap.get("status") !== "approved" ||
          businessSnap.get("suspendedAt") || businessSnap.get("deletedAt")) {
        throw new HttpsError("failed-precondition", "This business is not available for messaging.");
      }
      if (!customerSnap.exists || !isAccountActive(customerControlSnap.exists, customerControlSnap.get("status"))) {
        throw new HttpsError("permission-denied", "Your account cannot start this conversation.");
      }
      const business = businessSnap.data() || {};
      const ownerId = business.ownerId;
      if (typeof ownerId !== "string" || !ownerId || ownerId === customerId) {
        throw new HttpsError("failed-precondition", "This business does not have an available owner account.");
      }
      const ownerRef = db.doc("users/" + ownerId);
      const ownerControlRef = db.doc("accountControls/" + ownerId);
      const [ownerSnap, ownerControlSnap] = await Promise.all([
        transaction.get(ownerRef), transaction.get(ownerControlRef)
      ]);
      if (!ownerSnap.exists || !isAccountActive(ownerControlSnap.exists, ownerControlSnap.get("status"))) {
        throw new HttpsError("failed-precondition", "The business owner account is unavailable.");
      }
      const customer = customerSnap.data() || {};
      const owner = ownerSnap.data() || {};
      if ((Array.isArray(customer.blockedUsers) && customer.blockedUsers.includes(ownerId)) ||
          (Array.isArray(owner.blockedUsers) && owner.blockedUsers.includes(customerId))) {
        throw new HttpsError("permission-denied", "Messaging is unavailable between these accounts.");
      }
      if (conversationSnap.exists) {
        const existing = conversationSnap.data() || {};
        if (!Array.isArray(existing.participants) || existing.participants.length !== 2 ||
            !existing.participants.includes(customerId) || !existing.participants.includes(ownerId) ||
            existing.businessId !== businessId) {
          throw new HttpsError("permission-denied", "An existing conversation has invalid participants.");
        }
        return { conversationId, reused: true };
      }
      const now = FieldValue.serverTimestamp();
      transaction.create(conversationRef, {
        conversationType: "business", businessId,
        businessName: String(business.businessName || "Business").slice(0, 120),
        customerId, customerName: String(customer.displayName || customer.fullName || "Customer").slice(0, 100),
        ownerId, ownerName: String(owner.displayName || owner.fullName || "Business owner").slice(0, 100),
        participants: [customerId, ownerId], lastMessage: "", createdAt: now, lastMessageAt: now
      });
      return { conversationId, reused: false };
    });
  }
);


// Owner verification submissions are validated and persisted by trusted backend code only.
export const submitBusinessVerificationApplication = onCall(
  { region: "us-central1", timeoutSeconds: 30, memory: "256MiB" },
  createSubmitBusinessVerificationHandler({ firestore: db, FieldValue, HttpsError })
);


// Admin-only business verification decisions are audited atomically; approval alone never issues a badge.
export const reviewBusinessVerificationApplication = onCall(
  { region: "us-central1", timeoutSeconds: 30, memory: "256MiB" },
  createReviewBusinessVerificationHandler({ firestore: db, FieldValue, HttpsError })
);


// Owners obtain a short-lived, one-time slot before uploading private verification evidence.
export const createBusinessVerificationEvidenceUploadSlot = onCall(
  { region: "us-central1", timeoutSeconds: 30, memory: "256MiB" },
  createBusinessVerificationUploadSlotHandler({ firestore: db, Timestamp, HttpsError })
);

// Only the designated Admin can obtain a 60-second, read-only link to finalized evidence.
export const getBusinessVerificationEvidenceUrl = onCall(
  { region: "us-central1", timeoutSeconds: 30, memory: "256MiB" },
  createGetBusinessVerificationEvidenceUrlHandler({ firestore: db, storage: getStorage(), HttpsError })
);


// Verify uploaded evidence bytes and atomically activate the immutable version.
// The upload remains private; only an opaque object key and checksum are stored in Firestore.
export const finalizeBusinessVerificationEvidence = onObjectFinalized(
  { region: "us-central1", retry: true },
  async event => {
    const object = event.data;
    const objectKey = object.name || "";
    const parts = objectKey.split("/");
    if (parts.length !== 5 || parts[0] !== "business-verification") return;
    const [, businessId, ownerUid, evidenceType, slotId] = parts;
    const slotRef = db.doc("businessVerificationUploadSlots/" + slotId);
    const appRef = db.doc("businessVerificationApplications/" + businessId);
    const businessRef = db.doc("businesses/" + businessId);
    const stateRef = appRef.collection("evidenceState").doc(evidenceType);
    const bucket = getStorage().bucket(object.bucket);
    const file = bucket.file(objectKey);
    const contentType = object.contentType || "";
    const preflightSizeBytes = Number(object.size || 0);

    // Reject unauthorized, stale, or mismatched objects before downloading their bytes.
    // The transaction below repeats these checks after hashing to protect against races.
    const [preflightSlot, preflightApp, preflightState, preflightBusiness] = await Promise.all([
      slotRef.get(), appRef.get(), stateRef.get(), businessRef.get()
    ]);
    // Storage events are at-least-once. Check finalized state before the
    // preflight rejection path, otherwise a harmless retry could delete the
    // exact evidence object already referenced by the application.
    if (preflightSlot.exists &&
        preflightSlot.get("status") === "finalized" &&
        preflightSlot.get("objectKey") === objectKey) {
      return;
    }

    const preflightTimeMs = Date.parse(event.time || new Date().toISOString());
    const preflightExpiryMs = preflightSlot.get("expiresAt")?.toMillis?.();
    const preflightValid =
      preflightSlot.exists && preflightApp.exists && preflightBusiness.exists &&
      preflightSlot.get("status") === "authorized" &&
      preflightSlot.get("objectKey") === objectKey &&
      preflightSlot.get("businessId") === businessId &&
      preflightSlot.get("ownerUid") === ownerUid &&
      preflightSlot.get("evidenceType") === evidenceType &&
      preflightState.exists && preflightState.get("slotId") === slotId &&
      preflightApp.get("ownerId") === ownerUid &&
      ["pending", "more_info"].includes(preflightApp.get("status")) &&
      preflightBusiness.get("ownerId") === ownerUid &&
      preflightBusiness.get("status") === "approved" &&
      !preflightBusiness.get("deletedAt") && !preflightBusiness.get("suspendedAt") &&
      Number.isSafeInteger(preflightSizeBytes) && preflightSizeBytes > 0 && preflightSizeBytes <= 10 * 1024 * 1024 &&
      preflightSlot.get("expectedSizeBytes") === preflightSizeBytes &&
      preflightSlot.get("contentType") === contentType &&
      Number.isFinite(preflightExpiryMs) && preflightExpiryMs > preflightTimeMs;
    if (!preflightValid) {
      await file.delete({ ignoreNotFound: true });
      return;
    }

    const [bytes] = await file.download();
    const signatureValid =
      (contentType === "application/pdf" && bytes.subarray(0, 5).toString("ascii") === "%PDF-") ||
      (contentType === "image/jpeg" && bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) ||
      (contentType === "image/png" && bytes.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10])));
    const sizeBytes = Number(object.size || bytes.length);
    const sha256 = createHash("sha256").update(bytes).digest("hex");

    if (!signatureValid || sizeBytes < 1 || sizeBytes > 10 * 1024 * 1024) {
      await db.runTransaction(async tx => {
        const [slotSnap, stateSnap] = await Promise.all([tx.get(slotRef), tx.get(stateRef)]);
        if (!slotSnap.exists || slotSnap.get("objectKey") !== objectKey) return;
        tx.update(slotRef, { status: "rejected", rejectionReason: "invalid_file_signature_or_size", finalizedAt: FieldValue.serverTimestamp() });
        if (stateSnap.exists && stateSnap.get("slotId") === slotId) {
          const previousObjectKey = slotSnap.get("previousObjectKey");
          tx.set(stateRef, previousObjectKey
            ? { status: "active", objectKey: previousObjectKey, updatedAt: FieldValue.serverTimestamp() }
            : { status: "failed", slotId: null, updatedAt: FieldValue.serverTimestamp() });
        }
      });
      await file.delete({ ignoreNotFound: true });
      return;
    }

    let rejectObject = false;
    let alreadyFinalized = false;
    await db.runTransaction(async tx => {
      // Firestore may retry this callback; reset per-attempt outcome flags.
      rejectObject = false;
      alreadyFinalized = false;
      const [slotSnap, appSnap, stateSnap, businessSnap] = await Promise.all([
        tx.get(slotRef), tx.get(appRef), tx.get(stateRef), tx.get(businessRef)
      ]);

      // Cloud Storage finalization events are delivered at least once. A retry
      // for the same already-finalized object must be a no-op, not a rejection
      // that deletes the evidence file currently referenced by the application.
      if (slotSnap.exists &&
          slotSnap.get("status") === "finalized" &&
          slotSnap.get("objectKey") === objectKey) {
        alreadyFinalized = true;
        return;
      }

      if (!slotSnap.exists || !appSnap.exists || !businessSnap.exists ||
          slotSnap.get("status") !== "authorized" ||
          slotSnap.get("objectKey") !== objectKey || slotSnap.get("businessId") !== businessId ||
          slotSnap.get("ownerUid") !== ownerUid || slotSnap.get("evidenceType") !== evidenceType ||
          stateSnap.get("slotId") !== slotId || appSnap.get("ownerId") !== ownerUid ||
          appSnap.get("status") !== "pending" && appSnap.get("status") !== "more_info" ||
          businessSnap.get("ownerId") !== ownerUid || businessSnap.get("status") !== "approved" ||
          businessSnap.get("deletedAt") || businessSnap.get("suspendedAt")) {
        rejectObject = true;
        return;
      }
      const slot = slotSnap.data();
      const finalizedAtMs = Date.parse(event.time || new Date().toISOString());
      const expiredAtUpload = slot.expiresAt?.toMillis?.() <= finalizedAtMs;
      if (expiredAtUpload || slot.expectedSizeBytes !== sizeBytes || slot.contentType !== contentType) {
        rejectObject = true;
        tx.update(slotRef, { status: "rejected", rejectionReason: expiredAtUpload ? "upload_slot_expired" : "metadata_mismatch", finalizedAt: FieldValue.serverTimestamp() });
        const previousObjectKey = slot.previousObjectKey;
        tx.set(stateRef, previousObjectKey
          ? { status: "active", objectKey: previousObjectKey, updatedAt: FieldValue.serverTimestamp() }
          : { status: "failed", slotId: null, updatedAt: FieldValue.serverTimestamp() });
        return;
      }
      const evidence = { objectKey, contentType, sizeBytes, sha256, slotId, uploadedAt: FieldValue.serverTimestamp() };
      tx.update(slotRef, { status: "finalized", sha256, finalizedAt: FieldValue.serverTimestamp() });
      tx.set(stateRef, { status: "active", objectKey, slotId, contentType, sizeBytes, sha256, updatedAt: FieldValue.serverTimestamp() });
      tx.update(appRef, { ["evidenceFiles." + evidenceType]: evidence, updatedAt: FieldValue.serverTimestamp() });
      tx.create(db.collection("businessVerificationEvents").doc(), {
        eventType: "evidence_uploaded", businessId, ownerId: ownerUid, evidenceType, slotId, sha256,
        createdAt: FieldValue.serverTimestamp()
      });
      tx.set(appRef.collection("evidenceHistory").doc(slotId), evidence);
    });
    if (rejectObject && !alreadyFinalized) await file.delete({ ignoreNotFound: true });
  }
);
