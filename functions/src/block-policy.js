const MAX_UID_LENGTH = 128;

function assertUid(uid, label) {
  if (typeof uid !== "string" || uid.length === 0 || uid.length > MAX_UID_LENGTH) {
    throw new TypeError(`${label} must be a non-empty UID of at most ${MAX_UID_LENGTH} characters`);
  }
}

export function canonicalPair(leftUid, rightUid) {
  assertUid(leftUid, "leftUid");
  assertUid(rightUid, "rightUid");
  if (leftUid === rightUid) throw new TypeError("A block pair must contain two distinct UIDs");
  const [memberA, memberB] = [leftUid, rightUid].sort();
  return {
    pairId: `${memberA.length}_${memberA}${memberB.length}_${memberB}`,
    memberA,
    memberB
  };
}

export function isPairBlocked(leftUid, leftBlockedUsers, rightUid, rightBlockedUsers) {
  assertUid(leftUid, "leftUid");
  assertUid(rightUid, "rightUid");
  if (leftUid === rightUid) throw new TypeError("A block pair must contain two distinct UIDs");
  const left = Array.isArray(leftBlockedUsers) ? leftBlockedUsers : [];
  const right = Array.isArray(rightBlockedUsers) ? rightBlockedUsers : [];
  return left.includes(rightUid) || right.includes(leftUid);
}

export function buildBlockPairState(leftUid, leftBlockedUsers, rightUid, rightBlockedUsers, now) {
  const pair = canonicalPair(leftUid, rightUid);
  if (!(now instanceof Date) || Number.isNaN(now.getTime())) {
    throw new TypeError("now must be a valid Date");
  }

  const blockedBy = [];
  if (Array.isArray(leftBlockedUsers) && leftBlockedUsers.includes(rightUid)) blockedBy.push(leftUid);
  if (Array.isArray(rightBlockedUsers) && rightBlockedUsers.includes(leftUid)) blockedBy.push(rightUid);

  return {
    ...pair,
    blocked: blockedBy.length > 0,
    blockedBy,
    updatedAt: now,
    schemaVersion: 1
  };
}
