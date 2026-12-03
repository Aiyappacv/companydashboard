"use client";

import * as React from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowUpRight,
  BriefcaseBusiness,
  CalendarClock,
  Clock3,
  FileSpreadsheet,
  FileStack,
  FileText,
  Gauge,
  Printer,
  RefreshCcw,
  ShieldAlert,
  Sparkles,
  TrendingUp,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import { useDashboard } from "@/components/providers/dashboard-provider";
import { KpiCard } from "@/components/dashboard/kpi-card";
import { PageHeader, Panel, SectionHeading } from "@/components/dashboard/page-header";
import { Dot, SeverityBadge, AlertStatusBadge } from "@/components/dashboard/status-badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { cn } from "@/lib/utils";
import { formatAHT, formatPercent, formatSigned } from "@/lib/utils/format";
import * as XLSX from "xlsx";
import { formatDate, formatDateTime } from "@/lib/utils/date";
import type { ReportDefinition } from "@/types";

type ReportCategory = ReportDefinition["category"];

interface ReportColumn {
  key: string;
  label: string;
}

interface ReportPack extends ReportDefinition {
  getRows: () => Record<string, string | number | null | undefined>[];
  previewColumns: ReportColumn[];
}

const CATEGORY_META: Record<
  ReportCategory,
  { label: string; tone: "primary" | "info" | "warning" | "success" | "danger" | "neutral"; icon: React.ComponentType<{ className?: string }> }
> = {
  delivery: { label: "Delivery", tone: "primary", icon: BriefcaseBusiness },
  workforce: { label: "Workforce", tone: "info", icon: Users },
  capacity: { label: "Capacity", tone: "warning", icon: Gauge },
  productivity: { label: "Productivity", tone: "success", icon: TrendingUp },
  governance: { label: "Governance", tone: "danger", icon: ShieldAlert },
};

function categoryToneClass(category: ReportCategory): string {
  switch (category) {
    case "delivery":
      return "bg-primary/10 text-primary ring-primary/20";
    case "workforce":
      return "bg-info/10 text-info ring-info/20";
    case "capacity":
      return "bg-warning/15 text-foreground ring-warning/30";
    case "productivity":
      return "bg-success/12 text-success ring-success/20";
    case "governance":
      return "bg-danger/10 text-danger ring-danger/20";
  }
}

function scopeSummary(filters: ReturnType<typeof useDashboard>["filters"], activeFilterCount: number): string {
  if (activeFilterCount === 0 && !filters.search) return "All projects, all managers, all designations, full programme";
  const parts: string[] = [];
  if (filters.projectId !== "all") parts.push(`project ${filters.projectId}`);
  if (filters.managerId !== "all") parts.push(`manager ${filters.managerId}`);
  if (filters.designation !== "all") parts.push(`designation ${filters.designation}`);
  if (filters.employmentType !== "all") parts.push(filters.employmentType);
  if (filters.dateRange !== "all") parts.push(filters.dateRange.toUpperCase());
  if (filters.search) parts.push(`search "${filters.search}"`);
  return parts.join(" · ") || "Scoped view";
}

function downloadReport(report: ReportPack) {
  const rows = report.getRows();
  if (rows.length === 0) {
    toast.error("Nothing to export", {
      description: `${report.title} has no rows in the current scope.`,
    });
    return;
  }
  const keys = report.previewColumns.map((c) => c.key);
  const labels = report.previewColumns.map((c) => c.label);
  const data = rows.map((row) => {
    const out: Record<string, string | number> = {};
    keys.forEach((key, i) => {
      const v = row[key];
      out[labels[i] ?? key] = v == null ? "" : typeof v === "number" ? v : String(v);
    });
    return out;
  });
  const ws = XLSX.utils.json_to_sheet(data, { header: labels });
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "Report");
  const filename = `${report.id}-${new Date().toISOString().slice(0, 10)}.xlsx`;
  XLSX.writeFile(wb, filename);
  toast.success("Export ready", {
    description: `${rows.length} rows written to ${filename}.`,
  });
}

function PreviewTable({ rows, columns }: { rows: Record<string, string | number | null | undefined>[]; columns: ReportColumn[] }) {
  const previewRows = rows.slice(0, 8);
  if (previewRows.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-border/70 bg-muted/20 p-4 text-[11px] text-muted-foreground">
        No rows are available for this report in the current scope.
      </div>
    );
  }
  return (
    <div className="overflow-x-auto rounded-xl border border-border/60">
      <Table className="min-w-[640px] text-xs">
        <TableHeader>
          <TableRow className="hover:bg-transparent">
            {columns.map((column) => (
              <TableHead key={column.key} className="text-[9.5px] tracking-[0.08em] uppercase">
                {column.label}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {previewRows.map((row, index) => (
            <TableRow key={index}>
              {columns.map((column) => (
                <TableCell key={column.key} className="max-w-[220px] truncate py-2 text-[10.5px]">
                  {row[column.key] == null || row[column.key] === "" ? "—" : String(row[column.key])}
                </TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

export default function ReportsPage() {
  const { model, alerts, filters, activeFilterCount, resetFilters, projectsById, employeesById } = useDashboard();
  const [previewId, setPreviewId] = React.useState<string | null>(null);
  const generatedAt = React.useMemo(() => new Date().toISOString(), []);
  const scope = scopeSummary(filters, activeFilterCount);

  const reports = React.useMemo<ReportPack[]>(() => {
    const projectName = (projectId: string) => projectsById.get(projectId)?.name ?? projectId;
    const projectCode = (projectId: string) => projectsById.get(projectId)?.code ?? "—";
    const employeeName = (employeeId: string) => employeesById.get(employeeId)?.name ?? employeeId;

    const deliveryRows = () =>
      model.projects.map((project) => {
        const metric = model.metrics.find((candidate) => candidate.projectId === project.id);
        const plan = model.plans.find((candidate) => candidate.projectId === project.id);
        const manager = employeesById.get(project.managerId);
        return {
          code: project.code,
          project: project.name,
          client: project.client,
          business_unit: project.businessUnit,
          priority: project.priority,
          rag: metric?.rag ?? "",
          planned_progress: metric ? formatPercent(metric.plannedProgress, 1) : "",
          actual_progress: metric ? formatPercent(metric.actualProgress, 1) : "",
          variance_pts: metric ? formatSigned(metric.scheduleVariance * 100, 1) : "",
          eta: project.eta,
          projected_completion: metric?.projectedCompletion ?? "",
          delay_days: metric?.delayDays ?? 0,
          manager: manager?.name ?? "",
          total_headcount: metric?.totalHeadcount ?? 0,
          utilization: metric ? formatPercent(metric.utilization, 1) : "",
          required_fte: plan?.requiredFte ?? 0,
          allocated_fte: plan?.allocatedFte ?? 0,
          capacity_gap_fte: plan?.capacityGap ?? 0,
        };
      });

    const etaRiskRows = () =>
      model.projects
        .map((project) => {
          const metric = model.metrics.find((candidate) => candidate.projectId === project.id);
          const plan = model.plans.find((candidate) => candidate.projectId === project.id);
          return { project, metric, plan };
        })
        .filter(({ metric }) => metric && metric.rag !== "on_track")
        .map(({ project, metric, plan }) => ({
          code: project.code,
          project: project.name,
          client: project.client,
          rag: metric?.rag ?? "",
          eta: project.eta,
          projected_completion: metric?.projectedCompletion ?? "",
          delay_days: metric?.delayDays ?? 0,
          schedule_variance: metric ? formatSigned(metric.scheduleVariance * 100, 1) : "",
          capacity_gap_fte: plan ? formatSigned(plan.capacityGap, 1) : "",
          recommendation: plan?.recommendation ?? "",
          rationale: plan?.rationale ?? "",
        }));

    const workforceRows = () =>
      model.employees.map((employee) => {
        const project = employee.currentProjectId ? projectsById.get(employee.currentProjectId) : null;
        const manager = employeesById.get(employee.managerId);
        return {
          employee_id: employee.id,
          name: employee.name,
          designation: employee.designation,
          employment_type: employee.employmentType,
          status: employee.status,
          project_code: project?.code ?? "",
          project_name: project?.name ?? "Unallocated",
          manager: manager?.name ?? "",
          allocation_percent: employee.allocationPercent,
          weekly_capacity_hours: employee.weeklyCapacityHours,
          available_capacity_hours: employee.availableCapacityHours,
          expected_aht_seconds: employee.expectedAHT,
          actual_aht_seconds: employee.actualAHT,
          aht_variance: employee.expectedAHT ? formatPercent((employee.actualAHT - employee.expectedAHT) / employee.expectedAHT, 1) : "",
          location: employee.location,
        };
      });

    const movementRows = () =>
      model.movements.map((movement) => ({
        effective_date: movement.effectiveDate,
        employee: employeeName(movement.employeeId),
        movement_type: movement.type,
        previous_project: movement.previousProjectId ? `${projectCode(movement.previousProjectId)} · ${projectName(movement.previousProjectId)}` : "—",
        new_project: movement.newProjectId ? `${projectCode(movement.newProjectId)} · ${projectName(movement.newProjectId)}` : "—",
        previous_designation: movement.previousDesignation,
        new_designation: movement.newDesignation,
        allocation_before: movement.allocationBefore,
        allocation_after: movement.allocationAfter,
        reason: movement.reason,
        approved_by: movement.approvedBy,
      }));

    const capacityRows = () =>
      model.plans.map((plan) => {
        const project = projectsById.get(plan.projectId);
        return {
          code: project?.code ?? "",
          project: project?.name ?? plan.projectId,
          client: project?.client ?? "",
          eta: project?.eta ?? "",
          remaining_units: plan.remainingUnits,
          remaining_hours: Number(plan.remainingHours.toFixed(1)),
          working_days_left: plan.workingDaysLeft,
          required_fte: Number(plan.requiredFte.toFixed(2)),
          allocated_fte: Number(plan.allocatedFte.toFixed(2)),
          capacity_gap_fte: Number(plan.capacityGap.toFixed(2)),
          deficit_hours: Number(plan.deficitHours.toFixed(1)),
          surplus_hours: Number(plan.surplusHours.toFixed(1)),
          recommendation: plan.recommendation,
          confidence_percent: plan.confidence,
          rationale: plan.rationale,
        };
      });

    const productivityRows = () =>
      model.projects.map((project) => {
        const metric = model.metrics.find((candidate) => candidate.projectId === project.id);
        const variance = project.projectAHT > 0 ? (project.actualAHT - project.projectAHT) / project.projectAHT : 0;
        const efficiency = project.actualAHT > 0 ? project.projectAHT / project.actualAHT : 1;
        const impactHours = (project.actualProduction * (project.actualAHT - project.projectAHT)) / 3600;
        return {
          code: project.code,
          project: project.name,
          client: project.client,
          rag: metric?.rag ?? "",
          planned_aht_seconds: project.projectAHT,
          actual_aht_seconds: project.actualAHT,
          aht_variance: formatPercent(variance, 1),
          aht_efficiency: formatPercent(efficiency, 1),
          effort_impact_hours: Number(impactHours.toFixed(1)),
          actual_production: project.actualProduction,
          planned_production: project.plannedProduction,
          utilization: metric ? formatPercent(metric.utilization, 1) : "",
        };
      });

    const employeeAhtRows = () =>
      model.employees
        .filter((employee) => !employee.managerRole)
        .map((employee) => {
          const variance = employee.expectedAHT > 0 ? (employee.actualAHT - employee.expectedAHT) / employee.expectedAHT : 0;
          const efficiency = employee.actualAHT > 0 ? employee.expectedAHT / employee.actualAHT : 1;
          const project = employee.currentProjectId ? projectsById.get(employee.currentProjectId) : null;
          return {
            employee: employee.name,
            designation: employee.designation,
            project: project?.code ?? "Bench",
            expected_aht_seconds: employee.expectedAHT,
            actual_aht_seconds: employee.actualAHT,
            variance: formatPercent(variance, 1),
            efficiency: formatPercent(efficiency, 1),
            allocation_percent: employee.allocationPercent,
            status: employee.status,
          };
        });

    const alertRows = () =>
      alerts.map((alert) => ({
        detected_at: formatDateTime(alert.detectedAt),
        severity: alert.severity,
        status: alert.status,
        category: alert.category,
        project: `${projectCode(alert.projectId)} · ${projectName(alert.projectId)}`,
        title: alert.title,
        owner: alert.owner,
        metric: alert.metric,
        threshold: alert.threshold,
        recommended_action: alert.recommendedAction,
      }));

    const summaryRows = () => {
      const netGap = model.plans.reduce((acc, plan) => acc + plan.capacityGap, 0);
      const requiredFte = model.plans.reduce((acc, plan) => acc + plan.requiredFte, 0);
      const allocatedFte = model.plans.reduce((acc, plan) => acc + plan.allocatedFte, 0);
      return [
        { metric: "Snapshot date", value: model.asOfDate, scope, notes: "Demo data snapshot" },
        { metric: "Projects in scope", value: model.summary.totalActiveProjects, scope, notes: "Filtered project count" },
        { metric: "Workforce in scope", value: model.summary.totalWorkforce, scope, notes: `FTE ${model.summary.fteHeadcount}, Contract ${model.summary.contractHeadcount}, Other ${model.summary.otherHeadcount ?? 0}` },
        { metric: "On track / At risk / Delayed", value: `${model.summary.onTrack} / ${model.summary.atRisk} / ${model.summary.delayed}`, scope, notes: "RAG distribution" },
        { metric: "Overall progress", value: formatPercent(model.summary.overallProgress, 1), scope, notes: "Weighted by planned production" },
        { metric: "Required FTE", value: requiredFte.toFixed(1), scope, notes: "Capacity required to meet ETAs" },
        { metric: "Allocated FTE", value: allocatedFte.toFixed(1), scope, notes: "Weighted allocated capacity" },
        { metric: "Net capacity gap", value: formatSigned(netGap, 1), scope, notes: netGap > 0 ? "Additional capacity required" : "Capacity covered or surplus" },
        { metric: "Actual vs planned AHT", value: `${formatAHT(model.summary.actualAHT)} / ${formatAHT(model.summary.expectedAHT)}`, scope, notes: "Lower actual AHT is better" },
        { metric: "Open alerts", value: alerts.filter((alert) => alert.status !== "resolved").length, scope, notes: `Total alerts ${alerts.length}` },
      ];
    };

    const baseGenerated = model.generatedAt;

    const packs: ReportPack[] = [
      {
        id: "delivery-portfolio-register",
        title: "Portfolio delivery register",
        description: "Project-level delivery status, progress variance, ETA forecast, headcount and capacity gap.",
        category: "delivery",
        formats: ["CSV", "PDF"],
        owner: "Programme Operations",
        lastGenerated: baseGenerated,
        rows: 0,
        previewColumns: [
          { key: "code", label: "Code" },
          { key: "project", label: "Project" },
          { key: "rag", label: "RAG" },
          { key: "actual_progress", label: "Actual" },
          { key: "variance_pts", label: "Variance" },
          { key: "eta", label: "ETA" },
          { key: "projected_completion", label: "Forecast" },
          { key: "capacity_gap_fte", label: "Gap FTE" },
        ],
        getRows: deliveryRows,
      },
      {
        id: "eta-risk-watchlist",
        title: "ETA risk watchlist",
        description: "Projects currently at risk or delayed, with forecast slip, capacity gap and recommended action.",
        category: "delivery",
        formats: ["CSV", "PDF"],
        owner: "Delivery Governance",
        lastGenerated: baseGenerated,
        rows: 0,
        previewColumns: [
          { key: "code", label: "Code" },
          { key: "project", label: "Project" },
          { key: "rag", label: "RAG" },
          { key: "delay_days", label: "Delay days" },
          { key: "projected_completion", label: "Forecast" },
          { key: "capacity_gap_fte", label: "Gap" },
          { key: "recommendation", label: "Action" },
        ],
        getRows: etaRiskRows,
      },
      {
        id: "workforce-roster",
        title: "Workforce allocation roster",
        description: "Current employee roster with allocation, status, manager, project and AHT variance.",
        category: "workforce",
        formats: ["CSV", "PDF"],
        owner: "Workforce Planning",
        lastGenerated: baseGenerated,
        rows: 0,
        previewColumns: [
          { key: "name", label: "Employee" },
          { key: "designation", label: "Role" },
          { key: "project_name", label: "Project" },
          { key: "status", label: "Status" },
          { key: "allocation_percent", label: "Alloc %" },
          { key: "actual_aht_seconds", label: "Actual AHT" },
          { key: "aht_variance", label: "AHT var" },
        ],
        getRows: workforceRows,
      },
      {
        id: "employee-movement-log",
        title: "Employee movement audit",
        description: "Transfers, promotions, allocation changes and releases within the current scope.",
        category: "workforce",
        formats: ["CSV", "PDF"],
        owner: "People Operations",
        lastGenerated: baseGenerated,
        rows: 0,
        previewColumns: [
          { key: "effective_date", label: "Effective" },
          { key: "employee", label: "Employee" },
          { key: "movement_type", label: "Type" },
          { key: "new_project", label: "New project" },
          { key: "allocation_after", label: "Alloc %" },
          { key: "approved_by", label: "Approved" },
        ],
        getRows: movementRows,
      },
      {
        id: "capacity-plan-pack",
        title: "Capacity planning pack",
        description: "Required versus allocated FTE, deficit/surplus hours, confidence and recommendations.",
        category: "capacity",
        formats: ["CSV", "PDF"],
        owner: "Capacity Management",
        lastGenerated: baseGenerated,
        rows: 0,
        previewColumns: [
          { key: "code", label: "Code" },
          { key: "project", label: "Project" },
          { key: "required_fte", label: "Required" },
          { key: "allocated_fte", label: "Allocated" },
          { key: "capacity_gap_fte", label: "Gap" },
          { key: "recommendation", label: "Action" },
          { key: "confidence_percent", label: "Conf %" },
        ],
        getRows: capacityRows,
      },
      {
        id: "productivity-aht-variance",
        title: "Project AHT variance",
        description: "Planned versus actual handle time by project, with efficiency and effort impact.",
        category: "productivity",
        formats: ["CSV", "PDF"],
        owner: "Productivity Analytics",
        lastGenerated: baseGenerated,
        rows: 0,
        previewColumns: [
          { key: "code", label: "Code" },
          { key: "project", label: "Project" },
          { key: "planned_aht_seconds", label: "Planned AHT" },
          { key: "actual_aht_seconds", label: "Actual AHT" },
          { key: "aht_variance", label: "Variance" },
          { key: "effort_impact_hours", label: "Impact h" },
        ],
        getRows: productivityRows,
      },
      {
        id: "employee-aht-variance",
        title: "Employee AHT variance",
        description: "Production colleague handle-time variance against expected AHT in the current scope.",
        category: "productivity",
        formats: ["CSV", "PDF"],
        owner: "Operations Coaching",
        lastGenerated: baseGenerated,
        rows: 0,
        previewColumns: [
          { key: "employee", label: "Employee" },
          { key: "designation", label: "Role" },
          { key: "project", label: "Project" },
          { key: "expected_aht_seconds", label: "Expected" },
          { key: "actual_aht_seconds", label: "Actual" },
          { key: "variance", label: "Variance" },
        ],
        getRows: employeeAhtRows,
      },
      {
        id: "alerts-governance-register",
        title: "Alert & governance register",
        description: "Operational alerts with severity, owner, threshold and recommended action.",
        category: "governance",
        formats: ["CSV", "PDF"],
        owner: "Control Tower",
        lastGenerated: baseGenerated,
        rows: 0,
        previewColumns: [
          { key: "detected_at", label: "Detected" },
          { key: "severity", label: "Severity" },
          { key: "status", label: "Status" },
          { key: "project", label: "Project" },
          { key: "owner", label: "Owner" },
          { key: "title", label: "Alert" },
        ],
        getRows: alertRows,
      },
      {
        id: "cross-portfolio-summary",
        title: "Cross-portfolio executive summary",
        description: "Scoped KPI snapshot combining delivery, capacity, productivity and alert posture.",
        category: "governance",
        formats: ["CSV", "PDF"],
        owner: "Executive Reporting",
        lastGenerated: baseGenerated,
        rows: 0,
        previewColumns: [
          { key: "metric", label: "Metric" },
          { key: "value", label: "Value" },
          { key: "notes", label: "Notes" },
        ],
        getRows: summaryRows,
      },
    ];

    return packs.map((pack) => ({ ...pack, rows: pack.getRows().length }));
  }, [alerts, employeesById, model, projectsById, scope]);

  const selectedReport = reports.find((report) => report.id === previewId) ?? null;
  const selectedRows = selectedReport?.getRows() ?? [];

  const netGap = model.plans.reduce((acc, plan) => acc + plan.capacityGap, 0);
  const openAlerts = alerts.filter((alert) => alert.status !== "resolved").length;

  const boardPack = React.useMemo(() => {
    const delayed = model.summary.delayed;
    const atRisk = model.summary.atRisk;
    const onTrack = model.summary.onTrack;
    const total = model.summary.totalActiveProjects || 1;
    const deliveryPosition =
      delayed > 0
        ? { label: "Delivery under pressure", tone: "danger" as const, detail: `${delayed} delayed and ${atRisk} at-risk projects need recovery action.` }
        : atRisk > 0
          ? { label: "Delivery watchlist active", tone: "warning" as const, detail: `${atRisk} projects are at risk; ${onTrack} remain on track.` }
          : { label: "Delivery on track", tone: "success" as const, detail: `${onTrack} of ${total} projects are within schedule tolerance.` };

    const capacityPosition =
      netGap > 1
        ? { label: "Capacity deficit", tone: "danger" as const, detail: `Net gap is ${formatSigned(netGap, 1)} FTE; add or rebalance capacity.` }
        : netGap < -1
          ? { label: "Capacity surplus", tone: "info" as const, detail: `Net surplus is ${formatSigned(Math.abs(netGap), 1)} FTE available for redeployment.` }
          : { label: "Capacity balanced", tone: "success" as const, detail: `Net gap is ${formatSigned(netGap, 1)} FTE, within planning tolerance.` };

    const ahtVariance = model.summary.expectedAHT > 0 ? (model.summary.actualAHT - model.summary.expectedAHT) / model.summary.expectedAHT : 0;
    const productivityPosition =
      ahtVariance > 0.08
        ? { label: "Productivity drag", tone: "warning" as const, detail: `Actual AHT is ${formatPercent(ahtVariance, 1)} above plan; investigate coaching and process friction.` }
        : { label: "Productivity healthy", tone: "success" as const, detail: `Actual AHT is ${formatPercent(Math.abs(ahtVariance), 1)} ${ahtVariance > 0 ? "above" : "below"} plan.` };

    const topRisks = [...alerts]
      .filter((alert) => alert.status !== "resolved")
      .sort((a, b) => {
        const severityRank = { critical: 0, high: 1, medium: 2, low: 3 };
        return severityRank[a.severity] - severityRank[b.severity];
      })
      .slice(0, 3);

    return { deliveryPosition, capacityPosition, productivityPosition, topRisks, ahtVariance };
  }, [alerts, model.summary, netGap]);

  const handlePrint = () => {
    toast.message("Preparing print pack", {
      description: "The browser print dialog will open. Choose Save as PDF for a PDF pack.",
    });
    window.setTimeout(() => window.print(), 150);
  };

  const handleReset = () => {
    resetFilters();
    toast.success("Scope reset", { description: "All dashboard filters were cleared for reports." });
  };

  return (
    <div className="space-y-4 print:space-y-3">
      <div className="hidden print:block rounded-xl border border-border/70 bg-card px-4 py-3">
        <p className="text-[10px] font-semibold tracking-[0.12em] text-muted-foreground uppercase">FALLKM TECH LLP · Operations Command</p>
        <h1 className="font-heading text-lg font-semibold">Reports board pack</h1>
        <p className="text-[11px] text-muted-foreground">Snapshot {model.asOfDate} · Generated {formatDateTime(generatedAt)} · Scope: {scope}</p>
      </div>

      <PageHeader
        eyebrow="Reporting centre · demo data"
        title="Reports"
        description={`Board-ready exports and previews from the current demo snapshot. Snapshot ${formatDate(model.asOfDate)}. Scope: ${scope}.`}
        className="print:hidden"
        actions={
          <>
            <Button variant="outline" size="sm" onClick={handleReset} aria-label="Reset report scope">
              <RefreshCcw className="size-3.5" /> Reset scope
            </Button>
            <Button variant="default" size="sm" onClick={handlePrint} aria-label="Open print or PDF pack dialog">
              <Printer className="size-3.5" /> Print / PDF pack
            </Button>
          </>
        }
      >
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 rounded-xl border border-border/60 bg-card/55 px-3.5 py-2 text-[11px]">
          <span className="inline-flex items-center gap-1.5"><Dot tone="info" /><span className="font-semibold">Demo data</span><span className="text-muted-foreground">service-backed snapshot</span></span>
          <span className="inline-flex items-center gap-1.5"><CalendarClock className="size-3 text-muted-foreground" /><span className="font-semibold">{formatDate(model.asOfDate)}</span><span className="text-muted-foreground">snapshot date</span></span>
          <span className="inline-flex items-center gap-1.5"><FileStack className="size-3 text-muted-foreground" /><span className="font-semibold">{reports.length}</span><span className="text-muted-foreground">report packs</span></span>
          <span className="ml-auto max-w-full truncate text-[10.5px] text-muted-foreground" title={scope}>Scope: {scope}</span>
        </div>
      </PageHeader>

      <section aria-label="Report KPIs" className="grid grid-cols-2 gap-2.5 lg:grid-cols-3 xl:grid-cols-5 print:grid-cols-5">
        <KpiCard label="Projects" value={String(model.summary.totalActiveProjects)} hint="in current scope" icon={BriefcaseBusiness} tone="primary" href="/projects" />
        <KpiCard label="People" value={String(model.summary.totalWorkforce)} hint={`${model.summary.fteHeadcount} FTE · ${model.summary.contractHeadcount} contract · ${model.summary.otherHeadcount ?? 0} other`} icon={Users} tone="info" href="/workforce" />
        <KpiCard label="Open alerts" value={String(openAlerts)} hint={`${alerts.length} total alerts`} icon={AlertTriangle} tone={openAlerts > 0 ? "warning" : "success"} href="/alerts" />
        <KpiCard label="Net capacity gap" value={`${formatSigned(netGap, 1)} FTE`} hint={netGap > 0 ? "capacity required" : "covered / surplus"} icon={Gauge} tone={netGap > 1 ? "danger" : netGap < -1 ? "info" : "success"} href="/capacity" />
        <KpiCard label="Actual vs planned AHT" value={formatAHT(model.summary.actualAHT)} hint={`Plan ${formatAHT(model.summary.expectedAHT)}`} icon={TrendingUp} tone={boardPack.ahtVariance > 0.08 ? "warning" : "success"} href="/productivity" />
      </section>

      <div className="grid gap-3 xl:grid-cols-12">
        <Panel className="p-4 xl:col-span-7 print:break-inside-avoid">
          <SectionHeading
            title="Executive board pack"
            description="Computed from the current filters and demo snapshot. Use it as the narrative before exporting detailed CSV packs."
            action={
              <span className="rounded-full border border-border/70 bg-muted/30 px-2 py-0.5 text-[10px] text-muted-foreground">
                Generated {formatDateTime(generatedAt)}
              </span>
            }
          />
          <div className="mt-3 grid gap-2 sm:grid-cols-3">
            {[
              { title: "Delivery position", ...boardPack.deliveryPosition, href: "/projects" },
              { title: "Capacity position", ...boardPack.capacityPosition, href: "/capacity" },
              { title: "Productivity read", ...boardPack.productivityPosition, href: "/productivity" },
            ].map((item) => (
              <div key={item.title} className={cn("rounded-xl border p-3", item.tone === "danger" ? "border-danger/25 bg-danger/5" : item.tone === "warning" ? "border-warning/30 bg-warning/8" : item.tone === "info" ? "border-info/25 bg-info/5" : "border-success/25 bg-success/5")}>
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[9px] font-semibold tracking-[0.1em] text-muted-foreground uppercase">{item.title}</p>
                  <Dot tone={item.tone} />
                </div>
                <p className="mt-1 text-[11.5px] font-semibold">{item.label}</p>
                <p className="mt-1 text-[10px] leading-relaxed text-muted-foreground">{item.detail}</p>
                <Link href={item.href} className="mt-2 inline-flex items-center gap-1 text-[10px] font-semibold text-primary hover:underline print:hidden">
                  View detail <ArrowUpRight className="size-2.5" />
                </Link>
              </div>
            ))}
          </div>
          <div className="mt-3 rounded-xl border border-border/60 bg-muted/20 p-3">
            <div className="flex items-center gap-1.5">
              <Sparkles className="size-3.5 text-primary" />
              <p className="text-[11px] font-semibold">Executive narrative</p>
            </div>
            <p className="mt-1.5 text-[11px] leading-relaxed text-muted-foreground">
              The portfolio is carrying <span className="font-semibold text-foreground">{model.summary.onTrack} on-track</span>, <span className="font-semibold text-foreground">{model.summary.atRisk} at-risk</span> and <span className="font-semibold text-foreground">{model.summary.delayed} delayed</span> projects. Net capacity is <span className={cn("font-semibold", netGap > 0 ? "text-danger" : "text-success")}>{formatSigned(netGap, 1)} FTE</span>, while actual AHT is <span className="font-semibold text-foreground">{formatAHT(model.summary.actualAHT)}</span> against a planned {formatAHT(model.summary.expectedAHT)}. {openAlerts > 0 ? `${openAlerts} open alerts require governance attention.` : "No open alerts are currently blocking the portfolio."}
            </p>
          </div>
        </Panel>

        <Panel className="p-4 xl:col-span-5 print:break-inside-avoid">
          <SectionHeading title="Top risks" description="Highest-severity unresolved alerts from the current scope." action={<Link href="/alerts" className="text-[10.5px] font-semibold text-primary hover:underline print:hidden">Alert centre</Link>} />
          <div className="mt-3 space-y-2">
            {boardPack.topRisks.length > 0 ? boardPack.topRisks.map((alert) => (
              <div key={alert.id} className="rounded-xl border border-border/60 bg-card/55 p-2.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  <SeverityBadge severity={alert.severity} />
                  <AlertStatusBadge status={alert.status} />
                  <span className="ml-auto font-mono text-[9px] text-muted-foreground">{projectsById.get(alert.projectId)?.code ?? "—"}</span>
                </div>
                <p className="mt-1 text-[11px] font-semibold">{alert.title}</p>
                <p className="mt-0.5 line-clamp-2 text-[10px] leading-relaxed text-muted-foreground">{alert.recommendedAction}</p>
              </div>
            )) : (
              <div className="rounded-xl border border-dashed border-border/70 bg-muted/20 p-3 text-[10.5px] text-muted-foreground">
                No unresolved alerts in the current scope.
              </div>
            )}
          </div>
          <div className="mt-3 grid gap-2 sm:grid-cols-2 print:grid-cols-2">
            <Link href="/capacity" className="rounded-xl border border-border/60 bg-muted/20 p-2.5 hover:border-primary/25 print:hidden">
              <p className="text-[9px] font-semibold tracking-[0.1em] text-muted-foreground uppercase">Capacity route</p>
              <p className="mt-1 text-[11px] font-semibold">Review plan and simulator</p>
            </Link>
            <Link href="/productivity" className="rounded-xl border border-border/60 bg-muted/20 p-2.5 hover:border-primary/25 print:hidden">
              <p className="text-[9px] font-semibold tracking-[0.1em] text-muted-foreground uppercase">Productivity route</p>
              <p className="mt-1 text-[11px] font-semibold">Inspect AHT drivers</p>
            </Link>
          </div>
        </Panel>
      </div>

      <Panel className="overflow-hidden print:break-inside-avoid">
        <div className="flex flex-wrap items-end justify-between gap-2 border-b border-border/60 px-4 pt-4 pb-3">
          <SectionHeading
            title="Report catalogue"
            description="Each pack exports current filtered data. Preview shows the first rows, scope, and report definition before export."
          />
          <span className="text-[10px] text-muted-foreground">{reports.length} packs · {reports.reduce((acc, report) => acc + report.rows, 0)} rows in scope</span>
        </div>
        <div className="grid gap-3 p-4 md:grid-cols-2 xl:grid-cols-3">
          {reports.map((report) => {
            const CategoryIcon = CATEGORY_META[report.category].icon;
            const isEmpty = report.rows === 0;
            return (
              <article key={report.id} className="flex flex-col rounded-xl border border-border/60 bg-card/55 p-3.5 print:break-inside-avoid">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className={cn("inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[9.5px] font-semibold ring-1 ring-inset", categoryToneClass(report.category))}>
                        <CategoryIcon className="size-3" /> {CATEGORY_META[report.category].label}
                      </span>
                      {report.formats.map((format) => (
                        <span key={format} className="rounded-full border border-border/70 bg-muted/30 px-2 py-0.5 text-[9px] font-medium text-muted-foreground">
                          {format}
                        </span>
                      ))}
                    </div>
                    <h3 className="mt-2 text-[12px] font-semibold leading-snug">{report.title}</h3>
                    <p className="mt-1 text-[10.5px] leading-relaxed text-muted-foreground">{report.description}</p>
                  </div>
                  <div className="neu-inset grid size-8 shrink-0 place-items-center rounded-lg text-primary">
                    <FileText className="size-4" />
                  </div>
                </div>

                <div className="mt-3 grid grid-cols-2 gap-2 text-[10px]">
                  <div className="rounded-lg border border-border/50 bg-muted/20 px-2 py-1.5">
                    <p className="text-[8.5px] tracking-[0.08em] text-muted-foreground uppercase">Rows</p>
                    <p className="metric-numeral mt-0.5 text-[12px] font-semibold">{report.rows}</p>
                  </div>
                  <div className="rounded-lg border border-border/50 bg-muted/20 px-2 py-1.5">
                    <p className="text-[8.5px] tracking-[0.08em] text-muted-foreground uppercase">Owner</p>
                    <p className="mt-0.5 truncate text-[10.5px] font-medium" title={report.owner}>{report.owner}</p>
                  </div>
                </div>

                <div className="mt-2 flex items-center justify-between gap-2 text-[9.5px] text-muted-foreground">
                  <span className="inline-flex items-center gap-1"><Clock3 className="size-3" /> {formatDateTime(report.lastGenerated)}</span>
                  <span>{isEmpty ? "No rows in scope" : "Ready"}</span>
                </div>

                <div className="mt-3 flex flex-wrap gap-1.5 print:hidden">
                  <Button variant="outline" size="sm" onClick={() => setPreviewId(report.id)} aria-label={`Preview ${report.title}`}>
                    <FileStack className="size-3.5" /> Preview
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => downloadReport(report)}
                    disabled={isEmpty}
                    aria-label={`Export ${report.title} as Excel`}
                  >
                    <FileSpreadsheet className="size-3.5" /> Export Excel
                  </Button>
                </div>
                {isEmpty ? (
                  <p className="mt-2 text-[10px] text-warning print:hidden">Export disabled because this scope returns no rows.</p>
                ) : null}
              </article>
            );
          })}
        </div>
      </Panel>

      <Panel className="p-4 print:break-inside-avoid">
        <SectionHeading
          title="Scope and data notes"
          description="Reports use the same filtered demo model as the dashboard. Excel exports are generated client-side from current in-memory data."
        />
        <div className="mt-3 grid gap-2 sm:grid-cols-3">
          <div className="rounded-xl border border-border/60 bg-muted/20 p-3">
            <p className="text-[9px] font-semibold tracking-[0.1em] text-muted-foreground uppercase">Snapshot</p>
            <p className="mt-1 text-[11px] font-semibold">{formatDate(model.asOfDate)}</p>
            <p className="mt-0.5 text-[10px] text-muted-foreground">Generated {formatDateTime(generatedAt)}</p>
          </div>
          <div className="rounded-xl border border-border/60 bg-muted/20 p-3">
            <p className="text-[9px] font-semibold tracking-[0.1em] text-muted-foreground uppercase">Scope</p>
            <p className="mt-1 text-[11px] font-semibold">{activeFilterCount > 0 || filters.search ? `${activeFilterCount + (filters.search ? 1 : 0)} active filter(s)` : "Full programme"}</p>
            <p className="mt-0.5 text-[10px] text-muted-foreground break-words">{scope}</p>
          </div>
          <div className="rounded-xl border border-border/60 bg-muted/20 p-3">
            <p className="text-[9px] font-semibold tracking-[0.1em] text-muted-foreground uppercase">Print / PDF</p>
            <p className="mt-1 text-[11px] font-semibold">Browser print pack</p>
            <p className="mt-0.5 text-[10px] text-muted-foreground">Use Print / PDF pack and choose Save as PDF. No third-party PDF dependency.</p>
          </div>
        </div>
      </Panel>

      <Dialog open={!!selectedReport} onOpenChange={(open) => { if (!open) setPreviewId(null); }}>
        <DialogContent className="max-h-[calc(100vh-2rem)] overflow-hidden sm:max-w-4xl print:hidden">
          {selectedReport ? (
            <>
              <DialogHeader>
                <DialogTitle className="pr-8">{selectedReport.title}</DialogTitle>
                <DialogDescription>
                  {selectedReport.description}
                </DialogDescription>
              </DialogHeader>
              <div className="space-y-3 overflow-y-auto pr-1">
                <div className="flex flex-wrap gap-1.5">
                  <span className={cn("inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[9.5px] font-semibold ring-1 ring-inset", categoryToneClass(selectedReport.category))}>
                    {CATEGORY_META[selectedReport.category].label}
                  </span>
                  <span className="rounded-full border border-border/70 bg-muted/30 px-2 py-0.5 text-[9.5px] text-muted-foreground">Owner: {selectedReport.owner}</span>
                  <span className="rounded-full border border-border/70 bg-muted/30 px-2 py-0.5 text-[9.5px] text-muted-foreground">Rows: {selectedRows.length}</span>
                  <span className="rounded-full border border-border/70 bg-muted/30 px-2 py-0.5 text-[9.5px] text-muted-foreground">Formats: {selectedReport.formats.join(", ")}</span>
                </div>
                <div className="grid gap-2 sm:grid-cols-3 text-[10px]">
                  <div className="rounded-lg border border-border/60 bg-muted/20 px-2.5 py-2"><p className="text-[8.5px] uppercase tracking-[0.08em] text-muted-foreground">Scope</p><p className="mt-0.5 font-medium break-words">{scope}</p></div>
                  <div className="rounded-lg border border-border/60 bg-muted/20 px-2.5 py-2"><p className="text-[8.5px] uppercase tracking-[0.08em] text-muted-foreground">Generated at</p><p className="mt-0.5 font-medium">{formatDateTime(generatedAt)}</p></div>
                  <div className="rounded-lg border border-border/60 bg-muted/20 px-2.5 py-2"><p className="text-[8.5px] uppercase tracking-[0.08em] text-muted-foreground">Snapshot</p><p className="mt-0.5 font-medium">{formatDate(model.asOfDate)}</p></div>
                </div>
                <div>
                  <p className="mb-1.5 text-[9px] font-semibold tracking-[0.1em] text-muted-foreground uppercase">Preview (first {Math.min(8, selectedRows.length)} rows)</p>
                  <PreviewTable rows={selectedRows} columns={selectedReport.previewColumns} />
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-3">
                  <p className="text-[10px] text-muted-foreground">CSV export includes the full current-scope dataset for this pack.</p>
                  <div className="flex gap-1.5">
                    <Button variant="outline" size="sm" onClick={() => setPreviewId(null)}>Close</Button>
                    <Button variant="default" size="sm" onClick={() => downloadReport(selectedReport)} disabled={selectedRows.length === 0}>
                      <FileSpreadsheet className="size-3.5" /> Export Excel
                    </Button>
                  </div>
                </div>
              </div>
            </>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}
