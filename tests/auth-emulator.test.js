import { before, after, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { initializeApp, deleteApp } from "firebase/app";
import {
  initializeAuth,
  inMemoryPersistence,
  connectAuthEmulator,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  sendPasswordResetEmail,
  signOut
} from "firebase/auth";

const projectId = "gbd-rebuild";
const apiKey = "fake-api-key-for-emulator-only";
const emulatorUrl = "http://127.0.0.1:9099";
let app;
let auth;

before(async () => {
  app = initializeApp({ apiKey, authDomain: "localhost", projectId }, "gbd-auth-emulator-tests");
  auth = initializeAuth(app, { persistence: inMemoryPersistence });
  connectAuthEmulator(auth, emulatorUrl, { disableWarnings: true });
});

after(async () => {
  if (auth) await signOut(auth);
  if (app) await deleteApp(app);
});

beforeEach(async () => {
  await signOut(auth);
  const response = await fetch(`${emulatorUrl}/emulator/v1/projects/${projectId}/accounts`, {
    method: "DELETE"
  });
  assert.equal(response.ok, true, "Auth Emulator account reset should succeed");
});

test("new user can register with email and password", async () => {
  const credential = await createUserWithEmailAndPassword(auth, "new-user@example.test", "StrongPass123!");
  assert.equal(credential.user.email, "new-user@example.test");
  assert.equal(credential.user.emailVerified, false);
});

test("duplicate email registration is rejected", async () => {
  await createUserWithEmailAndPassword(auth, "duplicate@example.test", "StrongPass123!");
  await assert.rejects(
    createUserWithEmailAndPassword(auth, "duplicate@example.test", "StrongPass123!"),
    error => error.code === "auth/email-already-in-use"
  );
});

test("registered user can sign in with the correct password", async () => {
  await createUserWithEmailAndPassword(auth, "signin@example.test", "StrongPass123!");
  await signOut(auth);
  const credential = await signInWithEmailAndPassword(auth, "signin@example.test", "StrongPass123!");
  assert.equal(credential.user.email, "signin@example.test");
});

test("incorrect password is rejected", async () => {
  await createUserWithEmailAndPassword(auth, "wrong-password@example.test", "StrongPass123!");
  await signOut(auth);
  await assert.rejects(
    signInWithEmailAndPassword(auth, "wrong-password@example.test", "WrongPass123!"),
    error => error.code === "auth/invalid-credential" || error.code === "auth/wrong-password"
  );
});

test("password reset request is accepted for a registered email", async () => {
  await createUserWithEmailAndPassword(auth, "reset@example.test", "StrongPass123!");
  await signOut(auth);
  await assert.doesNotReject(
    sendPasswordResetEmail(auth, "reset@example.test")
  );
});
