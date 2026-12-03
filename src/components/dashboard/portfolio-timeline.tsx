"use client";

import * as React from "react";
import { RagBadge } from "@/components/dashboard/status-badge";
import { diffDays, formatDate, formatMonth } from "@/lib/utils/date";
import type { Project, ProjectMetrics } from "@/types";

export interface TimelineRow {
  project: Project;
  metric: ProjectMetrics;
}

export function PortfolioTimeline({
  rows,
  asOf,
  onSelect,
}: {
  rows: TimelineRow[];
  asOf: string;
  onSelect: (projectId: string) => void;
}) {
  const bounds = React.useMemo(() => {
    if (rows.length === 0) {
      return { start: asOf, end: asOf, total: 1 };
    }
    const starts = rows.map((row) => row.project.startDate).filter((d) => d && !Number.isNaN(new Date(d).getTime())).sort();
    const ends = rows
      .flatMap((row) => [row.project.endDate, row.project.eta, row.metric.projectedCompletion])
      .filter((d): d is string => Boolean(d) && !Number.isNaN(new Date(d as string).getTime()))
      .sort();
    const start = starts[0] || asOf;
    const end = ends[ends.length - 1] || start || asOf;
    const total = Math.max(1, diffDays(start, end) || 1);
    return { start, end, total };
  }, [rows, asOf]);

  const ticks = React.useMemo(() => {
    const count = 5;
    const startMs = new Date(`${bounds.start}T00:00:00Z`).getTime();
    const safeStartMs = Number.isFinite(startMs) ? startMs : Date.now();
    return Array.from({ length: count }, (_, index) => {
      const offset = Math.round((bounds.total / (count - 1)) * index);
      const d = new Date(safeStartMs + offset * 86_400_000);
      const iso = Number.isNaN(d.getTime()) ? bounds.start : d.toISOString().slice(0, 10);
      const label = iso ? formatMonth(iso) : "—";
      return { label, left: (index / (count - 1)) * 100 };
    });
  }, [bounds]);

  if (rows.length === 0) {
    return (
      <div className="grid h-40 place-items-center rounded-xl border border-dashed border-border/70 text-xs text-muted-foreground">
        No projects in this scope.
      </div>
    );
  }

  const pct = (value: number) =>
    Math.min(100, Math.max(0, (value / bounds.total) * 100));

  return (
    <div>
      <div className="mb-1 grid grid-cols-[minmax(140px,210px)_1fr_74px] items-center gap-3 px-3">
        <span className="text-[9px] font-semibold tracking-[0.12em] text-muted-foreground uppercase">
          Project
        </span>
        <div className="relative h-4">
          {ticks.map((tick, index) => (
            <span
              key={`${tick.label}-${index}`}
              className="absolute top-0 -translate-x-1/2 font-mono text-[8.5px] text-muted-foreground"
              style={{ left: `${tick.left}%` }}
            >
              {tick.label}
            </span>
          ))}
        </div>
        <span className="text-right text-[9px] font-semibold tracking-[0.12em] text-muted-foreground uppercase">
          Status
        </span>
      </div>

      <div className="divide-y divide-border/50 rounded-xl border border-border/60 bg-card/35">
        {rows.map(({ project, metric }) => {
          const planLeft = pct(diffDays(bounds.start, project.startDate));
          const planWidth = Math.max(
            1.5,
            pct(diffDays(project.startDate, project.endDate)) - planLeft,
          );
          const actualWidth = planWidth * Math.min(1, metric.actualProgress);
          const etaLeft = pct(diffDays(bounds.start, project.eta));
          const projectedLeft = pct(diffDays(bounds.start, metric.projectedCompletion));
          const todayLeft = pct(diffDays(bounds.start, asOf));

          return (
            <button
              key={project.id}
              type="button"
              onClick={() => onSelect(project.id)}
              className="group grid w-full grid-cols-[minmax(140px,210px)_1fr_74px] items-center gap-3 px-3 py-2 text-left transition-colors hover:bg-muted/40"
              aria-label={`Open ${project.code} ${project.name}. Actual ${Math.round(metric.actualProgress * 100)} percent, planned ${Math.round(metric.plannedProgress * 100)} percent, ETA ${formatDate(project.eta)}.`}
            >
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="font-mono text-[8.5px] text-muted-foreground">{project.code}</span>
                  <span className="truncate text-[10.5px] font-medium group-hover:text-primary">
                    {project.name}
                  </span>
                </div>
                <span className="text-[8.5px] text-muted-foreground">
                  {project.client} · {metric.totalHeadcount} people
                </span>
              </div>

              <div className="relative h-7">
                <div className="absolute inset-x-0 top-1/2 h-px bg-border" />
                <div
                  className="absolute top-1/2 h-2 -translate-y-1/2 rounded-full bg-muted-foreground/20"
                  style={{ left: `${planLeft}%`, width: `${planWidth}%` }}
                />
                <div
                  className="absolute top-1/2 h-2 -translate-y-1/2 rounded-full bg-primary/75"
                  style={{ left: `${planLeft}%`, width: `${actualWidth}%` }}
                />
                <span
                  title={`ETA ${formatDate(project.eta)}`}
                  className="absolute top-1/2 size-2 -translate-x-1/2 -translate-y-1/2 rotate-45 rounded-[1px] bg-warning ring-1 ring-card"
                  style={{ left: `${etaLeft}%` }}
                />
                <span
                  title={`Forecast ${formatDate(metric.projectedCompletion)}`}
                  className="absolute top-1/2 size-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-danger ring-1 ring-card"
                  style={{ left: `${projectedLeft}%` }}
                />
                <span
                  className="absolute top-0 bottom-0 w-px bg-foreground/30"
                  style={{ left: `${todayLeft}%` }}
                />
              </div>

              <div className="flex justify-end">
                <RagBadge rag={metric.rag} />
              </div>
            </button>
          );
        })}
      </div>

      <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[9px] text-muted-foreground">
        <span className="inline-flex items-center gap-1">
          <span className="h-1.5 w-4 rounded-full bg-primary/75" /> Actual progress
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="h-1.5 w-4 rounded-full bg-muted-foreground/20" /> Remaining plan
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="size-1.5 rotate-45 bg-warning" /> ETA
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="size-1.5 rounded-full bg-danger" /> Forecast
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="h-3 w-px bg-foreground/40" /> Today
        </span>
        <span className="ml-auto">
          Click any row to open the project detail drawer.
        </span>
      </div>
    </div>
  );
}
