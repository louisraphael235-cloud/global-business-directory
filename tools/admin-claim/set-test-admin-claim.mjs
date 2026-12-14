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
if (
  credential.type !== "service_account" ||
  credential.project_id !== "gbd-rebuild" ||
  typeof credential.client_email !== "string" ||
  !credential.client_email.endsWith(".iam.gserviceaccount.com") ||
  typeof credential.private_key !== "string" ||
  !credential.private_key.includes("PRIVATE KEY")
) {
  throw new Error("Safety check failed: credentials are not a valid service account for isolated project gbd-rebuild.");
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
if (user.uid !== expectedUid || user.disabled === true) {
  throw new Error("Safety check failed: the designated test account is missing, mismatched, or disabled.");
}

const previousClaims = user.customClaims ?? {};
const intendedClaims = { ...previousClaims, admin: true };
await auth.setCustomUserClaims(expectedUid, intendedClaims);

const verified = await auth.getUser(expectedUid);
if (
  verified.uid !== expectedUid ||
  verified.disabled === true ||
  verified.customClaims?.admin !== true ||
  Object.entries(previousClaims).some(([key, value]) =>
    JSON.stringify(verified.customClaims?.[key]) !== JSON.stringify(value)
  )
) {
  throw new Error("The admin claim or preservation of existing claims could not be verified.");
}

console.log("Verified admin=true for the designated UID in gbd-rebuild.");
console.log("No hosting deployment or Firestore data changes were performed.");
