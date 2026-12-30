import test from "node:test";
import assert from "node:assert/strict";
import { createAdminModerationHandler } from "../src/admin-moderation-callable.js";

const ADMIN = "XWHEYBX7B0TMLIAC2UPhghngLZH3";
class FakeHttpsError extends Error { constructor(code, message) { super(message); this.code = code; } }
function fixture(seed = {}) {
  const docs = new Map(Object.entries(seed));
  let id = 0;
  const firestore = {
    collection(name) {
      return { doc(key) { const idValue = key || "generated-" + (++id); return { id: idValue, key: name + "/" + idValue }; } };
    },
    async runTransaction(callback) {
      const writes = [];
      const tx = {
        async get(ref) {
          const value = docs.get(ref.key);
          return { exists: value !== undefined, get: key => value?.[key] };
        },
        update(ref, value) { writes.push(["update", ref.key, value]); },
        set(ref, value, options) { writes.push(["set", ref.key, value, options]); },
        create(ref, value) { writes.push(["create", ref.key, value]); },
        delete(ref) { writes.push(["delete", ref.key]); }
      };
      await callback(tx);
      for (const [kind, key, value] of writes) {
        if (kind === "update") docs.set(key, { ...docs.get(key), ...value });
        else if (kind === "set") docs.set(key, { ...(docs.get(key) || {}), ...value });
        else if (kind === "create") docs.set(key, value);
        else if (kind === "delete") docs.delete(key);
      }
    }
  };
  return { docs, firestore };
}
const make = f => createAdminModerationHandler({ firestore: f.firestore, FieldValue: { serverTimestamp: () => "SERVER_TIME" }, HttpsError: FakeHttpsError });

test("rejects callers who are not the designated administrator", async () => {
  const f = fixture();
  await assert.rejects(make(f)({ auth: { uid: "not-admin" }, data: { action: "business-status", targetId: "b1", status: "approved" } }), e => e.code === "permission-denied");
});

test("updates pending business and creates audit record in same transaction", async () => {
  const f = fixture({ "businesses/b1": { status: "pending", businessName: "Example" } });
  await make(f)({ auth: { uid: ADMIN, token: { email: "admin@example.test" } }, data: { action: "business-status", targetId: "b1", status: "approved" } });
  assert.equal(f.docs.get("businesses/b1").status, "approved");
  const audit = [...f.docs.entries()].find(([key]) => key.startsWith("adminActivity/"))?.[1];
  assert.equal(audit.adminUid, ADMIN);
  assert.equal(audit.details, "b1 · approved");
});

test("refuses a second decision after a business is no longer pending", async () => {
  const f = fixture({ "businesses/b1": { status: "approved" } });
  await assert.rejects(make(f)({ auth: { uid: ADMIN }, data: { action: "business-status", targetId: "b1", status: "rejected" } }), e => e.code === "failed-precondition");
});

test("support report updates reject unknown statuses", async () => {
  const f = fixture({ "supportReports/r1": { subject: "Help", status: "New" } });
  await assert.rejects(make(f)({ auth: { uid: ADMIN }, data: { action: "support-report-update", targetId: "r1", status: "Closed", adminNote: "" } }), e => e.code === "invalid-argument");
  assert.equal(f.docs.get("supportReports/r1").status, "New");
});

test("updates Community report and writes audit record atomically", async () => {
  const f = fixture({ "communityReports/c1": { status: "pending", reporterId: "member-1" } });
  await make(f)({ auth: { uid: ADMIN }, data: { action: "community-report-update", targetId: "c1", status: "resolved" } });
  assert.equal(f.docs.get("communityReports/c1").status, "resolved");
  assert.equal(f.docs.get("communityReports/c1").reviewedBy, ADMIN);
  assert.ok([...f.docs.keys()].some(key => key.startsWith("adminActivity/")));
});

test("updates messaging report and rejects invalid status", async () => {
  const f = fixture({ "reports/m1": { status: "new", reporterId: "member-1" } });
  await assert.rejects(make(f)({ auth: { uid: ADMIN }, data: { action: "messaging-report-update", targetId: "m1", status: "closed" } }), e => e.code === "invalid-argument");
  await make(f)({ auth: { uid: ADMIN }, data: { action: "messaging-report-update", targetId: "m1", status: "resolved", adminNote: "Reviewed." } });
  assert.equal(f.docs.get("reports/m1").status, "resolved");
  assert.equal(f.docs.get("reports/m1").adminNote, "Reviewed.");
});

test("account access block requires a matching account-deletion report", async () => {
  const f = fixture({ "supportReports/r1": { subject: "Account deletion request", reporterUid: "member-1", status: "New" } });
  await make(f)({ auth: { uid: ADMIN }, data: { action: "block-deletion-account", targetId: "r1", targetUid: "member-1" } });
  assert.equal(f.docs.get("accountControls/member-1").status, "disabled");
  assert.equal(f.docs.get("supportReports/r1").status, "Reviewing");
  assert.ok([...f.docs.keys()].some(key => key.startsWith("adminActivity/")));
});

test("community post removal and audit record are atomic", async () => {
  const f = fixture({ "communityPosts/p1": { userId: "member-1" } });
  await make(f)({ auth: { uid: ADMIN }, data: { action: "community-post-delete", targetId: "p1" } });
  assert.equal(f.docs.has("communityPosts/p1"), false);
  assert.ok([...f.docs.keys()].some(key => key.startsWith("adminActivity/")));
});

test("account access changes are trusted and audited", async () => {
  const f = fixture();
  await make(f)({ auth: { uid: ADMIN }, data: { action: "account-access", targetId: "member-1", status: "disabled" } });
  assert.equal(f.docs.get("accountControls/member-1").status, "disabled");
  assert.ok([...f.docs.keys()].some(key => key.startsWith("adminActivity/")));
});

test("category create validates input and writes audit", async () => {
  const f = fixture();
  await make(f)({ auth: { uid: ADMIN }, data: { action: "category-create", targetId: "cat1", name: "Food", description: "Places to eat" } });
  assert.equal(f.docs.get("directoryCategories/cat1").name, "Food");
  assert.ok([...f.docs.keys()].some(key => key.startsWith("adminActivity/")));
});

test("announcement create rejects invalid publication status", async () => {
  const f = fixture();
  await assert.rejects(make(f)({ auth: { uid: ADMIN }, data: { action: "announcement-create", targetId: "a1", title: "News", message: "Hello", status: "live" } }), e => e.code === "invalid-argument");
  assert.equal(f.docs.has("siteAnnouncements/a1"), false);
});

test("category update validates and changes only the requested category", async () => {
  const f = fixture({ "directoryCategories/cat1": { name: "Old", description: "Old description" } });
  await make(f)({ auth: { uid: ADMIN }, data: { action: "category-update", targetId: "cat1", name: "Food", description: "Places to eat" } });
  assert.equal(f.docs.get("directoryCategories/cat1").name, "Food");
  assert.equal(f.docs.get("directoryCategories/cat1").description, "Places to eat");
  assert.ok([...f.docs.keys()].some(key => key.startsWith("adminActivity/")));
});

test("category delete requires an existing category and is audited", async () => {
  const f = fixture({ "directoryCategories/cat1": { name: "Food" } });
  await make(f)({ auth: { uid: ADMIN }, data: { action: "category-delete", targetId: "cat1" } });
  assert.equal(f.docs.has("directoryCategories/cat1"), false);
  assert.ok([...f.docs.keys()].some(key => key.startsWith("adminActivity/")));
});

test("announcement update validates and records a status change", async () => {
  const f = fixture({ "siteAnnouncements/a1": { title: "News", message: "Hello", status: "draft" } });
  await make(f)({ auth: { uid: ADMIN }, data: { action: "announcement-update", targetId: "a1", status: "published" } });
  assert.equal(f.docs.get("siteAnnouncements/a1").status, "published");
  assert.ok([...f.docs.keys()].some(key => key.startsWith("adminActivity/")));
});

test("announcement delete requires an existing announcement and is audited", async () => {
  const f = fixture({ "siteAnnouncements/a1": { title: "News", message: "Hello", status: "draft" } });
  await make(f)({ auth: { uid: ADMIN }, data: { action: "announcement-delete", targetId: "a1" } });
  assert.equal(f.docs.has("siteAnnouncements/a1"), false);
  assert.ok([...f.docs.keys()].some(key => key.startsWith("adminActivity/")));
});

test("administrator cannot disable their own account through account access", async () => {
  const f = fixture();
  await assert.rejects(make(f)({ auth: { uid: ADMIN }, data: { action: "account-access", targetId: ADMIN, status: "disabled" } }), e => e.code === "invalid-argument");
  assert.equal(f.docs.has("accountControls/" + ADMIN), false);
});
