import { LampDesk } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * The Study Lamp logo mark. Use this wherever the brand appears in the UI.
 * App icons use the same glyph: src/app/icon.svg and public/icons/source-*.svg.
 */
export function BrandMark({ className }: { className?: string }) {
  return <LampDesk className={cn("size-6 shrink-0 text-accent", className)} aria-hidden="true" />;
}
