import Image from "@tiptap/extension-image";
import type { Node as ProseMirrorNode, Slice } from "@tiptap/pm/model";
import { NodeSelection, Plugin, PluginKey, type Selection } from "@tiptap/pm/state";
import { dropPoint } from "@tiptap/pm/transform";
import type { EditorView } from "@tiptap/pm/view";
import {
  IMAGE_ALIGN_LABELS,
  isInPlaceDropRange,
  resolveHorizontalImageAlign,
  type ImageAlign,
} from "@/lib/notes/imageAlign";
import { parseImageDimension } from "@/lib/richTextUrls";

type DraggingView = EditorView & {
  dragging?: { slice: Slice; move: boolean; node?: Selection } | null;
};

const imageDropPluginKey = new PluginKey("resizableImageHorizontalDrop");

function singleDraggedImage(slice: Slice | undefined | null, imageTypeName: string): ProseMirrorNode | null {
  if (!slice || slice.openStart !== 0 || slice.openEnd !== 0 || slice.content.childCount !== 1) {
    return null;
  }
  const node = slice.content.firstChild;
  return node && node.type.name === imageTypeName ? node : null;
}

class ImageDropGuide {
  private root: HTMLDivElement | null = null;
  private line: HTMLDivElement | null = null;
  private pill: HTMLDivElement | null = null;

  show(rect: DOMRect, clientY: number, align: ImageAlign) {
    if (typeof document === "undefined") return;
    if (!this.root) {
      const root = document.createElement("div");
      root.className = "sl-image-drop-guide";
      root.setAttribute("aria-hidden", "true");
      const line = document.createElement("div");
      line.className = "sl-image-drop-line";
      const pill = document.createElement("div");
      pill.className = "sl-image-drop-pill";
      root.append(line, pill);
      document.body.appendChild(root);
      this.root = root;
      this.line = line;
      this.pill = pill;
    }

    const lineTop = Math.max(0, rect.top);
    const lineBottom = Math.min(window.innerHeight, rect.bottom);
    const lineHeight = Math.max(0, lineBottom - lineTop);
    const anchorX = align === "left"
      ? rect.left + 2
      : align === "center"
        ? rect.left + rect.width / 2
        : rect.right - 2;

    if (this.line) {
      this.line.style.left = `${anchorX}px`;
      this.line.style.top = `${lineTop}px`;
      this.line.style.height = `${lineHeight}px`;
    }

    if (this.pill) {
      const minY = Math.max(8, rect.top + 8);
      const maxY = Math.max(minY, Math.min(window.innerHeight - 36, rect.bottom - 36));
      const pillTop = Math.min(maxY, Math.max(minY, clientY - 14));
      this.pill.textContent = IMAGE_ALIGN_LABELS[align];
      this.pill.dataset.align = align;
      this.pill.style.top = `${pillTop}px`;
      if (align === "left") {
        this.pill.style.left = `${rect.left + 8}px`;
        this.pill.style.transform = "translateX(0)";
      } else if (align === "center") {
        this.pill.style.left = `${rect.left + rect.width / 2}px`;
        this.pill.style.transform = "translateX(-50%)";
      } else {
        this.pill.style.left = `${rect.right - 8}px`;
        this.pill.style.transform = "translateX(-100%)";
      }
    }
  }

  hide() {
    this.root?.remove();
    this.root = null;
    this.line = null;
    this.pill = null;
  }
}

/**
 * Image node with visible editing controls:
 *  - a corner handle to drag-resize (touch and mouse),
 *  - Small / Medium / Large / Full size buttons,
 *  - a grip to drag the picture to another place in the note,
 *  - a delete button.
 * The controls show when the picture is selected or hovered (see
 * .sl-image in globals.css). Only the `width` attribute is stored; the
 * height follows from the aspect ratio, and the read-only renderer already
 * allows `width` through its sanitizer.
 */

const MIN_WIDTH = 48;
const PRESETS: { label: string; title: string; width: number | null }[] = [
  { label: "S", title: "Small", width: 200 },
  { label: "M", title: "Medium", width: 400 },
  { label: "L", title: "Large", width: 640 },
  { label: "Full", title: "Full width", width: null },
];

export const ResizableImage = Image.extend({
  draggable: true,

  addAttributes() {
    return {
      ...this.parent?.(),
      width: {
        default: null,
        parseHTML: (element: HTMLElement) => parseImageDimension(element.getAttribute("width")),
        renderHTML: (attributes: Record<string, unknown>) =>
          attributes.width ? { width: String(attributes.width) } : {},
      },
      align: {
        default: "left",
        parseHTML: (element: HTMLElement) => element.getAttribute("data-align") ?? "left",
        renderHTML: (attributes: Record<string, unknown>) => ({
          "data-align": String(attributes.align ?? "left"),
        }),
      },
    };
  },

  addNodeView() {
    return ({ node: initialNode, editor, getPos }) => {
      let node = initialNode;

      const dom = document.createElement("div");
      dom.className = "sl-image";
      dom.contentEditable = "false";
      dom.draggable = true;
      dom.setAttribute("data-drag-handle", "");

      const img = document.createElement("img");
      img.draggable = false; // the wrapper is the drag source
      img.setAttribute("referrerpolicy", "no-referrer");
      img.setAttribute("loading", "eager");

      const bar = document.createElement("div");
      bar.className = "sl-image-bar";

      const grip = document.createElement("span");
      grip.className = "sl-image-grip";
      grip.title = "Drag to move or align left, center, right";
      grip.textContent = "⠿";
      bar.appendChild(grip);

      const setWidth = (width: number | null) => {
        const pos = getPos();
        if (typeof pos !== "number") return;
        editor.view.dispatch(editor.view.state.tr.setNodeMarkup(pos, undefined, { ...node.attrs, width }));
      };

      for (const preset of PRESETS) {
        const button = document.createElement("button");
        button.type = "button";
        button.textContent = preset.label;
        button.title = preset.title;
        button.setAttribute("aria-label", `${preset.title} image`);
        button.addEventListener("mousedown", (event) => event.preventDefault());
        button.addEventListener("click", () => setWidth(preset.width));
        bar.appendChild(button);
      }

      // Alignment: cycle left -> centre -> right (v11.3 N4).
      const alignOrder = ["left", "center", "right"] as const;
      const align = document.createElement("button");
      align.type = "button";
      align.setAttribute("aria-label", "Change image alignment");
      align.addEventListener("mousedown", (event) => event.preventDefault());
      align.addEventListener("click", () => {
        const current = String(node.attrs.align ?? "left");
        const next = alignOrder[(alignOrder.indexOf(current as (typeof alignOrder)[number]) + 1) % alignOrder.length];
        const pos = getPos();
        if (typeof pos !== "number") return;
        editor.view.dispatch(editor.view.state.tr.setNodeMarkup(pos, undefined, { ...node.attrs, align: next }));
      });
      bar.appendChild(align);

      const remove = document.createElement("button");
      remove.type = "button";
      remove.textContent = "✕";
      remove.title = "Remove image";
      remove.setAttribute("aria-label", "Remove image");
      remove.className = "sl-image-remove";
      remove.addEventListener("mousedown", (event) => event.preventDefault());
      remove.addEventListener("click", () => {
        const pos = getPos();
        if (typeof pos !== "number") return;
        editor.view.dispatch(editor.view.state.tr.delete(pos, pos + node.nodeSize));
      });
      bar.appendChild(remove);

      const handle = document.createElement("span");
      handle.className = "sl-image-handle";
      handle.title = "Drag to resize";
      handle.setAttribute("role", "slider");
      handle.setAttribute("aria-label", "Resize image");

      handle.addEventListener("pointerdown", (event) => {
        event.preventDefault();
        event.stopPropagation();
        handle.setPointerCapture(event.pointerId);
        const startX = event.clientX;
        const startWidth = img.getBoundingClientRect().width;
        const maxWidth = Math.max(MIN_WIDTH, (dom.parentElement?.clientWidth ?? 1200));
        let latest = Math.round(startWidth);

        const move = (moveEvent: PointerEvent) => {
          latest = Math.round(Math.min(maxWidth, Math.max(MIN_WIDTH, startWidth + (moveEvent.clientX - startX))));
          img.style.width = `${latest}px`;
        };
        const finish = () => {
          handle.removeEventListener("pointermove", move);
          handle.removeEventListener("pointerup", finish);
          handle.removeEventListener("pointercancel", finish);
          img.style.width = "";
          setWidth(latest);
        };
        handle.addEventListener("pointermove", move);
        handle.addEventListener("pointerup", finish);
        handle.addEventListener("pointercancel", finish);
      });

      dom.append(img, bar, handle);

      const render = () => {
        const src = String(node.attrs.src ?? "");
        if (img.getAttribute("src") !== src) img.setAttribute("src", src);
        img.alt = String(node.attrs.alt ?? "");
        const width = parseImageDimension(String(node.attrs.width ?? ""));
        if (width) img.setAttribute("width", String(width));
        else img.removeAttribute("width");
        const alignment = String(node.attrs.align ?? "left");
        dom.setAttribute("data-align", alignment);
        align.textContent = alignment === "center" ? "◼" : alignment === "right" ? "⯈" : "⯇";
        align.title = `Align ${alignment} (click to change)`;
      };
      render();

      return {
        dom,
        update(updated) {
          if (updated.type !== node.type) return false;
          node = updated;
          render();
          return true;
        },
        selectNode() {
          dom.classList.add("is-selected");
        },
        deselectNode() {
          dom.classList.remove("is-selected");
        },
        // Clicks on the controls must not move the editor selection or start a native drag.
        stopEvent: (event: Event) => {
          const target = event.target as Node | null;
          if (!target) return false;
          if (handle.contains(target)) return true;
          if (bar.contains(target) && !grip.contains(target)) return true;
          return false;
        },
        ignoreMutation: () => true,
      };
    };
  },

  addProseMirrorPlugins() {
    const imageTypeName = this.name;
    const guide = new ImageDropGuide();

    return [
      new Plugin({
        key: imageDropPluginKey,
        view: () => ({
          destroy: () => guide.hide(),
        }),
        props: {
          handleDOMEvents: {
            dragover: (view, event) => {
              if (!view.editable) return false;
              const dragged = singleDraggedImage((view as DraggingView).dragging?.slice, imageTypeName);
              if (!dragged) {
                guide.hide();
                return false;
              }
              const rect = view.dom.getBoundingClientRect();
              const align = resolveHorizontalImageAlign(event.clientX, rect);
              guide.show(rect, event.clientY, align);
              return false;
            },
            dragleave: (view, event) => {
              const related = event.relatedTarget as Node | null;
              if (!related || !view.dom.contains(related)) {
                guide.hide();
              }
              return false;
            },
            dragend: () => {
              guide.hide();
              return false;
            },
            drop: () => {
              guide.hide();
              return false;
            },
          },
          handleDrop: (view, event, slice, moved) => {
            guide.hide();
            if (!view.editable) return false;
            const dragged = singleDraggedImage(slice, imageTypeName);
            if (!dragged) return false;

            const coords = view.posAtCoords({ left: event.clientX, top: event.clientY });
            if (!coords) return false;

            const rect = view.dom.getBoundingClientRect();
            const targetAlign = resolveHorizontalImageAlign(event.clientX, rect);
            const rawInsertPos = dropPoint(view.state.doc, coords.pos, slice) ?? coords.pos;

            const dragging = (view as DraggingView).dragging;
            const sourceSelection = moved
              ? (dragging?.node ?? (view.state.selection instanceof NodeSelection ? view.state.selection : null))
              : null;
            const sourceRange = sourceSelection instanceof NodeSelection
              ? { from: sourceSelection.from, to: sourceSelection.to }
              : null;

            if (moved && sourceRange && isInPlaceDropRange(rawInsertPos, sourceRange)) {
              const existing = view.state.doc.nodeAt(sourceRange.from);
              if (!existing || existing.type.name !== imageTypeName) return false;
              if (existing.attrs.align !== targetAlign) {
                const tr = view.state.tr.setNodeMarkup(sourceRange.from, undefined, {
                  ...existing.attrs,
                  align: targetAlign,
                });
                tr.setSelection(NodeSelection.create(tr.doc, sourceRange.from));
                view.dispatch(tr);
              }
              return true;
            }

            const updatedNode = dragged.type.create(
              { ...dragged.attrs, align: targetAlign },
              dragged.content,
              dragged.marks,
            );
            const tr = view.state.tr;
            if (moved) {
              if (sourceSelection) sourceSelection.replace(tr);
              else tr.deleteSelection();
            }
            const pos = tr.mapping.map(rawInsertPos);
            tr.replaceRangeWith(pos, pos, updatedNode);
            const $pos = tr.doc.resolve(pos);
            if ($pos.nodeAfter && $pos.nodeAfter.sameMarkup(updatedNode)) {
              tr.setSelection(NodeSelection.create(tr.doc, pos));
            }
            view.dispatch(tr);
            return true;
          },
        },
      }),
    ];
  },
});
