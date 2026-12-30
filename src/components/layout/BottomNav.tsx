"use client";

import * as React from "react";
import { Plus } from "lucide-react";
import { cn } from "@/lib/utils";
import { useCreateSheet } from "./CreateSheet";

/**
 * Phone floating "+" action button rendered inside AppShell so it stays
 * scoped to the active route's CreateSheet context.
 */
export function BottomFab({
  hidden = false,
  fabRef: externalFabRef,
}: {
  hidden?: boolean;
  fabRef?: React.RefCallback<HTMLButtonElement>;
}) {
  const { open, close, openState } = useCreateSheet();
  const openRef = React.useRef(openState);
  React.useEffect(() => {
    openRef.current = openState;
  }, [openState]);

  React.useEffect(() => {
    if (hidden && openState) close();
  }, [hidden, openState, close]);

  React.useEffect(() => {
    return () => {
      if (openRef.current) close();
    };
  }, [close]);

  return (
    <button
      ref={externalFabRef}
      type="button"
      onClick={() => {
        if (openState) close();
        else open();
      }}
      aria-label="Create"
      aria-haspopup="menu"
      aria-expanded={openState}
      aria-controls="create-menu"
      data-tour="bottom-create"
      data-chrome-bar="fab"
      data-chrome-hidden={hidden ? "true" : undefined}
      className="group absolute bottom-[86px] right-[14px] z-[45] flex h-12 w-12 items-center justify-center rounded-[16px] focus-visible:outline-none md:hidden print:hidden"
    >
      <span
        aria-hidden="true"
        className="absolute inset-0 rotate-45 rounded-[16px] bg-fab shadow-[0_8px_18px_hsl(var(--fab)/0.35)] transition-transform duration-150 ease-out group-active:scale-95 group-focus-visible:ring-2 group-focus-visible:ring-ring group-focus-visible:ring-offset-2 group-focus-visible:ring-offset-background motion-reduce:transition-none"
      />
      {openState && (
        <span
          aria-hidden="true"
          className="sl-fab-ripple pointer-events-none absolute inset-0 rounded-full border-2 border-fab/70 bg-fab/20"
        />
      )}
      <Plus
        aria-hidden="true"
        strokeWidth={2.4}
        className={cn(
          "relative z-10 h-[26px] w-[26px] text-fab-foreground transition-transform motion-reduce:transition-none",
          openState
            ? "rotate-[135deg] duration-[320ms] ease-[cubic-bezier(0.34,1.56,0.64,1)]"
            : "rotate-0 duration-200 ease-out",
        )}
      />
    </button>
  );
}
