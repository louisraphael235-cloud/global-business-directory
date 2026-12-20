import fs from "node:fs";
import test, { before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { initializeTestEnvironment, assertSucceeds, assertFails } from "@firebase/rules-unit-testing";
import { doc, getDoc, setDoc, serverTimestamp } from "firebase/firestore";

const projectId = "gbd-core-access-emulator";
const rulesPath = new URL("../firestore.rules.candidate", import.meta.url);
const rules = fs.readFileSync(rulesPath, "utf8");
const adminUid = "XWHEYBX7B0TMLIAC2UPhghngLZH3";
let env;

before(async () => {
  env = await initializeTestEnvironment({ projectId, firestore: { rules } });
});
after(async () => { await env?.cleanup(); });
beforeEach(async () => { await env.clearFirestore(); });

async function seedUser(uid, extra = {}) {
  await env.withSecurityRulesDisabled(async context => {
    await setDoc(doc(context.firestore(), `users/${uid}`), {
      uid, email: `${uid}@example.test`, displayName: uid,
      role: "customer", createdAt: new Date(), updatedAt: new Date(), ...extra
    });
  });
}

test("a signed-in member can read their own private user document", async () => {
  await seedUser("member-a");
  const db = env.authenticatedContext("member-a").firestore();
  const result = await assertSucceeds(getDoc(doc(db, "users/member-a")));
  assert.equal(result.data().uid, "member-a");
});

test("a regular member cannot read another member's private user document", async () => {
  await seedUser("member-a");
  const db = env.authenticatedContext("member-b").firestore();
  await assertFails(getDoc(doc(db, "users/member-a")));
});

test("the configured administrator can read another member's private user document", async () => {
  await seedUser("member-a");
  const db = env.authenticatedContext(adminUid).firestore();
  await assertSucceeds(getDoc(doc(db, "users/member-a")));
});

test("a disabled account cannot read its own private user document", async () => {
  await seedUser("disabled-member");
  await env.withSecurityRulesDisabled(async context => {
    await setDoc(doc(context.firestore(), "accountControls/disabled-member"), {
      uid: "disabled-member", status: "disabled", reason: "test",
      disabledBy: adminUid, updatedAt: new Date()
    });
  });
  const db = env.authenticatedContext("disabled-member").firestore();
  await assertFails(getDoc(doc(db, "users/disabled-member")));
});

test("a signed-in active member can read a public profile", async () => {
  await env.withSecurityRulesDisabled(async context => {
    await setDoc(doc(context.firestore(), "publicProfiles/member-a"), {
      userId: "member-a", displayName: "Member A", profilePhoto: "",
      coverPhoto: "", bio: "", updatedAt: new Date()
    });
  });
  const db = env.authenticatedContext("member-b").firestore();
  const result = await assertSucceeds(getDoc(doc(db, "publicProfiles/member-a")));
  assert.equal(result.data().userId, "member-a");
});

test("an unauthenticated visitor cannot read a public profile", async () => {
  await env.withSecurityRulesDisabled(async context => {
    await setDoc(doc(context.firestore(), "publicProfiles/member-a"), {
      userId: "member-a", displayName: "Member A", profilePhoto: "",
      coverPhoto: "", bio: "", updatedAt: new Date()
    });
  });
  await assertFails(getDoc(doc(env.unauthenticatedContext().firestore(), "publicProfiles/member-a")));
});

test("a member cannot create a private user record for another UID", async () => {
  const db = env.authenticatedContext("member-a").firestore();
  await assertFails(setDoc(doc(db, "users/member-b"), {
    uid: "member-b", email: "member-b@example.test", displayName: "Member B",
    role: "customer", createdAt: serverTimestamp(), updatedAt: serverTimestamp()
  }));
});

test("a member cannot delete their private user document", async () => {
  await seedUser("member-a");
  const db = env.authenticatedContext("member-a").firestore();
  const { deleteDoc } = await import("firebase/firestore");
  await assertFails(deleteDoc(doc(db, "users/member-a")));
});
