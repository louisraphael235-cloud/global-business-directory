/**
 * Small, deterministic call-session state machine.
 * This mirrors the deployed Firestore call statuses; it does not write data.
 */
export const CALL_STATES = Object.freeze(["idle", "ringing", "connecting", "connected", "ending", "ended", "failed"]);
const ALLOWED = Object.freeze({
  idle: new Set(["ringing", "connecting", "failed"]),
  ringing: new Set(["connecting", "ending", "ended", "failed"]),
  connecting: new Set(["connected", "ending", "ended", "failed"]),
  connected: new Set(["ending", "ended", "failed"]),
  ending: new Set(["ended", "failed"]),
  ended: new Set(["idle"]),
  failed: new Set(["idle"])
});

export function canTransitionCall(from, to) {
  return Boolean(ALLOWED[from]?.has(to));
}

export function transitionCall(current, next, details = {}) {
  if (!CALL_STATES.includes(current)) throw new TypeError("Unknown current call state.");
  if (!CALL_STATES.includes(next)) throw new TypeError("Unknown next call state.");
  if (current === next) return Object.freeze({ state: current, ...details });
  if (!canTransitionCall(current, next)) {
    throw new Error(`Invalid call transition: ${current} -> ${next}`);
  }
  return Object.freeze({ state: next, ...details });
}

/**
 * Run all registered cleanup functions once, even if one fails.
 * Call sessions use this to release media tracks, peer connections and listeners.
 */
export function createCallCleanup() {
  const tasks = new Set();
  let complete = false;
  return Object.freeze({
    add(task) {
      if (typeof task !== "function") throw new TypeError("Cleanup task must be a function.");
      if (complete) {
        try { task(); } catch {}
        return () => {};
      }
      tasks.add(task);
      return () => tasks.delete(task);
    },
    run() {
      if (complete) return;
      complete = true;
      const pending = [...tasks].reverse();
      tasks.clear();
      for (const task of pending) {
        try { task(); } catch { /* Continue releasing the remaining resources. */ }
      }
    },
    get completed() { return complete; },
    get size() { return tasks.size; }
  });
}
