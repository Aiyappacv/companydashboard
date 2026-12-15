"use client";

import * as React from "react";
import Link from "next/link";
import {
  Activity,
  ArrowUpRight,
  BadgeCheck,
  ChartSpline,
  CircleAlert,
  Clock,
  Gauge,
  Sparkles,
  Timer,
  TrendingDown,
} from "lucide-react";
import { useDashboard } from "@/components/providers/dashboard-provider";
import { KpiCard } from "@/components/dashboard/kpi-card";
import { ChartCard, PageHeader, Panel, SectionHeading } from "@/components/dashboard/page-header";
import { AhtTrendChart } from "@/components/charts/aht-chart";
import { ProductivityCapacityChart } from "@/components/charts/productivity-chart";
import { ProductivityHeatmap } from "@/components/charts/productivity-heatmap";
import { Segmented } from "@/components/dashboard/segmented";
import { ExportButton } from "@/components/dashboard/export-button";
import { RagBadge, Dot } from "@/components/dashboard/status-badge";
import { AvatarChip } from "@/components/dashboard/avatar";
import { ProgressBar } from "@/components/dashboard/progress";
import { EmptyState } from "@/components/dashboard/states";
import { Button } from "@/components/ui/button";
import { buildHeatmap, designationStats, productivitySeries, totals } from "@/lib/calculations";
import { formatAHT, formatNumber, formatPercent, formatSigned } from "@/lib/utils/format";
import { sliceByRange } from "@/lib/utils/date";
import { cn } from "@/lib/utils";

type Granularity = "weekly" | "monthly" | "quarterly";

export default function ProductivityPage() {
  const { model, filters, projectsById, resetFilters } = useDashboard();
  const [granularity, setGranularity] = React.useState<Granularity>("weekly");
  const [hoursGranularity, setHoursGranularity] = React.useState<Granularity>("monthly");

  const summary = model.summary;
  const totalsValue = totals(model.projects);
  const expected = summary.expectedAHT;
  const actual = summary.actualAHT;
  const variance = expected ? (actual - expected) / expected : 0;
  const efficiency = actual > 0 ? expected / actual : 1;
  const extraEffortHours = model.projects.reduce(
    (acc, project) =>
      acc + (project.actualProduction * (project.actualAHT - project.projectAHT)) / 3600,
    0,
  );
  const series = productivitySeries(model.projects, model.employees, "weekly", model.asOfDate);
  const visibleSeries = sliceByRange(series, filters.dateRange, model.asOfDate);
  const latest = visibleSeries[visibleSeries.length - 1] ?? series[series.length - 1];
  const previous = visibleSeries[visibleSeries.length - 2] ?? series[series.length - 2];
  const ahtDelta = previous ? latest.actualAHT - previous.actualAHT : 0;
  const stats = designationStats(model.employees);
  const heatmap = buildHeatmap(model.projects, model.employees);

  const projectRows = model.projects
    .map((project) => {
      const metric = model.metrics.find((candidate) => candidate.projectId === project.id);
      const projectVariance =
        project.projectAHT > 0
          ? (project.actualAHT - project.projectAHT) / project.projectAHT
          : 0;
      const projectEfficiency =
        project.actualAHT > 0 ? project.projectAHT / project.actualAHT : 1;
      const impactHours =
        (project.actualProduction * (project.actualAHT - project.projectAHT)) / 3600;
      return { project, metric, projectVariance, projectEfficiency, impactHours };
    })
    .sort((a, b) => b.projectVariance - a.projectVariance);

  const employeeRows = model.employees
    .filter((employee) => !employee.managerRole)
    .map((employee) => ({
      employee,
      variance:
        employee.expectedAHT > 0
          ? (employee.actualAHT - employee.expectedAHT) / employee.expectedAHT
          : 0,
      efficiency:
        employee.actualAHT > 0 ? employee.expectedAHT / employee.actualAHT : 1,
    }))
    .sort((a, b) => b.variance - a.variance);

  const exportRows = projectRows.map(({ project, projectVariance, impactHours }) => ({
    code: project.code,
    project: project.name,
    client: project.client,
    planned_aht_seconds: project.projectAHT,
    actual_aht_seconds: project.actualAHT,
    variance: formatPercent(projectVariance, 1),
    units: project.actualProduction,
    effort_impact_hours: Number(impactHours.toFixed(1)),
    rag: model.metrics.find((metric) => metric.projectId === project.id)?.rag ?? "",
  }));

  const topDrivers = projectRows.filter((row) => row.projectVariance > 0).slice(0, 3);

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Productivity analytics · handle-time economics"
        title="Productivity Analytics"
        description="Planned versus actual handle time, utilisation, project and employee variance. AHT is interpreted consistently: a higher actual AHT means more seconds per unit and worse productivity."
        actions={
          <>
            <Button variant="outline" size="sm" onClick={resetFilters}>
              <Timer className="size-3.5" /> Reset scope
            </Button>
            <ExportButton
              filename="han-digital-productivity.xlsx"
              rows={exportRows}
              label="Export AHT pack"
            />
          </>
        }
      >
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 rounded-xl border border-border/60 bg-card/55 px-3.5 py-2 text-[11px]">
          <span className="inline-flex items-center gap-1.5">
            <Dot tone={variance <= 0.08 ? "success" : "warning"} />
            <span className="font-semibold">{formatAHT(actual)}</span>
            <span className="text-muted-foreground">actual AHT vs {formatAHT(expected)} plan</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <Dot tone={efficiency >= 1 ? "success" : "warning"} />
            <span className="font-semibold">{formatPercent(efficiency, 1)}</span>
            <span className="text-muted-foreground">AHT efficiency</span>
          </span>
          <span
            className={cn(
              "hidden items-center gap-1.5 sm:inline-flex",
              ahtDelta <= 0 ? "text-success" : "text-warning",
            )}
          >
            {ahtDelta <= 0 ? <TrendingDown className="size-3" /> : <ChartSpline className="size-3" />}
            {ahtDelta > 0 ? "+" : ""}
            {ahtDelta.toFixed(0)}s week on week
          </span>
          <span className="ml-auto text-[10.5px] text-muted-foreground">
            {formatNumber(model.projects.length)} projects ·{" "}
            {formatNumber(model.employees.length)} people
          </span>
        </div>
      </PageHeader>

      <section aria-label="Productivity indicators" className="grid grid-cols-2 gap-2.5 lg:grid-cols-3 xl:grid-cols-6">
        <KpiCard
          label="Actual AHT"
          value={formatAHT(actual)}
          hint="weighted by actual volume"
          icon={Clock}
          tone={variance <= 0.08 ? "success" : "warning"}
          href="/productivity"
          delta={{
            value: `${formatSigned(variance * 100, 1)}%`,
            direction: variance > 0 ? "down" : "up",
            positive: variance <= 0.08,
            label: "vs expected handle time",
          }}
        />
        <KpiCard
          label="Expected AHT"
          value={formatAHT(expected)}
          hint="contractual / planned handle time"
          icon={BadgeCheck}
          tone="primary"
          href="/reports"
          meta={<span className="text-[9.5px] text-muted-foreground">plan</span>}
        />
        <KpiCard
          label="AHT efficiency"
          value={formatPercent(efficiency, 1)}
          hint="expected ÷ actual seconds"
          icon={Sparkles}
          tone={efficiency >= 1 ? "success" : "warning"}
          href="/workforce"
          meta={
            <span
              className={cn(
                "text-[9.5px] font-semibold",
                efficiency >= 1 ? "text-success" : "text-warning",
              )}
            >
              {efficiency >= 1 ? "faster than plan" : "slower than plan"}
            </span>
          }
        />
        <KpiCard
          label="Utilisation"
          value={formatPercent(summary.overallUtilization, 1)}
          hint={`${formatPercent(model.assumptions.targetUtilization, 0)} target`}
          icon={Gauge}
          tone={summary.overallUtilization >= model.assumptions.targetUtilization ? "success" : "warning"}
          href="/capacity"
          meta={<span className="text-[9.5px] text-muted-foreground">weighted</span>}
        />
        <KpiCard
          label="Productive hours"
          value={formatNumber(totalsValue.actualHours, true)}
          hint={`${formatNumber(totalsValue.plannedHours, true)} planned`}
          icon={Activity}
          tone="info"
          href="/reports"
          meta={
            <span className="text-[9.5px] text-muted-foreground">
              {formatPercent(
                totalsValue.plannedHours ? totalsValue.actualHours / totalsValue.plannedHours : 0,
                0,
              )}{" "}
              consumed
            </span>
          }
        />
        <KpiCard
          label="AHT effort impact"
          value={`${extraEffortHours > 0 ? "+" : ""}${formatNumber(extraEffortHours, true)}h`}
          hint="extra effort from AHT variance"
          icon={CircleAlert}
          tone={extraEffortHours > 0 ? "danger" : "success"}
          href="/capacity"
          meta={
            <span className="text-[9.5px] text-muted-foreground">
              {extraEffortHours > 0 ? "recoverable" : "ahead of plan"}
            </span>
          }
        />
      </section>

      <ChartCard
        title="Handle-time trend"
        description="Weighted actual AHT against the expected handle time for each period end."
        action={
          <Segmented
            label="AHT granularity"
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
              Actual is{" "}
              <span className={cn("font-semibold", variance > 0 ? "text-warning" : "text-success")}>
                {formatSigned(variance * 100, 1)}%
              </span>{" "}
              {variance > 0 ? "above" : "below"} planned handle time.
            </span>
            <span className="text-muted-foreground">
              Range: {filters.dateRange === "all" ? "full programme" : filters.dateRange.toUpperCase()}
            </span>
          </div>
        }
      >
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 px-2 pb-1 text-[10px] text-muted-foreground">
          <span className="inline-flex items-center gap-1">
            <span className="h-0.5 w-4 rounded bg-[var(--chart-1)]" /> Actual AHT
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-0.5 w-4 rounded border-t border-dashed border-[var(--chart-4)]" /> Expected
            AHT
          </span>
          <span className="ml-auto">Lower is better. Positive variance means slower than plan.</span>
        </div>
        <AhtTrendChart
          projects={model.projects}
          employees={model.employees}
          granularity={granularity}
          dateRange={filters.dateRange}
          asOf={model.asOfDate}
        />
      </ChartCard>

      <div className="grid gap-3 xl:grid-cols-12">
        <ChartCard
          className="xl:col-span-7"
          title="Planned vs actual productive hours"
          description="Volume-driven hours at planned and actual handle time, with utilisation overlay."
          action={
            <Segmented
              label="Hours granularity"
              value={hoursGranularity}
              onChange={setHoursGranularity}
              options={[
                { value: "monthly", label: "Monthly" },
                { value: "quarterly", label: "Quarterly" },
              ]}
            />
          }
          footer={
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span>
                {formatNumber(totalsValue.actualHours, true)} actual hours vs{" "}
                {formatNumber(totalsValue.plannedHours, true)} planned.
              </span>
              <Link href="/capacity" className="font-semibold text-primary hover:underline">
                Capacity planner
              </Link>
            </div>
          }
        >
          <ProductivityCapacityChart
            projects={model.projects}
            employees={model.employees}
            granularity={hoursGranularity}
            dateRange={filters.dateRange}
            asOf={model.asOfDate}
          />
        </ChartCard>

        <Panel className="p-4 xl:col-span-5">
          <SectionHeading
            title="Reading the AHT"
            description="The same definition is used on every project and alert."
          />
          <div className="mt-3 space-y-2">
            {[
              {
                label: "Formula",
                value: "expected AHT ÷ actual AHT",
                copy: "Above 100% means the team handles a unit faster than the expected seconds. Below 100% means more effort per unit.",
              },
              {
                label: "Volume impact",
                value: `${formatSigned(extraEffortHours, 0)}h`,
                copy: "Extra effort caused by the difference between actual and expected handle time across completed units.",
              },
              {
                label: "Current position",
                value: `${formatAHT(actual)} vs ${formatAHT(expected)}`,
                copy: variance > 0
                  ? "Above plan. Coaching and tooling friction are the first levers before adding headcount."
                  : "At or below plan. Protect the method and avoid over-correcting capacity.",
              },
            ].map((item) => (
              <div key={item.label} className="rounded-xl border border-border/60 bg-muted/20 p-3">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[9px] font-semibold tracking-[0.1em] text-muted-foreground uppercase">
                    {item.label}
                  </p>
                  <span className="font-mono text-[10px] font-semibold text-foreground">{item.value}</span>
                </div>
                <p className="mt-1 text-[10.5px] leading-relaxed text-muted-foreground">{item.copy}</p>
              </div>
            ))}
          </div>

          <div className="mt-3">
            <p className="mb-1.5 text-[9px] font-semibold tracking-[0.12em] text-muted-foreground uppercase">
              Largest positive variance
            </p>
            {topDrivers.length > 0 ? (
              <div className="space-y-1">
                {topDrivers.map(({ project, projectVariance }) => (
                  <Link
                    key={project.id}
                    href={`/projects?project=${project.id}`}
                    className="flex items-center gap-2 rounded-lg border border-border/50 bg-card/50 px-2 py-1.5 hover:border-primary/25"
                  >
                    <span className="font-mono text-[9px] text-muted-foreground">{project.code}</span>
                    <span className="min-w-0 flex-1 truncate text-[10.5px] font-medium">
                      {project.name}
                    </span>
                    <span className="text-[10px] font-semibold text-warning">
                      {formatSigned(projectVariance * 100, 1)}%
                    </span>
                    <ArrowUpRight className="size-2.5 text-muted-foreground" />
                  </Link>
                ))}
              </div>
            ) : (
              <p className="rounded-lg border border-dashed border-border/70 p-2.5 text-[10px] text-muted-foreground">
                No project is above its expected handle time in this scope.
              </p>
            )}
          </div>
        </Panel>
      </div>

      <Panel className="overflow-hidden">
        <div className="border-b border-border/60 px-4 pt-4 pb-3">
          <SectionHeading
            title="Project handle-time variance"
            description="Planned and actual AHT with the effort impact of the variance."
          />
        </div>
        {projectRows.length === 0 ? (
          <div className="p-4">
            <EmptyState
              title="No projects in scope"
              description="Widen the filters in the top bar to include projects in this analytics view."
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[840px] text-xs">
              <thead>
                <tr className="border-b border-border/60 bg-muted/20">
                  {[
                    "Project",
                    "Status",
                    "Planned AHT",
                    "Actual AHT",
                    "Variance",
                    "Efficiency",
                    "Effort impact",
                    "Units",
                  ].map((heading) => (
                    <th
                      key={heading}
                      scope="col"
                      className="px-3 py-2 text-left text-[9px] font-semibold tracking-[0.1em] text-muted-foreground uppercase last:text-right"
                    >
                      {heading}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {projectRows.map(({ project, metric, projectVariance, projectEfficiency, impactHours }) => (
                  <tr
                    key={project.id}
                    className="border-b border-border/40 last:border-b-0 hover:bg-muted/25"
                  >
                    <td className="px-3 py-2.5">
                      <Link href={`/projects?project=${project.id}`} className="group">
                        <p className="font-mono text-[9px] text-muted-foreground">{project.code}</p>
                        <p className="max-w-[220px] truncate text-[11px] font-semibold group-hover:text-primary">
                          {project.name}
                        </p>
                        <p className="max-w-[220px] truncate text-[9px] text-muted-foreground">
                          {project.client}
                        </p>
                      </Link>
                    </td>
                    <td className="px-3 py-2.5">{metric ? <RagBadge rag={metric.rag} /> : "—"}</td>
                    <td className="px-3 py-2.5 metric-numeral text-[10.5px]">
                      {formatAHT(project.projectAHT)}
                    </td>
                    <td className="px-3 py-2.5 metric-numeral text-[10.5px] font-semibold">
                      {formatAHT(project.actualAHT)}
                    </td>
                    <td className="px-3 py-2.5">
                      <span
                        className={cn(
                          "text-[10.5px] font-semibold",
                          projectVariance > 0.15
                            ? "text-danger"
                            : projectVariance > 0.08
                              ? "text-warning"
                              : "text-success",
                        )}
                      >
                        {formatSigned(projectVariance * 100, 1)}%
                      </span>
                    </td>
                    <td className="px-3 py-2.5">
                      <div className="flex w-24 items-center gap-1.5">
                        <ProgressBar
                          value={Math.min(1, projectEfficiency)}
                          label={`${project.name} AHT efficiency`}
                          size="sm"
                          tone={projectEfficiency >= 1 ? "success" : "warning"}
                        />
                        <span className="text-[9.5px] font-semibold tabular-nums">
                          {formatPercent(projectEfficiency, 0)}
                        </span>
                      </div>
                    </td>
                    <td
                      className={cn(
                        "px-3 py-2.5 text-[10.5px] font-semibold",
                        impactHours > 0 ? "text-danger" : "text-success",
                      )}
                    >
                      {impactHours > 0 ? "+" : ""}
                      {formatNumber(impactHours, true)}h
                    </td>
                    <td className="px-3 py-2.5 text-right text-[10px] text-muted-foreground">
                      {formatNumber(project.actualProduction, true)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      <div className="grid gap-3 xl:grid-cols-12">
        <Panel className="overflow-hidden p-4 xl:col-span-7">
          <SectionHeading
            title="Employee AHT heatmap"
            description="Weekly variance versus expected handle time for production colleagues."
            action={<span className="text-[9.5px] text-muted-foreground">8 weeks</span>}
          />
          <div className="mt-3">
            <ProductivityHeatmap cells={heatmap} />
          </div>
        </Panel>

        <Panel className="overflow-hidden xl:col-span-5">
          <div className="border-b border-border/60 px-4 pt-4 pb-3">
            <SectionHeading
              title="Employee variance"
              description="Largest positive AHT variance first — the people most likely to benefit from coaching."
            />
          </div>
          <div className="max-h-[370px] overflow-y-auto">
            {employeeRows.slice(0, 12).map(({ employee, variance: employeeVariance, efficiency: employeeEfficiency }) => {
              const project = employee.currentProjectId
                ? projectsById.get(employee.currentProjectId)
                : null;
              return (
                <div
                  key={employee.id}
                  className="flex items-center gap-2 border-b border-border/40 px-4 py-2 last:border-b-0"
                >
                  <AvatarChip name={employee.name} tint="#d6ddf6" size="xs" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[10.5px] font-medium">{employee.name}</p>
                    <p className="truncate text-[9px] text-muted-foreground">
                      {employee.designation} · {project?.code ?? "Bench"}
                    </p>
                  </div>
                  <div className="w-14">
                    <div className="flex justify-end">
                      <span
                        className={cn(
                          "text-[9.5px] font-semibold",
                          employeeVariance > 0.1
                            ? "text-danger"
                            : employeeVariance > 0
                              ? "text-warning"
                              : "text-success",
                        )}
                      >
                        {formatSigned(employeeVariance * 100, 1)}%
                      </span>
                    </div>
                    <ProgressBar
                      value={Math.min(1, employeeEfficiency)}
                      label={`${employee.name} AHT efficiency`}
                      size="sm"
                      tone={employeeEfficiency >= 1 ? "success" : "warning"}
                    />
                  </div>
                </div>
              );
            })}
          </div>
          <div className="border-t border-border/60 px-4 py-2 text-[9.5px] text-muted-foreground">
            {model.employees.filter((employee) => !employee.managerRole).length} production
            colleagues in scope · values use each person&apos;s expected handle time.
          </div>
        </Panel>
      </div>

      <Panel className="overflow-hidden">
        <div className="border-b border-border/60 px-4 pt-4 pb-3">
          <SectionHeading
            title="Designation productivity"
            description="Where handle-time variance concentrates by role."
          />
        </div>
        <div className="grid gap-px bg-border/40 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {stats.map((stat) => (
            <div key={stat.designation} className="bg-card p-3">
              <div className="flex items-center justify-between gap-2">
                <p className="text-[11px] font-semibold">{stat.designation}</p>
                <span
                  className={cn(
                    "metric-numeral text-[11px] font-semibold",
                    stat.ahtEfficiency >= 1 ? "text-success" : "text-warning",
                  )}
                >
                  {formatPercent(stat.ahtEfficiency, 1)}
                </span>
              </div>
              <p className="mt-0.5 text-[9.5px] text-muted-foreground">
                {stat.headcount} people · {stat.allocated} allocated
              </p>
              <div className="mt-2">
                <ProgressBar
                  value={Math.min(1, stat.ahtEfficiency)}
                  label={`${stat.designation} AHT efficiency`}
                  size="sm"
                  tone={stat.ahtEfficiency >= 1 ? "success" : "warning"}
                />
              </div>
            </div>
          ))}
        </div>
      </Panel>
    </div>
  );
}
