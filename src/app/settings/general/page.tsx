"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { useTheme } from "next-themes";
import { toast } from "sonner";
import { AppShell } from "@/components/layout/AppShell";
import { RequireAuth } from "@/components/auth/RequireAuth";
import { useAuth } from "@/components/auth/AuthProvider";
import { useAiLanguageContext } from "@/components/ai/AiLanguageProvider";
import { useGeneralPrefs } from "@/components/settings/GeneralPrefsProvider";
import { useTour } from "@/components/tour/TourProvider";
import { useShortcuts } from "@/components/shortcuts/ShortcutsProvider";
import { usePwaInstall } from "@/hooks/usePwaInstall";
import { OfflineCenterCard } from "@/components/settings/OfflineCenterCard";
import { Switch } from "@/components/ui/switch";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { updateAiPreferences } from "@/lib/aiPreferencesClient";
import { VIEWER_COPY, VIEWER_LABELS, type ViewerPrefKey } from "@/lib/documentViewer";
import type { GeneralPrefs } from "@/lib/generalPrefs";
import { NOTE_BG_DEFAULT, NOTE_PALETTES, isNoteBg } from "@/lib/notes/noteThemes";
import { TOOLBAR_POSITION_OPTIONS, type NoteToolbarPosition } from "@/lib/notes/toolbarPosition";
import { useNoteToolbarLayout } from "@/hooks/useNoteToolbarLayout";
import { Check, Loader2, RotateCcw } from "lucide-react";

export default function GeneralSettingsPage() {
  return (
    <RequireAuth>
      <AppShell>
        <GeneralSettingsContent />
      </AppShell>
    </RequireAuth>
  );
}

function Section({ title, description, children }: { title: string; description: string; children: React.ReactNode }) {
  return (
    <Card>
      <CardContent className="space-y-4 p-4">
        <div>
          <h2 className="font-display text-base font-semibold">{title}</h2>
          <p className="mt-1 text-sm text-muted-foreground">{description}</p>
        </div>
        <div className="space-y-3">{children}</div>
      </CardContent>
    </Card>
  );
}

function Row({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="min-w-0">
        <p className="text-sm font-medium">{label}</p>
        {hint && <p className="mt-0.5 max-w-xl text-xs text-muted-foreground">{hint}</p>}
      </div>
      {children}
    </div>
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
    <Row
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
    </Row>
  );
}

function ViewerRow({ prefKey, title, previewKind, previewLabel }: {
  prefKey: ViewerPrefKey; title: string; previewKind: "drive-preview" | "google-preview"; previewLabel: string;
}) {
  const { prefs, setPref } = useGeneralPrefs();
  const value: string = prefs[prefKey];
  return (
    <div className="space-y-2 rounded-md border border-border p-3">
      <Row label={title}>
        <Select value={value} onValueChange={(next) => void setPref(prefKey, next as GeneralPrefs[ViewerPrefKey])}>
          <SelectTrigger className="w-48" aria-label={`Default viewer for ${title}`}><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="reader">{VIEWER_LABELS.reader} (default)</SelectItem>
            <SelectItem value={previewKind}>{previewLabel}</SelectItem>
          </SelectContent>
        </Select>
      </Row>
      <div className="grid gap-2 text-xs text-muted-foreground sm:grid-cols-2">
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

function GeneralSettingsContent() {
  const router = useRouter();
  const { user, profile, logout } = useAuth();
  const { theme, setTheme } = useTheme();
  const { prefs, saveState, setPrefs } = useGeneralPrefs();
  const { defaultLanguage, setDefaultLanguage } = useAiLanguageContext();
  const { startTour, resetAll } = useTour();
  const { enabled: shortcutsEnabled, setEnabled: setShortcutsEnabled, openHelp } = useShortcuts();
  const pwa = usePwaInstall();
  const [mounted, setMounted] = React.useState(false);
  const [languageSaving, setLanguageSaving] = React.useState(false);
  // One-time hydration flag: the controls that depend on it must not render before mount.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  React.useEffect(() => setMounted(true), []);

  async function changeLanguage(language: "en" | "bn") {
    if (!user || language === defaultLanguage) return;
    const previous = defaultLanguage;
    setDefaultLanguage(language);
    setLanguageSaving(true);
    try {
      // Same API and same data as Settings -> AI Connections: one source of truth.
      const saved = await updateAiPreferences(await user.getIdToken(), { generatingLanguage: language });
      setDefaultLanguage(saved.generatingLanguage);
    } catch (error) {
      setDefaultLanguage(previous);
      toast.error(error instanceof Error ? error.message : "Couldn't save the language.");
    } finally {
      setLanguageSaving(false);
    }
  }

  const status = saveState === "saving" || languageSaving
    ? <span className="inline-flex items-center gap-1 text-xs text-muted-foreground" role="status"><Loader2 className="h-3 w-3 animate-spin" />Saving…</span>
    : saveState === "saved"
      ? <span className="inline-flex items-center gap-1 text-xs text-muted-foreground" role="status"><Check className="h-3 w-3" />Saved</span>
      : null;

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-semibold">General</h1>
          <p className="mt-1 text-sm text-muted-foreground">Settings that apply across Study Lamp. Every change is saved as you make it.</p>
        </div>
        <div className="min-h-5">{status}</div>
      </div>

      <Section title="Appearance" description="Light, dark, or follow your device.">
        <Row label="Theme">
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
        </Row>
      </Section>

      <Section title="Keyboard shortcuts" description="YouTube-style keys for the video player (Space, J, L, arrows, F, M ...), plus quick actions such as A to save a video. Shortcuts pause while you type. This choice is kept in this browser.">
        <Row label="Use keyboard shortcuts">
          <Switch checked={shortcutsEnabled} onCheckedChange={setShortcutsEnabled} aria-label="Use keyboard shortcuts" />
        </Row>
        <Row label="See every shortcut" hint="You can also press ? on any page.">
          <Button variant="outline" size="sm" onClick={openHelp}>Show shortcuts</Button>
        </Row>
      </Section>

      <Section title="Language" description="Default language for everything the AI generates. You can change it for one generation next to each Generate button.">
        <Row label="Default AI language">
          <Select value={defaultLanguage} onValueChange={(value) => { if (value === "en" || value === "bn") void changeLanguage(value); }} disabled={languageSaving}>
            <SelectTrigger className="w-24" aria-label="Default AI language"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="en">EN</SelectItem>
              <SelectItem value="bn">BN</SelectItem>
            </SelectContent>
          </Select>
        </Row>
      </Section>

      <Section title="Study Materials" description="How your study materials list opens.">
        <Row label="Default view">
          <PrefSelect prefKey="studyViewMode" label="Default view" valueOf={(v) => v} parse={(v) => (v === "list" ? "list" : "grid")} options={[{ value: "grid", label: "Grid" }, { value: "list", label: "List" }]} width="w-40" />
        </Row>
        <Row label="Default sort">
          <PrefSelect prefKey="studySort" label="Default sort" valueOf={(v) => v} parse={(v) => (v === "title" || v === "size" ? v : "recent")} options={[{ value: "recent", label: "Recently added" }, { value: "title", label: "Title" }, { value: "size", label: "File size" }]} width="w-44" />
        </Row>
      </Section>

      <Section title="Notes" description="Where large Note pages are saved. Text is encrypted in your browser either way.">
        <Row label="Large pages" hint="Ask each time, always use Google Drive, or keep it in Firebase while it fits under the size limit.">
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
        </Row>
        <Row label="Editor background" hint="The paper colour behind your note. Follows light and dark theme.">
          <PrefSelect
            prefKey="noteBg"
            label="Note editor background"
            valueOf={(v) => v}
            parse={(v) => (isNoteBg(v) ? v : "paper")}
            options={NOTE_PALETTES.map((palette) => ({ value: palette.key, label: palette.name }))}
            width="w-40"
          />
        </Row>
        <Row label="Text width">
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
        </Row>
        <Row label="Body font">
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
        </Row>
        <ToolbarPositionRow />
        <Row label="Reset appearance" hint="Return background, width and font to Paper, Normal and Sans.">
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
        </Row>
      </Section>

      <Section title="Reading" description="How documents open. You can also switch the viewer on the document page itself.">
        <Row label="Study panel position" hint="Where Summary, Quiz and Notes sit on large screens. Automatic puts it beside the page on very wide screens and under it otherwise. Phones always use a bottom sheet.">
          <PrefSelect prefKey="studyDock" label="Study panel position" valueOf={(v) => v ?? "auto"} parse={(v) => (v === "right" || v === "bottom" || v === "hidden" ? v : null)} options={[{ value: "auto", label: "Automatic" }, { value: "right", label: "Right" }, { value: "bottom", label: "Bottom" }, { value: "hidden", label: "Hidden" }]} />
        </Row>
        <Row label="Default PDF zoom">
          <PrefSelect prefKey="readerZoom" label="Default PDF zoom" valueOf={(v) => v} parse={(v) => (v === "fit-page" || v === "actual" ? v : "fit-width")} options={[{ value: "fit-width", label: "Fit width" }, { value: "fit-page", label: "Fit page" }, { value: "actual", label: "100 %" }]} width="w-40" />
        </Row>
        <p className="pt-1 text-sm font-medium">Default viewer</p>
        <ViewerRow prefKey="viewerPdf" title="PDFs" previewKind="drive-preview" previewLabel={VIEWER_LABELS["drive-preview"]} />
        <ViewerRow prefKey="viewerGoogleDoc" title="Google Docs" previewKind="google-preview" previewLabel={VIEWER_LABELS["google-preview"]} />
        <ViewerRow prefKey="viewerGoogleSheet" title="Google Sheets" previewKind="google-preview" previewLabel={VIEWER_LABELS["google-preview"]} />
        <ViewerRow prefKey="viewerOffice" title="Word and Excel files" previewKind="drive-preview" previewLabel={VIEWER_LABELS["drive-preview"]} />
        <p className="text-xs text-muted-foreground">PowerPoint files always open in the Drive preview.</p>
      </Section>

      <Section title="App" description="Install Study Lamp for a full-screen app experience. Pages you opened recently and your saved data stay available offline; AI, Drive, and video playback need a connection.">
        {pwa.isStandalone ? (
          <Row label="Installation status" hint="This app is running from its installed window.">
            <Badge variant="secondary">Installed</Badge>
          </Row>
        ) : pwa.canInstall ? (
          <Row label="Install Study Lamp" hint="Available in supported Chromium browsers.">
            <Button type="button" size="sm" onClick={() => void pwa.promptInstall()}>Install app</Button>
          </Row>
        ) : pwa.platform === "ios" ? (
          <Row label="Install Study Lamp" hint="On iPhone or iPad: tap Share, then Add to Home Screen.">
            <Badge variant="outline">Add to Home Screen</Badge>
          </Row>
        ) : pwa.platform === "macos-safari" ? (
          <Row label="Install Study Lamp" hint="In Safari on Mac: open File, then Add to Dock.">
            <Badge variant="outline">Add to Dock</Badge>
          </Row>
        ) : pwa.platform === "firefox" ? (
          <Row label="Install Study Lamp" hint="Works offline in the browser. Install is not available here.">
            <Badge variant="outline">Browser tab</Badge>
          </Row>
        ) : (
          <Row label="Install Study Lamp" hint="Use your browser's install option if available.">
            <Badge variant="outline">Use browser menu</Badge>
          </Row>
        )}
      </Section>

      <OfflineCenterCard />

      <Section title="Help" description="Guided tours and hints.">
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" size="sm" onClick={() => startTour("welcome", { force: true })}>Replay welcome tour</Button>
          <Button type="button" variant="outline" size="sm" onClick={() => { void resetAll().then(() => toast.success("Tours reset — they'll be offered again.")); }}>Reset dismissed hints</Button>
        </div>
      </Section>

      <Section title="Account" description="The account you are signed in with.">
        <Row label={profile?.email ?? user?.email ?? "Signed in"}>
          <Button type="button" variant="outline" size="sm" onClick={async () => { const signedOut = await logout(); if (!signedOut) return; router.push("/login"); toast.success("Logged out"); }}>Sign out</Button>
        </Row>
      </Section>
    </div>
  );
}
