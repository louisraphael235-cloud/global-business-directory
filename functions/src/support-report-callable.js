import { createHash } from "node:crypto";

const CATEGORIES = new Set([
  "Fake or suspicious business", "Incorrect business information",
  "Account or sign-in problem", "Broken button or website error",
  "Inappropriate content", "Suggestion or feedback", "Other"
]);
const WINDOW_MS = 15 * 60 * 1000;
const IP_LIMIT = 3;
const USER_LIMIT = 5;

function clean(value) { return typeof value === "string" ? value.trim() : ""; }
function safeText(value, max) { return typeof value === "string" && value.trim().length > 0 && value.trim().length <= max; }
function digest(value) { return createHash("sha256").update(value).digest("hex"); }

export function createSubmitSupportReportHandler({ firestore, FieldValue, HttpsError, now = () => Date.now() }) {
  return async request => {
    const uid = request.auth?.uid || "";
    const category = clean(request.data?.category);
    const subject = clean(request.data?.subject);
    const message = clean(request.data?.message);
    const contactEmail = clean(request.data?.contactEmail);
    const relatedBusiness = clean(request.data?.relatedBusiness);
    const allowedKeys = new Set(["category", "subject", "message", "contactEmail", "relatedBusiness", "reporterUid"]);
    const payloadKeys = Object.keys(request.data || {});
    if (payloadKeys.some(key => !allowedKeys.has(key)) || !CATEGORIES.has(category) || !safeText(subject, 120) || !safeText(message, 3000) ||
        typeof request.data?.contactEmail !== "string" || contactEmail.length > 254 ||
        typeof request.data?.relatedBusiness !== "string" || relatedBusiness.length > 150 ||
        (contactEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contactEmail))) {
      throw new HttpsError("invalid-argument", "Please check the report details and try again.");
    }
    const rawIp = clean(request.rawRequest?.ip) || clean(request.rawRequest?.headers?.["x-forwarded-for"]).split(",")[0].trim();
    if (!rawIp) throw new HttpsError("failed-precondition", "We could not securely verify this request. Please try again.");
    const window = Math.floor(now() / WINDOW_MS);
    const ipKey = "ip_" + digest(rawIp);
    const userKey = uid ? "user_" + digest(uid) : null;
    const ipRef = firestore.collection("supportRateLimits").doc(ipKey);
    const userRef = userKey ? firestore.collection("supportRateLimits").doc(userKey) : null;
    const reportRef = firestore.collection("supportReports").doc();
    try {
      await firestore.runTransaction(async tx => {
        const ipSnap = await tx.get(ipRef);
        const userSnap = userRef ? await tx.get(userRef) : null;
        if ((ipSnap.exists && ipSnap.get("count") >= IP_LIMIT) ||
            (userSnap?.exists && userSnap.get("count") >= USER_LIMIT)) {
          throw new HttpsError("resource-exhausted", "Too many reports have been submitted. Please wait and try again later.");
        }
        const ipCount = ipSnap.exists && ipSnap.get("window") === window ? ipSnap.get("count") : 0;
        const userCount = userSnap?.exists && userSnap.get("window") === window ? userSnap.get("count") : 0;
        tx.set(ipRef, { count: ipCount + 1, window, expiresAt: new Date((window + 2) * WINDOW_MS) });
        if (userRef) tx.set(userRef, { count: userCount + 1, window, expiresAt: new Date((window + 2) * WINDOW_MS) });
        tx.create(reportRef, {
          category, subject, message, contactEmail, reporterUid: uid,
          relatedBusiness, createdAt: FieldValue.serverTimestamp(), status: "New"
        });
      });
      return { success: true, reportId: reportRef.id };
    } catch (error) {
      if (error instanceof HttpsError) throw error;
      throw new HttpsError("internal", "Unable to save your report. Please try again.");
    }
  };
}
