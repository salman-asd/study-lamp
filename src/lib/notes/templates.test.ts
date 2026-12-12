import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { NOTE_TEMPLATES, findTemplate } from "./templates";

describe("note templates", () => {
  it("exposes the seven documented templates with unique ids", () => {
    assert.equal(NOTE_TEMPLATES.length, 7);
    const ids = new Set(NOTE_TEMPLATES.map((template) => template.id));
    assert.equal(ids.size, NOTE_TEMPLATES.length);
    for (const name of [
      "General Study Notes",
      "Lecture Notes",
      "Meeting Notes",
      "Daily Journal",
      "Weekly Planner",
      "To-do List",
      "Project Planner",
    ]) {
      assert.ok(NOTE_TEMPLATES.some((template) => template.name === name), `missing ${name}`);
    }
  });

  it("builds valid, serializable Tiptap documents", () => {
    for (const template of NOTE_TEMPLATES) {
      const doc = template.build(new Date("2026-05-04T10:00:00Z")) as {
        type: string;
        content: Array<{ type?: string }>;
      };
      assert.equal(doc.type, "doc");
      assert.ok(Array.isArray(doc.content) && doc.content.length > 0, `${template.id} is empty`);
      for (const node of doc.content) assert.equal(typeof node.type, "string", `${template.id} has a node without a type`);
      assert.doesNotThrow(() => JSON.parse(JSON.stringify(doc)));
    }
  });

  it("finds a template by id and rejects unknown ids", () => {
    assert.equal(findTemplate("daily-journal")?.name, "Daily Journal");
    assert.equal(findTemplate("nope"), undefined);
  });

  it("never contains an empty text node (B4)", () => {
    const walk = (value: unknown): void => {
      if (!value || typeof value !== "object") return;
      const node = value as { type?: string; text?: string; content?: unknown[] };
      if (node.type === "text") assert.ok((node.text ?? "").length > 0);
      for (const child of node.content ?? []) walk(child);
    };
    for (const template of NOTE_TEMPLATES) walk(template.build(new Date(2026, 4, 4, 1, 0)));
  });

  it("uses the local date, not UTC (M4)", () => {
    const journal = NOTE_TEMPLATES.find((template) => template.id === "daily-journal")!;
    const doc = journal.build(new Date(2026, 4, 4, 1, 0)) as {
      content: Array<{ type: string; content?: Array<{ text?: string }> }>;
    };
    const heading = doc.content.find((node) => node.type === "heading");
    assert.equal(heading?.content?.[0]?.text, "2026-05-04");
  });

  it("keeps every template under 20 KB and builds independent objects", () => {
    for (const template of NOTE_TEMPLATES) {
      const first = template.build(new Date(2026, 0, 1));
      const second = template.build(new Date(2026, 0, 1));
      assert.notEqual(first, second, `${template.id} reused the same object`);
      assert.ok(JSON.stringify(first).length <= 20 * 1024, `${template.id} is too large`);
    }
  });
});
