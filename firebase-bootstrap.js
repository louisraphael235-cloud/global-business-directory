/**
 * GBD Firebase environment bootstrap.
 *
 * The review Firebase project is selected only on the explicitly approved
 * Cloudflare Pages review hostname. Every other hostname uses the existing
 * production Firebase project. Never deploy this file to an unreviewed host.
 *
 * This module centralizes app creation; page and shared modules should import
 * these exports instead of initializing Firebase independently.
 */
import { getApp, getApps, initializeApp } from "https://www.gstatic.com/firebasejs/11.10.0/firebase-app.js";
import { getAuth } from "https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js";
import { getFirestore } from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";
import { getDatabase } from "https://www.gstatic.com/firebasejs/11.10.0/firebase-database.js";
import { getStorage } from "https://www.gstatic.com/firebasejs/11.10.0/firebase-storage.js";
import { firebaseConfig as reviewFirebaseConfig } from "/firebase-config.review.js";

const REVIEW_HOSTNAME = "gbd-rebuild-preview.pages.dev";
const isReviewHost = window.location.hostname === REVIEW_HOSTNAME;

// Preserve the existing production project as the default everywhere else.
const productionFirebaseConfig = Object.freeze({
  apiKey: "AIzaSyBdPWgxqj_U-POdG6M6uh48Aa08g7nS8IA",
  authDomain: "global-business-director-7b2ee.firebaseapp.com",
  databaseURL: "https://global-business-director-7b2ee-default-rtdb.firebaseio.com",
  projectId: "global-business-director-7b2ee",
  storageBucket: "global-business-director-7b2ee.firebasestorage.app",
  messagingSenderId: "733831199717",
  appId: "1:733831199717:web:c63e396c42e1983373cd0c"
});

export const firebaseEnvironment = isReviewHost ? "review" : "production";
export const firebaseConfig = isReviewHost ? reviewFirebaseConfig : productionFirebaseConfig;

if (isReviewHost && firebaseConfig.projectId !== "gbd-rebuild") {
  throw new Error("GBD review environment refused to start: expected Firebase project gbd-rebuild.");
}
if (!isReviewHost && firebaseConfig.projectId !== "global-business-director-7b2ee") {
  throw new Error("GBD production environment refused to start: unexpected Firebase project.");
}

const existingDefaultApp = getApps().find(candidate => candidate.name === "[DEFAULT]");
if (existingDefaultApp && existingDefaultApp.options.projectId !== firebaseConfig.projectId) {
  throw new Error(
    `GBD Firebase project mismatch: page selected ${firebaseConfig.projectId}, but default app is ${existingDefaultApp.options.projectId}.`
  );
}

export const app = existingDefaultApp || initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(app);
export const realtimeDb = getDatabase(app);
export const storage = getStorage(app);

/** Return the environment-matched named app used by Admin pages. */
export function getAdminApp() {
  const existing = getApps().find(candidate => candidate.name === "GBD_ADMIN");
  if (existing && existing.options.projectId !== firebaseConfig.projectId) {
    throw new Error(
      `GBD Admin Firebase project mismatch: expected ${firebaseConfig.projectId}, found ${existing.options.projectId}.`
    );
  }
  return existing || initializeApp(firebaseConfig, "GBD_ADMIN");
}
