import { FieldPath } from "firebase-admin/firestore";
import { isAccountActive } from "./member-connections.js";

const PAGE_SIZE = 30;
const SCAN_SIZE = 100;

export function createGetDiscoverableMembersHandler({ firestore, HttpsError }) {
  return async request => {
    const viewerUid = request.auth?.uid;
    if (!viewerUid) throw new HttpsError("unauthenticated", "Sign in to discover members.");

    const cursor = request.data?.cursor ?? null;
    if (cursor !== null && (typeof cursor !== "string" || !cursor || cursor.length > 128 || cursor.includes("/"))) {
      throw new HttpsError("invalid-argument", "The member page cursor is invalid.");
    }

    const [viewerSnap, viewerControl] = await Promise.all([
      firestore.doc("users/" + viewerUid).get(),
      firestore.doc("accountControls/" + viewerUid).get()
    ]);
    if (!viewerSnap.exists || !isAccountActive(viewerControl.exists, viewerControl.exists ? viewerControl.get("status") : undefined)) {
      throw new HttpsError("permission-denied", "This account cannot discover members.");
    }

    let query = firestore.collection("publicProfiles")
      .where("discoverable", "==", true)
      .orderBy(FieldPath.documentId())
      .limit(SCAN_SIZE);
    if (cursor) query = query.startAfter(cursor);

    const page = await query.get();
    if (page.empty) return { members: [], nextCursor: null };

    const ids = page.docs.map(doc => doc.id).filter(uid => uid !== viewerUid);
    const userRefs = ids.map(uid => firestore.doc("users/" + uid));
    const controlRefs = ids.map(uid => firestore.doc("accountControls/" + uid));
    const [userSnaps, controlSnaps] = await Promise.all([
      userRefs.length ? firestore.getAll(...userRefs) : [],
      controlRefs.length ? firestore.getAll(...controlRefs) : []
    ]);

    const viewerBlocks = Array.isArray(viewerSnap.get("blockedUsers")) ? viewerSnap.get("blockedUsers") : [];
    const members = [];
    let lastReturnedId = null;\n    for (let i = 0; i < ids.length; i++) {
      const user = userSnaps[i], control = controlSnaps[i], profile = page.docs.find(doc => doc.id === ids[i])?.data();
      if (!user?.exists || !isAccountActive(control?.exists, control?.exists ? control.get("status") : undefined)) continue;
      const candidateBlocks = Array.isArray(user.get("blockedUsers")) ? user.get("blockedUsers") : [];
      if (viewerBlocks.includes(ids[i]) || candidateBlocks.includes(viewerUid)) continue;
      if (!profile || profile.discoverable !== true) continue;

      members.push({
        uid: ids[i],
        displayName: typeof profile.displayName === "string" ? profile.displayName.slice(0, 120) : "Member",
        username: typeof profile.username === "string" ? profile.username.slice(0, 40) : "",
        profilePhoto: typeof profile.profilePhoto === "string" && profile.profilePhoto.startsWith("https://res.cloudinary.com/") ? profile.profilePhoto : "",
        bio: typeof profile.bio === "string" ? profile.bio.slice(0, 280) : "",
        city: typeof profile.city === "string" ? profile.city.slice(0, 80) : "",
        country: typeof profile.country === "string" ? profile.country.slice(0, 80) : ""
      });
      if (members.length === PAGE_SIZE) { lastReturnedId = ids[i]; break; }
    }

    return {
      members,
      nextCursor: lastReturnedId || (page.size === SCAN_SIZE ? page.docs[page.docs.length - 1].id : null)
    };
  };
}
