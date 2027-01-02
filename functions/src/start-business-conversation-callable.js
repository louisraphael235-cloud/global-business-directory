export function createStartBusinessConversationHandler({ firestore, FieldValue, HttpsError }) {
  return async request => {
    const customerId = request.auth?.uid;
    const businessId = request.data?.businessId;
    if (!customerId) throw new HttpsError("unauthenticated", "Sign in to message this business.");
    if (typeof businessId !== "string" || !businessId || businessId.length > 128 || businessId.includes("/")) {
      throw new HttpsError("invalid-argument", "A valid business ID is required.");
    }

    const businessRef = firestore.doc("businesses/" + businessId);
    const customerRef = firestore.doc("users/" + customerId);
    const customerControlRef = firestore.doc("accountControls/" + customerId);
    const businessSnap = await businessRef.get();
    if (!businessSnap.exists || businessSnap.get("status") !== "approved" || businessSnap.get("suspended") === true || businessSnap.get("deleted") === true) {
      throw new HttpsError("not-found", "This approved business is not available for messaging.");
    }
    const ownerId = businessSnap.get("ownerId");
    if (typeof ownerId !== "string" || !ownerId || ownerId === customerId) {
      throw new HttpsError("failed-precondition", "This business cannot receive a customer conversation.");
    }

    const ownerRef = firestore.doc("users/" + ownerId);
    const ownerControlRef = firestore.doc("accountControls/" + ownerId);
    const [customerSnap, ownerSnap, customerControlSnap, ownerControlSnap] = await Promise.all([
      customerRef.get(), ownerRef.get(), customerControlRef.get(), ownerControlRef.get()
    ]);
    const active = snap => !snap.exists || snap.get("status") === "active";
    if (!customerSnap.exists || !active(customerControlSnap)) throw new HttpsError("permission-denied", "Your account is not available for messaging.");
    if (!ownerSnap.exists || !active(ownerControlSnap)) throw new HttpsError("failed-precondition", "The business owner account is not available.");
    const customer = customerSnap.data() || {}, owner = ownerSnap.data() || {};
    const customerBlocks = Array.isArray(customer.blockedUsers) ? customer.blockedUsers : [];
    const ownerBlocks = Array.isArray(owner.blockedUsers) ? owner.blockedUsers : [];
    if (customerBlocks.includes(ownerId) || ownerBlocks.includes(customerId)) {
      throw new HttpsError("permission-denied", "Messaging is unavailable between these accounts.");
    }

    const conversationId = businessId + "_" + customerId;
    const conversationRef = firestore.doc("conversations/" + conversationId);
    const customerName = String(customer.displayName || request.auth.token?.name || "Customer").slice(0, 100);
    const ownerName = String(owner.displayName || "Business owner").slice(0, 100);
    const businessName = String(businessSnap.get("businessName") || "Business").slice(0, 120);
    const result = await firestore.runTransaction(async transaction => {
      const existing = await transaction.get(conversationRef);
      if (existing.exists) {
        const data = existing.data() || {};
        if (data.customerId !== customerId || data.ownerId !== ownerId || data.businessId !== businessId ||
            !Array.isArray(data.participants) || !data.participants.includes(customerId) || !data.participants.includes(ownerId)) {
          throw new HttpsError("permission-denied", "An existing conversation has an invalid participant record.");
        }
        return { id: conversationId, ...data, existing: true };
      }
      const data = {
        businessId, businessName, customerId, customerName, ownerId, ownerName,
        participants: [customerId, ownerId], lastMessage: "",
        createdAt: FieldValue.serverTimestamp(), lastMessageAt: FieldValue.serverTimestamp()
      };
      transaction.create(conversationRef, data);
      return { id: conversationId, ...data, existing: false };
    });
    return {
      conversationId: result.id,
      businessId,
      businessName: result.businessName,
      customerId,
      customerName: result.customerName,
      ownerId,
      ownerName: result.ownerName,
      participants: result.participants,
      existing: result.existing
    };
  };
}
