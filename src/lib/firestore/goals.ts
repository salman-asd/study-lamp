import { addDoc, collection, deleteDoc, doc, limit, orderBy, query, serverTimestamp, updateDoc } from "@/lib/firestore/instrumented";
import { readDocs } from "@/lib/firestore/readThrough";
import { db } from "@/lib/firebase";
import type { Goal, GoalChecklistItem, PriorityLevel } from "@/types";
import { sanitizeGoalChecklist } from "@/lib/goalUtils";

const goalsCol = (uid: string) => collection(db, "users", uid, "goals");

/** Client-side generated doc id so a goal can be created in the same batch as its step link. */
export function newGoalId(uid: string): string {
  return doc(goalsCol(uid)).id;
}

export async function listGoals(uid: string): Promise<Goal[]> {
  const q = query(goalsCol(uid), orderBy("createdAt", "desc"), limit(500)); // safety cap; goals stay far below this
  const { data: snap } = await readDocs(q);
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }) as Goal);
}

export interface GoalInput {
  title: string;
  notes?: string;
  /** ISO date string ("YYYY-MM-DD") or null/undefined to leave it unset. */
  targetDate?: string | null;
  priority?: PriorityLevel;
  linkedPlaylists?: { id: string; title: string }[];
  linkedVideos?: { id: string; playlistId: string; playlistTitle: string; title: string }[];
  checklist?: GoalChecklistItem[];
}

/** Returns the new goal's id (so callers can ask Google Calendar sync about exactly this goal). */
export async function addGoal(uid: string, input: GoalInput): Promise<string> {
  const ref = await addDoc(goalsCol(uid), {
    title: input.title,
    notes: input.notes || "",
    targetDate: input.targetDate || null,
    priority: input.priority || null,
    linkedPlaylists: input.linkedPlaylists || [],
    linkedVideos: input.linkedVideos || [],
    checklist: sanitizeGoalChecklist(input.checklist ?? []),
    completed: false,
    completedAt: null,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  return ref.id;
}

/** Edits an existing goal's fields (title, notes, due date, priority, or
 *  linked playlist) without touching its completed state. */
export async function updateGoal(uid: string, goalId: string, patch: Partial<GoalInput>) {
  const data: Record<string, unknown> = { ...patch, updatedAt: serverTimestamp() };
  if (patch.checklist !== undefined) data.checklist = sanitizeGoalChecklist(patch.checklist);
  await updateDoc(doc(db, "users", uid, "goals", goalId), data);
}

export async function toggleGoal(uid: string, goalId: string, completed: boolean) {
  await updateDoc(doc(db, "users", uid, "goals", goalId), {
    completed,
    completedAt: completed ? serverTimestamp() : null,
    updatedAt: serverTimestamp(),
  });
}

export async function removeGoal(uid: string, goalId: string) {
  await deleteDoc(doc(db, "users", uid, "goals", goalId));
}
