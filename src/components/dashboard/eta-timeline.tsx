import * as React from "react";
import { Flag, TimerReset } from "lucide-react";
import { diffDays, formatDate } from "@/lib/utils/date";
import { cn } from "@/lib/utils";
import type { Project, ProjectMetrics } from "@/types";

export function EtaTimeline({
  project,
  metric,
  asOf,
}: {
  project: Project;
  metric: ProjectMetrics;
  asOf: string;
}) {
  const start = project.startDate;
  const timelineEnd =
    metric.projectedCompletion > project.endDate
      ? metric.projectedCompletion
      : project.endDate;
  const total = Math.max(1, diffDays(start, timelineEnd));
  const planWidth = Math.min(100, (diffDays(start, project.endDate) / total) * 100);
  const forecastWidth = Math.min(100, (diffDays(start, metric.projectedCompletion) / total) * 100);
  const actualWidth = forecastWidth * Math.min(1, metric.actualProgress);
  const todayLeft = Math.min(100, Math.max(0, (diffDays(start, asOf) / total) * 100));
  const etaLeft = Math.min(100, Math.max(0, (diffDays(start, project.eta) / total) * 100));
  const projectedLeft = Math.min(100, Math.max(0, (diffDays(start, metric.projectedCompletion) / total) * 100));

  const milestoneColor: Record<string, string> = {
    complete: "bg-success",
    in_progress: "bg-info",
    pending: "bg-muted-foreground/40",
    missed: "bg-danger",
  };

  return (
    <div>
      <div
        role="img"
        aria-label={`Schedule from ${formatDate(start)} to ${formatDate(project.endDate)}. ETA ${formatDate(project.eta)}. Forecast completion ${formatDate(metric.projectedCompletion)}. Actual progress ${Math.round(metric.actualProgress * 100)} percent against ${Math.round(metric.plannedProgress * 100)} percent planned.`}
        className="space-y-2.5"
      >
        <div className="flex items-center gap-2">
          <span className="w-14 shrink-0 text-[9px] font-semibold tracking-[0.1em] text-muted-foreground uppercase">
            Plan
          </span>
          <div className="relative h-2.5 flex-1 rounded-full bg-muted shadow-[inset_0_1px_2px_var(--shadow-dark)]">
            <div
              className="absolute inset-y-0 left-0 rounded-full bg-muted-foreground/30"
              style={{ width: `${planWidth}%` }}
            />
            {project.milestones.map((milestone) => (
              <span
                key={milestone.id}
                title={`${milestone.name} · ${formatDate(milestone.dueDate)} · ${milestone.status.replaceAll("_", " ")}`}
                className={cn(
                  "absolute top-1/2 size-2 -translate-x-1/2 -translate-y-1/2 rounded-full ring-2 ring-card",
                  milestoneColor[milestone.status],
                )}
                style={{
                  left: `${Math.min(100, Math.max(0, (diffDays(start, milestone.dueDate) / total) * 100))}%`,
                }}
              />
            ))}
            <span
              title={`ETA ${formatDate(project.eta)}`}
              className="absolute top-1/2 size-3 -translate-x-1/2 -translate-y-1/2 rotate-45 rounded-[2px] border-2 border-card bg-warning"
              style={{ left: `${etaLeft}%` }}
            />
          </div>
        </div>

        <div className="flex items-center gap-2">
          <span className="w-14 shrink-0 text-[9px] font-semibold tracking-[0.1em] text-muted-foreground uppercase">
            Forecast
          </span>
          <div className="relative h-2.5 flex-1 rounded-full bg-muted shadow-[inset_0_1px_2px_var(--shadow-dark)]">
            <div
              className="absolute inset-y-0 left-0 rounded-full bg-primary/20"
              style={{ width: `${forecastWidth}%` }}
            />
            <div
              className="absolute inset-y-0 left-0 rounded-full bg-primary"
              style={{ width: `${actualWidth}%` }}
            />
            <span
              title={`Forecast completion ${formatDate(metric.projectedCompletion)}`}
              className="absolute top-1/2 size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-card bg-danger"
              style={{ left: `${projectedLeft}%` }}
            />
          </div>
        </div>

        <div className="relative flex items-center gap-2">
          <span className="w-14 shrink-0" />
          <div className="relative h-4 flex-1">
            <span
              className="absolute top-0 bottom-0 w-px bg-foreground/40"
              style={{ left: `${todayLeft}%` }}
            />
            <span
              className="absolute top-0 -translate-x-1/2 rounded-sm bg-foreground px-1 py-0.5 text-[8px] font-bold tracking-wide text-background uppercase"
              style={{ left: `${todayLeft}%` }}
            >
              Today
            </span>
          </div>
        </div>
      </div>

      <div className="mt-2 flex items-center justify-between gap-2 text-[9.5px] text-muted-foreground">
        <span className="inline-flex items-center gap-1">
          <Flag className="size-2.5" /> Start {formatDate(start, { day: "2-digit", month: "short" })}
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="size-2 rotate-45 bg-warning" /> ETA{" "}
          {formatDate(project.eta, { day: "2-digit", month: "short" })}
        </span>
        <span className="inline-flex items-center gap-1">
          <TimerReset className="size-2.5 text-danger" /> Forecast{" "}
          {formatDate(metric.projectedCompletion, { day: "2-digit", month: "short" })}
          {metric.delayDays > 0 ? ` (+${metric.delayDays}d)` : ""}
        </span>
      </div>
    </div>
  );
}
