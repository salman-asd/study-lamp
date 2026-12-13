/**
 * Table cell/header extensions with an optional background colour (v11.3 N3).
 * The value is a palette token such as `var(--note-h-blue)` (D59). Old notes
 * without the attribute keep working because the default is null.
 */
import { TableCell, TableHeader } from "@tiptap/extension-table";

const backgroundColorAttribute = {
  backgroundColor: {
    default: null as string | null,
    parseHTML: (element: HTMLElement) => element.getAttribute("data-bg"),
    renderHTML: (attributes: Record<string, unknown>) => {
      if (!attributes.backgroundColor) return {};
      return {
        "data-bg": String(attributes.backgroundColor),
        style: `background-color: ${String(attributes.backgroundColor)}`,
      };
    },
  },
};

export const NoteTableCell = TableCell.extend({
  addAttributes() {
    return { ...this.parent?.(), ...backgroundColorAttribute };
  },
});

export const NoteTableHeader = TableHeader.extend({
  addAttributes() {
    return { ...this.parent?.(), ...backgroundColorAttribute };
  },
});
