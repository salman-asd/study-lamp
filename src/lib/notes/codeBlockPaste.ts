/**
 * Pure paste and line-ending normalization helpers for code blocks and pasted SQL.
 * Keeps real blank lines intact while preventing duplicate/spurious blank lines from
 * \r\n endings, HTML block-per-line wrappers, and ProseMirror's default line splitting.
 */

import { Fragment, Slice, type Mark, type Node as PMNode, type Schema } from "@tiptap/pm/model";

/** Normalizes CRLF and lone CR line endings to LF. */
export function normalizeLineEndings(text: string): string {
  return text.replace(/\r\n?/g, "\n");
}

/**
 * Splits plain text into lines for paragraph insertion while preserving internal
 * real blank lines (`\n\n` -> `["line1", "", "line2"]`). Strips at most one
 * trailing OS newline from whole-line copies so a single copied line doesn't add
 * an extra empty paragraph at the end.
 */
export function splitPlainTextLines(text: string): string[] {
  const normalized = normalizeLineEndings(text);
  if (normalized === "") return [""];
  const withoutSingleTrailing = normalized.endsWith("\n")
    ? normalized.slice(0, -1)
    : normalized;
  return withoutSingleTrailing.split("\n");
}

/**
 * Builds a ProseMirror clipboard Slice from plain text outside a code block,
 * preserving real blank lines as empty paragraphs (ProseMirror's built-in parser
 * splits with `/(?:\r\n?|\n)+/` which drops blank lines).
 */
export function clipboardSliceFromPlainText(
  text: string,
  schema: Schema,
  marks: readonly Mark[] = [],
): Slice {
  const paragraphType = schema.nodes.paragraph;
  if (!paragraphType) {
    return Slice.empty;
  }
  const lines = splitPlainTextLines(text);
  const paragraphs: PMNode[] = lines.map((line) =>
    line
      ? paragraphType.create(null, schema.text(line, marks))
      : paragraphType.create(),
  );
  return new Slice(Fragment.from(paragraphs), 1, 1);
}

function normalizePreInnerHtml(inner: string): string {
  let out = normalizeLineEndings(inner);
  if (!/<(?:br|div|p|li|tr)\b/i.test(out)) {
    return out;
  }

  // Collapse formatting newlines between block wrappers so <div>a</div>\n<div>b</div>
  // does not turn into a double line break.
  out = out
    .replace(/(<\/(?:div|p|li|tr)>)[ \t]*\n+[ \t]*(<(?:div|p|li|tr)\b)/gi, "$1$2")
    .replace(/[ \t]*\n+(<\/(?:div|p|li|tr)>)/gi, "$1")
    // A trailing <br> inside a block line (e.g. <div><br></div> or <div>line<br></div>)
    // is the line break already represented by the block itself.
    .replace(/<br\s*\/?>[ \t]*(<\/(?:div|p|li|tr)>)/gi, "$1");

  // Unwrap opening block tags inside <pre>, and turn closing block tags into \n
  // except for the final closing tag right before </code> or </pre>.
  out = out
    .replace(/<(?:div|p|li|tr)\b[^>]*>/gi, "")
    .replace(/<\/(?:div|p|li|tr)>(?![ \t]*(?:<\/code>)?[ \t]*$)/gi, "\n")
    .replace(/<\/(?:div|p|li|tr)>/gi, "")
    .replace(/<br\s*\/?>/gi, "\n");

  return out;
}

/**
 * Normalizes HTML pasted from IDEs, SQL tools, and web pages before ProseMirror's
 * DOMParser runs:
 * - Normalizes \r\n line endings to \n.
 * - Flattens <br>, <div>, and <p> line wrappers inside <pre> so they remain one
 *   codeBlock without dropped or doubled newlines.
 * - Strips formatting newlines between/inside <div> and <p> blocks inside
 *   `white-space: pre` containers (e.g. VS Code / SSMS) so ProseMirror does not
 *   emit an extra <br> hardBreak on top of every block boundary.
 */
export function normalizePastedCodeHtml(html: string): string {
  const normalized = normalizeLineEndings(html);
  if (!normalized) return normalized;

  const preTokens: string[] = [];
  let tokenized = normalized.replace(
    /<pre\b([^>]*)>([\s\S]*?)<\/pre>/gi,
    (_match, attrs: string, inner: string) => {
      const token = `__SL_PRE_TOKEN_${preTokens.length}__`;
      preTokens.push(`<pre${attrs}>${normalizePreInnerHtml(inner)}</pre>`);
      return token;
    },
  );

  if (/white-space\s*:\s*pre/i.test(tokenized) && /<(?:div|p)\b/i.test(tokenized)) {
    tokenized = tokenized
      .replace(/(<\/(?:div|p|li|tr|h[1-6])>)[ \t]*\n+[ \t]*(<(?:div|p|li|tr|h[1-6])\b)/gi, "$1$2")
      .replace(/(<(?:div|p)\b[^>]*>)[ \t]*\n+/gi, "$1")
      .replace(/[ \t]*\n+(<\/(?:div|p)>)/gi, "$1");
  }

  return tokenized.replace(/__SL_PRE_TOKEN_(\d+)__/g, (_match, indexStr: string) => {
    const idx = Number(indexStr);
    return preTokens[idx] ?? "";
  });
}

function decodeBasicHtmlEntities(text: string): string {
  return text
    .replace(/&nbsp;|&#160;/gi, " ")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'");
}

/**
 * Extracts plain text from clipboard HTML when pasting into an existing codeBlock
 * and `text/plain` is absent. Preserves block and <br> line breaks and real blank lines.
 */
export function htmlToPlainCode(html: string): string {
  let out = normalizePastedCodeHtml(html);
  out = out
    .replace(/<style\b[\s\S]*?<\/style>/gi, "")
    .replace(/<script\b[\s\S]*?<\/script>/gi, "")
    .replace(/<!--[\s\S]*?-->/g, "");

  // Empty blocks like <div><br></div> or <p></p> mean a single blank line.
  out = out
    .replace(/<br\s*\/?>[ \t]*(<\/(?:div|p|li|tr|h[1-6])>)/gi, "$1")
    .replace(/<\/(?:div|p|li|tr|h[1-6]|pre|blockquote)>/gi, "\n")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, "");

  out = decodeBasicHtmlEntities(out);
  out = normalizeLineEndings(out);
  if (out.endsWith("\n")) {
    out = out.slice(0, -1);
  }
  return out;
}
