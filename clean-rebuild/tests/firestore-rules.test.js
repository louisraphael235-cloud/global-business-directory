import { readFile } from "node:fs/promises";
import { after, before, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { initializeTestEnvironment, assertSucceeds, assertFails } from "@firebase/rules-unit-testing";
import { doc, setDoc, getDoc, collection, addDoc } from "firebase/firestore";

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
    status: "active", createdAt: new Date()
  }));
  await assertSucceeds(getDoc(doc(alice, "users/alice")));
  const bob = env.authenticatedContext("bob").firestore();
  await assertFails(getDoc(doc(bob, "users/alice")));
});

test("a member cannot create a user document for another UID", async () => {
  const alice = env.authenticatedContext("alice").firestore();
  await assertFails(setDoc(doc(alice, "users/bob"), {
    uid: "bob", displayName: "Impersonation", status: "active"
  }));
});

test("signed-in members can create public posts only as themselves", async () => {
  const alice = env.authenticatedContext("alice").firestore();
  await assertSucceeds(addDoc(collection(alice, "posts"), {
    authorId: "alice", authorName: "Alice", body: "Hello GBD",
    createdAt: new Date(), visibility: "public"
  }));
  await assertFails(addDoc(collection(alice, "posts"), {
    authorId: "bob", authorName: "Bob", body: "Spoofed post",
    createdAt: new Date(), visibility: "public"
  }));
});

test("business listings start pending and cannot be self-approved", async () => {
  const alice = env.authenticatedContext("alice").firestore();
  const listing = doc(alice, "businesses/test-business");
  await assertSucceeds(setDoc(listing, {
    ownerId: "alice", name: "Alice Shop", category: "Retail",
    country: "Nigeria", description: "Test listing",
    status: "pending", createdAt: new Date()
  }));
  await assertFails(setDoc(listing, {
    ownerId: "alice", name: "Alice Shop", category: "Retail",
    country: "Nigeria", description: "Test listing",
    status: "approved", createdAt: new Date()
  }));
});

test("disabled accounts cannot create posts", async () => {
  await env.withSecurityRulesDisabled(async context => {
    await setDoc(doc(context.firestore(), "accountControls/alice"), { status: "disabled" });
  });
  const alice = env.authenticatedContext("alice").firestore();
  await assertFails(addDoc(collection(alice, "posts"), {
    authorId: "alice", authorName: "Alice", body: "Should be blocked",
    createdAt: new Date(), visibility: "public"
  }));
});

test("email and Google sign-in profile writes match the allowed profile fields", async () => {
  const alice = env.authenticatedContext("alice").firestore();
  await assertSucceeds(setDoc(doc(alice, "users/alice"), {
    uid: "alice", displayName: "Alice", email: "alice@example.test",
    createdAt: new Date(), lastSeen: new Date(), status: "active"
  }));
  await assertSucceeds(setDoc(doc(alice, "users/alice"), {
    uid: "alice", displayName: "Alice Updated", email: "alice@example.test",
    lastSeen: new Date(), status: "active"
  }, { merge: true }));
  await assertSucceeds(setDoc(doc(alice, "publicProfiles/alice"), {
    uid: "alice", displayName: "Alice Updated", photoURL: "",
    updatedAt: new Date(), createdAt: new Date()
  }, { merge: true }));
  await assertSucceeds(setDoc(doc(alice, "publicProfiles/alice"), {
    uid: "alice", displayName: "Alice New Name", photoURL: "",
    updatedAt: new Date()
  }, { merge: true }));
});

test("business owners can edit listing details but cannot change ownership or approval", async () => {
  const alice = env.authenticatedContext("alice").firestore();
  const listing = doc(alice, "businesses/alice-shop");
  await assertSucceeds(setDoc(listing, {
    ownerId: "alice", name: "Alice Shop", category: "Retail",
    country: "Nigeria", description: "First description",
    status: "pending", createdAt: new Date()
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
    createdAt: new Date(), visibility: "public"
  }));
  await assertFails(setDoc(doc(bob, "posts/alice-post"), {
    authorId: "alice", authorName: "Alice", body: "Changed by Bob",
    createdAt: new Date(), visibility: "public"
  }, { merge: true }));
});
