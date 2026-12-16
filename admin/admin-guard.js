import { initializeApp, getApps } from "https://www.gstatic.com/firebasejs/11.10.0/firebase-app.js";
import { getAuth, onAuthStateChanged, signOut, setPersistence, browserLocalPersistence } from "https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js";

const ADMIN_UID = "XWHEYBX7B0TMLIAC2UPhghngLZH3";
const firebaseConfig = {
  apiKey: "AIzaSyBdPWgxqj_U-POdG6M6uh48Aa08g7nS8IA",
  authDomain: "global-business-director-7b2ee.firebaseapp.com",
  projectId: "global-business-director-7b2ee",
  storageBucket: "global-business-director-7b2ee.firebasestorage.app",
  messagingSenderId: "733831199717",
  appId: "1:733831199717:web:c63e396c42e1983373cd0c"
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
  }, error => {
    console.error("Administrator access could not be verified.", error);
    document.body.replaceChildren();
    const main = document.createElement("main");
    main.style.cssText = "max-width:560px;margin:12vh auto;padding:24px;font:16px/1.5 Arial,sans-serif;color:#21143D;background:#FFF9EF;border:1px solid #E9E1D5;border-radius:14px";
    const heading = document.createElement("h1");
    heading.textContent = "Admin access check unavailable";
    const message = document.createElement("p");
    message.textContent = "We could not verify your administrator session. No admin content has been opened. Check your connection and sign in again.";
    const link = document.createElement("a");
    link.href = "/admin/login.html";
    link.textContent = "Return to admin sign in";
    link.style.cssText = "display:inline-block;padding:10px 14px;border-radius:8px;background:#21143D;color:#fff;text-decoration:none;font-weight:bold";
    main.append(heading, message, link);
    document.body.appendChild(main);
    document.documentElement.classList.remove("gbd-admin-pending");
  });
}
