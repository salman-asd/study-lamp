import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { withGoogleAccount } from "./googleLinks";

describe("withGoogleAccount", () => {
  const url = "https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQ/preview";
  it("adds the account hint", () => assert.equal(withGoogleAccount(url, "a+b@example.com"), `${url}?authuser=a%2Bb%40example.com`));
  it("leaves the URL alone without a usable address", () => {
    for (const email of [null, undefined, "", "not-an-email"]) assert.equal(withGoogleAccount(url, email), url);
  });
});
