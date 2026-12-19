/**
 * Pure diagram node-status helpers (IR4, v13.1).
 *
 * Only `nodeId -> status` is stored on the roadmapProgress document; labels
 * and descriptions are always read live from roadmap.sh (never persisted).
 */
import type { RoadmapStepStatus } from "@/types";

export const MAX_NODE_STATUSES = 200;
export const NODE_STATUSES: readonly RoadmapStepStatus[] = ["todo", "learning", "done", "skipped"];

export type NodeStatusMap = Record<string, RoadmapStepStatus>;

function isStatus(value: unknown): value is RoadmapStepStatus {
  return typeof value === "string" && (NODE_STATUSES as readonly string[]).includes(value);
}

/** Cleans untrusted input: valid statuses only, non-empty bounded ids, max 200. */
export function normalizeNodeStatuses(input: unknown): NodeStatusMap {
  if (!input || typeof input !== "object" || Array.isArray(input)) return {};
  const result: NodeStatusMap = {};
  let count = 0;
  for (const [rawId, rawStatus] of Object.entries(input as Record<string, unknown>)) {
    if (count >= MAX_NODE_STATUSES) break;
    const id = rawId.trim().slice(0, 200);
    if (!id || !isStatus(rawStatus)) continue;
    if (Object.prototype.hasOwnProperty.call(result, id)) continue;
    result[id] = rawStatus;
    count += 1;
  }
  return result;
}

/**
 * Sets one node's status. A new id at the 200 cap evicts the oldest entry
 * (deterministic insertion order) so the stored map never exceeds the cap.
 */
export function applyNodeStatus(
  nodes: NodeStatusMap | null | undefined,
  nodeId: string,
  status: RoadmapStepStatus,
  max: number = MAX_NODE_STATUSES,
): NodeStatusMap {
  const id = String(nodeId ?? "").trim().slice(0, 200);
  if (!id || !isStatus(status)) return normalizeNodeStatuses(nodes);
  const cap = Math.max(1, Math.min(MAX_NODE_STATUSES, Math.floor(max)));
  const next: NodeStatusMap = {};
  const entries = Object.entries(normalizeNodeStatuses(nodes)).filter(([key]) => key !== id);
  const limit = Object.prototype.hasOwnProperty.call(nodes ?? {}, id) ? cap : Math.max(0, cap - 1);
  // Evict the oldest insertion (newest-entry-at-end behavior) rather than the
  // newest entry when the map is already at the cap.
  for (const [key, value] of entries.slice(Math.max(0, entries.length - limit))) next[key] = value;
  next[id] = status;
  return next;
}

/** Drops node ids that no longer exist in the fetched roadmap graph. */
export function pruneNodeStatuses(
  nodes: NodeStatusMap | null | undefined,
  validNodeIds: Iterable<string>,
): NodeStatusMap {
  const valid = validNodeIds instanceof Set ? validNodeIds : new Set(validNodeIds);
  const result: NodeStatusMap = {};
  for (const [id, status] of Object.entries(normalizeNodeStatuses(nodes))) {
    if (valid.has(id)) result[id] = status;
  }
  return result;
}

export interface DiagramNodeProgress {
  done: number;
  total: number;
  percent: number;
}

/** Whole-diagram "% done" over the reference graph's visible node ids. */
export function diagramNodeProgress(
  nodeIds: Iterable<string>,
  nodes: NodeStatusMap | null | undefined,
): DiagramNodeProgress {
  const unique = new Set(nodeIds);
  const statuses = normalizeNodeStatuses(nodes);
  let done = 0;
  let total = 0;
  for (const id of unique) {
    total += 1;
    if (statuses[id] === "done") done += 1;
  }
  return { done, total, percent: total > 0 ? Math.round((done / total) * 100) : 0 };
}
