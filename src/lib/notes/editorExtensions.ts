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
import { mergeAttributes } from "@tiptap/core";
import { EditorState, Plugin, PluginKey } from "@tiptap/pm/state";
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
import { buildSetCodeBlockTr, buildTurnCodeBlockIntoTextTr } from "./codeBlockCommands";
import {
  clipboardSliceFromPlainText,
  htmlToPlainCode,
  normalizeLineEndings,
  normalizePastedCodeHtml,
} from "./codeBlockPaste";
import { detectCodeLanguage, detectLanguagesInPastedSlice } from "./codeDetection";
import {
  MAX_CODE_HEIGHT,
  MAX_CODE_WIDTH,
  MIN_CODE_HEIGHT,
  MIN_CODE_WIDTH,
  isCodeBlockScrollbarEvent,
  parseCodeBlockDimension,
} from "./codeBlockLayout";
import { FormatPainter } from "./formatPainter";
import { FindReplace } from "./findReplace";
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

const CODE_SPELLCHECK_ATTRS = {
  spellcheck: "false",
  autocorrect: "off",
  autocapitalize: "off",
};

const NoteCodeBlock = CodeBlockLowlight.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      originalCode: {
        default: null,
        parseHTML: (element: HTMLElement) => element.getAttribute("data-original-code"),
        renderHTML: (attributes: Record<string, unknown>) =>
          typeof attributes.originalCode === "string"
            ? { "data-original-code": attributes.originalCode }
            : {},
      },
      formattedHash: {
        default: null,
        parseHTML: (element: HTMLElement) => element.getAttribute("data-formatted-hash"),
        renderHTML: (attributes: Record<string, unknown>) =>
          typeof attributes.formattedHash === "string"
            ? { "data-formatted-hash": attributes.formattedHash }
            : {},
      },
      languageLocked: {
        default: false,
        parseHTML: (element: HTMLElement) => element.getAttribute("data-language-locked") === "true",
        renderHTML: (attributes: Record<string, unknown>) =>
          attributes.languageLocked ? { "data-language-locked": "true" } : {},
      },
      width: {
        default: null,
        parseHTML: (element: HTMLElement) =>
          parseCodeBlockDimension(element.getAttribute("data-width"), MIN_CODE_WIDTH, MAX_CODE_WIDTH),
        renderHTML: (attributes: Record<string, unknown>) => {
          const parsed = parseCodeBlockDimension(attributes.width, MIN_CODE_WIDTH, MAX_CODE_WIDTH);
          return parsed ? { "data-width": String(parsed) } : {};
        },
      },
      height: {
        default: null,
        parseHTML: (element: HTMLElement) =>
          parseCodeBlockDimension(element.getAttribute("data-height"), MIN_CODE_HEIGHT, MAX_CODE_HEIGHT),
        renderHTML: (attributes: Record<string, unknown>) => {
          const parsed = parseCodeBlockDimension(attributes.height, MIN_CODE_HEIGHT, MAX_CODE_HEIGHT);
          return parsed ? { "data-height": String(parsed) } : {};
        },
      },
      wrap: {
        default: false,
        parseHTML: (element: HTMLElement) => element.getAttribute("data-wrap") === "true",
        renderHTML: (attributes: Record<string, unknown>) =>
          attributes.wrap ? { "data-wrap": "true" } : {},
      },
    };
  },
  renderHTML({ node, HTMLAttributes }) {
    return [
      "pre",
      mergeAttributes(this.options.HTMLAttributes, HTMLAttributes),
      [
        "code",
        {
          class: node.attrs.language
            ? `${this.options.languageClassPrefix ?? "language-"}${node.attrs.language}`
            : null,
          ...CODE_SPELLCHECK_ATTRS,
        },
        0,
      ],
    ];
  },
  addCommands() {
    return {
      setCodeBlock:
        (attributes) =>
        ({ state, tr, dispatch }) => {
          if (!dispatch) {
            const checkState = EditorState.create({
              doc: state.doc,
              schema: state.schema,
              selection: state.selection,
            });
            return Boolean(buildSetCodeBlockTr(checkState, attributes));
          }
          return Boolean(buildSetCodeBlockTr(state, attributes, tr));
        },
      toggleCodeBlock:
        (attributes) =>
        ({ state, tr, dispatch }) => {
          const { $from, $to } = state.selection;
          if ($from.sameParent($to) && $from.parent.type.name === this.name) {
            if (!dispatch) {
              const checkState = EditorState.create({
                doc: state.doc,
                schema: state.schema,
                selection: state.selection,
              });
              return Boolean(buildTurnCodeBlockIntoTextTr(checkState, $from.before()));
            }
            return Boolean(buildTurnCodeBlockIntoTextTr(state, $from.before(), tr));
          }
          if (!dispatch) {
            const checkState = EditorState.create({
              doc: state.doc,
              schema: state.schema,
              selection: state.selection,
            });
            return Boolean(buildSetCodeBlockTr(checkState, attributes));
          }
          return Boolean(buildSetCodeBlockTr(state, attributes, tr));
        },
    };
  },
  addNodeView() {
    return ReactNodeViewRenderer(CodeBlockView, {
      stopEvent: ({ event }) => isCodeBlockScrollbarEvent(event),
    });
  },
  addProseMirrorPlugins() {
    return [
      ...(this.parent?.() ?? []),
      new Plugin({
        key: new PluginKey("noteCodeBlockPaste"),
        props: {
          transformPastedHTML: (html) => normalizePastedCodeHtml(html),
          transformPasted: (slice) => detectLanguagesInPastedSlice(slice),
          clipboardTextParser: (text, $context) => {
            if ($context.parent.type.spec.code) {
              return undefined as never;
            }
            const schema = this.editor?.schema ?? $context.doc.type.schema;
            return clipboardSliceFromPlainText(text, schema, $context.marks());
          },
          handlePaste: (view, event) => {
            const { selection } = view.state;
            const { $from, $to } = selection;
            if (!$from.sameParent($to) || $from.parent.type.name !== this.name) return false;
            const data = event.clipboardData;
            if (!data) return false;
            const plain = data.getData("text/plain");
            const html = data.getData("text/html");
            const text = plain ? normalizeLineEndings(plain) : html ? htmlToPlainCode(html) : "";
            if (!text) return false;

            const parent = $from.parent;
            const replacingAll =
              parent.textContent.length === 0 ||
              (selection.from === $from.start() && selection.to === $from.end());
            const canDetect =
              replacingAll &&
              !parent.attrs.language &&
              !parent.attrs.languageLocked;

            if (canDetect) {
              const detected = detectCodeLanguage(text);
              if (detected) {
                const blockPos = $from.before();
                const tr = view.state.tr
                  .insertText(text, selection.from, selection.to)
                  .setNodeMarkup(blockPos, undefined, {
                    ...parent.attrs,
                    language: detected,
                  });
                view.dispatch(tr.scrollIntoView().setMeta("paste", true).setMeta("uiEvent", "paste"));
                return true;
              }
            }

            if (plain) return false;
            const tr = view.state.tr.insertText(text, selection.from, selection.to);
            view.dispatch(tr.scrollIntoView().setMeta("paste", true).setMeta("uiEvent", "paste"));
            return true;
          },
        },
      }),
    ];
  },
}).configure({ lowlight, HTMLAttributes: CODE_SPELLCHECK_ATTRS });

export function createNoteExtensions() {
  return [
    StarterKit.configure({
      codeBlock: false,
      code: {
        HTMLAttributes: CODE_SPELLCHECK_ATTRS,
      },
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
    Placeholder.configure({
      placeholder: "Start writing… (type / for blocks)",
      includeChildren: true,
    }),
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
    FindReplace,
    SlashCommand,
  ];
}
