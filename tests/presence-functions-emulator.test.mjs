import { after, before, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { initializeTestEnvironment } from "@firebase/rules-unit-testing";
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
const dbFor = uid => env.authenticatedContext(uid).database();
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
async function waitFor(path, predicate, timeoutMs = 10_000) {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    const snapshot = await get(ref(dbFor("memberA"), path));
    if (predicate(snapshot)) return snapshot;
    await pause(100);
  }
  throw new Error(`Timed out waiting for ${path}`);
}

test("Functions maintain public projection from current private state", async () => {
  const db = dbFor("memberA");
  const publicPath = "publicPresence/memberA";
  const first = ref(db, "presence/memberA/connections/deviceOne");
  await set(first, { state: "online", lastChanged: Date.now() });
  let snapshot = await waitFor(publicPath, value => value.exists() && value.val()?.online === true);
  assert.deepEqual(Object.keys(snapshot.val()).sort(), ["online", "revision", "updatedAt"]);

  await set(ref(db, "presence/memberA/settings"), { showOnlineStatus: false });
  await waitFor(publicPath, value => value.exists() && value.val()?.online === false);
  await set(ref(db, "presence/memberA/settings"), { showOnlineStatus: true });
  snapshot = await waitFor(publicPath, value => value.exists() && value.val()?.online === true);
  const beforeDisconnect = snapshot.val().revision;

  const second = ref(db, "presence/memberA/connections/deviceTwo");
  await set(second, { state: "online", lastChanged: Date.now() });
  snapshot = await waitFor(publicPath, value => value.exists() && value.val()?.revision > beforeDisconnect);
  const beforeFirstDisconnect = snapshot.val().revision;
  await remove(first);
  snapshot = await waitFor(publicPath, value =>
    value.exists() && value.val()?.revision > beforeFirstDisconnect && value.val()?.online === true
  );
  await remove(second);
  await waitFor(publicPath, value => value.exists() && value.val()?.online === false);
});
