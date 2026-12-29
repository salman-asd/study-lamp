"use client";

import * as React from "react";
import Link from "next/link";
import { createPortal } from "react-dom";
import { ArrowLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PageInfo } from "@/components/shared/PageInfo";
import { cn } from "@/lib/utils";
import { MobileMenuButton } from "./MobileMenuButton";
import { useAppChrome } from "./AppChromeContext";

const WIDTHS = { narrow: "max-w-xl", form: "max-w-3xl", content: "max-w-6xl", full: "max-w-[87.5rem]" } as const;

/** Centered body wrapper that keeps page content aligned across routes. */
export function Page({
  width = "content", className, children, ...props
}: React.HTMLAttributes<HTMLDivElement> & { width?: keyof typeof WIDTHS }) {
  return (
    <div className={cn("page-enter mx-auto w-full min-w-0 space-y-3", WIDTHS[width], className)} {...props}>
      {children}
    </div>
  );
}

interface PageHeaderProps {
  title: string;
  /** Shown in the info popover next to the title, so it costs no vertical space. */
  info?: React.ReactNode;
  guideId?: string;
  /** Small inline extras beside the title: offline badge, tour chip, type badge. */
  badge?: React.ReactNode;
  /** Optional control placed immediately before the title (after the mobile menu button). */
  leading?: React.ReactNode;
  back?: { href: string; label: string };
  actions?: React.ReactNode;
  className?: string;
  /**
   * On phones (sidebar hidden) the title becomes an app bar above the scroll area. Turn off on pages that manage
   * their own scrolling. From md up the title is an ordinary row and scrolls with the page.
   */
  appBar?: boolean;
}

const PHONE_QUERY = "screen and (max-width: 767.98px)";

function subscribePhone(onChange: () => void): () => void {
  const query = window.matchMedia(PHONE_QUERY);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

/** The one title row used by every page. */
export function PageHeader({ title, info, guideId, badge, leading, back, actions, className, appBar = true }: PageHeaderProps) {
  const [scrolled, setScrolled] = React.useState(false);

  const { headerSlot } = useAppChrome();
  const isPhone = React.useSyncExternalStore(subscribePhone, () => window.matchMedia(PHONE_QUERY).matches, () => false);
  // Outside <main> on phones, so the scrollbar starts below the title bar.
  const target = appBar && isPhone ? headerSlot : null;

  // Raise the bar once content is under it.
  React.useEffect(() => {
    const main = target?.parentElement?.querySelector("main");
    if (!main) return;
    const onScroll = () => setScrolled(main.scrollTop > 4);
    onScroll();
    main.addEventListener("scroll", onScroll, { passive: true });
    return () => main.removeEventListener("scroll", onScroll);
  }, [target]);

  const titleRow = (
    <div
      data-scrolled={scrolled || undefined}
      className={cn(
        "flex min-w-0 items-center gap-1.5",
        target
          ? [
              "h-12 border-b border-transparent bg-background px-3",
              "transition-[background-color,box-shadow] duration-200 motion-reduce:transition-none",
              "data-scrolled:border-border data-scrolled:bg-card data-scrolled:shadow-md",
            ]
          : [
              "flex-1 basis-40",
              // Before the bar moves out of <main> (first paint), keep it pinned in place.
              appBar && "max-md:sticky max-md:top-[calc(var(--app-header-offset)-0.75rem)] max-md:z-30 max-md:-mx-3 max-md:-mt-3 max-md:mb-3 max-md:h-12 max-md:bg-background max-md:px-3 print:static",
            ],
      )}
    >
      <MobileMenuButton className="-ml-2" />
      {leading}
      {back && (
        <Button asChild variant="ghost" size="icon">
          <Link href={back.href} aria-label={back.label} title={back.label}><ArrowLeft /></Link>
        </Button>
      )}
      <h1 className="min-w-0 truncate font-display text-lg font-semibold leading-8" title={title}>{title}</h1>
      {info ? <PageInfo title={title} guideId={guideId}>{info}</PageInfo> : null}
      {badge}
    </div>
  );

  const bar = target ? createPortal(titleRow, target) : titleRow;
  // Nothing left to lay out in the page: don't leave an empty header behind.
  if (target && !actions) return bar;

  return (
    // max-md:contents lets the title bar stick for the whole page while the actions scroll away.
    <header className={cn("flex min-h-8 flex-wrap items-center gap-x-3 gap-y-2", appBar && "max-md:contents", className)}>
      {bar}
      {actions ? <div className={cn("flex max-w-full flex-wrap items-center gap-1.5", appBar && "max-md:mb-3 max-md:justify-end")}>{actions}</div> : null}
    </header>
  );
}
