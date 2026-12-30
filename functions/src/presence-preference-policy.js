/**
 * Missing presence settings default to visible. Only a change in the effective
 * visibility value needs friendship grant reconciliation.
 */
export function presenceVisibilityChanged(before, after) {
  const wasVisible = before?.showOnlineStatus !== false;
  const isVisible = after?.showOnlineStatus !== false;
  return wasVisible !== isVisible;
}
