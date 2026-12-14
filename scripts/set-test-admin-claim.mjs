import { readFileSync } from "node:fs";
import { applicationDefault, getApps, initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";

const projectId = process.env.TARGET_PROJECT_ID;
const confirmation = process.env.CONFIRMATION;
const expectedUid = "XWHEYBX7B0TMLIAC2UPhghngLZH3";

if (projectId !== "gbd-rebuild" || confirmation !== "GRANT_TEST_ADMIN") {
  throw new Error("Safety check failed: only the confirmed gbd-rebuild test project is allowed.");
}

const credentialPath = process.env.GOOGLE_APPLICATION_CREDENTIALS;
if (!credentialPath) {
  throw new Error("Safety check failed: isolated service-account credentials are unavailable.");
}

const credential = JSON.parse(readFileSync(credentialPath, "utf8"));
if (credential.project_id !== "gbd-rebuild") {
  throw new Error("Safety check failed: credentials are not from the isolated gbd-rebuild project.");
}

const app = getApps()[0] ?? initializeApp({
  credential: applicationDefault(),
  projectId: "gbd-rebuild",
});

if (app.options.projectId !== "gbd-rebuild") {
  throw new Error("Safety check failed: Firebase project mismatch.");
}

const auth = getAuth(app);
const user = await auth.getUser(expectedUid);
await auth.setCustomUserClaims(expectedUid, {
  ...(user.customClaims ?? {}),
  admin: true,
});

const verified = await auth.getUser(expectedUid);
if (verified.customClaims?.admin !== true) {
  throw new Error("The admin claim could not be verified.");
}

console.log("Verified admin=true for the designated UID in gbd-rebuild.");
console.log("No hosting deployment or Firestore data changes were performed.");
