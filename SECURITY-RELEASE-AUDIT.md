# Firestore security and release audit

## Current deployment configuration

- Firebase project alias: `global-business-director-7b2ee`.
- `firebase.json` currently configures Hosting only.
- There is no tracked `firestore.rules` file in the repository.
- Therefore a Hosting deployment from this repository does not version or deploy the Firestore rules supplied separately in chat.

## Required before release

1. Add the exact, reviewed production Firestore rules to `firestore.rules`.
2. Add the Firestore rules deployment mapping to `firebase.json`:
   ```json
   {
     "firestore": {
       "rules": "firestore.rules"
     }
   }
   ```
   Merge this key with the existing Hosting configuration; do not replace the Hosting configuration.
3. Run Firestore Rules Unit Tests against the Firebase Emulator before deploying rules.
4. Confirm the live Firebase project alias and active administrator UID before any deployment.
5. Deploy Hosting and Firestore rules as separate, explicitly reviewed release steps. Never assume a Hosting deploy updates Firestore rules.

## Findings from the Firestore rules text supplied for review

These are review items, not changes to the live rules:

- **Messaging reports:** validate that `reportedUserId` is the other participant in the specified conversation. The current create rule checks participation but does not bind the reported UID to the other participant.
- **Community reports:** verify the reported post exists and that `postOwnerId` matches the post's actual owner before accepting the report.
- **Member blocking:** the current `blockedUsers` update uses `ownArrayChange`, which only permits adding/removing the signed-in user's own UID. That prevents the normal operation of blocking another member. Replace it with a bounded, validated one-target change rule.
- **Member-to-member conversations:** when creating a member conversation, check that the other account is not disabled in `accountControls`. Consider the same active-account check when creating follows and calls.
- **Call signaling upgrades:** restrict `upgrade-offer` to the caller and `upgrade-answer` to the callee, and validate the recipient for each signaling kind.
- **Review creation:** require the referenced business to exist and be approved before accepting a review.

## Confirmed admin UI checks

The reviewed admin home, review inbox, member management and settings pages all contain the designated administrator UID check. This is a client-side visibility gate only; Firestore rules remain the actual data authorization boundary.

## Account deletion

The in-app request workflow is a support request only. It must not be described as automatic account deletion. Actual Auth-user deletion and any preservation/anonymization of shared content require a trusted server-side process and a separate tested implementation.

## Release status

This audit does not change production rules and does not deploy anything. The missing tracked rules file is a release blocker until the exact live rules are added and tested.
