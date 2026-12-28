"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PageInfo } from "@/components/shared/PageInfo";
import { cn } from "@/lib/utils";
import { MobileMenuButton } from "./MobileMenuButton";
import { MobileLogo } from "./MobileLogo";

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
   * On phones (sidebar hidden) the title becomes a fixed app bar. Turn off on pages that manage
   * their own scrolling. From md up the title is an ordinary row and scrolls with the page.
   */
  appBar?: boolean;
}

/** The one title row used by every page. */
export function PageHeader({ title, info, guideId, badge, leading, back, actions, className, appBar = true }: PageHeaderProps) {
  const barRef = React.useRef<HTMLDivElement>(null);
  const [scrolled, setScrolled] = React.useState(false);

  // Raise the bar once content is under it, and tell other sticky bars how tall it is.
  React.useEffect(() => {
    const bar = barRef.current;
    const main = bar?.closest("main");
    if (!appBar || !bar || !main) return;
    const onScroll = () => setScrolled(main.scrollTop > 4);
    const publish = () => {
      if (getComputedStyle(bar).position === "sticky") main.style.setProperty("--page-header-h", `${bar.offsetHeight}px`);
      else main.style.removeProperty("--page-header-h");
    };
    onScroll();
    publish();
    const observer = new ResizeObserver(publish);
    observer.observe(bar);
    main.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      observer.disconnect();
      main.removeEventListener("scroll", onScroll);
      main.style.removeProperty("--page-header-h");
    };
  }, [appBar]);

  return (
    // max-md:contents lets the title bar stick for the whole page while the actions scroll away.
    <header className={cn("flex min-h-8 flex-wrap items-center gap-x-3 gap-y-2", appBar && "max-md:contents", className)}>
      <div
        ref={barRef}
        data-scrolled={scrolled || undefined}
        className={cn(
          "flex min-w-0 flex-1 basis-40 items-center gap-1.5",
          appBar && [
            // The negative offsets cancel <main>'s padding, so the bar is flush with the screen edges.
            "max-md:sticky max-md:-top-3 max-md:z-30 max-md:-mx-3 max-md:-mt-3 max-md:mb-3 max-md:h-12 max-md:px-3",
            "max-md:bg-background",
            "max-md:transition-[background-color,box-shadow] max-md:duration-200 motion-reduce:transition-none",
            "max-md:data-scrolled:bg-card",
            "max-md:data-scrolled:shadow-[0_1px_0_hsl(var(--border)),0_4px_12px_-2px_rgb(0_0_0/0.16)] dark:max-md:data-scrolled:shadow-[0_1px_0_hsl(var(--border)),0_6px_16px_-2px_rgb(0_0_0/0.65)]",
            "print:static",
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
        <h1 className="min-w-0 truncate font-display text-lg font-semibold leading-8 max-md:text-xl" title={title}>{title}</h1>
        {info ? <PageInfo title={title} guideId={guideId}>{info}</PageInfo> : null}
        {badge}
        <MobileLogo className="-mr-2 ml-auto" />
      </div>
      {actions ? <div className={cn("flex max-w-full flex-wrap items-center gap-1.5", appBar && "max-md:mb-3 max-md:justify-end")}>{actions}</div> : null}
    </header>
  );
}
