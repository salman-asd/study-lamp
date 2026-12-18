"use client";

import * as React from "react";
import { Focus, List, Maximize2, Minus, Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { reconcileRoadmapProgress } from "@/lib/roadmapGoalUtils";
import { resolveStepStatus, stepKey } from "@/lib/roadmapModel";
import { layoutRoadmapMap, type RoadmapMapNode } from "@/lib/roadmapMapLayout";
import type { LearningRoadmap, RoadmapProgress, RoadmapStep, RoadmapStepStatus } from "@/types";

const MIN_SCALE = 0.22;
const MAX_SCALE = 3;
const STATUSES: RoadmapStepStatus[] = ["todo", "learning", "done", "skipped"];
const STATUS_LABEL: Record<RoadmapStepStatus, string> = {
  todo: "Not started",
  learning: "Learning",
  done: "Done",
  skipped: "Skipped",
};

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function truncateText(value: string, maxChars: number): string {
  const text = value.trim();
  if (text.length <= maxChars) return text;
  return `${text.slice(0, Math.max(1, maxChars - 1)).trimEnd()}…`;
}

function nodeColors(status: RoadmapStepStatus): { fill: string; stroke: string; text: string } {
  if (status === "done") {
    return {
      fill: "hsl(var(--primary))",
      stroke: "hsl(var(--primary))",
      text: "hsl(var(--primary-foreground))",
    };
  }
  if (status === "learning") {
    return {
      fill: "hsl(var(--accent) / 0.14)",
      stroke: "hsl(var(--accent))",
      text: "hsl(var(--foreground))",
    };
  }
  if (status === "skipped") {
    return {
      fill: "hsl(var(--muted))",
      stroke: "hsl(var(--border))",
      text: "hsl(var(--muted-foreground))",
    };
  }
  return {
    fill: "hsl(var(--card))",
    stroke: "hsl(var(--border))",
    text: "hsl(var(--foreground))",
  };
}

function edgePath(from: RoadmapMapNode, to: RoadmapMapNode): string {
  if (to.x > from.x + from.w) {
    const sx = from.x + from.w;
    const sy = from.y + from.h / 2;
    const tx = to.x;
    const ty = to.y + to.h / 2;
    const mid = (sx + tx) / 2;
    return `M ${sx} ${sy} C ${mid} ${sy}, ${mid} ${ty}, ${tx} ${ty}`;
  }
  const sx = from.x + from.w / 2;
  const sy = from.y + from.h;
  const tx = to.x + to.w / 2;
  const ty = to.y;
  const bend = Math.max(16, (ty - sy) / 2);
  return `M ${sx} ${sy} C ${sx} ${sy + bend}, ${tx} ${ty - bend}, ${tx} ${ty}`;
}

export function RoadmapMapView({
  roadmap,
  progress,
  pendingKey,
  onSetStatus,
  onOpenStep,
  onShowOutline,
}: {
  roadmap: LearningRoadmap;
  progress: RoadmapProgress | null;
  pendingKey: string | null;
  onSetStatus: (step: RoadmapStep, status: RoadmapStepStatus) => Promise<void>;
  onOpenStep: (step: RoadmapStep) => void;
  onShowOutline: () => void;
}) {
  const markerId = `map-arrow-${React.useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const effectiveProgress = React.useMemo(
    () => reconcileRoadmapProgress(roadmap, progress ?? null),
    [roadmap, progress]
  );
  const [collapsed, setCollapsed] = React.useState<Set<string>>(() => new Set());
  const [selectedId, setSelectedId] = React.useState<string | null>(null);
  const containerRef = React.useRef<HTMLDivElement | null>(null);
  const [viewport, setViewport] = React.useState({ w: 800, h: 520 });
  const [view, setView] = React.useState({ x: 0, y: 0, k: 1 });

  const layout = React.useMemo(
    () =>
      layoutRoadmapMap(roadmap.phases, roadmap.steps, {
        collapsedPhaseIds: Array.from(collapsed),
      }),
    [roadmap.phases, roadmap.steps, collapsed]
  );

  const stepById = React.useMemo(() => {
    const map = new Map<string, { step: RoadmapStep; index: number }>();
    roadmap.steps.forEach((step, index) => map.set(stepKey(step), { step, index }));
    return map;
  }, [roadmap.steps]);

  const nodeById = React.useMemo(() => {
    const map = new Map<string, RoadmapMapNode>();
    for (const node of layout.nodes) map.set(node.id, node);
    return map;
  }, [layout.nodes]);

  const currentKey = React.useMemo(() => {
    const step = roadmap.steps[effectiveProgress.currentStepIndex] ?? roadmap.steps[0] ?? null;
    return step ? stepKey(step) : null;
  }, [roadmap.steps, effectiveProgress.currentStepIndex]);

  const fit = React.useCallback(() => {
    const el = containerRef.current;
    if (!el) return;
    const width = el.clientWidth || 800;
    const height = el.clientHeight || 520;
    const k = clamp(
      Math.min(width / layout.size.width, height / layout.size.height) * 0.92,
      MIN_SCALE,
      1.5
    );
    setView({
      k,
      x: (width - layout.size.width * k) / 2,
      y: (height - layout.size.height * k) / 2,
    });
  }, [layout.size.width, layout.size.height]);

  React.useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    let shouldFit = true;
    const update = () => {
      const width = el.clientWidth || 800;
      const height = el.clientHeight || 520;
      setViewport({ w: width, h: height });
      if (shouldFit) {
        shouldFit = false;
        const k = clamp(
          Math.min(width / layout.size.width, height / layout.size.height) * 0.92,
          MIN_SCALE,
          1.5
        );
        setView({
          k,
          x: (width - layout.size.width * k) / 2,
          y: (height - layout.size.height * k) / 2,
        });
      }
    };
    const observer = new ResizeObserver(update);
    observer.observe(el);
    const raf = requestAnimationFrame(update);
    return () => {
      cancelAnimationFrame(raf);
      observer.disconnect();
    };
  }, [layout.size.width, layout.size.height]);

  const zoomAt = React.useCallback((px: number, py: number, factor: number) => {
    setView((prev) => {
      const nextK = clamp(prev.k * factor, MIN_SCALE, MAX_SCALE);
      const ratio = nextK / prev.k;
      return {
        k: nextK,
        x: px - (px - prev.x) * ratio,
        y: py - (py - prev.y) * ratio,
      };
    });
  }, []);

  React.useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const rect = el.getBoundingClientRect();
      const px = event.clientX - rect.left;
      const py = event.clientY - rect.top;
      const factor = clamp(Math.exp(-event.deltaY * 0.0015), 0.65, 1.4);
      zoomAt(px, py, factor);
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [zoomAt]);

  const pointersRef = React.useRef(new Map<number, { x: number; y: number }>());
  const dragRef = React.useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    viewX: number;
    viewY: number;
  } | null>(null);
  const pinchRef = React.useRef<{
    distance: number;
    midX: number;
    midY: number;
    k: number;
    x: number;
    y: number;
  } | null>(null);

  function isInteractiveTarget(target: EventTarget | null): boolean {
    if (!(target instanceof Element)) return false;
    return !!target.closest("[data-map-node],[data-map-interactive],button,a,input,select,textarea");
  }

  function handlePointerDown(event: React.PointerEvent<HTMLDivElement>) {
    if (isInteractiveTarget(event.target)) return;
    const el = containerRef.current;
    if (!el) return;
    if (event.pointerType === "mouse" && event.button !== 0) return;
    pointersRef.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    try {
      el.setPointerCapture(event.pointerId);
    } catch {
      // Pointer capture is best-effort (unsupported in some embedded browsers).
    }
    if (pointersRef.current.size === 1) {
      dragRef.current = {
        pointerId: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        viewX: view.x,
        viewY: view.y,
      };
      pinchRef.current = null;
    } else if (pointersRef.current.size === 2) {
      dragRef.current = null;
      const points = Array.from(pointersRef.current.values());
      const rect = el.getBoundingClientRect();
      const dx = points[0].x - points[1].x;
      const dy = points[0].y - points[1].y;
      pinchRef.current = {
        distance: Math.max(1, Math.hypot(dx, dy)),
        midX: (points[0].x + points[1].x) / 2 - rect.left,
        midY: (points[0].y + points[1].y) / 2 - rect.top,
        k: view.k,
        x: view.x,
        y: view.y,
      };
    }
  }

  function handlePointerMove(event: React.PointerEvent<HTMLDivElement>) {
    const tracked = pointersRef.current;
    if (!tracked.has(event.pointerId)) return;
    tracked.set(event.pointerId, { x: event.clientX, y: event.clientY });
    const el = containerRef.current;
    if (!el) return;
    if (tracked.size >= 2 && pinchRef.current) {
      const points = Array.from(tracked.values());
      const rect = el.getBoundingClientRect();
      const dx = points[0].x - points[1].x;
      const dy = points[0].y - points[1].y;
      const distance = Math.max(1, Math.hypot(dx, dy));
      const midX = (points[0].x + points[1].x) / 2 - rect.left;
      const midY = (points[0].y + points[1].y) / 2 - rect.top;
      const pinch = pinchRef.current;
      const nextK = clamp(pinch.k * (distance / pinch.distance), MIN_SCALE, MAX_SCALE);
      const worldX = (pinch.midX - pinch.x) / pinch.k;
      const worldY = (pinch.midY - pinch.y) / pinch.k;
      setView({ k: nextK, x: midX - worldX * nextK, y: midY - worldY * nextK });
      return;
    }
    const drag = dragRef.current;
    if (drag && drag.pointerId === event.pointerId) {
      setView({
        k: view.k,
        x: drag.viewX + (event.clientX - drag.startX),
        y: drag.viewY + (event.clientY - drag.startY),
      });
    }
  }

  function endPointer(event: React.PointerEvent<HTMLDivElement>) {
    pointersRef.current.delete(event.pointerId);
    if (pointersRef.current.size < 2) pinchRef.current = null;
    if (dragRef.current?.pointerId === event.pointerId) dragRef.current = null;
    try {
      containerRef.current?.releasePointerCapture(event.pointerId);
    } catch {
      // Ignore if capture was never acquired.
    }
  }

  function togglePhase(phaseId: string) {
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(phaseId)) next.delete(phaseId);
      else next.add(phaseId);
      return next;
    });
  }

  function focusStep(stepId: string | null) {
    if (!stepId) return;
    const node = nodeById.get(stepId);
    const el = containerRef.current;
    if (!node || !el) return;
    const width = el.clientWidth || 800;
    const height = el.clientHeight || 520;
    const k = clamp(Math.max(view.k, 1.05), 0.8, 1.6);
    setView({
      k,
      x: width / 2 - (node.x + node.w / 2) * k,
      y: height / 2 - (node.y + node.h / 2) * k,
    });
    el.scrollIntoView({ behavior: "smooth", block: "center" });
  }

  const selectedNode = selectedId ? nodeById.get(selectedId) ?? null : null;
  const selectedEntry = selectedId ? stepById.get(selectedId) ?? null : null;
  const selectedStep = selectedEntry?.step ?? null;
  const selectedStatus = selectedStep ? resolveStepStatus(selectedStep, effectiveProgress) : "todo";

  const miniScale = Math.min(120 / layout.size.width, 140 / layout.size.height);
  const miniWidth = Math.max(40, layout.size.width * miniScale);
  const miniHeight = Math.max(40, layout.size.height * miniScale);
  const viewportWorld = {
    x: -view.x / view.k,
    y: -view.y / view.k,
    w: viewport.w / view.k,
    h: viewport.h / view.k,
  };

  return (
    <div
      ref={containerRef}
      className="relative h-[64vh] min-h-[420px] w-full touch-none overflow-hidden rounded-xl border border-border bg-card/60 sm:h-[620px]"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={endPointer}
      onPointerCancel={endPointer}
      role="application"
      aria-label="Interactive map of your roadmap. Drag to pan, scroll to zoom."
    >
      <svg className="h-full w-full cursor-grab active:cursor-grabbing select-none" aria-hidden="true">
        <defs>
          <marker
            id={markerId}
            viewBox="0 0 10 10"
            refX="9"
            refY="5"
            markerWidth="6"
            markerHeight="6"
            orient="auto-start-reverse"
          >
            <path d="M 0 0 L 10 5 L 0 10 z" fill="hsl(var(--muted-foreground))" />
          </marker>
        </defs>
        <g transform={`translate(${view.x} ${view.y}) scale(${view.k})`}>
          {layout.bands.map((band) => {
            const labelW = Math.max(60, layout.nodes[0] ? layout.nodes[0].x - 26 : 100);
            const labelH = band.collapsed ? band.h : Math.min(band.h, 54);
            const labelMax = band.collapsed ? 18 : 12;
            return (
              <g key={band.phaseId}>
                <rect
                  x={0}
                  y={band.y}
                  width={layout.size.width}
                  height={band.h}
                  rx={14}
                  fill={band.collapsed ? "hsl(var(--muted) / 0.5)" : "hsl(var(--muted) / 0.28)"}
                  stroke="hsl(var(--border) / 0.7)"
                  strokeWidth={1}
                />
                <g
                  data-map-interactive
                  role="button"
                  tabIndex={0}
                  aria-label={`${band.collapsed ? "Expand" : "Collapse"} phase ${band.title}`}
                  onClick={() => togglePhase(band.phaseId)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      togglePhase(band.phaseId);
                    }
                  }}
                  className="cursor-pointer outline-none"
                >
                  <rect
                    x={8}
                    y={band.y + 6}
                    width={labelW}
                    height={Math.max(28, labelH - 12)}
                    rx={8}
                    fill="transparent"
                  />
                  <text
                    x={16}
                    y={band.y + (band.collapsed ? band.h / 2 : 20)}
                    dominantBaseline="middle"
                    fontSize={11}
                    fontWeight={700}
                    fill="hsl(var(--foreground))"
                  >
                    {band.collapsed ? "▸" : "▾"} {truncateText(band.title, labelMax)}
                  </text>
                  {band.collapsed ? (
                    <text
                      x={16}
                      y={band.y + band.h / 2 + 13}
                      dominantBaseline="middle"
                      fontSize={9.5}
                      fill="hsl(var(--muted-foreground))"
                    >
                      {band.stepCount} step{band.stepCount === 1 ? "" : "s"} collapsed
                    </text>
                  ) : (
                    <text
                      x={16}
                      y={band.y + 36}
                      dominantBaseline="middle"
                      fontSize={9.5}
                      fill="hsl(var(--muted-foreground))"
                    >
                      {band.stepCount} step{band.stepCount === 1 ? "" : "s"}
                    </text>
                  )}
                </g>
              </g>
            );
          })}

          {layout.edges.map((edge, index) => {
            const from = nodeById.get(edge.from);
            const to = nodeById.get(edge.to);
            if (!from || !to) return null;
            return (
              <path
                key={`${edge.from}-${edge.to}-${index}`}
                d={edgePath(from, to)}
                fill="none"
                stroke="hsl(var(--muted-foreground) / 0.55)"
                strokeWidth={1.5}
                markerEnd={`url(#${markerId})`}
              />
            );
          })}

          {layout.nodes.map((node) => {
            const entry = stepById.get(node.id);
            const step = entry?.step;
            const status = step ? resolveStepStatus(step, effectiveProgress) : "todo";
            const colors = nodeColors(status);
            const active = node.id === selectedId;
            const current = node.id === currentKey;
            const isChild = node.lane === "child";
            const skipped = status === "skipped";
            const fontSize = isChild ? 10 : 11.5;
            const maxChars = Math.max(8, Math.floor((node.w - (status === "done" ? 44 : 28)) / (fontSize * 0.58)));
            const nodeLabel = `Step ${(entry?.index ?? 0) + 1}, ${node.title}, ${STATUS_LABEL[status]}${
              typeof step?.estHours === "number" ? `, ${step.estHours} hours` : ""
            }`;
            return (
              <g
                key={node.id}
                data-map-node
                data-step-key={node.id}
                transform={`translate(${node.x} ${node.y})`}
                role="button"
                tabIndex={0}
                aria-label={nodeLabel}
                className="cursor-pointer outline-none"
                onClick={(event) => {
                  event.stopPropagation();
                  setSelectedId(node.id);
                }}
                onKeyDown={(event) => {
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    setSelectedId(node.id);
                  }
                }}
              >
                {current && (
                  <rect
                    x={-5}
                    y={-5}
                    width={node.w + 10}
                    height={node.h + 10}
                    rx={isChild ? 9 : 14}
                    fill="none"
                    stroke="hsl(var(--primary))"
                    strokeWidth={2}
                    strokeDasharray="5 3"
                  />
                )}
                {active && (
                  <rect
                    x={-2}
                    y={-2}
                    width={node.w + 4}
                    height={node.h + 4}
                    rx={isChild ? 8 : 12}
                    fill="none"
                    stroke="hsl(var(--accent))"
                    strokeWidth={2.5}
                  />
                )}

                {node.kind === "checkpoint" && !isChild ? (
                  <polygon
                    points={`${node.w / 2},0 ${node.w},${node.h / 2} ${node.w / 2},${node.h} 0,${node.h / 2}`}
                    fill={colors.fill}
                    stroke={colors.stroke}
                    strokeWidth={1.5}
                  />
                ) : (
                  <>
                    <rect
                      x={0}
                      y={0}
                      width={node.w}
                      height={node.h}
                      rx={isChild ? 7 : 10}
                      fill={colors.fill}
                      stroke={colors.stroke}
                      strokeWidth={node.kind === "project" && !isChild ? 2.5 : 1.5}
                    />
                    {node.kind === "project" && !isChild && (
                      <rect
                        x={4}
                        y={4}
                        width={node.w - 8}
                        height={node.h - 8}
                        rx={7}
                        fill="none"
                        stroke={colors.stroke}
                        strokeWidth={1}
                        opacity={0.65}
                      />
                    )}
                  </>
                )}

                <text
                  x={isChild ? 10 : node.kind === "checkpoint" ? node.w / 2 : 14}
                  y={node.h / 2 + 0.5}
                  dominantBaseline="middle"
                  textAnchor={node.kind === "checkpoint" && !isChild ? "middle" : "start"}
                  fontSize={fontSize}
                  fontWeight={600}
                  fill={colors.text}
                  textDecoration={skipped ? "line-through" : undefined}
                >
                  {truncateText(node.title, node.kind === "checkpoint" && !isChild ? maxChars - 6 : maxChars)}
                </text>

                {status === "done" && !isChild && (
                  <text
                    x={node.w - 15}
                    y={node.h / 2 + 0.5}
                    dominantBaseline="middle"
                    textAnchor="middle"
                    fontSize={13}
                    fontWeight={700}
                    fill={colors.text}
                  >
                    ✓
                  </text>
                )}
                {status === "done" && isChild && (
                  <text
                    x={node.w - 12}
                    y={node.h / 2 + 0.5}
                    dominantBaseline="middle"
                    textAnchor="middle"
                    fontSize={11}
                    fontWeight={700}
                    fill={colors.text}
                  >
                    ✓
                  </text>
                )}
                {node.optional && (
                  <title>{`${node.title} (optional)`}</title>
                )}
              </g>
            );
          })}
        </g>
      </svg>

      <div className="pointer-events-none absolute left-2 top-2 z-10 flex max-w-[calc(100%-1rem)] flex-wrap gap-1.5">
        <div className="pointer-events-auto flex flex-wrap gap-1.5 rounded-lg border border-border bg-card/95 p-1.5 shadow-sm" data-map-interactive>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-7 px-2 text-xs"
            disabled={!currentKey || !nodeById.has(currentKey)}
            onClick={() => focusStep(currentKey)}
          >
            <Focus className="mr-1 h-3.5 w-3.5" /> Focus current
          </Button>
          <Button type="button" size="sm" variant="outline" className="h-7 px-2 text-xs" onClick={fit}>
            <Maximize2 className="mr-1 h-3.5 w-3.5" /> Fit
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-7 w-7 px-0"
            aria-label="Zoom out"
            onClick={() => zoomAt(viewport.w / 2, viewport.h / 2, 1 / 1.2)}
          >
            <Minus className="h-3.5 w-3.5" />
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-7 w-7 px-0"
            aria-label="Zoom in"
            onClick={() => zoomAt(viewport.w / 2, viewport.h / 2, 1.2)}
          >
            <Plus className="h-3.5 w-3.5" />
          </Button>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="h-7 px-2 text-xs"
            onClick={onShowOutline}
          >
            <List className="mr-1 h-3.5 w-3.5" /> Outline
          </Button>
        </div>
      </div>

      <div className="pointer-events-none absolute bottom-3 right-3 hidden sm:block" aria-hidden="true">
        <svg
          width={miniWidth}
          height={miniHeight}
          viewBox={`0 0 ${layout.size.width} ${layout.size.height}`}
          className="rounded-md border border-border bg-card/95 shadow-sm"
        >
          {layout.bands.map((band) => (
            <rect
              key={band.phaseId}
              x={0}
              y={band.y}
              width={layout.size.width}
              height={band.h}
              rx={10}
              fill="hsl(var(--muted) / 0.5)"
            />
          ))}
          {layout.nodes.map((node) => (
            <rect
              key={node.id}
              x={node.x}
              y={node.y}
              width={node.w}
              height={node.h}
              rx={4}
              fill={node.id === currentKey ? "hsl(var(--primary))" : "hsl(var(--muted-foreground) / 0.45)"}
            />
          ))}
          <rect
            x={viewportWorld.x}
            y={viewportWorld.y}
            width={viewportWorld.w}
            height={viewportWorld.h}
            fill="hsl(var(--accent) / 0.12)"
            stroke="hsl(var(--accent))"
            strokeWidth={Math.max(2, layout.size.width / 60)}
          />
        </svg>
      </div>

      {selectedNode && selectedStep && (
        <div
          data-map-interactive
          className="absolute bottom-3 left-3 right-3 z-10 flex flex-wrap items-center gap-2 rounded-lg border border-border bg-card/95 p-2 text-xs shadow-lg sm:right-auto sm:max-w-xl"
        >
          <span className="max-w-[9rem] truncate font-semibold" title={selectedNode.title}>
            {selectedNode.title}
          </span>
          <div className="flex flex-wrap gap-1" role="group" aria-label="Step status">
            {STATUSES.map((nextStatus) => (
              <Button
                key={nextStatus}
                type="button"
                size="sm"
                variant={selectedStatus === nextStatus ? "default" : "outline"}
                className="h-7 px-2 text-[11px]"
                disabled={pendingKey === selectedNode.id}
                aria-pressed={selectedStatus === nextStatus}
                onClick={() => void onSetStatus(selectedStep, nextStatus)}
              >
                {STATUS_LABEL[nextStatus]}
              </Button>
            ))}
          </div>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-7 px-2 text-[11px]"
            onClick={() => onOpenStep(selectedStep)}
          >
            Open step
          </Button>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="ml-auto h-7 w-7 px-0"
            aria-label="Close node actions"
            onClick={() => setSelectedId(null)}
          >
            <X className="h-3.5 w-3.5" />
          </Button>
        </div>
      )}
    </div>
  );
}
