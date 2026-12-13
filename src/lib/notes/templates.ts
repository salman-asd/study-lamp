/**
 * Static note templates. Pure data/builders: no Firebase, no React.
 * Each build() returns a valid Tiptap JSON document.
 */
import { format } from "date-fns";

export type TemplateCategory = "study" | "planning" | "personal" | "work" | "other";
export type TemplateAccent = "blue" | "green" | "amber" | "rose" | "violet" | "slate";

export interface NoteTemplateDefinition {
  id: string;
  name: string;
  description: string;
  icon: string;
  category: TemplateCategory;
  accent: TemplateAccent;
  /** Extra words the search box should match (never shown as content). */
  tags: string[];
  build: (now?: Date) => unknown;
}

type JsonNode = Record<string, unknown>;

/** ProseMirror rejects empty text nodes, so an empty string becomes no node at all. */
const text = (value: string, marks?: JsonNode[]): JsonNode | null =>
  value === "" ? null : { type: "text", text: value, ...(marks ? { marks } : {}) };
const defined = (nodes: Array<JsonNode | null>): JsonNode[] => nodes.filter((node): node is JsonNode => node !== null);
const bold = (value: string): JsonNode | null => text(value, [{ type: "bold" }]);
const paragraph = (...content: Array<JsonNode | null>): JsonNode => {
  const nodes = defined(content);
  return nodes.length ? { type: "paragraph", content: nodes } : { type: "paragraph" };
};
const heading = (level: number, value: string): JsonNode => ({
  type: "heading",
  attrs: { level },
  content: defined([text(value)]),
});
const bulletItem = (value: string): JsonNode => ({ type: "listItem", content: [paragraph(text(value))] });
const bulletList = (...items: string[]): JsonNode => ({ type: "bulletList", content: items.map(bulletItem) });
const orderItem = (value: string): JsonNode => ({ type: "listItem", content: [paragraph(text(value))] });
const orderedList = (...items: string[]): JsonNode => ({ type: "orderedList", content: items.map(orderItem) });
const todoItem = (value: string, checked = false): JsonNode => ({
  type: "taskItem",
  attrs: { checked },
  content: [paragraph(text(value))],
});
const taskList = (...items: JsonNode[]): JsonNode => ({ type: "taskList", content: items });
const quote = (value: string): JsonNode => ({ type: "blockquote", content: [paragraph(text(value))] });
const rule = (): JsonNode => ({ type: "horizontalRule" });
const table = (rows: string[][]): JsonNode => ({
  type: "table",
  content: rows.map((row, rowIndex) => ({
    type: "tableRow",
    content: row.map((cell) => ({
      type: rowIndex === 0 ? "tableHeader" : "tableCell",
      // An empty cell is an empty paragraph, never an empty text node.
      content: [paragraph(text(cell))],
    })),
  })),
});

/** Local date (M4): toISOString() would show yesterday for UTC+6 users before 06:00. */
const iso = (date: Date) => format(date, "yyyy-MM-dd");

export const TEMPLATE_CATEGORIES: Array<{ id: TemplateCategory | "all"; label: string }> = [
  { id: "all", label: "All" },
  { id: "study", label: "Study" },
  { id: "planning", label: "Planning" },
  { id: "personal", label: "Personal" },
  { id: "work", label: "Work" },
  { id: "other", label: "Other" },
];

export const TEMPLATE_CATEGORY_LABELS: Record<TemplateCategory, string> = {
  study: "Study",
  planning: "Planning",
  personal: "Personal",
  work: "Work",
  other: "Other",
};

export const NOTE_TEMPLATES: NoteTemplateDefinition[] = [
  {
    id: "general-study",
    name: "General Study Notes",
    description: "Topic, key ideas, questions and a summary.",
    icon: "📘",
    category: "study",
    accent: "blue",
    tags: ["revision", "class", "topic"],
    build: () => ({
      type: "doc",
      content: [
        heading(1, "Topic"),
        paragraph(bold("Goal: "), text("what should you be able to explain after this page?")),
        heading(2, "Key ideas"),
        bulletList("Idea 1", "Idea 2", "Idea 3"),
        heading(2, "Questions to answer"),
        taskList(todoItem("Question 1"), todoItem("Question 2")),
        heading(2, "Summary"),
        paragraph(text("Write the explanation in your own words.")),
      ],
    }),
  },
  {
    id: "lecture-notes",
    name: "Lecture Notes",
    description: "Course, date, main points, examples and follow-up.",
    icon: "🎓",
    category: "study",
    accent: "violet",
    tags: ["class", "course", "lecture"],
    build: (now = new Date()) => ({
      type: "doc",
      content: [
        heading(1, "Lecture"),
        paragraph(bold("Course: "), text("Course name")),
        paragraph(bold("Date: "), text(iso(now))),
        heading(2, "Main points"),
        bulletList("Point 1", "Point 2"),
        heading(2, "Examples"),
        paragraph(text("Worked example...")),
        heading(2, "Follow-up"),
        taskList(todoItem("Review the reading"), todoItem("Practice problems")),
      ],
    }),
  },
  {
    id: "meeting-notes",
    name: "Meeting Notes",
    description: "Attendees, agenda, decisions and action items.",
    icon: "🗣️",
    category: "work",
    accent: "slate",
    tags: ["team", "agenda", "actions"],
    build: (now = new Date()) => ({
      type: "doc",
      content: [
        heading(1, "Meeting Notes"),
        paragraph(bold("Date: "), text(iso(now))),
        paragraph(bold("Attendees: "), text("Name, Name")),
        heading(2, "Agenda"),
        orderedList("Topic 1", "Topic 2"),
        heading(2, "Decisions"),
        bulletList("Decision 1"),
        heading(2, "Action items"),
        taskList(todoItem("Owner — task"), todoItem("Owner — task")),
      ],
    }),
  },
  {
    id: "daily-journal",
    name: "Daily Journal",
    description: "Mood, highlights, gratitude and tomorrow's focus.",
    icon: "📝",
    category: "personal",
    accent: "rose",
    tags: ["diary", "mood", "reflection"],
    build: (now = new Date()) => ({
      type: "doc",
      content: [
        heading(1, iso(now)),
        paragraph(bold("Mood: "), text("🙂")),
        heading(2, "Highlights"),
        bulletList("One good thing"),
        heading(2, "Gratitude"),
        paragraph(text("I am grateful for...")),
        heading(2, "Tomorrow's focus"),
        taskList(todoItem("Most important task")),
      ],
    }),
  },
  {
    id: "weekly-planner",
    name: "Weekly Planner",
    description: "Priorities, schedule and a weekly review.",
    icon: "🗓️",
    category: "planning",
    accent: "amber",
    tags: ["week", "schedule", "review"],
    build: (now = new Date()) => {
      const start = new Date(now);
      const day = start.getDay();
      start.setDate(start.getDate() - ((day + 6) % 7));
      return {
        type: "doc",
        content: [
          heading(1, "Week of " + iso(start)),
          heading(2, "Top priorities"),
          orderedList("Priority 1", "Priority 2", "Priority 3"),
          heading(2, "Schedule"),
          table([
            ["Day", "Plan"],
            ["Mon", ""],
            ["Tue", ""],
            ["Wed", ""],
            ["Thu", ""],
            ["Fri", ""],
            ["Sat", ""],
            ["Sun", ""],
          ]),
          heading(2, "Review"),
          paragraph(text("What went well? What will change next week?")),
        ],
      };
    },
  },
  {
    id: "to-do-list",
    name: "To-do List",
    description: "A simple checklist with a done section.",
    icon: "✅",
    category: "planning",
    accent: "green",
    tags: ["tasks", "checklist", "gtd"],
    build: () => ({
      type: "doc",
      content: [
        heading(1, "To-do"),
        taskList(todoItem("Task 1"), todoItem("Task 2"), todoItem("Task 3")),
        heading(2, "Done"),
        taskList(todoItem("Completed task", true)),
      ],
    }),
  },
  {
    id: "project-planner",
    name: "Project Planner",
    description: "Scope, milestones, risks and next steps.",
    icon: "🚀",
    category: "work",
    accent: "blue",
    tags: ["project", "milestones", "risks"],
    build: (now = new Date()) => ({
      type: "doc",
      content: [
        heading(1, "Project"),
        paragraph(bold("Started: "), text(iso(now))),
        heading(2, "Scope"),
        paragraph(text("What is in and out of scope?")),
        heading(2, "Milestones"),
        orderedList("Milestone 1", "Milestone 2", "Milestone 3"),
        heading(2, "Risks"),
        bulletList("Risk 1", "Risk 2"),
        quote("Next step: ..."),
        rule(),
        heading(2, "Notes"),
        paragraph(text("")),
      ],
    }),
  },
  {
    id: "cornell-notes",
    name: "Cornell Notes",
    description: "Cues on the left, notes on the right, summary below.",
    icon: "🧠",
    category: "study",
    accent: "green",
    tags: ["cornell", "revision", "lecture"],
    build: () => ({
      type: "doc",
      content: [
        heading(1, "Cornell Notes"),
        paragraph(bold("Topic: "), text("What is this about?")),
        table([
          ["Cues / questions", "Notes"],
          ["", ""],
          ["", ""],
          ["", ""],
          ["", ""],
        ]),
        heading(2, "Summary"),
        paragraph(text("Explain the whole page in three sentences.")),
      ],
    }),
  },
  {
    id: "flashcard-review",
    name: "Flashcard Review",
    description: "Question and answer table plus a review checklist.",
    icon: "🃏",
    category: "study",
    accent: "amber",
    tags: ["flashcards", "active recall", "spaced repetition"],
    build: (now = new Date()) => ({
      type: "doc",
      content: [
        heading(1, "Flashcard Review"),
        paragraph(bold("Deck: "), text("Deck name")),
        paragraph(bold("Reviewed: "), text(iso(now))),
        table([
          ["Question", "Answer"],
          ["", ""],
          ["", ""],
          ["", ""],
          ["", ""],
          ["", ""],
        ]),
        heading(2, "Still shaky"),
        taskList(todoItem("Card to repeat tomorrow"), todoItem("Card to repeat this week")),
      ],
    }),
  },
  {
    id: "essay-outline",
    name: "Essay Outline",
    description: "Thesis, arguments, evidence and a counter-point.",
    icon: "✍️",
    category: "study",
    accent: "violet",
    tags: ["essay", "writing", "argument"],
    build: () => ({
      type: "doc",
      content: [
        heading(1, "Essay Outline"),
        paragraph(bold("Thesis: "), text("One sentence that answers the question.")),
        heading(2, "Arguments"),
        orderedList("Argument 1", "Argument 2", "Argument 3"),
        heading(2, "Evidence"),
        bulletList("Source and what it shows", "Source and what it shows"),
        heading(2, "Counter-argument"),
        paragraph(text("What would someone who disagrees say?")),
        heading(2, "Conclusion"),
        paragraph(text("Return to the thesis and say why it matters.")),
      ],
    }),
  },
  {
    id: "book-notes",
    name: "Book Notes",
    description: "Big idea, notes, quotes and what to do next.",
    icon: "📖",
    category: "study",
    accent: "slate",
    tags: ["reading", "books", "quotes"],
    build: (now = new Date()) => ({
      type: "doc",
      content: [
        heading(1, "Book Notes"),
        paragraph(bold("Book: "), text("Title")),
        paragraph(bold("Author: "), text("Name")),
        paragraph(bold("Finished: "), text(iso(now))),
        heading(2, "Big idea"),
        paragraph(text("The one thing this book wants you to remember.")),
        heading(2, "Notes"),
        bulletList("Chapter 1 — ...", "Chapter 2 — ..."),
        heading(2, "Quotes"),
        quote("A line worth keeping."),
        heading(2, "What I will try"),
        taskList(todoItem("One small change")),
      ],
    }),
  },
  {
    id: "habit-tracker",
    name: "Habit Tracker",
    description: "A month grid for habits and a short reflection.",
    icon: "🌱",
    category: "personal",
    accent: "green",
    tags: ["habits", "month", "routine"],
    build: (now = new Date()) => ({
      type: "doc",
      content: [
        heading(1, "Habit Tracker"),
        paragraph(bold("Month: "), text(iso(now).slice(0, 7))),
        table([
          ["Habit", "M", "T", "W", "T", "F", "S", "S"],
          ["", "", "", "", "", "", "", ""],
          ["", "", "", "", "", "", "", ""],
          ["", "", "", "", "", "", "", ""],
          ["", "", "", "", "", "", "", ""],
        ]),
        heading(2, "Reflection"),
        paragraph(text("Which habit helped most? What gets in the way?")),
      ],
    }),
  },
  {
    id: "blank",
    name: "Blank Page",
    description: "Just an empty page.",
    icon: "📄",
    category: "other",
    accent: "slate",
    tags: ["empty", "new"],
    build: () => ({ type: "doc", content: [paragraph()] }),
  },
];

export function findTemplate(id: string): NoteTemplateDefinition | undefined {
  return NOTE_TEMPLATES.find((template) => template.id === id);
}

/** Case-insensitive search over name, description, tags and category. */
export function searchTemplates(query: string, list: NoteTemplateDefinition[] = NOTE_TEMPLATES): NoteTemplateDefinition[] {
  const q = query.trim().toLowerCase();
  if (!q) return list;
  return list.filter((template) =>
    [template.name, template.description, template.category, ...template.tags].some((value) =>
      value.toLowerCase().includes(q)
    )
  );
}

export function filterTemplates(
  category: TemplateCategory | "all",
  list: NoteTemplateDefinition[] = NOTE_TEMPLATES
): NoteTemplateDefinition[] {
  return category === "all" ? list : list.filter((template) => template.category === category);
}

/** Plain text for the preview pane; headings keep their own line. */
export function templatePreview(content: unknown, maxLength = 320): string {
  const lines: string[] = [];
  const walk = (value: unknown) => {
    if (!value || typeof value !== "object") return;
    const node = value as { type?: string; text?: string; content?: unknown[] };
    if (node.type === "text" && node.text) {
      const last = lines.length - 1;
      if (last >= 0) lines[last] += node.text;
      else lines.push(node.text);
      return;
    }
    if (node.type === "heading") lines.push("");
    for (const child of node.content ?? []) walk(child);
    if (node.type === "paragraph" || node.type === "heading" || node.type === "listItem") lines.push("");
  };
  walk(content);
  return lines
    .map((line) => line.trim())
    .filter(Boolean)
    .join("\n")
    .slice(0, maxLength);
}
