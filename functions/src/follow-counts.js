import { FieldValue } from "firebase-admin/firestore";

export function normalizeFollow(data) {
  if (!data || typeof data.followerId !== "string" || !data.followerId ||
      typeof data.targetId !== "string" || !data.targetId ||
      !["user", "business"].includes(data.targetType) ||
      data.followerId === data.targetId) return null;
  return { followerId: data.followerId, targetId: data.targetId, targetType: data.targetType };
}
function identity(edge) { return edge ? [edge.followerId, edge.targetType, edge.targetId].join("|") : ""; }

export function followCountDeltas(previous, current) {
  const oldEdge = normalizeFollow(previous);
  const newEdge = normalizeFollow(current);
  if (identity(oldEdge) === identity(newEdge)) return [];
  const changes = [];
  const add = (edge, amount) => {
    if (!edge) return;
    if (edge.targetType === "user") {
      changes.push({ path: `publicConnectionStats/${edge.targetId}`, field: "followersCount", amount });
      changes.push({ path: `publicConnectionStats/${edge.followerId}`, field: "followingCount", amount });
    } else {
      changes.push({ path: `publicBusinessStats/${edge.targetId}`, field: "followersCount", amount });
    }
  };
  add(oldEdge, -1);
  add(newEdge, 1);
  return changes;
}

/** Reconcile a follow edge against its current document; duplicate/stale events converge safely. */
export async function synchronizeFollowCount(db, followId) {
  if (!db || typeof followId !== "string" || !followId) throw new TypeError("Firestore and follow ID are required");
  const followRef = db.doc(`follows/${followId}`);
  const edgeRef = db.doc(`followCountEdges/${followId}`);
  return db.runTransaction(async transaction => {
    const [followSnapshot, edgeSnapshot] = await Promise.all([transaction.get(followRef), transaction.get(edgeRef)]);
    const previous = edgeSnapshot.exists && edgeSnapshot.get("active") === true ? normalizeFollow(edgeSnapshot.data()) : null;
    const current = followSnapshot.exists ? normalizeFollow(followSnapshot.data()) : null;
    const changes = followCountDeltas(previous, current);
    if (!changes.length) {
      if (!edgeSnapshot.exists && current) transaction.set(edgeRef, { ...current, active: true, updatedAt: FieldValue.serverTimestamp() });
      return { changed: false, countersUpdated: 0 };
    }
    const grouped = new Map();
    for (const change of changes) {
      const item = grouped.get(change.path) || {};
      item[change.field] = (item[change.field] || 0) + change.amount;
      grouped.set(change.path, item);
    }
    const refs = [...grouped.keys()].map(path => db.doc(path));
    const snapshots = await Promise.all(refs.map(documentRef => transaction.get(documentRef)));
    refs.forEach((documentRef, index) => {
      const existing = snapshots[index].exists ? snapshots[index].data() : {};
      const update = { updatedAt: FieldValue.serverTimestamp() };
      for (const [field, amount] of Object.entries(grouped.get(documentRef.path))) {
        update[field] = Math.max(0, Number(existing[field] || 0) + amount);
      }
      transaction.set(documentRef, update, { merge: true });
    });
    transaction.set(edgeRef, { ...(current || previous || {}), active: Boolean(current), updatedAt: FieldValue.serverTimestamp() });
    return { changed: true, countersUpdated: refs.length };
  });
}
