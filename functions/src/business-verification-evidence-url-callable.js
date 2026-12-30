const ADMIN_UID = "XWHEYBX7B0TMLIAC2UPhghngLZH3";
const EVIDENCE_TYPES = new Set([
  "business_registration", "business_address",
  "representative_authorization", "business_identity"
]);

export function createGetBusinessVerificationEvidenceUrlHandler({ firestore, storage, HttpsError, now = () => Date.now() }) {
  return async request => {
    if (request.auth?.uid !== ADMIN_UID) {
      throw new HttpsError("permission-denied", "Administrator access is required.");
    }
    const data = request.data;
    if (!data || typeof data !== "object" || Array.isArray(data) ||
        Object.keys(data).some(key => !["businessId", "evidenceType"].includes(key))) {
      throw new HttpsError("invalid-argument", "The evidence request is invalid.");
    }
    const businessId = typeof data.businessId === "string" ? data.businessId.trim() : "";
    const evidenceType = typeof data.evidenceType === "string" ? data.evidenceType.trim() : "";
    if (!businessId || businessId.length > 180 || businessId.includes("/") || !EVIDENCE_TYPES.has(evidenceType)) {
      throw new HttpsError("invalid-argument", "A valid business and evidence type are required.");
    }

    const appRef = firestore.collection("businessVerificationApplications").doc(businessId);
    const appSnap = await appRef.get();
    if (!appSnap.exists || appSnap.get("businessId") !== businessId ||
        !["pending", "more_info", "approved", "rejected"].includes(appSnap.get("status"))) {
      throw new HttpsError("not-found", "The verification evidence could not be found.");
    }
    const evidence = appSnap.get("evidenceFiles")?.[evidenceType];
    const objectKey = evidence?.objectKey;
    const slotId = evidence?.slotId;
    const expectedPrefix = "business-verification/" + businessId + "/" + appSnap.get("ownerId") + "/" + evidenceType + "/";
    if (typeof objectKey !== "string" || !objectKey.startsWith(expectedPrefix) ||
        objectKey.split("/").length !== 5 || typeof slotId !== "string" ||
        objectKey !== expectedPrefix + slotId) {
      throw new HttpsError("not-found", "No finalized evidence is available for this category.");
    }
    const slotSnap = await firestore.collection("businessVerificationUploadSlots").doc(slotId).get();
    if (!slotSnap.exists || slotSnap.get("status") !== "finalized" ||
        slotSnap.get("objectKey") !== objectKey || slotSnap.get("ownerUid") !== appSnap.get("ownerId") ||
        slotSnap.get("businessId") !== businessId || slotSnap.get("evidenceType") !== evidenceType) {
      throw new HttpsError("failed-precondition", "The evidence record is not finalized or no longer matches its upload authorization.");
    }

    try {
      const expiresAt = now() + 60 * 1000;
      const [url] = await storage.bucket().file(objectKey).getSignedUrl({
        version: "v4", action: "read", expires: expiresAt,
        responseDisposition: "attachment"
      });
      return { success: true, url, expiresAt };
    } catch {
      throw new HttpsError("internal", "Unable to create a temporary evidence access link.");
    }
  };
}
