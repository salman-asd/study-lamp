/**
 * Slash command data + ranking (v11.2 F8.2). Pure: testable without a DOM.
 * `run` receives the editor only when the user picks a command.
 */
import type { Editor } from "@tiptap/react";
import { askForUrl } from "./urlPrompt";
import { insertToggle } from "./editorCommands";

export type SlashGroup = "Basic" | "Lists" | "Insert";

export interface SlashCommandDef {
  id: string;
  title: string;
  description: string;
  keywords: string[];
  group: SlashGroup;
  icon: string;
  canRun?: (editor: Editor) => boolean;
  disabledHint?: string;
  run: (editor: Editor) => void;
}

export const SLASH_COMMANDS: SlashCommandDef[] = [
  { id: "text", title: "Text", description: "Plain paragraph", keywords: ["paragraph", "p"], group: "Basic", icon: "¶", run: (e) => e.chain().focus().setParagraph().run() },
  { id: "h1", title: "Heading 1", description: "Large section title", keywords: ["h1", "title"], group: "Basic", icon: "H1", run: (e) => e.chain().focus().toggleHeading({ level: 1 }).run() },
  { id: "h2", title: "Heading 2", description: "Medium section title", keywords: ["h2", "subtitle"], group: "Basic", icon: "H2", run: (e) => e.chain().focus().toggleHeading({ level: 2 }).run() },
  { id: "h3", title: "Heading 3", description: "Small section title", keywords: ["h3"], group: "Basic", icon: "H3", run: (e) => e.chain().focus().toggleHeading({ level: 3 }).run() },
  { id: "h4", title: "Heading 4", description: "Smallest section title", keywords: ["h4"], group: "Basic", icon: "H4", run: (e) => e.chain().focus().toggleHeading({ level: 4 }).run() },
  { id: "quote", title: "Quote", description: "Highlighted quotation", keywords: ["blockquote", "cite"], group: "Basic", icon: "❝", run: (e) => e.chain().focus().toggleBlockquote().run() },
  { id: "code", title: "Code block", description: "Monospace code with highlighting", keywords: ["code", "pre"], group: "Basic", icon: "{ }", run: (e) => e.chain().focus().toggleCodeBlock().run() },
  { id: "divider", title: "Divider", description: "Horizontal rule", keywords: ["hr", "line", "rule"], group: "Basic", icon: "—", run: (e) => e.chain().focus().setHorizontalRule().run() },
  { id: "bullet", title: "Bulleted list", description: "Simple list", keywords: ["ul", "bullets"], group: "Lists", icon: "•", run: (e) => e.chain().focus().toggleBulletList().run() },
  { id: "numbered", title: "Numbered list", description: "Ordered list", keywords: ["ol", "numbers"], group: "Lists", icon: "1.", run: (e) => e.chain().focus().toggleOrderedList().run() },
  { id: "todo", title: "To-do list", description: "Checklist with tick boxes", keywords: ["task", "checklist"], group: "Lists", icon: "☑", run: (e) => e.chain().focus().toggleTaskList().run() },
  {
    id: "table",
    title: "Table",
    description: "3 × 3 table",
    keywords: ["grid"],
    group: "Insert",
    icon: "▦",
    canRun: (e) => !e.isActive("table"),
    disabledHint: "Not available inside a table",
    run: (e) => e.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run(),
  },
  { id: "toggle", title: "Toggle", description: "Collapsible section (open by default)", keywords: ["details", "accordion"], group: "Insert", icon: "▸", run: (e) => insertToggle(e) },
  { id: "callout", title: "Callout", description: "Boxed note with an icon", keywords: ["info", "tip"], group: "Insert", icon: "💡", run: (e) => e.chain().focus().setCallout({ tone: "info", emoji: "💡" }).run() },
  { id: "callout-note", title: "Callout (note)", description: "A calm note box", keywords: ["callout", "note", "info"], group: "Insert", icon: "📌", run: (e) => e.chain().focus().setCallout({ tone: "note", emoji: "📌" }).run() },
  { id: "callout-warning", title: "Callout (warning)", description: "An amber warning box", keywords: ["callout", "warning", "warn"], group: "Insert", icon: "⚠️", run: (e) => e.chain().focus().setCallout({ tone: "warning", emoji: "⚠️" }).run() },
  { id: "callout-success", title: "Callout (success)", description: "A green success box", keywords: ["callout", "success", "done"], group: "Insert", icon: "✅", run: (e) => e.chain().focus().setCallout({ tone: "success", emoji: "✅" }).run() },
  { id: "callout-danger", title: "Callout (danger)", description: "A red danger box", keywords: ["callout", "danger", "error"], group: "Insert", icon: "🚫", run: (e) => e.chain().focus().setCallout({ tone: "danger", emoji: "🚫" }).run() },
  { id: "image", title: "Image (URL)", description: "Insert an https image", keywords: ["img", "picture"], group: "Insert", icon: "🖼", run: (e) => { void askForUrl("image").then((url) => { if (url) e.chain().focus().setImage({ src: url }).run(); }); } },
  { id: "link", title: "Link", description: "Link selected text", keywords: ["url", "hyperlink"], group: "Insert", icon: "🔗", run: (e) => { void askForUrl("link").then((url) => { if (url) e.chain().focus().setLink({ href: url }).run(); }); } },
  {
    id: "insert-template",
    title: "Insert template",
    description: "Insert a built-in or saved template",
    keywords: ["template", "layout", "preset"],
    group: "Insert",
    icon: "📋",
    canRun: (e) => e.isEditable,
    run: () => {
      if (typeof window !== "undefined") {
        window.dispatchEvent(new Event("sl:open-insert-template"));
      }
    },
  },
];

export const SLASH_GROUPS: SlashGroup[] = ["Basic", "Lists", "Insert"];

/** Every whitespace-separated word must match something; title matches rank highest. */
export function filterCommands(query: string): SlashCommandDef[] {
  const q = query.trim().toLowerCase();
  if (!q) return SLASH_COMMANDS;
  const words = q.split(/\s+/);
  const score = (command: SlashCommandDef) => {
    const title = command.title.toLowerCase();
    let total = 0;
    for (const word of words) {
      if (title.startsWith(word)) total += 3;
      else if (title.includes(word)) total += 2;
      else if (command.keywords.some((keyword) => keyword.startsWith(word))) total += 2;
      else if (command.description.toLowerCase().includes(word)) total += 1;
      else return 0;
    }
    return total;
  };
  return SLASH_COMMANDS.map((command) => ({ command, score: score(command) }))
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score)
    .map((entry) => entry.command);
}
