import { readFile } from "node:fs/promises";
import { before, after, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import {
  initializeTestEnvironment,
  assertSucceeds,
  assertFails
} from "@firebase/rules-unit-testing";
import { doc, getDoc, setDoc, updateDoc, serverTimestamp } from "firebase/firestore";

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
  });
});

test("business owner can read their own private business record", async () => {
  const db = env.authenticatedContext(ownerUid).firestore();
  await assertSucceeds(getDoc(doc(db, "businesses", "biz-review-001")));
});

test("unrelated signed-in user cannot read a private business record", async () => {
  const db = env.authenticatedContext(strangerUid).firestore();
  await assertFails(getDoc(doc(db, "businesses", "biz-review-001")));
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

test("Admin can moderate listing status without granting a badge", async () => {
  const db = env.authenticatedContext(adminUid).firestore();
  await assertSucceeds(updateDoc(doc(db, "businesses", "biz-review-001"), {
    status: "rejected",
    updatedAt: serverTimestamp()
  }));
});
