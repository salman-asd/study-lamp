import test from "node:test";
import assert from "node:assert/strict";
import {
  buildWholeNoteClipboardPayload,
  copyWholeNoteToClipboard,
} from "./copyNote";
import {
  LONG_PRESS_DELAY_MS,
  formatLinkPreviewLabel,
  getSafeAnchorHref,
  isWithinTouchTolerance,
  shouldTriggerTouchLinkTap,
} from "./touchLink";

const RICH_NOTE_DOC = {
  type: "doc",
  content: [
    {
      type: "paragraph",
      content: [
        { type: "text", text: "Visit " },
        {
          type: "text",
          text: "Docs",
          marks: [{ type: "link", attrs: { href: "https://example.com/docs" } }],
        },
        { type: "text", text: " or " },
        {
          type: "text",
          text: "Unsafe",
          marks: [{ type: "link", attrs: { href: "javascript:alert(1)" } }],
        },
      ],
    },
    {
      type: "bulletList",
      content: [
        {
          type: "listItem",
          content: [{ type: "paragraph", content: [{ type: "text", text: "Bullet one" }] }],
        },
      ],
    },
    {
      type: "orderedList",
      content: [
        {
          type: "listItem",
          content: [{ type: "paragraph", content: [{ type: "text", text: "Step one" }] }],
        },
      ],
    },
    {
      type: "taskList",
      content: [
        {
          type: "taskItem",
          attrs: { checked: true },
          content: [{ type: "paragraph", content: [{ type: "text", text: "Done item" }] }],
        },
        {
          type: "taskItem",
          attrs: { checked: false },
          content: [{ type: "paragraph", content: [{ type: "text", text: "Todo item" }] }],
        },
      ],
    },
    {
      type: "table",
      content: [
        {
          type: "tableRow",
          content: [
            { type: "tableHeader", content: [{ type: "paragraph", content: [{ type: "text", text: "Topic" }] }] },
            { type: "tableHeader", content: [{ type: "paragraph", content: [{ type: "text", text: "Hours" }] }] },
          ],
        },
        {
          type: "tableRow",
          content: [
            { type: "tableCell", content: [{ type: "paragraph", content: [{ type: "text", text: "SQL" }] }] },
            { type: "tableCell", content: [{ type: "paragraph", content: [{ type: "text", text: "3" }] }] },
          ],
        },
      ],
    },
    {
      type: "codeBlock",
      attrs: { language: "sql" },
      content: [{ type: "text", text: "SELECT id\nFROM notes;" }],
    },
    {
      type: "details",
      content: [
        { type: "detailsSummary", content: [{ type: "text", text: "Hint" }] },
        { type: "detailsContent", content: [{ type: "paragraph", content: [{ type: "text", text: "Hidden answer" }] }] },
      ],
    },
  ],
};

test("buildWholeNoteClipboardPayload outputs title, lists, tasks, tables, links, code, and details in both HTML and Markdown", () => {
  const { html, text } = buildWholeNoteClipboardPayload(RICH_NOTE_DOC, {
    title: "Exam Prep",
    tags: ["sql", "study"],
  });

  // Markdown-style plain text assertions
  assert.match(text, /^# Exam Prep\n\n#sql #study/);
  assert.match(text, /\[Docs\]\(https:\/\/example\.com\/docs\)/);
  assert.ok(!text.includes("javascript:alert"), "unsafe link must not appear in markdown");
  assert.match(text, /- Bullet one/);
  assert.match(text, /1\. Step one/);
  assert.match(text, /- \[x\] Done item/);
  assert.match(text, /- \[ \] Todo item/);
  assert.match(text, /\| Topic \| Hours \|/);
  assert.match(text, /\| SQL \| 3 \|/);
  assert.match(text, /```sql\nSELECT id\nFROM notes;\n```/);
  assert.match(text, /<summary>Hint<\/summary>/);

  // Rich HTML assertions
  assert.match(html, /<h1>Exam Prep<\/h1>/);
  assert.match(html, /<a href="https:\/\/example\.com\/docs">Docs<\/a>/);
  assert.ok(!html.includes("javascript:alert"), "unsafe link href must not appear in HTML");
  assert.match(html, /<ul><li><p>Bullet one<\/p><\/li><\/ul>/);
  assert.match(html, /<ol><li><p>Step one<\/p><\/li><\/ol>/);
  assert.match(html, /<span>☑<\/span> <p>Done item<\/p>/);
  assert.match(html, /<span>☐<\/span> <p>Todo item<\/p>/);
  assert.match(html, /<table[^>]*>.*<th[^>]*><p>Topic<\/p><\/th>/s);
  assert.match(html, /<pre[^>]*><code class="language-sql">SELECT id\nFROM notes;<\/code><\/pre>/);
  assert.match(html, /<details open><summary>Hint<\/summary><p>Hidden answer<\/p><\/details>/);
});

test("buildWholeNoteClipboardPayload defaults empty title to Untitled", () => {
  const { html, text } = buildWholeNoteClipboardPayload({ type: "doc", content: [] }, { title: "   " });
  assert.match(text, /^# Untitled/);
  assert.match(html, /<h1>Untitled<\/h1>/);
});

test("copyWholeNoteToClipboard writes text/html and text/plain via ClipboardItem when supported", async () => {
  const written: Array<Record<string, Blob>> = [];
  class FakeClipboardItem {
    items: Record<string, Blob>;
    constructor(items: Record<string, Blob>) {
      this.items = items;
    }
  }

  const method = await copyWholeNoteToClipboard(
    RICH_NOTE_DOC,
    { title: "Rich Note" },
    {
      ClipboardItemCtor:
        FakeClipboardItem as unknown as new (items: Record<string, Blob>) => ClipboardItem,
      clipboard: {
        write: async (items) => {
          for (const item of items) {
            written.push((item as unknown as FakeClipboardItem).items);
          }
        },
        writeText: async () => {
          throw new Error("should not call writeText when ClipboardItem write succeeds");
        },
      },
    },
  );

  assert.equal(method, "clipboard-item");
  assert.equal(written.length, 1);
  assert.ok(written[0]["text/html"]);
  assert.ok(written[0]["text/plain"]);
  assert.match(await written[0]["text/html"].text(), /<h1>Rich Note<\/h1>/);
  assert.match(await written[0]["text/plain"].text(), /^# Rich Note/);
});

test("copyWholeNoteToClipboard falls back to clipboard.writeText when ClipboardItem write throws or is unavailable", async () => {
  const fallbackWrites: string[] = [];
  class FakeClipboardItem {
    constructor(public items: Record<string, Blob>) {}
  }

  const methodWhenWriteRejects = await copyWholeNoteToClipboard(
    RICH_NOTE_DOC,
    { title: "Fallback Note" },
    {
      ClipboardItemCtor:
        FakeClipboardItem as unknown as new (items: Record<string, Blob>) => ClipboardItem,
      clipboard: {
        write: async () => {
          throw new Error("NotAllowedError");
        },
        writeText: async (txt) => {
          fallbackWrites.push(txt);
        },
      },
    },
  );

  assert.equal(methodWhenWriteRejects, "plain-text");
  assert.equal(fallbackWrites.length, 1);
  assert.match(fallbackWrites[0], /^# Fallback Note/);

  const methodWithoutItem = await copyWholeNoteToClipboard(
    RICH_NOTE_DOC,
    { title: "Plain Only" },
    {
      clipboard: {
        writeText: async (txt) => {
          fallbackWrites.push(txt);
        },
      },
    },
  );

  assert.equal(methodWithoutItem, "plain-text");
  assert.equal(fallbackWrites.length, 2);
  assert.match(fallbackWrites[1], /^# Plain Only/);
});

test("getSafeAnchorHref preserves http, https, mailto and rejects unsafe protocols", () => {
  assert.equal(getSafeAnchorHref("https://example.com/a"), "https://example.com/a");
  assert.equal(getSafeAnchorHref("http://example.com"), "http://example.com/");
  assert.equal(getSafeAnchorHref("mailto:test@example.com"), "mailto:test@example.com");
  assert.equal(getSafeAnchorHref("javascript:alert(1)"), null);
  assert.equal(getSafeAnchorHref("data:text/html,hi"), null);
  assert.equal(getSafeAnchorHref(null), null);
});

test("isWithinTouchTolerance respects movement radius", () => {
  assert.equal(isWithinTouchTolerance(100, 100, 106, 106), true);
  assert.equal(isWithinTouchTolerance(100, 100, 120, 100), false);
});

test("shouldTriggerTouchLinkTap fires only for short stationary touch taps in edit mode", () => {
  assert.equal(
    shouldTriggerTouchLinkTap({
      pointerType: "touch",
      moved: false,
      elapsedMs: 120,
      longPressTriggered: false,
      editable: true,
    }),
    true,
  );
  assert.equal(
    shouldTriggerTouchLinkTap({
      pointerType: "mouse",
      moved: false,
      elapsedMs: 120,
      longPressTriggered: false,
      editable: true,
    }),
    false,
  );
  assert.equal(
    shouldTriggerTouchLinkTap({
      pointerType: "touch",
      moved: false,
      elapsedMs: 120,
      longPressTriggered: false,
      editable: false,
    }),
    false,
  );
  assert.equal(
    shouldTriggerTouchLinkTap({
      pointerType: "touch",
      moved: true,
      elapsedMs: 120,
      longPressTriggered: false,
      editable: true,
    }),
    false,
  );
  assert.equal(
    shouldTriggerTouchLinkTap({
      pointerType: "touch",
      moved: false,
      elapsedMs: LONG_PRESS_DELAY_MS,
      longPressTriggered: true,
      editable: true,
    }),
    false,
  );
});

test("formatLinkPreviewLabel formats host and mailto concisely", () => {
  assert.equal(formatLinkPreviewLabel("https://example.com/"), "example.com");
  assert.equal(formatLinkPreviewLabel("mailto:student@school.edu"), "student@school.edu");
  assert.equal(
    formatLinkPreviewLabel("https://example.com/very/long/nested/path/to/a/resource", 24).length,
    24,
  );
});
