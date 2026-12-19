import fs from "node:fs";
import test, { before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import {
  initializeTestEnvironment,
  assertSucceeds,
  assertFails
} from "@firebase/rules-unit-testing";
import { doc, getDoc, setDoc, updateDoc, deleteField, serverTimestamp } from "firebase/firestore";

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
  createdAt: serverTimestamp(),
  updatedAt: serverTimestamp(),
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

test("new auth account may be created before the onboarding form is completed", async () => {
  const db = env.authenticatedContext("new-member", {
    email: registration.email
  }).firestore();
  await assertSucceeds(setDoc(doc(db, "users/new-member"), {
    uid: "new-member",
    email: registration.email,
    displayName: "Test Member",
    role: "customer",
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    registrationCompleted: false
  }));
  const pending = await assertSucceeds(getDoc(doc(db, "users/new-member")));
  assert.equal(pending.data().registrationCompleted, false);
  assert.equal("registrationDetails" in pending.data(), false);
  assert.equal("profileVisibility" in pending.data(), false);
});

test("legacy member record without onboarding marker remains valid", async () => {
  const db = env.authenticatedContext("legacy-member", {
    email: "legacy@example.test"
  }).firestore();
  await assertSucceeds(setDoc(doc(db, "users/legacy-member"), {
    uid: "legacy-member",
    email: "legacy@example.test",
    displayName: "Legacy Member",
    role: "customer",
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  }));
  const saved = await assertSucceeds(getDoc(doc(db, "users/legacy-member")));
  assert.equal("registrationCompleted" in saved.data(), false);
});

test("incomplete account can complete onboarding exactly once", async () => {
  const db = env.authenticatedContext("new-member", {
    email: registration.email
  }).firestore();
  await assertSucceeds(setDoc(doc(db, "users/new-member"), {
    uid: "new-member",
    email: registration.email,
    displayName: "Test Member",
    role: "customer",
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    registrationCompleted: false
  }));
  await assertSucceeds(updateDoc(doc(db, "users/new-member"), {
    registrationCompleted: true,
    registrationDetails: registration.registrationDetails,
    profileVisibility: registration.profileVisibility,
    updatedAt: serverTimestamp()
  }));
  await assertFails(updateDoc(doc(db, "users/new-member"), {
    registrationCompleted: false,
    updatedAt: serverTimestamp()
  }));
});

test("registration cannot be marked complete without both detail and visibility maps", async () => {
  const db = env.authenticatedContext("new-member", {
    email: registration.email
  }).firestore();
  const base = {
    uid: "new-member",
    email: registration.email,
    displayName: "Test Member",
    role: "customer",
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    registrationCompleted: true
  };
  await assertFails(setDoc(doc(db, "users/new-member"), base));
  await assertFails(setDoc(doc(db, "users/new-member"), {
    ...base,
    registrationDetails: registration.registrationDetails
  }));
  await assertFails(setDoc(doc(db, "users/new-member"), {
    ...base,
    profileVisibility: registration.profileVisibility
  }));
});

test("full date of birth cannot be made public or friends-only", async () => {
  const db = env.authenticatedContext("new-member", {
    email: registration.email
  }).firestore();
  for (const visibility of ["public", "friends"]) {
    await assertFails(setDoc(doc(db, "users/new-member"), {
      ...registration,
      profileVisibility: {
        ...registration.profileVisibility,
        dateOfBirth: visibility
      }
    }));
  }
});

test("residential address cannot be made public or friends-only", async () => {
  const db = env.authenticatedContext("new-member", {
    email: registration.email
  }).firestore();
  for (const visibility of ["public", "friends"]) {
    await assertFails(setDoc(doc(db, "users/new-member"), {
      ...registration,
      profileVisibility: {
        ...registration.profileVisibility,
        residentialAddress: visibility
      }
    }));
  }
});

test("friends-only projection cannot contain full date of birth or home address", async () => {
  const db = env.authenticatedContext("new-member", {
    email: registration.email
  }).firestore();
  await assertFails(setDoc(doc(db, "friendsProfiles/new-member"), {
    userId: "new-member",
    dateOfBirth: registration.registrationDetails.dateOfBirth
  }));
  await assertFails(setDoc(doc(db, "friendsProfiles/new-member"), {
    userId: "new-member",
    residentialAddress: registration.registrationDetails.residentialAddress
  }));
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

test("malformed birth date is rejected", async () => {
  const db = env.authenticatedContext("new-member", {
    email: registration.email
  }).firestore();
  await assertFails(setDoc(doc(db, "users/new-member"), {
    ...registration,
    registrationDetails: {
      ...registration.registrationDetails,
      dateOfBirth: "15/06/1995"
    }
  }));
});

test("registration maps reject unexpected fields", async () => {
  const db = env.authenticatedContext("new-member", {
    email: registration.email
  }).firestore();
  await assertFails(setDoc(doc(db, "users/new-member"), {
    ...registration,
    registrationDetails: {
      ...registration.registrationDetails,
      secretExtraField: "must not be accepted"
    }
  }));
});

test("registration text fields enforce their maximum lengths", async () => {
  const db = env.authenticatedContext("new-member", {
    email: registration.email
  }).firestore();
  await assertFails(setDoc(doc(db, "users/new-member"), {
    ...registration,
    registrationDetails: {
      ...registration.registrationDetails,
      primarySchool: "P".repeat(161)
    }
  }));
});

test("unsupported profile visibility values are rejected", async () => {
  const db = env.authenticatedContext("new-member", {
    email: registration.email
  }).firestore();
  await assertFails(setDoc(doc(db, "users/new-member"), {
    ...registration,
    profileVisibility: {
      ...registration.profileVisibility,
      profession: "everyone"
    }
  }));
});

test("a member cannot alter immutable account identity fields", async () => {
  const db = env.authenticatedContext("new-member", {
    email: registration.email
  }).firestore();
  await assertSucceeds(setDoc(doc(db, "users/new-member"), registration));
  await assertFails(setDoc(doc(db, "users/new-member"), {
    ...registration,
    email: "changed@example.test"
  }));
});


async function seedFriendsProfileAccess({ mutual = false } = {}) {
  await env.withSecurityRulesDisabled(async context => {
    const db = context.firestore();
    await setDoc(doc(db, "users/profile-owner"), {
      uid: "profile-owner",
      profileVisibility: {
        dateOfBirth: "private",
        primarySchool: "friends",
        secondarySchool: "private",
        university: "public",
        profession: "friends",
        professionalQualification: "private",
        country: "friends",
        city: "public",
        residentialAddress: "private"
      }
    });
    await setDoc(doc(db, "friendsProfiles/profile-owner"), {
      userId: "profile-owner",
      primarySchool: "Friends Primary",
      profession: "Teacher",
      country: "Canada"
    });
    await setDoc(doc(db, "follows/viewer_user_profile-owner"), {
      followerId: "viewer", targetId: "profile-owner", targetType: "user"
    });
    if (mutual) {
      await setDoc(doc(db, "follows/profile-owner_user_viewer"), {
        followerId: "profile-owner", targetId: "viewer", targetType: "user"
      });
    }
  });
}

test("a member can read their own friends-only profile projection", async () => {
  await seedFriendsProfileAccess();
  const db = env.authenticatedContext("profile-owner").firestore();
  await assertSucceeds(getDoc(doc(db, "friendsProfiles/profile-owner")));
});

test("a mutual follower can read a friends-only profile projection", async () => {
  await seedFriendsProfileAccess({ mutual: true });
  const db = env.authenticatedContext("viewer").firestore();
  const result = await assertSucceeds(getDoc(doc(db, "friendsProfiles/profile-owner")));
  assert.equal(result.data().primarySchool, "Friends Primary");
});

test("a one-way follower cannot read a friends-only profile projection", async () => {
  await seedFriendsProfileAccess();
  const db = env.authenticatedContext("viewer").firestore();
  await assertFails(getDoc(doc(db, "friendsProfiles/profile-owner")));
});

test("an unrelated member cannot read a friends-only profile projection", async () => {
  await seedFriendsProfileAccess();
  const db = env.authenticatedContext("stranger").firestore();
  await assertFails(getDoc(doc(db, "friendsProfiles/profile-owner")));
});

const legacyPrivateKeys = [
  "address", "residentialAddress", "dateOfBirth", "age", "school",
  "primarySchool", "secondarySchool", "university", "profession",
  "professionalQualification", "city", "country"
];

async function seedLegacyPublicProfile() {
  await env.withSecurityRulesDisabled(async context => {
    await setDoc(doc(context.firestore(), "publicProfiles/new-member"), {
      userId: "new-member", username: "testmember", displayName: "Test Member",
      address: "Old address", residentialAddress: "Old home",
      dateOfBirth: "1995-06-15", age: 30, school: "Old school",
      primarySchool: "Old primary", secondarySchool: "Old secondary",
      university: "Old university", profession: "Old profession",
      professionalQualification: "Old qualification", city: "Old city", country: "Old country"
    });
  });
}

test("the owner can remove every legacy private field from their public profile", async () => {
  await seedLegacyPublicProfile();
  const db = env.authenticatedContext("new-member").firestore();
  const removals = Object.fromEntries(legacyPrivateKeys.map(key => [key, deleteField()]));
  await assertSucceeds(updateDoc(doc(db, "publicProfiles/new-member"), removals));
  const saved = await assertSucceeds(getDoc(doc(db, "publicProfiles/new-member")));
  for (const key of legacyPrivateKeys) assert.equal(Object.hasOwn(saved.data(), key), false, key + " should be removed");
});

test("an owner cannot write legacy private fields back to their public profile", async () => {
  await seedLegacyPublicProfile();
  const db = env.authenticatedContext("new-member").firestore();
  const removals = Object.fromEntries(legacyPrivateKeys.map(key => [key, deleteField()]));
  await assertSucceeds(updateDoc(doc(db, "publicProfiles/new-member"), removals));
  for (const key of legacyPrivateKeys) {
    await assertFails(updateDoc(doc(db, "publicProfiles/new-member"), { [key]: "must remain private" }));
  }
});

test("another member cannot remove private fields from someone else's public profile", async () => {
  await seedLegacyPublicProfile();
  const db = env.authenticatedContext("different-member").firestore();
  const removals = Object.fromEntries(legacyPrivateKeys.map(key => [key, deleteField()]));
  await assertFails(updateDoc(doc(db, "publicProfiles/new-member"), removals));
});

