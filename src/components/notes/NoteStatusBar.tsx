"use client";

import * as React from "react";
import type { Editor } from "@tiptap/react";
import type { SaveStatus } from "@/lib/notes/saveController";

const STATUS_TEXT: Record<SaveStatus, string> = {
  saved: "Saved",
  dirty: "Unsaved changes",
  saving: "Saving…",
  offline: "Offline — will retry",
  conflict: "Changed elsewhere",
  error: "Couldn't save — will retry",
  "local-only": "Not saved to the cloud",
};

/** Live word count for the page header. */
export function WordCount({ editor }: { editor: Editor }) {
  const [, force] = React.useReducer((value: number) => value + 1, 0);
  React.useEffect(() => {
    const update = () => force();
    editor.on("transaction", update);
    return () => {
      editor.off("transaction", update);
    };
  }, [editor]);
  const trimmed = editor.getText().trim();
  const words = trimmed === "" ? 0 : trimmed.split(/\s+/).length;
  return (
    <span className="inline-flex items-center gap-1">
      {words} {words === 1 ? "word" : "words"}
    </span>
  );
}

/** Quiet footer with live counts (v11.3 N8). */
export function NoteStatusBar({ editor, status }: { editor: Editor; status: SaveStatus }) {
  const [, force] = React.useReducer((value: number) => value + 1, 0);
  React.useEffect(() => {
    const update = () => force();
    editor.on("transaction", update);
    return () => {
      editor.off("transaction", update);
    };
  }, [editor]);

  const text = editor.getText();
  const trimmed = text.trim();
  const words = trimmed === "" ? 0 : trimmed.split(/\s+/).length;
  const characters = text.length;

  return (
    <div className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-t border-border px-3 py-1 text-[11px] text-muted-foreground">
      <span>
        {words} {words === 1 ? "word" : "words"}
      </span>
      <span>
        {characters} {characters === 1 ? "character" : "characters"}
      </span>
      <span className="ml-auto" role="status">
        {STATUS_TEXT[status]}
      </span>
    </div>
  );
}
