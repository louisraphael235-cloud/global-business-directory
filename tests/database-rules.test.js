import { readFile } from "node:fs/promises";
import { before, after, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { initializeTestEnvironment, assertSucceeds, assertFails } from "@firebase/rules-unit-testing";
import { ref, get, set } from "firebase/database";

const projectId = "gbd-rebuild";
let env;

before(async () => {
  const rules = await readFile(new URL("../database.rules.json", import.meta.url), "utf8");
  env = await initializeTestEnvironment({ projectId, database: { rules } });
});

after(async () => {
  await env.cleanup();
});

beforeEach(async () => {
  await env.clearDatabase();
  await env.withSecurityRulesDisabled(async context => {
    const db = context.database();
    await set(ref(db, "presence/owner-001"), { state: "online" });
    await set(ref(db, "presenceSettings/owner-001"), { visible: true });
  });
});

test("unauthenticated users cannot read presence", async () => {
  const db = env.unauthenticatedContext().database();
  await assertFails(get(ref(db, "presence/owner-001")));
});

test("signed-in users can read presence records", async () => {
  const db = env.authenticatedContext("viewer-001").database();
  await assertSucceeds(get(ref(db, "presence/owner-001")));
});

test("a user can write their own presence", async () => {
  const db = env.authenticatedContext("owner-001").database();
  await assertSucceeds(set(ref(db, "presence/owner-001"), { state: "online" }));
});

test("a user cannot write another user's presence", async () => {
  const db = env.authenticatedContext("attacker-001").database();
  await assertFails(set(ref(db, "presence/owner-001"), { state: "offline" }));
});

test("a user can read their own presence settings", async () => {
  const db = env.authenticatedContext("owner-001").database();
  await assertSucceeds(get(ref(db, "presenceSettings/owner-001")));
});

test("a user cannot read another user's presence settings", async () => {
  const db = env.authenticatedContext("viewer-001").database();
  await assertFails(get(ref(db, "presenceSettings/owner-001")));
});

test("a user can write their own presence settings", async () => {
  const db = env.authenticatedContext("owner-001").database();
  await assertSucceeds(set(ref(db, "presenceSettings/owner-001"), { visible: false }));
});

test("a user cannot write another user's presence settings", async () => {
  const db = env.authenticatedContext("attacker-001").database();
  await assertFails(set(ref(db, "presenceSettings/owner-001"), { visible: false }));
});
