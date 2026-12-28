import { cn } from "@/lib/utils";

/**
 * The Study Lamp logo mark. Use this wherever the brand appears in the UI.
 * App icons use the same glyph: src/app/icon.svg and public/icons/source-*.svg.
 */
export function BrandMark({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className={cn("size-6 shrink-0", className)}
      aria-hidden="true"
    >
      <use href="/icon.svg#study-lamp-mark" />
    </svg>
  );
}
