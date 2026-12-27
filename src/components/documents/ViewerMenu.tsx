"use client";

import * as React from "react";
import { BookOpenText, ChevronDown, PanelsTopLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { ViewerKind } from "@/lib/documentViewer";

const COPY: Record<ViewerKind, { name: string; detail: string }> = {
  "reader": { name: "Study Lamp view", detail: "No sign-in, works offline, saves your place" },
  "drive-preview": { name: "Drive view", detail: "Google's viewer, needs its own sign-in" },
  "google-preview": { name: "Google view", detail: "Latest version, needs its own sign-in" },
};

export interface ViewerChoiceProps {
  options: ViewerKind[];
  active: ViewerKind;
  /** True when `active` comes from the saved default (Settings -> General), false for "this document only". */
  isDefault: boolean;
  /** Plural type name, e.g. "PDFs". */
  typeLabel: string;
  onJustThisDocument: (kind: ViewerKind) => void;
  onUseForAll: (kind: ViewerKind) => void;
}

/** The view choices, for use inside any dropdown menu. */
export function ViewerChoiceItems({ options, active, isDefault, typeLabel, onJustThisDocument, onUseForAll, className = "" }: ViewerChoiceProps & { className?: string }) {
  if (options.length === 0) return null;
  return (
    <div className={className}>
      <DropdownMenuLabel>View</DropdownMenuLabel>
      {options.map((kind) => (
        <DropdownMenuItem key={kind} className="items-start gap-2" onSelect={() => onJustThisDocument(kind)}>
          <span className={`mt-1 h-3 w-3 shrink-0 rounded-full border ${active === kind ? "border-4 border-primary" : "border-muted-foreground"}`} aria-hidden />
          <span>
            <span className="block">{COPY[kind].name}{active === kind && <span className="sr-only"> (selected)</span>}</span>
            <span className="block text-xs text-muted-foreground">{COPY[kind].detail}</span>
          </span>
        </DropdownMenuItem>
      ))}
      {!isDefault && <DropdownMenuItem onSelect={() => onUseForAll(active)}>Always use this for {typeLabel}</DropdownMenuItem>}
      <DropdownMenuSeparator />
    </div>
  );
}

/** Large screens: a labelled button that says which view is showing. Phones use the choices in the \u22ef menu. */
export function ViewerMenu(props: ViewerChoiceProps) {
  if (props.options.length === 0) return null;
  const Icon = props.active === "reader" ? BookOpenText : PanelsTopLeft;
  return (
    <div className="hidden lg:block">
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button type="button" variant="outline" size="sm" className="gap-1.5">
            <Icon />{COPY[props.active].name}<ChevronDown className="h-3.5 w-3.5 opacity-60" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-72">
          <ViewerChoiceItems {...props} />
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
