import { getApp, getApps, initializeApp } from "https://www.gstatic.com/firebasejs/11.10.0/firebase-app.js";
import { getAuth, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js";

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
const currentPath = window.location.pathname;
const isEntryPage = currentPath === "/" || currentPath === "/index.html";

function showLogin() {
  const returnTo = window.location.pathname + window.location.search + window.location.hash;
  window.location.replace("/account.html?returnTo=" + encodeURIComponent(returnTo));
}

window.addEventListener("pagehide", () => {
  document.documentElement.classList.add("gbd-auth-pending");
});

window.addEventListener("pageshow", event => {
  if (event.persisted) window.location.reload();
});

onAuthStateChanged(auth, user => {
  if (!user) {
    showLogin();
    return;
  }

  if (isEntryPage) {
    window.location.replace("/home.html");
    return;
  }

  document.documentElement.classList.remove("gbd-auth-pending");
});
