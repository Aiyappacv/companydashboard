"use client";

import * as React from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  ArrowUpRight,
  CalendarRange,
  CircleAlert,
  ChevronRight,
  FolderKanban,
  Gauge,
  ListFilter,
  Rows3,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import { useDashboard } from "@/components/providers/dashboard-provider";
import { useAuth } from "@/components/providers/auth-provider";
import { apiFetch } from "@/lib/api/client";
import { PageHeader, Panel, SectionHeading } from "@/components/dashboard/page-header";
import { RagBadge, PriorityBadge, MilestoneBadge } from "@/components/dashboard/status-badge";
import { ComparisonBar, ProgressBar } from "@/components/dashboard/progress";
import { PortfolioTimeline } from "@/components/dashboard/portfolio-timeline";
import { ProjectDrawer } from "@/components/dashboard/project-drawer";
import { ExportButton } from "@/components/dashboard/export-button";
import { NoResults } from "@/components/dashboard/states";
import { Pagination, SearchInput, SortHeader, useTableState } from "@/components/dashboard/table-tools";
import { Segmented } from "@/components/dashboard/segmented";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { computeCapacityPlan } from "@/lib/calculations";
import { formatAHT, formatPercent, formatSigned } from "@/lib/utils/format";
import { diffDays, formatDate } from "@/lib/utils/date";
import type {
  RagStatus,
  Project,
  ProjectMetrics,
  CapacityPlan,
  ProjectPhaseName,
} from "@/types";
import { cn } from "@/lib/utils";

const PHASE_LABELS: Record<ProjectPhaseName, string> = {
  feasibility: "Feasibility",
  pilot: "Pilot",
  production: "Production",
  rework: "Rework",
};

function phaseWindow(project: Project, name: ProjectPhaseName): string {
  const phase = project.phases.find((entry) => entry.name === name);
  return phase ? `${phase.startDate} to ${phase.endDate}` : "";
}

type SortColumn =
  | "code"
  | "name"
  | "progress"
  | "variance"
  | "eta"
  | "headcount"
  | "utilization";

interface ProjectRow {
  project: Project;
  metric: ProjectMetrics;
  plan: CapacityPlan;
}

function ProjectsFallback() {
  return (
    <div className="space-y-4">
      <Skeleton className="h-20 w-full rounded-2xl" />
      <Skeleton className="h-[280px] w-full rounded-2xl" />
      <Skeleton className="h-16 w-full rounded-2xl" />
      <Skeleton className="h-[420px] w-full rounded-2xl" />
    </div>
  );
}

function ProjectsView() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { model, refresh } = useDashboard();
  const { hasPermission } = useAuth();
  const [query, setQuery] = React.useState("");
  const [rag, setRag] = React.useState<RagStatus | "all">("all");
  const [priority, setPriority] = React.useState<"all" | "high" | "medium" | "low">("all");
  const [view, setView] = React.useState<"table" | "timeline">("table");
  const [selected, setSelected] = React.useState<string | null>(
    searchParams.get("project"),
  );
  const [drawerOpen, setDrawerOpen] = React.useState(
    Boolean(searchParams.get("project")),
  );
  const [expanded, setExpanded] = React.useState<Set<string>>(() => new Set());
  const [addOpen, setAddOpen] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  const [form, setForm] = React.useState({ name:"", client:"Northwind Retail", businessUnit:"Customer Experience", workType:"Voice", priority:"medium", managerId:"FKL-001", assistantManagerId:"FKL-004", operationsManagerId:"FKL-006", seniorManagerId:"FKL-008", startDate:"2026-12-03", endDate:"2027-12-03", eta:"2027-12-03", projectAHT:300, actualAHT:300, plannedProduction:10000, actualProduction:0 });
  const table = useTableState<SortColumn>("code");

  const metricsByProject = React.useMemo(
    () => new Map(model.metrics.map((metric) => [metric.projectId, metric])),
    [model.metrics],
  );

  const rows: ProjectRow[] = React.useMemo(
    () =>
      model.projects
        .map((project) => {
          const metric = metricsByProject.get(project.id);
          if (!metric) return null;
          return {
            project,
            metric,
            plan: computeCapacityPlan(project, metric, model.asOfDate, model.assumptions),
          };
        })
        .filter((row): row is ProjectRow => Boolean(row)),
    [model.projects, metricsByProject, model.asOfDate, model.assumptions],
  );

  const filtered = React.useMemo(() => {
    const needle = query.trim().toLowerCase();
    return rows.filter(({ project, metric }) => {
      if (rag !== "all" && metric.rag !== rag) return false;
      if (priority !== "all" && project.priority !== priority) return false;
      if (!needle) return true;
      const manager = model.allEmployees.find((employee) => employee.id === project.managerId);
      return `${project.name} ${project.code} ${project.client} ${project.businessUnit} ${manager?.name ?? ""}`
        .toLowerCase()
        .includes(needle);
    });
  }, [rows, rag, priority, query, model.allEmployees]);

  const sorted = React.useMemo(() => {
    const direction = table.sort.direction === "asc" ? 1 : -1;
    const value = (row: ProjectRow): string | number => {
      switch (table.sort.column) {
        case "code":
          return row.project.code;
        case "name":
          return row.project.name;
        case "progress":
          return row.metric.actualProgress;
        case "variance":
          return row.metric.scheduleVariance;
        case "eta":
          return row.metric.projectedCompletion;
        case "headcount":
          return row.metric.totalHeadcount;
        case "utilization":
          return row.metric.utilization;
      }
    };
    return [...filtered].sort((a, b) => {
      const left = value(a);
      const right = value(b);
      if (typeof left === "number" && typeof right === "number") {
        return (left - right) * direction;
      }
      return String(left).localeCompare(String(right)) * direction;
    });
  }, [filtered, table.sort]);

  const pageCount = Math.max(1, Math.ceil(sorted.length / table.pageSize));
  const safePage = Math.min(table.page, pageCount);
  const pageRows = sorted.slice((safePage - 1) * table.pageSize, safePage * table.pageSize);

  const resetLocal = () => {
    setQuery("");
    setRag("all");
    setPriority("all");
    table.resetPage();
  };

  const toggleExpanded = (projectId: string) => {
    setExpanded((current) => {
      const next = new Set(current);
      if (next.has(projectId)) next.delete(projectId);
      else next.add(projectId);
      return next;
    });
  };

  const exportRows = sorted.map(({ project, metric, plan }) => ({
    code: project.code,
    project: project.name,
    client: project.client,
    business_unit: project.businessUnit,
    work_type: project.workType,
    priority: project.priority,
    manager: model.allEmployees.find((employee) => employee.id === project.managerId)?.name ?? "",
    rag: metric.rag,
    planned_progress: formatPercent(metric.plannedProgress, 1),
    actual_progress: formatPercent(metric.actualProgress, 1),
    variance: formatPercent(metric.scheduleVariance, 1),
    eta: project.eta,
    project_start: project.startDate,
    project_end: project.endDate,
    feasibility_phase: phaseWindow(project, "feasibility"),
    pilot_phase: phaseWindow(project, "pilot"),
    production_phase: phaseWindow(project, "production"),
    rework_phase: phaseWindow(project, "rework"),
    projected_completion: metric.projectedCompletion,
    delay_days: metric.delayDays,
    fte: metric.fteHeadcount,
    contract: metric.contractHeadcount,
    utilization: formatPercent(metric.utilization, 1),
    required_fte: plan.requiredFte,
    capacity_gap: plan.capacityGap,
    actual_aht: project.actualAHT,
    planned_aht: project.projectAHT,
  }));

  const counts = rows.reduce(
    (acc, row) => {
      acc[row.metric.rag] += 1;
      return acc;
    },
    { on_track: 0, at_risk: 0, delayed: 0 } as Record<RagStatus, number>,
  );

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Delivery portfolio · ETA governance"
        title="Projects"
        description="Search, sort and inspect every project. RAG is calculated from schedule variance and projected completion, never set by hand. Open a row for the full ETA rail, milestones, capacity recommendation and signals."
        actions={
          <>
            <Button variant="outline" size="sm" onClick={() => router.push("/capacity")}>
              <Gauge className="size-3.5" /> Capacity planner
            </Button>
            <ExportButton filename="fallkm-projects.csv" rows={exportRows} label="Export projects" />
          </>
        }
      >
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 rounded-xl border border-border/60 bg-card/55 px-3.5 py-2 text-[11px]">
          <span className="inline-flex items-center gap-1.5">
            <span className="status-dot bg-success" />
            <span className="font-semibold">{counts.on_track}</span>
            <span className="text-muted-foreground">on track</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="status-dot bg-warning" />
            <span className="font-semibold">{counts.at_risk}</span>
            <span className="text-muted-foreground">at risk</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="status-dot bg-danger" />
            <span className="font-semibold">{counts.delayed}</span>
            <span className="text-muted-foreground">delayed</span>
          </span>
          <span className="hidden items-center gap-1.5 text-muted-foreground sm:inline-flex">
            <CalendarRange className="size-3" /> As of {formatDate(model.asOfDate)}
          </span>
          <span className="ml-auto text-[10.5px] text-muted-foreground">
            {formatPercent(
              rows.length ? (counts.on_track / rows.length) : 0,
              0,
            )}{" "}
            within tolerance
          </span>
        </div>
      </PageHeader>

      <Panel className="p-3.5 sm:p-4">
        <SectionHeading
          title="Portfolio timeline"
          description="Plan rail, actual progress, ETA marker and forecast completion in one view."
          action={
            <Segmented
              label="Project view"
              value={view}
              onChange={setView}
              options={[
                { value: "table", label: "Table" },
                { value: "timeline", label: "Timeline" },
              ]}
            />
          }
        />
        {view === "timeline" ? (
          <div className="mt-3">
            <PortfolioTimeline
              rows={sorted}
              asOf={model.asOfDate}
              onSelect={(projectId) => {
                setSelected(projectId);
                setDrawerOpen(true);
              }}
            />
          </div>
        ) : (
          <div className="mt-3 grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
            {[
              {
                label: "Active projects",
                value: rows.length,
                hint: "in current scope",
                icon: FolderKanban,
              },
              {
                label: "Weighted FTE",
                value: rows.reduce((acc, row) => acc + row.metric.allocatedFte, 0).toFixed(1),
                hint: "allocated across portfolio",
                icon: Users,
              },
              {
                label: "Forecast slip",
                value: `${rows.filter((row) => row.metric.delayDays > 0).length}`,
                hint: "projects beyond ETA",
                icon: CircleAlert,
              },
              {
                label: "Capacity gap",
                value: formatSigned(
                  rows.reduce((acc, row) => acc + row.plan.capacityGap, 0),
                  1,
                  " FTE",
                ),
                hint: "net required vs allocated",
                icon: Gauge,
              },
            ].map((stat) => {
              const Icon = stat.icon;
              return (
                <div
                  key={stat.label}
                  className="flex items-center gap-2.5 rounded-xl border border-border/60 bg-muted/20 px-3 py-2.5"
                >
                  <span className="neu-inset grid size-8 place-items-center rounded-lg text-primary">
                    <Icon className="size-4" />
                  </span>
                  <div>
                    <p className="text-[9px] font-semibold tracking-[0.1em] text-muted-foreground uppercase">
                      {stat.label}
                    </p>
                    <p className="metric-numeral text-base leading-tight font-semibold">
                      {stat.value}
                    </p>
                    <p className="text-[9px] text-muted-foreground">{stat.hint}</p>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Panel>

      <Panel className="overflow-hidden">
        <div className="flex flex-wrap items-end justify-between gap-2 border-b border-border/60 px-3.5 py-3 sm:px-4">
          <div>
            <h2 className="font-heading text-[13px] font-semibold">Project register</h2>
            <p className="mt-0.5 text-[11px] text-muted-foreground">
              {sorted.length} of {rows.length} projects match the current view. Expand a
              project for lifecycle phase dates.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <SearchInput
              value={query}
              onChange={(value) => {
                setQuery(value);
                table.resetPage();
              }}
              placeholder="Search project, client or manager…"
              label="Search projects"
            />
            <Select
              value={rag}
              onValueChange={(value) => {
                setRag((value as RagStatus | null) ?? "all");
                table.resetPage();
              }}
            >
              <SelectTrigger size="sm" aria-label="Filter by project status" className="bg-card/60">
                <SelectValue />
              </SelectTrigger>
              <SelectContent align="end">
                <SelectItem value="all">All statuses</SelectItem>
                <SelectItem value="on_track">On track</SelectItem>
                <SelectItem value="at_risk">At risk</SelectItem>
                <SelectItem value="delayed">Delayed</SelectItem>
              </SelectContent>
            </Select>
            <Select
              value={priority}
              onValueChange={(value) => {
                setPriority((value as typeof priority | null) ?? "all");
                table.resetPage();
              }}
            >
              <SelectTrigger size="sm" aria-label="Filter by priority" className="bg-card/60">
                <SelectValue />
              </SelectTrigger>
              <SelectContent align="end">
                <SelectItem value="all">All priorities</SelectItem>
                <SelectItem value="high">High</SelectItem>
                <SelectItem value="medium">Medium</SelectItem>
                <SelectItem value="low">Low</SelectItem>
              </SelectContent>
            </Select>
            <Button
              variant="ghost"
              size="xs"
              onClick={resetLocal}
              className="text-muted-foreground"
              disabled={!query && rag === "all" && priority === "all"}
            >
              <ListFilter className="size-3" /> Reset
            </Button>
            {hasPermission("projects.write") ? (
              <Dialog open={addOpen} onOpenChange={setAddOpen}>
                <DialogTrigger render={<Button size="sm" />}>Add project</DialogTrigger>
                <DialogContent>
                  <DialogHeader><DialogTitle>Add project</DialogTitle></DialogHeader>
                  <form className="space-y-3" onSubmit={async (e) => { e.preventDefault(); setSaving(true); try { await apiFetch("/projects", { method:"POST", body: JSON.stringify(form) }); toast.success("Project created"); setAddOpen(false); await refresh(); } catch (err: unknown) { toast.error("Create failed",{description: err instanceof Error ? err.message : String(err)}); } finally { setSaving(false);} }}>
                    <Input placeholder="Project name" value={form.name} onChange={(e)=>setForm({...form,name:e.target.value})} required />
                    <Input placeholder="Client" value={form.client} onChange={(e)=>setForm({...form,client:e.target.value})} required />
                    <Input placeholder="Business unit" value={form.businessUnit} onChange={(e)=>setForm({...form,businessUnit:e.target.value})} required />
                    <Input placeholder="ETA (YYYY-MM-DD)" value={form.eta} onChange={(e)=>setForm({...form,eta:e.target.value})} required />
                    <div className="flex gap-2"><Button type="submit" disabled={saving}>{saving?"Saving…":"Create"}</Button><Button type="button" variant="outline" onClick={()=>setAddOpen(false)}>Cancel</Button></div>
                  </form>
                </DialogContent>
              </Dialog>
            ) : null}
          </div>
        </div>

        {pageRows.length === 0 ? (
          <div className="p-4">
            <NoResults query={query || model.filters.search} onReset={resetLocal} />
          </div>
        ) : (
          <>
            <Table className="min-w-[980px] text-xs">
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <SortHeader
                    column="code"
                    label="Project"
                    active={table.sort.column === "code"}
                    direction={table.sort.direction}
                    onSort={table.onSort}
                    className="pl-4"
                  />
                  <TableHead>Status</TableHead>
                  <SortHeader
                    column="progress"
                    label="Progress"
                    active={table.sort.column === "progress"}
                    direction={table.sort.direction}
                    onSort={table.onSort}
                  />
                  <SortHeader
                    column="variance"
                    label="Variance"
                    active={table.sort.column === "variance"}
                    direction={table.sort.direction}
                    onSort={table.onSort}
                  />
                  <SortHeader
                    column="eta"
                    label="ETA / forecast"
                    active={table.sort.column === "eta"}
                    direction={table.sort.direction}
                    onSort={table.onSort}
                  />
                  <SortHeader
                    column="headcount"
                    label="Team"
                    active={table.sort.column === "headcount"}
                    direction={table.sort.direction}
                    onSort={table.onSort}
                    align="right"
                  />
                  <TableHead className="text-right">AHT</TableHead>
                  <SortHeader
                    column="utilization"
                    label="Util."
                    active={table.sort.column === "utilization"}
                    direction={table.sort.direction}
                    onSort={table.onSort}
                    align="right"
                  />
                  <TableHead className="pr-4 text-right">
                    <span className="sr-only">Open</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {pageRows.map(({ project, metric }) => {
                  const manager = model.allEmployees.find(
                    (employee) => employee.id === project.managerId,
                  );
                  const isExpanded = expanded.has(project.id);
                  const detailId = `project-phases-${project.id}`;
                  return (
                    <React.Fragment key={project.id}>
                      <TableRow
                        className="group cursor-pointer"
                        onClick={() => {
                          setSelected(project.id);
                          setDrawerOpen(true);
                        }}
                      >
                        <TableCell className="py-2.5 pl-4">
                          <div className="flex items-start gap-1.5">
                            <button
                              type="button"
                              aria-expanded={isExpanded}
                              aria-controls={detailId}
                              aria-label={`${isExpanded ? "Collapse" : "Expand"} ${project.name} lifecycle phases`}
                              onClick={(event) => {
                                event.stopPropagation();
                                toggleExpanded(project.id);
                              }}
                              className="mt-0.5 inline-flex h-5 shrink-0 items-center gap-0.5 rounded-md border border-border/60 bg-card/70 px-1 text-[9px] font-medium text-muted-foreground transition-colors hover:border-primary/30 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                            >
                              <ChevronRight
                                className={cn(
                                  "size-3 transition-transform",
                                  isExpanded && "rotate-90",
                                )}
                              />
                              <span>Phases</span>
                            </button>
                            <button
                              type="button"
                              onClick={(event) => {
                                event.stopPropagation();
                                setSelected(project.id);
                                setDrawerOpen(true);
                              }}
                              className="text-left focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                            >
                              <div className="flex items-center gap-1.5">
                                <span className="font-mono text-[9px] text-muted-foreground">
                                  {project.code}
                                </span>
                                <PriorityBadge priority={project.priority} />
                              </div>
                              <p className="mt-0.5 max-w-[230px] truncate text-[11.5px] font-semibold group-hover:text-primary">
                                {project.name}
                              </p>
                              <p className="max-w-[230px] truncate text-[9.5px] text-muted-foreground">
                                {project.client} · {manager?.name ?? "Unassigned"}
                              </p>
                            </button>
                          </div>
                        </TableCell>
                        <TableCell>
                          <RagBadge rag={metric.rag} />
                        </TableCell>
                        <TableCell className="w-[150px]">
                          <ComparisonBar
                            planned={metric.plannedProgress}
                            actual={metric.actualProgress}
                            label={`${project.name} progress`}
                            size="sm"
                          />
                        </TableCell>
                        <TableCell>
                          <span
                            className={cn(
                              "metric-numeral text-[11px] font-semibold",
                              metric.scheduleVariance >= 0
                                ? "text-success"
                                : metric.scheduleVariance <= -0.1
                                  ? "text-danger"
                                  : "text-warning",
                            )}
                          >
                            {formatSigned(metric.scheduleVariance * 100, 1)} pts
                          </span>
                          <p className="text-[9px] text-muted-foreground">
                            {metric.productivityVariance > 0.08 ? "AHT drag" : "AHT healthy"}
                          </p>
                        </TableCell>
                        <TableCell>
                          <p className="text-[10.5px] font-medium">
                            {formatDate(project.eta, { day: "2-digit", month: "short" })}
                          </p>
                          <p
                            className={cn(
                              "text-[9px]",
                              metric.delayDays > 0
                                ? "font-semibold text-danger"
                                : "text-muted-foreground",
                            )}
                          >
                            {metric.delayDays > 0
                              ? `+${metric.delayDays}d forecast`
                              : "within ETA"}
                          </p>
                        </TableCell>
                        <TableCell className="text-right">
                          <p className="metric-numeral text-[11px] font-semibold">
                            {metric.totalHeadcount}
                          </p>
                          <p className="text-[9px] text-muted-foreground">
                            {metric.fteHeadcount}F · {metric.contractHeadcount}C
                          </p>
                        </TableCell>
                        <TableCell className="text-right">
                          <p className="metric-numeral text-[10.5px] font-medium">
                            {formatAHT(project.actualAHT)}
                          </p>
                          <p
                            className={cn(
                              "text-[9px]",
                              metric.productivityVariance > 0.08
                                ? "text-warning"
                                : "text-success",
                            )}
                          >
                            {formatSigned(metric.productivityVariance * 100, 1)}%
                          </p>
                        </TableCell>
                        <TableCell className="text-right">
                          <div className="ml-auto w-14">
                            <ProgressBar
                              value={metric.utilization}
                              label={`${project.name} utilisation`}
                              size="sm"
                              tone={metric.utilization > 0.92 ? "warning" : "primary"}
                            />
                          </div>
                          <p className="mt-0.5 text-[9px] text-muted-foreground">
                            {formatPercent(metric.utilization, 0)}
                          </p>
                        </TableCell>
                        <TableCell className="pr-4 text-right">
                          <ChevronRight className="ml-auto size-3.5 text-muted-foreground/50 group-hover:text-primary" />
                        </TableCell>
                      </TableRow>
                      {isExpanded ? (
                        <TableRow className="bg-muted/15 hover:bg-muted/15">
                          <TableCell colSpan={9} className="p-0 whitespace-normal">
                            <div
                              id={detailId}
                              className="border-b border-border/60 bg-muted/15 px-4 py-3"
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <CalendarRange className="size-3.5 text-primary" />
                                  <h3 className="font-heading text-[11.5px] font-semibold">
                                    Lifecycle phases
                                  </h3>
                                  <span className="text-[10px] text-muted-foreground">
                                    Feasibility → Pilot → Production → Rework
                                  </span>
                                </div>
                                <span className="inline-flex flex-wrap items-center gap-1.5 text-[10px] text-muted-foreground">
                                  Project window
                                  <span className="font-medium text-foreground">
                                    {formatDate(project.startDate)}
                                  </span>
                                  →
                                  <span className="font-medium text-foreground">
                                    {formatDate(project.endDate)}
                                  </span>
                                </span>
                              </div>
                              <div className="mt-2 divide-y divide-border/50 overflow-hidden rounded-lg border border-border/60 bg-card/60">
                                {project.phases.map((phase) => (
                                  <div
                                    key={phase.id}
                                    className="flex flex-wrap items-center gap-x-6 gap-y-1 px-3 py-2"
                                  >
                                    <div className="flex min-w-[140px] items-center gap-2">
                                      <span className="text-[11px] font-semibold">
                                        {PHASE_LABELS[phase.name]} phase
                                      </span>
                                      <MilestoneBadge
                                        status={phase.status}
                                        className="h-5 px-2 text-[10px]"
                                      />
                                    </div>
                                    <span className="text-[10.5px]">
                                      <span className="text-muted-foreground">Start </span>
                                      <span className="font-medium">
                                        {formatDate(phase.startDate)}
                                      </span>
                                    </span>
                                    <span className="text-[10.5px]">
                                      <span className="text-muted-foreground">End </span>
                                      <span className="font-medium">
                                        {formatDate(phase.endDate)}
                                      </span>
                                    </span>
                                    <span className="ml-auto text-[9.5px] text-muted-foreground">
                                      {diffDays(phase.startDate, phase.endDate) + 1} days
                                    </span>
                                  </div>
                                ))}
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
            <div className="border-t border-border/60">
              <Pagination
                page={safePage}
                pageSize={table.pageSize}
                total={sorted.length}
                onPageChange={table.setPage}
                onPageSizeChange={table.setPageSize}
              />
            </div>
          </>
        )}
      </Panel>

      <div className="grid gap-2 sm:grid-cols-3">
        {[
          {
            title: "How RAG is calculated",
            body: "Delayed when variance is ≤ −10% or forecast slip is ≥ 10 days. At risk from −3% variance, 4-day slip, or AHT pressure.",
            href: "/productivity",
            icon: Rows3,
          },
          {
            title: "ETA rail",
            body: "The diamond marks the committed ETA. The dot marks forecast completion from the current run rate.",
            href: "/capacity",
            icon: CalendarRange,
          },
          {
            title: "Need a scoped reset?",
            body: "Top-bar filters apply to every KPI and table. Use Reset all to return to the full programme.",
            href: "/reports",
            icon: ArrowUpRight,
          },
        ].map((entry) => {
          const Icon = entry.icon;
          return (
            <button
              key={entry.title}
              type="button"
              onClick={() => router.push(entry.href)}
              className="group flex items-start gap-2.5 rounded-xl border border-border/60 bg-card/50 p-3 text-left transition-colors hover:border-primary/25 hover:bg-card"
            >
              <span className="neu-inset grid size-7 shrink-0 place-items-center rounded-lg text-primary">
                <Icon className="size-3.5" />
              </span>
              <span>
                <span className="block text-[11px] font-semibold group-hover:text-primary">
                  {entry.title}
                </span>
                <span className="mt-0.5 block text-[10px] leading-relaxed text-muted-foreground">
                  {entry.body}
                </span>
              </span>
            </button>
          );
        })}
      </div>

      <ProjectDrawer
        projectId={selected}
        open={drawerOpen}
        onOpenChange={(open) => setDrawerOpen(open)}
      />
    </div>
  );
}

export default function ProjectsPage() {
  return (
    <React.Suspense fallback={<ProjectsFallback />}>
      <ProjectsView />
    </React.Suspense>
  );
}
