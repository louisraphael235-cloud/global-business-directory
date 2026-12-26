import { after, before, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { initializeTestEnvironment, assertFails, assertSucceeds } from "@firebase/rules-unit-testing";
import { ref, get, set, remove } from "firebase/database";
import fs from "node:fs";

const PROJECT_ID = "demo-gbd-presence-review";
let env;
before(async () => {
  env = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    database: { host: "127.0.0.1", port: 9002, rules: fs.readFileSync("database.rules.review-fixture.json", "utf8") }
  });
});
beforeEach(async () => { await env.clearDatabase(); });
after(async () => { await env?.cleanup(); });
const member = uid => env.authenticatedContext(uid).database();
const guest = () => env.unauthenticatedContext().database();

test("anonymous users cannot read presence", async () => {
  await assertFails(get(ref(guest(), "publicPresence/memberB")));
});
test("members can read another member's public projection", async () => {
  await env.withSecurityRulesDisabled(async context => {
    await set(ref(context.database(), "publicPresence/memberB"), { online: true, updatedAt: 123 });
  });
  const value = await assertSucceeds(get(ref(member("memberA"), "publicPresence/memberB")));
  assert.deepEqual(value.val(), { online: true, updatedAt: 123 });
});
test("members cannot read another member's private connections or settings", async () => {
  await env.withSecurityRulesDisabled(async context => {
    const db = context.database();
    await set(ref(db, "presence/memberB/connections/device1"), { state: "online", lastChanged: 123 });
    await set(ref(db, "presence/memberB/settings"), { showOnlineStatus: true });
  });
  await assertFails(get(ref(member("memberA"), "presence/memberB/connections")));
  await assertFails(get(ref(member("memberA"), "presence/memberB/settings")));
});
test("owner can manage only their own connection and preference", async () => {
  const db = member("memberA");
  await assertSucceeds(set(ref(db, "presence/memberA/connections/device1"), { state: "online", lastChanged: 123 }));
  await assertSucceeds(remove(ref(db, "presence/memberA/connections/device1")));
  await assertSucceeds(set(ref(db, "presence/memberA/settings"), { showOnlineStatus: false }));
  await assertFails(set(ref(db, "presence/memberB/settings"), { showOnlineStatus: false }));
});
test("clients cannot create, modify or delete public projections", async () => {
  const db = member("memberA");
  await assertFails(set(ref(db, "publicPresence/memberA"), { online: true, updatedAt: 123 }));
  await assertFails(remove(ref(db, "publicPresence/memberA")));
});
test("parent presence reads and writes remain denied", async () => {
  const db = member("memberA");
  await assertFails(get(ref(db, "presence")));
  await assertFails(get(ref(db, "presence/memberA")));
  await assertFails(set(ref(db, "presence/memberA"), { public: { online: true } }));
});
test("connection and preference schemas reject malformed and extra fields", async () => {
  const db = member("memberA");
  await assertFails(set(ref(db, "presence/memberA/connections/bad-state"), { state: "offline", lastChanged: 123 }));
  await assertFails(set(ref(db, "presence/memberA/connections/bad-time"), { state: "online", lastChanged: "later" }));
  await assertFails(set(ref(db, "presence/memberA/connections/extra-field"), { state: "online", lastChanged: 123, deviceName: "Phone" }));
  await assertFails(set(ref(db, "presence/memberA/settings"), { showOnlineStatus: "false" }));
  await assertFails(set(ref(db, "presence/memberA/settings"), { showOnlineStatus: true, privateNote: "extra" }));
});
