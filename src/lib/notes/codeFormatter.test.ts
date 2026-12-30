import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { getSchema } from "@tiptap/core";
import { EditorState } from "@tiptap/pm/state";
import { createNoteExtensions } from "./editorExtensions";
import {
  buildApplyFormattedCodeTr,
  buildRestoreOriginalCodeTr,
} from "./codeBlockCommands";
import {
  formatCodeBlockText,
  getFormatSupport,
  hashCodeText,
  isFormattedCodeEdited,
} from "./codeFormatter";

describe("codeFormatter", () => {
  const schema = getSchema(createNoteExtensions());

  it("reports support for Prettier languages and SQL, and disables others with a short reason", () => {
    for (const lang of ["javascript", "typescript", "json", "css", "xml", "yaml", "markdown", "graphql"]) {
      assert.deepEqual(getFormatSupport(lang), { supported: true, engine: "prettier" });
    }
    assert.deepEqual(getFormatSupport("sql"), { supported: true, engine: "sql-formatter" });

    const plain = getFormatSupport(null);
    assert.equal(plain.supported, false);
    if (!plain.supported) assert.ok(plain.reason.length > 0);

    const py = getFormatSupport("python");
    assert.equal(py.supported, false);
    if (!py.supported) assert.match(py.reason, /Python/);

    const cs = getFormatSupport("csharp");
    assert.equal(cs.supported, false);
    if (!cs.supported) assert.match(cs.reason, /C#/);
  });

  it("formats JS, TS, JSON, CSS, HTML, YAML, Markdown, GraphQL with Prettier and SQL with sql-formatter", async () => {
    assert.equal(await formatCodeBlockText("const x={a:1,b:2}", "javascript"), "const x = { a: 1, b: 2 };");
    assert.equal(await formatCodeBlockText("type A={x:number}", "typescript"), "type A = { x: number };");
    assert.equal(await formatCodeBlockText('{"a":1,"b":[2,3]}', "json"), '{ "a": 1, "b": [2, 3] }');
    assert.equal(
      await formatCodeBlockText(".a{color:red;display:flex}", "css"),
      ".a {\n  color: red;\n  display: flex;\n}",
    );
    assert.equal(
      await formatCodeBlockText("<Project><PropertyGroup><TargetFramework>net8.0</TargetFramework></PropertyGroup></Project>", "xml"),
      "<Project>\n  <PropertyGroup>\n    <TargetFramework>net8.0</TargetFramework>\n  </PropertyGroup>\n</Project>",
    );
    assert.equal(await formatCodeBlockText("a: 1\nb:\n  - c", "yaml"), "a: 1\nb:\n  - c");
    assert.equal(await formatCodeBlockText("#  Hi\n\n*   one", "markdown"), "# Hi\n\n- one");
    assert.equal(
      await formatCodeBlockText("query Q{user{id name}}", "graphql"),
      "query Q {\n  user {\n    id\n    name\n  }\n}",
    );
    assert.equal(
      await formatCodeBlockText("select a,b from tbl where x=1", "sql"),
      "select\n  a,\n  b\nfrom\n  tbl\nwhere\n  x = 1",
    );
  });

  it("formats T-SQL procedures with @params and bracketed identifiers, and preserves XML declarations/comments/CDATA", async () => {
    const proc = "CREATE PROCEDURE dbo.GetUser @id INT AS BEGIN SELECT [Emp Name] FROM dbo.Employees WHERE Id = @id; END";
    const formattedProc = await formatCodeBlockText(proc, "sql");
    assert.match(formattedProc, /@id/);
    assert.match(formattedProc, /\[Emp Name\]/);

    const selectBrackets = await formatCodeBlockText("SELECT [Emp Name], [Hire Date] FROM [HR].[Staff] WHERE [Active]=1", "sql");
    assert.match(selectBrackets, /\[Emp Name\]/);
    assert.match(selectBrackets, /\[Hire Date\]/);

    const xmlDoc = '<?xml version="1.0" encoding="utf-8"?><!-- cfg --><Project Sdk="Microsoft.NET.Sdk"><PropertyGroup><TargetFramework>net8.0</TargetFramework><Raw><![CDATA[<keep>1</keep>]]></Raw></PropertyGroup></Project>';
    assert.equal(
      await formatCodeBlockText(xmlDoc, "xml"),
      '<?xml version="1.0" encoding="utf-8"?>\n<!-- cfg -->\n<Project Sdk="Microsoft.NET.Sdk">\n  <PropertyGroup>\n    <TargetFramework>net8.0</TargetFramework>\n    <Raw>\n      <![CDATA[<keep>1</keep>]]>\n    </Raw>\n  </PropertyGroup>\n</Project>',
    );

    await assert.rejects(() => formatCodeBlockText("<Project><Unclosed></Project>", "xml"), /Invalid XML/);
    await assert.rejects(() => formatCodeBlockText("<Project></Project><dangling", "xml"), /Invalid XML/);
    await assert.rejects(() => formatCodeBlockText("plain text not xml", "xml"), /Invalid XML/);
  });

  it("rejects invalid syntax on failure without modifying caller text and identifies TypeScript in JS blocks", async () => {
    const broken = "const x = {";
    await assert.rejects(() => formatCodeBlockText(broken, "javascript"));
    assert.equal(broken, "const x = {");

    const tsInJs =
      'async function createSystemConnection(idToken: string, input: { provider: string }): Promise<void> { await fetch("/api", { headers: { Authorization: idToken } }); }';
    await assert.rejects(() => formatCodeBlockText(tsInJs, "javascript"), /TypeScript/);
    assert.match(await formatCodeBlockText(tsInJs, "typescript"), /idToken: string/);
  });

  it("tracks edits to formatted code and round-trips originalCode through apply/restore transactions", async () => {
    const raw = "const x={a:1}";
    const formatted = await formatCodeBlockText(raw, "javascript");
    const hash = hashCodeText(formatted);

    assert.equal(isFormattedCodeEdited(formatted, hash), false);
    assert.equal(isFormattedCodeEdited(`${formatted} // edited`, hash), true);

    const doc = schema.nodeFromJSON({
      type: "doc",
      content: [{ type: "codeBlock", attrs: { language: "javascript" }, content: [{ type: "text", text: raw }] }],
    });
    const state = EditorState.create({ doc });
    const applyTr = buildApplyFormattedCodeTr(state, 0, formatted, raw, hash);
    assert.ok(applyTr);
    const formattedState = state.apply(applyTr);
    assert.equal(formattedState.doc.firstChild?.textContent, formatted);
    assert.equal(formattedState.doc.firstChild?.attrs.originalCode, raw);
    assert.equal(formattedState.doc.firstChild?.attrs.formattedHash, hash);

    const restoreTr = buildRestoreOriginalCodeTr(formattedState, 0);
    assert.ok(restoreTr);
    const restoredState = formattedState.apply(restoreTr);
    assert.equal(restoredState.doc.firstChild?.textContent, raw);
    assert.equal(restoredState.doc.firstChild?.attrs.originalCode, null);
    assert.equal(restoredState.doc.firstChild?.attrs.formattedHash, null);

    // Switching back to Formatted preserves the exact formatted text again.
    const reApplyTr = buildApplyFormattedCodeTr(restoredState, 0, formatted, raw, hash);
    assert.ok(reApplyTr);
    const reFormattedState = restoredState.apply(reApplyTr);
    assert.equal(reFormattedState.doc.firstChild?.textContent, formatted);
    const secondRestoreTr = buildRestoreOriginalCodeTr(reFormattedState, 0);
    assert.ok(secondRestoreTr);
    assert.equal(reFormattedState.apply(secondRestoreTr).doc.firstChild?.textContent, raw);
  });
});
