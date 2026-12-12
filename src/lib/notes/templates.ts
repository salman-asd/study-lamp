/**
 * Static note templates. Pure data/builders: no Firebase, no React.
 * Each build() returns a valid Tiptap JSON document.
 */
import { format } from "date-fns";

export interface NoteTemplateDefinition {
  id: string;
  name: string;
  description: string;
  icon: string;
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

export const NOTE_TEMPLATES: NoteTemplateDefinition[] = [
  {
    id: "general-study",
    name: "General Study Notes",
    description: "Topic, key ideas, questions and a summary.",
    icon: "📘",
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
];

export function findTemplate(id: string): NoteTemplateDefinition | undefined {
  return NOTE_TEMPLATES.find((template) => template.id === id);
}
