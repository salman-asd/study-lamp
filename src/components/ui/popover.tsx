"use client";

import * as React from "react";
import * as PopoverPrimitive from "@radix-ui/react-popover";
import { cn } from "@/lib/utils";

const Popover = PopoverPrimitive.Root;
const PopoverTrigger = PopoverPrimitive.Trigger;
const PopoverAnchor = PopoverPrimitive.Anchor;
const PopoverArrow = PopoverPrimitive.Arrow;
const PopoverTitle = PopoverPrimitive.Title;
const PopoverDescription = PopoverPrimitive.Description;

const PopoverContent = React.forwardRef<
  React.ElementRef<typeof PopoverPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof PopoverPrimitive.Content>
>(({ className, align = "start", sideOffset = 8, collisionPadding = 8, onPointerDownOutside, onFocusOutside, ...props }, ref) => (
  <PopoverPrimitive.Portal>
    <PopoverPrimitive.Content
      ref={ref}
      align={align}
      sideOffset={sideOffset}
      collisionPadding={collisionPadding}
      onPointerDownOutside={(event) => {
        const target = event.target;
        if (target instanceof Element && target.closest("[data-nested-popover-content]")) {
          event.preventDefault();
        }
        onPointerDownOutside?.(event);
      }}
      onFocusOutside={(event) => {
        const target = event.target;
        if (
          target === document.body
          || target === document.documentElement
          || (target instanceof Element && target.closest("[data-nested-popover-content]"))
        ) {
          event.preventDefault();
        }
        onFocusOutside?.(event);
      }}
      className={cn(
        // Fit the screen: never wider or taller than the visible area; scroll inside when needed.
        "z-50 w-80 max-w-[calc(100vw-1rem)] max-h-[var(--radix-popover-content-available-height,80vh)] overflow-y-auto overscroll-contain rounded-lg border border-border bg-popover p-4 text-popover-foreground shadow-md outline-none",
        className,
      )}
      {...props}
    />
  </PopoverPrimitive.Portal>
));
PopoverContent.displayName = PopoverPrimitive.Content.displayName;

export { Popover, PopoverTrigger, PopoverContent, PopoverAnchor, PopoverArrow, PopoverTitle, PopoverDescription };
