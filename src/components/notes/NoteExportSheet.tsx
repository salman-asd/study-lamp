"use client";

import * as React from "react";
import {
  Copy,
  FileCode2,
  FileJson,
  FileText,
  FileType2,
  Printer,
  type LucideIcon,
} from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  useNoteExportActions,
  type NoteExportHandlers,
} from "./NoteExportMenu";

interface SheetAction {
  key: string;
  label: string;
  icon: LucideIcon;
  run: () => void;
}

/** Phone-friendly bottom sheet for export and print actions, opened from the page menu. */
export function NoteExportSheet({
  open,
  onOpenChange,
  pageId,
  getTitle,
  getTags,
  getContentJson,
  disabled = false,
}: NoteExportHandlers & {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { runExport, copyMarkdown, printNote } = useNoteExportActions({
    pageId,
    getTitle,
    getTags,
    getContentJson,
  });

  const closeThen = (action: () => void) => {
    onOpenChange(false);
    window.setTimeout(action, 0);
  };

  const actions: SheetAction[] = [
    { key: "print", label: "Print / Save as PDF", icon: Printer, run: () => closeThen(printNote) },
    { key: "markdown", label: "Markdown (.md)", icon: FileCode2, run: () => { runExport("markdown"); onOpenChange(false); } },
    { key: "html", label: "Web page (.html)", icon: FileType2, run: () => { runExport("html"); onOpenChange(false); } },
    { key: "doc", label: "Word document (.doc)", icon: FileText, run: () => { runExport("doc"); onOpenChange(false); } },
    { key: "txt", label: "Plain text (.txt)", icon: FileText, run: () => { runExport("txt"); onOpenChange(false); } },
    { key: "json", label: "Study Lamp JSON (.json)", icon: FileJson, run: () => { runExport("json"); onOpenChange(false); } },
    { key: "copy-markdown", label: "Copy as Markdown", icon: Copy, run: () => { void copyMarkdown(); onOpenChange(false); } },
  ];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="left-0 top-auto bottom-0 w-full max-w-none translate-x-0 translate-y-0 gap-2 rounded-b-none rounded-t-2xl border-b-0 p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] max-h-[85dvh] overflow-y-auto sm:p-5 sm:pb-[calc(1.25rem+env(safe-area-inset-bottom))]">
        <DialogHeader>
          <DialogTitle>Export &amp; print</DialogTitle>
          <DialogDescription>Choose where to send this note.</DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-1">
          {actions.map((action) => {
            const Icon = action.icon;
            return (
              <button
                key={action.key}
                type="button"
                disabled={disabled}
                onClick={action.run}
                className="flex min-h-11 w-full cursor-pointer items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-sm text-foreground transition-colors hover:bg-secondary disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Icon className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
                {action.label}
              </button>
            );
          })}
        </div>
      </DialogContent>
    </Dialog>
  );
}
