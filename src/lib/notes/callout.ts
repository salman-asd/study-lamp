import { Node, mergeAttributes } from "@tiptap/core";

/**
 * A simple callout block (v11.2 F8.3). Content stays inside the document, so it
 * is encrypted with the rest of the page and survives reload.
 */
export const Callout = Node.create({
  name: "callout",
  group: "block",
  content: "block+",
  defining: true,

  addAttributes() {
    return {
      emoji: { default: "💡" },
      tone: { default: "info" },
    };
  },

  parseHTML() {
    return [{ tag: "div[data-callout]" }];
  },

  renderHTML({ HTMLAttributes }) {
    return [
      "div",
      mergeAttributes(HTMLAttributes, {
        "data-callout": "",
        "data-tone": HTMLAttributes.tone ?? "info",
        class: "callout rounded-md border p-3",
      }),
      0,
    ];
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
      setCallout: (attrs?: { emoji?: string; tone?: "info" | "warning" | "success" }) => ReturnType;
    };
  }
}
