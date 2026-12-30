const ADMIN_UID = "XWHEYBX7B0TMLIAC2UPhghngLZH3";
const REPORT_STATUSES = new Set(["New", "Reviewing", "Resolved"]);
const ACTIONS = new Set(["business-status", "review-status", "support-report-update", "community-report-update", "messaging-report-update", "block-deletion-account", "community-post-delete", "account-access", "category-create", "category-update", "category-delete", "announcement-create", "announcement-update", "announcement-delete"]);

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
    const postRef = firestore.collection("communityPosts").doc(targetId);
    const accountRef = firestore.collection("accountControls").doc(targetId);
    const categoryRef = firestore.collection("directoryCategories").doc(targetId);
    const announcementRef = firestore.collection("siteAnnouncements").doc(targetId);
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
      } else if (action === "community-post-delete") {
        const snap = await tx.get(postRef);
        if (!snap.exists) throw new HttpsError("not-found", "Community post not found.");
        tx.delete(postRef);
        details = targetId + " · community post removed";
      } else if (action === "account-access") {
        const status = clean(data.status);
        if (!["active", "disabled"].includes(status) || targetId === ADMIN_UID) throw new HttpsError("invalid-argument", "Invalid account access change.");
        tx.set(accountRef, { uid: targetId, status, reason: status === "disabled" ? "Disabled by administrator" : "", disabledAt: status === "disabled" ? now : null, disabledBy: request.auth.uid, updatedAt: now }, { merge: true });
        details = targetId + " · access " + status;
      } else if (action === "category-create") {
        const name = clean(data.name), description = clean(data.description);
        if (!name || name.length > 60 || description.length > 180) throw new HttpsError("invalid-argument", "Invalid category details.");
        const snap = await tx.get(categoryRef);
        if (snap.exists) throw new HttpsError("already-exists", "Category already exists.");
        tx.create(categoryRef, { name, description, createdAt: now, updatedAt: now });
        details = targetId + " · category created";
      } else if (action === "category-update") {
        const name = clean(data.name), description = clean(data.description);
        if (!name || name.length > 60 || description.length > 180) throw new HttpsError("invalid-argument", "Invalid category details.");
        const snap = await tx.get(categoryRef);
        if (!snap.exists) throw new HttpsError("not-found", "Category not found.");
        tx.update(categoryRef, { name, description, updatedAt: now });
        details = targetId + " · category updated";
      } else if (action === "category-delete") {
        const snap = await tx.get(categoryRef);
        if (!snap.exists) throw new HttpsError("not-found", "Category not found.");
        tx.delete(categoryRef);
        details = targetId + " · category deleted";
      } else if (action === "announcement-create") {
        const title = clean(data.title), message = clean(data.message), status = clean(data.status);
        if (!title || title.length > 100 || !message || message.length > 1500 || !["draft", "published"].includes(status)) throw new HttpsError("invalid-argument", "Invalid announcement.");
        const snap = await tx.get(announcementRef);
        if (snap.exists) throw new HttpsError("already-exists", "Announcement already exists.");
        tx.create(announcementRef, { title, message, status, createdAt: now, updatedAt: now, createdBy: clean(request.auth.token?.email) });
        details = targetId + " · announcement created (" + status + ")";
      } else if (action === "announcement-update") {
        const update = { updatedAt: now };
        if (data.status !== undefined) {
          const status = clean(data.status);
          if (!["draft", "published"].includes(status)) throw new HttpsError("invalid-argument", "Invalid announcement status.");
          update.status = status;
        }
        if (data.title !== undefined) {
          const title = clean(data.title);
          if (!title || title.length > 100) throw new HttpsError("invalid-argument", "Invalid announcement title.");
          update.title = title;
        }
        if (data.message !== undefined) {
          const message = clean(data.message);
          if (!message || message.length > 1500) throw new HttpsError("invalid-argument", "Invalid announcement message.");
          update.message = message;
        }
        const snap = await tx.get(announcementRef);
        if (!snap.exists) throw new HttpsError("not-found", "Announcement not found.");
        tx.update(announcementRef, update);
        details = targetId + " · announcement updated";
      } else if (action === "announcement-delete") {
        const snap = await tx.get(announcementRef);
        if (!snap.exists) throw new HttpsError("not-found", "Announcement not found.");
        tx.delete(announcementRef);
        details = targetId + " · announcement deleted";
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
