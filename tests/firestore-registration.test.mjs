import fs from "node:fs";
import test, { before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import {
  initializeTestEnvironment,
  assertSucceeds,
  assertFails
} from "@firebase/rules-unit-testing";
import { doc, getDoc, setDoc } from "firebase/firestore";

const projectId = "gbd-registration-emulator";
const rulesPath = new URL("../firestore.rules.candidate", import.meta.url);
if (!fs.existsSync(rulesPath)) {
  throw new Error(
    "Missing firestore.rules.candidate. Create the complete review-only candidate from the owner's full production rules before running these tests."
  );
}
const rules = fs.readFileSync(rulesPath, "utf8");

let env;
before(async () => {
  env = await initializeTestEnvironment({ projectId, firestore: { rules } });
});
after(async () => {
  await env?.cleanup();
});
beforeEach(async () => {
  await env.clearFirestore();
});

const registration = {
  uid: "new-member",
  email: "new-member@example.test",
  displayName: "Test Member",
  role: "customer",
  createdAt: new Date(),
  updatedAt: new Date(),
  registrationCompleted: true,
  registrationDetails: {
    dateOfBirth: "1995-06-15",
    primarySchool: "Example Primary",
    secondarySchool: "Example Secondary",
    university: "Example University",
    profession: "Teacher",
    professionalQualification: "B.Ed",
    country: "Canada",
    city: "Toronto",
    residentialAddress: "100 Test Street"
  },
  profileVisibility: {
    dateOfBirth: "private",
    primarySchool: "public",
    secondarySchool: "friends",
    university: "private",
    profession: "public",
    professionalQualification: "private",
    country: "public",
    city: "public",
    residentialAddress: "private"
  }
};

test("a new member can create their own completed private registration record", async () => {
  const db = env.authenticatedContext("new-member", {
    email: registration.email
  }).firestore();
  await assertSucceeds(setDoc(doc(db, "users/new-member"), registration));
  const saved = await assertSucceeds(getDoc(doc(db, "users/new-member")));
  assert.equal(saved.data().registrationCompleted, true);
});

test("a member cannot create another member's registration record", async () => {
  const db = env.authenticatedContext("new-member").firestore();
  await assertFails(setDoc(doc(db, "users/someone-else"), {
    ...registration,
    uid: "someone-else"
  }));
});

test("a member cannot publish full date of birth or residential address", async () => {
  const db = env.authenticatedContext("new-member").firestore();
  const publicProfile = {
    userId: "new-member",
    displayName: "Test Member",
    dateOfBirth: registration.registrationDetails.dateOfBirth,
    residentialAddress: registration.registrationDetails.residentialAddress
  };
  await assertFails(setDoc(doc(db, "publicProfiles/new-member"), publicProfile));
});

test("unauthenticated visitors cannot read a member's private registration record", async () => {
  await env.withSecurityRulesDisabled(async context => {
    await setDoc(doc(context.firestore(), "users/new-member"), registration);
  });
  const db = env.unauthenticatedContext().firestore();
  await assertFails(getDoc(doc(db, "users/new-member")));
});
