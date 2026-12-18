const { initializeTestEnvironment, assertSucceeds, assertFails } = require("@firebase/rules-unit-testing");
const { doc, getDoc, setDoc, updateDoc, serverTimestamp, increment } = require("firebase/firestore");
const fs = require("node:fs");
const path = require("node:path");

const PROJECT_ID = "demo-gbd-emulator";
let testEnv;

before(async () => {
  const rules = fs.readFileSync(path.join(__dirname, "..", "firestore.rules.review-only"), "utf8");
  testEnv = await initializeTestEnvironment({ projectId: PROJECT_ID, firestore: { rules } });
});

after(async () => {
  await testEnv.cleanup();
});

beforeEach(async () => {
  await testEnv.clearFirestore();
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, "publicProfiles/owner"), {
      userId: "owner", displayName: "Owner", profilePhoto: "", coverPhoto: "",
      bio: "", updatedAt: new Date()
    });
    await setDoc(doc(db, "users/customer"), { uid: "customer", role: "customer" });
    await setDoc(doc(db, "users/owner"), { uid: "owner", role: "customer" });
    await setDoc(doc(db, "conversations/member_customer_owner"), {
      conversationType: "member", businessId: "", businessName: "Owner",
      customerId: "customer", customerName: "Customer", ownerId: "owner",
      ownerName: "Owner", participants: ["customer", "owner"], lastMessage: "",
      createdAt: new Date(), lastMessageAt: new Date(), unreadCounts: { customer: 0, owner: 0 }
    });
  });
});

describe("GBD production Firestore rules — isolated emulator", () => {
  it("allows a participant to save a normal text message", async () => {
    const db = testEnv.authenticatedContext("customer").firestore();
    await assertSucceeds(setDoc(doc(db, "conversations/member_customer_owner/messages/m1"), {
      senderId: "customer", senderName: "Customer", text: "Hello",
      createdAt: serverTimestamp()
    }));
  });

  it("allows the sender to update the paired inbox preview and recipient unread count", async () => {
    const db = testEnv.authenticatedContext("customer").firestore();
    await assertSucceeds(updateDoc(doc(db, "conversations/member_customer_owner"), {
      lastMessage: "Hello", lastMessageAt: serverTimestamp(),
      "unreadCounts.owner": increment(1)
    }));
  });

  it("denies a non-participant reading the conversation or its messages", async () => {
    const db = testEnv.authenticatedContext("outsider").firestore();
    await assertFails(getDoc(doc(db, "conversations/member_customer_owner")));
    await assertFails(getDoc(doc(db, "conversations/member_customer_owner/messages/m1")));
  });

  it("denies message writes by a disabled account", async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), "accountControls/customer"), {
        uid: "customer", status: "disabled", reason: "test", disabledBy: "admin",
        updatedAt: new Date()
      });
    });
    const db = testEnv.authenticatedContext("customer").firestore();
    await assertFails(setDoc(doc(db, "conversations/member_customer_owner/messages/blocked"), {
      senderId: "customer", senderName: "Customer", text: "Should fail",
      createdAt: serverTimestamp()
    }));
  });

  it("allows the callee to accept a ringing call", async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), "calls/c1"), {
        conversationId: "member_customer_owner", callerId: "customer", calleeId: "owner",
        callerName: "Customer", calleeName: "Owner", participants: ["customer", "owner"],
        callType: "voice", status: "ringing", createdAt: new Date()
      });
    });
    const db = testEnv.authenticatedContext("owner").firestore();
    await assertSucceeds(updateDoc(doc(db, "calls/c1"), {
      status: "accepted", acceptedAt: serverTimestamp(), updatedAt: serverTimestamp()
    }));
  });

  it("denies cancelled and failed call statuses under the supplied rules", async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), "calls/c2"), {
        conversationId: "member_customer_owner", callerId: "customer", calleeId: "owner",
        callerName: "Customer", calleeName: "Owner", participants: ["customer", "owner"],
        callType: "voice", status: "ringing", createdAt: new Date()
      });
    });
    const db = testEnv.authenticatedContext("customer").firestore();
    await assertFails(updateDoc(doc(db, "calls/c2"), {
      status: "cancelled", updatedAt: serverTimestamp()
    }));
    await assertFails(updateDoc(doc(db, "calls/c2"), {
      status: "failed", updatedAt: serverTimestamp()
    }));
  });
});
