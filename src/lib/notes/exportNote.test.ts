import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildNoteExport,
  noteToHtmlDocument,
  noteToJson,
  noteToMarkdown,
  noteToPlainText,
  sanitizeFileName,
} from "./exportNote";

const sampleDoc = {
  type: "doc",
  content: [
    { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "Key Concepts" }] },
    {
      type: "paragraph",
      content: [
        { type: "text", text: "Hello " },
        { type: "text", text: "world", marks: [{ type: "bold" }] },
        { type: "text", text: " and " },
        { type: "text", text: "Study Lamp", marks: [{ type: "link", attrs: { href: "https://example.com" } }] },
        { type: "text", text: "!" },
      ],
    },
    {
      type: "taskList",
      content: [
        { type: "taskItem", attrs: { checked: true }, content: [{ type: "paragraph", content: [{ type: "text", text: "Done task" }] }] },
        { type: "taskItem", attrs: { checked: false }, content: [{ type: "paragraph", content: [{ type: "text", text: "Pending task" }] }] },
      ],
    },
    {
      type: "codeBlock",
      attrs: { language: "ts" },
      content: [{ type: "text", text: "const x = 42;" }],
    },
    {
      type: "table",
      content: [
        {
          type: "tableRow",
          content: [
            { type: "tableHeader", content: [{ type: "paragraph", content: [{ type: "text", text: "Col A" }] }] },
            { type: "tableHeader", content: [{ type: "paragraph", content: [{ type: "text", text: "Col B" }] }] },
          ],
        },
        {
          type: "tableRow",
          content: [
            { type: "tableCell", content: [{ type: "paragraph", content: [{ type: "text", text: "1" }] }] },
            { type: "tableCell", content: [{ type: "paragraph", content: [{ type: "text", text: "2" }] }] },
          ],
        },
      ],
    },
  ],
};

describe("notes multi-format export", () => {
  it("sanitizes titles into safe filenames", () => {
    assert.equal(sanitizeFileName("  Week 1: Physics / Notes? "), "Week-1-Physics-Notes");
    assert.equal(sanitizeFileName(""), "untitled-note");
  });

  it("exports rich Tiptap JSON to Markdown cleanly", () => {
    const md = noteToMarkdown(sampleDoc, { title: "Physics 101", tags: ["exam", "ch1"] });
    assert.ok(md.includes("# Physics 101"));
    assert.ok(md.includes("#exam #ch1"));
    assert.ok(md.includes("## Key Concepts"));
    assert.ok(md.includes("Hello **world** and [Study Lamp](https://example.com)!"));
    assert.ok(md.includes("- [x] Done task"));
    assert.ok(md.includes("- [ ] Pending task"));
    assert.ok(md.includes("```ts\nconst x = 42;\n```"));
    assert.ok(md.includes("| Col A | Col B |"));
  });

  it("exports to HTML and escapes unsafe characters and javascript: links", () => {
    const unsafeDoc = {
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [
            {
              type: "text",
              text: "<script>alert(1)</script>",
              marks: [{ type: "link", attrs: { href: "javascript:alert(1)" } }],
            },
          ],
        },
      ],
    };
    const html = noteToHtmlDocument(unsafeDoc, { title: "<Title>" });
    assert.ok(html.includes("&lt;Title&gt;"));
    assert.ok(html.includes("&lt;script&gt;alert(1)&lt;/script&gt;"));
    assert.ok(!html.includes("javascript:alert(1)"));
  });

  it("exports structured Plain Text and portable JSON", () => {
    const txt = noteToPlainText(sampleDoc, { title: "Physics 101", tags: ["ch1"] });
    assert.ok(txt.includes("Physics 101"));
    assert.ok(txt.includes("[x] Done task"));
    assert.ok(txt.includes("Col A\tCol B"));

    const jsonStr = noteToJson(sampleDoc, {
      title: "Physics 101",
      pageId: "p1",
      exportedAt: "2026-12-21T00:00:00.000Z",
    });
    const parsed = JSON.parse(jsonStr);
    assert.equal(parsed.format, "study-lamp-note-v1");
    assert.equal(parsed.pageId, "p1");
    assert.equal(parsed.title, "Physics 101");
  });

  it("builds filenames and mime types for all 5 export formats", () => {
    assert.equal(buildNoteExport("markdown", sampleDoc, { title: "My Note" }).filename, "My-Note.md");
    assert.equal(buildNoteExport("html", sampleDoc, { title: "My Note" }).filename, "My-Note.html");
    assert.equal(buildNoteExport("doc", sampleDoc, { title: "My Note" }).filename, "My-Note.doc");
    assert.equal(buildNoteExport("txt", sampleDoc, { title: "My Note" }).filename, "My-Note.txt");
    assert.equal(buildNoteExport("json", sampleDoc, { title: "My Note" }).filename, "My-Note.json");
  });
});
