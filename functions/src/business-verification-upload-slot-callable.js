import { randomUUID } from "node:crypto";
const TYPES = new Set(["business_registration","business_address","representative_authorization","business_identity"]);
const EXT = new Map([["application/pdf","pdf"],["image/jpeg","jpg"],["image/png","png"]]);
const MAX = 10 * 1024 * 1024;
const clean = v => typeof v === "string" ? v.trim() : "";

export function createBusinessVerificationUploadSlotHandler({firestore, Timestamp, HttpsError, makeId = randomUUID, now = () => Date.now()}) {
  return async request => {
    const uid = request.auth?.uid;
    if (!uid) throw new HttpsError("unauthenticated","Sign in to upload verification evidence.");
    const d = request.data;
    if (!d || typeof d !== "object" || Array.isArray(d) || Object.keys(d).some(k => !["businessId","evidenceType","contentType","sizeBytes"].includes(k)))
      throw new HttpsError("invalid-argument","The upload request is invalid.");
    const businessId = clean(d.businessId), evidenceType = clean(d.evidenceType), contentType = clean(d.contentType).toLowerCase();
    const extension = EXT.get(contentType);
    if (!businessId || businessId.length > 180 || businessId.includes("/") || !TYPES.has(evidenceType) || !extension ||
        !Number.isSafeInteger(d.sizeBytes) || d.sizeBytes < 1 || d.sizeBytes > MAX)
      throw new HttpsError("invalid-argument","Choose a supported PDF, JPEG or PNG file no larger than 10 MiB.");

    const appRef = firestore.collection("businessVerificationApplications").doc(businessId);
    const businessRef = firestore.collection("businesses").doc(businessId);
    const stateRef = appRef.collection("evidenceState").doc(evidenceType);
    const slotId = makeId(), slotRef = firestore.collection("businessVerificationUploadSlots").doc(slotId);
    const expiresAtMs = now() + 10 * 60 * 1000, expiresAt = Timestamp.fromMillis(expiresAtMs);
    const objectKey = `business-verification/${businessId}/${uid}/${evidenceType}/${slotId}`;

    try {
      await firestore.runTransaction(async tx => {
        const [app,business,state] = await Promise.all([tx.get(appRef),tx.get(businessRef),tx.get(stateRef)]);
        if (!app.exists || !business.exists || app.get("businessId") !== businessId || app.get("ownerId") !== uid || business.get("ownerId") !== uid)
          throw new HttpsError("permission-denied","You can only upload evidence for your own business application.");
        if (business.get("status") !== "approved" || business.get("deletedAt") || business.get("suspendedAt"))
          throw new HttpsError("failed-precondition","This business is not eligible to upload verification evidence.");
        const status = app.get("status");
        if (!["pending","more_info"].includes(status))
          throw new HttpsError("failed-precondition","Evidence can only be uploaded while the application is pending or awaiting more information.");
        if (state.exists) {
          const s = state.data();
          const reserved = s.status === "uploading" && s.expiresAt?.toMillis?.() > now();
          const resubmittedAfterDecision = status === "pending" && Number(app.get("submissionCount") || 0) > 1;\n          if (reserved || (s.status === "active" && status !== "more_info" && !resubmittedAfterDecision))
            throw new HttpsError("failed-precondition","This evidence category cannot be replaced unless GBD has requested more information.");
        }
        tx.create(slotRef,{slotId,businessId,ownerUid:uid,evidenceType,objectKey,contentType,expectedSizeBytes:d.sizeBytes,previousObjectKey:state.exists ? (state.get("objectKey") || state.get("previousObjectKey") || null) : null,status:"authorized",createdAt:Timestamp.fromMillis(now()),expiresAt});
        tx.set(stateRef,{status:"uploading",slotId,expiresAt,previousObjectKey:state.exists ? (state.get("objectKey") || state.get("previousObjectKey") || null) : null,updatedAt:Timestamp.fromMillis(now())});
      });
      return {success:true,slotId,objectKey,contentType,maxBytes:MAX,expiresAtMs};
    } catch (error) {
      if (error instanceof HttpsError) throw error;
      throw new HttpsError("internal","Unable to authorize this evidence upload. Please try again.");
    }
  };
}
