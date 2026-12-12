/**
 * A tiny accessible URL prompt (v11.2 M1). It replaces window.prompt and
 * validates with the shared richTextUrls helpers.
 */
import { normalizeImageUrl, normalizeLinkUrl } from "@/lib/richTextUrls";

export async function askForUrl(
  kind: "link" | "image",
  initial = ""
): Promise<string | null> {
  if (typeof document === "undefined") return null;
  return new Promise((resolve) => {
    const overlay = document.createElement("div");
    overlay.className = "fixed inset-0 z-[100] flex items-center justify-center bg-black/40 p-4";
    overlay.setAttribute("role", "dialog");
    overlay.setAttribute("aria-modal", "true");
    overlay.setAttribute("aria-label", kind === "image" ? "Insert image" : "Add link");

    const panel = document.createElement("div");
    panel.className = "w-full max-w-sm rounded-lg border border-border bg-popover p-4 shadow-lg";

    const label = document.createElement("label");
    label.className = "block text-sm font-medium";
    label.textContent = kind === "image" ? "Image URL" : "Link URL";

    const input = document.createElement("input");
    input.type = "url";
    input.value = initial;
    input.placeholder = "https://…";
    input.className =
      "mt-2 w-full rounded-md border border-input bg-background px-3 py-2 text-sm outline-none focus:ring-1 focus:ring-ring";

    const message = document.createElement("p");
    message.className = "mt-1 min-h-[1rem] text-xs text-destructive";

    const actions = document.createElement("div");
    actions.className = "mt-3 flex justify-end gap-2";

    const cancel = document.createElement("button");
    cancel.type = "button";
    cancel.className = "rounded-md border border-border px-3 py-1.5 text-sm hover:bg-secondary";
    cancel.textContent = "Cancel";

    const apply = document.createElement("button");
    apply.type = "button";
    apply.className = "rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground hover:bg-primary/90";
    apply.textContent = "Apply";

    const close = (value: string | null) => {
      overlay.remove();
      document.removeEventListener("keydown", onKeyDown);
      resolve(value);
    };

    const submit = () => {
      const normalized = kind === "image" ? normalizeImageUrl(input.value) : normalizeLinkUrl(input.value);
      if (!normalized) {
        message.textContent = kind === "image" ? "Use an https:// image address." : "Use an http, https or mailto address.";
        return;
      }
      close(normalized);
    };

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        close(null);
      } else if (event.key === "Enter") {
        event.preventDefault();
        submit();
      }
    }

    cancel.addEventListener("click", () => close(null));
    apply.addEventListener("click", submit);
    overlay.addEventListener("mousedown", (event) => {
      if (event.target === overlay) close(null);
    });
    document.addEventListener("keydown", onKeyDown);

    panel.append(label, input, message, actions);
    actions.append(cancel, apply);
    overlay.append(panel);
    document.body.append(overlay);
    input.focus();
    input.select();
  });
}
