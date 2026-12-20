import fs from "node:fs";
import test, { before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { initializeTestEnvironment, assertSucceeds, assertFails } from "@firebase/rules-unit-testing";
import { doc, getDoc, setDoc, updateDoc, serverTimestamp } from "firebase/firestore";

const projectId = "demo-gbd-profile-details";
const rulesPath = new URL("../firestore.rules.candidate", import.meta.url);
const rules = fs.readFileSync(rulesPath, "utf8");
let env;

before(async () => { env = await initializeTestEnvironment({ projectId, firestore: { rules } }); });
after(async () => { await env?.cleanup(); });
beforeEach(async () => { await env.clearFirestore(); });

const details = {
  dateOfBirth: "1995-06-15", primarySchool: "Example Primary",
  secondarySchool: "Example Secondary", university: "Example University",
  profession: "Teacher", professionalQualification: "B.Ed",
  country: "Canada", city: "Toronto", residentialAddress: "100 Private Street"
};
const visibility = {
  age: "private", primarySchool: "private", secondarySchool: "private",
  university: "private", profession: "private",
  professionalQualification: "private", country: "private", city: "private"
};

async function createMember(uid = "member-a") {
  const db = env.authenticatedContext(uid, { email: uid + "@example.test" }).firestore();
  await assertSucceeds(setDoc(doc(db, "users/" + uid), {
    uid, email: uid + "@example.test", displayName: "Test Member",
    role: "customer", createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
    registrationCompleted: false
  }));
  return db;
}

test("member can complete onboarding with nested private details and privacy choices", async () => {
  const db = await createMember();
  await assertSucceeds(updateDoc(doc(db, "users/member-a"), {
    registrationDetails: details, profileVisibility: visibility,
    registrationCompleted: true, updatedAt: serverTimestamp()
  }));
  const saved = await assertSucceeds(getDoc(doc(db, "users/member-a")));
  assert.equal(saved.data().registrationDetails.secondarySchool, "Example Secondary");
  assert.equal(saved.data().registrationDetails.residentialAddress, "100 Private Street");
  assert.equal(saved.data().profileVisibility.age, "private");
});

test("profile visibility rejects date of birth and residential address controls", async () => {
  const db = await createMember();
  await assertFails(updateDoc(doc(db, "users/member-a"), {
    registrationDetails: details,
    profileVisibility: { ...visibility, dateOfBirth: "private" },
    registrationCompleted: true, updatedAt: serverTimestamp()
  }));
  await assertFails(updateDoc(doc(db, "users/member-a"), {
    registrationDetails: details,
    profileVisibility: { ...visibility, residentialAddress: "private" },
    registrationCompleted: true, updatedAt: serverTimestamp()
  }));
});

test("private DOB and home address cannot be written to public profile", async () => {
  const db = env.authenticatedContext("member-a").firestore();
  const base = {
    userId: "member-a", displayName: "Test Member", profilePhoto: "",
    coverPhoto: "", bio: "", updatedAt: serverTimestamp()
  };
  await assertFails(setDoc(doc(db, "publicProfiles/member-a"), { ...base, dateOfBirth: details.dateOfBirth }));
  await assertFails(setDoc(doc(db, "publicProfiles/member-a"), { ...base, residentialAddress: details.residentialAddress }));
});

test("member can publish approved fields without exposing private values", async () => {
  const db = env.authenticatedContext("member-a").firestore();
  await assertSucceeds(setDoc(doc(db, "publicProfiles/member-a"), {
    userId: "member-a", displayName: "Test Member", profilePhoto: "",
    coverPhoto: "", bio: "", photos: ["https://res.cloudinary.com/example/photo.jpg"], age: 31, secondarySchool: "Example Secondary",
    country: "Canada", city: "Toronto", updatedAt: serverTimestamp()
  }));
  const profile = await assertSucceeds(getDoc(doc(db, "publicProfiles/member-a")));
  assert.equal(profile.data().secondarySchool, "Example Secondary");
  assert.equal(profile.data().age, 31);
  assert.equal(profile.data().photos.length, 1);
  assert.equal("dateOfBirth" in profile.data(), false);
  assert.equal("residentialAddress" in profile.data(), false);
});

test("another member cannot read private registration details", async () => {
  const owner = await createMember("owner");
  await assertSucceeds(updateDoc(doc(owner, "users/owner"), {
    registrationDetails: details, profileVisibility: visibility,
    registrationCompleted: true, updatedAt: serverTimestamp()
  }));
  const stranger = env.authenticatedContext("stranger").firestore();
  await assertFails(getDoc(doc(stranger, "users/owner")));
});


test("completed registration requires all nine private detail fields", async () => {
  const db = await createMember();
  const incomplete = { ...details };
  delete incomplete.residentialAddress;
  await assertFails(updateDoc(doc(db, "users/member-a"), {
    registrationDetails: incomplete, profileVisibility: visibility,
    registrationCompleted: true, updatedAt: serverTimestamp()
  }));
});

test("completed registration cannot omit the detail and visibility maps", async () => {
  const db = await createMember();
  await assertFails(updateDoc(doc(db, "users/member-a"), {
    registrationCompleted: true, updatedAt: serverTimestamp()
  }));
});

test("completed registration rejects null detail or visibility maps", async () => {
  const db = await createMember();
  await assertFails(updateDoc(doc(db, "users/member-a"), {
    registrationDetails: null, profileVisibility: visibility,
    registrationCompleted: true, updatedAt: serverTimestamp()
  }));
  await assertFails(updateDoc(doc(db, "users/member-a"), {
    registrationDetails: details, profileVisibility: null,
    registrationCompleted: true, updatedAt: serverTimestamp()
  }));
});
