import { initializeApp, getApps } from "https://www.gstatic.com/firebasejs/11.10.0/firebase-app.js";
import { getAuth, onAuthStateChanged, signOut, setPersistence, browserLocalPersistence } from "https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js";

const ADMIN_UID = "XWHEYBX7B0TMLIAC2UPhghngLZH3";
const firebaseConfig = {
  apiKey: "AIzaSyByLeV_Z8h7mkmi_831PvFsTrUM8fYKLZY",
  authDomain: "gbd-test-environment.firebaseapp.com",
  projectId: "gbd-test-environment",
  storageBucket: "gbd-test-environment.firebasestorage.app",
  messagingSenderId: "733001924241",
  appId: "1:733001924241:web:7b5c7b7d23a21c2faf0930"
};

const path = location.pathname;
if (path !== "/admin/login.html") {
  document.documentElement.classList.add("gbd-admin-pending");
  const app = getApps().find(item => item.name === "GBD_ADMIN") || initializeApp(firebaseConfig, "GBD_ADMIN");
  const auth = getAuth(app);

  const login = (notice = "") => {
    const returnTo = location.pathname + location.search + location.hash;
    const suffix = notice ? "&notice=" + encodeURIComponent(notice) : "";
    location.replace("/admin/login.html?returnTo=" + encodeURIComponent(returnTo) + suffix);
  };

  const addSessionControls = () => {
    const header = document.querySelector("header");
    if (!header || document.getElementById("signOut")) return;
    const actions = document.createElement("div");
    actions.className = "gbd-admin-session-actions";
    actions.innerHTML = '<a href="/admin/">Admin Home</a><button type="button">Sign out</button>';
    const button = actions.querySelector("button");
    button.addEventListener("click", async () => {
      if (!confirm("Sign out of the GBD administrator account?")) return;
      button.disabled = true;
      button.textContent = "Signing out…";
      try {
        await signOut(auth);
        location.replace("/admin/login.html?notice=signedout");
      } catch (error) {
        button.disabled = false;
        button.textContent = "Sign out";
        alert("Sign-out failed. Please try again. " + error.message);
      }
    });
    header.appendChild(actions);
  };

  const style = document.createElement("style");
  style.textContent = `
    html.gbd-admin-pending body { visibility: hidden !important; }
    .gbd-admin-session-actions { display:flex; align-items:center; gap:10px; flex-wrap:wrap; margin-left:auto; }
    .gbd-admin-session-actions a { color:inherit; font-weight:700; text-decoration:none; font-size:13px; }
    .gbd-admin-session-actions button { border:1px solid #D8AE55; border-radius:8px; padding:9px 13px; background:#D8AE55; color:#21143D; font:inherit; font-weight:700; cursor:pointer; }
    .gbd-admin-session-actions button:disabled { opacity:.65; }
    @media(max-width:520px){ .gbd-admin-session-actions { width:100%; justify-content:center; margin:8px 0 0; } }
  `;
  document.head.appendChild(style);

  try { await setPersistence(auth, browserLocalPersistence); }
  catch (error) { console.warn("Could not set admin session persistence.", error); }

  onAuthStateChanged(auth, async user => {
    if (!user) { login(); return; }
    if (user.uid !== ADMIN_UID) {
      try { await signOut(auth); } finally { login("unauthorized"); }
      return;
    }
    addSessionControls();
    document.documentElement.classList.remove("gbd-admin-pending");
  });
}
