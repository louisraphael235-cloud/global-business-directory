import test from "node:test";
import assert from "node:assert/strict";
import { buildPublicBusinessProjection } from "../src/public-business-projection.js";

const valid = () => ({
  status: "approved",
  businessName: "Example Shop",
  category: "Retail",
  country: "Canada",
  city: "Toronto",
  description: "A local shop serving customers with useful products.",
  offerings: ["Goods", "Services"],
  address: "Private street address",
  phone: "+15550000000",
  website: "https://private.example",
  ownerId: "private-owner-id",
  ownerEmail: "owner@example.test",
  verificationStatus: "approved",
  verified: true,
  profilePhoto: "https://res.cloudinary.com/demo/image/upload/shop.jpg",
  coverPhoto: "http://insecure.example/cover.jpg",
  photos: [
    "https://res.cloudinary.com/demo/image/upload/one.jpg",
    "javascript:alert(1)"
  ]
});

test("publishes only an approved, sanitized public business projection", () => {
  const projection = buildPublicBusinessProjection({
    businessId: "shop-1", business: valid(), now: "SERVER_TIME"
  });
  assert.deepEqual(projection, {
    businessId: "shop-1",
    businessName: "Example Shop",
    category: "Retail",
    country: "Canada",
    city: "Toronto",
    description: "A local shop serving customers with useful products.",
    offerings: ["Goods", "Services"],
    profilePhoto: "https://res.cloudinary.com/demo/image/upload/shop.jpg",
    coverPhoto: "",
    photos: ["https://res.cloudinary.com/demo/image/upload/one.jpg"],
    published: true,
    publishedAt: "SERVER_TIME",
    updatedAt: "SERVER_TIME"
  });
  for (const privateKey of ["ownerId", "ownerEmail", "address", "phone", "website", "verified", "verificationStatus"]) {
    assert.equal(privateKey in projection, false, privateKey + " must never be projected");
  }
});


test("publishes contact fields only when the owner explicitly opts in", () => {
  const business = { ...valid(), publicContactVisibility: { address: true, phone: true, website: true } };
  const projection = buildPublicBusinessProjection({ businessId: "shop-1", business, now: 1 });
  assert.equal(projection.address, "Private street address");
  assert.equal(projection.phone, "+15550000000");
  assert.equal(projection.website, "https://private.example/");
});

test("keeps contact fields private by default and rejects unsafe public website URLs", () => {
  const business = { ...valid(), publicContactVisibility: { address: false, phone: false, website: true }, website: "javascript:alert(1)" };
  const projection = buildPublicBusinessProjection({ businessId: "shop-1", business, now: 1 });
  assert.equal("address" in projection, false);
  assert.equal("phone" in projection, false);
  assert.equal(projection.website, "");
});

for (const [label, mutate] of [
  ["pending listing", x => { x.status = "pending"; }],
  ["rejected listing", x => { x.status = "rejected"; }],
  ["suspended listing", x => { x.suspendedAt = new Date(); }],
  ["deleted listing", x => { x.deletedAt = new Date(); }],
  ["missing business name", x => { x.businessName = ""; }],
  ["missing category", x => { x.category = ""; }]
]) {
  test("does not publish " + label, () => {
    const business = { ...valid(), status: "approved" };
    mutate(business);
    assert.equal(buildPublicBusinessProjection({ businessId: "shop-1", business, now: 1 }), null);
  });
}

test("fails closed for malformed identity or source record", () => {
  assert.equal(buildPublicBusinessProjection({ businessId: "", business: valid(), now: 1 }), null);
  assert.equal(buildPublicBusinessProjection({ businessId: "shop-1", business: null, now: 1 }), null);
});
