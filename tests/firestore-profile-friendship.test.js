import { readFile } from 'node:fs/promises';
import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  initializeTestEnvironment,
  assertFails,
  assertSucceeds
} from '@firebase/rules-unit-testing';
import { doc, getDoc, setDoc, updateDoc, writeBatch, serverTimestamp } from 'firebase/firestore';

const projectId = 'demo-gbd-profile-rules';
let testEnv;

const detailKeys = ['about', 'work', 'professionalBusiness', 'university', 'secondarySchool', 'primarySchool'];
const details = {
  about: 'About me',
  work: 'Engineer',
  professionalBusiness: 'My company',
  university: 'Example University',
  secondarySchool: 'Example Secondary',
  primarySchool: 'Example Primary'
};
const visibility = Object.fromEntries(detailKeys.map(key => [key, 'onlyMe']));

async function seedUser(uid) {
  await testEnv.withSecurityRulesDisabled(async context => {
    await setDoc(doc(context.firestore(), 'users', uid), {
      uid, email: uid + '@example.test', displayName: uid,
      phoneNumber: '+10000000000', role: 'customer',
      createdAt: new Date(), updatedAt: new Date()
    });
  });
}

before(async () => {
  const rules = await readFile(new URL('../firestore.rules', import.meta.url), 'utf8');
  testEnv = await initializeTestEnvironment({
    projectId,
    firestore: { rules }
  });
});

beforeEach(async () => {
  await testEnv.clearFirestore();
  await Promise.all(['alice','bob','charlie'].map(seedUser));
});

after(async () => {
  await testEnv.cleanup();
});

// Regression coverage includes atomic removal of profile fields after privacy downgrades.
// Projection updates are checked with bounded rule expressions to stay within Firestore limits.
describe('GBD normal profile privacy and friendships', () => {
  it('accepts only up to four GBD Cloudinary post image URLs', async () => {
    const alice = testEnv.authenticatedContext('alice').firestore();
    const basePost = {
      authorId: 'alice', authorName: 'alice', authorPhoto: '', text: 'Photo post',
      city: '', country: '', area: '', location: '', videos: [], likes: [], createdAt: serverTimestamp()
    };
    await assertSucceeds(setDoc(doc(alice, 'posts', 'valid-photo-post'), {
      ...basePost,
      images: ['https://res.cloudinary.com/xx3luuyj/image/upload/v123/gbd/posts/photo.jpg']
    }));
    await assertFails(setDoc(doc(alice, 'posts', 'external-photo-post'), {
      ...basePost,
      images: ['https://example.com/not-approved.jpg']
    }));
    await assertFails(setDoc(doc(alice, 'posts', 'wrong-cloud-photo-post'), {
      ...basePost,
      images: ['https://res.cloudinary.com/another-account/image/upload/photo.jpg']
    }));
    await assertFails(setDoc(doc(alice, 'posts', 'too-many-photo-post'), {
      ...basePost,
      images: Array(5).fill('https://res.cloudinary.com/xx3luuyj/image/upload/v123/gbd/posts/photo.jpg')
    }));
  });

  it('allows an owner to read their private user document and denies another member', async () => {
    const alice = testEnv.authenticatedContext('alice').firestore();
    const bob = testEnv.authenticatedContext('bob').firestore();
    await assertSucceeds(getDoc(doc(alice, 'users', 'alice')));
    await assertFails(getDoc(doc(bob, 'users', 'alice')));
  });

  it('allows valid private profile details and visibility, but rejects invalid visibility', async () => {
    const alice = testEnv.authenticatedContext('alice').firestore();
    const valid = writeBatch(alice);
    valid.update(doc(alice, 'users', 'alice'), {
      profileDetails: details,
      profileVisibility: { ...visibility, about: 'public' },
      updatedAt: serverTimestamp()
    });
    valid.set(doc(alice, 'publicProfiles', 'alice'), {
      userId: 'alice', displayName: 'alice', profilePhoto: '', coverPhoto: '',
      bio: '', about: details.about, updatedAt: serverTimestamp()
    });
    valid.set(doc(alice, 'friendProfiles', 'alice'), {
      updatedAt: serverTimestamp()
    });
    await assertSucceeds(valid.commit());
    await assertFails(updateDoc(doc(alice, 'users', 'alice'), {
      profileDetails: details,
      profileVisibility: { ...visibility, about: 'everyone' },
      updatedAt: serverTimestamp()
    }));
  });

  it('allows only a public detail projection that matches the post-write private source', async () => {
    const alice = testEnv.authenticatedContext('alice').firestore();
    const bob = testEnv.authenticatedContext('bob').firestore();
    const batch = writeBatch(alice);
    batch.update(doc(alice, 'users', 'alice'), {
      profileDetails: details,
      profileVisibility: { ...visibility, about: 'public', university: 'public', work: 'friends' },
      updatedAt: serverTimestamp()
    });
    batch.set(doc(alice, 'publicProfiles', 'alice'), {
      userId: 'alice', displayName: 'alice', profilePhoto: '', coverPhoto: '',
      bio: '', about: details.about, university: details.university,
      updatedAt: serverTimestamp()
    });
    batch.set(doc(alice, 'friendProfiles', 'alice'), {
      work: details.work, updatedAt: serverTimestamp()
    });
    await assertSucceeds(batch.commit());
    await assertSucceeds(getDoc(doc(bob, 'publicProfiles', 'alice')));
    const badBatch = writeBatch(alice);
    badBatch.set(doc(alice, 'publicProfiles', 'alice'), {
      userId: 'alice', displayName: 'alice', profilePhoto: '', coverPhoto: '',
      bio: '', work: details.work, updatedAt: serverTimestamp()
    });
    await assertFails(badBatch.commit());
  });

  it('allows a sender to create a friend request but prevents a third party from accepting it', async () => {
    const alice = testEnv.authenticatedContext('alice').firestore();
    const charlie = testEnv.authenticatedContext('charlie').firestore();
    await assertSucceeds(setDoc(doc(alice, 'friendRequests', 'alice_bob'), {
      fromUid: 'alice', toUid: 'bob', status: 'pending', createdAt: serverTimestamp()
    }));
    await assertFails(updateDoc(doc(charlie, 'friendRequests', 'alice_bob'), {
      status: 'accepted', respondedAt: serverTimestamp(), respondedBy: 'charlie'
    }));
  });

  it('creates accepted friendship atomically and then permits friends-only profile reads', async () => {
    const alice = testEnv.authenticatedContext('alice').firestore();
    const bob = testEnv.authenticatedContext('bob').firestore();
    const charlie = testEnv.authenticatedContext('charlie').firestore();

    await assertSucceeds(setDoc(doc(alice, 'friendRequests', 'alice_bob'), {
      fromUid: 'alice', toUid: 'bob', status: 'pending', createdAt: serverTimestamp()
    }));

    const accept = writeBatch(bob);
    accept.update(doc(bob, 'friendRequests', 'alice_bob'), {
      status: 'accepted', respondedAt: serverTimestamp(), respondedBy: 'bob'
    });
    accept.set(doc(bob, 'friendships', 'alice_bob'), {
      members: ['alice', 'bob'], createdAt: serverTimestamp(), createdBy: 'bob'
    });
    await assertSucceeds(accept.commit());

    const profileBatch = writeBatch(alice);
    profileBatch.update(doc(alice, 'users', 'alice'), {
      profileDetails: { ...details, about: 'Friends-only bio' },
      profileVisibility: { ...visibility, about: 'friends' },
      updatedAt: serverTimestamp()
    });
    profileBatch.set(doc(alice, 'publicProfiles', 'alice'), {
      userId: 'alice', displayName: 'alice', profilePhoto: '', coverPhoto: '',
      bio: '', updatedAt: serverTimestamp()
    });
    profileBatch.set(doc(alice, 'friendProfiles', 'alice'), {
      about: 'Friends-only bio', updatedAt: serverTimestamp()
    });
    await assertSucceeds(profileBatch.commit());
    await assertSucceeds(getDoc(doc(bob, 'friendProfiles', 'alice')));
    await assertFails(getDoc(doc(charlie, 'friendProfiles', 'alice')));
  });
  
  it('denies a public projection when the corresponding detail is private', async () => {
    const alice = testEnv.authenticatedContext('alice').firestore();
    const batch = writeBatch(alice);
    batch.update(doc(alice, 'users', 'alice'), {
      profileDetails: details,
      profileVisibility: { ...visibility, about: 'onlyMe' },
      updatedAt: serverTimestamp()
    });
    batch.set(doc(alice, 'publicProfiles', 'alice'), {
      userId: 'alice', displayName: 'alice', profilePhoto: '', coverPhoto: '',
      bio: '', about: details.about, updatedAt: serverTimestamp()
    });
    await assertFails(batch.commit());
  });

  it('requires public and friends-only projections to be removed atomically when privacy is downgraded', async () => {
    const alice = testEnv.authenticatedContext('alice').firestore();
    const initialVisibility = { ...visibility, about: 'public', work: 'friends' };
    const initial = writeBatch(alice);
    initial.update(doc(alice, 'users', 'alice'), {
      profileDetails: details,
      profileVisibility: initialVisibility,
      updatedAt: serverTimestamp()
    });
    initial.set(doc(alice, 'publicProfiles', 'alice'), {
      userId: 'alice', displayName: 'alice', profilePhoto: '', coverPhoto: '',
      bio: '', about: details.about, updatedAt: serverTimestamp()
    });
    initial.set(doc(alice, 'friendProfiles', 'alice'), {
      work: details.work, updatedAt: serverTimestamp()
    });
    await assertSucceeds(initial.commit());

    const downgradedVisibility = { ...visibility, about: 'onlyMe', work: 'onlyMe' };
    await assertFails(updateDoc(doc(alice, 'users', 'alice'), {
      profileDetails: details,
      profileVisibility: downgradedVisibility,
      updatedAt: serverTimestamp()
    }));

    const downgrade = writeBatch(alice);
    downgrade.update(doc(alice, 'users', 'alice'), {
      profileDetails: details,
      profileVisibility: downgradedVisibility,
      updatedAt: serverTimestamp()
    });
    downgrade.set(doc(alice, 'publicProfiles', 'alice'), {
      userId: 'alice', displayName: 'alice', profilePhoto: '', coverPhoto: '',
      bio: '', updatedAt: serverTimestamp()
    });
    downgrade.set(doc(alice, 'friendProfiles', 'alice'), {
      updatedAt: serverTimestamp()
    });
    await assertSucceeds(downgrade.commit());
  });

  it('blocks a stale public field when another public field changes during a privacy downgrade', async () => {
    const alice = testEnv.authenticatedContext('alice').firestore();
    const initial = writeBatch(alice);
    initial.update(doc(alice, 'users', 'alice'), {
      profileDetails: details,
      profileVisibility: { ...visibility, about: 'public', university: 'public', work: 'friends' },
      updatedAt: serverTimestamp()
    });
    initial.set(doc(alice, 'publicProfiles', 'alice'), {
      userId: 'alice', displayName: 'alice', profilePhoto: '', coverPhoto: '',
      bio: '', about: details.about, university: details.university,
      updatedAt: serverTimestamp()
    });
    initial.set(doc(alice, 'friendProfiles', 'alice'), {
      work: details.work, updatedAt: serverTimestamp()
    });
    await assertSucceeds(initial.commit());

    const changedDetails = {
      ...details,
      about: 'Private now',
      work: 'Updated work',
      university: 'New University'
    };
    const downgrade = writeBatch(alice);
    downgrade.update(doc(alice, 'users', 'alice'), {
      profileDetails: changedDetails,
      profileVisibility: { ...visibility, about: 'onlyMe', university: 'public', work: 'friends' },
      updatedAt: serverTimestamp()
    });
    // Deliberately retain the old public "about" value while changing university.
    downgrade.update(doc(alice, 'publicProfiles', 'alice'), {
      about: details.about,
      university: changedDetails.university,
      updatedAt: serverTimestamp()
    });
    downgrade.update(doc(alice, 'friendProfiles', 'alice'), {
      work: changedDetails.work,
      updatedAt: serverTimestamp()
    });
    await assertFails(downgrade.commit());
  });

  it('blocks a stale friends-only field after that field is changed to Only me', async () => {
    const alice = testEnv.authenticatedContext('alice').firestore();
    const initial = writeBatch(alice);
    initial.update(doc(alice, 'users', 'alice'), {
      profileDetails: details,
      profileVisibility: { ...visibility, about: 'friends', work: 'friends' },
      updatedAt: serverTimestamp()
    });
    initial.set(doc(alice, 'publicProfiles', 'alice'), {
      userId: 'alice', displayName: 'alice', profilePhoto: '', coverPhoto: '',
      bio: '', updatedAt: serverTimestamp()
    });
    initial.set(doc(alice, 'friendProfiles', 'alice'), {
      about: details.about, work: details.work, updatedAt: serverTimestamp()
    });
    await assertSucceeds(initial.commit());

    const changedDetails = {
      ...details,
      about: 'Now private',
      work: 'Updated work'
    };
    const downgrade = writeBatch(alice);
    downgrade.update(doc(alice, 'users', 'alice'), {
      profileDetails: changedDetails,
      profileVisibility: { ...visibility, about: 'onlyMe', work: 'friends' },
      updatedAt: serverTimestamp()
    });
    // Deliberately retain the old friends-only "about" value.
    downgrade.update(doc(alice, 'friendProfiles', 'alice'), {
      about: details.about,
      work: changedDetails.work,
      updatedAt: serverTimestamp()
    });
    await assertFails(downgrade.commit());
  });

  it('prevents creating a friendship without a valid pending request', async () => {
    const charlie = testEnv.authenticatedContext('charlie').firestore();
    await assertFails(setDoc(doc(charlie, 'friendships', 'alice_charlie'), {
      members: ['alice', 'charlie'], createdAt: serverTimestamp(), createdBy: 'charlie'
    }));
  });

  it('prevents an unrelated member from reading another pair\'s friend request', async () => {
    const alice = testEnv.authenticatedContext('alice').firestore();
    const charlie = testEnv.authenticatedContext('charlie').firestore();
    await assertSucceeds(setDoc(doc(alice, 'friendRequests', 'alice_bob'), {
      fromUid: 'alice', toUid: 'bob', status: 'pending', createdAt: serverTimestamp()
    }));
    await assertFails(getDoc(doc(charlie, 'friendRequests', 'alice_bob')));
  });

});
