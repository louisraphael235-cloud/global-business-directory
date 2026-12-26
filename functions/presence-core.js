export const DEFAULT_STALE_AFTER_MS = 90_000;

export function isFreshConnection(connection, now, staleAfterMs = DEFAULT_STALE_AFTER_MS) {
  if (!connection || connection.state !== "online") return false;
  const changed = Number(connection.lastChanged);
  return Number.isFinite(changed) && changed > 0 &&
    changed <= now && now - changed <= staleAfterMs;
}

export function calculatePublicPresence(record, now, staleAfterMs = DEFAULT_STALE_AFTER_MS) {
  const settings = record?.settings;
  const visible = settings?.showOnlineStatus !== false;
  const connections = record?.connections && typeof record.connections === "object"
    ? Object.values(record.connections)
    : [];
  const online = visible && connections.some(connection =>
    isFreshConnection(connection, now, staleAfterMs)
  );
  return online ? { online: true, updatedAt: now } : null;
}

export function pruneStaleConnections(connections, now, staleAfterMs = DEFAULT_STALE_AFTER_MS) {
  const next = {};
  for (const [id, connection] of Object.entries(connections || {})) {
    if (isFreshConnection(connection, now, staleAfterMs)) next[id] = connection;
  }
  return next;
}
