export function isBlockedBetween(userA, userB) {
  const a = Array.isArray(userA?.blockedUsers) ? userA.blockedUsers : [];
  const b = Array.isArray(userB?.blockedUsers) ? userB.blockedUsers : [];
  return a.includes(userB?.uid) || b.includes(userA?.uid);
}

export function connectionListAccess({ viewerUid, targetUid, viewerBlocksTarget = false, targetBlocksViewer = false, mutualFollow = false, targetDiscoverable = false }) {
  if (!viewerUid || !targetUid) return { allowed: false, reason: 'invalid-request' };
  if (viewerBlocksTarget || targetBlocksViewer) return { allowed: false, reason: 'blocked' };
  if (!targetDiscoverable && viewerUid !== targetUid) return { allowed: false, reason: 'not-discoverable' };
  if (viewerUid !== targetUid && !mutualFollow) return { allowed: false, reason: 'mutual-follow-required' };
  return { allowed: true, reason: 'allowed' };
}

export function isVisibleConnection({ ownerUid, candidateUid, owner, candidateProfile }) {
  if (!candidateUid || candidateUid === ownerUid) return false;
  const blocked = (Array.isArray(owner?.blockedUsers) && owner.blockedUsers.includes(candidateUid)) ||
    (Array.isArray(candidateProfile?.blockedUsers) && candidateProfile.blockedUsers.includes(ownerUid));
  return !blocked && candidateProfile?.discoverable === true;
}

export function isAccountActive(controlExists, status) {
  return !controlExists || status === 'active';
}

export function normalizeConnectionType(type) {
  return type === 'followers' || type === 'following' ? type : null;
}
