/**
 * Table cell/header extensions with background colour and per-cell border
 * overrides (v11.3 N3, v11.4 P2/P5.4). Colours pass `sanitizeNoteColor` (D67).
 */
import { TableCell, TableHeader } from "@tiptap/extension-table";
import { sanitizeNoteColor } from "./noteColors";
import { clampBorderWidth } from "./tableSize";

const cellStyleAttributes = {
  backgroundColor: {
    default: null as string | null,
    parseHTML: (element: HTMLElement) =>
      sanitizeNoteColor(element.getAttribute("data-bg") || element.style.backgroundColor),
    renderHTML: (attributes: Record<string, unknown>) => {
      const safe = sanitizeNoteColor(attributes.backgroundColor);
      if (!safe) return {};
      return {
        "data-bg": safe,
        style: `background-color: ${safe}`,
      };
    },
  },
  cellBorderWidth: {
    default: null as number | null,
    parseHTML: (element: HTMLElement) => {
      const raw = element.getAttribute("data-cbw");
      if (raw == null) return null;
      const parsed = Number.parseInt(raw, 10);
      return Number.isFinite(parsed) ? clampBorderWidth(parsed) : null;
    },
    renderHTML: (attributes: Record<string, unknown>) => {
      const w = attributes.cellBorderWidth;
      if (typeof w !== "number" || !Number.isFinite(w)) return {};
      const width = clampBorderWidth(w);
      const color = sanitizeNoteColor(attributes.cellBorderColor);
      return {
        "data-cbw": String(width),
        style:
          width === 0
            ? "border: 0"
            : `border: ${width}px solid ${color ?? "var(--tbl-bc, hsl(var(--border)))"}`,
      };
    },
  },
  cellBorderColor: {
    default: null as string | null,
    parseHTML: (element: HTMLElement) => sanitizeNoteColor(element.getAttribute("data-cbc")),
    renderHTML: (attributes: Record<string, unknown>) => {
      const color = sanitizeNoteColor(attributes.cellBorderColor);
      if (!color) return {};
      const hasWidth = typeof attributes.cellBorderWidth === "number" && Number.isFinite(attributes.cellBorderWidth);
      return {
        "data-cbc": color,
        ...(hasWidth ? {} : { style: `border: max(var(--tbl-bw, 1px), 1px) solid ${color}` }),
      };
    },
  },
};

export const NoteTableCell = TableCell.extend({
  addAttributes() {
    return { ...this.parent?.(), ...cellStyleAttributes };
  },
});

export const NoteTableHeader = TableHeader.extend({
  addAttributes() {
    return { ...this.parent?.(), ...cellStyleAttributes };
  },
});
