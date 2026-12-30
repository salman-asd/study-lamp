import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { getSchema } from "@tiptap/core";
import { createNoteExtensions } from "./editorExtensions";
import {
  clipboardSliceFromPlainText,
  htmlToPlainCode,
  normalizeLineEndings,
  normalizePastedCodeHtml,
  splitPlainTextLines,
} from "./codeBlockPaste";

describe("codeBlockPaste (line endings and SQL paste normalization)", () => {
  const schema = getSchema(createNoteExtensions());

  it("normalizes CRLF and lone CR line endings to LF", () => {
    assert.equal(normalizeLineEndings("SELECT *\r\nFROM users;\r\n\r\nWHERE id = 1;\r"), "SELECT *\nFROM users;\n\nWHERE id = 1;\n");
  });

  it("preserves real blank lines when splitting plain text with CRLF", () => {
    const sql = "SELECT id, name\r\nFROM users\r\n\r\nWHERE active = 1;\r\n";
    assert.deepEqual(splitPlainTextLines(sql), [
      "SELECT id, name",
      "FROM users",
      "",
      "WHERE active = 1;",
    ]);
  });

  it("builds a clipboard slice that keeps real blank lines as empty paragraphs", () => {
    const sql = "SELECT *\r\n\r\nFROM orders\r\nWHERE total > 0;";
    const slice = clipboardSliceFromPlainText(sql, schema);
    assert.equal(slice.content.childCount, 4);
    assert.equal(slice.content.child(0).textContent, "SELECT *");
    assert.equal(slice.content.child(1).textContent, "");
    assert.equal(slice.content.child(2).textContent, "FROM orders");
    assert.equal(slice.content.child(3).textContent, "WHERE total > 0;");
  });

  it("flattens <div>, <p>, and <br> wrappers inside <pre> without doubling or dropping blank lines", () => {
    const divPre = `<pre><code><div>SELECT *</div>\r\n<div><br></div>\r\n<div>FROM users;</div></code></pre>`;
    assert.equal(
      normalizePastedCodeHtml(divPre),
      "<pre><code>SELECT *\n\nFROM users;</code></pre>",
    );

    const brPre = `<pre class="sql">SELECT *<br>FROM users;<br><br>WHERE id = 1;</pre>`;
    assert.equal(
      normalizePastedCodeHtml(brPre),
      '<pre class="sql">SELECT *\nFROM users;\n\nWHERE id = 1;</pre>',
    );
  });

  it("strips extra formatting newlines inside white-space: pre HTML blocks while keeping real blank lines", () => {
    const vsCodeHtml =
      '<div style="font-family: Consolas; white-space: pre;"><div>SELECT *</div>\r\n<div><br></div>\r\n<div>FROM users;</div></div>';
    assert.equal(
      normalizePastedCodeHtml(vsCodeHtml),
      '<div style="font-family: Consolas; white-space: pre;"><div>SELECT *</div><div><br></div><div>FROM users;</div></div>',
    );
  });

  it("extracts plain code from HTML-only clipboards preserving real blank lines", () => {
    const html = "<div>SELECT *</div><div>FROM users</div><div><br></div><div>WHERE active = 1;</div>";
    assert.equal(htmlToPlainCode(html), "SELECT *\nFROM users\n\nWHERE active = 1;");
  });
});
