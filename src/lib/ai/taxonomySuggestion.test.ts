import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { MAX_SUGGESTED_TAGS, buildTaxonomyPrompt, parseTaxonomyRequest, parseTaxonomyResponse } from "@/lib/ai/taxonomySuggestion";

const input = { title: "React hooks", description: "", categories: ["Web Development"], tags: ["React"] };

describe("taxonomy suggestion", () => {
  it("requires a title and bounds what it accepts", () => {
    assert.equal(parseTaxonomyRequest({ title: "  " }), null);
    assert.equal(parseTaxonomyRequest({ title: 5 }), null);
    const parsed = parseTaxonomyRequest({
      title: "x".repeat(900),
      categories: [...Array.from({ length: 150 }, (_, i) => `c${i}`), 7, "y".repeat(80)],
      tags: "nope",
    });
    assert.equal(parsed?.title.length, 300);
    assert.equal(parsed?.categories.length, 100);
    assert.deepEqual(parsed?.tags, []);
  });

  it("passes the item as data in the prompt", () => {
    assert.match(buildTaxonomyPrompt(input), /"title":"React hooks"/);
  });

  it("keeps existing spellings, removes duplicates and caps tags", () => {
    const result = parseTaxonomyResponse(
      'Here: {"category":"web development","tags":["react","React","#hooks","a","b","c","d"]}',
      input,
    );
    assert.equal(result?.category, "Web Development");
    assert.deepEqual(result?.tags, ["React", "hooks", "a", "b"]);
    assert.equal(result?.tags.length, MAX_SUGGESTED_TAGS);
  });

  it("rejects replies that are not JSON and ignores bad fields", () => {
    assert.equal(parseTaxonomyResponse("no idea", input), null);
    assert.deepEqual(parseTaxonomyResponse('{"category":null,"tags":"x"}', input), { category: null, tags: [] });
  });
});
