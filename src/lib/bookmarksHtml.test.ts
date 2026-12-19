import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { decodeHtmlEntities, parseBookmarksHtml } from "./bookmarksHtml";
import { planBookmarkImport } from "./bookmarkImport";
import { normalizeUrl } from "./links";

// A small sample in the Netscape bookmark file format every browser exports.
const SAMPLE = `<!DOCTYPE NETSCAPE-Bookmark-file-1>
<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">
<TITLE>Bookmarks</TITLE>
<H1>Bookmarks</H1>
<DL><p>
    <DT><A HREF="https://root.example.com/" ADD_DATE="1700000000">Root link</A>
    <DT><H3 ADD_DATE="1700000000">Dev</H3>
    <DL><p>
        <DT><A HREF="https://react.dev/learn" ADD_DATE="1704067200">React &amp; docs</A>
        <DT><A HREF="https://docs.python.org/3/" ADD_DATE="1704067201">Python docs</A>
        <DT><H3>Nested deeply</H3>
        <DL><p>
            <DT><A HREF="https://example.com/nested">Nested link</A>
            <DT><A HREF="javascript:alert(1)" ADD_DATE="1704067202">Bookmarklet</A>
        </DL><p>
        <DT><A HREF="https://example.com/after-nested">After nested</A>
    </DL><p>
    <DT><H3>News</H3>
    <DL><p>
        <DT><A HREF="https://news.example.com/today" ADD_DATE="1704067300">Today&#39;s news</A>
        <DT><A HREF="https://react.dev/learn?utm_source=x" ADD_DATE="1704067301">React duplicate</A>
    </DL><p>
</DL><p>`;

describe("bookmarksHtml: decodeHtmlEntities", () => {
  it("decodes named and numeric entities", () => {
    assert.equal(decodeHtmlEntities("React &amp; docs"), "React & docs");
    assert.equal(decodeHtmlEntities("Today&#39;s &#x27;news&#x27;"), "Today's 'news'");
    assert.equal(decodeHtmlEntities("&unknown; &lt;tag&gt;"), "&unknown; <tag>");
  });
});

describe("bookmarksHtml: parseBookmarksHtml", () => {
  const parsed = parseBookmarksHtml(SAMPLE);
  it("reads every valid link, including nested folders and root-level links", () => {
    const urls = parsed.map((item) => item.url);
    assert.deepEqual(urls, [
      "https://root.example.com/",
      "https://react.dev/learn",
      "https://docs.python.org/3/",
      "https://example.com/nested",
      "javascript:alert(1)",
      "https://example.com/after-nested",
      "https://news.example.com/today",
      "https://react.dev/learn?utm_source=x",
    ]);
  });
  it("keeps only the first-level folder name (root links have none)", () => {
    const byUrl = new Map(parsed.map((item) => [item.url, item]));
    assert.equal(byUrl.get("https://root.example.com/")?.folder, "");
    assert.equal(byUrl.get("https://react.dev/learn")?.folder, "Dev");
    assert.equal(byUrl.get("https://example.com/nested")?.folder, "Dev");
    assert.equal(byUrl.get("https://example.com/after-nested")?.folder, "Dev");
    assert.equal(byUrl.get("https://news.example.com/today")?.folder, "News");
  });
  it("decodes titles and converts ADD_DATE seconds to milliseconds", () => {
    const react = parsed.find((item) => item.url === "https://react.dev/learn");
    assert.equal(react?.title, "React & docs");
    assert.equal(react?.addDate, 1704067200 * 1000);
    assert.equal(parsed.find((item) => item.url === "https://news.example.com/today")?.title, "Today's news");
    assert.equal(parsed.find((item) => item.url === "https://example.com/nested")?.addDate, null);
  });
  it("never throws on empty or malformed markup", () => {
    assert.deepEqual(parseBookmarksHtml(""), []);
    assert.deepEqual(parseBookmarksHtml("<html><body>no bookmarks here</body></html>"), []);
    assert.deepEqual(parseBookmarksHtml("<DL><A HREF=>broken</A></DL>"), []);
  });
  it("caps folder names at 40 chars", () => {
    const longName = "F".repeat(80);
    const items = parseBookmarksHtml(`<DL><DT><H3>${longName}</H3><DL><DT><A HREF="https://example.com/">x</A></DL></DL>`);
    assert.equal(items[0]?.folder.length, 40);
  });
});

describe("bookmarkImport: planBookmarkImport", () => {
  const entries = parseBookmarksHtml(SAMPLE);

  it("classifies new, duplicate (in file and existing) and invalid entries", () => {
    const existing = new Set([normalizeUrl("https://docs.python.org/3/")]);
    const plan = planBookmarkImport(entries, { existingCount: 1, existingKeys: existing });
    // 8 entries: 1 invalid (javascript:), 2 duplicates (existing python + repeated react), 5 new.
    assert.equal(plan.preview.invalidCount, 1);
    assert.equal(plan.preview.duplicateCount, 2);
    assert.equal(plan.preview.newCount, 5);
    assert.equal(plan.items.length, 5);
    assert.equal(plan.items.some((item) => item.url.startsWith("javascript:")), false);
  });

  it("reports per-folder counts and respects the selected folders", () => {
    const plan = planBookmarkImport(entries, { folders: ["News"], existingCount: 0, existingKeys: new Set() });
    // News has "today" plus a React URL that only duplicates an unselected Dev entry.
    assert.equal(plan.items.length, 2);
    assert.equal(plan.items[0].folder, "News");
    assert.deepEqual(plan.selected, { total: 2, newCount: 2, duplicateCount: 0, invalidCount: 0 });
    const folderNames = plan.preview.folders.map((folder) => folder.name);
    assert.deepEqual(folderNames, ["", "Dev", "News"]);
    const dev = plan.preview.folders.find((folder) => folder.name === "Dev");
    assert.equal(dev?.total, 5);
    assert.equal(dev?.invalidCount, 1);
    const news = plan.preview.folders.find((folder) => folder.name === "News");
    assert.deepEqual(news, { name: "News", total: 2, newCount: 2, duplicateCount: 0, invalidCount: 0 });
    // Whole-file preview still reports the cross-folder duplicate.
    assert.equal(plan.preview.newCount, 6);
    assert.equal(plan.preview.duplicateCount, 1);
    assert.equal(plan.preview.invalidCount, 1);
  });

  it("caps the import at the 500-link limit and reports how many were skipped", () => {
    const many = Array.from({ length: 12 }, (_, index) => ({ folder: "", title: `Link ${index}`, url: `https://example.com/${index}`, addDate: null }));
    const plan = planBookmarkImport(many, { existingCount: 495, existingKeys: new Set() });
    assert.equal(plan.items.length, 5);
    assert.equal(plan.cappedCount, 7);
    assert.equal(plan.preview.remaining, 5);
  });

  it("includes links that are already at the limit as zero items", () => {
    const many = Array.from({ length: 3 }, (_, index) => ({ folder: "", title: `L${index}`, url: `https://example.com/${index}`, addDate: null }));
    const plan = planBookmarkImport(many, { existingCount: 500, existingKeys: new Set() });
    assert.equal(plan.items.length, 0);
    assert.equal(plan.cappedCount, 3);
  });
});
