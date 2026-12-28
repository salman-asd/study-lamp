import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { summarizeShareAccess } from "@/lib/shareSummary";
import type { ShareRecord } from "@/types";

const at = (date: Date) => date as unknown as ShareRecord["expiresAt"] & ShareRecord["revokedAt"];

const share = { visibility: "private" as const, expiresAt: null, revokedAt: null };

describe("summarizeShareAccess", () => {
  it("is private with no shares, or with only an unused private link record", () => {
    assert.equal(summarizeShareAccess([]), "private");
    assert.equal(summarizeShareAccess([share]), "private");
  });
  it("reports people added individually", () => {
    assert.equal(summarizeShareAccess([{ ...share, recipientEmail: "a@example.com" }]), "people");
  });
  it("reports an open link, including old records marked public", () => {
    assert.equal(summarizeShareAccess([{ ...share, visibility: "unlisted" }]), "link");
    assert.equal(summarizeShareAccess([share, { ...share, visibility: "public" }]), "link");
  });
  it("ignores revoked and expired shares", () => {
    assert.equal(summarizeShareAccess([{ ...share, visibility: "unlisted", revokedAt: at(new Date()) }]), "private");
    assert.equal(summarizeShareAccess([{ ...share, visibility: "unlisted", expiresAt: at(new Date(0)) }]), "private");
  });
});
