"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowLeft, PanelRightClose, PanelRightOpen } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import { cn, formatDuration } from "@/lib/utils";

const PLAYLIST_TAB = "playlist";

/**
 * Shared layout of both watch pages.
 * < xl : player, title, previous/next, tabs (Playlist, Summary, ..., Actions).
 * xl+  : the same column plus the playlist on the right.
 */
export function WatchLayout({
  backHref, player, stickyPlayer, title, durationSeconds, percent, completed, metaNote, navigation, actions,
  activeTab, onTabChange, tabs, playlist, playlistLabel, playlistVisible, onTogglePlaylist,
}: {
  backHref: string;
  player: React.ReactNode;
  /** Keep the player on screen while scrolling (portrait phones and tablets). */
  stickyPlayer: boolean;
  title: React.ReactNode;
  durationSeconds?: number | null;
  percent: number;
  completed: boolean;
  metaNote?: string;
  navigation: React.ReactNode;
  actions: React.ReactNode;
  activeTab: string;
  onTabChange: (value: string) => void;
  tabs: Array<{ value: string; label: string; content: React.ReactNode; className?: string }>;
  playlist: React.ReactNode | null;
  /** Position text for the tab, e.g. "3/24". */
  playlistLabel: string;
  playlistVisible: boolean;
  onTogglePlaylist: () => void;
}) {
  const isWide = useMediaQuery("(min-width: 1280px)");
  const tabListRef = React.useRef<HTMLDivElement>(null);
  const [tabFades, setTabFades] = React.useState({ left: false, right: false });
  const showSidebar = isWide && playlistVisible && !!playlist;
  const current = isWide && activeTab === PLAYLIST_TAB ? tabs[0].value : activeTab;
  const actionTab = {
    value: "actions",
    label: "Actions",
    content: actions,
    className: undefined,
  };
  const allTabs = !isWide && playlist
    ? [{ value: PLAYLIST_TAB, label: `Playlist ${playlistLabel}`, content: playlist, className: undefined }, ...tabs, actionTab]
    : [...tabs, actionTab];
  const tabLabels = allTabs.map((tab) => tab.label).join("\u001f");

  const updateTabFades = React.useCallback(() => {
    const element = tabListRef.current;
    if (!element) return;
    const next = {
      left: element.scrollLeft > 0,
      right: element.scrollLeft + element.clientWidth < element.scrollWidth - 1,
    };
    setTabFades((previous) => previous.left === next.left && previous.right === next.right ? previous : next);
  }, []);

  React.useEffect(() => {
    const element = tabListRef.current;
    if (!element) return;
    const observer = new ResizeObserver(updateTabFades);
    observer.observe(element);
    Array.from(element.children).forEach((child) => observer.observe(child));
    return () => observer.disconnect();
  }, [tabLabels, updateTabFades]);

  React.useEffect(() => {
    const element = tabListRef.current;
    const activeTab = element?.querySelector<HTMLElement>('[data-state="active"]');
    if (!element || !activeTab) return;
    const listBounds = element.getBoundingClientRect();
    const tabBounds = activeTab.getBoundingClientRect();
    if (tabBounds.left < listBounds.left) {
      element.scrollLeft -= listBounds.left - tabBounds.left;
    } else if (tabBounds.right > listBounds.right) {
      element.scrollLeft += tabBounds.right - listBounds.right;
    }
  }, [current, tabLabels]);

  return (
    <div className="mx-auto max-w-7xl">
      <div className="mb-3 flex items-center justify-between gap-3">
        <Button asChild variant="ghost" size="sm" className="-ml-2">
          <Link href={backHref}><ArrowLeft /> Back to playlist</Link>
        </Button>
        {isWide && playlist && (
          <Button variant="ghost" size="sm" onClick={onTogglePlaylist} aria-pressed={playlistVisible}>
            {playlistVisible ? <PanelRightClose /> : <PanelRightOpen />}
            {playlistVisible ? "Hide playlist" : "Show playlist"}
          </Button>
        )}
      </div>

      <div className={cn("grid grid-cols-1 gap-6", showSidebar && "xl:grid-cols-[minmax(0,1fr)_360px]")}>
        <div className={cn("min-w-0", !showSidebar && "md:mx-auto md:w-full md:max-w-5xl")}>
          <div
            data-tour="w-player"
            className={cn(
              // Cancel <main>'s p-4 so the video touches both screen edges on phones.
              "-mx-4 bg-background md:mx-0",
              stickyPlayer && "max-lg:portrait:sticky max-lg:portrait:top-[calc(var(--app-header-offset)-0.75rem)] max-lg:portrait:z-20",
            )}
          >
            {player}
          </div>

          <div className="mt-3 space-y-3">
            <div>
              {title}
              <p className="mt-1 flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
                <span>{formatDuration(durationSeconds ?? undefined)}</span>
                <span>· {completed ? "Watched" : `${percent}% watched`}</span>
                {metaNote && <span>· {metaNote}</span>}
              </p>
              {!completed && percent > 0 && <Progress value={percent} className="mt-2 h-1" />}
            </div>
            <div data-tour="w-navigation">{navigation}</div>
          </div>

          <Tabs value={current} onValueChange={onTabChange} className="mt-5">
            <div className="relative min-w-0">
              <TabsList
                ref={tabListRef}
                data-tour="w-tabs"
                className="watch-tabs-scroll flex w-full items-center justify-start"
                onScroll={updateTabFades}
              >
                {allTabs.map((tab) => (
                  <TabsTrigger
                    key={tab.value}
                    value={tab.value}
                    data-tour={tab.value === "actions" ? "w-actions" : undefined}
                    className="h-full shrink-0 items-center justify-center py-0 focus-visible:ring-0 focus-visible:ring-offset-0"
                  >
                    {tab.label}
                  </TabsTrigger>
                ))}
              </TabsList>
              {tabFades.left && <span aria-hidden className="pointer-events-none absolute inset-y-1 left-0 z-10 w-6 bg-gradient-to-r from-secondary to-transparent" />}
              {tabFades.right && <span aria-hidden className="pointer-events-none absolute inset-y-1 right-0 z-10 w-6 bg-gradient-to-l from-secondary to-transparent" />}
            </div>
            {allTabs.map((tab) => (
              <TabsContent key={tab.value} value={tab.value} className={tab.className}>
                {tab.content}
              </TabsContent>
            ))}
          </Tabs>
        </div>

        {showSidebar && <div className="min-w-0"><div className="sticky top-[var(--app-header-offset)]">{playlist}</div></div>}
      </div>
    </div>
  );
}