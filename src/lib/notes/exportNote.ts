/**
 * Multi-format export utilities for Study Lamp Notes (Markdown, HTML, Word .doc,
 * Plain Text, and portable JSON). Pure conversion functions with zero DOM
 * dependency except `downloadNoteExport`.
 */

export type NoteExportFormat = "markdown" | "html" | "doc" | "txt" | "json";

export interface NoteExportOptions {
  title?: string;
  tags?: string[];
  pageId?: string;
  exportedAt?: string;
}

export interface NoteExportPayload {
  format: NoteExportFormat;
  filename: string;
  mimeType: string;
  content: string;
}

interface TiptapMark {
  type?: string;
  attrs?: Record<string, unknown>;
}

interface TiptapNode {
  type?: string;
  text?: string;
  attrs?: Record<string, unknown>;
  marks?: TiptapMark[];
  content?: TiptapNode[];
}

export function sanitizeFileName(rawTitle: string | undefined): string {
  const cleaned = (rawTitle ?? "")
    .trim()
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, "-")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 80);
  return cleaned || "untitled-note";
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function safeHref(url: unknown): string | null {
  if (typeof url !== "string") return null;
  const trimmed = url.trim();
  if (/^(https?:|mailto:)/i.test(trimmed)) return trimmed;
  return null;
}

function renderInlineMarkdown(nodes: TiptapNode[] | undefined): string {
  if (!Array.isArray(nodes)) return "";
  return nodes
    .map((node) => {
      if (node.type === "hardBreak") return "  \n";
      if (node.type !== "text") {
        return node.content ? renderInlineMarkdown(node.content) : "";
      }
      let out = node.text ?? "";
      const marks = Array.isArray(node.marks) ? node.marks : [];
      const hasCode = marks.some((m) => m.type === "code");
      if (hasCode) {
        out = out.includes("`") ? `\`\` ${out} \`\`` : `\`${out}\``;
      }
      for (const mark of marks) {
        if (mark.type === "bold") out = `**${out}**`;
        else if (mark.type === "italic") out = `*${out}*`;
        else if (mark.type === "strike") out = `~~${out}~~`;
        else if (mark.type === "underline") out = `<u>${out}</u>`;
        else if (mark.type === "link") {
          const href = safeHref(mark.attrs?.href);
          if (href) out = `[${out}](${href})`;
        }
      }
      return out;
    })
    .join("");
}

function renderBlocksMarkdown(nodes: TiptapNode[] | undefined, indent = ""): string[] {
  if (!Array.isArray(nodes)) return [];
  const blocks: string[] = [];

  for (const node of nodes) {
    switch (node.type) {
      case "heading": {
        const level = Math.min(6, Math.max(1, Number(node.attrs?.level ?? 1) || 1));
        const text = renderInlineMarkdown(node.content).trim();
        blocks.push(`${"#".repeat(level)} ${text}`);
        break;
      }
      case "paragraph": {
        const text = renderInlineMarkdown(node.content);
        blocks.push(`${indent}${text}`);
        break;
      }
      case "blockquote": {
        const inner = renderBlocksMarkdown(node.content).join("\n\n");
        const quoted = inner
          .split("\n")
          .map((line) => `${indent}> ${line}`.trimEnd())
          .join("\n");
        blocks.push(quoted);
        break;
      }
      case "callout": {
        const tone = typeof node.attrs?.tone === "string" ? node.attrs.tone : "info";
        const label = tone === "warning" ? "Warning" : tone === "success" ? "Success" : "Note";
        const inner = renderBlocksMarkdown(node.content).join("\n").trim();
        blocks.push(`${indent}> **${label}:** ${inner.replace(/\n/g, `\n${indent}> `)}`);
        break;
      }
      case "codeBlock": {
        const lang = typeof node.attrs?.language === "string" ? node.attrs.language : "";
        const code = (node.content ?? []).map((c) => c.text ?? "").join("");
        blocks.push(`${indent}\`\`\`${lang}\n${code}\n${indent}\`\`\``);
        break;
      }
      case "horizontalRule": {
        blocks.push(`${indent}---`);
        break;
      }
      case "image": {
        const src = safeHref(node.attrs?.src);
        const alt = typeof node.attrs?.alt === "string" ? node.attrs.alt : "Image";
        if (src) blocks.push(`${indent}![${alt}](${src})`);
        break;
      }
      case "bulletList":
      case "orderedList":
      case "taskList": {
        const items = node.content ?? [];
        const listLines: string[] = [];
        items.forEach((item, idx) => {
          const isTask = node.type === "taskList" || item.type === "taskItem";
          const marker = isTask
            ? item.attrs?.checked
              ? "- [x] "
              : "- [ ] "
            : node.type === "orderedList"
              ? `${idx + 1}. `
              : "- ";
          const childBlocks = renderBlocksMarkdown(item.content, "");
          if (childBlocks.length === 0) {
            listLines.push(`${indent}${marker}`);
          } else {
            const [first, ...rest] = childBlocks;
            listLines.push(`${indent}${marker}${first}`);
            for (const sub of rest) {
              const subLines = sub.split("\n").map((line) => `${indent}  ${line}`);
              listLines.push(subLines.join("\n"));
            }
          }
        });
        blocks.push(listLines.join("\n"));
        break;
      }
      case "toggle": {
        const summary = typeof node.attrs?.summary === "string" ? node.attrs.summary : "Toggle";
        const body = renderBlocksMarkdown(node.content, indent).join("\n\n");
        blocks.push(`<details>\n<summary>${escapeHtml(summary)}</summary>\n\n${body}\n\n</details>`);
        break;
      }
      case "details": {
        const children = node.content ?? [];
        const summaryNode = children.find((c) => c.type === "detailsSummary");
        const contentNodes = children.filter((c) => c.type === "detailsContent");
        const summaryText = summaryNode ? renderInlineMarkdown(summaryNode.content).trim() || "Toggle" : "Toggle";
        const body = renderBlocksMarkdown(contentNodes, indent).join("\n\n");
        blocks.push(`<details>\n<summary>${escapeHtml(summaryText)}</summary>\n\n${body}\n\n</details>`);
        break;
      }
      case "table": {
        const rows = node.content ?? [];
        const matrix = rows.map((row) =>
          (row.content ?? []).map((cell) =>
            renderBlocksMarkdown(cell.content).join(" ").replace(/\s+/g, " ").replace(/\|/g, "\\|").trim(),
          ),
        );
        if (matrix.length > 0) {
          const cols = Math.max(...matrix.map((r) => r.length), 1);
          const padRow = (r: string[]) =>
            `| ${Array.from({ length: cols }, (_, i) => r[i] ?? "").join(" | ")} |`;
          const header = padRow(matrix[0]);
          const divider = `| ${Array.from({ length: cols }, () => "---").join(" | ")} |`;
          const restRows = matrix.slice(1).map(padRow);
          blocks.push([header, divider, ...restRows].join("\n"));
        }
        break;
      }
      default: {
        if (Array.isArray(node.content)) {
          const nested = renderBlocksMarkdown(node.content, indent);
          if (nested.length > 0) blocks.push(nested.join("\n\n"));
        }
      }
    }
  }

  return blocks;
}

export function noteToMarkdown(doc: unknown, options: NoteExportOptions = {}): string {
  const root = (doc && typeof doc === "object" ? doc : {}) as TiptapNode;
  const parts: string[] = [];
  if (options.title?.trim()) {
    parts.push(`# ${options.title.trim()}`);
  }
  if (options.tags && options.tags.length > 0) {
    parts.push(options.tags.map((t) => `#${t}`).join(" "));
  }
  const body = renderBlocksMarkdown(root.content).filter((b) => b.length > 0);
  parts.push(...body);
  return parts.join("\n\n").trim() + "\n";
}

function renderInlineText(nodes: TiptapNode[] | undefined): string {
  if (!Array.isArray(nodes)) return "";
  return nodes
    .map((node) => {
      if (node.type === "hardBreak") return "\n";
      if (node.type === "text") return node.text ?? "";
      return node.content ? renderInlineText(node.content) : "";
    })
    .join("");
}

function renderBlocksText(nodes: TiptapNode[] | undefined, indent = ""): string[] {
  if (!Array.isArray(nodes)) return [];
  const blocks: string[] = [];
  for (const node of nodes) {
    switch (node.type) {
      case "heading":
      case "paragraph": {
        blocks.push(`${indent}${renderInlineText(node.content)}`);
        break;
      }
      case "blockquote":
      case "callout": {
        const lines = renderBlocksText(node.content).join("\n").split("\n");
        blocks.push(lines.map((l) => `${indent}> ${l}`).join("\n"));
        break;
      }
      case "codeBlock": {
        const code = (node.content ?? []).map((c) => c.text ?? "").join("");
        blocks.push(code);
        break;
      }
      case "horizontalRule": {
        blocks.push(`${indent}--------`);
        break;
      }
      case "bulletList":
      case "orderedList":
      case "taskList": {
        const out: string[] = [];
        (node.content ?? []).forEach((item, idx) => {
          const isTask = node.type === "taskList" || item.type === "taskItem";
          const prefix = isTask
            ? item.attrs?.checked
              ? "[x] "
              : "[ ] "
            : node.type === "orderedList"
              ? `${idx + 1}. `
              : "• ";
          const inner = renderBlocksText(item.content, "");
          if (inner.length === 0) out.push(`${indent}${prefix}`);
          else {
            out.push(`${indent}${prefix}${inner[0]}`);
            for (const extra of inner.slice(1)) {
              out.push(`${indent}  ${extra}`);
            }
          }
        });
        blocks.push(out.join("\n"));
        break;
      }
      case "table": {
        const rows = (node.content ?? []).map((row) =>
          (row.content ?? [])
            .map((cell) => renderBlocksText(cell.content).join(" ").replace(/\s+/g, " ").trim())
            .join("\t"),
        );
        if (rows.length > 0) blocks.push(rows.join("\n"));
        break;
      }
      default: {
        if (Array.isArray(node.content)) {
          blocks.push(...renderBlocksText(node.content, indent));
        }
      }
    }
  }
  return blocks;
}

export function noteToPlainText(doc: unknown, options: NoteExportOptions = {}): string {
  const root = (doc && typeof doc === "object" ? doc : {}) as TiptapNode;
  const lines: string[] = [];
  if (options.title?.trim()) {
    lines.push(options.title.trim());
    lines.push("=".repeat(Math.min(60, Math.max(3, options.title.trim().length))));
  }
  if (options.tags && options.tags.length > 0) {
    lines.push(`Tags: ${options.tags.map((t) => `#${t}`).join(", ")}`);
  }
  const body = renderBlocksText(root.content).filter((b) => b.length > 0);
  lines.push(...body);
  return lines.join("\n\n").trim() + "\n";
}

function renderInlineHtml(nodes: TiptapNode[] | undefined): string {
  if (!Array.isArray(nodes)) return "";
  return nodes
    .map((node) => {
      if (node.type === "hardBreak") return "<br />";
      if (node.type !== "text") {
        return node.content ? renderInlineHtml(node.content) : "";
      }
      let out = escapeHtml(node.text ?? "");
      const marks = Array.isArray(node.marks) ? node.marks : [];
      for (const mark of marks) {
        if (mark.type === "code") out = `<code>${out}</code>`;
        else if (mark.type === "bold") out = `<strong>${out}</strong>`;
        else if (mark.type === "italic") out = `<em>${out}</em>`;
        else if (mark.type === "strike") out = `<s>${out}</s>`;
        else if (mark.type === "underline") out = `<u>${out}</u>`;
        else if (mark.type === "highlight") out = `<mark>${out}</mark>`;
        else if (mark.type === "link") {
          const href = safeHref(mark.attrs?.href);
          if (href) out = `<a href="${escapeHtml(href)}">${out}</a>`;
        }
      }
      return out;
    })
    .join("");
}

function renderBlocksHtml(nodes: TiptapNode[] | undefined, clipboard = false): string {
  if (!Array.isArray(nodes)) return "";
  return nodes
    .map((node) => {
      switch (node.type) {
        case "heading": {
          const level = Math.min(6, Math.max(1, Number(node.attrs?.level ?? 1) || 1));
          return `<h${level}>${renderInlineHtml(node.content)}</h${level}>`;
        }
        case "paragraph": {
          const inner = renderInlineHtml(node.content);
          return inner ? `<p>${inner}</p>` : "<p><br /></p>";
        }
        case "blockquote":
          return `<blockquote>${renderBlocksHtml(node.content, clipboard)}</blockquote>`;
        case "callout": {
          const tone = typeof node.attrs?.tone === "string" ? node.attrs.tone : "info";
          return `<div class="callout" data-tone="${escapeHtml(tone)}">${renderBlocksHtml(node.content, clipboard)}</div>`;
        }
        case "codeBlock": {
          const lang = typeof node.attrs?.language === "string" && node.attrs.language.trim() ? node.attrs.language.trim() : "";
          const code = (node.content ?? []).map((c) => c.text ?? "").join("");
          const langAttr =
            clipboard && lang && lang !== "plaintext" ? ` class="language-${escapeHtml(lang)}"` : "";
          const preStyle = clipboard
            ? ' style="background:#f4f6f5;border:1px solid #dce3df;border-radius:6px;padding:12px 14px;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;white-space:pre;"'
            : "";
          return `<pre${preStyle}><code${langAttr}>${escapeHtml(code)}</code></pre>`;
        }
        case "horizontalRule":
          return "<hr />";
        case "image": {
          const src = safeHref(node.attrs?.src);
          const alt = typeof node.attrs?.alt === "string" ? node.attrs.alt : "Image";
          return src ? `<p><img src="${escapeHtml(src)}" alt="${escapeHtml(alt)}" /></p>` : "";
        }
        case "bulletList":
          return `<ul>${renderBlocksHtml(node.content, clipboard)}</ul>`;
        case "orderedList":
          return `<ol>${renderBlocksHtml(node.content, clipboard)}</ol>`;
        case "taskList":
          return clipboard
            ? `<ul style="list-style:none;padding-left:0.25rem;">${renderBlocksHtml(node.content, clipboard)}</ul>`
            : `<ul class="task-list">${renderBlocksHtml(node.content, clipboard)}</ul>`;
        case "listItem":
          return `<li>${renderBlocksHtml(node.content, clipboard)}</li>`;
        case "taskItem": {
          const checked = Boolean(node.attrs?.checked);
          return clipboard
            ? `<li><span>${checked ? "☑" : "☐"}</span> ${renderBlocksHtml(node.content, clipboard)}</li>`
            : `<li class="task-item"><span class="box">${checked ? "☑" : "☐"}</span> ${renderBlocksHtml(node.content, clipboard)}</li>`;
        }
        case "toggle": {
          const summary = typeof node.attrs?.summary === "string" ? node.attrs.summary : "Toggle";
          return `<details open><summary>${escapeHtml(summary)}</summary>${renderBlocksHtml(node.content, clipboard)}</details>`;
        }
        case "details": {
          const children = node.content ?? [];
          const summaryNode = children.find((c) => c.type === "detailsSummary");
          const contentNodes = children.filter((c) => c.type === "detailsContent");
          const summaryHtml = summaryNode ? renderInlineHtml(summaryNode.content) || "Toggle" : "Toggle";
          return `<details open><summary>${summaryHtml}</summary>${renderBlocksHtml(contentNodes, clipboard)}</details>`;
        }
        case "detailsSummary":
          return `<summary>${renderInlineHtml(node.content)}</summary>`;
        case "detailsContent":
          return renderBlocksHtml(node.content, clipboard);
        case "table":
          return clipboard
            ? `<table style="border-collapse:collapse;width:100%;">${renderBlocksHtml(node.content, clipboard)}</table>`
            : `<table>${renderBlocksHtml(node.content, clipboard)}</table>`;
        case "tableRow":
          return `<tr>${renderBlocksHtml(node.content, clipboard)}</tr>`;
        case "tableHeader":
          return clipboard
            ? `<th style="border:1px solid #cfd8d3;padding:6px 10px;text-align:left;background:#f2f5f3;font-weight:600;">${renderBlocksHtml(node.content, clipboard)}</th>`
            : `<th>${renderBlocksHtml(node.content, clipboard)}</th>`;
        case "tableCell":
          return clipboard
            ? `<td style="border:1px solid #cfd8d3;padding:6px 10px;text-align:left;">${renderBlocksHtml(node.content, clipboard)}</td>`
            : `<td>${renderBlocksHtml(node.content, clipboard)}</td>`;
        default:
          return node.content ? renderBlocksHtml(node.content, clipboard) : "";
      }
    })
    .join("\n");
}

/**
 * Renders a self-contained semantic HTML fragment for clipboard rich-text (`text/html`) paste.
 */
export function noteToClipboardHtml(
  doc: unknown,
  options: NoteExportOptions = {},
): string {
  const root = (doc && typeof doc === "object" ? doc : {}) as TiptapNode;
  const title = options.title?.trim() || "Untitled";
  const tagsMarkup =
    options.tags && options.tags.length > 0
      ? `<p>${options.tags.map((t) => `<span>#${escapeHtml(t)}</span>`).join(" ")}</p>`
      : "";
  const bodyHtml = renderBlocksHtml(root.content, true);
  return `<div><h1>${escapeHtml(title)}</h1>${tagsMarkup}${bodyHtml}</div>`;
}

export function noteToHtmlDocument(
  doc: unknown,
  options: NoteExportOptions & { wordDocument?: boolean } = {},
): string {
  const root = (doc && typeof doc === "object" ? doc : {}) as TiptapNode;
  const title = options.title?.trim() || "Untitled";
  const tagsMarkup =
    options.tags && options.tags.length > 0
      ? `<p class="tags">${options.tags.map((t) => `<span class="tag">#${escapeHtml(t)}</span>`).join(" ")}</p>`
      : "";
  const htmlNs = options.wordDocument
    ? ' xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40"'
    : "";

  return `<!DOCTYPE html>
<html lang="en"${htmlNs}>
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(title)}</title>
  <style>
    body { font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; color: #16231d; max-width: 760px; margin: 2.5rem auto; padding: 0 1.25rem; line-height: 1.65; }
    h1.doc-title { font-size: 2rem; margin: 0 0 0.5rem; line-height: 1.25; }
    .tags { margin: 0 0 1.5rem; color: #4a6357; font-size: 0.875rem; }
    .tag { display: inline-block; background: #eef3f0; border-radius: 999px; padding: 0.1rem 0.55rem; margin-right: 0.35rem; }
    h1, h2, h3, h4 { margin: 1.4em 0 0.45em; line-height: 1.3; }
    p { margin: 0.65em 0; }
    blockquote { border-left: 3px solid #2b5441; margin: 1em 0; padding: 0.25rem 0 0.25rem 1rem; color: #3d5247; }
    .callout { border: 1px solid #d5ded9; background: #f5f8f6; border-radius: 8px; padding: 0.75rem 1rem; margin: 0.9em 0; }
    .callout[data-tone="warning"] { border-color: #e2b857; background: #fef9ea; }
    .callout[data-tone="success"] { border-color: #71b88a; background: #eefaf2; }
    pre { background: #f4f6f5; border: 1px solid #dce3df; border-radius: 6px; padding: 0.8rem 1rem; overflow-x: auto; font-size: 0.875rem; }
    code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 0.9em; background: #f0f4f2; padding: 0.1em 0.3em; border-radius: 4px; }
    pre code { background: none; padding: 0; }
    table { border-collapse: collapse; width: 100%; margin: 1em 0; }
    th, td { border: 1px solid #cfd8d3; padding: 0.45rem 0.65rem; text-align: left; vertical-align: top; }
    th { background: #f2f5f3; font-weight: 600; }
    ul.task-list { list-style: none; padding-left: 0.25rem; }
    li.task-item .box { margin-right: 0.35rem; }
    img { max-width: 100%; height: auto; border-radius: 6px; }
    hr { border: 0; border-top: 1px solid #dce3df; margin: 1.5rem 0; }
  </style>
</head>
<body>
  <h1 class="doc-title">${escapeHtml(title)}</h1>
  ${tagsMarkup}
  ${renderBlocksHtml(root.content)}
</body>
</html>
`;
}

export function noteToJson(doc: unknown, options: NoteExportOptions = {}): string {
  return JSON.stringify(
    {
      format: "study-lamp-note-v1",
      pageId: options.pageId ?? null,
      title: options.title?.trim() || "Untitled",
      tags: options.tags ?? [],
      exportedAt: options.exportedAt ?? new Date().toISOString(),
      content: doc ?? { type: "doc", content: [{ type: "paragraph" }] },
    },
    null,
    2,
  ) + "\n";
}

export function buildNoteExport(
  format: NoteExportFormat,
  doc: unknown,
  options: NoteExportOptions = {},
): NoteExportPayload {
  const base = sanitizeFileName(options.title);
  switch (format) {
    case "markdown":
      return {
        format,
        filename: `${base}.md`,
        mimeType: "text/markdown;charset=utf-8",
        content: noteToMarkdown(doc, options),
      };
    case "html":
      return {
        format,
        filename: `${base}.html`,
        mimeType: "text/html;charset=utf-8",
        content: noteToHtmlDocument(doc, options),
      };
    case "doc":
      return {
        format,
        filename: `${base}.doc`,
        mimeType: "application/msword;charset=utf-8",
        content: noteToHtmlDocument(doc, { ...options, wordDocument: true }),
      };
    case "txt":
      return {
        format,
        filename: `${base}.txt`,
        mimeType: "text/plain;charset=utf-8",
        content: noteToPlainText(doc, options),
      };
    case "json":
      return {
        format,
        filename: `${base}.json`,
        mimeType: "application/json;charset=utf-8",
        content: noteToJson(doc, options),
      };
  }
}

export function downloadNoteExport(
  format: NoteExportFormat,
  doc: unknown,
  options: NoteExportOptions = {},
): NoteExportPayload {
  const payload = buildNoteExport(format, doc, options);
  const blob = new Blob([payload.content], { type: payload.mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = payload.filename;
  anchor.style.display = "none";
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
  return payload;
}
