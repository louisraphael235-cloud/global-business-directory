import { after, before, test } from "node:test";
import { strict as assert } from "node:assert";
import { readFile } from "node:fs/promises";
import { initializeTestEnvironment, assertFails } from "@firebase/rules-unit-testing";
import { ref, uploadBytes, getBytes } from "firebase/storage";

const projectId = "gbd-rebuild";
let testEnv;

before(async () => {
  testEnv = await initializeTestEnvironment({
    projectId,
    storage: {
      host: "127.0.0.1",
      port: 9199,
      rules: await readFile("storage.rules.review", "utf8")
    }
  });
});

after(async () => {
  await testEnv?.cleanup();
});

test("unauthenticated clients cannot upload private evidence", async () => {
  const storage = testEnv.unauthenticatedContext().storage();
  await assertFails(uploadBytes(ref(storage, "business-verification/evidence/test.pdf"), new Uint8Array([1, 2, 3])));
});

test("authenticated owners cannot upload until trusted evidence workflow is implemented", async () => {
  const storage = testEnv.authenticatedContext("owner-123").storage();
  await assertFails(uploadBytes(ref(storage, "business-verification/owner-123/test.pdf"), new Uint8Array([1, 2, 3])));
});

test("authenticated clients cannot read private evidence", async () => {
  const storage = testEnv.authenticatedContext("reviewer-123").storage();
  await assertFails(getBytes(ref(storage, "business-verification/owner-123/test.pdf")));
});
