const ADMIN_UID = "XWHEYBX7B0TMLIAC2UPhghngLZH3";
const REPORT_STATUSES = new Set(["New", "Reviewing", "Resolved"]);
const ACTIONS = new Set(["business-status", "review-status", "support-report-update", "community-report-update", "messaging-report-update", "block-deletion-account"]);

function clean(value) { return typeof value === "string" ? value.trim() : ""; }

export function createAdminModerationHandler({ firestore, FieldValue, HttpsError }) {
  return async request => {
    if (request.auth?.uid !== ADMIN_UID) {
      throw new HttpsError("permission-denied", "Administrator access is required.");
    }
    const data = request.data || {};
    const action = clean(data.action);
    const targetId = clean(data.targetId);
    if (!ACTIONS.has(action) || !targetId || targetId.length > 180) {
      throw new HttpsError("invalid-argument", "The moderation request is invalid.");
    }

    const businessRef = firestore.collection("businesses").doc(targetId);
    const reviewRef = firestore.collection("reviews").doc(targetId);
    const reportRef = firestore.collection("supportReports").doc(targetId);
    const communityReportRef = firestore.collection("communityReports").doc(targetId);
    const messagingReportRef = firestore.collection("reports").doc(targetId);
    const activityRef = firestore.collection("adminActivity").doc();
    const now = FieldValue.serverTimestamp();

    await firestore.runTransaction(async tx => {
      let details = "";
      if (action === "business-status") {
        const status = clean(data.status);
        if (!["approved", "rejected"].includes(status)) throw new HttpsError("invalid-argument", "Invalid business decision.");
        const snap = await tx.get(businessRef);
        if (!snap.exists || snap.get("status") !== "pending") throw new HttpsError("failed-precondition", "This business is no longer pending review.");
        tx.update(businessRef, { status, updatedAt: now });
        details = targetId + " · " + status;
      } else if (action === "review-status") {
        const status = clean(data.status);
        if (!["approved", "rejected"].includes(status)) throw new HttpsError("invalid-argument", "Invalid review decision.");
        const snap = await tx.get(reviewRef);
        if (!snap.exists || snap.get("status") !== "pending") throw new HttpsError("failed-precondition", "This review is no longer pending review.");
        tx.update(reviewRef, { status });
        details = targetId + " · " + status;
      } else if (action === "support-report-update") {
        const status = clean(data.status);
        const adminNote = typeof data.adminNote === "string" ? data.adminNote.trim() : "";
        if (!REPORT_STATUSES.has(status) || adminNote.length > 1000) throw new HttpsError("invalid-argument", "Invalid support-report update.");
        const snap = await tx.get(reportRef);
        if (!snap.exists) throw new HttpsError("not-found", "Support report not found.");
        tx.update(reportRef, { status, adminNote, updatedAt: now });
        details = targetId + " · " + status;
      } else if (action === "community-report-update") {
        const status = clean(data.status);
        if (!["pending", "reviewing", "resolved", "dismissed"].includes(status)) throw new HttpsError("invalid-argument", "Invalid Community report status.");
        const snap = await tx.get(communityReportRef);
        if (!snap.exists) throw new HttpsError("not-found", "Community report not found.");
        tx.update(communityReportRef, { status, reviewedAt: now, reviewedBy: request.auth.uid });
        details = targetId + " · " + status;
      } else if (action === "messaging-report-update") {
        const status = clean(data.status);
        const adminNote = typeof data.adminNote === "string" ? data.adminNote.trim() : "";
        if (!["new", "reviewing", "resolved", "dismissed"].includes(status) || adminNote.length > 1000) throw new HttpsError("invalid-argument", "Invalid messaging report update.");
        const snap = await tx.get(messagingReportRef);
        if (!snap.exists) throw new HttpsError("not-found", "Messaging report not found.");
        tx.update(messagingReportRef, { status, adminNote, updatedAt: now });
        details = targetId + " · " + status;
      } else if (action === "block-deletion-account") {
        const targetUid = clean(data.targetUid);
        if (!targetUid || targetUid === ADMIN_UID || targetUid.length > 128) throw new HttpsError("invalid-argument", "Invalid account identifier.");
        const note = "Website access blocked by administrator pending final account closure. Shared content is preserved; Firebase sign-in account has not been deleted.";
        const snap = await tx.get(reportRef);
        if (!snap.exists || snap.get("subject") !== "Account deletion request" || snap.get("reporterUid") !== targetUid) {
          throw new HttpsError("failed-precondition", "The account-deletion report does not match this member.");
        }
        const accountRef = firestore.collection("accountControls").doc(targetUid);
        tx.set(accountRef, {
          uid: targetUid, status: "disabled", reason: "Account closure requested by member",
          disabledAt: now, disabledBy: request.auth.uid, updatedAt: now
        }, { merge: true });
        tx.update(reportRef, { status: "Reviewing", adminNote: note, updatedAt: now });
        details = targetUid + " · support report " + targetId;
      }
      tx.create(activityRef, {
        action: action, details, adminUid: request.auth.uid,
        adminEmail: clean(request.auth.token?.email) || "Administrator",
        createdAt: now
      });
    });
    return { success: true };
  };
}
