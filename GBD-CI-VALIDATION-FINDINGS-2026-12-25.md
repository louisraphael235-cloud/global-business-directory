# GBD CI Validation Findings — 2026-12-25

## Scope
Review-branch CI inspection only. No application code, deployed Firebase rules, or production configuration was changed.

## Run inspected
- Workflow: GBD Site Checks
- Run: 51841186763
- Pull request: #229
- Review head: 87ec236bf4abdc1c7eba0b396618e9054b82575a

## Confirmed results at inspection
- Education search tests: passed.
- Browser smoke tests: still running.
- Firestore candidate tests: still running.
- Static site checks: failed.

## Static-site failure
The validator scanned 40 HTML pages, syntax-checked 132 inline JavaScript blocks, and checked 456 local links/assets. It found a JavaScript syntax error in `member.html`:

```js
async function syncPublicProfile(){return save({})}
```

Error:
`SyntaxError: Identifier 'syncPublicProfile' has already been declared`

The source audit had already identified duplicate declarations of `syncPublicProfile`. This CI run independently confirms that the duplicate declaration currently prevents the static validator from passing.

The validator also warned that Firestore rules are not configured in `firebase.json` or the configured rules file is missing. This is a release-review warning: the exact deployed production Firestore rules must be verified separately before any release claim.

## RTDB presence emulator run
- Workflow run: 51841248012
- At inspection: in progress; no pass/fail conclusion available.
- The isolated RTDB fixture and tests do not validate the currently deployed production RTDB rules.

## Required follow-up
1. Review the two `syncPublicProfile` declarations in `member.html` and decide which implementation should remain. Do not delete or rewrite either declaration without reviewing the surrounding callers and intended behavior.
2. Re-run static site checks after an approved review-branch correction.
3. Wait for browser and Firestore candidate jobs to finish; record their actual conclusions.
4. Wait for RTDB emulator tests to finish and inspect any failing assertion/log.
5. Obtain the exact deployed Firestore and RTDB rules before asserting production compatibility.

## Safety boundary
This document records CI evidence only. No fix has been applied and no production deployment is authorized by this audit.
