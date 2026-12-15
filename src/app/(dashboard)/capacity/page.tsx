"use client";

import * as React from "react";
import Link from "next/link";
import {
  ArrowUpRight,
  BriefcaseBusiness,
  ChevronDown,
  CircleAlert,
  Gauge,
  RotateCcw,
  Sparkles,
  Users,
  WandSparkles,
} from "lucide-react";
import { useDashboard } from "@/components/providers/dashboard-provider";
import { KpiCard } from "@/components/dashboard/kpi-card";
import { ChartCard, PageHeader, Panel, SectionHeading } from "@/components/dashboard/page-header";
import { CapacityCoverageChart } from "@/components/charts/capacity-chart";
import {
  RagBadge,
  RecommendationBadge,
  Dot,
} from "@/components/dashboard/status-badge";
import { ProgressBar } from "@/components/dashboard/progress";
import { ExportButton } from "@/components/dashboard/export-button";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { addDays, diffDays, formatDate } from "@/lib/utils/date";
import { formatAHT, formatHours, formatNumber, formatPercent, formatSigned } from "@/lib/utils/format";
import { cn } from "@/lib/utils";
import type { CapacityPlan, Project, ProjectMetrics } from "@/types";

function SimulationPanel({
  plans,
  projectsById,
  metrics,
  assumptions,
  asOf,
}: {
  plans: CapacityPlan[];
  projectsById: Map<string, Project>;
  metrics: ProjectMetrics[];
  assumptions: { hoursPerDay: number; targetUtilization: number };
  asOf: string;
}) {
  const [projectId, setProjectId] = React.useState(plans[0]?.projectId ?? "");
  const [extraFte, setExtraFte] = React.useState(0);
  const [overtimeHours, setOvertimeHours] = React.useState(0);
  const [ahtImprovement, setAhtImprovement] = React.useState(0);

  const plan = plans.find((candidate) => candidate.projectId === projectId) ?? plans[0];
  const project = plan ? projectsById.get(plan.projectId) : undefined;
  const metric = plan ? metrics.find((candidate) => candidate.projectId === plan.projectId) : undefined;

  const reset = () => {
    setExtraFte(0);
    setOvertimeHours(0);
    setAhtImprovement(0);
  };

  if (!plan || !project || !metric) {
    return (
      <Panel className="grid min-h-40 place-items-center p-6 text-center text-xs text-muted-foreground">
        No capacity plan is available for the current filter set.
      </Panel>
    );
  }

  const days = Math.max(1, plan.workingDaysLeft);
  const targetUtil = assumptions.targetUtilization;
  const baselineFte = plan.allocatedFte;
  const overtimeFteEquivalent =
    (overtimeHours * baselineFte) / (assumptions.hoursPerDay * targetUtil);
  const effectiveFte = baselineFte + extraFte + overtimeFteEquivalent;
  const adjustedAHT = project.actualAHT * (1 - ahtImprovement / 100);
  const adjustedRequiredHours = (plan.remainingUnits * adjustedAHT) / 3600;
  const hoursPerFte = days * assumptions.hoursPerDay * targetUtil;
  const baselineRequiredFte = hoursPerFte > 0 ? plan.remainingHours / hoursPerFte : 0;
  const adjustedRequiredFte = hoursPerFte > 0 ? adjustedRequiredHours / hoursPerFte : 0;
  const adjustedGap = adjustedRequiredFte - effectiveFte;
  const availableHours = effectiveFte * hoursPerFte;
  const utilisation = availableHours > 0 ? adjustedRequiredHours / availableHours : 0;
  const daysNeeded = effectiveFte > 0 ? adjustedRequiredHours / (effectiveFte * assumptions.hoursPerDay * targetUtil) : days;
  const calendarDays = Math.ceil(daysNeeded * (7 / 5));
  const projectedCompletion = addDays(asOf, calendarDays);
  const projectedDelay = diffDays(project.eta, projectedCompletion);
  const currentDelay = metric.delayDays;
  const delayImprovement = currentDelay - Math.max(0, projectedDelay);
  const gapImprovement = plan.capacityGap - adjustedGap;
  const targetMet = adjustedGap <= assumptions.hoursPerDay * 0 + 0.5;

  const effectChips = [
    {
      label: "Capacity gap",
      value: `${formatSigned(adjustedGap, 1)} FTE`,
      delta: `${formatSigned(gapImprovement, 1)} FTE vs now`,
      tone: adjustedGap <= 0.5 ? "success" : adjustedGap <= 2 ? "warning" : "danger",
    },
    {
      label: "Projected ETA",
      value: formatDate(projectedCompletion, { day: "2-digit", month: "short" }),
      delta:
        projectedDelay > 0
          ? `${projectedDelay}d beyond committed ETA`
          : `${Math.abs(projectedDelay)}d inside committed ETA`,
      tone: projectedDelay > 0 ? (projectedDelay > currentDelay ? "danger" : "warning") : "success",
    },
    {
      label: "Pod utilisation",
      value: formatPercent(utilisation, 0),
      delta: `${formatPercent(targetUtil, 0)} target`,
      tone: utilisation > 1 ? "danger" : utilisation > 0.93 ? "warning" : "success",
    },
    {
      label: "Effective capacity",
      value: `${effectiveFte.toFixed(1)} FTE`,
      delta: `${formatHours(availableHours)} available`,
      tone: "primary",
    },
  ] as const;

  return (
    <Panel className="overflow-hidden">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border/60 px-4 pt-4 pb-3">
        <div>
          <div className="flex items-center gap-1.5">
            <WandSparkles className="size-3.5 text-primary" />
            <h2 className="font-heading text-[13px] font-semibold">What-if simulator</h2>
          </div>
          <p className="mt-0.5 max-w-xl text-[11px] text-muted-foreground">
            Model the ETA, utilisation and capacity impact of adding people, authorising overtime or
            improving handle time. No data is written back.
          </p>
        </div>
        <div className="flex items-center gap-1.5">
          <Select
            value={plan.projectId}
            onValueChange={(value) => {
              setProjectId(value ?? plan.projectId);
              reset();
            }}
          >
            <SelectTrigger size="sm" aria-label="Project to simulate" className="w-52 bg-card">
              <SelectValue />
            </SelectTrigger>
            <SelectContent align="end">
              {plans.map((option) => {
                const optionProject = projectsById.get(option.projectId);
                return (
                  <SelectItem key={option.projectId} value={option.projectId}>
                    {optionProject?.code} · {optionProject?.client}
                  </SelectItem>
                );
              })}
            </SelectContent>
          </Select>
          <Button variant="outline" size="sm" onClick={reset}>
            <RotateCcw className="size-3" /> Reset
          </Button>
        </div>
      </div>

      <div className="grid gap-4 p-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
        <div className="space-y-4">
          <div className="rounded-xl border border-border/60 bg-muted/20 p-3">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="font-mono text-[9px] text-muted-foreground">{project.code}</span>
              <p className="text-[11.5px] font-semibold">{project.name}</p>
              <RagBadge rag={metric.rag} />
              <span className="ml-auto text-[9.5px] text-muted-foreground">
                {plan.workingDaysLeft} working days left
              </span>
            </div>
            <div className="mt-2 grid grid-cols-3 gap-2 text-center">
              <div>
                <p className="text-[8.5px] tracking-wide text-muted-foreground uppercase">Requires</p>
                <p className="metric-numeral text-[13px] font-semibold">{plan.requiredFte.toFixed(1)}</p>
              </div>
              <div>
                <p className="text-[8.5px] tracking-wide text-muted-foreground uppercase">Allocated</p>
                <p className="metric-numeral text-[13px] font-semibold">{plan.allocatedFte.toFixed(1)}</p>
              </div>
              <div>
                <p className="text-[8.5px] tracking-wide text-muted-foreground uppercase">Gap now</p>
                <p
                  className={cn(
                    "metric-numeral text-[13px] font-semibold",
                    plan.capacityGap > 0 ? "text-danger" : "text-success",
                  )}
                >
                  {formatSigned(plan.capacityGap, 1)}
                </p>
              </div>
            </div>
          </div>

          <label className="block">
            <span className="flex items-center justify-between text-[10.5px] font-medium">
              <span>Add weighted FTE</span>
              <span className="rounded bg-primary/10 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-primary">
                +{extraFte.toFixed(1)}
              </span>
            </span>
            <input
              type="range"
              min={0}
              max={10}
              step={0.5}
              value={extraFte}
              onChange={(event) => setExtraFte(Number(event.target.value))}
              className="mt-2 h-1.5 w-full cursor-pointer accent-[var(--primary)]"
              aria-label="Additional weighted FTE"
            />
            <span className="mt-1 flex justify-between text-[9px] text-muted-foreground">
              <span>0</span>
              <span>10 FTE</span>
            </span>
          </label>

          <label className="block">
            <span className="flex items-center justify-between text-[10.5px] font-medium">
              <span>Overtime per person</span>
              <span className="rounded bg-warning/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold">
                +{overtimeHours.toFixed(1)}h/day
              </span>
            </span>
            <input
              type="range"
              min={0}
              max={4}
              step={0.5}
              value={overtimeHours}
              onChange={(event) => setOvertimeHours(Number(event.target.value))}
              className="mt-2 h-1.5 w-full cursor-pointer accent-[var(--primary)]"
              aria-label="Overtime hours per person per day"
            />
            <span className="mt-1 flex justify-between text-[9px] text-muted-foreground">
              <span>None</span>
              <span>4h/day</span>
            </span>
          </label>

          <label className="block">
            <span className="flex items-center justify-between text-[10.5px] font-medium">
              <span>AHT improvement</span>
              <span className="rounded bg-success/12 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-success">
                −{ahtImprovement.toFixed(0)}%
              </span>
            </span>
            <input
              type="range"
              min={0}
              max={30}
              step={1}
              value={ahtImprovement}
              onChange={(event) => setAhtImprovement(Number(event.target.value))}
              className="mt-2 h-1.5 w-full cursor-pointer accent-[var(--primary)]"
              aria-label="Handle time improvement percentage"
            />
            <span className="mt-1 flex justify-between text-[9px] text-muted-foreground">
              <span>{formatAHT(project.actualAHT)}</span>
              <span>{formatAHT(adjustedAHT)} simulated</span>
            </span>
          </label>
        </div>

        <div>
          <div className="grid grid-cols-2 gap-2">
            {effectChips.map((chip) => (
              <div
                key={chip.label}
                className={cn(
                  "rounded-xl border p-2.5",
                  chip.tone === "success"
                    ? "border-success/30 bg-success/6"
                    : chip.tone === "danger"
                      ? "border-danger/30 bg-danger/6"
                      : chip.tone === "warning"
                        ? "border-warning/35 bg-warning/8"
                        : "border-border/60 bg-muted/20",
                )}
              >
                <p className="text-[8.5px] font-semibold tracking-[0.1em] text-muted-foreground uppercase">
                  {chip.label}
                </p>
                <p className="metric-numeral mt-1 text-base leading-none font-semibold">
                  {chip.value}
                </p>
                <p className="mt-1 text-[9px] text-muted-foreground">{chip.delta}</p>
              </div>
            ))}
          </div>

          <div
            className={cn(
              "mt-2.5 rounded-xl border p-3",
              targetMet
                ? "border-success/35 bg-success/8"
                : "border-warning/40 bg-warning/10",
            )}
            role="status"
            aria-live="polite"
          >
            <div className="flex items-start gap-2">
              {targetMet ? (
                <Sparkles className="mt-0.5 size-3.5 text-success" />
              ) : (
                <CircleAlert className="mt-0.5 size-3.5 text-warning" />
              )}
              <div>
                <p className="text-[11px] font-semibold">
                  {targetMet
                    ? "This combination closes the capacity gap"
                    : `Still ${Math.max(0, adjustedGap).toFixed(1)} FTE short`}
                </p>
                <p className="mt-0.5 text-[10px] leading-relaxed text-muted-foreground">
                  {extraFte === 0 && overtimeHours === 0 && ahtImprovement === 0
                    ? `Baseline forecast is ${formatDate(metric.projectedCompletion)} — ${currentDelay > 0 ? `${currentDelay} days beyond` : "inside"} the committed ETA of ${formatDate(project.eta)}.`
                    : `Adding ${extraFte.toFixed(1)} FTE, ${overtimeHours.toFixed(1)}h overtime and a ${ahtImprovement}% AHT gain moves the forecast to ${formatDate(projectedCompletion)} (${delayImprovement > 0 ? `${delayImprovement} days recovered` : "no ETA recovery"}) with the pod at ${formatPercent(utilisation, 0)} utilisation.`}
                </p>
              </div>
            </div>
          </div>

          <div className="mt-2.5 flex items-center justify-between text-[9.5px] text-muted-foreground">
            <span>
              Baseline required {baselineRequiredFte.toFixed(1)} FTE · simulated{" "}
              {adjustedRequiredFte.toFixed(1)} FTE
            </span>
            <span>{formatHours(adjustedRequiredHours)} effort</span>
          </div>
          <div className="mt-1.5">
            <ProgressBar
              value={Math.min(1, utilisation)}
              label="Simulated pod utilisation"
              tone={utilisation > 1 ? "danger" : utilisation > 0.93 ? "warning" : "success"}
            />
          </div>
        </div>
      </div>
    </Panel>
  );
}

export default function CapacityPage() {
  const { model, projectsById, resetFilters } = useDashboard();
  const [expanded, setExpanded] = React.useState<string | null>(null);
  const plans = model.plans;
  const totalRequired = plans.reduce((acc, plan) => acc + plan.requiredFte, 0);
  const totalAllocated = plans.reduce((acc, plan) => acc + plan.allocatedFte, 0);
  const netGap = totalRequired - totalAllocated;
  const addPlans = plans.filter((plan) => plan.recommendation === "add");
  const reducePlans = plans.filter((plan) => plan.recommendation === "reduce");
  const averageConfidence = plans.length
    ? plans.reduce((acc, plan) => acc + plan.confidence, 0) / plans.length
    : 0;

  const exportRows = plans.map((plan) => {
    const project = projectsById.get(plan.projectId);
    return {
      project: project?.name ?? plan.projectId,
      code: project?.code ?? "",
      client: project?.client ?? "",
      remaining_units: plan.remainingUnits,
      remaining_hours: plan.remainingHours,
      working_days_left: plan.workingDaysLeft,
      required_fte: plan.requiredFte,
      allocated_fte: plan.allocatedFte,
      capacity_gap: plan.capacityGap,
      deficit_hours: plan.deficitHours,
      surplus_hours: plan.surplusHours,
      recommendation: plan.recommendation,
      confidence: plan.confidence,
      rationale: plan.rationale,
    };
  });

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Capacity planning · demand vs supply"
        title="Capacity Planning"
        description="Convert remaining units and actual handle time into the weighted FTE required to hit each ETA. Recommendations are explainable, and the simulator shows the ETA, utilisation and gap effect of every lever."
        actions={
          <>
            <Button variant="outline" size="sm" onClick={resetFilters}>
              <RotateCcw className="size-3.5" /> Reset scope
            </Button>
            <ExportButton
              filename="han-digital-capacity-plan.xlsx"
              rows={exportRows}
              label="Export plan"
            />
          </>
        }
      >
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 rounded-xl border border-border/60 bg-card/55 px-3.5 py-2 text-[11px]">
          <span className="inline-flex items-center gap-1.5">
            <Dot tone={addPlans.length > 0 ? "warning" : "success"} />
            <span className="font-semibold">{addPlans.length}</span>
            <span className="text-muted-foreground">projects need more capacity</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <Dot tone="info" />
            <span className="font-semibold">{reducePlans.length}</span>
            <span className="text-muted-foreground">with surplus to redeploy</span>
          </span>
          <span className="hidden items-center gap-1.5 text-muted-foreground sm:inline-flex">
            <BriefcaseBusiness className="size-3" /> Contract weight{" "}
            {model.assumptions.contractFteFactor} · target utilisation{" "}
            {formatPercent(model.assumptions.targetUtilization, 0)}
          </span>
          <span className="ml-auto text-[10.5px] text-muted-foreground">
            Net gap{" "}
            <span
              className={cn(
                "font-semibold",
                netGap > 0 ? "text-danger" : "text-success",
              )}
            >
              {formatSigned(netGap, 1)} FTE
            </span>
          </span>
        </div>
      </PageHeader>

      <section aria-label="Capacity indicators" className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
        <KpiCard
          label="Required FTE"
          value={totalRequired.toFixed(1)}
          hint={`${formatHours(plans.reduce((acc, plan) => acc + plan.requiredHours, 0))} remaining effort`}
          icon={Gauge}
          tone="primary"
          href="/capacity"
          meta={<span className="text-[9.5px] text-muted-foreground">to hit ETAs</span>}
        />
        <KpiCard
          label="Allocated FTE"
          value={totalAllocated.toFixed(1)}
          hint={`${formatNumber(model.summary.allocatedHeadcount)} allocated people`}
          icon={Users}
          tone="info"
          href="/workforce"
          meta={<span className="text-[9.5px] text-muted-foreground">weighted</span>}
        />
        <KpiCard
          label="Net capacity gap"
          value={`${formatSigned(netGap, 1)} FTE`}
          hint={netGap > 0 ? "additional capacity required" : "capacity is covered"}
          icon={CircleAlert}
          tone={netGap > 0 ? "danger" : "success"}
          href="/alerts"
          meta={<span className="text-[9.5px] text-muted-foreground">across portfolio</span>}
        />
        <KpiCard
          label="Plan confidence"
          value={formatPercent(averageConfidence / 100, 0)}
          hint="weighted across recommendations"
          icon={Sparkles}
          tone={averageConfidence >= 75 ? "success" : "warning"}
          href="/reports"
          meta={
            <span className="text-[9.5px] text-muted-foreground">
              {formatNumber(plans.length)} plans
            </span>
          }
        />
      </section>

      <ChartCard
        title="Capacity coverage by project"
        description="Weighted FTE allocated against the FTE required to complete remaining volume by ETA at target utilisation."
        action={
          <Link href="/productivity" className="text-[10.5px] font-semibold text-primary hover:underline">
            AHT drivers
          </Link>
        }
        footer={
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span>
              Required {totalRequired.toFixed(1)} FTE · allocated {totalAllocated.toFixed(1)} FTE.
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
        <CapacityCoverageChart plans={plans} projects={model.projects} limit={10} />
      </ChartCard>

      <SimulationPanel
        plans={plans}
        projectsById={projectsById}
        metrics={model.metrics}
        assumptions={model.assumptions}
        asOf={model.asOfDate}
      />

      <div className="grid gap-3 xl:grid-cols-12">
        <Panel className="overflow-hidden xl:col-span-8">
          <div className="flex flex-wrap items-end justify-between gap-2 border-b border-border/60 px-4 pt-4 pb-3">
            <SectionHeading
              title="Project-wise capacity plan"
              description="Open a row to see the arithmetic behind each recommendation."
            />
            <span className="text-[10px] text-muted-foreground">{plans.length} projects</span>
          </div>
          {plans.length === 0 ? (
            <div className="grid h-40 place-items-center text-xs text-muted-foreground">
              No capacity plan for this filter set.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <Table className="min-w-[850px] text-xs">
                <TableHeader>
                  <TableRow className="hover:bg-transparent">
                    <TableHead className="pl-4">Project</TableHead>
                    <TableHead className="text-right">Days left</TableHead>
                    <TableHead className="text-right">Required</TableHead>
                    <TableHead className="text-right">Allocated</TableHead>
                    <TableHead className="text-right">Gap</TableHead>
                    <TableHead>Recommendation</TableHead>
                    <TableHead className="pr-4 text-right">Confidence</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {plans.map((plan) => {
                    const project = projectsById.get(plan.projectId);
                    if (!project) return null;
                    const metric = model.metrics.find((candidate) => candidate.projectId === plan.projectId);
                    const open = expanded === plan.projectId;
                    return (
                      <React.Fragment key={plan.projectId}>
                        <TableRow
                          className="cursor-pointer"
                          onClick={() => setExpanded(open ? null : plan.projectId)}
                        >
                          <TableCell className="py-2.5 pl-4">
                            <div className="flex items-center gap-1.5">
                              <ChevronDown
                                className={cn(
                                  "size-3 text-muted-foreground transition-transform",
                                  open && "rotate-180",
                                )}
                              />
                              <div>
                                <p className="max-w-[190px] truncate text-[11px] font-semibold">
                                  {project.name}
                                </p>
                                <p className="font-mono text-[9px] text-muted-foreground">
                                  {project.code} · {project.client}
                                </p>
                              </div>
                            </div>
                          </TableCell>
                          <TableCell className="text-right text-[10.5px]">
                            {plan.workingDaysLeft}
                            <p className="text-[9px] text-muted-foreground">working</p>
                          </TableCell>
                          <TableCell className="text-right text-[10.5px] font-semibold">
                            {plan.requiredFte.toFixed(1)}
                          </TableCell>
                          <TableCell className="text-right text-[10.5px]">
                            {plan.allocatedFte.toFixed(1)}
                          </TableCell>
                          <TableCell
                            className={cn(
                              "text-right text-[10.5px] font-semibold",
                              plan.capacityGap > 0.5
                                ? "text-danger"
                                : plan.capacityGap < -0.5
                                  ? "text-info"
                                  : "text-success",
                            )}
                          >
                            {formatSigned(plan.capacityGap, 1)}
                          </TableCell>
                          <TableCell>
                            <RecommendationBadge recommendation={plan.recommendation} />
                          </TableCell>
                          <TableCell className="pr-4 text-right">
                            <div className="ml-auto flex w-16 items-center gap-1">
                              <ProgressBar
                                value={plan.confidence / 100}
                                label={`${project.name} capacity confidence`}
                                size="sm"
                                tone={plan.confidence >= 75 ? "success" : "warning"}
                              />
                              <span className="text-[9px] tabular-nums">{plan.confidence}%</span>
                            </div>
                          </TableCell>
                        </TableRow>
                        {open ? (
                          <TableRow className="bg-muted/20 hover:bg-muted/20">
                            <TableCell colSpan={7} className="px-4 py-3">
                              <div className="grid gap-3 sm:grid-cols-[1.4fr_1fr]">
                                <div>
                                  <p className="text-[9px] font-semibold tracking-[0.12em] text-muted-foreground uppercase">
                                    Why this recommendation
                                  </p>
                                  <p className="mt-1 text-[10.5px] leading-relaxed text-foreground/85">
                                    {plan.rationale}
                                  </p>
                                  <div className="mt-2 flex flex-wrap gap-1.5">
                                    <span className="rounded-full border border-border bg-card px-2 py-0.5 text-[9.5px]">
                                      {formatNumber(plan.remainingUnits, true)} units left
                                    </span>
                                    <span className="rounded-full border border-border bg-card px-2 py-0.5 text-[9.5px]">
                                      {formatHours(plan.remainingHours)} effort
                                    </span>
                                    <span className="rounded-full border border-border bg-card px-2 py-0.5 text-[9.5px]">
                                      {formatHours(plan.availableHours)} available
                                    </span>
                                    {metric ? (
                                      <span className="rounded-full border border-border bg-card px-2 py-0.5 text-[9.5px]">
                                        ETA {formatDate(project.eta)}
                                      </span>
                                    ) : null}
                                  </div>
                                </div>
                                <div className="grid grid-cols-2 gap-1.5 text-center">
                                  <div className="rounded-lg border border-border/60 bg-card px-2 py-1.5">
                                    <p className="text-[8.5px] text-muted-foreground uppercase">Deficit</p>
                                    <p className="metric-numeral text-[11px] font-semibold text-danger">
                                      {formatHours(plan.deficitHours)}
                                    </p>
                                  </div>
                                  <div className="rounded-lg border border-border/60 bg-card px-2 py-1.5">
                                    <p className="text-[8.5px] text-muted-foreground uppercase">Surplus</p>
                                    <p className="metric-numeral text-[11px] font-semibold text-info">
                                      {formatHours(plan.surplusHours)}
                                    </p>
                                  </div>
                                  <div className="col-span-2 flex items-center justify-end gap-1.5">
                                    <Link
                                      href={`/projects?project=${project.id}`}
                                      className="inline-flex h-7 items-center gap-1 rounded-md border border-border bg-card px-2 text-[10px] font-medium hover:bg-muted"
                                    >
                                      Project detail <ArrowUpRight className="size-2.5" />
                                    </Link>
                                    <Link
                                      href={`/alerts?project=${project.id}`}
                                      className="inline-flex h-7 items-center gap-1 rounded-md bg-primary px-2 text-[10px] font-medium text-primary-foreground hover:bg-primary/90"
                                    >
                                      Signals <ArrowUpRight className="size-2.5" />
                                    </Link>
                                  </div>
                                </div>
                              </div>
                            </TableCell>
                          </TableRow>
                        ) : null}
                      </React.Fragment>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          )}
        </Panel>

        <Panel className="p-4 xl:col-span-4">
          <SectionHeading
            title="Recommendations"
            description="Explainable actions ordered by capacity pressure."
          />
          <div className="mt-2.5 space-y-2">
            {plans
              .filter(
                (plan) =>
                  plan.recommendation === "add" ||
                  plan.recommendation === "reduce" ||
                  plan.recommendation === "investigate",
              )
              .sort((a, b) => b.capacityGap - a.capacityGap)
              .slice(0, 5)
              .map((plan) => {
                const project = projectsById.get(plan.projectId);
                if (!project) return null;
                return (
                  <div
                    key={plan.projectId}
                    className="rounded-xl border border-border/60 bg-card/55 p-2.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-[9px] text-muted-foreground">{project.code}</span>
                      <RecommendationBadge recommendation={plan.recommendation} />
                    </div>
                    <p className="mt-1 text-[11px] font-semibold">{project.name}</p>
                    <p className="mt-0.5 line-clamp-3 text-[10px] leading-relaxed text-muted-foreground">
                      {plan.rationale}
                    </p>
                    <div className="mt-1.5 flex items-center justify-between text-[9.5px]">
                      <span
                        className={cn(
                          "font-semibold",
                          plan.capacityGap > 0 ? "text-danger" : "text-success",
                        )}
                      >
                        {formatSigned(plan.capacityGap, 1)} FTE gap
                      </span>
                      <Link
                        href={`/projects?project=${project.id}`}
                        className="font-semibold text-primary hover:underline"
                      >
                        Review
                      </Link>
                    </div>
                  </div>
                );
              })}
            {plans.length === 0 ? (
              <p className="rounded-lg border border-dashed border-border/70 p-3 text-[10.5px] text-muted-foreground">
                No recommendations in this scope.
              </p>
            ) : null}
          </div>
          <div className="mt-3 rounded-xl border border-border/60 bg-muted/25 p-2.5">
            <p className="text-[9px] font-semibold tracking-[0.12em] text-muted-foreground uppercase">
              Capacity model
            </p>
            <p className="mt-1 text-[10px] leading-relaxed text-muted-foreground">
              Required FTE = remaining units × actual AHT ÷ (working days to ETA ×{" "}
              {model.assumptions.hoursPerDay}h × {formatPercent(model.assumptions.targetUtilization, 0)}{" "}
              target utilisation). Contract colleagues are weighted at{" "}
              {model.assumptions.contractFteFactor} FTE.
            </p>
          </div>
        </Panel>
      </div>

      <div className="grid gap-2 sm:grid-cols-3">
        {[
          { title: "Add", body: "Gap above +1.2 FTE and runway above five working days.", tone: "warning" },
          { title: "Reduce", body: "More than 1.2 FTE surplus before the project ETA.", tone: "info" },
          { title: "Investigate", body: "Close to coverage, or runway shorter than five working days.", tone: "neutral" },
        ].map((entry) => (
          <div
            key={entry.title}
            className="rounded-xl border border-border/60 bg-card/50 p-3"
          >
            <div className="flex items-center gap-1.5">
              <Dot tone={entry.tone as "warning" | "info" | "neutral"} />
              <p className="text-[11px] font-semibold">{entry.title}</p>
            </div>
            <p className="mt-1 text-[10px] leading-relaxed text-muted-foreground">{entry.body}</p>
          </div>
        ))}
      </div>
    </div>
  );
}
