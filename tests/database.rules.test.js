import { after, before, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { initializeTestEnvironment, assertFails, assertSucceeds } from "@firebase/rules-unit-testing";
import { get, ref, set } from "firebase/database";

const projectId = "gbd-rebuild";
let env;

before(async () => {
  env = await initializeTestEnvironment({
    projectId,
    database: { rules: JSON.stringify((await import("../database.rules.json", { with: { type: "json" } })).default) }
  });
});

beforeEach(async () => {
  await env.clearDatabase();
  await env.withSecurityRulesDisabled(async context => {
    const db = context.database();
    await set(ref(db, "presence/alice"), { state: "online" });
    await set(ref(db, "presence/bob"), { state: "online" });
    await set(ref(db, "presenceSettings/bob"), { showOnlineStatus: true });
    await set(ref(db, "presenceAccess/alice/bob"), true);
  });
});

after(async () => {
  await env.cleanup();
});

test("users can read and write only their own presence", async () => {
  const alice = env.authenticatedContext("alice").database();
  await assertSucceeds(get(ref(alice, "presence/alice")));
  await assertSucceeds(set(ref(alice, "presence/alice/state"), "away"));
  await assertFails(get(ref(alice, "presence/bob")));
  await assertFails(set(ref(alice, "presence/bob/state"), "away"));
});

test("presence root enumeration is denied", async () => {
  const alice = env.authenticatedContext("alice").database();
  await assertFails(get(ref(alice, "presence")));
});

test("presence access grants cannot be read or changed by clients", async () => {
  const alice = env.authenticatedContext("alice").database();
  await assertFails(get(ref(alice, "presenceAccess/alice")));
  await assertFails(set(ref(alice, "presenceAccess/alice/bob"), false));
});

test("presence settings remain private to their owner", async () => {
  const alice = env.authenticatedContext("alice").database();
  const bob = env.authenticatedContext("bob").database();
  await assertFails(get(ref(alice, "presenceSettings/bob")));
  await assertSucceeds(get(ref(bob, "presenceSettings/bob")));
});

test("unauthenticated visitors cannot read another user's presence", async () => {
  const guest = env.unauthenticatedContext().database();
  await assertFails(get(ref(guest, "presence/alice")));
});
