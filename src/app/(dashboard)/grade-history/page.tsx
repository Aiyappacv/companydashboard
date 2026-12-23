"use client";

import * as React from "react";
import { toast } from "sonner";
import { Download, History, Star, Users, UserCheck } from "lucide-react";
import { useAuth } from "@/components/providers/auth-provider";
import { PageHeader } from "@/components/dashboard/page-header";
import { apiFetch, apiFetchBlob } from "@/lib/api/client";
import { DASHBOARD_DATA_MUTATED, DASHBOARD_DATA_REFRESHED } from "@/lib/data-events";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

type HistoryRow = {
  sNo: number;
  employeeId?: string | null;
  employeeUuid?: string | null;
  employeeName?: string | null;
  email?: string | null;
  managerId?: string | null;
  managerUuid?: string | null;
  managerName?: string | null;
  project1Name?: string | null; project1Grade?: string | null;
  project2Name?: string | null; project2Grade?: string | null;
  project3Name?: string | null; project3Grade?: string | null;
  project4Name?: string | null; project4Grade?: string | null;
  project5Name?: string | null; project5Grade?: string | null;
  overallGrade?: string | null;
  averageGrade?: number | null;
  rehire?: string | null;
  gradingDate?: string | null;
  status?: string | null;
};

type ApiResp = {
  data: HistoryRow[];
  total: number;
  page: number;
  pageSize: number;
  summary: { totalRecords: number; totalEmployeesGraded: number; totalManagersSubmitted: number; averageGrade: number | null };
  filters: { managers: {id:string;name:string}[]; projects: {id:string;name:string}[]; statuses: string[]; grades: number[]; overallGrades?: string[]; rehireOptions?: string[] };
};

function gradeTone(grade?: string | null) {
  const g = (grade || "").trim();
  if (!g || g === "—") return "text-muted-foreground";
  const n = Number(g.split("/")[0]);
  if (n >= 4) return "text-emerald-700 bg-emerald-50 border-emerald-200";
  if (n === 3) return "text-amber-700 bg-amber-50 border-amber-200";
  if (n > 0) return "text-rose-700 bg-rose-50 border-rose-200";
  return "text-muted-foreground";
}

function GradePill({ value }: { value?: string | null }) {
  if (!value || value === "—") return <span className="text-muted-foreground">—</span>;
  return <span className={cn("inline-flex min-w-[42px] items-center justify-center rounded-md border px-1.5 py-0.5 text-[11px] font-semibold tabular-nums", gradeTone(value))}>{value}</span>;
}

function RehireBadge({ value }: { value?: string | null }) {
  const yes = (value || "").trim().toLowerCase() === "yes";
  return (
    <span className={cn(
      "inline-flex min-w-[48px] items-center justify-center rounded-full border px-2 py-0.5 text-[11px] font-semibold",
      yes ? "border-emerald-200 bg-emerald-50 text-emerald-700" : "border-slate-200 bg-slate-100 text-slate-600"
    )}>
      {yes ? "Yes" : "No"}
    </span>
  );
}

export default function GradeHistoryPage() {
  const { user } = useAuth();
  const isSuperuser = (user?.role || "").toUpperCase() === "SUPERUSER";

  const [rows, setRows] = React.useState<HistoryRow[]>([]);
  const [total, setTotal] = React.useState(0);
  const [page, setPage] = React.useState(1);
  const [loading, setLoading] = React.useState(false);
  const [exporting, setExporting] = React.useState(false);
  const [summary, setSummary] = React.useState<ApiResp["summary"]>({ totalRecords: 0, totalEmployeesGraded: 0, totalManagersSubmitted: 0, averageGrade: null });
  const [filterOptions, setFilterOptions] = React.useState<ApiResp["filters"]>({ managers: [], projects: [], statuses: ["Submitted","Corrected"], grades: [1,2,3,4,5], overallGrades: [], rehireOptions: ["Yes","No"] });

  const [search, setSearch] = React.useState("");
  const [managerId, setManagerId] = React.useState("all");
  const [projectId, setProjectId] = React.useState("all");
  const [grade, setGrade] = React.useState("all");
  const [overallGrade, setOverallGrade] = React.useState("all");
  const [rehire, setRehire] = React.useState("all");
  const [status, setStatus] = React.useState("all");
  const [dateFrom, setDateFrom] = React.useState("");
  const [dateTo, setDateTo] = React.useState("");

  const pageSize = 25;

  const load = React.useCallback(async (opts?: { silent?: boolean }) => {
    if (!isSuperuser) return;
    const silent = !!opts?.silent;
    if (!silent) setLoading(true);
    try {
      const params = new URLSearchParams();
      params.set("page", String(page));
      params.set("pageSize", String(pageSize));
      if (search.trim()) params.set("search", search.trim());
      if (managerId !== "all") params.set("managerId", managerId);
      if (projectId !== "all") params.set("projectId", projectId);
      if (grade !== "all") params.set("grade", grade);
      if (overallGrade !== "all") params.set("overallGrade", overallGrade);
      if (rehire !== "all") params.set("rehire", rehire);
      if (status !== "all") params.set("status", status);
      if (dateFrom) params.set("dateFrom", dateFrom);
      if (dateTo) params.set("dateTo", dateTo);
      const res = await apiFetch<ApiResp>(`/evaluations/admin/grade-history?${params.toString()}`);
      setRows(res.data || []);
      setTotal(res.total || 0);
      setSummary(res.summary || { totalRecords: 0, totalEmployeesGraded: 0, totalManagersSubmitted: 0, averageGrade: null });
      setFilterOptions(res.filters || { managers: [], projects: [], statuses: ["Submitted","Corrected"], grades: [1,2,3,4,5], overallGrades: [], rehireOptions: ["Yes","No"] });
    } catch (e: unknown) {
      if (!silent) {
        toast.error("Failed to load grade history", { description: e instanceof Error ? e.message : String(e) });
        setRows([]);
        setTotal(0);
      }
    } finally {
      if (!silent) setLoading(false);
    }
  }, [isSuperuser, page, search, managerId, projectId, grade, overallGrade, rehire, status, dateFrom, dateTo]);

  // Defer to a microtask so the initial load does not synchronously call setState
  // inside the effect body (react-hooks/set-state-in-effect) while preserving behavior.
  React.useEffect(() => { queueMicrotask(() => { void load(); }); }, [load]);

  // Realtime updates when grading happens elsewhere (silent to avoid flicker).
  React.useEffect(() => {
    if (!isSuperuser) return;
    const refresh = () => { void load({ silent: true }); };
    const onFocus = () => { if (document.visibilityState === "visible") refresh(); };
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onFocus);
    window.addEventListener(DASHBOARD_DATA_MUTATED, refresh as EventListener);
    window.addEventListener(DASHBOARD_DATA_REFRESHED, refresh as EventListener);
    const id = window.setInterval(() => { if (document.visibilityState === "visible") refresh(); }, 5000);
    return () => {
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onFocus);
      window.removeEventListener(DASHBOARD_DATA_MUTATED, refresh as EventListener);
      window.removeEventListener(DASHBOARD_DATA_REFRESHED, refresh as EventListener);
      window.clearInterval(id);
    };
  }, [isSuperuser, load]);

  async function onExport() {
    setExporting(true);
    try {
      const params = new URLSearchParams();
      if (search.trim()) params.set("search", search.trim());
      if (managerId !== "all") params.set("managerId", managerId);
      if (projectId !== "all") params.set("projectId", projectId);
      if (grade !== "all") params.set("grade", grade);
      if (overallGrade !== "all") params.set("overallGrade", overallGrade);
      if (rehire !== "all") params.set("rehire", rehire);
      if (status !== "all") params.set("status", status);
      if (dateFrom) params.set("dateFrom", dateFrom);
      if (dateTo) params.set("dateTo", dateTo);
      const { blob, filename } = await apiFetchBlob(`/evaluations/admin/grade-history/export?${params.toString()}`);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename || "employee-grade-history.xlsx";
      document.body.appendChild(a); a.click(); a.remove();
      URL.revokeObjectURL(url);
    } catch (e: unknown) {
      toast.error("Export failed", { description: e instanceof Error ? e.message : String(e) });
    } finally {
      setExporting(false);
    }
  }

  if (!isSuperuser) {
    return (
      <div className="space-y-6">
        <PageHeader title="Employee Grade History" description="Superuser access only." />
        <Card><CardContent className="py-10 text-center text-sm text-muted-foreground">You do not have permission to view this page.</CardContent></Card>
      </div>
    );
  }

  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <PageHeader title="Employee Grade History" description="Centralized record of employee performance grades submitted by managers across projects." />
        <Button variant="outline" onClick={() => void onExport()} disabled={exporting}>
          <Download className="mr-2 size-4" />{exporting ? "Exporting..." : "Export Excel"}
        </Button>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Card><CardHeader className="pb-2"><CardDescription>Total Grading Records</CardDescription><CardTitle className="text-2xl">{summary.totalRecords}</CardTitle></CardHeader><CardContent className="pt-0 text-[11px] text-muted-foreground"><span className="inline-flex items-center gap-1"><History className="size-3.5" />Consolidated employee records</span></CardContent></Card>
        <Card><CardHeader className="pb-2"><CardDescription>Total Employees Graded</CardDescription><CardTitle className="text-2xl">{summary.totalEmployeesGraded}</CardTitle></CardHeader><CardContent className="pt-0 text-[11px] text-muted-foreground"><span className="inline-flex items-center gap-1"><Users className="size-3.5" />Unique employees</span></CardContent></Card>
        <Card><CardHeader className="pb-2"><CardDescription>Total Managers Submitted</CardDescription><CardTitle className="text-2xl">{summary.totalManagersSubmitted}</CardTitle></CardHeader><CardContent className="pt-0 text-[11px] text-muted-foreground"><span className="inline-flex items-center gap-1"><UserCheck className="size-3.5" />Unique managers</span></CardContent></Card>
        <Card><CardHeader className="pb-2"><CardDescription>Average Performance Grade</CardDescription><CardTitle className="text-2xl">{summary.averageGrade != null ? summary.averageGrade.toFixed(2) : "—"}</CardTitle></CardHeader><CardContent className="pt-0 text-[11px] text-muted-foreground"><span className="inline-flex items-center gap-1"><Star className="size-3.5" />Out of 5</span></CardContent></Card>
      </div>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Grade History</CardTitle>
          <CardDescription>Consolidated project-wise employee grading history (one row per employee). Updates automatically when grades are submitted or corrected.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
            <div className="space-y-1">
              <label className="text-[11px] font-medium text-muted-foreground">Search</label>
              <Input placeholder="EMP ID / name / email" value={search} onChange={(e) => { setPage(1); setSearch(e.target.value); }} />
            </div>
            <div className="space-y-1">
              <label className="text-[11px] font-medium text-muted-foreground">Manager</label>
              <Select value={managerId} onValueChange={(v) => { setPage(1); setManagerId(v || "all"); }}>
                <SelectTrigger><SelectValue placeholder="All managers" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All managers</SelectItem>
                  {filterOptions.managers.map((m) => <SelectItem key={m.id} value={m.id}>{m.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <label className="text-[11px] font-medium text-muted-foreground">Project</label>
              <Select value={projectId} onValueChange={(v) => { setPage(1); setProjectId(v || "all"); }}>
                <SelectTrigger><SelectValue placeholder="All projects" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All projects</SelectItem>
                  {filterOptions.projects.map((p) => <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <label className="text-[11px] font-medium text-muted-foreground">Project Grade</label>
              <Select value={grade} onValueChange={(v) => { setPage(1); setGrade(v || "all"); }}>
                <SelectTrigger><SelectValue placeholder="All project grades" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All project grades</SelectItem>
                  {[1,2,3,4,5].map((g) => <SelectItem key={g} value={String(g)}>{g}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <label className="text-[11px] font-medium text-muted-foreground">Overall Grade</label>
              <Select value={overallGrade} onValueChange={(v) => { setPage(1); setOverallGrade(v || "all"); }}>
                <SelectTrigger><SelectValue placeholder="All overall grades" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All overall grades</SelectItem>
                  {(filterOptions.overallGrades || []).map((g) => <SelectItem key={g} value={g}>{g}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <label className="text-[11px] font-medium text-muted-foreground">Rehire</label>
              <Select value={rehire} onValueChange={(v) => { setPage(1); setRehire(v || "all"); }}>
                <SelectTrigger><SelectValue placeholder="All rehire" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All rehire</SelectItem>
                  <SelectItem value="Yes">Yes</SelectItem>
                  <SelectItem value="No">No</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <label className="text-[11px] font-medium text-muted-foreground">Status</label>
              <Select value={status} onValueChange={(v) => { setPage(1); setStatus(v || "all"); }}>
                <SelectTrigger><SelectValue placeholder="All statuses" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All statuses</SelectItem>
                  <SelectItem value="Submitted">Submitted</SelectItem>
                  <SelectItem value="Corrected">Corrected</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <label className="text-[11px] font-medium text-muted-foreground">Date From</label>
              <Input type="date" value={dateFrom} onChange={(e) => { setPage(1); setDateFrom(e.target.value); }} />
            </div>
            <div className="space-y-1">
              <label className="text-[11px] font-medium text-muted-foreground">Date To</label>
              <Input type="date" value={dateTo} onChange={(e) => { setPage(1); setDateTo(e.target.value); }} />
            </div>
            <div className="flex items-end">
              <Button variant="outline" className="w-full" onClick={() => { setSearch(""); setManagerId("all"); setProjectId("all"); setGrade("all"); setOverallGrade("all"); setRehire("all"); setStatus("all"); setDateFrom(""); setDateTo(""); setPage(1); }}>Clear filters</Button>
            </div>
          </div>

          <div className="max-h-[68vh] overflow-auto rounded-xl border border-border/70 bg-background/60">
            <Table className="min-w-[2050px] text-[12px]">
              <TableHeader className="sticky top-0 z-20">
                <TableRow className="bg-muted/40 hover:bg-muted/40">
                  <TableHead className="sticky left-0 z-30 w-[64px] min-w-[64px] bg-muted/40">S.No.</TableHead>
                  <TableHead className="sticky left-[64px] z-30 w-[110px] min-w-[110px] bg-muted/40">EMP ID</TableHead>
                  <TableHead className="sticky left-[174px] z-30 min-w-[180px] bg-muted/40">Employee Name</TableHead>
                  <TableHead className="min-w-[260px]">Email</TableHead>
                  <TableHead className="min-w-[180px]">Manager</TableHead>
                  <TableHead className="min-w-[180px]">Project 1</TableHead>
                  <TableHead className="min-w-[120px]">Project 1 Grade</TableHead>
                  <TableHead className="min-w-[180px]">Project 2</TableHead>
                  <TableHead className="min-w-[120px]">Project 2 Grade</TableHead>
                  <TableHead className="min-w-[180px]">Project 3</TableHead>
                  <TableHead className="min-w-[120px]">Project 3 Grade</TableHead>
                  <TableHead className="min-w-[180px]">Project 4</TableHead>
                  <TableHead className="min-w-[120px]">Project 4 Grade</TableHead>
                  <TableHead className="min-w-[180px]">Project 5</TableHead>
                  <TableHead className="min-w-[120px]">Project 5 Grade</TableHead>
                  <TableHead className="min-w-[120px]">Overall Grade</TableHead>
                  <TableHead className="min-w-[100px]">Rehire</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {loading ? (
                  <TableRow><TableCell colSpan={17} className="py-10 text-center text-muted-foreground">Loading grade history...</TableCell></TableRow>
                ) : rows.length === 0 ? (
                  <TableRow><TableCell colSpan={17} className="py-10 text-center text-muted-foreground">No grading records found.</TableCell></TableRow>
                ) : rows.map((r, idx) => (
                  <TableRow key={`${r.employeeUuid || r.employeeId || idx}`} className="hover:bg-muted/20">
                    <TableCell className="sticky left-0 z-10 bg-background font-medium">{r.sNo}</TableCell>
                    <TableCell className="sticky left-[64px] z-10 bg-background font-medium">{r.employeeId || "—"}</TableCell>
                    <TableCell className="sticky left-[174px] z-10 bg-background">{r.employeeName || "—"}</TableCell>
                    <TableCell className="min-w-[260px] text-foreground/90">
                      <span className="block max-w-[320px] truncate" title={r.email || undefined}>{r.email || "—"}</span>
                    </TableCell>
                    <TableCell className="max-w-[220px] truncate" title={r.managerName || undefined}>{r.managerName || "—"}</TableCell>
                    <TableCell className="max-w-[220px] truncate" title={r.project1Name || undefined}>{r.project1Name || "—"}</TableCell>
                    <TableCell><GradePill value={r.project1Grade || "—"} /></TableCell>
                    <TableCell className="max-w-[220px] truncate" title={r.project2Name || undefined}>{r.project2Name || "—"}</TableCell>
                    <TableCell><GradePill value={r.project2Grade || "—"} /></TableCell>
                    <TableCell className="max-w-[220px] truncate" title={r.project3Name || undefined}>{r.project3Name || "—"}</TableCell>
                    <TableCell><GradePill value={r.project3Grade || "—"} /></TableCell>
                    <TableCell className="max-w-[220px] truncate" title={r.project4Name || undefined}>{r.project4Name || "—"}</TableCell>
                    <TableCell><GradePill value={r.project4Grade || "—"} /></TableCell>
                    <TableCell className="max-w-[220px] truncate" title={r.project5Name || undefined}>{r.project5Name || "—"}</TableCell>
                    <TableCell><GradePill value={r.project5Grade || "—"} /></TableCell>
                    <TableCell className="font-semibold tabular-nums">{r.overallGrade || "—"}</TableCell>
                    <TableCell><RehireBadge value={r.rehire} /></TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>

          <div className="flex items-center justify-between gap-3 text-sm">
            <div className="text-muted-foreground">Showing {rows.length ? ((page - 1) * pageSize + 1) : 0}-{(page - 1) * pageSize + rows.length} of {total}</div>
            <div className="flex items-center gap-2">
              <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))}>Previous</Button>
              <div className="text-muted-foreground">Page {page} / {totalPages}</div>
              <Button variant="outline" size="sm" disabled={page >= totalPages} onClick={() => setPage((p) => Math.min(totalPages, p + 1))}>Next</Button>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
