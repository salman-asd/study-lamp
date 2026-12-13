/**
 * One place that builds the Note editor schema (v11.2 F2.2, v11.3 N4).
 * The unit test builds the same extensions, so a broken import cannot ship again.
 */
import StarterKit from "@tiptap/starter-kit";
import { Placeholder } from "@tiptap/extensions";
import { Table, TableRow } from "@tiptap/extension-table";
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
import { Callout } from "./callout";
import { TaskListProgress } from "./taskProgress";
import { NoteTableCell, NoteTableHeader } from "./tableCells";
import { lowlight } from "./codeLanguages";
import { SlashCommand } from "@/components/notes/SlashMenu";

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
    Table.configure({ resizable: true }),
    TableRow,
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
    Color,
    Highlight.configure({ multicolor: true }),
    TextAlign.configure({ types: ["heading", "paragraph"] }),
    Callout,
    SlashCommand,
  ];
}
