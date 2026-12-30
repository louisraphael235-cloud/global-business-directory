const ADMIN_UID = "XWHEYBX7B0TMLIAC2UPhghngLZH3";
const DECISIONS = new Set(["approved", "rejected", "more_info"]);
const clean = value => typeof value === "string" ? value.trim() : "";

export function createReviewBusinessVerificationHandler({ firestore, FieldValue, HttpsError }) {
  return async request => {
    if (request.auth?.uid !== ADMIN_UID) {
      throw new HttpsError("permission-denied", "Administrator access is required.");
    }
    const data = request.data;
    if (!data || typeof data !== "object" || Array.isArray(data) ||
        Object.keys(data).some(key => !["businessId", "decision", "adminNote"].includes(key))) {
      throw new HttpsError("invalid-argument", "The verification review request is invalid.");
    }
    const businessId = clean(data.businessId);
    const decision = clean(data.decision);
    const adminNote = clean(data.adminNote);
    if (!businessId || businessId.length > 180 || businessId.includes("/") ||
        !DECISIONS.has(decision) || adminNote.length > 1000 ||
        (decision !== "approved" && !adminNote)) {
      throw new HttpsError("invalid-argument", "Provide a valid decision and a note for requests for more information or rejections.");
    }

    const applicationRef = firestore.collection("businessVerificationApplications").doc(businessId);
    const eventRef = firestore.collection("businessVerificationEvents").doc();
    const activityRef = firestore.collection("adminActivity").doc();
    const notificationRef = firestore.collection("notifications").doc();
    const now = FieldValue.serverTimestamp();

    try {
      await firestore.runTransaction(async tx => {
        const applicationSnap = await tx.get(applicationRef);
        if (!applicationSnap.exists) {
          throw new HttpsError("not-found", "The verification application could not be found.");
        }
        const application = applicationSnap.data();
        if (!["pending", "more_info"].includes(application.status)) {
          throw new HttpsError("failed-precondition", "This application is not awaiting an Admin decision.");
        }
        if (typeof application.ownerId !== "string" || !application.ownerId ||
            application.businessId !== businessId) {
          throw new HttpsError("failed-precondition", "The application record is incomplete or inconsistent.");
        }

        tx.update(applicationRef, {
          status: decision,
          adminNote,
          reviewedBy: request.auth.uid,
          reviewedAt: now,
          updatedAt: now
        });
        tx.create(eventRef, {
          eventType: "application_" + decision,
          businessId,
          ownerId: application.ownerId,
          adminUid: request.auth.uid,
          adminNote,
          createdAt: now
        });
        tx.create(activityRef, {
          action: "business-verification-" + decision,
          details: businessId + " · " + decision,
          adminUid: request.auth.uid,
          adminEmail: clean(request.auth.token?.email) || "Administrator",
          createdAt: now
        });
        const notificationNote = adminNote || (decision === "approved"
          ? "Your application passed GBD initial review. Payment and final badge activation are separate steps."
          : "Please check your verification application for the latest review update.");
        tx.create(notificationRef, {
          recipientUid: application.ownerId,
          type: "business_verification",
          status: decision,
          targetType: "business",
          targetId: businessId,
          businessId,
          actorName: "GBD Verification Team",
          adminNote: notificationNote,
          createdAt: now
        });
      });
      // Approval is only the review gate. It deliberately does not issue a badge:
      // payment/provider confirmation and final eligibility checks are not implemented.
      return { success: true, businessId, status: decision, badgeIssued: false };
    } catch (error) {
      if (error instanceof HttpsError) throw error;
      throw new HttpsError("internal", "Unable to save the verification decision. Please try again.");
    }
  };
}
