/**
 * Pure layout for the Roadmap "Map" view.
 *
 * Phases are vertical bands. Each phase has a main spine (required top-level
 * steps), a side lane for optional top-level steps, and small child chips
 * stacked under their parent step. No React / DOM imports so the layout can be
 * tested directly and rendered as plain SVG.
 */

import { groupByPhase, stepKey } from "@/lib/roadmapModel";
import type { RoadmapPhase, RoadmapStep, RoadmapStepKind } from "@/types";

export type RoadmapMapLane = "main" | "side" | "child";

export interface RoadmapMapNode {
  id: string;
  phaseId: string;
  title: string;
  kind: RoadmapStepKind;
  lane: RoadmapMapLane;
  x: number;
  y: number;
  w: number;
  h: number;
  optional: boolean;
  stepOrder: number;
  parentId?: string;
}

export interface RoadmapMapEdge {
  from: string;
  to: string;
}

export interface RoadmapMapBand {
  phaseId: string;
  title: string;
  y: number;
  h: number;
  collapsed: boolean;
  stepCount: number;
}

export interface RoadmapMapLayout {
  nodes: RoadmapMapNode[];
  edges: RoadmapMapEdge[];
  bands: RoadmapMapBand[];
  size: { width: number; height: number };
}

export interface RoadmapMapLayoutOptions {
  collapsedPhaseIds?: string[];
  padding?: number;
  nodeWidth?: number;
  nodeHeight?: number;
  childWidth?: number;
  childHeight?: number;
  rowGap?: number;
  childGap?: number;
  sideGap?: number;
  bandTop?: number;
  bandBottom?: number;
  bandGap?: number;
  collapsedBandHeight?: number;
  labelGutter?: number;
}

const DEFAULTS = {
  padding: 20,
  nodeWidth: 196,
  nodeHeight: 48,
  childWidth: 152,
  childHeight: 26,
  rowGap: 16,
  childGap: 6,
  sideGap: 64,
  bandTop: 32,
  bandBottom: 18,
  bandGap: 12,
  collapsedBandHeight: 46,
  labelGutter: 104,
};

function positive(value: number | undefined, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : fallback;
}

function nonNegative(value: number | undefined, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : fallback;
}

export function layoutRoadmapMap(
  phases: RoadmapPhase[] | undefined,
  steps: RoadmapStep[],
  options: RoadmapMapLayoutOptions = {}
): RoadmapMapLayout {
  const padding = nonNegative(options.padding, DEFAULTS.padding);
  const nodeWidth = positive(options.nodeWidth, DEFAULTS.nodeWidth);
  const nodeHeight = positive(options.nodeHeight, DEFAULTS.nodeHeight);
  const childWidth = positive(options.childWidth, DEFAULTS.childWidth);
  const childHeight = positive(options.childHeight, DEFAULTS.childHeight);
  const rowGap = nonNegative(options.rowGap, DEFAULTS.rowGap);
  const childGap = nonNegative(options.childGap, DEFAULTS.childGap);
  const sideGap = nonNegative(options.sideGap, DEFAULTS.sideGap);
  const bandTop = positive(options.bandTop, DEFAULTS.bandTop);
  const bandBottom = nonNegative(options.bandBottom, DEFAULTS.bandBottom);
  const bandGap = nonNegative(options.bandGap, DEFAULTS.bandGap);
  const collapsedBandHeight = positive(options.collapsedBandHeight, DEFAULTS.collapsedBandHeight);
  const labelGutter = positive(options.labelGutter, DEFAULTS.labelGutter);

  const collapsed = new Set(options.collapsedPhaseIds ?? []);
  const groups = groupByPhase({ phases, steps });
  const mainX = padding + labelGutter;
  const sideX = mainX + nodeWidth + sideGap;

  const visibleGroups = groups.filter((group) => !collapsed.has(group.id));
  const hasSideSteps = visibleGroups.some((group) => {
    const keys = new Set(group.steps.map((step) => stepKey(step)));
    return group.steps.some(
      (step) => step.optional && (!step.parentId || !keys.has(step.parentId))
    );
  });

  const width = (hasSideSteps ? sideX + nodeWidth : mainX + nodeWidth) + padding;
  const nodes: RoadmapMapNode[] = [];
  const edges: RoadmapMapEdge[] = [];
  const bands: RoadmapMapBand[] = [];

  function makeNode(
    step: RoadmapStep,
    groupId: string,
    lane: RoadmapMapLane,
    x: number,
    y: number,
    w: number,
    h: number,
    parentId?: string
  ): RoadmapMapNode {
    const node: RoadmapMapNode = {
      id: stepKey(step),
      phaseId: groupId,
      title: step.title || "Untitled step",
      kind: step.kind ?? "learn",
      lane,
      x,
      y,
      w,
      h,
      optional: !!step.optional,
      stepOrder: step.order,
    };
    if (parentId) node.parentId = parentId;
    nodes.push(node);
    return node;
  }

  let y = padding;

  for (const group of groups) {
    if (collapsed.has(group.id)) {
      bands.push({
        phaseId: group.id,
        title: group.title,
        y,
        h: collapsedBandHeight,
        collapsed: true,
        stepCount: group.steps.length,
      });
      y += collapsedBandHeight + bandGap;
      continue;
    }

    const bandY = y;
    const byKey = new Map<string, RoadmapStep>();
    for (const step of group.steps) byKey.set(stepKey(step), step);
    const childrenByParent = new Map<string, RoadmapStep[]>();
    const topLevel: RoadmapStep[] = [];

    for (const step of group.steps) {
      const parentKey = step.parentId;
      if (parentKey && byKey.has(parentKey)) {
        const list = childrenByParent.get(parentKey);
        if (list) list.push(step);
        else childrenByParent.set(parentKey, [step]);
      } else {
        topLevel.push(step);
      }
    }

    const mainTops = topLevel.filter((step) => !step.optional);
    const sideTops = topLevel.filter((step) => step.optional);

    function placeColumn(
      parent: RoadmapStep,
      x: number,
      lane: "main" | "side",
      startY: number
    ): { node: RoadmapMapNode; bottom: number } {
      const node = makeNode(parent, group.id, lane, x, startY, nodeWidth, nodeHeight);
      let cursor = startY + nodeHeight;
      const children = childrenByParent.get(stepKey(parent)) ?? [];
      for (const child of children) {
        cursor += childGap;
        const childNode = makeNode(
          child,
          group.id,
          "child",
          x + 12,
          cursor,
          childWidth,
          childHeight,
          node.id
        );
        edges.push({ from: node.id, to: childNode.id });
        cursor += childHeight;
      }
      return { node, bottom: cursor };
    }

    // Main spine: required top-level steps with their sub-topic chips below.
    let mainCursor = bandY + bandTop;
    let mainBottom = mainCursor;
    const mainNodes: RoadmapMapNode[] = [];
    for (let index = 0; index < mainTops.length; index += 1) {
      if (index > 0) mainCursor += rowGap;
      const placed = placeColumn(mainTops[index], mainX, "main", mainCursor);
      mainNodes.push(placed.node);
      mainCursor = placed.bottom;
      mainBottom = placed.bottom;
    }
    for (let index = 1; index < mainNodes.length; index += 1) {
      edges.push({ from: mainNodes[index - 1].id, to: mainNodes[index].id });
    }

    // Optional side lane, branching from the closest main step.
    let sideCursor = bandY + bandTop;
    let sideBottom = sideCursor;
    for (let index = 0; index < sideTops.length; index += 1) {
      if (index > 0) sideCursor += rowGap;
      const placed = placeColumn(sideTops[index], sideX, "side", sideCursor);
      sideCursor = placed.bottom;
      sideBottom = Math.max(sideBottom, placed.bottom);
      if (mainNodes.length > 0) {
        const branchFrom = mainNodes[Math.min(index, mainNodes.length - 1)];
        edges.push({ from: branchFrom.id, to: placed.node.id });
      }
    }

    const contentBottom = Math.max(mainBottom, sideBottom);
    const bandHeight = contentBottom - bandY + bandBottom;
    bands.push({
      phaseId: group.id,
      title: group.title,
      y: bandY,
      h: bandHeight,
      collapsed: false,
      stepCount: group.steps.length,
    });
    y = bandY + bandHeight + bandGap;
  }

  const lastBand = bands[bands.length - 1];
  const height = lastBand ? lastBand.y + lastBand.h + padding : padding * 2;

  return {
    nodes,
    edges,
    bands,
    size: { width, height },
  };
}
