import { after, before, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { initializeTestEnvironment, assertFails, assertSucceeds } from "@firebase/rules-unit-testing";
import { ref, get, set, remove } from "firebase/database";
import fs from "node:fs";

const PROJECT_ID = "demo-gbd-rtdb-presence";
let env;

before(async () => {
  env = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    database: { host: "127.0.0.1", port: 9000, rules: fs.readFileSync("database.rules.review-fixture.json", "utf8") }
  });
});

beforeEach(async () => {
  await env.clearDatabase();
  await env.withSecurityRulesDisabled(async context => {
    const db = context.database();
    await set(ref(db, "presenceSettings/memberB"), { showOnlineStatus: true });
  });
});

after(async () => { await env?.cleanup(); });

const member = uid => env.authenticatedContext(uid).database();
const guest = () => env.unauthenticatedContext().database();

test("unauthenticated users cannot read presence or settings", async () => {
  await assertFails(get(ref(guest(), "presence/memberB")));
  await assertFails(get(ref(guest(), "presenceSettings/memberB")));
});

test("owner can read own presence and preference", async () => {
  await assertSucceeds(get(ref(member("memberB"), "presence/memberB")));
  await assertSucceeds(get(ref(member("memberB"), "presenceSettings/memberB")));
});

test("online presence is readable only when member enabled visibility", async () => {
  await assertSucceeds(get(ref(member("memberA"), "presence/memberB")));
  await env.withSecurityRulesDisabled(async context => {
    await set(ref(context.database(), "presenceSettings/memberB"), { showOnlineStatus: false });
  });
  await assertFails(get(ref(member("memberA"), "presence/memberB")));
  await assertSucceeds(get(ref(member("memberB"), "presence/memberB")));
});

test("member can create and remove an exact own connection record", async () => {
  const connection = ref(member("memberA"), "presence/memberA/connections/deviceOne");
  await assertSucceeds(set(connection, { state: "online", lastChanged: 1735000000000 }));
  await assertSucceeds(remove(connection));
});

test("member cannot write or delete another member connection", async () => {
  const connection = ref(member("memberA"), "presence/memberB/connections/deviceOne");
  await assertFails(set(connection, { state: "online", lastChanged: 1735000000000 }));
  await assertFails(remove(connection));
});

test("connection payload rejects extra fields, wrong state and nonnumeric timestamp", async () => {
  const db = member("memberA");
  await assertFails(set(ref(db, "presence/memberA/connections/extra"), {
    state: "online", lastChanged: 1735000000000, ipAddress: "203.0.113.5"
  }));
  await assertFails(set(ref(db, "presence/memberA/connections/wrong-state"), {
    state: "offline", lastChanged: 1735000000000
  }));
  await assertFails(set(ref(db, "presence/memberA/connections/bad-time"), {
    state: "online", lastChanged: "now"
  }));
});

test("owner can set boolean preference but cannot write malformed preference", async () => {
  const db = member("memberA");
  const setting = ref(db, "presenceSettings/memberA");
  await assertSucceeds(set(setting, { showOnlineStatus: false }));
  await assertSucceeds(set(setting, { showOnlineStatus: true }));
  await assertFails(set(setting, { showOnlineStatus: "false" }));
  await assertFails(set(setting, { showOnlineStatus: 1 }));
  await assertFails(set(setting, { showOnlineStatus: true, extra: "not allowed" }));
});

test("member cannot read or modify another member preference", async () => {
  const setting = ref(member("memberA"), "presenceSettings/memberB");
  await assertFails(get(setting));
  await assertFails(set(setting, { showOnlineStatus: false }));
});

test("multiple device connections coexist for the same owner", async () => {
  const db = member("memberA");
  await assertSucceeds(set(ref(db, "presence/memberA/connections/deviceOne"), {
    state: "online", lastChanged: 1735000000000
  }));
  await assertSucceeds(set(ref(db, "presence/memberA/connections/deviceTwo"), {
    state: "online", lastChanged: 1735000000001
  }));
  const snapshot = await assertSucceeds(get(ref(db, "presence/memberA/connections")));
  assert.equal(Object.keys(snapshot.val()).length, 2);
});
