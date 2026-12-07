import { getApp, getApps, initializeApp } from "https://www.gstatic.com/firebasejs/11.10.0/firebase-app.js";
import { getAuth, onIdTokenChanged, signOut } from "https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js";
import { getFirestore, doc, getDoc } from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";
import { startPresence } from "/presence.js";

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
const isPublicPage = publicPages.has(currentPath);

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

document.documentElement.classList.add("gbd-auth-pending");

window.addEventListener("pagehide", () => {
  document.documentElement.classList.add("gbd-auth-pending");
});

window.addEventListener("pageshow", event => {
  if (event.persisted) window.location.reload();
});

let authCheckVersion = 0;
let activePresenceStop = null;
if (!isPublicPage) onIdTokenChanged(auth, async user => {
  const checkVersion = ++authCheckVersion;
  if (!user) {
    if (activePresenceStop) { activePresenceStop(); activePresenceStop = null; }
    showLogin();
    return;
  }

  try {
    const control = await getDoc(doc(db, "accountControls", user.uid));
    if (checkVersion !== authCheckVersion) return;
    if (control.exists() && ["disabled", "suspended", "removed"].includes(control.data().status)) {
      await signOut(auth);
      showLogin("disabled");
      return;
    }

    if (checkVersion !== authCheckVersion) return;

    if (activePresenceStop) activePresenceStop();
    activePresenceStop = startPresence(db, user.uid);

    if (isEntryPage) {
      window.location.replace("/home.html");
      return;
    }

    document.documentElement.classList.remove("gbd-auth-pending");
  } catch (error) {
    if (checkVersion !== authCheckVersion) return;
    console.error("Could not verify account access:", error);
    alert("We could not verify your account access. Please check your connection and sign in again.");
    await signOut(auth);
    showLogin("check");
  }
});