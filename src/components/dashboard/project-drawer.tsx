"use client";

import * as React from "react";
import Link from "next/link";
import {
  ArrowUpRight,
  CalendarClock,
  ChevronRight,
  CircleAlert,
  Gauge,
  MapPin,
  Timer,
  Users,
} from "lucide-react";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { useDashboard } from "@/components/providers/dashboard-provider";
import { AvatarChip, AvatarStack } from "@/components/dashboard/avatar";
import { EtaTimeline } from "@/components/dashboard/eta-timeline";
import { ComparisonBar, ProgressBar } from "@/components/dashboard/progress";
import {
  MilestoneBadge,
  PriorityBadge,
  RagBadge,
  RecommendationBadge,
  SeverityBadge,
} from "@/components/dashboard/status-badge";
import { ExportButton } from "@/components/dashboard/export-button";
import { computeCapacityPlan, computeProjectMetrics } from "@/lib/calculations";
import { formatAHT, formatHours, formatPercent, formatSigned } from "@/lib/utils/format";
import { formatDate, formatDateTime } from "@/lib/utils/date";
import { cn } from "@/lib/utils";

export function ProjectDrawer({
  projectId,
  open,
  onOpenChange,
}: {
  projectId: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { model, alerts, getManagerHierarchy, employeesById } = useDashboard();
  const project = model.allProjects.find((candidate) => candidate.id === projectId);

  if (!project) {
    return (
      <Sheet open={open} onOpenChange={onOpenChange}>
        <SheetContent className="p-0">
          <SheetHeader>
            <SheetTitle>Project unavailable</SheetTitle>
            <SheetDescription>
              This project is not in the current dataset or has been filtered out.
            </SheetDescription>
          </SheetHeader>
        </SheetContent>
      </Sheet>
    );
  }

  const metric = computeProjectMetrics(
    project,
    model.allEmployees,
    model.asOfDate,
    model.assumptions,
  );
  const plan = computeCapacityPlan(project, metric, model.asOfDate, model.assumptions);
  const team = model.allEmployees.filter(
    (employee) => employee.currentProjectId === project.id && !employee.managerRole,
  );
  const hierarchy = getManagerHierarchy(project);
  const projectAlerts = alerts.filter((alert) => alert.projectId === project.id);
  const risk = metric.riskIndicators;

  const teamPeople = team.slice(0, 6).map((employee, index) => ({
    name: employee.name,
    tint: ["#c8e7d3", "#f3ddb7", "#d6ddf6", "#f4cdc9", "#d8ecdf", "#ead9f4"][index % 6],
  }));

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="w-full gap-0 bg-background p-0 sm:max-w-[600px]">
        <div className="border-b border-border/70 bg-card/60 px-4 pt-4 pb-3.5 pr-12">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="rounded-md border border-border/70 bg-muted/60 px-1.5 py-0.5 font-mono text-[9.5px] font-semibold text-muted-foreground">
              {project.code}
            </span>
            <RagBadge rag={metric.rag} />
            <PriorityBadge priority={project.priority} />
            <span className="ml-auto text-[9.5px] text-muted-foreground">
              Updated {formatDateTime(project.lastUpdated)}
            </span>
          </div>
          <SheetHeader className="mt-2 gap-1 p-0">
            <SheetTitle className="text-lg leading-tight">{project.name}</SheetTitle>
            <SheetDescription className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px]">
              <span>{project.client}</span>
              <span>·</span>
              <span>{project.businessUnit}</span>
              <span>·</span>
              <span>{project.workType}</span>
            </SheetDescription>
          </SheetHeader>
        </div>

        <div className="h-[calc(100svh-104px)] overflow-y-auto p-4">
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            <div className="rounded-xl border border-border/60 bg-card/60 p-2.5">
              <p className="text-[9px] font-semibold tracking-[0.1em] text-muted-foreground uppercase">
                Progress
              </p>
              <p className="metric-numeral mt-1 text-lg leading-none font-semibold">
                {formatPercent(metric.actualProgress, 0)}
              </p>
              <div className="mt-2">
                <ComparisonBar
                  planned={metric.plannedProgress}
                  actual={metric.actualProgress}
                  label="Project progress against plan"
                  size="sm"
                  showLabels={false}
                />
              </div>
              <p className="mt-1 text-[9px] text-muted-foreground">
                {formatPercent(metric.plannedProgress, 0)} planned
              </p>
            </div>
            <div className="rounded-xl border border-border/60 bg-card/60 p-2.5">
              <p className="text-[9px] font-semibold tracking-[0.1em] text-muted-foreground uppercase">
                Variance
              </p>
              <p
                className={cn(
                  "metric-numeral mt-1 text-lg leading-none font-semibold",
                  metric.scheduleVariance >= -0.03 ? "text-success" : "text-danger",
                )}
              >
                {formatSigned(metric.scheduleVariance * 100, 1)} pts
              </p>
              <p className="mt-1 text-[9px] text-muted-foreground">
                {metric.scheduleVariance >= 0 ? "ahead of plan" : "behind schedule"}
              </p>
            </div>
            <div className="rounded-xl border border-border/60 bg-card/60 p-2.5">
              <p className="text-[9px] font-semibold tracking-[0.1em] text-muted-foreground uppercase">
                Forecast ETA
              </p>
              <p className="mt-1 text-sm leading-none font-semibold">
                {formatDate(metric.projectedCompletion, { day: "2-digit", month: "short" })}
              </p>
              <p
                className={cn(
                  "mt-1 text-[9px]",
                  metric.delayDays > 0 ? "font-semibold text-danger" : "text-muted-foreground",
                )}
              >
                {metric.delayDays > 0 ? `+${metric.delayDays} days on ETA` : "within ETA"}
              </p>
            </div>
            <div className="rounded-xl border border-border/60 bg-card/60 p-2.5">
              <p className="text-[9px] font-semibold tracking-[0.1em] text-muted-foreground uppercase">
                AHT
              </p>
              <p className="metric-numeral mt-1 text-lg leading-none font-semibold">
                {formatAHT(project.actualAHT)}
              </p>
              <p
                className={cn(
                  "mt-1 text-[9px]",
                  metric.productivityVariance > 0.08
                    ? "font-semibold text-danger"
                    : "text-muted-foreground",
                )}
              >
                {formatSigned(metric.productivityVariance * 100, 1)}% vs {formatAHT(project.projectAHT)}
              </p>
            </div>
            <div className="rounded-xl border border-border/60 bg-card/60 p-2.5">
              <p className="text-[9px] font-semibold tracking-[0.1em] text-muted-foreground uppercase">
                Staffing
              </p>
              <p className="metric-numeral mt-1 text-lg leading-none font-semibold">
                {metric.totalHeadcount}
              </p>
              <p className="mt-1 text-[9px] text-muted-foreground">
                {metric.fteHeadcount} FTE · {metric.contractHeadcount} contract
              </p>
            </div>
            <div className="rounded-xl border border-border/60 bg-card/60 p-2.5">
              <p className="text-[9px] font-semibold tracking-[0.1em] text-muted-foreground uppercase">
                Utilisation
              </p>
              <p className="metric-numeral mt-1 text-lg leading-none font-semibold">
                {formatPercent(metric.utilization, 0)}
              </p>
              <div className="mt-2">
                <ProgressBar
                  value={metric.utilization}
                  label="Project utilisation"
                  size="sm"
                  tone={metric.utilization > 0.92 ? "warning" : "success"}
                />
              </div>
            </div>
          </div>

          <section className="mt-4 rounded-xl border border-border/60 bg-card/55 p-3">
            <div className="mb-3 flex items-center justify-between gap-2">
              <div>
                <h3 className="font-heading text-[12px] font-semibold">ETA tracking</h3>
                <p className="text-[9.5px] text-muted-foreground">
                  Plan rail, forecast rail and milestone positions.
                </p>
              </div>
              <span className="inline-flex items-center gap-1 text-[9.5px] text-muted-foreground">
                <CalendarClock className="size-3" /> {project.endDate}
              </span>
            </div>
            <EtaTimeline project={project} metric={metric} asOf={model.asOfDate} />
          </section>

          {risk.length > 0 ? (
            <section className="mt-3">
              <h3 className="mb-1.5 text-[9px] font-semibold tracking-[0.14em] text-muted-foreground uppercase">
                Why this status
              </h3>
              <div className="flex flex-wrap gap-1.5">
                {risk.map((indicator) => (
                  <span
                    key={indicator.id}
                    className={cn(
                      "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-medium",
                      indicator.severity === "critical"
                        ? "border-danger/30 bg-danger/8 text-danger"
                        : indicator.severity === "high"
                          ? "border-warning/40 bg-warning/12 text-foreground"
                          : "border-border bg-muted/50 text-muted-foreground",
                    )}
                  >
                    <CircleAlert className="size-2.5" />
                    {indicator.label}
                  </span>
                ))}
              </div>
            </section>
          ) : null}

          <section className="mt-3 rounded-xl border border-border/60 bg-card/55 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <Gauge className="size-3.5 text-primary" />
                <h3 className="font-heading text-[12px] font-semibold">Capacity recommendation</h3>
              </div>
              <RecommendationBadge recommendation={plan.recommendation} />
            </div>
            <div className="mt-2 grid grid-cols-3 gap-2 text-center">
              <div className="rounded-lg bg-muted/40 py-1.5">
                <p className="text-[8.5px] text-muted-foreground uppercase">Required</p>
                <p className="metric-numeral text-[12px] font-semibold">{plan.requiredFte.toFixed(1)} FTE</p>
              </div>
              <div className="rounded-lg bg-muted/40 py-1.5">
                <p className="text-[8.5px] text-muted-foreground uppercase">Allocated</p>
                <p className="metric-numeral text-[12px] font-semibold">{plan.allocatedFte.toFixed(1)} FTE</p>
              </div>
              <div className="rounded-lg bg-muted/40 py-1.5">
                <p className="text-[8.5px] text-muted-foreground uppercase">Confidence</p>
                <p className="metric-numeral text-[12px] font-semibold">{plan.confidence}%</p>
              </div>
            </div>
            <p className="mt-2 text-[10.5px] leading-relaxed text-muted-foreground">{plan.rationale}</p>
            <div className="mt-2 flex items-center justify-between text-[9.5px] text-muted-foreground">
              <span>
                {formatHours(plan.remainingHours)} effort · {plan.workingDaysLeft} productive days
              </span>
              <Link href="/capacity" className="inline-flex items-center gap-0.5 font-semibold text-primary">
                Simulate <ArrowUpRight className="size-2.5" />
              </Link>
            </div>
          </section>

          <section className="mt-4">
            <div className="mb-2 flex items-center justify-between">
              <h3 className="font-heading text-[12px] font-semibold">Milestones</h3>
              <span className="text-[9.5px] text-muted-foreground">
                {project.milestones.filter((milestone) => milestone.status === "complete").length}/
                {project.milestones.length} complete
              </span>
            </div>
            <div className="space-y-1">
              {project.milestones.map((milestone) => (
                <div
                  key={milestone.id}
                  className="flex items-center gap-2 rounded-lg border border-border/50 bg-card/45 px-2.5 py-2"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <p className="text-[11px] font-medium">{milestone.name}</p>
                      <MilestoneBadge status={milestone.status} />
                    </div>
                    <p className="mt-0.5 text-[9.5px] text-muted-foreground">
                      Due {formatDate(milestone.dueDate)} · {formatPercent(milestone.progress, 0)} complete
                    </p>
                  </div>
                  <div className="w-20">
                    <ProgressBar
                      value={milestone.progress}
                      label={`${milestone.name} progress`}
                      size="sm"
                      tone={
                        milestone.status === "missed"
                          ? "danger"
                          : milestone.status === "complete"
                            ? "success"
                            : "primary"
                      }
                    />
                  </div>
                </div>
              ))}
            </div>
          </section>

          <section className="mt-4">
            <div className="mb-2 flex items-center justify-between">
              <h3 className="font-heading text-[12px] font-semibold">Delivery team</h3>
              <Link href="/employees" className="inline-flex items-center gap-0.5 text-[9.5px] font-semibold text-primary">
                Directory <ChevronRight className="size-2.5" />
              </Link>
            </div>
            <div className="flex items-center gap-3 rounded-xl border border-border/60 bg-card/55 p-3">
              <AvatarStack people={teamPeople} max={5} />
              <div className="min-w-0 flex-1">
                <p className="text-[11px] font-medium">
                  {team.length} people · {plan.allocatedFte.toFixed(1)} weighted FTE
                </p>
                <p className="mt-0.5 flex items-center gap-1 truncate text-[9.5px] text-muted-foreground">
                  <MapPin className="size-2.5" />{" "}
                  {[...new Set(team.map((employee) => employee.location))].slice(0, 3).join(" · ")}
                </p>
              </div>
              <Users className="size-4 text-muted-foreground/40" />
            </div>
            <div className="mt-1.5 grid grid-cols-2 gap-1.5">
              {team.slice(0, 6).map((employee) => (
                <div
                  key={employee.id}
                  className="flex items-center gap-2 rounded-lg border border-border/50 bg-card/40 px-2 py-1.5"
                >
                  <AvatarChip
                    name={employee.name}
                    tint={["#c8e7d3", "#f3ddb7", "#d6ddf6", "#f4cdc9", "#d8ecdf", "#ead9f4"][
                      Number(employee.id.replace(/\D/g, "")) % 6
                    ]}
                    size="xs"
                  />
                  <div className="min-w-0">
                    <p className="truncate text-[10px] font-medium">{employee.name}</p>
                    <p className="truncate text-[8.5px] text-muted-foreground">
                      {employee.designation} · {employee.allocationPercent}%
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </section>

          <section className="mt-4">
            <h3 className="mb-2 font-heading text-[12px] font-semibold">Management line</h3>
            <div className="grid grid-cols-2 gap-1.5">
              {hierarchy.map(({ role, manager }) => {
                const employee = manager ? employeesById.get(manager.employeeId) : null;
                return (
                  <div
                    key={role}
                    className="flex items-center gap-2 rounded-lg border border-border/50 bg-card/45 px-2 py-1.5"
                  >
                    {manager ? (
                      <AvatarChip name={manager.name} tint={manager.avatarTint} size="xs" />
                    ) : null}
                    <div className="min-w-0">
                      <p className="truncate text-[10px] font-medium">{manager?.name ?? "Unassigned"}</p>
                      <p className="truncate text-[8.5px] text-muted-foreground">
                        {role} · {employee?.location ?? "—"}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          <section className="mt-4">
            <div className="mb-2 flex items-center justify-between">
              <h3 className="font-heading text-[12px] font-semibold">Signals on this project</h3>
              <Link href={`/alerts?project=${project.id}`} className="text-[9.5px] font-semibold text-primary">
                Alert centre
              </Link>
            </div>
            {projectAlerts.length === 0 ? (
              <p className="rounded-lg border border-dashed border-border/70 px-3 py-3 text-[10.5px] text-muted-foreground">
                No open signals for this project in the current scope.
              </p>
            ) : (
              <div className="space-y-1">
                {projectAlerts.slice(0, 4).map((alert) => (
                  <Link
                    key={alert.id}
                    href={`/alerts?alert=${alert.id}`}
                    className="flex items-center gap-2 rounded-lg border border-border/50 bg-card/45 px-2 py-1.5 hover:border-primary/25"
                  >
                    <SeverityBadge severity={alert.severity} showLabel={false} />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[10.5px] font-medium">{alert.title}</p>
                      <p className="truncate text-[8.5px] text-muted-foreground">
                        {alert.owner} · {alert.metric}
                      </p>
                    </div>
                    <ChevronRight className="size-3 text-muted-foreground/50" />
                  </Link>
                ))}
              </div>
            )}
          </section>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-3">
            <ExportButton
              filename={`${project.code.toLowerCase()}-milestones.csv`}
              label="Export milestones"
              size="sm"
              rows={project.milestones.map((milestone) => ({
                project: project.code,
                milestone: milestone.name,
                due_date: milestone.dueDate,
                status: milestone.status,
                progress: formatPercent(milestone.progress, 0),
              }))}
            />
            <div className="flex items-center gap-2">
              <Link
                href="/capacity"
                className="inline-flex h-8 items-center gap-1 rounded-lg border border-border bg-background px-2.5 text-[11px] font-medium hover:bg-muted"
              >
                <Timer className="size-3" /> Capacity planner
              </Link>
              <Link
                href={`/productivity?project=${project.id}`}
                className="inline-flex h-8 items-center gap-1 rounded-lg bg-primary px-2.5 text-[11px] font-medium text-primary-foreground hover:bg-primary/90"
              >
                Analytics <ArrowUpRight className="size-3" />
              </Link>
            </div>
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}
