import { FieldPath } from "firebase-admin/firestore";
import { canonicalPair } from "./block-policy.js";
import { reconcilePresencePair } from "./presence-reconciliation.js";

const PAGE_SIZE = 200;
const CONCURRENCY = 10;

/**
 * Reconcile all active friendship edges touching one member after their
 * presence privacy setting changes. Follows are intentionally never queried.
 */
export async function reconcilePresenceForMember({ firestore, realtime, uid }) {
  if (!firestore || !realtime || typeof uid !== "string" || !uid || uid.length > 128 || uid.includes("/")) {
    throw new TypeError("Firestore, Realtime Database and a valid member UID are required");
  }

  async function readEdges(field) {
    const rows = [];
    let cursor = null;
    while (true) {
      let query = firestore.collection("friendships")
        .where(field, "==", uid)
        .orderBy(FieldPath.documentId())
        .limit(PAGE_SIZE);
      if (cursor) query = query.startAfter(cursor);
      const page = await query.get();
      if (page.empty) break;
      rows.push(...page.docs);
      cursor = page.docs[page.docs.length - 1];
      if (page.size < PAGE_SIZE) break;
    }
    return rows;
  }

  const [asA, asB] = await Promise.all([readEdges("memberA"), readEdges("memberB")]);
  const pairs = new Map();
  for (const snap of [...asA, ...asB]) {
    const friendship = snap.data();
    if (!friendship || friendship.status !== "active") continue;
    if (friendship.memberA !== uid && friendship.memberB !== uid) continue;
    const pair = canonicalPair(friendship.memberA, friendship.memberB);
    if (pair.memberA !== friendship.memberA || pair.memberB !== friendship.memberB) continue;
    pairs.set(pair.pairId, pair);
  }

  const work = [...pairs.values()];
  for (let offset = 0; offset < work.length; offset += CONCURRENCY) {
    await Promise.all(work.slice(offset, offset + CONCURRENCY).map(pair =>
      reconcilePresencePair({
        firestore, realtime, leftUid: pair.memberA, rightUid: pair.memberB
      })
    ));
  }
  return { uid, friendshipsProcessed: work.length };
}
