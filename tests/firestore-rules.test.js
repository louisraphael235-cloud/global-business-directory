import { readFile } from "node:fs/promises";
import { before, after, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import {
  initializeTestEnvironment,
  assertSucceeds,
  assertFails
} from "@firebase/rules-unit-testing";
import { collection, doc, getDoc, getDocs, query, where, setDoc, updateDoc, deleteDoc, serverTimestamp } from "firebase/firestore";

const projectId = "gbd-rebuild";
const adminUid = "XWHEYBX7B0TMLIAC2UPhghngLZH3";
const ownerUid = "review-owner-001";
const strangerUid = "review-stranger-001";
let env;

before(async () => {
  const rules = await readFile(new URL("../firestore.rules.review-v2", import.meta.url), "utf8");
  env = await initializeTestEnvironment({ projectId, firestore: { rules } });
});

after(async () => {
  await env.cleanup();
});

beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async context => {
    await setDoc(doc(context.firestore(), "publicProfiles", "discoverable-user"), {
      userId: "discoverable-user",
      displayName: "Public Test",
      profilePhoto: "",
      coverPhoto: "",
      bio: "Public biography",
      updatedAt: new Date(),
      discoverable: true
    });
    await setDoc(doc(context.firestore(), "publicProfiles", "private-user"), {
      userId: "private-user",
      displayName: "Private Test",
      profilePhoto: "",
      coverPhoto: "",
      bio: "Private biography",
      updatedAt: new Date(),
      discoverable: false
    });
    await setDoc(doc(context.firestore(), "publicProfiles", "legacy-user"), {
      userId: "legacy-user",
      displayName: "Legacy Test",
      profilePhoto: "",
      coverPhoto: "",
      bio: "Legacy biography",
      updatedAt: new Date(),
      discoverable: true,
      residentialAddress: "Private address"
    });
    await setDoc(doc(context.firestore(), "users", "private-user"), {
      uid: "private-user",
      email: "private@example.test",
      role: "customer",
      createdAt: new Date(),
      updatedAt: new Date(),
      blockedUsers: []
    });
    await setDoc(doc(context.firestore(), "users", ownerUid), {
      uid: ownerUid, role: "customer", createdAt: new Date(), updatedAt: new Date(), blockedUsers: [strangerUid]
    });
    await setDoc(doc(context.firestore(), "users", strangerUid), {
      uid: strangerUid, role: "customer", createdAt: new Date(), updatedAt: new Date(), blockedUsers: []
    });
    await setDoc(doc(context.firestore(), "publicProfiles", ownerUid), {
      userId: ownerUid, displayName: "Blocked Owner", profilePhoto: "", coverPhoto: "",
      bio: "Block test profile", updatedAt: new Date(), discoverable: true
    });
    await setDoc(doc(context.firestore(), "publicProfiles", strangerUid), {
      userId: strangerUid, displayName: "Blocked Stranger", profilePhoto: "", coverPhoto: "",
      bio: "Reverse block test profile", updatedAt: new Date(), discoverable: true
    });
    await setDoc(doc(context.firestore(), "posts", "block-test-post"), {
      authorId: ownerUid, authorName: "Owner", authorPhoto: "", text: "Post for block tests",
      city: "Abuja", country: "Nigeria", area: "", location: "", images: [], likes: [], createdAt: new Date()
    });
    await setDoc(doc(context.firestore(), "posts", "block-test-post", "comments", "owner-comment"), {
      authorId: ownerUid, authorName: "Owner", authorPhoto: "", text: "Owner comment", createdAt: new Date()
    });
    await setDoc(doc(context.firestore(), "posts", "block-test-post", "reposts", ownerUid), {
      authorId: ownerUid, authorName: "Owner", createdAt: new Date()
    });
    await setDoc(doc(context.firestore(), "communityPosts", "block-test-community"), {
      userId: ownerUid, authorName: "Owner", authorPhoto: "", text: "Published community post",
      imageUrl: "", status: "published", createdAt: new Date(), updatedAt: new Date()
    });
    await setDoc(doc(context.firestore(), "friendsProfiles", ownerUid), {
      userId: ownerUid,
      displayName: "Friends-only projection"
    });
    await setDoc(doc(context.firestore(), "businessVerificationEvents", "event-review-001"), {
      eventType: "application_submitted", businessId: "biz-review-001", ownerId: ownerUid,
      createdAt: new Date()
    });
    await setDoc(doc(context.firestore(), "businessVerificationApplications", "biz-review-001"), {
      businessId: "biz-review-001", ownerId: ownerUid, status: "pending",
      application: { legalName: "Review Test Ltd.", representativeEmail: "owner@example.test" },
      submittedAt: new Date()
    });
    await setDoc(doc(context.firestore(), "businesses", "biz-review-001"), {
      ownerId: ownerUid,
      ownerEmail: "owner@example.test",
      businessName: "Review Test Business",
      category: "Retail",
      country: "Nigeria",
      city: "Abuja",
      address: "Commercial premises",
      description: "A sufficiently long description for the test business listing.",
      offerings: ["Services"],
      phone: "+2348000000000",
      website: "https://example.test",
      status: "approved",
      verified: false,
      verificationStatus: "pending",
      createdAt: new Date(),
      updatedAt: new Date()
    });
    await setDoc(doc(context.firestore(), "publicBusinesses", "public-shop-001"), {
      businessId: "public-shop-001",
      businessName: "Public Shop",
      category: "Retail",
      country: "Canada",
      city: "Toronto",
      description: "A public business directory listing.",
      offerings: ["Goods"],
      profilePhoto: "",
      coverPhoto: "",
      photos: [],
      published: true,
      publishedAt: new Date(),
      updatedAt: new Date()
    });
    await setDoc(doc(context.firestore(), "publicBusinesses", "unpublished-shop-001"), {
      businessId: "unpublished-shop-001",
      businessName: "Unpublished Shop",
      category: "Retail",
      published: false
    });
    });
  });


async function seedBlockedConversation() {
  await env.withSecurityRulesDisabled(async context => {
    const db = context.firestore();
    await setDoc(doc(db, "conversations", "blocked-conversation"), {
      businessId: "", businessName: "", customerId: ownerUid, customerName: "Owner",
      ownerId: strangerUid, ownerName: "Stranger", participants: [ownerUid, strangerUid],
      lastMessage: "Old message", createdAt: new Date(), lastMessageAt: new Date(),
      unreadCounts: { [ownerUid]: 0, [strangerUid]: 0 }, typingUsers: []
    });
    await setDoc(doc(db, "conversations", "blocked-conversation", "messages", "old-message"), {
      senderId: ownerUid, senderName: "Owner", text: "Existing message", createdAt: new Date(),
      deliveredTo: [], readBy: [], savedBy: [], hiddenFor: {}
    });
    await setDoc(doc(db, "calls", "blocked-call"), {
      conversationId: "blocked-conversation", callerId: ownerUid, calleeId: strangerUid,
      callerName: "Owner", calleeName: "Stranger", participants: [ownerUid, strangerUid],
      callType: "voice", status: "ended", createdAt: new Date(), endedAt: new Date()
    });
    await setDoc(doc(db, "calls", "blocked-call", "signaling", "offer"), {
      senderId: ownerUid, recipientId: strangerUid, kind: "offer", payload: { sdp: "old" }, createdAt: new Date()
    });
  });
}

test("blocked participant can still read existing conversation and message history", async () => {
  await seedBlockedConversation();
  const db = env.authenticatedContext(strangerUid).firestore();
  await assertSucceeds(getDoc(doc(db, "conversations", "blocked-conversation")));
  await assertSucceeds(getDoc(doc(db, "conversations", "blocked-conversation", "messages", "old-message")));
});

test("new messages are denied in both directions after either participant blocks the other", async () => {
  await seedBlockedConversation();
  const strangerDb = env.authenticatedContext(strangerUid).firestore();
  await assertFails(setDoc(doc(strangerDb, "conversations", "blocked-conversation", "messages", "new-from-stranger"), {
    senderId: strangerUid, senderName: "Stranger", text: "New message", createdAt: serverTimestamp()
  }));
  await env.withSecurityRulesDisabled(async context => {
    await updateDoc(doc(context.firestore(), "users", strangerUid), { blockedUsers: [ownerUid] });
    await updateDoc(doc(context.firestore(), "users", ownerUid), { blockedUsers: [] });
  });
  const ownerDb = env.authenticatedContext(ownerUid).firestore();
  await assertFails(setDoc(doc(ownerDb, "conversations", "blocked-conversation", "messages", "new-from-owner"), {
    senderId: ownerUid, senderName: "Owner", text: "New message", createdAt: serverTimestamp()
  }));
});

test("blocked participants cannot edit, delete-for-everyone, or update message receipts", async () => {
  await seedBlockedConversation();
  const db = env.authenticatedContext(ownerUid).firestore();
  const message = doc(db, "conversations", "blocked-conversation", "messages", "old-message");
  await assertFails(updateDoc(message, { text: "Edited", edited: true, editedAt: serverTimestamp() }));
  await assertFails(updateDoc(message, {
    text: "", mediaUrl: "", mediaType: null, deletedForEveryone: true,
    deletedBy: ownerUid, deletedAt: serverTimestamp()
  }));
  await assertFails(updateDoc(message, { readBy: [strangerUid] }));
});

test("blocked participants cannot update conversation typing or unread metadata", async () => {
  await seedBlockedConversation();
  const db = env.authenticatedContext(strangerUid).firestore();
  const conversation = doc(db, "conversations", "blocked-conversation");
  await assertFails(updateDoc(conversation, { typingUsers: [strangerUid] }));
  await assertFails(updateDoc(conversation, { unreadCounts: { [strangerUid]: 1 } }));
});

test("blocked participants can still save and hide an existing message for themselves", async () => {
  await seedBlockedConversation();
  const db = env.authenticatedContext(strangerUid).firestore();
  const message = doc(db, "conversations", "blocked-conversation", "messages", "old-message");
  await assertSucceeds(updateDoc(message, { savedBy: [strangerUid] }));
  await assertSucceeds(updateDoc(message, { hiddenFor: { [strangerUid]: true } }));
});

test("a blocked participant can remove only their own saved-message marker", async () => {
  await seedBlockedConversation();
  const strangerDb = env.authenticatedContext(strangerUid).firestore();
  const strangerMessage = doc(strangerDb, "conversations", "blocked-conversation", "messages", "old-message");
  await assertSucceeds(updateDoc(strangerMessage, { savedBy: [strangerUid] }));
  await assertSucceeds(updateDoc(strangerMessage, { savedBy: [] }));
  const ownerDb = env.authenticatedContext(ownerUid).firestore();
  const ownerMessage = doc(ownerDb, "conversations", "blocked-conversation", "messages", "old-message");
  await assertSucceeds(getDoc(ownerMessage));
});

test("a participant can unhide a message for themselves without changing the other participant's view", async () => {
  await seedBlockedConversation();
  const strangerDb = env.authenticatedContext(strangerUid).firestore();
  const ownerDb = env.authenticatedContext(ownerUid).firestore();
  const strangerMessage = doc(strangerDb, "conversations", "blocked-conversation", "messages", "old-message");
  const ownerMessage = doc(ownerDb, "conversations", "blocked-conversation", "messages", "old-message");
  await assertSucceeds(updateDoc(strangerMessage, { hiddenFor: { [strangerUid]: true } }));
  await assertSucceeds(updateDoc(strangerMessage, { hiddenFor: { [strangerUid]: false } }));
  await assertSucceeds(getDoc(ownerMessage));
});

test("a participant cannot change the other participant's hiddenFor flag", async () => {
  await seedBlockedConversation();
  const strangerDb = env.authenticatedContext(strangerUid).firestore();
  const strangerMessage = doc(strangerDb, "conversations", "blocked-conversation", "messages", "old-message");
  await assertSucceeds(updateDoc(strangerMessage, { hiddenFor: { [strangerUid]: true } }));
  const ownerDb = env.authenticatedContext(ownerUid).firestore();
  const ownerMessage = doc(ownerDb, "conversations", "blocked-conversation", "messages", "old-message");
  await assertFails(updateDoc(ownerMessage, { hiddenFor: { [strangerUid]: false, [ownerUid]: true } }));
});

test("blocked participants retain ended call history but cannot read old signaling", async () => {
  await seedBlockedConversation();
  const db = env.authenticatedContext(strangerUid).firestore();
  await assertSucceeds(getDoc(doc(db, "calls", "blocked-call")));
  await assertFails(getDoc(doc(db, "calls", "blocked-call", "signaling", "offer")));
});

async function seedActiveSignalingCall(id = "schema-signal-call") {
  await env.withSecurityRulesDisabled(async context => {
    // The shared fixture blocks this pair; clear that state so signaling schema tests
    // exercise payload validation rather than the separate block-enforcement policy.
    await setDoc(doc(context.firestore(), "users", ownerUid), { blockedUsers: [] }, { merge: true });
    await setDoc(doc(context.firestore(), "users", strangerUid), { blockedUsers: [] }, { merge: true });
    await setDoc(doc(context.firestore(), "calls", id), {
      conversationId: "signal-conversation", callerId: ownerUid, calleeId: strangerUid,
      callerName: "Owner", calleeName: "Stranger", participants: [ownerUid, strangerUid],
      callType: "voice", status: "accepted", createdAt: new Date()
    });
  });
}

function signalData(senderId, recipientId, kind, payload) {
  return {
    senderId, recipientId, kind, payload, createdAt: serverTimestamp()
  };
}

test("WebRTC signaling accepts valid SDP descriptions and ICE candidate JSON", async () => {
  await seedActiveSignalingCall();
  const callerDb = env.authenticatedContext(ownerUid).firestore();
  const calleeDb = env.authenticatedContext(strangerUid).firestore();
  const callPath = "calls/schema-signal-call/signaling";
  await assertSucceeds(setDoc(doc(callerDb, callPath, "offer"), signalData(
    ownerUid, strangerUid, "offer", { type: "offer", sdp: "v=0\\r\\no=- offer" }
  )));
  await assertSucceeds(setDoc(doc(calleeDb, callPath, "answer"), signalData(
    strangerUid, ownerUid, "answer", { type: "answer", sdp: "v=0\\r\\no=- answer" }
  )));
  await assertSucceeds(setDoc(doc(callerDb, callPath, "upgrade-offer-1"), signalData(
    ownerUid, strangerUid, "upgrade-offer", { type: "offer", sdp: "v=0\\r\\no=- upgrade" }
  )));
  await assertSucceeds(setDoc(doc(calleeDb, callPath, "upgrade-answer-1"), signalData(
    strangerUid, ownerUid, "upgrade-answer", { type: "answer", sdp: "v=0\\r\\no=- upgraded" }
  )));
  await assertSucceeds(setDoc(doc(callerDb, callPath, "ice-1"), signalData(
    ownerUid, strangerUid, "ice", {
      candidate: "candidate:1 1 UDP 2122260223 192.0.2.1 50000 typ host",
      sdpMid: "0", sdpMLineIndex: 0, usernameFragment: "abc123"
    }
  )));
});

test("WebRTC signaling rejects malformed, unexpected, and oversized SDP payloads", async () => {
  await seedActiveSignalingCall("bad-sdp-call");
  const db = env.authenticatedContext(ownerUid).firestore();
  const path = "calls/bad-sdp-call/signaling";
  const invalid = [
    { type: "answer", sdp: "v=0" },
    { type: "offer", sdp: 42 },
    { type: "offer", sdp: "v=0", extra: "not allowed" },
    { type: "offer", sdp: "x".repeat(20001) }
  ];
  for (let i = 0; i < invalid.length; i++) {
    await assertFails(setDoc(doc(db, path, "invalid-sdp-" + i), signalData(
      ownerUid, strangerUid, "offer", invalid[i]
    )));
  }
});

test("WebRTC signaling rejects malformed and oversized ICE candidates", async () => {
  await seedActiveSignalingCall("bad-ice-call");
  const db = env.authenticatedContext(ownerUid).firestore();
  const path = "calls/bad-ice-call/signaling";
  const invalid = [
    { sdpMid: "0", sdpMLineIndex: 0 },
    { candidate: 123 },
    { candidate: "x".repeat(2049) },
    { candidate: "candidate:1", unexpected: true },
    { candidate: "candidate:1", sdpMLineIndex: -1 },
    { candidate: "candidate:1", usernameFragment: 42 }
  ];
  for (let i = 0; i < invalid.length; i++) {
    await assertFails(setDoc(doc(db, path, "invalid-ice-" + i), signalData(
      ownerUid, strangerUid, "ice", invalid[i]
    )));
  }
});

test("new signaling is denied after a call has ended or been rejected", async () => {
  await env.withSecurityRulesDisabled(async context => {
    const db = context.firestore();
    for (const [id, status] of [["ended-signal-call", "ended"], ["rejected-signal-call", "rejected"]]) {
      await setDoc(doc(db, "calls", id), {
        conversationId: "signal-conversation", callerId: ownerUid, calleeId: strangerUid,
        callerName: "Owner", calleeName: "Stranger", participants: [ownerUid, strangerUid],
        callType: "voice", status, createdAt: new Date()
      });
    }
  });
  const db = env.authenticatedContext(ownerUid).firestore();
  for (const id of ["ended-signal-call", "rejected-signal-call"]) {
    await assertFails(setDoc(doc(db, "calls", id, "signaling", "late-offer"), {
      senderId: ownerUid, recipientId: strangerUid, kind: "offer",
      payload: { sdp: "late" }, createdAt: serverTimestamp()
    }));
  }
});


test("anonymous visitors can read only published sanitized business projections", async () => {
  const db = env.unauthenticatedContext().firestore();
  const publicDoc = await assertSucceeds(getDoc(doc(db, "publicBusinesses", "public-shop-001")));
  assert.equal(publicDoc.data().businessName, "Public Shop");
  await assertFails(getDoc(doc(db, "publicBusinesses", "unpublished-shop-001")));
});

test("clients cannot create, edit, or delete public business projections", async () => {
  const ownerDb = env.authenticatedContext(ownerUid).firestore();
  const projection = doc(ownerDb, "publicBusinesses", "public-shop-001");
  await assertFails(setDoc(doc(ownerDb, "publicBusinesses", "forged-shop"), {
    businessName: "Forged", category: "Retail", published: true
  }));
  await assertFails(updateDoc(projection, { businessName: "Changed by owner" }));
  await assertFails(deleteDoc(projection));

  const adminDb = env.authenticatedContext(adminUid).firestore();
  await assertFails(updateDoc(doc(adminDb, "publicBusinesses", "public-shop-001"), {
    published: false
  }));
});

test("business owner can read their own private business record", async () => {
  const db = env.authenticatedContext(ownerUid).firestore();
  await assertSucceeds(getDoc(doc(db, "businesses", "biz-review-001")));
});

test("unrelated signed-in user cannot read a private business record", async () => {
  const db = env.authenticatedContext(strangerUid).firestore();
  await assertFails(getDoc(doc(db, "businesses", "biz-review-001")));
});

test("business owner cannot add external profile or gallery photo URLs", async () => {
  const db = env.authenticatedContext(ownerUid).firestore();
  const business = doc(db, "businesses", "biz-review-001");
  await assertFails(updateDoc(business, {
    profilePhoto: "https://attacker.example.test/profile.jpg",
    updatedAt: serverTimestamp()
  }));
  await assertFails(updateDoc(business, {
    coverPhoto: "https://attacker.example.test/cover.jpg",
    updatedAt: serverTimestamp()
  }));
  await assertFails(updateDoc(business, {
    photos: ["https://attacker.example.test/gallery.jpg"],
    updatedAt: serverTimestamp()
  }));
});

test("business owner can update business photos with approved Cloudinary URLs", async () => {
  const db = env.authenticatedContext(ownerUid).firestore();
  const photo = "https://res.cloudinary.com/xx3luuyj/image/upload/v1234567890/global-business-directory/businesses/shop.jpg";
  await assertSucceeds(updateDoc(doc(db, "businesses", "biz-review-001"), {
    profilePhoto: photo,
    coverPhoto: photo,
    photos: [photo],
    updatedAt: serverTimestamp()
  }));
});

test("business owner cannot update profile fields with invalid types or oversized values", async () => {
  const db = env.authenticatedContext(ownerUid).firestore();
  const business = doc(db, "businesses", "biz-review-001");
  await assertFails(updateDoc(business, {
    businessName: "x".repeat(121),
    updatedAt: serverTimestamp()
  }));
  await assertFails(updateDoc(business, {
    category: 42,
    updatedAt: serverTimestamp()
  }));
  await assertFails(updateDoc(business, {
    description: "Too short",
    updatedAt: serverTimestamp()
  }));
  await assertFails(updateDoc(business, {
    offerings: "not-a-list",
    updatedAt: serverTimestamp()
  }));
  await assertFails(updateDoc(business, {
    offerings: ["Consulting", 42],
    updatedAt: serverTimestamp()
  }));
  await assertFails(updateDoc(business, {
    offerings: ["x".repeat(501)],
    updatedAt: serverTimestamp()
  }));
  await assertFails(updateDoc(business, {
    website: "w".repeat(221),
    updatedAt: serverTimestamp()
  }));
});

test("business owner can update valid business profile fields", async () => {
  const db = env.authenticatedContext(ownerUid).firestore();
  await assertSucceeds(updateDoc(doc(db, "businesses", "biz-review-001"), {
    businessName: "Updated Review Test Business",
    category: "Professional Services",
    country: "Nigeria",
    city: "Lagos",
    address: "Updated commercial premises",
    description: "This is a sufficiently detailed updated business description.",
    offerings: ["Consulting", "Support"],
    phone: "+2348012345678",
    website: "https://updated.example.test",
    updatedAt: serverTimestamp()
  }));
});

test("owner cannot set verified=true directly", async () => {
  const db = env.authenticatedContext(ownerUid).firestore();
  await assertFails(updateDoc(doc(db, "businesses", "biz-review-001"), {
    verified: true,
    updatedAt: serverTimestamp()
  }));
});

test("Admin cannot set verified=true from a client", async () => {
  const db = env.authenticatedContext(adminUid).firestore();
  await assertFails(updateDoc(doc(db, "businesses", "biz-review-001"), {
    verified: true,
    updatedAt: serverTimestamp()
  }));
});

test("Admin cannot approve verification status from a client", async () => {
  const db = env.authenticatedContext(adminUid).firestore();
  await assertFails(updateDoc(doc(db, "businesses", "biz-review-001"), {
    verificationStatus: "approved",
    verified: false,
    updatedAt: serverTimestamp()
  }));
});

test("owner cannot self-approve verification", async () => {
  const db = env.authenticatedContext(ownerUid).firestore();
  await assertFails(updateDoc(doc(db, "businesses", "biz-review-001"), {
    verificationStatus: "approved",
    verificationRequestedAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  }));
});

test("owner can submit a verification request as pending", async () => {
  const db = env.authenticatedContext(ownerUid).firestore();
  await assertSucceeds(updateDoc(doc(db, "businesses", "biz-review-001"), {
    verificationStatus: "pending",
    verificationRequestedAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  }));
});

test("Admin cannot moderate listing status directly from a client", async () => {
  const db = env.authenticatedContext(adminUid).firestore();
  await assertFails(updateDoc(doc(db, "businesses", "biz-review-001"), {
    status: "rejected",
    updatedAt: serverTimestamp()
  }));
});

test("Admin client cannot create audit records directly", async () => {
  const db = env.authenticatedContext(adminUid).firestore();
  await assertFails(setDoc(doc(db, "adminActivity", "client-forged"), {
    action: "Forged moderation",
    details: "client",
    adminUid,
    createdAt: serverTimestamp()
  }));
});

test("Admin client cannot write account controls directly", async () => {
  const db = env.authenticatedContext(adminUid).firestore();
  await assertFails(setDoc(doc(db, "accountControls", strangerUid), {
    uid: strangerUid,
    status: "disabled",
    reason: "client attempt",
    disabledBy: adminUid,
    updatedAt: serverTimestamp()
  }));
});


test("discoverable sanitized public profile can be read by another signed-in user", async () => {
  const db = env.authenticatedContext(strangerUid).firestore();
  await assertSucceeds(getDoc(doc(db, "publicProfiles", "discoverable-user")));
});

test("user cannot read a discoverable profile of someone who blocked them", async () => {
  const db = env.authenticatedContext(strangerUid).firestore();
  await assertFails(getDoc(doc(db, "publicProfiles", ownerUid)));
});

test("user cannot read a discoverable profile of someone they blocked", async () => {
  await env.withSecurityRulesDisabled(async context => {
    await updateDoc(doc(context.firestore(), "users", strangerUid), { blockedUsers: [ownerUid] });
  });
  const db = env.authenticatedContext(ownerUid).firestore();
  await assertFails(getDoc(doc(db, "publicProfiles", strangerUid)));
});

test("profile owner can still read their own discoverable profile despite a block", async () => {
  const db = env.authenticatedContext(ownerUid).firestore();
  await assertSucceeds(getDoc(doc(db, "publicProfiles", ownerUid)));
});

test("non-discoverable public profile cannot be read by another user", async () => {
  const db = env.authenticatedContext(strangerUid).firestore();
  await assertFails(getDoc(doc(db, "publicProfiles", "private-user")));
});

test("legacy public profile containing a private field is not exposed", async () => {
  const db = env.authenticatedContext(strangerUid).firestore();
  await assertFails(getDoc(doc(db, "publicProfiles", "legacy-user")));
});

test("private user account document cannot be read by another user", async () => {
  const db = env.authenticatedContext(strangerUid).firestore();
  await assertFails(getDoc(doc(db, "users", "private-user")));
});

test("owner can read their own private user account document", async () => {
  const db = env.authenticatedContext("private-user").firestore();
  await assertSucceeds(getDoc(doc(db, "users", "private-user")));
});

test("friends-only profile projection is not readable by an unrelated user", async () => {
  const db = env.authenticatedContext(strangerUid).firestore();
  await assertFails(getDoc(doc(db, "friendsProfiles", ownerUid)));
});

test("owner can read their own friends-only profile projection", async () => {
  const db = env.authenticatedContext(ownerUid).firestore();
  await assertSucceeds(getDoc(doc(db, "friendsProfiles", ownerUid)));
});


test("user can add one UID to their own private blockedUsers list", async () => {
  const db = env.authenticatedContext("private-user").firestore();
  await assertSucceeds(updateDoc(doc(db, "users", "private-user"), {
    blockedUsers: ["blocked-target"],
    updatedAt: serverTimestamp()
  }));
});

test("another user cannot read a user's private blockedUsers list", async () => {
  const db = env.authenticatedContext(strangerUid).firestore();
  await assertFails(getDoc(doc(db, "users", "private-user")));
});

test("another user cannot change someone else's blockedUsers list", async () => {
  const db = env.authenticatedContext(strangerUid).firestore();
  await assertFails(updateDoc(doc(db, "users", "private-user"), {
    blockedUsers: ["stranger-target"],
    updatedAt: serverTimestamp()
  }));
});

test("user cannot add their own UID to their blockedUsers list", async () => {
  const db = env.authenticatedContext("private-user").firestore();
  await assertFails(updateDoc(doc(db, "users", "private-user"), {
    blockedUsers: ["private-user"],
    updatedAt: serverTimestamp()
  }));
});


test("client cannot create a trusted pair-block index record", async () => {
  const db = env.authenticatedContext("private-user").firestore();
  await assertFails(setDoc(doc(db, "blockPairs", "private-user_blocked-target"), {
    memberA: "private-user",
    memberB: "blocked-target",
    blocked: true,
    updatedAt: serverTimestamp()
  }));
});

test("client cannot read a trusted pair-block index record", async () => {
  await env.withSecurityRulesDisabled(async context => {
    await setDoc(doc(context.firestore(), "blockPairs", "blocked-target_private-user"), {
      memberA: "blocked-target",
      memberB: "private-user",
      blocked: true,
      updatedAt: new Date()
    });
  });
  const db = env.authenticatedContext("private-user").firestore();
  await assertFails(getDoc(doc(db, "blockPairs", "blocked-target_private-user")));
});

test("client cannot modify a trusted pair-block index record", async () => {
  await env.withSecurityRulesDisabled(async context => {
    await setDoc(doc(context.firestore(), "blockPairs", "blocked-target_private-user"), {
      memberA: "blocked-target",
      memberB: "private-user",
      blocked: true,
      updatedAt: new Date()
    });
  });
  const db = env.authenticatedContext("private-user").firestore();
  await assertFails(updateDoc(doc(db, "blockPairs", "blocked-target_private-user"), {
    blocked: false,
    updatedAt: serverTimestamp()
  }));
});


test("post owner can edit text with the required edited flag and timestamp", async () => {
  const db = env.authenticatedContext(ownerUid).firestore();
  await assertSucceeds(updateDoc(doc(db, "posts", "block-test-post"), {
    text: "Updated by the post owner",
    edited: true,
    editedAt: serverTimestamp()
  }));
});

test("post owner cannot edit without the required edited flag", async () => {
  const db = env.authenticatedContext(ownerUid).firestore();
  await assertFails(updateDoc(doc(db, "posts", "block-test-post"), {
    text: "Updated without edit marker",
    editedAt: serverTimestamp()
  }));
});

test("blocked user cannot read the blocked author's post", async () => {
  const db = env.authenticatedContext(strangerUid).firestore();
  await assertFails(getDoc(doc(db, "posts", "block-test-post")));
});

test("blocked user cannot add a like to the blocked author's post", async () => {
  const db = env.authenticatedContext(strangerUid).firestore();
  await assertFails(updateDoc(doc(db, "posts", "block-test-post"), { likes: [strangerUid] }));
});

test("blocked user cannot read comments or reposts on the blocked author's post", async () => {
  const db = env.authenticatedContext(strangerUid).firestore();
  await assertFails(getDoc(doc(db, "posts", "block-test-post", "comments", "owner-comment")));
  await assertFails(getDoc(doc(db, "posts", "block-test-post", "reposts", ownerUid)));
});

test("blocked user cannot create a comment or repost on the blocked author's post", async () => {
  const db = env.authenticatedContext(strangerUid).firestore();
  await assertFails(setDoc(doc(db, "posts", "block-test-post", "comments", "new-comment"), {
    authorId: strangerUid, authorName: "Stranger", authorPhoto: "", text: "Blocked comment", createdAt: serverTimestamp()
  }));
  await assertFails(setDoc(doc(db, "posts", "block-test-post", "reposts", strangerUid), {
    authorId: strangerUid, authorName: "Stranger", createdAt: serverTimestamp()
  }));
});

test("signed-in blocked user cannot read the blocked author's published Community post", async () => {
  const db = env.authenticatedContext(strangerUid).firestore();
  await assertFails(getDoc(doc(db, "communityPosts", "block-test-community")));
});

test("signed-out visitor can still read a published Community post", async () => {
  const db = env.unauthenticatedContext().firestore();
  await assertSucceeds(getDoc(doc(db, "communityPosts", "block-test-community")));
});

test("Community post updates remain denied to owners and Admin clients", async () => {
  const ownerDb = env.authenticatedContext(ownerUid).firestore();
  const adminDb = env.authenticatedContext(adminUid).firestore();
  const communityPost = doc(ownerDb, "communityPosts", "block-test-community");
  await assertFails(updateDoc(communityPost, {
    text: "Edited by owner",
    updatedAt: serverTimestamp()
  }));
  await assertFails(updateDoc(doc(adminDb, "communityPosts", "block-test-community"), {
    savedBy: [adminUid]
  }));
});


test("blocked user cannot follow a user who blocked them", async () => {
  const db = env.authenticatedContext(strangerUid).firestore();
  await assertFails(setDoc(doc(db, "follows", strangerUid + "_user_" + ownerUid), {
    followerId: strangerUid, targetId: ownerUid, targetType: "user", createdAt: serverTimestamp()
  }));
});

test("follow is denied when the target blocked the follower", async () => {
  await env.withSecurityRulesDisabled(async context => {
    await updateDoc(doc(context.firestore(), "users", ownerUid), { blockedUsers: [] });
    await updateDoc(doc(context.firestore(), "users", strangerUid), { blockedUsers: [ownerUid] });
  });
  const db = env.authenticatedContext(ownerUid).firestore();
  await assertFails(setDoc(doc(db, "follows", ownerUid + "_user_" + strangerUid), {
    followerId: ownerUid, targetId: strangerUid, targetType: "user", createdAt: serverTimestamp()
  }));
});

test("unblocked user can follow another existing user", async () => {
  const db = env.authenticatedContext("private-user").firestore();
  await assertSucceeds(setDoc(doc(db, "follows", "private-user_user_" + strangerUid), {
    followerId: "private-user", targetId: strangerUid, targetType: "user", createdAt: serverTimestamp()
  }));
});

test("user can follow an approved business", async () => {
  const db = env.authenticatedContext(ownerUid).firestore();
  await assertSucceeds(setDoc(doc(db, "follows", ownerUid + "_business_biz-review-001"), {
    followerId: ownerUid, targetId: "biz-review-001", targetType: "business", createdAt: serverTimestamp()
  }));
});

test("user without an account document cannot create a user follow", async () => {
  const db = env.authenticatedContext("missing-user-doc").firestore();
  await assertFails(setDoc(doc(db, "follows", "missing-user-doc_user_" + strangerUid), {
    followerId: "missing-user-doc", targetId: strangerUid, targetType: "user", createdAt: serverTimestamp()
  }));
});


test("follow records cannot be listed by signed-in users", async () => {
  await env.withSecurityRulesDisabled(async context => {
    await setDoc(doc(context.firestore(), "follows", ownerUid + "_user_" + strangerUid), {
      followerId: ownerUid, targetId: strangerUid, targetType: "user", createdAt: new Date()
    });
  });
  const db = env.authenticatedContext(ownerUid).firestore();
  await assertFails(getDocs(query(collection(db, "follows"), where("followerId", "==", ownerUid))));
});
test("follow creation rejects a forged follower ID", async () => {
  const db = env.authenticatedContext(ownerUid).firestore();
  await assertFails(setDoc(doc(db, "follows", strangerUid + "_user_" + ownerUid), {
    followerId: strangerUid, targetId: ownerUid, targetType: "user", createdAt: serverTimestamp()
  }));
});
test("follow creation rejects self-follow", async () => {
  const db = env.authenticatedContext(ownerUid).firestore();
  await assertFails(setDoc(doc(db, "follows", ownerUid + "_user_" + ownerUid), {
    followerId: ownerUid, targetId: ownerUid, targetType: "user", createdAt: serverTimestamp()
  }));
});
test("follow creation rejects unsupported target types", async () => {
  const db = env.authenticatedContext(ownerUid).firestore();
  await assertFails(setDoc(doc(db, "follows", ownerUid + "_page_" + strangerUid), {
    followerId: ownerUid, targetId: strangerUid, targetType: "page", createdAt: serverTimestamp()
  }));
});
test("follow creation rejects a non-deterministic document ID", async () => {
  const db = env.authenticatedContext(ownerUid).firestore();
  await assertFails(setDoc(doc(db, "follows", ownerUid + "_user_wrong-id"), {
    followerId: ownerUid, targetId: strangerUid, targetType: "user", createdAt: serverTimestamp()
  }));
});
test("follow records cannot be updated by clients", async () => {
  await env.withSecurityRulesDisabled(async context => {
    await setDoc(doc(context.firestore(), "follows", ownerUid + "_user_" + strangerUid), {
      followerId: ownerUid, targetId: strangerUid, targetType: "user", createdAt: new Date()
    });
  });
  const db = env.authenticatedContext(ownerUid).firestore();
  await assertFails(updateDoc(doc(db, "follows", ownerUid + "_user_" + strangerUid), { targetId: ownerUid }));
});
test("signed-in user can check a missing deterministic follow edge", async () => {
  const db = env.authenticatedContext(ownerUid).firestore();
  await assertSucceeds(getDoc(doc(db, "follows", ownerUid + "_user_missing-target")));
});
test("only the follower can read their own outgoing follow edge", async () => {
  await env.withSecurityRulesDisabled(async context => {
    await setDoc(doc(context.firestore(), "follows", ownerUid + "_user_" + strangerUid), {
      followerId: ownerUid, targetId: strangerUid, targetType: "user", createdAt: new Date()
    });
  });
  const followerDb = env.authenticatedContext(ownerUid).firestore();
  const strangerDb = env.authenticatedContext(strangerUid).firestore();
  await assertSucceeds(getDoc(doc(followerDb, "follows", ownerUid + "_user_" + strangerUid)));
  await assertFails(getDoc(doc(strangerDb, "follows", ownerUid + "_user_" + strangerUid)));
});
test("active signed-in users can read public aggregate counts", async () => {
  await env.withSecurityRulesDisabled(async context => {
    await setDoc(doc(context.firestore(), "publicConnectionStats", ownerUid), { followersCount: 12, followingCount: 4, updatedAt: new Date() });
  });
  const db = env.authenticatedContext(strangerUid).firestore();
  await assertSucceeds(getDoc(doc(db, "publicConnectionStats", ownerUid)));
});
test("clients cannot create or change public aggregate counts", async () => {
  const db = env.authenticatedContext(ownerUid).firestore();
  await assertFails(setDoc(doc(db, "publicConnectionStats", ownerUid), { followersCount: 999, followingCount: 999, updatedAt: serverTimestamp() }));
});
test("clients cannot read or change the private follow counter ledger", async () => {
  await env.withSecurityRulesDisabled(async context => {
    await setDoc(doc(context.firestore(), "followCountEdges", ownerUid + "_user_" + strangerUid), { followerId: ownerUid, targetId: strangerUid, targetType: "user", active: true });
  });
  const db = env.authenticatedContext(ownerUid).firestore();
  await assertFails(getDoc(doc(db, "followCountEdges", ownerUid + "_user_" + strangerUid)));
  await assertFails(updateDoc(doc(db, "followCountEdges", ownerUid + "_user_" + strangerUid), { active: false }));
});

test("unblocked user can read another user's post", async () => {
  const db = env.authenticatedContext("private-user").firestore();
  await assertSucceeds(getDoc(doc(db, "posts", "block-test-post")));
});


test("call rejection and ending require their matching lifecycle timestamps", async () => {
  await seedActiveSignalingCall("lifecycle-ended-call");
  await env.withSecurityRulesDisabled(async context => {
    await setDoc(doc(context.firestore(), "calls", "lifecycle-rejected-call"), {
      conversationId: "signal-conversation", callerId: ownerUid, calleeId: strangerUid,
      callerName: "Owner", calleeName: "Stranger", participants: [ownerUid, strangerUid],
      callType: "voice", status: "ringing", createdAt: new Date()
    });
  });
  const callerDb = env.authenticatedContext(ownerUid).firestore();
  const calleeDb = env.authenticatedContext(strangerUid).firestore();
  const endedCall = doc(callerDb, "calls", "lifecycle-ended-call");
  const rejectedCall = doc(calleeDb, "calls", "lifecycle-rejected-call");

  await assertFails(updateDoc(endedCall, {
    status: "ended", updatedAt: serverTimestamp()
  }));
  await assertSucceeds(updateDoc(endedCall, {
    status: "ended", endedAt: serverTimestamp(), updatedAt: serverTimestamp()
  }));
  await assertFails(updateDoc(rejectedCall, {
    status: "rejected", updatedAt: serverTimestamp()
  }));
  await assertSucceeds(updateDoc(rejectedCall, {
    status: "rejected", rejectedAt: serverTimestamp(), updatedAt: serverTimestamp()
  }));
});

test("call duration is accepted only as a bounded number when ending an accepted call", async () => {
  await seedActiveSignalingCall("duration-validation-call");
  const db = env.authenticatedContext(ownerUid).firestore();
  const call = doc(db, "calls", "duration-validation-call");

  await assertFails(updateDoc(call, {
    durationSeconds: 42, updatedAt: serverTimestamp()
  }));
  await assertFails(updateDoc(call, {
    status: "ended", endedAt: serverTimestamp(), updatedAt: serverTimestamp(), durationSeconds: -1
  }));
  await assertFails(updateDoc(call, {
    status: "ended", endedAt: serverTimestamp(), updatedAt: serverTimestamp(), durationSeconds: 86401
  }));
  await assertFails(updateDoc(call, {
    status: "ended", endedAt: serverTimestamp(), updatedAt: serverTimestamp(), durationSeconds: "42"
  }));
  await assertSucceeds(updateDoc(call, {
    status: "ended", endedAt: serverTimestamp(), updatedAt: serverTimestamp(), durationSeconds: 42
  }));
});

test("blocked participants cannot create new calls in either direction", async () => {
  await seedBlockedConversation();
  const ownerDb = env.authenticatedContext(ownerUid).firestore();
  const strangerDb = env.authenticatedContext(strangerUid).firestore();
  const makeCall = (callerId, calleeId) => ({
    conversationId: "blocked-conversation", callerId, calleeId,
    callerName: callerId === ownerUid ? "Owner" : "Stranger",
    calleeName: calleeId === ownerUid ? "Owner" : "Stranger",
    participants: [ownerUid, strangerUid], callType: "voice",
    status: "ringing", createdAt: serverTimestamp()
  });
  await assertFails(setDoc(doc(ownerDb, "calls", "blocked-new-owner"), makeCall(ownerUid, strangerUid)));
  await assertFails(setDoc(doc(strangerDb, "calls", "blocked-new-stranger"), makeCall(strangerUid, ownerUid)));
});

test("blocked participant may end an existing ringing call but cannot alter call details", async () => {
  await seedBlockedConversation();
  await env.withSecurityRulesDisabled(async context => {
    await setDoc(doc(context.firestore(), "calls", "blocked-ringing-call"), {
      conversationId: "blocked-conversation", callerId: ownerUid, calleeId: strangerUid,
      callerName: "Owner", calleeName: "Stranger", participants: [ownerUid, strangerUid],
      callType: "voice", status: "ringing", createdAt: new Date()
    });
  });
  const db = env.authenticatedContext(strangerUid).firestore();
  const call = doc(db, "calls", "blocked-ringing-call");
  await assertFails(updateDoc(call, {
    callType: "video", updatedAt: serverTimestamp()
  }));
  await assertFails(updateDoc(call, {
    status: "ended", callType: "video",
    updatedAt: serverTimestamp(), endedAt: serverTimestamp()
  }));
  await assertSucceeds(updateDoc(call, {
    status: "ended", updatedAt: serverTimestamp(), endedAt: serverTimestamp()
  }));
});


test("blocked comment and repost owners cannot edit comments but can remove their own content", async () => {
  await env.withSecurityRulesDisabled(async context => {
    const db = context.firestore();
    await setDoc(doc(db, "posts", "block-test-post", "comments", "stranger-comment"), {
      authorId: strangerUid, authorName: "Stranger", authorPhoto: "",
      text: "Comment created before block", createdAt: new Date()
    });
    await setDoc(doc(db, "posts", "block-test-post", "reposts", strangerUid), {
      authorId: strangerUid, authorName: "Stranger", createdAt: new Date()
    });
  });
  const db = env.authenticatedContext(strangerUid).firestore();
  await assertFails(updateDoc(doc(db, "posts", "block-test-post", "comments", "stranger-comment"), {
    text: "Attempted edit after block"
  }));
  await assertSucceeds(deleteDoc(doc(db, "posts", "block-test-post", "comments", "stranger-comment")));
  await assertSucceeds(deleteDoc(doc(db, "posts", "block-test-post", "reposts", strangerUid)));
});


test("blocked user cannot save the blocked author's post", async () => {
  const db = env.authenticatedContext(strangerUid).firestore();
  await assertFails(updateDoc(doc(db, "posts", "block-test-post"), {
    savedBy: [strangerUid]
  }));
});

test("public profile rejects private email, phone, and residential address fields", async () => {
  const db = env.authenticatedContext("privacy-owner").firestore();
  await assertFails(setDoc(doc(db, "publicProfiles", "privacy-owner"), {
    userId: "privacy-owner",
    displayName: "Privacy Test",
    profilePhoto: "",
    coverPhoto: "",
    bio: "",
    updatedAt: serverTimestamp(),
    discoverable: true,
    email: "private@example.test",
    phoneNumber: "+15555550123",
    residentialAddress: "123 Private Street"
  }));
});

test("public profile rejects private registration details and visibility maps", async () => {
  const db = env.authenticatedContext("privacy-owner-2").firestore();
  await assertFails(setDoc(doc(db, "publicProfiles", "privacy-owner-2"), {
    userId: "privacy-owner-2",
    displayName: "Privacy Test",
    profilePhoto: "",
    coverPhoto: "",
    bio: "",
    updatedAt: serverTimestamp(),
    discoverable: true,
    registrationDetails: { residentialAddress: "Private address", religion: "Private value" },
    profileVisibility: { residentialAddress: "public", religion: "private" }
  }));
});

test("a user cannot list private user account documents", async () => {
  const db = env.authenticatedContext(strangerUid).firestore();
  await assertFails(getDocs(collection(db, "users")));
});

test("private registration details can be saved by the owner but not read by another user", async () => {
  const ownerDb = env.authenticatedContext("private-registration-owner").firestore();
  await assertSucceeds(setDoc(doc(ownerDb, "users", "private-registration-owner"), {
    uid: "private-registration-owner",
    email: "private@example.test",
    displayName: "Private Owner",
    phoneNumber: "+15555550123",
    authMethod: "phone",
    role: "customer",
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    registrationCompleted: true,
    registrationDetails: {
      residentialAddress: "Private residential address",
      religion: "Private preference",
      primarySchool: "Example Primary"
    },
    profileVisibility: {
      primarySchool: "private",
      religion: "private"
    }
  }));
  const strangerDb = env.authenticatedContext(strangerUid).firestore();
  await assertFails(getDoc(doc(strangerDb, "users", "private-registration-owner")));
});

test("new user account accepts valid email sign-up fields", async () => {
  const uid = "create-valid-email-user";
  const db = env.authenticatedContext(uid).firestore();
  await assertSucceeds(setDoc(doc(db, "users", uid), {
    uid, email: "valid@example.test", displayName: "Valid User",
    role: "customer", authMethod: "email",
    createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
    registrationCompleted: false
  }));
});

test("new user account rejects a non-string phone number", async () => {
  const uid = "create-invalid-phone-user";
  const db = env.authenticatedContext(uid).firestore();
  await assertFails(setDoc(doc(db, "users", uid), {
    uid, email: "valid@example.test", displayName: "Valid User",
    role: "customer", phoneNumber: 123456,
    createdAt: serverTimestamp(), updatedAt: serverTimestamp()
  }));
});

test("new user account rejects an unsupported authentication method", async () => {
  const uid = "create-invalid-auth-user";
  const db = env.authenticatedContext(uid).firestore();
  await assertFails(setDoc(doc(db, "users", uid), {
    uid, email: "valid@example.test", displayName: "Valid User",
    role: "customer", authMethod: "passwordless-admin",
    createdAt: serverTimestamp(), updatedAt: serverTimestamp()
  }));
});

test("new user account rejects a non-boolean registration completion value", async () => {
  const uid = "create-invalid-registration-user";
  const db = env.authenticatedContext(uid).firestore();
  await assertFails(setDoc(doc(db, "users", uid), {
    uid, email: "valid@example.test", displayName: "Valid User",
    role: "customer", registrationCompleted: "yes",
    createdAt: serverTimestamp(), updatedAt: serverTimestamp()
  }));
});

test("new user account rejects non-string email and display name", async () => {
  const uid = "create-invalid-identity-user";
  const db = env.authenticatedContext(uid).firestore();
  await assertFails(setDoc(doc(db, "users", uid), {
    uid, email: 123, displayName: false,
    role: "customer",
    createdAt: serverTimestamp(), updatedAt: serverTimestamp()
  }));
});

test("residential address and date of birth cannot be made public through profile visibility", async () => {
  const db = env.authenticatedContext("private-visibility-owner").firestore();
  await assertFails(setDoc(doc(db, "users", "private-visibility-owner"), {
    uid: "private-visibility-owner",
    email: "owner@example.test",
    displayName: "Private Visibility Owner",
    role: "customer",
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    registrationDetails: {
      residentialAddress: "Private residential address",
      dateOfBirth: "1990-01-01"
    },
    profileVisibility: {
      residentialAddress: "public",
      dateOfBirth: "public"
    }
  }));
});

test("notification records are readable only by their recipient", async () => {
  await env.withSecurityRulesDisabled(async context => {
    await setDoc(doc(context.firestore(), "notifications", "follow_test"), {
      recipientUid: "notification-recipient",
      actorUid: "notification-actor",
      actorName: "Test Actor",
      type: "follow",
      targetType: "user",
      targetId: "notification-recipient",
      createdAt: new Date(),
      readAt: null,
      schemaVersion: 1
    });
  });
  const recipientDb = env.authenticatedContext("notification-recipient").firestore();
  const ownQuery = query(collection(recipientDb, "notifications"), where("recipientUid", "==", "notification-recipient"));
  await assertSucceeds(getDocs(ownQuery));
  const strangerDb = env.authenticatedContext("notification-stranger").firestore();
  const strangerQuery = query(collection(strangerDb, "notifications"), where("recipientUid", "==", "notification-recipient"));
  await assertFails(getDocs(strangerQuery));
  await assertFails(getDoc(doc(strangerDb, "notifications", "follow_test")));
});

test("only the recipient can update notification readAt and clients cannot create notifications", async () => {
  await env.withSecurityRulesDisabled(async context => {
    await setDoc(doc(context.firestore(), "notifications", "follow_read_test"), {
      recipientUid: "notification-reader",
      actorUid: "notification-actor",
      actorName: "Test Actor",
      type: "follow",
      targetType: "user",
      targetId: "notification-reader",
      createdAt: new Date(),
      readAt: null,
      schemaVersion: 1
    });
    await setDoc(doc(context.firestore(), "notifications", "legacy_without_readAt"), {
      recipientUid: "notification-reader",
      actorUid: "legacy-actor",
      actorName: "Legacy Actor",
      type: "follow",
      targetType: "user",
      targetId: "notification-reader",
      createdAt: new Date(),
      schemaVersion: 1
    });
  });
  const recipientDb = env.authenticatedContext("notification-reader").firestore();
  const unreadQuery = query(collection(recipientDb, "notifications"), where("recipientUid", "==", "notification-reader"), where("readAt", "==", null));
  assert.equal((await getDocs(unreadQuery)).size, 1, "Firestore null equality excludes legacy documents where readAt is absent");
  await assertSucceeds(getDoc(doc(recipientDb, "notifications", "legacy_without_readAt")));
  await assertSucceeds(updateDoc(doc(recipientDb, "notifications", "follow_read_test"), { readAt: serverTimestamp() }));
  const secondDeviceDb = env.authenticatedContext("notification-reader").firestore();
  const secondDeviceUnread = query(collection(secondDeviceDb, "notifications"), where("recipientUid", "==", "notification-reader"), where("readAt", "==", null));
  assert.equal((await getDocs(secondDeviceUnread)).size, 0, "read state must synchronize across sessions");
  await assertFails(updateDoc(doc(recipientDb, "notifications", "follow_read_test"), { actorName: "Forged Actor" }));
  await assertFails(setDoc(doc(recipientDb, "notifications", "forged"), {
    recipientUid: "notification-reader", actorUid: "attacker", type: "follow"
  }));
  const strangerDb = env.authenticatedContext("notification-stranger-2").firestore();
  await assertFails(updateDoc(doc(strangerDb, "notifications", "follow_read_test"), { readAt: serverTimestamp() }));
});


test("business owner can read only their own verification application", async () => {
  const ownerDb = env.authenticatedContext(ownerUid).firestore();
  await assertSucceeds(getDoc(doc(ownerDb, "businessVerificationApplications", "biz-review-001")));
  const strangerDb = env.authenticatedContext(strangerUid).firestore();
  await assertFails(getDoc(doc(strangerDb, "businessVerificationApplications", "biz-review-001")));
});

test("verification applications cannot be written directly by owners or Admin clients", async () => {
  const ownerDb = env.authenticatedContext(ownerUid).firestore();
  await assertFails(updateDoc(doc(ownerDb, "businessVerificationApplications", "biz-review-001"), { status: "approved" }));
  await assertFails(deleteDoc(doc(ownerDb, "businessVerificationApplications", "biz-review-001")));
  const adminDb = env.authenticatedContext(adminUid).firestore();
  await assertFails(updateDoc(doc(adminDb, "businessVerificationApplications", "biz-review-001"), { status: "approved" }));
});

test("only Admin can enumerate verification applications", async () => {
  const ownerDb = env.authenticatedContext(ownerUid).firestore();
  await assertFails(getDocs(collection(ownerDb, "businessVerificationApplications")));
  const adminDb = env.authenticatedContext(adminUid).firestore();
  await assertSucceeds(getDocs(collection(adminDb, "businessVerificationApplications")));
});


test("verification audit events are Admin-readable and never client-writable", async () => {
  const ownerDb = env.authenticatedContext(ownerUid).firestore();
  await assertFails(getDoc(doc(ownerDb, "businessVerificationEvents", "event-review-001")));
  await assertFails(setDoc(doc(ownerDb, "businessVerificationEvents", "forged-event"), {
    eventType: "application_submitted", businessId: "biz-review-001", ownerId: ownerUid
  }));
  const adminDb = env.authenticatedContext(adminUid).firestore();
  await assertSucceeds(getDoc(doc(adminDb, "businessVerificationEvents", "event-review-001")));
  await assertFails(deleteDoc(doc(adminDb, "businessVerificationEvents", "event-review-001")));
});


test("public verification projection exposes only approved minimal status to active signed-in members", async () => {
  await env.withSecurityRulesDisabled(async context => {
    await setDoc(doc(context.firestore(), "publicVerificationStatus", "verified-member"), {
      status: "verified",
      source: "gbd-verification"
    });
    await setDoc(doc(context.firestore(), "publicVerificationStatus", "pending-member"), {
      status: "pending",
      source: "gbd-verification"
    });
    await setDoc(doc(context.firestore(), "publicVerificationStatus", "leaky-member"), {
      status: "verified",
      source: "gbd-verification",
      legalName: "Private Legal Name"
    });
  });
  const memberDb = env.authenticatedContext("verification-viewer").firestore();
  const publicDb = env.unauthenticatedContext().firestore();
  await assertSucceeds(getDoc(doc(memberDb, "publicVerificationStatus", "verified-member")));
  await assertSucceeds(getDoc(doc(publicDb, "publicVerificationStatus", "verified-member")));
  await assertFails(getDoc(doc(memberDb, "publicVerificationStatus", "pending-member")));
  await assertFails(getDoc(doc(publicDb, "publicVerificationStatus", "pending-member")));
  await assertFails(getDoc(doc(memberDb, "publicVerificationStatus", "leaky-member")));
  await assertFails(getDoc(doc(publicDb, "publicVerificationStatus", "leaky-member")));
  await assertFails(getDocs(collection(memberDb, "publicVerificationStatus")));
  await assertFails(getDocs(collection(publicDb, "publicVerificationStatus")));
});

test("clients including Admin browser sessions cannot write public verification status", async () => {
  const ownerDb = env.authenticatedContext("verification-owner").firestore();
  await assertFails(setDoc(doc(ownerDb, "publicVerificationStatus", "verification-owner"), {
    status: "verified",
    source: "gbd-verification"
  }));
  const adminDb = env.authenticatedContext(adminUid).firestore();
  await assertFails(setDoc(doc(adminDb, "publicVerificationStatus", adminUid), {
    status: "verified",
    source: "gbd-verification"
  }));
});


test("a participant cannot remove or replace the other participant's saved-message marker", async () => {
  await seedBlockedConversation();
  const strangerDb = env.authenticatedContext(strangerUid).firestore();
  const strangerMessage = doc(strangerDb, "conversations", "blocked-conversation", "messages", "old-message");
  await assertSucceeds(updateDoc(strangerMessage, { savedBy: [strangerUid] }));

  const ownerDb = env.authenticatedContext(ownerUid).firestore();
  const ownerMessage = doc(ownerDb, "conversations", "blocked-conversation", "messages", "old-message");
  await assertFails(updateDoc(ownerMessage, { savedBy: [] }));
  await assertFails(updateDoc(ownerMessage, { savedBy: [ownerUid] }));
  await assertSucceeds(getDoc(ownerMessage));
});


async function seedProfileUpdateAccount() {
  await env.withSecurityRulesDisabled(async context => {
    await setDoc(doc(context.firestore(), "users", "profile-update-owner"), {
      uid: "profile-update-owner",
      email: "owner@example.test",
      displayName: "Original Name",
      phoneNumber: "+2348000000000",
      authMethod: "email",
      role: "customer",
      createdAt: new Date("2026-01-01T00:00:00.000Z"),
      updatedAt: new Date(),
      registrationCompleted: true,
      registrationDetails: { country: "Nigeria" },
      profileVisibility: { country: "public" },
      blockedUsers: []
    });
  });
}

test("profile updates cannot change protected account identity and role fields", async () => {
  await seedProfileUpdateAccount();
  const db = env.authenticatedContext("profile-update-owner").firestore();
  const account = doc(db, "users", "profile-update-owner");
  await assertFails(updateDoc(account, { role: "admin", updatedAt: serverTimestamp() }));
  await assertFails(updateDoc(account, { uid: "different-uid", updatedAt: serverTimestamp() }));
  await assertFails(updateDoc(account, { email: "attacker@example.test", updatedAt: serverTimestamp() }));
  await assertFails(updateDoc(account, { createdAt: serverTimestamp(), updatedAt: serverTimestamp() }));
});

test("another user cannot update a private account profile", async () => {
  await seedProfileUpdateAccount();
  const strangerDb = env.authenticatedContext("profile-update-stranger").firestore();
  await assertFails(updateDoc(doc(strangerDb, "users", "profile-update-owner"), {
    displayName: "Unauthorized Change",
    updatedAt: serverTimestamp()
  }));
});

test("owners can still update legitimate profile fields", async () => {
  await seedProfileUpdateAccount();
  const db = env.authenticatedContext("profile-update-owner").firestore();
  await assertSucceeds(updateDoc(doc(db, "users", "profile-update-owner"), {
    displayName: "Updated Name",
    bio: "A valid profile biography",
    updatedAt: serverTimestamp()
  }));
});

test("profile updates reject a non-string phone number", async () => {
  await seedProfileUpdateAccount();
  const db = env.authenticatedContext("profile-update-owner").firestore();
  await assertFails(updateDoc(doc(db, "users", "profile-update-owner"), { phoneNumber: 12345, updatedAt: serverTimestamp() }));
});

test("profile updates reject a non-string authentication method", async () => {
  await seedProfileUpdateAccount();
  const db = env.authenticatedContext("profile-update-owner").firestore();
  await assertFails(updateDoc(doc(db, "users", "profile-update-owner"), { authMethod: { provider: "email" }, updatedAt: serverTimestamp() }));
});

test("profile updates reject a non-boolean registration completion value", async () => {
  await seedProfileUpdateAccount();
  const db = env.authenticatedContext("profile-update-owner").firestore();
  await assertFails(updateDoc(doc(db, "users", "profile-update-owner"), { registrationCompleted: "yes", updatedAt: serverTimestamp() }));
});

test("profile updates reject a non-string profile photo", async () => {
  await seedProfileUpdateAccount();
  const db = env.authenticatedContext("profile-update-owner").firestore();
  await assertFails(updateDoc(doc(db, "users", "profile-update-owner"), { profilePhoto: { url: "https://example.test/photo.jpg" }, updatedAt: serverTimestamp() }));
});

test("profile updates reject a non-string cover photo", async () => {
  await seedProfileUpdateAccount();
  const db = env.authenticatedContext("profile-update-owner").firestore();
  await assertFails(updateDoc(doc(db, "users", "profile-update-owner"), { coverPhoto: 42, updatedAt: serverTimestamp() }));
});

test("profile updates reject more than 10 gallery photos", async () => {
  await seedProfileUpdateAccount();
  const db = env.authenticatedContext("profile-update-owner").firestore();
  await assertFails(updateDoc(doc(db, "users", "profile-update-owner"), { photos: Array.from({ length: 11 }, (_, i) => "https://example.test/" + i), updatedAt: serverTimestamp() }));
});

test("profile updates accept GBD Cloudinary profile and cover photos and gallery entries", async () => {
  await seedProfileUpdateAccount();
  const db = env.authenticatedContext("profile-update-owner").firestore();
  const photo = "https://res.cloudinary.com/xx3luuyj/image/upload/v1234567890/global-business-directory/members/profile.jpg";
  await assertSucceeds(updateDoc(doc(db, "users", "profile-update-owner"), {
    profilePhoto: photo,
    coverPhoto: photo,
    photos: [photo, photo],
    updatedAt: serverTimestamp()
  }));
});

test("profile updates reject profile and cover photo URLs outside the GBD Cloudinary account", async () => {
  await seedProfileUpdateAccount();
  const db = env.authenticatedContext("profile-update-owner").firestore();
  await assertFails(updateDoc(doc(db, "users", "profile-update-owner"), {
    profilePhoto: "https://example.test/profile.jpg",
    updatedAt: serverTimestamp()
  }));
  await assertFails(updateDoc(doc(db, "users", "profile-update-owner"), {
    coverPhoto: "http://res.cloudinary.com/xx3luuyj/image/upload/cover.jpg",
    updatedAt: serverTimestamp()
  }));
});

test("profile updates preserve unchanged legacy photo URLs while editing other fields", async () => {
  await seedProfileUpdateAccount();
  const legacy = "https://old-cdn.example.test/member/legacy.jpg";
  await env.withSecurityRulesDisabled(async context => {
    await updateDoc(doc(context.firestore(), "users", "profile-update-owner"), {
      profilePhoto: legacy,
      coverPhoto: legacy,
      photos: [legacy]
    });
  });
  const db = env.authenticatedContext("profile-update-owner").firestore();
  await assertSucceeds(updateDoc(doc(db, "users", "profile-update-owner"), {
    displayName: "Updated Name",
    updatedAt: serverTimestamp()
  }));
  await assertFails(updateDoc(doc(db, "users", "profile-update-owner"), {
    profilePhoto: "https://attacker.example.test/new.jpg",
    updatedAt: serverTimestamp()
  }));
});

test("profile updates reject non-Cloudinary or non-string gallery entries", async () => {
  await seedProfileUpdateAccount();
  const db = env.authenticatedContext("profile-update-owner").firestore();
  await assertFails(updateDoc(doc(db, "users", "profile-update-owner"), {
    photos: ["https://res.cloudinary.com/other-account/image/upload/photo.jpg"],
    updatedAt: serverTimestamp()
  }));
  await assertFails(updateDoc(doc(db, "users", "profile-update-owner"), {
    photos: [123],
    updatedAt: serverTimestamp()
  }));
});

test("public profile updates preserve unchanged legacy photo URLs", async () => {
  const legacy = "https://old-cdn.example.test/member/legacy.jpg";
  await env.withSecurityRulesDisabled(async context => {
    await setDoc(doc(context.firestore(), "publicProfiles", "legacy-public-owner"), {
      userId: "legacy-public-owner",
      displayName: "Legacy Owner",
      profilePhoto: legacy,
      coverPhoto: legacy,
      photos: [legacy],
      bio: "",
      updatedAt: new Date(),
      discoverable: true
    });
  });
  const db = env.authenticatedContext("legacy-public-owner").firestore();
  await assertSucceeds(updateDoc(doc(db, "publicProfiles", "legacy-public-owner"), {
    displayName: "Updated Legacy Owner",
    updatedAt: serverTimestamp()
  }));
  await assertFails(updateDoc(doc(db, "publicProfiles", "legacy-public-owner"), {
    profilePhoto: "https://attacker.example.test/new.jpg",
    updatedAt: serverTimestamp()
  }));
});

test("public profile writes accept GBD Cloudinary photos and reject external photo URLs", async () => {
  const db = env.authenticatedContext("public-photo-owner").firestore();
  const photo = "https://res.cloudinary.com/xx3luuyj/image/upload/v1234567890/global-business-directory/members/profile.jpg";
  await assertSucceeds(setDoc(doc(db, "publicProfiles", "public-photo-owner"), {
    userId: "public-photo-owner",
    displayName: "Photo Owner",
    profilePhoto: photo,
    coverPhoto: "",
    bio: "",
    updatedAt: serverTimestamp(),
    discoverable: true
  }));
  await assertFails(setDoc(doc(db, "publicProfiles", "public-photo-external"), {
    userId: "public-photo-external",
    displayName: "External Photo",
    profilePhoto: "https://example.test/profile.jpg",
    coverPhoto: "",
    bio: "",
    updatedAt: serverTimestamp(),
    discoverable: true
  }));
});


async function seedMissedCallFixture(callStatus = "ended", accepted = false) {
  const caller = "missed-caller-001";
  const callee = "missed-callee-001";
  await env.withSecurityRulesDisabled(async context => {
    const db = context.firestore();
    for (const uid of [caller, callee]) {
      await setDoc(doc(db, "users", uid), {
        uid, role: "customer", blockedUsers: [], createdAt: new Date(), updatedAt: new Date()
      });
    }
    await setDoc(doc(db, "conversations", "missed-call-conversation"), {
      businessId: "", businessName: "", customerId: caller, customerName: "Caller",
      ownerId: callee, ownerName: "Callee", participants: [caller, callee],
      lastMessage: "", createdAt: new Date(), lastMessageAt: new Date()
    });
    const call = {
      conversationId: "missed-call-conversation", callerId: caller, calleeId: callee,
      callerName: "Caller", calleeName: "Callee", participants: [caller, callee],
      callType: "voice", status: callStatus, createdAt: new Date(), endedAt: new Date()
    };
    if (accepted) call.acceptedAt = new Date();
    await setDoc(doc(db, "calls", "missed-call-001"), call);
  });
  return { caller, callee };
}

function missedCallEvent(uid, peerName, direction = "callee") {
  return {
    senderId: uid, senderName: direction === "callee" ? "Callee" : "Caller",
    text: direction === "callee" ? "Missed voice call from Caller" : "You called Callee — no answer",
    callEvent: true, callAudienceUid: uid, callDirection: direction,
    callPeerName: peerName, callType: "voice", callStatus: "missed",
    callId: "missed-call-001", createdAt: serverTimestamp()
  };
}

test("callee can record a genuine unanswered call as missed", async () => {
  const { callee } = await seedMissedCallFixture();
  const db = env.authenticatedContext(callee).firestore();
  await assertSucceeds(setDoc(
    doc(db, "conversations", "missed-call-conversation", "messages", "call-missed-callee"),
    missedCallEvent(callee, "Caller", "callee")
  ));
});

test("caller cannot create a missed-call event for an unanswered call", async () => {
  const { caller } = await seedMissedCallFixture();
  const db = env.authenticatedContext(caller).firestore();
  await assertFails(setDoc(
    doc(db, "conversations", "missed-call-conversation", "messages", "call-missed-caller"),
    missedCallEvent(caller, "Callee", "caller")
  ));
});

test("an answered call cannot be recorded as missed", async () => {
  const { callee } = await seedMissedCallFixture("ended", true);
  const db = env.authenticatedContext(callee).firestore();
  await assertFails(setDoc(
    doc(db, "conversations", "missed-call-conversation", "messages", "call-missed-answered"),
    missedCallEvent(callee, "Caller", "callee")
  ));
});
