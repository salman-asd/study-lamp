import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { shouldHandleSwRequest } from "./swRouting";

describe("service worker routing", () => {
  it("handles only static assets and navigations", () => {
    assert.equal(shouldHandleSwRequest("https://app.example/_next/static/chunk.js", "GET", "cors"), "static");
    assert.equal(shouldHandleSwRequest("https://app.example/icons/icon-192.png", "GET", "cors"), "static");
    assert.equal(shouldHandleSwRequest("https://app.example/goals", "GET", "navigate"), "navigation");
  });

  it("never handles API, auth, or Firebase traffic", () => {
    assert.equal(shouldHandleSwRequest("https://app.example/api/documents/1", "GET", "cors"), null);
    assert.equal(shouldHandleSwRequest("https://app.example/__/auth/handler", "GET", "navigate"), null);
    assert.equal(shouldHandleSwRequest("https://firestore.googleapis.com/v1/projects/x", "GET", "cors"), null);
  });

  it("rejects writes and malformed URLs", () => {
    assert.equal(shouldHandleSwRequest("https://app.example/goals", "POST", "navigate"), null);
    assert.equal(shouldHandleSwRequest("not a url", "GET", "navigate"), null);
  });
});
