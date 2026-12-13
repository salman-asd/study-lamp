import { Node, mergeAttributes } from "@tiptap/core";

export type CalloutTone = "info" | "note" | "warning" | "success" | "danger";

/** Fixed emoji list: the attribute is data, not free text (v11.3 N4). */
export const CALLOUT_EMOJIS = ["💡", "📌", "📝", "✅", "⚠️", "🚫", "🎯", "📚", "🧠", "❓", "🔥", "⭐"] as const;

export const CALLOUT_TONES: CalloutTone[] = ["info", "note", "warning", "success", "danger"];

/**
 * A simple callout block (v11.2 F8.3). Content stays inside the document, so it
 * is encrypted with the rest of the page and survives reload. v11.3 adds the
 * note/danger tones and renders the stored emoji as `data-emoji` for CSS.
 */
export const Callout = Node.create({
  name: "callout",
  group: "block",
  content: "block+",
  defining: true,

  addAttributes() {
    return {
      emoji: {
        default: "💡",
        parseHTML: (element) => element.getAttribute("data-emoji") ?? element.getAttribute("emoji") ?? "💡",
        renderHTML: (attributes) => ({ "data-emoji": String(attributes.emoji ?? "💡") }),
      },
      tone: {
        default: "info",
        parseHTML: (element) => element.getAttribute("data-tone") ?? "info",
        renderHTML: (attributes) => ({ "data-tone": String(attributes.tone ?? "info") }),
      },
    };
  },

  parseHTML() {
    return [{ tag: "div[data-callout]" }];
  },

  renderHTML({ HTMLAttributes }) {
    return ["div", mergeAttributes(HTMLAttributes, { "data-callout": "", class: "callout" }), 0];
  },

  addCommands() {
    return {
      setCallout:
        (attrs) =>
        ({ commands }) =>
          commands.wrapIn(this.name, attrs),
    };
  },
});

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    callout: {
      setCallout: (attrs?: { emoji?: string; tone?: CalloutTone }) => ReturnType;
    };
  }
}
