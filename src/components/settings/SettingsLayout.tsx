"use client";

import * as React from "react";
import { useSearchParams } from "next/navigation";
import { Menu, Search, X, type LucideIcon } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export interface SettingsGroup {
  id: string;
  label: string;
  description?: string;
  /** Optional sidebar section label shown above the first item of that section. */
  section?: string;
  icon: LucideIcon;
  /** Extra terms matched by the settings search input. */
  keywords?: string[];
  dividerBefore?: boolean;
  badge?: React.ReactNode;
  render: () => React.ReactNode;
}

/** Card container with hairline dividers between rows, matching a grouped settings pane. */
export function SettingsCard({
  title,
  description,
  actions,
  children,
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement> & {
  title?: string;
  description?: string;
  actions?: React.ReactNode;
}) {
  return (
    <Card className={cn("overflow-hidden rounded-xl", className)} {...props}>
      {(title || description || actions) && (
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border px-4 py-3.5">
          <div className="min-w-0">
            {title && <h3 className="font-display text-sm font-semibold">{title}</h3>}
            {description && <p className="mt-0.5 text-xs text-muted-foreground">{description}</p>}
          </div>
          {actions}
        </div>
      )}
      <CardContent className="divide-y divide-border p-0">{children}</CardContent>
    </Card>
  );
}

/** Single setting row inside a SettingsCard. */
export function SettingsRow({
  label,
  hint,
  icon: Icon,
  children,
  className,
}: {
  label: string;
  hint?: React.ReactNode;
  icon?: LucideIcon;
  children?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-wrap items-center justify-between gap-3 px-4 py-3.5", className)}>
      <div className="flex min-w-0 flex-1 items-start gap-3">
        {Icon && <Icon className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />}
        <div className="min-w-0">
          <p className="text-sm font-medium">{label}</p>
          {hint && <div className="mt-0.5 max-w-xl text-xs text-muted-foreground">{hint}</div>}
        </div>
      </div>
      {children ? <div className="shrink-0">{children}</div> : null}
    </div>
  );
}

function matchesSearch(group: SettingsGroup, normalizedQuery: string): boolean {
  if (!normalizedQuery) return true;
  const haystack = [group.section ?? "", group.label, group.description ?? "", ...(group.keywords ?? [])].join(" ").toLowerCase();
  return haystack.includes(normalizedQuery);
}

/**
 * Two-pane Edge-inspired settings layout:
 * - Big screens (lg+): full left sidebar always visible beside the settings content.
 * - Small screens (< lg): hidden by default; toggled via the menu icon next to the
 *   Settings title to open a floating left sidebar overlay.
 */
export function SettingsLayout({
  navLabel = "Settings sections",
  groups,
  defaultGroupId,
  searchPlaceholder = "Search settings",
  floatingOpen = false,
  onFloatingOpenChange,
}: {
  navLabel?: string;
  groups: SettingsGroup[];
  defaultGroupId?: string;
  searchPlaceholder?: string;
  floatingOpen?: boolean;
  onFloatingOpenChange?: (open: boolean) => void;
}) {
  const searchParams = useSearchParams();
  const fallbackId = defaultGroupId ?? groups[0]?.id ?? "";
  const sectionParam = searchParams.get("section");
  const paramGroupId = sectionParam && groups.some((g) => g.id === sectionParam) ? sectionParam : null;

  const [selectedId, setSelectedId] = React.useState(paramGroupId ?? fallbackId);
  const [lastParam, setLastParam] = React.useState(paramGroupId);
  const [query, setQuery] = React.useState("");

  if (paramGroupId !== lastParam) {
    setLastParam(paramGroupId);
    if (paramGroupId) setSelectedId(paramGroupId);
  }

  React.useEffect(() => {
    if (!floatingOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.defaultPrevented) {
        onFloatingOpenChange?.(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [floatingOpen, onFloatingOpenChange]);

  function selectGroup(id: string) {
    setSelectedId(id);
    setQuery("");
    onFloatingOpenChange?.(false);
    if (typeof window !== "undefined") {
      const url = new URL(window.location.href);
      if (id === fallbackId) url.searchParams.delete("section");
      else url.searchParams.set("section", id);
      window.history.replaceState(null, "", url.pathname + url.search + url.hash);
    }
  }

  const activeGroup = groups.find((g) => g.id === selectedId) ?? groups[0];
  const normalizedQuery = query.trim().toLowerCase();
  const isSearching = normalizedQuery.length > 0;
  const matchingGroups = React.useMemo(
    () => (isSearching ? groups.filter((g) => matchesSearch(g, normalizedQuery)) : []),
    [groups, isSearching, normalizedQuery],
  );

  const renderNavItems = () => {
    let lastSection: string | undefined;
    return (
      <nav aria-label={navLabel} className="flex flex-col gap-0.5">
        {groups.map((group, index) => {
          const Icon = group.icon;
          const active = !isSearching && group.id === activeGroup?.id;
          const showSectionHeader = Boolean(group.section && group.section !== lastSection);
          const showDivider = (showSectionHeader && index > 0) || Boolean(group.dividerBefore);
          lastSection = group.section ?? lastSection;

          return (
            <React.Fragment key={group.id}>
              {showDivider && <div className="my-2 border-t border-border" role="separator" />}
              {showSectionHeader && (
                <p className="px-3 pb-1 pt-0.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                  {group.section}
                </p>
              )}
              <button
                type="button"
                onClick={() => selectGroup(group.id)}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "relative flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm font-medium transition-colors",
                  active
                    ? "bg-secondary text-foreground before:absolute before:left-1 before:top-1/2 before:h-4 before:w-[3px] before:-translate-y-1/2 before:rounded-full before:bg-primary"
                    : "text-muted-foreground hover:bg-secondary/60 hover:text-foreground",
                )}
              >
                <Icon className={cn("h-4 w-4 shrink-0", active && "text-primary")} aria-hidden />
                <span className="min-w-0 flex-1 truncate">{group.label}</span>
                {group.badge}
              </button>
            </React.Fragment>
          );
        })}
      </nav>
    );
  };

  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-[240px_minmax(0,1fr)] lg:gap-8">
      {/* Big screens (lg+): always visible left sidebar */}
      <aside aria-label={navLabel} className="hidden lg:block">
        <div className="sticky top-[calc(var(--page-header-h,0.75rem)-0.25rem)]">{renderNavItems()}</div>
      </aside>

      {/* Small screens (< lg): floating left sidebar triggered by the icon beside the Settings title */}
      {floatingOpen && (
        <div className="!mt-0 lg:hidden">
          <div
            className="fixed inset-0 z-40 bg-black/40 backdrop-blur-[1px]"
            onClick={() => onFloatingOpenChange?.(false)}
            aria-hidden="true"
          />
          <aside
            aria-label={navLabel}
            className="fixed left-3 top-[calc(env(safe-area-inset-top)+0.75rem)] z-50 flex max-h-[calc(100dvh-2rem)] w-64 max-w-[85vw] flex-col rounded-xl border border-border bg-card p-2.5 shadow-2xl"
          >
            <div className="mb-2 flex items-center gap-1.5 border-b border-border px-1 pb-2">
              <button
                type="button"
                onClick={() => onFloatingOpenChange?.(false)}
                aria-label="Close settings menu"
                aria-expanded
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
              >
                <Menu className="h-4 w-4" aria-hidden />
              </button>
              <span className="font-display text-base font-semibold">Settings</span>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto pr-0.5">
              {renderNavItems()}
            </div>
          </aside>
        </div>
      )}

      {/* Right content pane */}
      <div className="min-w-0 space-y-4">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={searchPlaceholder}
            aria-label={searchPlaceholder}
            className="rounded-lg bg-card/70 pl-9 pr-8"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery("")}
              aria-label="Clear settings search"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-muted-foreground hover:text-foreground"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        {isSearching ? (
          matchingGroups.length === 0 ? (
            <div className="rounded-xl border border-dashed border-border bg-card/50 px-6 py-10 text-center">
              <p className="text-sm text-muted-foreground">No settings match &quot;{query.trim()}&quot;.</p>
              <Button variant="outline" size="sm" className="mt-3" onClick={() => setQuery("")}>
                Clear search
              </Button>
            </div>
          ) : (
            <div className="space-y-6">
              {matchingGroups.map((group) => (
                <section key={group.id} className="space-y-3">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <div>
                      <h2 className="font-display text-base font-semibold">{group.label}</h2>
                      {group.description && <p className="text-xs text-muted-foreground">{group.description}</p>}
                    </div>
                    <Button variant="ghost" size="sm" className="text-xs" onClick={() => selectGroup(group.id)}>
                      Open section
                    </Button>
                  </div>
                  {group.render()}
                </section>
              ))}
            </div>
          )
        ) : activeGroup ? (
          <section key={activeGroup.id} className="space-y-3 animate-fade-in">
            <div>
              <h2 className="font-display text-base font-semibold">{activeGroup.label}</h2>
              {activeGroup.description && <p className="mt-0.5 text-sm text-muted-foreground">{activeGroup.description}</p>}
            </div>
            <div className="space-y-4">{activeGroup.render()}</div>
          </section>
        ) : null}
      </div>
    </div>
  );
}
