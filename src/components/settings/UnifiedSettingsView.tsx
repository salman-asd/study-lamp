"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTheme } from "next-themes";
import { toast } from "sonner";
import { AppShell } from "@/components/layout/AppShell";
import { Page, PageHeader } from "@/components/layout/PageHeader";
import { RequireAuth } from "@/components/auth/RequireAuth";
import { useAuth } from "@/components/auth/AuthProvider";
import { useAiLanguageContext } from "@/components/ai/AiLanguageProvider";
import { useGeneralPrefs } from "@/components/settings/GeneralPrefsProvider";
import { useTour } from "@/components/tour/TourProvider";
import { useShortcuts } from "@/components/shortcuts/ShortcutsProvider";
import { usePwaInstall } from "@/hooks/usePwaInstall";
import { useNoteToolbarLayout } from "@/hooks/useNoteToolbarLayout";
import { OfflineCenterCard } from "@/components/settings/OfflineCenterCard";
import { AiConnectionDialog } from "@/components/settings/AiConnectionDialog";
import { SettingsCard, SettingsLayout, SettingsRow, type SettingsGroup } from "@/components/settings/SettingsLayout";
import { SortableList } from "@/components/dnd/SortableList";
import { GuideCard, GuideList, GuideSection } from "@/components/shared/GuideCard";
import { TourChip } from "@/components/tour/TourChip";
import { OfflineGuard } from "@/components/pwa/OfflineGuard";
import { Switch } from "@/components/ui/switch";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useConfirm } from "@/components/ui/confirm-provider";
import {
  deleteAiConnection, listAiConnections, reorderAiConnections, testAiConnection, updateAiConnection,
} from "@/lib/aiConnectionsClient";
import { getAiPreferences, getAiQuota, updateAiPreferences, type AiPreferences, type AiQuotaSummary } from "@/lib/aiPreferencesClient";
import { VIEWER_COPY, VIEWER_LABELS, type ViewerPrefKey } from "@/lib/documentViewer";
import type { GeneralPrefs } from "@/lib/generalPrefs";
import { NOTE_BG_DEFAULT, NOTE_PALETTES, isNoteBg } from "@/lib/notes/noteThemes";
import { TOOLBAR_POSITION_OPTIONS, type NoteToolbarPosition } from "@/lib/notes/toolbarPosition";
import type { AiConnectionSummary } from "@/types";
import {
  BookOpen,
  BookOpenCheck,
  CalendarRange,
  Check,
  Gauge,
  GripVertical,
  HardDrive,
  HelpCircle,
  Keyboard,
  Loader2,
  Menu,
  NotebookPen,
  Palette,
  PanelLeftOpen,
  Pencil,
  Plus,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Trash2,
} from "lucide-react";

const PROVIDER_LABELS: Record<string, string> = {
  gemini: "Gemini",
  openai: "OpenAI",
  anthropic: "Anthropic",
  openrouter: "OpenRouter",
  groq: "Groq",
};

const STATUS_HELP = {
  active: "Working. Used in list order.",
  invalid: "The provider rejected this key, so it's skipped. Edit the key or press Test to bring it back.",
  cooldown: "Hit a rate limit. Skipped for about a minute, then tried again automatically.",
} as const;

function StatusBadge({ status }: { status: AiConnectionSummary["status"] }) {
  const badge =
    status === "active" ? <Badge variant="success">Active</Badge>
    : status === "invalid" ? <Badge variant="destructive">Invalid key</Badge>
    : <Badge variant="outline">Cooldown</Badge>;
  const help = STATUS_HELP[status === "active" || status === "invalid" ? status : "cooldown"];
  return (
    <Tooltip>
      <TooltipTrigger asChild><span className="cursor-help">{badge}</span></TooltipTrigger>
      <TooltipContent className="max-w-xs" touch>{help}</TooltipContent>
    </Tooltip>
  );
}

function PrefSelect<K extends keyof GeneralPrefs>({
  prefKey, label, options, valueOf, parse, width = "w-44",
}: {
  prefKey: K;
  label: string;
  options: Array<{ value: string; label: string }>;
  valueOf: (value: GeneralPrefs[K]) => string;
  parse: (value: string) => GeneralPrefs[K];
  width?: string;
}) {
  const { prefs, setPref } = useGeneralPrefs();
  return (
    <Select value={valueOf(prefs[prefKey])} onValueChange={(value) => void setPref(prefKey, parse(value))}>
      <SelectTrigger className={width} aria-label={label}><SelectValue /></SelectTrigger>
      <SelectContent>
        {options.map((option) => <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>)}
      </SelectContent>
    </Select>
  );
}

function ToolbarPositionRow() {
  const { preference, setPreference } = useNoteToolbarLayout();
  return (
    <SettingsRow
      label="Toolbar position"
      hint="Where the text selection toolbar appears. Auto docks it above the keyboard on phones and tablets, and floats it on desktop. Kept in this browser."
    >
      <Select
        value={preference}
        onValueChange={(value) => {
          if (value === "auto" || value === "top" || value === "bottom" || value === "floating") {
            setPreference(value as NoteToolbarPosition);
          }
        }}
      >
        <SelectTrigger className="w-36" aria-label="Toolbar position"><SelectValue /></SelectTrigger>
        <SelectContent>
          {TOOLBAR_POSITION_OPTIONS.map((option) => (
            <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>
          ))}
        </SelectContent>
      </Select>
    </SettingsRow>
  );
}

function ViewerRow({ prefKey, title, previewKind, previewLabel }: {
  prefKey: ViewerPrefKey; title: string; previewKind: "drive-preview" | "google-preview"; previewLabel: string;
}) {
  const { prefs, setPref } = useGeneralPrefs();
  const value: string = prefs[prefKey];
  return (
    <div className="space-y-2.5 px-4 py-3.5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm font-medium">{title}</p>
        <Select value={value} onValueChange={(next) => void setPref(prefKey, next as GeneralPrefs[ViewerPrefKey])}>
          <SelectTrigger className="w-48" aria-label={`Default viewer for ${title}`}><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="reader">{VIEWER_LABELS.reader} (default)</SelectItem>
            <SelectItem value={previewKind}>{previewLabel}</SelectItem>
          </SelectContent>
        </Select>
      </div>
      <div className="grid gap-2 rounded-lg bg-muted/40 p-2.5 text-xs text-muted-foreground sm:grid-cols-2">
        <div>
          <p className="font-medium text-foreground">{VIEWER_LABELS.reader}</p>
          <p>+ {VIEWER_COPY.reader.pros}</p>
          <p>− {VIEWER_COPY.reader.cons}</p>
        </div>
        <div>
          <p className="font-medium text-foreground">{previewLabel}</p>
          <p>+ {VIEWER_COPY.preview.pros}</p>
          <p>− {VIEWER_COPY.preview.cons}</p>
        </div>
      </div>
    </div>
  );
}

export function UnifiedSettingsView({ defaultGroupId = "appearance" }: { defaultGroupId?: string }) {
  return (
    <RequireAuth>
      <AppShell>
        <React.Suspense
          fallback={
            <Page width="content">
              <Skeleton className="h-9 w-48" />
              <Skeleton className="h-64 w-full rounded-xl" />
            </Page>
          }
        >
          <UnifiedSettingsContent defaultGroupId={defaultGroupId} />
        </React.Suspense>
      </AppShell>
    </RequireAuth>
  );
}

function UnifiedSettingsContent({ defaultGroupId }: { defaultGroupId: string }) {
  const router = useRouter();
  const confirm = useConfirm();
  const { user, profile, logout } = useAuth();
  const { theme, setTheme } = useTheme();
  const { prefs, saveState, setPrefs } = useGeneralPrefs();
  const { defaultLanguage, setDefaultLanguage } = useAiLanguageContext();
  const { startTour, resetAll } = useTour();
  const { enabled: shortcutsEnabled, setEnabled: setShortcutsEnabled, openHelp } = useShortcuts();
  const pwa = usePwaInstall();

  const mounted = React.useSyncExternalStore(
    () => () => undefined,
    () => true,
    () => false,
  );
  const [languageSaving, setLanguageSaving] = React.useState(false);

  const [connections, setConnections] = React.useState<AiConnectionSummary[]>([]);
  const [aiLoading, setAiLoading] = React.useState(true);
  const [testingId, setTestingId] = React.useState<string | null>(null);
  const [deletingId, setDeletingId] = React.useState<string | null>(null);
  const [dialogOpen, setDialogOpen] = React.useState(false);
  const [editingConnection, setEditingConnection] = React.useState<AiConnectionSummary | null>(null);
  const [aiPreferences, setAiPreferences] = React.useState<AiPreferences>({ speechToTextEnabled: true, generatingLanguage: "en" });
  const [aiQuota, setAiQuota] = React.useState<AiQuotaSummary | null>(null);
  const [savingPreference, setSavingPreference] = React.useState(false);
  const [mobileNavOpen, setMobileNavOpen] = React.useState(false);

  React.useEffect(() => {
    if (!user) return;
    let active = true;
    void (async () => {
      try {
        const idToken = await user.getIdToken();
        const [nextConnections, nextPreferences, nextQuota] = await Promise.all([
          listAiConnections(idToken),
          getAiPreferences(idToken),
          getAiQuota(idToken, user.uid),
        ]);
        if (!active) return;
        setConnections(nextConnections);
        setAiPreferences(nextPreferences);
        setAiQuota(nextQuota);
      } catch (error: unknown) {
        if (active) {
          toast.error(error instanceof Error ? error.message : "Failed to load your AI connections.");
        }
      } finally {
        if (active) setAiLoading(false);
      }
    })();
    return () => { active = false; };
  }, [user]);

  const changeLanguage = React.useCallback(async (language: "en" | "bn") => {
    if (!user || language === defaultLanguage) return;
    const previous = defaultLanguage;
    const previousPrefs = aiPreferences;
    setDefaultLanguage(language);
    setAiPreferences({ ...previousPrefs, generatingLanguage: language });
    setLanguageSaving(true);
    try {
      const saved = await updateAiPreferences(await user.getIdToken(), { generatingLanguage: language });
      setDefaultLanguage(saved.generatingLanguage);
      setAiPreferences(saved);
    } catch (error) {
      setDefaultLanguage(previous);
      setAiPreferences(previousPrefs);
      toast.error(error instanceof Error ? error.message : "Couldn't save the language.");
    } finally {
      setLanguageSaving(false);
    }
  }, [user, defaultLanguage, aiPreferences, setDefaultLanguage]);

  const handleSpeechToTextChange = React.useCallback(async (enabled: boolean) => {
    if (!user) return;
    const previous = aiPreferences;
    setAiPreferences({ ...previous, speechToTextEnabled: enabled });
    setSavingPreference(true);
    try {
      const idToken = await user.getIdToken();
      setAiPreferences(await updateAiPreferences(idToken, { speechToTextEnabled: enabled }));
    } catch (error: unknown) {
      setAiPreferences(previous);
      toast.error(error instanceof Error ? error.message : "Unable to update AI preferences.");
    } finally {
      setSavingPreference(false);
    }
  }, [user, aiPreferences]);

  const openCreate = React.useCallback(() => {
    setEditingConnection(null);
    setDialogOpen(true);
  }, []);

  const openEdit = React.useCallback((connection: AiConnectionSummary) => {
    setEditingConnection(connection);
    setDialogOpen(true);
  }, []);

  function handleSaved(saved: AiConnectionSummary) {
    setConnections((prev) => {
      const exists = prev.some((c) => c.id === saved.id);
      return exists ? prev.map((c) => (c.id === saved.id ? saved : c)) : [...prev, saved];
    });
  }

  const handleToggleActive = React.useCallback(async (connection: AiConnectionSummary) => {
    if (!user) return;
    const nextActive = !connection.isActive;
    setConnections((prev) => prev.map((c) => (c.id === connection.id ? { ...c, isActive: nextActive } : c)));
    try {
      const idToken = await user.getIdToken();
      await updateAiConnection(idToken, connection.id, { isActive: nextActive });
    } catch (error: unknown) {
      setConnections((prev) => prev.map((c) => (c.id === connection.id ? connection : c)));
      toast.error(error instanceof Error ? error.message : "Failed to update connection.");
    }
  }, [user]);

  const handleTest = React.useCallback(async (connection: AiConnectionSummary) => {
    if (!user) return;
    setTestingId(connection.id);
    try {
      const idToken = await user.getIdToken();
      const result = await testAiConnection(idToken, connection.id);
      if (result.success) {
        toast.success(result.message || "Connection verified.");
        setConnections((prev) => prev.map((c) => (c.id === connection.id ? { ...c, status: "active" } : c)));
      } else {
        toast.error(result.message || "This connection isn't working.");
        if (result.message.endsWith("rejected this API key.")) {
          setConnections((prev) => prev.map((c) => (c.id === connection.id ? { ...c, status: "invalid" } : c)));
        }
      }
    } catch (error: unknown) {
      toast.error(error instanceof Error ? error.message : "Failed to test connection.");
    } finally {
      setTestingId(null);
    }
  }, [user]);

  const handleDelete = React.useCallback(async (connection: AiConnectionSummary) => {
    if (!user) return;
    if (!(await confirm({
      title: "Delete AI connection?",
      description: `Delete "${connection.label}"? This can't be undone.`,
      confirmLabel: "Delete",
      tone: "danger",
    }))) return;
    setDeletingId(connection.id);
    try {
      const idToken = await user.getIdToken();
      await deleteAiConnection(idToken, connection.id);
      setConnections((prev) => prev.filter((c) => c.id !== connection.id));
      toast.success("Connection deleted");
    } catch (error: unknown) {
      toast.error(error instanceof Error ? error.message : "Failed to delete connection.");
    } finally {
      setDeletingId(null);
    }
  }, [user, confirm]);

  const handleReorder = React.useCallback(async (newOrder: AiConnectionSummary[]) => {
    if (!user) return;
    const previous = connections;
    setConnections(newOrder);
    try {
      const idToken = await user.getIdToken();
      await reorderAiConnections(idToken, newOrder.map((c) => c.id));
    } catch (error: unknown) {
      setConnections(previous);
      toast.error(error instanceof Error ? error.message : "Failed to save the new order.");
    }
  }, [user, connections]);

  const status = saveState === "saving" || languageSaving || savingPreference
    ? <span className="inline-flex items-center gap-1 text-xs text-muted-foreground" role="status"><Loader2 className="h-3 w-3 animate-spin" />Saving…</span>
    : saveState === "saved"
      ? <span className="inline-flex items-center gap-1 text-xs text-muted-foreground" role="status"><Check className="h-3 w-3" />Saved</span>
      : null;

  const groups: SettingsGroup[] = React.useMemo(
    () => [
      {
        id: "appearance",
        section: "General",
        label: "Appearance & Language",
        description: "Theme and default language for AI-generated content.",
        icon: Palette,
        keywords: ["theme", "dark", "light", "system", "language", "english", "bengali", "bangla"],
        render: () => (
          <>
            <SettingsCard title="Appearance" description="Light, dark, or follow your device.">
              <SettingsRow label="Theme">
                {mounted ? (
                  <Select value={theme ?? "system"} onValueChange={setTheme}>
                    <SelectTrigger className="w-40" aria-label="Theme"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="system">System</SelectItem>
                      <SelectItem value="light">Light</SelectItem>
                      <SelectItem value="dark">Dark</SelectItem>
                    </SelectContent>
                  </Select>
                ) : <div className="h-10 w-40" />}
              </SettingsRow>
            </SettingsCard>

            <SettingsCard
              title="Language"
              description="Default language for everything the AI generates. You can change it for one generation next to each Generate button."
            >
              <SettingsRow label="Default AI language">
                <Select
                  value={defaultLanguage}
                  onValueChange={(value) => { if (value === "en" || value === "bn") void changeLanguage(value); }}
                  disabled={languageSaving}
                >
                  <SelectTrigger className="w-24" aria-label="Default AI language"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="en">EN</SelectItem>
                    <SelectItem value="bn">BN</SelectItem>
                  </SelectContent>
                </Select>
              </SettingsRow>
            </SettingsCard>
          </>
        ),
      },
      {
        id: "notes",
        section: "General",
        label: "Notes",
        description: "Storage, editor appearance, typography, and selection toolbar.",
        icon: NotebookPen,
        keywords: ["notes", "large pages", "drive", "firebase", "background", "paper", "width", "font", "serif", "sans", "toolbar", "reset"],
        render: () => (
          <SettingsCard
            title="Note editor"
            description="Where large Note pages are saved and how pages look while you write. Text is encrypted in your browser either way."
          >
            <SettingsRow
              label="Large pages"
              hint="Ask each time, always use Google Drive, or keep it in Firebase while it fits under the size limit."
            >
              <PrefSelect
                prefKey="notesLargeBodies"
                label="Large Note pages"
                valueOf={(v) => v}
                parse={(v) => (v === "drive" || v === "keep" ? v : "ask")}
                options={[
                  { value: "ask", label: "Ask each time" },
                  { value: "drive", label: "Google Drive" },
                  { value: "keep", label: "Keep in Firebase" },
                ]}
                width="w-44"
              />
            </SettingsRow>
            <SettingsRow
              label="Editor background"
              hint="The paper colour behind your note. Follows light and dark theme."
            >
              <PrefSelect
                prefKey="noteBg"
                label="Note editor background"
                valueOf={(v) => v}
                parse={(v) => (isNoteBg(v) ? v : "paper")}
                options={NOTE_PALETTES.map((palette) => ({ value: palette.key, label: palette.name }))}
                width="w-40"
              />
            </SettingsRow>
            <SettingsRow label="Text width">
              <PrefSelect
                prefKey="noteWidth"
                label="Note text width"
                valueOf={(v) => v}
                parse={(v) => (v === "narrow" || v === "wide" ? v : "normal")}
                options={[
                  { value: "narrow", label: "Narrow" },
                  { value: "normal", label: "Normal" },
                  { value: "wide", label: "Wide" },
                ]}
                width="w-36"
              />
            </SettingsRow>
            <SettingsRow label="Body font">
              <PrefSelect
                prefKey="noteFont"
                label="Note body font"
                valueOf={(v) => v}
                parse={(v) => (v === "serif" ? "serif" : "sans")}
                options={[
                  { value: "sans", label: "Sans" },
                  { value: "serif", label: "Serif" },
                ]}
                width="w-32"
              />
            </SettingsRow>
            <ToolbarPositionRow />
            <SettingsRow
              label="Reset appearance"
              hint="Return background, width and font to Paper, Normal and Sans."
            >
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={prefs.noteBg === NOTE_BG_DEFAULT && prefs.noteWidth === "normal" && prefs.noteFont === "sans"}
                onClick={() => {
                  const previous = { noteBg: prefs.noteBg, noteWidth: prefs.noteWidth, noteFont: prefs.noteFont };
                  void setPrefs({ noteBg: NOTE_BG_DEFAULT, noteWidth: "normal", noteFont: "sans" }).then(() => {
                    toast("Appearance reset", {
                      action: { label: "Undo", onClick: () => void setPrefs(previous) },
                    });
                  });
                }}
              >
                <RotateCcw className="mr-1.5 h-3.5 w-3.5" aria-hidden />
                Reset appearance
              </Button>
            </SettingsRow>
          </SettingsCard>
        ),
      },
      {
        id: "reading",
        section: "General",
        label: "Reading & Materials",
        description: "How your study materials list and document viewers open.",
        icon: BookOpen,
        keywords: ["study materials", "grid", "list", "sort", "reading", "pdf", "zoom", "viewer", "google docs", "sheets", "office", "word", "excel", "powerpoint", "study panel", "dock"],
        render: () => (
          <>
            <SettingsCard title="Study Materials" description="How your study materials list opens.">
              <SettingsRow label="Default view">
                <PrefSelect
                  prefKey="studyViewMode"
                  label="Default view"
                  valueOf={(v) => v}
                  parse={(v) => (v === "list" ? "list" : "grid")}
                  options={[{ value: "grid", label: "Grid" }, { value: "list", label: "List" }]}
                  width="w-40"
                />
              </SettingsRow>
              <SettingsRow label="Default sort">
                <PrefSelect
                  prefKey="studySort"
                  label="Default sort"
                  valueOf={(v) => v}
                  parse={(v) => (v === "title" || v === "size" ? v : "recent")}
                  options={[{ value: "recent", label: "Recently added" }, { value: "title", label: "Title" }, { value: "size", label: "File size" }]}
                  width="w-44"
                />
              </SettingsRow>
            </SettingsCard>

            <SettingsCard title="Reading" description="How documents open. You can also switch the viewer on the document page itself.">
              <SettingsRow
                label="Study panel position"
                hint="Where Summary, Quiz and Notes sit on large screens. Automatic puts it beside the page on very wide screens and under it otherwise. Phones always use a bottom sheet."
              >
                <PrefSelect
                  prefKey="studyDock"
                  label="Study panel position"
                  valueOf={(v) => v ?? "auto"}
                  parse={(v) => (v === "right" || v === "bottom" || v === "hidden" ? v : null)}
                  options={[{ value: "auto", label: "Automatic" }, { value: "right", label: "Right" }, { value: "bottom", label: "Bottom" }, { value: "hidden", label: "Hidden" }]}
                />
              </SettingsRow>
              <SettingsRow label="Default PDF zoom">
                <PrefSelect
                  prefKey="readerZoom"
                  label="Default PDF zoom"
                  valueOf={(v) => v}
                  parse={(v) => (v === "fit-page" || v === "actual" ? v : "fit-width")}
                  options={[{ value: "fit-width", label: "Fit width" }, { value: "fit-page", label: "Fit page" }, { value: "actual", label: "100 %" }]}
                  width="w-40"
                />
              </SettingsRow>
            </SettingsCard>

            <SettingsCard
              title="Default viewer"
              description="Choose the built-in reader or Google/Drive preview per file type. PowerPoint files always open in the Drive preview."
            >
              <ViewerRow prefKey="viewerPdf" title="PDFs" previewKind="drive-preview" previewLabel={VIEWER_LABELS["drive-preview"]} />
              <ViewerRow prefKey="viewerGoogleDoc" title="Google Docs" previewKind="google-preview" previewLabel={VIEWER_LABELS["google-preview"]} />
              <ViewerRow prefKey="viewerGoogleSheet" title="Google Sheets" previewKind="google-preview" previewLabel={VIEWER_LABELS["google-preview"]} />
              <ViewerRow prefKey="viewerOffice" title="Word and Excel files" previewKind="drive-preview" previewLabel={VIEWER_LABELS["drive-preview"]} />
            </SettingsCard>
          </>
        ),
      },
      {
        id: "shortcuts",
        section: "General",
        label: "Keyboard Shortcuts",
        description: "Player keys and quick navigation shortcuts in this browser.",
        icon: Keyboard,
        keywords: ["keyboard", "shortcuts", "hotkeys", "player", "space", "arrow"],
        render: () => (
          <SettingsCard
            title="Keyboard shortcuts"
            description="YouTube-style keys for the video player (Space, J, L, arrows, F, M ...), plus quick actions such as A to save a video. Shortcuts pause while you type. This choice is kept in this browser."
          >
            <SettingsRow label="Use keyboard shortcuts">
              <Switch checked={shortcutsEnabled} onCheckedChange={setShortcutsEnabled} aria-label="Use keyboard shortcuts" />
            </SettingsRow>
            <SettingsRow label="See every shortcut" hint="You can also press ? on any page.">
              <Button variant="outline" size="sm" onClick={openHelp}>Show shortcuts</Button>
            </SettingsRow>
          </SettingsCard>
        ),
      },
      {
        id: "offline",
        section: "General",
        label: "App & Offline",
        description: "Install Study Lamp and manage offline pages, cached notes, and device storage.",
        icon: HardDrive,
        keywords: ["app", "install", "pwa", "offline", "cache", "storage", "sync", "queue", "shared device", "clear data", "persistent"],
        render: () => (
          <>
            <SettingsCard
              title="App"
              description="Install Study Lamp for a full-screen app experience. Pages you opened recently and your saved data stay available offline; AI, Drive, and video playback need a connection."
            >
              {pwa.isStandalone ? (
                <SettingsRow label="Installation status" hint="This app is running from its installed window.">
                  <Badge variant="secondary">Installed</Badge>
                </SettingsRow>
              ) : pwa.canInstall ? (
                <SettingsRow label="Install Study Lamp" hint="Available in supported Chromium browsers.">
                  <Button type="button" size="sm" onClick={() => void pwa.promptInstall()}>Install app</Button>
                </SettingsRow>
              ) : pwa.platform === "ios" ? (
                <SettingsRow label="Install Study Lamp" hint="On iPhone or iPad: tap Share, then Add to Home Screen.">
                  <Badge variant="outline">Add to Home Screen</Badge>
                </SettingsRow>
              ) : pwa.platform === "macos-safari" ? (
                <SettingsRow label="Install Study Lamp" hint="In Safari on Mac: open File, then Add to Dock.">
                  <Badge variant="outline">Add to Dock</Badge>
                </SettingsRow>
              ) : pwa.platform === "firefox" ? (
                <SettingsRow label="Install Study Lamp" hint="Works offline in the browser. Install is not available here.">
                  <Badge variant="outline">Browser tab</Badge>
                </SettingsRow>
              ) : (
                <SettingsRow label="Install Study Lamp" hint="Use your browser's install option if available.">
                  <Badge variant="outline">Use browser menu</Badge>
                </SettingsRow>
              )}
            </SettingsCard>

            <OfflineCenterCard />
          </>
        ),
      },
      {
        id: "ai-connections",
        section: "AI",
        label: "AI Connections",
        description: "Your personal AI provider keys, tried from #1 down the list.",
        icon: Sparkles,
        badge: !aiLoading && connections.length > 0
          ? <Badge variant="secondary" className="px-1.5 py-0 text-xs">{connections.length}</Badge>
          : undefined,
        keywords: ["api key", "gemini", "openai", "anthropic", "openrouter", "groq", "provider", "model", "reorder", "test", "ai"],
        render: () => (
          <Card className="overflow-hidden rounded-xl">
            <CardContent className="space-y-4 p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex items-start gap-2.5">
                  <Sparkles className="mt-0.5 h-5 w-5 shrink-0 text-accent" />
                  <div>
                    <h3 className="font-display text-base font-semibold">AI Connections</h3>
                    <p className="text-sm text-muted-foreground">
                      Add your own AI provider key so Study Lamp can generate summaries, quizzes, and roadmaps on your account. Your
                      key is encrypted and stored on Study Lamp&apos;s server — it&apos;s never sent to any browser, and
                      AI requests are made from the server, not your device.
                    </p>
                  </div>
                </div>
                <OfflineGuard reason="Managing AI connections needs an internet connection">
                  <Button size="sm" className="gap-1.5" onClick={openCreate} data-tour="ai-add">
                    <Plus className="h-4 w-4" /> Add Connection
                  </Button>
                </OfflineGuard>
              </div>

              {aiLoading && (
                <div className="space-y-2">
                  <Skeleton className="h-16 w-full" />
                  <Skeleton className="h-16 w-full" />
                </div>
              )}

              {!aiLoading && connections.length === 0 && (
                <div className="space-y-1 rounded-md border border-dashed border-border p-4 text-center text-sm text-muted-foreground">
                  <p className="font-medium text-foreground">No AI connections yet</p>
                  <p>You&apos;re using Study Lamp&apos;s shared AI, which has a small daily limit. Click <strong>Add Connection</strong>, paste a key from your AI provider, then press <strong>Test</strong>.</p>
                </div>
              )}

              {!aiLoading && connections.length > 0 && (
                <p className="text-xs text-muted-foreground">
                  Drag to reorder. Study Lamp uses the top usable connection first and falls back down the list if it fails.
                </p>
              )}

              {!aiLoading && connections.length > 0 && (
                <div data-tour="ai-list">
                  <SortableList
                    items={connections}
                    getId={(c) => c.id}
                    onReorder={handleReorder}
                    className="space-y-2"
                    renderItem={(connection, dragHandleProps, index) => (
                      <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-border p-3">
                        <div className="flex min-w-0 items-center gap-2">
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <span {...dragHandleProps} className="cursor-grab p-1 text-muted-foreground" aria-label="Drag to reorder">
                                <GripVertical className="h-4 w-4" />
                              </span>
                            </TooltipTrigger>
                            <TooltipContent>Drag to change priority — #1 is tried first</TooltipContent>
                          </Tooltip>
                          <Badge variant="outline" className="shrink-0 font-mono">#{index + 1}</Badge>
                          <div className="min-w-0 space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-medium">{connection.label}</span>
                              <Badge variant="outline">{PROVIDER_LABELS[connection.provider] || connection.provider}</Badge>
                              <StatusBadge status={connection.status} />
                              {!connection.isActive && <Badge variant="secondary">Disabled</Badge>}
                            </div>
                            <p className="truncate text-xs text-muted-foreground">
                              {connection.model} · Key: {connection.maskedKey}
                            </p>
                          </div>
                        </div>

                        <div className="flex shrink-0 items-center gap-2">
                          <Switch
                            checked={connection.isActive}
                            onCheckedChange={() => void handleToggleActive(connection)}
                            aria-label={connection.isActive ? "Disable connection" : "Enable connection"}
                          />
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <span>
                                <OfflineGuard reason="Testing AI keys needs an internet connection">
                                  <Button
                                    variant="outline"
                                    size="sm"
                                    onClick={() => void handleTest(connection)}
                                    loading={testingId === connection.id}
                                    loadingText="Testing…"
                                  >
                                    Test
                                  </Button>
                                </OfflineGuard>
                              </span>
                            </TooltipTrigger>
                            <TooltipContent className="max-w-xs" touch>Checks that the saved key works. Doesn&apos;t generate anything.</TooltipContent>
                          </Tooltip>
                          <Button variant="ghost" size="icon" onClick={() => openEdit(connection)} aria-label="Edit connection">
                            <Pencil className="h-4 w-4" />
                          </Button>
                          <Button variant="ghost" size="icon" onClick={() => void handleDelete(connection)} aria-label="Delete connection" loading={deletingId === connection.id}>
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </div>
                      </div>
                    )}
                  />
                </div>
              )}
            </CardContent>
          </Card>
        ),
      },
      {
        id: "ai-preferences",
        section: "AI",
        label: "AI Preferences",
        description: "Default output language and speech-to-text transcript fallback.",
        icon: SlidersHorizontal,
        keywords: ["language", "english", "bengali", "speech", "stt", "transcript", "fallback", "captions", "gemini"],
        render: () => (
          <SettingsCard title="Generation & Transcripts">
            <SettingsRow
              label="Generating language"
              hint="Default language for everything the AI generates. You can change it for a single generation next to each Generate button."
            >
              <Select
                value={defaultLanguage}
                onValueChange={(value) => {
                  if (value === "en" || value === "bn") void changeLanguage(value);
                }}
                disabled={languageSaving || savingPreference}
              >
                <SelectTrigger className="w-24" aria-label="Generating language">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="en">EN</SelectItem>
                  <SelectItem value="bn">BN</SelectItem>
                </SelectContent>
              </Select>
            </SettingsRow>
            <SettingsRow
              label="Speech-to-text fallback"
              hint="If YouTube captions can't be fetched, let Gemini transcribe the video's audio using your Gemini key and quota. On by default; Gemini connections only. When off, you are asked to paste the transcript instead."
            >
              <Switch
                checked={aiPreferences.speechToTextEnabled}
                onCheckedChange={(checked) => void handleSpeechToTextChange(checked)}
                disabled={savingPreference}
                aria-label="Enable speech-to-text fallback"
              />
            </SettingsRow>
          </SettingsCard>
        ),
      },
      {
        id: "ai-system",
        section: "AI",
        label: "System AI & Usage",
        description: "Shared daily fallback allowance when none of your keys are usable.",
        icon: Gauge,
        keywords: ["system ai", "quota", "usage", "daily limit", "allowance", "fallback"],
        render: () => (
          <Card className="overflow-hidden rounded-xl" data-tour="ai-system">
            <CardContent className="space-y-3 p-4">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <h3 className="font-display text-base font-semibold">System AI usage</h3>
                  <p className="mt-1 text-sm text-muted-foreground">
                    System-provided AI requests reset daily. This shared allowance is only used when none of your own connections can be used. Your own connections never count against it.
                  </p>
                </div>
                <Badge variant={aiQuota?.systemAiEnabled ? "success" : "destructive"}>
                  {aiQuota?.systemAiEnabled ? "Available" : "Disabled"}
                </Badge>
              </div>
              {aiQuota && (
                <div className="flex items-center justify-between rounded-md border border-border bg-muted/30 px-3 py-2 text-sm">
                  <span>Used today</span>
                  <span className="font-medium">{aiQuota.usedToday} / {aiQuota.dailyLimit}</span>
                </div>
              )}
            </CardContent>
          </Card>
        ),
      },
      {
        id: "ai-guide",
        section: "AI",
        label: "AI Guide & Google",
        description: "How AI connection priority, fallback, and Google sync fit together.",
        icon: BookOpenCheck,
        keywords: ["guide", "help", "how it works", "google", "drive", "calendar", "tasks"],
        render: () => (
          <>
            <GuideCard id="ai" title="How AI connections work" tourAnchor="ai-guide" forceOpen>
              <GuideSection title="Why add a connection?">
                <GuideList items={[
                  <>AI features use it: <strong>starter summaries, quizzes, roadmaps, goal suggestions</strong> and spelling help for topics.</>,
                  <>Without one, Study Lamp uses its <strong>shared system AI</strong>, which has a small daily limit for every user (see &quot;System AI &amp; Usage&quot;) and may be turned off by an admin.</>,
                  <>With your own key you use <strong>your provider&apos;s limits</strong>, not the shared quota — and you choose the model.</>,
                  <>Some providers have a <strong>free tier</strong> (for example Google&apos;s Gemini API through Google AI Studio). Limits differ per model and can change, so check your provider&apos;s dashboard. Free tiers may use your prompts to improve their products, so avoid private material.</>,
                  <>Your key is <strong>encrypted on Study Lamp&apos;s server</strong> and never sent back to your browser; AI requests are made from the server.</>,
                ]} />
              </GuideSection>

              <GuideSection title="How to add one">
                <GuideList ordered items={[
                  <>Create an API key on your provider&apos;s website (Gemini, OpenAI, Anthropic, OpenRouter or Groq). For Gemini, sign in at <a className="font-medium text-accent hover:underline" href="https://aistudio.google.com/apikey" target="_blank" rel="noopener noreferrer">Google AI Studio</a> and choose &quot;Create API key&quot;. Copy it.</>,
                  <>Click <strong>Add Connection</strong>, pick the provider, give it a label you will recognise, and paste the key.</>,
                  <>Choose a <strong>model</strong> (use &quot;Refresh models&quot; to load the list your key can access), then save.</>,
                  <>Press <strong>Test</strong> on the new row to confirm it works.</>,
                ]} />
              </GuideSection>

              <GuideSection title="Using more than one (and how fallback works)">
                <GuideList items={[
                  <>Connections are used in list order: <strong>#1 first</strong>, then #2, and so on. Only connections that are <strong>enabled</strong>, not <strong>Invalid key</strong> and not in <strong>Cooldown</strong> are considered.</>,
                  <>If the one being used fails because the key was rejected, the provider&apos;s <strong>rate limit or quota</strong> was reached, or it timed out / had a network or server error, Study Lamp <strong>automatically tries the next one</strong> for that same request — you just get your result.</>,
                  <>A rejected key becomes <strong>Invalid key</strong> and is skipped until you fix it (edit the key, or Test it successfully). A rate limit puts it in <strong>Cooldown for about a minute</strong>, then it is tried again on its own.</>,
                  <>Other problems (for example a request the provider refuses) are shown to you instead of being retried elsewhere.</>,
                  <>If <strong>none</strong> of your connections can be used, Study Lamp falls back to the shared <strong>system AI</strong> (daily limit, if enabled). If that is unavailable too, you get a message asking you to add or fix a key.</>,
                  <>Good setup: your favourite/cheapest provider at #1, a second provider at #2 as a safety net.</>,
                ]} />
              </GuideSection>

              <GuideSection title="Reorder, disable, test, edit">
                <GuideList items={[
                  <><strong>Reorder:</strong> drag the grip handle (⋮⋮) on a row. The top row is #1; the new order is saved immediately.</>,
                  <><strong>Disable:</strong> the switch skips a connection without deleting it — handy for a backup you only want sometimes.</>,
                  <><strong>Test:</strong> runs a light check with the saved key (it does not generate anything, so it barely uses quota). Passed → <em>Active</em>; the provider rejects the key → <em>Invalid key</em>; a network hiccup changes nothing. It checks the <em>key</em>, not whether your chosen model still has quota.</>,
                  <><strong>Edit:</strong> change the label or model, or refresh the model list, without re-entering the key. Leave the key box empty to keep the stored key; paste a new one to replace it.</>,
                  <><strong>Delete</strong> removes the connection and its stored key.</>,
                ]} />
              </GuideSection>
            </GuideCard>

            <SettingsCard>
              <SettingsRow
                icon={CalendarRange}
                label="Google"
                hint="Connect Google Drive, Calendar and Tasks. Calendar and Tasks keep your study goals in step: they read to check for changes and write only after you confirm."
              >
                <Button asChild variant="outline" size="sm">
                  <Link href="/settings/google">Open Google settings</Link>
                </Button>
              </SettingsRow>
            </SettingsCard>
          </>
        ),
      },
      {
        id: "account",
        section: "Account",
        label: "Help & Account",
        description: "Guided tours, dismissed hints, and your signed-in account.",
        icon: HelpCircle,
        keywords: ["help", "tour", "welcome", "hints", "account", "sign out", "logout", "email"],
        render: () => (
          <>
            <SettingsCard title="Help" description="Guided tours and hints.">
              <SettingsRow label="Welcome tour" hint="Walk through the main features on the dashboard.">
                <Button type="button" variant="outline" size="sm" onClick={() => startTour("welcome", { force: true })}>
                  Replay welcome tour
                </Button>
              </SettingsRow>
              <SettingsRow label="Dismissed hints" hint="Re-enable page tips and tour badges you dismissed.">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => { void resetAll().then(() => toast.success("Tours reset — they'll be offered again.")); }}
                >
                  Reset dismissed hints
                </Button>
              </SettingsRow>
            </SettingsCard>

            <SettingsCard title="Account" description="The account you are signed in with.">
              <SettingsRow label={profile?.email ?? user?.email ?? "Signed in"}>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={async () => {
                    const signedOut = await logout();
                    if (!signedOut) return;
                    router.push("/login");
                    toast.success("Logged out");
                  }}
                >
                  Sign out
                </Button>
              </SettingsRow>
            </SettingsCard>
          </>
        ),
      },
    ],
    [
      mounted,
      theme,
      setTheme,
      defaultLanguage,
      changeLanguage,
      languageSaving,
      prefs.noteBg,
      prefs.noteWidth,
      prefs.noteFont,
      setPrefs,
      shortcutsEnabled,
      setShortcutsEnabled,
      openHelp,
      pwa,
      aiLoading,
      connections,
      testingId,
      deletingId,
      aiPreferences.speechToTextEnabled,
      savingPreference,
      aiQuota,
      openCreate,
      openEdit,
      handleReorder,
      handleToggleActive,
      handleTest,
      handleDelete,
      handleSpeechToTextChange,
      startTour,
      resetAll,
      profile?.email,
      user?.email,
      logout,
      router,
    ],
  );

  return (
    <Page width="content" className="relative">
      <PageHeader
        title="Settings"
        guideId="ai"
        badge={<TourChip tourId="settings-ai" />}
        leading={
          <button
            type="button"
            onClick={() => setMobileNavOpen((open) => !open)}
            aria-label="Open settings menu"
            aria-expanded={mobileNavOpen}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground md:-ml-1.5 lg:hidden"
          >
            <Menu className="hidden h-4 w-4 md:inline" aria-hidden />
            <PanelLeftOpen className="h-5 w-5 md:hidden" aria-hidden />
          </button>
        }
        info={
          <>
            <p>General preferences, AI provider keys, and account settings in one place. Every change is saved as you make it.</p>
            <p>AI connections are tried <strong>top to bottom</strong>; if one fails or hits its limit, the next one is used automatically.</p>
          </>
        }
        actions={<div className="min-h-5">{status}</div>}
      />

      <SettingsLayout
        navLabel="Settings sections"
        groups={groups}
        defaultGroupId={defaultGroupId}
        searchPlaceholder="Search settings"
        floatingOpen={mobileNavOpen}
        onFloatingOpenChange={setMobileNavOpen}
      />

      <AiConnectionDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        connection={editingConnection}
        onSaved={handleSaved}
      />
    </Page>
  );
}
