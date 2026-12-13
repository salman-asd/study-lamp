"use client";

import * as React from "react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  NOTE_TEMPLATES,
  TEMPLATE_CATEGORIES,
  TEMPLATE_CATEGORY_LABELS,
  filterTemplates,
  searchTemplates,
  templatePreview,
  type NoteTemplateDefinition,
  type TemplateAccent,
  type TemplateCategory,
} from "@/lib/notes/templates";
import { loadTemplateBody } from "@/lib/notes/data";
import { useNotesStore } from "./notesStore";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import { Loader2, Search, Trash2 } from "lucide-react";

interface TemplatesDialogProps {
  uid: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

const ACCENT_CLASSES: Record<TemplateAccent, string> = {
  blue: "bg-blue-500/10 text-blue-700 dark:text-blue-300",
  green: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  amber: "bg-amber-500/10 text-amber-700 dark:text-amber-300",
  rose: "bg-rose-500/10 text-rose-700 dark:text-rose-300",
  violet: "bg-violet-500/10 text-violet-700 dark:text-violet-300",
  slate: "bg-slate-500/10 text-slate-700 dark:text-slate-300",
};

export function TemplatesDialog({ uid, open, onOpenChange }: TemplatesDialogProps) {
  const { createPageWithContent, setSelectedPageId, setView, templates, deleteTemplate } = useNotesStore();
  const [creating, setCreating] = React.useState<string | null>(null);
  const [query, setQuery] = React.useState("");
  const [category, setCategory] = React.useState<TemplateCategory | "all">("all");
  const [selectedId, setSelectedId] = React.useState<string>(NOTE_TEMPLATES[0]?.id ?? "blank");

  const visible = React.useMemo(
    () => searchTemplates(query, filterTemplates(category)),
    [query, category]
  );
  const selected: NoteTemplateDefinition | undefined =
    visible.find((template) => template.id === selectedId) ?? visible[0];
  const preview = React.useMemo(
    () => (selected ? templatePreview(selected.build(new Date())) : ""),
    [selected]
  );

  const openNewPage = async (key: string, name: string, content: unknown) => {
    setCreating(key);
    try {
      const pageId = await createPageWithContent(uid, null, name, content);
      if (pageId) {
        setSelectedPageId(pageId);
        setView("tree");
        onOpenChange(false);
        toast.success(`Created “${name}”`);
      }
    } finally {
      setCreating(null);
    }
  };

  const applyBuiltIn = (template: NoteTemplateDefinition) => {
    // build() uses the local date; using a template always creates a new page.
    void openNewPage(template.id, template.name, template.build(new Date()));
  };

  const applyMine = async (templateId: string) => {
    const template = templates.find((item) => item.id === templateId);
    if (!template) return;
    setCreating(templateId);
    try {
      const content = await loadTemplateBody(uid, template);
      if (content === null) throw new Error("This template is empty");
      await openNewPage(template.id, template.name, content);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't use this template");
    } finally {
      setCreating(null);
    }
  };

  const removeMine = async (templateId: string) => {
    try {
      await deleteTemplate(uid, templateId);
    } catch {
      // store showed the error
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-4xl">
        <DialogHeader>
          <DialogTitle>New page from a template</DialogTitle>
          <DialogDescription>Using a template always creates a new page; nothing existing is changed.</DialogDescription>
        </DialogHeader>

        <Tabs defaultValue="built-in">
          <TabsList>
            <TabsTrigger value="built-in">Built-in</TabsTrigger>
            <TabsTrigger value="mine">My templates{templates.length ? ` (${templates.length})` : ""}</TabsTrigger>
          </TabsList>

          <TabsContent value="built-in" className="mt-3 space-y-3">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search templates…"
                aria-label="Search templates"
                className="w-full rounded-md border border-input bg-background py-2 pl-9 pr-3 text-sm outline-none focus:ring-1 focus:ring-ring"
              />
            </div>

            <div className="-mx-1 flex gap-1 overflow-x-auto px-1 pb-1" role="group" aria-label="Template category">
              {TEMPLATE_CATEGORIES.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed={category === item.id}
                  onClick={() => setCategory(item.id)}
                  className={cn(
                    "shrink-0 cursor-pointer rounded-full px-3 py-1 text-xs font-medium transition-colors",
                    category === item.id
                      ? "bg-primary text-primary-foreground"
                      : "bg-muted text-muted-foreground hover:bg-secondary hover:text-foreground"
                  )}
                >
                  {item.label}
                </button>
              ))}
            </div>

            <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_18rem]">
              <div className="max-h-[22rem] space-y-1.5 overflow-y-auto pr-1">
                {visible.length === 0 ? (
                  <p className="rounded-md border border-dashed border-border p-4 text-sm text-muted-foreground">
                    No templates match “{query.trim()}”.
                  </p>
                ) : (
                  visible.map((template) => {
                    const isSelected = selected?.id === template.id;
                    return (
                      <button
                        key={template.id}
                        type="button"
                        aria-pressed={isSelected}
                        onClick={() => setSelectedId(template.id)}
                        className={cn(
                          "flex w-full cursor-pointer items-start gap-3 rounded-lg border p-2.5 text-left transition-colors",
                          isSelected ? "border-primary bg-primary/5" : "border-border hover:bg-secondary"
                        )}
                      >
                        <span className={cn("grid h-9 w-9 shrink-0 place-items-center rounded-md text-lg", ACCENT_CLASSES[template.accent])} aria-hidden>
                          {template.icon}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="flex items-center gap-2">
                            <span className="truncate text-sm font-medium">{template.name}</span>
                            <span className="ml-auto shrink-0 rounded-full bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">
                              {TEMPLATE_CATEGORY_LABELS[template.category]}
                            </span>
                          </span>
                          <span className="mt-0.5 block truncate text-xs text-muted-foreground">{template.description}</span>
                        </span>
                      </button>
                    );
                  })
                )}
              </div>

              <aside className="hidden min-h-48 flex-col rounded-lg border border-border bg-muted/30 p-3 md:flex" aria-label="Template preview">
                {selected ? (
                  <>
                    <div className="flex items-start gap-2">
                      <span className={cn("grid h-9 w-9 shrink-0 place-items-center rounded-md text-lg", ACCENT_CLASSES[selected.accent])} aria-hidden>
                        {selected.icon}
                      </span>
                      <div className="min-w-0">
                        <p className="text-sm font-medium">{selected.name}</p>
                        <p className="text-[11px] text-muted-foreground">{TEMPLATE_CATEGORY_LABELS[selected.category]}</p>
                      </div>
                    </div>
                    <p className="mt-3 whitespace-pre-line break-words text-xs leading-relaxed text-muted-foreground">
                      {preview || "An empty page."}
                    </p>
                    <button
                      type="button"
                      onClick={() => applyBuiltIn(selected)}
                      disabled={creating !== null}
                      className="mt-auto inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-md bg-primary px-3 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      {creating === selected.id ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                      Use template
                    </button>
                  </>
                ) : (
                  <p className="text-sm text-muted-foreground">Pick a template to see a preview.</p>
                )}
              </aside>
            </div>

            <div className="flex justify-end md:hidden">
              {selected && (
                <button
                  type="button"
                  onClick={() => applyBuiltIn(selected)}
                  disabled={creating !== null}
                  className="inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-md bg-primary px-3 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {creating === selected.id ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                  Use {selected.name}
                </button>
              )}
            </div>
          </TabsContent>

          <TabsContent value="mine" className="mt-3">
            {templates.length === 0 ? (
              <p className="rounded-md border border-dashed border-border p-4 text-sm text-muted-foreground">
                No saved templates yet. Open a page and choose “Save as template” to add one.
              </p>
            ) : (
              <div className="space-y-2">
                {templates.map((template) => (
                  <div key={template.id} className="flex items-center gap-2 rounded-lg border border-border p-3">
                    <span className="grid h-8 w-8 shrink-0 place-items-center rounded-md bg-muted text-muted-foreground" aria-hidden>
                      📄
                    </span>
                    <button
                      type="button"
                      onClick={() => void applyMine(template.id)}
                      disabled={creating !== null}
                      className="min-w-0 flex-1 cursor-pointer text-left text-sm font-medium hover:underline disabled:opacity-60"
                    >
                      {template.name}
                    </button>
                    {creating === template.id && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />}
                    <button
                      type="button"
                      onClick={() => void removeMine(template.id)}
                      className="cursor-pointer rounded p-1.5 text-destructive hover:bg-destructive/10"
                      aria-label={`Delete template ${template.name}`}
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </TabsContent>
        </Tabs>
      </DialogContent>
    </Dialog>
  );
}
