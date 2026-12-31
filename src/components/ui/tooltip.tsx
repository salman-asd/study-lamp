"use client";
import * as React from "react";
import * as TooltipPrimitive from "@radix-ui/react-tooltip";
import { cn } from "@/lib/utils";

const TooltipProvider = TooltipPrimitive.Provider;
const Tooltip = TooltipPrimitive.Root;

/**
 * Radix opens a tooltip whenever its trigger receives focus, including when a menu or
 * dialog returns focus to the button after closing. Ignore focus that did not come from
 * keyboard navigation so tooltips do not stick on small screens after a tap.
 */
const TooltipTrigger = React.forwardRef<
  React.ElementRef<typeof TooltipPrimitive.Trigger>,
  React.ComponentPropsWithoutRef<typeof TooltipPrimitive.Trigger>
>(({ onFocus, ...props }, ref) => (
  <TooltipPrimitive.Trigger
    ref={ref}
    {...props}
    onFocus={(event) => {
      onFocus?.(event);
      if (!event.currentTarget.matches(":focus-visible")) event.preventDefault();
    }}
  />
));
TooltipTrigger.displayName = TooltipPrimitive.Trigger.displayName;

const TooltipContent = React.forwardRef<
  React.ElementRef<typeof TooltipPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof TooltipPrimitive.Content> & { touch?: boolean }
>(({ className, sideOffset = 8, collisionPadding = 8, touch = false, ...props }, ref) => (
  <TooltipPrimitive.Portal>
    <TooltipPrimitive.Content
      ref={ref}
      sideOffset={sideOffset}
      collisionPadding={collisionPadding}
      className={cn(
        "z-50 max-w-xs break-words whitespace-normal overflow-hidden rounded-lg border border-border bg-popover px-3 py-2 text-xs leading-relaxed text-popover-foreground shadow-md animate-fade-in",
        !touch && "[@media(hover:none)]:hidden",
        className,
      )}
      {...props}
    />
  </TooltipPrimitive.Portal>
));
TooltipContent.displayName = TooltipPrimitive.Content.displayName;

/** Consistent theme-aware tooltip matching the PageInfo popover card style. */
function AppTooltip({
  label,
  side = "top",
  align = "center",
  sideOffset = 8,
  disabled = false,
  touch = false,
  children,
}: {
  label?: string | null;
  side?: "top" | "right" | "bottom" | "left";
  align?: "start" | "center" | "end";
  sideOffset?: number;
  disabled?: boolean;
  /** Keep the tooltip on touch-only devices for real information (truncated text, disabled reasons). */
  touch?: boolean;
  children: React.ReactElement;
}) {
  const [open, setOpen] = React.useState(false);

  React.useEffect(() => {
    if (!disabled) return;
    const id = window.setTimeout(() => setOpen(false), 0);
    return () => window.clearTimeout(id);
  }, [disabled]);

  if (!label) return children;
  return (
    <Tooltip
      open={disabled ? false : open}
      onOpenChange={(next) => {
        if (!disabled) setOpen(next);
      }}
    >
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent side={side} align={align} sideOffset={sideOffset} touch={touch}>
        {label}
      </TooltipContent>
    </Tooltip>
  );
}

export { Tooltip, TooltipTrigger, TooltipContent, TooltipProvider, AppTooltip };
