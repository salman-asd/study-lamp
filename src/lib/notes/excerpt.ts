/**
 * Plain-text excerpt of a Tiptap JSON document (v11.2 F9.2).
 * Pure and bounded, so it can run on every save without walking a huge document.
 */
export interface JsonNode {
  type?: string;
  text?: string;
  content?: JsonNode[];
}

const BLOCK_SPACERS = new Set([
  "paragraph",
  "heading",
  "listItem",
  "taskItem",
  "tableCell",
  "tableHeader",
]);

export function plainTextOf(node: unknown, maxChars = 1000): string {
  const out: string[] = [];
  let length = 0;

  const walk = (value: unknown) => {
    if (length >= maxChars || !value || typeof value !== "object") return;
    const current = value as JsonNode;
    if (typeof current.text === "string") {
      out.push(current.text);
      length += current.text.length;
    }
    if (Array.isArray(current.content)) {
      for (const child of current.content) {
        walk(child);
        if (length >= maxChars) break;
      }
    }
    if (current.type && BLOCK_SPACERS.has(current.type)) {
      out.push(" ");
      length += 1;
    }
  };

  walk(node);
  return out.join("").replace(/\s+/g, " ").trim().slice(0, maxChars);
}
