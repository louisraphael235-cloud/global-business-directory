// Shared Firebase configuration for the isolated GBD rebuild project.
// Never replace this with the production project's configuration.
import { getApps, initializeApp } from "https://www.gstatic.com/firebasejs/11.10.0/firebase-app.js";

export const firebaseConfig = Object.freeze({
  apiKey: "AIzaSyAmzQFX4YLv-CjWUzI3REkaxMzCyeWiM-U",
  authDomain: "gbd-rebuild.firebaseapp.com",
  projectId: "gbd-rebuild",
  storageBucket: "gbd-rebuild.firebasestorage.app",
  messagingSenderId: "976762338288",
  appId: "1:976762338288:web:f84bbd49338b1b08affb35",
  databaseURL: "https://gbd-rebuild-default-rtdb.firebaseio.com"
});

export function getGbdApp() {
  const existing = getApps().find((app) => app.name === "[DEFAULT]");
  return existing || initializeApp(firebaseConfig);
}

export function getGbdAdminApp() {
  const existing = getApps().find((app) => app.name === "GBD_ADMIN");
  return existing || initializeApp(firebaseConfig, "GBD_ADMIN");
}
