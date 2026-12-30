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
    await set(ref(db, "presence/owner-001"), { connections: { c1: { state: "online" } } });
    await set(ref(db, "presenceSettings/owner-001"), { showOnlineStatus: true });
    await set(ref(db, "presenceAccess/friend-001/owner-001"), true);
  });
});

test("unauthenticated users cannot read presence", async () => {
  const db = env.unauthenticatedContext().database();
  await assertFails(get(ref(db, "presence/owner-001")));
});

test("strangers cannot read another user's presence", async () => {
  const db = env.authenticatedContext("viewer-001").database();
  await assertFails(get(ref(db, "presence/owner-001")));
});

test("legacy friend grant cannot bypass the fail-closed owner-only presence policy", async () => {
  const db = env.authenticatedContext("friend-001").database();
  await assertFails(get(ref(db, "presence/owner-001")));
});

test("owner can read and write own presence", async () => {
  const db = env.authenticatedContext("owner-001").database();
  await assertSucceeds(get(ref(db, "presence/owner-001")));
  await assertSucceeds(set(ref(db, "presence/owner-001/state"), "online"));
});

test("users cannot write another user's presence", async () => {
  const db = env.authenticatedContext("attacker-001").database();
  await assertFails(set(ref(db, "presence/owner-001/state"), "offline"));
});

test("friend presence stays denied under fail-closed rules when the owner opts out", async () => {
  await env.withSecurityRulesDisabled(async context => {
    await set(ref(context.database(), "presenceSettings/owner-001"), { showOnlineStatus: false });
  });
  const db = env.authenticatedContext("friend-001").database();
  await assertFails(get(ref(db, "presence/owner-001")));
});

test("friend cannot read presence after their grant is revoked", async () => {
  await env.withSecurityRulesDisabled(async context => {
    await set(ref(context.database(), "presenceAccess/friend-001/owner-001"), null);
  });
  const db = env.authenticatedContext("friend-001").database();
  await assertFails(get(ref(db, "presence/owner-001")));
});

test("users can read only their own presence settings", async () => {
  const owner = env.authenticatedContext("owner-001").database();
  const stranger = env.authenticatedContext("viewer-001").database();
  await assertSucceeds(get(ref(owner, "presenceSettings/owner-001")));
  await assertFails(get(ref(stranger, "presenceSettings/owner-001")));
});

test("clients cannot create or modify presence access grants", async () => {
  const db = env.authenticatedContext("friend-001").database();
  await assertFails(set(ref(db, "presenceAccess/friend-001/owner-001"), true));
});

test("clients cannot enumerate the global presence collection", async () => {
  const db = env.authenticatedContext("friend-001").database();
  await assertFails(get(ref(db, "presence")));
});


test("users cannot read another viewer's presence access list", async () => {
  const db = env.authenticatedContext("intruder-001").database();
  await assertFails(get(ref(db, "presenceAccess/friend-001")));
  await assertFails(get(ref(db, "presenceAccess/friend-001/owner-001")));
});

test("users cannot write another user's presence settings", async () => {
  const db = env.authenticatedContext("attacker-001").database();
  await assertFails(set(ref(db, "presenceSettings/owner-001/showOnlineStatus"), false));
});

test("owner can read and update only their own online-status preference", async () => {
  const owner = env.authenticatedContext("owner-001").database();
  await assertSucceeds(get(ref(owner, "presenceSettings/owner-001")));
  await assertSucceeds(set(ref(owner, "presenceSettings/owner-001"), { showOnlineStatus: false }));
  await assertFails(get(ref(owner, "presenceSettings/friend-001")));
});

test("clients cannot write the presence root", async () => {
  const db = env.authenticatedContext("owner-001").database();
  await assertFails(set(ref(db, "presence"), { attacker: { state: "online" } }));
});

test("clients cannot write the presence access root", async () => {
  const db = env.authenticatedContext("friend-001").database();
  await assertFails(set(ref(db, "presenceAccess"), { "friend-001": { "owner-001": true } }));
});
