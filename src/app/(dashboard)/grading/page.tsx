"use client";

import * as React from "react";
import { AlertCircle, Download } from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/dashboard/page-header";
import { NoResults } from "@/components/dashboard/states";
import { useAuth } from "@/components/providers/auth-provider";
import { apiFetch } from "@/lib/api/client";
import { DASHBOARD_DATA_MUTATED, DASHBOARD_DATA_REFRESHED, notifyDashboardDataChanged } from "@/lib/data-events";
import { cn } from "@/lib/utils";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";

type GradingStatus = "NOT_STARTED" | "PENDING" | "SUBMITTED" | "SUPERUSER_EDITED";
type ProjectRow = { projectId: string; projectUuid: string; projectName: string; projectStatusRaw?: string | null; completed: boolean; completionDate?: string | null; projectEndDate?: string | null; gradingOpensOn?: string | null; gradingClosesOn?: string | null; gradingWindowStatus?: "UPCOMING"|"OPEN"|"CLOSED"|"UNAVAILABLE"|string; gradingWindowLabel?: string | null; gradingWindowReason?: string | null; gradingStatus: GradingStatus | string; evaluationId?: string | null; canGrade?: boolean; evaluation?: Evaluation | null; };
type EmployeeRow = { sNo: number; employeeId: string; employeeUuid: string; employeeName: string; currentProject?: string | null; designation?: string; role?: string; workMode?: string; workLocation?: string | null; manager?: string; officialEmail?: string | null; startDate?: string | null; endDate?: string | null; sapStatus?: string | null; language?: string | null; opsComments?: string | null; gradingStatus: GradingStatus; completedProjectCount: number; submittedCount: number; pendingCount: number; projects: ProjectRow[]; projectHistorySlots?: Record<string, string>; };
type Evaluation = { id: string; employeeId: string; employeeName: string; projectId: string; projectName: string; projectCompletedDate?: string | null; managerName: string; overallGrade: number; overallFeedback?: string | null; status: string; submittedAt?: string | null; lastEditedAt?: string | null; lastEditReason?: string | null; submittedBy?: string | null; lastEditedBy?: string | null; };
type ManagerDetail = { employeeId: string | null; employeeUuid?: string | null; name: string; email?: string | null; designation?: string | null; managerRole?: string | null; workMode?: string | null };
type ManagerDirectoryResponse = { data: EmployeeRow[]; total: number; page: number; pageSize: number; filters: { projects: { id: string; name: string }[]; designations: string[] }; manager: ManagerDetail; scope?: "all_managers" | "manager"; };
type ManagerDirectoryCard = ManagerDetail & { totalEmployees: number; totalProjects: number; pendingEmployees: number; gradedEmployees: number; projects: Array<{ projectId: string; projectUuid: string; projectName: string; completed: boolean; completionDate?: string | null; projectEndDate?: string | null; gradingOpensOn?: string | null; gradingClosesOn?: string | null; gradingWindowStatus?: string | null; gradingWindowLabel?: string | null; gradingWindowReason?: string | null; employeeCount: number; pendingCount: number; gradedCount: number; projectStatusRaw?: string | null }>; };
type ManagerDirectoryApi = { data: ManagerDirectoryCard[]; total: number; summary?: { totalManagers: number; totalEmployees: number; pendingEmployees: number; gradedEmployees: number }; filters: { projects: { id: string; name: string }[]; designations: string[] } };

const GRADE_LABELS: Record<number, string> = { 1: "Needs Significant Improvement", 2: "Needs Improvement", 3: "Meets Expectations", 4: "Exceeds Expectations", 5: "Outstanding" };
function statusBadge(status: string) {
  const map: Record<string, { label: string; className: string }> = {
    NOT_STARTED: { label: "Not Started", className: "bg-muted text-muted-foreground border-border" },
    PENDING: { label: "Pending", className: "bg-amber-100 text-amber-800 border-amber-200" },
    SUBMITTED: { label: "Graded", className: "bg-emerald-100 text-emerald-800 border-emerald-200" },
    SUPERUSER_EDITED: { label: "Superuser Corrected", className: "bg-blue-100 text-blue-800 border-blue-200" },
  };
  const v = map[status] || { label: status, className: "" };
  return <Badge variant="outline" className={cn("font-medium", v.className)}>{v.label}</Badge>;
}

function windowBadge(status?: string | null) {
  const s = String(status || "").toUpperCase();
  const map: Record<string, { label: string; className: string }> = {
    UPCOMING: { label: "Upcoming", className: "bg-slate-100 text-slate-700 border-slate-200" },
    OPEN: { label: "Open", className: "bg-emerald-100 text-emerald-800 border-emerald-200" },
    CLOSED: { label: "Closed", className: "bg-rose-100 text-rose-800 border-rose-200" },
    UNAVAILABLE: { label: "Unavailable", className: "bg-amber-100 text-amber-800 border-amber-200" },
  };
  const v = map[s];
  if (!v) return null;
  return <Badge variant="outline" className={cn("font-medium", v.className)}>{v.label}</Badge>;
}
function fmtDate(v?: string | null) {
  if (!v) return "—";
  // Date-only values (YYYY-MM-DD) must not be timezone-shifted by JS Date parsing.
  const m = String(v).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (m) {
    const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    if (!Number.isNaN(d.getTime())) return d.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
  }
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return v;
  return d.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
}
function fmtDateTime(v?: string | null) { if (!v) return "—"; const d = new Date(v); if (Number.isNaN(d.getTime())) return v; return d.toLocaleString("en-IN", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }); }

const TABLE_HEADERS = ["S.No","EMP ID","Name","Manager","Current Project","Role","Official Email ID","Designation","Work Mode","Work Location","Start Date","End date","SAP Status","Project 1 Grade","Project 2 Grade","Project 3 Grade","Project 4 Grade","Project 5 Grade","Language","Ops Comments"] as const;

type GradeSlot = { label: string; projectName: string | null; projectId: string | null; value: string; title: string };

function getGradeSlots(r: EmployeeRow): GradeSlot[] {
  const projects = r.projects || [];
  const slots: GradeSlot[] = [];
  const byUuid = new Map(projects.map((p) => [p.projectUuid, p]));
  // Prefer explicit history slot mapping when present; fallback to ordered project list.
  const slotMap = r.projectHistorySlots || {};
  const hasSlotMap = Object.keys(slotMap).length > 0;
  for (let i = 1; i <= 5; i++) {
    let p: ProjectRow | undefined;
    if (hasSlotMap) {
      const pid = slotMap[String(i)];
      if (pid) p = byUuid.get(pid);
    } else {
      p = projects[i - 1];
    }
    if (!p) {
      slots.push({ label: `Project ${i} Grade`, projectName: null, projectId: null, value: "N/A", title: `Project ${i}: No project assigned` });
      continue;
    }
    const win = String(p.gradingWindowStatus || "").toUpperCase();
    if (p.evaluation) {
      const g = Math.round(Number(p.evaluation.overallGrade));
      const value = `${g}/5`;
      slots.push({ label: `Project ${i} Grade`, projectName: p.projectName, projectId: p.projectId, value, title: `${p.projectName} (${p.projectId}) — ${value} (${GRADE_LABELS[g] || "Graded"})` });
    } else if (win === "OPEN" || p.canGrade || p.gradingStatus === "PENDING") {
      slots.push({ label: `Project ${i} Grade`, projectName: p.projectName, projectId: p.projectId, value: "Pending", title: `${p.projectName} (${p.projectId}) — Pending (${p.gradingWindowReason || "grading window open"})` });
    } else if (win === "UPCOMING") {
      slots.push({ label: `Project ${i} Grade`, projectName: p.projectName, projectId: p.projectId, value: "Upcoming", title: `${p.projectName} (${p.projectId}) — ${p.gradingWindowReason || "Grading not open yet"}` });
    } else if (win === "CLOSED") {
      slots.push({ label: `Project ${i} Grade`, projectName: p.projectName, projectId: p.projectId, value: "Closed", title: `${p.projectName} (${p.projectId}) — ${p.gradingWindowReason || "Grading window closed"}` });
    } else if (win === "UNAVAILABLE") {
      slots.push({ label: `Project ${i} Grade`, projectName: p.projectName, projectId: p.projectId, value: "Unavailable", title: `${p.projectName} (${p.projectId}) — ${p.gradingWindowReason || "Project end date missing"}` });
    } else {
      slots.push({ label: `Project ${i} Grade`, projectName: p.projectName, projectId: p.projectId, value: "N/A", title: `${p.projectName} (${p.projectId}) — Not eligible` });
    }
  }
  return slots;
}

export default function GradingPage() {
  const { user } = useAuth();
  const isSuperuser = (user?.role || "").toUpperCase() === "SUPERUSER";
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [rows, setRows] = React.useState<EmployeeRow[]>([]);
  const [allRows, setAllRows] = React.useState<EmployeeRow[]>([]);
  const [scopeRows, setScopeRows] = React.useState<EmployeeRow[]>([]);
  const [total, setTotal] = React.useState(0);
  const [page, setPage] = React.useState(1);
  const [pageSize] = React.useState(25);
  const [search, setSearch] = React.useState("");
  const [projectFilter, setProjectFilter] = React.useState("all");
  const [statusFilter, setStatusFilter] = React.useState("all");
  const [designationFilter, setDesignationFilter] = React.useState("all");
  const [filters, setFilters] = React.useState<ManagerDirectoryResponse["filters"]>({ projects: [], designations: [] });
  const [managerInfo, setManagerInfo] = React.useState<ManagerDetail | null>(null);
  const [selectedManagerId, setSelectedManagerId] = React.useState("all");
  // Superuser drill-down navigation
  const [view, setView] = React.useState<"managers" | "employees">("managers");
  const [managerDirectory, setManagerDirectory] = React.useState<ManagerDirectoryCard[]>([]);
  const [mgrSearch, setMgrSearch] = React.useState("");
  const [mgrProjectFilter, setMgrProjectFilter] = React.useState("all");
  const [mgrDesignationFilter, setMgrDesignationFilter] = React.useState("all");
  const [mgrFilters, setMgrFilters] = React.useState<ManagerDirectoryApi["filters"]>({ projects: [], designations: [] });
  const [mgrSummary, setMgrSummary] = React.useState<NonNullable<ManagerDirectoryApi["summary"]> | null>(null);
  const [mgrLoading, setMgrLoading] = React.useState(false);
  const [selectedManager, setSelectedManager] = React.useState<ManagerDirectoryCard | null>(null);
  const [selectedManagerProject, setSelectedManagerProject] = React.useState<string>("all");
  const [gradeOpen, setGradeOpen] = React.useState(false);
  const [selectedEmployee, setSelectedEmployee] = React.useState<EmployeeRow | null>(null);
  const [projectGrades, setProjectGrades] = React.useState<Record<string, { grade: number; feedback: string }>>({});
  const [submitting, setSubmitting] = React.useState(false);
  const [confirmOpen, setConfirmOpen] = React.useState(false);
  const [editOpen, setEditOpen] = React.useState(false);
  const [editEval, setEditEval] = React.useState<Evaluation | null>(null);
  const [editGrade, setEditGrade] = React.useState<number>(3);
  const [editReason, setEditReason] = React.useState("");
  const [editFeedback, setEditFeedback] = React.useState("");
  const [editSaving, setEditSaving] = React.useState(false);

  const mgrReqSeq = React.useRef(0);
  const mgrInFlight = React.useRef<Promise<void> | null>(null);
  const [mgrError, setMgrError] = React.useState<string | null>(null);

  const loadManagerDirectory = React.useCallback(async (opts?: { silent?: boolean; force?: boolean }) => {
    if (!isSuperuser) return;
    // Deduplicate overlapping requests (poll/focus/filter can overlap on slow networks).
    if (mgrInFlight.current && !opts?.force) return mgrInFlight.current;
    const reqId = ++mgrReqSeq.current;
    const runPromise = (async () => {
      if (!opts?.silent) { setMgrLoading(true); setMgrError(null); }
      try {
        const params = new URLSearchParams();
        if (mgrSearch.trim()) params.set("search", mgrSearch.trim());
        if (mgrProjectFilter !== "all") params.set("project", mgrProjectFilter);
        if (mgrDesignationFilter !== "all") params.set("designation", mgrDesignationFilter);
        const res = await apiFetch<ManagerDirectoryApi>(`/evaluations/admin/manager-directory?${params.toString()}`);
        if (reqId !== mgrReqSeq.current) return; // stale response
        const next = res.data || [];
        setManagerDirectory(next);
        setMgrFilters(res.filters || { projects: [], designations: [] });
        if (res.summary) setMgrSummary(res.summary);
        setMgrError(null);
        // Keep selected manager card/detail stats in sync with refreshed directory data.
        setSelectedManager((prev) => {
          if (!prev) return prev;
          const key = prev.employeeUuid || prev.employeeId;
          const fresh = next.find((m) => (m.employeeUuid || m.employeeId) === key);
          if (!fresh) return prev;
          const same = prev.totalEmployees === fresh.totalEmployees && prev.pendingEmployees === fresh.pendingEmployees && prev.gradedEmployees === fresh.gradedEmployees && prev.totalProjects === fresh.totalProjects && prev.name === fresh.name && prev.email === fresh.email && prev.designation === fresh.designation;
          return same ? prev : fresh;
        });
      } catch (e: unknown) {
        if (reqId !== mgrReqSeq.current) return;
        if (!opts?.silent) {
          const msg = e instanceof Error ? e.message : String(e);
          setMgrError(msg);
          // Keep existing directory visible on refresh errors; only clear on first load.
          setManagerDirectory((prev) => (prev.length ? prev : []));
        }
      } finally {
        if (reqId === mgrReqSeq.current && !opts?.silent) setMgrLoading(false);
        if (reqId === mgrReqSeq.current) mgrInFlight.current = null;
      }
    })();
    mgrInFlight.current = runPromise;
    return runPromise;
  }, [isSuperuser, mgrSearch, mgrProjectFilter, mgrDesignationFilter]);

  const load = React.useCallback(async (opts?: { forExport?: boolean; silent?: boolean }) => {
    const forExport = !!opts?.forExport;
    const silent = !!opts?.silent;
    if (!forExport && !silent) setLoading(true);
    if (!forExport && !silent) setError(null);
    try {
      const params = new URLSearchParams();
      params.set("page", String(forExport ? 1 : page));
      params.set("pageSize", String(forExport ? 500 : pageSize));
      if (search.trim()) params.set("search", search.trim());
      const effectiveProject = projectFilter !== "all" ? projectFilter : selectedManagerProject;
      if (effectiveProject !== "all") params.set("projectId", effectiveProject);
      if (statusFilter !== "all") params.set("gradingStatus", statusFilter === "GRADED" ? "SUBMITTED" : statusFilter);
      if (designationFilter !== "all") params.set("designation", designationFilter);
      const effectiveManagerId = isSuperuser ? (selectedManagerId !== "all" ? selectedManagerId : "all") : selectedManagerId;
      if (isSuperuser && effectiveManagerId !== "all") params.set("managerEmployeeId", effectiveManagerId);
      const res = await apiFetch<ManagerDirectoryResponse>(`/evaluations/manager/employees?${params.toString()}`);
      if (forExport) { setAllRows(res.data || []); return res.data || []; }
      setRows(res.data || []); setTotal(res.total || 0); setFilters(res.filters || { projects: [], designations: [] }); setManagerInfo(res.manager || null);

      // Full-scope summary (DB-backed, manager-scoped) for dashboard cards.
      // Skip on silent/background poll to avoid loading spikes; submit/explicit loads refresh it.
      if (!silent) {
        try {
          const summaryParams = new URLSearchParams();
          summaryParams.set("page", "1");
          summaryParams.set("pageSize", "500");
          if (isSuperuser && effectiveManagerId !== "all") summaryParams.set("managerEmployeeId", effectiveManagerId);
          const allScoped: EmployeeRow[] = [];
          let p = 1;
          let totalScoped = 0;
          while (true) {
            summaryParams.set("page", String(p));
            const sres = await apiFetch<ManagerDirectoryResponse>(`/evaluations/manager/employees?${summaryParams.toString()}`);
            allScoped.push(...(sres.data || []));
            totalScoped = sres.total || allScoped.length;
            if (allScoped.length >= totalScoped || (sres.data || []).length === 0) break;
            p += 1;
            if (p > 20) break;
          }
          setScopeRows(allScoped);
        } catch {
          /* non-blocking */
        }
      }
      return res.data || [];
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      if (!forExport && !silent) { setError(msg); setRows([]); setTotal(0); setScopeRows([]); }
      return [];
    } finally { if (!forExport && !silent) setLoading(false); }
  }, [page, pageSize, search, projectFilter, selectedManagerProject, statusFilter, designationFilter, isSuperuser, selectedManagerId]);

  React.useEffect(() => {
    if (isSuperuser && view === "managers") void Promise.resolve().then(() => loadManagerDirectory());
  }, [isSuperuser, view, loadManagerDirectory]);
  React.useEffect(() => { if (!isSuperuser || view === "employees") void Promise.resolve().then(() => load()); }, [isSuperuser, view, load]);

  // Realtime refresh: when employee/assignment/grading data changes anywhere in
  // the app (or another tab), reload manager cards and the open manager detail.
  React.useEffect(() => {
    const refreshNow = () => {
      if (isSuperuser) void loadManagerDirectory({ silent: true });
      if (!isSuperuser || view === "employees") void load({ silent: true });
    };
    const onFocus = () => refreshNow();
    const onVisibility = () => { if (document.visibilityState === "visible") refreshNow(); };
    const onMutated = () => refreshNow();
    const onRefreshed = () => refreshNow();
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener(DASHBOARD_DATA_MUTATED, onMutated as EventListener);
    window.addEventListener(DASHBOARD_DATA_REFRESHED, onRefreshed as EventListener);
    const id = window.setInterval(() => {
      if (document.visibilityState === "visible") refreshNow();
    }, 10000);
    return () => {
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener(DASHBOARD_DATA_MUTATED, onMutated as EventListener);
      window.removeEventListener(DASHBOARD_DATA_REFRESHED, onRefreshed as EventListener);
      window.clearInterval(id);
    };
  }, [isSuperuser, view, load, loadManagerDirectory]);

  // selected manager is kept in sync inside loadManagerDirectory() refreshes.
  const summary = React.useMemo(() => {
    const src = scopeRows.length ? scopeRows : rows;
    const employees = scopeRows.length ? src.length : (total || src.length);
    const graded = src.filter((r) => (r.submittedCount || 0) > 0 && (r.pendingCount || 0) === 0).length;
    // Simple, consistent math: pending = total employees - fully graded.
    const pending = Math.max(employees - graded, 0);
    const projects = new Set(src.flatMap((r) => (r.projects || []).map((p) => p.projectId))).size;
    return { employees, pending, graded, projects };
  }, [rows, total, scopeRows]);

  const myProjects = React.useMemo(() => {
    const src = scopeRows.length ? scopeRows : rows;
    const byId = new Map<string, { projectId: string; projectUuid: string; projectName: string; completed: boolean; completionDate?: string | null; projectEndDate?: string | null; gradingOpensOn?: string | null; gradingClosesOn?: string | null; gradingWindowStatus?: string | null; gradingWindowReason?: string | null; employeeCount: number; pendingCount: number; gradedCount: number; projectStatusRaw?: string | null }>();
    for (const r of src) {
      for (const p of (r.projects || [])) {
        const key = p.projectId || p.projectUuid;
        const cur = byId.get(key) || { projectId: p.projectId, projectUuid: p.projectUuid, projectName: p.projectName, completed: !!p.completed, completionDate: p.completionDate, projectEndDate: p.projectEndDate || null, gradingOpensOn: p.gradingOpensOn || null, gradingClosesOn: p.gradingClosesOn || null, gradingWindowStatus: p.gradingWindowStatus || null, gradingWindowReason: p.gradingWindowReason || null, employeeCount: 0, pendingCount: 0, gradedCount: 0, projectStatusRaw: p.projectStatusRaw };
        cur.employeeCount += 1;
        // Use window-based eligibility for counts.
        const win = String(p.gradingWindowStatus || "").toUpperCase();
        if (p.evaluation) cur.gradedCount += 1;
        else if (win === "OPEN" || p.canGrade) cur.pendingCount += 1;
        // keep latest window metadata
        if (!cur.projectEndDate && p.projectEndDate) cur.projectEndDate = p.projectEndDate;
        if (!cur.gradingOpensOn && p.gradingOpensOn) cur.gradingOpensOn = p.gradingOpensOn;
        if (!cur.gradingClosesOn && p.gradingClosesOn) cur.gradingClosesOn = p.gradingClosesOn;
        if (!cur.gradingWindowStatus && p.gradingWindowStatus) cur.gradingWindowStatus = p.gradingWindowStatus;
        if (!cur.gradingWindowReason && p.gradingWindowReason) cur.gradingWindowReason = p.gradingWindowReason;
        byId.set(key, cur);
      }
    }
    return Array.from(byId.values()).sort((a,b) => (a.projectName||"").localeCompare(b.projectName||""));
  }, [rows, scopeRows]);

  const openGrade = (emp: EmployeeRow) => {
    setSelectedEmployee(emp);
    // Prepare draft grades for all gradeable (completed + ungraded + authorized) projects.
    const draft: Record<string, { grade: number; feedback: string }> = {};
    for (const p of (emp.projects || [])) {
      if (p.canGrade && !p.evaluation) draft[p.projectUuid] = { grade: 3, feedback: "" };
    }
    setProjectGrades(draft);
    setGradeOpen(true);
  };

  const gradeableProjects = React.useMemo(
    () => (selectedEmployee?.projects || []).filter((p) => p.canGrade && !p.evaluation),
    [selectedEmployee]
  );
  const gradedProjects = React.useMemo(
    () => (selectedEmployee?.projects || []).filter((p) => !!p.evaluation),
    [selectedEmployee]
  );

  const setProjectGradeValue = (projectUuid: string, patch: Partial<{ grade: number; feedback: string }>) => {
    setProjectGrades((prev) => ({ ...prev, [projectUuid]: { grade: prev[projectUuid]?.grade ?? 3, feedback: prev[projectUuid]?.feedback ?? "", ...patch } }));
  };

  const submitGrades = async () => {
    if (!selectedEmployee) return;
    const targets = gradeableProjects.filter((p) => !!projectGrades[p.projectUuid]);
    if (targets.length === 0) { toast.error("No eligible project grades to submit."); return; }
    // Validate selections
    for (const p of targets) {
      const g = projectGrades[p.projectUuid]?.grade;
      if (!g || g < 1 || g > 5) { toast.error(`Select a valid grade (1-5) for ${p.projectName}.`); return; }
    }
    setSubmitting(true);
    const errors: string[] = [];
    let ok = 0;
    try {
      for (const p of targets) {
        const draft = projectGrades[p.projectUuid];
        try {
          await apiFetch("/evaluations/manager/submit", {
            method: "POST",
            body: JSON.stringify({
              employeeId: selectedEmployee.employeeId,
              projectId: p.projectId,
              technicalSkills: draft.grade,
              productivity: draft.grade,
              qualityOfWork: draft.grade,
              communication: draft.grade,
              teamwork: draft.grade,
              ownership: draft.grade,
              problemSolving: draft.grade,
              categoryComments: {},
              overallFeedback: draft.feedback.trim() || null,
              strengths: null,
              improvementAreas: null,
              recommendations: null,
              confirmSubmitted: true,
              managerEmployeeId: isSuperuser ? (selectedManager?.employeeId || (selectedManagerId !== "all" ? selectedManagerId : null)) : null,
            }),
          });
          ok += 1;
        } catch (e: unknown) {
          errors.push(`${p.projectName}: ${e instanceof Error ? e.message : String(e)}`);
        }
      }
      if (ok > 0) {
        toast.success(`${ok} project grade${ok === 1 ? "" : "s"} submitted and locked`);
        setAllRows([]);
        notifyDashboardDataChanged();
        await load();
        if (isSuperuser) void loadManagerDirectory({ silent: true });
      }
      if (errors.length) {
        toast.error("Some grades could not be submitted", { description: errors.slice(0, 2).join(" | ") });
      } else {
        setConfirmOpen(false);
        setGradeOpen(false);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const openEdit = (ev: Evaluation) => { setEditEval(ev); setEditGrade(Math.max(1, Math.min(5, Math.round(Number(ev.overallGrade) || 3)))); setEditFeedback(ev.overallFeedback || ""); setEditReason(""); setEditOpen(true); };
  const saveEdit = async () => {
    if (!editEval) return;
    if (editReason.trim().length < 3) { toast.error("Reason is required (min 3 characters)."); return; }
    setEditSaving(true);
    try {
      await apiFetch(`/evaluations/admin/${editEval.id}`, { method: "PATCH", body: JSON.stringify({ technicalSkills: editGrade, productivity: editGrade, qualityOfWork: editGrade, communication: editGrade, teamwork: editGrade, ownership: editGrade, problemSolving: editGrade, categoryComments: {}, overallFeedback: editFeedback.trim() || null, strengths: null, improvementAreas: null, recommendations: null, reason: editReason.trim() }) });
      toast.success("Grade corrected by Superuser");
      setEditOpen(false);
      setAllRows([]);
      notifyDashboardDataChanged();
      await load();
      if (isSuperuser) void loadManagerDirectory({ silent: true });
    } catch (e: unknown) { toast.error("Could not update grade", { description: e instanceof Error ? e.message : String(e) }); }
    finally { setEditSaving(false); }
  };

  const buildConsolidatedRows = (source: EmployeeRow[]) => source.map((r, idx) => {
    const slots = getGradeSlots(r);
    const gradeCell = (i: number) => slots[i]?.value ?? "N/A";
    return {
      "S.No": idx + 1,
      "EMP ID": r.employeeId || "",
      "Name": r.employeeName || "",
      "Manager": r.manager || "",
      "Current Project": r.currentProject || "",
      "Role": r.role || "",
      "Official Email ID": r.officialEmail || "",
      "Designation": r.designation || "",
      "Work Mode": r.workMode || "",
      "Work Location": r.workLocation || "",
      "Start Date": r.startDate || "",
      "End date": r.endDate || "",
      "SAP Status": r.sapStatus || "",
      "Project 1 Grade": gradeCell(0),
      "Project 2 Grade": gradeCell(1),
      "Project 3 Grade": gradeCell(2),
      "Project 4 Grade": gradeCell(3),
      "Project 5 Grade": gradeCell(4),
      "Language": r.language || "",
      "Ops Comments": r.opsComments || "",
    };
  });

  const exportExcel = async () => {
    try {
      let source = allRows;
      if (!source.length || source.length < total) {
        // Fetch all pages for a complete export (respecting current filters/scope).
        source = [];
        const totalPagesToFetch = Math.max(1, Math.ceil((total || 0) / 500));
        for (let p = 1; p <= totalPagesToFetch; p++) {
          const params = new URLSearchParams(); params.set("page", String(p)); params.set("pageSize", "500");
          if (search.trim()) params.set("search", search.trim());
          if (projectFilter !== "all") params.set("projectId", projectFilter);
          if (statusFilter !== "all") params.set("gradingStatus", statusFilter === "GRADED" ? "SUBMITTED" : statusFilter);
          if (isSuperuser && selectedManagerId !== "all") params.set("managerEmployeeId", selectedManagerId);
          const res = await apiFetch<ManagerDirectoryResponse>(`/evaluations/manager/employees?${params.toString()}`);
          source.push(...(res.data || []));
          if (source.length >= (res.total || source.length)) break;
        }
      }
      const headers = [...TABLE_HEADERS];
      const rowsOut = buildConsolidatedRows(source);
      const xlsx = await import("xlsx");
      const ws = xlsx.utils.json_to_sheet(rowsOut, { header: headers });
      (ws as unknown as { "!cols": Array<{ wch: number }> })["!cols"] = headers.map((h) => ({ wch: Math.max(12, h.length + 2) }));
      const wb = xlsx.utils.book_new();
      xlsx.utils.book_append_sheet(wb, ws, "Employee Grading");
      xlsx.writeFile(wb, `employee-grading-${new Date().toISOString().slice(0,10)}.xlsx`);
      toast.success(`Excel exported (${rowsOut.length} employees)`);
    } catch (e: unknown) { toast.error("Export failed", { description: e instanceof Error ? e.message : String(e) }); }
  };

  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  const openManager = (m: ManagerDirectoryCard) => {
    setSelectedManager(m);
    setSelectedManagerId(m.employeeId || "all");
    setSelectedManagerProject("all");
    setProjectFilter("all");
    setStatusFilter("all");
    setSearch("");
    setPage(1);
    setView("employees");
  };
  const backToManagers = () => {
    setView("managers");
    setSelectedManager(null);
    setSelectedManagerId("all");
    setSelectedManagerProject("all");
    setProjectFilter("all");
    setSearch("");
    setPage(1);
  };

  const pageTitle = isSuperuser ? "Grading Scale" : "My Grading Overview";
  const pageDesc = isSuperuser
    ? "Manager-wise performance grading. Superuser can review all managers, drill into projects/employees, and correct locked grades with audit reason."
    : "Your own manager dashboard. You can view and grade only employees/projects assigned to you (Workforce Dump scope). Submitted grades are locked." ;

  return (
    <div className="space-y-4">
      <PageHeader
        title={pageTitle}
        description={pageDesc}
        actions={<Button variant="outline" onClick={() => void exportExcel()}><Download className="mr-2 size-4" />Export Excel</Button>}
      />

      {/* Breadcrumb / role-aware nav */}
      <div className="flex flex-wrap items-center gap-1.5 text-[12px] text-muted-foreground">
        <button type="button" className={cn("hover:text-foreground", (!isSuperuser || view === "managers") && "text-foreground font-medium")} onClick={() => { if (isSuperuser) backToManagers(); }}>
          Grading Scale
        </button>
        {isSuperuser && (
          <>
            <span>/</span>
            <button type="button" className={cn("hover:text-foreground", view === "managers" && "text-foreground font-medium")} onClick={backToManagers}>Managers</button>
          </>
        )}
        {isSuperuser && selectedManager && view === "employees" && (
          <>
            <span>/</span>
            <span className="text-foreground font-medium">{selectedManager.name || "Manager"}</span>
          </>
        )}
        {isSuperuser && selectedManager && selectedManagerProject !== "all" && view === "employees" && (
          <>
            <span>/</span>
            <span className="text-foreground font-medium">{selectedManager.projects.find((p) => p.projectId === selectedManagerProject)?.projectName || "Project"}</span>
          </>
        )}
        {!isSuperuser && <><span>/</span><span className="text-foreground font-medium">My Employees</span></>}
      </div>

      {error && (
        <Card className="border-danger/30 bg-danger/5"><CardContent className="flex items-start gap-3 p-4 text-sm text-danger"><AlertCircle className="mt-0.5 size-4 shrink-0" /><div><p className="font-medium">Unable to load grading data</p><p className="mt-1 text-danger/90">{error}</p><p className="mt-1 text-[11px] text-muted-foreground">If you are a manager, ensure your account is linked to an employee record and manager access is configured. If you are not a manager/superuser, grading access may not be granted by RBAC.</p><div className="mt-3"><Button size="sm" variant="outline" onClick={() => { if (isSuperuser && view === "managers") void loadManagerDirectory({ force: true }); if (!isSuperuser || view === "employees") void load(); }}>Retry</Button></div></div></CardContent></Card>
      )}

      {/* SUPERUSER LANDING: Manager directory */}
      {isSuperuser && view === "managers" && (
        <>
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
            <Card><CardHeader className="pb-2"><CardDescription>Total Managers</CardDescription><CardTitle className="text-2xl">{mgrSummary?.totalManagers ?? managerDirectory.length}</CardTitle></CardHeader><CardContent className="pt-0 text-[11px] text-muted-foreground">Managers from Workforce Dump</CardContent></Card>
            <Card><CardHeader className="pb-2"><CardDescription>Total Employees</CardDescription><CardTitle className="text-2xl">{mgrSummary?.totalEmployees ?? 0}</CardTitle></CardHeader><CardContent className="pt-0 text-[11px] text-muted-foreground">Total employees in Workforce Dump</CardContent></Card>
            <Card><CardHeader className="pb-2"><CardDescription>Employees Pending Grading</CardDescription><CardTitle className="text-2xl text-amber-700">{mgrSummary?.pendingEmployees ?? 0}</CardTitle></CardHeader><CardContent className="pt-0 text-[11px] text-muted-foreground">Employees with pending grades</CardContent></Card>
            <Card><CardHeader className="pb-2"><CardDescription>Employees Graded</CardDescription><CardTitle className="text-2xl text-emerald-700">{mgrSummary?.gradedEmployees ?? 0}</CardTitle></CardHeader><CardContent className="pt-0 text-[11px] text-muted-foreground">Employees fully graded</CardContent></Card>
          </div>

          <Card className="border-border/70 shadow-sm">
            <CardHeader className="pb-3">
              <div className="flex flex-col gap-3 xl:flex-row xl:items-end xl:justify-between">
                <div>
                  <CardTitle className="text-base">Managers (Support Staff / Workforce)</CardTitle>
                  <CardDescription>Select a manager to view their projects and employees, then grade by project.</CardDescription>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Input placeholder="Search manager name / ID / email..." value={mgrSearch} onChange={(e) => setMgrSearch(e.target.value)} className="h-9 w-[240px] bg-background" />
                  <Select value={mgrProjectFilter} onValueChange={(v) => setMgrProjectFilter(v || "all")}>
                    <SelectTrigger className="h-9 w-[190px] bg-background"><SelectValue placeholder="Project" /></SelectTrigger>
                    <SelectContent><SelectItem value="all">All projects</SelectItem>{mgrFilters.projects.map((p) => <SelectItem key={p.id} value={p.name}>{p.name}</SelectItem>)}</SelectContent>
                  </Select>
                  <Select value={mgrDesignationFilter} onValueChange={(v) => setMgrDesignationFilter(v || "all")}>
                    <SelectTrigger className="h-9 w-[180px] bg-background"><SelectValue placeholder="Designation" /></SelectTrigger>
                    <SelectContent><SelectItem value="all">All designations</SelectItem>{mgrFilters.designations.map((d) => <SelectItem key={d} value={d}>{d}</SelectItem>)}</SelectContent>
                  </Select>
                </div>
              </div>
            </CardHeader>
            <CardContent>
              {mgrLoading && managerDirectory.length === 0 ? (
                <div className="space-y-3 py-4">
                  <div className="h-4 w-40 animate-pulse rounded bg-muted" />
                  <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                    {Array.from({ length: 6 }).map((_, i) => <div key={i} className="h-36 animate-pulse rounded-xl border bg-muted/20" />)}
                  </div>
                  <p className="text-center text-sm text-muted-foreground">Loading managers…</p>
                </div>
              ) : mgrError && managerDirectory.length === 0 ? (
                <div className="rounded-xl border border-danger/30 bg-danger/5 p-6 text-center text-sm">
                  <p className="font-medium text-danger">Could not load managers</p>
                  <p className="mt-1 text-muted-foreground">{mgrError}</p>
                  <Button size="sm" variant="outline" className="mt-3" onClick={() => void loadManagerDirectory({ force: true })}>Retry</Button>
                </div>
              ) : managerDirectory.length === 0 ? (
                <div className="rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground">No managers found from workforce/support-staff records.</div>
              ) : (
                <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                  {managerDirectory.map((m) => (
                    <button key={m.employeeUuid || m.employeeId || m.name} type="button" onClick={() => openManager(m)}
                      className="rounded-xl border border-border/70 bg-background/70 p-4 text-left shadow-sm transition hover:border-emerald-300 hover:bg-emerald-50/20">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold text-foreground">{m.name || "Unnamed Manager"}</p>
                          <p className="mt-0.5 truncate text-[11px] text-muted-foreground">{m.employeeId || "No EMP ID"}{m.designation ? ` · ${m.designation}` : ""}</p>
                          <p className="mt-0.5 truncate text-[11px] text-muted-foreground">{m.email || "No email"}</p>
                        </div>
                        <Badge variant="outline" className="shrink-0">{m.totalProjects} {m.totalProjects === 1 ? "Project" : "Projects"}</Badge>
                      </div>
                      <div className="mt-3 grid grid-cols-3 gap-2 text-center">
                        <div className="rounded-lg bg-muted/30 p-2"><p className="text-lg font-semibold">{m.totalEmployees}</p><p className="text-[10px] text-muted-foreground">Employees</p></div>
                        <div className="rounded-lg bg-amber-50 p-2"><p className="text-lg font-semibold text-amber-700">{m.pendingEmployees}</p><p className="text-[10px] text-amber-800/80">Pending</p></div>
                        <div className="rounded-lg bg-emerald-50 p-2"><p className="text-lg font-semibold text-emerald-700">{m.gradedEmployees}</p><p className="text-[10px] text-emerald-800/80">Graded</p></div>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </>
      )}

      {/* MANAGER / SUPERUSER DRILLDOWN: Employee workspace */}
      {(!isSuperuser || view === "employees") && (
        <>
          {isSuperuser && selectedManager && (
            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
              <Card><CardHeader className="pb-2"><CardDescription>Manager</CardDescription><CardTitle className="text-base">{selectedManager.name || "—"}</CardTitle></CardHeader><CardContent className="pt-0 text-[11px] text-muted-foreground">{selectedManager.employeeId || "—"} · {selectedManager.designation || "—"}<div className="truncate">{selectedManager.email || ""}</div></CardContent></Card>
              <Card><CardHeader className="pb-2"><CardDescription>Projects Handled</CardDescription><CardTitle className="text-2xl">{selectedManager.totalProjects}</CardTitle></CardHeader><CardContent className="pt-0 text-[11px] text-muted-foreground">{selectedManager.totalProjects === 1 ? "Project" : "Projects"} from Workforce Dump (reportee assignments)</CardContent></Card>
              <Card><CardHeader className="pb-2"><CardDescription>Pending Grading</CardDescription><CardTitle className="text-2xl text-amber-700">{selectedManager.pendingEmployees}</CardTitle></CardHeader><CardContent className="pt-0 text-[11px] text-muted-foreground">Employees with pending completed-project grades</CardContent></Card>
              <Card><CardHeader className="pb-2"><CardDescription>Graded</CardDescription><CardTitle className="text-2xl text-emerald-700">{selectedManager.gradedEmployees}</CardTitle></CardHeader><CardContent className="pt-0 text-[11px] text-muted-foreground">Employees fully graded</CardContent></Card>
            </div>
          )}

          {isSuperuser && selectedManager && (
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-base">Projects handled by {selectedManager.name}</CardTitle>
                <CardDescription>Click a project to filter employees. Project/employee relationships come from actual assignment/history records.</CardDescription>
              </CardHeader>
              <CardContent>
                <div className="grid gap-2 md:grid-cols-2 xl:grid-cols-3">
                  <button type="button" onClick={() => { setSelectedManagerProject("all"); setProjectFilter("all"); setPage(1); }}
                    className={cn("rounded-lg border p-3 text-left text-sm transition", selectedManagerProject === "all" ? "border-emerald-500 bg-emerald-50/40" : "hover:bg-muted/30")}>
                    <div className="font-medium">All projects</div>
                    <div className="mt-1 text-[11px] text-muted-foreground">{selectedManager.totalEmployees} employees · {selectedManager.pendingEmployees} pending</div>
                  </button>
                  {(selectedManager.projects || []).map((p) => (
                    <button key={p.projectUuid} type="button" onClick={() => { setSelectedManagerProject(p.projectId); setProjectFilter(p.projectId); setPage(1); }}
                      className={cn("rounded-lg border p-3 text-left text-sm transition", selectedManagerProject === p.projectId ? "border-emerald-500 bg-emerald-50/40" : "hover:bg-muted/30")}>
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="truncate font-medium">{p.projectName}</div>
                          <div className="mt-0.5 text-[11px] text-muted-foreground">{p.projectId}{p.completionDate ? ` · Completed ${fmtDate(p.completionDate)}` : ""}</div>
                        </div>
                        <Badge variant="outline" className={cn("shrink-0", p.completed ? "border-emerald-200 text-emerald-800" : "")}>{p.completed ? "Completed" : "Active/Other"}</Badge>
                      </div>
                      <div className="mt-2 flex gap-3 text-[11px] text-muted-foreground">
                        <span>{p.employeeCount} employees</span>
                        <span className="text-amber-700">{p.pendingCount} pending</span>
                        <span className="text-emerald-700">{p.gradedCount} graded</span>
                      </div>
                    </button>
                  ))}
                </div>
              </CardContent>
            </Card>
          )}

          {!isSuperuser && (
            <>
              <Card className="border-border/70 shadow-sm">
                <CardHeader className="pb-3">
                  <CardTitle className="text-base">Manager Details</CardTitle>
                  <CardDescription>Authenticated manager context (from your account / employee record).</CardDescription>
                </CardHeader>
                <CardContent className="grid gap-3 text-sm sm:grid-cols-2 xl:grid-cols-4">
                  <div><p className="text-[11px] text-muted-foreground">Manager Name</p><p className="font-medium">{managerInfo?.name || user?.fullName || "—"}</p></div>
                  <div><p className="text-[11px] text-muted-foreground">Manager Employee ID</p><p className="font-medium">{managerInfo?.employeeId || "—"}</p></div>
                  <div><p className="text-[11px] text-muted-foreground">Designation</p><p className="font-medium">{managerInfo?.designation || "—"}</p></div>
                  <div><p className="text-[11px] text-muted-foreground">Official Email ID</p><p className="font-medium break-all">{managerInfo?.email || user?.email || "—"}</p></div>
                </CardContent>
              </Card>

              <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
                <Card><CardHeader className="pb-2"><CardDescription>Total Employees Under Me</CardDescription><CardTitle className="text-2xl">{summary.employees}</CardTitle></CardHeader><CardContent className="pt-0 text-[11px] text-muted-foreground">Unique employees in your scope (Workforce Dump)</CardContent></Card>
                <Card><CardHeader className="pb-2"><CardDescription>Employees Pending Grading</CardDescription><CardTitle className="text-2xl text-amber-700">{summary.pending}</CardTitle></CardHeader><CardContent className="pt-0 text-[11px] text-muted-foreground">Pending grading (your scope)</CardContent></Card>
                <Card><CardHeader className="pb-2"><CardDescription>Employees Graded</CardDescription><CardTitle className="text-2xl text-emerald-700">{summary.graded}</CardTitle></CardHeader><CardContent className="pt-0 text-[11px] text-muted-foreground">Fully graded (your scope)</CardContent></Card>
                <Card><CardHeader className="pb-2"><CardDescription>Projects Handled by Me</CardDescription><CardTitle className="text-2xl">{summary.projects}</CardTitle></CardHeader><CardContent className="pt-0 text-[11px] text-muted-foreground">Projects from Workforce Dump assignments</CardContent></Card>
              </div>

              <Card>
                <CardHeader className="pb-3">
                  <CardTitle className="text-base">My Projects</CardTitle>
                  <CardDescription>Projects assigned to your employees (Workforce Dump). Click a project to filter the employee list.</CardDescription>
                </CardHeader>
                <CardContent>
                  {myProjects.length === 0 ? (
                    <div className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">No projects found in your Workforce Dump scope.</div>
                  ) : (
                    <div className="grid gap-2 md:grid-cols-2 xl:grid-cols-3">
                      <button type="button" onClick={() => { setSelectedManagerProject("all"); setProjectFilter("all"); setPage(1); }}
                        className={cn("rounded-lg border p-3 text-left text-sm transition", selectedManagerProject === "all" ? "border-emerald-500 bg-emerald-50/40" : "hover:bg-muted/30")}>
                        <div className="font-medium">All projects</div>
                        <div className="mt-1 text-[11px] text-muted-foreground">{summary.employees} employees · {summary.pending} pending</div>
                      </button>
                      {myProjects.map((p) => (
                        <button key={p.projectUuid || p.projectId} type="button" onClick={() => { setSelectedManagerProject(p.projectId); setProjectFilter(p.projectId); setPage(1); }}
                          className={cn("rounded-lg border p-3 text-left text-sm transition", selectedManagerProject === p.projectId ? "border-emerald-500 bg-emerald-50/40" : "hover:bg-muted/30")}>
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="truncate font-medium">{p.projectName}</div>
                              <div className="mt-0.5 text-[11px] text-muted-foreground">{p.projectId}</div>
                            </div>
                            {windowBadge(p.gradingWindowStatus) || <Badge variant="outline" className="shrink-0">{p.completed ? "Completed" : "Active/Other"}</Badge>}
                          </div>
                          <div className="mt-2 space-y-0.5 text-[11px] text-muted-foreground">
                            <div>End: {fmtDate(p.projectEndDate || p.completionDate)} · Opens: {fmtDate(p.gradingOpensOn)} · Closes: {fmtDate(p.gradingClosesOn)}</div>
                            <div className="flex gap-3"><span>{p.employeeCount} employees</span><span className="text-amber-700">{p.pendingCount} pending</span><span className="text-emerald-700">{p.gradedCount} graded</span></div>
                            {p.gradingWindowReason ? <div className="text-[10px]">{p.gradingWindowReason}</div> : null}
                          </div>
                        </button>
                      ))}
                    </div>
                  )}
                </CardContent>
              </Card>
            </>
          )}

          <Card className="border-border/70 shadow-sm">
            <CardHeader className="pb-3">
              <div className="flex flex-col gap-3 xl:flex-row xl:items-end xl:justify-between">
                <div>
                  <CardTitle className="text-base">Employee grading table</CardTitle>
                  <CardDescription>
                    {isSuperuser
                      ? (selectedManager ? `Showing employees for ${selectedManager.name}${selectedManager.employeeId ? ` (${selectedManager.employeeId})` : ""}${selectedManagerProject !== "all" ? ` · Project: ${selectedManager.projects.find((p) => p.projectId === selectedManagerProject)?.projectName || selectedManagerProject}` : ""}.` : "Select a manager to drill down.")
                      : `Manager: ${managerInfo?.name || user?.fullName || "—"}${managerInfo?.employeeId ? ` (${managerInfo.employeeId})` : ""}. You can view/grade only your authorized employees.`}
                  </CardDescription>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {isSuperuser && <Button variant="outline" size="sm" onClick={backToManagers}>Back to Managers</Button>}
                  <Input placeholder="Search EMP ID or name..." value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} className="h-9 w-[220px] bg-background" />
                  <Select value={projectFilter !== "all" ? projectFilter : selectedManagerProject} onValueChange={(v) => { const next = v || "all"; setProjectFilter(next); setSelectedManagerProject(next); setPage(1); }}>
                    <SelectTrigger className="h-9 w-[190px] bg-background"><SelectValue placeholder="Project" /></SelectTrigger>
                    <SelectContent><SelectItem value="all">All projects</SelectItem>{(selectedManager?.projects?.length ? selectedManager.projects.map((p) => ({ id: p.projectId, name: p.projectName })) : filters.projects).map((p) => <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>)}</SelectContent>
                  </Select>
                  <Select value={designationFilter} onValueChange={(v) => { setDesignationFilter(v || "all"); setPage(1); }}>
                    <SelectTrigger className="h-9 w-[180px] bg-background"><SelectValue placeholder="Designation" /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">All designations</SelectItem>
                      {filters.designations.map((d) => <SelectItem key={d} value={d}>{d}</SelectItem>)}
                    </SelectContent>
                  </Select>
                  <Select value={statusFilter} onValueChange={(v) => { setStatusFilter(v || "all"); setPage(1); }}>
                    <SelectTrigger className="h-9 w-[180px] bg-background"><SelectValue placeholder="Status" /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">All statuses</SelectItem>
                      <SelectItem value="NOT_STARTED">Not Started</SelectItem>
                      <SelectItem value="PENDING">Pending</SelectItem>
                      <SelectItem value="GRADED">Graded</SelectItem>
                      <SelectItem value="SUPERUSER_EDITED">Superuser Corrected</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="text-[11px] text-muted-foreground">Showing {rows.length} of {total} employee(s) in your authorized scope. Click <span className="font-medium text-foreground/80">Grade Employee</span> to submit a project-wise grade (1–5). Submitted grades lock for managers.</div>
              <div className="max-h-[68vh] overflow-auto rounded-xl border border-border/70 bg-background/60">
                <Table className="min-w-[1700px] text-[12px]">
                  <TableHeader className="sticky top-0 z-20">
                    <TableRow className="bg-muted/40 hover:bg-muted/40">
                      {["S.No","EMP ID","Name","Manager","Current Project","Role","Official Email ID","Designation","Work Mode","Work Location","Start Date","End Date","SAP Status","Language","Ops Comments","Grade","Performance Rating","Grading Status","Last Graded"].map((h, idx) => {
                        const sticky = idx === 0 ? "sticky left-0 z-30 bg-muted/40" : idx === 1 ? "sticky left-[56px] z-30 bg-muted/40" : idx === 2 ? "sticky left-[156px] z-30 bg-muted/40" : "";
                        const w = idx === 0 ? "w-[56px] min-w-[56px]" : idx === 1 ? "w-[100px] min-w-[100px]" : idx === 2 ? "w-[180px] min-w-[180px]" : (h === "Grade" || h === "Performance Rating" || h === "Grading Status" || h === "Last Graded") ? "min-w-[140px]" : "min-w-[140px]";
                        return <TableHead key={h} className={cn("whitespace-nowrap border-r border-border/40 px-3 py-2 text-[11px] font-semibold text-foreground/80 last:border-r-0", w, sticky)}>{h}</TableHead>;
                      })}
                      <TableHead className="sticky right-0 z-30 min-w-[150px] whitespace-nowrap border-l border-border/40 bg-muted/40 px-3 py-2 text-right text-[11px] font-semibold text-foreground/80">Grade Employee</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {loading ? (
                      <TableRow><TableCell colSpan={20} className="py-10 text-center text-sm text-muted-foreground">Loading grading data…</TableCell></TableRow>
                    ) : rows.length === 0 ? (
                      <TableRow><TableCell colSpan={20} className="py-4"><NoResults query={search} onReset={() => { setSearch(""); setProjectFilter("all"); setSelectedManagerProject("all"); setDesignationFilter("all"); setStatusFilter("all"); setPage(1); }} /></TableCell></TableRow>
                    ) : rows.map((r, rowIdx) => {
                      const gradedProjects = (r.projects || []).filter((p) => p.evaluation && (p.evaluation.overallGrade || 0) > 0);
                      const latestEval = [...gradedProjects]
                        .map((p) => p.evaluation!)
                        .sort((a, b) => String(b.submittedAt || b.lastEditedAt || "").localeCompare(String(a.submittedAt || a.lastEditedAt || "")))[0];
                      const latestGrade = latestEval ? Math.round(Number(latestEval.overallGrade || 0)) : null;
                      const gradeDisplay = latestGrade ? `${latestGrade}/5` : "Not Graded";
                      const ratingDisplay = latestGrade ? (GRADE_LABELS[latestGrade] || "Graded") : "—";
                      const lastGradedDisplay = latestEval?.lastEditedAt ? fmtDate(latestEval.lastEditedAt) : (latestEval?.submittedAt ? fmtDate(latestEval.submittedAt) : "—");
                      const values: (string | number)[] = [
                        (page - 1) * pageSize + rowIdx + 1,
                        r.employeeId || "—",
                        r.employeeName || "—",
                        r.manager || managerInfo?.name || user?.fullName || "—",
                        r.currentProject || "—",
                        r.role || "—",
                        r.officialEmail || "—",
                        r.designation || "—",
                        r.workMode || "—",
                        r.workLocation || "—",
                        fmtDate(r.startDate),
                        fmtDate(r.endDate),
                        r.sapStatus || "—",
                        r.language || "—",
                        r.opsComments || "—",
                        gradeDisplay,
                        ratingDisplay,
                        r.gradingStatus === "SUBMITTED" ? "Graded" : r.gradingStatus === "SUPERUSER_EDITED" ? "Corrected" : r.gradingStatus === "PENDING" ? "Pending" : "Not Graded",
                        lastGradedDisplay,
                      ];
                      return (
                        <TableRow key={r.employeeUuid} className="hover:bg-muted/20">
                          {values.map((v, i) => {
                            const sticky = i === 0 ? "sticky left-0 z-10 bg-background" : i === 1 ? "sticky left-[56px] z-10 bg-background font-medium" : i === 2 ? "sticky left-[156px] z-10 bg-background" : "";
                            const w = i === 0 ? "w-[56px] min-w-[56px]" : i === 1 ? "w-[100px] min-w-[100px]" : i === 2 ? "w-[180px] min-w-[180px]" : "min-w-[140px]";
                            const title = typeof v === "string" ? v : undefined;
                            return (
                              <TableCell key={i} className={cn("border-r border-border/30 px-3 py-2 align-middle last:border-r-0", w, sticky)}>
                                <span className="block max-w-[220px] truncate" title={title && title !== "—" ? title : undefined}>{v}</span>
                              </TableCell>
                            );
                          })}
                          <TableCell className="sticky right-0 z-10 border-l border-border/40 bg-background px-3 py-2 text-right">
                            <div className="flex items-center justify-end gap-1.5">
                              {statusBadge(r.gradingStatus)}
                              <Button size="sm" variant={r.pendingCount > 0 ? "default" : "outline"} className="h-7 px-2 text-[11px]" onClick={() => openGrade(r)}>{r.pendingCount > 0 ? "Grade Employee" : (r.completedProjectCount > 0 ? "View Grades" : "Grade Employee")}</Button>
                            </div>
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
                <span>{total} employee(s) • Page {page} / {totalPages}</span>
                <div className="flex items-center gap-2"><Button size="sm" variant="outline" disabled={page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))}>Previous</Button><Button size="sm" variant="outline" disabled={page >= totalPages} onClick={() => setPage((p) => Math.min(totalPages, p + 1))}>Next</Button></div>
              </div>
            </CardContent>
          </Card>
        </>
      )}

      <Dialog open={gradeOpen} onOpenChange={setGradeOpen}>
        <DialogContent className="flex max-h-[88vh] w-[min(96vw,1080px)] max-w-[min(96vw,1080px)] flex-col gap-0 overflow-hidden p-0 sm:max-w-[min(96vw,1080px)]">
          <DialogHeader className="shrink-0 border-b border-border/60 px-5 py-4 pr-12">
            <DialogTitle className="text-lg">Grade employee (project-wise)</DialogTitle>
            <DialogDescription className="mt-1 text-[13px] leading-relaxed">
              {selectedEmployee ? (
                <span className="flex flex-wrap gap-x-3 gap-y-1">
                  <span><span className="text-muted-foreground">Employee:</span> <span className="font-medium text-foreground/85">{selectedEmployee.employeeName}</span> ({selectedEmployee.employeeId})</span>
                  <span><span className="text-muted-foreground">Manager:</span> <span className="text-foreground/85">{selectedEmployee.manager || managerInfo?.name || "—"}</span></span>
                  <span><span className="text-muted-foreground">Designation:</span> <span className="text-foreground/85">{selectedEmployee.designation || "—"}</span></span>
                  <span><span className="text-muted-foreground">Current Project:</span> <span className="text-foreground/85">{selectedEmployee.currentProject || "—"}</span></span>
                </span>
              ) : "Select an employee."}
            </DialogDescription>
          </DialogHeader>

          {selectedEmployee && (
            <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
              <div className="space-y-4">
                <div className="rounded-lg border border-amber-200/80 bg-amber-50/70 px-3 py-2.5 text-[12px] text-amber-950">
                  <p className="font-medium">Grading rules</p>
                  <p className="mt-1 leading-relaxed text-amber-900/90">Grade only assigned projects for this employee. Submitted grades are locked for managers and cannot be edited or resubmitted. Superuser can correct grades with a mandatory audit reason.</p>
                  {isSuperuser && !selectedManager && (
                    <p className="mt-2 font-medium text-amber-900">Select a specific manager first to submit grades on that manager’s behalf. “All Managers” view is read-only for grading.</p>
                  )}
                  {selectedEmployee && (selectedEmployee.projects || []).length > 0 && gradeableProjects.length === 0 && !(isSuperuser && !selectedManager) && (
                    <p className="mt-2 text-amber-900/90">No projects are currently open for grading for this employee. Grading opens the day after project end date and stays open for 7 calendar days (server date).</p>
                  )}
                </div>

                <div className="overflow-hidden rounded-xl border border-border/70 bg-background">
                  <div className="flex items-center justify-between gap-3 border-b border-border/60 bg-muted/20 px-3 py-2.5">
                    <div>
                      <p className="text-[12px] font-semibold text-foreground/85">Assigned projects & grading</p>
                      <p className="text-[11px] text-muted-foreground">Project-wise grades are saved separately and locked after submission.</p>
                    </div>
                    <Badge variant="outline" className="shrink-0">{(selectedEmployee.projects || []).length} project(s)</Badge>
                  </div>

                  <div className="max-h-[48vh] overflow-auto">
                    <Table className="w-full min-w-[760px] text-[12px]">
                      <TableHeader className="sticky top-0 z-10">
                        <TableRow className="bg-muted/30 hover:bg-muted/30">
                          <TableHead className="w-[240px] min-w-[220px] bg-muted/30 px-3 py-2.5 align-middle">Project</TableHead>
                          <TableHead className="w-[220px] min-w-[200px] bg-muted/30 px-3 py-2.5 align-middle">End Date / Grading Window</TableHead>
                          <TableHead className="w-[120px] min-w-[110px] bg-muted/30 px-3 py-2.5 align-middle">Status</TableHead>
                          <TableHead className="w-[240px] min-w-[220px] bg-muted/30 px-3 py-2.5 align-middle">Grade (1–5)</TableHead>
                          <TableHead className="w-[260px] min-w-[220px] bg-muted/30 px-3 py-2.5 align-middle">Comment (optional)</TableHead>
                          <TableHead className="w-[170px] min-w-[150px] bg-muted/30 px-3 py-2.5 align-middle">Submission</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {(selectedEmployee.projects || []).map((p) => {
                          const draft = projectGrades[p.projectUuid];
                          const locked = !!p.evaluation;
                          const canGrade = !!p.canGrade && !locked;
                          return (
                            <TableRow key={p.projectUuid} className={cn("align-top", canGrade ? "" : "bg-muted/10")}>
                              <TableCell className="px-3 py-3 align-top">
                                <div className="font-medium leading-snug text-foreground">{p.projectName}</div>
                                <div className="mt-1 text-[10px] leading-relaxed text-muted-foreground">
                                  {p.projectId}{p.completionDate ? ` · Completed ${fmtDate(p.completionDate)}` : ""}
                                </div>
                              </TableCell>
                              <TableCell className="px-3 py-3 align-top">
                                <div className="space-y-1 text-[11px] text-muted-foreground">
                                  <div><span className="text-foreground/70">End:</span> {fmtDate(p.projectEndDate || p.completionDate)}</div>
                                  <div><span className="text-foreground/70">Opens:</span> {fmtDate(p.gradingOpensOn)}</div>
                                  <div><span className="text-foreground/70">Closes:</span> {fmtDate(p.gradingClosesOn)}</div>
                                </div>
                              </TableCell>
                              <TableCell className="px-3 py-3 align-top">
                                <div className="space-y-1.5">
                                  {windowBadge(p.gradingWindowStatus)}
                                  <div className="text-[10px] leading-relaxed text-muted-foreground">{p.gradingWindowReason || (p.projectStatusRaw || "—")}</div>
                                </div>
                              </TableCell>
                              <TableCell className="px-3 py-3 align-top">
                                {locked ? (
                                  <div className="space-y-1">
                                    <div className="text-sm font-semibold text-foreground">{Math.round(Number(p.evaluation?.overallGrade || 0))}/5</div>
                                    <div className="text-[11px] leading-relaxed text-muted-foreground">{GRADE_LABELS[Math.round(Number(p.evaluation?.overallGrade || 0))] || "Graded"}</div>
                                  </div>
                                ) : canGrade ? (
                                  <div className="space-y-1.5">
                                    <div className="flex flex-wrap gap-1.5">
                                      {[1,2,3,4,5].map((n) => {
                                        const selected = (draft?.grade ?? 3) === n;
                                        return (
                                          <button
                                            key={n}
                                            type="button"
                                            onClick={() => setProjectGradeValue(p.projectUuid, { grade: n })}
                                            className={cn(
                                              "inline-flex h-8 min-w-8 items-center justify-center rounded-md border px-2 text-[12px] font-semibold transition-colors",
                                              selected ? "border-emerald-500 bg-emerald-600 text-white shadow-sm" : "border-border bg-background text-foreground hover:bg-muted"
                                            )}
                                            aria-pressed={selected}
                                            title={`${n} - ${GRADE_LABELS[n]}`}
                                          >
                                            {n}
                                          </button>
                                        );
                                      })}
                                    </div>
                                    <div className="text-[11px] text-muted-foreground">{GRADE_LABELS[draft?.grade ?? 3] || "Select grade"}</div>
                                  </div>
                                ) : (
                                  <span className="block text-[11px] leading-relaxed text-muted-foreground">{p.gradingWindowReason || (p.completed ? "Not eligible for your scope" : "Not eligible (project not completed)")}</span>
                                )}
                              </TableCell>
                              <TableCell className="px-3 py-3 align-top">
                                {locked ? (
                                  <p className="max-w-[320px] whitespace-pre-wrap text-[12px] leading-relaxed text-muted-foreground">{p.evaluation?.overallFeedback || "—"}</p>
                                ) : canGrade ? (
                                  <Textarea
                                    value={draft?.feedback ?? ""}
                                    onChange={(e) => setProjectGradeValue(p.projectUuid, { feedback: e.target.value })}
                                    rows={2}
                                    placeholder="Project-specific comment..."
                                    className="min-h-[72px] resize-y bg-background"
                                  />
                                ) : (
                                  <span className="text-[11px] text-muted-foreground">—</span>
                                )}
                              </TableCell>
                              <TableCell className="px-3 py-3 align-top">
                                {locked ? (
                                  <div className="space-y-1.5">
                                    {statusBadge(p.evaluation!.status)}
                                    <div className="text-[10px] leading-relaxed text-muted-foreground">{fmtDateTime(p.evaluation?.submittedAt)}</div>
                                    {isSuperuser && <Button size="sm" variant="ghost" className="h-7 px-1.5 text-[11px]" onClick={() => p.evaluation && openEdit(p.evaluation)}>Correct</Button>}
                                    {!isSuperuser && <div className="text-[10px] text-muted-foreground">Locked</div>}
                                  </div>
                                ) : canGrade ? (
                                  <Badge variant="outline" className="border-amber-200 bg-amber-50 text-amber-800">Ready to submit</Badge>
                                ) : (
                                  <span className="text-[11px] leading-relaxed text-muted-foreground">{p.gradingWindowStatus === "UPCOMING" ? "Locked until opens" : p.gradingWindowStatus === "CLOSED" ? "Window closed" : p.gradingWindowStatus === "UNAVAILABLE" ? "End date missing" : "N/A"}</span>
                                )}
                              </TableCell>
                            </TableRow>
                          );
                        })}
                        {(!selectedEmployee.projects || selectedEmployee.projects.length === 0) && (
                          <TableRow>
                            <TableCell colSpan={5} className="px-4 py-10 text-center">
                              <p className="text-sm font-medium text-foreground/80">No assigned projects found</p>
                              <p className="mt-1 text-[12px] text-muted-foreground">This employee has no project assignments/history records available for grading.</p>
                            </TableCell>
                          </TableRow>
                        )}
                      </TableBody>
                    </Table>
                  </div>
                </div>

                {gradedProjects.length > 0 && (
                  <div className="text-[11px] leading-relaxed text-muted-foreground">Submitted grades are preserved in project history and Employment Lifecycle. New submissions do not overwrite prior project grades.</div>
                )}
              </div>
            </div>
          )}

          <DialogFooter className="m-0 shrink-0 border-t border-border/60 bg-background px-5 py-4 sm:justify-between">
            <div className="text-[11px] text-muted-foreground">{gradeableProjects.length > 0 ? `${gradeableProjects.length} project(s) ready for submission` : "No pending eligible project grades."}</div>
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Button variant="outline" onClick={() => setGradeOpen(false)}>Cancel</Button>
              <Button onClick={() => setConfirmOpen(true)} disabled={submitting || gradeableProjects.length === 0}>
                {submitting ? "Saving..." : (gradeableProjects.length === 1 ? "Save Grade" : `Save Grades (${gradeableProjects.length})`)}
              </Button>
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>Confirm grade submission</DialogTitle><DialogDescription>Submitted grades are permanently locked for managers. Only Superuser can correct them later with an audit reason.</DialogDescription></DialogHeader>
          <div className="max-h-64 space-y-2 overflow-auto rounded-lg border border-border/60 bg-muted/10 p-3 text-sm">
            <p><span className="text-muted-foreground">Employee:</span> {selectedEmployee?.employeeName} ({selectedEmployee?.employeeId})</p>
            {gradeableProjects.map((p) => {
              const d = projectGrades[p.projectUuid];
              return <p key={p.projectUuid}><span className="text-muted-foreground">{p.projectName}:</span> {d?.grade ?? "—"} — {GRADE_LABELS[d?.grade ?? 0] || "—"}</p>;
            })}
            {gradeableProjects.length === 0 && <p className="text-muted-foreground">No eligible projects to submit.</p>}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmOpen(false)}>Cancel</Button>
            <Button onClick={() => void submitGrades()} disabled={submitting || gradeableProjects.length === 0}>{submitting ? "Saving..." : "Confirm & Save Grade"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={editOpen} onOpenChange={setEditOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>Superuser grade correction</DialogTitle><DialogDescription>Correct a submitted grade. Previous value and reason will be stored in audit history.</DialogDescription></DialogHeader>
          {editEval && (
            <div className="space-y-3">
              <div className="rounded-lg border border-border/60 bg-muted/10 p-3 text-[12px]">
                <p><span className="text-muted-foreground">Employee:</span> {editEval.employeeName} ({editEval.employeeId})</p>
                <p><span className="text-muted-foreground">Project:</span> {editEval.projectName}</p>
                <p><span className="text-muted-foreground">Current grade:</span> {Math.round(Number(editEval.overallGrade))}/5</p>
              </div>
              <div className="space-y-1.5"><Label>Updated grade (1–5)</Label><Select value={String(editGrade)} onValueChange={(v) => setEditGrade(Number(v || 3))}><SelectTrigger className="w-full"><SelectValue /></SelectTrigger><SelectContent>{[1,2,3,4,5].map((n) => <SelectItem key={n} value={String(n)}>{n} — {GRADE_LABELS[n]}</SelectItem>)}</SelectContent></Select></div>
              <div className="space-y-1.5"><Label>Reason for modification (required)</Label><Textarea value={editReason} onChange={(e) => setEditReason(e.target.value)} rows={3} placeholder="Why is this correction needed?" /></div>
              <div className="space-y-1.5"><Label>Feedback (optional)</Label><Textarea value={editFeedback} onChange={(e) => setEditFeedback(e.target.value)} rows={3} /></div>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditOpen(false)}>Cancel</Button>
            <Button onClick={() => void saveEdit()} disabled={editSaving || !isSuperuser}>{editSaving ? "Saving..." : "Save Correction"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
