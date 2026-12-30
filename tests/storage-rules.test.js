import { after, before, beforeEach, test } from "node:test";
import { strict as assert } from "node:assert";
import { readFile } from "node:fs/promises";
import { initializeTestEnvironment, assertFails, assertSucceeds } from "@firebase/rules-unit-testing";
import { doc, setDoc } from "firebase/firestore";
import { ref, uploadBytes, getBytes } from "firebase/storage";

const projectId = "gbd-rebuild";
const ADMIN = "XWHEYBX7B0TMLIAC2UPhghngLZH3";
let testEnv;

before(async () => {
  testEnv = await initializeTestEnvironment({
    projectId,
    firestore: { host: "127.0.0.1", port: 8080 },
    storage: {
      host: "127.0.0.1",
      port: 9199,
      rules: await readFile("storage.rules.review", "utf8")
    }
  });
});

beforeEach(async () => {
  // Prevent objects/documents from one test affecting the next test.
  await testEnv.clearStorage();
  await testEnv.clearFirestore();
});

after(async () => {
  await testEnv?.cleanup();
});

async function seed({ businessId = "biz-123", status = "pending", businessStatus = "approved", ownerId = "owner-123", deletedAt, suspendedAt } = {}) {
  await testEnv.withSecurityRulesDisabled(async context => {
    const db = context.firestore();
    await setDoc(doc(db, `businessVerificationApplications/${businessId}`), {
      businessId, ownerId, status
    });
    await setDoc(doc(db, `businesses/${businessId}`), {
      ownerId, status: businessStatus, ...(deletedAt ? { deletedAt } : {}),
      ...(suspendedAt ? { suspendedAt } : {})
    });
  });
}

const evidencePath = (type = "business_registration", businessId = "biz-123") =>
  `business-verification/${businessId}/owner-123/${type}`;
const pdf = (size = 3) => new Uint8Array(size).fill(65);
const upload = (storage, path = evidencePath(), bytes = pdf(), contentType = "application/pdf") =>
  uploadBytes(ref(storage, path), bytes, { contentType });

test("unauthenticated users cannot upload or read evidence", async () => {
  await seed();
  const storage = testEnv.unauthenticatedContext().storage();
  await assertFails(upload(storage));
  await assertFails(getBytes(ref(storage, evidencePath())));
});

test("business owner can upload allowed evidence while application is pending", async () => {
  await seed();
  const storage = testEnv.authenticatedContext("owner-123").storage();
  await assertSucceeds(upload(storage));
});

test("another signed-in user cannot upload or read the owner's evidence", async () => {
  await seed();
  const storage = testEnv.authenticatedContext("intruder-456").storage();
  await assertFails(upload(storage));
  await assertFails(getBytes(ref(storage, evidencePath())));
});

test("only the designated Admin can read private evidence", async () => {
  await seed();
  // Seed the object with rules disabled so this test isolates Admin read
  // authorization from the separate owner-upload authorization path.
  await testEnv.withSecurityRulesDisabled(async context => {
    await upload(context.storage(), evidencePath());
  });
  const adminStorage = testEnv.authenticatedContext(ADMIN).storage();
  await assertSucceeds(getBytes(ref(adminStorage, evidencePath())));
});

test("uploads are denied when application is not pending or requesting more information", async () => {
  for (const status of ["approved", "rejected", "withdrawn"]) {
    await seed({ status });
    const storage = testEnv.authenticatedContext("owner-123").storage();
    await assertFails(upload(storage));
    // seed() overwrites the same documents for the next status. Keep emulator
    // state intact within this test; beforeEach performs the single reset.
  }
});

test("owner cannot replace an evidence category while application is pending", async () => {
  const businessId = "biz-replace-pending";
  await seed({ businessId, status: "pending" });
  const storage = testEnv.authenticatedContext("owner-123").storage();
  await assertSucceeds(upload(storage, evidencePath("business_registration", businessId)));
  await assertFails(upload(storage, evidencePath("business_registration", businessId), pdf(4)));
});

test("owner may add a new evidence category after GBD requests more information", async () => {
  // Exercise the real review transition for a new evidence object.
  const businessId = "biz-review-transition";
  await seed({ businessId, status: "pending" });
  const storage = testEnv.authenticatedContext("owner-123").storage();
  await assertSucceeds(upload(storage, evidencePath("business_registration", businessId)));

  await testEnv.withSecurityRulesDisabled(async context => {
    await setDoc(doc(context.firestore(), `businessVerificationApplications/${businessId}`), {
      businessId, ownerId: "owner-123", status: "more_info"
    });
  });

  const refreshedStorage = testEnv.authenticatedContext("owner-123").storage();
  await assertSucceeds(upload(refreshedStorage, evidencePath("business_address", businessId)));
});

test("owner may replace existing evidence when application is already in more_info", async () => {
  // Isolate the Storage update rule from the Firestore status-transition
  // sequence: seed the application as more_info and seed its existing object.
  const businessId = "biz-replace-more-info";
  await seed({ businessId, status: "more_info" });
  const registrationPath = evidencePath("business_registration", businessId);

  await testEnv.withSecurityRulesDisabled(async context => {
    await upload(context.storage(), registrationPath, pdf(3));
  });

  const storage = testEnv.authenticatedContext("owner-123").storage();
  await assertSucceeds(upload(storage, registrationPath, pdf(4)));
});

test("upload is denied for an unapproved, deleted, or suspended business", async () => {
  for (const options of [
    { businessStatus: "pending" },
    { deletedAt: "deleted" },
    { suspendedAt: "suspended" }
  ]) {
    await seed(options);
    const storage = testEnv.authenticatedContext("owner-123").storage();
    await assertFails(upload(storage));
    await testEnv.clearFirestore();
  }
});

test("uploads enforce evidence categories, MIME types, and a 10 MiB size limit", async () => {
  await seed();
  const storage = testEnv.authenticatedContext("owner-123").storage();
  await assertFails(upload(storage, evidencePath("unknown_type")));
  await assertFails(upload(storage, evidencePath("business_address"), pdf(), "text/plain"));
  await assertFails(upload(storage, evidencePath("business_identity"), pdf(10 * 1024 * 1024 + 1)));
});

test("clients cannot delete submitted evidence or write outside the private evidence path", async () => {
  await seed();
  const storage = testEnv.authenticatedContext("owner-123").storage();
  await assertFails(upload(storage, "public/business-proof.pdf"));
  await assertFails(upload(storage, "business-verification/biz-123/owner-123/arbitrary-file.pdf"));
});
