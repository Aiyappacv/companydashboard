"use client";

import * as React from "react";
import Link from "next/link";
import {
  Activity,
  BadgeCheck,
  BriefcaseBusiness,
  ChartSpline,
  ChevronRight,
  CircleCheck,
  FileBarChart,
  FolderKanban,
  Gauge,
  OctagonAlert,
  Sparkles,
  TriangleAlert,
  Users,
  Zap,
  type LucideIcon,
} from "lucide-react";
import { useDashboard } from "@/components/providers/dashboard-provider";
import { KpiCard } from "@/components/dashboard/kpi-card";
import { ChartCard, PageHeader, Panel, SectionHeading } from "@/components/dashboard/page-header";
import { RagBadge, SeverityBadge, Dot } from "@/components/dashboard/status-badge";
import { Segmented } from "@/components/dashboard/segmented";
import { ExportButton } from "@/components/dashboard/export-button";
import { ComparisonBar } from "@/components/dashboard/progress";
import { ProgressChart } from "@/components/charts/progress-chart";
import { WorkforceDonut } from "@/components/charts/workforce-donut";
import { CapacityCoverageChart } from "@/components/charts/capacity-chart";
import { ProductivityCapacityChart } from "@/components/charts/productivity-chart";
import { SignalScene, buildSignalNodes } from "@/components/charts/signal-scene";
import {
  productivitySeries,
  progressSeries,
  totals,
} from "@/lib/calculations";
import {
  formatAHT,
  formatHours,
  formatNumber,
  formatPercent,
  formatSigned,
} from "@/lib/utils/format";
import { formatDate } from "@/lib/utils/date";

type Granularity = "weekly" | "monthly" | "quarterly";

export default function OverviewPage() {
  const { model, filters, openAlerts, resetFilters } = useDashboard();
  const [granularity, setGranularity] = React.useState<Granularity>("monthly");
  const [productivityGranularity, setProductivityGranularity] =
    React.useState<Granularity>("monthly");

  const summary = model.summary;
  const production = totals(model.projects);
  const weekly = progressSeries(model.projects, "weekly", model.asOfDate);
  const productivity = productivitySeries(
    model.projects,
    model.employees,
    "weekly",
    model.asOfDate,
  );
  const lastPoint = weekly[weekly.length - 1];
  const plannedAtNow = lastPoint?.plannedPct ?? 0;
  const progressGap = (summary.overallProgress - plannedAtNow) * 100;

  const metricsByProject = new Map(model.metrics.map((metric) => [metric.projectId, metric]));
  const riskProjects = [...model.projects]
    .map((project) => ({ project, metric: metricsByProject.get(project.id) }))
    .filter((entry) => entry.metric && entry.metric.rag !== "on_track")
    .sort((a, b) => (a.metric!.scheduleVariance - b.metric!.scheduleVariance));

  const netCapacityGap = model.plans.reduce((acc, plan) => acc + plan.capacityGap, 0);
  const criticalAlerts = openAlerts.filter((alert) => alert.severity === "critical").length;
  const locationCount = new Set(model.employees.map((employee) => employee.location)).size;
  const utilDiff = (summary.overallUtilization - model.assumptions.targetUtilization) * 100;
  const onTrackShare = summary.totalActiveProjects
    ? summary.onTrack / summary.totalActiveProjects
    : 0;

  const kpis: {
    label: string;
    value: string;
    hint: string;
    icon: LucideIcon;
    href: string;
    tone: "primary" | "success" | "warning" | "danger" | "info" | "neutral";
    delta?: {
      value: string;
      direction: "up" | "down";
      positive?: boolean;
      label?: string;
    };
    sparkline?: number[];
    meta?: React.ReactNode;
  }[] = [
    {
      label: "Active projects",
      value: formatNumber(summary.totalActiveProjects),
      hint: `${formatNumber(model.projects.length)} in current scope`,
      icon: FolderKanban,
      href: "/projects",
      tone: "primary",
      meta: (
        <span className="text-[9.5px] text-muted-foreground">
          {formatNumber(model.managers.length)} managers
        </span>
      ),
    },
    {
      label: "Total workforce",
      value: formatNumber(summary.totalWorkforce),
      hint: `${summary.fteHeadcount} FTE · ${summary.contractHeadcount} contract`,
      icon: Users,
      href: "/workforce",
      tone: "info",
      meta: (
        <span className="text-[9.5px] text-muted-foreground">
          {formatNumber(locationCount)} locations
        </span>
      ),
    },
    {
      label: "FTE headcount",
      value: formatNumber(summary.fteHeadcount),
      hint: `${formatPercent(summary.fteHeadcount / summary.totalWorkforce, 0)} of workforce`,
      icon: BadgeCheck,
      href: "/workforce",
      tone: "success",
      meta: <span className="text-[9.5px] text-muted-foreground">core capacity</span>,
    },
    {
      label: "Contract headcount",
      value: formatNumber(summary.contractHeadcount),
      hint: `${formatPercent(summary.contractHeadcount / summary.totalWorkforce, 0)} weighted at ${model.assumptions.contractFteFactor} FTE`,
      icon: BriefcaseBusiness,
      href: "/workforce",
      tone: "warning",
      meta: <span className="text-[9.5px] text-muted-foreground">flex capacity</span>,
    },
    {
      label: "Overall utilisation",
      value: formatPercent(summary.overallUtilization, 1),
      hint: `Target ${formatPercent(model.assumptions.targetUtilization, 0)}`,
      icon: Gauge,
      href: "/capacity",
      tone: summary.overallUtilization >= model.assumptions.targetUtilization ? "success" : "warning",
      delta: {
        value: `${Math.abs(utilDiff).toFixed(1)} pts`,
        direction: utilDiff >= 0 ? "up" : "down",
        positive: utilDiff >= 0,
        label: "vs target utilisation",
      },
      sparkline: productivity.slice(-10).map((point) => point.utilization * 100),
    },
    {
      label: "Projects on track",
      value: formatNumber(summary.onTrack),
      hint: `${formatPercent(onTrackShare, 0)} of active portfolio`,
      icon: CircleCheck,
      href: "/projects",
      tone: "success",
      meta: (
        <span className="inline-flex items-center gap-1 text-[9.5px] text-muted-foreground">
          <Dot tone="success" /> within tolerance
        </span>
      ),
    },
    {
      label: "Projects at risk",
      value: formatNumber(summary.atRisk),
      hint: "Recovery plan required",
      icon: TriangleAlert,
      href: "/projects",
      tone: "warning",
      meta: <span className="text-[9.5px] font-semibold text-warning">needs attention</span>,
    },
    {
      label: "Delayed projects",
      value: formatNumber(summary.delayed),
      hint: `${criticalAlerts} critical signal${criticalAlerts === 1 ? "" : "s"}`,
      icon: OctagonAlert,
      href: "/projects",
      tone: "danger",
      meta: <span className="text-[9.5px] font-semibold text-danger">ETA breach</span>,
    },
    {
      label: "Production progress",
      value: formatPercent(summary.overallProgress, 1),
      hint: `${formatNumber(production.actual, true)} / ${formatNumber(production.planned, true)} units`,
      icon: Activity,
      href: "/projects",
      tone: "primary",
      delta: {
        value: `${Math.abs(progressGap).toFixed(1)} pts`,
        direction: progressGap >= 0 ? "up" : "down",
        positive: progressGap >= 0,
        label: "vs plan at this point in the programme",
      },
      sparkline: weekly.slice(-10).map((point) => point.actualPct * 100),
    },
    {
      label: "Capacity available",
      value: `${summary.capacityAvailableFte.toFixed(1)} FTE`,
      hint: `${formatHours(summary.capacityAvailableHours)}/week unallocated`,
      icon: Zap,
      href: "/capacity",
      tone: netCapacityGap >= 0 ? "success" : "warning",
      meta: (
        <span
          className={
            netCapacityGap >= 0
              ? "text-[9.5px] font-semibold text-success"
              : "text-[9.5px] font-semibold text-danger"
          }
        >
          net {formatSigned(netCapacityGap, 1)} FTE
        </span>
      ),
    },
  ];

  const exportRows = model.metrics.map((metric) => {
    const project = model.projects.find((candidate) => candidate.id === metric.projectId)!;
    return {
      code: project.code,
      project: project.name,
      client: project.client,
      rag: metric.rag,
      planned_progress: formatPercent(metric.plannedProgress, 1),
      actual_progress: formatPercent(metric.actualProgress, 1),
      variance: formatPercent(metric.scheduleVariance, 1),
      eta: project.eta,
      projected_completion: metric.projectedCompletion,
      delay_days: metric.delayDays,
      fte: metric.fteHeadcount,
      contract: metric.contractHeadcount,
      utilization: formatPercent(metric.utilization, 1),
      actual_aht: project.actualAHT,
      planned_aht: project.projectAHT,
    };
  });

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Portfolio cockpit · as of 16 Dec 2026"
        title="Operations at a glance"
        description="A single read on delivery health, workforce mix and capacity pressure. Every figure is derived from the shared HAN DIGITAL dataset and respects the filters in the top bar."
        actions={
          <>
            <Link
              href="/reports"
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border bg-background px-2.5 text-xs font-medium hover:bg-muted"
            >
              <FileBarChart className="size-3.5" /> Reports
            </Link>
            <ExportButton
              filename="han-digital-portfolio-snapshot.xlsx"
              rows={exportRows}
              label="Export snapshot"
            />
          </>
        }
      >
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 rounded-xl border border-border/60 bg-card/55 px-3.5 py-2 text-[11px]">
          <span className="inline-flex items-center gap-1.5">
            <Dot tone={criticalAlerts > 0 ? "danger" : "success"} />
            <span className="font-semibold">{openAlerts.length}</span>
            <span className="text-muted-foreground">open signals</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <Dot tone="warning" />
            <span className="font-semibold">{model.plans.filter((plan) => plan.recommendation === "add").length}</span>
            <span className="text-muted-foreground">capacity gaps to approve</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <Dot tone="success" />
            <span className="font-semibold">{formatNumber(summary.onTrack)}</span>
            <span className="text-muted-foreground">of {summary.totalActiveProjects} projects within tolerance</span>
          </span>
          <span className="hidden text-muted-foreground sm:inline">
            Weighted AHT {formatAHT(summary.actualAHT)} vs {formatAHT(summary.expectedAHT)} plan
          </span>
          <button
            type="button"
            onClick={resetFilters}
            className="ml-auto text-[10.5px] font-semibold text-primary hover:underline"
          >
            Reset scope
          </button>
        </div>
      </PageHeader>

      <section aria-label="Key performance indicators">
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 xl:grid-cols-5">
          {kpis.map(({ label, ...kpi }, index) => (
            <div
              key={label}
              className="animate-rise"
              style={{ animationDelay: `${Math.min(index * 35, 280)}ms` }}
            >
              <KpiCard label={label} {...kpi} />
            </div>
          ))}
        </div>
      </section>

      <div className="grid gap-3 xl:grid-cols-12">
        <ChartCard
          className="xl:col-span-8"
          title="Planned vs actual progress"
          description="Cumulative programme completion against the linear schedule plan."
          action={
            <Segmented
              label="Progress granularity"
              value={granularity}
              onChange={setGranularity}
              options={[
                { value: "weekly", label: "Weekly" },
                { value: "monthly", label: "Monthly" },
                { value: "quarterly", label: "Quarterly" },
              ]}
            />
          }
          footer={
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span>
                Plan assumes an even spread across working days. AHT variance is reported separately.
              </span>
              <span className="inline-flex items-center gap-3">
                <span className="inline-flex items-center gap-1">
                  <span className="h-0.5 w-4 rounded bg-[var(--chart-1)]" /> Actual
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="h-0.5 w-4 rounded border-t border-dashed border-[var(--chart-4)]" />{" "}
                  Planned
                </span>
              </span>
            </div>
          }
        >
          <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1 px-2 pt-1 pb-1">
            <div className="text-[22px] leading-none font-semibold metric-numeral">
              {formatPercent(summary.overallProgress, 1)}
              <span className="ml-1 text-[10px] font-medium tracking-wide text-muted-foreground">
                ACTUAL
              </span>
            </div>
            <div className="text-xs text-muted-foreground">
              {formatPercent(plannedAtNow, 1)} planned ·{" "}
              <span
                className={
                  progressGap >= 0 ? "font-semibold text-success" : "font-semibold text-warning"
                }
              >
                {formatSigned(progressGap, 1)} pts
              </span>
            </div>
            <div className="ml-auto hidden text-[10.5px] text-muted-foreground sm:block">
              {formatNumber(production.actual, true)} of {formatNumber(production.planned, true)} units
            </div>
          </div>
          <ProgressChart
            projects={model.projects}
            granularity={granularity}
            dateRange={filters.dateRange}
            asOf={model.asOfDate}
          />
        </ChartCard>

        <ChartCard
          className="xl:col-span-4"
          title="Workforce composition"
          description="FTE and contract mix across the filtered organisation."
          action={
            <Link href="/workforce" className="text-[10.5px] font-semibold text-primary hover:underline">
              Workforce
            </Link>
          }
          footer={
            <div className="flex items-center justify-between gap-2">
              <span>
                {summary.allocatedHeadcount} allocated · {summary.availableHeadcount} on bench
              </span>
              <Link href="/employees" className="font-semibold text-primary hover:underline">
                Directory
              </Link>
            </div>
          }
        >
          <WorkforceDonut summary={summary} />
        </ChartCard>
      </div>

      <div className="grid gap-3 xl:grid-cols-12">
        <Panel className="flex flex-col p-4 xl:col-span-5">
          <SectionHeading
            title="Project health"
            description="RAG derived from schedule variance and projected ETA."
            action={
              <Link
                href="/projects"
                className="text-[10.5px] font-semibold text-primary hover:underline"
              >
                All projects
              </Link>
            }
          />

          <div className="mt-3 flex h-2.5 w-full overflow-hidden rounded-full">
            <div
              className="bg-success transition-[width] duration-500"
              style={{ width: `${summary.totalActiveProjects ? (summary.onTrack / summary.totalActiveProjects) * 100 : 0}%` }}
              title={`${summary.onTrack} on track`}
            />
            <div
              className="bg-warning transition-[width] duration-500"
              style={{ width: `${summary.totalActiveProjects ? (summary.atRisk / summary.totalActiveProjects) * 100 : 0}%` }}
              title={`${summary.atRisk} at risk`}
            />
            <div
              className="bg-danger transition-[width] duration-500"
              style={{ width: `${summary.totalActiveProjects ? (summary.delayed / summary.totalActiveProjects) * 100 : 0}%` }}
              title={`${summary.delayed} delayed`}
            />
          </div>

          <div className="mt-2 grid grid-cols-3 gap-2">
            {[
              { label: "On track", value: summary.onTrack, tone: "text-success", dot: "bg-success" },
              { label: "At risk", value: summary.atRisk, tone: "text-warning", dot: "bg-warning" },
              { label: "Delayed", value: summary.delayed, tone: "text-danger", dot: "bg-danger" },
            ].map((entry) => (
              <div key={entry.label} className="rounded-lg border border-border/60 bg-muted/25 px-2 py-1.5">
                <div className="flex items-center gap-1 text-[9.5px] text-muted-foreground">
                  <span className={`status-dot ${entry.dot}`} /> {entry.label}
                </div>
                <div className={`metric-numeral mt-0.5 text-base font-semibold ${entry.tone}`}>
                  {entry.value}
                </div>
              </div>
            ))}
          </div>

          <SignalScene
            nodes={buildSignalNodes(
              model.metrics.map((metric) => ({ id: metric.projectId, rag: metric.rag })),
            )}
            className="mt-3"
          />

          <div className="mt-3 border-t border-border/60 pt-2.5">
            <p className="mb-1.5 text-[9px] font-semibold tracking-[0.14em] text-muted-foreground uppercase">
              Needs a recovery conversation
            </p>
            <div className="space-y-1">
              {riskProjects.slice(0, 3).map(({ project, metric }) => (
                <Link
                  key={project.id}
                  href={`/projects?project=${project.id}`}
                  className="group flex items-center gap-2 rounded-lg px-1.5 py-1.5 transition-colors hover:bg-muted/50"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span className="font-mono text-[9px] text-muted-foreground">
                        {project.code}
                      </span>
                      <RagBadge rag={metric!.rag} />
                    </div>
                    <p className="mt-0.5 truncate text-[11px] font-medium group-hover:text-primary">
                      {project.name}
                    </p>
                  </div>
                  <div className="text-right">
                    <div className="metric-numeral text-[11px] font-semibold text-danger">
                      {formatSigned(metric!.scheduleVariance * 100, 1)} pts
                    </div>
                    <div className="text-[9px] text-muted-foreground">
                      ETA {formatDate(metric!.projectedCompletion, { day: "2-digit", month: "short" })}
                    </div>
                  </div>
                  <ChevronRight className="size-3 text-muted-foreground/50 group-hover:text-primary" />
                </Link>
              ))}
            </div>
          </div>
        </Panel>

        <ChartCard
          className="xl:col-span-7"
          title="Productivity & capacity"
          description="Planned vs actual productive hours with utilisation overlay."
          action={
            <Segmented
              label="Productivity granularity"
              value={productivityGranularity}
              onChange={setProductivityGranularity}
              options={[
                { value: "monthly", label: "Monthly" },
                { value: "quarterly", label: "Quarterly" },
              ]}
            />
          }
          footer={
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span>
                Weighted AHT {formatAHT(summary.actualAHT)} actual vs {formatAHT(summary.expectedAHT)} plan.
              </span>
              <Link href="/productivity" className="font-semibold text-primary hover:underline">
                Analytics
              </Link>
            </div>
          }
        >
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-2 pb-1 text-[10px] text-muted-foreground">
            <span className="inline-flex items-center gap-1">
              <span className="size-2 rounded-[3px] bg-[var(--chart-4)] opacity-60" /> Planned hours
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="size-2 rounded-[3px] bg-[var(--chart-1)]" /> Actual hours
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-0.5 w-4 rounded bg-[var(--chart-2)]" /> Utilisation
            </span>
          </div>
          <ProductivityCapacityChart
            projects={model.projects}
            employees={model.employees}
            granularity={productivityGranularity}
            dateRange={filters.dateRange}
            asOf={model.asOfDate}
          />
        </ChartCard>
      </div>

      <div className="grid gap-3 xl:grid-cols-12">
        <ChartCard
          className="xl:col-span-7"
          title="Capacity coverage by project"
          description="Weighted FTE allocated against the FTE required to hit each ETA at current AHT."
          action={
            <Link href="/capacity" className="text-[10.5px] font-semibold text-primary hover:underline">
              Capacity planner
            </Link>
          }
          footer={
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span>
                Required {formatSigned(model.plans.reduce((acc, plan) => acc + plan.requiredFte, 0), 1)} FTE · allocated{" "}
                {formatSigned(model.plans.reduce((acc, plan) => acc + plan.allocatedFte, 0), 1)} FTE
              </span>
              <span className="inline-flex items-center gap-3">
                <span className="inline-flex items-center gap-1">
                  <span className="size-2 rounded-[3px] bg-[var(--chart-4)]" /> Allocated
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="size-2 rounded-[3px] bg-[var(--chart-1)]" /> Required
                </span>
              </span>
            </div>
          }
        >
          <CapacityCoverageChart plans={model.plans} projects={model.projects} />
        </ChartCard>

        <Panel className="flex flex-col p-4 xl:col-span-5">
          <SectionHeading
            title="Attention required"
            description="Open signals across the filtered portfolio, highest severity first."
            action={
              <Link href="/alerts" className="text-[10.5px] font-semibold text-primary hover:underline">
                Alert centre
              </Link>
            }
          />
          <div className="mt-2.5 flex-1 space-y-1">
            {openAlerts.slice(0, 4).map((alert) => {
              const project = model.allProjects.find((candidate) => candidate.id === alert.projectId);
              return (
                <Link
                  key={alert.id}
                  href={`/alerts?alert=${alert.id}`}
                  className="group flex items-start gap-2.5 rounded-xl border border-border/50 bg-card/45 px-2.5 py-2 transition-colors hover:border-primary/25 hover:bg-card"
                >
                  <div className="pt-0.5">
                    <SeverityBadge severity={alert.severity} showLabel={false} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="line-clamp-2 text-[11.5px] leading-snug font-medium">
                      {alert.title}
                    </p>
                    <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[9.5px] text-muted-foreground">
                      <span className="font-mono">{project?.code}</span>
                      <span>·</span>
                      <span>{alert.owner}</span>
                      <span>·</span>
                      <span className="font-semibold text-foreground/75">{alert.metric}</span>
                    </p>
                  </div>
                  <ChevronRight className="mt-1 size-3 shrink-0 text-muted-foreground/40 group-hover:text-primary" />
                </Link>
              );
            })}
            {openAlerts.length === 0 ? (
              <div className="grid flex-1 place-items-center rounded-xl border border-dashed border-border/70 p-6 text-center">
                <div>
                  <Sparkles className="mx-auto size-4 text-success" />
                  <p className="mt-2 text-xs font-semibold">No open signals</p>
                  <p className="mt-0.5 text-[10.5px] text-muted-foreground">
                    This filter set is clear. Widen the scope to see the full portfolio.
                  </p>
                </div>
              </div>
            ) : null}
          </div>
          <div className="mt-3 flex items-center justify-between border-t border-border/60 pt-2.5">
            <div className="min-w-0 flex-1 pr-3">
              <ComparisonBar
                planned={plannedAtNow}
                actual={summary.overallProgress}
                label="Programme progress against plan"
                size="sm"
              />
            </div>
            <span className="text-[9.5px] text-muted-foreground">
              {formatNumber(openAlerts.length)} open
            </span>
          </div>
        </Panel>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {[
          {
            title: "Delivery definitions",
            body: "RAG is schedule variance and projected ETA — never a manual flag.",
            href: "/projects",
            icon: ChartSpline,
          },
          {
            title: "Capacity model",
            body: "Required FTE uses remaining units, actual AHT and productive days to ETA.",
            href: "/capacity",
            icon: Gauge,
          },
          {
            title: "Productivity model",
            body: "AHT efficiency is expected seconds ÷ actual seconds per unit.",
            href: "/productivity",
            icon: Activity,
          },
          {
            title: "Signal policy",
            body: "Critical signals escalate immediately; all others follow notification settings.",
            href: "/settings",
            icon: TriangleAlert,
          },
        ].map((entry) => {
          const Icon = entry.icon;
          return (
            <Link
              key={entry.title}
              href={entry.href}
              className="group flex items-start gap-2.5 rounded-xl border border-border/60 bg-card/50 p-3 transition-colors hover:border-primary/25 hover:bg-card"
            >
              <span className="neu-inset grid size-7 shrink-0 place-items-center rounded-lg text-primary">
                <Icon className="size-3.5" />
              </span>
              <div className="min-w-0">
                <p className="text-[11px] font-semibold group-hover:text-primary">{entry.title}</p>
                <p className="mt-0.5 text-[10px] leading-relaxed text-muted-foreground">{entry.body}</p>
              </div>
            </Link>
          );
        })}
      </div>
    </div>
  );
}
