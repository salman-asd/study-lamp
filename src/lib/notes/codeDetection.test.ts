import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { getSchema } from "@tiptap/core";
import { Fragment, Slice } from "@tiptap/pm/model";
import { EditorState, TextSelection } from "@tiptap/pm/state";
import { createNoteExtensions } from "./editorExtensions";
import { buildSetCodeBlockTr } from "./codeBlockCommands";
import {
  DETECTABLE_LANGUAGES,
  detectCodeLanguage,
  detectLanguagesInPastedSlice,
} from "./codeDetection";

describe("codeDetection", () => {
  const schema = getSchema(createNoteExtensions());

  it("limits auto-detection to likely languages and detects SQL, JS, TS, JSON, CSS, HTML, YAML, Markdown, Python, Bash", () => {
    assert.ok(!DETECTABLE_LANGUAGES.includes("ini" as never));
    assert.ok(!DETECTABLE_LANGUAGES.includes("diff" as never));
    assert.ok(DETECTABLE_LANGUAGES.includes("csharp"));

    assert.equal(detectCodeLanguage("using System;\nnamespace Demo;\npublic class Person {}"), "csharp");
    assert.equal(
      detectCodeLanguage('public class Main {\n  public static void main(String[] args) {\n    System.out.println("hi");\n  }\n}'),
      "java",
    );

    assert.equal(
      detectCodeLanguage("SELECT id, name\nFROM users\nWHERE active = 1\nORDER BY created_at DESC;"),
      "sql",
    );
    assert.equal(
      detectCodeLanguage("CREATE PROCEDURE dbo.GetEmp @id INT AS SELECT [Emp Name] FROM dbo.Emp WHERE Id = @id;"),
      "sql",
    );
    assert.equal(
      detectCodeLanguage("const greet = (name) => {\n  console.log(`Hello ${name}`);\n};"),
      "javascript",
    );
    assert.equal(
      detectCodeLanguage("interface User {\n  id: string;\n  age?: number;\n}"),
      "typescript",
    );
    assert.equal(
      detectCodeLanguage(
        'async function createSystemConnection(idToken: string, input: { provider: string; apiKey: string }): Promise<AiConnectionSummary> {\n  const res = await fetch("/api/ai/system-connections");\n  return res.json() as Promise<AiConnectionSummary>;\n}',
      ),
      "typescript",
    );
    assert.equal(
      detectCodeLanguage("interface User {\n  id: string;\n  age?: number;\n}\nconst u: User = { id: '1' };"),
      "typescript",
    );
    assert.equal(
      detectCodeLanguage('{"name": "study-lamp", "version": 1, "tags": ["a", "b"]}'),
      "json",
    );
    assert.equal(
      detectCodeLanguage(".card {\n  display: flex;\n  padding: 1rem;\n  color: #fff;\n}"),
      "css",
    );
    assert.equal(
      detectCodeLanguage('<div class="card">\n  <h1>Hello</h1>\n  <p>World</p>\n</div>'),
      "xml",
    );
    assert.equal(
      detectCodeLanguage("name: ci\non:\n  push:\n    branches: [main]"),
      "yaml",
    );
    assert.equal(
      detectCodeLanguage("# Heading\n\n- [x] Task item\n- **Bold** and `code`"),
      "markdown",
    );
    assert.equal(
      detectCodeLanguage("def fib(n):\n    if n <= 1:\n        return n\n    return fib(n - 1) + fib(n - 2)"),
      "python",
    );
    assert.equal(
      detectCodeLanguage("#!/usr/bin/env bash\nset -euo pipefail\necho \"hello\""),
      "bash",
    );
  });

  it("falls back to Plain text (null) when text is too short or ambiguous prose", () => {
    assert.equal(detectCodeLanguage("hello"), null);
    assert.equal(detectCodeLanguage("hello world"), null);
    assert.equal(
      detectCodeLanguage("This is a normal English sentence about studying notes for tomorrow."),
      null,
    );
  });

  it("detects language when creating a code block from selected lines, without overriding explicit choice", () => {
    const doc = schema.nodeFromJSON({
      type: "doc",
      content: [
        { type: "paragraph", content: [{ type: "text", text: "const x = (a) => {" }] },
        { type: "paragraph", content: [{ type: "text", text: "  return console.log(a);" }] },
        { type: "paragraph", content: [{ type: "text", text: "};" }] },
      ],
    });
    const state = EditorState.create({
      doc,
      selection: TextSelection.create(doc, 1, doc.content.size - 1),
    });

    const autoTr = buildSetCodeBlockTr(state);
    assert.ok(autoTr);
    assert.equal(autoTr.doc.firstChild?.attrs.language, "javascript");

    const explicitTr = buildSetCodeBlockTr(state, { language: "typescript" });
    assert.ok(explicitTr);
    assert.equal(explicitTr.doc.firstChild?.attrs.language, "typescript");

    const explicitPlainTr = buildSetCodeBlockTr(state, { language: null });
    assert.ok(explicitPlainTr);
    assert.equal(explicitPlainTr.doc.firstChild?.attrs.language, null);
  });

  it("detects language on pasted codeBlock slices only when unlocked and without a language", () => {
    const sqlText = "SELECT id, email\nFROM students\nWHERE active = 1\nORDER BY id DESC;";
    const unlocked = schema.nodes.codeBlock.create(
      { language: null, languageLocked: false },
      schema.text(sqlText),
    );
    const userPlain = schema.nodes.codeBlock.create(
      { language: null, languageLocked: true },
      schema.text(sqlText),
    );
    const userChosen = schema.nodes.codeBlock.create(
      { language: "python", languageLocked: true },
      schema.text(sqlText),
    );

    const slice = new Slice(Fragment.from([unlocked, userPlain, userChosen]), 0, 0);
    const next = detectLanguagesInPastedSlice(slice);

    assert.equal(next.content.child(0).attrs.language, "sql");
    assert.equal(next.content.child(1).attrs.language, null);
    assert.equal(next.content.child(2).attrs.language, "python");
  });
});
