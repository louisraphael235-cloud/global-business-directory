import test from "node:test";
import assert from "node:assert/strict";
import {
  allowedReviewOrigin,
  constantTimeEqual,
  generateSalt,
  generateSixDigitCode,
  hashOtp,
  isSixDigitCode
} from "./security.js";

test("generated OTPs are six decimal digits", () => {
  for (let index = 0; index < 100; index += 1) {
    assert.match(generateSixDigitCode(), /^\d{6}$/);
  }
});

test("salt is unique-format hexadecimal data", () => {
  const first = generateSalt();
  const second = generateSalt();
  assert.match(first, /^[a-f0-9]{32}$/);
  assert.notEqual(first, second);
});

test("OTP hash is salted and matches only the same code", async () => {
  const hash = await hashOtp("a".repeat(32), "123456");
  assert.equal(hash, await hashOtp("a".repeat(32), "123456"));
  assert.notEqual(hash, await hashOtp("b".repeat(32), "123456"));
  assert.notEqual(hash, await hashOtp("a".repeat(32), "123457"));
});

test("code validator accepts exactly six digits", () => {
  assert.equal(isSixDigitCode("012345"), true);
  assert.equal(isSixDigitCode("12345"), false);
  assert.equal(isSixDigitCode("1234567"), false);
  assert.equal(isSixDigitCode("12a456"), false);
  assert.equal(isSixDigitCode(123456), false);
});

test("constant-time comparison checks complete equal-length strings", () => {
  assert.equal(constantTimeEqual("abcdef", "abcdef"), true);
  assert.equal(constantTimeEqual("abcdef", "abcdeg"), false);
  assert.equal(constantTimeEqual("abc", "abcd"), false);
});

test("CORS allows only HTTPS GBD review preview origins", () => {
  assert.equal(allowedReviewOrigin("https://gbd-rebuild-preview.pages.dev"), true);
  assert.equal(allowedReviewOrigin("https://review-education-autocomplet.gbd-rebuild-preview.pages.dev"), true);
  assert.equal(allowedReviewOrigin("https://global-business-director-7b2ee.web.app"), false);
  assert.equal(allowedReviewOrigin("http://gbd-rebuild-preview.pages.dev"), false);
  assert.equal(allowedReviewOrigin("https://gbd-rebuild-preview.pages.dev.attacker.example"), false);
});
