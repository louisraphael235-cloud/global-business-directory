import test from "node:test";
import assert from "node:assert/strict";
import { isMissingReadAt, parseArgs, backfillMissingReadAt } from "../scripts/backfill-notification-read-at.js";

test("detects only documents with no readAt property", () => {
  assert.equal(isMissingReadAt({ recipientUid: "u1" }), true);
  assert.equal(isMissingReadAt({ readAt: null }), false);
  assert.equal(isMissingReadAt({ readAt: "existing timestamp" }), false);
  assert.equal(isMissingReadAt(null), false);
});

test("defaults to dry-run and requires explicit review project selection", () => {
  assert.deepEqual(parseArgs(["--project=gbd-rebuild"]), {
    projectId: "gbd-rebuild",
    apply: false
  });
  assert.deepEqual(parseArgs(["--project=gbd-rebuild", "--apply"]), {
    projectId: "gbd-rebuild",
    apply: true
  });
  assert.throws(() => parseArgs(["--project=global-business-director-7b2ee"]), /Unsupported project/);
  assert.throws(() => parseArgs(["--force"]), /Unsupported argument/);
  assert.throws(() => parseArgs(["--project=gbd-rebuild", "--project=gbd-rebuild"]), /only once/i);
  assert.throws(() => parseArgs([]), /Unsupported project/);
});

function makeFakeDb(initial, { beforeTransaction } = {}) {
  const records = new Map(Object.entries(initial).map(([id, data]) => [id, { ...data }]));
  let transactionCount = 0;
  const db = {
    collection(name) {
      assert.equal(name, "notifications");
      return {
        orderBy() {
          let pageSize = 200;
          let afterId = null;
          const query = {
            limit(size) { pageSize = size; return query; },
            startAfter(doc) { afterId = doc.id; return query; },
            async get() {
              const ids = [...records.keys()].sort().filter(id => afterId === null || id > afterId).slice(0, pageSize);
              const docs = ids.map(id => ({
                id,
                ref: { id },
                data: () => ({ ...records.get(id) })
              }));
              return { docs, size: docs.length, empty: docs.length === 0 };
            }
          };
          return query;
        }
      };
    },
    async runTransaction(callback) {
      transactionCount += 1;
      if (beforeTransaction) await beforeTransaction(records, transactionCount);
      const writes = [];
      const transaction = {
        async get(ref) {
          const data = records.get(ref.id);
          return { exists: data !== undefined, data: () => data ? { ...data } : undefined };
        },
        set(ref, value, options) { writes.push({ id: ref.id, value, options }); }
      };
      const result = await callback(transaction);
      for (const write of writes) {
        const current = records.get(write.id) || {};
        records.set(write.id, write.options?.merge ? { ...current, ...write.value } : { ...write.value });
      }
      return result;
    }
  };
  return { db, records, get transactionCount() { return transactionCount; } };
}

test("dry-run paginates all notification documents without opening transactions or writing", async () => {
  const fake = makeFakeDb({
    a: { recipientUid: "u1" },
    b: { readAt: null },
    c: { recipientUid: "u2" },
    d: { readAt: "existing" },
    e: { recipientUid: "u3" }
  });
  const result = await backfillMissingReadAt(fake.db, { pageSize: 2 });
  assert.deepEqual(result, { scanned: 5, missing: 3, updated: 0, mode: "dry-run" });
  assert.equal(fake.transactionCount, 0);
  assert.equal(Object.hasOwn(fake.records.get("a"), "readAt"), false);
  assert.equal(Object.hasOwn(fake.records.get("c"), "readAt"), false);
});

test("apply writes null only to missing readAt fields and preserves existing values", async () => {
  const fake = makeFakeDb({
    a: { recipientUid: "u1" },
    b: { readAt: null, keep: true },
    c: { readAt: "existing timestamp" },
    d: { recipientUid: "u2" }
  });
  const result = await backfillMissingReadAt(fake.db, { apply: true, pageSize: 2 });
  assert.deepEqual(result, { scanned: 4, missing: 2, updated: 2, mode: "apply" });
  assert.deepEqual(fake.records.get("a"), { recipientUid: "u1", readAt: null });
  assert.deepEqual(fake.records.get("b"), { readAt: null, keep: true });
  assert.deepEqual(fake.records.get("c"), { readAt: "existing timestamp" });
  assert.deepEqual(fake.records.get("d"), { recipientUid: "u2", readAt: null });
});

test("transaction recheck preserves a readAt value written concurrently", async () => {
  const fake = makeFakeDb(
    { a: { recipientUid: "u1" } },
    { beforeTransaction: async records => { records.set("a", { recipientUid: "u1", readAt: "newly-read" }); } }
  );
  const result = await backfillMissingReadAt(fake.db, { apply: true, pageSize: 1 });
  assert.deepEqual(result, { scanned: 1, missing: 1, updated: 0, mode: "apply" });
  assert.deepEqual(fake.records.get("a"), { recipientUid: "u1", readAt: "newly-read" });
});
