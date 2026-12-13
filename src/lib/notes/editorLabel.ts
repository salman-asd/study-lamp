/**
 * Small pure label helpers for the Note toolbar (N3). They accept a minimal
 * `isActive` shape so they can be tested without a real Tiptap editor.
 */

export interface ActiveChecker {
  isActive(nameOrAttributes: string | Record<string, unknown>, attributes?: Record<string, unknown>): boolean;
}

export type BlockKind = "paragraph" | "heading" | "blockquote" | "codeBlock";

export function activeBlockLabel(editor: ActiveChecker): string {
  if (editor.isActive("heading", { level: 1 })) return "Heading 1";
  if (editor.isActive("heading", { level: 2 })) return "Heading 2";
  if (editor.isActive("heading", { level: 3 })) return "Heading 3";
  if (editor.isActive("heading", { level: 4 })) return "Heading 4";
  if (editor.isActive("blockquote")) return "Quote";
  if (editor.isActive("codeBlock")) return "Code block";
  return "Normal text";
}

export type Alignment = "left" | "center" | "right" | "justify";

export function activeAlignment(editor: ActiveChecker): Alignment {
  if (editor.isActive({ textAlign: "center" })) return "center";
  if (editor.isActive({ textAlign: "right" })) return "right";
  if (editor.isActive({ textAlign: "justify" })) return "justify";
  return "left";
}

export const ALIGNMENT_LABELS: Record<Alignment, string> = {
  left: "Align left",
  center: "Centre",
  right: "Align right",
  justify: "Justify",
};
