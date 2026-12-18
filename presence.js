import { getApp, getApps, initializeApp } from "https://www.gstatic.com/firebasejs/11.10.0/firebase-app.js";
import { getDatabase, ref, get, onValue, push, set, remove, onDisconnect, serverTimestamp } from "https://www.gstatic.com/firebasejs/11.10.0/firebase-database.js";

const config = {
  apiKey: "AIzaSyBdPWgxqj_U-POdG6M6uh48Aa08g7nS8IA",
  authDomain: "global-business-director-7b2ee.firebaseapp.com",
  databaseURL: "https://global-business-director-7b2ee-default-rtdb.europe-west1.firebasedatabase.app",
  projectId: "global-business-director-7b2ee",
  storageBucket: "global-business-director-7b2ee.firebasestorage.app",
  messagingSenderId: "733831199717",
  appId: "1:733831199717:web:c63e396c42e1983373cd0c"
};

const app = getApps().length ? getApp() : initializeApp(config);
const realtime = getDatabase(app);
let styleAdded = false;

function addDotStyle() {
  if (styleAdded || document.getElementById("gbd-online-presence-style")) return;
  styleAdded = true;
  const style = document.createElement("style");
  style.id = "gbd-online-presence-style";
  style.textContent = ".gbd-online-avatar{position:relative!important;overflow:visible!important;isolation:isolate}.gbd-online-avatar>img{border-radius:50%!important}.gbd-online-dot{position:absolute!important;right:-1px!important;bottom:-1px!important;width:14px!important;height:14px!important;min-width:14px!important;min-height:14px!important;border:2px solid #fff!important;border-radius:50%!important;background:#22C55E!important;box-shadow:0 0 0 1px #16A34A!important;z-index:20!important;pointer-events:none!important;display:none!important}.gbd-online-dot.is-online{display:block!important}";
  document.head.appendChild(style);
}

export function applyOnlineDot(avatar, online) {
  if (!avatar) return;
  addDotStyle();
  avatar.classList.add("gbd-online-avatar");
  let dot = avatar.querySelector(":scope > .gbd-online-dot");
  if (!dot) {
    dot = document.createElement("span");
    dot.className = "gbd-online-dot";
    dot.setAttribute("role", "img");
    avatar.appendChild(dot);
  }
  dot.classList.toggle("is-online", !!online);
  dot.setAttribute("aria-label", online ? "Online" : "Offline");
}

export async function checkMemberOnline(uid) {
  if (!uid) return false;
  const snapshot = await get(ref(realtime, "presence/" + uid + "/connections"));
  const connections = snapshot.val();
  return !!connections && typeof connections === "object" && Object.keys(connections).length > 0;
}

export function watchPresence(callback) {
  const presenceRef = ref(realtime, "presence");
  return onValue(presenceRef, snapshot => {
    const value = snapshot.val() || {};
    const online = new Set();
    for (const [uid, data] of Object.entries(value)) {
      if (data && data.connections && Object.keys(data.connections).length) online.add(uid);
    }
    callback(online);
  }, error => console.warn("Online status could not be loaded:", error));
}

export async function setOnlineStatusPreference(uid, enabled) {
  if (!uid) throw new Error("Sign in to change your online status setting.");
  await set(ref(realtime, "presenceSettings/" + uid), { showOnlineStatus: !!enabled });
}

export function watchOnlineStatusPreference(uid, callback) {
  if (!uid) return () => {};
  return onValue(ref(realtime, "presenceSettings/" + uid), snapshot => {
    callback(!snapshot.exists() || snapshot.val()?.showOnlineStatus !== false);
  }, error => console.warn("Online status setting could not be read:", error));
}

export function startPresence(_firestore, uid) {
  if (!uid) return () => {};
  const connectedRef = ref(realtime, ".info/connected");
  let allowed = true;
  let connected = false;
  let connectionRef = null;
  let stopped = false;
  let lastActivity = Date.now();
  let idleTimer = null;

  async function clearConnection() {
    const old = connectionRef;
    connectionRef = null;
    if (old) {
      try { await remove(old); } catch (error) { console.warn("Could not clear online status:", error); }
    }
  }

  async function publishIfAllowed() {
    if (stopped || !connected || !allowed || document.visibilityState !== "visible") {
      await clearConnection();
      return;
    }
    if (connectionRef) return;
    const connectionsRef = ref(realtime, "presence/" + uid + "/connections");
    const nextRef = push(connectionsRef);
    connectionRef = nextRef;
    try {
      await onDisconnect(nextRef).remove();
      await set(nextRef, { state: "online", lastChanged: serverTimestamp() });
    } catch (error) {
      connectionRef = null;
      console.warn("Could not publish online status. Check Realtime Database rules:", error);
    }
  }

  const stopUser = onValue(ref(realtime, "presenceSettings/" + uid), snapshot => {
    allowed = !snapshot.exists() || snapshot.val()?.showOnlineStatus !== false;
    publishIfAllowed();
  }, error => console.warn("Online status preference could not be read:", error));

  const stopConnection = onValue(connectedRef, snapshot => {
    connected = snapshot.val() === true;
    if (!connected) connectionRef = null;
    else publishIfAllowed();
  }, error => console.warn("Realtime connection status unavailable:", error));

  const onVisibility = () => {
    if (document.visibilityState === "visible") lastActivity = Date.now();
    publishIfAllowed();
  };
  const onActivity = () => {
    lastActivity = Date.now();
    publishIfAllowed();
  };
  document.addEventListener("visibilitychange", onVisibility);
  ["pointerdown", "keydown", "touchstart", "scroll"].forEach(eventName => {
    document.addEventListener(eventName, onActivity, { passive: true });
  });
  idleTimer = setInterval(publishIfAllowed, 30000);
  const stop = () => {
    stopped = true;
    document.removeEventListener("visibilitychange", onVisibility);
    ["pointerdown", "keydown", "touchstart", "scroll"].forEach(eventName => {
      document.removeEventListener(eventName, onActivity);
    });
    if (idleTimer) clearInterval(idleTimer);
    stopUser();
    stopConnection();
    clearConnection();
  };
  window.addEventListener("pagehide", stop, { once: true });
  return stop;
}
