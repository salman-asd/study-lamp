import Image from "@tiptap/extension-image";
import { parseImageDimension } from "@/lib/richTextUrls";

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
      grip.title = "Drag to move";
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
});
