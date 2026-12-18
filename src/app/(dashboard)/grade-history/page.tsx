"use client";

import * as React from "react";
import { toast } from "sonner";
import { Download, History, Star, Users, UserCheck } from "lucide-react";
import { useAuth } from "@/components/providers/auth-provider";
import { PageHeader } from "@/components/dashboard/page-header";
import { apiFetch, apiFetchBlob } from "@/lib/api/client";
import { DASHBOARD_DATA_MUTATED, DASHBOARD_DATA_REFRESHED } from "@/lib/data-events";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";

type HistoryRow = {
  sNo: number;
  id: string;
  employeeId?: string | null;
  employeeName?: string | null;
  managerId?: string | null;
  managerName?: string | null;
  projectId?: string | null;
  projectName?: string | null;
  grade?: number | null;
  gradeDisplay?: string | null;
  performanceRating?: string | null;
  previousGradeDisplay?: string | null;
  comments?: string | null;
  gradingDate?: string | null;
  submittedBy?: string | null;
  correctedBy?: string | null;
  correctionReason?: string | null;
  status?: string | null;
};

type ApiResp = {
  data: HistoryRow[];
  total: number;
  page: number;
  pageSize: number;
  summary: { totalRecords: number; totalEmployeesGraded: number; totalManagersSubmitted: number; averageGrade: number | null };
  filters: { managers: {id:string;name:string}[]; projects: {id:string;name:string}[]; statuses: string[]; grades: number[] };
};

function fmtDateTime(v?: string | null) {
  if (!v) return "—";
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return v;
  return d.toLocaleString();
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
  const [filterOptions, setFilterOptions] = React.useState<ApiResp["filters"]>({ managers: [], projects: [], statuses: ["Submitted","Corrected"], grades: [1,2,3,4,5] });

  const [search, setSearch] = React.useState("");
  const [managerId, setManagerId] = React.useState("all");
  const [projectId, setProjectId] = React.useState("all");
  const [grade, setGrade] = React.useState("all");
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
      if (status !== "all") params.set("status", status);
      if (dateFrom) params.set("dateFrom", dateFrom);
      if (dateTo) params.set("dateTo", dateTo);
      const res = await apiFetch<ApiResp>(`/evaluations/admin/grade-history?${params.toString()}`);
      setRows(res.data || []);
      setTotal(res.total || 0);
      setSummary(res.summary || { totalRecords: 0, totalEmployeesGraded: 0, totalManagersSubmitted: 0, averageGrade: null });
      setFilterOptions(res.filters || { managers: [], projects: [], statuses: ["Submitted","Corrected"], grades: [1,2,3,4,5] });
    } catch (e: unknown) {
      if (!silent) {
        toast.error("Failed to load grade history", { description: e instanceof Error ? e.message : String(e) });
        setRows([]);
        setTotal(0);
      }
    } finally {
      if (!silent) setLoading(false);
    }
  }, [isSuperuser, page, search, managerId, projectId, grade, status, dateFrom, dateTo]);

  // eslint-disable-next-line react-hooks/set-state-in-effect -- initial/filter load
  React.useEffect(() => { void load(); }, [load]);

  // Realtime updates when grading happens elsewhere (silent to avoid flicker).
  React.useEffect(() => {
    if (!isSuperuser) return;
    const refresh = () => { void load({ silent: true }); };
    const onFocus = () => { if (document.visibilityState === "visible") refresh(); };
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onFocus);
    window.addEventListener(DASHBOARD_DATA_MUTATED, refresh as EventListener);
    window.addEventListener(DASHBOARD_DATA_REFRESHED, refresh as EventListener);
    const id = window.setInterval(() => { if (document.visibilityState === "visible") refresh(); }, 15000);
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
        <Card><CardHeader className="pb-2"><CardDescription>Total Grading Records</CardDescription><CardTitle className="text-2xl">{summary.totalRecords}</CardTitle></CardHeader><CardContent className="pt-0 text-[11px] text-muted-foreground"><span className="inline-flex items-center gap-1"><History className="size-3.5" />All submissions & corrections</span></CardContent></Card>
        <Card><CardHeader className="pb-2"><CardDescription>Total Employees Graded</CardDescription><CardTitle className="text-2xl">{summary.totalEmployeesGraded}</CardTitle></CardHeader><CardContent className="pt-0 text-[11px] text-muted-foreground"><span className="inline-flex items-center gap-1"><Users className="size-3.5" />Unique employees</span></CardContent></Card>
        <Card><CardHeader className="pb-2"><CardDescription>Total Managers Submitted</CardDescription><CardTitle className="text-2xl">{summary.totalManagersSubmitted}</CardTitle></CardHeader><CardContent className="pt-0 text-[11px] text-muted-foreground"><span className="inline-flex items-center gap-1"><UserCheck className="size-3.5" />Unique managers</span></CardContent></Card>
        <Card><CardHeader className="pb-2"><CardDescription>Average Performance Grade</CardDescription><CardTitle className="text-2xl">{summary.averageGrade != null ? summary.averageGrade.toFixed(2) : "—"}</CardTitle></CardHeader><CardContent className="pt-0 text-[11px] text-muted-foreground"><span className="inline-flex items-center gap-1"><Star className="size-3.5" />Out of 5</span></CardContent></Card>
      </div>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Grade History</CardTitle>
          <CardDescription>Filter and review all grading submissions and superuser corrections.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
            <Input placeholder="Search employee name / EMP ID" value={search} onChange={(e) => { setPage(1); setSearch(e.target.value); }} />
            <Select value={managerId} onValueChange={(v) => { setPage(1); setManagerId(v || "all"); }}>
              <SelectTrigger><SelectValue placeholder="Manager" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All managers</SelectItem>
                {filterOptions.managers.map((m) => <SelectItem key={m.id} value={m.id}>{m.name}</SelectItem>)}
              </SelectContent>
            </Select>
            <Select value={projectId} onValueChange={(v) => { setPage(1); setProjectId(v || "all"); }}>
              <SelectTrigger><SelectValue placeholder="Project" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All projects</SelectItem>
                {filterOptions.projects.map((p) => <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>)}
              </SelectContent>
            </Select>
            <Select value={grade} onValueChange={(v) => { setPage(1); setGrade(v || "all"); }}>
              <SelectTrigger><SelectValue placeholder="Grade" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All grades</SelectItem>
                {[1,2,3,4,5].map((g) => <SelectItem key={g} value={String(g)}>{g}</SelectItem>)}
              </SelectContent>
            </Select>
            <Select value={status} onValueChange={(v) => { setPage(1); setStatus(v || "all"); }}>
              <SelectTrigger><SelectValue placeholder="Status" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All statuses</SelectItem>
                <SelectItem value="Submitted">Submitted</SelectItem>
                <SelectItem value="Corrected">Corrected</SelectItem>
              </SelectContent>
            </Select>
            <Input type="date" value={dateFrom} onChange={(e) => { setPage(1); setDateFrom(e.target.value); }} />
            <Input type="date" value={dateTo} onChange={(e) => { setPage(1); setDateTo(e.target.value); }} />
            <Button variant="outline" onClick={() => { setSearch(""); setManagerId("all"); setProjectId("all"); setGrade("all"); setStatus("all"); setDateFrom(""); setDateTo(""); setPage(1); }}>Clear filters</Button>
          </div>

          <div className="overflow-auto rounded-xl border border-border/70">
            <Table className="min-w-[1400px] text-[12px]">
              <TableHeader>
                <TableRow>
                  <TableHead>S.No.</TableHead>
                  <TableHead>EMP ID</TableHead>
                  <TableHead>Employee Name</TableHead>
                  <TableHead>Manager</TableHead>
                  <TableHead>Project</TableHead>
                  <TableHead>Grade</TableHead>
                  <TableHead>Performance Rating</TableHead>
                  <TableHead>Grading Date</TableHead>
                  <TableHead>Comments</TableHead>
                  <TableHead>Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {loading ? (
                  <TableRow><TableCell colSpan={10} className="py-10 text-center text-muted-foreground">Loading grade history...</TableCell></TableRow>
                ) : rows.length === 0 ? (
                  <TableRow><TableCell colSpan={10} className="py-10 text-center text-muted-foreground">No grading records found.</TableCell></TableRow>
                ) : rows.map((r) => (
                  <TableRow key={r.id}>
                    <TableCell>{r.sNo}</TableCell>
                    <TableCell className="font-medium">{r.employeeId || "—"}</TableCell>
                    <TableCell>{r.employeeName || "—"}</TableCell>
                    <TableCell>{r.managerName || "—"}</TableCell>
                    <TableCell className="max-w-[260px] truncate" title={r.projectName || undefined}>{r.projectName || "—"}</TableCell>
                    <TableCell className="font-semibold">{r.gradeDisplay || "—"}</TableCell>
                    <TableCell>{r.performanceRating || "—"}</TableCell>
                    <TableCell>{fmtDateTime(r.gradingDate)}</TableCell>
                    <TableCell className="max-w-[260px] truncate" title={r.comments || undefined}>{r.comments || "—"}</TableCell>
                    <TableCell>
                      {r.status === "Corrected" ? (
                        <div className="space-y-1">
                          <Badge variant="outline" className="border-violet-200 bg-violet-50 text-violet-800">Corrected</Badge>
                          {r.previousGradeDisplay ? <div className="text-[10px] text-muted-foreground">Prev: {r.previousGradeDisplay}</div> : null}
                        </div>
                      ) : (
                        <Badge variant="outline" className="border-emerald-200 bg-emerald-50 text-emerald-800">Submitted</Badge>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>

          <div className="flex items-center justify-between gap-2 text-sm text-muted-foreground">
            <span>Showing {rows.length} of {total} record(s)</span>
            <div className="flex gap-2">
              <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))}>Previous</Button>
              <span className="self-center text-xs">Page {page} / {totalPages}</span>
              <Button variant="outline" size="sm" disabled={page >= totalPages} onClick={() => setPage((p) => Math.min(totalPages, p + 1))}>Next</Button>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
