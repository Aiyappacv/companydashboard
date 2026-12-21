"use client";

import * as React from "react";
import {
  ClipboardCheck,
  Download,
  Eye,
  Lock,
  PencilLine,
} from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/dashboard/page-header";
import { useAuth } from "@/components/providers/auth-provider";
import { apiFetch, apiFetchBlob } from "@/lib/api/client";
import { DASHBOARD_DATA_MUTATED, DASHBOARD_DATA_REFRESHED, notifyDashboardDataChanged } from "@/lib/data-events";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";

type GradingStatus = "NOT_STARTED" | "PENDING" | "SUBMITTED" | "SUPERUSER_EDITED";
const GRADE_LABELS: Record<number, string> = { 1: "Poor", 2: "Needs Improvement", 3: "Meets Expectations", 4: "Exceeds Expectations", 5: "Outstanding" };

type ProjectRow = {
  projectId: string;
  projectUuid: string;
  projectName: string;
  projectStatusRaw?: string | null;
  lifecycleStatus?: string | null;
  completed: boolean;
  completionDate?: string | null;
  gradingStatus: GradingStatus | string;
  evaluationId?: string | null;
  canGrade?: boolean;
  evaluation?: Evaluation | null;
};

type EmployeeRow = {
  sNo: number;
  employeeId: string;
  employeeUuid: string;
  employeeName: string;
  currentProject?: string | null;
  designation?: string;
  role?: string;
  workMode?: string;
  manager?: string;
  projectStatus?: string;
  gradingStatus: GradingStatus;
  completedProjectCount: number;
  submittedCount: number;
  pendingCount: number;
  projects: ProjectRow[];
};

type Evaluation = {
  id: string;
  employeeId: string;
  employeeName: string;
  projectId: string;
  projectName: string;
  projectCompletedDate?: string | null;
  managerId: string;
  managerName: string;
  technicalSkills: number;
  productivity: number;
  qualityOfWork: number;
  communication: number;
  teamwork: number;
  ownership: number;
  problemSolving: number;
  overallGrade: number;
  overallFeedback?: string | null;
  strengths?: string | null;
  improvementAreas?: string | null;
  recommendations?: string | null;
  categoryComments?: Record<string, string | null>;
  status: string;
  submittedAt?: string | null;
  lastEditedAt?: string | null;
  lastEditedBy?: string | null;
  lastEditReason?: string | null;
  submittedBy?: string | null;
  auditHistory?: Array<{
    id: string;
    action: string;
    previousValues?: Record<string, unknown> | null;
    newValues?: Record<string, unknown> | null;
    reason?: string | null;
    editedByEmail?: string | null;
    createdAt?: string | null;
  }>;
};

type ManagerDetail = {
  employeeId: string | null;
  employeeUuid?: string | null;
  name: string;
  email?: string | null;
  designation?: string | null;
  managerRole?: string | null;
  workMode?: string | null;
};

type ManagerDirectoryResponse = {
  data: EmployeeRow[];
  total: number;
  page: number;
  pageSize: number;
  filters: { projects: { id: string; name: string }[]; designations: string[] };
  manager: ManagerDetail;
  scope?: "all_managers" | "manager";
};

const CATEGORIES = [
  { key: "technicalSkills", label: "Technical Skills", description: "Technical knowledge and quality of work" },
  { key: "productivity", label: "Productivity", description: "Efficiency and timely delivery" },
  { key: "qualityOfWork", label: "Quality of Work", description: "Accuracy and attention to detail" },
  { key: "communication", label: "Communication", description: "Communication and collaboration" },
  { key: "teamwork", label: "Teamwork", description: "Cooperation and contribution to the team" },
  { key: "ownership", label: "Ownership", description: "Accountability and initiative" },
  { key: "problemSolving", label: "Problem Solving", description: "Ability to identify and resolve problems" },
] as const;

const RATING_LABELS: Record<number, string> = {
  1: "Needs Improvement",
  2: "Developing",
  3: "Meets Expectations",
  4: "Strong",
  5: "Exceptional",
};

function statusBadge(status: string) {
  const map: Record<string, { label: string; className: string }> = {
    NOT_STARTED: { label: "Not Started", className: "bg-muted text-muted-foreground border-border" },
    PENDING: { label: "Pending", className: "bg-amber-100 text-amber-800 border-amber-200" },
    SUBMITTED: { label: "Submitted", className: "bg-emerald-100 text-emerald-800 border-emerald-200" },
    SUPERUSER_EDITED: { label: "Superuser Edited", className: "bg-blue-100 text-blue-800 border-blue-200" },
  };
  const v = map[status] || { label: status, className: "" };
  return <Badge variant="outline" className={cn("font-medium", v.className)}>{v.label}</Badge>;
}

function fmtDate(v?: string | null) {
  if (!v) return "—";
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return v;
  return d.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
}
function fmtDateTime(v?: string | null) {
  if (!v) return "—";
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return v;
  return d.toLocaleString("en-IN", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

function calcOverall(values: Record<string, number>) {
  const nums = CATEGORIES.map((c) => Number(values[c.key] || 0));
  if (nums.some((n) => n < 1)) return 0;
  return Math.round((nums.reduce((a, b) => a + b, 0) / nums.length) * 100) / 100;
}

function overallLabel(score: number) {
  if (score >= 4.5) return "Exceptional";
  if (score >= 3.75) return "Strong";
  if (score >= 3) return "Meets Expectations";
  if (score >= 2) return "Developing";
  if (score > 0) return "Needs Improvement";
  return "—";
}

export default function EmploymentLifecyclePage() {
  const { user, hasPermission } = useAuth();
  const isSuperuser = user?.role === "SUPERUSER";

  const [tab, setTab] = React.useState("manager");
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [rows, setRows] = React.useState<EmployeeRow[]>([]);
  const [total, setTotal] = React.useState(0);
  const [page, setPage] = React.useState(1);
  const [pageSize] = React.useState(25);
  const [search, setSearch] = React.useState("");
  const [projectFilter, setProjectFilter] = React.useState("all");
  const [designationFilter, setDesignationFilter] = React.useState("all");
  const [statusFilter, setStatusFilter] = React.useState("all");
  const [filters, setFilters] = React.useState<ManagerDirectoryResponse["filters"]>({ projects: [], designations: [] });
  const [managerInfo, setManagerInfo] = React.useState<ManagerDetail | null>(null);
  const [workforceManagers, setWorkforceManagers] = React.useState<ManagerDetail[]>([]);
  const [selectedManagerId, setSelectedManagerId] = React.useState<string>("all");

  const [selectedEmployee, setSelectedEmployee] = React.useState<EmployeeRow | null>(null);
  const [drawerOpen, setDrawerOpen] = React.useState(false);

  const [gradeOpen, setGradeOpen] = React.useState(false);
  const [gradeProject, setGradeProject] = React.useState<ProjectRow | null>(null);
  const [gradeEmployee, setGradeEmployee] = React.useState<EmployeeRow | null>(null);
  const [gradeValues, setGradeValues] = React.useState<Record<string, number>>({});
  const [gradeComments, setGradeComments] = React.useState<Record<string, string>>({});
  const [gradeMeta, setGradeMeta] = React.useState({ overallFeedback: "", strengths: "", improvementAreas: "", recommendations: "" });
  const [confirmOpen, setConfirmOpen] = React.useState(false);
  const [submitting, setSubmitting] = React.useState(false);

  const [viewEval, setViewEval] = React.useState<Evaluation | null>(null);
  const [viewOpen, setViewOpen] = React.useState(false);

  // Admin
  const [adminRows, setAdminRows] = React.useState<Evaluation[]>([]);
  const [adminLoading, setAdminLoading] = React.useState(false);
  const [adminTotal, setAdminTotal] = React.useState(0);
  const [adminPage, setAdminPage] = React.useState(1);
  const [adminFilters, setAdminFilters] = React.useState<{ managers: { id: string; name: string }[]; projects: { id: string; name: string }[] }>({ managers: [], projects: [] });
  const [adminManager, setAdminManager] = React.useState("all");
  const [adminProject, setAdminProject] = React.useState("all");
  const [adminStatus, setAdminStatus] = React.useState("all");
  const [adminSearch, setAdminSearch] = React.useState("");

  const [editOpen, setEditOpen] = React.useState(false);
  const [editTarget, setEditTarget] = React.useState<Evaluation | null>(null);
  const [editValues, setEditValues] = React.useState<Record<string, number>>({});
  const [editComments, setEditComments] = React.useState<Record<string, string>>({});
  const [editMeta, setEditMeta] = React.useState({ overallFeedback: "", strengths: "", improvementAreas: "", recommendations: "", reason: "" });
  const [editSaving, setEditSaving] = React.useState(false);

  const canRead = hasPermission("evaluations.read");
  const canWrite = hasPermission("evaluations.write");
  // Superadmin "all managers" view is for visibility; grading requires a specific manager scope/identity.
  const canGradeInScope = canWrite && !(isSuperuser && selectedManagerId === "all");

  const managerEmployeeId = managerInfo?.employeeId;
  const load = React.useCallback(async () => {
    if (!canRead) { setLoading(false); return; }
    setLoading(true);
    setError(null);
    try {
      const effectiveManagerId = isSuperuser ? selectedManagerId : (managerEmployeeId || selectedManagerId);
      const params = new URLSearchParams();
      params.set("page", String(page));
      params.set("pageSize", String(pageSize));
      if (search.trim()) params.set("search", search.trim());
      if (projectFilter !== "all") params.set("projectId", projectFilter);
      if (designationFilter !== "all") params.set("designation", designationFilter);
      if (statusFilter !== "all") params.set("gradingStatus", statusFilter);
      // For managers, always pin scope to the authenticated manager (even if UI selector is shown).
      if (effectiveManagerId !== "all") params.set("managerEmployeeId", effectiveManagerId);
      const [mgrRes, res] = await Promise.all([
        apiFetch<{ data: ManagerDetail[] }>(`/evaluations/workforce-managers`).catch(() => ({ data: [] as ManagerDetail[] })),
        apiFetch<ManagerDirectoryResponse>(`/evaluations/manager/employees?${params.toString()}`),
      ]);
      const managers = mgrRes.data || [];
      setWorkforceManagers(managers);
      setRows(res.data || []);
      setTotal(res.total || 0);
      setFilters(res.filters || { projects: [], designations: [] });
      setManagerInfo(res.manager || null);
      if (!isSuperuser && res.manager?.employeeId && selectedManagerId === "all") {
        setSelectedManagerId(res.manager.employeeId);
      }
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Failed to load employment lifecycle data.");
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, [canRead, isSuperuser, managerEmployeeId, page, pageSize, search, projectFilter, designationFilter, statusFilter, selectedManagerId]);

  React.useEffect(() => { void Promise.resolve().then(() => { void load(); }); }, [load]);

  const loadAdmin = React.useCallback(async () => {
    if (!isSuperuser) return;
    setAdminLoading(true);
    try {
      const params = new URLSearchParams();
      params.set("page", String(adminPage));
      params.set("pageSize", "25");
      if (adminManager !== "all") params.set("managerId", adminManager);
      if (adminProject !== "all") params.set("projectId", adminProject);
      if (adminStatus !== "all") params.set("status", adminStatus);
      if (adminSearch.trim()) params.set("search", adminSearch.trim());
      const res = await apiFetch<{ data: Evaluation[]; total: number; filters: { managers: { id: string; name: string }[]; projects: { id: string; name: string }[] } }>(`/evaluations/admin/all?${params.toString()}`);
      setAdminRows(res.data || []);
      setAdminTotal(res.total || 0);
      setAdminFilters(res.filters || { managers: [], projects: [] });
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : "Failed to load admin evaluations.");
    } finally {
      setAdminLoading(false);
    }
  }, [isSuperuser, adminPage, adminManager, adminProject, adminStatus, adminSearch]);


  React.useEffect(() => { if (isSuperuser && tab === "admin") void Promise.resolve().then(() => loadAdmin()); }, [isSuperuser, tab, loadAdmin]);

  // Realtime sync: refresh when grading/employee/project data changes in any module/user.
  React.useEffect(() => {
    const refreshNow = () => {
      void load();
      if (isSuperuser && tab === "admin") void loadAdmin();
    };
    const onFocus = () => { if (document.visibilityState === "visible") refreshNow(); };
    const onVis = () => { if (document.visibilityState === "visible") refreshNow(); };
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVis);
    window.addEventListener(DASHBOARD_DATA_MUTATED, refreshNow as EventListener);
    window.addEventListener(DASHBOARD_DATA_REFRESHED, refreshNow as EventListener);
    const id = window.setInterval(() => { if (document.visibilityState === "visible") refreshNow(); }, 10000);
    return () => {
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener(DASHBOARD_DATA_MUTATED, refreshNow as EventListener);
      window.removeEventListener(DASHBOARD_DATA_REFRESHED, refreshNow as EventListener);
      window.clearInterval(id);
    };
  }, [load, loadAdmin, isSuperuser, tab]);

  function openGrade(emp: EmployeeRow, proj: ProjectRow) {
    setGradeEmployee(emp);
    setGradeProject(proj);
    const initial: Record<string, number> = {};
    const comments: Record<string, string> = {};
    for (const c of CATEGORIES) { initial[c.key] = 0; comments[c.key] = ""; }
    setGradeValues(initial);
    setGradeComments(comments);
    setGradeMeta({ overallFeedback: "", strengths: "", improvementAreas: "", recommendations: "" });
    setGradeOpen(true);
  }

  async function submitGrade() {
    if (!gradeEmployee || !gradeProject) return;
    const missing = CATEGORIES.filter((c) => !gradeValues[c.key] || gradeValues[c.key] < 1);
    if (missing.length) { toast.error("Please rate all 7 categories before submitting."); return; }
    setSubmitting(true);
    try {
      await apiFetch("/evaluations/manager/submit", {
        method: "POST",
        body: JSON.stringify({
          employeeId: gradeEmployee.employeeId,
          projectId: gradeProject.projectId,
          technicalSkills: gradeValues.technicalSkills,
          productivity: gradeValues.productivity,
          qualityOfWork: gradeValues.qualityOfWork,
          communication: gradeValues.communication,
          teamwork: gradeValues.teamwork,
          ownership: gradeValues.ownership,
          problemSolving: gradeValues.problemSolving,
          categoryComments: gradeComments,
          overallFeedback: gradeMeta.overallFeedback || null,
          strengths: gradeMeta.strengths || null,
          improvementAreas: gradeMeta.improvementAreas || null,
          recommendations: gradeMeta.recommendations || null,
          confirmSubmitted: true,
          // Superuser grading must be attributed to the manager whose scope is
          // being viewed; otherwise the grade is saved under the wrong employee.
          managerEmployeeId: isSuperuser && selectedManagerId !== "all" ? selectedManagerId : null,
        }),
      });
      toast.success("Evaluation submitted and locked.");
      setConfirmOpen(false);
      setGradeOpen(false);
      setDrawerOpen(false);
      notifyDashboardDataChanged();
      await load();
      if (isSuperuser) await loadAdmin();
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : "Failed to submit evaluation.");
    } finally {
      setSubmitting(false);
    }
  }

  function openView(ev: Evaluation) {
    setViewEval(ev);
    setViewOpen(true);
  }

  function openEdit(ev: Evaluation) {
    setEditTarget(ev);
    setEditValues({
      technicalSkills: ev.technicalSkills,
      productivity: ev.productivity,
      qualityOfWork: ev.qualityOfWork,
      communication: ev.communication,
      teamwork: ev.teamwork,
      ownership: ev.ownership,
      problemSolving: ev.problemSolving,
    });
    const cc: Record<string, string> = {};
    for (const c of CATEGORIES) cc[c.key] = String(ev.categoryComments?.[c.key] || "");
    setEditComments(cc);
    setEditMeta({
      overallFeedback: ev.overallFeedback || "",
      strengths: ev.strengths || "",
      improvementAreas: ev.improvementAreas || "",
      recommendations: ev.recommendations || "",
      reason: "",
    });
    setEditOpen(true);
  }

  async function saveEdit() {
    if (!editTarget) return;
    if (!editMeta.reason.trim()) { toast.error("Reason for modification is required."); return; }
    setEditSaving(true);
    try {
      const res = await apiFetch<{ data: Evaluation }>(`/evaluations/admin/${editTarget.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          technicalSkills: editValues.technicalSkills,
          productivity: editValues.productivity,
          qualityOfWork: editValues.qualityOfWork,
          communication: editValues.communication,
          teamwork: editValues.teamwork,
          ownership: editValues.ownership,
          problemSolving: editValues.problemSolving,
          categoryComments: editComments,
          overallFeedback: editMeta.overallFeedback || null,
          strengths: editMeta.strengths || null,
          improvementAreas: editMeta.improvementAreas || null,
          recommendations: editMeta.recommendations || null,
          reason: editMeta.reason.trim(),
        }),
      });
      toast.success("Evaluation updated. Audit record created.");
      setEditOpen(false);
      setViewEval(res.data);
      await load();
      await loadAdmin();
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : "Failed to update evaluation.");
    } finally {
      setEditSaving(false);
    }
  }

  async function exportAdmin() {
    try {
      const params = new URLSearchParams();
      if (adminManager !== "all") params.set("managerId", adminManager);
      if (adminProject !== "all") params.set("projectId", adminProject);
      if (adminStatus !== "all") params.set("status", adminStatus);
      const { blob, filename } = await apiFetchBlob(`/evaluations/admin/export?${params.toString()}`);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename || "employment-lifecycle-evaluations.csv";
      a.click();
      URL.revokeObjectURL(url);
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : "Export failed.");
    }
  }

  const overall = calcOverall(gradeValues);

  if (!canRead) {
    return (
      <div className="space-y-6">
        <PageHeader title="Employment Lifecycle" description="Manager performance grading for completed projects." />
        <Card><CardContent className="py-10 text-center text-sm text-muted-foreground">You do not have access to this module.</CardContent></Card>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Employment Lifecycle"
        description="Review and grade employees after completed projects. Manager submissions are locked; Superusers can audit and correct with a recorded reason."
        actions={isSuperuser ? <Button variant="outline" onClick={exportAdmin}><Download className="mr-2 size-4" />Export CSV</Button> : undefined}
      />

      {isSuperuser ? (
        <Tabs value={tab} onValueChange={setTab}>
          <TabsList>
            <TabsTrigger value="manager">My Manager View</TabsTrigger>
            <TabsTrigger value="admin">Superuser Administration</TabsTrigger>
          </TabsList>
          <TabsContent value="manager" className="mt-4">{renderManagerView()}</TabsContent>
          <TabsContent value="admin" className="mt-4">{renderAdminView()}</TabsContent>
        </Tabs>
      ) : renderManagerView()}

      {/* Employee detail / projects drawer */}
      <Sheet open={drawerOpen} onOpenChange={setDrawerOpen}>
        <SheetContent className="w-full overflow-y-auto sm:max-w-2xl">
          <SheetHeader>
            <SheetTitle>{selectedEmployee?.employeeName || "Employee"}</SheetTitle>
            <SheetDescription>
              {selectedEmployee?.employeeId} · {selectedEmployee?.designation || "—"} · Manager: {selectedEmployee?.manager || "—"}
            </SheetDescription>
          </SheetHeader>
          <div className="mt-6 space-y-4">
            <div className="rounded-xl border bg-muted/20 p-4">
              <p className="text-sm font-medium">Project-wise grading</p>
              <p className="mt-1 text-xs text-muted-foreground">
                Select a completed project to grade. Submitted evaluations are locked for managers.
                {isSuperuser && selectedManagerId === "all" ? " Superadmin is viewing all managers; choose a specific manager to submit a grading on that manager’s behalf context." : ""}
              </p>
            </div>
            {(selectedEmployee?.projects || []).length === 0 ? (
              <div className="rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground">No project history found for this employee.</div>
            ) : (
              <div className="space-y-3">
                {selectedEmployee?.projects.map((p) => (
                  <div key={p.projectUuid} className="rounded-xl border bg-card p-4">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <p className="font-medium">{p.projectName}</p>
                          {p.completed ? <Badge variant="outline" className="border-emerald-200 bg-emerald-50 text-emerald-800">Completed</Badge> : <Badge variant="outline">Not Completed</Badge>}
                        </div>
                        <p className="mt-1 text-xs text-muted-foreground">
                          Project ID: {p.projectId} · Completion: {fmtDate(p.completionDate)} · Status: {p.projectStatusRaw || p.lifecycleStatus || "—"}
                        </p>
                        {p.evaluation ? (
                          <div className="mt-2 rounded-md border border-emerald-100 bg-emerald-50/40 p-2 text-xs">
                            <p><span className="text-muted-foreground">Grade:</span> <span className="font-medium text-emerald-900">{Math.round(Number(p.evaluation.overallGrade))}/5</span> <span className="text-muted-foreground">· Manager:</span> {p.evaluation.managerName || selectedEmployee?.manager || "—"} <span className="text-muted-foreground">· Date:</span> {fmtDateTime(p.evaluation.submittedAt)}</p>
                            {p.evaluation.overallFeedback ? <p className="mt-1 text-muted-foreground"><span className="font-medium text-foreground/80">Comments:</span> {p.evaluation.overallFeedback}</p> : null}
                          </div>
                        ) : null}
                      </div>
                      <div className="flex items-center gap-2">
                        {statusBadge(String(p.gradingStatus))}
                        {p.evaluation ? (
                          <Button size="sm" variant="outline" onClick={() => openView(p.evaluation as Evaluation)}><Eye className="mr-1.5 size-4" />View</Button>
                        ) : null}
                        {p.completed && !p.evaluation && canGradeInScope ? (
                          <Button size="sm" onClick={() => selectedEmployee && openGrade(selectedEmployee, p)}><ClipboardCheck className="mr-1.5 size-4" />Grade</Button>
                        ) : null}
                        {p.completed && !p.evaluation && !canGradeInScope ? (
                          <span className="text-xs text-muted-foreground">{isSuperuser ? "Select a manager to grade" : "Read only"}</span>
                        ) : null}
                        {!p.completed ? <span className="text-xs text-muted-foreground">Available after completion</span> : null}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </SheetContent>
      </Sheet>

      {/* Grading dialog */}
      <Dialog open={gradeOpen} onOpenChange={setGradeOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-4xl">
          <DialogHeader>
            <DialogTitle>Performance Evaluation</DialogTitle>
            <DialogDescription>
              Grade {gradeEmployee?.employeeName} ({gradeEmployee?.employeeId}) for {gradeProject?.projectName}. Once submitted, this evaluation is locked for managers.
            </DialogDescription>
          </DialogHeader>

          <div className="grid gap-4 md:grid-cols-2">
            <div className="rounded-xl border bg-muted/20 p-4 text-sm">
              <p><span className="text-muted-foreground">Employee:</span> {gradeEmployee?.employeeName} ({gradeEmployee?.employeeId})</p>
              <p><span className="text-muted-foreground">Project:</span> {gradeProject?.projectName} ({gradeProject?.projectId})</p>
              <p><span className="text-muted-foreground">Completion date:</span> {fmtDate(gradeProject?.completionDate)}</p>
            </div>
            <div className="rounded-xl border bg-muted/20 p-4 text-sm">
              <p><span className="text-muted-foreground">Reviewing manager:</span> {managerInfo?.name || user?.fullName || "—"}</p>
              <p><span className="text-muted-foreground">Overall score:</span> <span className="font-semibold">{overall ? overall.toFixed(2) : "—"} / 5</span> {overall ? <span className="text-muted-foreground">({overallLabel(overall)})</span> : null}</p>
              <p className="mt-2 flex items-center gap-2 text-amber-700"><Lock className="size-4" /> Manager submission is final and cannot be edited.</p>
            </div>
          </div>

          <div className="space-y-4">
            {CATEGORIES.map((cat) => (
              <div key={cat.key} className="rounded-xl border p-4">
                <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
                  <div className="max-w-md">
                    <p className="font-medium">{cat.label}</p>
                    <p className="text-sm text-muted-foreground">{cat.description}</p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {[1,2,3,4,5].map((n) => (
                      <button
                        key={n}
                        type="button"
                        onClick={() => setGradeValues((v) => ({ ...v, [cat.key]: n }))}
                        className={cn(
                          "rounded-lg border px-3 py-2 text-sm transition-colors",
                          gradeValues[cat.key] === n ? "border-emerald-600 bg-emerald-50 text-emerald-800" : "hover:bg-muted"
                        )}
                      >
                        <div className="font-semibold">{n}</div>
                        <div className="text-[11px]">{RATING_LABELS[n]}</div>
                      </button>
                    ))}
                  </div>
                </div>
                <div className="mt-3">
                  <Label className="text-xs text-muted-foreground">Comments / observations (optional)</Label>
                  <Textarea value={gradeComments[cat.key] || ""} onChange={(e) => setGradeComments((c) => ({ ...c, [cat.key]: e.target.value }))} placeholder="Add observations..." className="mt-1" />
                </div>
              </div>
            ))}
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <div className="space-y-2">
              <Label>Overall feedback</Label>
              <Textarea value={gradeMeta.overallFeedback} onChange={(e) => setGradeMeta((m) => ({ ...m, overallFeedback: e.target.value }))} />
            </div>
            <div className="space-y-2">
              <Label>Strengths</Label>
              <Textarea value={gradeMeta.strengths} onChange={(e) => setGradeMeta((m) => ({ ...m, strengths: e.target.value }))} />
            </div>
            <div className="space-y-2">
              <Label>Areas for improvement</Label>
              <Textarea value={gradeMeta.improvementAreas} onChange={(e) => setGradeMeta((m) => ({ ...m, improvementAreas: e.target.value }))} />
            </div>
            <div className="space-y-2">
              <Label>Recommendations for future projects</Label>
              <Textarea value={gradeMeta.recommendations} onChange={(e) => setGradeMeta((m) => ({ ...m, recommendations: e.target.value }))} />
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setGradeOpen(false)}>Cancel</Button>
            <Button onClick={() => {
              const missing = CATEGORIES.filter((c) => !gradeValues[c.key] || gradeValues[c.key] < 1);
              if (missing.length) { toast.error("Please rate all categories."); return; }
              setConfirmOpen(true);
            }}>Review & Submit</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Confirm submit */}
      <Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Confirm final submission</DialogTitle>
            <DialogDescription>
              This evaluation will be permanently locked for managers after submission. Superuser can edit later with an audit reason.
            </DialogDescription>
          </DialogHeader>
          <div className="rounded-xl border bg-muted/20 p-4 text-sm space-y-1">
            <p><span className="text-muted-foreground">Employee:</span> {gradeEmployee?.employeeName} ({gradeEmployee?.employeeId})</p>
            <p><span className="text-muted-foreground">Project:</span> {gradeProject?.projectName}</p>
            <p><span className="text-muted-foreground">Overall grade:</span> {overall.toFixed(2)} / 5 ({overallLabel(overall)})</p>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmOpen(false)} disabled={submitting}>Back</Button>
            <Button onClick={submitGrade} disabled={submitting}>{submitting ? "Submitting..." : "Confirm & Submit"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* View evaluation */}
      <Sheet open={viewOpen} onOpenChange={setViewOpen}>
        <SheetContent className="w-full overflow-y-auto sm:max-w-3xl">
          <SheetHeader>
            <SheetTitle>Evaluation Details</SheetTitle>
            <SheetDescription>
              {viewEval ? `${viewEval.employeeName} · ${viewEval.projectName}` : ""}
            </SheetDescription>
          </SheetHeader>
          {viewEval ? (
            <div className="mt-6 space-y-4">
              <div className="flex flex-wrap items-center gap-2">
                {statusBadge(viewEval.status)}
                {viewEval.status === "SUBMITTED" ? <span className="inline-flex items-center gap-1 text-xs text-muted-foreground"><Lock className="size-3.5" />Locked for manager</span> : null}
                {isSuperuser ? <Button size="sm" variant="outline" onClick={() => { setViewOpen(false); openEdit(viewEval); }}><PencilLine className="mr-1.5 size-4" />Superuser Edit</Button> : null}
              </div>
              <div className="grid gap-3 md:grid-cols-2 text-sm">
                <div className="rounded-xl border p-4 space-y-1">
                  <p><span className="text-muted-foreground">Employee:</span> {viewEval.employeeName} ({viewEval.employeeId})</p>
                  <p><span className="text-muted-foreground">Project:</span> {viewEval.projectName} ({viewEval.projectId})</p>
                  <p><span className="text-muted-foreground">Project completion:</span> {fmtDate(viewEval.projectCompletedDate)}</p>
                </div>
                <div className="rounded-xl border p-4 space-y-1">
                  <p><span className="text-muted-foreground">Reviewing manager:</span> {viewEval.managerName} ({viewEval.managerId})</p>
                  <p><span className="text-muted-foreground">Submitted:</span> {fmtDateTime(viewEval.submittedAt)}</p>
                  <p><span className="text-muted-foreground">Overall grade:</span> <span className="font-semibold">{Number(viewEval.overallGrade).toFixed(2)} / 5</span> ({overallLabel(Number(viewEval.overallGrade))})</p>
                </div>
              </div>
              <div className="rounded-xl border">
                <Table>
                  <TableHeader><TableRow><TableHead>Category</TableHead><TableHead>Rating</TableHead><TableHead>Comment</TableHead></TableRow></TableHeader>
                  <TableBody>
                    {CATEGORIES.map((c) => {
                      const val = Number((viewEval as unknown as Record<string, unknown>)[c.key] ?? 0);
                      return (
                        <TableRow key={c.key}>
                          <TableCell><div className="font-medium">{c.label}</div><div className="text-xs text-muted-foreground">{c.description}</div></TableCell>
                          <TableCell>{val} / 5 <span className="text-muted-foreground">({RATING_LABELS[val] || ""})</span></TableCell>
                          <TableCell className="text-sm text-muted-foreground">{String(viewEval.categoryComments?.[c.key] || "—")}</TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>
              <div className="grid gap-3 md:grid-cols-2">
                {[
                  ["Overall feedback", viewEval.overallFeedback],
                  ["Strengths", viewEval.strengths],
                  ["Areas for improvement", viewEval.improvementAreas],
                  ["Recommendations", viewEval.recommendations],
                ].map(([label, value]) => (
                  <div key={String(label)} className="rounded-xl border p-4">
                    <p className="text-xs font-medium text-muted-foreground">{label}</p>
                    <p className="mt-1 text-sm whitespace-pre-wrap">{String(value || "—")}</p>
                  </div>
                ))}
              </div>
              <div className="rounded-xl border p-4">
                <p className="font-medium">Audit history</p>
                <div className="mt-3 space-y-3">
                  {(viewEval.auditHistory || []).length === 0 ? <p className="text-sm text-muted-foreground">No audit records.</p> : viewEval.auditHistory?.map((a) => (
                    <div key={a.id} className="rounded-lg border bg-muted/20 p-3 text-sm">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-medium">{a.action}</span>
                        <span className="text-muted-foreground">{fmtDateTime(a.createdAt)}</span>
                      </div>
                      <p className="text-muted-foreground">By: {a.editedByEmail || "—"}</p>
                      {a.reason ? <p className="mt-1"><span className="text-muted-foreground">Reason:</span> {a.reason}</p> : null}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          ) : null}
        </SheetContent>
      </Sheet>

      {/* Superuser edit dialog */}
      <Dialog open={editOpen} onOpenChange={setEditOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-4xl">
          <DialogHeader>
            <DialogTitle>Superuser Edit Evaluation</DialogTitle>
            <DialogDescription>
              Editing a submitted evaluation requires a reason. Previous and new values will be stored in the audit log.
            </DialogDescription>
          </DialogHeader>
          {editTarget ? (
            <div className="space-y-4">
              <div className="rounded-xl border bg-amber-50 p-4 text-sm text-amber-900">
                Original submission by {editTarget.managerName} on {fmtDateTime(editTarget.submittedAt)}. Current overall: {Number(editTarget.overallGrade).toFixed(2)}.
              </div>
              <div className="space-y-3">
                {CATEGORIES.map((cat) => (
                  <div key={cat.key} className="rounded-xl border p-4">
                    <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
                      <div><p className="font-medium">{cat.label}</p><p className="text-sm text-muted-foreground">{cat.description}</p></div>
                      <div className="flex flex-wrap gap-2">
                        {[1,2,3,4,5].map((n) => (
                          <button key={n} type="button" onClick={() => setEditValues((v) => ({ ...v, [cat.key]: n }))} className={cn("rounded-lg border px-3 py-2 text-sm", editValues[cat.key] === n ? "border-emerald-600 bg-emerald-50 text-emerald-800" : "hover:bg-muted")}>
                            <div className="font-semibold">{n}</div>
                          </button>
                        ))}
                      </div>
                    </div>
                    <Textarea className="mt-3" value={editComments[cat.key] || ""} onChange={(e) => setEditComments((c) => ({ ...c, [cat.key]: e.target.value }))} placeholder="Comment" />
                  </div>
                ))}
              </div>
              <div className="grid gap-4 md:grid-cols-2">
                <div><Label>Overall feedback</Label><Textarea value={editMeta.overallFeedback} onChange={(e) => setEditMeta((m) => ({...m, overallFeedback: e.target.value}))} /></div>
                <div><Label>Strengths</Label><Textarea value={editMeta.strengths} onChange={(e) => setEditMeta((m) => ({...m, strengths: e.target.value}))} /></div>
                <div><Label>Areas for improvement</Label><Textarea value={editMeta.improvementAreas} onChange={(e) => setEditMeta((m) => ({...m, improvementAreas: e.target.value}))} /></div>
                <div><Label>Recommendations</Label><Textarea value={editMeta.recommendations} onChange={(e) => setEditMeta((m) => ({...m, recommendations: e.target.value}))} /></div>
              </div>
              <div>
                <Label>Reason for modification (required)</Label>
                <Textarea value={editMeta.reason} onChange={(e) => setEditMeta((m) => ({...m, reason: e.target.value}))} placeholder="Explain why this submitted evaluation is being corrected..." />
              </div>
              <div className="rounded-xl border bg-muted/20 p-4 text-sm">
                New overall grade: <span className="font-semibold">{calcOverall(editValues).toFixed(2)} / 5</span>
              </div>
            </div>
          ) : null}
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditOpen(false)}>Cancel</Button>
            <Button onClick={saveEdit} disabled={editSaving}>{editSaving ? "Saving..." : "Save Superuser Edit"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );

  function renderManagerView() {
    const currentMgr = managerInfo;
    return (
      <div className="space-y-4">
        <div className="grid gap-4 md:grid-cols-4">
          <Card>
            <CardHeader className="pb-2">
              <CardDescription>Manager (from Workforce)</CardDescription>
              <CardTitle className="text-lg">{currentMgr?.name || user?.fullName || "—"}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-1 text-xs text-muted-foreground">
              <p>EMP ID: <span className="text-foreground">{currentMgr?.employeeId || "—"}</span></p>
              <p>Designation: <span className="text-foreground">{currentMgr?.designation || "—"}</span></p>
              <p>Role: <span className="text-foreground">{currentMgr?.managerRole || "—"}</span>{currentMgr?.email ? <> · {currentMgr.email}</> : null}</p>
            </CardContent>
          </Card>
          <Card><CardHeader className="pb-2"><CardDescription>Employees</CardDescription><CardTitle>{total}</CardTitle></CardHeader><CardContent className="text-xs text-muted-foreground">{isSuperuser && selectedManagerId === "all" ? "All workforce managers' direct reports" : "Direct reports in selected manager scope"}</CardContent></Card>
          <Card><CardHeader className="pb-2"><CardDescription>Pending grading</CardDescription><CardTitle>{rows.filter(r=>r.gradingStatus==="PENDING").length}</CardTitle></CardHeader><CardContent className="text-xs text-muted-foreground">On this page</CardContent></Card>
          <Card><CardHeader className="pb-2"><CardDescription>Submitted</CardDescription><CardTitle>{rows.filter(r=>r.gradingStatus==="SUBMITTED"||r.gradingStatus==="SUPERUSER_EDITED").length}</CardTitle></CardHeader><CardContent className="text-xs text-muted-foreground">On this page</CardContent></Card>
        </div>

        <Card>
          <CardHeader>
            <CardTitle>Employee Grading Directory</CardTitle>
            <CardDescription>
              {isSuperuser && selectedManagerId === "all"
                ? "Superadmin view: showing all workforce managers and their employees with respective projects. Select a specific manager to narrow scope."
                : "Select an employee to view completed projects and submit a locked evaluation. Manager details are sourced from Workforce employee records."}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-3 md:grid-cols-5">
              <div className="md:col-span-1">
                <Label>Manager (Workforce)</Label>
                <Select value={selectedManagerId} onValueChange={(v) => { setPage(1); setSelectedManagerId(v ?? "all"); }} disabled={!isSuperuser}>
                  <SelectTrigger><SelectValue placeholder="Select manager" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">{isSuperuser ? "All managers (Superadmin view)" : "My manager scope"}</SelectItem>
                    {(isSuperuser ? workforceManagers : workforceManagers.filter((m) => m.employeeId && m.employeeId === managerInfo?.employeeId)).map((m) => (
                      <SelectItem key={m.employeeUuid || m.employeeId || m.name} value={m.employeeId || "all"}>
                        {m.name}{m.employeeId ? ` (${m.employeeId})` : ""}{m.managerRole ? ` · ${m.managerRole}` : ""}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="md:col-span-1">
                <Label>Search</Label>
                <Input value={search} onChange={(e) => { setPage(1); setSearch(e.target.value); }} placeholder="Employee name or EMP ID" />
              </div>
              <div>
                <Label>Project</Label>
                <Select value={projectFilter} onValueChange={(v) => { setPage(1); setProjectFilter(v ?? "all"); }}>
                  <SelectTrigger><SelectValue placeholder="All projects" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All projects</SelectItem>
                    {filters.projects.map((p) => <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label>Designation</Label>
                <Select value={designationFilter} onValueChange={(v) => { setPage(1); setDesignationFilter(v ?? "all"); }}>
                  <SelectTrigger><SelectValue placeholder="All designations" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All designations</SelectItem>
                    {filters.designations.map((d) => <SelectItem key={d} value={d}>{d}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label>Grading status</Label>
                <Select value={statusFilter} onValueChange={(v) => { setPage(1); setStatusFilter(v ?? "all"); }}>
                  <SelectTrigger><SelectValue placeholder="All statuses" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All statuses</SelectItem>
                    <SelectItem value="NOT_STARTED">Not Started</SelectItem>
                    <SelectItem value="PENDING">Pending</SelectItem>
                    <SelectItem value="SUBMITTED">Submitted</SelectItem>
                    <SelectItem value="SUPERUSER_EDITED">Superuser Edited</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            {workforceManagers.length > 0 ? (
              <div className="rounded-xl border bg-muted/20 p-3">
                <p className="text-xs font-medium text-muted-foreground">Workforce managers ({workforceManagers.length}) — select a manager to load their workforce employees</p>
                <div className="mt-2 flex flex-wrap gap-2">
                  {workforceManagers.slice(0, 12).map((m) => (
                    <button
                      type="button"
                      key={m.employeeUuid || m.employeeId || m.name}
                      onClick={() => { if (m.employeeId) { setPage(1); setSelectedManagerId(m.employeeId); } }}
                      className={cn(
                        "inline-flex items-center rounded-full border bg-background px-2.5 py-1 text-xs transition-colors hover:bg-muted",
                        selectedManagerId === m.employeeId && "border-emerald-600 bg-emerald-50 text-emerald-800"
                      )}
                    >
                      <span className="font-medium">{m.name}</span>
                      <span className="ml-1 text-muted-foreground">{m.employeeId ? `(${m.employeeId})` : ""}{m.managerRole ? ` · ${m.managerRole}` : ""}</span>
                    </button>
                  ))}
                  {workforceManagers.length > 12 ? <span className="text-xs text-muted-foreground">+{workforceManagers.length - 12} more</span> : null}
                </div>
              </div>
            ) : null}

            {error ? <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">{error}</div> : null}

            <div className="overflow-x-auto rounded-xl border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>S.NO</TableHead>
                    <TableHead>EMP ID</TableHead>
                    <TableHead>EMPLOYEE NAME</TableHead>
                    <TableHead>CURRENT PROJECT</TableHead>
                    <TableHead>DESIGNATION</TableHead>
                    <TableHead>ROLE</TableHead>
                    <TableHead>WORK MODE</TableHead>
                    <TableHead>MANAGER</TableHead>
                    <TableHead>PROJECT STATUS</TableHead>
                    <TableHead>LATEST GRADE</TableHead>
                    <TableHead>RATING</TableHead>
                    <TableHead>LAST GRADED</TableHead>
                    <TableHead>GRADED BY</TableHead>
                    <TableHead>GRADING STATUS</TableHead>
                    <TableHead className="text-right">ACTIONS</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {loading ? (
                    <TableRow><TableCell colSpan={15} className="py-10 text-center text-muted-foreground">Loading employees...</TableCell></TableRow>
                  ) : rows.length === 0 ? (
                    <TableRow><TableCell colSpan={15} className="py-10 text-center text-muted-foreground">No employees found for your manager scope.</TableCell></TableRow>
                  ) : rows.map((r) => {
                    const graded = (r.projects || []).filter((p) => p.evaluation && (p.evaluation.overallGrade || 0) > 0);
                    const latest = [...graded].map((p) => p.evaluation!).sort((a,b) => String(b.submittedAt || b.lastEditedAt || "").localeCompare(String(a.submittedAt || a.lastEditedAt || "")))[0];
                    const latestGrade = latest ? Math.round(Number(latest.overallGrade || 0)) : null;
                    const latestProject = [...graded].sort((a,b) => String(b.evaluation?.submittedAt || b.evaluation?.lastEditedAt || "").localeCompare(String(a.evaluation?.submittedAt || a.evaluation?.lastEditedAt || "")))[0];
                    return (
                    <TableRow key={r.employeeUuid}>
                      <TableCell>{r.sNo}</TableCell>
                      <TableCell className="font-medium">{r.employeeId}</TableCell>
                      <TableCell>{r.employeeName}</TableCell>
                      <TableCell>{r.currentProject || "—"}</TableCell>
                      <TableCell>{r.designation || "—"}</TableCell>
                      <TableCell>{r.role || "—"}</TableCell>
                      <TableCell>{r.workMode || "—"}</TableCell>
                      <TableCell>{r.manager || "—"}</TableCell>
                      <TableCell>{r.projectStatus || "—"}</TableCell>
                      <TableCell className="font-medium">{latestGrade ? `${latestGrade}/5` : "Not Graded"}</TableCell>
                      <TableCell>{latestGrade ? (GRADE_LABELS[latestGrade] || "—") : "—"}</TableCell>
                      <TableCell>{latest?.submittedAt ? fmtDate(latest.submittedAt) : (latest?.lastEditedAt ? fmtDate(latest.lastEditedAt) : "—")}</TableCell>
                      <TableCell title={latestProject?.projectName || undefined}>{latest?.managerName || r.manager || "—"}</TableCell>
                      <TableCell>{statusBadge(r.gradingStatus)}</TableCell>
                      <TableCell className="text-right">
                        <Button size="sm" variant="outline" onClick={() => { setSelectedEmployee(r); setDrawerOpen(true); }}>
                          <Eye className="mr-1.5 size-4" />View / Grade
                        </Button>
                      </TableCell>
                    </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>

            <div className="flex items-center justify-between text-sm text-muted-foreground">
              <span>Showing {rows.length} of {total}</span>
              <div className="flex gap-2">
                <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))}>Previous</Button>
                <Button variant="outline" size="sm" disabled={page * pageSize >= total} onClick={() => setPage((p) => p + 1)}>Next</Button>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  function renderAdminView() {
    return (
      <div className="space-y-4">
        <Card>
          <CardHeader>
            <CardTitle>Superuser Evaluation Administration</CardTitle>
            <CardDescription>View all evaluations, edit submitted grades with a reason, and review audit history.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-3 md:grid-cols-4">
              <div>
                <Label>Search</Label>
                <Input value={adminSearch} onChange={(e)=>{setAdminPage(1); setAdminSearch(e.target.value);}} placeholder="Employee, manager, project" />
              </div>
              <div>
                <Label>Manager</Label>
                <Select value={adminManager} onValueChange={(v)=>{setAdminPage(1); setAdminManager(v ?? "all");}}>
                  <SelectTrigger><SelectValue placeholder="All managers" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All managers</SelectItem>
                    {adminFilters.managers.map((m) => <SelectItem key={m.id} value={m.id}>{m.name} ({m.id})</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label>Project</Label>
                <Select value={adminProject} onValueChange={(v)=>{setAdminPage(1); setAdminProject(v ?? "all");}}>
                  <SelectTrigger><SelectValue placeholder="All projects" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All projects</SelectItem>
                    {adminFilters.projects.map((p) => <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label>Status</Label>
                <Select value={adminStatus} onValueChange={(v)=>{setAdminPage(1); setAdminStatus(v ?? "all");}}>
                  <SelectTrigger><SelectValue placeholder="All statuses" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All statuses</SelectItem>
                    <SelectItem value="SUBMITTED">Submitted</SelectItem>
                    <SelectItem value="SUPERUSER_EDITED">Superuser Edited</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="overflow-x-auto rounded-xl border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Employee</TableHead>
                    <TableHead>Project</TableHead>
                    <TableHead>Manager</TableHead>
                    <TableHead>Overall</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Submitted</TableHead>
                    <TableHead>Last Edited</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {adminLoading ? (
                    <TableRow><TableCell colSpan={8} className="py-10 text-center text-muted-foreground">Loading evaluations...</TableCell></TableRow>
                  ) : adminRows.length === 0 ? (
                    <TableRow><TableCell colSpan={8} className="py-10 text-center text-muted-foreground">No evaluations found.</TableCell></TableRow>
                  ) : adminRows.map((r) => (
                    <TableRow key={r.id}>
                      <TableCell><div className="font-medium">{r.employeeName}</div><div className="text-xs text-muted-foreground">{r.employeeId}</div></TableCell>
                      <TableCell><div>{r.projectName}</div><div className="text-xs text-muted-foreground">{r.projectId}</div></TableCell>
                      <TableCell><div>{r.managerName}</div><div className="text-xs text-muted-foreground">{r.managerId}</div></TableCell>
                      <TableCell>{Number(r.overallGrade).toFixed(2)}</TableCell>
                      <TableCell>{statusBadge(r.status)}</TableCell>
                      <TableCell>{fmtDateTime(r.submittedAt)}</TableCell>
                      <TableCell>{fmtDateTime(r.lastEditedAt)}</TableCell>
                      <TableCell className="text-right">
                        <div className="flex justify-end gap-2">
                          <Button size="sm" variant="outline" onClick={() => openView(r)}><Eye className="mr-1.5 size-4" />View</Button>
                          <Button size="sm" variant="outline" onClick={() => openEdit(r)}><PencilLine className="mr-1.5 size-4" />Edit</Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
            <div className="flex items-center justify-between text-sm text-muted-foreground">
              <span>Total: {adminTotal}</span>
              <div className="flex gap-2">
                <Button variant="outline" size="sm" disabled={adminPage <= 1} onClick={() => setAdminPage((p)=>Math.max(1,p-1))}>Previous</Button>
                <Button variant="outline" size="sm" disabled={adminPage * 25 >= adminTotal} onClick={() => setAdminPage((p)=>p+1)}>Next</Button>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }
}
