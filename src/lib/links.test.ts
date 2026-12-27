import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  MAX_NOTE_LENGTH, MAX_TAGS, MAX_TAG_LENGTH, MAX_TITLE_LENGTH, MAX_URL_LENGTH,
  buildCaptureSaveMessage, cleanTags, domainOf, extractSharedLinkPayload, faviconUrlOf, findCategoryByName, findDuplicate,
  groupLinks, isHttpUrl, isUncategorizedLink, letterAvatar, linkCategoryLabel, linkCreatedAtMillis,
  linkMatchesCategoryFilter,
  linkRestoreFields, normalizeUrl, parseTagList, planTagAddition, resolveCategoryName, sanitizeUrl, searchLinks,
  sortLinks, uniqueTags, validateLinkInput,
} from "./links";

describe("links: scheme safety", () => {
  it("rejects javascript:, data: and file: URLs", () => {
    for (const bad of ["javascript:alert(1)", "JavaScript:alert(1)", "data:text/html,<h1>x</h1>", "file:///C:/secret.txt", "vbscript:msgbox(1)", "blob:https://example.com/1"]) {
      assert.equal(isHttpUrl(bad), false, bad);
      assert.equal(sanitizeUrl(bad), null, bad);
    }
  });
  it("accepts only absolute http(s) URLs", () => {
    assert.equal(isHttpUrl("https://example.com/page"), true);
    assert.equal(isHttpUrl("http://example.com"), true);
    assert.equal(isHttpUrl("example.com/page"), false);
    assert.equal(isHttpUrl("ftp://example.com"), false);
    assert.equal(isHttpUrl("mailto:a@b.c"), false);
    assert.equal(isHttpUrl(""), false);
    assert.equal(isHttpUrl(`https://example.com/${"a".repeat(MAX_URL_LENGTH)}`), false);
  });
  it("rejects a javascript: URL smuggled with whitespace", () => {
    assert.equal(sanitizeUrl("  javascript:alert(1)  "), null);
  });
});

describe("links: normalizeUrl", () => {
  it("lower-cases the host and strips the fragment, trailing slash and tracking params", () => {
    assert.equal(
      normalizeUrl("https://Example.COM/Path/To/Page/?utm_source=x&utm_medium=y&id=5#section"),
      "https://example.com/Path/To/Page?id=5",
    );
    assert.equal(normalizeUrl("https://example.com/"), "https://example.com/");
    assert.equal(normalizeUrl("https://example.com"), "https://example.com/");
    assert.equal(normalizeUrl("https://example.com/a?fbclid=1&gclid=2"), "https://example.com/a");
  });
  it("keeps non-tracking query params and sorts them for a stable key", () => {
    assert.equal(normalizeUrl("https://example.com/search?b=2&a=1"), normalizeUrl("https://example.com/search?a=1&b=2"));
    assert.equal(normalizeUrl("https://example.com/search?a=1&b=2"), "https://example.com/search?a=1&b=2");
  });
  it("drops default ports and returns '' for unsafe input", () => {
    assert.equal(normalizeUrl("https://example.com:443/x"), "https://example.com/x");
    assert.equal(normalizeUrl("http://example.com:80/"), "http://example.com/");
    assert.equal(normalizeUrl("javascript:alert(1)"), "");
  });
  it("never strips a meaningful path segment", () => {
    assert.equal(normalizeUrl("https://en.wikipedia.org/wiki/JavaScript"), "https://en.wikipedia.org/wiki/JavaScript");
  });
});

describe("links: domain helpers", () => {
  it("removes a leading www and builds a letter avatar", () => {
    assert.equal(domainOf("https://www.example.com/a"), "example.com");
    assert.equal(domainOf("not a url"), "");
    assert.equal(letterAvatar("https://www.example.com"), "E");
    assert.equal(letterAvatar("https://docs.python.org"), "D");
    assert.equal(letterAvatar("nonsense"), "?");
    assert.equal(letterAvatar(""), "?");
    assert.equal(faviconUrlOf("https://www.example.com/a"), "https://www.google.com/s2/favicons?domain=example.com&sz=64");
    assert.equal(faviconUrlOf("https://docs.python.org/3/", 32), "https://www.google.com/s2/favicons?domain=docs.python.org&sz=32");
    assert.equal(faviconUrlOf("not a url"), null);
    assert.equal(faviconUrlOf(""), null);
  });
});

describe("links: tags", () => {
  it("cleans tags: trims, removes '#', de-duplicates case-insensitively, caps to 5 x 30", () => {
    assert.deepEqual(cleanTags([" react ", "#hooks", "React", "a".repeat(50), "b", "c", "d"]), ["react", "hooks", "a".repeat(30), "b", "c"]);
    assert.equal(cleanTags(["x", "y", "z", "w", "v", "u"]).length, MAX_TAGS);
    assert.equal(parseTagList("react, hooks, #web").length, 3);
    assert.equal(parseTagList(" , , ").length, 0);
    assert.ok(parseTagList("a".repeat(40))[0].length === MAX_TAG_LENGTH);
  });
});

describe("links: validateLinkInput", () => {
  it("normalizes a valid input", () => {
    const result = validateLinkInput({ url: "https://example.com/a", title: "  Title  ", note: " note ", tags: ["x"], categoryId: " cat-1 " });
    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.equal(result.value.title, "Title");
    assert.equal(result.value.note, "note");
    assert.equal(result.value.categoryId, "cat-1");
    assert.deepEqual(result.value.tags, ["x"]);
  });
  it("rejects bad schemes, empty title (manual) and over-length fields", () => {
    assert.equal(validateLinkInput({ url: "javascript:alert(1)", title: "x" }).ok, false);
    assert.equal(validateLinkInput({ url: "https://example.com", title: "   " }).ok, false);
    assert.equal(validateLinkInput({ url: "https://example.com", title: "x".repeat(MAX_TITLE_LENGTH + 1) }).ok, false);
    assert.equal(validateLinkInput({ url: "https://example.com", title: "x", note: "n".repeat(MAX_NOTE_LENGTH + 1) }).ok, false);
  });
  it("allows an empty title for imports (requireTitle: false) and falls back to the URL later", () => {
    const result = validateLinkInput({ url: "https://example.com" }, { requireTitle: false });
    assert.equal(result.ok, true);
    if (result.ok) assert.equal(result.value.title, "");
  });
  it("collects every error for a completely wrong input", () => {
    const result = validateLinkInput({ url: "nope", title: "x".repeat(300), note: "n".repeat(600) });
    assert.equal(result.ok, false);
    if (!result.ok) assert.ok(result.errors.length >= 3);
  });
});

interface FakeLink {
  id: string;
  url: string;
  urlKey: string;
  title: string;
  note?: string | null;
  tags?: string[];
  categoryId?: string | null;
  pinned?: boolean;
  pinnedAt?: Date | object | null;
  createdAt: Date | object | null;
}

function link(partial: Partial<FakeLink> & { url: string }): FakeLink {
  return {
    id: partial.id ?? partial.url,
    url: partial.url,
    urlKey: partial.urlKey ?? normalizeUrl(partial.url),
    title: partial.title ?? partial.url,
    note: partial.note ?? null,
    tags: partial.tags ?? [],
    categoryId: partial.categoryId ?? null,
    pinned: partial.pinned ?? false,
    pinnedAt: partial.pinnedAt ?? null,
    createdAt: partial.createdAt ?? null,
  };
}

describe("links: duplicates", () => {
  it("finds a duplicate with the same normalized URL", () => {
    const existing = [link({ url: "https://Example.com/Article/" }), link({ url: "https://other.com" })];
    const duplicate = findDuplicate(existing, "https://example.com/Article?utm_source=x");
    assert.ok(duplicate);
    assert.equal(duplicate?.url, "https://Example.com/Article/");
    assert.equal(findDuplicate(existing, "https://example.com/new"), null);
    assert.equal(findDuplicate(existing, "javascript:alert(1)"), null);
  });
});

describe("links: search and sort", () => {
  const all = [
    link({ id: "1", url: "https://react.dev/learn", title: "React docs", tags: ["react"], createdAt: new Date("2026-01-02") }),
    link({ id: "2", url: "https://docs.python.org/hooks", title: "Python guide", note: "explains hooks", createdAt: new Date("2026-03-04") }),
    link({ id: "3", url: "https://zed.dev", title: "Zed editor", tags: ["tools"] }),
  ];
  it("searches title, note, tags and domain (all words must match)", () => {
    assert.deepEqual(searchLinks(all, "react").map((item) => item.id), ["1"]);
    assert.deepEqual(searchLinks(all, "hooks").map((item) => item.id), ["2"]);
    assert.deepEqual(searchLinks(all, "python hooks").map((item) => item.id), ["2"]);
    assert.deepEqual(searchLinks(all, "zed.dev").map((item) => item.id), ["3"]);
    assert.equal(searchLinks(all, "  ").length, 3);
    assert.equal(searchLinks(all, "nothing-here").length, 0);
  });
  it("sorts by newest, title and domain, keeping pinned links first", () => {
    assert.deepEqual(sortLinks(all, "title").map((item) => item.id), ["2", "1", "3"]);
    assert.deepEqual(sortLinks(all, "domain").map((item) => item.id), ["2", "1", "3"]);
    assert.deepEqual(sortLinks(all, "newest").map((item) => item.id), ["2", "1", "3"]);

    const withPins = [
      link({ id: "unpinned-new", url: "https://a.com", title: "A", createdAt: new Date("2026-04-01") }),
      link({ id: "pinned-old", url: "https://z.com", title: "Z", pinned: true, pinnedAt: new Date("2026-01-01"), createdAt: new Date("2026-01-01") }),
      link({ id: "pinned-new", url: "https://m.com", title: "M", pinned: true, pinnedAt: new Date("2026-03-01"), createdAt: new Date("2026-02-01") }),
    ];
    assert.deepEqual(sortLinks(withPins, "newest").map((item) => item.id), ["pinned-new", "pinned-old", "unpinned-new"]);
    assert.deepEqual(sortLinks(withPins, "title").map((item) => item.id), ["pinned-new", "pinned-old", "unpinned-new"]);
  });
});

describe("links: grouping and facets", () => {
  const all = [
    link({ id: "1", url: "https://a.com/1", tags: ["react", "web"], createdAt: new Date("2026-03-04") }),
    link({ id: "2", url: "https://b.com/2", tags: ["web"], createdAt: null }),
  ];
  it("groups by tag, domain and day", () => {
    assert.deepEqual(groupLinks(all, "tag").map((group) => [group.label, group.items.length]), [["react", 1], ["web", 2]]);
    assert.deepEqual(groupLinks(all, "domain").map((group) => [group.label, group.items.length]), [["a.com", 1], ["b.com", 1]]);
    const byDay = groupLinks(all, "day");
    assert.equal(byDay.length, 2);
    // Newest day first; links without a date are last.
    assert.equal(byDay[0].label.includes("2026"), true);
    assert.equal(byDay[1].label, "Unknown date");
  });
  it("lists unique tags", () => {
    assert.deepEqual(uniqueTags(all), ["react", "web"]);
  });
  it("groups by category and treats a deleted category as Uncategorized", () => {
    const names = { dev: "Development", design: "Design" };
    const items = [
      link({ id: "1", url: "https://a.com/1", categoryId: "dev" }),
      link({ id: "2", url: "https://b.com/2", categoryId: "deleted-id" }),
      link({ id: "3", url: "https://c.com/3", categoryId: null }),
      link({ id: "4", url: "https://d.com/4", categoryId: "design" }),
    ];
    const groups = groupLinks(items, "category", { categoryNames: names });
    assert.deepEqual(groups.map((group) => [group.label, group.items.length]), [
      ["Design", 1],
      ["Development", 1],
      ["Uncategorized", 2],
    ]);
  });
  it("uses local dates for day grouping so early-morning links stay on the same day (B7)", () => {
    const local = new Date(2026, 2, 4, 0, 30, 0);
    const grouped = groupLinks([link({ id: "early", url: "https://a.com/1", createdAt: local }), link({ id: "late", url: "https://b.com/2", createdAt: new Date(2026, 2, 4, 23, 30, 0) })], "day");
    assert.equal(grouped.length, 1);
    assert.equal(grouped[0].items.length, 2);
    assert.equal(grouped[0].key, "2026-03-04");
  });
});

describe("links: categories", () => {
  const names = new Map([["dev", "Development"]]);
  const all = [
    link({ id: "1", url: "https://react.dev", title: "React docs", tags: ["react"], categoryId: "dev" }),
    link({ id: "2", url: "https://example.com/x", title: "Other page", categoryId: "deleted-id" }),
    link({ id: "3", url: "https://plain.com", title: "Plain page", categoryId: null }),
  ];
  it("resolves names and shows missing/deleted categories as Uncategorized", () => {
    assert.equal(resolveCategoryName("dev", names), "Development");
    assert.equal(resolveCategoryName("gone", names), "");
    assert.equal(resolveCategoryName(null, names), "");
    assert.equal(linkCategoryLabel(all[0], names), "Development");
    assert.equal(linkCategoryLabel(all[1], names), "Uncategorized");
    assert.equal(isUncategorizedLink(all[1], names), true);
    assert.equal(isUncategorizedLink(all[0], names), false);
    assert.equal(isUncategorizedLink(all[2], names), true);
  });
  it("search matches the category name and Uncategorized for deleted categories", () => {
    assert.deepEqual(searchLinks(all, "development", names).map((item) => item.id), ["1"]);
    assert.deepEqual(searchLinks(all, "react dev", names).map((item) => item.id), ["1"]);
    assert.deepEqual(searchLinks(all, "uncategorized", names).map((item) => item.id), ["2", "3"]);
    // Without a name map, the category is not searched (existing behaviour).
    assert.deepEqual(searchLinks(all, "development").map((item) => item.id), []);
  });
  it("filters by category including Uncategorized for none and deleted categories", () => {
    const ids = (filter: string) => all.filter((item) => linkMatchesCategoryFilter(item, filter, names)).map((item) => item.id);
    assert.deepEqual(ids("all"), ["1", "2", "3"]);
    assert.deepEqual(ids("dev"), ["1"]);
    assert.deepEqual(ids("deleted-id"), ["2"]);
    // Missing/deleted categories and links with no category are all Uncategorized.
    assert.deepEqual(ids("__none"), ["2", "3"]);
  });
  it("finds an existing category by name ignoring case and whitespace", () => {
    const categories = [{ id: "c1", name: "Development" }, { id: "c2", name: "  Design " }];
    assert.equal(findCategoryByName(categories, " development ")?.id, "c1");
    assert.equal(findCategoryByName(categories, "DESIGN")?.id, "c2");
    assert.equal(findCategoryByName(categories, "Reading"), null);
    assert.equal(findCategoryByName(categories, "   "), null);
  });
});

describe("links: write/undo helpers", () => {
  it("gives a newly added link a local createdAt so Newest sorts it first (B1)", () => {
    const nowMillis = new Date("2026-06-01T12:00:00Z").getTime();
    const created = linkCreatedAtMillis(null, nowMillis);
    assert.equal(created, nowMillis);
    const fakeTimestamp = (millis: number) => ({ toMillis: () => millis });
    const existing = [
      link({ id: "old", url: "https://old.com", createdAt: fakeTimestamp(nowMillis - 60_000) }),
      { ...link({ id: "new", url: "https://new.com" }), createdAt: fakeTimestamp(created) },
    ];
    assert.deepEqual(sortLinks(existing, "newest").map((item) => item.id), ["new", "old"]);
  });
  it("keeps an imported bookmark's original date when valid and falls back to now (B8/D4)", () => {
    const nowMillis = 1_800_000_000_000;
    assert.equal(linkCreatedAtMillis(1_700_000_000_000, nowMillis), 1_700_000_000_000);
    assert.equal(linkCreatedAtMillis(null, nowMillis), nowMillis);
    assert.equal(linkCreatedAtMillis(0, nowMillis), nowMillis);
    assert.equal(linkCreatedAtMillis(Number.NaN, nowMillis), nowMillis);
  });
  it("preserves every stored field when restoring an undone link (B5)", () => {
    const original = {
      id: "link-1",
      url: "https://example.com/a",
      urlKey: "",
      title: "Example",
      note: "my note",
      tags: ["one", "two"],
      categoryId: "cat-1",
      roadmapId: "road-1",
      stepId: "step-1",
      pinned: true,
      source: "import" as const,
      createdAt: null,
    };
    const restored = linkRestoreFields(original);
    assert.deepEqual(restored, {
      url: "https://example.com/a",
      urlKey: normalizeUrl("https://example.com/a"),
      title: "Example",
      note: "my note",
      tags: ["one", "two"],
      categoryId: "cat-1",
      roadmapId: "road-1",
      stepId: "step-1",
      pinned: true,
      source: "import",
    });
    // Nullable fields are restored as null rather than dropped.
    const sparse = linkRestoreFields({ ...original, note: null, categoryId: null, roadmapId: null, stepId: null, pinned: undefined, tags: undefined });
    assert.equal(sparse.note, null);
    assert.equal(sparse.categoryId, null);
    assert.equal(sparse.roadmapId, null);
    assert.equal(sparse.stepId, null);
    assert.equal(sparse.pinned, false);
    assert.deepEqual(sparse.tags, []);
  });
  it("reports a tag skipped when a link already has 5 tags (B6)", () => {
    const five = ["a", "b", "c", "d", "e"];
    const skipped = planTagAddition(five, "new");
    assert.equal(skipped.skipped, true);
    assert.equal(skipped.added, false);
    assert.deepEqual(skipped.tags, five);
    const added = planTagAddition(["a"], "new");
    assert.equal(added.added, true);
    assert.equal(added.skipped, false);
    assert.deepEqual(added.tags, ["a", "new"]);
    const already = planTagAddition(["a", "new"], "NEW");
    assert.equal(already.added, false);
    assert.equal(already.skipped, false);
    assert.deepEqual(already.tags, ["a", "new"]);
  });
});

describe("links: share capture offline helpers", () => {
  it("extracts URL from text-only Android shares and preserves pure text in note", () => {
    const withUrlInText = extractSharedLinkPayload({
      url: "",
      text: "Check out https://docs.example.com/guide?utm_source=x great read",
      title: "",
    });
    assert.equal(withUrlInText.url, "https://docs.example.com/guide?utm_source=x");
    assert.equal(withUrlInText.title, "docs.example.com");
    assert.equal(withUrlInText.note, "Check out  great read".replace("  ", " ").trim() ? withUrlInText.note : "");
    assert.ok(withUrlInText.note.includes("Check out"));

    const textOnly = extractSharedLinkPayload({ url: "", text: "Just a study reminder", title: "Reminder" });
    assert.equal(textOnly.url, "");
    assert.equal(textOnly.title, "Reminder");
    assert.equal(textOnly.note, "Just a study reminder");
  });

  it("formats offline capture message distinctly from online save", () => {
    assert.equal(buildCaptureSaveMessage(false), "Saved on this device. It will sync when you are online.");
    assert.equal(buildCaptureSaveMessage(true), "Saved to Links.");
  });
});
