/**
 * Outline builder for reading mode (v11.3 N5). Pure: walks Tiptap JSON and
 * returns level 1–3 headings with non-empty text, in document order.
 */

export interface OutlineHeading {
  level: 1 | 2 | 3;
  text: string;
}

interface JsonNode {
  type?: string;
  attrs?: { level?: number };
  text?: string;
  content?: JsonNode[];
}

function textOf(node: JsonNode): string {
  if (typeof node.text === "string") return node.text;
  return (node.content ?? []).map(textOf).join("");
}

export function buildOutline(doc: unknown): OutlineHeading[] {
  const root = doc as JsonNode | null;
  if (!root || typeof root !== "object") return [];
  const result: OutlineHeading[] = [];

  const visit = (node: JsonNode) => {
    if (node.type === "heading") {
      const level = node.attrs?.level;
      const text = textOf(node).trim();
      if ((level === 1 || level === 2 || level === 3) && text !== "") {
        result.push({ level, text });
      }
      return;
    }
    for (const child of node.content ?? []) visit(child);
  };

  for (const child of root.content ?? []) visit(child);
  return result;
}
