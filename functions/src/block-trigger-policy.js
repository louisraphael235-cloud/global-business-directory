function listOrEmpty(value) {
  return Array.isArray(value) ? value.filter(uid => typeof uid === "string" && uid.length > 0 && uid.length <= 128) : [];
}

export function affectedPeers(beforeValue, afterValue) {
  const before = new Set(listOrEmpty(beforeValue));
  const after = new Set(listOrEmpty(afterValue));
  return [...new Set([...before, ...after])].filter(uid => before.has(uid) !== after.has(uid));
}

export function shouldEnforceBlockedPairSideEffects(state) {
  return state?.blocked === true;
}
