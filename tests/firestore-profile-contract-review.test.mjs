import fs from "node:fs";
import test, { before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { initializeTestEnvironment, assertSucceeds, assertFails } from "@firebase/rules-unit-testing";
import { doc, getDoc, setDoc, updateDoc, serverTimestamp, writeBatch, runTransaction } from "firebase/firestore";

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

test("profile save batch writes private, public, and friends records atomically", async () => {
  const db = env.authenticatedContext("batch-member", { email: "batch-member@example.test" }).firestore();
  const batch = writeBatch(db);
  batch.set(doc(db, "users/batch-member"), {
    uid: "batch-member", email: "batch-member@example.test", displayName: "Batch Member",
    role: "customer", createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
    registrationCompleted: true, registrationDetails: details, profileVisibility: visibility
  });
  batch.set(doc(db, "publicProfiles/batch-member"), {
    userId: "batch-member", displayName: "Batch Member", bio: "Public bio",
    university: "Example University", updatedAt: serverTimestamp()
  });
  batch.set(doc(db, "friendsProfiles/batch-member"), {
    userId: "batch-member", primarySchool: "Example Primary",
    profession: "Teacher", updatedAt: serverTimestamp()
  });
  await assertSucceeds(batch.commit());
  const privateDoc = await assertSucceeds(getDoc(doc(db, "users/batch-member")));
  const publicDoc = await assertSucceeds(getDoc(doc(db, "publicProfiles/batch-member")));
  const friendsDoc = await assertSucceeds(getDoc(doc(db, "friendsProfiles/batch-member")));
  assert.equal(privateDoc.data().registrationDetails.dateOfBirth, details.dateOfBirth);
  assert.equal(publicDoc.data().university, "Example University");
  assert.equal(friendsDoc.data().profession, "Teacher");
});

test("profile save batch is rejected as a whole if the public projection leaks private data", async () => {
  const db = env.authenticatedContext("leak-member", { email: "leak-member@example.test" }).firestore();
  const batch = writeBatch(db);
  batch.set(doc(db, "users/leak-member"), {
    uid: "leak-member", email: "leak-member@example.test", displayName: "Leak Member",
    role: "customer", createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
    registrationCompleted: true, registrationDetails: details, profileVisibility: visibility
  });
  batch.set(doc(db, "publicProfiles/leak-member"), {
    userId: "leak-member", displayName: "Leak Member",
    dateOfBirth: details.dateOfBirth, updatedAt: serverTimestamp()
  });
  batch.set(doc(db, "friendsProfiles/leak-member"), {
    userId: "leak-member", profession: "Teacher", updatedAt: serverTimestamp()
  });
  await assertFails(batch.commit());
  await env.withSecurityRulesDisabled(async (context) => {
    const privateDoc = await getDoc(doc(context.firestore(), "users/leak-member"));
    assert.equal(privateDoc.exists(), false, "failed batch must not leave the private user document behind");
  });
});

test("registration rejects unexpected private or public top-level fields", async () => {
  const db = env.authenticatedContext("new-member", { email: "new-member@example.test" }).firestore();
  await assertFails(setDoc(doc(db, "users/new-member"), {
    uid: "new-member", email: "new-member@example.test", displayName: "Test", role: "customer",
    createdAt: serverTimestamp(), updatedAt: serverTimestamp(), dateOfBirth: details.dateOfBirth
  }));
});


test("email registration transaction can reserve a username and save private details", async () => {
  const uid = "registration-member";
  const db = env.authenticatedContext(uid, { email: uid + "@example.test" }).firestore();
  const userRef = doc(db, "users", uid);
  const publicRef = doc(db, "publicProfiles", uid);
  const usernameRef = doc(db, "usernames", "registrationmember");

  // Mirrors the initial pending-profile transaction in account.html.
  await assertSucceeds(runTransaction(db, async transaction => {
    const userSnap = await transaction.get(userRef);
    const publicSnap = await transaction.get(publicRef);
    const usernameSnap = await transaction.get(usernameRef);
    assert.equal(userSnap.exists(), false);
    assert.equal(publicSnap.exists(), false);
    assert.equal(usernameSnap.exists(), false);
    transaction.set(usernameRef, {
      userId: uid, username: "registrationmember", createdAt: serverTimestamp()
    });
    transaction.set(userRef, {
      uid, email: uid + "@example.test", displayName: "Registration Member",
      authMethod: "email", status: "active", createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(), registrationCompleted: false
    }, { merge: true });
    transaction.set(publicRef, {
      userId: uid, username: "registrationmember", displayName: "Registration Member",
      profilePhoto: "", coverPhoto: "", bio: "", updatedAt: serverTimestamp()
    }, { merge: true });
  }));

  // Mirrors completion of Step 2: education/location stay private by default.
  await assertSucceeds(runTransaction(db, async transaction => {
    const userSnap = await transaction.get(userRef);
    const publicSnap = await transaction.get(publicRef);
    assert.equal(userSnap.exists(), true);
    assert.equal(publicSnap.exists(), true);
    transaction.set(userRef, {
      uid, email: uid + "@example.test", displayName: "Registration Member",
      authMethod: "email", status: "active", createdAt: userSnap.data().createdAt,
      updatedAt: serverTimestamp(), registrationCompleted: true,
      registrationDetails: details,
      profileVisibility: Object.fromEntries(
        ["age","primarySchool","secondarySchool","university","profession","professionalQualification","country","city"].map(key => [key, "private"])
      )
    }, { merge: true });
    transaction.set(publicRef, {
      userId: uid, username: "registrationmember", displayName: "Registration Member",
      profilePhoto: "", coverPhoto: "", bio: "", updatedAt: serverTimestamp()
    }, { merge: true });
  }));

  const saved = await assertSucceeds(getDoc(userRef));
  assert.equal(saved.data().registrationCompleted, true);
  assert.equal(saved.data().registrationDetails.residentialAddress, "Private home address");
  assert.equal(saved.data().profileVisibility.country, "private");
});
