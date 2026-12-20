import { getApp, getApps, initializeApp } from "https://www.gstatic.com/firebasejs/11.10.0/firebase-app.js";
import { getAuth, onIdTokenChanged, signOut } from "https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js";
import { getFirestore, doc, getDoc, collection, query, where, onSnapshot, updateDoc, serverTimestamp } from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";
// Presence is optional: load it only after account access has been verified.

const firebaseConfig = {
  apiKey: "AIzaSyBdPWgxqj_U-POdG6M6uh48Aa08g7nS8IA",
  authDomain: "global-business-director-7b2ee.firebaseapp.com",
  projectId: "global-business-director-7b2ee",
  storageBucket: "global-business-director-7b2ee.firebasestorage.app",
  messagingSenderId: "733831199717",
  appId: "1:733831199717:web:c63e396c42e1983373cd0c",
  measurementId: "G-6HS6X3TER0"
};

const app = getApps().length ? getApp() : initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);
/* GBD mobile navigation follows the saved light/dark theme on every signed-in page. */
(function applyGBDMobileNavigationTheme(){
  const styleId="gbd-mobile-navigation-theme";
  if(document.getElementById(styleId)) return;
  const style=document.createElement("style");
  style.id=styleId;
  style.textContent=`
    @media(max-width:680px){
      body:not([data-theme="dark"]) .gbd-mobile-nav{background:#FFFFFF!important;color:#000000!important;border-top:1px solid #DADDE1!important}
      body:not([data-theme="dark"]) .gbd-mobile-nav a,
      body:not([data-theme="dark"]) .gbd-mobile-nav a *,
      body:not([data-theme="dark"]) .gbd-mobile-nav a[aria-current="page"],
      body:not([data-theme="dark"]) .gbd-mobile-nav a[aria-current="page"] *{color:#000000!important;fill:currentColor!important;stroke:currentColor!important}
      body:not([data-theme="dark"]) .gbd-mobile-nav a:focus-visible{outline:2px solid #000000!important}
      body[data-theme="dark"] .gbd-mobile-nav{background:#09070E!important;color:#FFFFFF!important;border-top:1px solid #382A46!important}
      body[data-theme="dark"] .gbd-mobile-nav a,
      body[data-theme="dark"] .gbd-mobile-nav a *,
      body[data-theme="dark"] .gbd-mobile-nav a[aria-current="page"],
      body[data-theme="dark"] .gbd-mobile-nav a[aria-current="page"] *{color:#FFFFFF!important;fill:currentColor!important;stroke:currentColor!important}
      body[data-theme="dark"] .gbd-mobile-nav a:focus-visible{outline:2px solid #FFFFFF!important}
    }`;
  document.head.appendChild(style);
})();

const currentPath = window.location.pathname;
const isEntryPage = currentPath === "/" || currentPath === "/index.html";

// Public information pages must remain readable without requiring an account.
const publicPages = new Set([
  "/about.html",
  "/contact.html",
  "/privacy.html",
  "/terms.html",
  "/help.html",
  "/cookies.html",
  "/safety.html",
  "/business-guide.html"
]);
const isPublicPage = publicPages.has(currentPath) || isEntryPage;

if (isPublicPage) {
  document.documentElement.classList.remove("gbd-auth-pending");
}

window.gbdSecureSignOut = async function () {
  document.documentElement.classList.add("gbd-auth-pending");
  try {
    await signOut(auth);
    try { sessionStorage.clear(); } catch (_) {}
    window.location.replace("/account.html?loggedOut=1");
  } catch (error) {
    document.documentElement.classList.remove("gbd-auth-pending");
    throw error;
  }
};

function showLogin(message = "") {
  const returnTo = window.location.pathname + window.location.search + window.location.hash;
  const suffix = message ? "&notice=" + encodeURIComponent(message) : "";
  window.location.replace("/account.html?returnTo=" + encodeURIComponent(returnTo) + suffix);
}

if (!isPublicPage) document.documentElement.classList.add("gbd-auth-pending");

window.addEventListener("pagehide", () => {
  if (!isPublicPage) document.documentElement.classList.add("gbd-auth-pending");
});

window.addEventListener("pageshow", event => {
  if (!isPublicPage && event.persisted) window.location.reload();
});

// Lock the app after it has been in the background for one minute.
const GBD_BACKGROUND_LOCK_KEY = "gbd-background-lock-at";
const GBD_BACKGROUND_LOCK_MS = 60 * 1000;
let gbdIdleTimer = null;
let gbdBackgroundedAt = 0;
function clearGBDLockMarker() {
  try { sessionStorage.removeItem(GBD_BACKGROUND_LOCK_KEY); } catch (_) {}
  gbdBackgroundedAt = 0;
}
function recordGBDBackground() {
  if (isPublicPage || !auth.currentUser) return;
  gbdBackgroundedAt = Date.now();
  try { sessionStorage.setItem(GBD_BACKGROUND_LOCK_KEY, String(gbdBackgroundedAt)); } catch (_) {}
}
function hasExpiredGBDLock() {
  let stamp = gbdBackgroundedAt;
  try { stamp = Number(sessionStorage.getItem(GBD_BACKGROUND_LOCK_KEY) || stamp); } catch (_) {}
  return !!stamp && Date.now() - stamp >= GBD_BACKGROUND_LOCK_MS;
}
async function lockGBDSession() {
  if (document.documentElement.classList.contains("gbd-auth-pending")) return;
  document.documentElement.classList.add("gbd-auth-pending");
  clearGBDLockMarker();
  try {
    await signOut(auth);
    try { sessionStorage.clear(); } catch (_) {}
    window.location.replace("/account.html?notice=session");
  } catch (error) {
    console.error("Could not lock the GBD session:", error);
    document.documentElement.classList.remove("gbd-auth-pending");
  }
}
function resetGBDIdleTimer() {
  if (isPublicPage) return;
  if (gbdIdleTimer) clearTimeout(gbdIdleTimer);
  gbdIdleTimer = setTimeout(() => lockGBDSession(), 15 * 60 * 1000);
}
document.addEventListener("visibilitychange", () => {
  if (document.hidden) recordGBDBackground();
  else if (hasExpiredGBDLock()) lockGBDSession();
  else { clearGBDLockMarker(); resetGBDIdleTimer(); }
});
window.addEventListener("pagehide", recordGBDBackground);
["pointerdown", "keydown", "scroll", "touchstart"].forEach(type => {
  window.addEventListener(type, resetGBDIdleTimer, { passive: true });
});
resetGBDIdleTimer();


let globalCallAlertStop = null;
function startGlobalIncomingCallAlert(uid) {
  // Messages owns the full WebRTC call controls. On every other signed-in page,
  // this shared alert makes a ringing call visible without requiring a corner tap.
  if (currentPath === "/messages.html") return;
  let host = document.getElementById("gbdGlobalIncomingCall");
  if (!host) {
    host = document.createElement("section");
    host.id = "gbdGlobalIncomingCall";
    host.setAttribute("role", "alertdialog");
    host.setAttribute("aria-live", "assertive");
    host.setAttribute("aria-label", "Incoming call");
    host.style.cssText = "display:none;position:fixed;z-index:2147483000;left:12px;right:12px;top:calc(12px + env(safe-area-inset-top,0px));max-width:520px;margin:0 auto;padding:14px;background:#21143D;color:#fff;border:1px solid #D8AE55;border-radius:16px;box-shadow:0 12px 38px #0005;font:14px/1.4 Arial,sans-serif";
    document.body.appendChild(host);
  }

  let activeCall = null;
  const hide = () => { host.style.display = "none"; host.replaceChildren(); activeCall = null; };
  const render = call => {
    activeCall = call;
    host.replaceChildren();
    const top = document.createElement("div");
    top.style.cssText = "display:flex;align-items:center;gap:10px;margin-bottom:12px";
    const avatar = document.createElement("div");
    avatar.textContent = (call.name || "M").trim().charAt(0).toUpperCase();
    avatar.style.cssText = "width:46px;height:46px;flex:0 0 46px;border-radius:50%;display:grid;place-items:center;background:#D8AE55;color:#21143D;font-size:20px;font-weight:700";
    const copy = document.createElement("div");
    copy.style.cssText = "min-width:0;flex:1";
    const title = document.createElement("strong");
    title.textContent = "Incoming " + (call.type === "video" ? "video" : "voice") + " call";
    title.style.cssText = "display:block;font-size:16px";
    const detail = document.createElement("span");
    detail.textContent = (call.name || "A GBD member") + " is calling you…";
    detail.style.cssText = "display:block;color:#F2EBDD;font-size:13px;margin-top:3px";
    copy.append(title, detail);
    top.append(avatar, copy);
    const actions = document.createElement("div");
    actions.style.cssText = "display:flex;gap:10px";
    const makeButton = (label, color, handler) => {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = label;
      button.style.cssText = "flex:1;min-height:46px;border:0;border-radius:10px;background:" + color + ";color:#fff;font-weight:700;font-size:15px;cursor:pointer";
      button.addEventListener("click", handler);
      return button;
    };
    const answer = makeButton("Answer", "#168A49", () => {
      if (!activeCall) return;
      window.location.href = "/messages.html?incomingCall=" + encodeURIComponent(activeCall.id);
    });
    const decline = makeButton("Decline", "#C9363E", async () => {
      if (!activeCall) return;
      const call = activeCall;
      decline.disabled = true;
      decline.textContent = "Declining…";
      try {
        await updateDoc(doc(db, "calls", call.id), { status: "rejected", updatedAt: serverTimestamp() });
        hide();
      } catch (error) {
        console.error("Could not decline incoming call from shared alert:", error);
        decline.disabled = false;
        decline.textContent = "Decline";
      }
    });
    actions.append(answer, decline);
    host.append(top, actions);
    host.style.display = "block";
  };

  if (globalCallAlertStop) { globalCallAlertStop(); globalCallAlertStop = null; }
  globalCallAlertStop = onSnapshot(query(collection(db, "calls"), where("participants", "array-contains", uid)), snapshot => {
    const ringing = snapshot.docs
      .map(item => ({ id: item.id, ...item.data() }))
      .filter(call => call.calleeId === uid && call.status === "ringing")
      .sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0));
    if (!ringing.length) { hide(); return; }
    render({
      id: ringing[0].id,
      type: ringing[0].callType,
      name: ringing[0].callerName || "A GBD member"
    });
  }, error => console.warn("Global incoming-call alert could not monitor calls:", error));
}

let authCheckVersion = 0;
let activePresenceStop = null;
if (!isPublicPage) onIdTokenChanged(auth, async user => {
  const checkVersion = ++authCheckVersion;
  if (user && hasExpiredGBDLock()) {
    clearGBDLockMarker();
    await signOut(auth);
    showLogin("session");
    return;
  }
  if (user) clearGBDLockMarker();
  if (!user) {
    if (activePresenceStop) { activePresenceStop(); activePresenceStop = null; }
    showLogin();
    return;
  }

  try {
    // Pending registration is the single source of truth for protected-page access.
    // Legacy accounts without this field remain compatible.
    const withAccountCheckTimeout = (promise, label) => new Promise((resolve, reject) => { const timer = setTimeout(() => reject(new Error(label + " timed out after 15 seconds. Check your connection and try again.")), 15000); Promise.resolve(promise).then(value => { clearTimeout(timer); resolve(value); }, error => { clearTimeout(timer); reject(error); }); });
    const withAccountCheckRetry = async (read, label) => { let lastError; for (let attempt = 0; attempt < 3; attempt++) { try { return await withAccountCheckTimeout(read(), label); } catch (error) { lastError = error; const code = String(error?.code || ""); const retryable = ["unavailable", "deadline-exceeded", "aborted", "resource-exhausted", "internal", "unknown"].some(part => code.includes(part)) || !navigator.onLine; if (!retryable || attempt === 2) throw error; await new Promise(resolve => setTimeout(resolve, 700 * Math.pow(2, attempt))); } } throw lastError; };
    // Retry temporary Firestore/network failures without weakening the access checks.
    const [privateProfile, control] = await Promise.all([
      withAccountCheckRetry(() => getDoc(doc(db, "users", user.uid)), "Private profile verification"),
      withAccountCheckRetry(() => getDoc(doc(db, "accountControls", user.uid)), "Account status verification")
    ]);
    if (checkVersion !== authCheckVersion) return;
    if (privateProfile.exists() && privateProfile.data().registrationCompleted === false) {
      window.location.replace("/account.html?completeRegistration=1");
      return;
    }
    if (control.exists() && ["disabled", "suspended", "removed"].includes(control.data().status)) {
      await signOut(auth);
      showLogin("disabled");
      return;
    }

    if (checkVersion !== authCheckVersion) return;

    if (activePresenceStop) activePresenceStop();
    import("/presence.js").then(module => {
      if (checkVersion !== authCheckVersion) return;
      if (activePresenceStop) activePresenceStop();
      activePresenceStop = module.startPresence(db, user.uid);
    }).catch(error => console.warn("Optional online presence could not start; protected page access will continue:", error));
    startGlobalIncomingCallAlert(user.uid);

    if (isEntryPage) {
      window.location.replace("/home.html");
      return;
    }

    document.documentElement.classList.remove("gbd-auth-pending");
  } catch (error) {
    if (checkVersion !== authCheckVersion) return;
    console.error("Could not verify account access:", error);
    const errorCode = error?.code ? " [" + error.code + "]" : "";
    const errorMessage = error?.message || "No additional Firebase error message was provided.";
    // Fail closed without signing the member out for a temporary network or Firestore error.
    // Keep protected content hidden and provide a clear retry action.
    let panel = document.getElementById("gbd-auth-check-error");
    if (!panel) {
      panel = document.createElement("section");
      panel.id = "gbd-auth-check-error";
      panel.setAttribute("role", "alert");
      panel.setAttribute("aria-live", "assertive");
      panel.style.cssText = "position:fixed;z-index:2147483647;inset:0;display:flex;align-items:center;justify-content:center;padding:22px;background:#FFF9EF;color:#21143D;font:16px/1.5 Arial,sans-serif";
      const card = document.createElement("div");
      card.style.cssText = "width:min(100%,480px);padding:24px;background:#fff;border:1px solid #E9E1D5;border-radius:16px;box-shadow:0 12px 36px #21143D22";
      const heading = document.createElement("h1");
      heading.textContent = "We could not verify your account";
      heading.style.cssText = "font-size:22px;margin:0 0 10px";
      const detail = document.createElement("p");
      detail.id = "gbd-auth-check-error-detail";
      detail.style.cssText = "overflow-wrap:anywhere;margin:0 0 18px";
      const retry = document.createElement("button");
      retry.type = "button";
      retry.textContent = "Retry account check";
      retry.style.cssText = "min-height:46px;padding:10px 18px;border:0;border-radius:9px;background:#49365F;color:#fff;font-weight:700;font-size:15px";
      retry.addEventListener("click", () => window.location.reload());
      card.append(heading, detail, retry);
      panel.appendChild(card);
      document.body.appendChild(panel);
    }
    const detail = document.getElementById("gbd-auth-check-error-detail");
    if (detail) detail.textContent = errorCode + ": " + errorMessage + " Your private pages remain locked until account verification succeeds. Check your connection and retry; if the problem continues, share this error with support.";
  }
});