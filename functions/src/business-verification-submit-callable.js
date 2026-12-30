import { validateVerificationApplicationDraft } from "./business-verification-application.js";

const ADMIN_UID = "XWHEYBX7B0TMLIAC2UPhghngLZH3";
const clean = value => typeof value === "string" ? value.trim() : "";

export function createSubmitBusinessVerificationHandler({ firestore, FieldValue, HttpsError }) {
  return async request => {
    const uid = request.auth?.uid;
    if (!uid) throw new HttpsError("unauthenticated", "Sign in to submit business verification.");
    const data = request.data;
    if (!data || typeof data !== "object" || Array.isArray(data) ||
        Object.keys(data).some(key => !["businessId", "application"].includes(key))) {
      throw new HttpsError("invalid-argument", "The verification submission is invalid.");
    }
    const businessId = clean(data.businessId);
    if (!businessId || businessId.length > 180 || businessId.includes("/")) {
      throw new HttpsError("invalid-argument", "A valid business ID is required.");
    }
    const validation = validateVerificationApplicationDraft(data.application);
    if (!validation.valid) {
      throw new HttpsError("invalid-argument", "Please correct the business verification details.", { errors: validation.errors });
    }

    const businessRef = firestore.collection("businesses").doc(businessId);
    const applicationRef = firestore.collection("businessVerificationApplications").doc(businessId);
    const activityRef = firestore.collection("adminActivity").doc();
    const now = FieldValue.serverTimestamp();

    try {
      await firestore.runTransaction(async tx => {
        const [businessSnap, applicationSnap] = await Promise.all([
          tx.get(businessRef), tx.get(applicationRef)
        ]);
        if (!businessSnap.exists || businessSnap.get("ownerId") !== uid) {
          throw new HttpsError("permission-denied", "You can only submit verification for a business you own.");
        }
        if (businessSnap.get("status") !== "approved") {
          throw new HttpsError("failed-precondition", "Your business listing must be approved before verification can be requested.");
        }
        if (businessSnap.get("deletedAt") || businessSnap.get("suspendedAt")) {
          throw new HttpsError("failed-precondition", "This business is not eligible to request verification.");
        }
        if (applicationSnap.exists && !["more_info", "rejected"].includes(applicationSnap.get("status"))) {
          throw new HttpsError("already-exists", "A verification application is already awaiting review or has been approved.");
        }
        const previousSubmissionCount = applicationSnap.exists && Number.isSafeInteger(applicationSnap.get("submissionCount"))
          ? applicationSnap.get("submissionCount") : 0;
        tx.set(applicationRef, {
          businessId, ownerId: uid, application: validation.normalized,
          status: "pending", submissionCount: previousSubmissionCount + 1,
          submittedAt: now, updatedAt: now
        });
        tx.create(activityRef, {
          action: "business-verification-submitted",
          details: businessId + " · application submitted",
          adminUid: uid,
          adminEmail: clean(request.auth.token?.email) || "Business owner",
          createdAt: now
        });
      });
      return { success: true, businessId, status: "pending" };
    } catch (error) {
      if (error instanceof HttpsError) throw error;
      throw new HttpsError("internal", "Unable to submit the verification application. Please try again.");
    }
  };
}
