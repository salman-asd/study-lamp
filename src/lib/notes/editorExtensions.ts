/**
 * One place that builds the Note editor schema (v11.2 F2.2, v11.3 N4).
 * The unit test builds the same extensions, so a broken import cannot ship again.
 */
import StarterKit from "@tiptap/starter-kit";
import { Placeholder } from "@tiptap/extensions";
import { NoteTable, NoteTableRow, RowResize } from "./noteTable";
import TaskList from "@tiptap/extension-task-list";
import TaskItem from "@tiptap/extension-task-item";
import CodeBlockLowlight from "@tiptap/extension-code-block-lowlight";
import { Details, DetailsContent, DetailsSummary } from "@tiptap/extension-details";
import { Color, TextStyle } from "@tiptap/extension-text-style";
import Highlight from "@tiptap/extension-highlight";
import TextAlign from "@tiptap/extension-text-align";
import { ReactNodeViewRenderer } from "@tiptap/react";
import { ResizableImage } from "@/components/ui/ResizableImage";
import { CodeBlockView } from "@/components/notes/CodeBlockView";
import { toast } from "sonner";
import { Callout } from "./callout";
import { ClearFormatting } from "./clearFormatting";
import { FormatPainter } from "./formatPainter";
import { TaskListProgress } from "./taskProgress";
import { NoteTableCell, NoteTableHeader } from "./tableCells";
import { sanitizeNoteColor } from "./noteColors";
import { lowlight } from "./codeLanguages";
import { SlashCommand } from "@/components/notes/SlashMenu";

const SafeColor = Color.extend({
  addGlobalAttributes() {
    return [
      {
        types: this.options.types,
        attributes: {
          color: {
            default: null,
            parseHTML: (element: HTMLElement) => sanitizeNoteColor(element.style.color),
            renderHTML: (attributes: Record<string, unknown>) => {
              const safe = sanitizeNoteColor(attributes.color);
              return safe ? { style: `color: ${safe}` } : {};
            },
          },
        },
      },
    ];
  },
});

const SafeHighlight = Highlight.extend({
  addAttributes() {
    return {
      color: {
        default: null,
        parseHTML: (element: HTMLElement) =>
          sanitizeNoteColor(element.getAttribute("data-color") || element.style.backgroundColor),
        renderHTML: (attributes: Record<string, unknown>) => {
          const safe = sanitizeNoteColor(attributes.color);
          return safe ? { "data-color": safe, style: `background-color: ${safe}; color: inherit` } : {};
        },
      },
    };
  },
}).configure({ multicolor: true });

const NoteCodeBlock = CodeBlockLowlight.extend({
  addNodeView() {
    return ReactNodeViewRenderer(CodeBlockView);
  },
}).configure({ lowlight });

export function createNoteExtensions() {
  return [
    StarterKit.configure({
      codeBlock: false,
      link: {
        openOnClick: false,
        autolink: true,
        protocols: ["http", "https", "mailto"],
        HTMLAttributes: {
          class: "text-primary underline",
          rel: "noopener noreferrer",
          target: "_blank",
        },
      },
    }),
    Placeholder.configure({ placeholder: "Start writing… (type / for blocks)" }),
    ResizableImage.configure({ HTMLAttributes: { class: "rounded-lg max-w-full h-auto" } }),
    NoteTable.configure({ resizable: true, cellMinWidth: 56, handleWidth: 6, lastColumnResizable: true }),
    NoteTableRow,
    RowResize,
    NoteTableCell,
    NoteTableHeader,
    TaskList,
    TaskItem.configure({ nested: true }),
    TaskListProgress,
    NoteCodeBlock,
    Details.configure({ persist: true, openWithoutDelay: true }),
    DetailsContent,
    DetailsSummary,
    TextStyle,
    SafeColor,
    SafeHighlight,
    TextAlign.configure({ types: ["heading", "paragraph"] }),
    Callout,
    ClearFormatting.configure({
      onCleared: (editor) => {
        if (typeof window === "undefined") return;
        toast("Formatting cleared", {
          action: { label: "Undo", onClick: () => editor.chain().focus().undo().run() },
        });
      },
    }),
    FormatPainter.configure({
      onNotify: (message) => {
        if (typeof window === "undefined") return;
        toast.info(message);
      },
    }),
    SlashCommand,
  ];
}
