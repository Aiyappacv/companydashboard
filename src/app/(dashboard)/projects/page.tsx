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
import { MilestoneBadge } from "@/components/dashboard/status-badge";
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
import { formatPercent, formatSigned } from "@/lib/utils/format";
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
  | "name"
  | "client"
  | "stage"
  | "status"
  | "eta"
  | "headcount";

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
  const [importOpen, setImportOpen] = React.useState(false);
  const [importFile, setImportFile] = React.useState<File | null>(null);
  const [importPreview, setImportPreview] = React.useState<Record<string, unknown> | null>(null);
  const [importing, setImporting] = React.useState(false);
  const [committing, setCommitting] = React.useState(false);
  const [removing, setRemoving] = React.useState(false);
  const [editOpen, setEditOpen] = React.useState(false);
  const [editId, setEditId] = React.useState<string | null>(null);
  const [savingEdit, setSavingEdit] = React.useState(false);
  const [editForm, setEditForm] = React.useState<Record<string, string>>({});
  const openEdit = (p: Project) => {
    const raw = (p.rawSource || {}) as Record<string, unknown>;
    const g = (k: string, alt?: string) => String((raw[k] ?? alt ?? "") as string);
    setEditId(p.id);
    setEditForm({
      name: p.name || "",
      clientNameRaw: p.clientNameRaw || p.client || "",
      inhouseVendorRaw: p.inhouseVendorRaw || g("InHouse/Vendor"),
      clientLeadRaw: p.clientLeadRaw || g("Client Lead"),
      hdManagerRaw: p.hdManagerRaw || g("HD Manager"),
      projectCurrentStageRaw: p.projectCurrentStageRaw || g("Project Current Stage"),
      rfiDateRaw: p.rfiDateRaw || g("RFI Date"),
      rfiClosureDateRaw: p.rfiClosureDateRaw || g("RFI Closure date"),
      rfiRfpStatusRaw: g("RFI/RFP Status"),
      rfiCommentsRaw: g("RFI Comments"),
      pilotStartDateRaw: p.pilotStartDateRaw || g("Pilot Start Date"),
      pilotEtaDateRaw: p.pilotEtaDateRaw || g("Pilot ETA Date"),
      pilotActualClosureDateRaw: p.pilotActualClosureDateRaw || g("Pilot Actual Closure Date"),
      pilotStatusRaw: g("Pilot Status"),
      pilotCommentsRaw: g("Pilot Comments"),
      productionStartDateRaw: p.productionStartDateRaw || g("Production Start Date"),
      productionEtaDateRaw: p.productionEtaDateRaw || g("Production ETA Date"),
      projectActualClosureDateRaw: p.projectActualClosureDateRaw || g("Project Actual Closure Date"),
      projectStatusRaw: p.projectStatusRaw || g("Project Status"),
      workTypeRaw: p.workTypeRaw || g("Work Type"),
      currentHeadcountReportedRaw: p.currentHeadcountReportedRaw || g("Current Headcount"),
      totalProjectVolumeRaw: p.totalProjectVolumeRaw || g("Total Project Volume"),
      closedVolumeRaw: p.closedVolumeRaw || g("Closed Volume"),
      clientBacklogRaw: p.clientBacklogRaw || g("Client Backlog"),
      slaRaw: p.slaRaw || g("SLA"),
    });
    setEditOpen(true);
  };
  const emptyWorkbookForm = { name:"", clientNameRaw:"", inhouseVendorRaw:"", clientLeadRaw:"", hdManagerRaw:"", projectCurrentStageRaw:"", rfiDateRaw:"", rfiClosureDateRaw:"", rfiRfpStatusRaw:"", rfiCommentsRaw:"", pilotStartDateRaw:"", pilotEtaDateRaw:"", pilotActualClosureDateRaw:"", pilotStatusRaw:"", pilotCommentsRaw:"", productionStartDateRaw:"", productionEtaDateRaw:"", projectActualClosureDateRaw:"", projectStatusRaw:"", workTypeRaw:"", currentHeadcountReportedRaw:"", totalProjectVolumeRaw:"", closedVolumeRaw:"", clientBacklogRaw:"", slaRaw:"" };
  const [form, setForm] = React.useState<Record<string,string>>(emptyWorkbookForm);
  const table = useTableState<SortColumn>("name");

  const metricsByProject = React.useMemo(
    () => new Map(model.metrics.map((metric) => [metric.projectId, metric])),
    [model.metrics],
  );

  const rows: ProjectRow[] = React.useMemo(
    () =>
      model.projects
        .filter((project) => project.sourceWorksheet === "Active Projects")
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
        case "name":
          return row.project.name;
        case "client":
          return row.project.clientNameRaw || row.project.client || "";
        case "stage":
          return row.project.projectCurrentStageRaw || row.project.lifecycleClassification || "";
        case "status":
          return row.project.projectStatusRaw || "";
        case "eta":
          return row.project.productionEtaDateRaw || row.project.eta || "";
        case "headcount":
          return Number(row.project.currentHeadcountReported ?? row.metric.totalHeadcount ?? 0);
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
            <ExportButton filename="fallkm-projects.xlsx" rows={exportRows} label="Export projects" />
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
            {hasPermission("imports.write") ? (
              <Dialog open={importOpen} onOpenChange={(o)=>{ setImportOpen(o); if(!o){ setImportPreview(null); setImportFile(null);} }}>
                <DialogTrigger render={<Button size="sm" variant="outline" />}>Import workbook</DialogTrigger>
                <DialogContent className="max-w-3xl max-h-[85vh] overflow-auto">
                  <DialogHeader><DialogTitle>Import Project Dashboard workbook</DialogTitle></DialogHeader>
                  <div className="space-y-3 text-xs">
                    <Input type="file" accept=".xlsx,.xlsm,.xls" onChange={(e)=>setImportFile(e.target.files?.[0] || null)} />
                    <div className="flex gap-2">
                      <Button size="sm" disabled={!importFile || importing} onClick={async ()=>{ if(!importFile) return; setImporting(true); try { const fd=new FormData(); fd.append("file", importFile); const res = await apiFetch<{data?: Record<string, unknown>}>("/import/projects/preview", { method:"POST", body: fd }); setImportPreview((res.data as Record<string, unknown>) || null); toast.success("Preview ready");  } catch(err:unknown){ const msg = err instanceof Error ? err.message : String(err); toast.error("Preview failed",{description: msg});} finally { setImporting(false);} }}> {importing?"Previewing…":"Preview import"} </Button>
                      <Button size="sm" variant="destructive" disabled={!importFile || !importPreview || committing} onClick={async ()=>{ if(!importFile || !importPreview) return; if(!confirm("Commit this workbook import to company_db? This will apply validated changes.")) return; setCommitting(true); try { const fd=new FormData(); fd.append("file", importFile); const batchId = typeof importPreview.batchId === "string" ? importPreview.batchId : ""; if(batchId) fd.append("batchId", batchId); const res = await apiFetch<{data?: {batchId?: string}}>("/import/projects/commit", { method:"POST", body: fd }); toast.success("Import committed", { description: `Batch ${res.data?.batchId || ""}` }); setImportOpen(false); setImportPreview(null); setImportFile(null); await refresh(); } catch(err:unknown){ const msg = err instanceof Error ? err.message : String(err); toast.error("Commit failed",{description: msg});} finally { setCommitting(false);} }}> {committing?"Committing…":"Confirm & Commit"} </Button>
                    </div>
                    {importPreview ? (
                      <div className="space-y-2">
                        <div className="rounded-lg border p-2">
                          <div className="font-medium">Summary</div>
                          <div className="text-muted-foreground">Sheets: {String((importPreview.summary as Record<string,unknown> | undefined)?.totalSheets ?? "")} · Rows: {String((importPreview.summary as Record<string,unknown> | undefined)?.totalRows ?? "")} · Issues: {String((importPreview.summary as Record<string,unknown> | undefined)?.totalIssues ?? "")} · Matched: {String((importPreview.summary as Record<string,unknown> | undefined)?.matchedRows ?? "")} · Review: {String((importPreview.summary as Record<string,unknown> | undefined)?.reviewRows ?? "")} · New: {String((importPreview.summary as Record<string,unknown> | undefined)?.newRows ?? "")}</div>
                        </div>
                        <div className="rounded-lg border p-2 max-h-56 overflow-auto">
                          <div className="font-medium mb-1">Sheet reconciliation</div>
                          <table className="w-full text-[11px]"><thead><tr><th className="text-left">Sheet</th><th>Rows</th><th>Valid</th><th>Flagged</th><th>Excluded</th><th>Issues</th></tr></thead><tbody>
                            {((importPreview.sheetSummaries as Array<Record<string, unknown>>)||[]).map((s)=><tr key={String(s.sheet)} className="border-t"><td className="py-1">{String(s.sheet)}</td><td className="text-center">{String(s.totalRows)}</td><td className="text-center">{String(s.validRows)}</td><td className="text-center">{String(s.flaggedRows)}</td><td className="text-center">{String(s.excludedRows)}</td><td className="text-center">{String(s.issueCount)}</td></tr>)}
                          </tbody></table>
                        </div>
                        <div className="rounded-lg border p-2 max-h-56 overflow-auto">
                          <div className="font-medium mb-1">Match review (first 50)</div>
                          {((importPreview.matchReviews as Array<Record<string, unknown>>)||[]).slice(0,50).map((m,i)=><div key={i} className="border-t py-1"><span className="font-medium">{String(m.projectName)}</span> <span className="text-muted-foreground">[{String(m.sheet)} row {String(m.rowNumber)}]</span> — <span>{String(m.status)}</span>{m.autoMatch ? <span className="text-muted-foreground"> → {String((m.autoMatch as Record<string,unknown>).code)} {String((m.autoMatch as Record<string,unknown>).name)}</span> : null}</div>)}
                        </div>
                        <div className="text-[11px] text-amber-700">No records are committed until you click “Confirm &amp; Commit”.</div>
                      </div>
                    ) : null}
                  </div>
                </DialogContent>
              </Dialog>
            ) : null}
            {hasPermission("projects.delete") ? (
              <Button size="sm" variant="destructive" disabled={removing} onClick={async ()=>{ if(!confirm("Remove all project data from the dashboard? This will soft-delete all projects. You can import again after.")) return; setRemoving(true); try { const res = await apiFetch<{ok?: boolean; deleted?: number}>("/projects/clear-all", { method:"DELETE" }); toast.success("Projects removed", { description: `${res.deleted ?? 0} project(s) removed.` }); await refresh(); } catch(err:unknown){ toast.error("Remove failed", { description: err instanceof Error ? err.message : String(err) }); } finally { setRemoving(false); } }}>{removing?"Removing…":"Remove data"}</Button>
            ) : null}
            {hasPermission("projects.write") ? (
              <Dialog open={addOpen} onOpenChange={setAddOpen}>
                <DialogTrigger render={<Button size="sm" />}>Add project</DialogTrigger>
                <DialogContent>
                  <DialogHeader><DialogTitle>Add project</DialogTitle></DialogHeader>
                  <form className="space-y-3 max-h-[70vh] overflow-auto pr-1" onSubmit={async (e) => { e.preventDefault(); setSaving(true); try { await apiFetch("/projects/workbook", { method:"POST", body: JSON.stringify(form) }); toast.success("Project created"); setAddOpen(false); setForm(emptyWorkbookForm); await refresh(); } catch (err: unknown) { toast.error("Create failed",{description: err instanceof Error ? err.message : String(err)}); } finally { setSaving(false);} }}>
                    <div className="grid grid-cols-2 gap-2">
                      {[
                        ["name","Project Name"],["clientNameRaw","Client"],["inhouseVendorRaw","InHouse/Vendor"],["clientLeadRaw","Client Lead"],["hdManagerRaw","HD Manager"],["projectCurrentStageRaw","Project Current Stage"],["rfiDateRaw","RFI Date"],["rfiClosureDateRaw","RFI Closure date"],["rfiRfpStatusRaw","RFI/RFP Status"],["rfiCommentsRaw","RFI Comments"],["pilotStartDateRaw","Pilot Start Date"],["pilotEtaDateRaw","Pilot ETA Date"],["pilotActualClosureDateRaw","Pilot Actual Closure Date"],["pilotStatusRaw","Pilot Status"],["pilotCommentsRaw","Pilot Comments"],["productionStartDateRaw","Production Start Date"],["productionEtaDateRaw","Production ETA Date"],["projectActualClosureDateRaw","Project Actual Closure Date"],["projectStatusRaw","Project Status"],["workTypeRaw","Work Type"],["currentHeadcountReportedRaw","Current Headcount"],["totalProjectVolumeRaw","Total Project Volume"],["closedVolumeRaw","Closed Volume"],["clientBacklogRaw","Client Backlog"],["slaRaw","SLA"],
                      ].map(([k,label]) => (
                        <label key={k} className="text-[11px] space-y-1"><span className="text-muted-foreground">{label}</span><Input value={form[k]||""} onChange={(e)=>setForm({...form,[k]:e.target.value})} /></label>
                      ))}
                    </div>
                    <div className="flex gap-2"><Button type="submit" disabled={saving}>{saving?"Saving…":"Create"}</Button><Button type="button" variant="outline" onClick={()=>{ setAddOpen(false); setForm(emptyWorkbookForm); }}>Cancel</Button></div>
                  </form>
                </DialogContent>
              </Dialog>
            ) : null}
            <Dialog open={editOpen} onOpenChange={setEditOpen}>
              <DialogContent className="max-w-3xl max-h-[85vh] overflow-auto">
                <DialogHeader><DialogTitle>Edit project</DialogTitle></DialogHeader>
                <form className="space-y-3" onSubmit={async (e) => { e.preventDefault(); if (!editId) return; setSavingEdit(true); try { await apiFetch(`/projects/${encodeURIComponent(editId)}/workbook`, { method: "PATCH", body: JSON.stringify(editForm) }); toast.success("Project updated"); setEditOpen(false); await refresh(); } catch (err: unknown) { toast.error("Update failed", { description: err instanceof Error ? err.message : String(err) }); } finally { setSavingEdit(false); } }}>
                  <div className="grid grid-cols-2 gap-2">
                    {[
                      ["name","Project Name"],["clientNameRaw","Client"],["inhouseVendorRaw","InHouse/Vendor"],["clientLeadRaw","Client Lead"],["hdManagerRaw","HD Manager"],["projectCurrentStageRaw","Project Current Stage"],["rfiDateRaw","RFI Date"],["rfiClosureDateRaw","RFI Closure date"],["rfiRfpStatusRaw","RFI/RFP Status"],["rfiCommentsRaw","RFI Comments"],["pilotStartDateRaw","Pilot Start Date"],["pilotEtaDateRaw","Pilot ETA Date"],["pilotActualClosureDateRaw","Pilot Actual Closure Date"],["pilotStatusRaw","Pilot Status"],["pilotCommentsRaw","Pilot Comments"],["productionStartDateRaw","Production Start Date"],["productionEtaDateRaw","Production ETA Date"],["projectActualClosureDateRaw","Project Actual Closure Date"],["projectStatusRaw","Project Status"],["workTypeRaw","Work Type"],["currentHeadcountReportedRaw","Current Headcount"],["totalProjectVolumeRaw","Total Project Volume"],["closedVolumeRaw","Closed Volume"],["clientBacklogRaw","Client Backlog"],["slaRaw","SLA"],
                    ].map(([k,label]) => (
                      <label key={k} className="text-[11px] space-y-1"><span className="text-muted-foreground">{label}</span><Input value={editForm[k]||""} onChange={(e)=>setEditForm({...editForm,[k]:e.target.value})} /></label>
                    ))}
                  </div>
                  <div className="flex gap-2"><Button type="submit" disabled={savingEdit}>{savingEdit?"Saving…":"Save"}</Button><Button type="button" variant="outline" onClick={()=>setEditOpen(false)}>Cancel</Button></div>
                </form>
              </DialogContent>
            </Dialog>
          </div>
        </div>

        {pageRows.length === 0 ? (
          <div className="p-4">
            <NoResults query={query || model.filters.search} onReset={resetLocal} />
          </div>
        ) : (
          <>
            <Table className="min-w-[2400px] text-xs">
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead className="pl-4">S.No</TableHead>
                  <TableHead>Client</TableHead>
                  <SortHeader column="name" label="Project Name" active={table.sort.column === "name"} direction={table.sort.direction} onSort={table.onSort} />
                  <TableHead>InHouse/Vendor</TableHead>
                  <TableHead>Client Lead</TableHead>
                  <TableHead>HD Manager</TableHead>
                  <TableHead>Project Current Stage</TableHead>
                  <TableHead>RFI Date</TableHead>
                  <TableHead>RFI Closure date</TableHead>
                  <TableHead>RFI/RFP Status</TableHead>
                  <TableHead>RFI Comments</TableHead>
                  <TableHead>Pilot Start Date</TableHead>
                  <TableHead>Pilot ETA Date</TableHead>
                  <TableHead>Pilot Actual Closure Date</TableHead>
                  <TableHead>Pilot Status</TableHead>
                  <TableHead>Pilot Comments</TableHead>
                  <TableHead>Production Start Date</TableHead>
                  <TableHead>Production ETA Date</TableHead>
                  <TableHead>Project Actual Closure Date</TableHead>
                  <TableHead>Project Status</TableHead>
                  <TableHead>Work Type</TableHead>
                  <TableHead className="text-right">Current Headcount</TableHead>
                  <TableHead className="text-right">Total Project Volume</TableHead>
                  <TableHead className="text-right">Closed Volume</TableHead>
                  <TableHead className="text-right">Client Backlog</TableHead>
                  <TableHead>SLA</TableHead>
                  <TableHead className="pr-4 text-right"><span className="sr-only">Open</span></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {pageRows.map(({ project, metric }, idx) => {
                  const isExpanded = expanded.has(project.id);
                  const detailId = `project-phases-${project.id}`;
                  const raw = (project.rawSource || {}) as Record<string, unknown>;
                  const v = (key: string, ...alts: (string | undefined | null)[]) => {
                    for (const k of [key, ...alts]) { const val = k ? raw[k] : undefined; if (val !== undefined && val !== null && String(val).trim() !== "") return String(val); }
                    return "";
                  };
                  const sno = v("S.No") || String((safePage - 1) * table.pageSize + idx + 1);
                  const client = project.clientNameRaw || project.client || v("Client");
                  const inhouse = project.inhouseVendorRaw || v("InHouse/Vendor");
                  const clientLead = project.clientLeadRaw || v("Client Lead");
                  const hdManager = project.hdManagerRaw || v("HD Manager");
                  const stage = project.projectCurrentStageRaw || project.lifecycleClassification || v("Project Current Stage");
                  const rfiDate = project.rfiDateRaw || v("RFI Date");
                  const rfiClosure = project.rfiClosureDateRaw || v("RFI Closure date");
                  const rfiStatus = v("RFI/RFP Status");
                  const rfiComments = v("RFI Comments");
                  const pilotStart = project.pilotStartDateRaw || v("Pilot Start Date");
                  const pilotEta = project.pilotEtaDateRaw || v("Pilot ETA Date");
                  const pilotClose = project.pilotActualClosureDateRaw || v("Pilot Actual Closure Date");
                  const pilotStatus = v("Pilot Status");
                  const pilotComments = v("Pilot Comments");
                  const prodStart = project.productionStartDateRaw || v("Production Start Date", "Project Start Date");
                  const prodEta = project.productionEtaDateRaw || v("Production ETA Date", "Project ETA Date");
                  const actualClose = project.projectActualClosureDateRaw || v("Project Actual Closure Date");
                  const status = project.projectStatusRaw || v("Project Status");
                  const workType = project.workTypeRaw || v("Work Type");
                  const hc = project.currentHeadcountReportedRaw ?? (project.currentHeadcountReported ?? metric.totalHeadcount);
                  const totalVol = project.totalProjectVolumeRaw ?? v("Total Project Volume") ?? project.plannedProduction ?? "";
                  const closed = project.closedVolumeRaw ?? v("Closed Volume") ?? project.actualProduction ?? "";
                  const backlog = project.clientBacklogRaw ?? v("Client Backlog") ?? "";
                  const sla = project.slaRaw ?? v("SLA") ?? "";
                  return (
                    <React.Fragment key={project.id}>
                      <TableRow className="group cursor-pointer" onClick={() => { setSelected(project.id); setDrawerOpen(true); }}>
                        <TableCell className="pl-4">
                          <div className="flex items-center gap-1.5">
                            <button type="button" aria-expanded={isExpanded} aria-controls={detailId}
                              aria-label={`${isExpanded ? "Collapse" : "Expand"} ${project.name} details`}
                              onClick={(e) => { e.stopPropagation(); toggleExpanded(project.id); }}
                              className="inline-flex h-5 shrink-0 items-center rounded-md border border-border/60 bg-card/70 px-1 text-[9px] text-muted-foreground hover:text-foreground">
                              <ChevronRight className={cn("size-3 transition-transform", isExpanded && "rotate-90")} />
                            </button>
                            <span>{sno}</span>
                          </div>
                        </TableCell>
                        <TableCell>{client}</TableCell>
                        <TableCell className="max-w-[260px]"><div className="truncate font-medium group-hover:text-primary" title={project.name}>{project.name}</div><div className="text-[9px] text-muted-foreground truncate">{project.code}{project.isDraftPipeline?" · Draft":""}{project.needsReview?" · Review":""}</div></TableCell>
                        <TableCell>{inhouse}</TableCell>
                        <TableCell className="max-w-[160px] truncate" title={clientLead}>{clientLead}</TableCell>
                        <TableCell className="max-w-[160px] truncate" title={hdManager}>{hdManager}</TableCell>
                        <TableCell>{stage}</TableCell>
                        <TableCell>{rfiDate}</TableCell>
                        <TableCell>{rfiClosure}</TableCell>
                        <TableCell>{rfiStatus}</TableCell>
                        <TableCell className="max-w-[220px] truncate" title={rfiComments}>{rfiComments}</TableCell>
                        <TableCell>{pilotStart}</TableCell>
                        <TableCell>{pilotEta}</TableCell>
                        <TableCell>{pilotClose}</TableCell>
                        <TableCell>{pilotStatus}</TableCell>
                        <TableCell className="max-w-[220px] truncate" title={pilotComments}>{pilotComments}</TableCell>
                        <TableCell>{prodStart}</TableCell>
                        <TableCell>{prodEta}</TableCell>
                        <TableCell>{actualClose}</TableCell>
                        <TableCell>{status}</TableCell>
                        <TableCell className="max-w-[220px] truncate" title={workType}>{workType}</TableCell>
                        <TableCell className="text-right metric-numeral">{String(hc ?? "")}</TableCell>
                        <TableCell className="text-right metric-numeral">{String(totalVol ?? "")}</TableCell>
                        <TableCell className="text-right metric-numeral">{String(closed ?? "")}</TableCell>
                        <TableCell className="text-right metric-numeral">{String(backlog ?? "")}</TableCell>
                        <TableCell>{sla}</TableCell>
                        <TableCell className="pr-4 text-right">
                          <div className="flex items-center justify-end gap-1" onClick={(e) => e.stopPropagation()}>
                            {hasPermission("projects.write") ? <Button size="xs" variant="ghost" className="h-6 px-1.5 text-[9px]" onClick={() => openEdit(project)}>Edit</Button> : null}
                            {hasPermission("projects.delete") ? <Button size="xs" variant="ghost" className="h-6 px-1.5 text-[9px] text-destructive" onClick={async () => { if (!confirm(`Delete project ${project.code}?`)) return; try { await apiFetch(`/projects/${encodeURIComponent(project.id)}`, { method: "DELETE" }); toast.success("Project deleted"); await refresh(); } catch (err: unknown) { toast.error("Delete failed", { description: err instanceof Error ? err.message : String(err) }); } }}>Del</Button> : null}
                            <ChevronRight className="size-3.5 text-muted-foreground/50 group-hover:text-primary" />
                          </div>
                        </TableCell>
                      </TableRow>
                      {isExpanded ? (
                        <TableRow className="bg-muted/15 hover:bg-muted/15">
                          <TableCell colSpan={27} className="p-0 whitespace-normal">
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
