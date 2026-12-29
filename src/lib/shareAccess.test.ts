import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  canManageShare, canReadSharedItem, computeExpiresAt, isShareLinkExpired, isShareLinkLive,
  shareExpiryOptionFromDate, type ShareAccessContext,
} from "./sharing";

const TOKEN = "abc123def456ghi789jkl012mno345";
const base: ShareAccessContext = {
  ownerUid: "owner-1",
  linkEnabled: false,
  linkExpiresAt: null,
  token: TOKEN,
  recipientEmails: ["person@example.com"],
};

describe("share access rules", () => {
  it("lets the owner always read", () => {
    assert.equal(canReadSharedItem(base, { uid: "owner-1", emailVerified: false }), true);
  });

  it("lets a live link be read by anyone, signed in or not", () => {
    const live = { ...base, linkEnabled: true, linkExpiresAt: null };
    assert.equal(canReadSharedItem(live, null), true);
    assert.equal(canReadSharedItem(live, { uid: "viewer", emailVerified: false }), true);
  });

  it("lets a verified recipient read their own share", () => {
    assert.equal(canReadSharedItem(base, { uid: "b", verifiedEmail: "person@example.com", emailVerified: true }), true);
    assert.equal(canReadSharedItem(base, { uid: "b", verifiedEmail: "Person@Example.com", emailVerified: true }), true);
  });

  it("blocks unverified emails and non-recipients", () => {
    assert.equal(canReadSharedItem(base, { uid: "b", verifiedEmail: "person@example.com", emailVerified: false }), false);
    assert.equal(canReadSharedItem(base, { uid: "c", verifiedEmail: "other@example.com", emailVerified: true }), false);
    assert.equal(canReadSharedItem(base, null), false);
  });

  it("blocks a removed person and a cancelled share", () => {
    assert.equal(canReadSharedItem({ ...base, recipientEmails: [] }, { uid: "b", verifiedEmail: "person@example.com", emailVerified: true }), false);
    assert.equal(canReadSharedItem({ ...base, token: "" }, { uid: "owner-1" }), false);
    assert.equal(canReadSharedItem({ ...base, token: "short" }, { uid: "owner-1" }), false);
  });

  it("blocks an expired or disabled link", () => {
    const expired = { ...base, linkEnabled: true, linkExpiresAt: new Date(Date.now() - 60_000) };
    assert.equal(canReadSharedItem(expired, null), false);
    assert.equal(canReadSharedItem({ ...base, linkEnabled: false }, null), false);
  });

  it("prevents non-owners from managing a share", () => {
    assert.equal(canManageShare(base, "viewer-7"), false);
    assert.equal(canManageShare(base, null), false);
    assert.equal(canManageShare(base, "owner-1"), true);
  });
});

describe("share expiry", () => {
  it("treats a missing/null linkExpiresAt as never-expiring", () => {
    const link = { linkEnabled: true, linkExpiresAt: null };
    assert.equal(isShareLinkExpired(link), false);
    assert.equal(isShareLinkLive(link), true);
    assert.equal(isShareLinkLive({ linkEnabled: false, linkExpiresAt: null }), false);
  });

  it("treats a link as expired once linkExpiresAt is in the past", () => {
    const link = { linkEnabled: true, linkExpiresAt: new Date(Date.now() - 60_000) };
    assert.equal(isShareLinkExpired(link), true);
    assert.equal(isShareLinkLive(link), false);
  });

  it("keeps a link live while linkExpiresAt is in the future", () => {
    const link = { linkEnabled: true, linkExpiresAt: new Date(Date.now() + 60_000) };
    assert.equal(isShareLinkExpired(link), false);
    assert.equal(isShareLinkLive(link), true);
  });

  it("computeExpiresAt('never') clears expiry", () => {
    assert.equal(computeExpiresAt("never"), null);
  });

  it("computeExpiresAt('7d'/'30d') adds the right number of days", () => {
    const from = new Date("2024-01-01T00:00:00Z");
    const in7 = computeExpiresAt("7d", from);
    const in30 = computeExpiresAt("30d", from);
    assert.equal(in7?.toISOString(), "2024-01-08T00:00:00.000Z");
    assert.equal(in30?.toISOString(), "2024-01-31T00:00:00.000Z");
  });

  it("shareExpiryOptionFromDate buckets a stored expiry back to an option", () => {
    assert.equal(shareExpiryOptionFromDate(null), "never");
    assert.equal(shareExpiryOptionFromDate(new Date(Date.now() - 1000)), "never");
    assert.equal(shareExpiryOptionFromDate(new Date(Date.now() + 3 * 24 * 60 * 60 * 1000)), "7d");
    assert.equal(shareExpiryOptionFromDate(new Date(Date.now() + 20 * 24 * 60 * 60 * 1000)), "30d");
  });
});
