import { readFile } from "node:fs/promises";
import { after, before, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { initializeTestEnvironment, assertSucceeds, assertFails } from "@firebase/rules-unit-testing";
import { doc, setDoc, getDoc, collection, addDoc, deleteDoc, updateDoc, serverTimestamp } from "firebase/firestore";

let env;
before(async () => {
  env = await initializeTestEnvironment({
    projectId: "gbd-clean-rebuild-rules-test",
    firestore: { rules: await readFile(new URL("../firestore.rules", import.meta.url), "utf8") }
  });
});
beforeEach(async () => env.clearFirestore());
after(async () => { if (env) await env.cleanup(); });

test("a member can create and read only their own private user document", async () => {
  const alice = env.authenticatedContext("alice").firestore();
  await assertSucceeds(setDoc(doc(alice, "users/alice"), {
    uid: "alice", displayName: "Alice", email: "alice@example.test",
    status: "active", createdAt: serverTimestamp()
  }));
  await assertSucceeds(getDoc(doc(alice, "users/alice")));
  const bob = env.authenticatedContext("bob").firestore();
  await assertFails(getDoc(doc(bob, "users/alice")));
});

test("suspended members cannot update their private or public profile", async () => {
  await env.withSecurityRulesDisabled(async context => {
    const db = context.firestore();
    await setDoc(doc(db, "accountControls/alice"), { status: "disabled" });
    await setDoc(doc(db, "users/alice"), { uid: "alice", displayName: "Alice", status: "active" });
    await setDoc(doc(db, "publicProfiles/alice"), { uid: "alice", displayName: "Alice" });
  });
  const alice = env.authenticatedContext("alice").firestore();
  await assertFails(updateDoc(doc(alice, "users/alice"), { displayName: "Changed" }));
  await assertFails(updateDoc(doc(alice, "publicProfiles/alice"), { displayName: "Changed" }));
});

test("a member cannot create a user document for another UID", async () => {
  const alice = env.authenticatedContext("alice").firestore();
  await assertFails(setDoc(doc(alice, "users/bob"), {
    uid: "bob", displayName: "Impersonation", status: "active"
  }));
});

test("members can follow and unfollow another member but cannot impersonate or self-follow", async () => {
  const alice = env.authenticatedContext("alice").firestore();
  await assertSucceeds(setDoc(doc(alice,"follows/alice__bob"),{
    followerId:"alice",followingId:"bob",createdAt:serverTimestamp()
  }));
  await assertFails(setDoc(doc(alice,"follows/alice__alice"),{
    followerId:"alice",followingId:"alice",createdAt:serverTimestamp()
  }));
  await assertFails(setDoc(doc(alice,"follows/alice__mallory"),{
    followerId:"mallory",followingId:"alice",createdAt:serverTimestamp()
  }));
  await assertSucceeds(deleteDoc(doc(alice,"follows/alice__bob")));
});

test("signed-in members can create public posts only as themselves", async () => {
  const alice = env.authenticatedContext("alice").firestore();
  await assertSucceeds(addDoc(collection(alice, "posts"), {
    authorId: "alice", authorName: "Alice", body: "Hello GBD",
    createdAt: serverTimestamp(), visibility: "public"
  }));
  await assertFails(addDoc(collection(alice, "posts"), {
    authorId: "bob", authorName: "Bob", body: "Spoofed post",
    createdAt: serverTimestamp(), visibility: "public"
  }));
});

test("business owners can attach up to ten secure Cloudinary photos to pending listings", async () => {
  const alice = env.authenticatedContext("alice").firestore();
  const url = i => "https://res.cloudinary.com/xx3luuyj/image/upload/v1/gbd/users/alice/photo-" + i + ".jpg";
  await assertSucceeds(addDoc(collection(alice, "businesses"), {
    ownerId: "alice", name: "Photo Shop", category: "Retail",
    country: "Nigeria", description: "Ten photo test", status: "pending",
    photoUrls: Array.from({ length: 10 }, (_, i) => url(i)), createdAt: serverTimestamp()
  }));
  await assertFails(addDoc(collection(alice, "businesses"), {
    ownerId: "alice", name: "Too Many", category: "Retail",
    country: "Nigeria", description: "Eleven photo test", status: "pending",
    photoUrls: Array.from({ length: 11 }, (_, i) => url(i)), createdAt: serverTimestamp()
  }));
  await assertFails(addDoc(collection(alice, "businesses"), {
    ownerId: "alice", name: "External Photo", category: "Retail",
    country: "Nigeria", description: "External URL", status: "pending",
    photoUrls: ["https://evil.example/photo.jpg"], createdAt: serverTimestamp()
  }));
});

test("business listings start pending and cannot be self-approved", async () => {
  const alice = env.authenticatedContext("alice").firestore();
  const listing = doc(alice, "businesses/test-business");
  await assertSucceeds(setDoc(listing, {
    ownerId: "alice", name: "Alice Shop", category: "Retail",
    country: "Nigeria", description: "Test listing",
    status: "pending", createdAt: serverTimestamp()
  }));
  await assertFails(setDoc(listing, {
    ownerId: "alice", name: "Alice Shop", category: "Retail",
    country: "Nigeria", description: "Test listing",
    status: "approved", createdAt: serverTimestamp()
  }));
});

test("members can publish up to four approved Cloudinary post photos", async () => {
  const alice = env.authenticatedContext("alice").firestore();
  const photos = [
    "https://res.cloudinary.com/xx3luuyj/image/upload/v1/gbd/users/alice/a.jpg",
    "https://res.cloudinary.com/xx3luuyj/image/upload/v1/gbd/users/alice/b.jpg"
  ];
  await assertSucceeds(addDoc(collection(alice, "posts"), {
    authorId: "alice", authorName: "Alice", body: "Photo post",
    photoUrls: photos, createdAt: serverTimestamp(), visibility: "public"
  }));
  await assertFails(addDoc(collection(alice, "posts"), {
    authorId: "alice", authorName: "Alice", body: "External image",
    photoUrls: ["https://evil.example/a.jpg"], createdAt: serverTimestamp(), visibility: "public"
  }));
  await assertFails(addDoc(collection(alice, "posts"), {
    authorId: "alice", authorName: "Alice", body: "Too many photos",
    photoUrls: Array(5).fill("https://res.cloudinary.com/xx3luuyj/image/upload/v1/gbd/users/alice/a.jpg"),
    createdAt: serverTimestamp(), visibility: "public"
  }));
});

test("disabled accounts cannot create posts", async () => {
  await env.withSecurityRulesDisabled(async context => {
    await setDoc(doc(context.firestore(), "accountControls/alice"), { status: "disabled" });
  });
  const alice = env.authenticatedContext("alice").firestore();
  await assertFails(addDoc(collection(alice, "posts"), {
    authorId: "alice", authorName: "Alice", body: "Should be blocked",
    createdAt: serverTimestamp(), visibility: "public"
  }));
});

test("email and Google sign-in profile writes match the allowed profile fields", async () => {
  const alice = env.authenticatedContext("alice").firestore();
  await assertSucceeds(setDoc(doc(alice, "users/alice"), {
    uid: "alice", displayName: "Alice", email: "alice@example.test",
    createdAt: serverTimestamp(), lastSeen: serverTimestamp(), status: "active"
  }));
  await assertSucceeds(setDoc(doc(alice, "users/alice"), {
    uid: "alice", displayName: "Alice Updated", email: "alice@example.test",
    lastSeen: serverTimestamp(), status: "active"
  }, { merge: true }));
  await assertSucceeds(setDoc(doc(alice, "publicProfiles/alice"), {
    uid: "alice", displayName: "Alice Updated", photoURL: "",
    updatedAt: serverTimestamp(), createdAt: serverTimestamp()
  }, { merge: true }));
  await assertSucceeds(setDoc(doc(alice, "publicProfiles/alice"), {
    uid: "alice", displayName: "Alice New Name", photoURL: "",
    updatedAt: serverTimestamp()
  }, { merge: true }));
});

test("business owners can edit listing details but cannot change ownership or approval", async () => {
  const alice = env.authenticatedContext("alice").firestore();
  const listing = doc(alice, "businesses/alice-shop");
  await assertSucceeds(setDoc(listing, {
    ownerId: "alice", name: "Alice Shop", category: "Retail",
    country: "Nigeria", description: "First description",
    status: "pending", createdAt: serverTimestamp()
  }));
  await assertSucceeds(setDoc(listing, {
    name: "Alice Shop Updated", description: "Updated description"
  }, { merge: true }));
  await assertFails(setDoc(listing, { ownerId: "bob" }, { merge: true }));
  await assertFails(setDoc(listing, { status: "approved" }, { merge: true }));
});

test("members cannot edit another member's post", async () => {
  const alice = env.authenticatedContext("alice").firestore();
  const bob = env.authenticatedContext("bob").firestore();
  const post = doc(alice, "posts/alice-post");
  await assertSucceeds(setDoc(post, {
    authorId: "alice", authorName: "Alice", body: "Original post",
    createdAt: serverTimestamp(), visibility: "public"
  }));
  await assertFails(setDoc(doc(bob, "posts/alice-post"), {
    authorId: "alice", authorName: "Alice", body: "Changed by Bob",
    createdAt: serverTimestamp(), visibility: "public"
  }, { merge: true }));
});

test("members can review approved businesses with one-to-five-star ratings only", async () => {
  const alice = env.authenticatedContext("alice").firestore();
  await env.withSecurityRulesDisabled(async context => {
    await setDoc(doc(context.firestore(), "businesses/shop-1"), {ownerId:"owner",name:"Shop",status:"approved"});
    await setDoc(doc(context.firestore(), "businesses/shop-pending"), {ownerId:"owner",name:"Pending",status:"pending"});
  });
  await assertSucceeds(addDoc(collection(alice,"businessReviews"),{businessId:"shop-1",authorId:"alice",rating:5,text:"Excellent service",createdAt:serverTimestamp()}));
  await assertFails(addDoc(collection(alice,"businessReviews"),{businessId:"shop-1",authorId:"alice",rating:6,text:"Invalid rating",createdAt:serverTimestamp()}));
  await assertFails(addDoc(collection(alice,"businessReviews"),{businessId:"shop-pending",authorId:"alice",rating:4,text:"Not approved",createdAt:serverTimestamp()}));
});

test("only the two conversation participants can read a private conversation", async () => {
  const alice = env.authenticatedContext("alice").firestore();
  const bob = env.authenticatedContext("bob").firestore();
  const mallory = env.authenticatedContext("mallory").firestore();
  const conversation = doc(alice, "conversations/alice-bob");
  await assertSucceeds(setDoc(conversation, {
    participants: ["alice", "bob"], createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
    lastMessage: "", lastMessageAt: serverTimestamp()
  }));
  await assertSucceeds(getDoc(doc(bob, "conversations/alice-bob")));
  await assertFails(getDoc(doc(mallory, "conversations/alice-bob")));
  await assertFails(setDoc(doc(mallory, "conversations/mallory-alice"), {
    participants: ["alice", "bob"], createdAt: serverTimestamp()
  }));
});

test("only conversation participants can send messages as themselves", async () => {
  const alice = env.authenticatedContext("alice").firestore();
  const bob = env.authenticatedContext("bob").firestore();
  const mallory = env.authenticatedContext("mallory").firestore();
  await env.withSecurityRulesDisabled(async context => {
    await setDoc(doc(context.firestore(), "conversations/alice-bob"), {
      participants: ["alice", "bob"], createdAt: serverTimestamp()
    });
  });
  const aliceMessage = doc(alice, "conversations/alice-bob/messages/message-1");
  await assertSucceeds(setDoc(aliceMessage, {
    senderId: "alice", text: "Hello", type: "text", createdAt: serverTimestamp()
  }));
  await assertFails(setDoc(doc(alice, "conversations/alice-bob/messages/spoof"), {
    senderId: "bob", text: "Impersonating Bob", type: "text", createdAt: serverTimestamp()
  }));
  await assertFails(setDoc(doc(mallory, "conversations/alice-bob/messages/intruder"), {
    senderId: "mallory", text: "I should not be here", type: "text", createdAt: serverTimestamp()
  }));
  await assertSucceeds(getDoc(doc(bob, "conversations/alice-bob/messages/message-1")));
  await assertFails(getDoc(doc(mallory, "conversations/alice-bob/messages/message-1")));
});


test("conversation participants can send Cloudinary image messages but not arbitrary media URLs", async () => {
  const alice = env.authenticatedContext("alice").firestore();
  await env.withSecurityRulesDisabled(async context => {
    await setDoc(doc(context.firestore(), "conversations/alice-bob"), {
      participants: ["alice", "bob"], createdAt: serverTimestamp()
    });
  });
  await assertSucceeds(setDoc(doc(alice, "conversations/alice-bob/messages/photo"), {
    senderId: "alice", type: "image", text: "photo.jpg",
    mediaUrl: "https://res.cloudinary.com/xx3luuyj/image/upload/v123/gbd/users/alice/photo.jpg",
    publicId: "gbd/users/alice/photo-123", createdAt: serverTimestamp()
  }));
  await assertFails(setDoc(doc(alice, "conversations/alice-bob/messages/external"), {
    senderId: "alice", type: "image", text: "photo.jpg",
    mediaUrl: "https://evil.example/photo.jpg",
    publicId: "gbd/users/alice/photo-456", createdAt: serverTimestamp()
  }));
});

test("conversation participants can send valid Cloudinary voice messages", async () => {
  const alice = env.authenticatedContext("alice").firestore();
  await env.withSecurityRulesDisabled(async context => {
    await setDoc(doc(context.firestore(), "conversations/alice-bob"), {
      participants: ["alice", "bob"], createdAt: serverTimestamp()
    });
  });
  await assertSucceeds(setDoc(doc(alice, "conversations/alice-bob/messages/voice"), {
    senderId: "alice", type: "audio", text: "Voice message",
    mediaUrl: "https://res.cloudinary.com/xx3luuyj/video/upload/v123/gbd/users/alice/voice.webm",
    publicId: "gbd/users/alice/voice-123", createdAt: serverTimestamp()
  }));
  await assertFails(setDoc(doc(alice, "conversations/alice-bob/messages/bad-voice"), {
    senderId: "alice", type: "audio", text: "Voice message",
    mediaUrl: "https://evil.example/voice.webm",
    publicId: "gbd/users/alice/voice-456", createdAt: serverTimestamp()
  }));
});

test("a sender can edit only message text or delete their own message", async () => {
  const alice = env.authenticatedContext("alice").firestore();
  const bob = env.authenticatedContext("bob").firestore();
  await env.withSecurityRulesDisabled(async context => {
    await setDoc(doc(context.firestore(), "conversations/alice-bob"), {
      participants: ["alice", "bob"], createdAt: serverTimestamp()
    });
  });
  const message = doc(alice, "conversations/alice-bob/messages/owned");
  await assertSucceeds(setDoc(message, {
    senderId: "alice", text: "Original", type: "text", createdAt: serverTimestamp()
  }));
  await assertSucceeds(setDoc(message, { text: "Edited" }, { merge: true }));
  await assertFails(setDoc(message, { senderId: "bob" }, { merge: true }));
  await assertFails(setDoc(message, { type: "image" }, { merge: true }));
  await assertFails(setDoc(doc(bob, "conversations/alice-bob/messages/owned"), {
    text: "Changed by Bob"
  }, { merge: true }));
  await assertSucceeds((await import("firebase/firestore")).deleteDoc(message));
});


test("typing indicators are private to participants and each member can change only their own status", async () => {
  const alice = env.authenticatedContext("alice").firestore();
  const bob = env.authenticatedContext("bob").firestore();
  const mallory = env.authenticatedContext("mallory").firestore();
  await env.withSecurityRulesDisabled(async context => {
    await setDoc(doc(context.firestore(), "conversations/alice-bob"), {
      participants: ["alice", "bob"], createdAt: serverTimestamp()
    });
  });
  const aliceTyping = doc(alice, "conversations/alice-bob/typing/alice");
  await assertSucceeds(setDoc(aliceTyping, { typing: true, updatedAt: serverTimestamp() }));
  await assertSucceeds(getDoc(doc(bob, "conversations/alice-bob/typing/alice")));
  await assertFails(getDoc(doc(mallory, "conversations/alice-bob/typing/alice")));
  await assertFails(setDoc(doc(alice, "conversations/alice-bob/typing/bob"), {
    typing: true, updatedAt: serverTimestamp()
  }));
  await assertFails(setDoc(aliceTyping, { typing: true, secret: "extra", updatedAt: serverTimestamp() }, { merge: true }));
  await assertSucceeds(setDoc(aliceTyping, { typing: false, updatedAt: serverTimestamp() }, { merge: true }));
});

test("only admins can approve or reject business listings", async () => {
  await env.withSecurityRulesDisabled(async context => {
    await setDoc(doc(context.firestore(), "businesses/pending-shop"), {
      ownerId: "owner", name: "Pending Shop", status: "pending", createdAt: serverTimestamp()
    });
  });
  const member = env.authenticatedContext("member").firestore();
  await assertFails(updateDoc(doc(member, "businesses/pending-shop"), { status: "approved" }));
  const adminDb = env.authenticatedContext("admin", { admin: true }).firestore();
  await assertSucceeds(updateDoc(doc(adminDb, "businesses/pending-shop"), {
    status: "approved", reviewedBy: "admin", reviewedAt: serverTimestamp(), verified: true
  }));
  await assertFails(updateDoc(doc(adminDb, "businesses/pending-shop"), {
    name: "Tampered by admin"
  }));
});

test("admins can verify approved businesses but members cannot change verification", async () => {
  await env.withSecurityRulesDisabled(async context => {
    await setDoc(doc(context.firestore(), "businesses/approved-shop"), {
      ownerId: "owner", name: "Approved Shop", status: "approved", verified: false
    });
  });
  const member=env.authenticatedContext("member").firestore();
  await assertFails(updateDoc(doc(member,"businesses/approved-shop"),{verified:true}));
  const adminDb=env.authenticatedContext("admin",{admin:true}).firestore();
  await assertSucceeds(updateDoc(doc(adminDb,"businesses/approved-shop"),{
    verified:true,verificationUpdatedBy:"admin",verificationUpdatedAt:serverTimestamp()
  }));
});
test("only admins can suspend and restore member access", async () => {
  const member=env.authenticatedContext("member").firestore();
  await assertFails(setDoc(doc(member,"accountControls/member"),{
    status:"disabled",updatedBy:"member",updatedAt:serverTimestamp()
  }));
  const adminDb=env.authenticatedContext("admin",{admin:true}).firestore();
  await assertSucceeds(setDoc(doc(adminDb,"accountControls/member"),{
    status:"disabled",updatedBy:"admin",updatedAt:serverTimestamp()
  }));
  await assertSucceeds(setDoc(doc(adminDb,"accountControls/member"),{
    status:"active",updatedBy:"admin",updatedAt:serverTimestamp()
  }));
  await assertFails(setDoc(doc(adminDb,"accountControls/member"),{
    status:"disabled",updatedBy:"admin",updatedAt:serverTimestamp(),extra:"not allowed"
  }));
});

test("a follower can notify the followed member but cannot forge a follow alert", async () => {
  const alice=env.authenticatedContext("alice").firestore();
  await assertSucceeds(setDoc(doc(alice,"follows/alice__bob"),{followerId:"alice",followingId:"bob",createdAt:serverTimestamp()}));
  await assertSucceeds(addDoc(collection(alice,"notifications/bob/items"),{
    type:"follow",title:"New follower",body:"Alice followed you",actorId:"alice",
    sourceId:"alice__bob",createdAt:serverTimestamp(),read:false
  }));
  await assertFails(addDoc(collection(alice,"notifications/mallory/items"),{
    type:"follow",title:"Fake",body:"Forged",actorId:"alice",
    sourceId:"alice__bob",createdAt:serverTimestamp(),read:false
  }));
});
test("a conversation participant can notify only the other participant about an existing message", async () => {
  const alice=env.authenticatedContext("alice").firestore();
  await env.withSecurityRulesDisabled(async context=>{
    const db=context.firestore();
    await setDoc(doc(db,"conversations/alice__bob"),{participants:["alice","bob"]});
  });
  await assertSucceeds(setDoc(doc(alice,"conversations/alice__bob/messages/msg-1"),{
    senderId:"alice",text:"Hello",type:"text",createdAt:serverTimestamp()
  }));
  await assertSucceeds(addDoc(collection(alice,"notifications/bob/items"),{
    type:"message",title:"New message",body:"Hello",actorId:"alice",
    sourceId:"alice__bob",messageId:"msg-1",createdAt:serverTimestamp(),read:false
  }));
  await assertFails(addDoc(collection(alice,"notifications/mallory/items"),{
    type:"message",title:"Forged",body:"No",actorId:"alice",
    sourceId:"alice__bob",messageId:"msg-1",createdAt:serverTimestamp(),read:false
  }));
});
test("only admins can create business or missed-call notifications", async () => {
  await env.withSecurityRulesDisabled(async context=>{
    await setDoc(doc(context.firestore(),"businesses/shop"),{ownerId:"owner",status:"approved"});
  });
  const member=env.authenticatedContext("member").firestore();
  await assertFails(addDoc(collection(member,"notifications/owner/items"),{
    type:"business",title:"Approved",body:"Your business is approved",actorId:"member",
    sourceId:"shop",createdAt:serverTimestamp(),read:false
  }));
  const adminDb=env.authenticatedContext("admin",{admin:true}).firestore();
  await assertSucceeds(addDoc(collection(adminDb,"notifications/owner/items"),{
    type:"business",title:"Approved",body:"Your business is approved",actorId:"admin",
    sourceId:"shop",createdAt:serverTimestamp(),read:false
  }));
  await assertFails(addDoc(collection(member,"notifications/owner/items"),{
    type:"missed_call",title:"Missed call",body:"Call missed",actorId:"member",
    createdAt:serverTimestamp(),read:false
  }));
});

test("members can submit reports about existing users, businesses, posts, and another participant's message", async () => {
  await env.withSecurityRulesDisabled(async context => {
    const db=context.firestore();
    await setDoc(doc(db,"publicProfiles/bob"),{uid:"bob",displayName:"Bob"});
    await setDoc(doc(db,"businesses/shop"),{ownerId:"bob",name:"Bob Shop",status:"approved"});
    await setDoc(doc(db,"posts/bob-post"),{authorId:"bob",body:"Post",visibility:"public"});
    await setDoc(doc(db,"conversations/alice-bob"),{participants:["alice","bob"]});
    await setDoc(doc(db,"conversations/alice-bob/messages/bob-message"),{senderId:"bob",type:"text",text:"Hello",createdAt:serverTimestamp()});
  });
  const alice=env.authenticatedContext("alice").firestore();
  const submit=async (id,data)=>assertSucceeds(setDoc(doc(alice,"supportReports/"+id),{
    reporterId:"alice",reason:"spam",details:"Please review",status:"open",createdAt:serverTimestamp(),...data
  }));
  await submit("user-report",{targetType:"user",targetId:"bob"});
  await submit("business-report",{targetType:"business",targetId:"shop"});
  await submit("post-report",{targetType:"post",targetId:"bob-post"});
  await submit("message-report",{targetType:"message",targetId:"bob-message",conversationId:"alice-bob"});
});

test("members cannot create forged, self-targeted, malformed, or nonexistent reports", async () => {
  await env.withSecurityRulesDisabled(async context => {
    const db=context.firestore();
    await setDoc(doc(db,"publicProfiles/alice"),{uid:"alice",displayName:"Alice"});
    await setDoc(doc(db,"publicProfiles/bob"),{uid:"bob",displayName:"Bob"});
    await setDoc(doc(db,"businesses/alice-shop"),{ownerId:"alice",name:"Alice Shop",status:"approved"});
    await setDoc(doc(db,"posts/alice-post"),{authorId:"alice",body:"My post",visibility:"public"});
    await setDoc(doc(db,"conversations/alice-bob"),{participants:["alice","bob"]});
    await setDoc(doc(db,"conversations/alice-bob/messages/alice-message"),{senderId:"alice",type:"text",text:"Mine"});
  });
  const alice=env.authenticatedContext("alice").firestore();
  const base={reporterId:"alice",reason:"spam",details:"",status:"open",createdAt:serverTimestamp()};
  await assertFails(setDoc(doc(alice,"supportReports/self-user"),{...base,targetType:"user",targetId:"alice"}));
  await assertFails(setDoc(doc(alice,"supportReports/self-business"),{...base,targetType:"business",targetId:"alice-shop"}));
  await assertFails(setDoc(doc(alice,"supportReports/self-post"),{...base,targetType:"post",targetId:"alice-post"}));
  await assertFails(setDoc(doc(alice,"supportReports/self-message"),{...base,targetType:"message",targetId:"alice-message",conversationId:"alice-bob"}));
  await assertFails(setDoc(doc(alice,"supportReports/missing"),{...base,targetType:"user",targetId:"nobody"}));
  await assertFails(setDoc(doc(alice,"supportReports/bad-reason"),{...base,targetType:"user",targetId:"bob",reason:"not-a-reason"}));
  await assertFails(setDoc(doc(alice,"supportReports/forged"),{...base,targetType:"user",targetId:"bob",reporterId:"mallory"}));
  await assertFails(setDoc(doc(alice,"supportReports/extra-field"),{...base,targetType:"user",targetId:"bob",admin:true}));
  await assertFails(setDoc(doc(alice,"supportReports/oversized"),{...base,targetType:"user",targetId:"bob",details:"x".repeat(1001)}));
});

test("only the reporter and an active admin can read a report; other members cannot", async () => {
  await env.withSecurityRulesDisabled(async context => {
    const db=context.firestore();
    await setDoc(doc(db,"publicProfiles/bob"),{uid:"bob"});
    await setDoc(doc(db,"supportReports/report-1"),{
      reporterId:"alice",targetType:"user",targetId:"bob",reason:"spam",details:"Review",
      status:"open",createdAt:serverTimestamp()
    });
  });
  const alice=env.authenticatedContext("alice").firestore();
  const bob=env.authenticatedContext("bob").firestore();
  const adminDb=env.authenticatedContext("admin",{admin:true}).firestore();
  await assertSucceeds(getDoc(doc(alice,"supportReports/report-1")));
  await assertFails(getDoc(doc(bob,"supportReports/report-1")));
  await assertSucceeds(getDoc(doc(adminDb,"supportReports/report-1")));
});

test("only admins can move an open report through moderation states", async () => {
  await env.withSecurityRulesDisabled(async context => {
    await setDoc(doc(context.firestore(),"supportReports/report-1"),{
      reporterId:"alice",targetType:"user",targetId:"bob",reason:"spam",details:"",
      status:"open",createdAt:serverTimestamp()
    });
  });
  const member=env.authenticatedContext("member").firestore();
  const adminDb=env.authenticatedContext("admin",{admin:true}).firestore();
  const report=doc(adminDb,"supportReports/report-1");
  await assertFails(updateDoc(doc(member,"supportReports/report-1"),{
    status:"resolved",moderatorId:"member",moderatorNote:"Done",reviewedAt:serverTimestamp()
  }));
  await assertFails(updateDoc(report,{status:"resolved",moderatorId:"admin",moderatorNote:"No timestamp"}));
  await assertFails(updateDoc(report,{status:"resolved",moderatorId:"admin",moderatorNote:"",reviewedAt:serverTimestamp(),reporterId:"admin"}));
  await assertSucceeds(updateDoc(report,{status:"reviewing",moderatorId:"admin",moderatorNote:"Review started",reviewedAt:serverTimestamp()}));
  await assertSucceeds(updateDoc(report,{status:"resolved",moderatorId:"admin",moderatorNote:"Action completed",reviewedAt:serverTimestamp()}));
  await assertFails(updateDoc(report,{status:"dismissed",moderatorId:"admin",moderatorNote:"Reopen closed report",reviewedAt:serverTimestamp()}));
  await assertFails(deleteDoc(report));
});

test("suspended administrators cannot read or moderate reports", async () => {
  await env.withSecurityRulesDisabled(async context => {
    const db=context.firestore();
    await setDoc(doc(db,"accountControls/admin"),{status:"disabled"});
    await setDoc(doc(db,"supportReports/report-1"),{
      reporterId:"alice",targetType:"user",targetId:"bob",reason:"spam",details:"",
      status:"open",createdAt:serverTimestamp()
    });
  });
  const adminDb=env.authenticatedContext("admin",{admin:true}).firestore();
  await assertFails(getDoc(doc(adminDb,"supportReports/report-1")));
  await assertFails(updateDoc(doc(adminDb,"supportReports/report-1"),{
    status:"resolved",moderatorId:"admin",moderatorNote:"",reviewedAt:serverTimestamp()
  }));
});
