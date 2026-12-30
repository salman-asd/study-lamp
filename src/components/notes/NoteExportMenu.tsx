"use client";

import * as React from "react";
import { toast } from "sonner";
import {
  Copy,
  Download,
  FileCode2,
  FileJson,
  FileText,
  FileType2,
  Printer,
} from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { AppTooltip } from "@/components/ui/tooltip";
import {
  downloadNoteExport,
  noteToMarkdown,
  type NoteExportFormat,
} from "@/lib/notes/exportNote";
import { copyWholeNoteToClipboard } from "@/lib/notes/copyNote";

export interface NoteExportHandlers {
  pageId: string;
  getTitle: () => string;
  getTags: () => string[];
  getContentJson: () => unknown;
  disabled?: boolean;
}

export function useNoteExportActions({
  pageId,
  getTitle,
  getTags,
  getContentJson,
}: NoteExportHandlers) {
  const runExport = React.useCallback(
    (format: NoteExportFormat) => {
      try {
        const json = getContentJson();
        if (!json) {
          toast.error("This note isn't available offline yet.");
          return;
        }
        const payload = downloadNoteExport(format, json, {
          pageId,
          title: getTitle(),
          tags: getTags(),
        });
        toast.success(`Exported ${payload.filename}`);
      } catch {
        toast.error("Could not export this note.");
      }
    },
    [pageId, getTitle, getTags, getContentJson],
  );

  const copyWholeNote = React.useCallback(async () => {
    try {
      const json = getContentJson();
      if (!json) {
        toast.error("This note isn't available offline yet.");
        return;
      }
      const method = await copyWholeNoteToClipboard(json, {
        pageId,
        title: getTitle(),
        tags: getTags(),
      });
      toast.success(
        method === "clipboard-item"
          ? "Copied whole note (rich text & Markdown)"
          : "Copied whole note as Markdown",
      );
    } catch {
      toast.error("Could not copy note to clipboard.");
    }
  }, [pageId, getTitle, getTags, getContentJson]);

  const copyMarkdown = React.useCallback(async () => {
    try {
      const json = getContentJson();
      if (!json) {
        toast.error("This note isn't available offline yet.");
        return;
      }
      const md = noteToMarkdown(json, {
        pageId,
        title: getTitle(),
        tags: getTags(),
      });
      await navigator.clipboard.writeText(md);
      toast.success("Copied note as Markdown");
    } catch {
      toast.error("Could not copy note to clipboard.");
    }
  }, [pageId, getTitle, getTags, getContentJson]);

  const printNote = React.useCallback(() => {
    if (typeof window === "undefined") return;
    window.print();
  }, []);

  return { runExport, copyWholeNote, copyMarkdown, printNote };
}

/** Header dropdown trigger for Export (Markdown, HTML, Word, Plain Text, JSON, Copy) & Print. */
export function NoteExportMenu(props: NoteExportHandlers) {
  const { runExport, copyWholeNote, copyMarkdown, printNote } = useNoteExportActions(props);

  return (
    <DropdownMenu>
      <AppTooltip label="Export & Print (Ctrl+P)">
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            disabled={props.disabled}
            aria-label="Export or print note"
            className="inline-flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-md px-2 text-sm text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Download className="h-4 w-4" aria-hidden />
            <span className="hidden xl:inline">Export</span>
          </button>
        </DropdownMenuTrigger>
      </AppTooltip>
      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuLabel className="text-xs font-medium text-muted-foreground">
          Print &amp; Export
        </DropdownMenuLabel>
        <DropdownMenuItem onSelect={printNote}>
          <Printer className="h-4 w-4" /> Print / Save as PDF
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => runExport("markdown")}>
          <FileCode2 className="h-4 w-4" /> Markdown (.md)
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => runExport("html")}>
          <FileType2 className="h-4 w-4" /> Web page (.html)
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => runExport("doc")}>
          <FileText className="h-4 w-4" /> Word document (.doc)
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => runExport("txt")}>
          <FileText className="h-4 w-4" /> Plain text (.txt)
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => runExport("json")}>
          <FileJson className="h-4 w-4" /> Study Lamp JSON (.json)
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => void copyWholeNote()}>
          <Copy className="h-4 w-4" /> Copy whole note
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => void copyMarkdown()}>
          <Copy className="h-4 w-4" /> Copy as Markdown
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Submenu items for the Page Actions "..." dropdown so mobile & keyboard users have the same options. */
export function NoteExportSubMenu(props: NoteExportHandlers) {
  const { runExport, copyWholeNote, copyMarkdown, printNote } = useNoteExportActions(props);

  return (
    <>
      <DropdownMenuItem disabled={props.disabled} onSelect={() => void copyWholeNote()}>
        <Copy className="h-4 w-4" /> Copy whole note
      </DropdownMenuItem>
      <DropdownMenuItem disabled={props.disabled} onSelect={printNote}>
        <Printer className="h-4 w-4" /> Print / Save as PDF
      </DropdownMenuItem>
      <DropdownMenuSub>
        <DropdownMenuSubTrigger disabled={props.disabled}>
          <Download className="h-4 w-4" /> Export note…
        </DropdownMenuSubTrigger>
        <DropdownMenuSubContent className="w-52">
          <DropdownMenuItem onSelect={() => runExport("markdown")}>
            <FileCode2 className="h-4 w-4" /> Markdown (.md)
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => runExport("html")}>
            <FileType2 className="h-4 w-4" /> Web page (.html)
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => runExport("doc")}>
            <FileText className="h-4 w-4" /> Word document (.doc)
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => runExport("txt")}>
            <FileText className="h-4 w-4" /> Plain text (.txt)
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => runExport("json")}>
            <FileJson className="h-4 w-4" /> Study Lamp JSON (.json)
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => void copyWholeNote()}>
            <Copy className="h-4 w-4" /> Copy whole note
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => void copyMarkdown()}>
            <Copy className="h-4 w-4" /> Copy as Markdown
          </DropdownMenuItem>
        </DropdownMenuSubContent>
      </DropdownMenuSub>
    </>
  );
}
