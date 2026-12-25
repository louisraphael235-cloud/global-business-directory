import fs from "node:fs";
import test, { before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { initializeTestEnvironment, assertSucceeds, assertFails } from "@firebase/rules-unit-testing";
import { doc, getDoc, setDoc, updateDoc, serverTimestamp } from "firebase/firestore";

const rules = fs.readFileSync(new URL("../firestore.rules.review-fixture", import.meta.url), "utf8");
let env;
before(async () => { env = await initializeTestEnvironment({ projectId: "demo-gbd-profile-contract", firestore: { rules } }); });
after(async () => { await env?.cleanup(); });
beforeEach(async () => { await env.clearFirestore(); });

const details = {
  dateOfBirth: "1995-06-15", residentialAddress: "Private home address",
  primarySchool: "Example Primary", secondarySchool: "Example Secondary",
  university: "Example University", profession: "Teacher", country: "Canada", city: "Toronto"
};
const visibility = {
  primarySchool: "friends", secondarySchool: "private", university: "public",
  profession: "friends", country: "public", city: "private"
};
async function createAccount(uid = "member") {
  const db = env.authenticatedContext(uid, { email: uid + "@example.test" }).firestore();
  await assertSucceeds(setDoc(doc(db, "users/" + uid), {
    uid, email: uid + "@example.test", displayName: "Test Member", role: "customer",
    createdAt: serverTimestamp(), updatedAt: serverTimestamp(), registrationCompleted: true,
    registrationDetails: details, profileVisibility: visibility
  }));
  return db;
}

test("owner can create and read a private registration record with nested details", async () => {
  const db = await createAccount();
  const result = await assertSucceeds(getDoc(doc(db, "users/member")));
  assert.equal(result.data().registrationDetails.secondarySchool, "Example Secondary");
  assert.equal(result.data().registrationDetails.residentialAddress, "Private home address");
});
test("another signed-in member cannot read private registration details", async () => {
  await createAccount("owner");
  const other = env.authenticatedContext("stranger").firestore();
  await assertFails(getDoc(doc(other, "users/owner")));
});
test("DOB and residential address cannot be assigned public or friends visibility", async () => {
  const db = await createAccount();
  for (const key of ["dateOfBirth", "residentialAddress"]) {
    for (const audience of ["public", "friends"]) {
      await assertFails(updateDoc(doc(db, "users/member"), {
        profileVisibility: { ...visibility, [key]: audience }, updatedAt: serverTimestamp()
      }));
    }
  }
});
test("public profile accepts a privacy-filtered projection but rejects DOB and home address", async () => {
  const db = env.authenticatedContext("member").firestore();
  const publicRecord = {
    userId: "member", displayName: "Test Member", profilePhoto: "", coverPhoto: "",
    bio: "", primarySchool: null, university: "Example University", updatedAt: serverTimestamp()
  };
  await assertSucceeds(setDoc(doc(db, "publicProfiles/member"), publicRecord));
  await assertFails(updateDoc(doc(db, "publicProfiles/member"), {
    dateOfBirth: details.dateOfBirth, updatedAt: serverTimestamp()
  }));
  await assertFails(updateDoc(doc(db, "publicProfiles/member"), {
    residentialAddress: details.residentialAddress, updatedAt: serverTimestamp()
  }));
});
test("friends projection contains allowed education and work details but not DOB or address", async () => {
  const db = env.authenticatedContext("member").firestore();
  await assertSucceeds(setDoc(doc(db, "friendsProfiles/member"), {
    userId: "member", primarySchool: "Example Primary", profession: "Teacher", updatedAt: serverTimestamp()
  }));
  await assertFails(updateDoc(doc(db, "friendsProfiles/member"), {
    dateOfBirth: details.dateOfBirth, updatedAt: serverTimestamp()
  }));
  await assertFails(updateDoc(doc(db, "friendsProfiles/member"), {
    residentialAddress: details.residentialAddress, updatedAt: serverTimestamp()
  }));
});
test("profile details can be updated without changing account identity", async () => {
  const db = await createAccount();
  await assertSucceeds(updateDoc(doc(db, "users/member"), {
    registrationDetails: { ...details, university: "Updated University" },
    profileVisibility: { ...visibility, university: "friends" }, updatedAt: serverTimestamp()
  }));
  await assertFails(updateDoc(doc(db, "users/member"), { email: "changed@example.test", updatedAt: serverTimestamp() }));
});
test("registration rejects unexpected private or public top-level fields", async () => {
  const db = env.authenticatedContext("new-member", { email: "new-member@example.test" }).firestore();
  await assertFails(setDoc(doc(db, "users/new-member"), {
    uid: "new-member", email: "new-member@example.test", displayName: "Test", role: "customer",
    createdAt: serverTimestamp(), updatedAt: serverTimestamp(), dateOfBirth: details.dateOfBirth
  }));
});
