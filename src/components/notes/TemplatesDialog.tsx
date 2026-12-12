"use client";

import * as React from "react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { NOTE_TEMPLATES } from "@/lib/notes/templates";
import { loadTemplateBody } from "@/lib/notes/data";
import { useNotesStore } from "./notesStore";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import { Trash2 } from "lucide-react";

interface TemplatesDialogProps {
  uid: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function TemplatesDialog({ uid, open, onOpenChange }: TemplatesDialogProps) {
  const { createPageWithContent, setSelectedPageId, setView, templates, deleteTemplate } = useNotesStore();
  const [creating, setCreating] = React.useState<string | null>(null);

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

  const applyBuiltIn = (templateId: string) => {
    const template = NOTE_TEMPLATES.find((item) => item.id === templateId);
    if (!template) return;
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
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>New page from a template</DialogTitle>
          <DialogDescription>Using a template always creates a new page; nothing existing is changed.</DialogDescription>
        </DialogHeader>
        <Tabs defaultValue="built-in">
          <TabsList>
            <TabsTrigger value="built-in">Built-in</TabsTrigger>
            <TabsTrigger value="mine">My templates{templates.length ? ` (${templates.length})` : ""}</TabsTrigger>
          </TabsList>
          <TabsContent value="built-in" className="mt-3">
            <div className="grid gap-2 sm:grid-cols-2">
              {NOTE_TEMPLATES.map((template) => (
                <button
                  key={template.id}
                  type="button"
                  onClick={() => applyBuiltIn(template.id)}
                  disabled={creating !== null}
                  className={cn(
                    "flex cursor-pointer items-start gap-3 rounded-lg border border-border p-3 text-left transition-colors hover:bg-secondary",
                    "disabled:cursor-not-allowed disabled:opacity-60"
                  )}
                >
                  <span className="text-2xl" aria-hidden>{template.icon}</span>
                  <span className="min-w-0">
                    <span className="block text-sm font-medium">
                      {template.name}
                      {creating === template.id ? " …" : ""}
                    </span>
                    <span className="mt-0.5 block text-xs text-muted-foreground">{template.description}</span>
                  </span>
                </button>
              ))}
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
                    <button
                      type="button"
                      onClick={() => void applyMine(template.id)}
                      disabled={creating !== null}
                      className="min-w-0 flex-1 cursor-pointer text-left text-sm font-medium hover:underline disabled:opacity-60"
                    >
                      {template.name}
                    </button>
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
