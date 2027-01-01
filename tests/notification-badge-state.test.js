import test from "node:test";
import assert from "node:assert/strict";
import { countUnreadNotificationDocs } from "../notification-badge-state.js";

test("counts only unread notification documents", () => {
  const docs = [
    { data: () => ({ readAt: null }) },
    { data: () => ({ readAt: null }) },
    { data: () => ({ readAt: { toMillis: () => 123 } }) }
  ];
  assert.equal(countUnreadNotificationDocs(docs), 2);
});

test("treats missing readAt as unread for legacy notification records", () => {
  assert.equal(countUnreadNotificationDocs([{ readAt: undefined }, { readAt: 1 }]), 1);
});

test("returns zero for empty or invalid snapshots", () => {
  assert.equal(countUnreadNotificationDocs([]), 0);
  assert.equal(countUnreadNotificationDocs(null), 0);
});
