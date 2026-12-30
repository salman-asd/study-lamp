import { noteToClipboardHtml, noteToMarkdown, type NoteExportOptions } from "@/lib/notes/exportNote";

export interface WholeNoteClipboardPayload {
  html: string;
  text: string;
}

export type CopyWholeNoteMethod = "clipboard-item" | "plain-text";

export interface ClipboardEnvironment {
  clipboard?: {
    write?: (items: ClipboardItem[]) => Promise<void>;
    writeText?: (text: string) => Promise<void>;
  };
  ClipboardItemCtor?: new (items: Record<string, Blob>) => ClipboardItem;
}

/**
 * Builds both rich HTML (`text/html`) and Markdown-style plain text (`text/plain`)
 * payloads for copying a whole note.
 */
export function buildWholeNoteClipboardPayload(
  doc: unknown,
  options: NoteExportOptions = {},
): WholeNoteClipboardPayload {
  const normalizedTitle = options.title?.trim() || "Untitled";
  const normalizedOptions: NoteExportOptions = {
    ...options,
    title: normalizedTitle,
  };
  return {
    html: noteToClipboardHtml(doc, normalizedOptions),
    text: noteToMarkdown(doc, normalizedOptions),
  };
}

/**
 * Copies the whole note using `ClipboardItem` (`text/html` + `text/plain`),
 * falling back to `clipboard.writeText` (Markdown plain text) when rich
 * clipboard writes are unavailable or rejected.
 */
export async function copyWholeNoteToClipboard(
  doc: unknown,
  options: NoteExportOptions = {},
  env?: ClipboardEnvironment,
): Promise<CopyWholeNoteMethod> {
  const payload = buildWholeNoteClipboardPayload(doc, options);
  const resolvedClipboard =
    env?.clipboard ?? (typeof navigator !== "undefined" ? navigator.clipboard : undefined);
  const ResolvedClipboardItem =
    env?.ClipboardItemCtor ??
    (typeof ClipboardItem !== "undefined" ? ClipboardItem : undefined);

  if (resolvedClipboard?.write && ResolvedClipboardItem && typeof Blob !== "undefined") {
    try {
      const item = new ResolvedClipboardItem({
        "text/html": new Blob([payload.html], { type: "text/html" }),
        "text/plain": new Blob([payload.text], { type: "text/plain" }),
      });
      await resolvedClipboard.write([item]);
      return "clipboard-item";
    } catch {
      // Fall through to plain-text fallback below.
    }
  }

  if (resolvedClipboard?.writeText) {
    await resolvedClipboard.writeText(payload.text);
    return "plain-text";
  }

  throw new Error("Clipboard API unavailable");
}
