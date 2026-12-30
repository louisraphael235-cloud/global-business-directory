import { test } from "node:test";
import assert from "node:assert/strict";
import { appendVerifiedBadge, clearVerifiedBadge } from "../verification-badge.js";

function makeTarget() {
  const children = [];
  const document = {
    createElement(tag) {
      return {
        tagName: tag.toUpperCase(),
        attributes: {},
        className: "",
        setAttribute(name, value) { this.attributes[name] = value; },
        remove() { const index = children.indexOf(this); if (index >= 0) children.splice(index, 1); }
      };
    }
  };
  return {
    ownerDocument: document,
    children,
    appendChild(node) { children.push(node); return node; },
    querySelectorAll(selector) {
      assert.equal(selector, '[data-gbd-verification-badge="true"]');
      return children.filter(node => node.attributes["data-gbd-verification-badge"] === "true");
    }
  };
}

test("does not render a badge for missing, pending, rejected, or untrusted status", () => {
  for (const status of [undefined, null, {}, { status: "pending", source: "gbd-verification" }, { status: "verified", source: "profile-field" }]) {
    const target = makeTarget();
    assert.equal(appendVerifiedBadge(target, status), null);
    assert.equal(target.children.length, 0);
  }
});

test("renders exactly one accessible Facebook-style badge for trusted verified status", () => {
  const target = makeTarget();
  const badge = appendVerifiedBadge(target, { status: "verified", source: "gbd-verification" });
  assert.equal(target.children.length, 1);
  assert.equal(badge.className, "verified-check");
  assert.equal(badge.attributes.role, "img");
  assert.equal(badge.attributes["aria-label"], "Verified by GBD");
  assert.equal(badge.attributes.title, "Verified by GBD");
});

test("clears previously rendered verification badges", () => {
  const target = makeTarget();
  appendVerifiedBadge(target, { status: "verified", source: "gbd-verification" });
  clearVerifiedBadge(target);
  assert.equal(target.children.length, 0);
});
