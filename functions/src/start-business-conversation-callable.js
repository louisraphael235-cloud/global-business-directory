export function createStartBusinessConversationHandler({ firestore, FieldValue, HttpsError }) {
  return async request => {
    const customerId = request.auth?.uid;
    if (!customerId) throw new HttpsError("unauthenticated", "Sign in to message this business.");
    const businessId = request.data?.businessId;
    if (typeof businessId !== "string" || !businessId.trim() || businessId.length > 128 || businessId.includes("/")) {
      throw new HttpsError("invalid-argument", "A valid business ID is required.");
    }
    const businessRef = firestore.doc("businesses/" + businessId);
    const customerRef = firestore.doc("users/" + customerId);
    const customerControlRef = firestore.doc("accountControls/" + customerId);
    const conversationId = businessId + "_" + customerId;
    const conversationRef = firestore.doc("conversations/" + conversationId);
    return firestore.runTransaction(async transaction => {
      const [businessSnap, customerSnap, customerControlSnap, conversationSnap] = await Promise.all([
        transaction.get(businessRef), transaction.get(customerRef),
        transaction.get(customerControlRef), transaction.get(conversationRef)
      ]);
      if (!businessSnap.exists || businessSnap.get("status") !== "approved" ||
          businessSnap.get("suspendedAt") || businessSnap.get("deletedAt")) {
        throw new HttpsError("failed-precondition", "This business is not available for messaging.");
      }
      if (!customerSnap.exists || (customerControlSnap.exists && customerControlSnap.get("status") !== "active")) {
        throw new HttpsError("permission-denied", "Your account cannot start this conversation.");
      }
      const business = businessSnap.data() || {};
      const ownerId = business.ownerId;
      if (typeof ownerId !== "string" || !ownerId || ownerId === customerId) {
        throw new HttpsError("failed-precondition", "This business does not have an available owner account.");
      }
      const ownerRef = firestore.doc("users/" + ownerId);
      const ownerControlRef = firestore.doc("accountControls/" + ownerId);
      const [ownerSnap, ownerControlSnap] = await Promise.all([
        transaction.get(ownerRef), transaction.get(ownerControlRef)
      ]);
      if (!ownerSnap.exists || (ownerControlSnap.exists && ownerControlSnap.get("status") !== "active")) {
        throw new HttpsError("failed-precondition", "The business owner account is unavailable.");
      }
      const customer = customerSnap.data() || {}, owner = ownerSnap.data() || {};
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
  };
}
