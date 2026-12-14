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
 * < xl : player, title, actions, tabs (Summary, Playlist, ...), one column.
 * xl+  : the same column plus the playlist on the right.
 */
export function WatchLayout({
  backHref, player, stickyPlayer, title, durationSeconds, percent, completed, metaNote, actions,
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
  const showSidebar = isWide && playlistVisible && !!playlist;
  const current = isWide && activeTab === PLAYLIST_TAB ? tabs[0].value : activeTab;
  const [summaryTab, ...otherTabs] = tabs;
  const allTabs = !isWide && playlist
    ? [summaryTab, { value: PLAYLIST_TAB, label: `Playlist ${playlistLabel}`, content: playlist, className: undefined }, ...otherTabs]
    : tabs;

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
              stickyPlayer && "max-lg:portrait:sticky max-lg:portrait:-top-4 max-lg:portrait:z-20 md:max-lg:portrait:-top-6",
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

            <div data-tour="w-actions">{actions}</div>
          </div>

          <Tabs value={current} onValueChange={onTabChange} className="mt-5">
            <TabsList data-tour="w-tabs" className="flex w-full justify-start">
              {allTabs.map((tab) => (
                <TabsTrigger key={tab.value} value={tab.value} className="shrink-0">{tab.label}</TabsTrigger>
              ))}
            </TabsList>
            {allTabs.map((tab) => (
              <TabsContent key={tab.value} value={tab.value} className={tab.className}>{tab.content}</TabsContent>
            ))}
          </Tabs>
        </div>

        {showSidebar && <div className="min-w-0"><div className="sticky top-0">{playlist}</div></div>}
      </div>
    </div>
  );
}
