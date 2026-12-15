import { readFile } from "node:fs/promises";
import { after, before, beforeEach, test } from "node:test";
import { initializeTestEnvironment, assertSucceeds, assertFails } from "@firebase/rules-unit-testing";
import { ref, set, get } from "firebase/database";

let env;
before(async () => {
  env = await initializeTestEnvironment({
    projectId: "gbd-clean-rebuild-rules-test",
    database: { rules: await readFile(new URL("../../database.rules.json", import.meta.url), "utf8") }
  });
});
beforeEach(async () => env.clearDatabase());
after(async () => { if (env) await env.cleanup(); });

test("members can write and read only their own presence record", async () => {
  const alice = env.authenticatedContext("alice").database();
  const bob = env.authenticatedContext("bob").database();
  await assertSucceeds(set(ref(alice, "presence/alice"), { online: true, last_changed: 123 }));
  await assertSucceeds(get(ref(alice, "presence/alice")));
  await assertFails(get(ref(bob, "presence/alice")));
  await assertFails(set(ref(bob, "presence/alice"), { online: false, last_changed: 124 }));
});

test("online presence is readable by other members only when visibility is enabled", async () => {
  const alice = env.authenticatedContext("alice").database();
  const bob = env.authenticatedContext("bob").database();
  await assertSucceeds(set(ref(alice, "presence/alice"), { online: true, last_changed: 123 }));
  await assertSucceeds(set(ref(alice, "presenceSettings/alice"), { showOnlineStatus: true }));
  await assertSucceeds(get(ref(bob, "presence/alice")));
  await assertFails(get(ref(bob, "presenceSettings/alice")));
});

test("members can change only their own visibility preference", async () => {
  const alice = env.authenticatedContext("alice").database();
  const bob = env.authenticatedContext("bob").database();
  await assertSucceeds(set(ref(alice, "presenceSettings/alice"), { showOnlineStatus: false }));
  await assertFails(set(ref(bob, "presenceSettings/alice"), { showOnlineStatus: true }));
  await assertFails(get(ref(bob, "presenceSettings/alice")));
});

test("presence records reject invalid values and unexpected fields", async () => {
  const alice = env.authenticatedContext("alice").database();
  await assertFails(set(ref(alice, "presence/alice"), { online: "yes", last_changed: 123 }));
  await assertFails(set(ref(alice, "presence/alice"), { online: true, last_changed: "now" }));
  await assertFails(set(ref(alice, "presence/alice"), { online: true, last_changed: 123, extra: true }));
  await assertFails(set(ref(alice, "presenceSettings/alice"), { showOnlineStatus: "yes" }));
  await assertFails(set(ref(alice, "presenceSettings/alice"), { showOnlineStatus: true, extra: false }));
});

test("unauthenticated users cannot read or write presence", async () => {
  const guest = env.unauthenticatedContext().database();
  await assertFails(get(ref(guest, "presence/alice")));
  await assertFails(set(ref(guest, "presence/alice"), { online: true, last_changed: 123 }));
  await assertFails(set(ref(guest, "presenceSettings/alice"), { showOnlineStatus: true }));
});
