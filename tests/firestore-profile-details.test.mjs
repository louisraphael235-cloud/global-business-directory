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

test("date of birth has no direct visibility control while residential address supports audience choices", async () => {
  const db = await createMember();
  await assertFails(updateDoc(doc(db, "users/member-a"), {
    registrationDetails: details,
    profileVisibility: { ...visibility, dateOfBirth: "private" },
    registrationCompleted: true, updatedAt: serverTimestamp()
  }));
  await assertSucceeds(updateDoc(doc(db, "users/member-a"), {
    registrationDetails: details,
    profileVisibility: { ...visibility, residentialAddress: "friends" },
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

test("current profile editor can save its complete details and Friends privacy audience", async () => {
  const db = await createMember();
  const currentDetails = {
    ...details, company: "Example Clinic", position: "Manager", hometown: "Toronto",
    website: "https://example.test", relationshipStatus: "Prefer not to say",
    hobbies: "Reading", interests: "Learning", languages: "English",
    lifeEvents: "Graduation", customDetails: [{ label: "Favourite quote", value: "Keep learning", visibility: "friends" }]
  };
  const currentVisibility = {
    ...visibility, company: "friends", position: "public", hometown: "private",
    website: "friends", relationshipStatus: "private", hobbies: "public",
    interests: "friends", languages: "public", lifeEvents: "private",
    customDetails: { "0": "friends" }
  };
  await assertSucceeds(updateDoc(doc(db, "users/member-a"), {
    displayName: "Test Member", bio: "A short introduction",
    registrationDetails: currentDetails, profileVisibility: currentVisibility, updatedAt: serverTimestamp()
  }));
  const saved = await assertSucceeds(getDoc(doc(db, "users/member-a")));
  assert.equal(saved.data().registrationDetails.company, "Example Clinic");
  assert.equal(saved.data().profileVisibility.website, "friends");
  assert.equal(saved.data().bio, "A short introduction");
});

test("public profile accepts only the public fields prepared by the profile sync", async () => {
  const db = env.authenticatedContext("member-a").firestore();
  await assertSucceeds(setDoc(doc(db, "publicProfiles/member-a"), {
    userId: "member-a", displayName: "Test Member", profilePhoto: "",
    coverPhoto: "", bio: "A short introduction", updatedAt: serverTimestamp(),
    company: "Example Clinic", position: "Manager", hometown: "Toronto",
    website: "https://example.test", relationshipStatus: null, hobbies: "Reading",
    interests: "Learning", languages: "English", lifeEvents: null,
    customDetails: [{ label: "Favourite quote", value: "Keep learning" }]
  }));
});

test("friends-only profile details are readable only by mutual followers", async () => {
  const owner = await createMember("owner");
  const friend = await createMember("friend");
  const stranger = env.authenticatedContext("stranger").firestore();
  await assertSucceeds(setDoc(doc(owner, "follows/owner_user_friend"), {
    followerId: "owner", targetId: "friend", targetType: "user", createdAt: serverTimestamp()
  }));
  await assertSucceeds(setDoc(doc(friend, "follows/friend_user_owner"), {
    followerId: "friend", targetId: "owner", targetType: "user", createdAt: serverTimestamp()
  }));
  await assertSucceeds(setDoc(doc(owner, "friendsProfiles/owner"), {
    userId: "owner", country: "Canada", residentialAddress: "Private home address",
    updatedAt: serverTimestamp()
  }));
  const visible = await assertSucceeds(getDoc(doc(friend, "friendsProfiles/owner")));
  assert.equal(visible.data().country, "Canada");
  await assertFails(getDoc(doc(stranger, "friendsProfiles/owner")));
});

test("bio cannot exceed the profile editor's 500-character limit", async () => {
  const db = await createMember();
  await assertFails(updateDoc(doc(db, "users/member-a"), {
    bio: "x".repeat(501), updatedAt: serverTimestamp()
  }));
});
