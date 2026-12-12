/** Pure page-list reducer for the Notes store (v11.2 F4.1). */
import type { NotePageMeta } from "@/types";

export type PagesAction =
  | { type: "set"; pages: NotePageMeta[] }
  | { type: "add"; page: NotePageMeta }
  | { type: "patch"; id: string; patch: Partial<NotePageMeta> }
  | { type: "patchMany"; patches: Array<{ id: string; patch: Partial<NotePageMeta> }> }
  | { type: "remove"; ids: string[] };

export function pagesReducer(pages: NotePageMeta[], action: PagesAction): NotePageMeta[] {
  switch (action.type) {
    case "set":
      return action.pages;
    case "add":
      return pages.some((p) => p.id === action.page.id) ? pages : [...pages, action.page];
    case "patch":
      return pages.map((p) => (p.id === action.id ? { ...p, ...action.patch } : p));
    case "patchMany": {
      const byId = new Map(action.patches.map((x) => [x.id, x.patch]));
      return pages.map((p) => {
        const patch = byId.get(p.id);
        return patch ? { ...p, ...patch } : p;
      });
    }
    case "remove": {
      const gone = new Set(action.ids);
      return pages.filter((p) => !gone.has(p.id));
    }
  }
}
