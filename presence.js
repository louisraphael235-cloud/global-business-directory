// Global Business Directory live member presence.
// Online status is opt-out per member and is removed automatically on disconnect.
import { getApp, getApps, initializeApp } from "https://www.gstatic.com/firebasejs/11.10.0/firebase-app.js";
import { getAuth, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js";
import { getFirestore, doc, onSnapshot } from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";
import { getDatabase, ref, onValue, push, set, remove, onDisconnect, serverTimestamp } from "https://www.gstatic.com/firebasejs/11.10.0/firebase-database.js";

const firebaseConfig = {
  apiKey: "AIzaSyBdPWgxqj_U-POdG6M6uh48Aa08g7nS8IA",
  authDomain: "global-business-director-7b2ee.firebaseapp.com",
  databaseURL: "https://global-business-director-7b2ee-default-rtdb.europe-west1.firebasedatabase.app",
  projectId: "global-business-director-7b2ee",
  storageBucket: "global-business-director-7b2ee.firebasestorage.app",
  messagingSenderId: "733831199717",
  appId: "1:733831199717:web:c63e396c42e1983373cd0c"
};
const app = getApps().length ? getApp() : initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);
const rtdb = getDatabase(app);
let ownUid = null;
let ownEnabled = false;
let connectionRef = null;
let connectedUnsubscribe = null;
let preferenceUnsubscribe = null;
const watchers = new Map();

async function stopOwnPresence(uidToClear = ownUid) {
  ownEnabled = false;
  if (connectedUnsubscribe) { connectedUnsubscribe(); connectedUnsubscribe = null; }
  if (connectionRef) {
    try { await remove(connectionRef); } catch (error) { console.warn("Presence cleanup:", error); }
    connectionRef = null;
  }
  if (uidToClear) {
    try { await remove(ref(rtdb, "presence/" + uidToClear)); } catch (error) { console.warn("Presence privacy cleanup:", error); }
  }
}
function startOwnPresence(uid) {
  if (!uid || ownUid !== uid || !ownEnabled) return;
  if (connectedUnsubscribe) connectedUnsubscribe();
  const connectedRef = ref(rtdb, ".info/connected");
  connectedUnsubscribe = onValue(connectedRef, async snapshot => {
    if (!ownEnabled || ownUid !== uid || snapshot.val() !== true) return;
    try {
      const connection = push(ref(rtdb, "presence/" + uid + "/connections"));
      connectionRef = connection;
      await onDisconnect(connection).remove();
      if (!ownEnabled || ownUid !== uid) { await remove(connection); return; }
      await set(connection, { online: true, changedAt: serverTimestamp() });
    } catch (error) {
      console.warn("Could not publish online presence:", error);
    }
  });
}
function setDot(el, online) {
  el.classList.add("gbd-online-avatar");
  let dot = el.querySelector(":scope > .gbd-online-dot");
  if (online && !dot) {
    dot = document.createElement("span");
    dot.className = "gbd-online-dot";
    dot.setAttribute("aria-label", "Online");
    dot.setAttribute("role", "img");
    el.appendChild(dot);
  } else if (!online && dot) dot.remove();
}
function subscribeUid(uid) {
  if (!uid || watchers.has(uid)) return;
  const stop = onValue(ref(rtdb, "presence/" + uid + "/connections"), snapshot => {
    const value = snapshot.val();
    const online = !!value && Object.values(value).some(connection => connection && connection.online === true);
    document.querySelectorAll('[data-gbd-presence-uid="' + CSS.escape(uid) + '"]').forEach(el => setDot(el, online));
  }, error => console.warn("Presence read unavailable:", error));
  watchers.set(uid, stop);
}
function scanAvatars(root = document) {
  root.querySelectorAll?.("[data-gbd-presence-uid]").forEach(el => subscribeUid(el.dataset.gbdPresenceUid));
  if (root.matches?.("[data-gbd-presence-uid]")) subscribeUid(root.dataset.gbdPresenceUid);
}
const style = document.createElement("style");
style.textContent = ".gbd-online-avatar{position:relative!important;overflow:visible!important}.gbd-online-dot{position:absolute!important;right:0!important;bottom:0!important;width:13px!important;height:13px!important;border-radius:50%!important;background:#22c55e!important;border:2px solid #fff!important;box-shadow:0 0 0 1px rgba(0,0,0,.08)!important;z-index:5!important;display:block!important}";
document.head.appendChild(style);
scanAvatars();
new MutationObserver(records => records.forEach(record => record.addedNodes.forEach(node => { if (node.nodeType === 1) scanAvatars(node); }))).observe(document.documentElement, { childList: true, subtree: true });

onAuthStateChanged(auth, user => {
  if (preferenceUnsubscribe) { preferenceUnsubscribe(); preferenceUnsubscribe = null; }
  if (!user) { const previousUid = ownUid; ownUid = null; stopOwnPresence(previousUid); return; }
  ownUid = user.uid;
  preferenceUnsubscribe = onSnapshot(doc(db, "users", user.uid), snapshot => {
    const prefs = snapshot.exists() ? (snapshot.data().preferences || {}) : {};
    const shouldShow = prefs.showOnlineStatus !== false;
    if (shouldShow && !ownEnabled) { ownEnabled = true; startOwnPresence(user.uid); }
    else if (!shouldShow && ownEnabled) stopOwnPresence();
  }, error => {
    console.warn("Could not load online-status preference; hiding presence for privacy:", error);
    stopOwnPresence();
  });
});

window.GBDPresence = { refresh: scanAvatars };
